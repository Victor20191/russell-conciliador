"use client";

import { useActionState, useEffect, useEffectEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { SelectorClienteBuscable } from "@/components/selector-cliente-buscable";
import { Card, CardHeader, EmptyState, StatCard } from "@/components/ui";
import { importarVencimientosIca } from "@/app/actions/autoreteica-configuracion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { fmtCalendarDate, fmtDate } from "@/lib/format";
import { esMesFinalValido, esPeriodicidadIca, periodosDelAnio } from "@/lib/impuestos/autoreteica/municipios";
import type { ClienteOpcionIca, FilaMunicipioClienteIca, FilaVencimientoIcaPantalla } from "@/lib/impuestos/autoreteica/pantalla";
import type { ImportVencimientosIcaState } from "@/lib/import/vencimientos-ica";
import { AvisosCarga, CLASE_ARCHIVO, CLASE_BOTON, CLASE_BOTON_PRIMARIO, CLASE_ETIQUETA, CLASE_FILTRO, ErroresCarga } from "./componentes";
import { hrefMunicipiosIca } from "./tabs";

/** Pestaña «Vencimientos»: la fecha de cada período, por cliente y año. */
export default function PestanaVencimientos({
  municipiosClientes,
  clientes,
  clienteId,
  anio,
  opcionesAnio,
  vencimientos,
  puedeConfigurar,
}: {
  municipiosClientes: FilaMunicipioClienteIca[];
  clientes: ClienteOpcionIca[];
  clienteId: number | null;
  anio: number;
  opcionesAnio: number[];
  vencimientos: FilaVencimientoIcaPantalla[];
  puedeConfigurar: boolean;
}) {
  const router = useRouter();
  const [cargando, setCargando] = useState(false);
  const cliente = clienteId != null ? clientes.find((c) => c.id === clienteId) ?? null : null;
  const activos = useMemo(() => municipiosClientes.filter((f) => f.clienteId === clienteId && f.activo), [municipiosClientes, clienteId]);
  // Períodos que se esperan en el año con la periodicidad vigente de cada municipio activo.
  const esperados = useMemo(() => activos.reduce((n, f) => n + (esPeriodicidadIca(f.periodicidad) ? periodosDelAnio(f.periodicidad).length : 0), 0), [activos]);
  // Solo cuentan las fechas de los períodos que se esperan hoy (si cambió la periodicidad, las otras quedan guardadas aparte).
  const conFecha = useMemo(() => {
    const periodicidad = new Map(activos.map((f) => [f.municipioId, f.periodicidad]));
    return vencimientos.filter((v) => {
      const p = periodicidad.get(v.municipioId);
      return p != null && esPeriodicidadIca(p) && esMesFinalValido(p, v.mesFinal);
    }).length;
  }, [activos, vencimientos]);

  function ir(clienteNuevo: number | null, anioNuevo: number) {
    router.replace(hrefMunicipiosIca({ pestana: "vencimientos", clienteId: clienteNuevo, anio: anioNuevo }), { scroll: false });
  }

  const plantilla = cliente ? `/config/municipios-ica/plantilla-vencimientos?cliente=${cliente.id}&anio=${anio}` : null;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex min-w-[320px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-600">
            <span className="shrink-0">Cliente</span>
            <SelectorClienteBuscable clients={clientes} value={clienteId} onChange={(id) => ir(id, anio)} className="min-w-0 flex-1" />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
            Año
            <select value={anio} onChange={(e) => ir(clienteId, Number(e.target.value))} className={`${CLASE_FILTRO} tabular-nums`}>
              {opcionesAnio.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {!cliente ? (
        <Card>
          <EmptyState icon="calendar" title="Elige un cliente" description="Los vencimientos se cargan y se consultan por cliente y año." />
        </Card>
      ) : (
        <>
          {activos.length === 0 ? (
            <Alerta
              nivel="bloquea"
              rotulo="Ir a Por cliente"
              titulo={`${cliente.name} no tiene municipios activos`}
              accion={
                <Link href={hrefMunicipiosIca({ pestana: "clientes", clienteId: cliente.id, anio })} className={CLASE_BOTON}>
                  Ir a Por cliente
                </Link>
              }
            >
              Los vencimientos se cargan para los municipios donde declara el cliente: agrégalos primero.
            </Alerta>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Municipios activos" value={String(activos.length)} hint={activos.map((f) => `${f.municipio} (${f.periodicidad.toLowerCase()})`).join(" · ")} />
              <StatCard label={`Períodos de ${anio}`} value={String(esperados)} hint="según la periodicidad vigente de cada municipio" />
              <StatCard label="Con fecha" value={`${conFecha} de ${esperados}`} tone={esperados > 0 && conFecha >= esperados ? "ok" : "warn"} hint="vencimientos cargados de los municipios activos" />
            </div>
          )}

          <Card>
            <CardHeader
              title={`Vencimientos ${anio} · ${cliente.name}`}
              right={
                puedeConfigurar && activos.length > 0 && plantilla ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setCargando(true)} className={CLASE_BOTON_PRIMARIO}>
                      <Icon name="upload" size={13} /> Cargar vencimientos
                    </button>
                    <a href={plantilla} download className={CLASE_BOTON}>
                      <Icon name="download" size={13} /> Descargar plantilla del cliente
                    </a>
                  </div>
                ) : undefined
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[12.5px]">
                <thead>
                  <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
                    <th className="px-4 py-2 font-semibold">Municipio</th>
                    <th className="px-4 py-2 font-semibold">Período</th>
                    <th className="px-4 py-2 text-right font-semibold">Mes final</th>
                    <th className="px-4 py-2 font-semibold">Vence</th>
                    <th className="px-4 py-2 font-semibold">Cargado</th>
                  </tr>
                </thead>
                <tbody>
                  {vencimientos.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                        No hay vencimientos cargados de {cliente.name} en {anio}.
                      </td>
                    </tr>
                  )}
                  {vencimientos.map((v) => (
                    <tr key={v.id} className="border-b border-ink-50 last:border-0 hover:bg-ink-50">
                      <td className="px-4 py-2.5">
                        <div className="text-ink-800">{v.municipio}</div>
                        <div className="text-[11px] text-ink-400">{v.departamento}</div>
                      </td>
                      <td className="px-4 py-2.5 text-ink-700">{v.periodo}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{v.mesFinal}</td>
                      <td className="px-4 py-2.5 font-medium tabular-nums text-ink-800">{fmtCalendarDate(v.fecha)}</td>
                      <td className="px-4 py-2.5 text-[11.5px] text-ink-500">
                        <div>{fmtDate(v.cargadoEn)}</div>
                        {v.cargadoPor && <div className="text-ink-400">{v.cargadoPor}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {cargando && <CargaVencimientosModal cliente={cliente} anio={anio} plantilla={plantilla!} onClose={() => setCargando(false)} />}
        </>
      )}
    </div>
  );
}

function CargaVencimientosModal({ cliente, anio, plantilla, onClose }: { cliente: ClienteOpcionIca; anio: number; plantilla: string; onClose: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ImportVencimientosIcaState, FormData>(importarVencimientosIca, {});
  const [archivo, setArchivo] = useState("");

  const alResponder = useEffectEvent((respuesta: ImportVencimientosIcaState) => {
    if (respuesta.ok) {
      notifySuccess(respuesta.message ?? "Vencimientos cargados.");
      router.refresh();
    } else if (respuesta.ok === false) notifyError(respuesta.message ?? "No se pudieron cargar los vencimientos.");
  });
  useEffect(() => {
    alResponder(state);
  }, [state]);

  return (
    <Modal
      open
      onClose={onClose}
      title={`Cargar vencimientos ${anio} · ${cliente.name}`}
      size="2xl"
      footer={
        state.ok ? undefined : (
          <button type="submit" form="vencimientos-ica-form" disabled={pending || !archivo} className={`ml-auto ${CLASE_BOTON_PRIMARIO}`}>
            {pending ? <EstadoProcesando>Cargando</EstadoProcesando> : "Cargar"}
          </button>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {state.ok ? (
          <Alerta nivel="resuelta" titulo="Vencimientos cargados">
            {state.resumen
              ? `${state.resumen.creados} nuevo(s), ${state.resumen.actualizados} cambiado(s) y ${state.resumen.sinCambios} sin cambios. ${state.resumen.sinFecha} fila(s) sin fecha se omitieron.`
              : state.message}
          </Alerta>
        ) : (
          <form id="vencimientos-ica-form" action={formAction} className="flex flex-col gap-3">
            <input type="hidden" name="clienteId" value={cliente.id} />
            <input type="hidden" name="anio" value={anio} />
            <p className="text-[12.5px] leading-relaxed text-ink-600">
              Descarga la plantilla de <span className="font-semibold">{cliente.name}</span> para {anio}: trae una fila por municipio activo y período, con las fechas ya cargadas. Escribe la
              fecha de vencimiento de cada período (DD/MM/AAAA) y súbela. Cada fila debe ser de un municipio activo del cliente, con un mes final de su periodicidad y una fecha posterior al
              cierre del período. Las filas sin fecha se omiten y no borran nada. Con un solo error no se carga nada.
            </p>
            <a href={plantilla} download className={`${CLASE_BOTON} w-fit self-end`}>
              <Icon name="download" size={13} /> Descargar plantilla del cliente
            </a>
            <label className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Archivo Excel (.xlsx)</span>
              <input
                type="file"
                name="archivo"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                required
                onChange={(e) => setArchivo(e.target.files?.[0]?.name ?? "")}
                className={CLASE_ARCHIVO}
              />
            </label>
          </form>
        )}
        {state.errores && state.errores.length > 0 && <ErroresCarga errores={state.errores} />}
        <AvisosCarga avisos={state.avisos} />
      </div>
    </Modal>
  );
}
