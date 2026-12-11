// Llave del rótulo de un renglón de la declaración (D6) — puro, sin BD.
//
// Rótulo normalizado (sin tildes, mayúsculas ni puntuación), SIN el número de renglón y SIN la
// fórmula entre paréntesis, más la columna y el número de aparición del mismo rótulo en el
// documento. Así resiste los cambios de numeración (Valledupar cambió del BIM 1 al BIM 4) y
// distingue los rótulos repetidos (Girardot trae «SANCIÓN» en el 11 y en el 14; Magangué repite del
// 28 al 31 en la liquidación y en «Pagos»).

import { normalizarTextoMunicipio } from "./municipios";

/** Número o código de renglón al inicio del rótulo: «22.», «19.3», «C4», «Renglón 16:». */
const RENGLON_AL_INICIO = /^\s*(?:rengl[oó]n|casilla|n[°º.o]?)?\s*[A-Za-z]{0,2}\d+(?:[.,]\d+)*\s*[.):\-–]?\s+/i;

/** Una fórmula entre paréntesis: lleva números, operadores o la palabra «renglón». */
function esFormula(contenido: string): boolean {
  return /\d|[+\-=*x×]\s*\d|rengl|casilla/i.test(contenido);
}

/** El rótulo sin número de renglón ni fórmula, normalizado. */
export function normalizarRotuloIca(rotulo: string | null | undefined): string {
  let t = String(rotulo ?? "");
  t = t.replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (todo, a?: string, b?: string) => (esFormula(a ?? b ?? "") ? " " : todo));
  t = t.replace(RENGLON_AL_INICIO, "");
  return normalizarTextoMunicipio(t);
}

/** La base de la llave: el rótulo normalizado o, si el formulario no lo trae, el código del renglón. */
function baseDeLlave(rotulo: string | null | undefined, renglon: string | null | undefined): string {
  const r = normalizarRotuloIca(rotulo);
  if (r !== "") return r;
  const codigo = normalizarTextoMunicipio(renglon);
  return codigo ? `RENGLON ${codigo}` : "SIN ROTULO";
}

export type RenglonParaLlave = { rotulo: string | null | undefined; columna?: string | null; renglon?: string | null };

/** Llave de un renglón con su número de aparición (1 la primera vez). */
export function llaveRotuloIca(r: RenglonParaLlave, aparicion: number): string {
  return `${baseDeLlave(r.rotulo, r.renglon)}|${normalizarTextoMunicipio(r.columna)}|${aparicion}`;
}

/** Las llaves de todos los renglones de una declaración, en su orden: la aparición se cuenta por rótulo y columna. */
export function llavesRotulosIca(renglones: readonly RenglonParaLlave[]): string[] {
  const vistas = new Map<string, number>();
  return renglones.map((r) => {
    const sinAparicion = `${baseDeLlave(r.rotulo, r.renglon)}|${normalizarTextoMunicipio(r.columna)}`;
    const aparicion = (vistas.get(sinAparicion) ?? 0) + 1;
    vistas.set(sinAparicion, aparicion);
    return `${sinAparicion}|${aparicion}`;
  });
}
