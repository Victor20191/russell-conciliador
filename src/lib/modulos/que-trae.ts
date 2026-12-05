// QUÉ TRAE cada archivo de un cargue, para reconocerlo en la lista: facturas, notas crédito…
// (Ingresos), costo y depreciación (Activos fijos) o el tipo de formato (Cartera y CxP). Puro, sin BD.
//
// En Ingresos y Activos fijos es la respuesta a «¿Qué trae este archivo?» y se guarda por archivo al
// confirmar (`modulo_dato_encabezado.contenido_archivos`); en Cartera y CxP es el tipo con que se leyó
// (`formatos_cartera`). Los cargues anteriores a esos datos se DECLARAN después: es un rótulo —no
// cambia filas, signos ni totales—, así que no puede contradecir cómo quedaron cargadas sus filas.
// Inventarios y Nómina no preguntan qué trae el archivo.
import { CONTENIDOS_ACTIVOS, INFO_CONTENIDO_ACTIVOS } from "./activos/contenido-archivo";
import {
  esTipoFormatoCartera,
  INFO_TIPO_FORMATO,
  leerFormatosCartera,
  nivelDeTipoFormato,
  tipoConEdades,
  TIPOS_FORMATO_CARTERA,
  type TipoFormatoCartera,
} from "./cartera/tipo-formato";
import type { DescriptorModulo } from "./descriptores";
import {
  contenidoResta,
  CONTENIDOS_ARCHIVO,
  descripcionContenidoCargado,
  esContenidoArchivo,
  INFO_CONTENIDO_ARCHIVO,
  leerContenidos,
  type ContenidoArchivoCargue,
  type DeclaracionPosterior,
} from "./ingresos/contenido-archivo";

type Modulo = Pick<DescriptorModulo, "confirmarContenidoEnCarga" | "confirmarContenidoActivosEnCarga" | "crucePorTercero">;

/** Una respuesta posible. `rotulo`: en la lista; `opcion`: al declararlo. */
export type OpcionQueTrae = { id: string; rotulo: string; opcion: string; ayuda: string | null; resta: boolean };

const DE_INGRESOS: OpcionQueTrae[] = CONTENIDOS_ARCHIVO.map((id) => ({
  id,
  rotulo: INFO_CONTENIDO_ARCHIVO[id].rotulo,
  opcion: INFO_CONTENIDO_ARCHIVO[id].opcion,
  ayuda: null,
  resta: contenidoResta(id),
}));
const DE_ACTIVOS: OpcionQueTrae[] = CONTENIDOS_ACTIVOS.map((id) => ({
  id,
  rotulo: INFO_CONTENIDO_ACTIVOS[id].rotulo,
  opcion: INFO_CONTENIDO_ACTIVOS[id].opcion,
  ayuda: null,
  resta: id === "depreciacion",
}));
const DE_CARTERA: OpcionQueTrae[] = TIPOS_FORMATO_CARTERA.map((id) => ({
  id,
  rotulo: INFO_TIPO_FORMATO[id].etiqueta,
  opcion: INFO_TIPO_FORMATO[id].etiqueta,
  ayuda: `${INFO_TIPO_FORMATO[id].fila}.`,
  resta: false,
}));

/** Lo que puede traer un archivo del módulo; vacía en los que no lo preguntan. */
export function opcionesQueTrae(descriptor: Modulo): readonly OpcionQueTrae[] {
  if (descriptor.confirmarContenidoEnCarga) return DE_INGRESOS;
  if (descriptor.confirmarContenidoActivosEnCarga) return DE_ACTIVOS;
  if (descriptor.crucePorTercero.detalleTercero) return DE_CARTERA;
  return [];
}

/** ¿Lo que trae cada archivo se guarda al confirmar la carga? (Cartera y CxP guardan su tipo de formato aparte.) */
export function guardaQueTrae(descriptor: Modulo): boolean {
  return descriptor.confirmarContenidoEnCarga === true || descriptor.confirmarContenidoActivosEnCarga === true;
}

/** La lista guardada en el cargue, con los contenidos del módulo; `null` = cargue anterior a este dato. */
export function leerQueTrae(descriptor: Modulo, json: unknown): ContenidoArchivoCargue<string>[] | null {
  const opciones = opcionesQueTrae(descriptor);
  return leerContenidos(json, (v): v is string => opciones.some((o) => o.id === v));
}

/** Cómo se rotula un archivo en la lista. `posterior`: se declaró después de cargarlo (se puede cambiar). */
export type RotuloQueTrae = { texto: string; resta: boolean; detalle: string; posterior: boolean };

/**
 * Qué trae el archivo, en una frase; en Ingresos, también qué se hizo con su signo («Notas crédito ·
 * venían en positivo, …»). De lo declarado después no se sabe el signo. `null` = no declarado.
 */
export function descripcionQueTrae(descriptor: Modulo, entrada: Pick<ContenidoArchivoCargue<string>, "contenido" | "signoInvertido" | "posterior">): string | null {
  const opcion = opcionesQueTrae(descriptor).find((o) => o.id === entrada.contenido);
  if (!opcion) return null;
  if (entrada.posterior) return `${opcion.rotulo} · declarado después de cargarlo${entrada.posterior.por ? ` por ${entrada.posterior.por}` : ""}`;
  return descriptor.confirmarContenidoEnCarga && esContenidoArchivo(opcion.id)
    ? descripcionContenidoCargado(opcion.id, entrada.signoInvertido)
    : opcion.rotulo;
}

function rotuloDe(descriptor: Modulo, entrada: ContenidoArchivoCargue<string>): RotuloQueTrae | null {
  const opcion = opcionesQueTrae(descriptor).find((o) => o.id === entrada.contenido);
  const descripcion = descripcionQueTrae(descriptor, entrada);
  if (!opcion || !descripcion) return null;
  const posterior = entrada.posterior != null;
  return { texto: opcion.rotulo, resta: opcion.resta, posterior, detalle: posterior ? `${descripcion}.` : `Declarado al cargarlo: ${descripcion}.` };
}

/** Un archivo del cargue, por su lote, con su rótulo (null = no se sabe). `previo`: lo cargado antes de guardar el dato. */
export type QueTraeDeArchivo = { loteId: string | null; previo: boolean; rotulo: RotuloQueTrae | null };

/** Lo que se sabe de cada archivo del cargue, listo para la lista. */
export function queTraeDelCargue(descriptor: Modulo, cargue: { contenidoArchivos: unknown; formatosCartera: unknown }): QueTraeDeArchivo[] {
  const declarados = (leerQueTrae(descriptor, cargue.contenidoArchivos) ?? [])
    .map((e) => ({ loteId: e.loteId, previo: e.previo === true, rotulo: rotuloDe(descriptor, e) }));
  if (!descriptor.crucePorTercero.detalleTercero) return declarados;
  // Cartera y CxP: el tipo con que se leyó manda sobre lo que se declare después.
  const leidos = (leerFormatosCartera(cargue.formatosCartera) ?? []).map((f) => ({
    loteId: f.loteId,
    previo: false,
    rotulo: {
      texto: INFO_TIPO_FORMATO[f.tipo].etiqueta,
      resta: false,
      posterior: false,
      detalle: `${f.declarado ? "Tipo de formato del patrón con que se leyó" : "Tipo de formato según las columnas con que se leyó"}: ${INFO_TIPO_FORMATO[f.tipo].fila.toLocaleLowerCase("es")}.`,
    },
  }));
  return [...leidos, ...declarados.filter((d) => !leidos.some((l) => l.loteId === d.loteId))];
}

// ===== Declararlo después de cargado =====

/** Lo que dicen las filas cargadas del archivo: con esto no puede chocar lo que se declare. */
export type HechosArchivo = {
  /** Lo que aportó al total del cargue. */
  total: number;
  /** Activos fijos: si sus filas traen costo y si traen depreciación. */
  lados: { conCosto: boolean; conDepreciacion: boolean } | null;
  /** Cartera y CxP: el tipo de formato según sus filas. */
  tipoFilas: TipoFormatoCartera | null;
};

const RECARGAR = "Para que cuente así hay que volver a cargarlo con esa respuesta.";

/** Por qué no se puede declarar eso: contradice cómo quedaron cargadas sus filas. `null` = se puede. */
export function motivoNoDeclarable(descriptor: Modulo, id: string, hechos: HechosArchivo): string | null {
  if (descriptor.confirmarContenidoEnCarga) {
    if (esContenidoArchivo(id) && contenidoResta(id) && hechos.total > 0) return `Sus valores quedaron sumando en el cargue. ${RECARGAR}`;
    if (id === "notas_debito" && hechos.total < 0) return `Sus valores quedaron restando en el cargue. ${RECARGAR}`;
    return null;
  }
  if (hechos.lados) {
    const { conCosto, conDepreciacion } = hechos.lados;
    if (id === "depreciacion" && conCosto) return `Sus filas se cargaron como costo. ${RECARGAR}`;
    if (id === "costo" && conDepreciacion) return `Se cargó con depreciación. ${RECARGAR}`;
    if (id === "ambos" && !conCosto && conDepreciacion) return `Sus filas se cargaron solo como depreciación. ${RECARGAR}`;
    return null;
  }
  if (hechos.tipoFilas && esTipoFormatoCartera(id)) {
    if (nivelDeTipoFormato(id) !== nivelDeTipoFormato(hechos.tipoFilas)) {
      return `Cada fila se cargó como un ${nivelDeTipoFormato(hechos.tipoFilas) === "documento" ? "documento" : "tercero"}. ${RECARGAR}`;
    }
    if (tipoConEdades(id) && !tipoConEdades(hechos.tipoFilas)) return `Sus filas no traen rangos de vencimiento. ${RECARGAR}`;
    if (id === "cuenta_tercero" && hechos.tipoFilas !== "cuenta_tercero") return "Sus filas traen rangos de vencimiento.";
  }
  return null;
}

/** Lo que dicen sus filas, para dejarlo marcado: en Ingresos no se puede saber. */
function sugerencia(hechos: HechosArchivo): string | null {
  if (hechos.lados) {
    const { conCosto, conDepreciacion } = hechos.lados;
    if (conCosto) return conDepreciacion ? "ambos" : "costo";
    return conDepreciacion ? "depreciacion" : null;
  }
  return hechos.tipoFilas;
}

export type OpcionDeclarable = OpcionQueTrae & { motivo: string | null };

/**
 * Las respuestas para ESTE archivo: cada una con el motivo por el que no se puede (si choca con sus
 * filas) y cuál sale marcada. «Por cuenta y NIT» ya no se carga: solo se ofrece si sus filas lo son.
 */
export function opcionesDeclarables(descriptor: Modulo, hechos: HechosArchivo): { opciones: OpcionDeclarable[]; sugerida: string | null } {
  return {
    opciones: opcionesQueTrae(descriptor)
      .filter((o) => o.id !== "cuenta_tercero" || hechos.tipoFilas === "cuenta_tercero")
      .map((o) => ({ ...o, motivo: motivoNoDeclarable(descriptor, o.id, hechos) })),
    sugerida: sugerencia(hechos),
  };
}

/** Un archivo del cargue con lo que aportó. */
export type ArchivoMedido = { loteId: string | null; archivo: string; esAnexo: boolean; filas: number; total: number; hechos: HechosArchivo };

const propia = (lista: readonly ContenidoArchivoCargue<string>[], a: ArchivoMedido) =>
  lista.find((c) => !c.previo && c.loteId === a.loteId && (a.loteId != null || !a.esAnexo));

/** Lo guardado de ese archivo; sirve para saber si ya se declaró y cuándo. */
export function entradaDeArchivo(lista: readonly ContenidoArchivoCargue<string>[] | null, archivo: ArchivoMedido): ContenidoArchivoCargue<string> | null {
  return propia(lista ?? [], archivo) ?? null;
}

/**
 * La lista del cargue con el archivo declarado. Queda una entrada por archivo: la que ya tenía o una
 * sin contenido, y la entrada «previo» —que resumía lo anterior— se reemplaza por ellas.
 */
export function declararQueTrae(
  lista: readonly ContenidoArchivoCargue<string>[] | null,
  archivos: readonly ArchivoMedido[],
  indice: number,
  contenido: string,
  posterior: DeclaracionPosterior,
): ContenidoArchivoCargue<string>[] {
  return archivos.map((a, i) => {
    const base = propia(lista ?? [], a)
      ?? { loteId: a.loteId, archivo: a.archivo, contenido: null, signoInvertido: false, filas: a.filas, total: a.total };
    return i === indice ? { ...base, contenido, posterior } : base;
  });
}
