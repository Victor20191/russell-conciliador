// «No trae total» en la carga y el borrador que igual compara un total. Puro, sin BD.
//
// La respuesta «No trae total» solo quita la celda ubicada a mano: la lectura sigue reconociendo las
// filas rotuladas «Total» (para no sumarlas dos veces) y, si una es el total del archivo, el borrador
// la usa como control. Es útil y se conserva, pero sin decirlo parecía que la respuesta se ignoraba
// (NATURFAR, 2/Dic/2026). Aquí se decide cuándo avisarlo y cómo identificar esa fila.
import type { DescriptorModulo } from "./descriptores";
import { datosCorreccionDeLote } from "./correccion-lectura";
import { esRotuloTotal } from "./subtotales";

/** La fila del total tal como quedó en el borrador. */
export type FilaTotalBorrador = {
  filaNum: number;
  clasificador?: string | null;
  datos: Record<string, unknown>;
  /** Por qué la lectura la marcó como total («gran_total:rotulo,negrita»). */
  motivo?: string | null;
  /** Lo que se decidió a mano en el borrador («Marcar total»). */
  tipoFilaForzado?: string | null;
};

export type TotalReconocido = {
  filaNum: number;
  /** Cómo se reconoció: por el texto de la fila, por un rótulo que no quedó en sus columnas o por su importe. */
  por: "texto" | "rotulo" | "importe";
  /** El texto de la fila («TOTAL GENERAL»), cuando `por` es «texto». */
  rotulo: string | null;
  /** Fórmula del valor («Subtotal − Dcto. Prods. − Dcto. Cial.»): el total no está escrito en una sola celda. */
  formula: string | null;
};

/** ¿En la carga de este borrador se respondió «No trae total»? Solo se pregunta al leer con patrón. */
export function respondioSinTotal(specJson: unknown, origenExtraccion: string | null | undefined): boolean {
  if (origenExtraccion !== "patron") return false;
  return datosCorreccionDeLote(specJson, true).respuestas.total?.trae === false;
}

/** La fórmula del valor que dejó la lectura en el lote (`detalleValor`: « · valor = A − B · …»). */
export function formulaValorDeLote(specJson: unknown): string | null {
  const crudo = specJson != null && typeof specJson === "object" ? (specJson as Record<string, unknown>).detalleValor : null;
  if (typeof crudo !== "string") return null;
  const m = /(?:^|· )valor = (.+?)(?: · valor de «|$)/.exec(crudo.trim());
  return m?.[1].trim() || null;
}

const textoLimpio = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t || null;
};

/**
 * El aviso del total reconocido, o `null` si no hay que darlo: se ubicó la celda, la carga no lo
 * preguntó, el archivo no tiene total comparable o la fila la marcó una persona en el borrador.
 */
export function totalReconocido(
  descriptor: Pick<DescriptorModulo, "columnas">,
  lote: { specJson: unknown; origenExtraccion: string | null | undefined },
  fila: FilaTotalBorrador | null | undefined,
): TotalReconocido | null {
  if (!fila || !respondioSinTotal(lote.specJson, lote.origenExtraccion)) return null;
  if (fila.tipoFilaForzado === "total") return null;
  const textos = [...descriptor.columnas.map((c) => fila.datos[c.nombre]), fila.clasificador];
  const rotulo = textos.map(textoLimpio).find((t): t is string => t != null && esRotuloTotal(t)) ?? null;
  const senales = (fila.motivo ?? "").split(":")[1]?.split(",") ?? [];
  const conRotulo = senales.some((s) => s === "rotulo" || s === "rotulo_debil" || s === "marca_manual");
  return {
    filaNum: fila.filaNum,
    por: rotulo != null ? "texto" : conRotulo ? "rotulo" : "importe",
    rotulo,
    formula: formulaValorDeLote(lote.specJson),
  };
}
