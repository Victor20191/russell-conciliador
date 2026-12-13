import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { getAnthropic, conReintentoSinTemperatura, MODELO_EXTRACCION } from "@/lib/anthropic";
import { MODELO_EXTRACCION_RAPIDA } from "@/lib/ia/modelos";
import { getPromptContenido } from "@/lib/ia/prompts";
import { CLAVE_DECLARACION_ICA } from "@/lib/ia/prompts-catalogo";
import type { UsoIA } from "@/lib/ia/uso";
import { registrarError } from "@/lib/errores";
import type { TipoArchivoFormulario } from "../retencion/archivo-formulario";
import { convieneReleer, evaluarLecturaIca, lecturaIgualOMejor, type ContextoControlesIca, type EvaluacionIca } from "./controles";
import { LecturaDeclaracionIcaSchema, normalizarLecturaIca, type LecturaCrudaIca, type LecturaIca } from "./lectura";

/**
 * Lectura de una declaración municipal de ICA con Claude, desde el PDF (como documento: la IA ve la
 * página como imagen) o desde una imagen. Cascada: primero el modelo rápido; si la lectura se
 * rechaza, si algo que una lectura mejor corregiría impide confirmar (año, período, autorretención y total a pagar)
 * o si la suma no cuadra, relee con el modelo capaz y se queda con la mejor. No guarda nada.
 *
 * Una respuesta cortada (`stop_reason: "max_tokens"`), una negativa (`"refusal"`) o una salida que
 * no cumple el esquema no lanzan: la lectura queda «No se pudo leer» con su motivo, y si el modelo
 * rápido falló así se intenta con el capaz. Un error de la API en la primera llamada sube (la acción
 * lo traduce); en la relectura se registra y se queda lo de la primera.
 *
 * Con `soloCapaz` («Leer de nuevo con el modelo capaz» en «Revisar») lee una sola vez, con el modelo
 * capaz, sin pasar por el rápido: la lectura es determinista, así que repetir el mismo modelo daría lo
 * mismo.
 */

/** Un formulario largo pasa de 60 celdas con rótulos extensos (DISENO, «La lectura con IA»). */
export const MAX_TOKENS_DECLARACION_ICA = 16000;

/** El archivo que se lee: el PDF va como documento y la imagen como imagen. */
export type ArchivoLecturaIca = { base64: string; mime: TipoArchivoFormulario["mime"] };

/** Contexto del mensaje de usuario: ayuda a comprobar, no cambia la lectura. Sin NIT (PROMPT §6.2). */
export type ContextoPedidoIca = { municipio: string; departamento: string; anio: number; periodicidad: string };

export function pedidoLecturaIca(esPdf: boolean, ctx: ContextoPedidoIca): string {
  const contexto = `El usuario dice que es una declaración de ${ctx.municipio} (${ctx.departamento}), del año ${ctx.anio}, con periodicidad ${ctx.periodicidad.toLowerCase()}. Es solo una referencia: transcribe lo que dice el documento, aunque no coincida.`;
  const pedido = esPdf
    ? "Transcribe la declaración en el esquema pedido."
    : "Transcribe la declaración de la imagen (foto o escaneo) en el esquema pedido. Si un valor no se lee con claridad, déjalo vacío en vez de suponerlo.";
  return `${pedido} ${contexto}`;
}

/**
 * El formato de salida con Zod, pero sin lanzar: si el JSON llega cortado o no cumple el esquema,
 * `parsed_output` queda en null y se mira el `stop_reason` (el `parse` del SDK lanzaría antes de
 * poder verlo).
 */
function formatoSinLanzar() {
  const base = zodOutputFormat(LecturaDeclaracionIcaSchema);
  return {
    ...base,
    parse: (contenido: string): LecturaCrudaIca | null => {
      try {
        return base.parse(contenido);
      } catch {
        return null;
      }
    },
  };
}

type UnaLectura = { cruda: LecturaCrudaIca; modelo: string } | { cruda: null; modelo: string; motivo: string };

/** Motivo legible de una lectura sin resultado, por su `stop_reason`. */
export function motivoSinLectura(stopReason: string | null | undefined): string {
  if (stopReason === "max_tokens") return "la declaración es demasiado larga para leerla de una vez";
  if (stopReason === "refusal") return "la IA no quiso leer el documento";
  return "la IA no devolvió la lectura en el formato esperado";
}

async function leerUnaVez(archivo: ArchivoLecturaIca, modelo: string, system: string, pedido: string, usos: UsoIA[]): Promise<UnaLectura> {
  const client = await getAnthropic();
  const original =
    archivo.mime === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: archivo.base64 } } as const)
      : ({ type: "image", source: { type: "base64", media_type: archivo.mime, data: archivo.base64 } } as const);
  const r = await conReintentoSinTemperatura(
    (ajustes) =>
      client.messages.parse({
        model: modelo,
        max_tokens: MAX_TOKENS_DECLARACION_ICA,
        ...ajustes,
        system,
        messages: [{ role: "user", content: [original, { type: "text", text: pedido }] }],
        output_config: { format: formatoSinLanzar() },
      }),
    modelo,
  );
  usos.push({ tipoOperacion: "lectura_declaracion_ica", modelo, usage: r.usage });
  if (r.stop_reason === "max_tokens" || r.stop_reason === "refusal" || !r.parsed_output) {
    return { cruda: null, modelo, motivo: motivoSinLectura(r.stop_reason) };
  }
  return { cruda: r.parsed_output, modelo };
}

export type ResultadoLecturaIca =
  | { ok: true; cruda: LecturaCrudaIca; lectura: LecturaIca; evaluacion: EvaluacionIca; modelo: string; usos: UsoIA[] }
  | { ok: false; motivo: string; usos: UsoIA[] };

/**
 * `preparar` ajusta la lectura normalizada antes de controlarla: la acción aplica ahí la homologación
 * del municipio (Fase 3), para que la decisión de releer ya la tenga en cuenta.
 */
export async function leerDeclaracionIcaConIA(
  archivo: ArchivoLecturaIca,
  pedidoCtx: ContextoPedidoIca,
  ctx: ContextoControlesIca,
  preparar: (lectura: LecturaIca) => LecturaIca = (l) => l,
  opciones: { soloCapaz?: boolean } = {},
): Promise<ResultadoLecturaIca> {
  const system = await getPromptContenido(CLAVE_DECLARACION_ICA);
  const pedido = pedidoLecturaIca(archivo.mime === "application/pdf", pedidoCtx);
  const usos: UsoIA[] = [];
  const evaluar = (u: UnaLectura) => {
    if (!u.cruda) return null;
    const lectura = preparar(normalizarLecturaIca(u.cruda));
    return { cruda: u.cruda, lectura, evaluacion: evaluarLecturaIca(lectura, ctx), modelo: u.modelo };
  };

  if (opciones.soloCapaz) {
    const unica = await leerUnaVez(archivo, MODELO_EXTRACCION, system, pedido, usos);
    const leida = evaluar(unica);
    if (!leida) return { ok: false, motivo: unica.cruda ? motivoSinLectura(null) : unica.motivo, usos };
    return { ok: true, ...leida, usos };
  }

  const primera = await leerUnaVez(archivo, MODELO_EXTRACCION_RAPIDA, system, pedido, usos);
  let motivo = primera.cruda ? null : primera.motivo;
  let mejor = evaluar(primera);
  const hayCapaz = MODELO_EXTRACCION !== MODELO_EXTRACCION_RAPIDA;
  if (hayCapaz && (!mejor || convieneReleer(mejor.evaluacion))) {
    try {
      const otra = await leerUnaVez(archivo, MODELO_EXTRACCION, system, pedido, usos);
      if (!otra.cruda) motivo = otra.motivo;
      const segunda = evaluar(otra);
      if (segunda && (!mejor || lecturaIgualOMejor(segunda.evaluacion, mejor.evaluacion))) mejor = segunda;
    } catch (e) {
      // La primera llamada sí respondió: se queda su lectura (o su motivo) y su consumo se registra.
      registrarError("leerDeclaracionIcaConIA: relectura con el modelo capaz", e);
    }
  }
  if (!mejor) return { ok: false, motivo: motivo ?? motivoSinLectura(null), usos };
  return { ok: true, ...mejor, usos };
}
