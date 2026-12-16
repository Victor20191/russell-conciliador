import { ORIGEN_MANUAL_CUENTA, ORIGEN_MANUAL_GRUPO, ORIGEN_MANUAL_NIVEL } from "./mapeo-cliente-config";

export type AlcanceHomologacion = "solo" | "grupo";

/**
 * Largo del prefijo de «Todas las cuentas que empiezan por…»: 6 es el grupo de
 * siempre (regla `manual`); 4 y 2 son reglas de nivel (`manual_nivel`), para mover
 * de una vez, p. ej., todas las 74* a la 740505.
 */
export type NivelGrupo = 2 | 4 | 6;

export const NIVELES_GRUPO: readonly NivelGrupo[] = [2, 4, 6];

/** Nombre del nivel PUC de cada largo de prefijo (mismo rótulo que el árbol del balance). */
export const NOMBRE_NIVEL_GRUPO: Record<NivelGrupo, string> = { 2: "Grupo", 4: "Cuenta", 6: "Subcuenta" };

export function parseAlcanceHomologacion(value: unknown): AlcanceHomologacion | null {
  return value === "solo" || value === "grupo" ? value : null;
}

/** Sin nivel (formularios anteriores) es el grupo de 6, como siempre; un valor inválido es `null`. */
export function parseNivelGrupo(value: unknown): NivelGrupo | null {
  if (value == null || value === "") return 6;
  const n = Number(value);
  return n === 2 || n === 4 || n === 6 ? n : null;
}

/**
 * Niveles que se le ofrecen a una cuenta del cliente: los prefijos de 2 y 4 más
 * cortos que el código, y el grupo de 6 cuando la cuenta lo tiene (para una cuenta
 * de 6 dígitos el grupo es ella misma y sus descendientes, como hoy).
 */
export function nivelesDisponibles(cuentaCliente: string): NivelGrupo[] {
  return NIVELES_GRUPO.filter((n) => (n === 6 ? cuentaCliente.length >= 6 : cuentaCliente.length > n));
}

/**
 * Traduce el alcance elegido en el modal a (a) qué filas del balance actual se
 * reescriben, (b) cuáles del cargue por tercero ligado, (c) qué prefijo juzga la
 * conciliación en firme y (d) qué se memoriza en `cuentas_cliente` para las
 * próximas cargas del cliente.
 *
 * AMBOS alcances memorizan: una homologación hecha a mano se respeta en el
 * siguiente período. Lo que cambia es la GRANULARIDAD — una excepción de esa sola
 * cuenta, el grupo de 6 dígitos o un prefijo de 4 o 2 (regla de nivel).
 */
export function resolverAlcanceHomologacion(
  alcance: AlcanceHomologacion,
  contexto: { detalleId: number; encabezadoId: number; cuenta6: string; cuenta8: string },
  nivel: NivelGrupo = 6,
) {
  if (alcance === "solo") {
    return {
      prefijo: null,
      filtroDetalle: { id: contexto.detalleId },
      filtroTercero: { cuenta8: contexto.cuenta8 },
      memoriaCliente: { codigo: contexto.cuenta8, origen: ORIGEN_MANUAL_CUENTA, propagaGrupo: false },
    };
  }
  if (nivel === 6) {
    return {
      prefijo: contexto.cuenta6,
      filtroDetalle: { encabezadoId: contexto.encabezadoId, cuenta6: contexto.cuenta6 },
      filtroTercero: { cuenta6: contexto.cuenta6 },
      memoriaCliente: { codigo: contexto.cuenta6, origen: ORIGEN_MANUAL_GRUPO, propagaGrupo: true },
    };
  }
  const prefijo = contexto.cuenta8.slice(0, nivel);
  return {
    prefijo,
    filtroDetalle: { encabezadoId: contexto.encabezadoId, cuenta8: { startsWith: prefijo } },
    filtroTercero: { cuenta8: { startsWith: prefijo } },
    memoriaCliente: { codigo: prefijo, origen: ORIGEN_MANUAL_NIVEL, propagaGrupo: true },
  };
}

/**
 * Vista previa del alcance sobre las cuentas del balance que se está viendo: cuántas
 * entran, cuántas cambian de destino y cuántas de esas traían una homologación al
 * 100 % (puesta a mano o por código exacto) que se reemplaza. Pura: la pantalla le
 * pasa las hojas del árbol.
 */
export function previaAlcanceHomologacion<T extends { code: string; std: string | null; coincidencia: number | null }>(
  cuentas: readonly T[],
  prefijo: string,
  destino: string,
) {
  const dentro = cuentas.filter((c) => c.code.startsWith(prefijo));
  const cambian = dentro.filter((c) => c.std !== destino);
  return {
    cuentas: dentro.length,
    cambian,
    yaEstaban: dentro.length - cambian.length,
    alCien: cambian.filter((c) => c.std != null && c.coincidencia === 100).length,
  };
}
