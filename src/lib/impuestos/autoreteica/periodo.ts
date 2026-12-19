// El período de una declaración de ICA y su mes final (D5) — puro, sin BD.
//
// Los formularios lo marcan de muchas formas (PROMPT §4): «Bimestre: 1», «PERIODO: 04 MESES: JULIO -
// AGOSTO», «PERIODO ABRIL», «PERIODO A DECLARAR 8», «Julio-Agosto», «Bimestre declarado 4», «Periodo
// / Lapso declarado: 2026/02», o una X sobre una lista de casillas. Se busca en este orden: el texto
// impreso, el número de período que propuso la IA y, al final, el nombre del archivo (que a veces
// engaña: solo es una pista y siempre se puede corregir). Si el texto es ambiguo, no se adivina.
// Con el período ya leído, el nombre del archivo no lo cambia: si dice otro, se avisa.

import { mesDePalabra, normalizarPeriodicidadIca, normalizarTextoMunicipio, type PeriodicidadIca } from "./municipios";

/** De dónde salió el período: el texto impreso, el número que propuso la IA, el nombre del archivo o el usuario en «Revisar». */
export type OrigenPeriodoIca = "texto" | "ia" | "archivo" | "usuario";

export type PeriodoIca = {
  /** Mes final del período (bimestre 4 → 8); null si no se sabe. */
  mesFinal: number | null;
  /** La periodicidad del formulario, si se pudo saber. */
  periodicidad: PeriodicidadIca | null;
  origen: OrigenPeriodoIca | null;
};

type Candidato = { mesFinal: number; periodicidad: PeriodicidadIca | null };

/** Mes final de un número de período: el mes (mensual) o el bimestre por su último mes. */
export function mesFinalDePeriodo(numero: number, periodicidad: PeriodicidadIca): number | null {
  if (!Number.isInteger(numero)) return null;
  if (periodicidad === "Mensual") return numero >= 1 && numero <= 12 ? numero : null;
  return numero >= 1 && numero <= 6 ? numero * 2 : null;
}

const ES_BIMESTRE = /^(BIM|BIMESTRE|BIMESTRAL|BM|BIMES)$/;
const RELLENO = new Set(["DECLARADO", "DECLARAR", "A", "NO", "N", "NRO", "NUM", "NUMERO", "DEL", "DE", "O", "Y"]);

/** El primer número (1 o 2 dígitos) que sigue a la posición `i`, saltando palabras de relleno. */
function numeroDespues(tokens: string[], i: number): number | null {
  for (let j = i + 1; j < tokens.length; j++) {
    const t = tokens[j]!;
    if (/^\d{1,2}$/.test(t)) return Number(t);
    if (!RELLENO.has(t)) return null;
  }
  return null;
}

/** El texto en palabras sueltas, con las letras y los números separados («BM4» → BM, 4). */
const palabrasDe = (texto: string): string[] =>
  normalizarTextoMunicipio(texto)
    .replace(/([A-Z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Z])/g, "$1 $2")
    .split(" ")
    .filter(Boolean);

/** «bim 1-2026» es el bimestre 1 de 2026, no enero: el número va pegado a la palabra «bimestre». */
function esNumeroDeBimestre(crudo: string, lapso: RegExpExecArray): boolean {
  const antes = crudo.slice(0, lapso.index + lapso[0].search(/\d/));
  const previa = palabrasDe(antes).filter((t) => !RELLENO.has(t)).at(-1);
  return previa != null && ES_BIMESTRE.test(previa) && mesFinalDePeriodo(Number(lapso[1]), "Bimestral") != null;
}

/**
 * El período escrito en un texto. `numeroSolo` permite tomar un número sin palabra que lo acompañe
 * («PERIODO A DECLARAR 8»), que se interpreta con la periodicidad de referencia.
 */
export function periodoDesdeTexto(
  texto: string | null | undefined,
  periodicidadReferencia: PeriodicidadIca | null,
  numeroSolo = true,
): Candidato | null {
  const crudo = String(texto ?? "").trim();
  if (crudo === "") return null;

  // Lapso con el año y el mes final: «2026/02», «2026-08» o «08/2026».
  const lapso = /(?:^|[^\d])(20\d{2})\s*[/.-]\s*(\d{1,2})(?![\d/.-])/.exec(crudo) ?? null;
  const alReves = lapso ? null : /(?:^|[^\d/.-])(\d{1,2})\s*[/-]\s*(20\d{2})(?!\d)/.exec(crudo);
  const lapsoInverso = alReves && !esNumeroDeBimestre(crudo, alReves) ? alReves : null;
  const mesLapso = lapso ? Number(lapso[2]) : lapsoInverso ? Number(lapsoInverso[1]) : null;
  if (mesLapso != null) return mesLapso >= 1 && mesLapso <= 12 ? { mesFinal: mesLapso, periodicidad: null } : null;

  const tokens = palabrasDe(crudo);
  const candidatos: Candidato[] = [];

  // Nombres de meses: uno es mensual; dos seguidos (impar y par) son un bimestre, también si el texto
  // los repite («JUL-AGO (casilla marcada: JUL-AGO)»). Más de dos es una lista de casillas: no se sabe
  // cuál está marcada.
  const meses = tokens.map(mesDePalabra).filter((m): m is number => m != null);
  const distintos = [...new Set(meses)];
  const hayBimestre = tokens.some((t) => ES_BIMESTRE.test(t));
  if (distintos.length > 2) return null;
  if (distintos.length === 2) {
    const [a, b] = distintos as [number, number];
    if (!(b === a + 1 && a % 2 === 1)) return null;
    candidatos.push({ mesFinal: b, periodicidad: "Bimestral" });
  } else if (distintos.length === 1) {
    const m = distintos[0]!;
    candidatos.push({ mesFinal: m, periodicidad: hayBimestre ? (m % 2 === 0 ? "Bimestral" : null) : "Mensual" });
  }

  // «Bimestre 4», «Bimestre declarado 4», «BM4».
  for (let i = 0; i < tokens.length; i++) {
    if (!ES_BIMESTRE.test(tokens[i]!)) continue;
    const n = numeroDespues(tokens, i);
    if (n == null) continue;
    const mesFinal = mesFinalDePeriodo(n, "Bimestral");
    if (mesFinal == null) return null;
    candidatos.push({ mesFinal, periodicidad: "Bimestral" });
    break;
  }

  // «Mes 8», «Mes: 08».
  const iMes = tokens.indexOf("MES");
  if (iMes >= 0) {
    const n = numeroDespues(tokens, iMes);
    const mesFinal = n == null ? null : mesFinalDePeriodo(n, "Mensual");
    if (mesFinal != null) candidatos.push({ mesFinal, periodicidad: "Mensual" });
  }

  if (candidatos.length > 0) {
    const primero = candidatos[0]!;
    if (candidatos.some((c) => c.mesFinal !== primero.mesFinal)) return null;
    return { mesFinal: primero.mesFinal, periodicidad: candidatos.find((c) => c.periodicidad)?.periodicidad ?? null };
  }

  // Un número solo («PERIODO A DECLARAR 8», «Periodo 04»): depende de la periodicidad.
  if (!numeroSolo) return null;
  const numeros = [...new Set(tokens.filter((t) => /^\d{1,2}$/.test(t)).map(Number))];
  if (numeros.length !== 1 || !periodicidadReferencia) return null;
  const mesFinal = mesFinalDePeriodo(numeros[0]!, periodicidadReferencia);
  return mesFinal == null ? null : { mesFinal, periodicidad: null };
}

/** El período desde el nombre del archivo («Reteica Bim 4.pdf», «AUTO ICA AGOSTO.pdf»), sin números sueltos. */
export function periodoDesdeArchivo(nombre: string | null | undefined, periodicidadReferencia: PeriodicidadIca | null): Candidato | null {
  const sinExtension = String(nombre ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
  return periodoDesdeTexto(sinExtension, periodicidadReferencia, false);
}

/** Los meses que cubre un período: el bimestre, dos; el mes, uno. */
const mesesDelPeriodo = (p: { mesFinal: number; periodicidad: PeriodicidadIca | null }): number[] =>
  p.periodicidad === "Bimestral" ? [p.mesFinal - 1, p.mesFinal] : [p.mesFinal];

/**
 * El período que dice el nombre del archivo cuando contradice al que se leyó en el formulario: no
 * comparten ningún mes («BIM 4» frente al bimestre 5). Null si coinciden, si el nombre no dice un
 * bimestre o un mes, o si el período ya salió del nombre o lo eligió el usuario.
 *
 * - Se comparan los meses y no la etiqueta: «BIMESTRE 3» en una declaración mensual de junio, o
 *   «JULIO» en la del bimestre 4, no se contradicen.
 * - Un año con un mes («2026-09») no se compara: suele ser la fecha en que se presentó o se descargó.
 */
export function periodoDistintoEnArchivo(nombre: string | null | undefined, leido: PeriodoIca): { mesFinal: number; periodicidad: PeriodicidadIca } | null {
  if (leido.mesFinal == null || leido.origen === "archivo" || leido.origen === "usuario") return null;
  const delNombre = periodoDesdeArchivo(nombre, null);
  if (!delNombre?.periodicidad) return null;
  const meses = mesesDelPeriodo({ mesFinal: leido.mesFinal, periodicidad: leido.periodicidad });
  if (mesesDelPeriodo(delNombre).some((m) => meses.includes(m))) return null;
  return { mesFinal: delNombre.mesFinal, periodicidad: delNombre.periodicidad };
}

export type DatosPeriodoLeido = {
  /** El período tal como está impreso. */
  texto: string | null | undefined;
  /** El número de período que entendió la IA (mes 1 a 12 o bimestre 1 a 6). */
  numeroPropuesto: string | null | undefined;
  /** La periodicidad que dice el formulario. */
  periodicidadLeida: string | null | undefined;
  /** La que eligió el usuario al agregar los documentos. */
  periodicidadElegida: PeriodicidadIca | null;
  nombreArchivo: string | null | undefined;
};

/** El período de una declaración: texto impreso, luego el número de la IA y al final el archivo. */
export function resolverPeriodoIca(d: DatosPeriodoLeido): PeriodoIca {
  const delFormulario = normalizarPeriodicidadIca(d.periodicidadLeida);
  const referencia = delFormulario ?? d.periodicidadElegida;
  const conOrigen = (c: Candidato | null, origen: OrigenPeriodoIca): PeriodoIca | null =>
    c ? { mesFinal: c.mesFinal, periodicidad: delFormulario ?? c.periodicidad, origen } : null;
  return (
    conOrigen(periodoDesdeTexto(d.texto, referencia), "texto") ??
    conOrigen(periodoDesdeTexto(d.numeroPropuesto, referencia), "ia") ??
    conOrigen(periodoDesdeArchivo(d.nombreArchivo, referencia), "archivo") ?? { mesFinal: null, periodicidad: delFormulario, origen: null }
  );
}
