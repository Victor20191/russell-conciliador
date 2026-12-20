// La hoja de un mapeo dentro del libro — puro.
//
// El mapeo guarda el nombre de la hoja sin espacios en los extremos (`normalizarSpecModulo`), pero el
// libro puede traerla como «MODULO COSTO ». Comparar los nombres tal cual la daba por inexistente.

/** La hoja con ese nombre o, si no está tal cual, la única que solo difiere en los espacios de los extremos. */
export function hojaPorNombre<H extends { nombre: string }>(hojas: readonly H[], nombre: string | null | undefined): H | undefined {
  if (nombre == null) return undefined;
  const exacta = hojas.find((h) => h.nombre === nombre);
  if (exacta) return exacta;
  const recortado = nombre.trim();
  if (recortado === "") return undefined;
  const parecidas = hojas.filter((h) => h.nombre.trim() === recortado);
  return parecidas.length === 1 ? parecidas[0] : undefined;
}
