"use client";

// El auxiliar de ingresos frente al balance, cuenta por cuenta, en la pestaña «Conciliación» de un cargue
// de AutoReteICA: en qué cuentas está la diferencia y con qué marcas se explica.
// Los datos ya llegan calculados del servidor (`compararBalanceIca`).

import { useState } from "react";
import { CeldaMarcas, compartiblesPara, MarcaModal, ObservacionesDeMarcas, type AccionesMarcas, type FilaConMarcas } from "@/app/(app)/impuestos/[impuesto]/[id]/marca-modal";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { Icon } from "@/components/icons";
import { Card, Chip } from "@/components/ui";
import { cuentaPorExplicarIca, NIVEL_CUENTA_BALANCE_ICA, ROTULO_CUENTA_BALANCE_ICA, type FilaBalanceIca } from "@/lib/impuestos/autoreteica/balance-ingresos";
import { claveBalanceIca } from "@/lib/impuestos/autoreteica/marcas-conciliacion";
import { formatoCentavosIca } from "@/lib/impuestos/autoreteica/numeros";
import type { BalanceConciliacionIcaVista } from "@/lib/impuestos/autoreteica/pantalla";

const TITULO_TABLA = "sticky top-0 z-10 bg-ink-50 px-2 py-2 shadow-[inset_0_-1px_0_var(--color-ink-150)]";
const NUM = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";

const nombreDe = (f: FilaBalanceIca) => `Cuenta ${f.cuenta}${f.nombre ? ` · ${f.nombre}` : ""}`;
const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

/** Lo que vale una cuenta en uno de los dos, o que no la trae. */
function Valor({ valor }: { valor: string | null }) {
  return valor == null ? <span className="text-ink-400">No la trae</span> : <>{formatoCentavosIca(Number(valor))}</>;
}

export function CuentasDelBalance({
  cargueId,
  balance,
  puedeMarcar,
  acciones,
}: {
  cargueId: number;
  balance: BalanceConciliacionIcaVista;
  puedeMarcar: boolean;
  acciones: AccionesMarcas;
}) {
  const comparadas = balance.hay ? balance.filas : [];
  // Lo que falta por explicar llega a la vista; lo demás, contraído.
  const [abierta, setAbierta] = useState(balance.hay && balance.estado === "no_coincide");
  const [marcando, setMarcando] = useState<{ clave: string; numero: number | null } | null>(null);
  const filas: FilaConMarcas[] = [
    ...comparadas.map((f) => ({ clave: claveBalanceIca(f.cuenta), titulo: nombreDe(f), cifra: Number(f.diferencia), marcas: f.marcas })),
    ...balance.marcasSinFila.map(({ cuenta, marcas }) => ({
      clave: claveBalanceIca(cuenta),
      titulo: `Cuenta ${cuenta} (${balance.hay ? "ya no está en el auxiliar ni en el balance" : "sin un balance con qué compararla"})`,
      cifra: marcas.reduce((s, m) => s + m.monto, 0),
      marcas: { marcas, explicado: 0, porExplicar: 0, explicada: true },
    })),
  ];
  if (filas.length === 0) return null;
  const pendientes = comparadas.filter((f) => cuentaPorExplicarIca(f.estado)).length;
  const conDiferencia = comparadas.filter((f) => Number(f.diferencia) !== 0).length;
  const fila = marcando ? filas.find((f) => f.clave === marcando.clave) : undefined;
  const comparada = fila && comparadas.find((f) => claveBalanceIca(f.cuenta) === fila.clave);
  const marca = fila?.marcas.marcas.find((m) => m.numero === marcando?.numero) ?? null;
  const porExplicar = new Set(comparadas.filter((f) => cuentaPorExplicarIca(f.estado)).map((f) => claveBalanceIca(f.cuenta)));
  return (
    <>
      {balance.hay && comparadas.length > 0 && (
        <Card>
          <button type="button" aria-expanded={abierta} onClick={() => setAbierta((a) => !a)} className="flex w-full items-start gap-1.5 px-4 py-3 text-left">
            <Icon name={abierta ? "chev-d" : "chev-r"} size={14} className="mt-0.5 shrink-0 text-ink-400" />
            <span>
              <span className="block text-[13px] font-semibold text-navy-800">
                Auxiliar frente al balance, por cuenta ({conDiferencia} con diferencia{pendientes > 0 ? `, ${pendientes} por explicar` : ""})
              </span>
              <span className="block text-[11.5px] text-ink-500">
                {balance.estado === "coincide"
                  ? "Los totales coinciden: estas cuentas se compensan entre sí y no piden nada."
                  : "Una cuenta que falta en el auxiliar suele ser un archivo incompleto: pídelo completo y adjúntalo de nuevo. Si la diferencia tiene una razón, explícala con una marca."}
                {balance.iguales > 0 ? ` ${plural(balance.iguales, "cuenta vale", "cuentas valen")} lo mismo en los dos y no se ${balance.iguales === 1 ? "lista" : "listan"}.` : ""}
              </span>
            </span>
          </button>
          {abierta && (
            <>
              {balance.codigosDistintos && (
                <div className="px-4 pb-3">
                  <Alerta nivel="informativa" titulo="Ninguna cuenta está en los dos">
                    El auxiliar y el balance no usan los mismos códigos de cuenta, así que solo sirve comparar los totales.
                  </Alerta>
                </div>
              )}
              <div className="relative max-h-[60vh] overflow-auto border-t border-ink-100">
                <table className="w-full min-w-[860px] text-[12px]">
                  <thead>
                    <tr className="text-left text-[10.5px] font-semibold uppercase tracking-wide text-ink-500">
                      <th className={TITULO_TABLA}>Cuenta</th>
                      <th className={`${TITULO_TABLA} text-right`}>Auxiliar</th>
                      <th className={`${TITULO_TABLA} text-right`}>Balance</th>
                      <th className={`${TITULO_TABLA} text-right`}>Diferencia</th>
                      <th className={`${TITULO_TABLA} text-center`}>Marcas</th>
                      <th className={TITULO_TABLA}>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparadas.map((f) => (
                      <tr key={f.cuenta} className="border-b border-ink-100 align-top last:border-0">
                        <td className="px-2 py-1.5 text-ink-800">
                          <span className="tabular-nums">{f.cuenta}</span>{f.nombre ? ` · ${f.nombre}` : ""}
                          {f.excluida && <span className="ml-1.5"><Chip label="Excluida de la base" tone="ink" /></span>}
                          {f.sumadas > 0 && <span className="block text-[11px] text-ink-500">Suma {plural(f.sumadas, "cuenta más detallada", "cuentas más detalladas")}</span>}
                        </td>
                        <td className={NUM}><Valor valor={f.auxiliar} /></td>
                        <td className={NUM}><Valor valor={f.balance} /></td>
                        <td className={`${NUM} font-semibold`}>{formatoCentavosIca(Number(f.diferencia))}</td>
                        <td className="px-2 py-1.5 text-center">
                          <CeldaMarcas
                            fila={f.marcas}
                            cifra={Number(f.diferencia)}
                            requiereMarca={cuentaPorExplicarIca(f.estado)}
                            admiteMarca={balance.estado !== "coincide" && Number(f.diferencia) !== 0}
                            puedeEditar={puedeMarcar}
                            onAgregar={() => setMarcando({ clave: claveBalanceIca(f.cuenta), numero: null })}
                          />
                        </td>
                        <td className="px-2 py-1.5"><RotuloNivel nivel={NIVEL_CUENTA_BALANCE_ICA[f.estado]} rotulo={ROTULO_CUENTA_BALANCE_ICA[f.estado]} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
      <ObservacionesDeMarcas
        revisionId={cargueId}
        titulo="marcas de las cuentas frente al balance"
        filas={filas}
        puedeEditar={puedeMarcar}
        onEditar={(clave, numero) => setMarcando({ clave, numero })}
        acciones={acciones}
      />
      {fila && (
        <MarcaModal
          key={`${fila.clave}|${marca?.numero ?? "nueva"}`}
          revisionId={cargueId}
          clave={fila.clave}
          titulo={fila.titulo}
          marca={marca}
          monto={{ cifra: fila.cifra, fila: fila.marcas }}
          compartibles={marca ? [] : compartiblesPara(filas, fila)}
          tambien={marca ? [] : filas.filter((f) => f.clave !== fila.clave && porExplicar.has(f.clave))}
          placeholder="Ej.: el auxiliar se pidió solo con las cuentas 41; las 42 se revisaron contra el balance en el anexo."
          resumen={
            comparada && (
              <>
                Diferencia de hoy: <b className="tabular-nums text-ink-800">{formatoCentavosIca(Number(comparada.diferencia))}</b> (auxiliar {formatoCentavosIca(Number(comparada.auxiliar ?? 0))} − balance {formatoCentavosIca(Number(comparada.balance ?? 0))}).
              </>
            )
          }
          acciones={acciones}
          onClose={() => setMarcando(null)}
        />
      )}
    </>
  );
}
