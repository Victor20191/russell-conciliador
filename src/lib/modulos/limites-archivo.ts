// Tope del archivo que se carga en un módulo — puro.
//
// Next acepta 64 MiB por Server Action (next.config.ts). Un archivo más grande llega cortado y la
// acción falla sin explicación, así que la carga lo revisa antes de enviarlo. Se dejan 4 MiB de
// margen para el multipart y los demás campos del formulario, como en el balance.

export const MAX_ARCHIVO_MODULO_BYTES = 60 * 1024 * 1024;

const megas = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1).replace(".", ",");

/** `null` si el archivo cabe; si no, el aviso para quien carga. */
export function mensajeArchivoModuloMuyGrande(bytes: number): string | null {
  if (bytes <= MAX_ARCHIVO_MODULO_BYTES) return null;
  return `El archivo pesa ${megas(bytes)} MB y el máximo para cargar es ${megas(MAX_ARCHIVO_MODULO_BYTES)} MB. Pártelo en archivos más pequeños (por ejemplo, por meses o semestres): carga el primero y agrega los demás al mismo cargue.`;
}

/**
 * `null` si la muestra de un patrón cabe; si no, el aviso. La muestra solo tiene que mostrar el
 * formato, así que basta un recorte del archivo con su encabezado y unas miles de filas.
 */
export function mensajeMuestraPatronMuyGrande(bytes: number): string | null {
  if (bytes <= MAX_ARCHIVO_MODULO_BYTES) return null;
  return `El archivo pesa ${megas(bytes)} MB y el máximo para una muestra es ${megas(MAX_ARCHIVO_MODULO_BYTES)} MB. La muestra solo tiene que mostrar el formato: guarda una copia con el encabezado y unas miles de filas (en valores, sin fórmulas) y súbela.`;
}
