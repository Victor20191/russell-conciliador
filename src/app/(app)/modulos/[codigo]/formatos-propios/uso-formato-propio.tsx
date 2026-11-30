"use client";

// «Dónde se usó» en el detalle de un formato propio: se consulta al abrir el detalle.
import { useEffect, useState } from "react";
import Link from "next/link";
import { usoFormatoPropio } from "@/app/actions/perfiles-carga-modulos";
import { fmtDate } from "@/lib/format";
import type { UsoFormatoPropioVm } from "@/lib/modulos/uso-formato-propio";

export function UsoFormatoPropio({ formatoId, moduloCodigo, vecesUsado }: { formatoId: number; moduloCodigo: string; vecesUsado: number }) {
  const [uso, setUso] = useState<UsoFormatoPropioVm | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    usoFormatoPropio(formatoId)
      .then((r) => {
        if (!vigente) return;
        if (r.ok) setUso(r.uso);
        else setError(r.message);
      })
      .catch(() => { if (vigente) setError("No se pudo consultar dónde se usó este formato."); });
    return () => { vigente = false; };
  }, [formatoId]);
  const ruta = `/modulos/${moduloCodigo.toLowerCase()}`;

  return (
    <div className="mt-3 rounded-md border border-ink-200 bg-white px-3 py-2.5">
      <div className="mb-1 font-semibold text-ink-700">Dónde se usó</div>
      {error ? (
        <p className="text-err-700">{error}</p>
      ) : !uso ? (
        <p className="text-ink-400">Consultando los cargues…</p>
      ) : uso.cargues.length + uso.borradores.length === 0 ? (
        <p className="text-ink-500">
          Ningún cargue confirmado ni borrador registra este formato.
          {vecesUsado > 0 && ` «Usos» (${vecesUsado}) también cuenta cargues que no quedaron anotados con el formato con que se leyeron.`}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {uso.cargues.length > 0 && (
            <div>
              <p className="text-ink-600">
                {uso.loUsaHoy ? "Hoy lo usa este cliente: su último cargue se leyó con este formato. " : "Su último cargue ya no se leyó con este formato. "}
                Cargues leídos con él:
              </p>
              <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
                {uso.cargues.map((c) => (
                  <li key={c.id} className="leading-snug">
                    <Link href={`${ruta}/${c.id}`} className="font-semibold text-blue-700 hover:underline">
                      {c.periodo} · v{c.version}
                    </Link>
                    <span className="text-ink-500">
                      {" "}· {c.vigente ? "vigente" : "histórica"} · cargado el {fmtDate(c.cargadoEn)}{c.cargadoPor ? ` por ${c.cargadoPor}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {uso.borradores.length > 0 && (
            <div>
              <p className="text-ink-600">{uso.borradores.length === 1 ? "1 borrador sin confirmar" : `${uso.borradores.length} borradores sin confirmar`} leído con él:</p>
              <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
                {uso.borradores.map((b) => (
                  <li key={b.loteId} className="leading-snug">
                    <Link href={`${ruta}/borradores/${b.loteId}`} className="font-semibold text-blue-700 hover:underline">{b.archivo}</Link>
                    <span className="text-ink-500"> · {fmtDate(b.creadoEn)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
