// CALENDARIO DE VENCIMIENTOS DE ICA por municipio (AutoReteICA, campo 9 del diseño).
// Cada municipio publica, por periodicidad y período, el día de vencimiento de cada último dígito
// del NIT. La plantilla sigue ese formato: una fila por municipio, periodicidad y período, con el
// año y el mes del vencimiento y una columna por dígito (1 a 9 y 0) con el DÍA. Si un dígito vence
// en otro mes, su casilla lleva la fecha completa (DD/MM/AAAA).
//
// La carga es por partes: un archivo trae uno o varios municipios y cada fila crea o reemplaza el
// calendario de ese período; lo que no viene en el archivo se queda como está. Un municipio que no
// está en el catálogo se agrega con la carga si la fila trae su departamento y su nombre no se
// parece al de otro (entonces es un error: casi siempre es el mismo mal escrito).
//
// Puro (sin BD): la Server Action pasa el catálogo de municipios y guarda una fila por dígito.

import ExcelJS from "exceljs";
import { EXCEL, escribirLibroMarca } from "@/lib/export/marca-excel";
import {
  DEPARTAMENTOS,
  departamentoCanonico,
  esMesFinalValido,
  limpiarNombreMunicipio,
  llaveMunicipio,
  mesesFinalesEnPalabras,
  mesFinalDesdeTexto,
  municipiosParecidos,
  nombreCompletoMunicipio,
  normalizarPeriodicidadIca,
  normalizarTextoMunicipio,
  PERIODICIDADES_ICA,
  type PeriodicidadIca,
} from "@/lib/impuestos/autoreteica/municipios";
import {
  DIGITOS_NIT_ICA,
  etiquetaPeriodoCalendarioIca,
  llavePeriodoCalendarioIca,
  MESES_ICA,
  mesVencimientoIca,
  mismasFechasIca,
  nombreMesIca,
  periodicidadDelPeriodoIca,
  periodosPlantillaIca,
  type PeriodoCalendarioIca,
} from "@/lib/impuestos/autoreteica/vencimientos";
import { celdaTexto, cargarWorkbook, normalizar } from "./xlsx";
import type { ErrorImport } from "./maestros";
import { BORDE_PLANTILLA_ICA, instruccionesPlantillaIca } from "./municipios-ica";

export const HOJA_VENCIMIENTOS_ICA = "Vencimientos";
const HOJA_LISTAS = "Listas";
/** Encabezados de la fila 3 (las filas 1 y 2 rotulan las columnas de los dígitos). */
export const HEADERS_PLANTILLA_VENCIMIENTOS_ICA = [
  "Municipio *",
  "Departamento *",
  "Periodicidad *",
  "Año reporte *",
  "Período *",
  "Año vencimiento",
  "Mes de vencimiento *",
  ...DIGITOS_NIT_ICA.map(String),
] as const;
const FILA_ENCABEZADOS = 3;
const PRIMERA_FILA_DATOS = FILA_ENCABEZADOS + 1;
const COLUMNA_PRIMER_DIGITO = 8; // H
const FILAS_EDICION = 600;
/** Un vencimiento va desde el último mes del período (con aviso, si aún no cierra) hasta un año después del cierre. */
const DIAS_MAXIMOS_DESPUES_DEL_CIERRE = 366;

export function nombrePlantillaVencimientosIca(anio: number): string {
  return `Vencimientos_ICA_${anio}.xlsx`;
}

// ---------------------------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------------------------

/** «2026-09-15» → «15/09/2026». */
export function fechaIsoATexto(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function isoValido(anio: number, mes: number, dia: number): string | null {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (anio < 1900 || anio > 2200 || mes < 1 || mes > 12 || dia < 1) return null;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null; // 31/02
  return `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function isoDeFecha(d: Date): string | null {
  return Number.isNaN(d.getTime()) ? null : isoValido(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * La fecha de una celda, venga como fecha de Excel (exceljs la entrega como Date en UTC), como
 * número de serie o como texto DD/MM/AAAA, D/M/AAAA o AAAA-MM-DD.
 */
export function fechaDeCelda(v: ExcelJS.CellValue): { iso: string } | { vacia: true } | { invalida: string } {
  const valor = v != null && typeof v === "object" && !(v instanceof Date) && "result" in v ? (v as { result?: unknown }).result : v;
  if (valor == null || valor === "") return { vacia: true };
  if (valor instanceof Date) {
    const iso = isoDeFecha(valor);
    return iso ? { iso } : { invalida: String(valor) };
  }
  if (typeof valor === "number") {
    // Número de serie de Excel: días desde el 30/12/1899.
    const iso = Number.isFinite(valor) && valor > 0 ? isoDeFecha(new Date(Date.UTC(1899, 11, 30) + Math.round(valor) * 86_400_000)) : null;
    return iso ? { iso } : { invalida: String(valor) };
  }
  const texto = celdaTexto(valor as ExcelJS.CellValue);
  if (texto === "") return { vacia: true };
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(texto);
  if (m) {
    const iso = isoValido(Number(m[3]), Number(m[2]), Number(m[1]));
    return iso ? { iso } : { invalida: texto };
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(texto);
  if (m) {
    const iso = isoValido(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? { iso } : { invalida: texto };
  }
  return { invalida: texto };
}

/**
 * La casilla de un dígito: el DÍA del mes de vencimiento (1 a 31) o, si ese dígito vence en otro
 * mes, la fecha completa.
 */
export function diaODeCelda(v: ExcelJS.CellValue): { dia: number } | { iso: string } | { vacia: true } | { invalida: string } {
  const valor = v != null && typeof v === "object" && !(v instanceof Date) && "result" in v ? (v as { result?: unknown }).result : v;
  if (typeof valor === "number" && Number.isInteger(valor) && valor >= 1 && valor <= 31) return { dia: valor };
  if (typeof valor === "string" && /^\s*\d{1,2}(\.0+)?\s*$/.test(valor)) {
    const n = Number(valor.trim());
    return n >= 1 && n <= 31 ? { dia: n } : { invalida: valor.trim() };
  }
  if (typeof valor === "number" && valor > 0 && valor < 1000) return { invalida: String(valor) }; // ni día ni fecha
  return fechaDeCelda(v);
}

/** Último día del mes final del período, en ISO. */
export function cierrePeriodoIso(anio: number, mesFinal: number): string {
  const dia = new Date(Date.UTC(anio, mesFinal, 0)).getUTCDate();
  return isoValido(anio, mesFinal, dia)!;
}

function sumarDiasIso(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return isoDeFecha(new Date(Date.UTC(a!, m! - 1, d! + dias)))!;
}

/**
 * Problema de una fecha de vencimiento para el período, o null si sirve. Dentro del último mes del
 * período sirve: hay municipios que cobran el último bimestre en diciembre (`venceAntesDelCierre` lo avisa).
 */
export function problemaFechaVencimiento(fechaIso: string, anio: number, mesFinal: number): string | null {
  const cierre = cierrePeriodoIso(anio, mesFinal);
  if (fechaIso < `${cierre.slice(0, 8)}01`) return `La fecha ${fechaIsoATexto(fechaIso)} es anterior al último mes del período (cierra el ${fechaIsoATexto(cierre)}): revisa el mes y el año de vencimiento.`;
  if (fechaIso > sumarDiasIso(cierre, DIAS_MAXIMOS_DESPUES_DEL_CIERRE)) return `La fecha ${fechaIsoATexto(fechaIso)} está a más de un año del cierre del período (${fechaIsoATexto(cierre)}): revisa el año.`;
  return null;
}

/** ¿El vencimiento cae antes de que termine el período? */
export function venceAntesDelCierre(fechaIso: string, anio: number, mesFinal: number): boolean {
  return fechaIso <= cierrePeriodoIso(anio, mesFinal);
}

/** Sin año de vencimiento: el del período si el mes de vencimiento es el mes final o uno posterior; si no, el siguiente. */
export function anioVencimientoPorDefecto(anio: number, mesFinal: number, mesVencimiento: number): number {
  return mesVencimiento >= mesFinal ? anio : anio + 1;
}

// ---------------------------------------------------------------------------------------------
// Plantilla
// ---------------------------------------------------------------------------------------------

/** Un período del calendario ya cargado, con el nombre de su municipio. */
export type PeriodoPlantillaIca = PeriodoCalendarioIca & { nombre: string; departamento: string };

export type DatosPlantillaVencimientosIca = {
  anio: number;
  /** Los calendarios ya cargados del año: salen escritos. */
  cargados: readonly PeriodoPlantillaIca[];
  /** Períodos sin calendario (los usan los clientes o faltan en uno ya empezado): salen en blanco para llenarlos. */
  faltantes: readonly { nombre: string; departamento: string; periodicidad: PeriodicidadIca; mesFinal: number }[];
  /** Municipios activos del catálogo, para la lista. */
  catalogo: readonly { nombre: string; departamento: string }[];
};

function estiloEncabezadoIca(cell: ExcelJS.Cell): void {
  cell.font = { color: { argb: EXCEL.textoEncabezado }, bold: true, size: 11 };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL.encabezado } };
  cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  cell.border = BORDE_PLANTILLA_ICA;
}

function validacionLista(ws: ExcelJS.Worksheet, columna: number, formula: string, titulo: string, ayuda: string, estricta: boolean): void {
  for (let fila = PRIMERA_FILA_DATOS; fila <= FILAS_EDICION; fila++) {
    ws.getCell(fila, columna).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [formula],
      showInputMessage: true,
      promptTitle: titulo,
      prompt: ayuda,
      // Sin mensaje de error, Excel deja escribir un valor que no está en la lista.
      showErrorMessage: estricta,
    };
  }
}

export async function crearPlantillaVencimientosIca(datos: DatosPlantillaVencimientosIca): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  wb.created = new Date();

  const ws = wb.addWorksheet(HOJA_VENCIMIENTOS_ICA, { views: [{ state: "frozen", ySplit: FILA_ENCABEZADOS, xSplit: 1 }] });
  const ultimaColumna = HEADERS_PLANTILLA_VENCIMIENTOS_ICA.length;

  // Filas 1 y 2: el título a la izquierda y el rótulo de las columnas de los dígitos.
  ws.mergeCells(1, 1, 1, COLUMNA_PRIMER_DIGITO - 1);
  ws.mergeCells(2, 1, 2, COLUMNA_PRIMER_DIGITO - 1);
  ws.mergeCells(1, COLUMNA_PRIMER_DIGITO, 1, ultimaColumna);
  ws.mergeCells(2, COLUMNA_PRIMER_DIGITO, 2, ultimaColumna);
  ws.getCell(1, 1).value = `Vencimientos de ICA · ${datos.anio}`;
  ws.getCell(2, 1).value = "Una fila por municipio, periodicidad y período. Lo que no viene en el archivo no cambia.";
  ws.getCell(1, COLUMNA_PRIMER_DIGITO).value = "Día de vencimiento (si es de otro mes, la fecha DD/MM/AAAA)";
  ws.getCell(2, COLUMNA_PRIMER_DIGITO).value = "Último dígito del NIT";
  for (const fila of [1, 2]) {
    ws.getCell(fila, 1).font = { bold: fila === 1, size: fila === 1 ? 13 : 10, color: { argb: fila === 1 ? EXCEL.titulo : EXCEL.textoSecundario } };
    ws.getCell(fila, 1).alignment = { vertical: "middle" };
    estiloEncabezadoIca(ws.getCell(fila, COLUMNA_PRIMER_DIGITO));
  }
  ws.getRow(1).height = 22;
  const encabezados = ws.getRow(FILA_ENCABEZADOS);
  HEADERS_PLANTILLA_VENCIMIENTOS_ICA.forEach((h, i) => {
    const cell = encabezados.getCell(i + 1);
    // Los dígitos van como número, como los publica el municipio.
    cell.value = i + 1 >= COLUMNA_PRIMER_DIGITO ? Number(h) : h;
    estiloEncabezadoIca(cell);
  });
  encabezados.height = 30;

  // Listas: periodicidad, período, mes, departamento y los municipios del catálogo.
  const listas = wb.addWorksheet(HOJA_LISTAS);
  const periodos = periodosPlantillaIca();
  const catalogo = [...datos.catalogo].sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
  listas.addRow(["Periodicidad", "Período", "Mes", "Departamento", "Municipio del catálogo", "Su departamento"]);
  const total = Math.max(PERIODICIDADES_ICA.length, periodos.length, MESES_ICA.length, DEPARTAMENTOS.length, catalogo.length, 1);
  for (let i = 0; i < total; i++) {
    listas.addRow([PERIODICIDADES_ICA[i] ?? "", periodos[i] ?? "", MESES_ICA[i] ?? "", DEPARTAMENTOS[i]?.nombre ?? "", catalogo[i]?.nombre ?? "", catalogo[i]?.departamento ?? ""]);
  }
  listas.getRow(1).eachCell((cell) => estiloEncabezadoIca(cell));
  [14, 34, 14, 40, 32, 40].forEach((w, i) => {
    listas.getColumn(i + 1).width = w;
  });

  instruccionesPlantillaIca(wb, [
    ["Año", datos.anio],
    ["Uso", "Una fila por municipio, periodicidad y período: el año y el mes en que vence y, en cada columna del 1 al 0, el día de vencimiento para los NIT que terminan en ese dígito (sin el de verificación). Sube el archivo en «Cargar vencimientos»."],
    ["Por partes", "Un archivo puede traer uno o varios municipios, de cualquier año. Cada fila crea o reemplaza el calendario de ese municipio, periodicidad y período; lo que no viene en el archivo se queda como está. Una fila sin días se omite."],
    ["Filas que trae", "Los calendarios ya cargados del año y, en blanco, los períodos sin fecha que usan los clientes o que faltan en un calendario ya empezado."],
    ["Municipio y departamento", "Como están en el catálogo de Municipios ICA (lista en la hoja Listas): las tildes, las mayúsculas y la puntuación no cuentan. Un municipio que no está en el catálogo se agrega con la carga, con la clase sin definir, si la fila trae su departamento; si su nombre se parece al de otro (una letra o los espacios), escríbelo como está en el catálogo o, si es otro municipio, agrégalo primero en la pestaña Municipios."],
    ["Periodicidad", "Mensual o Bimestral. Un municipio puede tener las dos tablas: van en filas distintas. Si se deja vacía, se toma del período («Bimestre 04 · …» es bimestral; «Mes 08 · …», mensual)."],
    ["Período", "De la lista: «Bimestre 01 · Enero-Febrero» a «Bimestre 06 · Noviembre-Diciembre» o «Mes 01 · Enero» a «Mes 12 · Diciembre»."],
    ["Año y mes de vencimiento", "El mes en que vence el período. Si el año queda vacío, se toma el del reporte cuando el mes es el último del período o uno posterior y, si no, el siguiente (el bimestre 06 de 2026 que vence en enero es de 2027). Un vencimiento en el último mes del período, antes de que termine, se carga con un aviso para que lo confirmes."],
    ["Días del 1 al 0", "Los 10 son obligatorios en una fila con días: si todos vencen el mismo día, escríbelo en las 10 casillas. Si un dígito vence en otro mes, escribe en su casilla la fecha completa (DD/MM/AAAA)."],
    ["Validación", "No se carga nada si alguna fila tiene errores: municipio inactivo, nuevo sin departamento o con un nombre parecido al de otro, período que no corresponde a la periodicidad, días que faltan, un día que no existe en el mes o una fecha anterior al último mes del período o a más de un año de su cierre."],
  ]);

  // Filas: lo cargado y lo que falta, por municipio, periodicidad y período.
  type Fila = { nombre: string; departamento: string; periodicidad: PeriodicidadIca; mesFinal: number; cargado?: PeriodoPlantillaIca };
  const filas: Fila[] = [
    ...datos.cargados.map((c) => ({ nombre: c.nombre, departamento: c.departamento, periodicidad: c.periodicidad, mesFinal: c.mesFinal, cargado: c })),
    ...datos.faltantes.map((f) => ({ ...f })),
  ].sort(
    (a, b) =>
      a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es") || a.periodicidad.localeCompare(b.periodicidad, "es") || a.mesFinal - b.mesFinal,
  );
  let r = PRIMERA_FILA_DATOS;
  let grupo = "";
  let par = false;
  for (const f of filas) {
    const clave = `${f.nombre}|${f.departamento}|${f.periodicidad}`;
    if (clave !== grupo) {
      grupo = clave;
      par = !par;
    }
    const fechas = f.cargado ? DIGITOS_NIT_ICA.map((d) => f.cargado!.fechas[d]).filter((x): x is string => x != null) : [];
    const vence = mesVencimientoIca(fechas);
    const row = ws.getRow(r++);
    row.values = [f.nombre, f.departamento, f.periodicidad, datos.anio, etiquetaPeriodoCalendarioIca(f.periodicidad, f.mesFinal), vence?.anio ?? null, vence ? nombreMesIca(vence.mes) : null];
    DIGITOS_NIT_ICA.forEach((d, i) => {
      const iso = f.cargado?.fechas[d];
      const cell = row.getCell(COLUMNA_PRIMER_DIGITO + i);
      if (!iso || !vence) return;
      // En el mes de vencimiento, el día; en otro mes, la fecha completa.
      if (Number(iso.slice(0, 4)) === vence.anio && Number(iso.slice(5, 7)) === vence.mes) cell.value = Number(iso.slice(8, 10));
      else {
        cell.value = new Date(`${iso}T00:00:00.000Z`);
        cell.numFmt = "dd/mm/yyyy";
      }
    });
    for (let col = 1; col <= ultimaColumna; col++) {
      const cell = row.getCell(col);
      cell.border = BORDE_PLANTILLA_ICA;
      cell.alignment = { vertical: "middle", horizontal: col >= COLUMNA_PRIMER_DIGITO ? "center" : undefined };
      // Cebra por municipio y periodicidad; los días, lo que se diligencia, en blanco.
      if (col < COLUMNA_PRIMER_DIGITO) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: par ? EXCEL.cebra : EXCEL.fondo } };
    }
  }

  validacionLista(ws, 1, `${HOJA_LISTAS}!$E$2:$E$${Math.max(catalogo.length, 1) + 1}`, "Municipio", "Como está en el catálogo de Municipios ICA.", false);
  validacionLista(ws, 2, `${HOJA_LISTAS}!$D$2:$D$${DEPARTAMENTOS.length + 1}`, "Departamento", "Uno de los 32 departamentos o Bogotá, D. C.", false);
  validacionLista(ws, 3, `${HOJA_LISTAS}!$A$2:$A$${PERIODICIDADES_ICA.length + 1}`, "Periodicidad", "Mensual o Bimestral.", true);
  validacionLista(ws, 5, `${HOJA_LISTAS}!$B$2:$B$${periodos.length + 1}`, "Período", "Un bimestre o un mes del año del reporte.", false);
  validacionLista(ws, 7, `${HOJA_LISTAS}!$C$2:$C$${MESES_ICA.length + 1}`, "Mes de vencimiento", "El mes en que vence el período.", false);
  ws.autoFilter = { from: { row: FILA_ENCABEZADOS, column: 1 }, to: { row: FILA_ENCABEZADOS, column: ultimaColumna } };
  [24, 24, 13, 9, 32, 11, 14, ...DIGITOS_NIT_ICA.map(() => 6)].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  return escribirLibroMarca(wb);
}

// ---------------------------------------------------------------------------------------------
// Lectura y validación
// ---------------------------------------------------------------------------------------------

/** Un municipio del catálogo, para ubicar las filas. */
export type MunicipioCalendarioIca = { id: number; nombre: string; departamento: string; llave: string; activo: boolean };

/** Un municipio que no está en el catálogo y se agrega con la carga. */
export type MunicipioNuevoCalendarioIca = {
  /** Negativo: el `municipioId` que llevan sus filas hasta que se crea. */
  idProvisional: number;
  nombre: string;
  departamento: string;
  llave: string;
  /** Filas del archivo que lo nombran. */
  filas: number[];
};

/** Un período leído del archivo, listo para guardar. `municipioId` negativo: municipio nuevo. */
export type FilaCalendarioIca = PeriodoCalendarioIca & {
  fila: number;
  /** «Itagüí · Antioquia». */
  municipio: string;
};

export type ParseVencimientosIca = {
  filas: FilaCalendarioIca[];
  /** Los que no están en el catálogo: se crean al cargar. */
  municipiosNuevos: MunicipioNuevoCalendarioIca[];
  errores: ErrorImport[];
  avisos: string[];
  /** Filas sin días: se omiten. */
  sinFecha: number;
};

type Columna = "municipio" | "departamento" | "periodicidad" | "anio" | "periodo" | "anioVencimiento" | "mesVencimiento";
const ETIQUETA_COLUMNA: Record<Columna, string> = {
  municipio: "Municipio",
  departamento: "Departamento",
  periodicidad: "Periodicidad",
  anio: "Año reporte",
  periodo: "Período",
  anioVencimiento: "Año vencimiento",
  mesVencimiento: "Mes de vencimiento",
};

/** La fila de los encabezados: la primera de las 10 primeras que tiene «Municipio». */
function ubicarEncabezados(ws: ExcelJS.Worksheet): { fila: number; cols: Partial<Record<Columna, number>>; digitos: Map<number, number> } | null {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const fila = ws.getRow(r);
    const textos: { c: number; h: string; crudo: ExcelJS.CellValue }[] = [];
    fila.eachCell((cell, c) => textos.push({ c, h: normalizar(celdaTexto(cell.value)), crudo: cell.value }));
    if (!textos.some((t) => t.h.startsWith("municipio") || t.h === "ciudad")) continue;
    const cols: Partial<Record<Columna, number>> = {};
    const digitos = new Map<number, number>();
    for (const { c, h } of textos) {
      if (/^\d$/.test(h)) {
        if (!digitos.has(Number(h))) digitos.set(Number(h), c);
        continue;
      }
      const esAnio = h === "ano" || h === "anio" || h.startsWith("ano ") || h.startsWith("anio ");
      const deVencimiento = h.includes("venc");
      if (!cols.municipio && (h.startsWith("municipio") || h === "ciudad" || h.startsWith("distrito"))) cols.municipio = c;
      else if (!cols.departamento && h.includes("departamento")) cols.departamento = c;
      else if (!cols.periodicidad && h.startsWith("periodicidad")) cols.periodicidad = c;
      else if (!cols.anioVencimiento && esAnio && deVencimiento) cols.anioVencimiento = c;
      else if (!cols.anio && esAnio) cols.anio = c;
      else if (!cols.mesVencimiento && h.startsWith("mes") && deVencimiento) cols.mesVencimiento = c;
      else if (!cols.periodo && h.startsWith("periodo")) cols.periodo = c;
    }
    return { fila: r, cols, digitos };
  }
  return null;
}

const ARCHIVO_ILEGIBLE: ErrorImport = {
  hoja: "Archivo",
  fila: 0,
  mensaje: "No se pudo leer el archivo. Asegúrate de subir un .xlsx válido (vuelve a guardarlo desde Excel si es necesario).",
};

/** «3, 7 y 0». */
function enumerar(valores: readonly (string | number)[]): string {
  const t = valores.map(String);
  return t.length > 1 ? `${t.slice(0, -1).join(", ")} y ${t.at(-1)}` : (t[0] ?? "");
}

/**
 * Lee la plantilla y valida cada fila contra el catálogo: municipio activo (o nuevo, con su
 * departamento y sin parecerse a otro), periodicidad, año,
 * período de esa periodicidad, mes de vencimiento y los 10 días, cada fecha posterior al cierre del
 * período y a no más de un año. Las filas sin días se omiten.
 */
export async function parseVencimientosIcaWorkbook(data: ArrayBuffer | Buffer, contexto: { catalogo: readonly MunicipioCalendarioIca[] }): Promise<ParseVencimientosIca> {
  const vacio = (error: ErrorImport): ParseVencimientosIca => ({ filas: [], municipiosNuevos: [], errores: [error], avisos: [], sinFecha: 0 });
  const wb = await cargarWorkbook(data);
  if (!wb) return vacio(ARCHIVO_ILEGIBLE);
  const ws = wb.getWorksheet(HOJA_VENCIMIENTOS_ICA);
  if (!ws) return vacio({ hoja: HOJA_VENCIMIENTOS_ICA, fila: 0, mensaje: `No se encontró la hoja «${HOJA_VENCIMIENTOS_ICA}». Usa la plantilla descargada.` });

  const encabezados = ubicarEncabezados(ws);
  if (!encabezados) return vacio({ hoja: HOJA_VENCIMIENTOS_ICA, fila: 1, mensaje: "No se encontró la fila de encabezados (con «Municipio»). Usa la plantilla descargada." });
  const { cols, digitos } = encabezados;
  const faltan: string[] = [];
  for (const k of ["municipio", "anio", "periodo", "mesVencimiento"] as const) if (!cols[k]) faltan.push(ETIQUETA_COLUMNA[k]);
  const sinDigito = DIGITOS_NIT_ICA.filter((d) => !digitos.has(d));
  if (sinDigito.length > 0) faltan.push(sinDigito.length === 1 ? `la del dígito ${sinDigito[0]}` : `las de los dígitos ${enumerar(sinDigito)}`);
  if (faltan.length > 0) {
    return vacio({ hoja: HOJA_VENCIMIENTOS_ICA, fila: encabezados.fila, mensaje: `Encabezados incompletos: faltan columnas (${faltan.join(", ")}).` });
  }

  const porLlave = new Map(contexto.catalogo.map((m) => [m.llave, m]));
  const porNombre = new Map<string, MunicipioCalendarioIca[]>();
  for (const m of contexto.catalogo) {
    const clave = normalizarTextoMunicipio(m.nombre);
    porNombre.set(clave, [...(porNombre.get(clave) ?? []), m]);
  }

  const val = (row: ExcelJS.Row, c?: number) => (c ? celdaTexto(row.getCell(c).value) : "");
  const salida: ParseVencimientosIca = { filas: [], municipiosNuevos: [], errores: [], avisos: [], sinFecha: 0 };
  const nuevos = new Map<string, MunicipioNuevoCalendarioIca>();
  /** El municipio que no está en el catálogo: se agrega, salvo que se parezca a otro (del catálogo o nuevo de este archivo). */
  const nuevoMunicipio = (nombre: string, departamento: string, fila: number): { municipio: MunicipioCalendarioIca } | { error: string } => {
    const llave = llaveMunicipio(nombre, departamento);
    const visto = nuevos.get(llave);
    if (visto) {
      visto.filas.push(fila);
      return { municipio: { id: visto.idProvisional, nombre: visto.nombre, departamento: visto.departamento, llave, activo: true } };
    }
    const deEsteArchivo = [...nuevos.values()].map((n) => ({ id: n.idProvisional, nombre: n.nombre, departamento: n.departamento, llave: n.llave, activo: true }));
    const parecidos = municipiosParecidos({ nombre, departamento }, [...contexto.catalogo, ...deEsteArchivo]);
    const parecido = parecidos.find((p) => p.tipo === "parecido");
    const escrito = nombreCompletoMunicipio({ nombre, departamento });
    if (parecido) {
      const otro = nombreCompletoMunicipio(parecido.municipio);
      const nuevoOtro = parecido.municipio.id < 0 ? nuevos.get(parecido.municipio.llave) : undefined;
      return {
        error: nuevoOtro
          ? `«${escrito}» se parece a «${otro}» de la fila ${nuevoOtro.filas[0]}, y ninguno está en el catálogo de Municipios ICA: si es el mismo, escríbelos igual.`
          : `«${escrito}» no está en el catálogo de Municipios ICA y se parece a «${otro}»: si es el mismo, escríbelo como está en el catálogo; si es otro municipio, agrégalo primero en la pestaña Municipios.`,
      };
    }
    const nuevo: MunicipioNuevoCalendarioIca = { idProvisional: -(nuevos.size + 1), nombre, departamento, llave, filas: [fila] };
    nuevos.set(llave, nuevo);
    for (const h of parecidos.filter((p) => p.tipo === "homonimo")) {
      salida.avisos.push(`«${escrito}» se agrega al catálogo y también existe «${nombreCompletoMunicipio(h.municipio)}»: revisa que el departamento sea el correcto (fila ${fila}).`);
    }
    return { municipio: { id: nuevo.idProvisional, nombre, departamento, llave, activo: true } };
  };
  const vistas = new Map<string, FilaCalendarioIca>();
  for (let r = encabezados.fila + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const municipioTexto = limpiarNombreMunicipio(val(row, cols.municipio));
    const deptoTexto = val(row, cols.departamento).trim();
    const periodicidadTexto = val(row, cols.periodicidad).trim();
    const anioTexto = val(row, cols.anio).trim();
    const periodoTexto = val(row, cols.periodo).trim();
    const anioVencTexto = val(row, cols.anioVencimiento).trim();
    const mesVencTexto = val(row, cols.mesVencimiento).trim();
    const casillas = DIGITOS_NIT_ICA.map((d) => ({ digito: d, valor: diaODeCelda(row.getCell(digitos.get(d)!).value) }));
    const sinDias = casillas.every((c) => "vacia" in c.valor);
    if (sinDias && !municipioTexto && !deptoTexto && !periodicidadTexto && !anioTexto && !periodoTexto && !anioVencTexto && !mesVencTexto) continue; // fila vacía
    if (sinDias) {
      salida.sinFecha++;
      continue;
    }

    const errs: string[] = [];
    // El municipio: por nombre y departamento; sin departamento, por el nombre si hay uno solo así.
    let municipio: MunicipioCalendarioIca | undefined;
    if (!municipioTexto) errs.push("Falta el municipio.");
    else if (deptoTexto) {
      const depto = departamentoCanonico(deptoTexto);
      if (!depto) errs.push(`«${deptoTexto}» no es un departamento de Colombia.`);
      else {
        municipio = porLlave.get(llaveMunicipio(municipioTexto, depto.nombre));
        if (!municipio) {
          const nuevo = nuevoMunicipio(municipioTexto, depto.nombre, r);
          if ("error" in nuevo) errs.push(nuevo.error);
          else municipio = nuevo.municipio;
        }
      }
    } else {
      const candidatos = porNombre.get(normalizarTextoMunicipio(municipioTexto)) ?? [];
      if (candidatos.length === 1) municipio = candidatos[0];
      else if (candidatos.length > 1) errs.push(`Hay varios municipios llamados «${municipioTexto}» en el catálogo: escribe el departamento.`);
      else errs.push(`«${municipioTexto}» no está en el catálogo de Municipios ICA: escribe su departamento para agregarlo con la carga.`);
    }
    if (municipio && !municipio.activo) {
      errs.push(`«${nombreCompletoMunicipio({ nombre: municipio.nombre, departamento: municipio.departamento })}» está inactivo en el catálogo: reactívalo en la pestaña Municipios.`);
    }

    // La periodicidad: la escrita o la que dice el período; si las dos y no coinciden, error.
    const escrita = periodicidadTexto ? normalizarPeriodicidadIca(periodicidadTexto) : null;
    const delPeriodo = periodicidadDelPeriodoIca(periodoTexto);
    let periodicidad: PeriodicidadIca | null = null;
    if (periodicidadTexto && !escrita) errs.push(`«${periodicidadTexto}» no es una periodicidad: Mensual o Bimestral.`);
    else if (escrita && delPeriodo && escrita !== delPeriodo) errs.push(`El período «${periodoTexto}» es ${delPeriodo.toLowerCase()}, pero la periodicidad dice ${escrita}.`);
    else periodicidad = escrita ?? delPeriodo;
    if (!periodicidadTexto && !periodicidad) errs.push("Falta la periodicidad (Mensual o Bimestral).");

    const anio = /^\d{4}(\.0+)?$/.test(anioTexto) ? Number(anioTexto) : null;
    if (!anioTexto) errs.push("Falta el año del reporte.");
    else if (anio == null) errs.push(`«${anioTexto}» no es un año.`);

    const mesFinal = mesFinalDesdeTexto(periodoTexto);
    if (!periodoTexto) errs.push("Falta el período.");
    else if (mesFinal == null) errs.push(`«${periodoTexto}» no es un período válido: elígelo de la lista.`);
    else if (periodicidad && !esMesFinalValido(periodicidad, mesFinal)) {
      errs.push(`«${periodoTexto}» no es un período ${periodicidad.toLowerCase()}: los de esa periodicidad terminan en ${mesesFinalesEnPalabras(periodicidad)}.`);
    }

    // El mes (y el año) de vencimiento: los necesitan las casillas que traen solo el día.
    const conDia = casillas.some((c) => "dia" in c.valor);
    const mesVencimiento = mesVencTexto ? mesFinalDesdeTexto(mesVencTexto) : null;
    if (mesVencTexto && mesVencimiento == null) errs.push(`«${mesVencTexto}» no es un mes.`);
    else if (!mesVencTexto && conDia) errs.push("Falta el mes de vencimiento.");
    let anioVencimiento: number | null = null;
    if (anioVencTexto) {
      if (/^\d{4}(\.0+)?$/.test(anioVencTexto)) anioVencimiento = Number(anioVencTexto);
      else errs.push(`«${anioVencTexto}» no es un año de vencimiento.`);
    } else if (anio != null && mesFinal != null && mesVencimiento != null) anioVencimiento = anioVencimientoPorDefecto(anio, mesFinal, mesVencimiento);

    // Las casillas de los dígitos: los 10, cada una con un día del mes o una fecha.
    const fechas: Record<number, string> = {};
    const vacias = casillas.filter((c) => "vacia" in c.valor).map((c) => c.digito);
    if (vacias.length > 0) {
      errs.push(
        `Faltan los días ${vacias.length === 1 ? `del dígito ${vacias[0]}` : `de los dígitos ${enumerar(vacias)}`}: un calendario trae los 10 (si todos vencen el mismo día, escríbelo en las 10 casillas).`,
      );
    }
    const problemas: string[] = [];
    for (const { digito, valor } of casillas) {
      if ("invalida" in valor) problemas.push(`dígito ${digito}: «${valor.invalida}» no es un día (1 a 31) ni una fecha (DD/MM/AAAA)`);
      else if ("dia" in valor) {
        if (mesVencimiento == null || anioVencimiento == null) continue; // ya se dijo qué falta
        const iso = isoValido(anioVencimiento, mesVencimiento, valor.dia);
        if (!iso) problemas.push(`dígito ${digito}: el día ${valor.dia} no existe en ${nombreMesIca(mesVencimiento).toLowerCase()} de ${anioVencimiento}`);
        else fechas[digito] = iso;
      } else if ("iso" in valor) fechas[digito] = valor.iso;
    }
    if (problemas.length > 0) errs.push(`${problemas.slice(0, 3).join("; ")}${problemas.length > 3 ? ` y ${problemas.length - 3} más` : ""}.`.replace(/^./, (c) => c.toUpperCase()));
    if (anio != null && mesFinal != null && problemas.length === 0) {
      // Una sola vez por fila: la primera fecha que no sirve y a cuántos dígitos más les pasa lo mismo.
      const malos = DIGITOS_NIT_ICA.filter((d) => fechas[d] != null && problemaFechaVencimiento(fechas[d]!, anio, mesFinal) != null);
      if (malos.length > 0) {
        const primero = problemaFechaVencimiento(fechas[malos[0]!]!, anio, mesFinal)!;
        const otros = malos.slice(1);
        errs.push(`Dígito ${malos[0]}: ${primero}${otros.length > 0 ? ` Lo mismo pasa con ${otros.length === 1 ? "el dígito" : "los dígitos"} ${enumerar(otros)}.` : ""}`);
      }
    }

    if (errs.length > 0 || !municipio || !periodicidad || anio == null || mesFinal == null || Object.keys(fechas).length !== DIGITOS_NIT_ICA.length) {
      salida.errores.push({ hoja: HOJA_VENCIMIENTOS_ICA, fila: r, mensaje: errs.join(" ") || "La fila está incompleta." });
      continue;
    }

    const fila: FilaCalendarioIca = { fila: r, municipioId: municipio.id, municipio: nombreCompletoMunicipio({ nombre: municipio.nombre, departamento: municipio.departamento }), periodicidad, anio, mesFinal, fechas };
    const clave = llavePeriodoCalendarioIca(fila);
    const previa = vistas.get(clave);
    const nombre = `${fila.municipio}, ${periodicidad.toLowerCase()}, ${etiquetaPeriodoCalendarioIca(periodicidad, mesFinal)} de ${anio}`;
    if (previa) {
      if (mismasFechasIca(previa.fechas, fechas)) salida.avisos.push(`La fila ${r} repite la fila ${previa.fila} (${nombre}): se toma una vez.`);
      else salida.errores.push({ hoja: HOJA_VENCIMIENTOS_ICA, fila: r, mensaje: `${nombre} ya viene en la fila ${previa.fila} con otras fechas.` });
      continue;
    }
    vistas.set(clave, fila);
    salida.filas.push(fila);
    const antes = DIGITOS_NIT_ICA.filter((d) => venceAntesDelCierre(fechas[d]!, anio, mesFinal));
    if (antes.length > 0) {
      const orden = antes.map((d) => fechas[d]!).sort();
      const cuando = orden[0] === orden.at(-1) ? `el ${fechaIsoATexto(orden[0]!)}` : `entre el ${fechaIsoATexto(orden[0]!)} y el ${fechaIsoATexto(orden.at(-1)!)}`;
      const cuales = antes.length === DIGITOS_NIT_ICA.length ? "" : antes.length === 1 ? ` el dígito ${antes[0]}` : ` los dígitos ${enumerar(antes)}`;
      salida.avisos.push(`${nombre}: vence${antes.length > 1 && cuales ? "n" : ""}${cuales} ${cuando}, antes de que termine el período (${fechaIsoATexto(cierrePeriodoIso(anio, mesFinal))}). Confirma que es la fecha del municipio (fila ${r}).`);
    }
  }
  // Solo los que quedaron en alguna fila buena: el de una fila con error no se crea.
  const usados = new Set(salida.filas.map((f) => f.municipioId));
  salida.municipiosNuevos = [...nuevos.values()].filter((n) => usados.has(n.idProvisional));
  return salida;
}

/** Estado de la Server Action de la carga de vencimientos. */
export type ImportVencimientosIcaState = {
  ok?: boolean;
  message?: string;
  errores?: ErrorImport[];
  avisos?: string[];
  /** Por período (cada uno con sus 10 dígitos). */
  resumen?: { creados: number; actualizados: number; sinCambios: number; sinFecha: number };
  /** Los municipios que la carga agregó al catálogo («Dosquebradas · Risaralda»). */
  municipiosNuevos?: string[];
};
