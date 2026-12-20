// Nómina con cada concepto en su propia columna — puro, sin BD.
//
// El acumulado de SOFSIN imprime un renglón por empleado y 42 columnas «Concepto 003», «Concepto 010»…
// El módulo lee un concepto por fila: ese reporte no se puede mapear, por bien que cuadre su total.
import type { ContenidoHoja } from "../extraccion/contenido-columnas";

/** Con menos, son columnas sueltas (el sueldo básico, el auxilio) junto a un concepto por fila. */
const MINIMO_COLUMNAS = 5;
/** Parte de las filas con un concepto escrito para creer que sí viene por fila. */
const CONCEPTO_POR_FILA = 0.5;

const TITULO_NUMERADO = /^conceptos?\s*[-#:]?\s*\d+/i;
const TITULO_DE_CONCEPTO =
  /\b(?:sueldo|salario|auxilio|aux\.?|recargo|extras?|dominical|festiv[oa]s?|incapacidad|inca?p\.?|licencia|vacaciones|prima|cesant[ií]as?|bonificaci[oó]n|comisi[oó]n(?:es)?|libranza|embargo|fondo|salud|pensi[oó]n|retenci[oó]n|retefuente|indemnizaci[oó]n|pr[eé]stamo)\b/i;

/** Cuántas columnas traen un concepto cada una, o 0 si el archivo lo trae por fila. */
export function conceptosEnColumnas(contenido: ContenidoHoja, columnaConcepto: number): number {
  if (columnaConcepto >= 1) {
    const p = contenido.perfil(columnaConcepto);
    if (p.llenas / Math.max(1, contenido.detalle.length) >= CONCEPTO_POR_FILA && p.conLetras / p.llenas >= CONCEPTO_POR_FILA) return 0;
  }
  const titulos: string[] = [];
  for (let c = 1; c <= contenido.ancho; c++) titulos.push(contenido.titulo(c).trim());
  const numeradas = titulos.filter((t) => TITULO_NUMERADO.test(t)).length;
  if (numeradas >= MINIMO_COLUMNAS) return numeradas;
  const nombradas = titulos.filter((t, i) => {
    if (!TITULO_DE_CONCEPTO.test(t)) return false;
    const p = contenido.perfil(i + 1);
    return p.llenas > 0 && p.cifras === p.llenas;
  }).length;
  return nombradas >= MINIMO_COLUMNAS ? nombradas : 0;
}
