// Ayuda en pantalla — significado de los colores de las alertas, igual en todas las fichas.
// Los rótulos y significados salen de la única fuente (`src/lib/alertas/nivel.ts`).
import { NIVELES_ALERTA, ROTULO_NIVEL, SIGNIFICADO_NIVEL, type NivelAlerta } from "@/lib/alertas/nivel";
import type { EstadoAyuda } from "./tipos";

const COLOR_NIVEL: Record<NivelAlerta, string> = {
  informativa: "azul claro",
  accion: "ámbar",
  bloquea: "magenta",
  resuelta: "verde",
};

export const ESTADOS_ALERTAS: readonly EstadoAyuda[] = NIVELES_ALERTA.map((n) => ({
  etiqueta: `Alerta en ${COLOR_NIVEL[n]} · ${ROTULO_NIVEL[n]}`,
  significado: SIGNIFICADO_NIVEL[n],
}));
