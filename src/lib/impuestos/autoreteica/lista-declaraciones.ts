// Filtros y orden de las listas de declaraciones de un cargue de AutoReteICA («Por confirmar» y
// «Confirmadas»). Puro: lo usa la pantalla con las filas que ya tiene. Ordenar usa el mismo criterio
// que las tablas de módulos (`ordenarFilas`): estable y con los vacíos al final.

import { ordenarFilas, type OrdenTabla } from "@/lib/modulos/orden-tabla";

/** Lo que tienen en común las filas de las dos listas. */
export type FilaListaIca = {
  municipioId: number;
  municipio: string;
  /** Mes en que termina el período (ordena «Bimestre 02» antes que «Bimestre 10» y un mes antes que otro). */
  mesFinal: number | null;
  periodo: string | null;
  tipo: string;
  numero: string | null;
  nombreArchivo: string;
  clase?: string | null;
  establecimiento?: string | null;
  controles?: readonly { nivel: string }[];
  totalAPagar?: string | null;
  confirmadoEn?: string | null;
};

/** Qué se ve según los controles (solo en «Por confirmar»). */
export type FiltroControlesIca = "" | "impiden" | "listas" | "con_avisos" | "sin_observaciones";

export const OPCIONES_CONTROLES_ICA: { value: FiltroControlesIca; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "impiden", label: "Con algo por resolver" },
  { value: "listas", label: "Nada impide confirmar" },
  { value: "con_avisos", label: "Con avisos" },
  { value: "sin_observaciones", label: "Sin observaciones" },
];

export type FiltrosListaIca = {
  texto: string;
  /** `municipioId` en texto, o vacío. */
  municipio: string;
  /** La etiqueta del período, «sin_periodo» o vacío. */
  periodo: string;
  tipo: string;
  clase: string;
  controles: FiltroControlesIca;
};

export const FILTROS_LISTA_VACIOS: FiltrosListaIca = { texto: "", municipio: "", periodo: "", tipo: "", clase: "", controles: "" };

/** El valor del filtro de período para una declaración sin período. */
export const SIN_PERIODO = "sin_periodo";

export const hayFiltrosIca = (f: FiltrosListaIca) => Object.values(f).some((v) => v.trim() !== "");

/** Sin tildes ni mayúsculas, para buscar «cucuta» y encontrar «Cúcuta». */
const normal = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es").trim();

const bloquean = (f: FilaListaIca) => (f.controles ?? []).filter((c) => c.nivel === "bloquea").length;
const avisos = (f: FilaListaIca) => (f.controles ?? []).filter((c) => c.nivel !== "bloquea").length;

function cumpleControles(f: FilaListaIca, filtro: FiltroControlesIca): boolean {
  switch (filtro) {
    case "impiden":
      return bloquean(f) > 0;
    case "listas":
      return bloquean(f) === 0;
    case "con_avisos":
      return avisos(f) > 0;
    case "sin_observaciones":
      return (f.controles ?? []).length === 0;
    default:
      return true;
  }
}

/**
 * Las filas que cumplen todos los filtros. El texto busca, sin tildes ni mayúsculas, en el municipio,
 * el período, el número, el archivo y el establecimiento: cada palabra debe estar en alguno de ellos
 * («cucuta 0426» encuentra la de Cúcuta con número 042679).
 */
export function filtrarDeclaracionesIca<T extends FilaListaIca>(filas: readonly T[], f: FiltrosListaIca): T[] {
  const palabras = normal(f.texto).split(/\s+/).filter(Boolean);
  return filas.filter((d) => {
    if (f.municipio && String(d.municipioId) !== f.municipio) return false;
    if (f.periodo && (f.periodo === SIN_PERIODO ? d.periodo != null : d.periodo !== f.periodo)) return false;
    if (f.tipo && d.tipo !== f.tipo) return false;
    if (f.clase && (d.clase ?? "") !== f.clase) return false;
    if (!cumpleControles(d, f.controles)) return false;
    if (palabras.length > 0) {
      const donde = [d.municipio, d.periodo, d.numero, d.nombreArchivo, d.establecimiento].filter(Boolean).map((s) => normal(String(s)));
      if (!palabras.every((p) => donde.some((s) => s.includes(p)))) return false;
    }
    return true;
  });
}

/**
 * Si una de las escogidas se puede confirmar desde la lista: sin nada por resolver y sin avisos. La que
 * tiene algo, aunque sea un aviso, se confirma una por una en «Revisar», viéndola contra su original.
 */
export const confirmableEnBloqueIca = (f: FilaListaIca) => (f.controles ?? []).length === 0;

/** Las escogidas, separadas en las que se confirman desde la lista y las que hay que abrir en «Revisar». */
export function separarEscogidasIca<T extends FilaListaIca>(filas: readonly T[]): { confirmables: T[]; aRevisar: T[] } {
  const confirmables: T[] = [];
  const aRevisar: T[] = [];
  for (const f of filas) (confirmableEnBloqueIca(f) ? confirmables : aRevisar).push(f);
  return { confirmables, aRevisar };
}

/** Las columnas que se ordenan de menor a mayor como números. */
const NUMERICAS = new Set(["periodo", "controles", "total"]);

/**
 * El valor por el que se ordena cada columna. El período, por su mes final; los controles, primero
 * por lo que impide confirmar y luego por los avisos.
 */
export function valorOrdenIca(f: FilaListaIca, columna: string): unknown {
  switch (columna) {
    case "municipio":
      return f.municipio;
    case "periodo":
      return f.mesFinal;
    case "clase":
      return f.clase;
    case "tipo":
      return f.tipo;
    case "numero":
      return f.numero;
    case "archivo":
      return f.nombreArchivo;
    case "controles":
      return bloquean(f) * 1000 + avisos(f);
    case "total":
      return f.totalAPagar == null ? null : Number(f.totalAPagar);
    case "confirmada":
      return f.confirmadoEn;
    default:
      return null;
  }
}

export function ordenarDeclaracionesIca<T extends FilaListaIca>(filas: readonly T[], orden: OrdenTabla): T[] {
  return ordenarFilas(filas, orden, valorOrdenIca, (c) => NUMERICAS.has(c));
}

/** Las opciones de los filtros, sacadas de las filas: solo lo que hay. */
export function opcionesFiltrosIca(filas: readonly FilaListaIca[]) {
  const municipios = new Map<number, string>();
  const periodos = new Map<string, number>();
  let sinPeriodo = false;
  const tipos = new Set<string>();
  const clases = new Set<string>();
  for (const f of filas) {
    municipios.set(f.municipioId, f.municipio);
    if (f.periodo == null) sinPeriodo = true;
    else periodos.set(f.periodo, Math.min(periodos.get(f.periodo) ?? 99, f.mesFinal ?? 99));
    tipos.add(f.tipo);
    if (f.clase) clases.add(f.clase);
  }
  const porNombre = (a: string, b: string) => a.localeCompare(b, "es");
  return {
    municipios: [...municipios].sort((a, b) => porNombre(a[1], b[1])).map(([id, nombre]) => ({ value: String(id), label: nombre })),
    periodos: [
      ...[...periodos].sort((a, b) => a[1] - b[1] || porNombre(a[0], b[0])).map(([p]) => ({ value: p, label: p })),
      ...(sinPeriodo ? [{ value: SIN_PERIODO, label: "Sin período" }] : []),
    ],
    tipos: [...tipos].sort(porNombre).map((t) => ({ value: t, label: t })),
    clases: [...clases].sort(porNombre).map((c) => ({ value: c, label: c })),
  };
}
