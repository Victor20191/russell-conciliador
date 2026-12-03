// NOMBRE DEL AGRUPADOR que el usuario le pone en el borrador a los grupos que no traen nombre
// del archivo — puro, sin BD.
//
// Dos grupos del borrador los nombra el sistema, no el archivo:
//  - «(sin clasificar)»: el archivo no trae la columna del clasificador (la cuenta en Cartera y
//    CxP) y la fila queda con el clasificador nulo; en Ingresos, «Notas crédito» a secas;
//  - el de un agrupador único para todo el archivo: se sugiere «GLOBAL» y, en un archivo de Ingresos
//    de un solo tipo, con su nombre («Facturas · GLOBAL», «Notas crédito · GLOBAL»…).
// El del agrupador único se puede cambiar SIEMPRE, también después de nombrarlo: ningún nombre de
// ese borrador salió del archivo. Con un solo tipo, el nombre conserva su prefijo, para que ese
// renglón no se junte con los de otro tipo.
// Con un nombre propio se concilian como un renglón más del Consolidado. En un anexo, un nombre
// que ya usa el cargue destino junta las filas en ese renglón (comparten la cuenta); uno nuevo
// abre un renglón aparte, con su propia cuenta. Un nombre que ya tiene cuenta en la memoria del
// cliente la trae sola el mes siguiente: por eso se ofrecen.
import type { SpecModulo } from "./extraccion/esquema";
import { CLASIFICADOR_GLOBAL } from "./extraccion/transformar";
import { clasificadorRenglonPropio, leerContenidoDeLote, nombraContenido, prefijoRenglonPropio, tieneRenglonPropio, type ContenidoArchivo, type ContenidoConPrefijo } from "./ingresos/contenido-archivo";
import { modoClasificadorDe } from "./perfil-modulo";
import { SIN_CLASIFICAR } from "./promocion";

export const MAX_NOMBRE_CLASIFICADOR = 80;

/** Grupo del borrador que nombra el sistema. */
export type GrupoSinNombre = "sin_clasificar" | "global";

/** Cómo se leyó el borrador: lo que decide qué agrupadores se pueden nombrar y con qué prefijo. */
export type LecturaAgrupador = {
  /** Agrupador único para todo el archivo. */
  unico: boolean;
  /** Qué trae el archivo (Ingresos); null en los demás módulos. */
  contenido: ContenidoArchivo | null;
};

export function lecturaAgrupadorDeLote(specJson: unknown): LecturaAgrupador {
  const spec = (specJson != null && typeof specJson === "object" ? specJson : {}) as Pick<SpecModulo, "clasificadorModo" | "arrastrarClasificador">;
  return { unico: modoClasificadorDe(spec as SpecModulo) === "global", contenido: leerContenidoDeLote(specJson)?.contenido ?? null };
}

/** El tipo cuyo prefijo conserva el nombre; null si el nombre va tal cual. */
export function prefijoDeLectura({ unico, contenido }: LecturaAgrupador): ContenidoConPrefijo | null {
  if (contenido == null || contenido === "mixto") return null;
  // Facturas con columna de agrupador: sus renglones no llevan prefijo.
  return contenido === "facturas" && !unico ? null : contenido;
}

/** Los nombres que pone el sistema en esa lectura (y los que puso antes). */
function nombresDelSistema(lectura: LecturaAgrupador): Map<string, GrupoSinNombre> {
  const nombres = new Map<string, GrupoSinNombre>([["", "sin_clasificar"], [CLASIFICADOR_GLOBAL, "global"]]);
  const prefijo = prefijoDeLectura(lectura);
  if (prefijo) {
    nombres.set(clasificadorRenglonPropio(prefijo, CLASIFICADOR_GLOBAL), "global");
    // «Notas crédito» a secas: la fila no trae concepto (o un agrupador único leído antes).
    if (tieneRenglonPropio(prefijo)) nombres.set(prefijoRenglonPropio(prefijo), lectura.unico ? "global" : "sin_clasificar");
  }
  return nombres;
}

/** A qué grupo del sistema pertenece un clasificador; null si lo trajo el archivo o ya se nombró. */
export function grupoSinNombreDe(clasificador: string | null | undefined, lectura: LecturaAgrupador = { unico: false, contenido: null }): GrupoSinNombre | null {
  return nombresDelSistema(lectura).get(clasificador?.trim() ?? "") ?? null;
}

/** ¿Se le puede poner (o cambiar) el nombre a ese agrupador del borrador? */
export function esNombrable(clasificador: string | null | undefined, lectura: LecturaAgrupador): boolean {
  return lectura.unico || grupoSinNombreDe(clasificador, lectura) != null;
}

export type GrupoNombrable = {
  /** El nombre con que está en el borrador; null = sin clasificar. */
  actual: string | null;
  grupo: GrupoSinNombre;
  /** Sigue con el nombre que sugirió el sistema. */
  sugerido: boolean;
  etiqueta: string;
  filas: number;
  total: number;
};

const MAX_GRUPOS_NOMBRADOS = 5;

/**
 * Los agrupadores del borrador que se pueden nombrar: los que nombró el sistema y, con agrupador
 * único, también el que ya se nombró. Si las filas se repartieron a mano en muchos, solo los primeros.
 */
export function gruposNombrables(
  grupos: readonly { clasificador: string | null; filas: number; total: number }[],
  lectura: LecturaAgrupador,
): GrupoNombrable[] {
  const salida = grupos.flatMap((g): GrupoNombrable[] => {
    if (!esNombrable(g.clasificador, lectura)) return [];
    const actual = g.clasificador?.trim() || null;
    const delSistema = grupoSinNombreDe(actual, lectura);
    return [{ actual, grupo: delSistema ?? "global", sugerido: delSistema != null, etiqueta: actual ?? SIN_CLASIFICAR, filas: g.filas, total: g.total }];
  });
  return salida.filter((g) => g.sugerido || salida.length <= MAX_GRUPOS_NOMBRADOS);
}

/** Con prefijo, los nombres de otro tipo no se ofrecen: juntarían sus filas con las de ese renglón. */
function admiteNombre(prefijo: ContenidoConPrefijo | null, nombre: string): boolean {
  if (!prefijo) return true;
  if (prefijo !== "facturas") return nombraContenido(prefijo, nombre);
  return !(["notas_credito", "devoluciones", "notas_debito"] as const).some((c) => nombraContenido(c, nombre));
}

/**
 * El nombre con que queda el agrupador: con su prefijo, salvo que ya lo nombre. Las facturas pueden
 * tomar tal cual un nombre que el cliente ya usa (`existentes`), para juntarse con ese renglón y
 * traer su cuenta.
 */
export function nombreFinalAgrupador(escrito: string, prefijo: ContenidoConPrefijo | null, existentes: readonly string[]): string {
  const nombre = escrito.replace(/\s+/g, " ").trim();
  if (!prefijo || !nombre) return nombre;
  if (prefijo === "facturas" && existentes.includes(nombre) && admiteNombre(prefijo, nombre)) return nombre;
  return clasificadorRenglonPropio(prefijo, nombre);
}

/** Forma comparable: sin mayúsculas, tildes ni espacios de más. */
export const comparableNombre = (texto: string): string =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Valida y limpia el nombre escrito. Letras, números y signos se aceptan tal cual. */
export function normalizarNombreClasificador(texto: unknown): { ok: true; nombre: string } | { ok: false; message: string } {
  const nombre = String(texto ?? "").replace(/\s+/g, " ").trim();
  if (!nombre) return { ok: false, message: "Escribe el nombre del agrupador." };
  if (nombre.length > MAX_NOMBRE_CLASIFICADOR) {
    return { ok: false, message: `El nombre del agrupador admite hasta ${MAX_NOMBRE_CLASIFICADOR} caracteres.` };
  }
  if (comparableNombre(nombre) === comparableNombre(SIN_CLASIFICAR)) {
    return { ok: false, message: `«${SIN_CLASIFICAR}» es el nombre de las filas sin agrupador: escribe otro.` };
  }
  return { ok: true, nombre };
}

export type OpcionNombreClasificador = {
  nombre: string;
  /** Por qué se ofrece: «ya en la v3 · se junta con esas filas», «usado antes · R-130505»… */
  detalle: string;
  /** Está en el cargue al que se suma el anexo: elegirlo junta las filas en ese renglón. */
  enDestino: boolean;
};

/**
 * Nombres que se ofrecen: los del cargue destino del anexo, los que ya tienen cuenta en la
 * memoria del cliente y los que ya trae el propio borrador. Sin repetir ni ofrecer los nombres
 * del sistema; primero los del destino, después los de la memoria.
 */
export function opcionesNombreClasificador(input: {
  destino?: { version: number; nombres: readonly (string | null)[] } | null;
  memoria?: readonly { nombre: string; cuentas: readonly string[] }[];
  delBorrador?: readonly (string | null)[];
  /** Un solo tipo de documento: solo se ofrecen nombres de ese tipo. */
  prefijo?: ContenidoConPrefijo | null;
  /** Los nombres actuales de los agrupadores que se van a nombrar. */
  excluir?: readonly (string | null)[];
}): OpcionNombreClasificador[] {
  const excluidos = new Set((input.excluir ?? []).map((n) => n?.trim() ?? ""));
  const opciones = new Map<string, { nombre: string; detalles: string[]; enDestino: boolean; orden: number }>();
  const sumar = (crudo: string | null | undefined, detalle: string, orden: number, enDestino = false) => {
    const nombre = crudo?.trim() ?? "";
    if (!nombre || excluidos.has(nombre) || comparableNombre(nombre) === comparableNombre(SIN_CLASIFICAR)) return;
    if (!admiteNombre(input.prefijo ?? null, nombre)) return;
    const previa = opciones.get(nombre);
    if (previa) {
      if (!previa.detalles.includes(detalle)) previa.detalles.push(detalle);
      previa.enDestino ||= enDestino;
      previa.orden = Math.min(previa.orden, orden);
      return;
    }
    opciones.set(nombre, { nombre, detalles: [detalle], enDestino, orden });
  };
  if (input.destino) {
    for (const n of input.destino.nombres) sumar(n, `ya en la v${input.destino.version} · se junta con esas filas`, 0, true);
  }
  for (const m of input.memoria ?? []) {
    const cuentas = [...new Set(m.cuentas.filter(Boolean))];
    sumar(m.nombre, cuentas.length ? `usado antes · ${cuentas.map((c) => `R-${c}`).join(", ")}` : "usado antes", 1);
  }
  for (const n of input.delBorrador ?? []) sumar(n, "en este borrador", 2);
  return [...opciones.values()]
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"))
    .map(({ nombre, detalles, enDestino }) => ({ nombre, detalle: detalles.join(" · "), enDestino }));
}

/**
 * Opción que se parece a lo escrito salvo en mayúsculas, tildes o espacios: serían dos renglones
 * distintos del Consolidado («Mercancía» ≠ «MERCANCIA»). null si es idéntica o no se parece.
 */
export function nombreParecido(escrito: string, opciones: readonly Pick<OpcionNombreClasificador, "nombre">[]): string | null {
  const limpio = escrito.replace(/\s+/g, " ").trim();
  if (!limpio) return null;
  const comparable = comparableNombre(limpio);
  const parecida = opciones.find((o) => o.nombre !== limpio && comparableNombre(o.nombre) === comparable);
  return parecida?.nombre ?? null;
}
