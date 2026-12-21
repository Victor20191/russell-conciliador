"use server";

// AutoReteICA · Fase 1: configuración de /config/municipios-ica.
//  - Catálogo de municipios (global): agregar, editar, inactivar, reactivar y eliminar el que no se usa.
//  - Municipios de cada cliente: agregar, editar y activar o desactivar a mano, y la carga masiva
//    desde Excel en dos pasos (revisar y aplicar).
//  - Calendario de vencimientos por municipio, periodicidad, año, período y último dígito del NIT:
//    carga por partes desde la plantilla (uno o varios municipios por archivo).
//
// Todo lo que escribe pide `impuestos:configurar` (Gerente, Socio y administradores) y que el módulo
// «Impuestos municipales» esté publicado para el rol (`autorizarAutoreteica`). Lo de un cliente
// exige además tenerlo en la cartera: `impuestos:configurar` no es una acción de escritura de la
// matriz, así que el alcance es el de lectura (el gerente no tiene writeScope sobre sus clientes).

import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { mensajeErrorBD } from "@/lib/errores";
import { fechaCalendarioPrisma } from "@/lib/fecha-hora";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import {
  CargaMunicipiosClienteIcaSchema,
  EliminarMunicipioIcaSchema,
  EstadoMunicipioClienteIcaSchema,
  EstadoMunicipioIcaSchema,
  MunicipioClienteIcaSchema,
  MunicipioIcaSchema,
  type ActionState,
} from "@/lib/definitions";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import {
  departamentoCanonico,
  limpiarNombreMunicipio,
  llaveMunicipio,
  mensajeParecido,
  municipiosParecidos,
  nombreCompletoMunicipio,
  problemaCodigoDane,
} from "@/lib/impuestos/autoreteica/municipios";
import { ETIQUETA_CLASE_ICA, type GuardarMunicipioIcaState } from "@/lib/impuestos/autoreteica/pantalla";
import { calendarioIcaGuardado, catalogoParaComparar } from "@/lib/impuestos/autoreteica/configuracion-servidor";
import { DIGITOS_NIT_ICA, etiquetaPeriodoCalendarioIca, llavePeriodoCalendarioIca, mismasFechasIca } from "@/lib/impuestos/autoreteica/vencimientos";
import {
  firmaCargaMunicipiosCliente,
  parseMunicipiosClienteWorkbook,
  planCargaMunicipiosCliente,
  vistaCargaMunicipiosCliente,
  type CargaMunicipiosClienteState,
} from "@/lib/import/municipios-ica";
import { fechaIsoATexto, parseVencimientosIcaWorkbook, type ImportVencimientosIcaState } from "@/lib/import/vencimientos-ica";

const PERMISO = "impuestos:configurar";
const RUTA = "/config/municipios-ica";
const MAX_BYTES = 5 * 1024 * 1024; // las plantillas pesan unos KB
/** Tiempo de la transacción de las cargas: el predeterminado de Prisma (5 s) no alcanza con la BD remota. */
const OPCIONES_TRANSACCION = { maxWait: 5_000, timeout: 60_000 };
const ORIGEN_MANUAL = "manual";
const ORIGEN_CARGA_MASIVA = "carga_masiva";

const primerError = (issues: { message: string }[]) => issues[0]?.message ?? "Datos inválidos.";
const esCodigoPrisma = (e: unknown, code: string) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === code;

function archivoDe(formData: FormData): File | string {
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return "Adjunta el archivo Excel (.xlsx).";
  if (archivo.size > MAX_BYTES) return "El archivo supera 5 MB.";
  return archivo;
}

// =============================================================================================
// Catálogo de municipios
// =============================================================================================

/**
 * Agrega o edita un municipio del catálogo. La llave (nombre y departamento sin tildes ni
 * puntuación) no se puede repetir; los nombres parecidos se avisan y hay que confirmarlos.
 */
export async function guardarMunicipioIca(_prev: GuardarMunicipioIcaState, formData: FormData): Promise<GuardarMunicipioIcaState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = MunicipioIcaSchema.safeParse({
    id: formData.get("id"),
    nombre: formData.get("nombre"),
    departamento: formData.get("departamento"),
    codigoDane: formData.get("codigoDane") ?? "",
    clase: formData.get("clase") ?? "",
    confirmaParecidos: formData.get("confirmaParecidos") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const { id } = parsed.data;
  const clase = parsed.data.clase || null;
  const nombre = limpiarNombreMunicipio(parsed.data.nombre);
  const departamento = departamentoCanonico(parsed.data.departamento);
  if (!departamento) return { ok: false, message: "Elige un departamento de la lista." };
  const codigoDane = parsed.data.codigoDane.trim() || null;
  const problemaDane = problemaCodigoDane(codigoDane, departamento.nombre);
  if (problemaDane) return { ok: false, message: problemaDane };
  const llave = llaveMunicipio(nombre, departamento.nombre);

  try {
    const catalogo = await catalogoParaComparar();
    const actual = id ? catalogo.find((m) => m.id === id) : undefined;
    if (id && !actual) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    const parecidos = municipiosParecidos({ nombre, departamento: departamento.nombre }, catalogo, id);
    const paraMostrar = parecidos.map((p) => ({ tipo: p.tipo, mensaje: mensajeParecido(p) }));
    const repetido = parecidos.find((p) => p.tipo === "repetido");
    if (repetido) return { ok: false, message: mensajeParecido(repetido), parecidos: paraMostrar };
    if (parecidos.some((p) => p.tipo === "parecido") && parsed.data.confirmaParecidos !== "1") {
      return { ok: false, message: "Hay municipios con un nombre parecido: revísalos y, si es otro municipio, guarda de todos modos.", parecidos: paraMostrar };
    }

    const user = await getCurrentUser();
    const entidad = `Municipios ICA · ${nombreCompletoMunicipio({ nombre, departamento: departamento.nombre })}`;
    if (actual) {
      const detalle = await prisma.municipioIca.findUnique({ where: { id: actual.id }, select: { codigoDane: true, clase: true } });
      const textoClase = (c: string | null | undefined) => (c ? (ETIQUETA_CLASE_ICA[c] ?? c) : "sin definir");
      const cambios = [
        actual.nombre !== nombre ? `nombre ${actual.nombre} → ${nombre}` : null,
        actual.departamento !== departamento.nombre ? `departamento ${actual.departamento} → ${departamento.nombre}` : null,
        (detalle?.codigoDane ?? null) !== codigoDane ? `código DANE ${detalle?.codigoDane ?? "sin código"} → ${codigoDane ?? "sin código"}` : null,
        (detalle?.clase ?? null) !== clase ? `clase ${textoClase(detalle?.clase)} → ${textoClase(clase)}` : null,
      ].filter((c): c is string => c != null);
      if (cambios.length === 0) return { ok: true, message: "Sin cambios." };
      await prisma.municipioIca.update({ where: { id: actual.id }, data: { nombre, departamento: departamento.nombre, codigoDane, clase, llave } });
      await logAudit({ user: user?.name ?? "Sistema", action: "EDITÓ MUNICIPIO ICA", entity: entidad, detail: cambios.join("; ") });
      revalidatePath(RUTA);
      return { ok: true, message: "Municipio actualizado." };
    }

    await prisma.municipioIca.create({
      data: { nombre, departamento: departamento.nombre, codigoDane, clase, llave, creadoPor: user?.name ?? null, creadoPorId: user?.id ?? null },
    });
    const homonimos = parecidos.filter((p) => p.tipo === "homonimo").length;
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CREÓ MUNICIPIO ICA",
      entity: entidad,
      detail: [
        codigoDane ? `Código DANE ${codigoDane}` : "Sin código DANE",
        `Clase: ${clase ? ETIQUETA_CLASE_ICA[clase] : "sin definir"}`,
        homonimos ? `${homonimos} homónimo(s) en otros departamentos` : null,
        parsed.data.confirmaParecidos === "1" ? "Confirmó que no es un municipio parecido del catálogo" : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });
    revalidatePath(RUTA);
    return { ok: true, message: "Municipio agregado al catálogo." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) return { ok: false, message: "Ya existe un municipio con ese nombre y departamento. Recarga la página." };
    return { ok: false, message: mensajeErrorBD("guardarMunicipioIca", e) };
  }
}

/** Inactiva o reactiva un municipio del catálogo. Inactivo, no se puede asignar a más clientes. */
export async function cambiarEstadoMunicipioIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = EstadoMunicipioIcaSchema.safeParse({ id: formData.get("id"), activo: formData.get("activo") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const activo = parsed.data.activo === "1";

  try {
    const m = await prisma.municipioIca.findUnique({ where: { id: parsed.data.id }, select: { id: true, nombre: true, departamento: true, activo: true } });
    if (!m) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    if (m.activo === activo) return { ok: true, message: "Sin cambios." };
    await prisma.municipioIca.update({ where: { id: m.id }, data: { activo } });
    const user = await getCurrentUser();
    const usos = await prisma.clienteMunicipioIca.count({ where: { municipioId: m.id, activo: true } });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: activo ? "REACTIVÓ MUNICIPIO ICA" : "INACTIVÓ MUNICIPIO ICA",
      entity: `Municipios ICA · ${nombreCompletoMunicipio(m)}`,
      detail: `${usos} cliente(s) lo tienen activo`,
    });
    revalidatePath(RUTA);
    return { ok: true, message: activo ? "Municipio reactivado." : "Municipio inactivado: ya no se puede asignar a más clientes." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarEstadoMunicipioIca", e) };
  }
}

/** Elimina un municipio que ningún cliente ni vencimiento usa. Con uso, solo se inactiva. */
export async function eliminarMunicipioIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = EliminarMunicipioIcaSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };

  try {
    const m = await prisma.municipioIca.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, nombre: true, departamento: true, _count: { select: { clientes: true, vencimientos: true, ubicaciones: true } } },
    });
    if (!m) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    if (m._count.clientes > 0 || m._count.vencimientos > 0 || m._count.ubicaciones > 0) {
      const usos = [
        m._count.clientes > 0 ? `${m._count.clientes} cliente(s)` : null,
        m._count.vencimientos > 0 ? "el calendario de vencimientos" : null,
        m._count.ubicaciones > 0 ? "la tabla de centros de costo de un cliente" : null,
      ].filter(Boolean).join(" y ");
      return { ok: false, message: `«${nombreCompletoMunicipio(m)}» se usa en ${usos}: inactívalo en vez de eliminarlo.` };
    }
    await prisma.municipioIca.delete({ where: { id: m.id } });
    const user = await getCurrentUser();
    await logAudit({ user: user?.name ?? "Sistema", action: "ELIMINÓ MUNICIPIO ICA", entity: `Municipios ICA · ${nombreCompletoMunicipio(m)}`, detail: "Sin clientes ni vencimientos" });
    revalidatePath(RUTA);
    return { ok: true, message: "Municipio eliminado del catálogo." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2003")) return { ok: false, message: "El municipio empezó a usarse: inactívalo en vez de eliminarlo. Recarga la página." };
    return { ok: false, message: mensajeErrorBD("eliminarMunicipioIca", e) };
  }
}

// =============================================================================================
// Municipios de cada cliente
// =============================================================================================

/**
 * Agrega un municipio a un cliente o edita su periodicidad, su nota y si está activo. El cliente y
 * el municipio de una fila guardada no cambian.
 */
export async function guardarMunicipioCliente(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = MunicipioClienteIcaSchema.safeParse({
    id: formData.get("id"),
    clienteId: formData.get("clienteId"),
    municipioId: formData.get("municipioId"),
    periodicidad: formData.get("periodicidad"),
    activo: formData.get("activo") ?? "1",
    nota: formData.get("nota") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const { id, periodicidad } = parsed.data;
  const activo = parsed.data.activo === "1";
  const nota = parsed.data.nota || null;

  try {
    const user = await getCurrentUser();
    if (id) {
      const fila = await prisma.clienteMunicipioIca.findUnique({
        where: { id },
        select: { id: true, clienteId: true, municipioId: true, periodicidad: true, activo: true, nota: true, municipio: { select: { nombre: true, departamento: true, activo: true } } },
      });
      if (!fila) return { ok: false, message: "El municipio del cliente ya no existe. Recarga la página." };
      const alcance = await autorizarAutoreteica(PERMISO, { clientId: fila.clienteId });
      if (!alcance.ok) return { ok: false, message: alcance.message };
      if (fila.clienteId !== parsed.data.clienteId || fila.municipioId !== parsed.data.municipioId) {
        return { ok: false, message: "El cliente y el municipio no se cambian: desactiva esta fila y agrega el municipio correcto." };
      }
      if (activo && !fila.activo && !fila.municipio.activo) return { ok: false, message: "El municipio está inactivo en el catálogo: reactívalo primero en la pestaña Municipios." };
      const cambios = [
        fila.periodicidad !== periodicidad ? `periodicidad ${fila.periodicidad} → ${periodicidad}` : null,
        fila.activo !== activo ? (activo ? "activado" : "desactivado") : null,
        (fila.nota ?? null) !== nota ? "nota cambiada" : null,
      ].filter((c): c is string => c != null);
      if (cambios.length === 0) return { ok: true, message: "Sin cambios." };
      await prisma.clienteMunicipioIca.update({ where: { id: fila.id }, data: { periodicidad, activo, nota, origen: ORIGEN_MANUAL, actualizadoPor: user?.name ?? null } });
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "EDITÓ MUNICIPIO ICA DEL CLIENTE",
        entity: `Municipios ICA · ${nombreCompletoMunicipio(fila.municipio)}`,
        detail: cambios.join("; "),
        clientId: fila.clienteId,
      });
      revalidatePath(RUTA);
      return { ok: true, message: "Municipio del cliente actualizado." };
    }

    const alcance = await autorizarAutoreteica(PERMISO, { clientId: parsed.data.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
    const [cliente, municipio, existente] = await Promise.all([
      prisma.client.findUnique({ where: { id: parsed.data.clienteId }, select: { id: true, name: true } }),
      prisma.municipioIca.findUnique({ where: { id: parsed.data.municipioId }, select: { id: true, nombre: true, departamento: true, activo: true } }),
      prisma.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: parsed.data.clienteId, municipioId: parsed.data.municipioId } }, select: { id: true } }),
    ]);
    if (!cliente) return { ok: false, message: "El cliente no existe." };
    if (!municipio) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    if (!municipio.activo) return { ok: false, message: "El municipio está inactivo en el catálogo: reactívalo primero en la pestaña Municipios." };
    if (existente) return { ok: false, message: `${cliente.name} ya tiene ${nombreCompletoMunicipio(municipio)}: edítalo en la lista.` };
    await prisma.clienteMunicipioIca.create({
      data: { clienteId: cliente.id, municipioId: municipio.id, periodicidad, activo, nota, origen: ORIGEN_MANUAL, actualizadoPor: user?.name ?? null },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "AGREGÓ MUNICIPIO ICA DEL CLIENTE",
      entity: `Municipios ICA · ${nombreCompletoMunicipio(municipio)}`,
      detail: `${periodicidad}${activo ? "" : " · desactivado"}`,
      clientId: cliente.id,
    });
    revalidatePath(RUTA);
    return { ok: true, message: "Municipio agregado al cliente." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) return { ok: false, message: "El cliente ya tiene ese municipio. Recarga la página." };
    return { ok: false, message: mensajeErrorBD("guardarMunicipioCliente", e) };
  }
}

/** Activa o desactiva un municipio de un cliente. No se borra: queda para la historia. */
export async function cambiarEstadoMunicipioCliente(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = EstadoMunicipioClienteIcaSchema.safeParse({ id: formData.get("id"), activo: formData.get("activo") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const activo = parsed.data.activo === "1";

  try {
    const fila = await prisma.clienteMunicipioIca.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, clienteId: true, activo: true, municipio: { select: { nombre: true, departamento: true, activo: true } } },
    });
    if (!fila) return { ok: false, message: "El municipio del cliente ya no existe. Recarga la página." };
    const alcance = await autorizarAutoreteica(PERMISO, { clientId: fila.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
    if (fila.activo === activo) return { ok: true, message: "Sin cambios." };
    if (activo && !fila.municipio.activo) return { ok: false, message: "El municipio está inactivo en el catálogo: reactívalo primero en la pestaña Municipios." };
    const user = await getCurrentUser();
    await prisma.clienteMunicipioIca.update({ where: { id: fila.id }, data: { activo, origen: ORIGEN_MANUAL, actualizadoPor: user?.name ?? null } });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: activo ? "ACTIVÓ MUNICIPIO ICA DEL CLIENTE" : "DESACTIVÓ MUNICIPIO ICA DEL CLIENTE",
      entity: `Municipios ICA · ${nombreCompletoMunicipio(fila.municipio)}`,
      detail: activo ? "Vuelve a declararse" : "Ya no se declara",
      clientId: fila.clienteId,
    });
    revalidatePath(RUTA);
    return { ok: true, message: activo ? "Municipio activado para el cliente." : "Municipio desactivado para el cliente." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarEstadoMunicipioCliente", e) };
  }
}

/**
 * Carga masiva de los municipios de los clientes, en dos pasos con el mismo archivo:
 * «revisar» devuelve lo que hará (municipios nuevos del catálogo, filas que crea, filas que
 * actualiza y errores por fila) y su firma; «aplicar» recalcula el plan y, si la firma es la misma,
 * lo escribe en una transacción. Todo o nada: con un error no se escribe nada.
 */
export async function cargarMunicipiosCliente(_prev: CargaMunicipiosClienteState, formData: FormData): Promise<CargaMunicipiosClienteState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = CargaMunicipiosClienteIcaSchema.safeParse({ paso: formData.get("paso"), firma: formData.get("firma") ?? "" });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const archivo = archivoDe(formData);
  if (typeof archivo === "string") return { ok: false, message: archivo };

  try {
    const lectura = await parseMunicipiosClienteWorkbook(await archivo.arrayBuffer());
    if (lectura.errores.length > 0) {
      return { ok: false, message: `${lectura.errores.length} fila(s) con errores. Corrige el archivo y revísalo de nuevo.`, errores: lectura.errores };
    }
    if (lectura.filas.length === 0) return { ok: false, message: "No hay filas para cargar (¿quedaron solo los ejemplos?)." };

    const alcance = await alcanceLecturaUsuario();
    const [clientes, catalogo, existentes] = await Promise.all([
      prisma.client.findMany({ select: { id: true, code: true, name: true, nit: true } }),
      catalogoParaComparar(),
      prisma.clienteMunicipioIca.findMany({
        where: alcance.todos ? {} : { clienteId: { in: alcance.clientIds } },
        select: { id: true, clienteId: true, municipioId: true, periodicidad: true, activo: true, nota: true },
      }),
    ]);
    const plan = planCargaMunicipiosCliente({
      filas: lectura.filas,
      clientes,
      enAlcance: alcance.todos ? null : new Set(alcance.clientIds),
      catalogo,
      existentes,
    });
    const vista = vistaCargaMunicipiosCliente(plan);
    const avisos = plan.avisos.length > 0 ? plan.avisos : undefined;
    if (plan.errores.length > 0) {
      return { ok: false, message: `${plan.errores.length} fila(s) con errores. No se cargará nada hasta corregirlas.`, errores: plan.errores, avisos, vista };
    }
    const firma = firmaCargaMunicipiosCliente(plan);
    if (parsed.data.paso === "revisar") return { ok: true, message: "Revisa lo que hará la carga y aplícala.", vista, firma, avisos };
    if (parsed.data.firma !== firma) {
      return { ok: false, message: "La carga cambió desde la revisión (otro archivo o cambios en el catálogo o en los clientes). Revísala de nuevo antes de aplicarla.", vista, firma, avisos };
    }

    const aplicado = { municipiosCreados: plan.municipiosNuevos.length, creados: plan.crear.length, actualizados: plan.actualizar.length, sinCambios: plan.sinCambios.length };
    if (aplicado.municipiosCreados + aplicado.creados + aplicado.actualizados === 0) {
      return { ok: true, message: "No hay cambios: todo lo del archivo ya estaba cargado.", aplicado };
    }

    const user = await getCurrentUser();
    const autor = user?.name ?? null;
    await prisma.$transaction(async (tx) => {
      const idPorLlave = new Map<string, number>();
      for (const m of plan.municipiosNuevos) {
        const creado = await tx.municipioIca.create({ data: { nombre: m.nombre, departamento: m.departamento, llave: m.llave, creadoPor: autor, creadoPorId: user?.id ?? null }, select: { id: true } });
        idPorLlave.set(m.llave, creado.id);
      }
      if (plan.crear.length > 0) {
        await tx.clienteMunicipioIca.createMany({
          data: plan.crear.map((f) => ({
            clienteId: f.clienteId,
            municipioId: f.municipioId ?? idPorLlave.get(f.llave)!,
            periodicidad: f.periodicidad,
            activo: true,
            nota: f.nota,
            origen: ORIGEN_CARGA_MASIVA,
            actualizadoPor: autor,
          })),
        });
      }
      for (const f of plan.actualizar) {
        await tx.clienteMunicipioIca.update({
          where: { id: f.existenteId! },
          data: { periodicidad: f.periodicidad, activo: true, ...(f.nota != null ? { nota: f.nota } : {}), origen: ORIGEN_CARGA_MASIVA, actualizadoPor: autor },
        });
      }
    }, OPCIONES_TRANSACCION);

    const clientesTocados = [...new Set([...plan.crear, ...plan.actualizar].map((f) => f.clienteId))];
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "IMPORTÓ MUNICIPIOS ICA POR CLIENTE",
      entity: `Municipios ICA · ${archivo.name}`,
      detail: `${aplicado.municipiosCreados} municipio(s) nuevo(s) en el catálogo; ${aplicado.creados} creado(s), ${aplicado.actualizados} actualizado(s) y ${aplicado.sinCambios} sin cambios en ${clientesTocados.length} cliente(s)`,
      clientId: clientesTocados.length === 1 ? clientesTocados[0] : undefined,
    });
    revalidatePath(RUTA);
    return {
      ok: true,
      message: `Carga aplicada: ${aplicado.creados} municipio(s) de clientes creado(s), ${aplicado.actualizados} actualizado(s)${aplicado.municipiosCreados ? ` y ${aplicado.municipiosCreados} municipio(s) nuevo(s) en el catálogo` : ""}.`,
      aplicado,
      avisos,
    };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) return { ok: false, message: "Alguien cargó lo mismo al mismo tiempo: revisa la carga de nuevo." };
    return { ok: false, message: mensajeErrorBD("cargarMunicipiosCliente", e) };
  }
}

// =============================================================================================
// Vencimientos
// =============================================================================================

/**
 * Carga el calendario de vencimientos desde la plantilla: uno o varios municipios, de cualquier año.
 * Cada fila crea o reemplaza el calendario de su municipio, periodicidad y período (los 10 dígitos);
 * lo que no viene en el archivo se queda como está. Las filas sin días se omiten. Un municipio que no
 * está en el catálogo se agrega en la misma transacción (clase sin definir). Todo o nada.
 */
export async function importarVencimientosIca(_prev: ImportVencimientosIcaState, formData: FormData): Promise<ImportVencimientosIcaState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const archivo = archivoDe(formData);
  if (typeof archivo === "string") return { ok: false, message: archivo };

  try {
    const lectura = await parseVencimientosIcaWorkbook(await archivo.arrayBuffer(), { catalogo: await catalogoParaComparar() });
    const avisos = lectura.avisos.length > 0 ? lectura.avisos : undefined;
    if (lectura.errores.length > 0) {
      return { ok: false, message: `${lectura.errores.length} fila(s) con errores. No se cargó nada.`, errores: lectura.errores, avisos };
    }
    if (lectura.filas.length === 0) return { ok: false, message: `El archivo no trae días para cargar (${lectura.sinFecha} fila(s) sin días).`, avisos };

    const guardados = new Map(
      (
        // Los municipios nuevos (id provisional negativo) no tienen nada guardado.
        await calendarioIcaGuardado({ anios: [...new Set(lectura.filas.map((f) => f.anio))], municipioIds: [...new Set(lectura.filas.map((f) => f.municipioId).filter((id) => id > 0))] })
      ).map((g) => [llavePeriodoCalendarioIca(g), g]),
    );
    const crear = lectura.filas.filter((f) => !guardados.has(llavePeriodoCalendarioIca(f)));
    const actualizar = lectura.filas.filter((f) => {
      const g = guardados.get(llavePeriodoCalendarioIca(f));
      return g != null && !mismasFechasIca(g.fechas, f.fechas);
    });
    const resumen = { creados: crear.length, actualizados: actualizar.length, sinCambios: lectura.filas.length - crear.length - actualizar.length, sinFecha: lectura.sinFecha };
    if (crear.length + actualizar.length === 0) return { ok: true, message: "No hay cambios: esos calendarios ya estaban cargados.", resumen, avisos };

    const user = await getCurrentUser();
    const autor = user?.name ?? null;
    const municipiosNuevos = lectura.municipiosNuevos.map((m) => nombreCompletoMunicipio(m));
    await prisma.$transaction(async (tx) => {
      // Primero los municipios que faltan en el catálogo: sus filas traen un id provisional negativo.
      const idReal = new Map<number, number>();
      for (const m of lectura.municipiosNuevos) {
        const creado = await tx.municipioIca.create({
          data: { nombre: m.nombre, departamento: m.departamento, llave: m.llave, creadoPor: autor, creadoPorId: user?.id ?? null },
          select: { id: true },
        });
        idReal.set(m.idProvisional, creado.id);
      }
      const llaveBd = (f: (typeof lectura.filas)[number]) => ({
        municipioId: f.municipioId < 0 ? idReal.get(f.municipioId)! : f.municipioId,
        periodicidad: f.periodicidad,
        anio: f.anio,
        mesFinal: f.mesFinal,
      });
      // Reemplazar un período es borrar sus 10 dígitos y escribirlos de nuevo.
      if (actualizar.length > 0) await tx.vencimientoMunicipioIca.deleteMany({ where: { OR: actualizar.map(llaveBd) } });
      await tx.vencimientoMunicipioIca.createMany({
        data: [...crear, ...actualizar].flatMap((f) =>
          DIGITOS_NIT_ICA.map((digito) => ({ ...llaveBd(f), digito, fecha: fechaCalendarioPrisma(f.fechas[digito]!), cargadoPor: autor })),
        ),
      });
    }, OPCIONES_TRANSACCION);

    const nombre = (f: (typeof lectura.filas)[number]) => `${f.municipio}, ${etiquetaPeriodoCalendarioIca(f.periodicidad, f.mesFinal)} de ${f.anio}`;
    const cambiadas = actualizar.slice(0, 5).map((f) => {
      const antes = guardados.get(llavePeriodoCalendarioIca(f))!.fechas;
      const digitos = DIGITOS_NIT_ICA.filter((d) => antes[d] !== f.fechas[d]);
      const ejemplo = digitos[0]!;
      return `${nombre(f)}: ${digitos.length} dígito(s), p. ej. el ${ejemplo}: ${antes[ejemplo] ? fechaIsoATexto(antes[ejemplo]!) : "sin fecha"} → ${fechaIsoATexto(f.fechas[ejemplo]!)}`;
    });
    const municipios = [...new Set(lectura.filas.map((f) => f.municipio))];
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "IMPORTÓ VENCIMIENTOS ICA",
      entity: `Municipios ICA · calendario de vencimientos`,
      detail: [
        `${resumen.creados} período(s) nuevo(s), ${resumen.actualizados} cambiado(s), ${resumen.sinCambios} sin cambios`,
        `Municipios: ${municipios.slice(0, 10).join(", ")}${municipios.length > 10 ? ` y ${municipios.length - 10} más` : ""}`,
        municipiosNuevos.length > 0 ? `Agregó al catálogo ${municipiosNuevos.length} municipio(s), con la clase sin definir: ${municipiosNuevos.join(", ")}` : null,
        ...cambiadas,
      ]
        .filter((t): t is string => t != null)
        .join("; "),
    });
    revalidatePath(RUTA);
    const agregados = municipiosNuevos.length > 0 ? `; se agregaron ${municipiosNuevos.length} municipio(s) al catálogo` : "";
    return {
      ok: true,
      message: `Calendario cargado: ${resumen.creados} período(s) nuevo(s) y ${resumen.actualizados} cambiado(s)${agregados}.`,
      resumen,
      municipiosNuevos: municipiosNuevos.length > 0 ? municipiosNuevos : undefined,
      avisos,
    };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) return { ok: false, message: "Alguien cargó estos vencimientos al mismo tiempo: vuelve a cargar el archivo." };
    return { ok: false, message: mensajeErrorBD("importarVencimientosIca", e) };
  }
}
