/**
 * Índice de módulos (`/modulos/[codigo]`): búsqueda y orden por columna de sus dos
 * listados —borradores por confirmar y datos cargados—.
 *
 * Puro (sin BD ni React) para poder probarlo. Replica el contrato del listado de
 * Balance Borrador (`borradores-index-client.tsx`) para que ambas pantallas
 * busquen y ordenen igual.
 */
import { claveNit } from "@/lib/nit";
import { MESES_LARGOS } from "@/lib/format";
import { esNumeroBuscado } from "@/lib/numero-borrador";

export type DireccionOrden = "asc" | "desc";

export type ColumnaOrdenModulo =
  | "numero"
  | "archivo"
  | "cliente"
  | "periodo"
  | "version"
  | "filas"
  | "total"
  | "fecha";

/** Campos que ordenan/filtran una fila del listado; los comparten borradores y cargados. */
export type FilaListadoModulo = {
  /** N.º del borrador (id de su lote); los cargados no lo tienen. */
  numero?: number | null;
  archivoNombre: string | null;
  clienteNombre: string;
  clienteNit: string | null;
  periodo: string | null;
  version: number;
  filas: number;
  total: number;
  /** ISO de la fecha que ordena la fila (creación del borrador / última carga). */
  ordenFecha: string | null;
};

export function normalizarBusqueda(valor: string | null | undefined): string {
  return (valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function marcaTiempo(valor: string | null): number {
  if (!valor) return 0;
  const fecha = Date.parse(valor);
  return Number.isFinite(fecha) ? fecha : 0;
}

function compararTexto(a: string, b: string): number {
  return a.localeCompare(b, "es", { sensitivity: "base", numeric: true });
}

/**
 * Coincide si el término aparece en archivo, razón social, NIT (con o sin DV) o período,
 * o si es el N.º del borrador.
 */
export function coincideBusquedaModulo(
  fila: Pick<
    FilaListadoModulo,
    "numero" | "archivoNombre" | "clienteNombre" | "clienteNit" | "periodo"
  >,
  busqueda: string,
): boolean {
  const termino = normalizarBusqueda(busqueda);
  if (!termino) return true;

  const nitBuscado = claveNit(busqueda);
  const nitFila = claveNit(fila.clienteNit ?? "");

  return (
    esNumeroBuscado(fila.numero, busqueda)
    || normalizarBusqueda(fila.archivoNombre).includes(termino)
    || normalizarBusqueda(fila.clienteNombre).includes(termino)
    || normalizarBusqueda(fila.clienteNit).includes(termino)
    || normalizarBusqueda(fila.periodo).includes(termino)
    || (nitBuscado.length > 0 && nitFila.includes(nitBuscado))
  );
}

/** Orden explícito por columna (texto A–Z / número o fecha menor–mayor). */
export function ordenarFilasModulo<T extends FilaListadoModulo>(
  filas: readonly T[],
  columna: ColumnaOrdenModulo,
  direccion: DireccionOrden,
): T[] {
  const dir = direccion === "asc" ? 1 : -1;
  return [...filas].sort((a, b) => {
    let cmp = 0;
    switch (columna) {
      case "numero":
        cmp = (a.numero ?? 0) - (b.numero ?? 0);
        break;
      case "archivo":
        cmp = compararTexto(a.archivoNombre ?? "", b.archivoNombre ?? "");
        break;
      case "cliente":
        cmp =
          compararTexto(a.clienteNombre, b.clienteNombre)
          || compararTexto(a.clienteNit ?? "", b.clienteNit ?? "");
        break;
      case "periodo":
        cmp = compararTexto(a.periodo ?? "", b.periodo ?? "");
        break;
      case "version":
        cmp = a.version - b.version;
        break;
      case "filas":
        cmp = a.filas - b.filas;
        break;
      case "total":
        cmp = a.total - b.total;
        break;
      case "fecha":
        cmp = marcaTiempo(a.ordenFecha) - marcaTiempo(b.ordenFecha);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    // Desempate estable: lo más reciente primero y, si empatan, por archivo.
    return (
      marcaTiempo(b.ordenFecha) - marcaTiempo(a.ordenFecha)
      || compararTexto(a.archivoNombre ?? "", b.archivoNombre ?? "")
    );
  });
}

/** Texto A→Z al primer clic; números y fechas de mayor a menor. */
export function direccionInicialColumnaModulo(
  columna: ColumnaOrdenModulo,
): DireccionOrden {
  return columna === "archivo" || columna === "cliente" || columna === "periodo"
    ? "asc"
    : "desc";
}

/**
 * Filtro del buscador sobre el listado AGRUPADO de cargados (cliente → períodos).
 *
 * Si el término identifica al cliente (razón social o NIT, con o sin DV) se
 * conserva la tarjeta completa; si no, se dejan solo los períodos que coinciden
 * por su etiqueta o por el archivo, y la tarjeta desaparece si no queda ninguno.
 */
export function filtrarGruposCargaModulo<
  P extends { periodo: string; archivoNombre: string | null },
  G extends { clienteNombre: string; clienteNit: string | null; periodos: P[] },
>(grupos: readonly G[], busqueda: string): G[] {
  const termino = normalizarBusqueda(busqueda);
  if (!termino) return [...grupos];

  const nitBuscado = claveNit(busqueda);

  return grupos.flatMap((grupo) => {
    const coincideCliente =
      normalizarBusqueda(grupo.clienteNombre).includes(termino)
      || normalizarBusqueda(grupo.clienteNit).includes(termino)
      || (nitBuscado.length > 0 && claveNit(grupo.clienteNit ?? "").includes(nitBuscado));
    if (coincideCliente) return [grupo];

    const periodos = grupo.periodos.filter(
      (periodo) =>
        normalizarBusqueda(periodo.periodo).includes(termino)
        || normalizarBusqueda(periodo.archivoNombre).includes(termino),
    );
    return periodos.length > 0 ? [{ ...grupo, periodos }] : [];
  });
}

/**
 * Estado con que el listado de cargados rotula un período: «Cerrado» si su conciliación está en
 * firme y, si no, «Vigente» (la fila siempre muestra la versión que representa al período). Es la
 * ÚNICA regla: la celda «Estado» y el filtro la comparten. Hasta el 29/Sep/2026 había además
 * «Congelado» e «Histórica», que nunca se daban: ningún cargue de módulo se congela y las versiones
 * reemplazadas no son filas del listado (se ven en «Versiones»).
 */
export type EstadoPeriodoModulo = "cerrado" | "vigente";

export const ESTADOS_PERIODO_MODULO: readonly { valor: EstadoPeriodoModulo; etiqueta: string }[] = [
  { valor: "vigente", etiqueta: "Vigente" },
  { valor: "cerrado", etiqueta: "Cerrado" },
];

export function estadoPeriodoModulo(periodo: { conciliacionCerrada: unknown | null }): EstadoPeriodoModulo {
  return periodo.conciliacionCerrada ? "cerrado" : "vigente";
}

type PeriodoConEstado = Parameters<typeof estadoPeriodoModulo>[0];

/** Períodos por estado en todo el listado (alimenta los contadores del filtro). */
export function contarPeriodosPorEstado<G extends { periodos: PeriodoConEstado[] }>(
  grupos: readonly G[],
): Record<EstadoPeriodoModulo, number> {
  const conteo: Record<EstadoPeriodoModulo, number> = { vigente: 0, cerrado: 0 };
  for (const grupo of grupos) for (const periodo of grupo.periodos) conteo[estadoPeriodoModulo(periodo)] += 1;
  return conteo;
}

/**
 * Deja solo los períodos con el estado pedido y descarta la tarjeta del cliente que se queda sin
 * ninguno. `null` = todos los estados.
 */
export function filtrarGruposPorEstado<G extends { periodos: PeriodoConEstado[] }>(
  grupos: readonly G[],
  estado: EstadoPeriodoModulo | null,
): G[] {
  if (!estado) return [...grupos];
  return grupos.flatMap((grupo) => {
    const periodos = grupo.periodos.filter((periodo) => estadoPeriodoModulo(periodo) === estado);
    return periodos.length > 0 ? [{ ...grupo, periodos }] : [];
  });
}

/**
 * Filtros por AÑO y por CORTE del listado de cargues. El período de un cargue es su mes
 * (`2026-09`) y su corte es el último día de ese mes. `null` = sin filtrar por ese dato.
 */
export type FiltroPeriodoModulo = { anio: string | null; periodo: string | null };
export const SIN_FILTRO_PERIODO_MODULO: FiltroPeriodoModulo = { anio: null, periodo: null };

export const anioDePeriodoModulo = (periodo: string): string => periodo.slice(0, 4);

/** Aplica un cambio de los selectores: al pasar a otro año, el corte de un año distinto deja de aplicar. */
export function cambiarFiltroPeriodoModulo(actual: FiltroPeriodoModulo, cambio: Partial<FiltroPeriodoModulo>): FiltroPeriodoModulo {
  const nuevo = { ...actual, ...cambio };
  return nuevo.periodo && nuevo.anio && anioDePeriodoModulo(nuevo.periodo) !== nuevo.anio ? { ...nuevo, periodo: null } : nuevo;
}

/** `2026-09` → «30 Septiembre 2026» (fin de mes); otro formato se deja como viene. */
export function etiquetaCortePeriodoModulo(periodo: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(periodo);
  if (!m) return periodo;
  const ultimoDia = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return `${ultimoDia} ${MESES_LARGOS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

/** Deja los períodos del año y del corte pedidos, y quita la tarjeta del cliente que queda vacía. */
export function filtrarGruposPorPeriodo<G extends { periodos: { periodo: string }[] }>(
  grupos: readonly G[],
  filtro: FiltroPeriodoModulo,
): G[] {
  if (!filtro.anio && !filtro.periodo) return [...grupos];
  return grupos.flatMap((grupo) => {
    const periodos = grupo.periodos.filter((p) =>
      (!filtro.anio || anioDePeriodoModulo(p.periodo) === filtro.anio) && (!filtro.periodo || p.periodo === filtro.periodo));
    return periodos.length > 0 ? [{ ...grupo, periodos }] : [];
  });
}

/** Años y cortes que existen en el listado, del más reciente al más antiguo. */
export function opcionesPeriodoModulo(
  grupos: readonly { periodos: { periodo: string }[] }[],
  anio: string | null,
): { anios: string[]; cortes: { valor: string; etiqueta: string }[] } {
  const periodos = [...new Set(grupos.flatMap((g) => g.periodos.map((p) => p.periodo)))].sort((a, b) => b.localeCompare(a));
  return {
    anios: [...new Set(periodos.map(anioDePeriodoModulo))],
    cortes: periodos
      .filter((p) => !anio || anioDePeriodoModulo(p) === anio)
      .map((p) => ({ valor: p, etiqueta: etiquetaCortePeriodoModulo(p) })),
  };
}
