"use client";

import { Icon } from "@/components/icons";
import type { CorteAbierto } from "@/lib/auditoria/reporte-ejecutivo/comparativo";
import { fmtCalendarDate, fmtDateTime } from "@/lib/format";

/** Día de calendario de un límite de período (AAAA-MM-DD en UTC, como lo arma `parseRangoReporte`). */
const dia = (instante: Date) => fmtCalendarDate(instante.toISOString().slice(0, 10));

/**
 * Aviso que se muestra ANTES de ver un reporte cuyo período no había terminado al generarlo: el
 * comparativo mide el período anterior solo hasta la misma hora de su último día, y por eso puede
 * mostrar menos operaciones que el tablero (que cuenta los días completos). Lo usan «Ver o
 * descargar» y «Enviar a la lista»; se acepta y entonces aparece el reporte.
 */
export function AvisoCorteAbierto({ aviso }: { aviso: CorteAbierto }) {
  const primero = dia(aviso.anterior.desde);
  const ultimo = dia(aviso.anterior.hasta);
  const unDia = primero === ultimo;
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-ink-700">
      <p
        role="status"
        className="flex items-start gap-2 rounded-md border border-warn-200 bg-warn-100 px-3 py-2 text-[12.5px] text-warn-700"
      >
        <Icon name="warn" size={14} className="mt-0.5 shrink-0" />
        <span>
          <strong>Ten en cuenta:</strong> el período del reporte todavía no había terminado cuando se generó.
        </span>
      </p>
      <p>
        Las cifras llegan hasta el <strong>{fmtDateTime(aviso.corte)}</strong>. Para que la comparación sea pareja,{" "}
        {unDia ? "el día anterior" : "el período anterior"} (<strong>{unDia ? ultimo : `${primero} al ${ultimo}`}</strong>)
        también se mide solo hasta la misma hora{unDia ? "" : " de su último día"}:{" "}
        <strong>{fmtDateTime(aviso.anterior.corte)}</strong>. Por eso {unDia ? "ese día" : "el período anterior"} puede
        mostrar menos operaciones que el tablero, que cuenta {unDia ? "el día completo" : "sus días completos"}.
      </p>
      <p className="text-[12px] text-ink-500">
        Para comparar períodos completos, elige uno que ya haya terminado; si ya terminó, vuelve a generarlo con
        «Actualizar con datos nuevos».
      </p>
    </div>
  );
}
