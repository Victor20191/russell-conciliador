"use client";

// «Probar variantes (Beta)»: bajo el semáforo, cuando el mapeo no queda listo. El sistema prueba otras
// lecturas del mismo archivo y muestra las que sí coinciden, con lo que cambia en cada una; si ninguna
// sirve, dice de dónde sale la diferencia. No guarda nada: «Usar esta variante» llena el mapeo.
import { useState, useTransition } from "react";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui";
import { notifyError } from "@/lib/client-notifications";
import type { NivelAlerta } from "@/lib/alertas/nivel";
import type { VeredictoMapeo } from "@/lib/modulos/extraccion/diagnostico-mapeo";
import type { ExplicacionMapeo } from "@/lib/modulos/patrones/explicar-diferencia";
import type { LecturaVista, VarianteMapeoVista, VariantesMapeoVista } from "@/lib/modulos/patrones/variantes-mapeo-vista";

const VEREDICTO: Record<VeredictoMapeo, { nivel: NivelAlerta; rotulo: string }> = {
  listo: { nivel: "resuelta", rotulo: "Coincide" },
  confirmar: { nivel: "accion", rotulo: "Por confirmar" },
  falta: { nivel: "bloquea", rotulo: "Falta esto" },
};

const TITULO_EXPLICACION: Record<ExplicacionMapeo["causa"], string> = {
  archivo: "Otro mapeo no lo arregla: viene del archivo",
  lectura: "Ninguna variante quedó mejor, pero sabemos qué revisar",
  sin_resolver: "No encontramos una lectura que lo deje mejor",
};

const pesos = (v: number): string => `${v < 0 ? "−" : ""}$ ${Math.abs(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;
const cifras = ({ filas, total }: LecturaVista): string =>
  filas > 0 ? `${pesos(total)} en ${filas.toLocaleString("es-CO")} ${filas === 1 ? "fila" : "filas"}` : "ninguna fila suma";

export function VariantesMapeoPanel({
  ocupado,
  puedeCambiarHoja,
  buscar,
  onUsar,
}: {
  ocupado: boolean;
  puedeCambiarHoja: boolean;
  /** `null`: no había archivo y ya se avisó. */
  buscar: () => Promise<{ ok: true; prueba: VariantesMapeoVista } | { ok: false; message: string } | null>;
  onUsar: (variante: VarianteMapeoVista) => void;
}) {
  const [prueba, setPrueba] = useState<VariantesMapeoVista | null>(null);
  const [buscando, startBuscar] = useTransition();

  const probar = () => startBuscar(async () => {
    const r = await buscar();
    if (!r) return;
    if (!r.ok) { notifyError(r.message); return; }
    setPrueba(r.prueba);
  });

  return (
    <section aria-label="Probar variantes" className="flex flex-col gap-2.5 rounded-md border border-ink-150 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-700">
          <Icon name="sliders" size={13} /> Probar variantes
          <Chip label="Beta" tone="ai" />
        </span>
        <button
          type="button"
          onClick={probar}
          disabled={buscando || ocupado}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-navy-700 px-3 py-1.5 text-[12px] font-semibold text-navy-700 hover:bg-blue-50 disabled:opacity-60"
        >
          <Icon name="play" size={12} /> {buscando ? "Probando variantes…" : prueba ? "Probar de nuevo" : "Probar variantes"}
        </button>
      </div>

      {!prueba && (
        <p className="text-[11.5px] leading-snug text-ink-500">
          Busca otras formas de leer este archivo —hoja, títulos, columnas, totales, NIT— y muestra las que coinciden con lo que
          el archivo trae. Puede tardar hasta 20 segundos. Sin IA y sin guardar nada.
        </p>
      )}

      {prueba && (
        <>
          <p className="text-[11.5px] leading-snug text-ink-600">
            Con el mapeo de ahora: <span className="font-semibold tabular-nums">{cifras(prueba.actual)}</span>.
            {prueba.variantes.length > 1 && " Hay más de una lectura posible: elige la que corresponde a este archivo."}
          </p>

          {prueba.variantes.length > 0 && (
            <ul className="flex flex-col gap-2">
              {prueba.variantes.map((v) => (
                <li key={v.id} className="flex flex-col gap-1.5 rounded-md border border-ink-150 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <RotuloNivel nivel={VEREDICTO[v.veredicto].nivel} rotulo={VEREDICTO[v.veredicto].rotulo} />
                    <span className="text-[12px] font-semibold tabular-nums text-ink-800">{cifras(v)}</span>
                    {(!v.cambiaHoja || puedeCambiarHoja) && (
                      <button
                        type="button"
                        onClick={() => onUsar(v)}
                        disabled={buscando || ocupado}
                        className="ml-auto whitespace-nowrap rounded-md bg-navy-700 px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
                      >
                        Usar esta variante
                      </button>
                    )}
                  </div>
                  <ul className="list-disc pl-5 text-[11.5px] leading-relaxed text-ink-700">
                    {v.cambios.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                  {v.coincide.length > 0 && <p className="text-[11.5px] leading-snug text-ink-500">Coincide: {v.coincide.join(" · ")}.</p>}
                  {v.pendiente.map((p) => <p key={p} className="text-[11.5px] leading-snug text-ink-600">Queda por revisar: {p}</p>)}
                  {v.cambiaHoja && !puedeCambiarHoja && (
                    <p className="text-[11.5px] leading-snug text-ink-600">Para usarla, elige la hoja «{v.hoja.trim()}» en los ajustes de columnas y filas.</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {prueba.explicacion && (
            <Alerta nivel="informativa" titulo={TITULO_EXPLICACION[prueba.explicacion.causa]}>
              {prueba.explicacion.hallazgos.length === 1 ? prueba.explicacion.hallazgos[0] : (
                <ul className="list-disc pl-4">{prueba.explicacion.hallazgos.map((h) => <li key={h}>{h}</li>)}</ul>
              )}
            </Alerta>
          )}

          <p className="text-[11px] leading-snug text-ink-500">
            {prueba.lecturas.toLocaleString("es-CO")} {prueba.lecturas === 1 ? "lectura" : "lecturas"} en {prueba.segundos.toLocaleString("es-CO", { maximumFractionDigits: 1 })} s.
            {prueba.descartadas > 0 && ` ${prueba.descartadas === 1 ? "Una se descartó" : `${prueba.descartadas.toLocaleString("es-CO")} se descartaron`}: coincidía${prueba.descartadas === 1 ? "" : "n"} por dejar de leer filas o por sumar lo que no es.`}
            {prueba.agotada && " Se acabó el tiempo: puede haber otras que no alcanzamos a probar."}
          </p>
        </>
      )}
    </section>
  );
}
