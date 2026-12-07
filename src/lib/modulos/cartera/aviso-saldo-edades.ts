// ¿La columna mapeada como «Saldo / total» es de verdad el saldo de cada documento? (30/Nov/2026)
// Puro y liviano: lo usa el editor del mapeo sobre las filas de muestra.
//
// Con edades, el saldo de cada documento es la suma de sus rangos; si además se mapea una columna
// de total, debería coincidir con esa suma en el renglón de cada documento. En INDAER se buscó
// «Total cliente» y se habría mapeado la M: en las facturas la M trae DÍAS (36 contra 15.020.156) y
// solo en las filas «Total Cliente» trae el total. El motor manda la suma de las edades, así que los
// montos no cambian, pero «Edades vs total» marca cada documento como descuadrado. El editor avisa
// antes de guardar.
import type { CeldaMuestra } from "../extraccion/vista-analisis";

/** Diferencia que se tolera entre la columna y la suma de las edades (redondeos). */
const TOLERANCIA = 1;

/**
 * Importe de una celda de muestra: el número tal cual; un texto con separadores de miles o
 * decimales (es-CO o US, `$`, paréntesis), como `parseNumeroFlexible`; vacío = 0; texto sin
 * dígitos = null.
 */
export function importeMuestra(celda: CeldaMuestra | undefined): number | null {
  if (celda == null || celda === "") return 0;
  if (typeof celda === "number") return celda;
  let s = celda.trim();
  if (s === "" || s === "-") return 0;
  const negativo = /^\(.*\)$/.test(s) || s.includes("-");
  s = s.replace(/[^\d.,]/g, "");
  if (s === "") return null;
  const comas = (s.match(/,/g) ?? []).length;
  const puntos = (s.match(/\./g) ?? []).length;
  let limpio: string;
  if (comas > 0 && puntos > 0) {
    limpio = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (comas > 0) {
    limpio = comas === 1 && /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (puntos > 0) {
    limpio = puntos === 1 && /\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, "");
  } else {
    limpio = s;
  }
  const n = Number(limpio);
  return Number.isNaN(n) ? null : negativo ? -n : n;
}

export type SaldoContraEdades = {
  /** Filas de la muestra donde la columna no coincide con la suma de las edades. */
  distintas: number;
  /** Filas comparadas: con alguna edad y un número (o nada) en la columna del saldo. */
  comparadas: number;
  /** La primera que no coincide, para mostrarla. */
  ejemplo: { saldo: number; edades: number };
};

/**
 * Si en la mayoría de las filas de muestra con edades la columna del saldo NO coincide con la suma
 * de las edades, esa columna no es el saldo de cada documento. Se comparan solo las filas con
 * alguna edad distinta de cero; una columna vacía en esas filas cuenta como 0 (el total viene solo
 * en las filas de total). Hacen falta al menos dos filas que no coincidan y más que las que sí.
 * Las columnas de `columnasQueRestan` (saldo a favor que el archivo imprime en positivo y resta,
 * SIIGO) entran con el signo cambiado.
 */
export function saldoNoCoincideConEdades(
  filas: readonly (readonly CeldaMuestra[])[],
  columnaSaldo: number,
  columnasEdades: readonly number[],
  columnasQueRestan: readonly number[] = [],
): SaldoContraEdades | null {
  if (columnaSaldo < 1 || columnasEdades.length === 0) return null;
  let coinciden = 0;
  const distintas: { saldo: number; edades: number }[] = [];
  for (const fila of filas) {
    const edades = columnasEdades.map((c) => (importeMuestra(fila[c - 1]) ?? 0) * (columnasQueRestan.includes(c) ? -1 : 1));
    if (edades.every((v) => v === 0)) continue;
    const saldo = importeMuestra(fila[columnaSaldo - 1]);
    if (saldo == null) continue;
    const suma = edades.reduce((s, v) => s + v, 0);
    if (Math.abs(saldo - suma) <= TOLERANCIA) coinciden++;
    else distintas.push({ saldo, edades: Math.round(suma * 100) / 100 });
  }
  if (distintas.length < 2 || distintas.length <= coinciden) return null;
  // El ejemplo más claro es uno donde la columna sí trae algo (los días de INDAER): un vacío puede
  // ser una fila de subtotal, que no explica el problema.
  const ejemplo = distintas.find((d) => d.saldo !== 0) ?? distintas[0];
  return { distintas: distintas.length, comparadas: distintas.length + coinciden, ejemplo };
}
