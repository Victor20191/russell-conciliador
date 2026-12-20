"use client";

// «Probar el mapeo»: el total leído contra el balance cerrado del cliente de la muestra. Solo informa:
// coincidir confirma la lectura, y no coincidir puede ser justo lo que la conciliación va a encontrar.
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { compararPruebaConBalance } from "@/app/actions/patrones-modulo";
import { Alerta } from "@/components/alerta";
import { CampoMes } from "@/components/campo-mes";
import { mesActualColombia, nombrePeriodo } from "@/lib/fecha-cargue";
import type { DiagnosticoMapeo } from "@/lib/modulos/extraccion/diagnostico-mapeo";
import type { ComparacionBalance } from "@/lib/modulos/patrones/comparacion-balance";
import type { CorteArchivo } from "@/lib/modulos/patrones/corte-archivo";

const pesos = (v: number): string => `${v < 0 ? "−" : ""}$ ${Math.abs(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

function Resultado({ comparacion }: { comparacion: ComparacionBalance }) {
  if (comparacion.estado === "sin_balance") return <Alerta nivel="informativa" rotulo="Sin comparar">{comparacion.motivo}</Alerta>;
  return (
    <Alerta
      nivel={comparacion.coincide ? "resuelta" : "informativa"}
      rotulo={comparacion.coincide ? "Coincide" : "Para saber"}
      titulo={comparacion.coincide ? "El balance dice lo mismo" : "El balance dice otra cosa"}
    >
      <ul>
        {comparacion.lados.map((l) => (
          <li key={l.etiqueta}>
            <span className="font-semibold">{l.etiqueta}:</span> {pesos(l.archivo)} en el archivo y {pesos(l.balance)} en el balance{l.noModular !== 0 && ` (sin ${pesos(l.noModular)} de cuentas no modulares)`}{l.coincide ? "." : `: ${pesos(l.diferencia)} de diferencia.`}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11.5px] text-ink-600">
        Contra el balance {comparacion.balance}.
        {!comparacion.coincide && " Puede ser una diferencia real del cliente: no impide guardar."}
      </p>
    </Alerta>
  );
}

export function BalancePrueba({
  moduloCodigo,
  cliente,
  diagnostico,
  corte,
}: {
  moduloCodigo: string;
  cliente: { id: number; nombre: string } | null;
  diagnostico: DiagnosticoMapeo;
  /** De qué mes es el archivo, si lo dice. */
  corte: CorteArchivo | null;
}) {
  const [mes, setMes] = useState(corte?.mes ?? "");
  const [comparacion, setComparacion] = useState<ComparacionBalance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comparando, startComparar] = useTransition();

  const comparar = (periodo: string) => {
    if (!cliente || !periodo) return;
    startComparar(async () => {
      const r = await compararPruebaConBalance({ moduloCodigo, clienteId: cliente.id, periodo, total: diagnostico.total, depreciacion: diagnostico.depreciacion });
      setComparacion(r.ok ? r.comparacion : null);
      setError(r.ok ? null : r.message);
    });
  };
  // Con el mes ya encontrado en el archivo no hay nada que preguntar: se compara al terminar la prueba.
  // Quien contiene este bloque lo monta de nuevo con cada prueba y con cada cliente.
  const alMontar = useEffectEvent(() => comparar(mes));
  useEffect(() => { alMontar(); }, []);

  return (
    <div className="flex flex-col gap-2 rounded-md border border-ink-150 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-ink-700">
        <span className="font-semibold">Balance de {cliente?.nombre ?? "el cliente"}</span>
        <CampoMes
          value={mes}
          max={mesActualColombia()}
          onChange={(m) => { setMes(m); setComparacion(null); setError(null); comparar(m); }}
          placeholder="Elige el mes del archivo"
          aria-label="Mes del balance con que se compara"
          disabled={!cliente || comparando}
          className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-800"
        />
        {comparando && <span className="text-ink-500">Comparando…</span>}
        {corte && mes === corte.mes && <span className="text-[11px] text-ink-500">{nombrePeriodo(mes)}, según {corte.origen}.</span>}
      </div>
      {!cliente && <p className="text-[11.5px] text-ink-500">Indica de qué cliente es la muestra para comparar el total con su balance cerrado.</p>}
      {error && <p className="text-[11.5px] text-ink-600">{error}</p>}
      {comparacion && <div className={comparando ? "opacity-60" : ""}><Resultado comparacion={comparacion} /></div>}
    </div>
  );
}
