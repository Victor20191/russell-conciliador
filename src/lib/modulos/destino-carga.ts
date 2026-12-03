// ¿El archivo se agrega al cargue que ya tiene el período o crea una versión nueva que lo reemplaza?
// Puro, sin BD. Lo usan Ingresos y Activos fijos (que además miran qué trae el archivo:
// `ofertaAnexo`, `ofertaAnexoActivos`) y Cartera, CxP y Nómina (`preguntaDestinoEnCarga`), que lo
// preguntan siempre que el período ya tiene cargue.

export type DestinoCarga = "agregar" | "nueva";

export type OfertaAnexo = { ofrecer: boolean; aviso: string | null };

export const SIN_OFERTA_ANEXO: OfertaAnexo = { ofrecer: false, aviso: null };

/** Lo que se necesita del cargue vigente del período para decidir. */
export type CargueDelPeriodo = { version: number; periodo: string; congelado: boolean; enFirme: boolean };

/**
 * ¿Se puede agregar al cargue vigente? Sin cargue no hay nada que preguntar; `aviso` explica por qué
 * no se puede cuando la conciliación está en firme o la versión está congelada.
 */
export function ofertaAgregarAlVigente(vigente: CargueDelPeriodo | null): OfertaAnexo {
  if (!vigente) return SIN_OFERTA_ANEXO;
  if (vigente.enFirme) {
    return { ofrecer: false, aviso: `La conciliación de ${vigente.periodo} está en firme: no se le pueden agregar archivos. Desbloquéala primero si este archivo es parte del cargue.` };
  }
  if (vigente.congelado) {
    return { ofrecer: false, aviso: `La v${vigente.version} de ${vigente.periodo} está congelada: este archivo creará una versión nueva que la reemplaza.` };
  }
  return { ofrecer: true, aviso: null };
}
