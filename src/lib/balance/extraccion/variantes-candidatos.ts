// Candidatos de ESTRUCTURA inferidos del propio archivo (puro, sin IA): otras
// columnas de montos, otra columna de código, otra primera fila de datos y
// columnas marcadoras de detalle. Los usa la prueba de variantes para no
// depender de que la estructura de partida (la de la IA o la del perfil) haya
// acertado en las columnas.
//
// La señal más fuerte es la aritmética de cada fila: en un balance de prueba
// saldo inicial + débitos − créditos = saldo final. La asignación de columnas que
// cumple esa identidad en más filas es, casi siempre, la correcta, aunque los
// encabezados digan otra cosa.
import type { SpecCarga } from "./esquema";
import type { GridHoja } from "./ingesta";
import { controlConcuerda, normalizarCodigo, normalizarMonto } from "./transformar";

const MAX_FILAS_MUESTRA = 400;
const MAX_COLUMNAS_NUMERICAS = 12;
const MAX_ANCHO = 40;

export type CandidatoColumnas = {
  columnas: Pick<SpecCarga["columnas"], "saldoInicial" | "debitos" | "creditos" | "saldoFinal" | "saldoFinalDebito" | "saldoFinalCredito">;
  /** Fracción de filas con montos que cumplen saldo inicial + débitos − créditos = saldo final. */
  cuadranFilas: number;
  etiqueta: string;
};

export type CandidatoEstructura = { etiqueta: string; aplicar: (s: SpecCarga) => SpecCarga };

function letra(hoja: GridHoja, col1: number): string {
  let n = col1 - 1 + (hoja.columnaInicial ?? 0);
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

const celda = (fila: unknown[] | undefined, col1: number) => (col1 > 0 ? (fila?.[col1 - 1] as never) : null);

/** Filas de datos con código numérico en la columna de código (muestra pareja). */
function filasDeDatos(hoja: GridHoja, spec: SpecCarga, colCodigo = spec.columnas.codigo): unknown[][] {
  const desde = Math.max(spec.primeraFilaDatos - 1, 0);
  const todas: unknown[][] = [];
  for (let r = desde; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    if (colCodigo > 0 && /^\d+$/.test(normalizarCodigo(celda(fila, colCodigo)))) todas.push(fila);
  }
  if (todas.length <= MAX_FILAS_MUESTRA) return todas;
  const paso = todas.length / MAX_FILAS_MUESTRA;
  return Array.from({ length: MAX_FILAS_MUESTRA }, (_, i) => todas[Math.floor(i * paso)]);
}

function anchoHoja(filas: unknown[][]): number {
  return Math.min(MAX_ANCHO, filas.reduce((m, f) => Math.max(m, f.length), 0));
}

function esCeldaVacia(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

/**
 * Asignaciones de columnas de montos ordenadas por cuántas filas cumplen la
 * identidad contable. Incluye la variante sin saldo inicial y, si ninguna llega
 * al 90 %, la de saldo final partido en débito/crédito.
 */
export function candidatosColumnasPorCuadre(hoja: GridHoja, spec: SpecCarga, max = 3): { actual: number; candidatos: CandidatoColumnas[] } {
  const filas = filasDeDatos(hoja, spec);
  if (filas.length < 5) return { actual: 0, candidatos: [] };
  const ancho = anchoHoja(filas);
  const usadas = new Set([spec.columnas.codigo, ...spec.columnas.codigoFragmentos, spec.columnas.nombre, spec.columnas.tercero, spec.columnas.nombreTercero ?? 0].filter((c) => c > 0));
  // Matriz de montos por columna (null = no numérico o vacío).
  const montos: (number | null)[][] = [];
  const numericas: number[] = [];
  for (let c = 1; c <= ancho; c++) {
    if (usadas.has(c)) continue;
    const col = filas.map((f) => {
      const v = celda(f, c);
      return esCeldaVacia(v) ? 0 : normalizarMonto(v);
    });
    const validas = col.filter((v) => v != null).length;
    const noCero = col.filter((v) => v != null && v !== 0).length;
    if (validas >= filas.length * 0.8 && noCero >= Math.min(5, filas.length * 0.05)) {
      numericas.push(c);
      montos[c] = col;
    }
  }
  const cols = numericas.slice(0, MAX_COLUMNAS_NUMERICAS);
  const val = (c: number, i: number) => (c > 0 ? montos[c]?.[i] ?? 0 : 0);
  const puntaje = (si: number, d: number, cr: number, sfd: number, sfc: number): number => {
    let conDatos = 0;
    let cuadran = 0;
    for (let i = 0; i < filas.length; i++) {
      const vd = val(d, i);
      const vc = val(cr, i);
      const sf = val(sfd, i) - val(sfc, i);
      if (vd === 0 && vc === 0 && sf === 0) continue;
      conDatos++;
      if (controlConcuerda(val(si, i), vd, vc, sf)) cuadran++;
    }
    return conDatos === 0 ? 0 : cuadran / conDatos;
  };
  const sc = spec.columnas;
  const actual = puntaje(sc.saldoInicial, sc.debitos, sc.creditos, sc.saldoFinal > 0 ? sc.saldoFinal : sc.saldoFinalDebito, sc.saldoFinal > 0 ? 0 : sc.saldoFinalCredito);

  type Opcion = { si: number; d: number; c: number; sf: number; sfd: number; sfc: number; p: number };
  const opciones: Opcion[] = [];
  for (const d of cols) for (const c of cols) {
    if (c === d) continue;
    for (const sf of cols) {
      if (sf === d || sf === c) continue;
      opciones.push({ si: 0, d, c, sf, sfd: 0, sfc: 0, p: puntaje(0, d, c, sf, 0) });
      for (const si of cols) {
        if (si === d || si === c || si === sf) continue;
        opciones.push({ si, d, c, sf, sfd: 0, sfc: 0, p: puntaje(si, d, c, sf, 0) });
      }
    }
  }
  const mejorSimple = opciones.reduce((m, o) => Math.max(m, o.p), 0);
  if (mejorSimple < 0.9) {
    for (const d of cols) for (const c of cols) {
      if (c === d) continue;
      for (const sfd of cols) {
        if (sfd === d || sfd === c) continue;
        for (const sfc of cols) {
          if (sfc === d || sfc === c || sfc === sfd) continue;
          for (const si of [0, ...cols]) {
            if (si !== 0 && (si === d || si === c || si === sfd || si === sfc)) continue;
            opciones.push({ si, d, c, sf: 0, sfd, sfc, p: puntaje(si, d, c, sfd, sfc) });
          }
        }
      }
    }
  }
  // Entre empates, preferir columnas en orden natural (SI < D < C < SF) y con saldo inicial.
  const orden = (o: Opcion) => (o.si > 0 && o.si < o.d ? 0 : 1) + (o.d < o.c ? 0 : 1) + ((o.sf || o.sfd) > o.c ? 0 : 1);
  opciones.sort((a, b) => b.p - a.p || orden(a) - orden(b) || (b.si > 0 ? 1 : 0) - (a.si > 0 ? 1 : 0));
  const vistos = new Set<string>();
  const candidatos: CandidatoColumnas[] = [];
  const claveActual = [sc.saldoInicial, sc.debitos, sc.creditos, sc.saldoFinal, sc.saldoFinalDebito, sc.saldoFinalCredito].join("|");
  for (const o of opciones) {
    if (candidatos.length >= max) break;
    if (o.p < Math.max(0.5, actual + 0.05)) break;
    const clave = [o.si, o.d, o.c, o.sf, o.sfd, o.sfc].join("|");
    if (clave === claveActual || vistos.has(clave)) continue;
    vistos.add(clave);
    const partes = [
      o.si > 0 ? `saldo inicial ${letra(hoja, o.si)}` : "sin saldo inicial",
      `débitos ${letra(hoja, o.d)}`,
      `créditos ${letra(hoja, o.c)}`,
      o.sf > 0 ? `saldo final ${letra(hoja, o.sf)}` : `saldo final ${letra(hoja, o.sfd)} − ${letra(hoja, o.sfc)}`,
    ];
    candidatos.push({
      columnas: { saldoInicial: o.si, debitos: o.d, creditos: o.c, saldoFinal: o.sf, saldoFinalDebito: o.sfd, saldoFinalCredito: o.sfc },
      cuadranFilas: o.p,
      etiqueta: `Columnas por cuadre de filas: ${partes.join(", ")} (${Math.round(o.p * 100)} % de las filas cuadran)`,
    });
  }
  return { actual, candidatos };
}

/** Otras columnas con códigos PUC (la mayoría de las filas con un número de 1 a 12 dígitos). */
export function candidatosColumnaCodigo(hoja: GridHoja, spec: SpecCarga, max = 2): CandidatoEstructura[] {
  const desde = Math.max(spec.primeraFilaDatos - 1, 0);
  const filas = hoja.filas.slice(desde, desde + 2000);
  if (filas.length === 0) return [];
  const ancho = anchoHoja(filas);
  const montosUsados = new Set([spec.columnas.saldoInicial, spec.columnas.debitos, spec.columnas.creditos, spec.columnas.saldoFinal, spec.columnas.saldoFinalDebito, spec.columnas.saldoFinalCredito].filter((c) => c > 0));
  const puntajes: { col: number; p: number; cortos: number }[] = [];
  for (let c = 1; c <= ancho; c++) {
    if (c === spec.columnas.codigo || montosUsados.has(c)) continue;
    let conValor = 0;
    let codigos = 0;
    let cortos = 0;
    for (const f of filas) {
      const v = celda(f, c);
      if (esCeldaVacia(v)) continue;
      conValor++;
      const cod = normalizarCodigo(v);
      if (/^[1-9]\d{0,11}$/.test(cod)) {
        codigos++;
        if (cod.length <= 4) cortos++;
      }
    }
    if (conValor >= filas.length * 0.3 && codigos >= conValor * 0.7) puntajes.push({ col: c, p: codigos / Math.max(conValor, 1), cortos });
  }
  return puntajes
    // Un código PUC trae clases y grupos (códigos cortos): una columna de NIT no.
    .filter((x) => x.cortos > 0)
    .sort((a, b) => b.p - a.p || b.cortos - a.cortos)
    .slice(0, max)
    .map((x) => ({
      etiqueta: `Código de cuenta en la columna ${letra(hoja, x.col)}`,
      aplicar: (s: SpecCarga) => ({ ...s, columnas: { ...s.columnas, codigo: x.col, codigoFragmentos: [] } }),
    }));
}

/** La primera fila con código numérico después del encabezado, si no es la declarada. */
export function candidatosPrimeraFila(hoja: GridHoja, spec: SpecCarga): CandidatoEstructura[] {
  if (spec.columnas.codigo <= 0) return [];
  const out: CandidatoEstructura[] = [];
  const inicio = Math.max(spec.filaEncabezado, 0);
  for (let r = inicio; r < Math.min(hoja.filas.length, inicio + 200); r++) {
    if (!/^\d+$/.test(normalizarCodigo(celda(hoja.filas[r], spec.columnas.codigo)))) continue;
    const fila = r + 1;
    if (fila !== spec.primeraFilaDatos) {
      out.push({ etiqueta: `Datos desde la fila ${fila}`, aplicar: (s) => ({ ...s, primeraFilaDatos: fila }) });
    }
    break;
  }
  return out;
}

/**
 * Columnas de texto con pocos valores distintos que pueden marcar las cuentas de
 * detalle («I», «S», «Auxiliar», «D»…). Cada valor frecuente es un candidato.
 */
export function candidatosMarcadorDetalle(hoja: GridHoja, spec: SpecCarga, max = 4): CandidatoEstructura[] {
  const filas = filasDeDatos(hoja, spec);
  if (filas.length < 10) return [];
  const ancho = anchoHoja(filas);
  const sc = spec.columnas;
  const usadas = new Set([sc.codigo, ...sc.codigoFragmentos, sc.saldoInicial, sc.debitos, sc.creditos, sc.saldoFinal, sc.saldoFinalDebito, sc.saldoFinalCredito, sc.tercero, sc.nombreTercero ?? 0].filter((c) => c > 0));
  const out: { col: number; valor: string; frecuencia: number }[] = [];
  for (let c = 1; c <= ancho; c++) {
    if (usadas.has(c) || c === sc.nombre) continue;
    const conteo = new Map<string, number>();
    for (const f of filas) {
      const v = celda(f, c);
      if (esCeldaVacia(v)) continue;
      const t = String(v).trim();
      if (t.length > 20 || /^-?[\d.,]+$/.test(t) && t.length > 2) continue;
      conteo.set(t, (conteo.get(t) ?? 0) + 1);
    }
    if (conteo.size < 2 || conteo.size > 6) continue;
    for (const [valor, n] of conteo) {
      const frecuencia = n / filas.length;
      if (frecuencia >= 0.2 && frecuencia <= 0.95) out.push({ col: c, valor, frecuencia });
    }
  }
  return out
    .sort((a, b) => b.frecuencia - a.frecuencia)
    .slice(0, max)
    .map((x) => ({
      etiqueta: `Detalle marcado con «${x.valor}» en la columna ${letra(hoja, x.col)}`,
      aplicar: (s: SpecCarga) => ({ ...s, reglaDetalle: { tipo: "columna" as const, columna: x.col, valor: x.valor } }),
    }));
}
