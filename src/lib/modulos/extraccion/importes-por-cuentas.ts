// Escoger entre importes parecidos con las CUENTAS del propio archivo — puro, sin BD.
//
// «Costo», «Costo total», «Costo histórico con ajuste»… el título no dice cuál es el costo que va al
// balance, pero las columnas se explican entre sí: costo = depreciación acumulada + costo neto, y
// total = base + IVA. Una columna que cumple esa cuenta en casi todas las filas es la que se busca.
//
// La cuenta confirma un JUEGO de columnas, no siempre cuál juego: MINERALIN trae el costo PCGA y el
// NIIF, y los dos cuadran. Ahí se respeta el que propuso el título.
import type { ContenidoHoja } from "./contenido-columnas";

const FILAS_A_COMPROBAR = 400;
/** Filas con los dos sumandos distintos de cero que hacen falta para creerle a una cuenta. */
const MINIMO_FILAS_UTILES = 5;
const PROPORCION_QUE_CUMPLE = 0.95;
const TOLERANCIA = 1;
/** Tope de columnas de importe que se combinan: el costo crece al cubo. */
const MAXIMO_COLUMNAS = 30;
/** En un cuadro mes a mes se miran las primeras (el costo) y las últimas (el mes de cierre). */
const PRIMERAS_COLUMNAS = 12;

/** total = sumando1 + sumando2 (columnas 1-based, sumando1 < sumando2). */
export type CuentaEntreColumnas = { total: number; sumandos: [number, number] };

const numero = (v: unknown): number => (v == null || v === "" ? 0 : typeof v === "number" ? v : Number.NaN);

/** Columnas de importe: casi todo números, con valores distintos y alguno de más de $10.000. */
export function columnasDeImporte(contenido: ContenidoHoja): number[] {
  const columnas: number[] = [];
  for (let c = 1; c <= contenido.ancho; c++) {
    if (contenido.titulo(c) === "") continue;
    const valores = contenido.valores(c);
    if (valores.length === 0 || valores.length / contenido.detalle.length < 0.5) continue;
    const numeros = valores.filter((v): v is number => typeof v === "number");
    if (numeros.length / valores.length < 0.95) continue;
    if (numeros.every((v) => Math.abs(v) <= 10_000) || new Set(numeros).size < 3) continue;
    columnas.push(c);
  }
  if (columnas.length <= MAXIMO_COLUMNAS) return columnas;
  return [...columnas.slice(0, PRIMERAS_COLUMNAS), ...columnas.slice(PRIMERAS_COLUMNAS - MAXIMO_COLUMNAS)];
}

/** Todas las cuentas total = a + b que se cumplen fila por fila entre esas columnas. */
export function cuentasEntreColumnas(contenido: ContenidoHoja, columnas = columnasDeImporte(contenido)): CuentaEntreColumnas[] {
  const filas = contenido.detalle;
  const datos = new Map(columnas.map((c) => [c, filas.map((f) => numero(f[c - 1]))]));
  const cuentas: CuentaEntreColumnas[] = [];
  for (const total of columnas) {
    const t = datos.get(total)!;
    for (let i = 0; i < columnas.length; i++) {
      for (let j = i + 1; j < columnas.length; j++) {
        const [a, b] = [columnas[i], columnas[j]];
        if (a === total || b === total) continue;
        const [x, y] = [datos.get(a)!, datos.get(b)!];
        let utiles = 0;
        let cumplen = 0;
        let fallan = 0;
        // Se recorren todas: un reporte ordenado por antigüedad empieza con cientos de activos ya
        // depreciados, con neto cero, que no prueban nada (CÁMARA).
        for (let r = 0; r < filas.length && utiles < FILAS_A_COMPROBAR; r++) {
          if (!x[r] || !y[r] || Number.isNaN(t[r])) continue;
          utiles++;
          if (Math.abs(t[r] - x[r] - y[r]) <= TOLERANCIA) cumplen++;
          else if (++fallan > FILAS_A_COMPROBAR * (1 - PROPORCION_QUE_CUMPLE)) break;
        }
        if (utiles >= MINIMO_FILAS_UTILES && cumplen / utiles >= PROPORCION_QUE_CUMPLE) cuentas.push({ total, sumandos: [a, b] });
      }
    }
  }
  return cuentas;
}

type Normalizar = (texto: unknown) => string;
/** «Valor por depreciar» es lo que falta: el neto (HGI). */
const POR_DEPRECIAR = /\b(?:por|sin) depreciar\b/;
const esDepreciacion = (titulo: string) => /\bdepr|\bdep\b|\bamort/.test(titulo) && !POR_DEPRECIAR.test(titulo);
const esNeto = (titulo: string) => /\bnet[oa]\b|\blibros?\b|\bsaldo\b|libros/.test(titulo) || POR_DEPRECIAR.test(titulo);
/** No son el importe contable de cierre: otra base, otra moneda, otra fecha o parte del acumulado. */
const ES_DE_OTRA_BASE = /\bfisc|\bext\b|extranj|\busd\b|dolar|\bmes\b|\bant\b|anterior|\binici|\bpaag\b|\bgto\b|\bgasto\b|salva|residual/;

/** El año más reciente que nombran los títulos; sin año, el importe es el vigente. */
const anioDe = (...titulos: string[]): number => {
  const anios = titulos.flatMap((t) => t.match(/\b20\d{2}\b/g) ?? []).map(Number);
  return anios.length ? Math.max(...anios) : Number.POSITIVE_INFINITY;
};

/**
 * Activos fijos: costo, depreciación acumulada y costo neto por la cuenta que los une, o `null` si
 * ninguna la cumple. `propuestas` es lo que dio el título: si ya forma una cuenta, se respeta.
 */
export function importesDeActivos(
  contenido: ContenidoHoja,
  propuestas: { costo: number; depreciacion: number; valorNeto: number },
  normalizar: Normalizar,
): { costo: number; depreciacion: number; valorNeto: number } | null {
  const titulo = (c: number) => normalizar(contenido.titulo(c));
  type Juego = { costo: number; depreciacion: number; valorNeto: number; puntaje: number; anio: number };
  let mejor: Juego | null = null;
  for (const { total, sumandos } of cuentasEntreColumnas(contenido)) {
    if (esDepreciacion(titulo(total)) || esNeto(titulo(total))) continue;
    const depreciacion = sumandos.find((c) => esDepreciacion(titulo(c)));
    const valorNeto = sumandos.find((c) => c !== depreciacion && !esDepreciacion(titulo(c)));
    if (!depreciacion || !valorNeto) continue;
    const puntaje =
      (total === propuestas.costo ? 4 : 0)
      + (depreciacion === propuestas.depreciacion ? 2 : 0)
      + (valorNeto === propuestas.valorNeto ? 1 : 0)
      + (esNeto(titulo(valorNeto)) ? 2 : 0)
      - [total, depreciacion, valorNeto].filter((c) => ES_DE_OTRA_BASE.test(titulo(c))).length * 4;
    const juego: Juego = { costo: total, depreciacion, valorNeto, puntaje, anio: anioDe(titulo(depreciacion), titulo(valorNeto)) };
    // Mismo costo con varios cierres: «Depreciación acumulada 2024» y «2025» (NATURFAR), o la
    // depreciación y el saldo repetidos mes a mes (MINERALIN). Vale el más reciente.
    const otroCierre = mejor?.costo === total && puntaje >= 0 && mejor.puntaje >= 0;
    const masReciente = otroCierre && (juego.anio > mejor!.anio
      || (juego.anio === mejor!.anio && depreciacion > mejor!.depreciacion && valorNeto > mejor!.valorNeto
        && titulo(depreciacion) === titulo(mejor!.depreciacion) && titulo(valorNeto) === titulo(mejor!.valorNeto)));
    const masViejo = otroCierre && juego.anio < mejor!.anio;
    // A igual puntaje queda la primera: las columnas se recorren de izquierda a derecha.
    if (!mejor || masReciente || (!masViejo && puntaje > mejor.puntaje)) mejor = juego;
  }
  if (!mejor || mejor.puntaje < 0) return null;
  return { costo: mejor.costo, depreciacion: mejor.depreciacion, valorNeto: mejor.valorNeto };
}

/**
 * ¿`total` ya trae dentro esos componentes (compra + mejoras + valorización − deterioro)? Entonces no
 * se mapean aparte: se sumarían otra vez al costo.
 */
export function yaIncluye(
  contenido: ContenidoHoja,
  total: number,
  base: number,
  componentes: readonly { columna: number; signo: 1 | -1 }[],
): boolean {
  let utiles = 0;
  let cumplen = 0;
  for (const f of contenido.detalle.slice(0, FILAS_A_COMPROBAR)) {
    const t = numero(f[total - 1]);
    const esperado = componentes.reduce((s, c) => s + c.signo * numero(f[c.columna - 1]), numero(f[base - 1]));
    if (Number.isNaN(t) || Number.isNaN(esperado) || (t === 0 && esperado === 0)) continue;
    utiles++;
    if (Math.abs(t - esperado) <= TOLERANCIA) cumplen++;
  }
  return utiles >= MINIMO_FILAS_UTILES && cumplen / utiles >= PROPORCION_QUE_CUMPLE;
}

const ES_IVA = /\biva\b|\bimpuestos?\b/;
const ES_TARIFA = /\bpct|porc|%|tarifa|tasa/;

/**
 * Ingresos: la base sin impuestos, cuando el archivo trae total = base + IVA. Devuelve también el
 * total, para saber si lo propuesto era el que incluye el impuesto. Sin descuentos, el bruto y el
 * subtotal son iguales y los dos cumplen la cuenta: vale `preferida` si es uno de ellos.
 */
export function baseSinImpuestos(contenido: ContenidoHoja, normalizar: Normalizar, preferida = 0): { base: number; conImpuestos: number } | null {
  const titulo = (c: number) => normalizar(contenido.titulo(c));
  let primera: { base: number; conImpuestos: number } | null = null;
  for (const { total, sumandos } of cuentasEntreColumnas(contenido)) {
    const iva = sumandos.find((c) => ES_IVA.test(titulo(c)) && !ES_TARIFA.test(titulo(c)));
    const base = sumandos.find((c) => c !== iva);
    if (!iva || !base || ES_IVA.test(titulo(base))) continue;
    if (preferida < 1 || base === preferida) return { base, conImpuestos: total };
    primera ??= { base, conImpuestos: total };
  }
  return primera;
}

/**
 * Cartera y CxP: proporción de filas en que la columna es la suma de los rangos de vencimiento. La
 * del saldo pendiente coincide en todas; la del valor original del documento falla en las que ya
 * tienen abonos (QUIFARMA: «Monto CO.» contra «Monto Pendiente Pesos»).
 */
export function coincideConEdades(contenido: ContenidoHoja, columna: number, edades: readonly { columna: number; clase?: string; resta?: boolean }[]): number {
  let utiles = 0;
  let cumplen = 0;
  for (const f of contenido.detalle) {
    let suma = 0;
    for (const e of edades) if (e.clase !== "excluir") suma += (e.resta ? -1 : 1) * numero(f[e.columna - 1]);
    const v = numero(f[columna - 1]);
    if (Number.isNaN(suma) || Number.isNaN(v) || (suma === 0 && v === 0)) continue;
    utiles++;
    if (Math.abs(suma - v) <= TOLERANCIA) cumplen++;
  }
  return utiles >= MINIMO_FILAS_UTILES ? cumplen / utiles : 0;
}
