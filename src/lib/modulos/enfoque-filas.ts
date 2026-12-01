// «Ir a la fila» desde las alertas del borrador de un módulo: qué filas del archivo muestra la
// tabla cuando se toca «fila N» en un aviso. Lógica pura: la pantalla arma el enfoque desde la
// alerta y la acción del detalle lo valida antes de consultar.
//
// Las filas se nombran por su número en la hoja original (`filaNum`), el mismo que ve el
// usuario en Excel y en la columna «Fila Excel» del detalle.
import type { ControlGrupo } from "./subtotales";

/** Lo que la tabla del borrador muestra al tocar una fila en una alerta. */
export type EnfoqueFilas = {
  /** Filas sueltas del archivo (por ejemplo, todos los subtotales que no cuadran). */
  filas?: number[];
  /** O un tramo continuo del archivo: la fila y las que se le compararon. */
  desde?: number;
  hasta?: number;
  /** La fila que se fue a buscar: se resalta y la tabla la trae a la vista. */
  destacada?: number;
  /** Qué se está viendo, para el aviso sobre la tabla. */
  etiqueta: string;
};

/** Lo que la acción del detalle acepta: una lista de filas o un tramo, ya validado. */
export type EnfoqueValidado = { filas: number[] } | { desde: number; hasta: number };

/**
 * Tope de filas de un enfoque: una página del detalle. Así la fila buscada llega en la primera
 * página y no detrás de un «Ver más filas».
 */
export const MAX_FILAS_ENFOQUE = 500;

const esFila = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

/** Una sola fila del archivo. */
export function enfoqueDeFila(fila: number): EnfoqueFilas {
  return { filas: [fila], destacada: fila, etiqueta: `Fila ${fila} del Excel` };
}

/** Varias filas sueltas, en el orden del archivo y sin repetir. */
export function enfoqueDeFilas(filas: readonly number[], etiqueta: string): EnfoqueFilas {
  return { filas: [...new Set(filas.filter(esFila))].sort((a, b) => a - b).slice(0, MAX_FILAS_ENFOQUE), etiqueta };
}

/**
 * Un subtotal que no cuadra, con el BLOQUE contra el que se comparó: las filas seguidas de su
 * mismo grupo, encima (subtotal al pie) o debajo (subtotal en cabeza). Verlas juntas es lo que
 * explica la diferencia. Un bloque más largo que una página se recorta por el extremo lejano,
 * porque lo que se busca es lo que rodea al subtotal.
 */
export function enfoqueDeSubtotal(g: Pick<ControlGrupo, "filaSubtotal" | "bloque">): EnfoqueFilas {
  const fila = g.filaSubtotal;
  if (g.bloque.items === 0) return enfoqueDeFila(fila);
  const inicio = Math.min(g.bloque.desde, fila);
  const fin = Math.max(g.bloque.hasta, fila);
  if (fin - inicio + 1 <= MAX_FILAS_ENFOQUE) {
    return { desde: inicio, hasta: fin, destacada: fila, etiqueta: `Fila ${fila} del Excel y su bloque (filas ${inicio} a ${fin})` };
  }
  const alPie = fila === fin;
  const desde = alPie ? fin - MAX_FILAS_ENFOQUE + 1 : inicio;
  const hasta = alPie ? fin : inicio + MAX_FILAS_ENFOQUE - 1;
  return {
    desde,
    hasta,
    destacada: fila,
    etiqueta: `Fila ${fila} del Excel y las ${MAX_FILAS_ENFOQUE - 1} filas ${alPie ? "anteriores" : "siguientes"} de su bloque (el bloque va de la fila ${inicio} a la ${fin})`,
  };
}

/**
 * Lo que llega del navegador, validado: filas enteras positivas (sin repetir y hasta el tope) o un
 * tramo `desde` ≤ `hasta` que no pase del tope. Cualquier otra cosa es `null` (no hay enfoque).
 */
export function normalizarEnfoque(entrada: unknown): EnfoqueValidado | null {
  if (entrada == null || typeof entrada !== "object") return null;
  const e = entrada as { filas?: unknown; desde?: unknown; hasta?: unknown };
  if (Array.isArray(e.filas)) {
    const filas = [...new Set(e.filas.filter(esFila))].sort((a, b) => a - b).slice(0, MAX_FILAS_ENFOQUE);
    return filas.length > 0 ? { filas } : null;
  }
  if (esFila(e.desde) && esFila(e.hasta) && e.desde <= e.hasta) {
    return { desde: e.desde, hasta: Math.min(e.hasta, e.desde + MAX_FILAS_ENFOQUE - 1) };
  }
  return null;
}
