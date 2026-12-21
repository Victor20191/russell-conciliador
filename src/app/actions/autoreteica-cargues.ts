"use server";

// AutoReteICA: cargues, lectura de declaraciones con IA (Fase 2), «Revisar» y confirmar (Fase 3)
// (/impuestos/autoreteica).
//  - Un cargue por cliente y fecha de corte; si ya existe, se abre ese.
//  - «Agregar documentos»: antes del primer archivo se guardan el municipio (y, si es nuevo, en el
//    catálogo) y su periodicidad, en el cargue y en la configuración del cliente; luego cada archivo
//    se valida, se lee con IA, se controla y queda «por confirmar». Los rechazados no se guardan.
//  - «Incluir» los municipios configurados que no están en el cargue, descartar una por confirmar
//    y eliminar un cargue (las declaraciones quedan: son del cliente y del año).
//  - «Revisar»: guardar lo revisado, confirmar (también en bloque las que no tienen nada pendiente),
//    pasar la declaración al municipio correcto, descartar (también una confirmada) y reabrir una
//    confirmada para corregirla. Al confirmar se guarda o actualiza la homologación de cada renglón
//    clasificado del municipio.
//  - Completitud (Fase 4): registrar o quitar la causal de un período sin declaración y retirar un
//    municipio del cargue (con su motivo) o volver a incluirlo.
//
// Permisos (DISENO, «Permisos»): crear, agregar documentos, incluir, revisar, confirmar (con la
// homologación), pasar a otro municipio, descartar una por confirmar, registrar o quitar la causal de
// un período y retirar o volver a incluir un municipio, `impuestos:cargar`; corregir un
// valor leído, escribir uno que no se leyó o cambiar el año o el período, además `impuestos:editar`;
// descartar o reabrir una confirmada y eliminar un cargue, `impuestos:eliminar`. Todo exige alcance de
// escritura sobre el cliente y que el módulo «Impuestos municipales» esté publicado para el rol
// (`autorizarAutoreteica`).

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { mensajeErrorBD, mensajeErrorIA, registrarError } from "@/lib/errores";
import { iaDisponible, MODELO_EXTRACCION } from "@/lib/anthropic";
import { registrarConsumoIA } from "@/lib/ia/uso";
import { almacenamientoDisponible, eliminarObjeto, obtenerObjeto, subirObjeto } from "@/lib/storage/objetos";
import type { TransactionClient } from "@/lib/concurrency";
import { fechaCalendarioISO, fechaCalendarioPrisma, fechaColombiaISO } from "@/lib/fecha-hora";
import {
  CargueIcaSchema,
  ConfirmarDeclaracionesIcaSchema,
  ConfirmarDeclaracionIcaSchema,
  DescartarDeclaracionesIcaSchema,
  DescartarDeclaracionIcaSchema,
  ReabrirDeclaracionIcaSchema,
  ReleerDeclaracionIcaSchema,
  IncluirMunicipioCargueIcaSchema,
  IncluirMunicipiosCargueIcaSchema,
  MunicipioDocumentosIcaSchema,
  PasarDeclaracionIcaSchema,
  PeriodoSinDeclaracionIcaSchema,
  QuitarPeriodoSinDeclaracionIcaSchema,
  RegistroIcaIdSchema,
  RetirarMunicipioCargueIcaSchema,
  RevisionDeclaracionIcaSchema,
  type ActionState,
} from "@/lib/definitions";
import { descripcionCorte } from "@/lib/impuestos/impuestos-dian";
import { periodosEsperados } from "@/lib/impuestos/periodicidad";
import { claveObjetoFormulario } from "@/lib/impuestos/retencion/tipos";
import { MAX_BYTES_PDF_FORMULARIO, tipoArchivoFormulario } from "@/lib/impuestos/retencion/archivo-formulario";
import { autorizarAutoreteica, MODULO_IMPUESTOS_MUNICIPALES } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { motivoRechazoArchivoIca } from "@/lib/impuestos/autoreteica/archivo";
import { cargueConAlcanceIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import { catalogoParaComparar } from "@/lib/impuestos/autoreteica/configuracion-servidor";
import {
  controlesParaGuardar,
  cuantosImpidenConfirmar,
  elegirDeclaracionIca,
  evaluarLecturaIca,
  type ContextoControlesIca,
  type EvaluacionIca,
} from "@/lib/impuestos/autoreteica/controles";
import { definicionCampoIca } from "@/lib/impuestos/autoreteica/campos";
import { mensajeConflictoHomologacionIca, planHomologacionIca, type PlanHomologacionIca } from "@/lib/impuestos/autoreteica/homologacion";
import {
  esClaseMunicipioIca,
  normalizarLecturaIca,
  parsearLecturaGuardadaIca,
  type DeclaracionLeidaIca,
  type LecturaCrudaIca,
} from "@/lib/impuestos/autoreteica/lectura";
import { ETIQUETA_CLASE_ICA } from "@/lib/impuestos/autoreteica/pantalla";
import { baseCalculadaParaGuardarIca, calcularBaseIca, textoTarifaIca } from "@/lib/impuestos/autoreteica/base-calculada";
import { digitoVencimientoIca } from "@/lib/impuestos/autoreteica/vencimientos";
import {
  aplicarCambiosRevisionIca,
  aplicarRelacionIca,
  cambiosQueExigenEditarIca,
  controlesJsonRevisionIca,
  controlesRevisionIca,
  correccionesAManoIca,
  estadoDesdeLecturaIca,
  hayCorreccionesIca,
  homologarLecturaIca,
  impidenConfirmarIca,
  leerControlesJsonIca,
  materializarCamposIca,
  otrasDelPeriodoIca,
  proponerAusentesIca,
  relacionConConfirmadasIca,
  type CambiosRevisionIca,
  type EstadoRevisionIca,
} from "@/lib/impuestos/autoreteica/revision";
import {
  ausentesUltimaConfirmadaIca,
  homologacionesParaLlavesIca,
  leerDeclaracionIcaGuardada,
  revisionDeDeclaracionIca,
  revisionServidorIca,
  type CargueParaRevisarIca,
  type RevisionServidorIca,
} from "@/lib/impuestos/autoreteica/revision-servidor";
import { leerDeclaracionIcaConIA, type ArchivoLecturaIca } from "@/lib/impuestos/autoreteica/lectura-servidor";
import { cargadaQueImpide } from "@/lib/impuestos/autoreteica/huella";
import { formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";
import { columnasTiposSancionIca, tiposSancionVigentesIca } from "@/lib/impuestos/autoreteica/sanciones";
import {
  departamentoCanonico,
  esPeriodicidadIca,
  etiquetaMesFinal,
  limpiarNombreMunicipio,
  llaveMunicipio,
  mensajeParecido,
  municipiosParecidos,
  nombreCompletoMunicipio,
  nombreMes,
  type PeriodicidadIca,
} from "@/lib/impuestos/autoreteica/municipios";
import type {
  ResultadoCargueIca,
  ResultadoConfirmacionBloqueIca,
  ResultadoConfirmacionIca,
  ResultadoImportacionIca,
  ResultadoMunicipioDocumentosIca,
} from "@/lib/impuestos/autoreteica/pantalla";

const RUTA = "/impuestos/autoreteica";
const ORIGEN_CARGUE = "cargue";
const OPCIONES_TRANSACCION = { maxWait: 5_000, timeout: 60_000 };

const primerError = (issues: { message: string }[]) => issues[0]?.message ?? "Datos inválidos.";
const esCodigoPrisma = (e: unknown, code: string) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === code;
const corteDe = (c: { anio: number; mesCorte: number }) => descripcionCorte(c.anio, c.mesCorte);


// =============================================================================================
// Cargue
// =============================================================================================

/**
 * Crea el cargue de un cliente y una fecha de corte, con los municipios activos del cliente y su
 * periodicidad. Si ya existe, devuelve ese para abrirlo.
 */
export async function crearCargueIca(_prev: ResultadoCargueIca, formData: FormData): Promise<ResultadoCargueIca> {
  const parsed = CargueIcaSchema.safeParse({ clienteId: formData.get("clienteId"), anio: formData.get("anio"), mesCorte: formData.get("mesCorte") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const { clienteId, anio, mesCorte } = parsed.data;
  const authz = await autorizarAutoreteica("impuestos:cargar", { clientId: clienteId, modo: "escritura" });
  if (!authz.ok) return { ok: false, message: authz.message };

  try {
    const existente = await prisma.cargueIca.findUnique({ where: { clienteId_anio_mesCorte: { clienteId, anio, mesCorte } }, select: { id: true } });
    if (existente) return { ok: true, id: existente.id, message: "Ya existía un cargue con ese cliente y esa fecha de corte: se abre ese." };
    const cliente = await prisma.client.findUnique({ where: { id: clienteId }, select: { id: true, name: true, nit: true } });
    if (!cliente) return { ok: false, message: "El cliente no existe." };
    const configurados = await prisma.clienteMunicipioIca.findMany({
      where: { clienteId, activo: true, municipio: { activo: true } },
      select: { municipioId: true, periodicidad: true },
    });
    const user = await getCurrentUser();
    const cargue = await prisma.cargueIca.create({
      data: {
        clienteId,
        nombreCliente: cliente.name,
        nitCliente: cliente.nit,
        anio,
        mesCorte,
        creadoPor: user?.name ?? null,
        creadoPorId: user?.id ?? null,
        municipios: {
          create: configurados.filter((c) => esPeriodicidadIca(c.periodicidad)).map((c) => ({ municipioId: c.municipioId, periodicidad: c.periodicidad, agregadoPor: user?.name ?? null })),
        },
      },
      select: { id: true },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CREÓ CARGUE AUTORETEICA",
      entity: `AutoReteICA · ${cliente.name} · ${anio} corte ${nombreMes(mesCorte)}`,
      detail: `${corteDe({ anio, mesCorte })} · ${configurados.length} municipio(s) de la configuración del cliente`,
      clientId: clienteId,
    });
    revalidatePath(RUTA);
    return { ok: true, id: cargue.id, message: "Cargue creado." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) {
      const ya = await prisma.cargueIca.findUnique({ where: { clienteId_anio_mesCorte: { clienteId, anio, mesCorte } }, select: { id: true } }).catch(() => null);
      if (ya) return { ok: true, id: ya.id, message: "Ya existía un cargue con ese cliente y esa fecha de corte: se abre ese." };
    }
    return { ok: false, message: mensajeErrorBD("crearCargueIca", e) };
  }
}

/** Elimina un cargue y su lista de municipios. Las declaraciones se conservan: son del cliente y del año. */
export async function eliminarCargueIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = RegistroIcaIdSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.id, "impuestos:eliminar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    await prisma.cargueIca.delete({ where: { id: cargue.id } });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ELIMINÓ CARGUE AUTORETEICA",
      entity: `AutoReteICA · ${cargue.nombreCliente} · ${cargue.anio} corte ${nombreMes(cargue.mesCorte)}`,
      detail: `${corteDe(cargue)} · las declaraciones del año se conservan`,
      clientId: cargue.clienteId,
    });
    revalidatePath(RUTA);
    return { ok: true, message: "Cargue eliminado." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2025")) return { ok: false, message: "El cargue ya no existe. Recarga la página." };
    return { ok: false, message: mensajeErrorBD("eliminarCargueIca", e) };
  }
}

/** Incluye en el cargue municipios configurados para el cliente que no están, con su periodicidad. */
export async function incluirMunicipiosCargueIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = IncluirMunicipiosCargueIcaSchema.safeParse({ cargueId: formData.get("cargueId"), municipioIds: formData.getAll("municipioId") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const user = await getCurrentUser();
    const [configurados, yaEstan] = await Promise.all([
      prisma.clienteMunicipioIca.findMany({
        where: { clienteId: cargue.clienteId, activo: true, municipioId: { in: parsed.data.municipioIds }, municipio: { activo: true } },
        select: { municipioId: true, periodicidad: true, municipio: { select: { nombre: true, departamento: true } } },
      }),
      prisma.cargueIcaMunicipio.findMany({ where: { cargueId: cargue.id }, select: { municipioId: true } }),
    ]);
    const presentes = new Set(yaEstan.map((m) => m.municipioId));
    const nuevos = configurados.filter((c) => !presentes.has(c.municipioId) && esPeriodicidadIca(c.periodicidad));
    if (nuevos.length === 0) return { ok: true, message: "Esos municipios ya estaban en el cargue." };
    await prisma.cargueIcaMunicipio.createMany({
      data: nuevos.map((c) => ({ cargueId: cargue.id, municipioId: c.municipioId, periodicidad: c.periodicidad, agregadoPor: user?.name ?? null })),
      skipDuplicates: true,
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "INCLUYÓ MUNICIPIOS EN CARGUE AUTORETEICA",
      entity: `AutoReteICA · ${cargue.nombreCliente} · ${cargue.anio} corte ${nombreMes(cargue.mesCorte)}`,
      detail: nuevos.map((c) => `${nombreCompletoMunicipio(c.municipio)} (${c.periodicidad})`).join("; "),
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return { ok: true, message: nuevos.length === 1 ? "Municipio incluido en el cargue." : `${nuevos.length} municipios incluidos en el cargue.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("incluirMunicipiosCargueIca", e) };
  }
}

// =============================================================================================
// Agregar documentos
// =============================================================================================

/**
 * Antes del primer archivo: deja el municipio en el cargue y en la configuración del cliente (origen
 * «cargue»), con la periodicidad elegida, y su clase en el catálogo (es del municipio: la misma para
 * todos los clientes). Si el municipio es nuevo, lo crea en el catálogo: avisa los parecidos y pide
 * confirmarlos, como en Configuración › Municipios ICA.
 */
export async function prepararMunicipioCargueIca(_prev: ResultadoMunicipioDocumentosIca, formData: FormData): Promise<ResultadoMunicipioDocumentosIca> {
  const parsed = MunicipioDocumentosIcaSchema.safeParse({
    cargueId: formData.get("cargueId"),
    municipioId: formData.get("municipioId") ?? "",
    nombreNuevo: formData.get("nombreNuevo") ?? "",
    departamentoNuevo: formData.get("departamentoNuevo") ?? "",
    confirmaParecidos: formData.get("confirmaParecidos") ?? "",
    periodicidad: formData.get("periodicidad"),
    clase: formData.get("clase"),
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  const { periodicidad, clase } = parsed.data;

  try {
    const user = await getCurrentUser();
    let municipio: { id: number; nombre: string; departamento: string; clase: string | null };
    let creado = false;

    if (parsed.data.municipioId) {
      const m = await prisma.municipioIca.findUnique({ where: { id: parsed.data.municipioId }, select: { id: true, nombre: true, departamento: true, clase: true, activo: true } });
      if (!m) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
      if (!m.activo) return { ok: false, message: `${nombreCompletoMunicipio(m)} está inactivo en el catálogo: pide que lo reactiven en Configuración › Municipios ICA.` };
      municipio = m;
    } else {
      // Municipio nuevo: nombre y departamento, con la misma llave y los mismos parecidos del catálogo.
      const nombre = limpiarNombreMunicipio(parsed.data.nombreNuevo);
      if (nombre.length < 2) return { ok: false, message: "Elige el municipio de la lista o escribe el nombre del nuevo." };
      const departamento = departamentoCanonico(parsed.data.departamentoNuevo);
      if (!departamento) return { ok: false, message: "Elige el departamento del municipio nuevo." };
      const catalogo = await catalogoParaComparar();
      const parecidos = municipiosParecidos({ nombre, departamento: departamento.nombre }, catalogo);
      const paraMostrar = parecidos.map((p) => ({ tipo: p.tipo, mensaje: mensajeParecido(p) }));
      const repetido = parecidos.find((p) => p.tipo === "repetido");
      if (repetido) {
        if (!repetido.municipio.activo) {
          return { ok: false, message: `${nombreCompletoMunicipio(repetido.municipio)} ya está en el catálogo, inactivo: pide que lo reactiven en Configuración › Municipios ICA.` };
        }
        // Ya existe con ese nombre y departamento: se usa ese.
        const guardado = await prisma.municipioIca.findUnique({ where: { id: repetido.municipio.id }, select: { clase: true } });
        municipio = { ...repetido.municipio, clase: guardado?.clase ?? null };
      } else {
        if (parecidos.some((p) => p.tipo === "parecido") && parsed.data.confirmaParecidos !== "1") {
          return { ok: false, message: "Hay municipios con un nombre parecido: revísalos y, si es otro municipio, agrégalo de todos modos.", parecidos: paraMostrar };
        }
        municipio = await prisma.municipioIca.create({
          data: { nombre, departamento: departamento.nombre, clase, llave: llaveMunicipio(nombre, departamento.nombre), creadoPor: user?.name ?? null, creadoPorId: user?.id ?? null },
          select: { id: true, nombre: true, departamento: true, clase: true },
        });
        creado = true;
        await logAudit({
          user: user?.name ?? "Sistema",
          action: "CREÓ MUNICIPIO ICA",
          entity: `Municipios ICA · ${nombreCompletoMunicipio(municipio)}`,
          detail: [
            `Desde «Agregar documentos» del cargue de ${cargue.nombreCliente}`,
            `Clase: ${ETIQUETA_CLASE_ICA[clase]}`,
            parsed.data.confirmaParecidos === "1" ? "Confirmó que no es un municipio parecido del catálogo" : null,
          ]
            .filter(Boolean)
            .join(" · "),
          clientId: cargue.clienteId,
        });
      }
    }

    // La clase es del municipio: si se eligió otra (o no estaba definida), cambia en el catálogo, para
    // todos los clientes, y queda en la bitácora.
    const claseAnterior = municipio.clase;
    if (!creado && claseAnterior !== clase) {
      await prisma.municipioIca.update({ where: { id: municipio.id }, data: { clase } });
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "EDITÓ MUNICIPIO ICA",
        entity: `Municipios ICA · ${nombreCompletoMunicipio(municipio)}`,
        detail: `clase ${claseAnterior ? (ETIQUETA_CLASE_ICA[claseAnterior] ?? claseAnterior) : "sin definir"} → ${ETIQUETA_CLASE_ICA[clase]} · desde «Agregar documentos» del cargue de ${cargue.nombreCliente}`,
        clientId: cargue.clienteId,
      });
    }

    const [delCliente, delCargue] = await Promise.all([
      prisma.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: cargue.clienteId, municipioId: municipio.id } }, select: { id: true, periodicidad: true, activo: true } }),
      prisma.cargueIcaMunicipio.findUnique({ where: { cargueId_municipioId: { cargueId: cargue.id, municipioId: municipio.id } }, select: { id: true, periodicidad: true, estado: true } }),
    ]);
    await prisma.$transaction(async (tx) => {
      if (!delCliente) {
        await tx.clienteMunicipioIca.create({ data: { clienteId: cargue.clienteId, municipioId: municipio.id, periodicidad, activo: true, origen: ORIGEN_CARGUE, actualizadoPor: user?.name ?? null } });
      } else if (delCliente.periodicidad !== periodicidad || !delCliente.activo) {
        await tx.clienteMunicipioIca.update({ where: { id: delCliente.id }, data: { periodicidad, activo: true, origen: ORIGEN_CARGUE, actualizadoPor: user?.name ?? null } });
      }
      if (!delCargue) {
        await tx.cargueIcaMunicipio.create({ data: { cargueId: cargue.id, municipioId: municipio.id, periodicidad, agregadoPor: user?.name ?? null } });
      } else if (delCargue.periodicidad !== periodicidad || delCargue.estado !== "activo") {
        await tx.cargueIcaMunicipio.update({ where: { id: delCargue.id }, data: { periodicidad, estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null } });
      }
    }, OPCIONES_TRANSACCION);

    const nombre = nombreCompletoMunicipio(municipio);
    const entity = `AutoReteICA · ${cargue.nombreCliente} · ${cargue.anio} corte ${nombreMes(cargue.mesCorte)}`;
    if (!delCliente) {
      await logAudit({ user: user?.name ?? "Sistema", action: "AGREGÓ MUNICIPIO ICA DEL CLIENTE", entity: `Municipios ICA · ${nombre}`, detail: `${periodicidad} · desde un cargue`, clientId: cargue.clienteId });
    } else if (delCliente.periodicidad !== periodicidad || !delCliente.activo) {
      const cambios = [delCliente.periodicidad !== periodicidad ? `periodicidad ${delCliente.periodicidad} → ${periodicidad}` : null, !delCliente.activo ? "reactivado" : null].filter(Boolean).join("; ");
      await logAudit({ user: user?.name ?? "Sistema", action: "EDITÓ MUNICIPIO ICA DEL CLIENTE", entity: `Municipios ICA · ${nombre}`, detail: `${cambios} · desde un cargue`, clientId: cargue.clienteId });
    }
    if (!delCargue) {
      await logAudit({ user: user?.name ?? "Sistema", action: "AGREGÓ MUNICIPIO A CARGUE AUTORETEICA", entity, detail: `${nombre} (${periodicidad})${creado ? " · municipio nuevo en el catálogo" : ""}`, clientId: cargue.clienteId });
    } else if (delCargue.periodicidad !== periodicidad) {
      await logAudit({ user: user?.name ?? "Sistema", action: "CAMBIÓ PERIODICIDAD ICA EN CARGUE AUTORETEICA", entity, detail: `${nombre}: ${delCargue.periodicidad} → ${periodicidad}`, clientId: cargue.clienteId });
    }
    revalidatePath(`${RUTA}/${cargue.id}`);
    if (creado || claseAnterior !== clase) revalidatePath("/config/municipios-ica");
    return { ok: true, municipioId: municipio.id };
  } catch (e) {
    if (esCodigoPrisma(e, "P2002")) return { ok: false, message: "Otra persona acaba de agregar ese municipio. Vuelve a intentarlo." };
    return { ok: false, message: mensajeErrorBD("prepararMunicipioCargueIca", e) };
  }
}

/** ¿El archivo ya está cargado para el cliente? Dónde, para decirlo en el rechazo; null si se puede cargar. */
async function dondeEstaCargado(clienteId: number, municipioId: number, huella: string): Promise<string | null> {
  const iguales = await prisma.declaracionIcaCargada.findMany({
    where: { clienteId, huellaSha256: huella, estado: { not: "descartado" } },
    select: { municipioId: true, anio: true, mesFinal: true, periodicidad: true, lecturaJson: true, municipio: { select: { nombre: true } } },
  });
  // Un PDF con dos municipios se puede cargar una vez en cada uno: la lectura guardada trae las dos.
  const d = cargadaQueImpide(iguales, municipioId);
  if (!d) return null;
  const periodo = d.mesFinal == null ? "" : `, ${esPeriodicidadIca(d.periodicidad) ? etiquetaMesFinal(d.periodicidad, d.mesFinal) : nombreMes(d.mesFinal)}`;
  return `ya está cargado en ${d.municipio.nombre}${periodo} de ${d.anio}.`;
}

/** Lo que la lectura de un archivo necesita del cargue. */
type CargueParaLeerIca = { clienteId: number; nombreCliente: string; nitCliente: string; anio: number; mesCorte: number };

/** Un archivo leído y evaluado como al cargarlo, o por qué no sirve (`leyo`: la IA sí devolvió la lectura). */
type ArchivoLeidoIca =
  | { ok: true; cruda: LecturaCrudaIca; modelo: string; evaluacion: EvaluacionIca; declaracion: DeclaracionLeidaIca; mesFinal: number | null }
  | { ok: false; leyo: boolean; motivo: string };

/**
 * Lee con IA el archivo de una declaración de un municipio y la evalúa como al cargarla: la homologación
 * del municipio (y la de otros con los mismos rótulos), el vencimiento del calendario, las otras
 * declaraciones del mismo período y lo «No viene» de la última confirmada. Registra el consumo; no
 * guarda la declaración. `soloCapaz` lee solo con el modelo capaz; `excluirId` deja fuera de las otras
 * del período a la misma declaración (al leerla de nuevo).
 */
async function leerArchivoDeclaracionIca(p: {
  cargue: CargueParaLeerIca;
  municipioId: number;
  municipio: { nombre: string; departamento: string };
  periodicidad: PeriodicidadIca;
  claseElegida: ContextoControlesIca["claseElegida"];
  nombreArchivo: string;
  archivo: ArchivoLecturaIca;
  user: Awaited<ReturnType<typeof getCurrentUser>>;
  soloCapaz?: boolean;
  excluirId?: number;
}): Promise<ArchivoLeidoIca> {
  const { cargue, municipioId, municipio, periodicidad } = p;
  // La homologación del municipio se aplica ya en la lectura: decide si vale la pena releer.
  const propias = await homologacionesParaLlavesIca(prisma, municipioId, []);
  const homologarPropias = (l: ReturnType<typeof normalizarLecturaIca>) => ({
    ...l,
    declaraciones: homologarLecturaIca(l, elegirDeclaracionIca(l, municipio.nombre)?.indice ?? null, municipioId, propias),
  });
  const ctx = {
    nitCliente: cargue.nitCliente,
    nombreCliente: cargue.nombreCliente,
    municipio,
    anio: cargue.anio,
    mesCorte: cargue.mesCorte,
    periodicidadElegida: periodicidad,
    claseElegida: p.claseElegida,
    nombreArchivo: p.nombreArchivo,
    hoy: fechaColombiaISO(),
  };
  const leida = await leerDeclaracionIcaConIA(
    p.archivo,
    { municipio: municipio.nombre, departamento: municipio.departamento, anio: cargue.anio, periodicidad },
    ctx,
    homologarPropias,
    { soloCapaz: p.soloCapaz },
  );
  await registrarConsumoIA(leida.usos, {
    clienteId: cargue.clienteId,
    usuarioId: p.user?.id ?? null,
    usuarioNombre: p.user?.name ?? null,
    archivoNombre: p.nombreArchivo,
    modulo: MODULO_IMPUESTOS_MUNICIPALES,
  });
  if (!leida.ok) return { ok: false, leyo: false, motivo: leida.motivo };
  if (leida.evaluacion.rechazo) return { ok: false, leyo: true, motivo: leida.evaluacion.rechazo };
  const mesFinal = leida.evaluacion.periodo.mesFinal;

  // Precedencia completa (PROMPT §6.3): sobre la lectura recién normalizada, con las homologaciones
  // del municipio y las de otros municipios que tienen los mismos rótulos.
  const indice = leida.evaluacion.indice;
  const base = normalizarLecturaIca(leida.cruda);
  const llaves = indice == null ? [] : (base.declaraciones[indice]?.campos.map((c) => c.llave) ?? []);
  const homologaciones = await homologacionesParaLlavesIca(prisma, municipioId, llaves);
  const lectura = { ...base, declaraciones: homologarLecturaIca(base, indice, municipioId, homologaciones) };

  // Con el período ya leído: el vencimiento del calendario del municipio (periodicidad del cargue y
  // último dígito del NIT del cliente) y otras declaraciones del mismo período.
  const digito = digitoVencimientoIca(cargue.nitCliente);
  const [vencimiento, otras] = await Promise.all([
    mesFinal == null || digito == null
      ? Promise.resolve(null)
      : prisma.vencimientoMunicipioIca.findUnique({
          where: { municipioId_periodicidad_anio_mesFinal_digito: { municipioId, periodicidad, anio: cargue.anio, mesFinal, digito } },
          select: { fecha: true },
        }),
    mesFinal == null
      ? Promise.resolve([])
      : prisma.declaracionIcaCargada.findMany({
          where: {
            clienteId: cargue.clienteId,
            municipioId,
            anio: cargue.anio,
            mesFinal,
            estado: { not: "descartado" },
            ...(p.excluirId ? { id: { not: p.excluirId } } : {}),
          },
          select: { numero: true, establecimiento: true },
        }),
  ]);
  const contextoCompleto = {
    ...ctx,
    vencimientoCalendario: mesFinal == null ? undefined : vencimiento ? fechaCalendarioISO(vencimiento.fecha) : null,
    otrasDelPeriodo: otras,
  };
  // Ausencias recordadas: lo que la última confirmada del municipio declaró «No viene» se propone.
  const previa = evaluarLecturaIca(lectura, contextoCompleto);
  if (previa.rechazo || !previa.declaracion) return { ok: false, leyo: true, motivo: previa.rechazo ?? "No se encontró ninguna declaración de ICA en el archivo." };
  const anterior = await ausentesUltimaConfirmadaIca(prisma, municipioId);
  const ausentes = proponerAusentesIca(estadoDesdeLecturaIca(previa.declaracion, previa.periodo), anterior);
  const evaluacion = ausentes.length > 0 ? evaluarLecturaIca(lectura, { ...contextoCompleto, ausentes }) : previa;
  return { ok: true, cruda: leida.cruda, modelo: leida.modelo, evaluacion, declaracion: evaluacion.declaracion!, mesFinal };
}

/** La cabecera leída de una declaración, como se guarda. */
function datosCabeceraLeidaIca(d: DeclaracionLeidaIca) {
  const fecha = (iso: string | null | undefined) => (iso ? fechaCalendarioPrisma(iso) : null);
  return {
    clase: d.clase,
    tipo: d.tipo,
    numero: d.numero,
    numeroCorregido: d.numeroCorregido,
    establecimiento: d.establecimiento,
    presentada: d.presentada,
    borrador: d.borrador,
    entidadLeida: d.entidad,
    nitLeido: d.nit,
    dvLeido: d.dv,
    razonSocial: d.razonSocial,
    fechaPresentacion: fecha(d.fechaPresentacion?.iso),
    fechaLimiteLeida: fecha(d.fechaLimite?.iso),
  };
}

/** Un renglón leído, como se guarda. */
function datosCampoLeidoIca(c: DeclaracionLeidaIca["campos"][number]) {
  return {
    orden: c.orden,
    renglon: c.renglon,
    rotulo: c.rotulo,
    columna: c.columna,
    seccion: c.seccion,
    valorTexto: c.valorTexto,
    valor: c.valor == null ? null : c.valor.toFixed(2),
    campo: c.campo,
    origenCampo: c.origenCampo,
    llave: c.llave,
  };
}

/**
 * Lee UN archivo de un municipio del cargue (la pantalla los manda de a uno, dos a la vez): tipo y
 * tamaño, huella, lectura con IA, controles, original al almacén y declaración «por confirmar» con
 * sus campos. Un rechazo (soporte de pago, otro documento, otro contribuyente, archivo repetido
 * o que no se pudo leer) no guarda nada.
 */
export async function importarDeclaracionIca(formData: FormData): Promise<ResultadoImportacionIca> {
  const cargueId = Number(formData.get("cargueId"));
  const municipioId = Number(formData.get("municipioId"));
  if (!Number.isSafeInteger(cargueId) || cargueId <= 0) return { ok: false, message: "Cargue inválido." };
  if (!Number.isSafeInteger(municipioId) || municipioId <= 0) return { ok: false, message: "Elige el municipio." };
  const acceso = await cargueConAlcanceIca(cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { ok: false, message: "Elige un PDF o una imagen de la declaración." };
  // Antes de leerlo: ningún tipo admitido pasa de 10 MB.
  if (archivo.size > MAX_BYTES_PDF_FORMULARIO) return { ok: false, message: `${archivo.name}: supera 10 MB.` };
  const bytes = Buffer.from(await archivo.arrayBuffer());
  const rechazoArchivo = motivoRechazoArchivoIca(bytes, archivo.name);
  if (rechazoArchivo) return { ok: false, message: `${archivo.name}: ${rechazoArchivo}` };
  const tipo = tipoArchivoFormulario(bytes)!;
  const huella = createHash("sha256").update(bytes).digest("hex");

  let claveSubida: string | null = null;
  try {
    const delCargue = await prisma.cargueIcaMunicipio.findUnique({
      where: { cargueId_municipioId: { cargueId, municipioId } },
      select: { periodicidad: true, estado: true, municipio: { select: { nombre: true, departamento: true, clase: true } } },
    });
    if (!delCargue || delCargue.estado !== "activo" || !esPeriodicidadIca(delCargue.periodicidad)) {
      return { ok: false, message: `${archivo.name}: el municipio no está en el cargue. Vuelve a abrir «Agregar documentos».` };
    }
    const periodicidad = delCargue.periodicidad;
    const municipio = { nombre: delCargue.municipio.nombre, departamento: delCargue.municipio.departamento };
    // La clase del municipio (confirmada al abrir «Agregar documentos»): avisa si el formulario dice otra.
    // La declaración guarda la que se leyó del formulario, como la periodicidad.
    const claseElegida = esClaseMunicipioIca(delCargue.municipio.clase) ? delCargue.municipio.clase : null;
    const repetido = await dondeEstaCargado(cargue.clienteId, municipioId, huella);
    if (repetido) return { ok: false, message: `${archivo.name}: ${repetido}` };
    if (!(await iaDisponible())) return { ok: false, message: `${archivo.name}: no se pudo leer. La lectura con IA no está disponible: revisa la conexión de Anthropic.` };

    const user = await getCurrentUser();
    const leido = await leerArchivoDeclaracionIca({
      cargue,
      municipioId,
      municipio,
      periodicidad,
      claseElegida,
      nombreArchivo: archivo.name,
      archivo: { base64: bytes.toString("base64"), mime: tipo.mime },
      user,
    });
    if (!leido.ok) {
      return { ok: false, message: `${archivo.name}: ${leido.leyo ? leido.motivo : `no se pudo leer (${leido.motivo}). Vuelve a intentarlo o súbelo como imagen.`}` };
    }
    const { evaluacion, mesFinal } = leido;
    const d = leido.declaracion;
    const leida = { cruda: leido.cruda, modelo: leido.modelo };

    if (almacenamientoDisponible()) {
      // El año del cargue: mientras está por confirmar, la declaración cuelga del año en que se cargó.
      claveSubida = claveObjetoFormulario(cargue.clienteId, cargue.anio, huella, "autoreteica", tipo.extension);
      await subirObjeto({ key: claveSubida, cuerpo: bytes, contentType: tipo.mime });
    }
    const declaracion = await prisma.declaracionIcaCargada.create({
      data: {
        clienteId: cargue.clienteId,
        municipioId,
        anio: cargue.anio,
        mesFinal,
        periodicidad: evaluacion.periodo.periodicidad ?? periodicidad,
        ...datosCabeceraLeidaIca(d),
        estado: "por_confirmar",
        nombreArchivo: archivo.name,
        tipoArchivo: tipo.esImagen ? "imagen" : "pdf",
        claveObjeto: claveSubida,
        huellaSha256: huella,
        tamanoBytes: archivo.size,
        lecturaJson: leida.cruda as unknown as Prisma.InputJsonValue,
        modeloLectura: leida.modelo,
        controlesJson: controlesParaGuardar(evaluacion) as unknown as Prisma.InputJsonValue,
        cargueOrigenId: cargue.id,
        cargadoPor: user?.name ?? null,
        cargadoPorId: user?.id ?? null,
        campos: { create: d.campos.map(datosCampoLeidoIca) },
      },
      select: { id: true },
    });
    claveSubida = null; // ya es de la declaración: no se borra si algo falla después

    const pendientes = cuantosImpidenConfirmar(evaluacion.controles);
    const periodo = mesFinal == null ? "período por definir" : etiquetaMesFinal(evaluacion.periodo.periodicidad ?? periodicidad, mesFinal);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "IMPORTÓ DECLARACIÓN ICA",
      entity: `AutoReteICA · ${cargue.nombreCliente} · ${municipio.nombre} · ${periodo} ${cargue.anio}`,
      detail: `${archivo.name}${tipo.esImagen ? ` (imagen ${tipo.nombre})` : ""} · leído con ${leida.modelo}${pendientes ? ` · ${pendientes} control(es) por resolver` : ""}${almacenamientoDisponible() ? "" : " · sin original (almacén no disponible)"}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return {
      ok: true,
      declaracionId: declaracion.id,
      pendientes,
      message: `${archivo.name}: ${municipio.nombre} · ${periodo}${pendientes ? `, con ${pendientes} punto(s) por resolver antes de confirmar` : ""}. Queda por confirmar.`,
    };
  } catch (e) {
    if (claveSubida) await eliminarObjeto(claveSubida).catch((err) => registrarError("importarDeclaracionIca: limpiar original", err));
    return { ok: false, message: `${archivo.name}: ${mensajeErrorIA("importarDeclaracionIca", e)}` };
  }
}


// =============================================================================================
// Revisar, confirmar, pasar a otro municipio y descartar (Fase 3)
// =============================================================================================

/** La declaración cambió de estado mientras se revisaba: deshace la transacción. */
class DeclaracionCambio extends Error {}

const MENSAJE_CAMBIO = "La declaración cambió mientras tanto. Recarga la página.";

const etiquetaPeriodo = (mesFinal: number | null, periodicidad: string | null) =>
  mesFinal == null ? "período por definir" : esPeriodicidadIca(periodicidad) ? etiquetaMesFinal(periodicidad, mesFinal) : nombreMes(mesFinal);

const entidadDeclaracion = (nombreCliente: string, municipio: string, estado: EstadoRevisionIca, anio: number) =>
  `AutoReteICA · ${nombreCliente} · ${municipio} · ${etiquetaPeriodo(estado.cabecera.mesFinal, estado.cabecera.periodicidad)} ${anio}`;

const listaY = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}` : (xs[0] ?? ""));

/** El cargue (con alcance de escritura y `impuestos:cargar`) y la revisión de una declaración suya. */
async function revisionConAlcance(cargueId: number, declaracionId: number) {
  const acceso = await cargueConAlcanceIca(cargueId, "impuestos:cargar");
  if (!acceso.ok) return acceso;
  const r = await revisionServidorIca(prisma, acceso.cargue, declaracionId);
  if (!r) return { ok: false as const, message: "La declaración ya no existe o no es de este cargue. Recarga la página." };
  return { ok: true as const, cargue: acceso.cargue, r };
}

/**
 * Aplica los cambios de la pantalla sobre el estado del servidor. Corregir un valor leído, escribir uno
 * que no se leyó o cambiar el año o el período exige además `impuestos:editar` (como en Retención).
 */
async function aplicarConPermiso(r: RevisionServidorIca, cambios: CambiosRevisionIca, clienteId: number) {
  const aplicado = aplicarCambiosRevisionIca(r.estado, cambios, r.propuestas);
  if (!aplicado.ok) return aplicado;
  const motivos = cambiosQueExigenEditarIca(r.guardado, aplicado.estado);
  if (motivos.length > 0) {
    const editar = await autorizarAutoreteica("impuestos:editar", { clientId: clienteId, modo: "escritura" });
    if (!editar.ok) return { ok: false as const, message: `Cambiar ${listaY(motivos)} exige el permiso para corregir impuestos: pídele a quien lo tenga que haga la corrección.` };
  }
  return { ok: true as const, estado: aplicado.estado, motivos };
}

/** La cabecera, lo que no viene, el cálculo de la base gravable y lo corregido a mano, como columnas de la declaración. */
function datosRevision(r: RevisionServidorIca, estado: EstadoRevisionIca, controles: ReturnType<typeof controlesRevisionIca>) {
  const c = estado.cabecera;
  const fecha = (iso: string | null | undefined) => (iso ? fechaCalendarioPrisma(iso) : null);
  const correcciones = correccionesAManoIca(r.leida, estado);
  return {
    mesFinal: c.mesFinal,
    periodicidad: c.periodicidad,
    clase: c.clase,
    tipo: c.tipo,
    numero: c.numero,
    numeroCorregido: c.numeroCorregido,
    establecimiento: c.establecimiento,
    fechaPresentacion: fecha(c.fechaPresentacion?.iso),
    fechaPago: fecha(c.fechaPago),
    // El tipo solo de las sanciones con valor: el de una sanción en 0 no dice nada.
    ...columnasTiposSancionIca(tiposSancionVigentesIca(estado.renglones, c.tiposSancion)),
    camposAusentes: estado.ausentes as unknown as Prisma.InputJsonValue,
    baseCalculada: (baseCalculadaParaGuardarIca(estado.renglones, estado.baseCalculada) as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
    // La explicación solo cuenta mientras la suma no cuadre.
    explicacionSuma: controles.suma && !controles.suma.cuadra ? estado.explicacionSuma : null,
    corregidoAMano: hayCorreccionesIca(correcciones) ? (correcciones as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    controlesJson: controlesJsonRevisionIca(r.indice, r.periodoLeido, estado, controles) as unknown as Prisma.InputJsonValue,
  };
}

/** Escribe los renglones: los leídos que cambiaron y, de nuevo, los valores escritos a mano. */
async function escribirRenglones(tx: TransactionClient, r: RevisionServidorIca, estado: EstadoRevisionIca) {
  const d = r.declaracion;
  const guardados = new Map(d.campos.filter((c) => !c.digitado).map((c) => [c.orden, c]));
  for (const x of estado.renglones) {
    if (x.digitado) continue;
    const g = guardados.get(x.orden);
    if (!g) continue;
    const valor = x.valor == null ? null : x.valor.toFixed(2);
    const igual =
      g.campo === x.campo && g.origenCampo === x.origenCampo && g.valorTexto === x.valorTexto && g.corregido === x.corregido && (g.valor == null ? null : g.valor.toFixed(2)) === valor;
    if (igual) continue;
    await tx.campoDeclaracionIca.update({ where: { id: g.id }, data: { campo: x.campo, origenCampo: x.origenCampo, valorTexto: x.valorTexto, valor, corregido: x.corregido } });
  }
  await tx.campoDeclaracionIca.deleteMany({ where: { declaracionId: d.id, digitado: true } });
  const digitados = estado.renglones.filter((x) => x.digitado);
  if (digitados.length > 0) {
    await tx.campoDeclaracionIca.createMany({
      data: digitados.map((x) => ({
        declaracionId: d.id,
        orden: x.orden,
        rotulo: x.rotulo,
        valorTexto: x.valorTexto,
        valor: x.valor == null ? null : x.valor.toFixed(2),
        campo: x.campo,
        origenCampo: "usuario",
        llave: x.llave,
        digitado: true,
        corregido: false,
      })),
    });
  }
}

/** «base gravable calculada: 2.100.000 ÷ 4,2 por mil = $ 500.000.000», para la bitácora; null si no se calcula. */
function textoBaseCalculada(estado: EstadoRevisionIca): string | null {
  if (!estado.baseCalculada || !estado.ausentes.includes("base")) return null;
  const calculo = calcularBaseIca(estado.renglones, estado.baseCalculada);
  const filas = calculo.filas.filter((f) => f.base != null).map((f) => `${formatoPesosIca(f.valor ?? 0)} ÷ ${textoTarifaIca(f.tarifaPorMil!)} por mil`);
  return calculo.total == null ? "base gravable calculada: falta una tarifa" : `base gravable calculada: ${filas.length > 0 ? `${filas.join(" + ")} = ` : ""}$ ${formatoPesosIca(calculo.total)}`;
}

/** Qué cambió en esta revisión, para la bitácora. */
function detalleRevision(antes: EstadoRevisionIca, despues: EstadoRevisionIca, motivos: readonly string[]): string {
  const previos = new Map(antes.renglones.map((x) => [x.orden, x]));
  const clasificados = despues.renglones.filter((x) => !x.digitado && x.origenCampo === "usuario" && previos.get(x.orden)?.campo !== x.campo).length;
  const partes = [
    clasificados > 0 ? `${clasificados} renglón(es) clasificados a mano` : null,
    motivos.length > 0 ? `corrigió ${listaY(motivos)}` : null,
    despues.ausentes.length > 0 ? `«No viene»: ${despues.ausentes.map((k) => definicionCampoIca(k).numero).join(", ")}` : null,
    textoBaseCalculada(despues),
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(" · ") : "sin cambios en los renglones";
}

/** Cada cuánto queda en la bitácora el guardado de una revisión (se guarda sola mientras se revisa). */
const MINUTOS_ENTRE_AUDITORIAS_GUARDADO_ICA = 30;

/**
 * Guarda lo revisado sin confirmar: la clasificación, las correcciones, lo que no viene y la cabecera.
 * «Revisar» la llama sola unos segundos después de cada cambio, así que:
 *   · la bitácora lo anota una vez cada 30 minutos por persona y declaración (con lo cambiado frente a
 *     lo leído), salvo los cambios que piden el permiso para corregir, que se anotan siempre;
 *   · no revalida la ruta: hacerlo volvería a pintar «Revisar» mientras se escribe. Las demás
 *     pantallas del cargue se arman al abrirlas.
 */
export async function guardarRevisionDeclaracionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = RevisionDeclaracionIcaSchema.safeParse({ cargueId: formData.get("cargueId"), id: formData.get("id"), cambios: formData.get("cambios") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await revisionConAlcance(parsed.data.cargueId, parsed.data.id);
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue, r } = acceso;
    if (r.declaracion.estado !== "por_confirmar") return { ok: false, message: "Solo se revisan las declaraciones por confirmar." };
    const aplicado = await aplicarConPermiso(r, parsed.data.cambios, cargue.clienteId);
    if (!aplicado.ok) return { ok: false, message: aplicado.message };
    const { estado, motivos } = aplicado;
    const controles = controlesRevisionIca(estado, r.contexto);
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.declaracionIcaCargada.updateMany({ where: { id: r.declaracion.id, estado: "por_confirmar" }, data: datosRevision(r, estado, controles) });
      if (count === 0) throw new DeclaracionCambio();
      await escribirRenglones(tx, r, estado);
    }, OPCIONES_TRANSACCION);
    const user = await getCurrentUser();
    const quien = user?.name ?? "Sistema";
    const accion = "GUARDÓ REVISIÓN DE DECLARACIÓN ICA";
    const entidad = entidadDeclaracion(cargue.nombreCliente, r.declaracion.municipio.nombre, estado, cargue.anio);
    const desde = new Date(Date.now() - MINUTOS_ENTRE_AUDITORIAS_GUARDADO_ICA * 60_000);
    const reciente =
      motivos.length === 0 &&
      (await prisma.auditEntry.findFirst({ where: { clientId: cargue.clienteId, action: accion, entity: entidad, user: quien, createdAt: { gte: desde } }, select: { id: true } })) != null;
    if (!reciente) {
      await logAudit({
        user: quien,
        action: accion,
        entity: entidad,
        detail: `${r.declaracion.nombreArchivo} · ${detalleRevision(r.leida, estado, motivos)}`,
        clientId: cargue.clienteId,
      });
    }
    const pendientes = impidenConfirmarIca(controles.controles).length;
    return { ok: true, message: pendientes ? `Revisión guardada. Quedan ${pendientes} punto(s) por resolver antes de confirmar.` : "Revisión guardada: ya se puede confirmar." };
  } catch (e) {
    if (e instanceof DeclaracionCambio) return { ok: false, message: MENSAJE_CAMBIO };
    return { ok: false, message: mensajeErrorBD("guardarRevisionDeclaracionIca", e) };
  }
}

/** Qué hace la confirmación con la homologación del municipio (todas las suyas: la columna se compara por su número). */
async function planDeHomologacion(municipioId: number, estado: EstadoRevisionIca): Promise<PlanHomologacionIca> {
  const renglones = estado.renglones.filter((x) => !x.digitado);
  const existentes = await prisma.homologacionCampoIca.findMany({
    where: { municipioId },
    select: { id: true, llave: true, campo: true },
  });
  return planHomologacionIca(renglones, existentes);
}

type Usuario = Awaited<ReturnType<typeof getCurrentUser>>;

/**
 * Confirma en una transacción: la cabecera, las sumas de cada campo (D7), el estado con quién y cuándo,
 * los renglones y la homologación del municipio (crea las nuevas, suma un uso a las iguales y, si el
 * usuario lo eligió, actualiza las que estaban en otro campo).
 */
async function confirmarEnBD(
  r: RevisionServidorIca,
  estado: EstadoRevisionIca,
  controles: ReturnType<typeof controlesRevisionIca>,
  plan: PlanHomologacionIca,
  actualizar: boolean,
  user: Usuario,
) {
  const ahora = new Date();
  const quien = user?.name ?? null;
  const municipioId = r.declaracion.municipioId;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.declaracionIcaCargada.updateMany({
      where: { id: r.declaracion.id, estado: "por_confirmar" },
      data: { ...datosRevision(r, estado, controles), ...materializarCamposIca(estado), estado: "confirmado", confirmadoPor: quien, confirmadoPorId: user?.id ?? null, confirmadoEn: ahora },
    });
    if (count === 0) throw new DeclaracionCambio();
    await escribirRenglones(tx, r, estado);
    if (plan.nuevas.length > 0) {
      await tx.homologacionCampoIca.createMany({
        data: plan.nuevas.flatMap((x) => (x.campo == null ? [] : [{
          municipioId,
          llave: x.llave,
          rotulo: x.rotulo,
          columna: x.columna,
          renglonVisto: x.renglon,
          campo: x.campo,
          origen: "confirmacion",
          usos: 1,
          ultimoUsoEn: ahora,
          actualizadoPor: quien,
        }])),
        skipDuplicates: true,
      });
    }
    // Una reabierta ya sumó sus usos la primera vez que se confirmó: no se cuentan dos veces.
    const yaContada = r.declaracion.reabiertaEn != null;
    for (const i of plan.iguales) {
      await tx.homologacionCampoIca.update({
        where: { id: i.id },
        data: { ...(yaContada ? {} : { usos: { increment: 1 } }), ultimoUsoEn: ahora, renglonVisto: i.renglon.renglon },
      });
    }
    if (actualizar) {
      for (const c of plan.conflictos) {
        await tx.homologacionCampoIca.update({
          where: { id: c.id },
          data: { campo: c.campoDocumento, origen: "confirmacion", usos: { increment: 1 }, ultimoUsoEn: ahora, renglonVisto: c.renglon, actualizadoPor: quien },
        });
      }
    }
  }, OPCIONES_TRANSACCION);
}

/** Bitácora de una confirmación y, si se actualizó, de la homologación. */
async function auditarConfirmacion(args: {
  user: Usuario;
  cargue: CargueParaRevisarIca;
  r: RevisionServidorIca;
  estado: EstadoRevisionIca;
  plan: PlanHomologacionIca;
  actualizar: boolean;
  relacion: string | null;
  enBloque: boolean;
}) {
  const { user, cargue, r, estado, plan, actualizar, relacion, enBloque } = args;
  const total = materializarCamposIca(estado).totalAPagar;
  const homologacion = [
    plan.nuevas.length ? `${plan.nuevas.length} homologación(es) nueva(s)` : null,
    plan.iguales.length ? `${plan.iguales.length} ya homologada(s)` : null,
    plan.conflictos.length ? `${plan.conflictos.length} en otro campo: ${actualizar ? "se actualizó la homologación" : "solo este documento"}` : null,
  ].filter(Boolean);
  await logAudit({
    user: user?.name ?? "Sistema",
    action: "CONFIRMÓ DECLARACIÓN ICA",
    entity: entidadDeclaracion(cargue.nombreCliente, r.declaracion.municipio.nombre, estado, cargue.anio),
    detail: [
      r.declaracion.nombreArchivo,
      total == null ? "total a pagar: no viene" : `total a pagar $ ${formatoPesosIca(Number(total))}`,
      textoBaseCalculada(estado),
      relacion === "correccion" ? "corrección de la ya confirmada" : relacion === "establecimiento" ? `otro establecimiento (${estado.cabecera.establecimiento ?? "sin nombre"})` : null,
      homologacion.length ? homologacion.join(", ") : null,
      enBloque ? "confirmada en bloque" : null,
    ]
      .filter(Boolean)
      .join(" · "),
    clientId: cargue.clienteId,
  });
  if (actualizar && plan.conflictos.length > 0) {
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ACTUALIZÓ HOMOLOGACIÓN ICA",
      entity: `Homologación ICA · ${r.declaracion.municipio.nombre}`,
      detail: plan.conflictos.map((c) => mensajeConflictoHomologacionIca(c)).join(" "),
      clientId: cargue.clienteId,
    });
  }
}

/**
 * Confirma una declaración: pasa los controles que impiden confirmar, guarda las sumas (D7) y la
 * homologación. Si un rótulo ya estaba homologado a otro campo, o ya hay una confirmada del mismo
 * municipio y período, devuelve la pregunta y no confirma hasta tener la respuesta.
 */
export async function confirmarDeclaracionIca(_prev: ResultadoConfirmacionIca, formData: FormData): Promise<ResultadoConfirmacionIca> {
  const parsed = ConfirmarDeclaracionIcaSchema.safeParse({
    cargueId: formData.get("cargueId"),
    id: formData.get("id"),
    cambios: formData.get("cambios"),
    conflictos: formData.get("conflictos") ?? "",
    relacion: formData.get("relacion") ?? "",
    establecimiento: formData.get("establecimiento") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await revisionConAlcance(parsed.data.cargueId, parsed.data.id);
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue, r } = acceso;
    if (r.declaracion.estado !== "por_confirmar") return { ok: false, message: "Esta declaración ya no está por confirmar. Recarga la página." };
    const aplicado = await aplicarConPermiso(r, parsed.data.cambios, cargue.clienteId);
    if (!aplicado.ok) return { ok: false, message: aplicado.message };
    let estado = aplicado.estado;

    // Ya hay una confirmada del mismo municipio y período: ¿corrección u otro establecimiento?
    const confirmadas = otrasDelPeriodoIca(estado, r.contexto.otras).filter((o) => o.estado === "confirmado");
    const relacion = relacionConConfirmadasIca(estado.cabecera, confirmadas);
    let relacionFinal: string | null = relacion === "ninguna" ? null : relacion;
    if (relacion === "preguntar") {
      if (!parsed.data.relacion) {
        return {
          ok: false,
          message: "Ya hay una declaración confirmada de este municipio y período: di si esta es una corrección u otro establecimiento.",
          pideRelacion: confirmadas.map((o) => ({ numero: o.numero, establecimiento: o.establecimiento })),
        };
      }
      const conRelacion = aplicarRelacionIca(estado, parsed.data.relacion, confirmadas, parsed.data.establecimiento);
      if (!conRelacion.ok) return { ok: false, message: conRelacion.message };
      estado = conRelacion.estado;
      relacionFinal = parsed.data.relacion;
    }

    const controles = controlesRevisionIca(estado, r.contexto);
    const bloqueos = impidenConfirmarIca(controles.controles);
    if (bloqueos.length > 0) {
      return {
        ok: false,
        message: bloqueos.length === 1 ? `No se puede confirmar: ${bloqueos[0]!.mensaje}` : `No se puede confirmar: hay ${bloqueos.length} puntos por resolver. ${bloqueos[0]!.mensaje}`,
      };
    }

    const plan = await planDeHomologacion(r.declaracion.municipioId, estado);
    if (plan.conflictos.length > 0 && !parsed.data.conflictos) {
      return {
        ok: false,
        message: plan.conflictos.length === 1 ? "Un rótulo ya está homologado a otro campo: elige qué hacer." : `${plan.conflictos.length} rótulos ya están homologados a otro campo: elige qué hacer.`,
        conflictos: plan.conflictos.map(({ llave, rotulo, renglon, columna, campoHomologado, campoDocumento }) => ({ llave, rotulo, renglon, columna, campoHomologado, campoDocumento })),
      };
    }
    const actualizar = parsed.data.conflictos === "actualizar";
    const user = await getCurrentUser();
    await confirmarEnBD(r, estado, controles, plan, actualizar, user);
    await auditarConfirmacion({ user, cargue, r, estado, plan, actualizar, relacion: relacionFinal, enBloque: false });
    revalidatePath(RUTA, "layout");
    revalidatePath("/config/homologacion-ica");
    return { ok: true, message: "Declaración confirmada." };
  } catch (e) {
    if (e instanceof DeclaracionCambio) return { ok: false, message: MENSAJE_CAMBIO };
    return { ok: false, message: mensajeErrorBD("confirmarDeclaracionIca", e) };
  }
}

/**
 * «Confirmar seleccionadas»: confirma, una por una, las escogidas en la lista «Por confirmar» (del
 * cliente y el año del cargue) que no tienen nada pendiente: ningún control, tampoco un aviso, ningún
 * rótulo homologado a otro campo y ninguna confirmada del mismo período por la que haya que preguntar.
 * Antes de enviar, la pantalla ya separó las que tienen controles; aquí se vuelven a calcular por si
 * algo cambió. Las demás quedan por confirmar y se dice por qué.
 */
export async function confirmarDeclaracionesIca(_prev: ResultadoConfirmacionBloqueIca, formData: FormData): Promise<ResultadoConfirmacionBloqueIca> {
  const parsed = ConfirmarDeclaracionesIcaSchema.safeParse({ cargueId: formData.get("cargueId"), ids: formData.getAll("ids") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue } = acceso;
    const pendientes = await prisma.declaracionIcaCargada.findMany({
      where: { id: { in: parsed.data.ids }, clienteId: cargue.clienteId, anio: cargue.anio, estado: "por_confirmar" },
      orderBy: [{ creadoEn: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (pendientes.length === 0) return { ok: false, message: "Las escogidas ya no están por confirmar. Recarga la página." };
    const user = await getCurrentUser();
    let confirmadas = 0;
    const noConfirmadas: NonNullable<ResultadoConfirmacionBloqueIca["noConfirmadas"]> = [];
    for (const { id } of pendientes) {
      const d = await leerDeclaracionIcaGuardada(prisma, id);
      if (!d || d.estado !== "por_confirmar") continue;
      const r = await revisionDeDeclaracionIca(prisma, cargue, d);
      const estado = r.estado;
      const fila = {
        municipio: d.municipio.nombre,
        periodo: estado.cabecera.mesFinal == null ? null : etiquetaPeriodo(estado.cabecera.mesFinal, estado.cabecera.periodicidad),
        nombreArchivo: d.nombreArchivo,
      };
      const controles = controlesRevisionIca(estado, r.contexto);
      const bloqueos = impidenConfirmarIca(controles.controles);
      if (bloqueos.length > 0) {
        noConfirmadas.push({ ...fila, motivo: bloqueos.length === 1 ? bloqueos[0]!.mensaje : `${bloqueos.length} puntos por resolver. ${bloqueos[0]!.mensaje}` });
        continue;
      }
      // Con un aviso tampoco: se confirma en «Revisar», viéndola contra su original.
      if (controles.controles.length > 0) {
        const n = controles.controles.length;
        noConfirmadas.push({ ...fila, motivo: `${n === 1 ? "Tiene un aviso" : `Tiene ${n} avisos`}: confírmala en «Revisar». ${controles.controles[0]!.mensaje}` });
        continue;
      }
      const delPeriodo = otrasDelPeriodoIca(estado, r.contexto.otras).filter((o) => o.estado === "confirmado");
      const relacion = relacionConConfirmadasIca(estado.cabecera, delPeriodo);
      if (relacion === "preguntar") {
        noConfirmadas.push({ ...fila, motivo: "Ya hay una confirmada del mismo municipio y período: confírmala en «Revisar» y di si es una corrección u otro establecimiento." });
        continue;
      }
      const plan = await planDeHomologacion(d.municipioId, estado);
      if (plan.conflictos.length > 0) {
        noConfirmadas.push({ ...fila, motivo: `${mensajeConflictoHomologacionIca(plan.conflictos[0]!)} Confírmala en «Revisar».` });
        continue;
      }
      try {
        await confirmarEnBD(r, estado, controles, plan, false, user);
      } catch (e) {
        if (e instanceof DeclaracionCambio) {
          noConfirmadas.push({ ...fila, motivo: "Cambió mientras se confirmaban las demás." });
          continue;
        }
        throw e;
      }
      confirmadas++;
      await auditarConfirmacion({ user, cargue, r, estado, plan, actualizar: false, relacion: relacion === "ninguna" ? null : relacion, enBloque: true });
    }
    revalidatePath(RUTA, "layout");
    revalidatePath("/config/homologacion-ica");
    const message =
      confirmadas === 0
        ? "Ninguna declaración estaba lista para confirmar."
        : `${confirmadas === 1 ? "1 declaración confirmada" : `${confirmadas} declaraciones confirmadas`}${noConfirmadas.length ? `; ${noConfirmadas.length} sigue(n) por confirmar` : ""}.`;
    return { ok: confirmadas > 0, message, confirmadas, noConfirmadas };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("confirmarDeclaracionesIca", e) };
  }
}

/**
 * Pasa una declaración por confirmar al municipio que la expide: lo agrega al cargue y a la
 * configuración del cliente si no estaba (origen «cargue»). Si el archivo trae las declaraciones de
 * dos municipios, toma la del nuevo. La homologación del nuevo municipio se aplica al abrir «Revisar».
 */
export async function pasarDeclaracionIcaAMunicipio(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = PasarDeclaracionIcaSchema.safeParse({ cargueId: formData.get("cargueId"), id: formData.get("id"), municipioId: formData.get("municipioId") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue } = acceso;
    const d = await leerDeclaracionIcaGuardada(prisma, parsed.data.id);
    if (!d || d.clienteId !== cargue.clienteId || d.anio !== cargue.anio) return { ok: false, message: "La declaración ya no existe o no es de este cargue. Recarga la página." };
    if (d.estado !== "por_confirmar") return { ok: false, message: "Solo se pasa a otro municipio una declaración por confirmar." };
    const destino = await prisma.municipioIca.findUnique({ where: { id: parsed.data.municipioId }, select: { id: true, nombre: true, departamento: true, activo: true } });
    if (!destino) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    if (!destino.activo) return { ok: false, message: `${nombreCompletoMunicipio(destino)} está inactivo en el catálogo: pide que lo reactiven en Configuración › Municipios ICA.` };
    if (destino.id === d.municipioId) return { ok: false, message: "La declaración ya está en ese municipio." };

    // El mismo archivo no puede quedar dos veces en el mismo municipio.
    const ya = await prisma.declaracionIcaCargada.findFirst({
      where: { clienteId: d.clienteId, huellaSha256: d.huellaSha256, municipioId: destino.id, estado: { not: "descartado" }, id: { not: d.id } },
      select: { anio: true },
    });
    if (ya) return { ok: false, message: `Ese archivo ya está cargado en ${destino.nombre} de ${ya.anio}.` };

    // Un archivo con varias declaraciones: la del municipio nuevo.
    const cruda = parsearLecturaGuardadaIca(d.lecturaJson);
    const lectura = cruda.success ? normalizarLecturaIca(cruda.data) : null;
    const indiceActual = leerControlesJsonIca(d.controlesJson).indice;
    const eleccion = lectura ? elegirDeclaracionIca(lectura, destino.nombre) : null;
    const nueva = lectura && eleccion && eleccion.indice !== indiceActual ? (lectura.declaraciones[eleccion.indice] ?? null) : null;

    const [delCliente, delCargue] = await Promise.all([
      prisma.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: d.clienteId, municipioId: destino.id } }, select: { id: true, periodicidad: true, activo: true } }),
      prisma.cargueIcaMunicipio.findUnique({ where: { cargueId_municipioId: { cargueId: cargue.id, municipioId: destino.id } }, select: { id: true, periodicidad: true, estado: true } }),
    ]);
    let periodicidad: PeriodicidadIca = "Mensual";
    for (const p of [delCargue?.periodicidad, delCliente?.periodicidad, d.periodicidad]) {
      if (esPeriodicidadIca(p)) {
        periodicidad = p;
        break;
      }
    }
    const user = await getCurrentUser();

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.declaracionIcaCargada.updateMany({
        where: { id: d.id, estado: "por_confirmar", municipioId: d.municipioId },
        data: {
          municipioId: destino.id,
          ...(nueva && eleccion
            ? {
                entidadLeida: nueva.entidad,
                nitLeido: nueva.nit,
                dvLeido: nueva.dv,
                razonSocial: nueva.razonSocial,
                clase: nueva.clase,
                tipo: nueva.tipo,
                numero: nueva.numero,
                numeroCorregido: nueva.numeroCorregido,
                establecimiento: nueva.establecimiento,
                presentada: nueva.presentada,
                borrador: nueva.borrador,
                fechaPresentacion: nueva.fechaPresentacion?.iso ? fechaCalendarioPrisma(nueva.fechaPresentacion.iso) : null,
                fechaLimiteLeida: nueva.fechaLimite?.iso ? fechaCalendarioPrisma(nueva.fechaLimite.iso) : null,
                camposAusentes: Prisma.DbNull,
                baseCalculada: Prisma.DbNull,
                explicacionSuma: null,
                corregidoAMano: Prisma.DbNull,
                // Otra declaración del archivo: otras sanciones, sin tipo elegido.
                ...columnasTiposSancionIca({}),
                controlesJson: { indice: eleccion.indice } as Prisma.InputJsonValue,
              }
            : {}),
        },
      });
      if (count === 0) throw new DeclaracionCambio();
      if (nueva) {
        await tx.campoDeclaracionIca.deleteMany({ where: { declaracionId: d.id } });
        await tx.campoDeclaracionIca.createMany({
          data: nueva.campos.map((c) => ({
            declaracionId: d.id,
            orden: c.orden,
            renglon: c.renglon,
            rotulo: c.rotulo,
            columna: c.columna,
            seccion: c.seccion,
            valorTexto: c.valorTexto,
            valor: c.valor == null ? null : c.valor.toFixed(2),
            campo: c.campo,
            origenCampo: c.origenCampo,
            llave: c.llave,
          })),
        });
      }
      if (!delCliente) {
        await tx.clienteMunicipioIca.create({ data: { clienteId: d.clienteId, municipioId: destino.id, periodicidad, activo: true, origen: ORIGEN_CARGUE, actualizadoPor: user?.name ?? null } });
      } else if (!delCliente.activo) {
        await tx.clienteMunicipioIca.update({ where: { id: delCliente.id }, data: { activo: true, actualizadoPor: user?.name ?? null } });
      }
      if (!delCargue) {
        await tx.cargueIcaMunicipio.create({ data: { cargueId: cargue.id, municipioId: destino.id, periodicidad, agregadoPor: user?.name ?? null } });
      } else if (delCargue.estado !== "activo") {
        await tx.cargueIcaMunicipio.update({ where: { id: delCargue.id }, data: { estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null } });
      }
    }, OPCIONES_TRANSACCION);

    // Los controles guardados, ya con el municipio nuevo (los recalcula también «Revisar»).
    const r = await revisionServidorIca(prisma, cargue, d.id);
    if (r) {
      const controles = controlesRevisionIca(r.estado, r.contexto);
      await prisma.declaracionIcaCargada.update({
        where: { id: d.id },
        data: { controlesJson: controlesJsonRevisionIca(r.indice, r.periodoLeido, r.estado, controles) as unknown as Prisma.InputJsonValue },
      });
    }

    const nombre = nombreCompletoMunicipio(destino);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "PASÓ DECLARACIÓN ICA A OTRO MUNICIPIO",
      entity: `AutoReteICA · ${cargue.nombreCliente} · ${nombre}`,
      detail: `${d.nombreArchivo}: de ${d.municipio.nombre} a ${destino.nombre}${nueva ? " · tomó la declaración de ese municipio dentro del archivo" : ""}`,
      clientId: cargue.clienteId,
    });
    if (!delCliente) {
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "AGREGÓ MUNICIPIO ICA DEL CLIENTE",
        entity: `Municipios ICA · ${nombre}`,
        detail: `${periodicidad} · al pasar una declaración desde un cargue`,
        clientId: cargue.clienteId,
      });
    }
    if (!delCargue) {
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "AGREGÓ MUNICIPIO A CARGUE AUTORETEICA",
        entity: `AutoReteICA · ${cargue.nombreCliente} · ${cargue.anio} corte ${nombreMes(cargue.mesCorte)}`,
        detail: `${nombre} (${periodicidad}) · al pasar una declaración`,
        clientId: cargue.clienteId,
      });
    }
    revalidatePath(RUTA, "layout");
    return { ok: true, message: `Declaración pasada a ${destino.nombre}${!delCargue ? ", que quedó en el cargue" : ""}.` };
  } catch (e) {
    if (e instanceof DeclaracionCambio) return { ok: false, message: MENSAJE_CAMBIO };
    return { ok: false, message: mensajeErrorBD("pasarDeclaracionIcaAMunicipio", e) };
  }
}

/**
 * «Leer de nuevo con el modelo capaz» («Revisar»): vuelve a leer el original guardado de una
 * declaración por confirmar, solo con el modelo capaz (la lectura es determinista: repetir el rápido
 * daría lo mismo), y reemplaza su lectura como si se cargara de nuevo: cabecera, período, renglones con
 * la homologación de hoy, controles y modelo. Lo corregido o clasificado a mano, lo marcado «No viene»
 * y el tipo de las sanciones se pierden. Si la lectura falla o se rechaza, no cambia nada. Pide
 * `impuestos:cargar` con alcance; no se ofrece si ya se leyó con el modelo capaz.
 */
export async function releerDeclaracionIcaConModeloCapaz(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = ReleerDeclaracionIcaSchema.safeParse({ cargueId: formData.get("cargueId"), id: formData.get("id") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue } = acceso;
    const d = await prisma.declaracionIcaCargada.findUnique({
      where: { id: parsed.data.id },
      select: {
        id: true,
        clienteId: true,
        anio: true,
        estado: true,
        municipioId: true,
        periodicidad: true,
        nombreArchivo: true,
        claveObjeto: true,
        huellaSha256: true,
        tamanoBytes: true,
        modeloLectura: true,
        corregidoAMano: true,
        camposAusentes: true,
        explicacionSuma: true,
        municipio: { select: { nombre: true, departamento: true, clase: true } },
      },
    });
    if (!d || d.clienteId !== cargue.clienteId || d.anio !== cargue.anio) return { ok: false, message: "La declaración ya no existe o no es de este cargue. Recarga la página." };
    if (d.estado !== "por_confirmar") return { ok: false, message: "Solo se lee de nuevo una declaración por confirmar." };
    if (d.modeloLectura === MODELO_EXTRACCION) return { ok: false, message: `Ya se leyó con el modelo capaz (${MODELO_EXTRACCION}): leerla otra vez daría lo mismo.` };
    if (!d.claveObjeto) return { ok: false, message: "No se guardó el original de esta declaración: descártala y vuelve a cargar el archivo." };
    if (!(await iaDisponible())) return { ok: false, message: "La lectura con IA no está disponible: revisa la conexión de Anthropic." };

    const objeto = await obtenerObjeto(d.claveObjeto);
    if (!objeto) return { ok: false, message: "El original no está disponible en el almacén: descártala y vuelve a cargar el archivo." };
    const bytes = Buffer.from(objeto.cuerpo);
    if (bytes.byteLength !== d.tamanoBytes || createHash("sha256").update(bytes).digest("hex") !== d.huellaSha256) {
      registrarError("releerDeclaracionIcaConModeloCapaz: integridad", new Error(`El objeto de la declaración de ICA ${d.id} no coincide con su huella.`));
      return { ok: false, message: "El original no supera la verificación de integridad: descártala y vuelve a cargar el archivo." };
    }
    const tipo = tipoArchivoFormulario(bytes);
    if (!tipo) return { ok: false, message: "El original guardado no es un PDF ni una imagen: descártala y vuelve a cargar el archivo." };

    // La periodicidad con que se espera el municipio: la del cargue, la del cliente o la leída.
    const [delCargue, delCliente] = await Promise.all([
      prisma.cargueIcaMunicipio.findUnique({ where: { cargueId_municipioId: { cargueId: cargue.id, municipioId: d.municipioId } }, select: { periodicidad: true } }),
      prisma.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: d.clienteId, municipioId: d.municipioId } }, select: { periodicidad: true } }),
    ]);
    let periodicidad: PeriodicidadIca = "Mensual";
    for (const x of [delCargue?.periodicidad, delCliente?.periodicidad, d.periodicidad]) {
      if (esPeriodicidadIca(x)) {
        periodicidad = x;
        break;
      }
    }
    const user = await getCurrentUser();
    const leido = await leerArchivoDeclaracionIca({
      cargue,
      municipioId: d.municipioId,
      municipio: { nombre: d.municipio.nombre, departamento: d.municipio.departamento },
      periodicidad,
      claseElegida: esClaseMunicipioIca(d.municipio.clase) ? d.municipio.clase : null,
      nombreArchivo: d.nombreArchivo,
      archivo: { base64: bytes.toString("base64"), mime: tipo.mime },
      user,
      soloCapaz: true,
      excluirId: d.id,
    });
    if (!leido.ok) {
      return {
        ok: false,
        message: leido.leyo
          ? `Con el modelo capaz el documento no sirve: ${leido.motivo} La declaración sigue como estaba.`
          : `El modelo capaz no pudo leerla (${leido.motivo}). La declaración sigue como estaba.`,
      };
    }
    const { evaluacion, mesFinal } = leido;
    const nueva = leido.declaracion;
    const teniaCambios = d.corregidoAMano != null || d.camposAusentes != null || d.explicacionSuma != null;

    await prisma.$transaction(async (tx) => {
      const { count } = await tx.declaracionIcaCargada.updateMany({
        where: { id: d.id, estado: "por_confirmar", modeloLectura: d.modeloLectura },
        data: {
          mesFinal,
          periodicidad: evaluacion.periodo.periodicidad ?? periodicidad,
          ...datosCabeceraLeidaIca(nueva),
          lecturaJson: leido.cruda as unknown as Prisma.InputJsonValue,
          modeloLectura: leido.modelo,
          controlesJson: controlesParaGuardar(evaluacion) as unknown as Prisma.InputJsonValue,
          camposAusentes: Prisma.DbNull,
          baseCalculada: Prisma.DbNull,
          explicacionSuma: null,
          corregidoAMano: Prisma.DbNull,
          ...columnasTiposSancionIca({}),
        },
      });
      if (count === 0) throw new DeclaracionCambio();
      await tx.campoDeclaracionIca.deleteMany({ where: { declaracionId: d.id } });
      await tx.campoDeclaracionIca.createMany({ data: nueva.campos.map((c) => ({ declaracionId: d.id, ...datosCampoLeidoIca(c) })) });
    }, OPCIONES_TRANSACCION);

    const pendientes = cuantosImpidenConfirmar(evaluacion.controles);
    const periodo = etiquetaPeriodo(mesFinal, evaluacion.periodo.periodicidad ?? periodicidad);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "LEYÓ DE NUEVO DECLARACIÓN ICA CON EL MODELO CAPAZ",
      entity: `AutoReteICA · ${cargue.nombreCliente} · ${d.municipio.nombre} · ${periodo} ${cargue.anio}`,
      detail: [
        d.nombreArchivo,
        `antes leída con ${d.modeloLectura}, ahora con ${leido.modelo}`,
        pendientes ? `${pendientes} control(es) por resolver` : null,
        teniaCambios ? "se perdió lo corregido o marcado a mano" : null,
      ]
        .filter(Boolean)
        .join(" · "),
      clientId: cargue.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return {
      ok: true,
      message: `Leída de nuevo con ${leido.modelo}${pendientes ? `: ${pendientes} punto(s) por resolver antes de confirmar` : ""}.`,
    };
  } catch (e) {
    if (e instanceof DeclaracionCambio) return { ok: false, message: MENSAJE_CAMBIO };
    return { ok: false, message: mensajeErrorIA("releerDeclaracionIcaConModeloCapaz", e) };
  }
}

/**
 * Descarta una declaración: deja de contar y el archivo se puede volver a cargar. Una por confirmar la
 * descarta quien carga; una confirmada, solo quien tiene `impuestos:eliminar` (como en Retención). La
 * homologación aprendida al confirmarla se conserva.
 */
export async function descartarDeclaracionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = DescartarDeclaracionIcaSchema.safeParse({ id: formData.get("id"), motivo: formData.get("motivo") ?? "" });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const d = await prisma.declaracionIcaCargada.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, clienteId: true, estado: true, anio: true, mesFinal: true, periodicidad: true, nombreArchivo: true, municipio: { select: { nombre: true } } },
    });
    if (!d) return { ok: false, message: "La declaración ya no existe. Recarga la página." };
    const authz = await autorizarAutoreteica("impuestos:cargar", { clientId: d.clienteId, modo: "escritura" });
    if (!authz.ok) return { ok: false, message: authz.message };
    if (d.estado === "descartado") return { ok: true, message: "La declaración ya estaba descartada." };
    const confirmada = d.estado === "confirmado";
    if (confirmada) {
      const eliminar = await autorizarAutoreteica("impuestos:eliminar", { clientId: d.clienteId, modo: "escritura" });
      if (!eliminar.ok) return { ok: false, message: "Una declaración confirmada solo la descarta el senior del cliente." };
    }
    const user = await getCurrentUser();
    const { count } = await prisma.declaracionIcaCargada.updateMany({
      where: { id: d.id, estado: d.estado },
      data: { estado: "descartado", descartadoPor: user?.name ?? null, descartadoEn: new Date() },
    });
    if (count === 0) return { ok: false, message: MENSAJE_CAMBIO };
    const cliente = await prisma.client.findUnique({ where: { id: d.clienteId }, select: { name: true } });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "DESCARTÓ DECLARACIÓN ICA",
      entity: `AutoReteICA · ${cliente?.name ?? `Cliente ${d.clienteId}`} · ${d.municipio.nombre} · ${etiquetaPeriodo(d.mesFinal, d.periodicidad)} ${d.anio}`,
      detail: [d.nombreArchivo, confirmada ? "estaba confirmada" : "estaba por confirmar", parsed.data.motivo ? `motivo: ${parsed.data.motivo}` : null].filter(Boolean).join(" · "),
      clientId: d.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return { ok: true, message: "Declaración descartada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("descartarDeclaracionIca", e) };
  }
}

/**
 * «Descartar seleccionadas»: descarta las escogidas en la lista «Por confirmar» (del cliente y el año del
 * cargue), como «Descartar» en cada fila: dejan de contar y sus archivos se pueden volver a cargar. Una
 * que entretanto se confirmó o se descartó no se toca. Cada descarte queda en la bitácora.
 */
export async function descartarDeclaracionesIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = DescartarDeclaracionesIcaSchema.safeParse({ cargueId: formData.get("cargueId"), ids: formData.getAll("ids") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
    if (!acceso.ok) return { ok: false, message: acceso.message };
    const { cargue } = acceso;
    const escogidas = await prisma.declaracionIcaCargada.findMany({
      where: { id: { in: parsed.data.ids }, clienteId: cargue.clienteId, anio: cargue.anio, estado: "por_confirmar" },
      orderBy: [{ creadoEn: "asc" }, { id: "asc" }],
      select: { id: true, anio: true, mesFinal: true, periodicidad: true, nombreArchivo: true, municipio: { select: { nombre: true } } },
    });
    if (escogidas.length === 0) return { ok: false, message: "Las escogidas ya no están por confirmar. Recarga la página." };
    const user = await getCurrentUser();
    const ahora = new Date();
    let descartadas = 0;
    // Una por una y sin transacción larga: cada una solo si sigue por confirmar.
    for (const d of escogidas) {
      const { count } = await prisma.declaracionIcaCargada.updateMany({
        where: { id: d.id, estado: "por_confirmar" },
        data: { estado: "descartado", descartadoPor: user?.name ?? null, descartadoEn: ahora },
      });
      if (count === 0) continue;
      descartadas++;
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "DESCARTÓ DECLARACIÓN ICA",
        entity: `AutoReteICA · ${cargue.nombreCliente} · ${d.municipio.nombre} · ${etiquetaPeriodo(d.mesFinal, d.periodicidad)} ${d.anio}`,
        detail: [d.nombreArchivo, "estaba por confirmar", "con «Descartar seleccionadas»"].join(" · "),
        clientId: cargue.clienteId,
      });
    }
    revalidatePath(RUTA, "layout");
    const quedaron = parsed.data.ids.length - descartadas;
    if (descartadas === 0) return { ok: false, message: "Las escogidas ya no están por confirmar. Recarga la página." };
    return {
      ok: true,
      message: `${descartadas === 1 ? "1 declaración descartada" : `${descartadas} declaraciones descartadas`}${quedaron > 0 ? `; ${quedaron === 1 ? "1 ya no estaba" : `${quedaron} ya no estaban`} por confirmar` : ""}.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("descartarDeclaracionesIca", e) };
  }
}

/**
 * Reabre una declaración confirmada: vuelve a «Por confirmar» con todo lo que tenía (la clasificación de
 * los renglones, lo escrito a mano, los «No viene» y la cabecera) para corregirla y confirmarla de nuevo,
 * sin releer el archivo. Mientras tanto no cuenta como confirmada. La reabre quien puede descartar una
 * confirmada (`impuestos:eliminar`), con un motivo; queda en la declaración y en la bitácora.
 */
export async function reabrirDeclaracionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = ReabrirDeclaracionIcaSchema.safeParse({ id: formData.get("id"), motivo: formData.get("motivo") ?? "" });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const d = await prisma.declaracionIcaCargada.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, clienteId: true, estado: true, anio: true, mesFinal: true, periodicidad: true, nombreArchivo: true, municipio: { select: { nombre: true } } },
    });
    if (!d) return { ok: false, message: "La declaración ya no existe. Recarga la página." };
    // Primero el acceso al cliente y al módulo (con su mensaje); después, el permiso para reabrir.
    const authz = await autorizarAutoreteica("impuestos:cargar", { clientId: d.clienteId, modo: "escritura" });
    if (!authz.ok) return { ok: false, message: authz.message };
    const reabrir = await autorizarAutoreteica("impuestos:eliminar", { clientId: d.clienteId, modo: "escritura" });
    if (!reabrir.ok) return { ok: false, message: "Una declaración confirmada solo la reabre el senior del cliente." };
    if (d.estado === "por_confirmar") return { ok: true, message: "La declaración ya estaba por confirmar." };
    if (d.estado !== "confirmado") return { ok: false, message: "Solo se reabre una declaración confirmada." };
    const user = await getCurrentUser();
    const { count } = await prisma.declaracionIcaCargada.updateMany({
      where: { id: d.id, estado: "confirmado" },
      data: {
        estado: "por_confirmar",
        confirmadoPor: null,
        confirmadoPorId: null,
        confirmadoEn: null,
        reabiertaPor: user?.name ?? null,
        reabiertaPorId: user?.id ?? null,
        reabiertaEn: new Date(),
        motivoReapertura: parsed.data.motivo,
      },
    });
    if (count === 0) return { ok: false, message: MENSAJE_CAMBIO };
    const cliente = await prisma.client.findUnique({ where: { id: d.clienteId }, select: { name: true } });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "REABRIÓ DECLARACIÓN ICA",
      entity: `AutoReteICA · ${cliente?.name ?? `Cliente ${d.clienteId}`} · ${d.municipio.nombre} · ${etiquetaPeriodo(d.mesFinal, d.periodicidad)} ${d.anio}`,
      detail: `${d.nombreArchivo} · motivo: ${parsed.data.motivo}`,
      clientId: d.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return { ok: true, message: "Declaración reabierta: corrígela y vuelve a confirmarla." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("reabrirDeclaracionIca", e) };
  }
}

// =============================================================================================
// Completitud: períodos sin declaración y municipios retirados del cargue (Fase 4)
// =============================================================================================

const entidadCargue = (c: { nombreCliente: string; anio: number; mesCorte: number }) =>
  `AutoReteICA · ${c.nombreCliente} · ${c.anio} corte ${nombreMes(c.mesCorte)}`;

/** El municipio en el cargue, con su periodicidad y su estado; null si no está. */
async function municipioEnCargue(cargueId: number, municipioId: number) {
  return prisma.cargueIcaMunicipio.findUnique({
    where: { cargueId_municipioId: { cargueId, municipioId } },
    select: { id: true, periodicidad: true, estado: true, motivoRetiro: true, municipio: { select: { nombre: true, departamento: true } } },
  });
}

/**
 * Registra (o reemplaza) la causal de un período sin declaración: el período cuenta como resuelto en
 * la completitud. Solo para un período esperado de un municipio activo del cargue que no tenga una
 * declaración confirmada. La causal es del cliente y del año, como las declaraciones.
 */
export async function registrarPeriodoSinDeclaracionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = PeriodoSinDeclaracionIcaSchema.safeParse({
    cargueId: formData.get("cargueId"),
    municipioId: formData.get("municipioId"),
    mesFinal: formData.get("mesFinal"),
    causal: formData.get("causal") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  const { municipioId, mesFinal, causal } = parsed.data;
  try {
    const m = await municipioEnCargue(cargue.id, municipioId);
    if (!m) return { ok: false, message: "El municipio ya no está en este cargue. Recarga la página." };
    const nombre = nombreCompletoMunicipio(m.municipio);
    if (m.estado !== "activo") return { ok: false, message: `${nombre} está retirado de este cargue: vuelve a incluirlo para registrar la causal.` };
    const periodo = etiquetaPeriodo(mesFinal, m.periodicidad);
    if (!periodosEsperados(m.periodicidad, cargue.mesCorte).some((p) => p.mesFin === mesFinal)) {
      return { ok: false, message: `${periodo} no es un período esperado de ${nombre} a este corte.` };
    }
    // Como en la completitud: cuenta la confirmada del período que no sea de otra periodicidad.
    const confirmada = await prisma.declaracionIcaCargada.findFirst({
      where: { clienteId: cargue.clienteId, municipioId, anio: cargue.anio, mesFinal, estado: "confirmado", OR: [{ periodicidad: null }, { periodicidad: m.periodicidad }] },
      select: { id: true },
    });
    if (confirmada) return { ok: false, message: `${nombre} ya tiene una declaración confirmada de ${periodo}: no necesita causal.` };

    const user = await getCurrentUser();
    const llave = { clienteId: cargue.clienteId, municipioId, anio: cargue.anio, mesFinal };
    const anterior = await prisma.periodoSinDeclaracionIca.findUnique({ where: { clienteId_municipioId_anio_mesFinal: llave }, select: { causal: true } });
    await prisma.periodoSinDeclaracionIca.upsert({
      where: { clienteId_municipioId_anio_mesFinal: llave },
      create: { ...llave, causal, registradoPor: user?.name ?? null, registradoPorId: user?.id ?? null },
      update: { causal, registradoPor: user?.name ?? null, registradoPorId: user?.id ?? null, registradoEn: new Date() },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "REGISTRÓ PERÍODO SIN DECLARACIÓN ICA",
      entity: entidadCargue(cargue),
      detail: [`${nombre} · ${periodo}`, `causal: ${causal}`, anterior ? `reemplazó la anterior: ${anterior.causal}` : null].filter(Boolean).join(" · "),
      clientId: cargue.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return { ok: true, message: "Causal registrada: el período cuenta como resuelto." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("registrarPeriodoSinDeclaracionIca", e) };
  }
}

/** Quita la causal de un período: vuelve a «falta» (o a lo que digan sus declaraciones). */
export async function quitarPeriodoSinDeclaracionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = QuitarPeriodoSinDeclaracionIcaSchema.safeParse({
    cargueId: formData.get("cargueId"),
    municipioId: formData.get("municipioId"),
    mesFinal: formData.get("mesFinal"),
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  const { municipioId, mesFinal } = parsed.data;
  try {
    const m = await municipioEnCargue(cargue.id, municipioId);
    if (!m) return { ok: false, message: "El municipio ya no está en este cargue. Recarga la página." };
    const llave = { clienteId: cargue.clienteId, municipioId, anio: cargue.anio, mesFinal };
    const anterior = await prisma.periodoSinDeclaracionIca.findUnique({ where: { clienteId_municipioId_anio_mesFinal: llave }, select: { causal: true } });
    if (!anterior) return { ok: true, message: "Ese período ya no tenía causal." };
    await prisma.periodoSinDeclaracionIca.deleteMany({ where: llave });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "QUITÓ PERÍODO SIN DECLARACIÓN ICA",
      entity: entidadCargue(cargue),
      detail: `${nombreCompletoMunicipio(m.municipio)} · ${etiquetaPeriodo(mesFinal, m.periodicidad)} · causal: ${anterior.causal}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return { ok: true, message: "Causal quitada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarPeriodoSinDeclaracionIca", e) };
  }
}

/**
 * Retira un municipio de ESTE cargue, con su motivo: deja de esperarse, sale de los totales de la
 * completitud y se descartan sus declaraciones del año (por confirmar y confirmadas), que son del
 * cliente y el año: también salen del otro cargue del año. Si hay confirmadas, pide además
 * `impuestos:eliminar`, como descartarlas una por una. No borra las causales ni cambia la
 * configuración del cliente. Todo va en una transacción: si una declaración cambió, no se retira.
 */
export async function retirarMunicipioCargueIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = RetirarMunicipioCargueIcaSchema.safeParse({
    cargueId: formData.get("cargueId"),
    municipioId: formData.get("municipioId"),
    motivo: formData.get("motivo") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const m = await municipioEnCargue(cargue.id, parsed.data.municipioId);
    if (!m) return { ok: false, message: "El municipio ya no está en este cargue. Recarga la página." };
    const nombre = nombreCompletoMunicipio(m.municipio);
    if (m.estado !== "activo") return { ok: true, message: `${nombre} ya estaba retirado de este cargue.` };
    const declaraciones = await prisma.declaracionIcaCargada.findMany({
      where: { clienteId: cargue.clienteId, anio: cargue.anio, municipioId: parsed.data.municipioId, estado: { in: ["por_confirmar", "confirmado"] } },
      orderBy: [{ mesFinal: "asc" }, { id: "asc" }],
      select: { id: true, estado: true, anio: true, mesFinal: true, periodicidad: true, nombreArchivo: true },
    });
    const confirmadas = declaraciones.filter((d) => d.estado === "confirmado").length;
    const porConfirmar = declaraciones.length - confirmadas;
    if (confirmadas > 0) {
      const eliminar = await autorizarAutoreteica("impuestos:eliminar", { clientId: cargue.clienteId, modo: "escritura" });
      if (!eliminar.ok) {
        return {
          ok: false,
          message: `${nombre} tiene ${confirmadas === 1 ? "una declaración confirmada" : `${confirmadas} declaraciones confirmadas`}: solo el senior del cliente las descarta, y con ellas retira el municipio.`,
        };
      }
    }
    const user = await getCurrentUser();
    const ahora = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.cargueIcaMunicipio.updateMany({
          where: { id: m.id, estado: "activo" },
          data: { estado: "retirado", motivoRetiro: parsed.data.motivo, retiradoPor: user?.name ?? null, retiradoEn: ahora },
        });
        if (count === 0) throw new DeclaracionCambio();
        for (const d of declaraciones) {
          const r = await tx.declaracionIcaCargada.updateMany({
            where: { id: d.id, estado: d.estado },
            data: { estado: "descartado", descartadoPor: user?.name ?? null, descartadoEn: ahora },
          });
          if (r.count === 0) throw new DeclaracionCambio();
        }
      });
    } catch (e) {
      if (e instanceof DeclaracionCambio) return { ok: false, message: `${nombre} o alguna de sus declaraciones cambió mientras tanto. Recarga la página.` };
      throw e;
    }
    const descartadas =
      declaraciones.length === 0
        ? "no tenía declaraciones del año"
        : `se ${declaraciones.length === 1 ? "descartó 1 declaración" : `descartaron ${declaraciones.length} declaraciones`} del año (${porConfirmar} por confirmar, ${confirmadas} confirmadas)`;
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "RETIRÓ MUNICIPIO DE CARGUE AUTORETEICA",
      entity: entidadCargue(cargue),
      detail: `${nombre} (${m.periodicidad}) · motivo: ${parsed.data.motivo} · ${descartadas} · las causales y la configuración del cliente no cambian`,
      clientId: cargue.clienteId,
    });
    for (const d of declaraciones) {
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "DESCARTÓ DECLARACIÓN ICA",
        entity: `AutoReteICA · ${cargue.nombreCliente} · ${m.municipio.nombre} · ${etiquetaPeriodo(d.mesFinal, d.periodicidad)} ${d.anio}`,
        detail: [d.nombreArchivo, d.estado === "confirmado" ? "estaba confirmada" : "estaba por confirmar", `al retirar el municipio del cargue · motivo: ${parsed.data.motivo}`].join(" · "),
        clientId: cargue.clienteId,
      });
    }
    revalidatePath(RUTA, "layout");
    return {
      ok: true,
      message: `${nombre} quedó retirado de este cargue${declaraciones.length === 0 ? "" : ` y ${declaraciones.length === 1 ? "su declaración quedó descartada" : `sus ${declaraciones.length} declaraciones quedaron descartadas`}`}.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("retirarMunicipioCargueIca", e) };
  }
}

/** Vuelve a incluir en el cargue un municipio retirado: otra vez se esperan sus períodos. */
export async function volverAIncluirMunicipioCargueIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = IncluirMunicipioCargueIcaSchema.safeParse({ cargueId: formData.get("cargueId"), municipioId: formData.get("municipioId") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, "impuestos:cargar");
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const m = await municipioEnCargue(cargue.id, parsed.data.municipioId);
    if (!m) return { ok: false, message: "El municipio ya no está en este cargue. Recarga la página." };
    const nombre = nombreCompletoMunicipio(m.municipio);
    if (m.estado === "activo") return { ok: true, message: `${nombre} ya estaba incluido en este cargue.` };
    const { count } = await prisma.cargueIcaMunicipio.updateMany({
      where: { id: m.id, estado: m.estado },
      data: { estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null },
    });
    if (count === 0) return { ok: false, message: "El municipio cambió mientras tanto. Recarga la página." };
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "VOLVIÓ A INCLUIR MUNICIPIO EN CARGUE AUTORETEICA",
      entity: entidadCargue(cargue),
      detail: `${nombre} (${m.periodicidad})${m.motivoRetiro ? ` · se había retirado por: ${m.motivoRetiro}` : ""}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(RUTA, "layout");
    return { ok: true, message: `${nombre} volvió a este cargue.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("volverAIncluirMunicipioCargueIca", e) };
  }
}
