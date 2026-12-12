"use client";

import { useActionState, useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { SelectBuscable } from "@/components/select-buscable";
import { Card, CardHeader } from "@/components/ui";
import { eliminarHomologacionIca, guardarHomologacionIca } from "@/app/actions/autoreteica-homologacion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import { CAMPOS_AUXILIARES_ICA, CAMPOS_ICA_EN_USO, campoPausadoIca, esClasificacionIca, nombreClasificacionIca } from "@/lib/impuestos/autoreteica/campos";
import { ETIQUETA_ORIGEN_HOMOLOGACION_ICA, type OrigenHomologacionIca } from "@/lib/impuestos/autoreteica/homologacion";
import type { FilaHomologacionIca } from "@/lib/impuestos/autoreteica/pantalla";
import {
  CLASE_BOTON_FILA,
  CLASE_BOTON_PELIGRO,
  CLASE_BOTON_PRIMARIO,
  CLASE_CAMPO,
  CLASE_ETIQUETA,
  CLASE_FILTRO,
  textoBusqueda,
} from "../municipios-ica/componentes";

type MunicipioOpcion = { id: number; nombre: string; departamento: string; activo: boolean };

const nombreCampo = (campo: string) => (esClasificacionIca(campo) ? nombreClasificacionIca(campo) : campo);
const etiquetaOrigen = (origen: string) => ETIQUETA_ORIGEN_HOMOLOGACION_ICA[origen as OrigenHomologacionIca] ?? origen;
const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

/** Los campos en uso; uno en pausa solo aparece si es el que ya tiene (para no perderlo al editar). */
function OpcionesCampo({ actual }: { actual?: string }) {
  return (
    <>
      <optgroup label="Los campos de la declaración">
        {CAMPOS_ICA_EN_USO.map((c) => <option key={c.clave} value={c.clave}>{c.numero} · {c.nombre}</option>)}
        {actual && campoPausadoIca(actual) && <option value={actual}>{nombreCampo(actual)} (en pausa)</option>}
      </optgroup>
      <optgroup label="Otras clasificaciones">
        {CAMPOS_AUXILIARES_ICA.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}
      </optgroup>
    </>
  );
}

export default function HomologacionIcaClient({
  homologaciones,
  municipios,
  puedeConfigurar,
}: {
  homologaciones: FilaHomologacionIca[];
  municipios: MunicipioOpcion[];
  puedeConfigurar: boolean;
}) {
  const router = useRouter();
  const [busqueda, setBusqueda] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [campo, setCampo] = useState("");
  const [editando, setEditando] = useState<FilaHomologacionIca | "nueva" | null>(null);
  const [eliminando, setEliminando] = useState<FilaHomologacionIca | null>(null);
  const [enProceso, startTransition] = useTransition();

  const municipiosConHomologacion = useMemo(() => {
    const vistos = new Map<number, { id: number; nombre: string; departamento: string }>();
    for (const h of homologaciones) vistos.set(h.municipioId, { id: h.municipioId, nombre: h.municipio, departamento: h.departamento });
    return [...vistos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [homologaciones]);

  const filtradas = useMemo(() => {
    const q = textoBusqueda(busqueda);
    return homologaciones.filter((h) => {
      if (municipio && String(h.municipioId) !== municipio) return false;
      if (campo && h.campo !== campo) return false;
      if (!q) return true;
      return [h.rotulo, h.llave, h.columna, h.renglonVisto, h.municipio, nombreCampo(h.campo), h.actualizadoPor].some((v) => textoBusqueda(v).includes(q));
    });
  }, [homologaciones, busqueda, municipio, campo]);
  const pg = usePagination(filtradas, 50);

  function eliminar(h: FilaHomologacionIca) {
    const datos = new FormData();
    datos.set("id", String(h.id));
    startTransition(async () => {
      const r = await eliminarHomologacionIca({}, datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Homologación eliminada.");
        setEliminando(null);
        router.refresh();
      } else notifyError(r.message ?? "No se pudo eliminar la homologación.");
    });
  }

  const columnas = puedeConfigurar ? 9 : 8;
  return (
    <Card>
      <CardHeader
        title={`Inventario (${homologaciones.length})`}
        right={
          puedeConfigurar ? (
            <button type="button" onClick={() => setEditando("nueva")} className={CLASE_BOTON_PRIMARIO}>
              <Icon name="plus" size={13} /> Agregar homologación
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
            placeholder="Buscar por rótulo, renglón, columna o quién la actualizó"
            aria-label="Buscar homologaciones"
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400"
          />
        </div>
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Municipio
          <select
            value={municipio}
            onChange={(e) => {
              setMunicipio(e.target.value);
              pg.resetToFirstPage();
            }}
            className={CLASE_FILTRO}
          >
            <option value="">Todos</option>
            {municipiosConHomologacion.map((m) => <option key={m.id} value={m.id}>{m.nombre} ({m.departamento})</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Campo
          <select
            value={campo}
            onChange={(e) => {
              setCampo(e.target.value);
              pg.resetToFirstPage();
            }}
            className={`${CLASE_FILTRO} max-w-[260px]`}
          >
            <option value="">Todos</option>
            <OpcionesCampo />
          </select>
        </label>
        <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
              <th className="px-4 py-2 font-semibold">Municipio</th>
              <th className="px-4 py-2 font-semibold">Rótulo original</th>
              <th className="px-4 py-2 font-semibold">Llave</th>
              <th className="px-4 py-2 font-semibold">Columna</th>
              <th className="px-4 py-2 font-semibold">Campo</th>
              <th className="px-4 py-2 font-semibold">Origen</th>
              <th className="px-4 py-2 text-right font-semibold">Veces usada</th>
              <th className="px-4 py-2 font-semibold">Quién y cuándo</th>
              {puedeConfigurar && <th className="px-4 py-2 text-right font-semibold">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {pg.pageItems.length === 0 && (
              <tr>
                <td colSpan={columnas} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                  {homologaciones.length === 0
                    ? "Todavía no hay homologaciones: se aprenden al confirmar declaraciones en AutoReteICA."
                    : "Ninguna homologación coincide con los filtros."}
                </td>
              </tr>
            )}
            {pg.pageItems.map((h) => (
              <tr key={h.id} className="border-b border-ink-50 align-top last:border-0 hover:bg-ink-50">
                <td className="px-4 py-2.5">
                  <div className="font-medium text-ink-800">{h.municipio}</div>
                  <div className="text-[11px] text-ink-400">{h.departamento}</div>
                </td>
                <td className="px-4 py-2.5 text-ink-800">
                  {h.renglonVisto ? <span className="tabular-nums text-ink-500">{h.renglonVisto} · </span> : null}
                  {h.rotulo}
                  {h.aparicion > 1 && <div className="text-[11px] text-ink-500">Aparición {h.aparicion} en el documento</div>}
                </td>
                <td className="max-w-[220px] break-words px-4 py-2.5 text-[11px] text-ink-500">{h.llave}</td>
                <td className="px-4 py-2.5 text-ink-600">{h.columna ?? <span className="text-ink-400">—</span>}</td>
                <td className="px-4 py-2.5 font-medium text-navy-800">{nombreCampo(h.campo)}</td>
                <td className="px-4 py-2.5 text-ink-600">{etiquetaOrigen(h.origen)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{h.usos}</td>
                <td className="px-4 py-2.5 text-[11.5px] text-ink-500">
                  {h.actualizadoPor ?? "—"} · {fechaHora(h.actualizadoEn)}
                  {h.ultimoUsoEn && <div>Último uso: {fechaHora(h.ultimoUsoEn)}</div>}
                </td>
                {puedeConfigurar && (
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditando(h)}
                        title="Cambiar el campo"
                        aria-label={`Editar la homologación de ${h.rotulo} en ${h.municipio}`}
                        className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                      >
                        <Icon name="edit" size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEliminando(h)}
                        title="Eliminar"
                        aria-label={`Eliminar la homologación de ${h.rotulo} en ${h.municipio}`}
                        className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-err-300 hover:bg-err-50 hover:text-err-700`}
                      >
                        <Icon name="trash" size={14} />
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

      {editando && <HomologacionModal homologacion={editando === "nueva" ? null : editando} municipios={municipios} onClose={() => setEditando(null)} />}

      {eliminando && (
        <Modal
          open
          onClose={() => setEliminando(null)}
          title="Eliminar homologación"
          size="md"
          footer={
            <button type="button" onClick={() => eliminar(eliminando)} disabled={enProceso} className={`ml-auto ${CLASE_BOTON_PELIGRO}`}>
              {enProceso ? <EstadoProcesando>Eliminando</EstadoProcesando> : "Eliminar"}
            </button>
          }
        >
          <div className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-600">
            <p>
              Se elimina la homologación de <span className="font-semibold text-ink-800">«{eliminando.rotulo}»</span>
              {eliminando.columna ? ` (${eliminando.columna})` : ""} en {eliminando.municipio} a <span className="font-semibold text-ink-800">{nombreCampo(eliminando.campo)}</span> (usada {eliminando.usos} {eliminando.usos === 1 ? "vez" : "veces"}).
            </p>
            <p>
              Las declaraciones ya confirmadas no cambian. Desde ahora ese rótulo se propone como lo digan otros municipios o la IA, y vuelve a aprenderse al confirmar la próxima
              declaración del municipio.
            </p>
          </div>
        </Modal>
      )}
    </Card>
  );
}

/** Agregar una homologación a mano o cambiar el campo de una existente. */
function HomologacionModal({ homologacion, municipios, onClose }: { homologacion: FilaHomologacionIca | null; municipios: MunicipioOpcion[]; onClose: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ActionState, FormData>(guardarHomologacionIca, {});
  const [municipioId, setMunicipioId] = useState("");
  const [rotulo, setRotulo] = useState("");
  const [campo, setCampo] = useState(homologacion?.campo ?? "");

  const alResponder = useEffectEvent((respuesta: ActionState) => {
    if (respuesta.ok) {
      notifySuccess(respuesta.message ?? "Homologación guardada.");
      router.refresh();
      onClose();
    } else if (respuesta.ok === false) notifyError(respuesta.message ?? "No se pudo guardar la homologación.");
  });
  useEffect(() => {
    alResponder(state);
  }, [state]);

  const opciones = municipios.map((m) => ({ value: String(m.id), label: m.nombre, sublabel: `${m.departamento}${m.activo ? "" : " · inactivo"}` }));
  const listo = homologacion ? campo !== "" : municipioId !== "" && rotulo.trim() !== "" && campo !== "";

  return (
    <Modal
      open
      onClose={onClose}
      title={homologacion ? `Editar homologación · ${homologacion.municipio}` : "Agregar homologación"}
      size="lg"
      footer={
        <button type="submit" form="homologacion-ica-form" disabled={pending || !listo} className={`ml-auto ${CLASE_BOTON_PRIMARIO}`}>
          {pending ? <EstadoProcesando>Guardando</EstadoProcesando> : "Guardar"}
        </button>
      }
    >
      <form id="homologacion-ica-form" action={formAction} className="flex flex-col gap-3 text-[12.5px]">
        {homologacion ? (
          <>
            <input type="hidden" name="id" value={homologacion.id} />
            <div className="rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-ink-700">
              <div>
                <span className="font-semibold text-ink-800">«{homologacion.rotulo}»</span>
                {homologacion.columna ? ` · columna ${homologacion.columna}` : ""}
                {homologacion.aparicion > 1 ? ` · aparición ${homologacion.aparicion}` : ""}
              </div>
              <div className="text-[11.5px] text-ink-500">Hoy va a: {nombreCampo(homologacion.campo)} · usada {homologacion.usos} {homologacion.usos === 1 ? "vez" : "veces"}</div>
            </div>
          </>
        ) : (
          <>
            <input type="hidden" name="municipioId" value={municipioId} />
            <div className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Municipio</span>
              <SelectBuscable opciones={opciones} value={municipioId} onChange={setMunicipioId} placeholder="Busca el municipio" ariaLabel="Municipio" />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Rótulo, como viene en el formulario</span>
              <input name="rotulo" value={rotulo} onChange={(e) => setRotulo(e.target.value)} maxLength={200} placeholder="TOTAL SALDO A CARGO" className={CLASE_CAMPO} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className={CLASE_ETIQUETA}>Columna (solo en formularios en matriz)</span>
                <input name="columna" maxLength={60} placeholder="AVISOS Y TABL" className={CLASE_CAMPO} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={CLASE_ETIQUETA}>Aparición en el documento</span>
                <input name="aparicion" type="number" min={1} max={20} defaultValue={1} className={`${CLASE_CAMPO} tabular-nums`} />
              </label>
            </div>
            <p className="text-[11.5px] leading-relaxed text-ink-500">
              El número del renglón no cuenta: la llave es el rótulo sin tildes, sin número y sin la fórmula, más la columna y cuántas veces se repite el rótulo en el documento
              (2 si es la segunda vez). Así resiste los cambios de numeración del formulario.
            </p>
          </>
        )}
        <label className="flex flex-col gap-1.5">
          <span className={CLASE_ETIQUETA}>Campo</span>
          <select name="campo" value={campo} onChange={(e) => setCampo(e.target.value)} className={CLASE_CAMPO}>
            <option value="">Elige el campo</option>
            <OpcionesCampo actual={campo} />
          </select>
        </label>
        <Alerta nivel="informativa" titulo="Las declaraciones ya confirmadas no cambian">
          La homologación se aplica a las declaraciones que se lean o se abran por confirmar desde ahora, en todos los clientes que declaran en el municipio.
        </Alerta>
      </form>
    </Modal>
  );
}
