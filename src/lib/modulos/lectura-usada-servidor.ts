import "server-only";

// «Leído con …» de borradores y cargues: busca las versiones de patrón y los formatos propios y arma
// el texto con `textoLecturaUsada`. En bloque, para las listas: una consulta por tabla.
import prisma from "@/lib/prisma";
import { leerPropuestaFormatoManualDeLote } from "./formatos-manuales";
import { leerPropuestaPatronDeLote } from "./patrones/propuesta-lote";
import { datosCorreccionDeLote } from "./correccion-lectura";
import { textoLecturaUsada } from "./lectura-usada";

export type EntradaLecturaUsada = {
  origen: string | null;
  patronVersionId: number | null;
  patronCoincidencia: number | null;
  /** Solo el borrador: su spec dice qué formato propio se usó y si se configuró en la carga. */
  specLote?: unknown;
  /** Solo el cargue: el formato propio que anotó al confirmarse. */
  formatoManualId?: number | null;
};

const comoObjeto = (v: unknown) => (v != null && typeof v === "object" ? (v as Record<string, unknown>) : null);

/** El texto de «Leído con» de cada entrada, en el mismo orden (`null` si no hay nada que decir). */
export async function lecturasUsadas(entradas: readonly EntradaLecturaUsada[]): Promise<(string | null)[]> {
  const formatoDe = entradas.map((e) => {
    if (e.formatoManualId != null) return e.formatoManualId;
    const propuesta = e.specLote !== undefined ? leerPropuestaFormatoManualDeLote(e.specLote) : null;
    return propuesta?.formatoUsadoId ?? propuesta?.perfilLegadoId ?? null;
  });
  const idsVersion = [...new Set(entradas.flatMap((e) => (e.patronVersionId != null ? [e.patronVersionId] : [])))];
  const idsFormato = [...new Set(formatoDe.flatMap((id) => (id != null ? [id] : [])))];
  const [versiones, formatos] = await Promise.all([
    idsVersion.length
      ? prisma.versionPatronArchivoModulo.findMany({ where: { id: { in: idsVersion } }, select: { id: true, version: true, erp: { select: { name: true } } } })
      : Promise.resolve([]),
    idsFormato.length
      ? prisma.perfilCargaModulo.findMany({ where: { id: { in: idsFormato } }, select: { id: true, archivoEjemplo: true } })
      : Promise.resolve([]),
  ]);
  const versionPorId = new Map(versiones.map((v) => [v.id, v]));
  const formatoPorId = new Map(formatos.map((f) => [f.id, f]));
  return entradas.map((e, i) => {
    const version = e.patronVersionId != null ? versionPorId.get(e.patronVersionId) : undefined;
    const formatoId = formatoDe[i];
    const formato = formatoId != null ? formatoPorId.get(formatoId) : undefined;
    const spec = comoObjeto(e.specLote);
    const configuradaEnCarga = spec != null && (
      leerPropuestaPatronDeLote(spec) != null
      || typeof spec.propuestaPatronMotivo === "string"
      || datosCorreccionDeLote(spec, e.patronVersionId != null).configurada
    );
    return textoLecturaUsada({
      origen: e.origen,
      patron: e.patronVersionId == null
        ? null
        : version ? { existe: true, erpNombre: version.erp.name, version: version.version } : { existe: false },
      porcentaje: e.patronCoincidencia,
      formatoPropio: formatoId == null ? null : { archivoEjemplo: formato?.archivoEjemplo ?? null },
      configuradaEnCarga,
    });
  });
}

/** El de un solo borrador o cargue (encabezado de su página). */
export async function lecturaUsada(entrada: EntradaLecturaUsada): Promise<string | null> {
  return (await lecturasUsadas([entrada]))[0];
}
