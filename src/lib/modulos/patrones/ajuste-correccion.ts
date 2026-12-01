// «Corregir lectura» con las columnas del patrón ajustadas: qué se hace con el ajuste — puro, sin BD.
//
// Cartera, CxP, Ingresos, Activos fijos y Nómina. Quien corrige ajusta las columnas del patrón con
// que se leyó el archivo. Cualquiera puede usar el ajuste solo para esa lectura; un administrador
// (`perfiles_carga:administrar`) puede además crear con él una versión nueva del patrón —pendiente:
// sirve solo a ese cliente hasta que se apruebe en «Patrones»— o modificar la versión, si está
// pendiente. Una versión aprobada no se modifica en sitio: la usan los demás clientes del aplicativo.
// Este archivo lo usa también el navegador: lo que valida el mapeo está en `ajuste-correccion-mapeo.ts`.

export type DestinoAjuste = "lectura" | "version_nueva" | "modificar_version";

/** El destino que llega del formulario; cualquier otra cosa es «solo para esta lectura». */
export function leerDestinoAjuste(valor: unknown): DestinoAjuste {
  return valor === "version_nueva" || valor === "modificar_version" ? valor : "lectura";
}

export const MENSAJE_AJUSTE_SOLO_ADMIN =
  "Solo un administrador puede guardar el ajuste en el patrón: usa «Solo para esta lectura».";

/** Por qué no se puede modificar la versión con que se leyó, o `null`. */
export function motivoNoModificable(version: { version: number; estado: string }): string | null {
  if (version.estado === "pendiente") return null;
  return version.estado === "aprobada"
    ? `La v${version.version} está aprobada: no se modifica porque la usan los demás clientes del aplicativo. Crea una versión nueva.`
    : `La v${version.version} no está pendiente: no se modifica. Crea una versión nueva.`;
}
