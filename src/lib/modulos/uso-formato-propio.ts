// En qué cargues y borradores se usó un formato propio del cliente. Puro, sin BD; lo arma
// `usoFormatoPropio` para el detalle del formato en la pestaña «Formatos propios».
//
// Un formato propio es de UN cliente: «lo usa hoy» si el último cargue del cliente en el módulo se
// leyó con él. Los cargues lo anotan desde el 29/Nov/2026 (`formato_manual_id`); los anteriores se
// completaron con `npm run db:cargues:formato-propio` cuando la auditoría lo permitía.

export type CargueConFormato = {
  id: number;
  periodo: string;
  version: number;
  esOficial: boolean;
  formatoManualId: number | null;
  creadoEn: Date;
  cargadoPor: string | null;
};

export type BorradorConFormato = { loteId: string; archivoNombre: string; creadoEn: Date; formatoUsadoId: number | null };

export type UsoFormatoPropioVm = {
  /** El último cargue del cliente en el módulo se leyó con este formato. */
  loUsaHoy: boolean;
  cargues: { id: number; periodo: string; version: number; vigente: boolean; cargadoEn: string; cargadoPor: string | null }[];
  borradores: { loteId: string; archivo: string; creadoEn: string }[];
};

/**
 * @param cargues Todos los cargues del cliente en el módulo (para saber cuál es el último).
 * @param borradores Los borradores del cliente en el módulo, con el formato con que se leyeron.
 */
export function usoDeFormatoPropio(
  formatoId: number,
  cargues: readonly CargueConFormato[],
  borradores: readonly BorradorConFormato[],
): UsoFormatoPropioVm {
  const ultimo = cargues.reduce<CargueConFormato | null>((a, b) => (!a || b.creadoEn > a.creadoEn ? b : a), null);
  return {
    loUsaHoy: ultimo?.formatoManualId === formatoId,
    cargues: cargues
      .filter((c) => c.formatoManualId === formatoId)
      .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime())
      .map((c) => ({ id: c.id, periodo: c.periodo, version: c.version, vigente: c.esOficial, cargadoEn: c.creadoEn.toISOString(), cargadoPor: c.cargadoPor })),
    borradores: borradores
      .filter((b) => b.formatoUsadoId === formatoId)
      .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime())
      .map((b) => ({ loteId: b.loteId, archivo: b.archivoNombre, creadoEn: b.creadoEn.toISOString() })),
  };
}
