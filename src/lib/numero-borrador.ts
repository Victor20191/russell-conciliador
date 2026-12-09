/**
 * N.º de un borrador (Balance y Módulos): el id de su lote, que los listados muestran en la
 * columna «N.º» y el buscador encuentra. Puro, para usarlo en el cliente y probarlo.
 */

/** «303», «#303», «N.º 303», «Nº303» o «No. 303» → 303; cualquier otro texto → null. */
export function numeroBuscado(busqueda: string): number | null {
  const termino = (busqueda ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  const m = termino.match(/^(?:#|n\.?\s*[º°o]\.?)?\s*(\d+)$/);
  return m ? Number(m[1]) : null;
}

/** true si la búsqueda es exactamente el N.º del borrador (con o sin «#» / «N.º»). */
export function esNumeroBuscado(numero: number | null | undefined, busqueda: string): boolean {
  const buscado = numeroBuscado(busqueda);
  return buscado != null && numero === buscado;
}
