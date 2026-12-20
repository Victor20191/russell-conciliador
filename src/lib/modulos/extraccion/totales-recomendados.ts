// «¿El archivo trae subtotales o un total al pie?»: qué responder en un patrón nuevo — puro, sin BD.
//
// «Detectarlas solas» sirve para la mayoría, y también cuando la muestra no trae totales: el archivo
// de otro cliente con el mismo formato puede traerlos. Solo falla cuando el rótulo va en la columna
// de un dato del documento («Total Cliente» donde van los números de factura, INDAER): la fila parece
// un documento más y se suma. Ahí se recomienda «Indicarlas yo» con la columna y el texto ya puestos,
// y solo si con eso dejan de sumarse.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import { esRotuloTotal } from "../subtotales";
import type { SpecModulo } from "./esquema";
import { conTotalesRecomendados, type TotalesRecomendados } from "./respuesta-totales";
import { transformarModulo } from "./transformar";

type FilaRotulada = { filaNum: number; columna: number; texto: string };

const lleno = (v: unknown): boolean => v != null && String(v).trim() !== "";

/**
 * Filas cuyo rótulo dice «Total…» y que no traen ningún otro dato de texto o fecha: un cliente que se
 * llame «TOTAL ELÉCTRICOS S.A.S.» trae su NIT o su factura en la misma fila, y no es un total.
 */
function filasRotuladas(descriptor: DescriptorModulo, hoja: GridHoja, spec: SpecModulo): FilaRotulada[] {
  const deDato = descriptor.columnas
    .filter((rc) => rc.tipo === "texto" || rc.tipo === "fecha")
    .map((rc) => spec.columnas[rc.nombre] ?? 0)
    .filter((c) => c >= 1);
  const filas: FilaRotulada[] = [];
  for (let r = Math.max(0, spec.primeraFilaDatos - 1); r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const i = fila.findIndex((v) => typeof v === "string" && esRotuloTotal(v));
    if (i < 0 || deDato.some((c) => c !== i + 1 && lleno(fila[c - 1]))) continue;
    filas.push({ filaNum: hoja.filasFisicas?.[r] ?? r + 1, columna: i + 1, texto: String(fila[i]).replace(/\s+/g, " ").trim() });
  }
  return filas;
}

/**
 * Con qué empiezan todos los rótulos: «Total Cliente .....» y «Total Cliente 890» → «Total Cliente».
 * Si el del pie dice otra cosa («Totales»), queda «Total», que los marca a todos.
 */
function comienzoComun(textos: readonly string[]): string {
  let comun = textos[0]?.split(" ") ?? [];
  for (const t of textos.slice(1)) {
    const palabras = t.split(" ");
    let n = 0;
    while (n < comun.length && comun[n].toLowerCase() === palabras[n]?.toLowerCase()) n++;
    comun = comun.slice(0, n);
  }
  while (comun.length > 1 && !/\p{L}/u.test(comun[comun.length - 1])) comun = comun.slice(0, -1);
  const texto = comun.join(" ").replace(/[\s:.\-–]+$/, "").slice(0, 80);
  return texto || (textos.length > 0 && textos.every((t) => /total/i.test(t)) ? "Total" : "");
}

/** La respuesta que se propone para los totales del archivo con ese mapeo. */
export function recomendarTotales(descriptor: DescriptorModulo, hoja: GridHoja, spec: SpecModulo): TotalesRecomendados {
  const rotuladas = filasRotuladas(descriptor, hoja, spec);
  if (rotuladas.length === 0) {
    return { modo: "auto", motivo: "En esta muestra no vimos filas que digan «Total». Si otro archivo con el mismo formato las trae, se reconocen solas." };
  }
  const seSuman = (prueba: SpecModulo): FilaRotulada[] => {
    const leidas = new Map(transformarModulo(descriptor, prueba, hoja).filas.map((f) => [f.filaNum, f]));
    return rotuladas.filter((t) => {
      const f = leidas.get(t.filaNum);
      return f != null && f.tipoFila === "movimiento" && !f.omitida && f.valor !== 0;
    });
  };
  // Sin columna del agrupador, la lectura se prueba con uno único: aquí solo importan los totales.
  const sinAgrupador = (spec.columnas[descriptor.clasificador] ?? 0) < 1 && !descriptor.clasificadorAlterno;
  const solas = conTotalesRecomendados(sinAgrupador ? { ...spec, clasificadorModo: "global" } : spec, { modo: "auto" });
  const escapan = seSuman(solas);
  const cuantas = rotuladas.length === 1 ? "La fila que dice «Total» se reconoce sola." : `Las ${rotuladas.length} filas que dicen «Total» se reconocen solas.`;
  if (escapan.length === 0) return { modo: "auto", motivo: cuantas };

  const columna = escapan[0].columna;
  const texto = comienzoComun(rotuladas.filter((t) => t.columna === columna).map((t) => t.texto));
  if (esRotuloTotal(texto) && seSuman(conTotalesRecomendados(solas, { modo: "manual", columna, texto })).length === 0) {
    return {
      modo: "manual",
      columna,
      texto,
      motivo: `${escapan.length === 1 ? "Una fila dice" : `${escapan.length} filas dicen`} «${texto}» en una columna que en los demás renglones trae otro dato: detectadas solas, se sumarían.`,
    };
  }
  return { modo: "auto", motivo: `${escapan.length === 1 ? "Una fila que dice «Total» se lee" : `${escapan.length} filas que dicen «Total» se leen`} como renglón: revísalas en la prueba del mapeo.` };
}
