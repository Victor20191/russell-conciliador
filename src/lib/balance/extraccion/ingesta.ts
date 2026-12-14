// Ingesta de archivos para la extracción de balances.
//
// Convierte el archivo subido (xlsx/xls/xlsb/csv/txt/json/pdf) en una representación
// que el pipeline pueda usar:
//   - modo "tabular": grillas (matriz de celdas) por hoja → ruta de detección de
//     estructura + transformación determinista. CSV y TXT delimitado (tab, pipe,
//     «;» o coma, detectado del contenido) entran por aquí.
//   - modo "documento": un bloque PDF (base64) o texto → ruta de extracción
//     directa con IA (PDF, TXT de ancho fijo y JSON/otros no tabulares).
//
// Solo el código toca todas las filas; al modelo se le envía una vista previa
// (la construye el orquestador a partir de las grillas).
import ExcelJS from "exceljs";
import { PassThrough, Readable } from "node:stream";
import { convertirReportesSapPosiciones } from "./reporte-sap-posiciones";

export type CeldaCruda = string | number | boolean | null;
// `negrita` (XLSX/XLSM y XLS cuando BIFF conserva el estilo): por cada fila de
// `filas`, el flag NEGRITA de cada celda (alineado 0-based con la fila). Muchos
// ERP marcan las cuentas AGRUPADORAS/consolidadas en negrita — es su propia
// clasificación, más confiable que inferir por código.
export type GridHoja = {
  nombre: string;
  filas: CeldaCruda[][];
  negrita?: boolean[][];
  /** Número físico de cada fila en el archivo, alineado 1:1 con la grilla compacta. */
  filasFisicas?: number[];
  /**
   * Columna física (0-based) donde empieza la grilla. SheetJS arma las filas desde la primera
   * columna usada: un .xls con A y B vacías entrega la C como índice 0. Sirve para mostrar la
   * letra real de Excel y para leer la celda física; las columnas del spec siguen siendo
   * relativas a la grilla. Ausente = la grilla empieza en A (ExcelJS y texto plano).
   */
  columnaInicial?: number;
  /**
   * La hoja está OCULTA en el libro (`state="hidden"`/`veryHidden`). Los libros de conciliación
   * del auditor esconden restos de la plantilla («Balance a Julio», «Hoja3») que no deben
   * proponerse como el auxiliar del módulo; se leen igual por si el usuario las pide.
   */
  oculta?: boolean;
  /**
   * La hoja NO es la del archivo tal cual: se convirtió a la grilla de un balance de prueba
   * (reporte SAP de posiciones, `reporte-sap-posiciones.ts`). La transformación lo informa
   * como excepción con esta regla y acción.
   */
  lecturaConvertida?: { regla: string; accion: string };
};

export type DocumentoIA = { tipo: "pdf"; base64: string } | { tipo: "texto"; texto: string };

export type Ingesta =
  | { modo: "tabular"; hojas: GridHoja[] }
  | { modo: "documento"; documento: DocumentoIA };

export type Formato = "xlsx" | "xls" | "xlsb" | "csv" | "txt" | "json" | "pdf" | "desconocido";

const PDF_MAGIC = "%PDF-";
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

/** Deduce el formato por extensión y, como respaldo, por la firma del contenido. */
export function detectarFormato(fileName: string, data: ArrayBuffer): Formato {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  if (ext === "xls") return "xls";
  if (ext === "xlsb") return "xlsb";
  if (ext === "csv") return "csv";
  if (ext === "txt") return "txt";
  if (ext === "json") return "json";
  if (ext === "pdf") return "pdf";
  // Firma: %PDF al inicio.
  const bytes = new Uint8Array(data);
  const head = new TextDecoder().decode(bytes.subarray(0, 5));
  if (head === PDF_MAGIC) return "pdf";
  // Firma Compound File Binary usada por los libros Excel 97-2003 (.xls).
  if (CFB_MAGIC.every((byte, index) => bytes[index] === byte)) return "xls";
  return "desconocido";
}

/** Convierte un Buffer a base64 sin saltos de línea (requisito de la API). */
function aBase64(data: ArrayBuffer): string {
  return Buffer.from(data).toString("base64");
}

// Límite de páginas por documento de la API de Anthropic (PDF).
export const LIMITE_PAGINAS_PDF = 100;

/**
 * Estimación best-effort del número de páginas de un PDF. Devuelve `null` si no
 * se puede determinar con confianza (p. ej. object streams comprimidos), para
 * NO bloquear archivos válidos: la verificación es fail-open.
 */
export function contarPaginasPDF(data: ArrayBuffer): number | null {
  try {
    const texto = new TextDecoder("latin1").decode(new Uint8Array(data));
    // El `/Count` del nodo raíz `/Pages` es el total; tomamos el mayor de los presentes.
    const cuentas = [...texto.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
    if (cuentas.length > 0) return Math.max(...cuentas);
    // Respaldo: contar marcadores `/Type /Page` (sin la «s» de `/Pages`).
    const paginas = (texto.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    return paginas > 0 ? paginas : null;
  } catch {
    return null;
  }
}

function celdaExcel(v: ExcelJS.CellValue): CeldaCruda {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    // Celda con FÓRMULA: solo vale el resultado cacheado. Un libro guardado sin
    // recalcular puede no traerlo: en ese caso no hay dato y se devuelve null. Antes caía
    // al `JSON.stringify` de abajo y el texto `{"formula":"P2427*Q2427"}` llegaba al parser
    // numérico, que extraía los dígitos de las referencias (¡2427!) e "inventaba" un monto
    // igual al número de fila. Nunca se debe derivar un valor del texto de una fórmula.
    if ("formula" in v || "sharedFormula" in v) {
      return "result" in v ? celdaExcel(v.result as ExcelJS.CellValue) : null;
    }
    if ("result" in v) return celdaExcel(v.result as ExcelJS.CellValue);
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("richText" in v && Array.isArray(v.richText)) {
      return v.richText.map((r) => r.text ?? "").join("");
    }
    // Objeto desconocido (p. ej. `{error: "#DIV/0!"}`): sin dato interpretable.
    return null;
  }
  return String(v);
}

function valorCeldaExcel(celda: ExcelJS.Cell): CeldaCruda {
  // `cell.value` omite los resultados falsy en ExcelJS 4.4. Su getter público
  // `result` conserva el cero cacheado y distingue las fórmulas sin resultado.
  return celdaExcel(celda.type === ExcelJS.ValueType.Formula ? celda.result : celda.value);
}

function filaTieneDatos(fila: CeldaCruda[]): boolean {
  return fila.some((c) => c != null && String(c).trim() !== "");
}

/**
 * Texto compartido que el lector streaming no resolvió: la celda llega como
 * `{sharedString: n}` y `celdaExcel` la convertiría en una celda vacía sin avisar.
 */
function esTextoCompartidoSinResolver(v: ExcelJS.CellValue): boolean {
  return v != null && typeof v === "object" && "sharedString" in v;
}

/** El lector streaming emitió una hoja sin sus textos: el libro se relee con otro lector. */
class LecturaExcelIncompleta extends Error {
  constructor() {
    super("El lector streaming de Excel no resolvió los textos compartidos del libro.");
    this.name = "LecturaExcelIncompleta";
  }
}

/**
 * Tope para releer un libro con el lector documental de ExcelJS, que resuelve textos y
 * estilos en cualquier orden pero ocupa varias veces el tamaño del archivo (ver
 * `leerLibroExcel`). Por encima, un libro sin textos se relee con SheetJS, sin negrita.
 */
const LIMITE_LECTOR_DOCUMENTAL_BYTES = 8 * 1024 * 1024;

/**
 * Flag NEGRITA por celda (exceljs: `cell.font.bold`; celdas 1-based) alineado 0-based con
 * `values`. Respalda con la negrita a nivel de fila si la trae.
 */
function negritaFilaExcel(row: ExcelJS.Row, values: CeldaCruda[]): boolean[] {
  const filaBold = (row as unknown as { font?: { bold?: boolean } }).font?.bold === true;
  return values.map((_, j) => filaBold || row.getCell(j + 1).font?.bold === true);
}

type LecturaExcel = {
  hojas: GridHoja[];
  /** Alguna hoja se emitió antes de leer `styles.xml`: su negrita y sus fechas se perdieron. */
  sinEstilos: boolean;
};

/**
 * ExcelJS necesita relaciones, estilos y textos antes de emitir una hoja.
 * Algunos ERP los guardan al final del ZIP; la rama temporal de ExcelJS 4.4
 * puede perder entradas posteriores sin error. Ordenamos solo la entrada de
 * lectura: los XML se transmiten por streams, sin construir otro libro en memoria.
 * El archivo original permanece intacto y ExcelJS sigue interpretando sus textos
 * enriquecidos, estilos y relaciones con sus parsers habituales.
 */
async function entradaExcelOrdenada(data: ArrayBuffer): Promise<Readable> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data);
  const nombres = Object.keys(zip.files).filter((nombre) => !zip.files[nombre].dir);
  const primeraHoja = nombres.findIndex((nombre) => /^xl\/worksheets\/sheet\d+\.xml$/.test(nombre));
  const previos = ["xl/_rels/workbook.xml.rels", "xl/workbook.xml", "xl/styles.xml", "xl/sharedStrings.xml"];
  const requiereOrden = primeraHoja >= 0 && (
    !zip.file("xl/sharedStrings.xml") ||
    previos.some((nombre) => nombres.indexOf(nombre) > primeraHoja)
  );
  if (!requiereOrden) return Readable.from([Buffer.from(data)]);

  const ordenado = new JSZip();
  for (const nombre of [...previos, ...nombres.filter((nombre) => !previos.includes(nombre))]) {
    const entrada = zip.file(nombre);
    if (entrada) ordenado.file(nombre, entrada.nodeStream(), { createFolders: false });
    else if (nombre === "xl/sharedStrings.xml") {
      // Una tabla vacía permite la lectura directa de libros con inline strings.
      // No agrega celdas ni cambia los valores del documento.
      ordenado.file(nombre, '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>', { createFolders: false });
    }
  }
  // JSZip usa su propia implementación de Readable; ExcelJS comprueba que
  // recibe un stream nativo de Node. El adaptador conserva la contrapresión.
  const entrada = new PassThrough();
  const comprimido = ordenado.generateNodeStream({ streamFiles: true, compression: "DEFLATE", compressionOptions: { level: 1 } });
  comprimido.on("error", (error) => entrada.destroy(error));
  comprimido.pipe(entrada);
  return entrada;
}

/**
 * Lee un libro OOXML (.xlsx/.xlsm) a grillas por hoja, saltando filas vacías.
 *
 * El lector documental de ExcelJS conserva simultáneamente el XML descomprimido,
 * el workbook completo y nuestra grilla final. En balances con cientos de miles
 * de filas esa combinación puede multiplicar por ~100 el tamaño comprimido del
 * archivo y agotar la memoria del proceso. El lector streaming libera cada fila
 * de ExcelJS apenas la convertimos, pero conserva shared strings y estilos para
 * no perder nombres, fechas ni la señal de negrita usada por balances de terceros.
 *
 * Algunos libros pequeños guardan la hoja ANTES que `sharedStrings.xml` y `styles.xml`
 * dentro del zip (el auxiliar de CxP de Helisa, un catálogo de conceptos de nómina de
 * SIIGO). Con ese orden el lector streaming emite la hoja sin haber leído los textos ni los
 * estilos: los nombres llegan como `{sharedString: n}` y la negrita se pierde. Sin textos
 * la lectura se aborta (`LecturaExcelIncompleta`); sin estilos se devuelve marcada
 * `sinEstilos`. En ambos casos `leerLibroExcelTolerante` relee el libro.
 */
async function leerLibroExcel(data: ArrayBuffer): Promise<LecturaExcel> {
  const entrada = await entradaExcelOrdenada(data);
  const wb = new ExcelJS.stream.xlsx.WorkbookReader(entrada, {
    worksheets: "emit",
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "cache",
    entries: "ignore",
  });
  const hojas: GridHoja[] = [];
  const lector = wb as unknown as { styles?: unknown };
  let sinEstilos = false;

  for await (const ws of wb) {
    // Lo que el lector ya había leído cuando emitió la hoja.
    if (lector.styles === undefined) sinEstilos = true;
    const nombreHoja = (ws as unknown as { name?: string; id?: number }).name
      ?? `Hoja ${String((ws as unknown as { id?: number }).id ?? hojas.length + 1)}`;
    const filas: CeldaCruda[][] = [];
    const negrita: boolean[][] = [];
    const filasFisicas: number[] = [];
    for await (const row of ws) {
      const crudos = (row.values as ExcelJS.CellValue[]).slice(1);
      if (crudos.some(esTextoCompartidoSinResolver)) throw new LecturaExcelIncompleta();
      const values = crudos.map((_, j) => valorCeldaExcel(row.getCell(j + 1)));
      if (!filaTieneDatos(values)) continue;
      filas.push(values);
      filasFisicas.push(row.number);
      negrita.push(negritaFilaExcel(row, values));
    }
    hojas.push({ nombre: nombreHoja, filas, negrita, filasFisicas });
  }

  return { hojas, sinEstilos };
}

/**
 * Relectura documental (ExcelJS no streaming) de un libro que el lector streaming dejó
 * incompleto. Resuelve textos y estilos sin importar el orden de las entradas del zip y
 * conserva la negrita; solo se usa hasta `LIMITE_LECTOR_DOCUMENTAL_BYTES`.
 */
async function leerLibroExcelDocumental(data: ArrayBuffer): Promise<GridHoja[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  return wb.worksheets.map((ws) => {
    const filas: CeldaCruda[][] = [];
    const negrita: boolean[][] = [];
    const filasFisicas: number[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = (row.values as ExcelJS.CellValue[]).slice(1).map(celdaExcel);
      if (!filaTieneDatos(values)) return;
      filas.push(values);
      filasFisicas.push(row.number);
      negrita.push(negritaFilaExcel(row, values));
    });
    return { nombre: ws.name, filas, negrita, filasFisicas };
  });
}

/** `GridHoja.columnaInicial` de una hoja leída con SheetJS (solo cuando no empieza en A). */
function columnaInicialDe(rango: { s: { c: number } } | null): { columnaInicial?: number } {
  return rango && rango.s.c > 0 ? { columnaInicial: rango.s.c } : {};
}

/**
 * Respaldo tolerante para OOXML producido por ERPs que Excel abre/repara, pero
 * cuya metadata no cumple estrictamente el esquema que espera ExcelJS. SheetJS
 * se usa solo si falla el lector principal: se conservan los valores, aunque un
 * libro reparado por esta vía puede no exponer la señal visual de negrita.
 */
async function leerLibroExcelAlterno(data: ArrayBuffer): Promise<GridHoja[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(new Uint8Array(data), {
    type: "array",
    raw: true,
    dense: true,
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    bookVBA: false,
  });

  const ocultaEn = (i: number) => (wb.Workbook?.Sheets?.[i]?.Hidden ?? 0) !== 0;
  return wb.SheetNames.map((nombre, indiceHoja) => {
    const ws = wb.Sheets[nombre];
    const oculta = ocultaEn(indiceHoja) ? { oculta: true } : {};
    if (!ws) return { nombre, filas: [], ...oculta };
    const rango = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]!) : null;
    const filasConHuecos = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true,
    });
    const filas: CeldaCruda[][] = [];
    const filasFisicas: number[] = [];
    for (let i = 0; i < filasConHuecos.length; i++) {
      const fila = filasConHuecos[i].map(celdaXls);
      if (!filaTieneDatos(fila)) continue;
      filas.push(fila);
      filasFisicas.push((rango?.s.r ?? 0) + i + 1);
    }
    return { nombre, filas, filasFisicas, ...columnaInicialDe(rango), ...oculta };
  });
}

/**
 * Nombres de las hojas OCULTAS de un libro OOXML, leídos de `xl/workbook.xml`: ninguno de los
 * tres lectores (streaming, documental, SheetJS) expone el estado de forma uniforme y el
 * streaming ni siquiera lo lee. Best-effort: un libro sin ese XML devuelve el conjunto vacío.
 */
async function hojasOcultasXlsx(data: ArrayBuffer): Promise<Set<string>> {
  const ocultas = new Set<string>();
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(data);
    const xml = await zip.file("xl/workbook.xml")?.async("string");
    if (!xml) return ocultas;
    const desescapar = (s: string) => s
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    for (const m of xml.matchAll(/<sheet\b([^>]*)\/?>/g)) {
      const atributos = m[1];
      if (!/\bstate="(hidden|veryHidden)"/.test(atributos)) continue;
      const nombre = /\bname="([^"]*)"/.exec(atributos)?.[1];
      if (nombre != null) ocultas.add(desescapar(nombre));
    }
  } catch {
    // Sin estado de hojas: todas se tratan como visibles.
  }
  return ocultas;
}

function marcarOcultas(hojas: GridHoja[], ocultas: ReadonlySet<string>): GridHoja[] {
  if (ocultas.size === 0) return hojas;
  return hojas.map((h) => (ocultas.has(h.nombre) ? { ...h, oculta: true } : h));
}

async function leerLibroExcelTolerante(data: ArrayBuffer): Promise<GridHoja[]> {
  const [hojas, ocultas] = await Promise.all([leerLibroExcelTolerableSinEstado(data), hojasOcultasXlsx(data)]);
  return marcarOcultas(hojas, ocultas);
}

async function leerLibroExcelTolerableSinEstado(data: ArrayBuffer): Promise<GridHoja[]> {
  const cabeDocumental = data.byteLength <= LIMITE_LECTOR_DOCUMENTAL_BYTES;
  let errorExcelJs: unknown;
  try {
    const { hojas, sinEstilos } = await leerLibroExcel(data);
    if (!sinEstilos || !cabeDocumental) return hojas;
    // Hoja emitida antes que sus estilos: se relee para recuperar la negrita y las fechas. Si
    // la relectura falla, vale la lectura streaming, que sí trae los valores.
    try {
      return await leerLibroExcelDocumental(data);
    } catch {
      return hojas;
    }
  } catch (error) {
    errorExcelJs = error;
  }
  if (errorExcelJs instanceof LecturaExcelIncompleta && cabeDocumental) {
    try {
      return await leerLibroExcelDocumental(data);
    } catch {
      // Sigue con el lector alterno.
    }
  }
  try {
    return await leerLibroExcelAlterno(data);
  } catch (errorSheetJs) {
    throw new AggregateError(
      [errorExcelJs, errorSheetJs],
      "No se pudo leer el archivo de Excel. Ábrelo en Excel, guárdalo nuevamente como .xlsx e intenta otra vez.",
    );
  }
}

export type ResultadoCeldaFisica = {
  hojaExiste: boolean;
  /** La fila está dentro del rango físico usado de la hoja, aunque esté vacía. */
  filaExiste: boolean;
  valor: CeldaCruda;
};

/**
 * Consulta puntual OOXML sin construir la grilla compacta. `row.number` conserva el
 * número físico declarado en Excel aunque el iterador no emita las filas vacías previas.
 */
async function leerCeldaFisicaExcel(
  data: ArrayBuffer,
  nombreHojaBuscada: string,
  filaBuscada: number,
  columnaBuscada: number,
): Promise<ResultadoCeldaFisica> {
  const entrada = await entradaExcelOrdenada(data);
  const wb = new ExcelJS.stream.xlsx.WorkbookReader(entrada, {
    worksheets: "emit",
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "ignore",
    entries: "ignore",
  });
  let indiceHoja = 0;
  for await (const ws of wb) {
    indiceHoja++;
    const nombreHoja = (ws as unknown as { name?: string; id?: number }).name
      ?? `Hoja ${String((ws as unknown as { id?: number }).id ?? indiceHoja)}`;
    if (nombreHoja !== nombreHojaBuscada) continue;

    let ultimaFilaFisica = 0;
    for await (const row of ws) {
      ultimaFilaFisica = Math.max(ultimaFilaFisica, row.number);
      if (row.number === filaBuscada) {
        const celda = row.getCell(columnaBuscada);
        // Texto que el lector no alcanzó a resolver (ver `leerLibroExcel`): el llamador
        // repite la consulta con SheetJS.
        if (esTextoCompartidoSinResolver(celda.value)) throw new LecturaExcelIncompleta();
        return { hojaExiste: true, filaExiste: true, valor: valorCeldaExcel(celda) };
      }
      if (row.number > filaBuscada) {
        // El iterador saltó la fila solicitada: existe dentro del rango, pero está vacía.
        return { hojaExiste: true, filaExiste: true, valor: null };
      }
    }
    return { hojaExiste: true, filaExiste: filaBuscada <= ultimaFilaFisica, valor: null };
  }
  return { hojaExiste: false, filaExiste: false, valor: null };
}

// SheetJS 0.20 lee los VALORES de BIFF8, pero elimina el índice XF/fuente de
// cada celda antes de exponer la hoja (incluso con `cellStyles`). Para un balance
// por tercero esa pérdida es funcional: SIIGO distingue la cuenta consolidada
// (negrita) de sus NIT/cédulas (sin negrita). Esta pasada mínima sobre el stream
// `/Workbook` recupera SOLO esa señal, sin interpretar fórmulas ni valores.
type CeldasNegritaBiff = Array<Map<number, Set<number>>>; // hoja → fila → columnas

const REGISTROS_CELDA_XF = new Set([
  0x0003, // BIFF2NUM
  0x0004, // BIFF2STR
  0x0006, // Formula
  0x00d6, // RString
  0x00fd, // LabelSst
  0x0203, // Number
  0x0204, // Label
  0x0205, // BoolErr
  0x027e, // RK
]);

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (u16(bytes, offset) | (u16(bytes, offset + 2) << 16)) >>> 0;
}

/**
 * Extrae las celdas en negrita de un stream BIFF5/BIFF8 ya desempaquetado.
 * Exportada para probar la decodificación binaria con registros sintéticos;
 * la ingesta pública sigue siendo `ingerir()`.
 */
export function extraerCeldasNegritaBiffXls(workbook: Uint8Array): CeldasNegritaBiff {
  const fuentesNegrita: Array<boolean | null> = [];
  const fuentePorXf: number[] = [];
  const indiceHojaPorOffset = new Map<number, number>();
  const celdas: CeldasNegritaBiff = [];
  let siguienteHojaFisica = 0;
  let hojaActual: number | null = null;

  const marcar = (fila: number, columna: number, xf: number) => {
    if (hojaActual == null) return;
    const fuente = fuentePorXf[xf];
    if (fuente == null || fuentesNegrita[fuente] !== true) return;
    const porFila = celdas[hojaActual] ?? (celdas[hojaActual] = new Map());
    const columnas = porFila.get(fila) ?? new Set<number>();
    columnas.add(columna);
    porFila.set(fila, columnas);
  };

  for (let offset = 0; offset + 4 <= workbook.length;) {
    const tipo = u16(workbook, offset);
    const largo = u16(workbook, offset + 2);
    const inicio = offset + 4;
    const fin = inicio + largo;
    if (fin > workbook.length) break;

    if (tipo === 0x0085 && largo >= 8) {
      // BoundSheet8: `lbPlyPos` apunta al BOF físico de la hoja. Conserva el
      // orden lógico de SheetNames aunque los substreams no vengan consecutivos.
      indiceHojaPorOffset.set(u32(workbook, inicio), indiceHojaPorOffset.size);
    } else if (tipo === 0x0031 && largo >= 8) {
      // BIFF reserva el índice de fuente 4; el quinto registro es la fuente 5.
      if (fuentesNegrita.length === 4) fuentesNegrita.push(null);
      const peso = u16(workbook, inicio + 6); // `bls`: 400 normal, 700 negrita
      fuentesNegrita.push(peso >= 700);
    } else if (tipo === 0x00e0 && largo >= 2) {
      fuentePorXf.push(u16(workbook, inicio));
    } else if (
      (tipo === 0x0009 || tipo === 0x0209 || tipo === 0x0409 || tipo === 0x0809)
      && largo >= 4
      && u16(workbook, inicio + 2) === 0x0010
    ) {
      hojaActual = indiceHojaPorOffset.get(offset) ?? siguienteHojaFisica;
      siguienteHojaFisica = Math.max(siguienteHojaFisica, hojaActual + 1);
    } else if (tipo === 0x000a) {
      hojaActual = null;
    } else if (hojaActual != null && REGISTROS_CELDA_XF.has(tipo) && largo >= 6) {
      marcar(u16(workbook, inicio), u16(workbook, inicio + 2), u16(workbook, inicio + 4));
    } else if (hojaActual != null && tipo === 0x00bd && largo >= 10) {
      // MulRk: fila, primera columna, pares (XF + RK), última columna.
      const fila = u16(workbook, inicio);
      const primera = u16(workbook, inicio + 2);
      const ultima = u16(workbook, fin - 2);
      for (let columna = primera; columna <= ultima; columna++) {
        const pos = inicio + 4 + (columna - primera) * 6;
        if (pos + 2 > fin - 2) break;
        marcar(fila, columna, u16(workbook, pos));
      }
    } else if (hojaActual != null && tipo === 0x00be && largo >= 8) {
      // MulBlank: fila, primera columna, lista de XF, última columna.
      const fila = u16(workbook, inicio);
      const primera = u16(workbook, inicio + 2);
      const ultima = u16(workbook, fin - 2);
      for (let columna = primera; columna <= ultima; columna++) {
        const pos = inicio + 4 + (columna - primera) * 2;
        if (pos + 2 > fin - 2) break;
        marcar(fila, columna, u16(workbook, pos));
      }
    }

    offset = fin;
  }

  return celdas;
}

/**
 * Lee un libro binario Excel 97-2003 (.xls/BIFF) a grillas por hoja.
 *
 * SheetJS se carga solo en esta rama: el flujo habitual .xlsx/.xlsm conserva
 * ExcelJS (incluida su señal de negrita) y no paga el costo de este parser.
 * Las macros o fórmulas no se ejecutan; se extraen únicamente los valores
 * almacenados en las celdas.
 */
async function leerLibroXls(data: ArrayBuffer): Promise<GridHoja[]> {
  const XLSX = await import("xlsx");
  const bytes = new Uint8Array(data);
  const wb = XLSX.read(bytes, {
    type: "array",
    raw: true,
    dense: true,
    sheetRows: 65_536,
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    bookVBA: false,
  });

  // Best-effort: un XLS válido sigue cargando aunque un productor BIFF exótico no
  // permita recuperar estilos. Nunca se sacrifica la lectura de valores por negrita.
  let negritasBiff: CeldasNegritaBiff = [];
  try {
    const cfb = XLSX.CFB.read(bytes, { type: "array" });
    const entrada = XLSX.CFB.find(cfb, "/Workbook") ?? XLSX.CFB.find(cfb, "/Book");
    const contenido = entrada?.content;
    if (contenido) negritasBiff = extraerCeldasNegritaBiffXls(new Uint8Array(contenido));
  } catch {
    negritasBiff = [];
  }

  return wb.SheetNames.map((nombre, indiceHoja) => {
    const ws = wb.Sheets[nombre];
    // Estado de la hoja en el BIFF: 0 visible, 1 oculta, 2 muy oculta.
    const oculta = (wb.Workbook?.Sheets?.[indiceHoja]?.Hidden ?? 0) !== 0 ? { oculta: true } : {};
    if (!ws) return { nombre, filas: [], ...oculta };
    const ref = ws["!ref"];
    const rango = ref ? XLSX.utils.decode_range(ref) : null;
    const filasConHuecos = XLSX.utils
      .sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: true,
        defval: null,
        // Conserva huecos SOLO durante esta pasada para alinear la fila BIFF real
        // con la grilla; se filtran inmediatamente igual que antes.
        blankrows: true,
      });
    const filas: CeldaCruda[][] = [];
    const negrita: boolean[][] = [];
    const filasFisicas: number[] = [];
    let hayNegrita = false;
    const mapaHoja = negritasBiff[indiceHoja];
    for (let i = 0; i < filasConHuecos.length; i++) {
      const fila = filasConHuecos[i].map(celdaXls);
      if (!filaTieneDatos(fila)) continue;
      filas.push(fila);
      const filaBiff = (rango?.s.r ?? 0) + i;
      filasFisicas.push(filaBiff + 1);
      const primeraColumna = rango?.s.c ?? 0;
      const columnasBold = mapaHoja?.get(filaBiff);
      const flags = fila.map((_, j) => columnasBold?.has(primeraColumna + j) === true);
      if (flags.some(Boolean)) hayNegrita = true;
      negrita.push(flags);
    }
    const inicio = columnaInicialDe(rango);
    return hayNegrita
      ? { nombre, filas, negrita, filasFisicas, ...inicio, ...oculta }
      : { nombre, filas, filasFisicas, ...inicio, ...oculta };
  });
}

function celdaXls(v: unknown): CeldaCruda {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

/**
 * Exige el contenedor XLSB antes de usar SheetJS, que también acepta texto
 * plano. Así se rechazan CSV, TXT o XLSX renombrados con extensión .xlsb.
 */
async function validarContenedorXlsb(data: ArrayBuffer): Promise<void> {
  const { default: JSZip } = await import("jszip");
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error("El archivo no es un contenedor ZIP válido (.xlsb es un paquete OPC comprimido).");
  }
  if (!zip.file("xl/workbook.bin")) {
    throw new Error("El contenedor no incluye xl/workbook.bin: no es un libro .xlsb (BIFF12) válido.");
  }
}

/**
 * Lee XLSB con valores guardados, sin ejecutar fórmulas ni macros. Conserva
 * las filas físicas y permite superar las 65.536 filas de XLS. Este lector
 * no recupera la negrita de XLSB; los perfiles no deben depender de ella.
 */
async function leerLibroXlsb(data: ArrayBuffer): Promise<GridHoja[]> {
  await validarContenedorXlsb(data);
  const XLSX = await import("xlsx");
  const wb = XLSX.read(new Uint8Array(data), {
    type: "array",
    raw: true,
    dense: true,
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    bookVBA: false,
  });

  return wb.SheetNames.map((nombre) => {
    const ws = wb.Sheets[nombre];
    if (!ws) return { nombre, filas: [] };
    const rango = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]!) : null;
    const filasConHuecos = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true,
    });
    const filas: CeldaCruda[][] = [];
    const filasFisicas: number[] = [];
    for (let i = 0; i < filasConHuecos.length; i++) {
      const fila = filasConHuecos[i].map(celdaXls);
      if (!filaTieneDatos(fila)) continue;
      filas.push(fila);
      filasFisicas.push((rango?.s.r ?? 0) + i + 1);
    }
    return { nombre, filas, filasFisicas, ...columnaInicialDe(rango) };
  });
}

/** Consulta por dirección nativa; sirve para XLS y como respaldo tolerante de OOXML. */
async function leerCeldaFisicaSheetJs(
  data: ArrayBuffer,
  nombreHoja: string,
  fila: number,
  columna: number,
): Promise<ResultadoCeldaFisica> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(new Uint8Array(data), {
    type: "array",
    raw: true,
    dense: false,
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    bookVBA: false,
  });
  const ws = wb.Sheets[nombreHoja];
  if (!ws) return { hojaExiste: false, filaExiste: false, valor: null };
  const ref = ws["!ref"];
  const ultimaFila = ref ? XLSX.utils.decode_range(ref).e.r + 1 : 0;
  const direccion = XLSX.utils.encode_cell({ r: fila - 1, c: columna - 1 });
  const celda = (ws as unknown as Record<string, { v?: unknown } | undefined>)[direccion];
  return {
    hojaExiste: true,
    filaExiste: fila <= ultimaFila,
    valor: celdaXls(celda?.v ?? null),
  };
}

// Delimitadores admitidos en texto plano (CSV y archivos planos .txt de ERP).
const DELIMITADORES_PLANO = ["\t", "|", ";", ","] as const;
export type DelimitadorPlano = (typeof DELIMITADORES_PLANO)[number];

/** Decodifica texto plano: UTF-8 estricto y, si no es UTF-8 válido (exportes latin1/windows-1252 típicos de ERP), latin1. */
function decodificarTexto(data: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("latin1").decode(data);
  }
}

/**
 * Detecta el delimitador de un texto plano contando apariciones FUERA de
 * comillas en las primeras líneas con contenido. Se prueba en orden de
 * especificidad (tab, pipe, punto y coma, coma): tab/pipe/«;» casi nunca
 * aparecen en los datos, mientras que la coma sí (decimales «1.234,56»,
 * nombres «PEREZ, JUAN») — por eso es la última. Gana el primero presente en
 * más de la mitad de las líneas; `null` si ninguno (ancho fijo u otro texto).
 */
export function detectarDelimitador(texto: string, maxLineas = 50): DelimitadorPlano | null {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim() !== "").slice(0, maxLineas);
  if (lineas.length === 0) return null;
  const lineasCon = (d: DelimitadorPlano) =>
    lineas.filter((linea) => {
      let entreComillas = false;
      for (const ch of linea) {
        if (ch === "\"") entreComillas = !entreComillas;
        else if (!entreComillas && ch === d) return true;
      }
      return false;
    }).length;
  for (const d of DELIMITADORES_PLANO) {
    if (lineasCon(d) > lineas.length / 2) return d;
  }
  return null;
}

// Comillas según RFC 4180 con dos tolerancias para archivos «a mano»:
//  - una comilla solo ABRE campo entrecomillado si está al INICIO de la celda; a mitad de
//    celda es literal (`Válvula 1/2" bronce`, `Filtro 10"`). Antes se tragaba el resto del
//    archivo (delimitadores y saltos de línea incluidos) y las filas siguientes se perdían;
//  - si un campo abierto nunca cierra (comilla huérfana al inicio), se reinterpreta esa
//    comilla como literal y se vuelve a parsear desde ahí.
function parseDelimitado(
  texto: string,
  delimitador: DelimitadorPlano,
  comillasLiterales: ReadonlySet<number> = new Set(),
  conservarFilasVacias = false,
): CeldaCruda[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let entreComillas = false;
  let aperturaEn = -1;

  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    const next = texto[i + 1];

    if (entreComillas) {
      if (ch === "\"" && next === "\"") {
        celda += "\"";
        i++;
      } else if (ch === "\"") {
        entreComillas = false;
      } else {
        celda += ch;
      }
      continue;
    }

    if (ch === "\"" && celda === "" && !comillasLiterales.has(i)) {
      entreComillas = true;
      aperturaEn = i;
    } else if (ch === "\"") {
      celda += ch; // comilla a mitad de celda (pulgadas, apodos…): literal
    } else if (ch === delimitador) {
      fila.push(celda);
      celda = "";
    } else if (ch === "\n") {
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else if (ch !== "\r") {
      celda += ch;
    }
  }

  if (entreComillas && aperturaEn >= 0) {
    // Comilla huérfana: nunca cerró. Tratarla como literal y reintentar.
    return parseDelimitado(texto, delimitador, new Set([...comillasLiterales, aperturaEn]), conservarFilasVacias);
  }

  fila.push(celda);
  filas.push(fila);

  const normalizadas = filas.map((r) =>
    r.map((v) => {
      const s = v.trim();
      if (!s) return null;
      const n = numeroCsv(s);
      return n == null ? s : n;
    }),
  );
  return conservarFilasVacias ? normalizadas : normalizadas.filter(filaTieneDatos);
}

/**
 * Texto plano delimitado (CSV o .txt de ERP) → grilla tabular. El delimitador se
 * detecta del contenido; en CSV sin delimitador claro se asume coma (compat).
 * El nombre de hoja se mantiene «csv» para AMBOS formatos: la HUELLA de los
 * perfiles guardados incluye el nombre de hoja y los .txt ya entraban por aquí.
 */
function leerTextoPlano(texto: string, delimitador: DelimitadorPlano): GridHoja[] {
  const filasConHuecos = parseDelimitado(texto, delimitador, new Set(), true);
  const filas: CeldaCruda[][] = [];
  const filasFisicas: number[] = [];
  for (let i = 0; i < filasConHuecos.length; i++) {
    if (!filaTieneDatos(filasConHuecos[i])) continue;
    filas.push(filasConHuecos[i]);
    filasFisicas.push(i + 1);
  }
  return [{ nombre: "csv", filas, filasFisicas }];
}

function numeroCsv(s: string): number | null {
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  if (/^-?\d+,\d+$/.test(s)) return Number(s.replace(",", "."));
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    return Number(s.replace(/,/g, ""));
  }
  return null;
}

/** JSON tabular (arreglo de objetos) → grilla; cualquier otro JSON → texto. */
function ingerirJson(texto: string): Ingesta {
  let parsed: unknown;
  try {
    parsed = JSON.parse(texto);
  } catch {
    return { modo: "documento", documento: { tipo: "texto", texto } };
  }
  if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null) {
    const claves = [...new Set(parsed.flatMap((o) => (o && typeof o === "object" ? Object.keys(o) : [])))];
    const filas: CeldaCruda[][] = [
      claves,
      ...parsed.map((o) =>
        claves.map((k) => {
          const v = (o as Record<string, unknown>)?.[k];
          return v == null || ["string", "number", "boolean"].includes(typeof v) ? (v as CeldaCruda) : JSON.stringify(v);
        }),
      ),
    ];
    return { modo: "tabular", hojas: [{ nombre: "json", filas, filasFisicas: filas.map((_, i) => i + 1) }] };
  }
  return { modo: "documento", documento: { tipo: "texto", texto } };
}

/**
 * Lee UNA coordenada física del archivo sin alterar la grilla compacta usada por el
 * pipeline contable. Para CSV/TXT delimitado, la fila es el número de registro incluyendo
 * registros vacíos; para Excel es el número de fila visible en la hoja.
 */
export async function leerCeldaFisicaArchivo(
  data: ArrayBuffer,
  fileName: string,
  nombreHoja: string,
  fila: number,
  columna: number,
): Promise<ResultadoCeldaFisica> {
  const formato = detectarFormato(fileName, data);
  if (formato === "xlsx") {
    try {
      return await leerCeldaFisicaExcel(data, nombreHoja, fila, columna);
    } catch {
      return leerCeldaFisicaSheetJs(data, nombreHoja, fila, columna);
    }
  }
  if (formato === "xls") return leerCeldaFisicaSheetJs(data, nombreHoja, fila, columna);
  if (formato === "xlsb") return leerCeldaFisicaSheetJs(data, nombreHoja, fila, columna);
  if (formato === "csv" || formato === "txt") {
    const texto = decodificarTexto(data);
    const delimitador = detectarDelimitador(texto) ?? (formato === "csv" ? "," : null);
    if (!delimitador || nombreHoja !== "csv") return { hojaExiste: false, filaExiste: false, valor: null };
    const filas = parseDelimitado(texto, delimitador, new Set(), true);
    return {
      hojaExiste: true,
      filaExiste: fila <= filas.length,
      valor: filas[fila - 1]?.[columna - 1] ?? null,
    };
  }
  if (formato === "desconocido") {
    try {
      return await leerCeldaFisicaExcel(data, nombreHoja, fila, columna);
    } catch {
      return leerCeldaFisicaSheetJs(data, nombreHoja, fila, columna);
    }
  }
  return { hojaExiste: false, filaExiste: false, valor: null };
}

/**
 * Ingiere el archivo. Lanza si el formato es ilegible (lo captura el orquestador
 * y lo convierte en una excepción del cargue).
 */
/**
 * Lee el archivo a grilla (tabular) o documento. Las hojas que son un reporte SAP de
 * posiciones de balance se entregan ya convertidas a balance de prueba
 * (`convertirReportesSapPosiciones`): así la IA, el editor y el perfil ven lo mismo.
 */
export async function ingerir(data: ArrayBuffer, fileName: string): Promise<Ingesta> {
  const ingesta = await ingerirFormato(data, fileName);
  return ingesta.modo === "tabular" ? { ...ingesta, hojas: convertirReportesSapPosiciones(ingesta.hojas) } : ingesta;
}

async function ingerirFormato(data: ArrayBuffer, fileName: string): Promise<Ingesta> {
  const formato = detectarFormato(fileName, data);
  switch (formato) {
    case "pdf":
      return { modo: "documento", documento: { tipo: "pdf", base64: aBase64(data) } };
    case "json":
      return ingerirJson(decodificarTexto(data));
    case "csv": {
      const texto = decodificarTexto(data);
      return { modo: "tabular", hojas: leerTextoPlano(texto, detectarDelimitador(texto) ?? ",") };
    }
    case "txt": {
      // Archivo PLANO (.txt): delimitado (tab/pipe/;/,) → grilla tabular, misma
      // ruta que CSV. Sin delimitador (ancho fijo u otro texto) → documento de
      // texto para la extracción DIRECTA con IA.
      const texto = decodificarTexto(data);
      const delimitador = detectarDelimitador(texto);
      if (delimitador) return { modo: "tabular", hojas: leerTextoPlano(texto, delimitador) };
      return { modo: "documento", documento: { tipo: "texto", texto } };
    }
    case "xlsx":
      return { modo: "tabular", hojas: await leerLibroExcelTolerante(data) };
    case "xls": {
      try {
        return { modo: "tabular", hojas: await leerLibroXls(data) };
      } catch {
        throw new Error("No se pudo leer el archivo .xls. Verifica que sea un libro de Excel 97-2003 válido y que no tenga contraseña.");
      }
    }
    case "xlsb": {
      try {
        return { modo: "tabular", hojas: await leerLibroXlsb(data) };
      } catch {
        throw new Error("No se pudo leer el archivo .xlsb. Verifica que sea un libro de Excel binario (.xlsb) válido y que no tenga contraseña.");
      }
    }
    default:
      // Último intento seguro: probar como OOXML moderno (.xlsx/.xlsm).
      try {
        return { modo: "tabular", hojas: await leerLibroExcelTolerante(data) };
      } catch {
        throw new Error("Formato de archivo no reconocido. Usa Excel (.xlsx/.xlsm/.xls/.xlsb), CSV, TXT (plano), JSON o PDF.");
      }
  }
}

// Cuántas filas del FINAL de la hoja se incluyen en la vista previa cuando el
// archivo es más largo que `maxFilas` (la fila de TOTALES suele ir al final y
// el modelo la necesita para verificar su mapeo de columnas).
const FILAS_COLA_VISTA = 10;
// Tope duro de columnas de la vista (por costo); el mínimo son las 25 de siempre.
const MAX_COLS_VISTA = 40;

/**
 * Vista previa compacta para enviar al modelo (no las filas completas): hasta
 * `maxFilas` por hoja y `maxCols` columnas, con índices 1-based para que el
 * modelo pueda referirse a filas/columnas exactas.
 * - Si la hoja excede `maxFilas`, se muestran las primeras `maxFilas − 10` y
 *   las ÚLTIMAS 10 con su índice 1-based REAL (ahí suele estar TOTALES).
 * - Las filas en negrita (Excel con estilo disponible) van marcadas `F12*:` — señal de agrupadora.
 * - `maxCols` se amplía hasta 40 si la hoja usa más de 25 columnas con datos.
 */
export function construirVistaPrevia(hojas: GridHoja[], maxFilas = 60, maxCols = 25): string {
  const partes: string[] = [];
  for (const hoja of hojas) {
    const total = hoja.filas.length;
    // Columnas adaptativas: cubre hasta la última columna CON DATOS de la hoja,
    // sin bajar del mínimo pedido ni superar el tope duro.
    const colsUsadas = hoja.filas.reduce((m, f) => {
      for (let j = f.length - 1; j >= m; j--) {
        if (f[j] != null && String(f[j]).trim() !== "") return j + 1;
      }
      return m;
    }, 0);
    const cols = Math.min(MAX_COLS_VISTA, Math.max(maxCols, colsUsadas));

    const linea = (fila: CeldaCruda[], idx0: number) => {
      const celdas = fila.slice(0, cols).map((c, j) => `C${j + 1}=${formatearCelda(c)}`);
      // Marca `*` si alguna celda no vacía de la fila va en negrita.
      const negrita = hoja.negrita?.[idx0]?.some((b, j) => b && fila[j] != null && String(fila[j]).trim() !== "") ?? false;
      return `F${idx0 + 1}${negrita ? "*" : ""}: ${celdas.join("  ")}`;
    };

    partes.push(`### Hoja "${hoja.nombre}" — ${total} fila(s)`);
    if (total <= maxFilas) {
      hoja.filas.forEach((fila, i) => partes.push(linea(fila, i)));
    } else {
      // Cabeza + cola con índices REALES: la fila TOTALES del final queda visible
      // y los índices siguen siendo válidos para el MappingSpec.
      const cabeza = Math.max(1, maxFilas - FILAS_COLA_VISTA);
      const inicioCola = Math.max(cabeza, total - FILAS_COLA_VISTA);
      for (let i = 0; i < cabeza; i++) partes.push(linea(hoja.filas[i], i));
      if (inicioCola > cabeza) partes.push(`… (${inicioCola - cabeza} filas intermedias omitidas)`);
      for (let i = inicioCola; i < total; i++) partes.push(linea(hoja.filas[i], i));
    }
  }
  return partes.join("\n");
}

function formatearCelda(c: CeldaCruda): string {
  if (c == null) return "∅";
  const s = String(c).replace(/\s+/g, " ").trim();
  return s.length > 40 ? `«${s.slice(0, 40)}…»` : `«${s}»`;
}
