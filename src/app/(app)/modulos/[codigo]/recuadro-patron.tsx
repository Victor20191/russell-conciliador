"use client";

import type { AnalisisModulo } from "@/app/actions/modulos-datos";
import { DescripcionVersion, hayDescripcion } from "./descripcion-version";
import { TotalDeVersion, type TotalesPorVersion } from "./totales-version";

/**
 * El patrón con que se lee el archivo: su versión, la coincidencia, en palabras qué lee y, si es la
 * única versión que coincide, el total que da el archivo leído con ella (con varias, va en la lista).
 */
export function RecuadroPatron({
  aplicativo,
  coincidencia,
  texto,
  totales,
}: {
  aplicativo: string | undefined;
  coincidencia: NonNullable<AnalisisModulo["coincidencia"]>;
  texto: string;
  totales?: TotalesPorVersion;
}) {
  return (
    <div className="rounded-md border border-ok-500 bg-ok-100 px-3 py-2.5 text-ok-700">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold">
            Patrón {aplicativo} · versión {coincidencia.version} · {coincidencia.porcentaje} % de coincidencia
          </p>
          <p className="mt-0.5 text-[11.5px] leading-snug">
            {texto}
            {coincidencia.estado !== "aprobada" ? " Es una versión pendiente de aprobación: por ahora solo sirve para este cliente." : ""}
          </p>
        </div>
        {totales && (
          <span className="shrink-0 text-right">
            <TotalDeVersion total={totales.totales.get(coincidencia.versionId)} calculando={totales.calculando} />
          </span>
        )}
      </div>
      {hayDescripcion(coincidencia.contenido, coincidencia.resumen) && (
        <div className="mt-2 rounded-md border border-ok-500 bg-white px-2.5 py-2">
          <p className="mb-1 text-[11px] font-semibold text-ink-600">Qué lee esta versión</p>
          <DescripcionVersion contenido={coincidencia.contenido} resumen={coincidencia.resumen} />
        </div>
      )}
    </div>
  );
}
