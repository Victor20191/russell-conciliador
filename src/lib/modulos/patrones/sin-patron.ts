// Archivo sin patrón en la carga — puro, sin BD.
//
// Los patrones de archivo se crean solo en «Patrones» (permiso `perfiles_carga:administrar`:
// administradores). Si el archivo no coincide con ninguna versión del aplicativo, la carga se
// detiene en todos los módulos: no se configura la lectura ahí mismo ni se guarda un patrón al
// confirmar. «Formato propio» (aplicativo MANUAL) sigue la misma regla: solo un administrador mapea
// las columnas y guarda o reemplaza el formato del cliente; los demás leen con el formato guardado
// que coincide y solo responden los datos del cargue (fecha de corte, TRM, celda del total…).

/** Por qué no sigue la carga de un archivo que no coincide con ningún patrón del aplicativo. */
export function mensajeSinPatron(aplicativo: string): string {
  return `El archivo no coincide con ningún patrón de ${aplicativo}. Un administrador debe crear el patrón en «Patrones»; después vuelve a cargar el archivo.`;
}

/** Formato propio: el archivo no coincide con ninguno guardado del cliente y quien carga no es administrador. */
export const MENSAJE_SIN_FORMATO_PROPIO =
  "El archivo no coincide con ningún formato propio del cliente. Un administrador debe cargarlo con «Formato propio» y guardar el formato al confirmar; después cualquiera lo carga con él.";

/** Formato propio: quien carga no es administrador y cambió el mapeo (o pidió no usar el formato). */
export const MENSAJE_MAPEO_FORMATO_PROPIO =
  "Solo un administrador puede mapear las columnas de un formato propio: el archivo se lee con el mapeo del formato guardado. Responde solo los datos de este cargue.";

/**
 * Por qué no se lee un archivo con «Formato propio», o `null`. El administrador mapea libremente;
 * los demás necesitan un formato guardado que coincida y no pueden cambiar su mapeo ni leer sin él.
 */
export function rechazoFormatoPropio(entrada: {
  administra: boolean;
  /** Pidió «No usar este formato». */
  sinFormato: boolean;
  /** Hay un formato propio del cliente que coincide con la hoja que se lee. */
  hayFormato: boolean;
  /** El mapeo que llega del navegador es distinto del formato guardado. */
  mapeoCambiado: boolean;
}): string | null {
  if (entrada.administra) return null;
  if (entrada.sinFormato) return MENSAJE_MAPEO_FORMATO_PROPIO;
  if (!entrada.hayFormato) return MENSAJE_SIN_FORMATO_PROPIO;
  return entrada.mapeoCambiado ? MENSAJE_MAPEO_FORMATO_PROPIO : null;
}
