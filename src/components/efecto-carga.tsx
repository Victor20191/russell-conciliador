// Qué hace cada novedad de un borrador (módulos y balance) con la carga, dicho en el propio aviso:
// el color solo no alcanza (un aviso magenta parecía un bloqueo aunque no lo fuera).
// - «bloquea»: el botón de cargar no deja seguir hasta resolverlo (lo valida también el servidor).
// - «comentario»: bloquea hasta que se escriba el comentario que pide; «comentado», cuando ya está.
// - «informativa»: se puede cargar igual; es para revisar.
// - «cierre»: se puede cargar igual, pero para cerrar se pide algo (un comentario o una aprobación
//   en Novedades, o resolver la inconsistencia), que el texto del aviso explica.

export type EfectoEnCarga = "bloquea" | "comentario" | "comentado" | "informativa" | "cierre";

export const ROTULO_EFECTO_CARGA: Record<EfectoEnCarga, string> = {
  bloquea: "Bloquea la carga",
  comentario: "Bloquea la carga hasta comentarlo",
  comentado: "Comentado · ya no bloquea la carga",
  informativa: "Informativa · no bloquea la carga",
  cierre: "No bloquea la carga · se atiende al cerrar",
};

const TONO: Record<EfectoEnCarga, string> = {
  bloquea: "border-err-700 bg-err-700 text-white",
  comentario: "border-err-700 bg-err-700 text-white",
  comentado: "border-ok-700 bg-ok-100 text-ok-700",
  informativa: "border-current bg-white",
  cierre: "border-current bg-white",
};

/**
 * Etiqueta al inicio de un aviso de un borrador: si impide o no cargarlo. `alineacion`: en un aviso
 * en columna va arriba («self-start», para que no se estire); en una fila, centrada.
 */
export function EfectoCarga({ efecto, alineacion = "self-start" }: { efecto: EfectoEnCarga; alineacion?: "self-start" | "self-center" }) {
  return (
    <span
      className={`mr-1.5 inline-flex w-fit max-w-full ${alineacion} rounded-full border px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide ${TONO[efecto]}`}
    >
      {ROTULO_EFECTO_CARGA[efecto]}
    </span>
  );
}
