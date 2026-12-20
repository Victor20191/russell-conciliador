// La respuesta propuesta en «¿El archivo trae subtotales o un total al pie?» — puro y sin el motor de
// lectura: lo usa la pantalla. Quien la decide es `totales-recomendados.ts`.
import type { SpecModulo } from "./esquema";

export type TotalesRecomendados = {
  modo: "auto" | "manual";
  /** Con «manual»: columna de la grilla (1-based) y texto que marcan las filas de total. */
  columna?: number;
  texto?: string;
  /** Por qué, para el pie de la pregunta. */
  motivo: string;
};

type Respuesta = Pick<TotalesRecomendados, "modo" | "columna" | "texto">;

/** ¿El mapeo ya tiene esa respuesta? */
export function tieneTotalesRecomendados(spec: SpecModulo, r: Respuesta): boolean {
  if (r.modo === "auto") return spec.subtotales == null || spec.subtotales === "auto";
  return spec.subtotales === "manual" && spec.subtotalesColumna === r.columna && spec.subtotalesTexto === r.texto;
}

/** El mapeo con la recomendación puesta. */
export function conTotalesRecomendados(spec: SpecModulo, r: Respuesta): SpecModulo {
  const manual = r.modo === "manual";
  return {
    ...spec,
    subtotales: manual ? "manual" : undefined,
    subtotalesColumna: manual ? r.columna : undefined,
    subtotalesTexto: manual ? r.texto : undefined,
    subtotalesFila: undefined,
    subtotalesImporteColumna: manual ? spec.subtotalesImporteColumna : undefined,
  };
}
