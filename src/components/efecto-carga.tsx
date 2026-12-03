// Qué hace cada novedad de un borrador (módulos y balance) con la carga, dicho en el propio aviso:
// el color solo no alcanza (un aviso magenta parecía un bloqueo aunque no lo fuera).
// - «bloquea»: el botón de cargar no deja seguir hasta resolverlo (lo valida también el servidor).
// - «comentario»: bloquea hasta que se escriba el comentario que pide; «comentado», cuando ya está.
// - «responder»: no deja cargar hasta responder ahí mismo una pregunta.
// - «informativa»: se puede cargar igual; es para revisar.
// - «cierre»: se puede cargar igual, pero para cerrar se pide algo (un comentario o una aprobación
//   en Novedades, o resolver la inconsistencia), que el texto del aviso explica.

// El color es el del nivel de la alerta (`src/lib/alertas/nivel.ts`): lo que se comenta o se atiende
// al cerrar es «acción» (ámbar), no bloqueo.
import { CLASES_NIVEL, nivelDeEfectoCarga } from "@/lib/alertas/nivel";

export type EfectoEnCarga = "bloquea" | "responder" | "comentario" | "comentado" | "informativa" | "cierre";

export const ROTULO_EFECTO_CARGA: Record<EfectoEnCarga, string> = {
  bloquea: "Bloquea la carga",
  responder: "Bloquea la carga hasta responder",
  comentario: "Bloquea la carga hasta comentarlo",
  comentado: "Comentado · ya no bloquea la carga",
  informativa: "Informativa · no bloquea la carga",
  cierre: "No bloquea la carga · se atiende al cerrar",
};

/**
 * Etiqueta al inicio de un aviso de un borrador: si impide o no cargarlo. `alineacion`: en un aviso
 * en columna va arriba («self-start», para que no se estire); en una fila, centrada.
 */
export function EfectoCarga({ efecto, alineacion = "self-start" }: { efecto: EfectoEnCarga; alineacion?: "self-start" | "self-center" }) {
  return (
    <span
      className={`mr-1.5 inline-flex w-fit max-w-full ${alineacion} rounded-full border px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide ${CLASES_NIVEL[nivelDeEfectoCarga(efecto)].pildora}`}
    >
      {ROTULO_EFECTO_CARGA[efecto]}
    </span>
  );
}
