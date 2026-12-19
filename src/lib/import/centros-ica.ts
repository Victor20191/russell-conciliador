// Tabla de CENTROS DE COSTO → MUNICIPIO de un cliente (conciliación de AutoReteICA), por Excel.
// La plantilla sale llena con los centros que trae su auxiliar de ingresos; se escribe el municipio de
// cada uno y se vuelve a cargar. También sirve el catálogo propio del cliente, si tiene una columna
// del centro y otra del municipio en la primera hoja.
//
// Puro (sin BD): la Server Action pasa los datos y guarda.
import ExcelJS from "exceljs";
import { EXCEL, escribirLibroMarca } from "@/lib/export/marca-excel";
import { llaveUbicacionIca } from "@/lib/impuestos/autoreteica/conciliacion";
import { limpiarNombreMunicipio } from "@/lib/impuestos/autoreteica/municipios";
import type { ErrorImport } from "./maestros";
import { BORDE_PLANTILLA_ICA, encabezadoPlantillaIca, instruccionesPlantillaIca } from "./municipios-ica";
import { cargarWorkbook, celdaTexto, normalizar } from "./xlsx";

export const HOJA_CENTROS_ICA = "Centros de costo";
export const HEADERS_PLANTILLA_CENTROS_ICA = ["Centro de costo *", "Nombre del centro", "Ingresos del auxiliar", "Municipio"] as const;
const HOJA_LISTA = "Municipios";
/** Un catálogo propio puede traer un título encima de los encabezados. */
const FILAS_BUSQUEDA = 15;

export type CentroPlantillaIca = { centro: string; nombre: string | null; valor: string | null; municipio: string | null };

export async function crearPlantillaCentrosIca(datos: { centros: readonly CentroPlantillaIca[]; municipios: readonly string[] }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(HOJA_CENTROS_ICA, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [{ width: 20 }, { width: 46 }, { width: 24 }, { width: 34 }];
  encabezadoPlantillaIca(ws, HEADERS_PLANTILLA_CENTROS_ICA);
  // Como texto: un centro «0001» no puede perder sus ceros.
  ws.getColumn(1).numFmt = "@";
  for (const c of datos.centros) {
    const fila = ws.addRow([c.centro, c.nombre ?? "", c.valor == null ? null : Number(c.valor), c.municipio ?? ""]);
    fila.getCell(3).numFmt = "#,##0.00";
    fila.eachCell({ includeEmpty: true }, (celda) => {
      celda.border = BORDE_PLANTILLA_ICA;
    });
    fila.getCell(4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL.nivel2 } };
  }
  if (datos.municipios.length > 0) {
    const lista = wb.addWorksheet(HOJA_LISTA);
    lista.columns = [{ width: 46 }];
    encabezadoPlantillaIca(lista, ["Municipios del catálogo"]);
    for (const m of datos.municipios) lista.addRow([m]);
    for (let r = 2; r <= datos.centros.length + 1; r++) {
      ws.getCell(r, 4).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'${HOJA_LISTA}'!$A$2:$A$${datos.municipios.length + 1}`],
        // Se puede escribir un municipio que no está en la lista.
        showErrorMessage: false,
      };
    }
  }
  instruccionesPlantillaIca(wb, [
    ["Qué es", "El municipio en que vende cada centro de costo del cliente. Con esta tabla se ubican los ingresos del auxiliar que no trae el municipio."],
    ["Municipio", "Escógelo de la lista o escríbelo. Si no está en el catálogo, sus ingresos se muestran en «Sin declaración en el cargue»."],
    ["Filas sin municipio", "No cambian nada: el centro queda como estaba."],
    ["Cargues siguientes", "La tabla es del cliente: sirve para todos sus cargues. Se vuelve a cargar cuando haya centros nuevos."],
  ]);
  return escribirLibroMarca(wb);
}

export type FilaCentroIca = { fila: number; centro: string; nombre: string | null; municipio: string };
export type ParseCentrosIca = { filas: FilaCentroIca[]; errores: ErrorImport[] };

function ubicarColumnas(fila: ExcelJS.Row): { centro?: number; nombre?: number; municipio?: number } {
  const cols: { centro?: number; nombre?: number; municipio?: number } = {};
  fila.eachCell((celda, c) => {
    const h = normalizar(celdaTexto(celda.value));
    const esCentro = /\b(centro|ceco|almacen|tienda|sucursal)\b/.test(h);
    if (/\b(municipio|ciudad)\b/.test(h)) cols.municipio ??= c;
    else if (esCentro && /^(nombre|desc)/.test(h)) cols.nombre ??= c;
    else if (esCentro) cols.centro ??= c;
    else if (h === "nombre") cols.nombre ??= c;
  });
  return cols;
}

export async function parseCentrosIcaWorkbook(data: ArrayBuffer | Buffer): Promise<ParseCentrosIca> {
  const wb = await cargarWorkbook(data);
  if (!wb) {
    return { filas: [], errores: [{ hoja: "Archivo", fila: 0, mensaje: "No se pudo leer el archivo. Asegúrate de subir un .xlsx válido (vuelve a guardarlo desde Excel si es necesario)." }] };
  }
  const ws = wb.getWorksheet(HOJA_CENTROS_ICA) ?? wb.worksheets[0];
  if (!ws) return { filas: [], errores: [{ hoja: "Archivo", fila: 0, mensaje: "El archivo no tiene hojas." }] };
  let encabezado = 0;
  let cols: ReturnType<typeof ubicarColumnas> = {};
  for (let r = 1; r <= Math.min(FILAS_BUSQUEDA, ws.rowCount) && !encabezado; r++) {
    cols = ubicarColumnas(ws.getRow(r));
    if (cols.centro && cols.municipio) encabezado = r;
  }
  if (!encabezado) {
    return { filas: [], errores: [{ hoja: ws.name, fila: 1, mensaje: "No se encontraron las columnas «Centro de costo» y «Municipio». Usa la plantilla descargada o pon esos títulos." }] };
  }

  const filas: FilaCentroIca[] = [];
  const errores: ErrorImport[] = [];
  const vistos = new Map<string, FilaCentroIca>();
  for (let r = encabezado + 1; r <= ws.rowCount; r++) {
    const fila = ws.getRow(r);
    const centro = celdaTexto(fila.getCell(cols.centro!).value).replace(/\s+/g, " ").slice(0, 200);
    const municipio = limpiarNombreMunicipio(celdaTexto(fila.getCell(cols.municipio!).value)).slice(0, 120);
    if (!municipio) continue; // sin municipio: el centro queda como estaba
    if (!centro) {
      errores.push({ hoja: ws.name, fila: r, mensaje: `Falta el centro de costo de «${municipio}».` });
      continue;
    }
    const llave = llaveUbicacionIca(centro);
    const previa = vistos.get(llave);
    if (previa) {
      if (llaveUbicacionIca(previa.municipio) !== llaveUbicacionIca(municipio)) {
        errores.push({ hoja: ws.name, fila: r, mensaje: `El centro «${centro}» está dos veces con municipios distintos: «${previa.municipio}» (fila ${previa.fila}) y «${municipio}».` });
      }
      continue;
    }
    const leida = { fila: r, centro, nombre: cols.nombre ? celdaTexto(fila.getCell(cols.nombre).value).slice(0, 200) || null : null, municipio };
    vistos.set(llave, leida);
    filas.push(leida);
  }
  if (filas.length === 0 && errores.length === 0) errores.push({ hoja: ws.name, fila: 0, mensaje: "Ningún centro trae municipio: no hay nada que guardar." });
  return { filas, errores };
}
