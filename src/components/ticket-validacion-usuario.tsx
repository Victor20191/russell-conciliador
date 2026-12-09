"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { responderValidacionTicket } from "@/app/actions/soporte";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { notifyActionState } from "@/lib/client-notifications";
import { fmtDateTime } from "@/lib/format";
import { MIN_MOTIVO_REAPERTURA, type DecisionValidacion } from "@/lib/soporte-validacion";

/**
 * Lo que ve QUIEN REPORTÓ una novedad en «Validación del usuario»: Xentria la
 * solucionó y le toca probarla. «Sí, funciona» la pasa a «Resuelto» (con un
 * comentario opcional) y «No, sigue fallando» a «Reabierto», pidiendo qué pasó.
 * La regla vive en `responderValidacionTicket`; aquí solo se pregunta.
 *
 * Es ámbar («Requiere acción») porque se resuelve aquí mismo con una respuesta.
 * Lo usan el modal de `/reportes` y la página `/reportes/[id]`.
 */
export default function TicketValidacionUsuario({
  ticketId,
  code,
  venceEl,
  onRespondido,
}: {
  ticketId: number;
  code: string;
  /** Cuándo se da por resuelta si no responde (ISO). */
  venceEl: string | null;
  /** El modal no navega: recarga su detalle cuando la novedad cambia de estado. */
  onRespondido?: () => void;
}) {
  const router = useRouter();
  const [decision, setDecision] = useState<DecisionValidacion | null>(null);
  const [state, action, pending] = useActionState(responderValidacionTicket, undefined);
  const procesado = useRef<typeof state>(undefined);
  const decisionEnviada = useRef<DecisionValidacion | null>(null);

  useEffect(() => {
    if (!state || procesado.current === state) return;
    procesado.current = state;
    const funciona = decisionEnviada.current === "funciona";
    notifyActionState(state, {
      success: funciona
        ? `${code} quedó resuelta. Gracias por confirmarlo.`
        : `${code} se reabrió. Xentria verá lo que contaste.`,
      error: "No se pudo guardar tu respuesta.",
    });
    if (state.ok) {
      router.refresh();
      onRespondido?.();
    }
  }, [state, code, router, onRespondido]);

  const reabrir = decision === "no_funciona";

  return (
    <Alerta
      nivel="accion"
      rotulo="Te toca validar"
      titulo="Xentria solucionó esta novedad. ¿Ya la probaste?"
      className="mt-4"
    >
      <p className="text-[12px] text-ink-600">
        Lee la respuesta de Xentria en el hilo y pruébala en la plataforma.
        {venceEl ? ` Si no respondes antes del ${fmtDateTime(venceEl)}, se dará por resuelta.` : ""}
      </p>

      {decision === null ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDecision("funciona")}
            className="rounded-md bg-navy-700 px-3.5 py-2 text-[12.5px] font-semibold text-white transition hover:bg-navy-600"
          >
            Sí, funciona
          </button>
          <button
            type="button"
            onClick={() => setDecision("no_funciona")}
            className="rounded-md border border-err-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-err-700 transition hover:bg-err-100"
          >
            No, sigue fallando
          </button>
        </div>
      ) : (
        <form
          action={(datos) => {
            decisionEnviada.current = decision;
            action(datos);
          }}
          className="mt-3"
        >
          <input type="hidden" name="ticketId" value={ticketId} />
          <input type="hidden" name="decision" value={decision} />
          <label htmlFor={`validacion-${ticketId}`} className="block text-[11.5px] font-semibold text-ink-700">
            {reabrir ? "¿Qué pasó o qué no salió bien?" : "¿Quieres dejarle un comentario a Xentria? (opcional)"}
          </label>
          <textarea
            id={`validacion-${ticketId}`}
            name="comentario"
            rows={3}
            required={reabrir}
            minLength={reabrir ? MIN_MOTIVO_REAPERTURA : undefined}
            maxLength={5000}
            autoFocus
            placeholder={
              reabrir
                ? "Cuenta qué hiciste al probarla y qué resultado obtuviste…"
                : "Por ejemplo: ya cargué el archivo y salió bien."
            }
            className="mt-1.5 w-full resize-y rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[13px] leading-5 text-ink-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          {state?.errors?.comentario?.[0] && (
            <p className="mt-1.5 text-xs text-err-700">{state.errors.comentario[0]}</p>
          )}
          {state?.message && !state.ok && <p className="mt-1.5 text-xs text-err-700">{state.message}</p>}
          <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setDecision(null)}
              className="rounded-md border border-ink-200 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-ink-600 transition hover:bg-ink-50 disabled:opacity-60"
            >
              Volver
            </button>
            <button
              type="submit"
              disabled={pending}
              className={`rounded-md px-3.5 py-2 text-[12.5px] font-semibold text-white transition disabled:opacity-60 ${
                reabrir ? "bg-err-700 hover:bg-err-600" : "bg-navy-700 hover:bg-navy-600"
              }`}
            >
              {pending ? (
                <EstadoProcesando>Guardando</EstadoProcesando>
              ) : reabrir ? (
                "Reabrir la novedad"
              ) : (
                "Confirmar que funciona"
              )}
            </button>
          </div>
        </form>
      )}
    </Alerta>
  );
}

/**
 * Lo que ven los demás (Xentria incluida) de una novedad en «Validación del
 * usuario»: a quién le toca y cuándo se da por resuelta. Azul claro: solo informa.
 */
export function AvisoValidacionPendiente({ venceEl, className = "mt-4" }: { venceEl: string | null; className?: string }) {
  return (
    <Alerta nivel="informativa" titulo="Esperando la validación de quien la reportó" className={className}>
      <p className="text-[12px] text-ink-600">
        Debe probarla y confirmar si funciona o reabrirla.
        {venceEl ? ` Si no responde antes del ${fmtDateTime(venceEl)}, pasa sola a «Resuelto».` : ""}
      </p>
    </Alerta>
  );
}
