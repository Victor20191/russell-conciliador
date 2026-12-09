import {
  ESTADO_TICKET_ABIERTO,
  ESTADO_TICKET_CERRADO,
  ESTADO_TICKET_EN_EVALUACION,
  ESTADO_TICKET_EN_PROCESO,
  ESTADO_TICKET_REABIERTO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_VALIDACION_USUARIO,
  ESTADOS_TICKET,
  ETIQUETA_ESTADO_TICKET,
  esEstadoTicket,
  requiereSolucion,
  type EstadoTicket,
} from "./soporte-estados";
import type { DominioReporte } from "./soporte-dominios";

/**
 * Tarjeta del tablero Kanban de `/reportes`. Es la misma información de la
 * tabla más `updatedAt`: el tablero mueve tickets y `cambiarEstadoTicket`
 * exige la versión del ticket para no pisar el cambio de otra persona.
 * Las fechas viajan como ISO porque el tablero se pinta en el cliente.
 */
export type TicketKanban = {
  id: number;
  code: string;
  subject: string;
  reportante: string;
  esMio: boolean;
  ubicacion: string | null;
  /** Origen del reportante (Russell / Xentria / otros), para el filtro del listado. */
  dominio: DominioReporte;
  status: string;
  /** Ya tiene respuesta oficial: pasar a «Validación del usuario» o «Resuelto» no la pide de nuevo (ni la reescribe). */
  tieneRespuesta: boolean;
  adjuntos: number;
  createdAt: string;
  updatedAt: string;
};

/**
 * Las columnas del pipeline, en el orden en que avanza una novedad. El orden
 * NO se deriva de `ESTADOS_TICKET` por casualidad: es el mismo, pero aquí es
 * una decisión de producto (izquierda = entra, derecha = termina).
 */
export const COLUMNAS_KANBAN: readonly {
  estado: EstadoTicket;
  etiqueta: string;
  tono: "warn" | "err" | "ai" | "blue" | "info" | "ok" | "ink";
  ayuda: string;
}[] = [
  {
    estado: ESTADO_TICKET_ABIERTO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_ABIERTO],
    tono: "warn",
    ayuda: "Entró y todavía nadie la tomó.",
  },
  {
    estado: ESTADO_TICKET_REABIERTO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_REABIERTO],
    tono: "err",
    ayuda: "Quien la reportó la probó y sigue fallando.",
  },
  {
    estado: ESTADO_TICKET_EN_EVALUACION,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_EN_EVALUACION],
    tono: "ai",
    ayuda: "Es una mejora de la plataforma y está en estudio.",
  },
  {
    estado: ESTADO_TICKET_EN_PROCESO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_EN_PROCESO],
    tono: "blue",
    ayuda: "Xentria la está atendiendo.",
  },
  {
    estado: ESTADO_TICKET_VALIDACION_USUARIO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_VALIDACION_USUARIO],
    tono: "info",
    ayuda: "Xentria la solucionó; quien la reportó debe probarla.",
  },
  {
    estado: ESTADO_TICKET_RESUELTO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_RESUELTO],
    tono: "ok",
    ayuda: "Se solucionó y quedó confirmada.",
  },
  {
    estado: ESTADO_TICKET_CERRADO,
    etiqueta: ETIQUETA_ESTADO_TICKET[ESTADO_TICKET_CERRADO],
    tono: "ink",
    ayuda: "Cerrada sin más gestión.",
  },
] as const;

/**
 * Reparte las tarjetas en las columnas conservando el orden de llegada.
 * Un estado desconocido (dato viejo o migración a medias) NO se pierde en
 * silencio: cae en «Abierto», que es la columna que exige atención.
 */
export function agruparTicketsKanban(
  filas: readonly TicketKanban[],
): Record<EstadoTicket, TicketKanban[]> {
  const columnas = Object.fromEntries(
    ESTADOS_TICKET.map((estado) => [estado, [] as TicketKanban[]]),
  ) as Record<EstadoTicket, TicketKanban[]>;
  for (const fila of filas) {
    const destino = esEstadoTicket(fila.status) ? fila.status : ESTADO_TICKET_ABIERTO;
    columnas[destino].push(fila);
  }
  return columnas;
}

export type MovimientoKanban =
  | { ok: false; motivo: string }
  | { ok: true; ticket: TicketKanban; destino: EstadoTicket; pideSolucion: boolean };

/**
 * Decide si soltar una tarjeta en una columna es un movimiento real. Es puro a
 * propósito: el tablero lo consulta ANTES de tocar el servidor, para no gastar
 * una acción en un arrastre que terminó en su propia columna.
 *
 * `pideSolucion` traduce la regla del servidor (`requiereSolucion`): pasar a
 * «Validación del usuario» o a «Resuelto» un ticket SIN respuesta oficial
 * exige explicar cómo se solucionó,
 * así que el tablero pide el texto en el momento del arrastre. Con respuesta ya
 * escrita no se pide: la respuesta oficial se escribe una sola vez, como en
 * «Guardar cambios» del detalle.
 */
export function evaluarMovimientoKanban(
  filas: readonly TicketKanban[],
  ticketId: number,
  destino: string,
): MovimientoKanban {
  const ticket = filas.find((fila) => fila.id === ticketId);
  if (!ticket) return { ok: false, motivo: "Este reporte ya no está en el tablero. Recarga la página." };
  if (!esEstadoTicket(destino)) return { ok: false, motivo: "El estado de destino no es válido." };
  if (ticket.status === destino) return { ok: false, motivo: "" };
  return { ok: true, ticket, destino, pideSolucion: requiereSolucion(destino) && !ticket.tieneRespuesta };
}

/**
 * Aplica el movimiento en memoria para pintar la tarjeta en su nueva columna
 * sin esperar al servidor. La revalidación posterior trae la verdad; si la
 * acción falla, el tablero revierte llamando de nuevo con el estado anterior.
 */
export function moverTicketKanban(
  filas: readonly TicketKanban[],
  ticketId: number,
  destino: EstadoTicket,
): TicketKanban[] {
  return filas.map((fila) => (fila.id === ticketId ? { ...fila, status: destino } : fila));
}

function normalizarTextoKanban(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Filtra las tarjetas de UNA columna por el asunto visible, que funciona como
 * nombre del ticket en el tablero. Cada columna arma su propio término (ver el
 * buscador desplegable del encabezado), así que buscar en «Abierto» no toca lo
 * que se ve en «En proceso». No reordena ni muta; una búsqueda vacía devuelve
 * todo.
 */
export function filtrarCartasKanbanPorAsunto(
  cartas: readonly TicketKanban[],
  busqueda: string,
): TicketKanban[] {
  const termino = normalizarTextoKanban(busqueda);
  if (!termino) return [...cartas];
  return cartas.filter((carta) => normalizarTextoKanban(carta.subject).includes(termino));
}

/**
 * Buscador global de `/reportes`: encuentra CUALQUIER ticket sin importar su
 * columna ni su estado. A diferencia del buscador por columna —que mira solo el
 * asunto visible—, aquí el término se compara contra el código, el asunto, el
 * reportante y la ubicación, que es lo que el usuario tiene a mano para
 * reconocer una novedad. No reordena: conserva el orden de llegada.
 */
export function filtrarTicketsKanbanPorBusqueda(
  filas: readonly TicketKanban[],
  busqueda: string,
): TicketKanban[] {
  const termino = normalizarTextoKanban(busqueda);
  if (!termino) return [...filas];
  return filas.filter((fila) =>
    [fila.code, fila.subject, fila.reportante, fila.ubicacion ?? ""].some((campo) =>
      normalizarTextoKanban(campo).includes(termino),
    ),
  );
}
