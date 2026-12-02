// Ciclo de vida de una versión de patrón de archivo — puro.
//
// Una versión nace PENDIENTE (la crea un administrador, o la migración desde el perfil de un
// cliente). Para APROBARLA —y ofrecerla a todos los clientes del aplicativo— necesita su archivo
// de muestra. INACTIVA deja de ofrecerse. Una pendiente o inactiva se puede EDITAR y BORRAR; la
// aprobada (o la validada para un cliente) se desactiva primero. Si la versión ya leyó cargues en
// firme, editarla exige confirmarlo sabiendo cuáles (`edicion-version.ts`).

export const ESTADOS_PATRON = ["pendiente", "validada_cliente", "aprobada", "inactiva"] as const;
export type EstadoPatron = (typeof ESTADOS_PATRON)[number];

export const ETIQUETA_ESTADO_PATRON: Record<EstadoPatron, string> = {
  pendiente: "Pendiente",
  validada_cliente: "Validada para el cliente",
  aprobada: "Aprobada",
  inactiva: "Inactiva",
};

/**
 * Filas de datos que conserva la muestra automática de una versión guardada desde un cargue (el
 * recorte anónimo del original, `muestra-recortada.ts`). Aquí para que la pantalla lo cite sin
 * cargar el generador.
 */
export const FILAS_DATOS_MUESTRA = 100;

export function esEstadoPatron(valor: unknown): valor is EstadoPatron {
  return typeof valor === "string" && (ESTADOS_PATRON as readonly string[]).includes(valor);
}

/**
 * Siguiente número de versión del (aplicativo, módulo): máximo + 1, nunca el conteo. Borrar una
 * versión intermedia no libera su número; borrar la más reciente, sí.
 */
export function siguienteVersionPatron(numeros: readonly number[]): number {
  return numeros.reduce((max, n) => (Number.isInteger(n) && n > max ? n : max), 0) + 1;
}

type VersionEstado = { estado: string; muestraClaveObjeto: string | null };

/** Por qué no se puede aprobar (o reactivar) la versión; null si se puede. */
export function motivoNoAprobable(version: VersionEstado): string | null {
  if (version.estado === "aprobada") return "La versión ya está aprobada.";
  if (!esEstadoPatron(version.estado)) return "La versión tiene un estado desconocido.";
  if (!version.muestraClaveObjeto) return "Sube el archivo de muestra antes de aprobar la versión.";
  return null;
}

/** Transiciones permitidas entre estados. */
export function transicionPatronPermitida(actual: string, destino: EstadoPatron): boolean {
  if (actual === destino) return false;
  if (actual === "pendiente") return destino === "aprobada" || destino === "inactiva";
  if (actual === "validada_cliente") return destino === "aprobada" || destino === "inactiva";
  if (actual === "aprobada") return destino === "inactiva";
  if (actual === "inactiva") return destino === "aprobada" || destino === "validada_cliente";
  return false;
}

/** Solo a una versión pendiente se le cambian la muestra y el tipo de formato sin abrir el editor. */
export function esVersionPendiente(version: { estado: string }): boolean {
  return version.estado === "pendiente";
}

/**
 * Por qué no se puede editar el mapeo de la versión; null si se puede. Solo la pendiente y la
 * inactiva: mientras está en uso, otro archivo podría estar leyéndose con ella. Se edita sobre su
 * muestra, así que la necesita.
 */
export function motivoNoEditable(version: { estado: string; conMuestra: boolean }): string | null {
  if (version.estado === "aprobada") return "Desactiva la versión antes de editarla: mientras está aprobada se ofrece a todos los clientes del aplicativo.";
  if (version.estado === "validada_cliente") return "Desactiva la versión antes de editarla: se utiliza para las cargas de su cliente.";
  if (!esEstadoPatron(version.estado)) return "La versión tiene un estado desconocido.";
  if (!version.conMuestra) return "La versión no tiene muestra: se edita sobre ella.";
  return null;
}

/**
 * Por qué no se puede borrar la versión; null si se puede. La aprobada se ofrece a todos los
 * clientes del aplicativo: primero se desactiva, para que borrarla sea una decisión aparte.
 */
export function motivoNoBorrable(version: { estado: string }): string | null {
  if (version.estado === "aprobada") return "Desactiva la versión antes de borrarla: mientras está aprobada se ofrece a todos los clientes del aplicativo.";
  if (version.estado === "validada_cliente") return "Desactiva la versión antes de borrarla: se utiliza para las cargas de su cliente.";
  if (!esEstadoPatron(version.estado)) return "La versión tiene un estado desconocido.";
  return null;
}
