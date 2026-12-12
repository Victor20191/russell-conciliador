// Los campos de AutoReteICA y las 3 clasificaciones auxiliares (PROMPT §3) — puro, sin BD.
//
// La lista desplegable de cada renglón leído los muestra en este orden y con su número. Primero los
// datos de la presentación (vencimiento, presentación y radicado), que no entran en el total; después
// los valores en el orden de la mayoría de los formularios: la base, la autorretención con sus
// complementarios (avisos, bomberil, seguridad), la ReteICA a terceros, lo que resta, las sanciones,
// los intereses, el total y el saldo a favor que deja la declaración. Los nombres son los que más se
// repiten en los formularios de los municipios. Un campo puede alimentarse de varios renglones (se
// suman); un renglón va a un solo campo. Lo guardado usa la clave, no el número.

export type TipoCampoIca = "dinero" | "fecha" | "texto";

export type DefinicionCampoIca = {
  clave: string;
  /** Número visible: «1», «6.1», «13». Vacío en las auxiliares y en los que están en pausa. */
  numero: string;
  nombre: string;
  tipo: TipoCampoIca;
  /** Resta para llegar al total (8, 9 y «Otro valor que resta»). */
  resta?: boolean;
  /**
   * No se pide: cuenta solo si algún renglón lo alimenta, y sin él no falta nada. Los saldos a favor
   * (9 y 14), que trae solo una parte de los formularios.
   */
  opcional?: boolean;
  /** La aclaración que va debajo del nombre en «Revisar». */
  nota?: string;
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
  { clave: "base", numero: "4", nombre: "Base gravable", tipo: "dinero", nota: "En la declaración de ICA, el total de ingresos netos gravables." },
  {
    clave: "autorretencion_ica",
    numero: "5",
    nombre: "Autorretención de industria y comercio",
    tipo: "dinero",
    nota: "En la declaración de ICA, el impuesto de industria y comercio.",
  },
  { clave: "avisos_tableros", numero: "6.1", nombre: "Autorretención de avisos y tableros", tipo: "dinero" },
  { clave: "bomberil", numero: "6.2", nombre: "Autorretención de sobretasa bomberil", tipo: "dinero" },
  { clave: "seguridad", numero: "6.3", nombre: "Autorretención de sobretasa de seguridad", tipo: "dinero" },
  {
    clave: "reteica_terceros",
    numero: "7",
    nombre: "Retenciones practicadas a terceros (ReteICA)",
    tipo: "dinero",
    nota: "Se pide en retención y autorretención: el total a pagar la incluye.",
  },
  { clave: "retenciones_a_favor", numero: "8", nombre: "Menos: retenciones que le practicaron", tipo: "dinero", resta: true },
  {
    clave: "saldo_favor_anterior",
    numero: "9",
    nombre: "Menos: saldo a favor del período anterior",
    tipo: "dinero",
    resta: true,
    opcional: true,
    nota: "No se pide: cuenta si el formulario lo trae.",
  },
  { clave: "sancion_extemporaneidad", numero: "10", nombre: "Sanción por extemporaneidad", tipo: "dinero" },
  { clave: "sancion_correccion", numero: "11", nombre: "Sanción por corrección", tipo: "dinero" },
  { clave: "intereses", numero: "12", nombre: "Intereses de mora", tipo: "dinero" },
  { clave: "total_a_pagar", numero: "13", nombre: "Total a pagar", tipo: "dinero" },
  {
    clave: "saldo_a_favor",
    numero: "14",
    nombre: "Saldo a favor de esta declaración",
    tipo: "dinero",
    opcional: true,
    nota: "No entra en la suma: es lo que queda cuando lo que resta supera lo que suma. No se pide.",
  },
] as const satisfies readonly DefinicionCampoIca[];

export const CAMPOS_AUXILIARES_ICA = [
  { clave: "otro_suma", numero: "", nombre: "Otro valor que suma al total", tipo: "dinero", nota: "Sin número: se suma para llegar al total a pagar." },
  { clave: "otro_resta", numero: "", nombre: "Otro valor que resta del total", tipo: "dinero", resta: true, nota: "Sin número: se resta para llegar al total a pagar." },
  { clave: "no_se_usa", numero: "", nombre: "No se usa", tipo: "dinero" },
] as const satisfies readonly DefinicionCampoIca[];

export type ClaveCampoIca = (typeof CAMPOS_ICA)[number]["clave"];
export type ClaveAuxiliarIca = (typeof CAMPOS_AUXILIARES_ICA)[number]["clave"];
/** Uno de los campos o de las auxiliares: lo que puede llevar un renglón. */
export type ClasificacionIca = ClaveCampoIca | ClaveAuxiliarIca;

/** Todas las clasificaciones, en el orden de la lista desplegable. */
export const CLASIFICACIONES_ICA: readonly DefinicionCampoIca[] = [...CAMPOS_ICA, ...CAMPOS_AUXILIARES_ICA];

export const CLAVES_CLASIFICACION_ICA = CLASIFICACIONES_ICA.map((c) => c.clave) as [ClasificacionIca, ...ClasificacionIca[]];

/** Las claves de los campos, en orden. */
export const CLAVES_CAMPOS_ICA = CAMPOS_ICA.map((c) => c.clave) as [ClaveCampoIca, ...ClaveCampoIca[]];

const POR_CLAVE: ReadonlyMap<string, DefinicionCampoIca> = new Map(CLASIFICACIONES_ICA.map((c) => [c.clave, c]));

/** ¿El campo está en pausa? (hoy, la fecha de pago). */
export const campoPausadoIca = (clave: string) => POR_CLAVE.get(clave)?.pausado === true;

/** ¿El campo es de los que no se piden (los saldos a favor)? */
export const campoOpcionalIca = (clave: string) => POR_CLAVE.get(clave)?.opcional === true;

/** Los campos que se muestran y se ofrecen para clasificar: todos menos los que están en pausa. */
export const CAMPOS_ICA_EN_USO: readonly DefinicionCampoIca[] = CAMPOS_ICA.filter((c) => !campoPausadoIca(c.clave));

export function esClasificacionIca(valor: unknown): valor is ClasificacionIca {
  return typeof valor === "string" && POR_CLAVE.has(valor);
}

export function definicionCampoIca(clave: ClasificacionIca): DefinicionCampoIca {
  return POR_CLAVE.get(clave)!;
}

/** «5 · Autorretención de industria y comercio»; las auxiliares, solo el nombre. */
export function nombreClasificacionIca(clave: ClasificacionIca): string {
  const c = definicionCampoIca(clave);
  return c.numero ? `${c.numero} · ${c.nombre}` : c.nombre;
}

/** El número visible de un campo («5», «6.1»); vacío en los que están en pausa. */
export const numeroCampoIca = (clave: ClaveCampoIca): string => definicionCampoIca(clave).numero;

/** Los campos de dinero (4 a 14): los que se pueden escribir a mano y se guardan al confirmar. */
export const CAMPOS_DINERO_ICA: readonly ClaveCampoIca[] = CAMPOS_ICA.filter((c) => c.tipo === "dinero").map((c) => c.clave);

/**
 * La ReteICA a terceros (7): en un formulario de retención y autorretención el total a pagar la
 * incluye, así que solo en esa clase se pide.
 */
export const CAMPO_RETEICA_ICA = "reteica_terceros" as const;

/** Los campos de dinero que se piden siempre: sin la ReteICA (depende de la clase) ni los saldos a favor. */
export const CAMPOS_DINERO_PEDIDOS_ICA: readonly ClaveCampoIca[] = CAMPOS_DINERO_ICA.filter((k) => k !== CAMPO_RETEICA_ICA && !campoOpcionalIca(k));

/** Lo que se muestra en la tabla de campos de «Revisar»: los campos con número. */
export type ClaveCampoRevisionIca = ClaveCampoIca;

/** Los campos de la tabla de «Revisar», en su orden. */
export const CLAVES_CAMPOS_REVISION_ICA = CLAVES_CAMPOS_ICA;

export const esCampoRevisionIca = (k: string): k is ClaveCampoRevisionIca => (CLAVES_CAMPOS_REVISION_ICA as readonly string[]).includes(k);

/**
 * Los otros valores que suman o restan para llegar al total: no tienen número ni se piden, pero en
 * «Revisar» se muestran con los campos cuando algún renglón los alimenta, porque cambian el total.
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

/** Cómo se nombra un campo en una lista corta: su número («6.1»); las auxiliares, su nombre. */
export function etiquetaCortaCampoIca(clave: ClasificacionIca): string {
  return definicionCampoIca(clave).numero || definicionCampoIca(clave).nombre;
}

/**
 * Lo que suma para llegar al total a pagar (PROMPT §6.4): 5 + 6.1 + 6.2 + 6.3 + 7 + 10 + 11 + 12 +
 * otros que suman. Los que restan van en `CAMPOS_QUE_RESTAN_ICA`; el saldo a favor (14) no entra.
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

/** Lo que resta: 8, 9 y otros que restan. */
export const CAMPOS_QUE_RESTAN_ICA: readonly ClasificacionIca[] = ["retenciones_a_favor", "saldo_favor_anterior", "otro_resta"];
