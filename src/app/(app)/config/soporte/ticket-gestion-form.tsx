"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { gestionarTicket } from "@/app/actions/soporte";
import { EstadoProcesando } from "@/components/estado-procesando";
import { notifyActionState } from "@/lib/client-notifications";
import {
  DIAS_VALIDACION_USUARIO,
  ESTADO_TICKET_CERRADO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_VALIDACION_USUARIO,
  ESTADOS_TICKET,
  ETIQUETA_ESTADO_TICKET,
  requiereSolucion,
  type EstadoTicket,
} from "@/lib/soporte-estados";

/**
 * La ÚNICA caja de gestión del ticket: lo que Xentria le escribe a quien reportó
 * y el estado en que queda, en un solo envío al pie del hilo.
 *
 * Antes eran dos formularios —«Enviar mensaje» bajo el historial y «Respuesta /
 * solución» en un panel lateral— con dos cajas de texto que hacían lo mismo a
 * ojos de quien gestiona. La distinción real no era «mensaje vs. respuesta»,
 * sino la transición de estado: por eso ahora hay un solo texto y el destino lo
 * decide el selector (`gestionarTicket` aplica la misma regla en el servidor).
 *
 * Se reutiliza TAL CUAL (mismo componente y misma Server Action) en el modal de
 * `/reportes` y en `/reportes/[id]` («Ayuda»): gestionar un ticket ya no exige
 * saltar a `/config/soporte`. `navegarAlCerrar` (por defecto `true`, el
 * comportamiento histórico de esta pantalla) es lo único que cambia entre los
 * dos contextos; `alActualizar` es un callback extra para quien —como el
 * modal— necesita refrescar SU PROPIO estado local además de la página.
 */
export default function TicketGestionForm({
  ticket,
  navegarAlCerrar = true,
  alActualizar,
}: {
  ticket: {
    id: number;
    code: string;
    status: string;
    tieneRespuesta: boolean;
    updatedAt: string;
    /** Novedad pública (sin cuenta): no se ofrece «Validación del usuario» porque nadie podría responderla. */
    publica?: boolean;
  };
  /** `false` en `/reportes` y su modal: gestionar nunca saca de Ayuda. */
  navegarAlCerrar?: boolean;
  /** El modal de `/reportes` no es una página RSC que se refresque sola: este
   * callback le permite recargar el detalle que tiene en memoria. */
  alActualizar?: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(gestionarTicket, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const respuestaProcesada = useRef<typeof state>(undefined);
  const estadoActual = (ESTADOS_TICKET as readonly string[]).includes(ticket.status)
    ? (ticket.status as EstadoTicket)
    : "abierto";
  const [estadoSeleccionado, setEstadoSeleccionado] = useState<EstadoTicket>(estadoActual);

  // Re-sincroniza la selección cuando el servidor devuelve otro estado para el
  // ticket. Se ajusta durante el render (no en un efecto) para no encadenar un
  // segundo render con el valor viejo ya pintado.
  const [estadoPrevio, setEstadoPrevio] = useState<EstadoTicket>(estadoActual);
  if (estadoPrevio !== estadoActual) {
    setEstadoPrevio(estadoActual);
    setEstadoSeleccionado(estadoActual);
  }

  const cambiaEstado = estadoSeleccionado !== estadoActual;
  // El texto se convierte en la respuesta OFICIAL solo al resolver un ticket que
  // todavía no tiene una: una respuesta ya escrita nunca se reescribe.
  const esRespuesta = cambiaEstado && requiereSolucion(estadoSeleccionado) && !ticket.tieneRespuesta;
  const aValidacion = estadoSeleccionado === ESTADO_TICKET_VALIDACION_USUARIO;
  // Resolver una novedad que esperaba la validación es confirmarla en nombre de quien la reportó.
  const confirmaPorElUsuario =
    estadoActual === ESTADO_TICKET_VALIDACION_USUARIO && estadoSeleccionado === ESTADO_TICKET_RESUELTO;
  const estadosOfrecidos = ESTADOS_TICKET.filter(
    (estado) => !(ticket.publica && estado === ESTADO_TICKET_VALIDACION_USUARIO && estadoActual !== estado),
  );

  useEffect(() => {
    // Un resultado se procesa una sola vez: elegir otro estado después de
    // guardar no debe resetear el texto nuevo ni repetir la recarga del modal.
    if (!state || respuestaProcesada.current === state) return;
    respuestaProcesada.current = state;
    notifyActionState(state, {
      success: `Ticket ${ticket.code} actualizado.`,
      error: "No se pudo actualizar el ticket.",
    });
    if (state?.ok) {
      formRef.current?.reset();
      if (navegarAlCerrar && estadoSeleccionado === ESTADO_TICKET_CERRADO) {
        router.push("/config/soporte");
      }
      router.refresh();
      alActualizar?.();
    }
  }, [state, router, ticket.code, estadoSeleccionado, navegarAlCerrar, alActualizar]);

  return (
    <form ref={formRef} action={action} className="mt-4 border-t border-ink-100 pt-4">
      <input type="hidden" name="ticketId" value={ticket.id} />
      <input type="hidden" name="updatedAt" value={ticket.updatedAt} />

      <label htmlFor={`texto-${ticket.id}`} className="sr-only">
        Escribe la gestión del ticket {ticket.code}
      </label>
      <textarea
        id={`texto-${ticket.id}`}
        name="texto"
        rows={3}
        maxLength={5000}
        placeholder={
          esRespuesta
            ? aValidacion
              ? "Explica qué se corrigió y cómo probarlo: este texto queda como la respuesta oficial y quien la reportó lo usará para validar."
              : "Explica cómo se solucionó: este texto queda como la respuesta oficial del ticket."
            : "Responde a quien reportó la novedad, o deja constancia de algo que pasó después…"
        }
        className="w-full resize-y rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[13px] leading-5 text-ink-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      {state?.errors?.texto?.[0] && <p className="mt-1.5 text-xs text-err-700">{state.errors.texto[0]}</p>}

      <div className="mt-2.5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`status-${ticket.id}`}
            className="text-[11px] font-semibold uppercase tracking-wider text-ink-500"
          >
            Estado del ticket
          </label>
          <select
            id={`status-${ticket.id}`}
            name="status"
            value={estadoSeleccionado}
            onChange={(e) => setEstadoSeleccionado(e.target.value as EstadoTicket)}
            className="mt-1.5 block rounded-md border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          >
            {estadosOfrecidos.map((estado) => (
              <option key={estado} value={estado}>
                {ETIQUETA_ESTADO_TICKET[estado]}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 rounded-md bg-navy-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-navy-600 disabled:opacity-60"
        >
          {pending ? (
            <EstadoProcesando>Guardando</EstadoProcesando>
          ) : (
            "Guardar cambios"
          )}
        </button>
      </div>

      {state?.errors?.status?.[0] && <p className="mt-1.5 text-xs text-err-700">{state.errors.status[0]}</p>}
      {state?.message && !state.ok && <p className="mt-1.5 text-xs text-err-700">{state.message}</p>}

      <p className="mt-2 text-[11.5px] text-ink-500">
        {esRespuesta
          ? "Al pasar a «Validación del usuario» o a «Resuelto», el texto queda como la respuesta oficial y es obligatorio."
          : confirmaPorElUsuario
            ? "La das por resuelta en nombre de quien la reportó. Si no escribes nada, el hilo dirá que la confirmó Xentria."
            : aValidacion && cambiaEstado
              ? `Quien la reportó recibirá un aviso para probarla y confirmar si funciona; si no responde en ${DIAS_VALIDACION_USUARIO} días, pasa sola a «Resuelto».`
              : "Lo que escribas y el estado quedan visibles para quien reportó la novedad. Usa «Validación del usuario» cuando la solución esté lista para que la pruebe, y «En evaluación» cuando no sea una falla sino una mejora en estudio."}
      </p>
    </form>
  );
}
