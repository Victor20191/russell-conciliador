// Lista de revisiones de Impuestos · DIAN: buscador y filtros por estado, año y corte (puro).
// Busca como los listados de los módulos: cliente, NIT con o sin dígito de verificación y año.

import { anioDePeriodoModulo, coincideBusquedaModulo, type FiltroPeriodoModulo } from "@/lib/modulos/listado";
import { nitCoincide } from "@/lib/nit";
import { nombreCorte } from "@/lib/impuestos/impuestos-dian";

export type EstadoRevision = "en_proceso" | "en_firme";

export const ESTADOS_REVISION: readonly { valor: EstadoRevision; etiqueta: string }[] = [
  { valor: "en_proceso", etiqueta: "En proceso" },
  { valor: "en_firme", etiqueta: "En firme" },
];

/** Estado con que la lista rotula una revisión: la celda y el filtro comparten esta regla. */
export const estadoRevision = (r: { estado: string }): EstadoRevision => (r.estado === "en_firme" ? "en_firme" : "en_proceso");

export const etiquetaEstadoRevision = (estado: EstadoRevision) => (estado === "en_firme" ? "En firme" : "En proceso");

export function contarRevisionesPorEstado(revisiones: readonly { estado: string }[]): Record<EstadoRevision, number> {
  const conteo: Record<EstadoRevision, number> = { en_proceso: 0, en_firme: 0 };
  for (const r of revisiones) conteo[estadoRevision(r)] += 1;
  return conteo;
}

export function filtrarRevisiones<T extends { nombreCliente: string; nitCliente: string; anio: number; estado: string }>(
  revisiones: readonly T[],
  busqueda: string,
  estado: EstadoRevision | null,
): T[] {
  return revisiones.filter(
    (r) =>
      (!estado || estadoRevision(r) === estado) &&
      (coincideBusquedaModulo({ archivoNombre: null, clienteNombre: r.nombreCliente, clienteNit: r.nitCliente, periodo: String(r.anio) }, busqueda) ||
        nitCoincide(busqueda, r.nitCliente)),
  );
}

type ConCorte = { anio: number; mesCorte: number };

/** El corte de una revisión como período «2026-09», el mismo valor con que filtran los listados de los módulos. */
export const periodoDeRevision = (r: ConCorte): string => `${r.anio}-${String(r.mesCorte).padStart(2, "0")}`;

/** Deja las revisiones del año y del corte pedidos (`null` = sin filtrar por ese dato). */
export function filtrarRevisionesPorPeriodo<T extends ConCorte>(revisiones: readonly T[], filtro: FiltroPeriodoModulo): T[] {
  if (!filtro.anio && !filtro.periodo) return [...revisiones];
  return revisiones.filter((r) => {
    const periodo = periodoDeRevision(r);
    return (!filtro.anio || anioDePeriodoModulo(periodo) === filtro.anio) && (!filtro.periodo || periodo === filtro.periodo);
  });
}

/**
 * Años y cortes que hay en la lista, del más reciente al más antiguo; los cortes, solo los del año
 * elegido. El corte se rotula como en la tabla: «Precierre · 30 de septiembre de 2026».
 */
export function opcionesPeriodoRevisiones(
  revisiones: readonly ConCorte[],
  anio: string | null,
): { anios: string[]; cortes: { valor: string; etiqueta: string }[] } {
  const cortes = new Map<string, ConCorte>();
  for (const r of revisiones) cortes.set(periodoDeRevision(r), r);
  const periodos = [...cortes.keys()].sort((a, b) => b.localeCompare(a));
  return {
    anios: [...new Set(periodos.map(anioDePeriodoModulo))],
    cortes: periodos
      .filter((p) => !anio || anioDePeriodoModulo(p) === anio)
      .map((p) => {
        const r = cortes.get(p)!;
        return { valor: p, etiqueta: nombreCorte(r.anio, r.mesCorte) };
      }),
  };
}
