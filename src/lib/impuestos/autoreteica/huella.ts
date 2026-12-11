// Archivo repetido: la huella SHA-256 frente a lo ya cargado del cliente — puro, sin BD.
//
// Un archivo ya cargado para el cliente (no descartado) se rechaza, en cualquier municipio (DISENO,
// «Cargue»). La única excepción es el PDF con las declaraciones de dos municipios (Sincelejo y
// Dosquebradas): se carga una vez en cada uno, y la lectura guardada lo dice (trae más de una).

export type CargadaConHuella<T> = T & { municipioId: number; lecturaJson: unknown };

/** ¿La lectura guardada trae más de una declaración? */
export function lecturaConVariasDeclaraciones(json: unknown): boolean {
  if (!json || typeof json !== "object") return false;
  const declaraciones = (json as { declaraciones?: unknown }).declaraciones;
  return Array.isArray(declaraciones) && declaraciones.length > 1;
}

/**
 * La declaración ya cargada con la misma huella que impide cargar el archivo en `municipioId` (para
 * decir dónde está), o null si se puede cargar: no hay ninguna o todas son de otros municipios del
 * mismo PDF con varias declaraciones. Prefiere la del mismo municipio.
 */
export function cargadaQueImpide<T>(iguales: readonly CargadaConHuella<T>[], municipioId: number): CargadaConHuella<T> | null {
  if (iguales.length === 0) return null;
  if (iguales.every((d) => d.municipioId !== municipioId && lecturaConVariasDeclaraciones(d.lecturaJson))) return null;
  return iguales.find((d) => d.municipioId === municipioId) ?? iguales[0]!;
}
