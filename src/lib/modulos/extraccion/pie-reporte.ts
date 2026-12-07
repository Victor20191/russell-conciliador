// Pie de página que el ERP imprime al final de cada hoja del reporte — puro.
//
// Su texto puede caer en la columna del identificador y el número de página en la del saldo, y si
// el ERP lo imprime en una celda combinada a lo ancho de la fila (SIIGO), en TODAS las columnas: el
// lector de importes le quita las letras a «Procesado en: noviembre 26 2026 08:50» y lee
// 2.620.260.850 en cada columna de importe. Leído como una fila más era un tercero que sumaba al
// módulo. Se reconoce porque todo lo que trae la fila son marcas de pie o de página: un tercero con
// importes nunca cumple eso.
//
// Los pies que se reconocen solos son los que ya se han visto en los reportes de los clientes. Uno
// nuevo lo marca el usuario en la carga («¿El archivo trae pie de página?») mientras se agrega aquí.

/** Nombre de producto con versión de tres partes: «Siesa Enterprise Net 1.25.0», «SBS 1.25.0». */
const VERSION_SOFTWARE = /[a-z]{2,}.*\b\d+\.\d+\.\d+\b/i;
/** Fecha y hora de proceso o impresión del reporte: «Procesado en: Enero 02 2026 16:26» (SIIGO), «Impreso por SAP Business One». */
const IMPRESION = /^(?:procesado|impreso)\s+(?:en|el|por)\b/i;
/** Crédito del software con su sitio web: «Sistemas Administrativo ZoftKrates - ZhSoft - www.zhsystems.com» (HGI). */
const SITIO_WEB = /\bwww\.[a-z0-9-]+(?:\.[a-z]{2,})+\b/i;
/** Número de página en una sola celda: «Page 94 of 94», «Página 3 de 12», «Pág. 1 / 1». */
const PAGINA_EN_TEXTO = /^(?:p[aá]g(?:ina)?\.?|page)\s*\d{1,4}\s*(?:de|of|\/)\s*\d{1,4}$/i;
/** Lo único que acompaña al pie: «Pág.», «Página», «de», «/» y números de página. */
const MARCA_PAGINA = /^(?:p[aá]g(?:ina)?\.?|page|de|of|\/|\d{1,4})$/i;

/** ¿Es este texto una marca de pie del reporte (no solo un número de página suelto)? */
function esMarcaDePie(texto: string): boolean {
  return VERSION_SOFTWARE.test(texto) || IMPRESION.test(texto) || SITIO_WEB.test(texto) || PAGINA_EN_TEXTO.test(texto);
}

export function esPieDeReporte(celdas: readonly unknown[]): boolean {
  const textos = celdas
    .map((celda) => (celda == null ? "" : String(celda).trim()))
    .filter((texto) => texto !== "");
  if (!textos.some(esMarcaDePie)) return false;
  return textos.every((texto) => esMarcaDePie(texto) || MARCA_PAGINA.test(texto));
}

/** El texto con que se nombra una fila de pie: su primera celda con texto. */
export function textoDelPie(celdas: readonly unknown[]): string {
  for (const celda of celdas) {
    const texto = celda == null ? "" : String(celda).trim();
    if (texto) return texto;
  }
  return "";
}

/**
 * Texto comparable de un pie: sin tildes ni mayúsculas, espacios colapsados y cada cifra como «#».
 * Así «Procesado en: Enero 02 2026 16:26» de la hoja 1 reconoce al de la hoja 2 aunque cambie la
 * hora, y «Página 1 de 3» al «Página 2 de 3».
 */
export function textoComparablePie(texto: unknown): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

/** ¿Un texto sirve como marca de pie de página? Debe traer letras: una cifra suelta marcaría importes. */
export function textoPieValido(texto: string): boolean {
  return /\p{L}{3,}/u.test(texto) && texto.trim().length <= 120;
}

/**
 * ¿Esta fila repite el pie que el analista marcó en la carga (`pieColumna` + `pieTexto`)? Se compara
 * la celda de esa columna con el texto marcado, cifras aparte.
 */
export function esPieMarcado(celdas: readonly unknown[], columna: number | undefined, texto: string | undefined): boolean {
  if (!columna || columna < 1 || !texto) return false;
  const marcado = textoComparablePie(texto);
  return marcado !== "" && textoComparablePie(celdas[columna - 1]) === marcado;
}

export type PieReconocido = {
  /** Fila de Excel de la primera vez que aparece. */
  fila: number;
  texto: string;
  /** Cuántas filas del archivo lo traen (una por página). */
  veces: number;
};

/**
 * Los pies de página que la plataforma reconoce sola en una hoja, desde la primera fila de datos:
 * uno por texto comparable, con su primera fila. Lo muestra la carga como respuesta propuesta.
 */
export function piesReconocidos(
  filas: readonly (readonly unknown[] | undefined)[],
  desde: number,
  filaFisica: (indice: number) => number = (indice) => indice + 1,
): PieReconocido[] {
  const porTexto = new Map<string, PieReconocido>();
  for (let r = Math.max(0, desde); r < filas.length; r++) {
    const fila = filas[r] ?? [];
    if (!esPieDeReporte(fila)) continue;
    const texto = textoDelPie(fila);
    const llave = textoComparablePie(texto);
    const previo = porTexto.get(llave);
    if (previo) previo.veces++;
    else porTexto.set(llave, { fila: filaFisica(r), texto, veces: 1 });
  }
  return [...porTexto.values()];
}
