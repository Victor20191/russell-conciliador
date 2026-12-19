// Homologación de los rótulos de ICA (PROMPT §6.3, DISENO D6) — puro, sin BD.
//
// Quién decide el campo de cada renglón, en este orden:
//   1. La homologación del mismo municipio, con la llave exacta: se aplica («Homologado»). La columna
//      se compara por su número cuando empieza con él: «16» y «16. Ingresos gravables…» son la misma
//      (la IA leyó así la misma columna en Envigado BM1 y BM2).
//   2. Una homologación del mismo municipio casi igual (el rótulo llegó con ruido de escaneo): se
//      propone, nunca se aplica («Parecido a lo homologado»).
//   3. Si la IA leyó el renglón sin rótulo (o la homologación es de un renglón sin rótulo), la del
//      mismo número de renglón y columna en el mismo municipio: se propone, igual que la casi igual.
//   4. La del mismo rótulo en otros municipios, si todas coinciden: se propone («Como en Neiva»). Un
//      renglón sin rótulo no se propone desde otro municipio: su número no dice lo mismo allá.
//   5. La propuesta de la IA («Propuesto por la IA»).
//   6. Nada: «Sin identificar».
// Lo que el usuario clasificó a mano y los valores que escribió no se tocan.
//
// Al confirmar, cada renglón clasificado guarda o actualiza la homologación de su municipio. Si el
// rótulo ya estaba homologado a otro campo, el usuario decide: «Actualizar la homologación» o «Solo
// este documento».

import {
  CAMPOS_OTROS_ICA,
  CLAVES_RESUMEN_ICA,
  campoPausadoIca,
  definicionCampoIca,
  esClasificacionIca,
  nombreClasificacionIca,
  type ClasificacionIca,
  type ClaveResumenIca,
  type TipoCampoIca,
} from "./campos";
import type { OrigenCampoIca } from "./lectura";
import { distanciaEdicion, normalizarTextoMunicipio } from "./municipios";

export const ORIGENES_HOMOLOGACION_ICA = ["confirmacion", "manual"] as const;
export type OrigenHomologacionIca = (typeof ORIGENES_HOMOLOGACION_ICA)[number];

export const ETIQUETA_ORIGEN_HOMOLOGACION_ICA: Record<OrigenHomologacionIca, string> = {
  confirmacion: "Al confirmar",
  manual: "A mano",
};

/** Una homologación guardada, como la usa la precedencia. */
export type HomologacionIca = {
  municipioId: number;
  /** Nombre del municipio, para «Como en Neiva». */
  municipio: string;
  llave: string;
  campo: ClasificacionIca;
  usos: number;
  /** El último número de renglón visto con esta llave («19.2»): reconoce el renglón si llega sin rótulo. */
  renglon?: string | null;
};

/** Lo que la precedencia necesita de un renglón. */
export type RenglonParaPrecedencia = {
  llave: string;
  /** El número o código del renglón en el formulario («19.2»). */
  renglon?: string | null;
  campo: ClasificacionIca | null;
  origenCampo: OrigenCampoIca | null;
  /** Lo que propuso la IA para el renglón (null si nada). */
  campoIa: ClasificacionIca | null;
  /** Un valor que escribió el usuario: no viene de la lectura y no se homologa. */
  digitado?: boolean;
};

export type PropuestaCampoIca = {
  campo: ClasificacionIca | null;
  origenCampo: OrigenCampoIca | null;
  /** Los municipios de donde sale la propuesta «Como en …», del más usado al menos usado. */
  comoEn: string[];
};

// ---------------------------------------------------------------------------------------------
// Llave y coincidencia casi exacta
// ---------------------------------------------------------------------------------------------

export type PartesLlaveIca = { rotulo: string; columna: string; aparicion: number };

/** Las partes de una llave «ROTULO|COLUMNA|aparición». */
export function partesLlaveIca(llave: string): PartesLlaveIca {
  const ultima = llave.lastIndexOf("|");
  const penultima = ultima > 0 ? llave.lastIndexOf("|", ultima - 1) : -1;
  if (ultima < 0 || penultima < 0) return { rotulo: llave, columna: "", aparicion: 1 };
  const aparicion = Number(llave.slice(ultima + 1));
  return { rotulo: llave.slice(0, penultima), columna: llave.slice(penultima + 1, ultima), aparicion: Number.isInteger(aparicion) && aparicion > 0 ? aparicion : 1 };
}

/**
 * La columna como se compara: si empieza por el número de un renglón, solo ese número. La IA lee a
 * veces el encabezado de la columna con su texto y a veces solo con el número (Envigado BM1 «16», BM2
 * «16. Ingresos gravables del bimestre…»). Recibe la columna normalizada de la llave: «16 INGRESOS
 * GRAVABLES…» da «16» y «19 2 TOTAL» da «19 2»; «IND Y CIO», «E» o «2026» quedan iguales.
 */
export function columnaComparableIca(columna: string): string {
  const m = /^(\d{1,3}(?: \d{1,2})?)(?: [A-Z].*)?$/.exec(columna);
  return m ? m[1]! : columna;
}

/** La llave como se compara: el rótulo, la columna por su número (`columnaComparableIca`) y la aparición. */
export function llaveComparableIca(llave: string): string {
  if (!llave.includes("|")) return llave;
  const p = partesLlaveIca(llave);
  return `${p.rotulo}|${columnaComparableIca(p.columna)}|${p.aparicion}`;
}

/** Las llaves y sus formas comparables, para buscar en la base las homologaciones que pueden coincidir. */
export function llavesParaBuscarIca(llaves: Iterable<string>): string[] {
  return [...new Set([...llaves].flatMap((l) => [l, llaveComparableIca(l)]))];
}

/** Largo mínimo (sin espacios) para admitir una diferencia: con menos, un rótulo corto se parecería a cualquiera. */
export const LARGO_MINIMO_CASI_IGUAL = 8;

/** Las cifras del rótulo, en orden: «BASE 2» y «BASE 3» nunca son casi iguales. */
const cifras = (s: string) => s.replace(/\D/g, "");

/**
 * ¿Dos rótulos normalizados son casi iguales? Se comparan sin espacios; con las mismas cifras; y con
 * una diferencia (letra cambiada, sobrante, faltante o dos vecinas trocadas) por cada 10 letras, al
 * menos una. Los de menos de 8 letras tienen que ser iguales. Solo cambiar los espacios también
 * cuenta como casi igual (no como igual).
 */
export function rotulosCasiIgualesIca(a: string, b: string): boolean {
  const ca = a.replace(/ /g, "");
  const cb = b.replace(/ /g, "");
  if (ca === "" || cb === "") return false;
  if (ca === cb) return true;
  if (cifras(ca) !== cifras(cb)) return false;
  const largo = Math.max(ca.length, cb.length);
  if (Math.min(ca.length, cb.length) < LARGO_MINIMO_CASI_IGUAL) return false;
  const umbral = Math.max(1, Math.floor(largo / 10));
  if (Math.abs(ca.length - cb.length) > umbral) return false;
  return distanciaEdicion(ca, cb) <= umbral;
}

/** Los rótulos que no son texto del formulario (sin rótulo: el código del renglón) no se comparan por parecido. */
const sinRotuloPropio = (rotulo: string) => rotulo === "SIN ROTULO" || rotulo.startsWith("RENGLON ");

/** El código de renglón de una llave sin rótulo («RENGLON 19 2» da «19 2») o, si tiene rótulo, el renglón dado. */
function codigoRenglonIca(rotuloDeLlave: string, renglon: string | null | undefined): string {
  return rotuloDeLlave.startsWith("RENGLON ") ? rotuloDeLlave.slice("RENGLON ".length) : normalizarTextoMunicipio(renglon);
}

/**
 * ¿La homologación es del mismo renglón que esta llave, cuando a una de las dos le falta el rótulo? El
 * mismo número de renglón y la misma columna. Con rótulo en las dos, manda el rótulo: el número cambia
 * cuando el municipio renumera su formulario.
 */
export function mismoRenglonSinRotuloIca(llave: string, renglon: string | null | undefined, h: Pick<HomologacionIca, "llave" | "renglon">): boolean {
  if (llave === h.llave) return false;
  const pa = partesLlaveIca(llave);
  const ph = partesLlaveIca(h.llave);
  if (columnaComparableIca(pa.columna) !== columnaComparableIca(ph.columna)) return false;
  if (!sinRotuloPropio(pa.rotulo) && !sinRotuloPropio(ph.rotulo)) return false;
  const a = codigoRenglonIca(pa.rotulo, renglon);
  return a !== "" && a === codigoRenglonIca(ph.rotulo, h.renglon);
}

/** ¿Dos llaves distintas son casi iguales? La misma columna y aparición, y el rótulo casi igual. */
export function llavesCasiIgualesIca(a: string, b: string): boolean {
  if (a === b) return false;
  const pa = partesLlaveIca(a);
  const pb = partesLlaveIca(b);
  if (columnaComparableIca(pa.columna) !== columnaComparableIca(pb.columna) || pa.aparicion !== pb.aparicion) return false;
  if (sinRotuloPropio(pa.rotulo) || sinRotuloPropio(pb.rotulo)) return false;
  return rotulosCasiIgualesIca(pa.rotulo, pb.rotulo);
}

/**
 * ¿El mismo rótulo y la misma aparición, y a una sola de las dos le falta la columna? La IA lee a veces
 * el encabezado de la columna y a veces no («SANCIÓN POR CORRECCIÓN» sin columna en un mes y con
 * «TOTAL» en otro).
 */
export function mismoRotuloSinColumnaIca(a: string, b: string): boolean {
  const pa = partesLlaveIca(a);
  const pb = partesLlaveIca(b);
  if (pa.rotulo !== pb.rotulo || pa.aparicion !== pb.aparicion || sinRotuloPropio(pa.rotulo)) return false;
  return (pa.columna === "") !== (pb.columna === "");
}

/**
 * Los rótulos que en el documento van en una sola columna (con columna o sin ella). En una fila de
 * matriz (industria y comercio, avisos, bomberil, total) la columna dice qué valor es: ahí no se puede
 * pasar por alto que falte.
 */
export function rotulosDeUnaColumnaIca(llaves: Iterable<string>): Set<string> {
  const columnas = new Map<string, Set<string>>();
  for (const l of llaves) {
    const p = partesLlaveIca(l);
    const vistas = columnas.get(p.rotulo) ?? new Set<string>();
    vistas.add(columnaComparableIca(p.columna));
    columnas.set(p.rotulo, vistas);
  }
  return new Set([...columnas].filter(([, c]) => c.size === 1).map(([rotulo]) => rotulo));
}

// ---------------------------------------------------------------------------------------------
// Precedencia
// ---------------------------------------------------------------------------------------------

/** Ordena municipios del más usado al menos usado y, a igual uso, por nombre. */
function porUso(a: HomologacionIca, b: HomologacionIca): number {
  return b.usos - a.usos || a.municipio.localeCompare(b.municipio, "es");
}

/**
 * La propuesta de campo para una llave en un municipio, sin mirar lo que hizo el usuario.
 * `homologaciones`: las del municipio y las de otros municipios con la misma llave (las demás no
 * cambian el resultado). `renglon`: el número del renglón leído, para reconocerlo si llegó sin rótulo.
 * `unaColumna`: el rótulo va en una sola columna del documento (`rotulosDeUnaColumnaIca`).
 */
export function proponerCampoIca(
  llave: string,
  campoIaLeido: ClasificacionIca | null,
  municipioId: number,
  todas: readonly HomologacionIca[],
  renglon?: string | null,
  unaColumna = false,
): PropuestaCampoIca {
  // Un campo en pausa (la fecha de pago) no se propone, ni por homologación ni por la IA.
  const homologaciones = todas.filter((h) => !campoPausadoIca(h.campo));
  const campoIa = campoIaLeido && !campoPausadoIca(campoIaLeido) ? campoIaLeido : null;

  // 1. Homologación del mismo municipio, exacta: se aplica. La columna cuenta por su número; si
  //    con eso hay más de una y no coinciden en el campo, manda la exacta o no se aplica ninguna.
  const comparable = llaveComparableIca(llave);
  const mismas = homologaciones.filter((h) => h.municipioId === municipioId && llaveComparableIca(h.llave) === comparable);
  const propia = mismas.find((h) => h.llave === llave) ?? (new Set(mismas.map((h) => h.campo)).size === 1 ? mismas[0] : undefined);
  if (propia) return { campo: propia.campo, origenCampo: "homologado", comoEn: [] };

  // 2. El mismo rótulo del municipio, con la columna en una sola de las dos lecturas: se propone si el
  //    rótulo va en una sola columna del documento y todo lo homologado con él va al mismo campo.
  if (unaColumna && homologaciones.some((h) => h.municipioId === municipioId && mismoRotuloSinColumnaIca(llave, h.llave))) {
    const { rotulo, aparicion } = partesLlaveIca(llave);
    const delRotulo = homologaciones.filter((h) => {
      const p = partesLlaveIca(h.llave);
      return h.municipioId === municipioId && p.rotulo === rotulo && p.aparicion === aparicion;
    });
    if (new Set(delRotulo.map((h) => h.campo)).size === 1) return { campo: delRotulo[0]!.campo, origenCampo: "parecido", comoEn: [] };
  }

  // 3. Casi igual a una del mismo municipio: se propone, si todas las casi iguales coinciden.
  const parecidas = homologaciones.filter((h) => h.municipioId === municipioId && llavesCasiIgualesIca(llave, h.llave));
  if (parecidas.length > 0) {
    const campos = new Set(parecidas.map((h) => h.campo));
    if (campos.size === 1) return { campo: parecidas[0]!.campo, origenCampo: "parecido", comoEn: [] };
  }

  // 4. Sin rótulo: el mismo número de renglón y columna en el mismo municipio, si todas coinciden.
  const delRenglon = homologaciones.filter((h) => h.municipioId === municipioId && mismoRenglonSinRotuloIca(llave, renglon, h));
  if (delRenglon.length > 0) {
    const campos = new Set(delRenglon.map((h) => h.campo));
    if (campos.size === 1) return { campo: delRenglon[0]!.campo, origenCampo: "parecido", comoEn: [] };
  }

  // 5. El mismo rótulo en otros municipios, si todas coinciden: se propone. Sin rótulo propio, no.
  const conRotulo = !sinRotuloPropio(partesLlaveIca(llave).rotulo);
  const otras = conRotulo ? homologaciones.filter((h) => h.municipioId !== municipioId && llaveComparableIca(h.llave) === comparable) : [];
  if (otras.length > 0) {
    const campos = new Set(otras.map((h) => h.campo));
    if (campos.size === 1) {
      const nombres = [...new Map([...otras].sort(porUso).map((h) => [h.municipioId, h.municipio])).values()];
      return { campo: otras[0]!.campo, origenCampo: "otro_municipio", comoEn: nombres };
    }
  }

  // 6. La IA; 7. nada.
  if (campoIa) return { campo: campoIa, origenCampo: "ia", comoEn: [] };
  return { campo: null, origenCampo: null, comoEn: [] };
}

/**
 * Aplica la precedencia a los renglones de una declaración. Lo que clasificó el usuario y los valores
 * que escribió quedan como están.
 */
export function aplicarPrecedenciaIca<T extends RenglonParaPrecedencia>(
  renglones: readonly T[],
  municipioId: number,
  homologaciones: readonly HomologacionIca[],
): (T & { comoEn: string[] })[] {
  const deUnaColumna = rotulosDeUnaColumnaIca(renglones.filter((r) => !r.digitado).map((r) => r.llave));
  return renglones.map((r) => {
    if (r.digitado || r.origenCampo === "usuario") return { ...r, comoEn: [] };
    const p = proponerCampoIca(r.llave, r.campoIa, municipioId, homologaciones, r.renglon, deUnaColumna.has(partesLlaveIca(r.llave).rotulo));
    return { ...r, campo: p.campo, origenCampo: p.origenCampo, comoEn: p.comoEn };
  });
}

/** Cómo se muestra el origen de la clasificación de un renglón. */
export function etiquetaOrigenCampoIca(origen: OrigenCampoIca | null, comoEn: readonly string[] = []): string {
  switch (origen) {
    case "homologado":
      return "Homologado";
    case "parecido":
      return "Parecido a lo homologado";
    case "otro_municipio":
      if (comoEn.length === 0) return "Como en otro municipio";
      return comoEn.length === 1 ? `Como en ${comoEn[0]}` : `Como en ${comoEn[0]} y ${comoEn.length - 1} más`;
    case "ia":
      return "Propuesto por la IA";
    case "usuario":
      return "A mano";
    default:
      return "Sin identificar";
  }
}

// ---------------------------------------------------------------------------------------------
// Al confirmar: qué se guarda en la homologación
// ---------------------------------------------------------------------------------------------

/** Un renglón de la declaración que se confirma. */
export type RenglonParaHomologar = {
  llave: string;
  rotulo: string;
  columna: string | null;
  renglon: string | null;
  campo: ClasificacionIca | null;
  /** «usuario» sin campo: quien revisa le quitó el campo a mano. */
  origenCampo?: OrigenCampoIca | null;
  digitado?: boolean;
};

/** La homologación que ya existe para el municipio. */
export type HomologacionExistenteIca = { id: number; llave: string; campo: string };

export type ConflictoHomologacionIca = {
  llave: string;
  rotulo: string;
  renglon: string | null;
  columna: string | null;
  /** El campo homologado hoy. */
  campoHomologado: string;
  /** El campo que trae esta declaración. */
  campoDocumento: ClasificacionIca;
};

export type PlanHomologacionIca = {
  /** Renglones sin homologación en el municipio: se crean. */
  nuevas: RenglonParaHomologar[];
  /** Ya homologados al mismo campo: solo suman un uso. */
  iguales: { id: number; renglon: RenglonParaHomologar }[];
  /** Homologados a otro campo: el usuario decide. */
  conflictos: (ConflictoHomologacionIca & { id: number; renglonDoc: RenglonParaHomologar })[];
};

/** ¿Quien revisa dejó el renglón «Sin clasificar» a mano? */
export function sinClasificarAManoIca(r: { campo: ClasificacionIca | null; origenCampo?: OrigenCampoIca | null }): boolean {
  return r.campo == null && r.origenCampo === "usuario";
}

/**
 * Qué hace la confirmación con la homologación del municipio: crea las que faltan, suma un uso a las
 * iguales y separa los conflictos. Las sanciones van por su posición en el formulario (10 y 11), no
 * por su tipo, así que se homologan como los demás campos. Una homologación con la columna por su
 * número («16») es la misma que la del renglón leído con su texto («16. Ingresos gravables…»): no se
 * crea otra. El renglón que quien revisa dejó «Sin clasificar» a mano se recuerda como «No se usa»
 * (si no, la IA lo volvería a proponer en la siguiente declaración del municipio); el que nadie tocó
 * y no tiene campo, no se guarda.
 */
export function planHomologacionIca(renglones: readonly RenglonParaHomologar[], existentes: readonly HomologacionExistenteIca[]): PlanHomologacionIca {
  const porLlave = new Map(existentes.map((h) => [h.llave, h]));
  const porComparable = new Map<string, HomologacionExistenteIca>();
  for (const h of existentes) if (!porComparable.has(llaveComparableIca(h.llave))) porComparable.set(llaveComparableIca(h.llave), h);
  const plan: PlanHomologacionIca = { nuevas: [], iguales: [], conflictos: [] };
  const vistas = new Set<string>();
  for (const leido of renglones) {
    const comparable = llaveComparableIca(leido.llave);
    const campo = leido.campo ?? (sinClasificarAManoIca(leido) ? "no_se_usa" : null);
    if (leido.digitado || campo == null || vistas.has(comparable)) continue;
    vistas.add(comparable);
    const r = { ...leido, campo };
    const h = porLlave.get(r.llave) ?? porComparable.get(comparable);
    if (!h) plan.nuevas.push(r);
    else if (h.campo === r.campo) plan.iguales.push({ id: h.id, renglon: r });
    else {
      plan.conflictos.push({
        id: h.id,
        renglonDoc: r,
        llave: r.llave,
        rotulo: r.rotulo,
        renglon: r.renglon,
        columna: r.columna,
        campoHomologado: h.campo,
        campoDocumento: r.campo,
      });
    }
  }
  return plan;
}

/** «Total a pagar (13) en vez de No se usa»: el conflicto en palabras. */
export function mensajeConflictoHomologacionIca(c: ConflictoHomologacionIca): string {
  const nombre = (campo: string) => (esClasificacionIca(campo) ? nombreClasificacionIca(campo) : campo);
  const donde = c.renglon ? `El renglón ${c.renglon} «${c.rotulo}»` : `«${c.rotulo}»`;
  return `${donde}${c.columna ? ` (${c.columna})` : ""} está homologado a «${nombre(c.campoHomologado)}» y aquí va a «${nombre(c.campoDocumento)}».`;
}

// ---------------------------------------------------------------------------------------------
// Homologación de campos ICA: el orden del formulario y el resumen «Por campo»
// ---------------------------------------------------------------------------------------------

/** Lo que el orden y el resumen necesitan de una homologación. */
export type HomologacionParaResumenIca = { rotulo: string; llave: string; columna: string | null; renglonVisto: string | null; campo: string };

/**
 * El orden del formulario: primero lo que no trae número (la cabecera: fechas, radicado, NIT), por
 * rótulo; después por número de renglón («2» antes que «10», «6.1» antes que «6.2»). En el mismo
 * renglón, por rótulo, aparición y columna.
 */
export function compararRenglonHomologacionIca(a: HomologacionParaResumenIca, b: HomologacionParaResumenIca): number {
  const ra = a.renglonVisto?.trim() || null;
  const rb = b.renglonVisto?.trim() || null;
  if ((ra == null) !== (rb == null)) return ra == null ? -1 : 1;
  const porRenglon = ra && rb ? ra.localeCompare(rb, "es", { numeric: true }) : 0;
  return (
    porRenglon ||
    a.rotulo.localeCompare(b.rotulo, "es") ||
    partesLlaveIca(a.llave).aparicion - partesLlaveIca(b.llave).aparicion ||
    (a.columna ?? "").localeCompare(b.columna ?? "", "es")
  );
}

/** Un campo del resumen y los renglones del municipio que van a él, en el orden del formulario. */
export type CampoHomologadoIca<T> = { clave: ClaveResumenIca; numero: string; nombre: string; nota?: string; tipo: TipoCampoIca; renglones: T[] };

export type ResumenHomologacionIca<T> = {
  /** Las fechas y el radicado: no entran en el total. */
  datos: CampoHomologadoIca<T>[];
  /** Los valores. Los otros que suman o restan, solo si algún renglón va a ellos. */
  valores: CampoHomologadoIca<T>[];
  /** Los renglones que van a un campo en pausa (la fecha de pago). */
  enPausa: T[];
  /** Cuántos renglones van a «No se usa». */
  noSeUsan: number;
  /** De los campos con número, cuántos tienen renglón. El vencimiento no cuenta: sale del calendario. */
  conRenglon: number;
  pedidos: number;
};

/**
 * Cómo queda un municipio: a qué renglones va cada campo, en el orden de la tabla de campos de
 * «Revisar». Recibe las homologaciones de un solo municipio.
 */
export function resumenHomologacionIca<T extends HomologacionParaResumenIca>(homologaciones: readonly T[]): ResumenHomologacionIca<T> {
  const ordenadas = [...homologaciones].sort(compararRenglonHomologacionIca);
  const porCampo = new Map<string, T[]>();
  for (const h of ordenadas) porCampo.set(h.campo, [...(porCampo.get(h.campo) ?? []), h]);
  const otros: readonly string[] = CAMPOS_OTROS_ICA;
  const campos: CampoHomologadoIca<T>[] = CLAVES_RESUMEN_ICA.filter((k) => !otros.includes(k) || porCampo.has(k)).map((k) => {
    const d = definicionCampoIca(k);
    return { clave: k, numero: d.numero, nombre: d.nombre, nota: d.nota, tipo: d.tipo, renglones: porCampo.get(k) ?? [] };
  });
  const pedidos = campos.filter((c) => c.numero !== "" && c.clave !== "fecha_vencimiento");
  const enResumen: readonly string[] = CLAVES_RESUMEN_ICA;
  return {
    datos: campos.filter((c) => c.tipo !== "dinero"),
    valores: campos.filter((c) => c.tipo === "dinero"),
    enPausa: ordenadas.filter((h) => h.campo !== "no_se_usa" && !enResumen.includes(h.campo)),
    noSeUsan: ordenadas.filter((h) => h.campo === "no_se_usa").length,
    conRenglon: pedidos.filter((c) => c.renglones.length > 0).length,
    pedidos: pedidos.length,
  };
}
