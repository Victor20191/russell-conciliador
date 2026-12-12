// Los 14 campos de AutoReteICA y las 4 clasificaciones auxiliares (PROMPT §3) — puro, sin BD.
//
// La lista desplegable de cada renglón leído los muestra en este orden y con su número. Primero los
// datos de la presentación (vencimiento, presentación y radicado), que no entran en el total; después
// los valores en el orden de la mayoría de los formularios: la base, la autorretención con sus
// complementarios (avisos, bomberil, seguridad), lo que resta, las sanciones, los intereses y el total. Un campo puede alimentarse de
// varios renglones (se suman); un renglón va a un solo campo. Lo guardado usa la clave, no el número.

export type TipoCampoIca = "dinero" | "fecha" | "texto";

export type DefinicionCampoIca = {
  clave: string;
  /** Número visible: «1», «6.1», «11». Vacío en las auxiliares y en los que están en pausa. */
  numero: string;
  nombre: string;
  tipo: TipoCampoIca;
  /** Resta para llegar al total (campo 7 y «Otro valor que resta»). */
  resta?: boolean;
  /**
   * En pausa: sigue siendo una clave válida (lo ya guardado no falla) pero no se muestra, no se
   * ofrece para clasificar ni la propone la IA. La fecha de pago, hasta que se defina el pago.
   */
  pausado?: boolean;
};

export const CAMPOS_ICA = [
  { clave: "fecha_vencimiento", numero: "1", nombre: "Fecha de vencimiento", tipo: "fecha" },
  { clave: "fecha_presentacion", numero: "2", nombre: "Fecha de presentación", tipo: "fecha" },
  { clave: "fecha_pago", numero: "", nombre: "Fecha de pago", tipo: "fecha", pausado: true },
  { clave: "radicado", numero: "3", nombre: "Radicado", tipo: "texto" },
  { clave: "base", numero: "4", nombre: "Total base de las autorretenciones / Total ingresos netos gravables del período", tipo: "dinero" },
  { clave: "autorretencion_ica", numero: "5", nombre: "Valor de autorretención de industria y comercio", tipo: "dinero" },
  { clave: "avisos_tableros", numero: "6.1", nombre: "Autorretención de avisos y tableros", tipo: "dinero" },
  { clave: "bomberil", numero: "6.2", nombre: "Autorretención sobretasa bomberil", tipo: "dinero" },
  { clave: "seguridad", numero: "6.3", nombre: "Autorretención sobretasa de seguridad", tipo: "dinero" },
  { clave: "retenciones_a_favor", numero: "7", nombre: "Menos retenciones que le practicaron a favor", tipo: "dinero", resta: true },
  { clave: "sancion_extemporaneidad", numero: "8", nombre: "Sanciones extemporaneidad", tipo: "dinero" },
  { clave: "sancion_correccion", numero: "9", nombre: "Sanciones por corrección", tipo: "dinero" },
  { clave: "intereses", numero: "10", nombre: "Intereses", tipo: "dinero" },
  { clave: "total_a_pagar", numero: "11", nombre: "Saldo a pagar. Total a pagar", tipo: "dinero" },
] as const satisfies readonly DefinicionCampoIca[];

export const CAMPOS_AUXILIARES_ICA = [
  { clave: "reteica_terceros", numero: "", nombre: "Retenciones practicadas a terceros (ReteICA)", tipo: "dinero" },
  { clave: "otro_suma", numero: "", nombre: "Otro valor que suma al total", tipo: "dinero" },
  { clave: "otro_resta", numero: "", nombre: "Otro valor que resta del total", tipo: "dinero", resta: true },
  { clave: "no_se_usa", numero: "", nombre: "No se usa", tipo: "dinero" },
] as const satisfies readonly DefinicionCampoIca[];

export type ClaveCampoIca = (typeof CAMPOS_ICA)[number]["clave"];
export type ClaveAuxiliarIca = (typeof CAMPOS_AUXILIARES_ICA)[number]["clave"];
/** Una de las 14 claves o de las 4 auxiliares: lo que puede llevar un renglón. */
export type ClasificacionIca = ClaveCampoIca | ClaveAuxiliarIca;

/** Las 18 clasificaciones, en el orden de la lista desplegable. */
export const CLASIFICACIONES_ICA: readonly DefinicionCampoIca[] = [...CAMPOS_ICA, ...CAMPOS_AUXILIARES_ICA];

export const CLAVES_CLASIFICACION_ICA = CLASIFICACIONES_ICA.map((c) => c.clave) as [ClasificacionIca, ...ClasificacionIca[]];

/** Las 14 claves, en orden. */
export const CLAVES_CAMPOS_ICA = CAMPOS_ICA.map((c) => c.clave) as [ClaveCampoIca, ...ClaveCampoIca[]];

const POR_CLAVE: ReadonlyMap<string, DefinicionCampoIca> = new Map(CLASIFICACIONES_ICA.map((c) => [c.clave, c]));

/** ¿El campo está en pausa? (hoy, la fecha de pago). */
export const campoPausadoIca = (clave: string) => POR_CLAVE.get(clave)?.pausado === true;

/** Los campos que se muestran y se ofrecen para clasificar: los 14 sin los que están en pausa. */
export const CAMPOS_ICA_EN_USO: readonly DefinicionCampoIca[] = CAMPOS_ICA.filter((c) => !campoPausadoIca(c.clave));

export function esClasificacionIca(valor: unknown): valor is ClasificacionIca {
  return typeof valor === "string" && POR_CLAVE.has(valor);
}

export function definicionCampoIca(clave: ClasificacionIca): DefinicionCampoIca {
  return POR_CLAVE.get(clave)!;
}

/** «5 · Valor de autorretención de industria y comercio»; las auxiliares, solo el nombre. */
export function nombreClasificacionIca(clave: ClasificacionIca): string {
  const c = definicionCampoIca(clave);
  return c.numero ? `${c.numero} · ${c.nombre}` : c.nombre;
}

/** El número visible de un campo de los 14 («5», «6.1»); vacío en las auxiliares y en los que están en pausa. */
export const numeroCampoIca = (clave: ClaveCampoIca): string => definicionCampoIca(clave).numero;

/** Los campos de dinero de los 14 (4 a 11): los que se suman y se piden al confirmar. */
export const CAMPOS_DINERO_ICA: readonly ClaveCampoIca[] = CAMPOS_ICA.filter((c) => c.tipo === "dinero").map((c) => c.clave);

/**
 * La ReteICA a terceros: en un formulario de retención y autorretención el total a pagar la incluye,
 * así que en «Revisar» se muestra y se pide con los 14 campos, con los complementarios (después del 6.3,
 * antes del 7), como la trae la mayoría de los formularios.
 */
export const CAMPO_RETEICA_ICA = "reteica_terceros" as const;

/** Lo que se muestra en la tabla de campos de «Revisar»: los 14 y la ReteICA a terceros. */
export type ClaveCampoRevisionIca = ClaveCampoIca | typeof CAMPO_RETEICA_ICA;

/** Los campos de la tabla de «Revisar», en su orden: la ReteICA va después del 6.3 (seguridad). */
export const CLAVES_CAMPOS_REVISION_ICA = [
  ...CLAVES_CAMPOS_ICA.slice(0, CLAVES_CAMPOS_ICA.indexOf("seguridad") + 1),
  CAMPO_RETEICA_ICA,
  ...CLAVES_CAMPOS_ICA.slice(CLAVES_CAMPOS_ICA.indexOf("seguridad") + 1),
] as [ClaveCampoRevisionIca, ...ClaveCampoRevisionIca[]];

export const esCampoRevisionIca = (k: string): k is ClaveCampoRevisionIca => (CLAVES_CAMPOS_REVISION_ICA as readonly string[]).includes(k);

/**
 * Los otros valores que suman o restan para llegar al total: no son de los 14 ni se piden, pero en
 * «Revisar» se muestran con ellos cuando algún renglón los alimenta, porque cambian el total.
 */
export const CAMPOS_OTROS_ICA = ["otro_suma", "otro_resta"] as const;
export type ClaveOtroIca = (typeof CAMPOS_OTROS_ICA)[number];

/** Lo que puede mostrar la tabla de campos de «Revisar». */
export type ClaveResumenIca = ClaveCampoRevisionIca | ClaveOtroIca;

/** El orden de esa tabla: los otros van antes del total a pagar; los que están en pausa no salen. */
export const CLAVES_RESUMEN_ICA: readonly ClaveResumenIca[] = [
  ...CLAVES_CAMPOS_REVISION_ICA.slice(0, CLAVES_CAMPOS_REVISION_ICA.indexOf("total_a_pagar")),
  ...CAMPOS_OTROS_ICA,
  ...CLAVES_CAMPOS_REVISION_ICA.slice(CLAVES_CAMPOS_REVISION_ICA.indexOf("total_a_pagar")),
].filter((k) => !campoPausadoIca(k));

/** ¿La clase del formulario pide la ReteICA a terceros? Solo la de retención y autorretención. */
export const pideReteicaIca = (clase: string | null | undefined) => clase === "rete_auto";

/** Cómo se nombra un campo en una lista corta: su número («6.1») o «ReteICA» para la de terceros. */
export function etiquetaCortaCampoIca(clave: ClasificacionIca): string {
  return clave === CAMPO_RETEICA_ICA ? "ReteICA" : definicionCampoIca(clave).numero || definicionCampoIca(clave).nombre;
}

/**
 * Lo que suma para llegar al total a pagar (PROMPT §6.4): 5 + 6.1 + 6.2 + 6.3 + ReteICA a terceros +
 * 8 + 9 + 10 + otros que suman. Los que restan van en `CAMPOS_QUE_RESTAN_ICA`.
 */
export const CAMPOS_QUE_SUMAN_ICA: readonly ClasificacionIca[] = [
  "autorretencion_ica",
  "bomberil",
  "avisos_tableros",
  "seguridad",
  "sancion_extemporaneidad",
  "sancion_correccion",
  "intereses",
  "reteica_terceros",
  "otro_suma",
];

export const CAMPOS_QUE_RESTAN_ICA: readonly ClasificacionIca[] = ["retenciones_a_favor", "otro_resta"];
