// «Corregir lectura → Ajustar las columnas» (30/Nov/2026): el patrón ya dice qué marca las filas de
// total (INDAER: la columna E con «Total cliente»). Al armar el mapeo en la carga, el servidor exige
// ubicar una celda de este archivo (`mapeoDeCarga`); para no pedirle eso a quien corrige, la carga
// busca en la muestra la primera fila que lleva esa marca y la ubica sola. Puro y liviano (el modal).
import { filaExcelDe } from "./filas-excel";

type Celda = string | number | null | undefined;

/** Igual que `norm` de la lectura: sin tildes ni mayúsculas, solo letras, números y espacios. */
const normalizar = (valor: unknown): string =>
  String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Fila de Excel de la primera fila de la muestra cuya columna `columna` (de la grilla, 1-based)
 * contiene `texto` (como `coincideMarcaSubtotal`: sin tildes ni mayúsculas), o null. Se busca en
 * las primeras filas de datos y en las últimas del archivo.
 */
export function filaConMarcaTotales(
  analisis: {
    muestraFilas?: readonly (readonly Celda[])[];
    muestraCola?: readonly { filaNum: number; celdas: readonly Celda[] }[];
    filasExcel?: readonly number[];
  },
  primeraFilaDatos: number,
  columna: number | undefined,
  texto: string | undefined,
): number | null {
  const buscado = normalizar(texto);
  if (!buscado || !columna || columna < 1) return null;
  const lleva = (celdas: readonly Celda[]) => normalizar(celdas[columna - 1]).includes(buscado);
  const filas = analisis.muestraFilas ?? [];
  for (let i = 0; i < filas.length; i++) {
    if (lleva(filas[i])) return filaExcelDe(analisis.filasExcel, primeraFilaDatos + i);
  }
  for (const fila of analisis.muestraCola ?? []) {
    if (lleva(fila.celdas)) return fila.filaNum;
  }
  return null;
}
