"use client";

// «Quién la usa» en el detalle de una versión de patrón: se consulta al abrir el detalle, para que
// la lista no cargue el uso de todas las versiones.
import { useEffect, useState } from "react";
import { usoVersionPatron } from "@/app/actions/patrones-modulo";
import { fmtDate } from "@/lib/format";
import type { UsoClienteVm, UsoVersionVm } from "@/lib/modulos/patrones/uso-version";

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function FilaCliente({ c }: { c: UsoClienteVm }) {
  return (
    <li className="leading-snug">
      <span className="font-semibold text-ink-700">{c.cliente}</span>
      <span className="text-ink-500">
        {" "}· {plural(c.cargues, "cargue", "cargues")} · {c.ahoraCon ? "el último con esta versión" : "último"} de {c.ultimoPeriodo}, cargado el {fmtDate(c.ultimoCargueEn)}
        {c.cargadoPor ? ` por ${c.cargadoPor}` : ""}
        {c.ahoraCon ? ` · ahora carga con ${c.ahoraCon}` : ""}
      </span>
    </li>
  );
}

export function UsoVersionPatron({ versionId, moduloLabel, vecesUsado }: { versionId: number; moduloLabel: string; vecesUsado: number }) {
  const [uso, setUso] = useState<UsoVersionVm | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    usoVersionPatron(versionId)
      .then((r) => {
        if (!vigente) return;
        if (r.ok) setUso(r.uso);
        else setError(r.message);
      })
      .catch(() => { if (vigente) setError("No se pudo consultar quién usa esta versión."); });
    return () => { vigente = false; };
  }, [versionId]);

  return (
    <div className="mt-3 rounded-md border border-ink-200 bg-white px-3 py-2.5">
      <div className="mb-1 font-semibold text-ink-700">Quién la usa</div>
      {error ? (
        <p className="text-err-700">{error}</p>
      ) : !uso ? (
        <p className="text-ink-400">Consultando los cargues…</p>
      ) : uso.hoy.length + uso.antes.length + uso.borradores.length + uso.fueraDeCartera === 0 ? (
        <p className="text-ink-500">
          Ningún cargue confirmado ni borrador registra esta versión.
          {vecesUsado > 0 && ` «Usos» (${vecesUsado}) cuenta cada lectura con ella, aunque su borrador se haya descartado.`}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {uso.hoy.length > 0 && (
            <div>
              <p className="text-ink-600">
                Hoy la {uso.hoy.length === 1 ? "usa 1 cliente" : `usan ${uso.hoy.length} clientes`}: su último cargue de {moduloLabel.toLowerCase()} se leyó con esta versión.
              </p>
              <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">{uso.hoy.map((c) => <FilaCliente key={c.clienteId} c={c} />)}</ul>
            </div>
          )}
          {uso.antes.length > 0 && (
            <div>
              <p className="text-ink-600">
                La {uso.antes.length === 1 ? "usó antes 1 cliente" : `usaron antes ${uso.antes.length} clientes`}, que después cargaron con otra:
              </p>
              <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">{uso.antes.map((c) => <FilaCliente key={c.clienteId} c={c} />)}</ul>
            </div>
          )}
          {uso.borradores.length > 0 && (
            <div>
              <p className="text-ink-600">{plural(uso.borradores.length, "borrador sin confirmar", "borradores sin confirmar")} con esta versión:</p>
              <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5">
                {uso.borradores.map((b, i) => (
                  <li key={`${b.cliente}-${i}`} className="leading-snug">
                    <span className="font-semibold text-ink-700">{b.cliente}</span>
                    <span className="text-ink-500"> · {b.archivo} · {fmtDate(b.creadoEn)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {uso.fueraDeCartera > 0 && (
            <p className="text-ink-500">Además, {plural(uso.fueraDeCartera, "cliente fuera de tu cartera", "clientes fuera de tu cartera")}.</p>
          )}
        </div>
      )}
    </div>
  );
}
