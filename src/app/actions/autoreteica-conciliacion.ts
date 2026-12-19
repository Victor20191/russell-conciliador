"use server";

// AutoReteICA · Conciliación: el auxiliar de ingresos del cargue (en dos pasos: ver las columnas y
// leerlo) y la tabla del cliente que lleva cada centro de costo, o cada ciudad que su ERP escribe con
// otro nombre, a un municipio. Todo pide `impuestos:cargar` con alcance de escritura sobre el cliente.
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { descartarArchivoBalanceTemporal, leerArchivoBalanceTemporal } from "@/lib/balance/archivo-temporal-servidor";
import { esArchivoXlsx } from "@/lib/balance/movimientos-tercero-servidor";
import { tomarCandadoTransaccion } from "@/lib/candados";
import { getCurrentUser } from "@/lib/dal";
import type { ActionState } from "@/lib/definitions";
import { mensajeErrorBD } from "@/lib/errores";
import { parseCentrosIcaWorkbook } from "@/lib/import/centros-ica";
import { avisosAuxiliarIca, cerrarAgregadoIca, filasSumadasIca, MapeoAuxiliarIcaSchema } from "@/lib/impuestos/autoreteica/auxiliar-ingresos";
import { problemaRangoAuxiliarIca, textoRangoMesesIca, type VistaPreviaAuxiliarIca } from "@/lib/impuestos/autoreteica/auxiliar-mapeo";
import { agregarArchivoAuxiliarIca, vistaPreviaAuxiliarIca } from "@/lib/impuestos/autoreteica/auxiliar-ingresos-servidor";
import { cargueConAlcanceIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import { sumarValoresIca } from "@/lib/impuestos/autoreteica/completitud";
import { llaveUbicacionIca, municipioDeTextoIca } from "@/lib/impuestos/autoreteica/conciliacion";
import { mapeoGuardadoDelClienteIca, municipiosActivosIca } from "@/lib/impuestos/autoreteica/conciliacion-servidor";
import { limpiarNombreMunicipio, nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";

const PERMISO = "impuestos:cargar";
const RUTA = "/impuestos/autoreteica";
const MAX_BYTES_TABLA = 5 * 1024 * 1024;
/** Cada renglón lleva 8 parámetros y PostgreSQL admite 65.535 por consulta. */
const RENGLONES_POR_TANDA = 5_000;
const OPCIONES_TRANSACCION = { maxWait: 10_000, timeout: 120_000 };

const primerError = (issues: { message: string }[]) => issues[0]?.message ?? "Datos inválidos.";
const enPesos = (valor: string) => formatoPesosIca(Number(valor));
const entidad = (c: { nombreCliente: string; anio: number; mesCorte: number }) => `AutoReteICA · ${c.nombreCliente} · ${c.anio} corte ${nombreMes(c.mesCorte)}`;

// ---------------------------------------------------------------------------------------------
// Auxiliar de ingresos
// ---------------------------------------------------------------------------------------------

const ArchivoSchema = z.object({ cargueId: z.number().int().positive(), archivoLoteId: z.string().uuid() });

/** Paso 1: las hojas del archivo ya subido, con sus títulos, una muestra y las columnas propuestas. */
export async function previsualizarAuxiliarIca(input: { cargueId: number; archivoLoteId: string }): Promise<ActionState & { vista?: VistaPreviaAuxiliarIca }> {
  const parsed = ArchivoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "La solicitud no es válida." };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  try {
    const usuario = await getCurrentUser();
    if (!usuario) return { ok: false, message: "Sesión no válida." };
    const temporal = await leerArchivoBalanceTemporal({ loteId: parsed.data.archivoLoteId, usuarioId: usuario.id });
    if (!temporal.ok) return temporal;
    if (!esArchivoXlsx(temporal.archivo.nombre)) return { ok: false, message: "El auxiliar debe ser un Excel .xlsx (expórtalo así desde el ERP)." };
    const vista = await vistaPreviaAuxiliarIca(temporal.archivo.contenido, await mapeoGuardadoDelClienteIca(acceso.cargue.clienteId));
    return vista ? { ok: true, vista } : { ok: false, message: "No se encontró una tabla con títulos en el archivo." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("previsualizarAuxiliarIca", e) };
  }
}

const mes = z.number().int().min(1).max(12);
const AdjuntarSchema = ArchivoSchema.extend({
  mapeo: MapeoAuxiliarIcaSchema,
  /** Los meses del archivo, si no trae fecha: los declara y los confirma quien lo adjunta. */
  meses: z.object({ mesDesde: mes, mesHasta: mes }).nullable(),
  confirmaMeses: z.boolean(),
});

/** Paso 2: lee la hoja completa y guarda los ingresos sumados por cuenta, centro, municipio y mes. */
export async function adjuntarAuxiliarIca(input: unknown): Promise<ActionState> {
  const parsed = AdjuntarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const { cargueId, archivoLoteId, mapeo, meses, confirmaMeses } = parsed.data;
  const conFecha = mapeo.fecha > 0;
  if (!conFecha && (!meses || !confirmaMeses)) return { ok: false, message: "El archivo no trae fecha: indica qué meses cubre y confírmalo." };
  const acceso = await cargueConAlcanceIca(cargueId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const usuario = await getCurrentUser();
    if (!usuario) return { ok: false, message: "Sesión no válida." };
    const temporal = await leerArchivoBalanceTemporal({ loteId: archivoLoteId, usuarioId: usuario.id });
    if (!temporal.ok) return temporal;
    const { nombre, tamano, contenido } = temporal.archivo;
    const lectura = await agregarArchivoAuxiliarIca(contenido, mapeo, cargue.anio);
    if (!lectura) return { ok: false, message: `El archivo no tiene la hoja «${mapeo.hoja}».` };
    const { agregado, titulos } = lectura;
    if (agregado.valoresIlegibles.length > 0) {
      return { ok: false, message: `Hay valores que no son números en las filas ${agregado.valoresIlegibles.join(", ")}. Revisa las columnas de los valores.` };
    }
    if (agregado.fechasIlegibles.length > 0) {
      return { ok: false, message: `No se reconoce la fecha de las filas ${agregado.fechasIlegibles.join(", ")}. Revisa la columna de la fecha.` };
    }
    const leido = cerrarAgregadoIca(agregado, mapeo.modo);
    if (leido.filas.length === 0) {
      return {
        ok: false,
        message: agregado.filasOtroAnio > 0
          ? `El archivo no trae ingresos de ${cargue.anio}: sus fechas son de otro año.`
          : "El archivo no trae ingresos: ninguna cuenta empieza por 4. Revisa la hoja y la columna de la cuenta.",
      };
    }

    const rango = conFecha ? { mesDesde: leido.mesDesde!, mesHasta: leido.mesHasta! } : meses!;
    const posteriores = leido.filas.filter((f) => f.mes != null && f.mes > cargue.mesCorte);
    const filas = leido.filas.filter((f) => f.mes == null || f.mes <= cargue.mesCorte);
    const total = sumarValoresIca(filas.map((f) => f.valor)) ?? "0.00";
    const avisos = avisosAuxiliarIca(agregado, leido, posteriores.length > 0 ? { filas: posteriores.length, valor: sumarValoresIca(posteriores.map((f) => f.valor)) ?? "0.00" } : null, enPesos);
    const filasSumadas = filasSumadasIca(agregado, leido.agrupadoras, cargue.mesCorte);
    const huella = createHash("sha256").update(Buffer.from(contenido)).digest("hex");

    const problema = await prisma.$transaction(async (tx) => {
      // Dos personas que adjuntan a la vez no pueden dejar los mismos meses dos veces.
      await tomarCandadoTransaccion(tx, `autoreteica-auxiliar:${cargue.id}`);
      const previos = await tx.auxiliarIngresoIca.findMany({ where: { cargueId: cargue.id }, select: { nombreArchivo: true, mesDesde: true, mesHasta: true } });
      const noCabe = problemaRangoAuxiliarIca(rango, cargue.mesCorte, conFecha, previos);
      if (noCabe) return noCabe;
      const { id } = await tx.auxiliarIngresoIca.create({
        data: {
          cargueId: cargue.id,
          nombreArchivo: nombre,
          huella,
          tamanoBytes: tamano,
          mapeoJson: { ...mapeo, titulos } satisfies Prisma.InputJsonValue,
          conFecha,
          mesDesde: rango.mesDesde,
          mesHasta: Math.min(rango.mesHasta, cargue.mesCorte),
          filas: filasSumadas,
          total,
          avisosJson: avisos,
          cargadoPor: usuario.name,
          cargadoPorId: usuario.id,
        },
        select: { id: true },
      });
      for (let i = 0; i < filas.length; i += RENGLONES_POR_TANDA) {
        await tx.auxiliarIngresoIcaRenglon.createMany({ data: filas.slice(i, i + RENGLONES_POR_TANDA).map((f) => ({ ...f, auxiliarId: id })) });
      }
      return null;
    }, OPCIONES_TRANSACCION);
    if (problema) return { ok: false, message: problema };

    await descartarArchivoBalanceTemporal({ loteId: archivoLoteId, usuarioId: usuario.id });
    await logAudit({
      user: usuario.name,
      action: "ADJUNTÓ AUXILIAR DE INGRESOS ICA",
      entity: entidad(cargue),
      detail: `${nombre} · ${textoRangoMesesIca(rango)}${conFecha ? "" : " (meses confirmados por quien lo adjuntó)"} · ${enPesos(total)} · ${filasSumadas.toLocaleString("es-CO")} filas`,
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return { ok: true, message: `Auxiliar adjuntado: ${enPesos(total)} de ingresos de ${textoRangoMesesIca({ ...rango, mesHasta: Math.min(rango.mesHasta, cargue.mesCorte) })}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("adjuntarAuxiliarIca", e) };
  }
}

/** Quita un archivo de ingresos del cargue. La tabla de centros del cliente se conserva. */
export async function quitarAuxiliarIca(input: { cargueId: number; auxiliarId: number }): Promise<ActionState> {
  const parsed = z.object({ cargueId: z.number().int().positive(), auxiliarId: z.number().int().positive() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "La solicitud no es válida." };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const auxiliar = await prisma.auxiliarIngresoIca.findFirst({
      where: { id: parsed.data.auxiliarId, cargueId: cargue.id },
      select: { id: true, nombreArchivo: true, mesDesde: true, mesHasta: true, total: true },
    });
    if (!auxiliar) return { ok: false, message: "El archivo ya no está en el cargue. Recarga la página." };
    await prisma.auxiliarIngresoIca.deleteMany({ where: { id: auxiliar.id } });
    const usuario = await getCurrentUser();
    await logAudit({
      user: usuario?.name ?? "Sistema",
      action: "QUITÓ AUXILIAR DE INGRESOS ICA",
      entity: entidad(cargue),
      detail: `${auxiliar.nombreArchivo} · ${textoRangoMesesIca(auxiliar)} · ${enPesos(auxiliar.total.toFixed(2))}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return { ok: true, message: "Se quitó el auxiliar del cargue." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarAuxiliarIca", e) };
  }
}

// ---------------------------------------------------------------------------------------------
// Centros de costo y ciudades del cliente
// ---------------------------------------------------------------------------------------------

const texto = (max: number) => z.string().trim().max(max);
const UbicacionSchema = z.object({
  tipo: z.enum(["centro", "municipio"]),
  /** El centro o la ciudad como viene en el archivo. */
  texto: texto(200).min(1),
  nombre: texto(200).nullable(),
  municipioId: z.number().int().positive().nullable(),
  /** El municipio escrito, si no está en el catálogo. Los dos en null = quitar la asignación. */
  municipio: texto(120).nullable(),
});
type Ubicacion = z.infer<typeof UbicacionSchema>;

const UbicacionesSchema = z.object({ cargueId: z.number().int().positive(), ubicaciones: z.array(UbicacionSchema).min(1).max(2_000) });

async function guardarUbicaciones(clienteId: number, ubicaciones: readonly Ubicacion[], usuario: string): Promise<{ guardadas: number; quitadas: number }> {
  const porLlave = new Map(ubicaciones.map((u) => [`${u.tipo}|${llaveUbicacionIca(u.texto)}`, { ...u, llave: llaveUbicacionIca(u.texto) }]));
  const validas = [...porLlave.values()].filter((u) => u.llave !== "");
  const conDestino = validas.filter((u) => u.municipioId != null || u.municipio);
  const quitadas = await prisma.$transaction(async (tx) => {
    await tomarCandadoTransaccion(tx, `autoreteica-ubicaciones:${clienteId}`);
    // Se reemplazan juntas: una consulta para todas y no una por centro.
    const { count } = await tx.ubicacionIngresoIca.deleteMany({
      where: { clienteId, OR: (["centro", "municipio"] as const).map((tipo) => ({ tipo, llave: { in: validas.filter((u) => u.tipo === tipo).map((u) => u.llave) } })) },
    });
    if (conDestino.length > 0) {
      await tx.ubicacionIngresoIca.createMany({
        data: conDestino.map((u) => ({
          clienteId,
          tipo: u.tipo,
          llave: u.llave,
          texto: u.texto,
          nombre: u.nombre,
          municipioId: u.municipioId,
          municipioTexto: u.municipioId == null ? limpiarNombreMunicipio(u.municipio) : null,
          actualizadoPor: usuario,
        })),
      });
    }
    return count;
  }, OPCIONES_TRANSACCION);
  return { guardadas: conDestino.length, quitadas: Math.max(0, quitadas - conDestino.length) };
}

/** Asigna (o quita) el municipio de uno o varios centros de costo o ciudades del cliente. */
export async function guardarUbicacionesIca(input: unknown): Promise<ActionState> {
  const parsed = UbicacionesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const usuario = await getCurrentUser();
    const { ubicaciones } = parsed.data;
    const { guardadas } = await guardarUbicaciones(cargue.clienteId, ubicaciones, usuario?.name ?? "Sistema");
    await logAudit({
      user: usuario?.name ?? "Sistema",
      action: "ASIGNÓ MUNICIPIO A CENTROS ICA",
      entity: entidad(cargue),
      detail: `${ubicaciones.slice(0, 10).map((u) => u.texto).join(", ")}${ubicaciones.length > 10 ? ` y ${ubicaciones.length - 10} más` : ""}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return { ok: true, message: guardadas === 0 ? "Se quitó la asignación." : `${guardadas} ${guardadas === 1 ? "asignación guardada" : "asignaciones guardadas"}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarUbicacionesIca", e) };
  }
}

/** Guarda la tabla de centros de costo desde un Excel. Con un error en una fila no se guarda nada. */
export async function cargarCentrosIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const cargueId = z.coerce.number().int().positive().safeParse(formData.get("cargueId"));
  if (!cargueId.success) return { ok: false, message: "La solicitud no es válida." };
  const acceso = await cargueConAlcanceIca(cargueId.data, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { ok: false, message: "Adjunta el archivo Excel (.xlsx)." };
  if (archivo.size > MAX_BYTES_TABLA) return { ok: false, message: "El archivo supera 5 MB." };
  try {
    const { filas, errores } = await parseCentrosIcaWorkbook(await archivo.arrayBuffer());
    if (errores.length > 0) {
      const primeros = errores.slice(0, 5).map((e) => (e.fila > 0 ? `Fila ${e.fila}: ${e.mensaje}` : e.mensaje));
      return { ok: false, message: `${primeros.join(" ")}${errores.length > 5 ? ` Y ${errores.length - 5} errores más.` : ""} No se guardó nada.` };
    }
    const [catalogo, delCargue] = await Promise.all([
      municipiosActivosIca(),
      prisma.cargueIcaMunicipio.findMany({ where: { cargueId: cargue.id }, select: { municipio: { select: { id: true, nombre: true, departamento: true } } } }),
    ]);
    const preferidos = delCargue.map((m) => m.municipio);
    const usuario = await getCurrentUser();
    const ubicaciones = filas.map((f): Ubicacion => {
      const municipio = municipioDeTextoIca(f.municipio, preferidos, catalogo);
      return { tipo: "centro", texto: f.centro, nombre: f.nombre, municipioId: municipio?.id ?? null, municipio: municipio ? null : f.municipio };
    });
    const { guardadas } = await guardarUbicaciones(cargue.clienteId, ubicaciones, usuario?.name ?? "Sistema");
    const fuera = [...new Set(ubicaciones.filter((u) => u.municipioId == null).map((u) => u.municipio))];
    await logAudit({
      user: usuario?.name ?? "Sistema",
      action: "CARGÓ CENTROS DE COSTO ICA",
      entity: entidad(cargue),
      detail: `${archivo.name} · ${guardadas} centros con municipio${fuera.length > 0 ? ` · ${fuera.length} municipios fuera del catálogo` : ""}`,
      clientId: cargue.clienteId,
    });
    revalidatePath(`${RUTA}/${cargue.id}`);
    return {
      ok: true,
      message: `${guardadas} centros guardados.${fuera.length > 0 ? ` No están en el catálogo de municipios: ${fuera.slice(0, 6).join(", ")}${fuera.length > 6 ? "…" : ""}.` : ""}`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cargarCentrosIca", e) };
  }
}
