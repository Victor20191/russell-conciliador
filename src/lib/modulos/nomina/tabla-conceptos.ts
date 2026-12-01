// Filtros y orden de la tabla de /config/conceptos-nomina. Puro: la pantalla entrega las filas
// (una por concepto y centro de costo, con sus cuentas) y aquí se filtran y ordenan.

/** Lo que la tabla necesita de cada concepto para filtrarlo y ordenarlo. */
export type FilaTablaConcepto = {
  clienteNombre: string;
  codigo: string;
  agruparPor: string;
  agrupador: string;
  concepto: string | null;
  grupo: string | null;
  origen: string;
  actualizadoEn: number;
  cuentas: { codigo: string; cuentaCliente: string }[];
};

/** Valor de un filtro: '' = todos. Código y concepto son texto que se busca DENTRO del valor. */
export type FiltrosConceptos = {
  codigo: string;
  concepto: string;
  grupo: string;
  centro: string;
  russell: string;
  origen: string;
  llave: string;
};

export const FILTROS_VACIOS: FiltrosConceptos = { codigo: "", concepto: "", grupo: "", centro: "", russell: "", origen: "", llave: "" };

/** Sin tildes, minúsculas y espacios colapsados: «Prima» encuentra «PRIMA DE SERVICIOS». */
const normalizarTexto = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * El nombre del concepto para filtrar: el guardado o, en un concepto guardado POR NOMBRE que no
 * tiene otro, su llave (que es el nombre).
 */
const nombreParaFiltro = (f: FilaTablaConcepto) => f.concepto || (f.agruparPor === "concepto" ? f.codigo : "");

const contiene = (valor: string, buscado: string) => normalizarTexto(valor).includes(normalizarTexto(buscado));

/** Valores especiales de los filtros (no chocan con datos reales: llevan «@»). */
export const SIN_GRUPO = "@sin-grupo";
export const SIN_CENTRO = "@todos-los-centros";
export const SIN_RUSSELL = "@sin-russell";
export const DE_CONTROL = "@control";

/** ¿La cuenta del cliente es de control (pasivo/activo/ingreso) y no del gasto? */
export const esCuentaControl = (cuentaCliente: string) => /^[1-4]/.test(cuentaCliente);

function cumpleRussell(f: FilaTablaConcepto, valor: string): boolean {
  if (valor === SIN_RUSSELL) return f.cuentas.some((c) => !c.codigo && !esCuentaControl(c.cuentaCliente));
  if (valor === DE_CONTROL) return f.cuentas.some((c) => !c.codigo && esCuentaControl(c.cuentaCliente));
  return f.cuentas.some((c) => c.codigo === valor);
}

export function filtrarConceptos<T extends FilaTablaConcepto>(filas: readonly T[], filtros: FiltrosConceptos): T[] {
  return filas.filter(
    (f) =>
      (!filtros.codigo.trim() || contiene(f.codigo, filtros.codigo)) &&
      (!filtros.concepto.trim() || contiene(nombreParaFiltro(f), filtros.concepto)) &&
      (!filtros.grupo || (filtros.grupo === SIN_GRUPO ? !f.grupo : f.grupo === filtros.grupo)) &&
      (!filtros.centro || (filtros.centro === SIN_CENTRO ? !f.agrupador : f.agrupador === filtros.centro)) &&
      (!filtros.russell || cumpleRussell(f, filtros.russell)) &&
      (!filtros.origen || f.origen === filtros.origen) &&
      (!filtros.llave || f.agruparPor === filtros.llave),
  );
}

export function hayFiltros(filtros: FiltrosConceptos): boolean {
  return Object.values(filtros).some((v) => v.trim() !== "");
}

const porTexto = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });

/** Opciones de cada filtro con lo que hay en las filas, ordenadas. */
export function opcionesFiltros(filas: readonly FilaTablaConcepto[]) {
  const codigos = new Set<string>();
  const conceptos = new Set<string>();
  const grupos = new Set<string>();
  const centros = new Set<string>();
  const russell = new Set<string>();
  const origenes = new Set<string>();
  const llaves = new Set<string>();
  let sinGrupo = false;
  let sinCentro = false;
  let sinRussell = false;
  let control = false;
  for (const f of filas) {
    codigos.add(f.codigo);
    const nombre = nombreParaFiltro(f);
    if (nombre) conceptos.add(nombre);
    if (f.grupo) grupos.add(f.grupo);
    else sinGrupo = true;
    if (f.agrupador) centros.add(f.agrupador);
    else sinCentro = true;
    for (const c of f.cuentas) {
      if (c.codigo) russell.add(c.codigo);
      else if (esCuentaControl(c.cuentaCliente)) control = true;
      else sinRussell = true;
    }
    origenes.add(f.origen);
    llaves.add(f.agruparPor);
  }
  return {
    /** Sugerencias para escribir el código y el nombre (los filtros aceptan cualquier texto). */
    codigos: [...codigos].sort(porTexto),
    conceptos: [...conceptos].sort(porTexto),
    grupos: [...grupos].sort(porTexto),
    sinGrupo,
    centros: [...centros].sort(porTexto),
    sinCentro,
    russell: [...russell].sort(porTexto),
    sinRussell,
    control,
    origenes: [...origenes].sort(porTexto),
    llaves: [...llaves].sort(porTexto),
  };
}

export type ColumnaOrden = "cliente" | "codigo" | "concepto" | "grupo" | "centro" | "cuentaCliente" | "russell" | "origen" | "actualizado";
export type Orden = { columna: ColumnaOrden; dir: "asc" | "desc" } | null;

/** Clic en un encabezado: primero ascendente, luego descendente y luego el orden original. */
export function siguienteOrden(actual: Orden, columna: ColumnaOrden): Orden {
  if (!actual || actual.columna !== columna) return { columna, dir: "asc" };
  return actual.dir === "asc" ? { columna, dir: "desc" } : null;
}

/** Primera cuenta del cliente del concepto ('' si todas se asignaron directo a Russell). */
const primeraCuentaCliente = (f: FilaTablaConcepto) => f.cuentas.find((c) => c.cuentaCliente)?.cuentaCliente ?? "";
/** Primera cuenta Russell del concepto ('' si ninguna llegó a Russell). */
const primeraRussell = (f: FilaTablaConcepto) => f.cuentas.find((c) => c.codigo)?.codigo ?? "";

function valorDe(f: FilaTablaConcepto, columna: ColumnaOrden, etiquetaOrigen: (o: string) => string): string | number {
  switch (columna) {
    case "cliente": return f.clienteNombre;
    case "codigo": return f.codigo;
    case "concepto": return f.concepto ?? "";
    case "grupo": return f.grupo ?? "";
    case "centro": return f.agrupador;
    case "cuentaCliente": return primeraCuentaCliente(f);
    case "russell": return primeraRussell(f);
    case "origen": return etiquetaOrigen(f.origen);
    case "actualizado": return f.actualizadoEn;
  }
}

/**
 * Ordena por la columna elegida. Los vacíos (sin nombre, sin grupo, «todos» los centros) van al
 * final en los dos sentidos; los empates conservan el orden original. Sin orden, devuelve la
 * misma lista.
 */
export function ordenarConceptos<T extends FilaTablaConcepto>(
  filas: T[],
  orden: Orden,
  etiquetaOrigen: (origen: string) => string = (o) => o,
): T[] {
  if (!orden) return filas;
  const signo = orden.dir === "asc" ? 1 : -1;
  return filas
    .map((f, i) => ({ f, i, v: valorDe(f, orden.columna, etiquetaOrigen) }))
    .sort((a, b) => {
      const vacioA = a.v === "";
      const vacioB = b.v === "";
      if (vacioA !== vacioB) return vacioA ? 1 : -1;
      const cmp = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : porTexto(String(a.v), String(b.v));
      return cmp !== 0 ? cmp * signo : a.i - b.i;
    })
    .map((x) => x.f);
}
