// «Probar variantes» del mapeo de un módulo: otras lecturas del mismo archivo — puro, sin BD ni IA.
//
// Cuando la prueba del mapeo no queda lista, quien levanta el patrón cambia una cosa, vuelve a probar y
// así hasta dar con la lectura. Aquí lo hace el sistema: otra hoja, otra fila de títulos, otra columna
// del valor, los campos que el semáforo señala, los rangos de vencimiento, los totales, el NIT y el tipo
// de formato. Cada lectura es la de `probarMapeo`, la misma de la carga, y la juzga el mismo semáforo.
//
// Que una lectura cuadre no basta: también cuadra la que deja de leer lo que no cuadraba. Por eso se
// descarta la que pierde filas, la que deja de hacer una comparación que hoy sí se hace, la que no tiene
// nada que la respalde y la que toma como importe una columna que dice ser otra cosa. Si varias quedan
// bien, se muestran todas: cuál corresponde lo sabe quien conoce el archivo.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { conModoTercero, modoTerceroDe } from "../cartera/modo-tercero";
import { esTipoFormatoDeclarable, nivelDeTipoFormato, tipoFormatoSugerido, TIPOS_FORMATO_DECLARABLES } from "../cartera/tipo-formato";
import type { DescriptorModulo } from "../descriptores";
import { columnasConNit } from "../extraccion/columna-nit";
import { ContenidoHoja } from "../extraccion/contenido-columnas";
import { esDelMapeo, type ComprobacionMapeo, type DiagnosticoMapeo } from "../extraccion/diagnostico-mapeo";
import type { SpecModulo } from "../extraccion/esquema";
import { columnasDeImporte } from "../extraccion/importes-por-cuentas";
import { columnaEnNiif } from "../extraccion/revision-campos";
import { seleccionarHojaModulo } from "../extraccion/seleccion-hoja";
import { completarRangos, norm, puntajeRol } from "../extraccion/sugerir";
import { tieneValorFormula } from "../extraccion/valor-formula";
import type { RespuestasCarga } from "../mapeo-de-carga";
import { normalizarSpecModulo } from "../perfil-modulo";
import { conRespuestasRecomendadas, propuestaCompleta } from "./propuesta-completa";
import { controlDeLaPrueba, type FilaProbada } from "./propuestas-prueba";
import { probarMapeoConLectura } from "./prueba-mapeo";

/** Una lectura del archivo y lo que el semáforo dice de ella. */
export type LecturaProbada = {
  spec: SpecModulo;
  /** El mapeo con las respuestas de la carga ya puestas: el que se leyó. */
  leido: SpecModulo;
  hoja: GridHoja | null;
  filas: FilaProbada[];
  /** Lo que el archivo dice que suma y en qué fila, si lo dice. */
  totalArchivo: { fila: number; importe: number } | null;
  diagnostico: DiagnosticoMapeo;
};

export type EntradaVariantesMapeo = {
  descriptor: DescriptorModulo;
  hojas: readonly GridHoja[];
  /** El mapeo del editor: contra él se juzgan las demás lecturas. */
  spec: SpecModulo;
  carga: { respuestas: RespuestasCarga; conPatron: boolean };
  /** Las mismas opciones con que se hizo la prueba (`OpcionesPruebaMapeo`). */
  proponer?: boolean;
  archivoCompleto?: boolean;
  nombreArchivo?: string | null;
  limiteMs?: number;
  maxLecturas?: number;
  ahora?: () => number;
  /** Entre lecturas: deja que el servidor atienda a los demás. */
  ceder?: () => Promise<void>;
};

export type ResultadoVariantesMapeo = {
  actual: LecturaProbada;
  /** De mejor a peor; vacío si ninguna mejora la actual. */
  variantes: LecturaProbada[];
  /** Si el mapeo del editor no lee ninguna fila: la lectura a la que menos le falta, para explicar sobre ella. */
  cercana: LecturaProbada | null;
  lecturas: number;
  /** Lecturas que cuadraban mejor y se descartaron por falsas. */
  descartadas: number;
  /** Se acabó el tiempo o el cupo antes de probarlo todo. */
  agotada: boolean;
};

const LIMITE_MS = 20_000;
const MAX_LECTURAS = 80;
const RONDAS = 3;
/** Las lecturas sobre las que se prueba un segundo cambio. */
const HAZ = 3;
const MAX_VARIANTES = 4;
const MAX_COLUMNAS_VALOR = 8;
const MAX_HOJAS = 5;
const MAX_COLUMNAS_NIT = 2;
/** Filas que puede perder una lectura frente a la actual. */
const CONSERVA_FILAS = 0.9;
/** Filas de detalle que debe leer, al menos, cuando la lectura actual no lee ninguna. */
const LEE_DEL_DETALLE = 0.5;
/** Un total que casi se anula contra sus propias filas es el de una partida doble, no el de un módulo. */
const SUMA_QUE_SE_ANULA = 0.01;

/** Las comparaciones contra lo que el archivo imprime: son las que respaldan una lectura. */
const CONTROLES = new Set([
  "total_archivo", "subtotales", "documentos_cliente", "edades", "terceros_cuenta", "neto_activos", "cantidad_unitario", "con_iva",
]);

/** Títulos de columnas de cifras que no son el saldo ni el valor del módulo, aunque su suma coincida con su total. */
const TITULO_DE_OTRO_IMPORTE =
  /\b(?:debitos?|creditos?|debe|haber|vencid[oa]s?|sin vencer|por vencer|impuestos?|iva|inc|descuentos?|dcto|retenci\w*|rete\w*|gravad[oa]s?|excluid\w*|exent\w*|promedio|precios?|unitario|unit|anticipos?|dias?|tasa|tarifa|porcentaje|pct|t?cantidad|existencias?|cupo|inicial|anterior|deprec\w*|deterioro|provision|abonos?|pagos?|aplicado|codigo|cod|numero|nro|consecutivo|cuenta|nit|cedula|identificacion|telefono|vendedor|documento|factura)\b|%/;
/** Filas bajo los títulos donde la columna puede seguir nombrándose («desde enero 1» / «Depreciación mensual»). */
const FILAS_DE_SUBTITULO = 3;

const CAMPO_DEL_VALOR_EN_INGRESOS = /\b(?:costos?|utilidad|margen)\b/;

const redondear = (v: number): number => Math.round(v * 100) / 100;
const esReparo = (c: ComprobacionMapeo): boolean => c.nivel === "corregir" || c.nivel === "confirmar";

/** Cuánto le falta a una lectura: lo que hay que corregir pesa más que lo que hay que confirmar. */
function peso(d: DiagnosticoMapeo): number {
  return d.comprobaciones.filter(esDelMapeo).reduce((s, c) => s + (c.nivel === "corregir" ? 10 : c.nivel === "confirmar" ? 1 : 0), 0);
}

type Cambio = {
  /** `hoja` y `titulos` vuelven a proponer todo el mapeo: solo van de primeros. */
  tipo: "campos" | "hoja" | "titulos";
  spec: SpecModulo;
};

const conColumnas = (spec: SpecModulo, columnas: Record<string, number>): SpecModulo => ({ ...spec, columnas: { ...spec.columnas, ...columnas } });

/** Cuántos campos del mapeo están bajo un título que los nombra. */
function camposNombrados(descriptor: DescriptorModulo, hoja: GridHoja, spec: SpecModulo): number {
  const titulos = hoja.filas[spec.filaEncabezado - 1] ?? [];
  return descriptor.columnas.filter((rol) => {
    const c = spec.columnas[rol.nombre] ?? 0;
    return c >= 1 && puntajeRol(norm(titulos[c - 1]), rol) >= 500;
  }).length;
}

/** El título de la columna con lo que siga debajo, hasta su primera cifra. */
function tituloCompleto(contenido: ContenidoHoja, columna: number): string {
  const debajo: string[] = [];
  for (const fila of contenido.hoja.filas.slice(contenido.filaEncabezado, contenido.filaEncabezado + FILAS_DE_SUBTITULO)) {
    const v = fila?.[columna - 1];
    if (typeof v === "number") break;
    if (typeof v === "string") debajo.push(v);
  }
  return norm([contenido.titulo(columna), ...debajo].join(" "));
}

function* cambiosDeHoja(descriptor: DescriptorModulo, hojas: readonly GridHoja[], l: LecturaProbada): Generator<Cambio> {
  const auxiliares = seleccionarHojaModulo(descriptor, hojas).puntajes.filter((p) => p.clase === "auxiliar" && !p.oculta && p.nombre !== l.hoja?.nombre);
  for (const p of auxiliares.sort((a, b) => b.puntaje - a.puntaje).slice(0, MAX_HOJAS)) {
    const hoja = hojas.find((h) => h.nombre === p.nombre);
    if (hoja) yield { tipo: "hoja", spec: propuestaCompleta(descriptor, hoja) };
  }
}

/** Los cambios de UN paso que se pueden probar sobre una lectura. */
function* cambiosSobre(descriptor: DescriptorModulo, hojas: readonly GridHoja[], l: LecturaProbada, primera: boolean): Generator<Cambio> {
  const { spec, hoja, diagnostico } = l;
  if (!hoja) {
    if (primera) yield* cambiosDeHoja(descriptor, hojas, l);
    return;
  }
  const contenido = new ContenidoHoja(hoja, spec.filaEncabezado);
  const campos = (nuevo: SpecModulo): Cambio => ({ tipo: "campos", spec: nuevo });
  const enControl = new Map(diagnostico.comprobaciones.map((c) => [c.id, c.nivel]));

  // Lo que el semáforo ya señala: todo junto y cada campo por aparte.
  const senalados = diagnostico.comprobaciones.filter((c) => esReparo(c) && c.campo && c.columna && c.id !== "norma_costo");
  if (senalados.length > 1) yield campos(conColumnas(spec, Object.fromEntries(senalados.map((c) => [c.campo!, c.columna!]))));
  for (const c of senalados) yield campos(conColumnas(spec, { [c.campo!]: c.columna! }));

  // El mismo activo en NIIF: el costo, la depreciación y el neto se cambian juntos o no cuadran.
  if (enControl.has("norma_costo")) {
    const enNiif = Object.entries(spec.columnas).flatMap(([rol, c]) => {
      const niif = c >= 1 ? columnaEnNiif(contenido, c) : 0;
      return niif >= 1 ? [[rol, niif] as const] : [];
    });
    yield campos(conColumnas(spec, Object.fromEntries(enNiif)));
  }

  // Los rangos de vencimiento que completan el saldo.
  const conRangos: SpecModulo = { ...spec };
  if (completarRangos(descriptor, contenido, conRangos)) {
    const tipo = tipoFormatoSugerido({ ...conRangos, tipoFormato: undefined, nivel: undefined });
    yield campos(esTipoFormatoDeclarable(tipo) ? { ...conRangos, tipoFormato: tipo, nivel: nivelDeTipoFormato(tipo) } : conRangos);
  }

  if (descriptor.crucePorTercero.detalleTercero) {
    // Sin NIT no hay lectura, y sin ella el editor no pudo proponer cómo viene ni el tipo de formato.
    if ((spec.columnas.nit ?? 0) < 1) {
      const usadas = new Set(Object.values(spec.columnas).filter((c) => c >= 1));
      for (const c of columnasConNit(contenido, usadas).slice(0, MAX_COLUMNAS_NIT)) yield campos(conRespuestasRecomendadas(descriptor, hoja, conColumnas(spec, { nit: c })));
    }
    yield campos(conModoTercero(spec, modoTerceroDe(spec) === "cabecera" ? "columna" : "cabecera"));
    for (const tipo of TIPOS_FORMATO_DECLARABLES) {
      if (tipo !== spec.tipoFormato) yield campos({ ...spec, tipoFormato: tipo, nivel: nivelDeTipoFormato(tipo) });
    }
  }

  for (const modo of ["auto", "rotulo", "nunca"] as const) {
    if (modo !== (spec.subtotales ?? "auto")) {
      yield campos({ ...spec, subtotales: modo === "auto" ? undefined : modo, subtotalesColumna: undefined, subtotalesTexto: undefined, subtotalesImporteColumna: undefined });
    }
  }

  // Otra columna del valor, solo si ningún total del archivo respalda la de hoy.
  if (!tieneValorFormula(spec) && enControl.get("total_archivo") !== "bien" && enControl.get("con_iva") !== "bien") {
    const usadas = new Set([...Object.values(spec.columnas), ...(spec.familias?.edades ?? []).map((r) => r.columna)]);
    const candidatas = columnasDeImporte(contenido).filter((c) => {
      const titulo = tituloCompleto(contenido, c);
      return !usadas.has(c) && titulo !== "" && !TITULO_DE_OTRO_IMPORTE.test(titulo) && !(descriptor.codigo === "ING" && CAMPO_DEL_VALOR_EN_INGRESOS.test(titulo));
    });
    for (const c of candidatas.slice(0, MAX_COLUMNAS_VALOR)) yield campos(conColumnas(spec, { [descriptor.valor]: c }));
  }

  if (!primera) return;
  yield { tipo: "titulos", spec: propuestaCompleta(descriptor, hoja, { filaEncabezado: spec.filaEncabezado }) };
  const nombrados = camposNombrados(descriptor, hoja, spec);
  for (const fila of [spec.filaEncabezado + 1, spec.filaEncabezado - 1, spec.filaEncabezado + 2]) {
    if (fila < 1 || fila >= hoja.filas.length) continue;
    const otra = propuestaCompleta(descriptor, hoja, { filaEncabezado: fila });
    if (camposNombrados(descriptor, hoja, otra) >= Math.max(2, nombrados)) yield { tipo: "titulos", spec: otra };
  }
  yield* cambiosDeHoja(descriptor, hojas, l);
}

/**
 * ¿La lectura cuadra porque lee mejor, o porque dejó de leer? `null` si es de fiar. Se exporta para la
 * medición (`npm run modulos:probar`) y las pruebas.
 */
export function motivoDeDescarte(descriptor: DescriptorModulo, actual: LecturaProbada, v: LecturaProbada): string | null {
  const a = actual.diagnostico;
  const b = v.diagnostico;
  if (!v.hoja || b.filas < 2) return "lee una sola fila o ninguna";
  const bruto = v.filas.reduce((s, f) => s + (f.imputable ? Math.abs(f.valor) : 0), 0);
  if (Math.abs(b.total) < Math.max(1, bruto * SUMA_QUE_SE_ANULA)) return "suma cero";
  const eranRepetidas = b.total !== 0 && Math.abs(a.total - 2 * b.total) <= Math.abs(b.total) * 0.001;
  if (b.filas < a.filas * CONSERVA_FILAS && !eranRepetidas) return "pierde filas";
  if (a.filas === 0) {
    const detalle = [v, actual].map((l) => (l.hoja ? new ContenidoHoja(l.hoja, l.spec.filaEncabezado).detalle.length : 0));
    if (b.filas < Math.max(...detalle) * LEE_DEL_DETALLE) return "deja sin leer más de la mitad del archivo";
  }
  const controles = new Map(b.comprobaciones.map((c) => [c.id, c.nivel]));
  if (v.hoja.nombre === actual.hoja?.nombre) {
    for (const c of a.comprobaciones) {
      if (!CONTROLES.has(c.id)) continue;
      if (!controles.has(c.id)) return `deja de comparar «${c.titulo}»`;
      if (c.nivel === "bien" && controles.get(c.id) !== "bien") return `deja de coincidir «${c.titulo}»`;
    }
    // Sumar los encabezados de cliente o los subtotales que hoy quedan por fuera cuenta la plata dos veces.
    // Con otra columna del valor no aplica: los subtotales se reconocen por sus importes y son otros.
    const columnaValor = (s: SpecModulo) => s.columnas[descriptor.valor] ?? 0;
    const mismoValor = columnaValor(v.spec) === columnaValor(actual.spec);
    if (mismoValor && v.spec.filaEncabezado === actual.spec.filaEncabezado && controles.get("total_archivo") !== "bien") {
      const porFuera = new Set(actual.filas.filter((f) => f.tipoFila !== "movimiento").map((f) => f.filaNum));
      if (v.filas.some((f) => f.imputable && f.valor !== 0 && porFuera.has(f.filaNum))) return "suma encabezados o subtotales";
    }
    if (a.comprobaciones.some((c) => c.id === "norma_costo") && !controles.has("norma_costo") && mismoValor) return "deja de ver las dos normas";
  }
  if (![...controles].some(([id, nivel]) => nivel === "bien" && CONTROLES.has(id))) return "nada la respalda";
  return null;
}

export async function probarVariantesMapeo(entrada: EntradaVariantesMapeo): Promise<ResultadoVariantesMapeo> {
  const { descriptor, hojas } = entrada;
  const ahora = entrada.ahora ?? Date.now;
  const ceder = entrada.ceder ?? (() => new Promise<void>((resolver) => setImmediate(resolver)));
  const fin = ahora() + (entrada.limiteMs ?? LIMITE_MS);
  const maxLecturas = entrada.maxLecturas ?? MAX_LECTURAS;

  const leer = (spec: SpecModulo, mismaHoja: boolean): LecturaProbada => {
    const r = probarMapeoConLectura(descriptor, hojas, spec, {
      carga: entrada.carga,
      // La celda que el administrador indicó es de la hoja que está mirando.
      proponer: entrada.proponer || !mismaHoja,
      archivoCompleto: entrada.archivoCompleto,
      nombreArchivo: entrada.nombreArchivo,
    });
    const { granTotal } = controlDeLaPrueba(descriptor, r.filas);
    return {
      spec,
      leido: r.leido,
      hoja: r.hoja,
      filas: r.filas,
      totalArchivo: granTotal ? { fila: granTotal.filaNum, importe: granTotal.subtotalArchivo } : null,
      diagnostico: r.prueba.diagnostico,
    };
  };

  const actual = leer(entrada.spec, true);
  const clave = (spec: SpecModulo) => JSON.stringify(normalizarSpecModulo(descriptor, spec));
  const vistas = new Set([clave(entrada.spec)]);
  let lecturas = 1;
  let descartadas = 0;
  let agotada = false;
  const pesoActual = peso(actual.diagnostico);
  let cercana: { lectura: LecturaProbada; peso: number } | null = null;
  const mejoran: { lectura: LecturaProbada; peso: number; pasos: number }[] = [];

  let haz: LecturaProbada[] = [actual];
  for (let ronda = 1; ronda <= RONDAS && !agotada; ronda++) {
    const deLaRonda: { lectura: LecturaProbada; peso: number }[] = [];
    buscar: for (const base of haz) {
      for (const cambio of cambiosSobre(descriptor, hojas, base, ronda === 1)) {
        const k = clave(cambio.spec);
        if (vistas.has(k)) continue;
        vistas.add(k);
        if (lecturas >= maxLecturas || ahora() >= fin) {
          agotada = true;
          break buscar;
        }
        await ceder();
        lecturas++;
        const lectura = leer(cambio.spec, cambio.tipo !== "hoja");
        const p = peso(lectura.diagnostico);
        if (actual.diagnostico.filas === 0 && lectura.diagnostico.filas >= 2 && (!cercana || p < cercana.peso)) cercana = { lectura, peso: p };
        if (p >= pesoActual) continue;
        if (motivoDeDescarte(descriptor, actual, lectura)) {
          descartadas++;
          continue;
        }
        deLaRonda.push({ lectura, peso: p });
      }
    }
    mejoran.push(...deLaRonda.map((x) => ({ ...x, pasos: ronda })));
    if (mejoran.some((x) => x.peso === 0)) break;
    haz = deLaRonda.sort((a, b) => a.peso - b.peso).slice(0, HAZ).map((x) => x.lectura);
    if (haz.length === 0) break;
  }

  // Dos mapeos que leen lo mismo son una sola variante: queda la que menos deja pendiente.
  const porResultado = new Map<string, (typeof mejoran)[number]>();
  for (const x of mejoran) {
    const d = x.lectura.diagnostico;
    if (d.veredicto === "falta") continue;
    const resultado = `${x.lectura.hoja?.nombre}|${d.filas}|${redondear(d.total)}`;
    const previa = porResultado.get(resultado);
    if (!previa || x.peso < previa.peso) porResultado.set(resultado, x);
  }
  const ordenadas = [...porResultado.values()].sort((a, b) => a.peso - b.peso || a.pasos - b.pasos);
  // Sin reparos del mapeo se muestran todas: cuál corresponde no lo dice el archivo.
  const listas = ordenadas.filter((x) => x.peso === 0);
  return {
    actual,
    variantes: (listas.length > 0 ? listas.slice(0, MAX_VARIANTES) : ordenadas.slice(0, 1)).map((x) => x.lectura),
    cercana: cercana?.lectura ?? null,
    lecturas,
    descartadas,
    agotada,
  };
}
