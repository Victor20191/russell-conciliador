// Con qué formato propio se leyó un cargue confirmado ANTES de que el cargue lo guardara
// (`modulo_dato_encabezado.formato_manual_id`). Puro, sin BD; lo usa
// `scripts/completar-formato-propio-cargues.ts`.
//
// Un cargue usó un formato propio si se leyó con él tal cual (origen «perfil») o, con el mapeo
// ajustado, si la auditoría de su confirmación («CARGÓ <módulo>», «<período> · v<versión> · …»)
// anota «· formato propio: creó | sumó un uso | reemplazó | actualizó». Ni el origen ni la auditoría
// dicen CUÁL formato: solo se asigna cuando el cliente tiene uno solo en el módulo.

export type ConfirmacionAuditada = { clientId: number | null; detail: string };

/** ¿La confirmación de ese cargue contó el uso de un formato propio? */
export function cargueUsoFormatoPropio(
  cargue: { clienteId: number; periodo: string; version: number },
  confirmaciones: readonly ConfirmacionAuditada[],
): boolean {
  const inicio = `${cargue.periodo} · v${cargue.version} · `;
  return confirmaciones.some((c) =>
    c.clientId === cargue.clienteId
    && c.detail.startsWith(inicio)
    && /· formato propio: (creó|sumó un uso|reemplazó|actualizó)/.test(c.detail));
}

/**
 * Hasta el 21/Oct/2026 el formato propio se guardaba al LEER el archivo (desde entonces, al
 * confirmar): un cargue hecho a mano antes de esa fecha actualizó el formato del cliente aunque su
 * auditoría no lo anote.
 */
export const GUARDADO_AL_CONFIRMAR_DESDE = new Date("2026-10-21T05:00:00Z");

/** ¿El cargue se leyó con un formato propio del cliente? (sin decir cuál) */
export function usoFormatoPropioDelCargue(
  cargue: { origen: string | null; creadoEn: Date },
  confirmacionLoAnota: boolean,
): boolean {
  if (cargue.origen === "perfil") return true; // leído con el formato guardado, tal cual
  if (cargue.origen !== "manual") return false;
  return confirmacionLoAnota || cargue.creadoEn < GUARDADO_AL_CONFIRMAR_DESDE;
}

export type DecisionFormatoCargue =
  | { tipo: "asignar"; formatoId: number }
  | { tipo: "sin_uso" }
  | { tipo: "varios_formatos"; cuantos: number }
  | { tipo: "sin_formato" };

/** Qué hacer con un cargue: asignarle el único formato del cliente, o dejarlo sin dato y por qué. */
export function decidirFormatoCargue(usoFormato: boolean, formatosDelCliente: readonly number[]): DecisionFormatoCargue {
  if (!usoFormato) return { tipo: "sin_uso" };
  if (formatosDelCliente.length === 0) return { tipo: "sin_formato" };
  if (formatosDelCliente.length > 1) return { tipo: "varios_formatos", cuantos: formatosDelCliente.length };
  return { tipo: "asignar", formatoId: formatosDelCliente[0] };
}
