// El campo que agrupa los renglones de cada módulo (tipo de inventario, cuenta o grupo de activo,
// cuenta contable, concepto, código del concepto) se nombra, donde se escoge su columna, con «u otro
// campo como agrupador»: no tiene que ser una columna con ese título; sirve cualquiera que agrupe
// los renglones (29/Nov/2026). Puro: lo usan el editor del mapeo, la carga, los perfiles de carga y
// la ayuda.

export const SUFIJO_AGRUPADOR = "u otro campo como agrupador";

/** «Cuenta contable del archivo» → «Cuenta contable del archivo u otro campo como agrupador». */
export function etiquetaAgrupador(etiqueta: string): string {
  return etiqueta.endsWith(SUFIJO_AGRUPADOR) ? etiqueta : `${etiqueta} ${SUFIJO_AGRUPADOR}`;
}
