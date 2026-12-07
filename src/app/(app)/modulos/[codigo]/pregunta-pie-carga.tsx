"use client";

// «¿El archivo trae pie de página?» en la carga de los seis módulos.
//
// Los pies que la plataforma ya conoce (SIESA, SIIGO, SAP Business One, HGI…) se reconocen solos y
// la respuesta viene puesta. Uno nuevo lo ubica el analista en una celda: esa fila y las que repiten
// el texto en la misma columna no suman en este cargue, y los administradores reciben el aviso para
// agregarlo al reconocimiento automático. Sin esto, el lector de importes le quitaba las letras a
// «Procesado en: noviembre 26 2026 08:50» y sumaba 2.620.260.850 por cada columna de importe.
import { useState } from "react";
import { Alerta } from "@/components/alerta";
import { IconoEnTexto } from "@/components/icons";
import { fmtContable } from "@/lib/format";
import type { PieReconocido } from "@/lib/modulos/extraccion/pie-reporte";
import type { FilasTrasElTotal } from "@/lib/modulos/patrones/total-version";

/** Lo respondido: reconocido solo, no trae, o la celda de uno que no se reconoce. */
export type RespuestaPie =
  | { modo: "auto" }
  | { modo: "no" }
  | {
      modo: "si";
      /** Columna de la GRILLA (como la del total). */
      columna: number;
      /** La fila tal como se escribe. */
      fila: string;
      /** La celda leída del original; sin ella todavía no hay respuesta. */
      ubicada: { fila: number; texto: string; direccion: string } | null;
    };

/** La respuesta con que arranca cada análisis: la del pie reconocido, o ninguna. */
export function respuestaPieInicial(reconocidos: readonly PieReconocido[] | undefined): RespuestaPie | null {
  return reconocidos && reconocidos.length > 0 ? { modo: "auto" } : null;
}

/** ¿Falta responder? Devuelve el mensaje para «Crear borrador». */
export function faltaRespuestaPie(respuesta: RespuestaPie | null): string | null {
  if (respuesta == null) return "Indica si el archivo trae pie de página.";
  if (respuesta.modo === "si" && !respuesta.ubicada) return "Ubica la celda del pie de página: columna y fila.";
  return null;
}

export function PreguntaPieCarga({
  reconocidos,
  respuesta,
  onResponder,
  opcionesColumna,
  ubicando,
  onUbicar,
  trasElTotal,
}: {
  reconocidos: readonly PieReconocido[];
  respuesta: RespuestaPie | null;
  onResponder: (respuesta: RespuestaPie | null) => void;
  opcionesColumna: { index1: number; label: string }[];
  ubicando: boolean;
  /** Lee la celda en el original y, si sirve, deja la respuesta ubicada. */
  onUbicar: (columna: number, fila: number) => void;
  /** Filas que suman después del total del archivo, según la lectura de la versión elegida. */
  trasElTotal?: FilasTrasElTotal | null;
}) {
  const [errorFila, setErrorFila] = useState<string | null>(null);
  const hayReconocidos = reconocidos.length > 0;
  const manual = respuesta?.modo === "si" ? respuesta : null;
  const columnaPropuesta = opcionesColumna[0]?.index1 ?? 1;
  const marcarOtro = () => onResponder({ modo: "si", columna: columnaPropuesta, fila: "", ubicada: null });

  const ubicar = () => {
    if (!manual) return;
    const fila = Number(manual.fila);
    if (manual.columna < 1) { setErrorFila("Selecciona la columna donde está el pie."); return; }
    if (!Number.isInteger(fila) || fila < 1) { setErrorFila("Escribe un número de fila válido."); return; }
    setErrorFila(null);
    onUbicar(manual.columna, fila);
  };

  return (
    <div className={`flex flex-col gap-2 rounded-md border px-3 py-2.5 ${hayReconocidos && respuesta?.modo === "auto" ? "border-blue-300 bg-blue-100" : "border-ink-200 bg-white"}`}>
      <span className="text-[11px] font-medium text-ink-600">
        ¿El archivo trae pie de página? <span className="text-err-600">*</span>
      </span>

      {hayReconocidos && (
        <div className="flex flex-col gap-1 text-[12px] leading-snug text-ink-700">
          {reconocidos.map((p) => (
            <span key={`${p.fila}:${p.texto}`}>
              <span className="font-semibold">Sí:</span> «{p.texto}» (fila {p.fila}{p.veces > 1 ? `; se repite en ${p.veces} filas` : ""}), reconocido automáticamente.
            </span>
          ))}
          <span className="text-[11px] text-ink-500">Esas filas no suman: el borrador las muestra como «pie de página · no suma».</span>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿El archivo trae pie de página?">
        {hayReconocidos ? (
          <>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="pie-archivo" checked={respuesta?.modo === "auto"} onChange={() => onResponder({ modo: "auto" })} />
              Solo ese
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="pie-archivo" checked={manual != null} onChange={marcarOtro} />
              Trae además otro pie que no se reconoció
            </label>
          </>
        ) : (
          <>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="pie-archivo" checked={respuesta?.modo === "no"} onChange={() => onResponder({ modo: "no" })} />
              No trae pie de página
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="pie-archivo" checked={manual != null} onChange={marcarOtro} />
              Sí, ubicar la celda
            </label>
          </>
        )}
      </div>

      {manual && (
        <div className="flex flex-col gap-2">
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,14rem)_8rem_auto] sm:items-end">
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[10.5px] text-ink-500">Columna del texto del pie</span>
              <select
                aria-label="Columna del texto del pie de página"
                value={manual.columna}
                onChange={(e) => onResponder({ ...manual, columna: Number(e.target.value), ubicada: null })}
                className="w-full min-w-0 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400"
              >
                {opcionesColumna.map((o) => <option key={o.index1} value={o.index1}>{o.label}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[10.5px] text-ink-500">Fila de Excel</span>
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={manual.fila}
                onChange={(e) => onResponder({ ...manual, fila: e.target.value, ubicada: null })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    ubicar();
                  }
                }}
                placeholder="Ej.: 25"
                className="w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 tabular-nums text-[12px] text-ink-700 outline-none focus:border-blue-400"
              />
            </label>
            <button
              type="button"
              onClick={ubicar}
              disabled={ubicando || !manual.fila}
              className="justify-self-start rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[12px] font-semibold text-blue-800 hover:bg-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {ubicando ? "Ubicando…" : "Ubicar celda"}
            </button>
          </div>
          <span className="text-[11px] leading-snug text-ink-500">
            Escribe la fila de una de las hojas donde aparece el pie y pulsa «Ubicar celda». Esa fila y las que repiten el
            texto en la misma columna (con otro número de página u otra hora) no suman en este cargue. Los administradores
            reciben el aviso para que la plataforma lo reconozca sola en adelante.
          </span>
          {errorFila && <span className="text-[11px] font-semibold text-err-700"><IconoEnTexto name="warn" />{errorFila}</span>}
          {!manual.ubicada ? (
            <span className="text-[11px] font-semibold leading-snug text-err-700"><IconoEnTexto name="warn" />Ubica una celda con el texto del pie antes de crear el borrador.</span>
          ) : (
            <span className="rounded-md border border-ok-500 bg-ok-100 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-ok-700">
              {manual.ubicada.direccion} ubicada: «{manual.ubicada.texto}».
            </span>
          )}
        </div>
      )}

      {trasElTotal && trasElTotal.cantidad > 0 && (
        <Alerta nivel="accion" rotulo="Revisar" titulo="Filas que suman después del total">
          Después del total del archivo (fila {trasElTotal.filaTotal}) {trasElTotal.cantidad === 1 ? "suma 1 fila" : `suman ${trasElTotal.cantidad} filas`}{" "}
          (fila{trasElTotal.filas.length === 1 ? "" : "s"} {trasElTotal.filas.join(", ")}{trasElTotal.cantidad > trasElTotal.filas.length ? "…" : ""}) por {fmtContable(trasElTotal.valor)}.
          Si es un pie de página, ubícalo aquí: {hayReconocidos ? "«Trae además otro pie que no se reconoció»." : "«Sí, ubicar la celda»."}
        </Alerta>
      )}
    </div>
  );
}
