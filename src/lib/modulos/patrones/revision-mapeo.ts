// Revisión de un mapeo contra la MUESTRA de un patrón de archivo — puro, sin BD.
//
// Es la única comprobación de que un mapeo sirve, y la comparten los dos caminos:
//  - GUARDAR la versión (`prepararVersion`), que lanza con el primer impedimento;
//  - PROBAR el mapeo desde el editor, que muestra los impedimentos JUNTO con las filas leídas.
// Que sea la misma función es lo que garantiza que lo que el administrador ve en la prueba es
// exactamente lo que se va a guardar: nunca dos lecturas distintas del mismo archivo.
//
// Nunca lanza. Devuelve `impedimentos` en el ORDEN en que se descubren, y la `lectura` solo
// cuando tiene significado: con un spec que no valida (o sin la hoja) transformar no diría nada.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { hojaPorNombre } from "../extraccion/hoja-por-nombre";
import { transformarModulo, type ResultadoTransformModulo } from "../extraccion/transformar";
import { normalizarSpecModulo, normalizarSpecModuloArchivo, validarSpecModulo } from "../perfil-modulo";
import { impedimentoValorSinConfirmar } from "../extraccion/valor-sin-impuestos";
import { impedimentoArchivo } from "../extraccion/archivo-apto";
import { validarLecturaInventario } from "../asistencia/validar";
import { encabezadoParaGuardar, normalizarRotulo } from "./rotulos";
import { mapeoDeCarga, type RespuestasCarga } from "../mapeo-de-carga";
import { agrupadorDeDescriptor, faltaAgrupador } from "../etiqueta-agrupador";

/** Mínimo de rótulos con texto para que el encabezado sirva de huella del formato. */
const MINIMO_ROTULOS = 2;

export const MENSAJE_TIPO_FORMATO =
  "Elige el tipo de formato del archivo: por documento, por edades o por documento y edades.";
export const MENSAJE_SIN_FILAS =
  "Con este mapeo la muestra no produce ninguna fila. Revisa las filas y las columnas.";
export const MENSAJE_ENCABEZADO_POBRE =
  "La fila de encabezado de la muestra no tiene rótulos suficientes para reconocer el archivo.";

/**
 * Cuántas filas de datos lee una PRUEBA del mapeo sin pedirlo. La prueba compara el total con el del
 * archivo, así que necesita leerlo entero: con este tope entran enteros casi todos (un auxiliar de
 * 11.000 filas tarda menos de un segundo). `transformarModulo` es sincrónico —mientras corre, el
 * servidor no atiende nada—, y una nómina de 125.000 filas no se lee en cada clic: de ahí en
 * adelante se pide con «Leer el archivo completo». El guardado no lleva tope: lee la muestra entera.
 */
export const FILAS_MAXIMAS_PRUEBA = 30_000;

export type RecorteMuestra = {
  /** Filas de datos que se leyeron. */
  filasLeidas: number;
  /** Filas que tiene el archivo. */
  filasArchivo: number;
};

export type RevisionMapeoMuestra = {
  /** El spec normalizado: lo que se guardaría en la versión. */
  spec: SpecModulo;
  /** La hoja del spec dentro de la muestra; `null` si no existe. */
  hoja: GridHoja | null;
  /** Los rótulos con que se reconocerán los archivos; `null` sin hoja. */
  encabezado: string[] | null;
  /** La lectura de la muestra, o `null` cuando el spec no da para leerla. */
  lectura: ResultadoTransformModulo | null;
  /** Lo que impide guardar la versión, en orden de descubrimiento. Vacío = se puede guardar. */
  impedimentos: string[];
  /** Solo con `maxFilasDatos`: qué parte del archivo se leyó, cuando no se leyó entero. */
  recorte: RecorteMuestra | null;
  /**
   * Solo en las PRUEBAS (`opciones.carga`): la lectura se hizo con el mapeo que armaría la carga
   * con esas respuestas (`mapeoDeCarga`), no con el mapeo solo.
   */
  carga: {
    /** El mapeo con que se leyó: el de la versión más las respuestas de la carga. */
    spec: SpecModulo;
    /** Las respuestas que se aplicaron, en palabras del modal. */
    aplicadas: string[];
    /** Lo que la carga pediría o no aceptaría con esas respuestas. */
    pendientes: string[];
  } | null;
};

/** La misma hoja hasta la fila `hasta`, conservando negrita y numeración física. */
function recortarHoja(hoja: GridHoja, hasta: number): GridHoja {
  return {
    ...hoja,
    filas: hoja.filas.slice(0, hasta),
    ...(hoja.negrita ? { negrita: hoja.negrita.slice(0, hasta) } : {}),
    ...(hoja.filasFisicas ? { filasFisicas: hoja.filasFisicas.slice(0, hasta) } : {}),
  };
}

export function revisarMapeoMuestra(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  specEntrada: SpecModulo,
  opciones: {
    exigirTipoFormato: boolean;
    /**
     * El agrupador: su columna o «Un único clasificador para todo el archivo» (Cartera y CxP, que
     * lo tienen opcional en el descriptor). Por defecto, igual que `exigirTipoFormato`: se exige al
     * armar o probar un mapeo, no al subir la muestra de una versión ya guardada.
     */
    exigirAgrupador?: boolean;
    /** Tope de filas de DATOS a leer (solo la prueba lo usa; el guardado lee todo). */
    maxFilasDatos?: number;
    /**
     * Solo las PRUEBAS: leer con las respuestas de la carga, por la misma puerta que la carga
     * (`mapeoDeCarga`). Sin esto la prueba mostraría el mapeo solo, y el borrador sale del mapeo
     * MÁS las respuestas. `conPatron`: la prueba del editor de patrones (las respuestas llegan
     * aparte); sin patrón, el mapeo del modal ya trae la TRM, la fecha de corte y la celda del total.
     */
    carga?: { respuestas: RespuestasCarga; conPatron: boolean };
    /**
     * La lectura de este mismo archivo con este mismo mapeo, cuando las respuestas que cambiaron no la
     * alteran (el mes de corte, si todas las filas ya caen en él): se conserva en vez de repetirla.
     */
    lectura?: ResultadoTransformModulo;
  },
): RevisionMapeoMuestra {
  const spec = normalizarSpecModulo(descriptor, specEntrada);
  const vacia: RevisionMapeoMuestra = { spec, hoja: null, encabezado: null, lectura: null, impedimentos: [], recorte: null, carga: null };

  // Cartera y CxP: el tipo de formato decide qué controles se validan en cada cargue.
  if (opciones.exigirTipoFormato && descriptor.crucePorTercero.detalleTercero && !spec.tipoFormato) {
    return { ...vacia, impedimentos: [MENSAJE_TIPO_FORMATO] };
  }
  // Se está armando un mapeo: no se sube otra muestra ni se reactiva una versión que ya funcionaba.
  const armando = opciones.exigirAgrupador ?? opciones.exigirTipoFormato;
  const sinAgrupador = armando ? faltaAgrupador(agrupadorDeDescriptor(descriptor), spec) : null;
  if (sinAgrupador) return { ...vacia, impedimentos: [sinAgrupador] };
  const error = validarSpecModulo(descriptor, spec);
  if (error) return { ...vacia, impedimentos: [error] };

  const completa = hojaPorNombre(hojas, spec.hoja);
  if (!completa) return { ...vacia, impedimentos: [`La muestra no tiene la hoja «${spec.hoja}».`] };

  // Un balance no es la muestra de un módulo, y el asiento contable de la nómina pide confirmarlo.
  const noSirve = armando ? impedimentoArchivo(descriptor, hojas, completa, spec) : null;

  // Con tope, se lee solo el principio del archivo (ver `FILAS_MAXIMAS_PRUEBA`). El encabezado
  // queda intacto: el corte empieza después de la primera fila de datos.
  const hasta = opciones.maxFilasDatos != null
    ? spec.primeraFilaDatos - 1 + opciones.maxFilasDatos
    : completa.filas.length;
  const recortada = hasta < completa.filas.length;
  const hoja = recortada ? recortarHoja(completa, hasta) : completa;
  const recorte: RecorteMuestra | null = recortada
    ? {
      filasLeidas: opciones.maxFilasDatos ?? 0,
      filasArchivo: completa.filasFisicas?.at(-1) ?? completa.filas.length,
    }
    : null;

  // De aquí en adelante la lectura SÍ significa algo: los impedimentos que falten se devuelven
  // junto con ella, que es justo donde el administrador necesita ver por qué.
  const encabezado = encabezadoParaGuardar(hoja.filas[spec.filaEncabezado - 1] ?? []);
  // La celda del total se busca en la hoja ENTERA (puede quedar debajo del recorte); la lectura,
  // sobre la parte recortada.
  const carga = opciones.carga
    ? (() => {
      const base = opciones.carga.conPatron ? spec : normalizarSpecModuloArchivo(descriptor, specEntrada);
      const mapeo = mapeoDeCarga(descriptor, base, completa, opciones.carga.respuestas, {
        conPatron: opciones.carga.conPatron,
        faltantes: "seguir",
      });
      // Con «seguir» nunca falla; el tipo lo admite por la carga, que sí corta.
      return mapeo.ok
        ? { spec: mapeo.spec, aplicadas: mapeo.aplicadas, pendientes: mapeo.pendientes }
        : { spec: normalizarSpecModuloArchivo(descriptor, base), aplicadas: [], pendientes: [mapeo.message] };
    })()
    : null;
  const lectura = opciones.lectura ?? transformarModulo(descriptor, carga?.spec ?? normalizarSpecModuloArchivo(descriptor, spec), hoja);
  const impedimentos: string[] = noSirve ? [noSirve] : [];
  const estructurada = descriptor.codigo === "INV" && spec.lecturaEstructurada != null;
  if (encabezado.filter((rotulo) => normalizarRotulo(rotulo) !== "").length < (estructurada ? 1 : MINIMO_ROTULOS)) {
    impedimentos.push(MENSAJE_ENCABEZADO_POBRE);
  }
  // La aprobación comparte los controles de la carga asistida. Tener un movimiento
  // no demuestra que el resto de la muestra esté cubierto ni que sus valores sean legibles.
  impedimentos.push(...(lectura.erroresLectura ?? []));
  if (estructurada) {
    const validacion = validarLecturaInventario({ hojas: [hoja], spec, origen: "patron" });
    impedimentos.push(...validacion.errores, ...validacion.preguntas.map((pregunta) => pregunta.etiqueta));
  }
  // Ingresos: una columna (o fórmula) de «total» como valor vale, pero solo con la confirmación
  // de que excluye el IVA. Antes se rechazaba sin más, y SAP rotula el neto «Total sin Descuento».
  const sinConfirmar = impedimentoValorSinConfirmar(descriptor, spec, hoja.filas[spec.filaEncabezado - 1] ?? []);
  if (sinConfirmar) impedimentos.push(sinConfirmar);
  if (!lectura.filas.some((f) => f.tipoFila === "movimiento")) impedimentos.push(MENSAJE_SIN_FILAS);
  return { spec, hoja, encabezado, lectura, impedimentos: [...new Set(impedimentos)], recorte, carga };
}
