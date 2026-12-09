// «Validación del usuario» de la Mesa de ayuda — reglas puras, sin BD ni reloj.
//
// Cuando Xentria documenta la solución, la novedad pasa a «Validación del
// usuario»: el turno es de quien la reportó. Desde su detalle responde
// «Sí, funciona» (pasa a «Resuelto») o «No, sigue fallando» (pasa a
// «Reabierto» con lo que pasó). Si en `DIAS_VALIDACION_USUARIO` días no
// responde, la plataforma la da por resuelta y lo deja escrito en el hilo.
import {
  DIAS_VALIDACION_USUARIO,
  ESTADO_TICKET_REABIERTO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_VALIDACION_USUARIO,
} from "./soporte-estados";

/** Lo que responde quien reportó: la solución funciona o no. */
export const DECISIONES_VALIDACION = ["funciona", "no_funciona"] as const;
export type DecisionValidacion = (typeof DECISIONES_VALIDACION)[number];

/** Mínimo de caracteres para explicar qué no salió bien al reabrir. */
export const MIN_MOTIVO_REAPERTURA = 10;

/** Autor de lo que hace la plataforma sola (hito y nota del paso automático). */
export const AUTOR_PLATAFORMA = "Plataforma";

/** Nota que deja la plataforma en el hilo al darla por resuelta sin respuesta. */
export const NOTA_RESUELTO_SIN_VALIDACION =
  `Se dio por resuelta sin confirmación de quien la reportó: pasaron ${DIAS_VALIDACION_USUARIO} días en «Validación del usuario» sin respuesta. ` +
  "Si la novedad sigue, escribe en este hilo.";

/** Nota que deja Xentria cuando la da por resuelta en nombre de quien la reportó y no escribe otra. */
export const NOTA_CONFIRMADO_POR_XENTRIA = "Confirmado por Xentria en nombre de quien reportó la novedad.";

const MS_DIA = 24 * 60 * 60 * 1000;

/** Estado al que lleva cada respuesta de quien reportó. */
export function estadoTrasValidacion(decision: DecisionValidacion): typeof ESTADO_TICKET_RESUELTO | typeof ESTADO_TICKET_REABIERTO {
  return decision === "funciona" ? ESTADO_TICKET_RESUELTO : ESTADO_TICKET_REABIERTO;
}

/**
 * ¿Esta persona puede responder la validación? Solo quien reportó la novedad
 * (una cuenta de la plataforma: las públicas no tienen creador) y solo
 * mientras está en «Validación del usuario». Xentria no responde por aquí:
 * lo hace desde su caja de gestión, moviendo el estado.
 */
export function puedeValidarComoUsuario(p: {
  status: string;
  usuarioId: number | null;
  creadoPorId: number | null;
}): boolean {
  return (
    p.status === ESTADO_TICKET_VALIDACION_USUARIO &&
    p.usuarioId !== null &&
    p.creadoPorId !== null &&
    p.usuarioId === p.creadoPorId
  );
}

/**
 * Desde cuándo está la novedad en validación: el ÚLTIMO paso a «Validación del
 * usuario» del historial (si se reabrió y volvió, cuenta la vuelta). Sin hito
 * registrado se usa `respaldo` (la última modificación del ticket), que nunca
 * es más antigua que el paso real.
 */
export function inicioValidacion(
  eventos: readonly { newStatus: string; createdAt: Date }[],
  respaldo: Date,
): Date {
  let ultimo: Date | null = null;
  for (const evento of eventos) {
    if (evento.newStatus !== ESTADO_TICKET_VALIDACION_USUARIO) continue;
    if (ultimo === null || evento.createdAt.getTime() > ultimo.getTime()) ultimo = evento.createdAt;
  }
  return ultimo ?? respaldo;
}

/** Instante en que la validación vence y la novedad se da por resuelta. */
export function venceValidacion(inicio: Date, dias = DIAS_VALIDACION_USUARIO): Date {
  return new Date(inicio.getTime() + dias * MS_DIA);
}

/** ¿Ya pasaron los días de validación sin respuesta? */
export function validacionVencida(inicio: Date, ahora: Date, dias = DIAS_VALIDACION_USUARIO): boolean {
  return ahora.getTime() >= venceValidacion(inicio, dias).getTime();
}

/**
 * Lo que escribió quien reportó, validado según su respuesta: al reabrir es
 * obligatorio explicar qué pasó; al confirmar es opcional.
 */
export function validarComentarioValidacion(
  decision: DecisionValidacion,
  comentario: string,
): { ok: true; comentario: string } | { ok: false; error: string } {
  const texto = comentario.trim();
  if (decision === "no_funciona" && texto.length < MIN_MOTIVO_REAPERTURA) {
    return { ok: false, error: "Cuéntale a Xentria qué pasó o qué no salió bien al probarla." };
  }
  return { ok: true, comentario: texto };
}
