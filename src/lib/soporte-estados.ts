export const ESTADO_TICKET_ABIERTO = "abierto";
/**
 * Novedad clasificada como MEJORA de la plataforma: no es una falla que se
 * arregle, es una idea que Xentria tiene que estudiar (alcance, prioridad,
 * si entra en una versión) antes de comprometerse a construirla. Vive entre
 * «Abierto» y «En proceso»: sigue contando como pendiente en la bandeja.
 */
export const ESTADO_TICKET_EN_EVALUACION = "en_evaluacion";
export const ESTADO_TICKET_EN_PROCESO = "en_proceso";
/**
 * Xentria documentó la solución y el turno es de QUIEN REPORTÓ: debe probarla y
 * decir si funciona («Resuelto») o si sigue fallando («Reabierto», con lo que
 * pasó). Si no responde en `DIAS_VALIDACION_USUARIO` días, la plataforma la da
 * por resuelta (`resolverValidacionesVencidas`).
 */
export const ESTADO_TICKET_VALIDACION_USUARIO = "validacion_usuario";
/** Quien reportó probó la solución y no funcionó: vuelve a la cola de Xentria. */
export const ESTADO_TICKET_REABIERTO = "reabierto";
export const ESTADO_TICKET_RESUELTO = "resuelto";
export const ESTADO_TICKET_CERRADO = "cerrado";

/**
 * El orden es el del flujo (izquierda = entra, derecha = termina): lo usan el
 * Kanban, los filtros y el orden por estado de la tabla. «Reabierto» va junto a
 * «Abierto» porque los dos esperan a que Xentria los tome.
 */
export const ESTADOS_TICKET = [
  ESTADO_TICKET_ABIERTO,
  ESTADO_TICKET_REABIERTO,
  ESTADO_TICKET_EN_EVALUACION,
  ESTADO_TICKET_EN_PROCESO,
  ESTADO_TICKET_VALIDACION_USUARIO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_CERRADO,
] as const;

export type EstadoTicket = (typeof ESTADOS_TICKET)[number];

export const ETIQUETA_ESTADO_TICKET: Record<EstadoTicket, string> = {
  abierto: "Abierto",
  reabierto: "Reabierto",
  en_evaluacion: "En evaluación",
  en_proceso: "En proceso",
  validacion_usuario: "Validación del usuario",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};

/** Días que espera una novedad en «Validación del usuario» antes de darse por resuelta. */
export const DIAS_VALIDACION_USUARIO = 7;

export const ADJUNTOS_MAX = 5;
export const ADJUNTO_MAX_BYTES = 4 * 1024 * 1024;
/** Los documentos (PDF, Excel, texto) pesan más que una captura. */
export const ADJUNTO_DOCUMENTO_MAX_BYTES = 10 * 1024 * 1024;

/** Extensiones que acepta el selector de archivos de una novedad. */
export const ACCEPT_ADJUNTOS_TICKET =
  "image/jpeg,image/png,image/webp,image/gif,image/svg+xml,.pdf,application/pdf,.xlsx,.xls,.txt,text/plain";

/**
 * ¿El adjunto guardado es un documento (se descarga) y no una imagen (se pinta
 * en miniatura)? Se decide por la extensión del nombre guardado, que para los
 * documentos el alta fuerza a coincidir con el tipo validado por firma.
 */
export function esDocumentoPorNombre(nombre: string): boolean {
  const base = (nombre ?? "").trim().toLowerCase();
  const punto = base.lastIndexOf(".");
  const extension = punto >= 0 ? base.slice(punto + 1) : "";
  return extension === "pdf" || extension === "xlsx" || extension === "xls" || extension === "txt";
}

/**
 * ¿Es la URL completa de una pantalla (http/https)? Es la que pega quien reporta
 * desde la barra del navegador; nunca se usa para redirigir, solo se muestra.
 */
export function esUrlHttp(valor: string): boolean {
  try {
    const url = new URL(valor.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function esEstadoTicket(valor: string): valor is EstadoTicket {
  return (ESTADOS_TICKET as readonly string[]).includes(valor);
}

export function etiquetaEstadoTicket(estado: string): string {
  return esEstadoTicket(estado) ? ETIQUETA_ESTADO_TICKET[estado] : estado;
}

export type TonoEstadoTicket = "ok" | "warn" | "err" | "info" | "blue" | "ink" | "ai";

/**
 * Tono de la etiqueta del estado. Sigue el esquema de colores de las alertas:
 * azul claro para «Validación del usuario» (espera a otra persona) y magenta
 * para «Reabierto» (la solución falló y hay que corregir).
 */
export function tonoEstadoTicket(estado: string): TonoEstadoTicket {
  switch (estado) {
    case ESTADO_TICKET_RESUELTO:
      return "ok";
    case ESTADO_TICKET_EN_EVALUACION:
      return "ai";
    case ESTADO_TICKET_EN_PROCESO:
      return "blue";
    case ESTADO_TICKET_VALIDACION_USUARIO:
      return "info";
    case ESTADO_TICKET_REABIERTO:
      return "err";
    case ESTADO_TICKET_CERRADO:
      return "ink";
    default:
      return "warn";
  }
}

/**
 * ¿Pasar a este estado exige la respuesta oficial (si la novedad aún no tiene)?
 * «Validación del usuario» la exige porque es cuando Xentria entrega la
 * solución: quien reportó necesita saber qué se corrigió para probarlo.
 * «Resuelto» también, para cuando Xentria la da por terminada sin validación.
 */
export function requiereSolucion(estado: string): boolean {
  return estado === ESTADO_TICKET_VALIDACION_USUARIO || estado === ESTADO_TICKET_RESUELTO;
}

export function nombreReportanteDesdeSesion(nombre: string): { firstName: string; lastName: string } {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return { firstName: "Usuario", lastName: "plataforma" };
  if (partes.length === 1) return { firstName: partes[0]!, lastName: "plataforma" };
  return { firstName: partes[0]!, lastName: partes.slice(1).join(" ") };
}
