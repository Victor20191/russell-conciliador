// «Leído con …»: con qué se leyó un borrador o un cargue de módulo, en palabras de la pantalla.
// Puro, sin BD: las páginas del borrador y del cargue buscan la versión o el formato y lo arman
// aquí («patrón SIESA v3 (100 %)», «formato propio del cliente · ejemplo «X»»).

export type LecturaUsadaEntrada = {
  /** `origenExtraccion` del lote o del cargue: patron | perfil | manual | ia (o null). */
  origen: string | null;
  /** La versión de patrón guardada; `existe: false` si ya se borró. */
  patron: { erpNombre: string; version: number; existe: true } | { existe: false } | null;
  porcentaje: number | null;
  /** Solo el borrador sabe cuál formato propio se usó. */
  formatoPropio?: { archivoEjemplo: string | null } | null;
  /** Lectura configurada en la carga (sin patrón, o con las columnas del patrón ajustadas). */
  configuradaEnCarga?: boolean;
};

const conPorcentaje = (texto: string, porcentaje: number | null) => (porcentaje != null ? `${texto} (${porcentaje} %)` : texto);

/** El mismo texto con mayúscula inicial, para empezar una línea (las listas). */
export const capitalizarLectura = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);

/** El texto de «Leído con», o `null` si no hay nada que decir. */
export function textoLecturaUsada(e: LecturaUsadaEntrada): string | null {
  if (e.patron?.existe) return conPorcentaje(`patrón ${e.patron.erpNombre} v${e.patron.version}`, e.porcentaje);
  if (e.patron && !e.patron.existe) return conPorcentaje("una versión de patrón que ya se borró", e.porcentaje);
  if (e.origen === "patron") return "patrón de archivo (versión no registrada)";
  if (e.configuradaEnCarga) return "lectura configurada en la carga, sin patrón";
  if (e.formatoPropio) {
    const ejemplo = e.formatoPropio.archivoEjemplo ? ` · ejemplo «${e.formatoPropio.archivoEjemplo}»` : "";
    return `${e.origen === "manual" ? "formato propio del cliente, con el mapeo ajustado" : "formato propio del cliente"}${ejemplo}`;
  }
  if (e.origen === "perfil") return "formato propio del cliente";
  if (e.origen === "manual") return "mapeo hecho a mano";
  if (e.origen === "ia") return "sugerencia automática de columnas";
  return null;
}
