// Estado de un cargue de AutoReteICA en el listado (/impuestos/autoreteica). El cargue todavía no
// tiene cierre en firme: el estado sale de su completitud, como avanza el trabajo. Primero se cargan
// los documentos, luego se confirman y al final el cargue queda completo.

import type { CargueIcaResumen } from "./pantalla";

export type EstadoCargueIca = "sin_documentos" | "faltan" | "por_confirmar" | "completo";

/** En el orden en que avanza un cargue: así salen en el filtro. */
export const ESTADOS_CARGUE_ICA: readonly { valor: EstadoCargueIca; etiqueta: string }[] = [
  { valor: "sin_documentos", etiqueta: "Sin documentos" },
  { valor: "faltan", etiqueta: "Faltan períodos" },
  { valor: "por_confirmar", etiqueta: "Por confirmar" },
  { valor: "completo", etiqueta: "Completo" },
];

type DatosEstado = Pick<CargueIcaResumen, "documentos" | "esperados" | "completos" | "periodosPorConfirmar">;

/**
 * El estado con que la lista rotula un cargue; la celda y el filtro comparten esta regla.
 * - Sin documentos: el cliente no tiene declaraciones del año ni causales que resuelvan un período.
 * - Faltan períodos: algún período esperado no tiene declaración ni causal, aunque haya otros por confirmar.
 * - Por confirmar: todos tienen algo, pero alguno solo tiene declaraciones por confirmar.
 * - Completo: todos los períodos esperados hasta el corte están resueltos.
 */
export function estadoCargueIca(c: DatosEstado): EstadoCargueIca {
  if (c.documentos === 0 && c.completos === 0) return "sin_documentos";
  if (c.completos + c.periodosPorConfirmar < c.esperados) return "faltan";
  if (c.periodosPorConfirmar > 0) return "por_confirmar";
  return "completo";
}

export const etiquetaEstadoCargueIca = (estado: EstadoCargueIca): string =>
  ESTADOS_CARGUE_ICA.find((e) => e.valor === estado)?.etiqueta ?? estado;

export function contarCarguesIcaPorEstado(cargues: readonly DatosEstado[]): Record<EstadoCargueIca, number> {
  const conteo: Record<EstadoCargueIca, number> = { sin_documentos: 0, faltan: 0, por_confirmar: 0, completo: 0 };
  for (const c of cargues) conteo[estadoCargueIca(c)] += 1;
  return conteo;
}

export function filtrarCarguesIcaPorEstado<T extends DatosEstado>(cargues: readonly T[], estado: EstadoCargueIca | null): T[] {
  return estado ? cargues.filter((c) => estadoCargueIca(c) === estado) : [...cargues];
}
