"use client";

import { useState } from "react";
import { filaExcelDe, indiceDeFilaExcel } from "@/lib/modulos/filas-excel";

/**
 * Campo de fila (encabezado o primera fila de datos) con el número de fila que se ve en Excel,
 * contando las filas vacías. Por dentro el mapeo guarda la fila de la grilla
 * (`src/lib/modulos/filas-excel.ts`), así que lo guardado antes no cambia.
 */
export function CampoFilaExcel({
  etiqueta,
  indice,
  filasExcel,
  modo,
  onCambiar,
}: {
  etiqueta: string;
  /** Fila de la grilla (1-based) que tiene hoy el mapeo. */
  indice: number;
  filasExcel: readonly number[] | undefined;
  /** «exacta»: el encabezado no puede ser una fila vacía. «siguiente»: si la fila está vacía, la siguiente con datos. */
  modo: "exacta" | "siguiente";
  onCambiar: (indice: number) => void;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tono: "error" | "nota"; texto: string } | null>(null);
  const filaExcel = filaExcelDe(filasExcel, indice);
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-medium text-ink-600">{etiqueta} <span className="font-normal text-ink-400">· como en Excel</span></span>
      <input
        type="number"
        min={1}
        inputMode="numeric"
        value={texto ?? String(filaExcel)}
        aria-invalid={aviso?.tono === "error" || undefined}
        onChange={(e) => {
          const valor = e.target.value;
          setTexto(valor);
          if (valor.trim() === "") {
            setAviso(null);
            return;
          }
          const escrita = Number(valor);
          const resultado = indiceDeFilaExcel(filasExcel, escrita, modo);
          if (!resultado.ok) {
            setAviso({ tono: "error", texto: resultado.motivo });
            return;
          }
          setAviso(resultado.filaExcel !== escrita
            ? { tono: "nota", texto: `La fila ${escrita} está vacía: los datos empiezan en la ${resultado.filaExcel}.` }
            : null);
          onCambiar(resultado.indice);
        }}
        onBlur={() => setTexto(null)}
        className={`w-full rounded-md border bg-white px-2.5 py-1.5 tabular-nums text-ink-700 outline-none focus:border-blue-400 ${aviso?.tono === "error" ? "border-err-500" : "border-ink-200"}`}
      />
      {aviso && (
        <span className={`text-[11px] leading-snug ${aviso.tono === "error" ? "text-err-700" : "text-ink-500"}`}>{aviso.texto}</span>
      )}
    </label>
  );
}
