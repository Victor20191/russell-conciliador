"use client";

import Link from "next/link";
import { useState } from "react";
import { DialogoDeclaracion, type DialogoCatalogo } from "@/app/(app)/modulos/[codigo]/alerta-catalogo-nomina";
import { RotuloNivel } from "@/components/alerta";
import { Card, CardHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import type { DeclaracionPorAprobar } from "@/lib/modulos/nomina/estado-catalogo";

const PRIMARIO = "rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600";
const SECUNDARIO = "rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-ink-700 hover:bg-ink-50";

export function ListaDeclaraciones({ filas }: { filas: readonly DeclaracionPorAprobar[] }) {
  const [abierta, setAbierta] = useState<{ clienteId: number; dialogo: DialogoCatalogo } | null>(null);
  return (
    <Card className="mb-5">
      <CardHeader title={`Clientes sin catálogo de nómina por aprobar (${filas.length})`} right={<RotuloNivel nivel="accion" rotulo="Falta tu aprobación" />} />
      <ul className="max-h-96 divide-y divide-ink-100 overflow-y-auto">
        {filas.map(({ clienteId, cliente, cargueId, declaracion }) => (
          <li key={declaracion.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-72 text-[12.5px] text-ink-700">
              <b className="text-ink-800">{cliente}</b>
              <p className="break-words">«{declaracion.justificacion}» — {declaracion.declaradoPor ?? "Sin nombre"}, {fmtDate(declaracion.declaradoEn)}.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={PRIMARIO} onClick={() => setAbierta({ clienteId, dialogo: { tipo: "aprobar", declaracion } })}>Aprobar</button>
              <button type="button" className={SECUNDARIO} onClick={() => setAbierta({ clienteId, dialogo: { tipo: "rechazar", declaracion } })}>Rechazar</button>
              {cargueId != null && <Link href={`/modulos/nom/${cargueId}`} className="text-[12px] font-medium text-blue-600 hover:underline">Ver Nómina</Link>}
            </div>
          </li>
        ))}
      </ul>
      {abierta && <DialogoDeclaracion clienteId={abierta.clienteId} dialogo={abierta.dialogo} onClose={() => setAbierta(null)} />}
    </Card>
  );
}
