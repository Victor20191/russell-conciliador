"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Card, Chip } from "@/components/ui";
import { Modal } from "@/components/modal";
import { SelectBuscable } from "@/components/select-buscable";
import { Icon } from "@/components/icons";
import { fmtDateTime } from "@/lib/format";
import { notifyActionState } from "@/lib/client-notifications";
import { crearCargueIca, eliminarCargueIca } from "@/app/actions/autoreteica-cargues";
import type { ActionState } from "@/lib/definitions";
import { BuscadorListado, FiltroAnioCorteListado, FiltroEstadoListado } from "@/app/(app)/modulos/[codigo]/listado-compartido";
import { cambiarFiltroPeriodoModulo, SIN_FILTRO_PERIODO_MODULO, type FiltroPeriodoModulo } from "@/lib/modulos/listado";
import { NOMBRES_MES } from "@/lib/impuestos/calendario";
import { descripcionCorte, fechaCorteTexto, nombreCorte } from "@/lib/impuestos/impuestos-dian";
import { filtrarRevisiones, filtrarRevisionesPorPeriodo, opcionesPeriodoRevisiones } from "@/lib/impuestos/retencion/listado";
import type { CargueIcaResumen, ClienteOpcionIca, ResultadoCargueIca } from "@/lib/impuestos/autoreteica/pantalla";
import { textoCompletosIca } from "@/lib/impuestos/autoreteica/completitud";
import {
  contarCarguesIcaPorEstado,
  ESTADOS_CARGUE_ICA,
  estadoCargueIca,
  etiquetaEstadoCargueIca,
  filtrarCarguesIcaPorEstado,
  type EstadoCargueIca,
} from "@/lib/impuestos/autoreteica/listado-cargues";

/** Los colores de la pestaña «Completitud»: magenta lo que falta, ámbar por confirmar, verde lo resuelto. */
const TONO_ESTADO: Record<EstadoCargueIca, "ink" | "err" | "warn" | "ok"> = {
  sin_documentos: "ink",
  faltan: "err",
  por_confirmar: "warn",
  completo: "ok",
};

const BOTON_PRIMARIO = "rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
// En ICA cada municipio tiene su periodicidad: el precierre puede ir hasta cualquier mes antes de diciembre.
const MESES_PRECIERRE = Array.from({ length: 11 }, (_, i) => i + 1);

export default function CarguesIcaClient({
  cargues,
  clientes,
  puedeCrear,
  eliminables,
  anioActual,
}: {
  cargues: CargueIcaResumen[];
  clientes: ClienteOpcionIca[];
  puedeCrear: boolean;
  /** Los cargues que quien consulta puede eliminar (permiso y alcance de escritura). */
  eliminables: number[];
  anioActual: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<EstadoCargueIca | null>(null);
  // Año y corte se aplican antes que el estado: los contadores del estado los respetan (como en Retención).
  const [filtroPeriodo, setFiltroPeriodo] = useState<FiltroPeriodoModulo>(SIN_FILTRO_PERIODO_MODULO);
  const opcionesPeriodo = useMemo(() => opcionesPeriodoRevisiones(cargues, filtroPeriodo.anio), [cargues, filtroPeriodo.anio]);
  const delPeriodo = useMemo(() => filtrarRevisionesPorPeriodo(cargues, filtroPeriodo), [cargues, filtroPeriodo]);
  const conteo = useMemo(() => contarCarguesIcaPorEstado(delPeriodo), [delPeriodo]);
  const visibles = useMemo(() => filtrarCarguesIcaPorEstado(filtrarRevisiones(delPeriodo, busqueda, null), estado), [delPeriodo, busqueda, estado]);
  const clientesVisibles = new Set(visibles.map((c) => c.clienteId)).size;
  const hayCargues = cargues.length > 0;
  const hayFiltroPeriodo = filtroPeriodo.anio !== null || filtroPeriodo.periodo !== null;
  const puedeEliminarAlguno = eliminables.length > 0;
  const [eliminando, setEliminando] = useState<CargueIcaResumen | null>(null);

  return (
    <div className="flex flex-col gap-4">
      {(hayCargues || puedeCrear) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {hayCargues && <BuscadorListado busqueda={busqueda} setBusqueda={setBusqueda} etiqueta="Buscar por cliente, NIT o año" />}
          {puedeCrear && <button type="button" onClick={() => setAbierto(true)} className={`ml-auto ${BOTON_PRIMARIO}`}>Nuevo cargue</button>}
        </div>
      )}
      {hayCargues && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Cargues</span>
          <span className="rounded-full bg-ink-100 px-1.5 text-[10px] font-semibold text-ink-500">{visibles.length}</span>
          <span className="text-[11px] text-ink-400">{clientesVisibles === 1 ? "1 cliente" : `${clientesVisibles} clientes`}</span>
          <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <FiltroAnioCorteListado
              filtro={filtroPeriodo}
              opciones={opcionesPeriodo}
              onCambiar={(cambio) => setFiltroPeriodo((actual) => cambiarFiltroPeriodoModulo(actual, cambio))}
            />
            <FiltroEstadoListado estado={estado} setEstado={setEstado} conteo={conteo} opciones={ESTADOS_CARGUE_ICA} />
          </div>
        </div>
      )}
      <Card className="overflow-x-auto p-0">
        {!hayCargues ? (
          <p className="px-4 py-6 text-[12.5px] text-ink-500">Todavía no hay cargues de AutoReteICA{puedeCrear ? ". Crea el primero con «Nuevo cargue»." : "."}</p>
        ) : visibles.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12.5px] text-ink-400">
            {estado
              ? `No se encontraron cargues en estado «${etiquetaEstadoCargueIca(estado)}»${hayFiltroPeriodo ? " de ese año o corte" : ""}${busqueda.trim() ? " con esa búsqueda" : ""}.`
              : hayFiltroPeriodo
                ? `No hay cargues de ese año o corte${busqueda.trim() ? " con esa búsqueda" : ""}.`
                : "No se encontraron cargues con ese cliente, NIT o año."}
          </p>
        ) : (
          <table className="w-full min-w-[1000px] text-[12.5px]">
            <thead>
              <tr className="border-b border-ink-150 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Año</th>
                <th className="px-3 py-2">Fecha de corte</th>
                <th className="px-3 py-2 text-right">Municipios</th>
                <th className="px-3 py-2 text-right">Completos</th>
                <th className="px-3 py-2 text-right">Por confirmar</th>
                <th className="px-3 py-2 text-right">Declaraciones del año</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Creado</th>
                {puedeEliminarAlguno && <th className="w-12 px-3 py-2"><span className="sr-only">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {visibles.map((c) => (
                <tr key={c.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/60">
                  <td className="px-3 py-2">
                    <Link href={`/impuestos/autoreteica/${c.id}`} className="font-semibold text-navy-800 hover:underline">{c.nombreCliente}</Link>
                    <div className="tabular-nums text-[11px] text-ink-400">NIT {c.nitCliente}</div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{c.anio}</td>
                  <td className="px-3 py-2">{nombreCorte(c.anio, c.mesCorte, { conAnio: false })}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.municipios}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    <span className={c.esperados > 0 && c.completos === c.esperados ? "font-semibold text-ok-700" : "text-ink-800"}>{textoCompletosIca(c)}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.periodosPorConfirmar > 0 ? <span className="font-semibold text-warn-700">{c.periodosPorConfirmar}</span> : "0"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.documentos}</td>
                  <td className="px-3 py-2"><Chip label={etiquetaEstadoCargueIca(estadoCargueIca(c))} tone={TONO_ESTADO[estadoCargueIca(c)]} /></td>
                  <td className="px-3 py-2 text-[11.5px] text-ink-500">{fmtDateTime(c.creadoEn)}{c.creadoPor ? ` · ${c.creadoPor}` : ""}</td>
                  {puedeEliminarAlguno && (
                    <td className="px-3 py-2 text-right">
                      {eliminables.includes(c.id) && (
                        <button
                          type="button"
                          onClick={() => setEliminando(c)}
                          title="Eliminar cargue"
                          aria-label={`Eliminar el cargue de ${c.nombreCliente} ${c.anio}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-err-200 text-err-600 transition hover:bg-err-50 hover:text-err-700"
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {abierto && <NuevoCargueModal clientes={clientes} anioActual={anioActual} onClose={() => setAbierto(false)} />}
      {eliminando && <EliminarCargueModal cargue={eliminando} onClose={() => setEliminando(null)} />}
    </div>
  );
}

/** Confirma la eliminación de un cargue. Las declaraciones del cliente y el año se conservan. */
function EliminarCargueModal({ cargue, onClose }: { cargue: CargueIcaResumen; onClose: () => void }) {
  const router = useRouter();
  const [state, action, eliminando] = useActionState<ActionState, FormData>(eliminarCargueIca, {});
  useEffect(() => {
    notifyActionState(state, { success: "Cargue eliminado.", error: "No se pudo eliminar el cargue." });
    if (state.ok) {
      onClose();
      router.refresh();
    }
  }, [state, onClose, router]);
  return (
    <Modal open onClose={onClose} title="Eliminar cargue" size="md" footer={
      <button
        type="submit"
        form="eliminar-cargue-ica"
        disabled={eliminando}
        className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-err-400 disabled:opacity-60"
      >
        {eliminando ? <EstadoProcesando>Eliminando</EstadoProcesando> : <><Icon name="trash" size={14} /> Sí, eliminar</>}
      </button>
    }>
      <form id="eliminar-cargue-ica" action={action} className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <input type="hidden" name="id" value={cargue.id} />
        <p>
          Se elimina el cargue de AutoReteICA de <span className="font-semibold text-ink-900">{cargue.nombreCliente}</span>: {descripcionCorte(cargue.anio, cargue.mesCorte)}.
        </p>
        <p className="text-ink-500">
          Las declaraciones del cliente y el año se conservan, porque las usan los otros cargues del año. El auxiliar de ingresos adjunto a este cargue sí se borra. La eliminación queda en la bitácora.
        </p>
      </form>
    </Modal>
  );
}

function NuevoCargueModal({ clientes, anioActual, onClose }: { clientes: ClienteOpcionIca[]; anioActual: number; onClose: () => void }) {
  const router = useRouter();
  const [state, action, creando] = useActionState<ResultadoCargueIca, FormData>(crearCargueIca, {});
  const [clienteId, setClienteId] = useState("");
  const [anio, setAnio] = useState(String(anioActual));
  // El corte: «Precierre» hasta el mes que se elija o «Cierre» a diciembre; sin elegir, no se crea.
  const [tipoCorte, setTipoCorte] = useState<"" | "precierre" | "cierre">("");
  const [mesPrecierre, setMesPrecierre] = useState("");
  useEffect(() => {
    // Si ya existía el cargue de ese cliente y corte, se abre ese (la acción lo dice en el mensaje).
    notifyActionState(state, { success: state.message ?? "Cargue creado.", error: "No se pudo crear el cargue." });
    if (state.ok && state.id) router.push(`/impuestos/autoreteica/${state.id}`);
  }, [state, router]);

  const anioCorte = Number(anio);
  const mesCorte = tipoCorte === "cierre" ? 12 : tipoCorte === "precierre" && MESES_PRECIERRE.includes(Number(mesPrecierre)) ? Number(mesPrecierre) : null;
  const queSeCarga = mesCorte
    ? `Se cargan las declaraciones de ICA ${mesCorte === 1 ? "de enero" : `de enero a ${NOMBRES_MES[mesCorte - 1].toLowerCase()}`} de ${anioCorte} de los municipios del cliente, cada uno con su periodicidad (fecha de corte al ${fechaCorteTexto(anioCorte, mesCorte)}).`
    : null;
  const anios = [anioActual, anioActual - 1, anioActual - 2];
  return (
    <Modal open onClose={onClose} title="Nuevo cargue de AutoReteICA" size="xl" footer={
      <button type="submit" form="nuevo-cargue-ica" disabled={creando || !clienteId || mesCorte == null} className={BOTON_PRIMARIO}>
        {creando ? <EstadoProcesando>Creando</EstadoProcesando> : "Crear cargue"}
      </button>
    }>
      <form id="nuevo-cargue-ica" action={action} className="flex flex-col gap-4 text-[12.5px]">
        <input type="hidden" name="clienteId" value={clienteId} />
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-ink-700">Cliente</span>
          <SelectBuscable
            opciones={clientes.map((c) => ({ value: String(c.id), label: c.name, sublabel: `NIT ${c.nit}` }))}
            value={clienteId}
            onChange={setClienteId}
            placeholder="Busca el cliente"
          />
        </label>
        <label className="flex w-32 flex-col gap-1">
          <span className="font-semibold text-ink-700">Año</span>
          <select name="anio" value={anio} onChange={(e) => setAnio(e.target.value)} className="h-9 rounded-md border border-ink-200 bg-white px-2">
            {anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold text-ink-700">¿Qué vas a cargar?</legend>
          <div className="flex items-center gap-2">
            <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
              <input type="radio" name="tipoCorte" checked={tipoCorte === "precierre"} onChange={() => setTipoCorte("precierre")} />
              Precierre, con fecha de corte hasta el período:
            </label>
            <select
              value={mesPrecierre}
              onChange={(e) => {
                setMesPrecierre(e.target.value);
                if (e.target.value) setTipoCorte("precierre");
              }}
              aria-label="Mes de la fecha de corte del precierre"
              className="h-8 min-w-0 rounded-md border border-ink-200 bg-white px-2"
            >
              <option value="">Elige el mes</option>
              {MESES_PRECIERRE.map((m) => <option key={m} value={m}>{NOMBRES_MES[m - 1]}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="tipoCorte" checked={tipoCorte === "cierre"} onChange={() => setTipoCorte("cierre")} />
            Cierre, con fecha de corte al 31 de diciembre
          </label>
          {queSeCarga && <p className="rounded-md bg-navy-50 px-3 py-2 text-[12px] text-navy-800">{queSeCarga}</p>}
          <span className="text-[11.5px] text-ink-500">
            Elige el último mes de la información que vas a cargar, no el mes en que haces el precierre. Si ya existe el cargue de ese cliente y esa fecha de corte, se abre ese.
          </span>
          <input type="hidden" name="mesCorte" value={mesCorte ?? ""} />
        </fieldset>
      </form>
    </Modal>
  );
}
