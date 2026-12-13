// El tipo de las sanciones de AutoReteICA (campos 10 y 11) — puro, sin BD.
//
// Las sanciones van por su orden en el formulario («Sanción 1» y «Sanción 2»), no por su tipo: el
// renglón de cada una es siempre el mismo en un municipio y la homologación lo resuelve. El tipo
// (extemporaneidad, corrección, inexactitud, por no declarar u otra) cambia de una declaración a otra:
// lo elige quien revisa, en cada sanción con valor. Si el formulario marca el tipo con una casilla, se
// muestra como pista, pero no se elige solo.

import { CAMPOS_SANCION_ICA, numeroCampoIca, type CampoSancionIca, type ClasificacionIca } from "./campos";

export const TIPOS_SANCION_ICA = ["extemporaneidad", "correccion", "inexactitud", "no_declarar", "otra"] as const;
export type TipoSancionIca = (typeof TIPOS_SANCION_ICA)[number];
export const esTipoSancionIca = (v: unknown): v is TipoSancionIca => typeof v === "string" && (TIPOS_SANCION_ICA as readonly string[]).includes(v);

export const NOMBRE_TIPO_SANCION_ICA: Record<TipoSancionIca, string> = {
  extemporaneidad: "Extemporaneidad",
  correccion: "Corrección",
  inexactitud: "Inexactitud",
  no_declarar: "Por no declarar",
  otra: "Otra",
};

/** Lo que se escribe en «¿Cuál?» cuando el tipo es «Otra». */
export const MAX_CUAL_SANCION_ICA = 80;

/** El tipo elegido para una sanción; `cual` solo en «Otra». */
export type TipoSancionElegidaIca = { tipo: TipoSancionIca; cual: string | null };

/** El tipo de cada sanción, por campo (solo las que lo tienen elegido). */
export type TiposSancionIca = Partial<Record<CampoSancionIca, TipoSancionElegidaIca>>;

/** «Sanción 1 (10)». */
export const nombreSancionIca = (campo: CampoSancionIca) => `sanción ${campo === "sancion_1" ? "1" : "2"} (${numeroCampoIca(campo)})`;

/** «Extemporaneidad»; «Otra: por no enviar información». */
export function textoTipoSancionIca(t: TipoSancionElegidaIca): string {
  return t.tipo === "otra" && t.cual ? `Otra: ${t.cual}` : NOMBRE_TIPO_SANCION_ICA[t.tipo];
}

/** ¿El tipo está completo? «Otra» pide además cuál. */
export const tipoSancionCompletoIca = (t: TipoSancionElegidaIca | null | undefined): t is TipoSancionElegidaIca =>
  t != null && (t.tipo !== "otra" || (t.cual ?? "").trim() !== "");

const limpio = (s: string | null | undefined) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CUAL_SANCION_ICA);
  return t === "" ? null : t;
};

/** Los tipos válidos de lo que llega (de la pantalla o de lo guardado): lo que no se entiende se deja fuera. */
export function normalizarTiposSancionIca(tipos: unknown): TiposSancionIca {
  const salida: TiposSancionIca = {};
  if (!tipos || typeof tipos !== "object") return salida;
  for (const campo of CAMPOS_SANCION_ICA) {
    const t = (tipos as Record<string, unknown>)[campo];
    if (!t || typeof t !== "object") continue;
    const { tipo, cual } = t as { tipo?: unknown; cual?: unknown };
    if (!esTipoSancionIca(tipo)) continue;
    salida[campo] = { tipo, cual: tipo === "otra" ? limpio(typeof cual === "string" ? cual : null) : null };
  }
  return salida;
}

/** Un renglón como lo miran las sanciones: su campo y su valor. */
type RenglonConValor = { campo: ClasificacionIca | null; valor: number | null };

/** La suma de cada sanción, en centavos para no arrastrar el error binario. */
function sumaSancion(renglones: readonly RenglonConValor[], campo: CampoSancionIca): number {
  return renglones.filter((r) => r.campo === campo).reduce((s, r) => s + Math.round((r.valor ?? 0) * 100), 0) / 100;
}

/** Las sanciones con valor mayor que 0: las que piden tipo. */
export function sancionesConValorIca(renglones: readonly RenglonConValor[]): { campo: CampoSancionIca; valor: number }[] {
  return CAMPOS_SANCION_ICA.map((campo) => ({ campo, valor: sumaSancion(renglones, campo) })).filter((s) => s.valor > 0);
}

/** Las sanciones con valor que todavía no tienen el tipo (o que son «Otra» sin decir cuál). */
export function sancionesSinTipoIca(
  renglones: readonly RenglonConValor[],
  tipos: TiposSancionIca,
): { campo: CampoSancionIca; valor: number; falta: "tipo" | "cual" }[] {
  return sancionesConValorIca(renglones)
    .filter((s) => !tipoSancionCompletoIca(tipos[s.campo]))
    .map((s) => ({ ...s, falta: tipos[s.campo]?.tipo === "otra" ? ("cual" as const) : ("tipo" as const) }));
}

/** Los tipos que se guardan: solo los de las sanciones con valor (el de una sanción en 0 no dice nada). */
export function tiposSancionVigentesIca(renglones: readonly RenglonConValor[], tipos: TiposSancionIca): TiposSancionIca {
  const salida: TiposSancionIca = {};
  for (const s of sancionesConValorIca(renglones)) {
    const t = tipos[s.campo];
    if (t) salida[s.campo] = t;
  }
  return salida;
}

/** Las columnas de `declaracion_ica_cargada` con el tipo de cada sanción. */
export type ColumnasTipoSancionIca = { tipoSancion1: string | null; cualSancion1: string | null; tipoSancion2: string | null; cualSancion2: string | null };

export function columnasTiposSancionIca(tipos: TiposSancionIca): ColumnasTipoSancionIca {
  return {
    tipoSancion1: tipos.sancion_1?.tipo ?? null,
    cualSancion1: tipos.sancion_1?.cual ?? null,
    tipoSancion2: tipos.sancion_2?.tipo ?? null,
    cualSancion2: tipos.sancion_2?.cual ?? null,
  };
}

/** Los tipos guardados en las columnas de la declaración. */
export function tiposSancionDeColumnasIca(c: ColumnasTipoSancionIca): TiposSancionIca {
  return normalizarTiposSancionIca({
    sancion_1: c.tipoSancion1 ? { tipo: c.tipoSancion1, cual: c.cualSancion1 } : null,
    sancion_2: c.tipoSancion2 ? { tipo: c.tipoSancion2, cual: c.cualSancion2 } : null,
  });
}
