/**
 * Selección de filas para acciones en bloque que SOBREVIVE a los filtros.
 *
 * Regla común de las tablas con casillas: los filtros (texto por columna, «Mostrar», buscador)
 * solo cambian lo que se VE. Lo marcado se conserva aunque el filtro lo esconda, la acción en
 * bloque actúa sobre todo lo marcado, y marcar o desmarcar en grupo (casilla del encabezado,
 * «Todas», «Sin cuenta»…) suma o resta solo las filas visibles. Lo único que borra lo marcado
 * fuera de la vista es «Limpiar».
 */

/**
 * Lo marcado que todavía existe en la tabla COMPLETA (sin filtros), en el orden de la tabla. Tras
 * recargar los datos una fila pudo desaparecer: no se arrastra.
 */
export function seleccionVigente<T>(seleccion: ReadonlySet<T>, todas: readonly T[]): T[] {
  if (seleccion.size === 0) return [];
  return todas.filter((clave) => seleccion.has(clave));
}

/** Suma (`marcar`) o resta las `claves` a la selección, sin tocar las demás marcadas. */
export function conClaves<T>(seleccion: ReadonlySet<T>, claves: Iterable<T>, marcar: boolean): Set<T> {
  const siguiente = new Set(seleccion);
  for (const clave of claves) {
    if (marcar) siguiente.add(clave);
    else siguiente.delete(clave);
  }
  return siguiente;
}

export type EstadoSeleccionVisible = {
  /** Filas visibles marcadas. */
  marcadasVisibles: number;
  /** Marcadas que el filtro esconde (siguen contando para la acción en bloque). */
  ocultas: number;
  /** Casilla del encabezado: todas las visibles marcadas. */
  todas: boolean;
  /** Casilla del encabezado a medias: alguna visible marcada, no todas. */
  algunas: boolean;
};

/**
 * Estado de la casilla del encabezado (sobre las VISIBLES) y cuántas marcadas quedan ocultas.
 * `total` es el número de marcadas vigentes (`seleccionVigente(...).length`).
 */
export function estadoSeleccionVisible<T>(seleccion: ReadonlySet<T>, visibles: readonly T[], total: number): EstadoSeleccionVisible {
  let marcadasVisibles = 0;
  for (const clave of visibles) if (seleccion.has(clave)) marcadasVisibles++;
  return {
    marcadasVisibles,
    ocultas: Math.max(0, total - marcadasVisibles),
    todas: visibles.length > 0 && marcadasVisibles === visibles.length,
    algunas: marcadasVisibles > 0 && marcadasVisibles < visibles.length,
  };
}

/**
 * Clic en la casilla del encabezado: con todas las visibles marcadas las desmarca; si no, las
 * marca. Lo marcado fuera de la vista queda como estaba.
 */
export function alternarVisibles<T>(seleccion: ReadonlySet<T>, visibles: readonly T[]): Set<T> {
  const todas = visibles.length > 0 && visibles.every((clave) => seleccion.has(clave));
  return conClaves(seleccion, visibles, !todas);
}

/**
 * Aviso de las marcadas que el filtro esconde, para el resumen de la selección (sin género: sirve
 * para cuentas, renglones o conceptos). Vacío si no hay ninguna oculta.
 */
export function textoOcultasPorFiltro(ocultas: number): string {
  if (ocultas <= 0) return "";
  return ocultas === 1 ? "1 no se ve con los filtros" : `${ocultas.toLocaleString("es-CO")} no se ven con los filtros`;
}
