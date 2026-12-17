"use client";

import { CampoArchivo } from "@/components/campo-archivo";
import { startTransition, useActionState, useEffect, useEffectEvent, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { SelectBuscable } from "@/components/select-buscable";
import { SelectorClienteBuscable } from "@/components/selector-cliente-buscable";
import { Card, CardHeader } from "@/components/ui";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { cambiarEstadoMunicipioCliente, cargarMunicipiosCliente, guardarMunicipioCliente } from "@/app/actions/autoreteica-configuracion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { fmtDate } from "@/lib/format";
import type { ActionState } from "@/lib/definitions";
import { MAX_NOTA_MUNICIPIO_CLIENTE, PERIODICIDADES_ICA } from "@/lib/impuestos/autoreteica/municipios";
import {
  ETIQUETA_ORIGEN_MUNICIPIO_CLIENTE,
  type ClienteOpcionIca,
  type FilaCatalogoMunicipioIca,
  type FilaMunicipioClienteIca,
} from "@/lib/impuestos/autoreteica/pantalla";
import type { CargaMunicipiosClienteState, VistaCargaMunicipiosCliente } from "@/lib/import/municipios-ica";
import {
  AvisosCarga,
  CLASE_ARCHIVO,
  CLASE_BOTON,
  CLASE_BOTON_FILA,
  CLASE_BOTON_PRIMARIO,
  CLASE_CAMPO,
  CLASE_ETIQUETA,
  CLASE_FILTRO,
  ErroresCarga,
  EstadoActivo,
  textoBusqueda,
} from "./componentes";
import { hrefMunicipiosIca } from "./tabs";

const PLANTILLA = "/config/municipios-ica/plantilla-clientes";
const NOMBRE_PLANTILLA = "Plantilla_Municipios_ICA_por_cliente.xlsx";

type FiltroEstado = "activos" | "desactivados" | "todos";

/** Pestaña «Por cliente»: en qué municipios declara cada cliente y con qué periodicidad. */
export default function PestanaClientes({
  catalogo,
  municipiosClientes,
  clientes,
  clienteId,
  anio,
  puedeConfigurar,
}: {
  catalogo: FilaCatalogoMunicipioIca[];
  municipiosClientes: FilaMunicipioClienteIca[];
  clientes: ClienteOpcionIca[];
  clienteId: number | null;
  anio: number;
  puedeConfigurar: boolean;
}) {
  const router = useRouter();
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<FiltroEstado>("activos");
  const [periodicidad, setPeriodicidad] = useState("");
  const [editando, setEditando] = useState<FilaMunicipioClienteIca | "nuevo" | null>(null);
  const [cargando, setCargando] = useState(false);
  const [enProceso, iniciar] = useTransition();

  const porCliente = useMemo(() => {
    const conteo = new Map<number, number>();
    for (const f of municipiosClientes) if (f.activo) conteo.set(f.clienteId, (conteo.get(f.clienteId) ?? 0) + 1);
    return conteo;
  }, [municipiosClientes]);
  const opcionesCliente = useMemo(
    () => clientes.map((c) => ({ value: String(c.id), label: c.name, sublabel: `NIT ${c.nit} · ${porCliente.get(c.id) ?? 0} municipio(s)` })),
    [clientes, porCliente],
  );
  const filtradas = useMemo(() => {
    const q = textoBusqueda(busqueda);
    return municipiosClientes.filter((f) => {
      if (clienteId != null && f.clienteId !== clienteId) return false;
      if (estado === "activos" && !f.activo) return false;
      if (estado === "desactivados" && f.activo) return false;
      if (periodicidad && f.periodicidad !== periodicidad) return false;
      if (!q) return true;
      return [f.cliente, f.nit, f.municipio, f.departamento, f.nota].some((v) => textoBusqueda(v).includes(q));
    });
  }, [municipiosClientes, clienteId, estado, periodicidad, busqueda]);
  const pg = usePagination(filtradas, 50);

  function elegirCliente(valor: string) {
    pg.resetToFirstPage();
    router.replace(hrefMunicipiosIca({ pestana: "clientes", clienteId: valor ? Number(valor) : null, anio }), { scroll: false });
  }

  function cambiarEstado(f: FilaMunicipioClienteIca) {
    const datos = new FormData();
    datos.set("id", String(f.id));
    datos.set("activo", f.activo ? "0" : "1");
    iniciar(async () => {
      const r = await cambiarEstadoMunicipioCliente({}, datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Estado cambiado.");
        router.refresh();
      } else notifyError(r.message ?? "No se pudo cambiar el estado.");
    });
  }

  return (
    <Card>
      <CardHeader
        title="Municipios de cada cliente"
        right={
          puedeConfigurar ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setEditando("nuevo")} className={CLASE_BOTON_PRIMARIO}>
                <Icon name="plus" size={13} /> Agregar municipio a un cliente
              </button>
              <button type="button" onClick={() => setCargando(true)} className={CLASE_BOTON}>
                <Icon name="upload" size={13} /> Cargar plantilla Excel
              </button>
              <a href={PLANTILLA} download={NOMBRE_PLANTILLA} className={CLASE_BOTON}>
                <Icon name="download" size={13} /> Descargar plantilla Excel
              </a>
            </div>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
        <div className="flex min-w-[300px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-600">
          <span className="shrink-0">Cliente</span>
          <SelectBuscable
            opciones={opcionesCliente}
            value={clienteId != null ? String(clienteId) : ""}
            onChange={elegirCliente}
            placeholder="Todos los clientes · busca por nombre o NIT"
            ariaLabel="Filtrar por cliente"
            className="min-w-0 flex-1"
          />
        </div>
        <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md border border-ink-200 bg-white px-3 py-2 text-ink-400 shadow-sm focus-within:border-blue-400">
          <Icon name="search" size={14} />
          <input
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              pg.resetToFirstPage();
            }}
            placeholder="Buscar municipio, departamento o nota"
            aria-label="Buscar municipios de los clientes"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400"
          />
        </div>
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Periodicidad
          <select
            value={periodicidad}
            onChange={(e) => {
              setPeriodicidad(e.target.value);
              pg.resetToFirstPage();
            }}
            className={CLASE_FILTRO}
          >
            <option value="">Todas</option>
            {PERIODICIDADES_ICA.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Estado
          <select
            value={estado}
            onChange={(e) => {
              setEstado(e.target.value as FiltroEstado);
              pg.resetToFirstPage();
            }}
            className={CLASE_FILTRO}
          >
            <option value="activos">Activos</option>
            <option value="desactivados">Desactivados</option>
            <option value="todos">Todos</option>
          </select>
        </label>
        <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
              <th className="px-4 py-2 font-semibold">Cliente</th>
              <th className="px-4 py-2 font-semibold">Municipio</th>
              <th className="px-4 py-2 font-semibold">Periodicidad</th>
              <th className="px-4 py-2 font-semibold">Estado</th>
              <th className="px-4 py-2 font-semibold">Origen</th>
              <th className="px-4 py-2 font-semibold">Nota</th>
              <th className="px-4 py-2 font-semibold">Actualizado</th>
              {puedeConfigurar && <th className="px-4 py-2 text-right font-semibold">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {pg.pageItems.length === 0 && (
              <tr>
                <td colSpan={puedeConfigurar ? 8 : 7} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                  {municipiosClientes.length === 0 ? "Ningún cliente tiene municipios todavía." : "Ningún municipio coincide con los filtros."}
                </td>
              </tr>
            )}
            {pg.pageItems.map((f) => (
              <tr key={f.id} className="border-b border-ink-50 last:border-0 hover:bg-ink-50">
                <td className="px-4 py-2.5">
                  <div className="font-medium text-ink-800">{f.cliente}</div>
                  <div className="text-[11px] tabular-nums text-ink-400">NIT {f.nit}</div>
                </td>
                <td className="px-4 py-2.5">
                  <div className="text-ink-800">{f.municipio}</div>
                  <div className="text-[11px] text-ink-400">{f.departamento}</div>
                  {!f.municipioActivo && <RotuloNivel nivel="informativa" rotulo="Inactivo en el catálogo" className="mt-1" />}
                </td>
                <td className="px-4 py-2.5 text-ink-700">{f.periodicidad}</td>
                <td className="px-4 py-2.5">
                  <EstadoActivo activo={f.activo} inactivo="Desactivado" />
                </td>
                <td className="px-4 py-2.5 text-[11.5px] text-ink-500">{ETIQUETA_ORIGEN_MUNICIPIO_CLIENTE[f.origen] ?? f.origen}</td>
                <td className="max-w-[260px] px-4 py-2.5 text-[11.5px] text-ink-600">{f.nota ?? <span className="text-ink-400">—</span>}</td>
                <td className="px-4 py-2.5 text-[11.5px] text-ink-500">
                  <div>{fmtDate(f.actualizadoEn)}</div>
                  {f.actualizadoPor && <div className="text-ink-400">{f.actualizadoPor}</div>}
                </td>
                {puedeConfigurar && (
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditando(f)}
                        title="Editar periodicidad, nota o estado"
                        aria-label={`Editar ${f.municipio} de ${f.cliente}`}
                        className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                      >
                        <Icon name="edit" size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => cambiarEstado(f)}
                        disabled={enProceso || (!f.activo && !f.municipioActivo)}
                        title={f.activo ? "Desactivar: el cliente ya no declara aquí" : f.municipioActivo ? "Activar de nuevo" : "El municipio está inactivo en el catálogo: reactívalo primero"}
                        aria-label={`${f.activo ? "Desactivar" : "Activar"} ${f.municipio} de ${f.cliente}`}
                        className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                      >
                        <Icon name={f.activo ? "eye-off" : "eye"} size={14} />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PaginationFooter rangeLabel={pg.rangeLabel} currentPage={pg.page} totalPages={pg.totalPages} onPageChange={pg.setPage} />

      {editando && (
        <MunicipioClienteModal
          key={editando === "nuevo" ? "nuevo" : editando.id}
          fila={editando === "nuevo" ? null : editando}
          clienteInicial={clienteId}
          clientes={clientes}
          catalogo={catalogo}
          municipiosClientes={municipiosClientes}
          onEditar={setEditando}
          onClose={() => setEditando(null)}
        />
      )}
      {cargando && <CargaMunicipiosClienteModal onClose={() => setCargando(false)} />}
    </Card>
  );
}

/** Agregar un municipio a un cliente, o editar su periodicidad, su nota y su estado. */
function MunicipioClienteModal({
  fila,
  clienteInicial,
  clientes,
  catalogo,
  municipiosClientes,
  onEditar,
  onClose,
}: {
  fila: FilaMunicipioClienteIca | null;
  clienteInicial: number | null;
  clientes: ClienteOpcionIca[];
  catalogo: FilaCatalogoMunicipioIca[];
  municipiosClientes: FilaMunicipioClienteIca[];
  onEditar: (fila: FilaMunicipioClienteIca) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ActionState, FormData>(guardarMunicipioCliente, {});
  const [clienteId, setClienteId] = useState<number | null>(fila?.clienteId ?? clienteInicial);
  const [municipioId, setMunicipioId] = useState(fila ? String(fila.municipioId) : "");
  const [periodicidad, setPeriodicidad] = useState(fila?.periodicidad ?? "");
  const [activo, setActivo] = useState(fila?.activo ?? true);
  const [nota, setNota] = useState(fila?.nota ?? "");

  const opcionesMunicipio = useMemo(
    () => catalogo.filter((m) => m.activo).map((m) => ({ value: String(m.id), label: m.nombre, sublabel: m.departamento })),
    [catalogo],
  );
  const yaLoTiene = !fila && clienteId != null && municipioId ? municipiosClientes.find((f) => f.clienteId === clienteId && f.municipioId === Number(municipioId)) : undefined;
  const cambiaPeriodicidad = fila != null && periodicidad !== fila.periodicidad;

  const alResponder = useEffectEvent((respuesta: ActionState) => {
    if (respuesta.ok) {
      notifySuccess(respuesta.message ?? "Guardado.");
      router.refresh();
      onClose();
    } else if (respuesta.ok === false) notifyError(respuesta.message ?? "No se pudo guardar.");
  });
  useEffect(() => {
    alResponder(state);
  }, [state]);

  return (
    <Modal
      open
      onClose={onClose}
      title={fila ? `${fila.municipio} · ${fila.cliente}` : "Agregar municipio a un cliente"}
      size="lg"
      footer={
        <button
          type="submit"
          form="municipio-cliente-form"
          disabled={pending || clienteId == null || !municipioId || !periodicidad || !!yaLoTiene}
          className={`ml-auto ${CLASE_BOTON_PRIMARIO}`}
        >
          {pending ? <EstadoProcesando>Guardando</EstadoProcesando> : "Guardar"}
        </button>
      }
    >
      <form id="municipio-cliente-form" action={formAction} className="flex flex-col gap-3">
        {fila && <input type="hidden" name="id" value={fila.id} />}
        <input type="hidden" name="municipioId" value={municipioId} />
        <input type="hidden" name="activo" value={activo ? "1" : "0"} />
        {fila ? (
          <>
            <input type="hidden" name="clienteId" value={fila.clienteId} />
            <p className="text-[12.5px] text-ink-600">
              <span className="font-semibold text-ink-800">{fila.cliente}</span> · NIT {fila.nit} declara en <span className="font-semibold text-ink-800">{fila.municipio}</span> ({fila.departamento}). El
              cliente y el municipio no se cambian: si están mal, desactiva esta fila y agrega el correcto.
            </p>
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Cliente</span>
              <SelectorClienteBuscable clients={clientes} value={clienteId} onChange={setClienteId} name="clienteId" />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Municipio</span>
              <SelectBuscable opciones={opcionesMunicipio} value={municipioId} onChange={setMunicipioId} placeholder="Busca el municipio" ariaLabel="Municipio" />
              <span className="text-[11px] text-ink-400">¿No está? Agrégalo en la pestaña Municipios o con la carga masiva.</span>
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Periodicidad</span>
            <select name="periodicidad" value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value)} required className={CLASE_CAMPO}>
              <option value="">Elige la periodicidad</option>
              {PERIODICIDADES_ICA.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 self-end pb-1.5 text-[12.5px] text-ink-700">
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} className="h-3.5 w-3.5 accent-navy-700" />
            Activo: el cliente declara en este municipio
          </label>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={CLASE_ETIQUETA}>Nota (opcional)</span>
          <textarea name="nota" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={MAX_NOTA_MUNICIPIO_CLIENTE} rows={3} className={CLASE_CAMPO} />
        </label>
        {yaLoTiene && (
          <Alerta
            nivel="accion"
            rotulo="Ya existe"
            titulo="El cliente ya tiene este municipio"
            accion={
              <button type="button" onClick={() => onEditar(yaLoTiene)} className={CLASE_BOTON}>
                Editarlo
              </button>
            }
          >
            {yaLoTiene.activo ? "Está activo" : "Está desactivado"}, con periodicidad {yaLoTiene.periodicidad.toLowerCase()}.
          </Alerta>
        )}
        {cambiaPeriodicidad && (
          <Alerta nivel="informativa" titulo="Cambia la periodicidad">
            Desde ahora se esperan los períodos de la nueva periodicidad, y el cliente toma los vencimientos de la tabla de esa periodicidad en el calendario del municipio.
          </Alerta>
        )}
      </form>
    </Modal>
  );
}

/**
 * Carga masiva desde la plantilla, en dos pasos con el mismo archivo: «Revisar» muestra qué hará
 * (municipios nuevos, filas que crea y que actualiza, errores por fila) y «Aplicar carga» la escribe.
 */
function CargaMunicipiosClienteModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch, pending] = useActionState<CargaMunicipiosClienteState, FormData>(cargarMunicipiosCliente, {});
  const [claveArchivo, setClaveArchivo] = useState("");
  const [claveRevisada, setClaveRevisada] = useState("");

  function enviar(paso: "revisar" | "aplicar") {
    if (!formRef.current) return;
    const datos = new FormData(formRef.current);
    datos.set("paso", paso);
    datos.set("firma", state.firma ?? "");
    if (paso === "revisar") setClaveRevisada(claveArchivo);
    startTransition(() => dispatch(datos));
  }

  const alResponder = useEffectEvent((respuesta: CargaMunicipiosClienteState) => {
    if (respuesta.aplicado) {
      notifySuccess(respuesta.message ?? "Carga aplicada.");
      router.refresh();
    } else if (respuesta.ok === false) notifyError(respuesta.message ?? "No se pudo revisar la carga.");
  });
  useEffect(() => {
    alResponder(state);
  }, [state]);

  const aplicada = !!state.aplicado;
  const puedeAplicar = !aplicada && !!state.firma && !(state.errores?.length) && !!claveArchivo && claveRevisada === claveArchivo;

  return (
    <Modal
      open
      onClose={onClose}
      title="Cargar municipios por cliente"
      size="3xl"
      footer={
        aplicada ? undefined : (
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => enviar("revisar")} disabled={pending || !claveArchivo} className={CLASE_BOTON}>
              {pending ? <EstadoProcesando>Procesando</EstadoProcesando> : state.vista ? "Revisar de nuevo" : "Revisar"}
            </button>
            <button type="button" onClick={() => enviar("aplicar")} disabled={pending || !puedeAplicar} className={CLASE_BOTON_PRIMARIO}>
              Aplicar carga
            </button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {aplicada ? (
          <Alerta nivel="resuelta" titulo="Carga aplicada">
            {state.message}
          </Alerta>
        ) : (
          <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-3">
            <p className="text-[12.5px] leading-relaxed text-ink-600">
              Sube <span className="font-semibold">{NOMBRE_PLANTILLA}</span>: una fila por cliente y municipio, con su departamento, su periodicidad (Mensual o Bimestral) y una nota
              opcional. Primero se <span className="font-semibold">revisa</span>: verás los municipios nuevos que se crearán en el catálogo, las filas que se crean, las que se actualizan y los
              errores por fila. Luego se <span className="font-semibold">aplica</span>. Lo que el archivo no trae queda como está. Con un solo error no se carga nada.
            </p>
            <a href={PLANTILLA} download={NOMBRE_PLANTILLA} className={`${CLASE_BOTON} w-fit self-end`}>
              <Icon name="download" size={13} /> Descargar plantilla Excel
            </a>
            <label className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Archivo Excel (.xlsx)</span>
              <CampoArchivo
                name="archivo"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  setClaveArchivo(f ? `${f.name}|${f.size}|${f.lastModified}` : "");
                }}
                className={CLASE_ARCHIVO}
              />
            </label>
          </form>
        )}
        {!aplicada && state.vista && claveRevisada !== claveArchivo && (
          <Alerta nivel="accion" rotulo="Revisa de nuevo">
            Cambiaste el archivo después de la revisión: revísalo antes de aplicar.
          </Alerta>
        )}
        {!aplicada && state.ok === false && state.message && !state.errores && <Alerta nivel="bloquea">{state.message}</Alerta>}
        {state.vista && <VistaCarga vista={state.vista} />}
        {state.errores && state.errores.length > 0 && <ErroresCarga errores={state.errores} />}
        <AvisosCarga avisos={state.avisos} />
      </div>
    </Modal>
  );
}

/** Lo que hará (o hizo) la carga. */
function VistaCarga({ vista }: { vista: VistaCargaMunicipiosCliente }) {
  return (
    <div className="flex flex-col gap-3">
      <Alerta nivel="informativa" titulo="Qué hará la carga">
        {vista.crear.length} municipio(s) de clientes por crear, {vista.actualizar.length} por actualizar y {vista.sinCambios} sin cambios, en {vista.clientes} cliente(s).{" "}
        {vista.municipiosNuevos.length > 0 ? `Se crearán ${vista.municipiosNuevos.length} municipio(s) nuevo(s) en el catálogo.` : "No se crea ningún municipio nuevo en el catálogo."}
      </Alerta>
      {vista.municipiosNuevos.length > 0 && (
        <TablaVista titulo="Municipios nuevos en el catálogo" columnas={["Municipio", "Departamento", "Filas", "Revisa"]}>
          {vista.municipiosNuevos.map((m) => (
            <tr key={`${m.nombre}|${m.departamento}`} className="border-t border-ink-100 align-top">
              <td className="px-2.5 py-1.5 font-medium text-ink-800">{m.nombre}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{m.departamento}</td>
              <td className="px-2.5 py-1.5 tabular-nums text-ink-500">{m.filas.join(", ")}</td>
              <td className="px-2.5 py-1.5">
                {m.avisos.length === 0 ? (
                  <span className="text-ink-400">—</span>
                ) : (
                  <div className="flex flex-col gap-1">
                    {m.avisos.map((a, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-1.5 text-ink-700">
                        <RotuloNivel nivel={a.tipo === "parecido" ? "accion" : "informativa"} rotulo={a.tipo === "parecido" ? "Parecido" : "Homónimo"} />
                        {a.mensaje}
                      </div>
                    ))}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </TablaVista>
      )}
      {vista.crear.length > 0 && (
        <TablaVista titulo="Se crean" columnas={["Fila", "Cliente", "Municipio", "Periodicidad", "Nota"]}>
          {vista.crear.map((f) => (
            <tr key={f.fila} className="border-t border-ink-100">
              <td className="px-2.5 py-1.5 tabular-nums text-ink-500">{f.fila}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.cliente}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.municipio}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.periodicidad}</td>
              <td className="px-2.5 py-1.5 text-ink-500">{f.nota ?? "—"}</td>
            </tr>
          ))}
        </TablaVista>
      )}
      {vista.actualizar.length > 0 && (
        <TablaVista titulo="Se actualizan" columnas={["Fila", "Cliente", "Municipio", "Cambios"]}>
          {vista.actualizar.map((f) => (
            <tr key={f.fila} className="border-t border-ink-100">
              <td className="px-2.5 py-1.5 tabular-nums text-ink-500">{f.fila}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.cliente}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.municipio}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{f.cambios.join(" · ")}</td>
            </tr>
          ))}
        </TablaVista>
      )}
    </div>
  );
}

function TablaVista({ titulo, columnas, children }: { titulo: string; columnas: string[]; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11.5px] font-semibold text-ink-700">{titulo}</span>
      <div className="max-h-60 overflow-y-auto rounded-md border border-ink-150">
        <table className="w-full text-[11.5px]">
          <thead className="sticky top-0 bg-ink-50 text-ink-500">
            <tr className="text-left">
              {columnas.map((c) => (
                <th key={c} className="px-2.5 py-1.5 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}
