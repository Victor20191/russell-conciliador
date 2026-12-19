import "server-only";
// Lectura EN FLUJO del auxiliar de ingresos de AutoReteICA (`auxiliar-ingresos.ts`). El de un cliente
// con almacenes trae cientos de miles de movimientos: se recorre con el lector en flujo de exceljs y se
// agrega sobre la marcha, sin armar la hoja entera en memoria.
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { textoCelda } from "@/lib/balance/movimientos-tercero";
import {
  agregarFilaAuxiliarIca,
  filaEncabezadoAuxiliarIca,
  mapeoRecordadoIca,
  nuevoAgregadoIca,
  sugerirMapeoAuxiliarIca,
  titulosDelMapeoIca,
  type AgregadoAuxiliarIca,
} from "./auxiliar-ingresos";
import {
  problemaMapeoAuxiliarIca,
  type HojaAuxiliarIca,
  type MapeoAuxiliarIca,
  type MapeoGuardadoIca,
  type TitulosMapeoIca,
  type VistaPreviaAuxiliarIca,
} from "./auxiliar-mapeo";

/** Los parámetros que el ERP escribe arriba del reporte pueden ocupar varias decenas de filas. */
const FILAS_BUSQUEDA_ENCABEZADO = 60;
const FILAS_MUESTRA = 6;
const MAX_HOJAS = 10;
const MAX_COLUMNAS = 300;

function lector(contenido: ArrayBuffer) {
  return new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(Buffer.from(contenido)), {
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "cache", // sin los estilos, una fecha llega como un número
    worksheets: "emit",
    entries: "emit",
  });
}

const nombreDeHoja = (hoja: unknown, n: number) => (hoja as { name?: string }).name || `Hoja ${n}`;

/**
 * Las hojas del archivo con sus títulos, unas filas de muestra y las columnas propuestas: las del
 * último archivo del cliente si trae los mismos títulos, o las que se reconocen por su nombre.
 */
export async function vistaPreviaAuxiliarIca(contenido: ArrayBuffer, guardado: MapeoGuardadoIca | null): Promise<VistaPreviaAuxiliarIca | null> {
  const hojas: HojaAuxiliarIca[] = [];
  let n = 0;
  for await (const hoja of lector(contenido)) {
    n += 1;
    if (hojas.length >= MAX_HOJAS) break;
    const filas: string[][] = [];
    for await (const fila of hoja) {
      const valores = (fila.values as unknown[]) ?? [];
      filas[fila.number - 1] = Array.from({ length: Math.min(valores.length - 1, MAX_COLUMNAS) }, (_, i) => textoCelda(valores[i + 1]));
      if (fila.number >= FILAS_BUSQUEDA_ENCABEZADO + FILAS_MUESTRA) break;
    }
    const densas = Array.from({ length: filas.length }, (_, i) => filas[i] ?? []);
    const filaEncabezado = filaEncabezadoAuxiliarIca(densas.slice(0, FILAS_BUSQUEDA_ENCABEZADO));
    const encabezados = densas[filaEncabezado - 1] ?? [];
    if (!encabezados.some(Boolean)) continue;
    const nombre = nombreDeHoja(hoja, n);
    const recordado = mapeoRecordadoIca(encabezados, nombre, filaEncabezado, guardado);
    hojas.push({
      nombre,
      filaEncabezado,
      encabezados,
      muestra: densas.slice(filaEncabezado, filaEncabezado + FILAS_MUESTRA),
      mapeo: recordado ?? sugerirMapeoAuxiliarIca(encabezados, nombre, filaEncabezado),
      recordado: recordado != null,
    });
  }
  if (hojas.length === 0) return null;
  const elegida = hojas.find((h) => h.recordado) ?? hojas.find((h) => !problemaMapeoAuxiliarIca(h.mapeo)) ?? hojas[0]!;
  return { hojas, hojaSugerida: elegida.nombre };
}

/** Recorre la hoja elegida y la agrega; null si el archivo no tiene esa hoja. */
export async function agregarArchivoAuxiliarIca(
  contenido: ArrayBuffer,
  mapeo: MapeoAuxiliarIca,
  anio: number,
): Promise<{ agregado: AgregadoAuxiliarIca; titulos: TitulosMapeoIca } | null> {
  const agregado = nuevoAgregadoIca(anio);
  let encabezados: string[] = [];
  let n = 0;
  for await (const hoja of lector(contenido)) {
    n += 1;
    if (nombreDeHoja(hoja, n) !== mapeo.hoja) continue;
    for await (const fila of hoja) {
      const valores = (fila.values as unknown[]) ?? [];
      if (fila.number < mapeo.filaEncabezado) continue;
      if (fila.number === mapeo.filaEncabezado) encabezados = Array.from({ length: valores.length - 1 }, (_, i) => textoCelda(valores[i + 1]));
      else agregarFilaAuxiliarIca(agregado, valores, mapeo, fila.number);
    }
    return { agregado, titulos: titulosDelMapeoIca(mapeo, encabezados) };
  }
  return null;
}
