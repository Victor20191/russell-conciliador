// Filas de Excel ↔ filas de la grilla. Puro: lo usan el editor del mapeo, la carga y el listado
// de patrones.
//
// La lectura del archivo se salta las filas vacías (`ingesta.ts`): el mapeo (`spec.filaEncabezado`,
// `spec.primeraFilaDatos`) cuenta solo las filas con datos, y un archivo con filas vacías arriba
// no coincide con lo que se ve en Excel (INDAER: títulos en la fila 8 de Excel, 6 de la grilla).
// En pantalla todo se muestra y se escribe con la fila de Excel; por dentro el mapeo sigue en la
// grilla, así que los patrones, formatos y borradores guardados no cambian.

/** Cuántas filas de la grilla se mandan a la pantalla con su fila de Excel (encabezado y datos están arriba). */
export const FILAS_EXCEL_VENTANA = 3000;

/**
 * Fila de Excel de cada fila de la grilla (la 1.ª, la 2.ª…), solo para las primeras
 * `FILAS_EXCEL_VENTANA`. `undefined` cuando coinciden (el archivo no tiene filas vacías ahí):
 * la pantalla no necesita convertir nada.
 */
export function filasExcelVentana(filasFisicas: readonly number[] | undefined): number[] | undefined {
  if (!filasFisicas?.length) return undefined;
  const ventana = filasFisicas.slice(0, FILAS_EXCEL_VENTANA);
  return ventana.every((fila, i) => fila === i + 1) ? undefined : ventana;
}

/** Fila de Excel de la fila `indice` (1-based) de la grilla. Sin datos de conversión, es la misma. */
export function filaExcelDe(filasExcel: readonly number[] | undefined, indice: number): number {
  if (!filasExcel?.length || indice < 1) return indice;
  if (indice <= filasExcel.length) return filasExcel[indice - 1];
  // Más allá de la ventana se supone que no hay más filas vacías (no se usa para encabezado ni datos).
  return filasExcel[filasExcel.length - 1] + (indice - filasExcel.length);
}

export type ResultadoFilaExcel =
  | { ok: true; indice: number; filaExcel: number }
  | { ok: false; motivo: string };

/**
 * La fila de la grilla que corresponde a la fila `filaExcel` que se escribió:
 *  - «exacta» (encabezado): esa misma fila; si está vacía, se rechaza;
 *  - «siguiente» (primera fila de datos): esa o, si está vacía, la siguiente con datos.
 */
export function indiceDeFilaExcel(
  filasExcel: readonly number[] | undefined,
  filaExcel: number,
  modo: "exacta" | "siguiente",
): ResultadoFilaExcel {
  if (!Number.isInteger(filaExcel) || filaExcel < 1) return { ok: false, motivo: "Escribe un número de fila de Excel (1 o más)." };
  if (!filasExcel?.length) return { ok: true, indice: filaExcel, filaExcel };
  const ultima = filasExcel[filasExcel.length - 1];
  if (filaExcel > ultima) {
    // Fuera de la ventana: se supone sin más filas vacías, como `filaExcelDe`.
    const indice = filasExcel.length + (filaExcel - ultima);
    return { ok: true, indice, filaExcel };
  }
  const i = filasExcel.findIndex((fila) => fila >= filaExcel);
  if (filasExcel[i] === filaExcel) return { ok: true, indice: i + 1, filaExcel };
  if (modo === "exacta") return { ok: false, motivo: `La fila ${filaExcel} de Excel está vacía: escribe la fila donde están los títulos.` };
  return { ok: true, indice: i + 1, filaExcel: filasExcel[i] };
}
