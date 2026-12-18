// PRUEBA DE VARIANTES DE LECTURA de un balance (pura, sin IA ni BD).
//
// Toma la estructura con que se leyó el archivo y lo vuelve a leer con el motor
// ACTUAL cambiando sus opciones: convención del crédito, débitos↔créditos, otras
// columnas de montos (las que cumplen saldo inicial + débitos − créditos = saldo
// final en más filas), otra columna de código, otra primera fila de datos, otra
// hoja, la detección de cuentas de detalle (jerarquía, lista plana o una columna
// marcadora), cómo vienen los terceros, «imputar solo hojas» y las correcciones
// memorizadas del cliente (todas o una a una). Cada lectura se juzga con las mismas
// cuatro condiciones del borrador (ecuación, partida doble, clases y agrupadoras),
// así que una variante «Cuadrado» aquí sale «Cuadrado» al reprocesar.
//
// La búsqueda va por rondas: guarda las mejores lecturas y les suma una opción más
// cada vez, hasta que una cuadre, ninguna mejore o se acabe el tiempo. Si ninguna
// cuadra, prueba sobre la mejor los arreglos por cuenta que el auditor hace en el
// borrador (`reparar-borrador.ts`) y, si aun así no cuadra, diagnostica si lo que
// queda viene del archivo o de la lectura (`diagnostico-archivo.ts`).
//
// Es la regla de trabajo «el mapeo antes que el motor»: antes de tocar código,
// saber si alguna combinación de opciones que ya existen lee bien el archivo.
// La usan la Server Action «Probar variantes (Beta)» y `npm run balance:probar`.
import type { FilaBorrador } from "@/lib/balance/borrador";
import type { CorreccionCuenta } from "@/lib/balance/correcciones";
import { evaluarCuadreBorrador, resumenCuadreDeFilas, type ResumenCuadreBorrador, type VeredictoCuadreBorrador } from "@/lib/balance/cuadre-borrador";
import { diagnosticarArchivo, type DiagnosticoArchivo } from "@/lib/balance/diagnostico-archivo";
import { prepararFilasBorradorLectura } from "@/lib/balance/filas-lectura";
import { analizarFilas, aplicarArreglos, buscarArreglosCuenta, descuadreTotalDe, type ResultadoArreglos } from "@/lib/balance/reparar-borrador";
import type { UmbralesAlertas } from "@/lib/balance/umbrales-alertas";
import type { SpecCarga, SubtotalesTercero } from "./esquema";
import type { GridHoja } from "./ingesta";
import { aplanarSpec, specDesdePerfil } from "./perfil";
import { controlConcuerda, transformarTabular, normalizarCodigo, type ParamsExtraccion, type ResultadoTransform } from "./transformar";
import { esTransformacionAceptable } from "./validacion";
import {
  candidatosColumnaCodigo,
  candidatosColumnasPorCuadre,
  candidatosMarcadorDetalle,
  candidatosPrimeraFila,
} from "./variantes-candidatos";

export type DimensionVariante =
  | "orientacion"
  | "signo"
  | "columnas"
  | "codigo"
  | "filas"
  | "hoja"
  | "detalle"
  | "subtotales"
  | "terceros"
  | "soloHojas"
  | "correcciones";

export type CambioVariante = { dimension: DimensionVariante; etiqueta: string };

/** Lo que define una lectura: la estructura del archivo y las opciones del cliente. */
export type ConfigLectura = {
  spec: SpecCarga;
  imputarSoloHojas: boolean;
  conCorrecciones: boolean;
  /** Cuentas cuya corrección guardada se deja por fuera (ordenadas). */
  sinCorreccionDe: string[];
};

export type ResultadoVariante = {
  id: string;
  /** Cambios frente a la lectura actual ([] = la lectura actual). */
  cambios: CambioVariante[];
  config: ConfigLectura;
  /** Solo cambia la estructura del archivo: se aplica en el editor con «Reprocesar sin IA». */
  aplicableEnEditor: boolean;
  veredicto: VeredictoCuadreBorrador;
  resumen: Pick<ResumenCuadreBorrador, "ecuacionDiff" | "partidaDobleDiff" | "clases" | "agrupadorasTotal">;
  /** El motor considera la transformación utilizable (cuadre, orientación y naturaleza). */
  aceptable: boolean;
  /** Cuentas que se cargarían (movimientos del borrador). */
  cuentas: number;
  terceros: number;
  excepciones: number;
  /** Suma de las diferencias de las cuatro condiciones (para ordenar). */
  descuadreTotal: number;
  /** Aviso cuando la variante deja por fuera cuentas que la lectura actual sí trae. */
  advertencia: string | null;
  /** Lee menos del 80 % de los códigos de la lectura actual y deja por fuera más del 20 %: cuadrar así no es leer bien. */
  pierdeMucho: boolean;
  /** Mismo resultado que la lectura actual (la opción no cambia nada en este archivo). */
  sinEfecto: boolean;
  /**
   * Fracción de las cuentas de detalle que cumplen saldo inicial + débitos − créditos
   * = saldo final (null si la estructura no trae las cuatro columnas). Una lectura
   * de columnas equivocadas puede cuadrar con montos que no son los del balance;
   * esta cifra la delata.
   */
  cuadranFilas: number | null;
};

export type EntradaVariantes = {
  hojas: GridHoja[];
  params: ParamsExtraccion;
  /** Estructura con que se leyó el archivo (la del editor). */
  base: SpecCarga;
  /** Opción «Imputar solo hojas» vigente del cliente. */
  imputarSoloHojas: boolean;
  /** Correcciones por cuenta memorizadas del cliente (vacío si no tiene). */
  correcciones: CorreccionCuenta[];
  umbrales: UmbralesAlertas;
  /** Tope de lecturas (cada una recorre el archivo completo). */
  maxLecturas?: number;
  /** Tiempo total de la búsqueda, arreglos por cuenta incluidos. */
  limiteMs?: number;
  /** Para pruebas: reloj en milisegundos. */
  ahora?: () => number;
  /**
   * Se espera entre lectura y lectura para no acaparar el proceso (en el servidor
   * de la app, otras peticiones avanzan mientras la búsqueda sigue). Por defecto,
   * un turno del ciclo de eventos.
   */
  ceder?: () => Promise<void>;
};

export type ArreglosSobreVariante = ResultadoArreglos & { sobre: ResultadoVariante };

export type ResultadoPruebaVariantes = {
  /** Ordenadas de mejor a peor; la lectura actual va donde le corresponda. */
  variantes: ResultadoVariante[];
  actual: ResultadoVariante;
  /** Lecturas del archivo (transformaciones distintas). */
  lecturas: number;
  /** Variantes evaluadas (incluye las que solo cambian opciones del cliente). */
  evaluadas: number;
  /** Variantes que fallaron al leer o no trajeron ninguna cuenta. */
  fallidas: number;
  /** La búsqueda se cortó por tiempo o por el tope de lecturas. */
  agotada: boolean;
  /** Arreglos por cuenta sobre la mejor variante (null si alguna variante ya cuadra o no hubo tiempo). */
  arreglos: ArreglosSobreVariante | null;
  /** Qué queda cuando nada cuadra (null si la mejor lectura cuadra). */
  diagnostico: DiagnosticoArchivo | null;
};

const ETIQUETA_SUBTOTALES: Record<SubtotalesTercero, string> = {
  auto: "Terceros: detección automática",
  tercero_totalizado: "Terceros: un renglón por tercero (totalizado)",
  total_mas_detalle: "Terceros: total del tercero + renglón de detalle",
};

const ANCHO_HAZ = 3;
const MAX_RONDAS = 4;
const MAX_HOJAS_ALTERNAS = 3;
const MAX_CORRECCIONES_UNA_A_UNA = 40;
/** Con menos cuentas que estas, la hoja elegida se da por ilegible y se prueban las demás. */
const MIN_CUENTAS_HOJA_LEGIBLE = 5;
/** Fracción mínima de cuentas de detalle que deben cumplir la identidad del saldo. */
const MIN_FILAS_QUE_CUADRAN = 0.8;
/** Parte del tiempo que se deja a los arreglos por cuenta. */
const FRACCION_ARREGLOS = 0.3;

type Alternativa = CambioVariante & {
  /** Dos alternativas con el mismo grupo no se combinan. */
  grupo: string;
  aplicar: (c: ConfigLectura) => ConfigLectura | null;
};

const conSpec = (c: ConfigLectura, spec: SpecCarga): ConfigLectura => ({ ...c, spec });

function describirCorreccion(c: CorreccionCuenta): string {
  const partes: string[] = [];
  if (c.tipoFilaForzado) partes.push(`forzada a ${c.tipoFilaForzado}`);
  if (c.desacoplada) partes.push("desacoplada");
  if (c.omitida === true) partes.push("omitida");
  if (c.omitida === false) partes.push("incluida de nuevo");
  if (typeof c.padreCodigo === "string" && c.padreCodigo) partes.push(`bajo ${c.padreCodigo}`);
  return partes.join(", ") || "sin cambios";
}

/** Otras hojas del libro con códigos numéricos en la columna de código. */
function hojasAlternas(hojas: GridHoja[], spec: SpecCarga): GridHoja[] {
  const col = spec.columnas.codigo;
  if (col <= 0) return [];
  return hojas
    .filter((h) => h.nombre !== spec.hoja && !h.oculta)
    .map((h) => ({ h, n: h.filas.filter((f) => /^\d+$/.test(normalizarCodigo(f[col - 1] as never))).length }))
    .filter((x) => x.n >= 10)
    .sort((a, b) => b.n - a.n)
    .slice(0, MAX_HOJAS_ALTERNAS)
    .map((x) => x.h);
}

/**
 * @param otraHoja Proponer otras hojas del libro. Solo cuando la hoja elegida no se
 *   deja leer: en un libro con una hoja por mes, otra hoja es OTRO corte, y que
 *   cuadre no la vuelve la lectura correcta.
 */
function alternativas(base: ConfigLectura, entrada: EntradaVariantes, otraHoja: boolean): Alternativa[] {
  const s = base.spec;
  const out: Alternativa[] = [];
  const hoja = entrada.hojas.find((h) => h.nombre === s.hoja) ?? null;

  if (s.columnas.debitos > 0 && s.columnas.creditos > 0) {
    out.push({
      dimension: "orientacion",
      grupo: "orientacion",
      etiqueta: "Débitos y créditos intercambiados",
      aplicar: (c) => conSpec(c, { ...c.spec, columnas: { ...c.spec.columnas, debitos: c.spec.columnas.creditos, creditos: c.spec.columnas.debitos } }),
    });
  }
  const otroSigno = s.signoCredito === "firmado" ? "magnitud" : "firmado";
  out.push({
    dimension: "signo",
    grupo: "signo",
    etiqueta: otroSigno === "magnitud" ? "Crédito en magnitud (todo positivo)" : "Crédito firmado (negativo)",
    aplicar: (c) => conSpec(c, { ...c.spec, signoCredito: otroSigno }),
  });

  if (hoja) {
    // Columnas de montos que cuadran fila a fila (la señal más fuerte del archivo).
    try {
      for (const cand of candidatosColumnasPorCuadre(hoja, s).candidatos) {
        out.push({
          dimension: "columnas",
          grupo: "columnas",
          etiqueta: cand.etiqueta,
          aplicar: (c) => conSpec(c, { ...c.spec, columnas: { ...c.spec.columnas, ...cand.columnas } }),
        });
      }
      for (const cand of candidatosColumnaCodigo(hoja, s)) {
        out.push({ dimension: "codigo", grupo: "codigo", etiqueta: cand.etiqueta, aplicar: (c) => conSpec(c, cand.aplicar(c.spec)) });
      }
      for (const cand of candidatosPrimeraFila(hoja, s)) {
        out.push({ dimension: "filas", grupo: "filas", etiqueta: cand.etiqueta, aplicar: (c) => conSpec(c, cand.aplicar(c.spec)) });
      }
      if (s.reglaDetalle.tipo !== "columna") {
        for (const cand of candidatosMarcadorDetalle(hoja, s)) {
          out.push({ dimension: "detalle", grupo: "detalle", etiqueta: cand.etiqueta, aplicar: (c) => conSpec(c, cand.aplicar(c.spec)) });
        }
      }
    } catch {
      // Un candidato que no se pudo inferir no detiene la prueba: quedan los demás.
    }
  }
  for (const otra of otraHoja ? hojasAlternas(entrada.hojas, s) : []) {
    out.push({
      dimension: "hoja",
      grupo: "hoja",
      etiqueta: `Leer la hoja «${otra.nombre}»`,
      aplicar: (c) => conSpec(c, { ...c.spec, hoja: otra.nombre }),
    });
  }

  if (s.reglaDetalle.tipo !== "prefijo") {
    out.push({
      dimension: "detalle",
      grupo: "detalle",
      etiqueta: "Detalle por jerarquía de códigos",
      aplicar: (c) => conSpec(c, { ...c.spec, reglaDetalle: { tipo: "prefijo", columna: null, valor: null } }),
    });
  }
  if (s.reglaDetalle.tipo !== "movimiento") {
    out.push({
      dimension: "detalle",
      grupo: "detalle",
      etiqueta: "Todas las filas son movimiento (lista plana)",
      aplicar: (c) => conSpec(c, { ...c.spec, reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }),
    });
  }
  const conTerceros = s.columnas.tercero > 0 || (s.columnas.nombreTercero ?? 0) > 0;
  if (conTerceros) {
    for (const modo of ["auto", "tercero_totalizado", "total_mas_detalle"] as const) {
      if (modo === s.subtotalesTercero) continue;
      out.push({
        dimension: "subtotales",
        grupo: "subtotales",
        etiqueta: ETIQUETA_SUBTOTALES[modo],
        aplicar: (c) => conSpec(c, { ...c.spec, subtotalesTercero: modo }),
      });
    }
    out.push({
      dimension: "terceros",
      grupo: "terceros",
      etiqueta: "Leer sin las columnas de tercero",
      aplicar: (c) =>
        conSpec(c, {
          ...c.spec,
          columnas: { ...c.spec.columnas, tercero: 0, nombreTercero: undefined, tipoDocumentoTercero: undefined, dvTercero: undefined },
        }),
    });
  }
  out.push({
    dimension: "soloHojas",
    grupo: "soloHojas",
    etiqueta: base.imputarSoloHojas ? "Sin «Imputar solo hojas»" : "Con «Imputar solo hojas»",
    aplicar: (c) => ({ ...c, imputarSoloHojas: !base.imputarSoloHojas }),
  });
  if (entrada.correcciones.length > 0) {
    out.push({
      dimension: "correcciones",
      grupo: "correcciones",
      etiqueta: "Sin las correcciones guardadas del cliente",
      aplicar: (c) => ({ ...c, conCorrecciones: false, sinCorreccionDe: [] }),
    });
  }
  return out;
}

/** Una alternativa por corrección guardada: cuál de ellas es la que estorba. */
function alternativasPorCorreccion(correcciones: CorreccionCuenta[]): Alternativa[] {
  return correcciones.slice(0, MAX_CORRECCIONES_UNA_A_UNA).map((corr) => ({
    dimension: "correcciones" as const,
    grupo: `correccion:${corr.cuenta}`,
    etiqueta: `Sin la corrección guardada de ${corr.cuenta} (${describirCorreccion(corr)})`,
    aplicar: (c: ConfigLectura) =>
      c.conCorrecciones && !c.sinCorreccionDe.includes(corr.cuenta)
        ? { ...c, sinCorreccionDe: [...c.sinCorreccionDe, corr.cuenta].sort() }
        : null,
  }));
}

/** Fracción de cuentas de detalle con saldo inicial + débitos − créditos = saldo final. */
function fraccionQueCuadra(spec: SpecCarga, filas: FilaBorrador[]): number | null {
  const c = spec.columnas;
  const conSaldo = c.saldoFinal > 0 || (c.saldoFinalDebito > 0 && c.saldoFinalCredito > 0);
  if (c.saldoInicial <= 0 || c.debitos <= 0 || c.creditos <= 0 || !conSaldo) return null;
  let conMontos = 0;
  let cuadran = 0;
  for (const f of filas) {
    if ((f.tipoFila !== "movimiento" && f.tipoFila !== "descuadre") || f.omitida) continue;
    if (f.saldoInicial === 0 && f.debitos === 0 && f.creditos === 0 && f.saldoFinal === 0) continue;
    conMontos++;
    if (controlConcuerda(f.saldoInicial, f.debitos, f.creditos, f.saldoFinal)) cuadran++;
  }
  return conMontos === 0 ? null : Math.round((cuadran / conMontos) * 1000) / 1000;
}

const claveConfig = (c: ConfigLectura) => JSON.stringify([c.spec, c.imputarSoloHojas, c.conCorrecciones, c.sinCorreccionDe]);

/**
 * Orden: primero las que no pierden la mayoría de las cuentas (cuadrar leyendo la
 * mitad del archivo no es leerlo bien) y cuyas filas cumplen la identidad del saldo
 * (columnas equivocadas pueden «cuadrar» con montos que no son los del balance);
 * luego cuadrado; luego las que no dejan cuentas por fuera; luego la menor
 * diferencia total y, a igual diferencia, menos condiciones incumplidas y menos
 * cambios. La diferencia va antes que el número de
 * condiciones: corregir la regla de detalle puede destapar tres condiciones con
 * montos pequeños donde antes había una enorme, y eso es avanzar.
 */
export function compararVariantes(a: ResultadoVariante, b: ResultadoVariante): number {
  const grave = (v: ResultadoVariante) => (v.pierdeMucho ? 1 : 0);
  const dudosa = (v: ResultadoVariante) => (v.cuadranFilas != null && v.cuadranFilas < MIN_FILAS_QUE_CUADRAN ? 1 : 0);
  const cuadra = (v: ResultadoVariante) => (v.veredicto.estado === "cuadrado" ? 0 : 1);
  const pierde = (v: ResultadoVariante) => (v.advertencia != null ? 1 : 0);
  return (
    grave(a) - grave(b) ||
    dudosa(a) - dudosa(b) ||
    cuadra(a) - cuadra(b) ||
    pierde(a) - pierde(b) ||
    a.descuadreTotal - b.descuadreTotal ||
    a.veredicto.motivos.length - b.veredicto.motivos.length ||
    a.cambios.length - b.cambios.length
  );
}

/** ¿`a` es estrictamente mejor que `b`? */
const mejorQue = (a: ResultadoVariante, b: ResultadoVariante) => compararVariantes(a, b) < 0 && a.descuadreTotal <= b.descuadreTotal + 0.5;

export async function probarVariantesLectura(entrada: EntradaVariantes): Promise<ResultadoPruebaVariantes> {
  const ahora = entrada.ahora ?? Date.now;
  const ceder = entrada.ceder ?? (() => new Promise<void>((resolver) => setImmediate(resolver)));
  const inicio = ahora();
  const limiteMs = entrada.limiteMs ?? 20_000;
  const finBusqueda = inicio + limiteMs * (1 - FRACCION_ARREGLOS);
  const finTotal = inicio + limiteMs;
  const maxLecturas = entrada.maxLecturas ?? 120;
  const hayCorrecciones = entrada.correcciones.length > 0;
  const base: ConfigLectura = { spec: entrada.base, imputarSoloHojas: entrada.imputarSoloHojas, conCorrecciones: hayCorrecciones, sinCorreccionDe: [] };

  // La transformación depende solo del spec: se reutiliza entre variantes que
  // cambian únicamente opciones del cliente (solo hojas / correcciones).
  const transformaciones = new Map<string, ResultadoTransform | null>();
  const transformar = (spec: SpecCarga): ResultadoTransform | null => {
    const clave = JSON.stringify(spec);
    if (transformaciones.has(clave)) return transformaciones.get(clave)!;
    let r: ResultadoTransform | null = null;
    try {
      r = transformarTabular(specDesdePerfil(aplanarSpec(spec)), entrada.hojas, entrada.params);
    } catch {
      r = null;
    }
    transformaciones.set(clave, r);
    return r;
  };
  const filasDe = (config: ConfigLectura): FilaBorrador[] | null => {
    const r = transformar(config.spec);
    if (!r) return null;
    // `prepararFilasBorradorLectura` muta la lectura: se le pasa una copia.
    const copia = { filasCrudas: r.filasCrudas.map((f) => ({ ...f })), importReady: r.importReady.map((c) => ({ ...c })) };
    const correcciones = config.conCorrecciones ? entrada.correcciones.filter((c) => !config.sinCorreccionDe.includes(c.cuenta)) : [];
    return prepararFilasBorradorLectura(copia, correcciones, { imputarSoloHojas: config.imputarSoloHojas }).filasBorrador;
  };

  const evaluadas = new Map<string, ResultadoVariante | null>();
  // Códigos que trae cada lectura (agrupadoras incluidas, omitidas no), para
  // saber si una variante deja cuentas por fuera.
  const codigosDe = new Map<ResultadoVariante, Set<string>>();
  let contador = 0;
  let fallidas = 0;
  let agotada = false;
  const evaluar = async (config: ConfigLectura, cambios: CambioVariante[], fin: number): Promise<ResultadoVariante | null> => {
    const clave = claveConfig(config);
    if (evaluadas.has(clave)) return evaluadas.get(clave)!;
    if (evaluadas.size >= maxLecturas || (evaluadas.size > 0 && ahora() > fin)) {
      agotada = true;
      return null;
    }
    if (evaluadas.size > 0) await ceder();
    let variante: ResultadoVariante | null = null;
    try {
      const r = transformar(config.spec);
      const filasBorrador = r ? filasDe(config) : null;
      if (r && filasBorrador) {
        const cuentas = filasBorrador.filter((f) => f.tipoFila === "movimiento" && f.omitida !== true).length;
        if (cuentas > 0) {
          const resumen = resumenCuadreDeFilas(filasBorrador, new Set(), 0);
          variante = {
            id: `v${++contador}`,
            cambios,
            config,
            aplicableEnEditor: cambios.every((c) => c.dimension !== "soloHojas" && c.dimension !== "correcciones"),
            veredicto: evaluarCuadreBorrador(resumen, entrada.umbrales),
            resumen: {
              ecuacionDiff: resumen.ecuacionDiff,
              partidaDobleDiff: resumen.partidaDobleDiff,
              clases: resumen.clases,
              agrupadorasTotal: resumen.agrupadorasTotal,
            },
            aceptable: esTransformacionAceptable(r),
            cuentas,
            terceros: r.filasTercero?.length ?? 0,
            excepciones: r.excepciones.length,
            descuadreTotal: descuadreTotalDe(resumen),
            advertencia: null,
            pierdeMucho: false,
            sinEfecto: false,
            cuadranFilas: fraccionQueCuadra(config.spec, filasBorrador),
          };
          codigosDe.set(variante, new Set(filasBorrador.filter((f) => f.omitida !== true && f.codigo !== "").map((f) => f.codigo)));
        }
      }
    } catch {
      variante = null;
    }
    if (!variante) fallidas++;
    evaluadas.set(clave, variante);
    return variante;
  };

  // Si la estructura actual no lee ninguna cuenta (o falla), la búsqueda sigue:
  // la lectura actual queda como referencia vacía y las alternativas (otra columna
  // de código, otras columnas, otra hoja) pueden encontrar la buena.
  const actual: ResultadoVariante = (await evaluar(base, [], finBusqueda)) ?? {
    id: "v0",
    cambios: [],
    config: base,
    aplicableEnEditor: true,
    veredicto: { estado: "descuadrado", motivos: [] },
    resumen: { ecuacionDiff: 0, partidaDobleDiff: 0, clases: [], agrupadorasTotal: 0 },
    aceptable: false,
    cuentas: 0,
    terceros: 0,
    excepciones: 0,
    descuadreTotal: Number.MAX_SAFE_INTEGER,
    advertencia: "Con la estructura actual no se lee ninguna cuenta.",
    pierdeMucho: false,
    sinEfecto: false,
    cuadranFilas: null,
  };
  if (actual.id === "v0") evaluadas.set(claveConfig(base), actual);
  // Que una cuenta pase de movimiento a agrupadora no es perderla: se cuentan
  // códigos (agrupadoras incluidas), y solo pesa si además lee menos códigos (leer
  // códigos DISTINTOS, p. ej. otra columna de código, no es leer menos).
  const codigosActualSet = codigosDe.get(actual) ?? new Set<string>();
  const marcarPerdidas = (v: ResultadoVariante) => {
    if (v === actual) return;
    const propios = codigosDe.get(v) ?? new Set<string>();
    let perdidos = 0;
    for (const c of codigosActualSet) if (!propios.has(c)) perdidos++;
    v.pierdeMucho = propios.size < codigosActualSet.size * 0.8 && perdidos > codigosActualSet.size * 0.2;
  };
  const conCambio = (m: ResultadoVariante, alt: Alternativa): CambioVariante[] => [...m.cambios, { dimension: alt.dimension, etiqueta: alt.etiqueta }];
  const gruposDe = new Map<ResultadoVariante, Set<string>>([[actual, new Set()]]);
  const registrar = (v: ResultadoVariante | null, padre: ResultadoVariante, alt: Alternativa) => {
    if (!v) return null;
    if (!gruposDe.has(v)) gruposDe.set(v, new Set([...(gruposDe.get(padre) ?? []), alt.grupo]));
    marcarPerdidas(v);
    return v;
  };

  // 1) Una opción a la vez.
  const hojaIlegible = actual.cuentas < MIN_CUENTAS_HOJA_LEGIBLE || (actual.cuadranFilas != null && actual.cuadranFilas < MIN_FILAS_QUE_CUADRAN);
  let alts = alternativas(base, entrada, hojaIlegible);
  for (const alt of alts) {
    const config = alt.aplicar(base);
    if (config) registrar(await evaluar(config, conCambio(actual, alt), finBusqueda), actual, alt);
  }
  // Si quitar TODAS las correcciones guardadas ayuda, se prueba una por una para
  // decir cuál es la que estorba (las demás pueden seguir sirviendo).
  const sinTodas = [...evaluadas.values()].find((v) => v && v.config.conCorrecciones === false && v.cambios.length === 1);
  if (sinTodas && mejorQue(sinTodas, actual) && entrada.correcciones.length > 1) {
    const unoAUno = alternativasPorCorreccion(entrada.correcciones);
    for (const alt of unoAUno) {
      const config = alt.aplicar(base);
      if (config) registrar(await evaluar(config, conCambio(actual, alt), finBusqueda), actual, alt);
    }
    alts = [...alts, ...unoAUno];
  }

  // 2) Búsqueda por rondas (haz): las mejores lecturas suman una opción más de un
  //    grupo que aún no usan. Se prueban también combinaciones de opciones que solas
  //    no mejoran: dos fallas juntas (p. ej. la regla de detalle y una corrección
  //    guardada que fuerza una agrupadora) se tapan entre sí.
  const vivas = () => [...evaluadas.values()].filter((v): v is ResultadoVariante => v != null);
  let haz = vivas().sort(compararVariantes).slice(0, ANCHO_HAZ);
  for (let ronda = 0; ronda < MAX_RONDAS && !agotada; ronda++) {
    if (haz[0]?.veredicto.estado === "cuadrado" && !haz[0].pierdeMucho) break;
    // La búsqueda sigue mientras el haz cambie (no solo su cabeza): una segunda o
    // tercera lectura que mejoró puede ser la que llegue a cuadrar en la ronda siguiente.
    const hazAntes = haz.map((v) => v.id).join();
    // Primero las alternativas que mejoraron solas: si el tiempo se acaba, lo más
    // prometedor ya se probó.
    const sola = new Map(vivas().filter((v) => v.cambios.length === 1).map((v) => [v.cambios[0].etiqueta, v.descuadreTotal]));
    const orden = [...alts].sort((a, b) => (sola.get(a.etiqueta) ?? Infinity) - (sola.get(b.etiqueta) ?? Infinity));
    for (const m of haz) {
      const usados = gruposDe.get(m) ?? new Set<string>();
      for (const alt of orden) {
        if (usados.has(alt.grupo)) continue;
        const config = alt.aplicar(m.config);
        if (!config) continue;
        registrar(await evaluar(config, conCambio(m, alt), finBusqueda), m, alt);
        if (agotada) break;
      }
      if (agotada) break;
    }
    haz = vivas().sort(compararVariantes).slice(0, ANCHO_HAZ);
    if (haz.map((v) => v.id).join() === hazAntes) break;
  }

  // Una variante que deja por fuera cuentas de la lectura actual no es
  // necesariamente mejor (omitir cuentas también «cuadra»): se avisa y baja en el
  // orden dentro de su grupo. Que una cuenta pase de movimiento a agrupadora no es
  // perderla (es lo que hace la regla de detalle correcta); cargar MÁS cuentas
  // tampoco se marca: si eso duplica saldos, las cuatro condiciones lo delatan.
  const todas = vivas();
  const codigosActual = codigosDe.get(actual) ?? new Set<string>();
  for (const v of todas) {
    if (v !== actual) {
      const propios = codigosDe.get(v) ?? new Set<string>();
      const perdidos = [...codigosActual].filter((c) => !propios.has(c));
      if (perdidos.length > 0) {
        const ejemplos = perdidos.slice(0, 3).join(", ") + (perdidos.length > 3 ? "…" : "");
        v.advertencia = `Deja por fuera ${perdidos.length} cuenta(s) que la lectura actual sí trae (${ejemplos}).`;
      }
    }
    v.sinEfecto =
      v !== actual &&
      v.cuentas === actual.cuentas &&
      v.terceros === actual.terceros &&
      v.veredicto.estado === actual.veredicto.estado &&
      Math.abs(v.descuadreTotal - actual.descuadreTotal) < 0.01;
  }
  todas.sort(compararVariantes);

  // 3) Arreglos por cuenta sobre la mejor lectura (y sobre la actual si la mejor
  //    es otra y no alcanza), y diagnóstico de lo que quede.
  const mejor = todas[0];
  let arreglos: ArreglosSobreVariante | null = null;
  let diagnostico: DiagnosticoArchivo | null = null;
  if (mejor.veredicto.estado !== "cuadrado" || mejor.pierdeMucho) {
    const bases = mejor === actual || mejor.pierdeMucho ? [actual] : [mejor, actual];
    for (const sobre of bases) {
      const restante = finTotal - ahora();
      if (restante <= 0) break;
      const filas = filasDe(sobre.config);
      if (!filas) continue;
      try {
        const r = await buscarArreglosCuenta(filas, entrada.umbrales, { limiteMs: restante, ahora, ceder });
        const candidato: ArreglosSobreVariante = { ...r, sobre };
        // Solo vale si deja algo mejor que la mejor variante sin arreglos (o que
        // los arreglos ya encontrados): arreglar la lectura actual no debe tapar
        // una variante que ya estaba más cerca.
        const vale = (x: ArreglosSobreVariante | null) =>
          x
            ? (x.despues.veredicto.estado === "cuadrado" ? 0 : 1e18) + x.despues.descuadreTotal
            : (mejor.veredicto.estado === "cuadrado" ? 0 : 1e18) + mejor.descuadreTotal;
        if (r.pasos.length > 0 && vale(candidato) < vale(arreglos)) arreglos = candidato;
        if (arreglos?.despues.veredicto.estado === "cuadrado") break;
      } catch {
        // Los arreglos son una ayuda: si fallan, queda el resultado de las variantes.
      }
    }
    // Diagnóstico sobre lo mejor que se logró (con los arreglos aplicados, si los hay).
    try {
      const sobre = arreglos?.sobre ?? mejor;
      const filasBase = filasDe(sobre.config);
      if (filasBase) {
        const filas = arreglos ? aplicarArreglos(filasBase, arreglos.pasos) : filasBase;
        const final = arreglos?.despues.veredicto.estado;
        if (final !== "cuadrado") {
          const { vista, resumen } = analizarFilas(filas);
          diagnostico = diagnosticarArchivo(filas, resumen, entrada.umbrales, vista.validacion);
        }
      }
    } catch {
      diagnostico = null;
    }
  }

  return {
    variantes: todas,
    actual,
    lecturas: [...transformaciones.values()].filter(Boolean).length,
    evaluadas: evaluadas.size,
    fallidas,
    agotada,
    arreglos,
    diagnostico,
  };
}
