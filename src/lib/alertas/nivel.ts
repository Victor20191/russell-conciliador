// Niveles de las alertas de toda la plataforma (Balance, Módulos e Impuestos) — puro, sin BD.
//
// El color de una alerta dice qué tiene que hacer quien la lee (`docs/alertas-niveles.md`):
//   - «informativa» (azul claro): se lee; no hay que hacer nada.
//   - «accion» (ámbar): se resuelve AQUÍ MISMO con una marca, un comentario o una aprobación.
//   - «bloquea» (magenta): hay que corregir el dato, recargar el archivo o ir a otra pantalla.
//   - «resuelta» (verde): ya se atendió.
// La frontera entre «accion» y «bloquea» es CÓMO se resuelve, no si impide avanzar: una marca
// pendiente impide cerrar, pero se resuelve aquí mismo, así que es «accion».
// Este archivo es la única fuente de la correspondencia nivel → color; el dibujo está en
// `src/components/alerta.tsx`. El color nunca va solo: lo acompañan un ícono y un rótulo.
import type { IconName } from "@/components/icons";
import type { EfectoEnCarga } from "@/components/efecto-carga";

export type NivelAlerta = "informativa" | "accion" | "bloquea" | "resuelta";

export const NIVELES_ALERTA: readonly NivelAlerta[] = ["informativa", "accion", "bloquea", "resuelta"];

export const ROTULO_NIVEL: Record<NivelAlerta, string> = {
  informativa: "Informativa",
  accion: "Requiere acción",
  bloquea: "Bloquea",
  resuelta: "Atendida",
};

/** Qué tiene que hacer quien la lee: el texto de la leyenda. */
export const SIGNIFICADO_NIVEL: Record<NivelAlerta, string> = {
  informativa: "Solo para saber. No tienes que hacer nada.",
  accion: "Se resuelve aquí mismo con una marca, un comentario o una aprobación.",
  bloquea: "No se puede seguir hasta corregir el dato, recargar el archivo o ir a otra pantalla.",
  resuelta: "Ya se marcó, se comentó o se aprobó.",
};

export const ICONO_NIVEL: Record<NivelAlerta, IconName> = {
  informativa: "info",
  accion: "edit",
  bloquea: "alerta",
  resuelta: "check",
};

export type ClasesNivel = {
  /** Fondo y borde de la caja. */
  caja: string;
  /** Borde izquierdo grueso, al 100 % del color del nivel. */
  franja: string;
  /** Color del título y del ícono (siempre legible sobre el fondo de la caja). */
  acento: string;
  /** Píldora del rótulo. */
  pildora: string;
};

export const CLASES_NIVEL: Record<NivelAlerta, ClasesNivel> = {
  informativa: {
    caja: "border-info-300 bg-info-100",
    franja: "border-l-info-500",
    acento: "text-info-700",
    pildora: "border-info-500 bg-white text-info-700",
  },
  accion: {
    caja: "border-warn-300 bg-warn-100",
    franja: "border-l-warn-500",
    acento: "text-warn-700",
    pildora: "border-warn-500 bg-warn-500 text-warn-700",
  },
  bloquea: {
    caja: "border-err-300 bg-err-100",
    franja: "border-l-err-500",
    acento: "text-err-700",
    // Con el texto blanco, la admiración del ícono toma el magenta del fondo: en blanco no se vería.
    pildora: "border-err-700 bg-err-700 text-white [--icono-hueco:var(--color-err-700)]",
  },
  resuelta: {
    caja: "border-ok-300 bg-ok-100",
    franja: "border-l-ok-500",
    acento: "text-ok-700",
    pildora: "border-ok-500 bg-white text-ok-700",
  },
};

const NIVEL_DE_EFECTO: Record<EfectoEnCarga, NivelAlerta> = {
  bloquea: "bloquea",
  responder: "accion",
  comentario: "accion",
  comentado: "resuelta",
  informativa: "informativa",
  cierre: "accion",
};

/** Nivel de una novedad de borrador según su efecto en la carga. */
export function nivelDeEfectoCarga(efecto: EfectoEnCarga): NivelAlerta {
  return NIVEL_DE_EFECTO[efecto];
}
