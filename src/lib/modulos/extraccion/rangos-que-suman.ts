// Los rangos de vencimiento que el título no deja reconocer, por la cuenta que los une — puro, sin BD.
//
// «361 >», «A 30 DIAS», «Cartera Por Vencer»… cada ERP rotula los suyos, y el que no se reconoce por
// su título queda por fuera: las edades no suman el saldo y el control sale mal (MGL, OKI, HELISA).
// Pero las columnas se explican entre sí: las de un reporte por edades van seguidas y, fila por fila,
// suman el saldo. Si un tramo de columnas seguidas lo cumple, esos son los rangos.
import type { ContenidoHoja } from "./contenido-columnas";
import type { SpecModulo } from "./esquema";
import { claseSuma, esRotuloEdad } from "../cartera/edades";

export type RangoEdad = NonNullable<SpecModulo["familias"]>[string][number];

/** Filas con saldo que hacen falta para creerle a la cuenta. */
const MINIMO_FILAS = 5;
const PROPORCION_QUE_CUMPLE = 0.95;
const TOLERANCIA = 1;
/** Columnas del tramo con alguna cifra: con una sola, el tramo es otra columna igual al saldo. */
const MINIMO_CON_CIFRAS = 2;
/** Sin ningún rango reconocido, el tramo tiene que ser claramente un reparto. */
const MINIMO_SIN_RECONOCER = 3;
const MAXIMO_TRAMO = 16;

const DE_LO_NO_VENCIDO = /por\s+vencer|sin\s+vencer|no\s+vencid|corriente|vigente|al\s+d[ií]a/i;

const vacia = (v: unknown): boolean => v == null || (typeof v === "string" && v.trim() === "");

/**
 * El tramo de columnas seguidas que suma el saldo, como rangos de vencimiento, o `null` si los que ya
 * se leen están bien o ningún tramo cumple la cuenta. Un rango reconocido que queda por fuera del tramo
 * se conserva sin sumar: el archivo lo imprime aparte («MAYOR A 360» de OKI, para deterioro).
 */
export function rangosQueSuman(
  contenido: ContenidoHoja,
  columnaSaldo: number,
  actuales: readonly RangoEdad[],
  /** Columnas de otros campos del mapeo: nunca son un rango. */
  deOtrosCampos: ReadonlySet<number>,
): RangoEdad[] | null {
  if (columnaSaldo < 1 || actuales.some((r) => r.resta)) return null;
  const filas = contenido.detalle.filter((f) => typeof f[columnaSaldo - 1] === "number" && f[columnaSaldo - 1] !== 0);
  if (filas.length < MINIMO_FILAS) return null;
  const saldo = filas.map((f) => f[columnaSaldo - 1] as number);

  /** Los importes de la columna en esas filas; `null` si trae algo que no es una cifra. */
  const importes = (c: number): number[] | null => {
    const valores: number[] = [];
    for (const f of filas) {
      const v = f[c - 1];
      if (vacia(v)) valores.push(0);
      else if (typeof v === "number") valores.push(v);
      else return null;
    }
    return valores;
  };
  const suma = (columnas: readonly (readonly number[])[]): number =>
    saldo.filter((s, i) => Math.abs(s - columnas.reduce((t, c) => t + c[i], 0)) <= TOLERANCIA).length / saldo.length;

  const sirve = new Map<number, number[]>();
  for (let c = 1; c <= contenido.ancho; c++) {
    if (c === columnaSaldo || deOtrosCampos.has(c) || contenido.titulo(c) === "") continue;
    const valores = importes(c);
    if (valores) sirve.set(c, valores);
  }
  const suman = actuales.filter((r) => claseSuma(r.clase ?? "vencido"));
  const deHoy = suman.map((r) => sirve.get(r.columna));
  if (suman.length > 0 && deHoy.every((v) => v != null) && suma(deHoy as number[][]) >= PROPORCION_QUE_CUMPLE) return null;

  const reconocidas = new Set(suman.map((r) => r.columna));
  let mejor: { desde: number; hasta: number; reconocidas: number } | null = null;
  for (const desde of sirve.keys()) {
    const tramo: number[][] = [];
    for (let c = desde; sirve.has(c) && c - desde < MAXIMO_TRAMO; c++) {
      tramo.push(sirve.get(c)!);
      const cuantas = [...reconocidas].filter((r) => r >= desde && r <= c).length;
      if (reconocidas.size > 0 ? cuantas === 0 || tramo.length < 2 : tramo.length < MINIMO_SIN_RECONOCER) continue;
      if (mejor && (cuantas < mejor.reconocidas || (cuantas === mejor.reconocidas && c - desde <= mejor.hasta - mejor.desde))) continue;
      if (tramo.filter((v) => v.some((x) => x !== 0)).length < MINIMO_CON_CIFRAS) continue;
      if (suma(tramo) >= PROPORCION_QUE_CUMPLE) mejor = { desde, hasta: c, reconocidas: cuantas };
    }
  }
  if (!mejor) return null;

  const rangos: RangoEdad[] = [];
  for (let c = mejor.desde; c <= mejor.hasta; c++) {
    const actual = actuales.find((r) => r.columna === c);
    const etiqueta = contenido.titulo(c).replace(/\s+/g, " ").slice(0, 80);
    const clase = esRotuloEdad(etiqueta)?.clase;
    rangos.push({
      columna: c,
      etiqueta: actual?.etiqueta ?? etiqueta,
      clase: clase && clase !== "excluir" ? clase : DE_LO_NO_VENCIDO.test(etiqueta) ? "corriente" : "vencido",
    });
  }
  for (const r of actuales) {
    if (r.columna < mejor.desde || r.columna > mejor.hasta) rangos.push({ ...r, clase: "excluir" });
  }
  return rangos.sort((a, b) => a.columna - b.columna);
}
