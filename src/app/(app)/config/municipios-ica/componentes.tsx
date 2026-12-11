"use client";

import { Alerta } from "@/components/alerta";
import type { ErrorImport } from "@/lib/import/maestros";

// Piezas que comparten las tres pestañas de Municipios ICA.

export const CLASE_BOTON =
  "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink-700 transition hover:bg-ink-50 disabled:opacity-60";
export const CLASE_BOTON_PRIMARIO =
  "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-navy-600 disabled:opacity-60";
export const CLASE_BOTON_PELIGRO =
  "rounded-md bg-err-600 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-err-400 disabled:opacity-60";
export const CLASE_BOTON_FILA = "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition disabled:opacity-60";
export const CLASE_FILTRO = "min-w-0 rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400";
export const CLASE_CAMPO = "w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400 focus:border-blue-400";
export const CLASE_ETIQUETA = "text-[11.5px] font-medium text-ink-600";
export const CLASE_ARCHIVO =
  "rounded-md border border-ink-200 bg-white text-[12.5px] text-ink-700 file:mr-3 file:cursor-pointer file:border-0 file:bg-navy-700 file:px-3 file:py-2 file:text-[12.5px] file:font-semibold file:text-white";

/** Sin tildes ni mayúsculas, para las búsquedas de la pantalla. */
export function textoBusqueda(valor: string | null | undefined): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Errores por fila de una carga: no se escribió nada. */
export function ErroresCarga({ errores }: { errores: ErrorImport[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Alerta nivel="bloquea" rotulo="Corrige el archivo" titulo={`${errores.length} problema(s): no se cargó nada`} />
      <div className="max-h-60 overflow-y-auto rounded-md border border-ink-150">
        <table className="w-full text-[11.5px]">
          <thead className="sticky top-0 bg-ink-50 text-ink-500">
            <tr className="text-left">
              <th className="px-2.5 py-1.5 font-semibold">Hoja</th>
              <th className="px-2.5 py-1.5 font-semibold">Fila</th>
              <th className="px-2.5 py-1.5 font-semibold">Problema</th>
            </tr>
          </thead>
          <tbody>
            {errores.map((e, i) => (
              <tr key={i} className="border-t border-ink-100">
                <td className="px-2.5 py-1.5 text-ink-500">{e.hoja}</td>
                <td className="px-2.5 py-1.5 tabular-nums text-ink-500">{e.fila || "—"}</td>
                <td className="px-2.5 py-1.5 text-ink-700">{e.mensaje}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Avisos que no impiden la carga (filas repetidas iguales…). */
export function AvisosCarga({ avisos }: { avisos?: string[] }) {
  if (!avisos || avisos.length === 0) return null;
  return (
    <Alerta nivel="informativa" titulo="Avisos">
      <ul className="flex list-disc flex-col gap-0.5 pl-4">
        {avisos.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ul>
    </Alerta>
  );
}

/** Pastilla de estado activo / inactivo. */
export function EstadoActivo({ activo, inactivo = "Inactivo" }: { activo: boolean; inactivo?: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${activo ? "border-ok-100 bg-ok-100 text-ok-700" : "border-ink-200 bg-ink-50 text-ink-500"}`}
    >
      {activo ? "Activo" : inactivo}
    </span>
  );
}
