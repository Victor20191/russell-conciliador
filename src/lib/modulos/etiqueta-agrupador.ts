// El campo que agrupa los renglones de cada módulo (tipo de inventario, cuenta o grupo de activo,
// cuenta contable, concepto, código del concepto) se nombra, donde se escoge su columna, con «u otro
// campo como agrupador»: no tiene que ser una columna con ese título; sirve cualquiera que agrupe
// los renglones (29/Nov/2026). Puro: lo usan el editor del mapeo, la carga, los perfiles de carga y
// la ayuda.
//
// Al armar un mapeo el agrupador es obligatorio en todos los módulos (30/Nov/2026): o su columna o,
// si el archivo no lo trae, «Un único clasificador para todo el archivo». Inventarios, Activos e
// Ingresos ya lo exigen como columna obligatoria del descriptor; Cartera y CxP lo tienen opcional
// y aquí se exige. Nómina no: sin código del concepto agrupa por el concepto. Solo se exige al
// ARMAR el mapeo (guardar un patrón, probarlo, leer con el mapeo de la carga, guardar un perfil):
// los patrones y formatos ya guardados se siguen aplicando como están.
import type { DescriptorModulo } from "./descriptores";
import type { SpecModulo } from "./extraccion/esquema";

export const SUFIJO_AGRUPADOR = "u otro campo como agrupador";

/** «Cuenta contable del archivo» → «Cuenta contable del archivo u otro campo como agrupador». */
export function etiquetaAgrupador(etiqueta: string): string {
  return etiqueta.endsWith(SUFIJO_AGRUPADOR) ? etiqueta : `${etiqueta} ${SUFIJO_AGRUPADOR}`;
}

/** Lo que hace falta saber del agrupador del módulo para exigirlo. */
export type AgrupadorModulo = {
  rol: string;
  etiqueta: string;
  /** El descriptor ya lo exige como columna obligatoria (su propio mensaje lo cubre). */
  requerido: boolean;
  /** Nómina: sin su columna se agrupa por otra (el concepto), así que puede faltar. */
  tieneAlterno: boolean;
};

export function agrupadorDeDescriptor(
  descriptor: Pick<DescriptorModulo, "clasificador" | "clasificadorAlterno" | "columnas">,
): AgrupadorModulo {
  const columna = descriptor.columnas.find((c) => c.nombre === descriptor.clasificador);
  return {
    rol: descriptor.clasificador,
    etiqueta: columna?.etiqueta ?? descriptor.clasificador,
    requerido: columna?.requerido === true,
    tieneAlterno: Boolean(descriptor.clasificadorAlterno),
  };
}

/** El mensaje cuando el agrupador queda sin columna y sin «Un único clasificador para todo el archivo». */
export function mensajeAgrupadorObligatorio(etiqueta: string): string {
  return `Falta «${etiquetaAgrupador(etiqueta)}»: escoge su columna o, si el archivo no lo trae, «Un único clasificador para todo el archivo».`;
}

/** ¿Este módulo exige aquí el agrupador? (no lo exige ya el descriptor y no tiene alterno) */
export const exigeAgrupadorAparte = (agrupador: Pick<AgrupadorModulo, "requerido" | "tieneAlterno">): boolean =>
  !agrupador.requerido && !agrupador.tieneAlterno;

/** Por qué el mapeo no se puede armar así, o `null`: falta el agrupador. */
export function faltaAgrupador(
  agrupador: AgrupadorModulo,
  spec: Pick<SpecModulo, "columnas" | "clasificadorModo">,
): string | null {
  if (!exigeAgrupadorAparte(agrupador)) return null;
  if (spec.clasificadorModo === "global") return null;
  if ((spec.columnas[agrupador.rol] ?? 0) >= 1) return null;
  return mensajeAgrupadorObligatorio(agrupador.etiqueta);
}
