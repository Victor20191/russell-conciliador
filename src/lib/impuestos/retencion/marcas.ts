import { nivelDiferencia } from "@/lib/balance/umbrales-alertas";
import type { AdjuntoMarca } from "@/lib/modulos/marcas-cruce";

/**
 * Marcas de las revisiones de Impuestos · DIAN (puro). Como en los módulos, una diferencia puede
 * llevar varias marcas, cada una con el monto que explica, y una marca puede explicar también otras
 * filas del mismo tipo (otra fila del cruce contable u otro mes de Pagos efectuados): la marca vive en
 * su fila y en las otras se guarda solo lo que explica allí (`renglon_marca_cruce`). Una fila queda
 * explicada cuando lo que falta (la cifra menos la suma de los montos) no exige marca: en el cruce,
 * por debajo del umbral «Diferencias de impuestos»; en Pagos y en los saldos restados, al peso.
 * La oportunidad no tiene cifra: sigue con una marca por período.
 */

export type MarcaCruceRetencion = {
  numero: number;
  nota: string;
  referenciaAnexo: string | null;
  /** Diferencia de la fila cuando se marcó. */
  diferencia: number;
  marcadoPor: string | null;
  marcadoEn: string;
  /** Soportes adjuntos (imagen, PDF, Excel o CSV). Las copias congeladas anteriores no los traen. */
  soportes?: AdjuntoMarca[];
};

/** Otra fila que explica una marca: su clave, lo que explica allí y la cifra que tenía al agregarla. */
export type FilaCompartidaMarca = { clave: string; monto: number; diferencia: number };

/** Una marca como sale de la base: la clave de su fila, su monto (null: toda la diferencia que congeló) y las otras filas donde se usa. */
export type MarcaGuardada = MarcaCruceRetencion & { clave: string; monto?: number | null; compartidaEn?: FilaCompartidaMarca[] };

/** Una marca puesta en una fila. */
export type MarcaFila = MarcaCruceRetencion & {
  /** Lo que explica en esta fila, con su signo. */
  monto: number;
  /** La clave de la fila donde se escribió, cuando en esta fila se usa una marca de otra. */
  compartidaDe?: string;
  /** En la fila de la marca: las otras filas donde se usa, con lo que explica en cada una. */
  compartidaEn?: FilaCompartidaMarca[];
};

/** Las marcas de una fila y cuánto de su cifra explican entre todas. */
export type MarcasFila = {
  /** Por número; vacío si la fila no tiene marcas. */
  marcas: MarcaFila[];
  /** Σ de los montos de sus marcas. */
  explicado: number;
  /** La cifra menos lo explicado: lo que falta por explicar. */
  porExplicar: number;
  /** Tiene marcas y lo que falta por explicar ya no exige marca. */
  explicada: boolean;
};

export const SIN_MARCAS: MarcasFila = { marcas: [], explicado: 0, porExplicar: 0, explicada: false };

const centavos = (n: number) => Math.round(n * 100);
const redondear = (n: number) => centavos(n) / 100 + 0;

/** Lo que explica una marca guardada: su monto o, en las anteriores al monto, toda la diferencia que congeló. */
export function montoDeMarcaGuardada(m: Pick<MarcaGuardada, "monto" | "diferencia">): number {
  return m.monto ?? m.diferencia;
}

/**
 * Las marcas de cada fila (por su clave): la marca en la suya, con `compartidaEn`, y una entrada en
 * cada otra fila donde se usa, con lo que explica allí y la cifra que tenía al agregarla.
 */
export function marcasPorFila(guardadas: readonly MarcaGuardada[]): Map<string, MarcaFila[]> {
  const porFila = new Map<string, MarcaFila[]>();
  const poner = (clave: string, m: MarcaFila) => {
    const lista = porFila.get(clave);
    if (lista) lista.push(m);
    else porFila.set(clave, [m]);
  };
  for (const { clave, monto, compartidaEn, ...marca } of guardadas) {
    const otras = [...(compartidaEn ?? [])].sort((a, b) => a.clave.localeCompare(b.clave));
    poner(clave, { ...marca, monto: montoDeMarcaGuardada({ monto, diferencia: marca.diferencia }), ...(otras.length ? { compartidaEn: otras } : {}) });
    for (const o of otras) poner(o.clave, { ...marca, monto: o.monto, diferencia: o.diferencia, compartidaDe: clave });
  }
  for (const lista of porFila.values()) lista.sort((a, b) => a.numero - b.numero);
  return porFila;
}

/** ¿Lo que falta por explicar ya no exige marca? */
export type Cubierto = (porExplicar: number) => boolean;

/** Pagos y saldos restados: al peso (al centavo). */
export const alPeso: Cubierto = (porExplicar) => centavos(porExplicar) === 0;

/** El cruce contable: lo que falta queda por debajo del umbral «Diferencias de impuestos». */
export const bajoUmbral = (umbral: number): Cubierto => (porExplicar) => nivelDiferencia(porExplicar, { descuadre: umbral }) !== "alerta";

/** Explica una fila con sus marcas. */
export function explicarFila(cifra: number, marcas: readonly MarcaFila[], cubierto: Cubierto): MarcasFila {
  const ordenadas = [...marcas].sort((a, b) => a.numero - b.numero);
  const explicado = redondear(ordenadas.reduce((s, m) => s + centavos(m.monto), 0) / 100);
  const porExplicar = redondear(cifra - explicado);
  return { marcas: ordenadas, explicado, porExplicar, explicada: ordenadas.length > 0 && cubierto(porExplicar) };
}

/** Las marcas de una fila con su estado; el resto de la fila (`marcas` la reemplaza). */
export type ConMarcas = MarcasFila;

/** Tiene marcas pero no alcanzan: falta explicar o la diferencia cambió después de marcar. */
export const marcasPorExplicar = (f: Pick<MarcasFila, "marcas" | "explicada">): boolean => f.marcas.length > 0 && !f.explicada;

/**
 * Una fila de una copia congelada anterior a las marcas con monto (una sola `marca` con `vigente`):
 * la convierte a la forma de hoy sin cambiar su resultado.
 */
export type MarcaAntigua = (MarcaCruceRetencion & { vigente: boolean }) | null | undefined;

export function marcasDesdeAntigua(cifra: number, antigua: MarcaAntigua): MarcasFila {
  if (!antigua) return SIN_MARCAS;
  const { vigente, ...marca } = antigua;
  const explicado = redondear(marca.diferencia);
  return { marcas: [{ ...marca, monto: explicado }], explicado, porExplicar: redondear(cifra - explicado), explicada: vigente };
}

/** Las marcas que se pueden usar en una fila: las del mismo tipo escritas en otra fila y que aún no están en esta. */
export function marcasParaUsar(propias: readonly MarcaFila[], enLaFila: readonly MarcaFila[]): MarcaFila[] {
  const ya = new Set(enLaFila.map((m) => m.numero));
  return propias.filter((m) => !m.compartidaDe && !ya.has(m.numero)).sort((a, b) => a.numero - b.numero);
}

/** «Explica $X de $Y» o, sin cifra, nada: lo que dice cada marca en su observación. */
export function textoMontoFila(monto: number, cifra: number, fmt: (n: number) => string): string {
  return centavos(monto) === centavos(cifra) ? `explica toda la diferencia (${fmt(monto)})` : `explica ${fmt(monto)} de ${fmt(cifra)}`;
}
