"use client";

import { useActionState, useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { Card, CardHeader } from "@/components/ui";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { cambiarEstadoMunicipioIca, eliminarMunicipioIca, guardarMunicipioIca } from "@/app/actions/autoreteica-configuracion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { DEPARTAMENTOS, mensajeParecido, municipiosParecidos, nombreCompletoMunicipio, problemaCodigoDane } from "@/lib/impuestos/autoreteica/municipios";
import { ETIQUETA_CLASE_ICA, OPCIONES_CLASE_MUNICIPIO_ICA, type FilaCatalogoMunicipioIca, type GuardarMunicipioIcaState } from "@/lib/impuestos/autoreteica/pantalla";
import {
  CLASE_BOTON,
  CLASE_BOTON_FILA,
  CLASE_BOTON_PELIGRO,
  CLASE_BOTON_PRIMARIO,
  CLASE_CAMPO,
  CLASE_ETIQUETA,
  CLASE_FILTRO,
  EstadoActivo,
  textoBusqueda,
} from "./componentes";

type FiltroEstado = "activos" | "inactivos" | "todos";

/** Pestaña «Municipios»: el catálogo global. */
export default function PestanaMunicipios({ catalogo, puedeConfigurar }: { catalogo: FilaCatalogoMunicipioIca[]; puedeConfigurar: boolean }) {
  const router = useRouter();
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<FiltroEstado>("activos");
  const [editando, setEditando] = useState<FilaCatalogoMunicipioIca | "nuevo" | null>(null);
  const [eliminando, setEliminando] = useState<FilaCatalogoMunicipioIca | null>(null);
  const [enProceso, startTransition] = useTransition();

  const filtrados = useMemo(() => {
    const q = textoBusqueda(busqueda);
    return catalogo.filter((m) => {
      if (estado === "activos" && !m.activo) return false;
      if (estado === "inactivos" && m.activo) return false;
      if (!q) return true;
      return [m.nombre, m.departamento, m.codigoDane].some((v) => textoBusqueda(v).includes(q));
    });
  }, [catalogo, busqueda, estado]);
  const pg = usePagination(filtrados, 50);
  const inactivos = catalogo.filter((m) => !m.activo).length;

  function cambiarEstado(m: FilaCatalogoMunicipioIca) {
    const datos = new FormData();
    datos.set("id", String(m.id));
    datos.set("activo", m.activo ? "0" : "1");
    startTransition(async () => {
      const r = await cambiarEstadoMunicipioIca({}, datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Estado cambiado.");
        router.refresh();
      } else notifyError(r.message ?? "No se pudo cambiar el estado.");
    });
  }

  function eliminar(m: FilaCatalogoMunicipioIca) {
    const datos = new FormData();
    datos.set("id", String(m.id));
    startTransition(async () => {
      const r = await eliminarMunicipioIca({}, datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Municipio eliminado.");
        setEliminando(null);
        router.refresh();
      } else notifyError(r.message ?? "No se pudo eliminar el municipio.");
    });
  }

  return (
    <Card>
      <CardHeader
        title="Catálogo de municipios"
        right={
          puedeConfigurar ? (
            <button type="button" onClick={() => setEditando("nuevo")} className={CLASE_BOTON_PRIMARIO}>
              <Icon name="plus" size={13} /> Agregar municipio
            </button>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
        <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-md border border-ink-200 bg-white px-3 py-2 text-ink-400 shadow-sm focus-within:border-blue-400">
          <Icon name="search" size={14} />
          <input
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              pg.resetToFirstPage();
            }}
            placeholder="Buscar por municipio, departamento o código DANE"
            aria-label="Buscar municipios"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400"
          />
        </div>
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
            <option value="inactivos">Inactivos ({inactivos})</option>
            <option value="todos">Todos</option>
          </select>
        </label>
        <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1020px] text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
              <th className="px-4 py-2 font-semibold">Municipio</th>
              <th className="px-4 py-2 font-semibold">Departamento</th>
              <th className="px-4 py-2 font-semibold">Clase</th>
              <th className="px-4 py-2 font-semibold">Código DANE</th>
              <th className="px-4 py-2 text-right font-semibold">Clientes</th>
              <th className="px-4 py-2 text-right font-semibold">Vencimientos</th>
              <th className="px-4 py-2 font-semibold">Estado</th>
              <th className="px-4 py-2 font-semibold">Creado por</th>
              {puedeConfigurar && <th className="px-4 py-2 text-right font-semibold">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {pg.pageItems.length === 0 && (
              <tr>
                <td colSpan={puedeConfigurar ? 9 : 8} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                  {catalogo.length === 0 ? "El catálogo está vacío. Agrega los municipios a mano o con la carga masiva de la pestaña Por cliente." : "Ningún municipio coincide con la búsqueda."}
                </td>
              </tr>
            )}
            {pg.pageItems.map((m) => {
              const enUso = m.clientes > 0 || m.vencimientos > 0;
              return (
                <tr key={m.id} className="border-b border-ink-50 last:border-0 hover:bg-ink-50">
                  <td className="px-4 py-2.5 font-medium text-ink-800">{m.nombre}</td>
                  <td className="px-4 py-2.5 text-ink-700">{m.departamento}</td>
                  <td className="px-4 py-2.5 text-ink-700">
                    {m.clase ? (ETIQUETA_CLASE_ICA[m.clase] ?? m.clase) : <span className="text-ink-400" title="Se pide al agregar los documentos del municipio en un cargue">Sin definir</span>}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-ink-600">{m.codigoDane ?? <span className="text-ink-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{m.clientes}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{m.vencimientos}</td>
                  <td className="px-4 py-2.5">
                    <EstadoActivo activo={m.activo} />
                  </td>
                  <td className="px-4 py-2.5 text-[11.5px] text-ink-500">{m.creadoPor ?? "—"}</td>
                  {puedeConfigurar && (
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditando(m)}
                          title="Editar nombre, departamento, clase o código DANE"
                          aria-label={`Editar ${nombreCompletoMunicipio(m)}`}
                          className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                        >
                          <Icon name="edit" size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => cambiarEstado(m)}
                          disabled={enProceso}
                          title={m.activo ? "Inactivar: no se podrá asignar a más clientes" : "Reactivar"}
                          aria-label={`${m.activo ? "Inactivar" : "Reactivar"} ${nombreCompletoMunicipio(m)}`}
                          className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                        >
                          <Icon name={m.activo ? "eye-off" : "eye"} size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEliminando(m)}
                          disabled={enUso}
                          title={enUso ? "Se usa en clientes o en el calendario de vencimientos: inactívalo en vez de eliminarlo" : "Eliminar del catálogo"}
                          aria-label={`Eliminar ${nombreCompletoMunicipio(m)}`}
                          className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-err-300 hover:bg-err-50 hover:text-err-700 disabled:hover:border-ink-200 disabled:hover:bg-white disabled:hover:text-ink-600`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PaginationFooter rangeLabel={pg.rangeLabel} currentPage={pg.page} totalPages={pg.totalPages} onPageChange={pg.setPage} />

      {editando && <MunicipioModal municipio={editando === "nuevo" ? null : editando} catalogo={catalogo} onClose={() => setEditando(null)} />}

      {eliminando && (
        <Modal
          open
          onClose={() => setEliminando(null)}
          title="Eliminar municipio"
          size="md"
          footer={
            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={() => setEliminando(null)} className={CLASE_BOTON}>
                Cancelar
              </button>
              <button type="button" onClick={() => eliminar(eliminando)} disabled={enProceso} className={CLASE_BOTON_PELIGRO}>
                {enProceso ? <EstadoProcesando>Eliminando</EstadoProcesando> : "Eliminar"}
              </button>
            </div>
          }
        >
          <p className="text-[12.5px] leading-relaxed text-ink-600">
            Se elimina <span className="font-semibold text-ink-800">{nombreCompletoMunicipio(eliminando)}</span> del catálogo. Ningún cliente lo usa y no tiene calendario de vencimientos. No se puede deshacer:
            para volver a tenerlo hay que agregarlo de nuevo.
          </p>
        </Modal>
      )}
    </Card>
  );
}

/** Agregar o editar un municipio, con los parecidos del catálogo a la vista antes de guardar. */
function MunicipioModal({ municipio, catalogo, onClose }: { municipio: FilaCatalogoMunicipioIca | null; catalogo: FilaCatalogoMunicipioIca[]; onClose: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<GuardarMunicipioIcaState, FormData>(guardarMunicipioIca, {});
  const [nombre, setNombre] = useState(municipio?.nombre ?? "");
  const [departamento, setDepartamento] = useState(municipio?.departamento ?? "");
  const [codigoDane, setCodigoDane] = useState(municipio?.codigoDane ?? "");
  const [clase, setClase] = useState(municipio?.clase ?? "");

  const parecidos = useMemo(
    () => (nombre.trim() && departamento ? municipiosParecidos({ nombre, departamento }, catalogo, municipio?.id) : []),
    [nombre, departamento, catalogo, municipio?.id],
  );
  const repetido = parecidos.find((p) => p.tipo === "repetido");
  const casiIguales = parecidos.filter((p) => p.tipo === "parecido");
  const homonimos = parecidos.filter((p) => p.tipo === "homonimo");
  // El servidor compara contra el catálogo del momento: si encontró parecidos que aquí no se veían, también se confirman.
  const pideConfirmar = casiIguales.length > 0 || (state.ok === false && (state.parecidos ?? []).some((p) => p.tipo === "parecido"));
  const problemaDane = departamento ? problemaCodigoDane(codigoDane, departamento) : null;

  // Solo cuando llega una respuesta: con los parecidos, el aviso queda dentro de la ventana.
  const alResponder = useEffectEvent((respuesta: GuardarMunicipioIcaState) => {
    if (respuesta.ok) {
      notifySuccess(respuesta.message ?? "Municipio guardado.");
      router.refresh();
      onClose();
    } else if (respuesta.ok === false && !respuesta.parecidos) notifyError(respuesta.message ?? "No se pudo guardar el municipio.");
  });
  useEffect(() => {
    alResponder(state);
  }, [state]);

  return (
    <Modal
      open
      onClose={onClose}
      title={municipio ? `Editar ${nombreCompletoMunicipio(municipio)}` : "Agregar municipio"}
      size="lg"
      footer={
        <button type="submit" form="municipio-ica-form" disabled={pending || !nombre.trim() || !departamento || !!repetido || !!problemaDane} className={`ml-auto ${CLASE_BOTON_PRIMARIO}`}>
          {pending ? <EstadoProcesando>Guardando</EstadoProcesando> : pideConfirmar ? "Guardar de todos modos" : "Guardar"}
        </button>
      }
    >
      <form id="municipio-ica-form" action={formAction} className="flex flex-col gap-3">
        {municipio && <input type="hidden" name="id" value={municipio.id} />}
        <input type="hidden" name="confirmaParecidos" value={pideConfirmar ? "1" : ""} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Municipio o distrito</span>
            <input name="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Itagüí" maxLength={80} required className={CLASE_CAMPO} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Departamento</span>
            <select name="departamento" value={departamento} onChange={(e) => setDepartamento(e.target.value)} required className={CLASE_CAMPO}>
              <option value="">Elige el departamento</option>
              {DEPARTAMENTOS.map((d) => (
                <option key={d.codigoDane} value={d.nombre}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Código DANE (opcional)</span>
            <input
              name="codigoDane"
              value={codigoDane}
              onChange={(e) => setCodigoDane(e.target.value.replace(/\D/g, "").slice(0, 5))}
              inputMode="numeric"
              placeholder="05360"
              className={`${CLASE_CAMPO} tabular-nums`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={CLASE_ETIQUETA}>Clase</span>
            <select name="clase" value={clase} onChange={(e) => setClase(e.target.value)} className={CLASE_CAMPO}>
              <option value="">Sin definir</option>
              {OPCIONES_CLASE_MUNICIPIO_ICA.map((c) => (
                <option key={c.valor} value={c.valor}>
                  {c.etiqueta}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[11.5px] leading-relaxed text-ink-500">
          Escribe el nombre con sus tildes, como debe verse. Dos municipios no pueden tener el mismo nombre y departamento: las tildes, las mayúsculas y la puntuación no cuentan.
        </p>
        <p className="text-[11.5px] leading-relaxed text-ink-500">
          La clase dice si las declaraciones del municipio son solo de autorretención o de retención y autorretención. Es la misma para todos los clientes. Si queda sin definir, se pide al agregar
          los documentos del municipio en un cargue.
        </p>
        {problemaDane && <Alerta nivel="bloquea" rotulo="Corrige el código">{problemaDane}</Alerta>}
        {repetido && (
          <Alerta nivel="bloquea" rotulo="No se puede guardar" titulo="Ya está en el catálogo">
            {mensajeParecido(repetido)}
          </Alerta>
        )}
        {casiIguales.length > 0 && (
          <Alerta nivel="accion" rotulo="Confirma al guardar" titulo="Hay nombres parecidos en el catálogo">
            <ul className="flex list-disc flex-col gap-0.5 pl-4">
              {casiIguales.map((p) => (
                <li key={p.municipio.id}>{mensajeParecido(p)}</li>
              ))}
            </ul>
            <p className="mt-1">Si es otro municipio, guárdalo de todos modos.</p>
          </Alerta>
        )}
        {homonimos.length > 0 && (
          <Alerta nivel="informativa" titulo="El mismo nombre en otro departamento">
            <ul className="flex list-disc flex-col gap-0.5 pl-4">
              {homonimos.map((p) => (
                <li key={p.municipio.id}>{mensajeParecido(p)}</li>
              ))}
            </ul>
          </Alerta>
        )}
        {state.ok === false && state.parecidos && (
          <Alerta nivel={state.parecidos.some((p) => p.tipo === "repetido") ? "bloquea" : "accion"} titulo={state.message}>
            <ul className="flex list-disc flex-col gap-0.5 pl-4">
              {state.parecidos.map((p, i) => (
                <li key={i}>{p.mensaje}</li>
              ))}
            </ul>
          </Alerta>
        )}
      </form>
    </Modal>
  );
}
