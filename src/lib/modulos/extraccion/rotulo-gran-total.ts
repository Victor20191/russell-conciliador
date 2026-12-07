// Filas de datos rotuladas como el GRAN total del archivo («Total general», «Total», «Gran total»).
// Con «¿El archivo trae subtotales o un total al pie?» = «No trae totales», la lectura no busca filas
// de total: si el rótulo cae en una columna mapeada (SIIGO lo imprime en la de «Identificación») y
// la fila no va en negrita, entra como un renglón más y el total del archivo se suma dos veces
// (CxP de CORPORACION SUPERARSE). La aparta solo la negrita en la celda del clasificador o del valor
// (`esAgrupadoraPorNegrita` del transform): en ese CxP va en negrita, pero su celda del valor está
// vacía. El editor de mapeo y la carga avisan con esto. Puro.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { SpecModulo } from "./esquema";
import { esRotuloGranTotal } from "../subtotales";
import { letraColumnaModulo } from "../perfil-modulo";

export type FilaRotuloGranTotal = {
  /** Fila de Excel. */
  filaNum: number;
  /** Columna del rótulo en la grilla (1-based, como las del spec). */
  columna: number;
  /** Celda de Excel del rótulo («A179»). */
  celda: string;
  texto: string;
  /** Columnas de la grilla (1-based) en negrita: si una es la del clasificador o la del valor, la lectura la aparta. */
  negritas: number[];
};

/** Cuántas filas rotuladas se devuelven: el aviso nombra la primera. */
const MAXIMO_FILAS = 5;

/** Filas desde `desde` (índice 0-based de la grilla) con el rótulo del gran total en alguna celda de texto. */
export function filasRotuloGranTotal(hoja: GridHoja, desde: number): FilaRotuloGranTotal[] {
  const filas: FilaRotuloGranTotal[] = [];
  for (let r = Math.max(0, desde); r < hoja.filas.length && filas.length < MAXIMO_FILAS; r++) {
    const fila = hoja.filas[r] ?? [];
    const c = fila.findIndex((v) => typeof v === "string" && esRotuloGranTotal(v));
    if (c < 0) continue;
    const filaNum = hoja.filasFisicas?.[r] ?? r + 1;
    filas.push({
      filaNum,
      columna: c + 1,
      celda: `${letraColumnaModulo(c + 1 + (hoja.columnaInicial ?? 0))}${filaNum}`,
      texto: String(fila[c]).trim(),
      negritas: (hoja.negrita?.[r] ?? []).flatMap((n, i) => (n ? [i + 1] : [])),
    });
  }
  return filas;
}

/**
 * Las filas rotuladas que el mapeo leería como renglones: solo con «No trae totales», con el rótulo
 * en una columna mapeada y sin negrita en la celda del clasificador ni en la del valor. Vacío en
 * cualquier otro caso.
 */
export function totalesQueSeSumarian(
  spec: Pick<SpecModulo, "subtotales" | "columnas">,
  filas: readonly FilaRotuloGranTotal[] | undefined,
  roles: { clasificador: string; valor: string },
): FilaRotuloGranTotal[] {
  if (spec.subtotales !== "nunca" || !filas?.length) return [];
  const mapeadas = new Set(Object.values(spec.columnas).filter((c) => c >= 1));
  const clave = [spec.columnas[roles.clasificador] ?? 0, spec.columnas[roles.valor] ?? 0].filter((c) => c >= 1);
  return filas.filter((f) => mapeadas.has(f.columna) && !clave.some((c) => f.negritas.includes(c)));
}
