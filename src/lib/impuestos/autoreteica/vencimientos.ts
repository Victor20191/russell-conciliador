/**
 * AutoReteICA · calendario de vencimientos (puro, sin BD).
 *
 * El vencimiento (campo 1) es del MUNICIPIO: cada municipio publica, por periodicidad y período, una
 * fecha para cada último dígito del NIT. Un municipio puede tener las dos tablas, la mensual y la
 * bimestral. El cliente toma la fecha del calendario de su municipio con la periodicidad del
 * municipio en el cargue y el último dígito de su NIT sin el de verificación (MEDIPIEL, 811041214 → 4).
 */

import { ultimoDigitoNit } from "@/lib/impuestos/calendario";
import { esMesFinalValido, esPeriodicidadIca, etiquetaMesFinal, mesDePalabra, normalizarTextoMunicipio, periodosDelAnio, type PeriodicidadIca } from "./municipios";

/** Los dígitos en el orden en que los publican los municipios: del 1 al 9 y el 0 al final. */
export const DIGITOS_NIT_ICA = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

/**
 * El último dígito del NIT sin el de verificación (lo que va después del guion), con la misma regla
 * del calendario tributario de la DIAN; null si el NIT no trae dígitos.
 */
export function digitoVencimientoIca(nit: string | null | undefined): number | null {
  return ultimoDigitoNit(nit);
}

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"] as const;

/** «Marzo»: el nombre del mes con mayúscula inicial, para la plantilla y la pantalla. */
export function nombreMesIca(mes: number): string {
  return MESES[mes - 1] ?? `Mes ${mes}`;
}

/** Los nombres de los meses, para la lista de la plantilla. */
export const MESES_ICA: readonly string[] = MESES;

/**
 * El período como lo escribe la plantilla: «Bimestre 01 · Enero-Febrero» o «Mes 01 · Enero». Un
 * mes que no cierra un período de esa periodicidad se nombra «Mes N».
 */
export function etiquetaPeriodoCalendarioIca(periodicidad: PeriodicidadIca, mesFinal: number): string {
  if (periodicidad === "Bimestral" || !esMesFinalValido(periodicidad, mesFinal)) return etiquetaMesFinal(periodicidad, mesFinal);
  return `Mes ${String(mesFinal).padStart(2, "0")} · ${nombreMesIca(mesFinal)}`;
}

/** Todos los períodos para la lista de la plantilla: los 6 bimestres y luego los 12 meses. */
export function periodosPlantillaIca(): string[] {
  const bimestres = [2, 4, 6, 8, 10, 12].map((m) => etiquetaPeriodoCalendarioIca("Bimestral", m));
  const meses = Array.from({ length: 12 }, (_, i) => etiquetaPeriodoCalendarioIca("Mensual", i + 1));
  return [...bimestres, ...meses];
}

/**
 * La periodicidad que dice el nombre del período: «Bimestre 04 · Julio-Agosto» es bimestral; «Mes
 * 08 · Agosto» o «Agosto», mensual. Un número solo no la dice: null.
 */
export function periodicidadDelPeriodoIca(texto: string | null | undefined): PeriodicidadIca | null {
  const palabras = normalizarTextoMunicipio(texto).split(" ").filter(Boolean);
  const primera = palabras[0] ?? "";
  if (/^BIM/.test(primera)) return "Bimestral";
  if (primera === "MES" || primera === "MENSUAL") return "Mensual";
  // Solo el nombre de un mes («Agosto»): mensual. «Julio-Agosto» sin «Bimestre» trae dos meses: no se adivina.
  if (palabras.length === 1 && mesDePalabra(primera) != null) return "Mensual";
  return null;
}

/** Un período del calendario de un municipio, con la fecha de cada dígito (AAAA-MM-DD). */
export type PeriodoCalendarioIca = {
  municipioId: number;
  periodicidad: PeriodicidadIca;
  anio: number;
  mesFinal: number;
  /** Dígito (0 a 9) → fecha. Un período cargado trae los 10. */
  fechas: Record<number, string>;
};

/** Llave de un período del calendario: municipio, periodicidad, año y mes final. */
export function llavePeriodoCalendarioIca(p: { municipioId: number; periodicidad: string; anio: number; mesFinal: number }): string {
  return `${p.municipioId}|${p.periodicidad}|${p.anio}|${p.mesFinal}`;
}

/**
 * El mes en que vence el período: el año y el mes que más se repiten entre sus fechas (si dos meses
 * empatan, el primero). null sin fechas.
 */
export function mesVencimientoIca(fechas: readonly string[]): { anio: number; mes: number } | null {
  const conteo = new Map<string, number>();
  for (const f of fechas) conteo.set(f.slice(0, 7), (conteo.get(f.slice(0, 7)) ?? 0) + 1);
  let mejor: string | null = null;
  for (const [clave, n] of [...conteo].sort((a, b) => a[0].localeCompare(b[0]))) if (mejor == null || n > conteo.get(mejor)!) mejor = clave;
  if (mejor == null) return null;
  return { anio: Number(mejor.slice(0, 4)), mes: Number(mejor.slice(5, 7)) };
}

/** ¿Las fechas de dos períodos son las mismas para los 10 dígitos? */
export function mismasFechasIca(a: Record<number, string>, b: Record<number, string>): boolean {
  return DIGITOS_NIT_ICA.every((d) => a[d] === b[d]);
}

/**
 * Los calendarios ya empezados en el año (con algún período cargado) de los municipios activos: se
 * esperan completos aunque ningún cliente declare ahí. Uno inactivo no se puede cargar: no se pide.
 */
export function calendariosEmpezadosIca<T extends { municipioId: number; periodicidad: string; anio: number }>(cargados: readonly T[], anio: number, activos: ReadonlySet<number>): T[] {
  return cargados.filter((c) => c.anio === anio && activos.has(c.municipioId));
}

/**
 * Los períodos del año sin calendario: por cada municipio y periodicidad que se espera completo (sin
 * repetir), los períodos de esa periodicidad que no están cargados. Se esperan los que usan los
 * clientes y, sin un cliente elegido, también los ya empezados (`calendariosEmpezadosIca`).
 */
export function periodosSinCalendarioIca<T extends { municipioId: number; periodicidad: string }>(
  esperados: readonly T[],
  cargados: readonly { municipioId: number; periodicidad: string; anio: number; mesFinal: number }[],
  anio: number,
): (T & { periodicidad: PeriodicidadIca; mesFinal: number })[] {
  const hay = new Set(cargados.map(llavePeriodoCalendarioIca));
  const vistos = new Set<string>();
  const salida: (T & { periodicidad: PeriodicidadIca; mesFinal: number })[] = [];
  for (const u of esperados) {
    const periodicidad = u.periodicidad;
    if (!esPeriodicidadIca(periodicidad)) continue;
    const clave = `${u.municipioId}|${periodicidad}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    for (const p of periodosDelAnio(periodicidad)) {
      if (!hay.has(llavePeriodoCalendarioIca({ municipioId: u.municipioId, periodicidad, anio, mesFinal: p.mesFinal }))) salida.push({ ...u, periodicidad, mesFinal: p.mesFinal });
    }
  }
  return salida;
}

/**
 * Los vencimientos de un cliente desde el calendario: para cada municipio, los períodos de su
 * periodicidad con la fecha de su dígito. Sin dígito (NIT sin números), ninguno.
 */
export function vencimientosDelClienteIca(
  calendario: readonly { municipioId: number; periodicidad: string; mesFinal: number; digito: number; fecha: string }[],
  cliente: { nit: string | null | undefined; municipios: readonly { municipioId: number; periodicidad: string }[] },
): { municipioId: number; mesFinal: number; fecha: string }[] {
  const digito = digitoVencimientoIca(cliente.nit);
  if (digito == null) return [];
  const periodicidad = new Map(cliente.municipios.map((m) => [m.municipioId, m.periodicidad]));
  return calendario
    .filter((c) => c.digito === digito && periodicidad.get(c.municipioId) === c.periodicidad)
    .map((c) => ({ municipioId: c.municipioId, mesFinal: c.mesFinal, fecha: c.fecha }));
}
