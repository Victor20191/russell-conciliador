"use client";

// «Formato propio» (21/Oct/2026): con qué formato propio del cliente coincidió el archivo. El formato
// se aplica al mapeo. Un administrador lo revisa y puede no usarlo (vuelve la sugerencia automática)
// y volver a usarlo; los demás leen con él tal cual. Al confirmar el cargue se cuenta su uso, y un
// administrador puede guardarlo o reemplazarlo (casilla del borrador).
import { fmtDate } from "@/lib/format";
import type { FormatoCoincidente, FormatoManualAnalisis } from "@/lib/modulos/formatos-manuales";
import { NotaTotalesVersion, TotalDeVersion, type TotalesPorVersion } from "./totales-version";

const boton = "rounded-md border px-2.5 py-1 text-[11.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-60";

export function AvisoFormatoPropio({
  formato,
  cliente,
  sinFormato,
  puedeMapear,
  ocupado,
  onNoUsar,
  onUsar,
}: {
  formato: FormatoManualAnalisis | null;
  cliente: string;
  /** El usuario pidió no usar el formato propio: el mapeo es la sugerencia automática. */
  sinFormato: boolean;
  /** Administrador: cambia el mapeo y puede leer sin el formato. Los demás leen con el formato tal cual. */
  puedeMapear: boolean;
  ocupado: boolean;
  onNoUsar: () => void;
  onUsar: () => void;
}) {
  if (formato) {
    const usos = formato.vecesUsado === 1 ? "usado 1 vez" : `usado ${formato.vecesUsado} veces`;
    return (
      <div className="flex flex-col gap-1.5 rounded-md border border-ok-500 bg-ok-100 px-3 py-2 text-[11.5px] leading-relaxed">
        <span className="font-semibold text-ok-700">
          Formato propio de {cliente} · {formato.anterior ? "coincide con su encabezado exacto" : `${formato.porcentaje} % de coincidencia`}
        </span>
        <span className="text-ink-600">
          Guardado{formato.guardadoEn ? ` el ${fmtDate(formato.guardadoEn)}` : ""}{formato.guardadoPor ? ` por ${formato.guardadoPor}` : ""} · {usos}
          {formato.archivoEjemplo ? <> · ejemplo «{formato.archivoEjemplo}»</> : null}. {puedeMapear ? "Se aplicó su mapeo: revísalo y ajústalo si hace falta." : "Se lee con su mapeo; solo un administrador puede cambiarlo. Responde los datos de este cargue."}
        </span>
        {formato.advertencias.length > 0 && (
          <ul className="list-disc pl-4 text-warn-700">
            {formato.advertencias.map((aviso) => <li key={aviso}>{aviso}</li>)}
          </ul>
        )}
        {puedeMapear && (
          <div>
            <button type="button" disabled={ocupado} onClick={onNoUsar} className={`${boton} border-ink-200 bg-white text-ink-700 hover:bg-ink-50`}>
              No usar este formato
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[11.5px] leading-relaxed text-blue-800">
      <span>
        Formato propio: indica qué es cada columna.{" "}
        {sinFormato
          ? `No se usó el formato propio de ${cliente}: el mapeo es la sugerencia automática.`
          : `${cliente} no tiene un formato propio que coincida con este archivo; al confirmar el cargue podrás guardarlo como formato propio.`}
      </span>
      {sinFormato && (
        <div>
          <button type="button" disabled={ocupado} onClick={onUsar} className={`${boton} border-blue-300 bg-white text-blue-800 hover:bg-blue-50`}>
            Usar el formato propio
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Coinciden varios formatos propios del cliente con el archivo: se muestran todos con su
 * coincidencia, el total que darían, el propuesto marcado y por qué, y se puede leer con otro. Al confirmar se cuenta el
 * uso del escogido (no se reescribe el propuesto).
 */
export function ElegirFormatoPropio({
  opciones,
  elegido,
  cliente,
  ocupado,
  totales,
  filasArchivo,
  onElegir,
}: {
  opciones: { formatos: FormatoCoincidente[]; motivo: string | null };
  elegido: number | null;
  cliente: string;
  ocupado: boolean;
  /** El total que daría cada formato con lo respondido hasta ahora. */
  totales: TotalesPorVersion;
  filasArchivo: number | undefined;
  onElegir: (formato: FormatoCoincidente) => void;
}) {
  const propuesto = opciones.formatos.findIndex((f) => f.propuesto);
  return (
    <fieldset disabled={ocupado} className="flex flex-col gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 py-2.5 text-[11.5px]">
      <legend className="sr-only">Formato propio con que se lee el archivo</legend>
      <p className="leading-relaxed text-blue-800">
        Este archivo coincide con <b>{opciones.formatos.length} formatos propios</b> de {cliente}{cliente.endsWith(".") ? "" : "."}
        {propuesto >= 0 && <> Te proponemos el <b>formato {propuesto + 1}</b>{opciones.motivo ? `: ${opciones.motivo}` : ""}.</>}
        {" "}Puedes leerlo con otro.
      </p>
      <ul className="flex flex-col gap-1">
        {opciones.formatos.map((f, i) => (
          <li key={f.id}>
            <label
              className={`flex cursor-pointer items-start gap-2 rounded-md border bg-white px-2.5 py-1.5 text-[12px] ${
                f.id === elegido ? "border-blue-400 ring-1 ring-blue-200" : "border-ink-150 hover:border-blue-200"
              }`}
            >
              <input
                type="radio"
                name="formato-propio"
                checked={f.id === elegido}
                onChange={() => onElegir(f)}
                className="mt-0.5 shrink-0 accent-navy-700"
              />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="font-semibold text-ink-800">Formato {i + 1}</span>
                {f.propuesto && (
                  <span className="ml-1.5 rounded bg-ok-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-ok-700">
                    propuesto
                  </span>
                )}
                <span className="block text-ink-600">
                  {f.porcentaje} % de coincidencia · reconoce {f.columnasReconocidas} columna{f.columnasReconocidas === 1 ? "" : "s"}
                  {f.tipoFormato ? ` · ${f.tipoFormato.toLowerCase()}` : ""}
                  {" "}· usado {f.vecesUsado === 1 ? "1 vez" : `${f.vecesUsado} veces`}
                </span>
                <span className="block break-words text-[11px] text-ink-500">
                  Guardado el {fmtDate(f.guardadoEn)}{f.guardadoPor ? ` por ${f.guardadoPor}` : ""}
                  {f.archivoEjemplo ? ` · ejemplo «${f.archivoEjemplo}»` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <TotalDeVersion total={totales.totales.get(f.id)} calculando={totales.calculando} />
              </span>
            </label>
          </li>
        ))}
      </ul>
      <NotaTotalesVersion estado={totales} filasArchivo={filasArchivo} opcion="formato propio" />
      <p className="leading-snug text-blue-700">
        Al cambiar de formato se aplica su mapeo; las respuestas de la carga que no dependen de él se conservan.
      </p>
    </fieldset>
  );
}
