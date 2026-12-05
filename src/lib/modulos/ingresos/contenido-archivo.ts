// QUÉ TRAE CADA ARCHIVO de un cargue de Ingresos: facturas, notas crédito o ambas (29/Sep/2026), o
// solo devoluciones o solo notas débito (2/Dic/2026).
//
// Un cargue de Ingresos llega de dos formas: un archivo con facturas y notas crédito, cada una
// con su signo (las notas ya vienen restando), o dos archivos —facturas y, aparte, SOLO notas
// crédito—. En el segundo caso muchos ERP imprimen las notas en POSITIVO, y leídas tal cual
// sumarían en vez de restar. Por eso la carga pregunta SIEMPRE qué trae el archivo (es del
// cargue, no del formato: un mismo patrón sirve para los dos reportes) y, si son notas crédito,
// el motor decide el signo mirando el archivo entero: mayoría en positivo → se invierte todo;
// ya en negativo → se deja igual (una reversa que venga al revés queda sumando, y se avisa).
// Las notas crédito van a un renglón PROPIO del Consolidado por concepto («Notas crédito ·
// Ventas nacionales»), para asignarlas a la 417505 o a la cuenta de la venta.
//
// Desde el 17/Oct/2026 el signo no se adivina: con notas crédito en el archivo (mixto o solo notas)
// la carga pregunta SIEMPRE con qué signo vienen. «En positivo» invierte el archivo de solo notas
// entero y, en un archivo mixto, las filas cuyo concepto o documento nombra una nota crédito (si no
// se reconoce ninguna, la carga no sigue). Si lo declarado contradice lo que trae el archivo, el
// borrador lo avisa (contenido dudoso) sin cambiar la declaración.
//
// Desde el 19/Oct/2026 también se declara el signo de las VENTAS (con facturas en el archivo, mixto
// o solo facturas). Hay ERP que exportan el auxiliar con el signo CONTABLE —los ingresos son
// créditos y salen en negativo; las devoluciones, en positivo— y la cédula presenta la clase 4 en
// positivo: el cruce mostraba el módulo con el signo contrario y una diferencia del doble (Kakaraka,
// dic-2025: −71.338 millones contra 71.489 millones). «En negativo» invierte el archivo ENTERO antes
// de leerlo, por la misma vía que las notas crédito; así las ventas quedan sumando y lo que venía en
// positivo (devoluciones, notas crédito) queda restando. El signo de las notas crédito de un archivo
// mixto se lee FRENTE al de las ventas: solo las que vienen con el mismo signo hay que reconocerlas
// y cambiarlas.
//
// Desde el 2/Dic/2026 hay dos contenidos más, para los ERP que sacan esos documentos en su propio
// reporte (NATUFAR: «DVM» y «NDM», los dos en positivo). Las DEVOLUCIONES restan: es el mismo
// tratamiento de las notas crédito, con su signo declarado y su renglón «Devoluciones · …». Las NOTAS
// DÉBITO suman: se declara su signo como el de las ventas y van al renglón «Notas débito · …», porque
// el cliente puede contabilizarlas en la venta o contra la cuenta de devoluciones y descuentos (en
// NATUFAR, créditos de la 4175); mezcladas con las facturas descuadrarían las dos cuentas.
//
// Puro y sin dependencias del motor: lo usan la transformación, la acción y las pantallas.
import { ofertaAgregarAlVigente, SIN_OFERTA_ANEXO, type OfertaAnexo } from "../destino-carga";

export const CONTENIDOS_ARCHIVO = ["mixto", "facturas", "notas_credito", "devoluciones", "notas_debito"] as const;
export type ContenidoArchivo = (typeof CONTENIDOS_ARCHIVO)[number];

/** Archivos de un solo tipo de documento cuyas filas van a renglones propios del Consolidado. */
export type ContenidoRenglonPropio = Extract<ContenidoArchivo, "notas_credito" | "devoluciones" | "notas_debito">;

/**
 * Archivos de un solo tipo de documento, facturas incluidas: con un agrupador único para todo el
 * archivo el renglón se llama como su tipo («Facturas · GLOBAL», «Notas crédito · GLOBAL»). En un
 * archivo mixto queda «GLOBAL»: trae los dos.
 */
export type ContenidoConPrefijo = Exclude<ContenidoArchivo, "mixto">;

export function tieneRenglonPropio(c: ContenidoArchivo | null | undefined): c is ContenidoRenglonPropio {
  return c === "notas_credito" || c === "devoluciones" || c === "notas_debito";
}

/** ¿Todos los valores del archivo RESTAN? Solo notas crédito o solo devoluciones. */
export function contenidoResta(c: ContenidoArchivo | null | undefined): c is "notas_credito" | "devoluciones" {
  return c === "notas_credito" || c === "devoluciones";
}

export const INFO_CONTENIDO_ARCHIVO: Record<ContenidoArchivo, { rotulo: string; opcion: string; ayuda: string }> = {
  mixto: {
    rotulo: "Facturas y notas crédito",
    opcion: "Facturas y notas crédito",
    ayuda: "Cada fila con su signo: las facturas suman y las notas crédito ya vienen en negativo.",
  },
  facturas: {
    rotulo: "Facturas",
    opcion: "Solo facturas",
    ayuda: "Los valores se leen con el signo del archivo.",
  },
  notas_credito: {
    rotulo: "Notas crédito",
    opcion: "Solo notas crédito (sus valores restan)",
    ayuda: "Si vienen en positivo se cambian a negativo; si ya vienen en negativo se dejan igual. Quedan en renglones propios del Consolidado.",
  },
  devoluciones: {
    rotulo: "Devoluciones",
    opcion: "Solo devoluciones (sus valores restan)",
    ayuda: "Si vienen en positivo se cambian a negativo; si ya vienen en negativo se dejan igual. Quedan en renglones propios del Consolidado.",
  },
  notas_debito: {
    rotulo: "Notas débito",
    opcion: "Solo notas débito (sus valores suman)",
    ayuda: "Quedan en renglones propios del Consolidado, aparte de las ventas: asígnalos a la cuenta donde el cliente las contabiliza (la venta, o la de devoluciones y descuentos si reversan una nota crédito).",
  },
};

export const MENSAJE_CONTENIDO_ARCHIVO = "Indica qué trae este archivo: facturas y notas crédito, o solo facturas, notas crédito, devoluciones o notas débito.";

/** Cómo se llama lo que resta en el archivo, para su pregunta del signo: «las notas crédito». */
export function nombreLoQueResta(c: ContenidoArchivo | null | undefined): string {
  return c === "devoluciones" ? "devoluciones" : "notas crédito";
}

/** Cómo se llama lo que suma en el archivo, para su pregunta del signo: «las ventas». */
export function nombreLoQueSuma(c: ContenidoArchivo | null | undefined): string {
  return c === "notas_debito" ? "notas débito" : "ventas";
}

export function esContenidoArchivo(v: unknown): v is ContenidoArchivo {
  return typeof v === "string" && (CONTENIDOS_ARCHIVO as readonly string[]).includes(v);
}

/** Con qué signo trae el archivo sus notas crédito o devoluciones (lo declara el analista en cada carga). */
export const SIGNOS_NOTAS_CREDITO = ["negativo", "positivo"] as const;
export type SignoNotasCredito = (typeof SIGNOS_NOTAS_CREDITO)[number];

export const INFO_SIGNO_NOTAS_CREDITO: Record<SignoNotasCredito, { opcion: string; ayuda: string }> = {
  negativo: { opcion: "En negativo (ya restan)", ayuda: "Se leen con el signo del archivo." },
  positivo: { opcion: "En positivo (hay que cambiarlas a negativo)", ayuda: "Se cambian a negativo para que resten." },
};

export function esSignoNotasCredito(v: unknown): v is SignoNotasCredito {
  return typeof v === "string" && (SIGNOS_NOTAS_CREDITO as readonly string[]).includes(v);
}

/** ¿El contenido declarado trae notas crédito (o devoluciones)? Entonces se pregunta su signo. */
export function exigeSignoNotasCredito(contenido: ContenidoArchivo | null | undefined): boolean {
  return contenido === "mixto" || contenidoResta(contenido);
}

export function mensajeSignoNotasCredito(contenido: ContenidoArchivo | null | undefined): string {
  return `Indica con qué signo vienen las ${nombreLoQueResta(contenido)} del archivo: en negativo o en positivo.`;
}

/**
 * Con qué signo trae el archivo sus VENTAS (facturas) o, en un archivo de solo notas débito, sus
 * notas débito; lo declara el analista en cada carga.
 */
export const SIGNOS_VENTAS = ["positivo", "negativo"] as const;
export type SignoVentas = (typeof SIGNOS_VENTAS)[number];

export const INFO_SIGNO_VENTAS: Record<SignoVentas, { opcion: string; ayuda: string }> = {
  positivo: { opcion: "En positivo", ayuda: "Se leen con el signo del archivo." },
  negativo: {
    opcion: "En negativo (signo contable: los ingresos son créditos)",
    ayuda: "Se invierte el archivo entero: las ventas quedan en positivo y lo que venía en positivo (devoluciones, notas crédito) queda restando.",
  },
};

export function esSignoVentas(v: unknown): v is SignoVentas {
  return typeof v === "string" && (SIGNOS_VENTAS as readonly string[]).includes(v);
}

/** ¿El contenido declarado trae ventas (o notas débito)? Entonces se pregunta su signo. */
export function exigeSignoVentas(contenido: ContenidoArchivo | null | undefined): boolean {
  return contenido === "mixto" || contenido === "facturas" || contenido === "notas_debito";
}

export function mensajeSignoVentas(contenido: ContenidoArchivo | null | undefined): string {
  return `Indica con qué signo vienen las ${nombreLoQueSuma(contenido)} del archivo: en positivo o en negativo.`;
}

const INFO_SIGNO_NOTAS_DEBITO: Record<SignoVentas, { opcion: string; ayuda: string }> = {
  positivo: { opcion: "En positivo (ya suman)", ayuda: "Se leen con el signo del archivo." },
  negativo: { opcion: "En negativo (hay que cambiarlas a positivo)", ayuda: "Se cambian a positivo para que sumen." },
};

/** Opción y ayuda del signo de lo que suma: las ventas o, en su propio archivo, las notas débito. */
export function infoSignoVentas(signo: SignoVentas, contenido: ContenidoArchivo | null | undefined): { opcion: string; ayuda: string } {
  return contenido === "notas_debito" ? INFO_SIGNO_NOTAS_DEBITO[signo] : INFO_SIGNO_VENTAS[signo];
}

/**
 * Archivo mixto: ¿las notas crédito vienen con el MISMO signo que las ventas? Entonces hay que
 * reconocerlas por su concepto o documento y cambiarles el signo para que resten. Sin signo de las
 * ventas declarado (cargas anteriores al 19/Oct/2026) las ventas se toman en positivo.
 */
export function notasConSignoDeVentas(notas: SignoNotasCredito, ventas: SignoVentas | null | undefined): boolean {
  return notas === (ventas ?? "positivo");
}

/**
 * Opción y ayuda del signo de las notas crédito, dichas frente al de las ventas: con las ventas en
 * negativo, notas «en positivo» ya restan (el archivo se invierte) y «en negativo» hay que cambiarlas.
 */
export function infoSignoNotasCredito(
  signo: SignoNotasCredito,
  ventas: SignoVentas | null | undefined,
): { opcion: string; ayuda: string } {
  if (ventas !== "negativo") return INFO_SIGNO_NOTAS_CREDITO[signo];
  return signo === "positivo"
    ? { opcion: "En positivo, al revés de las ventas (ya restan)", ayuda: "Al invertir el archivo quedan en negativo y restan." }
    : { opcion: "En negativo, igual que las ventas (hay que cambiarles el signo)", ayuda: "Se les cambia el signo para que resten." };
}

export type ConteoSignos = { positivos: number; negativos: number; suma: number };

/** Cuántos valores vienen en positivo y cuántos en negativo (los vacíos y los ceros no cuentan). */
export function contarSignos(valores: Iterable<number | null | undefined>): ConteoSignos {
  let positivos = 0;
  let negativos = 0;
  let suma = 0;
  for (const v of valores) {
    if (v == null || !Number.isFinite(v) || v === 0) continue;
    if (v > 0) positivos++; else negativos++;
    suma += v;
  }
  return { positivos, negativos, suma: Math.round(suma * 100) / 100 };
}

/**
 * ¿Un archivo de SOLO notas crédito (o devoluciones) viene en positivo y hay que invertirlo? Manda la mayoría de
 * filas; en un empate, la suma. Sin valores no se invierte nada.
 */
export function invertirNotasCredito(c: ConteoSignos): boolean {
  if (c.positivos !== c.negativos) return c.positivos > c.negativos;
  return c.suma > 0;
}

/** Lo que la lectura hizo con el signo de ESTE archivo; viaja en el spec del lote. */
export type SignoContenido = {
  contenido: ContenidoArchivo;
  /**
   * El archivo ENTERO cambió de signo: solo notas crédito o devoluciones que venían en positivo o,
   * desde el 19/Oct/2026, ventas (o notas débito) declaradas en negativo.
   */
  invertido: boolean;
  /** Valores en positivo y en negativo TAL COMO VENÍAN en el archivo (antes de invertir). */
  positivos: number;
  negativos: number;
  /** Signo declarado de las notas crédito o devoluciones (cargas desde el 17/Oct/2026). */
  declarado?: SignoNotasCredito;
  /** Signo declarado de las ventas o notas débito (cargas desde el 19/Oct/2026). */
  ventas?: SignoVentas;
  /**
   * Archivo mixto: filas reconocidas como notas crédito (por su concepto o documento), cuántas
   * quedaban SUMANDO después de invertir el archivo (las que venían en positivo, si no se invirtió)
   * y cuántas se cambiaron de signo por la declaración.
   */
  notasCredito?: { reconocidas: number; enPositivo: number; invertidas: number };
};

export const PREFIJO_NOTAS_CREDITO = "Notas crédito";

const normalizar = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** ¿El texto ya nombra una nota crédito («Nota Crédito» de SAP, «NC ventas», «Notas crédito · …»)? */
export function nombraNotaCredito(texto: string | null | undefined): boolean {
  const n = normalizar(texto ?? "");
  return /\bnotas? (de )?credito\b/.test(n) || /^n c\b/.test(n) || /^nc(\b|\d)/.test(n);
}

/** ¿El texto ya nombra una devolución («DEVOLUCIONES EN VENTAS»)? */
export function nombraDevolucion(texto: string | null | undefined): boolean {
  return /\bdevoluci(on|ones)\b/.test(normalizar(texto ?? ""));
}

/** ¿El texto ya nombra una nota débito («Nota Débito», «ND ventas»)? */
export function nombraNotaDebito(texto: string | null | undefined): boolean {
  const n = normalizar(texto ?? "");
  return /\bnotas? (de )?debito\b/.test(n) || /^n d\b/.test(n) || /^nd(\b|\d)/.test(n);
}

/**
 * Archivo mixto: ¿la fila es una nota crédito? Lo es si su concepto o su documento lo dice
 * («Nota Crédito», «NC-1043», «N.C. 12»). Es la única forma de separarlas cuando el ERP las imprime
 * en positivo junto a las facturas.
 */
export function esFilaNotaCredito(concepto: unknown, documento: unknown): boolean {
  const texto = (v: unknown) => (v == null ? "" : String(v));
  return nombraNotaCredito(texto(concepto)) || nombraNotaCredito(texto(documento));
}

/** ¿El texto ya nombra facturas («FACTURAS NACIONALES», «Factura :»)? */
export function nombraFactura(texto: string | null | undefined): boolean {
  return /\bfacturas?\b/.test(normalizar(texto ?? ""));
}

const RENGLON_PROPIO: Record<ContenidoConPrefijo, { prefijo: string; loNombra: (texto: string) => boolean }> = {
  facturas: { prefijo: "Facturas", loNombra: nombraFactura },
  notas_credito: { prefijo: PREFIJO_NOTAS_CREDITO, loNombra: nombraNotaCredito },
  devoluciones: { prefijo: "Devoluciones", loNombra: nombraDevolucion },
  notas_debito: { prefijo: "Notas débito", loNombra: nombraNotaDebito },
};

/** Con qué empieza el renglón propio del Consolidado de un archivo de un solo tipo de documento. */
export const prefijoRenglonPropio = (c: ContenidoConPrefijo): string => RENGLON_PROPIO[c].prefijo;

/** ¿El nombre ya es de ese tipo («NC ventas» en notas crédito)? Entonces no se le antepone el prefijo. */
export const nombraContenido = (c: ContenidoConPrefijo, nombre: string): boolean => RENGLON_PROPIO[c].loNombra(nombre);

/**
 * El renglón del Consolidado de una fila de un archivo de notas crédito, devoluciones o notas
 * débito: «Notas crédito · <concepto>», o solo «Notas crédito» si la fila no trae concepto. Igual
 * el de un archivo de solo facturas con agrupador único («Facturas · GLOBAL»). Si el
 * concepto ya lo nombra se deja igual, así un renglón que el cliente ya tenía asignado conserva su
 * cuenta. Idempotente.
 */
export function clasificadorRenglonPropio(contenido: ContenidoConPrefijo, clasificador: string | null | undefined): string {
  const { prefijo, loNombra } = RENGLON_PROPIO[contenido];
  const texto = (clasificador ?? "").replace(/\s+/g, " ").trim();
  if (!texto) return prefijo;
  if (loNombra(texto)) return texto;
  return `${prefijo} · ${texto}`;
}

/** El renglón propio de una fila de un archivo de notas crédito. */
export function clasificadorNotaCredito(clasificador: string | null | undefined): string {
  return clasificadorRenglonPropio("notas_credito", clasificador);
}

const entero = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);

/** El contenido declarado y lo que se hizo con el signo, tal como quedó en el spec del lote. */
export function leerContenidoDeLote(specJson: unknown): SignoContenido | null {
  if (specJson == null || typeof specJson !== "object") return null;
  const crudo = (specJson as Record<string, unknown>).signoContenido;
  if (crudo == null || typeof crudo !== "object") return null;
  const o = crudo as Record<string, unknown>;
  if (!esContenidoArchivo(o.contenido)) return null;
  const nc = o.notasCredito != null && typeof o.notasCredito === "object" ? (o.notasCredito as Record<string, unknown>) : null;
  return {
    contenido: o.contenido,
    invertido: o.invertido === true,
    positivos: entero(o.positivos),
    negativos: entero(o.negativos),
    ...(esSignoNotasCredito(o.declarado) ? { declarado: o.declarado } : {}),
    ...(esSignoVentas(o.ventas) ? { ventas: o.ventas } : {}),
    ...(nc ? { notasCredito: { reconocidas: entero(nc.reconocidas), enPositivo: entero(nc.enPositivo), invertidas: entero(nc.invertidas) } } : {}),
  };
}

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-CO")} ${n === 1 ? uno : varios}`;

/** Texto para la bitácora: « · contenido: Notas crédito (signo invertido)». */
export function detalleAuditoriaContenido(s: SignoContenido | null): string {
  if (!s) return "";
  const ventas = s.ventas ? ` · ${nombreLoQueSuma(s.contenido)} declaradas en ${s.ventas}${s.invertido ? " (archivo invertido)" : ""}` : "";
  const base = `${` · contenido: ${INFO_CONTENIDO_ARCHIVO[s.contenido].rotulo}`}${ventas}${s.declarado ? ` · ${nombreLoQueResta(s.contenido)} declaradas en ${s.declarado}` : ""}`;
  if (s.contenido === "mixto" && s.notasCredito) {
    return `${base} (${plural(s.notasCredito.reconocidas, "nota crédito reconocida", "notas crédito reconocidas")}${s.notasCredito.invertidas ? `, ${s.notasCredito.invertidas} con el signo cambiado` : ""})`;
  }
  if (!contenidoResta(s.contenido)) return base;
  const conteo = `${plural(s.positivos, "valor en positivo", "valores en positivo")}, ${plural(s.negativos, "en negativo", "en negativo")}`;
  return `${base} (${s.invertido ? "signo invertido" : "signo del archivo"}: ${conteo})`;
}

/** Qué trajo un archivo del cargue y qué se hizo con su signo: «Devoluciones · venían en positivo, …». */
export function descripcionContenidoCargado(contenido: ContenidoArchivo, invertido: boolean): string {
  const { rotulo } = INFO_CONTENIDO_ARCHIVO[contenido];
  if (contenidoResta(contenido)) return `${rotulo} · ${invertido ? "venían en positivo, se cambiaron a negativo" : "ya venían en negativo"}`;
  if (contenido === "notas_debito") return `${rotulo} · ${invertido ? "venían en negativo, se cambiaron a positivo" : "ya venían en positivo"}`;
  return `${rotulo}${invertido ? " · las ventas venían en negativo, se invirtió el archivo" : ""}`;
}

export type AvisoContenido = { tono: "info" | "aviso"; texto: string };

/** Archivo de solo notas débito: lo declarado contra lo que trae, y dónde quedan sus renglones. */
function avisosNotasDebito(s: SignoContenido): AvisoContenido[] {
  const renglon = `Van en renglones propios del Consolidado («${prefijoRenglonPropio("notas_debito")} · …»).`;
  if (s.ventas === "positivo" && s.negativos > s.positivos) {
    return [{
      tono: "aviso",
      texto: `Declaraste que las notas débito vienen en positivo, pero la mayoría venía en negativo (${plural(s.negativos, "fila", "filas")}): se dejaron con su signo y quedaron RESTANDO. Si te equivocaste, descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_NOTAS_DEBITO.negativo.opcion}».`,
    }];
  }
  if (s.ventas === "negativo" && s.positivos > s.negativos) {
    return [{
      tono: "aviso",
      texto: `Declaraste que las notas débito vienen en negativo, pero la mayoría venía en positivo (${plural(s.positivos, "fila", "filas")}): al cambiarles el signo quedaron RESTANDO. Si te equivocaste, descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_NOTAS_DEBITO.positivo.opcion}».`,
    }];
  }
  if (s.positivos + s.negativos === 0) return [];
  const avisos: AvisoContenido[] = [{
    tono: "info",
    texto: `Declaraste este archivo como notas débito: sus valores suman${s.invertido ? ` (venían en negativo y se cambiaron a positivo: ${plural(s.negativos, "fila", "filas")})` : ""}. ${renglon}`,
  }];
  const restan = s.invertido ? s.positivos : s.negativos;
  if (restan > 0) {
    avisos.push({
      tono: "aviso",
      texto: `${plural(restan, "fila venía", "filas venían")} en ${s.invertido ? "positivo" : "negativo"} y ${restan === 1 ? "quedó" : "quedaron"} restando. Si son reversas de notas débito está bien; si no, revisa el archivo.`,
    });
  }
  return avisos;
}

/** Lo que el borrador cuenta sobre el contenido declarado y el signo. */
export function avisosContenido(s: SignoContenido): AvisoContenido[] {
  const avisos: AvisoContenido[] = [];
  const loQueResta = nombreLoQueResta(s.contenido);
  // Contenido dudoso: lo declarado contradice lo que trae el archivo. Solo informa.
  if (contenidoResta(s.contenido) && s.declarado) {
    if (s.declarado === "positivo" && s.negativos > s.positivos) {
      avisos.push({
        tono: "aviso",
        texto: `Declaraste que las ${loQueResta} vienen en positivo, pero la mayoría venía en negativo (${plural(s.negativos, "fila", "filas")}): al cambiarles el signo quedaron SUMANDO. Si te equivocaste, descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_NOTAS_CREDITO.negativo.opcion}».`,
      });
    } else if (s.declarado === "negativo" && s.positivos > s.negativos) {
      avisos.push({
        tono: "aviso",
        texto: `Declaraste que las ${loQueResta} vienen en negativo, pero la mayoría venía en positivo (${plural(s.positivos, "fila", "filas")}): se dejaron con su signo y quedaron SUMANDO. Si te equivocaste, descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_NOTAS_CREDITO.positivo.opcion}».`,
      });
    }
  }
  // Ventas: lo declarado contra lo que trae el archivo (mayoría de filas, como las notas crédito).
  if (s.contenido === "notas_debito") {
    avisos.push(...avisosNotasDebito(s));
  } else if (exigeSignoVentas(s.contenido) && s.ventas) {
    if (s.ventas === "positivo" && s.negativos > s.positivos) {
      avisos.push({
        tono: "aviso",
        texto: `Declaraste que las ventas vienen en positivo, pero la mayoría de los valores venía en negativo (${plural(s.negativos, "fila", "filas")}): el total quedó en negativo y en el cruce se verá con el signo contrario a la contabilidad. Si el archivo trae el signo contable (los ingresos en negativo), descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_VENTAS.negativo.opcion}»${s.contenido === "facturas" ? `; si es un archivo de notas crédito o de devoluciones, elige «${INFO_CONTENIDO_ARCHIVO.notas_credito.opcion}» o «${INFO_CONTENIDO_ARCHIVO.devoluciones.opcion}»` : ""}.`,
      });
    } else if (s.ventas === "negativo" && s.positivos > s.negativos) {
      avisos.push({
        tono: "aviso",
        texto: `Declaraste que las ventas vienen en negativo, pero la mayoría de los valores venía en positivo (${plural(s.positivos, "fila", "filas")}): al invertir el archivo quedaron RESTANDO. Si te equivocaste, descarta el borrador y vuelve a cargarlo eligiendo «${INFO_SIGNO_VENTAS.positivo.opcion}».`,
      });
    } else if (s.ventas === "negativo") {
      const restan = s.positivos > 0
        ? ` y ${plural(s.positivos, "fila que venía en positivo (devolución o nota crédito) quedó", "filas que venían en positivo (devoluciones, notas crédito) quedaron")} restando`
        : "";
      avisos.push({
        tono: "info",
        texto: `Declaraste que las ventas vienen en negativo (signo contable): se invirtió el archivo entero, así las ventas quedaron en positivo${restan}.`,
      });
    }
  }
  if (s.contenido === "mixto" && s.notasCredito && s.declarado) {
    const nc = s.notasCredito;
    const ventasNegativas = s.ventas === "negativo";
    if (notasConSignoDeVentas(s.declarado, s.ventas)) {
      if (nc.invertidas > 0) {
        avisos.push({
          tono: "info",
          texto: `Se reconocieron ${plural(nc.reconocidas, "nota crédito", "notas crédito")} por su concepto o documento y, como declaraste que vienen en ${s.declarado}${ventasNegativas ? ", igual que las ventas" : ""}, se les cambió el signo para que resten (${plural(nc.invertidas, "fila", "filas")}).`,
        });
      }
    } else if (nc.enPositivo > 0) {
      // Notas que quedaron sumando: venían con el MISMO signo de las ventas aunque se declaró el contrario.
      const opuesto: SignoNotasCredito = s.declarado === "positivo" ? "negativo" : "positivo";
      avisos.push({
        tono: "aviso",
        texto: `${plural(nc.enPositivo, "nota crédito viene", "notas crédito vienen")} en ${opuesto}${ventasNegativas ? ", igual que las ventas," : ""} y ${nc.enPositivo === 1 ? "quedó" : "quedaron"} SUMANDO, aunque declaraste que vienen en ${s.declarado}. Si son reversas está bien; si no, descarta el borrador y vuelve a cargarlo eligiendo «${infoSignoNotasCredito(opuesto, s.ventas).opcion}».`,
      });
    }
  }
  if (contenidoResta(s.contenido)) {
    const renglon = `Van en renglones propios del Consolidado («${prefijoRenglonPropio(s.contenido)} · …»).`;
    if (s.invertido) {
      avisos.push({
        tono: "info",
        texto: `Declaraste este archivo como ${loQueResta} y sus valores venían en positivo (${plural(s.positivos, "fila", "filas")}): se cambiaron a negativo para que resten. ${renglon}`,
      });
      if (s.negativos > 0) {
        avisos.push({
          tono: "aviso",
          texto: `${plural(s.negativos, "fila venía", "filas venían")} en negativo y quedaron sumando. Si son reversas de ${loQueResta} está bien; si no, revisa el archivo.`,
        });
      }
    } else if (s.positivos + s.negativos > 0) {
      avisos.push({
        tono: "info",
        texto: `Declaraste este archivo como ${loQueResta} y sus valores ya venían en negativo: se dejaron con su signo. ${renglon}`,
      });
      if (s.positivos > 0) {
        avisos.push({
          tono: "aviso",
          texto: `${plural(s.positivos, "fila viene", "filas vienen")} en positivo y ${s.positivos === 1 ? "suma" : "suman"}. Si son reversas de ${loQueResta} está bien; si no, revisa el archivo.`,
        });
      }
    }
  } else if (s.contenido === "facturas" && !s.ventas && s.negativos > s.positivos) {
    // Lote anterior a la declaración del signo de las ventas.
    avisos.push({
      tono: "aviso",
      texto: `Declaraste solo facturas, pero la mayoría de los valores viene en negativo (${plural(s.negativos, "fila", "filas")}). Si el archivo es de notas crédito o de devoluciones, descarta este borrador y vuelve a cargarlo eligiendo «${INFO_CONTENIDO_ARCHIVO.notas_credito.opcion}» o «${INFO_CONTENIDO_ARCHIVO.devoluciones.opcion}».`,
    });
  }
  return avisos;
}

// ===== Contenido por archivo del cargue (`modulo_dato_encabezado.contenido_archivos`) =====

/** Quién y cuándo declaró lo que trae un archivo que ya estaba cargado (`que-trae.ts`). */
export type DeclaracionPosterior = { por: string | null; en: string };

/**
 * Un archivo del cargue con lo que traía. `previo`: lo cargado antes de guardar este dato. Los demás
 * módulos que guardan lo que trae cada archivo usan la misma lista con sus contenidos (`que-trae.ts`).
 */
export type ContenidoArchivoCargue<C extends string = ContenidoArchivo> = {
  loteId: string | null;
  archivo: string;
  contenido: C | null;
  signoInvertido: boolean;
  filas: number;
  total: number;
  previo?: boolean;
  /** Se declaró después de cargarlo: es solo un rótulo, no cambió la lectura. */
  posterior?: DeclaracionPosterior;
};

const numero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function leerDeclaracionPosterior(v: unknown): DeclaracionPosterior | null {
  if (v == null || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return typeof o.en === "string" ? { por: typeof o.por === "string" ? o.por : null, en: o.en } : null;
}

/** Lista guardada de Ingresos, tolerante: `null` = cargue anterior a este dato (o ilegible). */
export function leerContenidoArchivos(json: unknown): ContenidoArchivoCargue[] | null {
  return leerContenidos(json, esContenidoArchivo);
}

/** La lista guardada con los contenidos que reconoce `esContenido`; uno que no reconoce queda sin declarar. */
export function leerContenidos<C extends string>(json: unknown, esContenido: (v: unknown) => v is C): ContenidoArchivoCargue<C>[] | null {
  if (!Array.isArray(json)) return null;
  const lista: ContenidoArchivoCargue<C>[] = [];
  for (const item of json) {
    if (item == null || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.archivo !== "string") continue;
    const contenido = esContenido(o.contenido) ? o.contenido : null;
    const posterior = contenido ? leerDeclaracionPosterior(o.posterior) : null;
    lista.push({
      loteId: typeof o.loteId === "string" ? o.loteId : null,
      archivo: o.archivo,
      contenido,
      signoInvertido: o.signoInvertido === true,
      filas: entero(o.filas),
      total: numero(o.total),
      ...(o.previo === true ? { previo: true } : {}),
      ...(posterior ? { posterior } : {}),
    });
  }
  return lista.length > 0 ? lista : null;
}

/**
 * La lista tras sumar un archivo al cargue. Si el cargue es anterior a este dato (sin lista), la
 * lista arranca con lo que ya tenía como una entrada `previo` sin contenido conocido.
 */
export function agregarContenidoArchivo<C extends string>(
  actual: ContenidoArchivoCargue<C>[] | null,
  previo: { loteId: string | null; archivo: string | null; filas: number; total: number },
  nuevo: ContenidoArchivoCargue<C>,
): ContenidoArchivoCargue<C>[] {
  if (actual && actual.length > 0) return [...actual, nuevo];
  return [
    {
      loteId: previo.loteId,
      archivo: previo.archivo?.trim() || "Archivos anteriores",
      contenido: null,
      signoInvertido: false,
      filas: previo.filas,
      total: previo.total,
      previo: true,
    },
    nuevo,
  ];
}

// ===== ¿Agregar este archivo al cargue vigente del período? =====

/** El cargue vigente del período, como lo ve el modal de carga. */
export type VigentePeriodoModulo = {
  encabezadoId: number;
  version: number;
  periodo: string;
  total: number;
  filas: number;
  congelado: boolean;
  enFirme: boolean;
  /** Lo que trae cada archivo del cargue; `null` si es anterior a este dato. */
  contenidos: (ContenidoArchivo | null)[] | null;
  /**
   * Activos fijos: qué lados tiene ya el cargue (costo y/o depreciación), leídos de su detalle.
   * `null` en los demás módulos. Lo usa `ofertaAnexoActivos`.
   */
  lados?: { conCosto: boolean; conDepreciacion: boolean } | null;
};

/**
 * Con «Cargar» (no «Agregar archivo»), un archivo de notas crédito, devoluciones o notas débito sobre
 * un período que ya tiene cargue es casi siempre otra parte de ese cargue: crear una versión nueva
 * solo con él reemplazaría a las facturas. Se ofrece agregarlo (y también el caso inverso: facturas
 * sobre un cargue que todavía no las tiene; un archivo mixto, si el cargue solo tiene devoluciones o
 * notas débito). `aviso` explica por qué no se puede cuando no se puede.
 */
export function ofertaAnexo(
  contenido: ContenidoArchivo | null,
  vigente: VigentePeriodoModulo | null,
): OfertaAnexo {
  if (!contenido || !vigente) return SIN_OFERTA_ANEXO;
  const todosSon = (es: (c: ContenidoArchivo | null) => boolean) =>
    vigente.contenidos != null && vigente.contenidos.length > 0 && vigente.contenidos.every(es);
  const complementa = tieneRenglonPropio(contenido)
    || (contenido === "facturas" && todosSon(tieneRenglonPropio))
    || (contenido === "mixto" && todosSon((c) => c === "devoluciones" || c === "notas_debito"));
  return complementa ? ofertaAgregarAlVigente(vigente) : SIN_OFERTA_ANEXO;
}
