// Exportación a Excel de un cargue de AutoReteICA (puro, sin BD), con la marca de `escribirLibroMarca`:
//   · «Completitud»: el resumen y una fila por municipio activo con una columna por mes hasta el corte
//     (el bimestre ocupa sus dos meses), el estado de cada período en texto y su color; después, los
//     municipios retirados del cargue y las declaraciones que quedan fuera de los períodos esperados.
//   · «Declaraciones»: una fila por declaración confirmada o por confirmar del cliente y el año, con
//     los datos de la presentación (el vencimiento del calendario del municipio, la presentación, el
//     radicado y los días de la presentación frente al vencimiento), los campos de dinero (de las
//     sumas guardadas al confirmar) con la ReteICA a terceros, y si cuenta.

import ExcelJS from "exceljs";
import {
  COLUMNAS_VALORES_ICA,
  diasPresentacionIca,
  etiquetaPeriodoCompletitudIca,
  textoCeldaCompletitudIca,
  textoResumenCompletitudIca,
  type CompletitudIca,
  type DeclaracionCompletitudIca,
  type EstadoPeriodoIca,
  type VencimientoCompletitudIca,
} from "@/lib/impuestos/autoreteica/completitud";
import { numeroCampoIca } from "@/lib/impuestos/autoreteica/campos";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { ETIQUETA_CLASE_ICA } from "@/lib/impuestos/autoreteica/pantalla";
import { textoTipoSancionIca } from "@/lib/impuestos/autoreteica/sanciones";
import { argb, COLOR } from "@/lib/marca/paleta";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "./marca-excel";

const PESOS_CENTAVOS = "#,##0.00";
const FECHA = "dd/mm/yyyy";

export type MetaCargueIcaExcel = {
  cliente: string;
  nit: string;
  anio: number;
  /** El corte en una frase, con su año: «Precierre con fecha de corte al 31 de agosto de 2026». */
  corte: string;
};

export type DatosCargueIcaExcel = {
  completitud: CompletitudIca;
  /** Las declaraciones no descartadas del cliente y el año. */
  declaraciones: readonly DeclaracionCompletitudIca[];
  vencimientos: readonly VencimientoCompletitudIca[];
};

/** El color del estado: verde lo resuelto, ámbar lo que se confirma, magenta lo que falta. */
const RELLENO_ESTADO: Record<EstadoPeriodoIca, string> = {
  completo: argb(COLOR.exitoFondo),
  sin_declaracion: argb(COLOR.exitoFondo),
  por_confirmar: argb(COLOR.advertenciaFondo),
  falta: argb(COLOR.errorFondo),
};

const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

function encabezadoLibro(ws: ExcelJS.Worksheet, meta: MetaCargueIcaExcel, titulo: string): void {
  ws.addRow([`AutoReteICA · ${titulo}`]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
  ws.addRow([`${meta.cliente} · NIT ${meta.nit} · ${meta.corte}`]).font = { color: { argb: EXCEL.textoSecundario } };
  ws.addRow([]);
}

function filaSeccion(ws: ExcelJS.Worksheet, texto: string, columnas: number): void {
  const fila = ws.addRow([texto]);
  fila.font = { bold: true, color: { argb: EXCEL.titulo } };
  for (let c = 1; c <= columnas; c++) fila.getCell(c).fill = rellenoMarca(EXCEL.nivel2);
}

/** «AAAA-MM-DD» → fecha de Excel (sin hora ni zona: Excel la guarda como día). */
function fechaExcel(iso: string | null): Date | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

/** El valor guardado (texto exacto) como número de Excel; vacío si no trae valor. */
const numeroExcel = (v: string | null | undefined) => (v == null ? null : Number(v));

function hojaCompletitud(wb: ExcelJS.Workbook, meta: MetaCargueIcaExcel, completitud: CompletitudIca): void {
  const ws = wb.addWorksheet("Completitud");
  encabezadoLibro(ws, meta, "completitud");
  ws.addRow([textoResumenCompletitudIca(completitud.resumen)]).font = { bold: true };
  ws.addRow([]);

  const meses = Array.from({ length: completitud.mesCorte }, (_, i) => i + 1);
  const primerMes = 4;
  const despues = primerMes + meses.length;
  const columnas = despues + 2;
  const encabezado = ws.addRow(["Municipio", "Departamento", "Periodicidad", ...meses.map((m) => mayuscula(nombreMes(m))), "Completos", "Por confirmar", "Faltan"]);
  estiloEncabezado(encabezado);

  for (const f of completitud.filas) {
    const fila = ws.addRow([f.nombre, f.departamento, f.periodicidad, ...meses.map(() => "—"), `${f.completos} de ${f.esperados}`, f.porConfirmar, f.faltan]);
    for (const c of f.celdas) {
      const desde = primerMes + c.mesFinal - c.meses;
      const hasta = primerMes + c.mesFinal - 1;
      const celda = fila.getCell(desde);
      celda.value = textoCeldaCompletitudIca(c);
      celda.fill = rellenoMarca(RELLENO_ESTADO[c.estado]);
      celda.alignment = { wrapText: true, vertical: "top" };
      if (hasta > desde) ws.mergeCells(fila.number, desde, fila.number, hasta);
    }
    for (let c = primerMes; c < despues; c++) {
      const celda = fila.getCell(c);
      if (celda.value === "—") celda.font = { color: { argb: EXCEL.textoApagado } };
    }
  }
  if (completitud.filas.length === 0) ws.addRow(["El cargue no tiene municipios activos."]).font = { italic: true, color: { argb: EXCEL.textoSecundario } };

  if (completitud.retirados.length > 0) {
    ws.addRow([]);
    filaSeccion(ws, "Municipios retirados de este cargue (no entran en los totales)", columnas);
    estiloEncabezado(ws.addRow(["Municipio", "Departamento", "Periodicidad", "Motivo", "Retirado por", "Fecha", "Documentos del año"]), EXCEL.encabezadoSecundario);
    for (const r of completitud.retirados) {
      const fila = ws.addRow([r.nombre, r.departamento, r.periodicidad, r.motivo ?? "", r.retiradoPor ?? "", r.retiradoEn ? fechaExcel(r.retiradoEn.slice(0, 10)) : null, r.documentos]);
      fila.getCell(6).numFmt = FECHA;
    }
  }

  if (completitud.fuera.length > 0) {
    ws.addRow([]);
    filaSeccion(ws, "Fuera de los períodos esperados (no cuentan)", columnas);
    estiloEncabezado(ws.addRow(["Municipio", "Período", "Estado", "Tipo", "Número", "Motivo"]), EXCEL.encabezadoSecundario);
    for (const d of completitud.fuera) {
      ws.addRow([d.municipio, d.periodo ?? "Sin período", d.estado === "confirmado" ? "Confirmada" : "Por confirmar", d.tipo === "correccion" ? "Corrección" : "Inicial", d.numero ?? "", d.explicacion]);
    }
  }

  ws.getColumn(1).width = 24;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 13;
  for (let c = primerMes; c < despues; c++) ws.getColumn(c).width = 16;
  for (let c = despues; c <= columnas; c++) ws.getColumn(c).width = 13;
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: encabezado.number }];
}

/** Si la declaración cuenta en la completitud y, si no, por qué. */
function cuentaDeclaracion(d: DeclaracionCompletitudIca, completitud: CompletitudIca): string {
  const fuera = completitud.fuera.find((f) => f.id === d.id);
  if (fuera) return `No: ${fuera.explicacion}`;
  if (completitud.retirados.some((r) => r.municipioId === d.municipioId)) return "No: el municipio está retirado de este cargue.";
  if (d.estado !== "confirmado") return "No: está por confirmar.";
  const celda = completitud.filas.find((f) => f.municipioId === d.municipioId)?.celdas.find((c) => c.mesFinal === d.mesFinal);
  const enCelda = celda?.declaraciones.find((x) => x.id === d.id);
  if (!enCelda) return "No";
  if (enCelda.vigente) return celda!.establecimientos > 1 ? "Sí (se suma con los otros establecimientos)" : "Sí";
  return "No: la reemplaza una corrección.";
}

function hojaDeclaraciones(wb: ExcelJS.Workbook, meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): void {
  const ws = wb.addWorksheet("Declaraciones");
  encabezadoLibro(ws, meta, `declaraciones de ${meta.anio}`);
  const periodicidadDe = new Map(datos.completitud.filas.map((f) => [f.municipioId, f.periodicidad]));
  for (const r of datos.completitud.retirados) periodicidadDe.set(r.municipioId, r.periodicidad);
  const vencimientos = new Map(datos.vencimientos.map((v) => [`${v.municipioId}|${v.mesFinal}`, v.fecha]));

  // Como en «Revisar» y en la vista de valores: primero los datos de la presentación (1 a 3, con la
  // fecha límite leída y los días) y después los valores; los que no tienen número (los otros que
  // suman o restan) van en su lugar, antes del total.
  const dinero = COLUMNAS_VALORES_ICA;
  const encabezado = ws.addRow([
    "Municipio",
    "Departamento",
    "Período",
    "Clase",
    "Tipo",
    "Corrige el n.º",
    "Establecimiento",
    "Estado",
    `${numeroCampoIca("fecha_vencimiento")} Fecha de vencimiento (Excel)`,
    `${numeroCampoIca("fecha_presentacion")} Fecha de presentación`,
    `${numeroCampoIca("radicado")} Radicado`,
    "Fecha límite del formulario",
    "Días (presentación menos vencimiento)",
    ...dinero.map((c) => (c.numero ? `${c.numero} ${c.nombre}` : c.nombre)),
    `Tipo de la sanción 1 (${numeroCampoIca("sancion_1")})`,
    `Tipo de la sanción 2 (${numeroCampoIca("sancion_2")})`,
    "Cuenta en la completitud",
    "Archivo",
  ]);
  estiloEncabezado(encabezado);
  const colVencimiento = 9;
  const colLimite = colVencimiento + 3;
  const colDinero = colLimite + 2;
  const colTipoSancion = colDinero + dinero.length;
  const colCuenta = colTipoSancion + 2;

  const orden = [...datos.declaraciones]
    .filter((d) => d.estado !== "descartado")
    .sort(
      (a, b) =>
        a.municipio.localeCompare(b.municipio, "es") ||
        (a.mesFinal ?? 99) - (b.mesFinal ?? 99) ||
        (a.estado === b.estado ? 0 : a.estado === "confirmado" ? -1 : 1) ||
        (a.confirmadoEn ?? a.creadoEn).localeCompare(b.confirmadoEn ?? b.creadoEn) ||
        a.id - b.id,
    );
  for (const d of orden) {
    const periodicidad = d.periodicidad ?? periodicidadDe.get(d.municipioId) ?? null;
    const vencimiento = d.mesFinal == null ? null : (vencimientos.get(`${d.municipioId}|${d.mesFinal}`) ?? null);
    const dias = diasPresentacionIca(d.fechaPresentacion, vencimiento);
    const fila = ws.addRow([
      d.municipio,
      d.departamento ?? "",
      d.mesFinal == null ? "Sin período" : etiquetaPeriodoCompletitudIca(periodicidad, d.mesFinal),
      d.clase ? (ETIQUETA_CLASE_ICA[d.clase] ?? d.clase) : "",
      d.tipo === "correccion" ? "Corrección" : "Inicial",
      d.tipo === "correccion" ? (d.numeroCorregido ?? "") : "",
      d.establecimiento ?? "",
      d.estado === "confirmado" ? "Confirmada" : "Por confirmar",
      fechaExcel(vencimiento),
      fechaExcel(d.fechaPresentacion),
      d.numero ?? "",
      fechaExcel(d.fechaLimiteLeida),
      dias,
      ...dinero.map((c) => numeroExcel(d.valores[c.columna])),
      d.tiposSancion.sancion_1 ? textoTipoSancionIca(d.tiposSancion.sancion_1) : "",
      d.tiposSancion.sancion_2 ? textoTipoSancionIca(d.tiposSancion.sancion_2) : "",
      cuentaDeclaracion(d, datos.completitud),
      d.nombreArchivo,
    ]);
    if (d.estado !== "confirmado") fila.getCell(8).fill = rellenoMarca(argb(COLOR.advertenciaFondo));
  }
  if (orden.length === 0) ws.addRow(["No hay declaraciones cargadas del cliente en el año."]).font = { italic: true, color: { argb: EXCEL.textoSecundario } };

  ws.getColumn(1).width = 22;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 28;
  ws.getColumn(4).width = 24;
  for (const c of [5, 6, 7, 8]) ws.getColumn(c).width = 15;
  for (const c of [colVencimiento, colVencimiento + 1, colLimite]) {
    ws.getColumn(c).width = 14;
    ws.getColumn(c).numFmt = FECHA;
  }
  ws.getColumn(colVencimiento + 2).width = 20;
  ws.getColumn(colLimite + 1).width = 14;
  for (let c = colDinero; c < colTipoSancion; c++) {
    ws.getColumn(c).width = 16;
    ws.getColumn(c).numFmt = PESOS_CENTAVOS;
  }
  for (const c of [colTipoSancion, colTipoSancion + 1]) ws.getColumn(c).width = 20;
  ws.getColumn(colCuenta).width = 44;
  ws.getColumn(colCuenta + 1).width = 34;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: encabezado.number }];
}

/** El libro sin la marca (para las pruebas): «Completitud» y «Declaraciones». */
export function libroAutoreteica(meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  hojaCompletitud(wb, meta, datos.completitud);
  hojaDeclaraciones(wb, meta, datos);
  return wb;
}

export async function excelAutoreteica(meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): Promise<Buffer> {
  return escribirLibroMarca(libroAutoreteica(meta, datos));
}
