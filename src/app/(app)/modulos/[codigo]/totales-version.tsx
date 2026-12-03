"use client";

// Cuando el archivo coincide con varias versiones del patrón, la carga muestra junto a cada una el
// total que daría con ella y lo respondido hasta ahora. Lo calcula el servidor con la misma lectura
// de «Crear borrador» y cambia con las respuestas (qué trae el archivo, los signos, la TRM…).
import { useCallback, useEffect, useRef, useState } from "react";
import { totalesPorVersionCarga } from "@/app/actions/modulos-datos";
import { fmtContable, fmtNum } from "@/lib/format";
import type { TotalVersion } from "@/lib/modulos/patrones/total-version";

/** Lo que se lee: el original ya recibido, las versiones que coinciden y las respuestas de la carga. */
export type SolicitudTotales = {
  moduloCodigo: string;
  clienteId: number;
  erpId: number;
  recepcionLoteId: string;
  /** Hoja que se está leyendo: la celda del total solo vale en ella. */
  hoja: string;
  anexoEncabezadoId: number | null;
  versiones: { versionId: number; hoja: string }[];
  respuestas: Record<string, string>;
};

export type TotalesPorVersion = {
  /** Solo los que valen para las respuestas de ahora. */
  totales: ReadonlyMap<number, TotalVersion>;
  calculando: boolean;
  error: string | null;
  /** Archivo grande: se calcula si se pide. */
  aPedido: boolean;
  calcular: () => void;
};

/** Pausa tras cambiar una respuesta: escribir la TRM no pide una lectura por cada tecla. */
const ESPERA_MS = 600;
const ERROR_TOTALES = "No se pudieron calcular los totales.";

function formulario(s: SolicitudTotales, versiones: SolicitudTotales["versiones"]): FormData {
  const fd = new FormData();
  for (const [clave, valor] of Object.entries(s.respuestas)) fd.set(clave, valor);
  fd.set("moduloCodigo", s.moduloCodigo);
  fd.set("clienteId", String(s.clienteId));
  fd.set("erpId", String(s.erpId));
  fd.set("recepcionLoteId", s.recepcionLoteId);
  fd.set("hoja", s.hoja);
  if (s.anexoEncabezadoId != null) fd.set("anexoEncabezadoId", String(s.anexoEncabezadoId));
  fd.set("versiones", JSON.stringify(versiones));
  return fd;
}

export function useTotalesPorVersion(solicitud: SolicitudTotales | null, automatico: boolean): TotalesPorVersion {
  // La solicitud completa es su propia firma: un resultado vale mientras no cambie nada de ella.
  const firma = solicitud ? JSON.stringify(solicitud) : null;
  const [resultado, setResultado] = useState<{ firma: string; totales: TotalVersion[]; error: string | null } | null>(null);
  const [enCurso, setEnCurso] = useState<string | null>(null);
  // Una lectura a la vez: si mientras tanto cambia una respuesta, sigue solo con lo último.
  const corriendo = useRef(false);
  const cola = useRef<{ firma: string; deUnaEnUna: boolean } | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      cola.current = null;
    };
  }, []);

  const pedir = useCallback(async (pedida: string, deUnaEnUna: boolean) => {
    cola.current = { firma: pedida, deUnaEnUna };
    if (corriendo.current) return;
    corriendo.current = true;
    while (cola.current && vivo.current) {
      const { firma: actual, deUnaEnUna: porVersion }: { firma: string; deUnaEnUna: boolean } = cola.current;
      cola.current = null;
      setEnCurso(actual);
      const s = JSON.parse(actual) as SolicitudTotales;
      const totales: TotalVersion[] = [];
      try {
        for (const grupo of porVersion ? s.versiones.map((v) => [v]) : [s.versiones]) {
          const r = await totalesPorVersionCarga(formulario(s, grupo));
          if (r.ok) totales.push(...r.totales);
          setResultado({ firma: actual, totales: [...totales], error: r.ok ? null : r.message });
          if (!r.ok || cola.current || !vivo.current) break;
        }
      } catch {
        setResultado({ firma: actual, totales, error: ERROR_TOTALES });
      }
    }
    corriendo.current = false;
    setEnCurso(null);
  }, []);

  const yaCalculado = firma != null && resultado?.firma === firma;
  useEffect(() => {
    if (firma == null || !automatico || yaCalculado) return;
    const espera = setTimeout(() => void pedir(firma, false), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [firma, automatico, yaCalculado, pedir]);

  const vigente = yaCalculado ? resultado : null;
  return {
    totales: new Map((vigente?.totales ?? []).map((t) => [t.versionId, t])),
    // En un archivo chico se calcula solo: desde que cambia algo hasta que responde, se está calculando.
    calculando: firma != null && (enCurso === firma || (automatico && vigente == null)),
    error: vigente?.error ?? null,
    aPedido: !automatico,
    calcular: () => {
      if (firma != null) void pedir(firma, true);
    },
  };
}

/** El total de una versión, junto a su nombre. */
export function TotalDeVersion({ total, calculando }: { total: TotalVersion | undefined; calculando: boolean }) {
  if (!total) return calculando ? <span className="block text-[11px] text-ink-400">Calculando…</span> : null;
  if (!total.ok) {
    return (
      <span className="block max-w-[150px] text-[10.5px] leading-snug text-warn-700">
        <span className="font-semibold">Sin total.</span> {total.motivo}
      </span>
    );
  }
  return (
    <span className="block leading-snug">
      <span className="block whitespace-nowrap text-[12px] font-semibold tabular-nums text-ink-800">{fmtContable(total.total)}</span>
      <span className="block text-[10.5px] text-ink-500">{fmtNum(total.filas)} {total.filas === 1 ? "fila" : "filas"}</span>
      {total.archivo && (
        <span
          className={`block max-w-[150px] text-[10.5px] ${total.archivo.cuadra ? "text-ok-700" : "font-semibold text-warn-700"}`}
          title={`Total del archivo: ${fmtContable(total.archivo.total)} (fila ${total.archivo.filaNum} del Excel)`}
        >
          {total.archivo.cuadra
            ? "Cuadra con el total del archivo"
            : `Difiere en ${fmtContable(Math.abs(total.archivo.diferencia))} del total del archivo`}
        </span>
      )}
    </span>
  );
}

/** Debajo de la lista: el botón de los archivos grandes y si los totales aún pueden cambiar. */
export function NotaTotalesVersion({ estado, filasArchivo }: { estado: TotalesPorVersion; filasArchivo: number | undefined }) {
  const provisional = [...estado.totales.values()].some((t) => t.ok && t.provisional);
  return (
    <>
      {estado.error && <p className="text-[11px] font-semibold leading-snug text-err-700">{estado.error}</p>}
      {estado.aPedido && estado.totales.size === 0 && (
        <p className="flex flex-wrap items-center gap-2 text-[11px] leading-snug text-blue-700">
          <button
            type="button"
            onClick={estado.calcular}
            disabled={estado.calculando}
            className="rounded-md border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-200 disabled:opacity-60"
          >
            {estado.calculando ? "Calculando…" : "Calcular totales"}
          </button>
          Muestra el total que daría cada versión.{filasArchivo != null ? ` El archivo tiene ${fmtNum(filasArchivo)} filas: puede tardar.` : ""}
        </p>
      )}
      {provisional && (
        <p className="text-[11px] leading-snug text-blue-700">
          Los totales salen de lo que llevas respondido: pueden cambiar al completar las preguntas de abajo.
        </p>
      )}
    </>
  );
}
