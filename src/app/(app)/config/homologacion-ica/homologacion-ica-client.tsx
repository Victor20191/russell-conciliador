"use client";

import { useActionState, useCallback, useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { BarraPestanas, Pestana } from "@/components/pestanas";
import { SelectBuscable } from "@/components/select-buscable";
import { Card, CardHeader, Chip } from "@/components/ui";
import { borrarHomologacionMunicipioIca, eliminarHomologacionIca, guardarHomologacionIca } from "@/app/actions/autoreteica-homologacion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import { CAMPOS_AUXILIARES_ICA, CAMPOS_ICA_EN_USO, campoPausadoIca, esClasificacionIca, nombreClasificacionIca } from "@/lib/impuestos/autoreteica/campos";
import {
  ETIQUETA_ORIGEN_HOMOLOGACION_ICA,
  resumenHomologacionIca,
  type CampoHomologadoIca,
  type OrigenHomologacionIca,
} from "@/lib/impuestos/autoreteica/homologacion";
import type { FilaHomologacionIca } from "@/lib/impuestos/autoreteica/pantalla";
import {
  CLASE_BOTON,
  CLASE_BOTON_FILA,
  CLASE_BOTON_PELIGRO,
  CLASE_BOTON_PRIMARIO,
  CLASE_CAMPO,
  CLASE_ETIQUETA,
  CLASE_FILTRO,
  textoBusqueda,
} from "../municipios-ica/componentes";

type MunicipioOpcion = { id: number; nombre: string; departamento: string; activo: boolean };
/** Un municipio de la lista, con su homologación: lo que se borra con «Borrar homologación». */
type MunicipioHomologadoIca = { id: number; nombre: string; departamento: string; renglones: number; resumen: ReturnType<typeof resumenHomologacionIca> };

const nombreCampo = (campo: string) => (esClasificacionIca(campo) ? nombreClasificacionIca(campo) : campo);
const etiquetaOrigen = (origen: string) => ETIQUETA_ORIGEN_HOMOLOGACION_ICA[origen as OrigenHomologacionIca] ?? origen;
const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const vecesUsada = (usos: number) => `usada ${usos} ${usos === 1 ? "vez" : "veces"}`;

/** El renglón va a un campo (los de la declaración o los otros que suman o restan), no a «No se usa». */
const vaACampo = (campo: string) => campo !== "no_se_usa";
/** La raya azul oscuro a la izquierda de los renglones que van a un campo, como en «Revisar». */
const BARRA_CAMPO = "shadow-[inset_3px_0_0_var(--color-navy-700)]";

type Vista = "renglon" | "campo";
const PESTANAS: { vista: Vista; titulo: string; ayuda: string }[] = [
  { vista: "renglon", titulo: "Renglones del formulario", ayuda: "Cada renglón del formulario y a qué campo va. Con la raya azul y en negrilla, los que van a un campo." },
  { vista: "campo", titulo: "Campos de la declaración", ayuda: "Cómo queda un municipio: a qué renglones va cada campo de la declaración, como en «Revisar»." },
];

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
  const [vista, setVista] = useState<Vista>("renglon");
  const [busqueda, setBusqueda] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [campo, setCampo] = useState("");
  const [editando, setEditando] = useState<FilaHomologacionIca | "nueva" | null>(null);
  const [eliminando, setEliminando] = useState<FilaHomologacionIca | null>(null);
  const [borrando, setBorrando] = useState<MunicipioHomologadoIca | null>(null);
  const cerrarBorrado = useCallback(() => setBorrando(null), []);
  const [enProceso, startTransition] = useTransition();

  const municipiosConHomologacion = useMemo(() => {
    const vistos = new Map<number, { id: number; nombre: string; departamento: string }>();
    for (const h of homologaciones) vistos.set(h.municipioId, { id: h.municipioId, nombre: h.municipio, departamento: h.departamento });
    return [...vistos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [homologaciones]);

  // Llegan en el orden del formulario de cada municipio (homologacion-servidor.ts).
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

  const elegirMunicipio = (valor: string) => {
    setMunicipio(valor);
    pg.resetToFirstPage();
  };
  /** Desde «Campos de la declaración»: los renglones del municipio que van a «No se usa», en «Renglones del formulario». */
  const verNoSeUsan = () => {
    setBusqueda("");
    setCampo("no_se_usa");
    pg.resetToFirstPage();
    setVista("renglon");
  };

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

  // Sin municipio, ni búsqueda, ni campo, las dos pestañas abren con la lista de municipios; con
  // búsqueda o campo, «Renglones del formulario» busca en todos.
  const verMunicipios = !municipio && busqueda.trim() === "" && campo === "";
  const elegido = municipiosConHomologacion.find((m) => String(m.id) === municipio);
  const nombreElegido = elegido ? `${elegido.nombre} (${elegido.departamento})` : "";
  const delMunicipio = municipio ? homologaciones.filter((h) => String(h.municipioId) === municipio) : [];
  const volverAMunicipios = () => elegirMunicipio("");
  const conColumnaMunicipio = !municipio;
  const columnas = (puedeConfigurar ? 9 : 8) - (conColumnaMunicipio ? 0 : 1);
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
      <BarraPestanas
        etiqueta="Cómo se ve la homologación"
        className="px-4 pt-2"
        acciones={<p className="max-w-[520px] text-[11px] leading-snug text-ink-500">{PESTANAS.find((p) => p.vista === vista)?.ayuda}</p>}
      >
        {PESTANAS.map((p) => (
          <Pestana key={p.vista} activa={p.vista === vista} onClick={() => setVista(p.vista)} label={p.titulo} title={p.ayuda} />
        ))}
      </BarraPestanas>
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
        {vista === "renglon" && (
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
        )}
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Municipio
          <select value={municipio} onChange={(e) => elegirMunicipio(e.target.value)} className={CLASE_FILTRO}>
            <option value="">Todos</option>
            {municipiosConHomologacion.map((m) => <option key={m.id} value={m.id}>{m.nombre} ({m.departamento})</option>)}
          </select>
        </label>
        {vista === "renglon" && (
          <>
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
            {!verMunicipios && <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />}
          </>
        )}
      </div>

      {vista === "campo" && municipio ? (
        <ResumenMunicipio
          homologaciones={delMunicipio}
          nombre={nombreElegido}
          puedeConfigurar={puedeConfigurar}
          onEditar={setEditando}
          onVerNoSeUsan={verNoSeUsan}
          onVolver={volverAMunicipios}
        />
      ) : vista === "campo" || verMunicipios ? (
        <MunicipiosHomologados
          homologaciones={homologaciones}
          municipios={municipiosConHomologacion}
          onElegir={(id) => elegirMunicipio(String(id))}
          onBorrar={puedeConfigurar ? setBorrando : null}
          texto={
            vista === "campo"
              ? "Elige un municipio para ver a qué renglones va cada campo de su declaración."
              : "Elige un municipio para ver sus renglones en el orden del formulario. Para buscar en todos los municipios, escribe en el buscador o elige un campo."
          }
        />
      ) : (
        <>
          {municipio && (
            <EncabezadoMunicipio
              nombre={nombreElegido}
              detalle={filtradas.length === delMunicipio.length ? `${delMunicipio.length} renglones, en el orden del formulario` : `${filtradas.length} de ${delMunicipio.length} renglones`}
              onVolver={volverAMunicipios}
            />
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-[12.5px]">
              <thead>
                <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
                  {conColumnaMunicipio && <th className="px-4 py-2 font-semibold">Municipio</th>}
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
                {pg.pageItems.map((h) => {
                  const conCampo = vaACampo(h.campo);
                  return (
                    <tr key={h.id} className="border-b border-ink-50 align-top last:border-0 hover:bg-ink-50">
                      {conColumnaMunicipio && (
                        <td className={`px-4 py-2.5 ${conCampo ? BARRA_CAMPO : ""}`}>
                          <div className="font-medium text-ink-800">{h.municipio}</div>
                          <div className="text-[11px] text-ink-400">{h.departamento}</div>
                        </td>
                      )}
                      <td className={`px-4 py-2.5 ${conCampo ? "font-semibold text-ink-900" : "text-ink-400"} ${conCampo && !conColumnaMunicipio ? BARRA_CAMPO : ""}`}>
                        {h.renglonVisto ? <span className={`font-normal tabular-nums ${conCampo ? "text-ink-500" : "text-ink-400"}`}>{h.renglonVisto} · </span> : null}
                        {h.rotulo}
                        {h.aparicion > 1 && <div className="text-[11px] font-normal text-ink-500">Aparición {h.aparicion} en el documento</div>}
                      </td>
                      <td className={`max-w-[220px] break-words px-4 py-2.5 text-[11px] ${conCampo ? "text-ink-500" : "text-ink-400"}`}>{h.llave}</td>
                      <td className={`px-4 py-2.5 ${conCampo ? "text-ink-600" : "text-ink-400"}`}>{h.columna ?? <span className="text-ink-400">—</span>}</td>
                      <td className={`px-4 py-2.5 ${conCampo ? "font-semibold text-navy-800" : "text-ink-400"}`}>{nombreCampo(h.campo)}</td>
                      <td className="px-4 py-2.5 text-ink-600">{etiquetaOrigen(h.origen)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{h.usos}</td>
                      <td className="px-4 py-2.5 text-[11.5px] text-ink-500">
                        {h.actualizadoPor ?? "—"} · {fechaHora(h.actualizadoEn)}
                        {h.ultimoUsoEn && <div>Último uso: {fechaHora(h.ultimoUsoEn)}</div>}
                      </td>
                      {puedeConfigurar && (
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            <BotonEditar h={h} onEditar={setEditando} />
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
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationFooter rangeLabel={pg.rangeLabel} currentPage={pg.page} totalPages={pg.totalPages} onPageChange={pg.setPage} />
        </>
      )}

      {editando && <HomologacionModal homologacion={editando === "nueva" ? null : editando} municipios={municipios} onClose={() => setEditando(null)} />}

      {borrando && <BorrarHomologacionMunicipioModal municipio={borrando} onClose={cerrarBorrado} />}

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
              {eliminando.columna ? ` (${eliminando.columna})` : ""} en {eliminando.municipio} a <span className="font-semibold text-ink-800">{nombreCampo(eliminando.campo)}</span> ({vecesUsada(eliminando.usos)}).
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

/** El lápiz de una homologación: cambia el campo. */
function BotonEditar({ h, onEditar }: { h: FilaHomologacionIca; onEditar: (h: FilaHomologacionIca) => void }) {
  return (
    <button
      type="button"
      onClick={() => onEditar(h)}
      title="Cambiar el campo"
      aria-label={`Editar la homologación de ${h.rotulo}${h.columna ? ` (${h.columna})` : ""} en ${h.municipio}`}
      className={`${CLASE_BOTON_FILA} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
    >
      <Icon name="edit" size={14} />
    </button>
  );
}

/** Arriba de un municipio, en las dos pestañas: volver a la lista de municipios, el nombre y un detalle. */
function EncabezadoMunicipio({ nombre, detalle, onVolver }: { nombre: string; detalle: string; onVolver: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pt-3 text-[12px] text-ink-600">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
        <Icon name="chev-l" size={13} /> Todos los municipios
      </button>
      <span className="text-ink-300">/</span>
      <span className="font-semibold text-ink-800">{nombre}</span>
      <span>· {detalle}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// La lista de municipios y «Campos de la declaración»
// ---------------------------------------------------------------------------------------------

const TH = "px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500";

/** Lo primero de las dos pestañas: los municipios, cuántos campos tiene cada uno; al pulsarlo se ve el suyo. */
function MunicipiosHomologados({
  homologaciones,
  municipios,
  onElegir,
  onBorrar,
  texto,
}: {
  homologaciones: FilaHomologacionIca[];
  municipios: { id: number; nombre: string; departamento: string }[];
  onElegir: (id: number) => void;
  /** «Borrar homologación» del municipio; null sin permiso para configurar. */
  onBorrar: ((m: MunicipioHomologadoIca) => void) | null;
  texto: string;
}) {
  const filas = useMemo(
    () =>
      municipios.map((m): MunicipioHomologadoIca => {
        const propias = homologaciones.filter((h) => h.municipioId === m.id);
        return { ...m, renglones: propias.length, resumen: resumenHomologacionIca(propias) };
      }),
    [homologaciones, municipios],
  );
  if (filas.length === 0) {
    return <p className="px-4 py-10 text-center text-[12.5px] text-ink-400">Todavía no hay homologaciones: se aprenden al confirmar declaraciones en AutoReteICA.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <p className="px-4 pt-3 text-[12px] text-ink-600">{texto}</p>
      <table className="mt-2 w-full min-w-[640px] max-w-[960px] text-[12.5px]">
        <thead>
          <tr className="border-y border-ink-100">
            <th className={TH}>Municipio</th>
            <th className={`${TH} text-right`}>Campos con renglón</th>
            <th className={`${TH} text-right`}>Renglones homologados</th>
            <th className={`${TH} text-right`}>Van a «No se usa»</th>
            {onBorrar && (
              <th className={TH}>
                <span className="sr-only">Acciones</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {filas.map((m) => (
            <tr key={m.id} className="border-b border-ink-50 last:border-0 hover:bg-ink-50">
              <td className="px-4 py-2.5">
                <button type="button" onClick={() => onElegir(m.id)} className="text-left font-medium text-blue-700 hover:underline">
                  {m.nombre}
                </button>
                <div className="text-[11px] text-ink-400">{m.departamento}</div>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-800">
                {m.resumen.conRenglon} de {m.resumen.pedidos}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">{m.renglones}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-500">{m.resumen.noSeUsan}</td>
              {onBorrar && (
                <td className="px-4 py-2 text-right">
                  <button type="button" onClick={() => onBorrar(m)} className={`${CLASE_BOTON} whitespace-nowrap py-1 text-[12px]`} title={`Borra los ${m.renglones} renglones homologados de ${m.nombre}`}>
                    <Icon name="trash" size={12} /> Borrar homologación
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * «Borrar homologación» de un municipio, con confirmación: borra todos sus renglones, que desaparecen de
 * las dos pestañas. Las declaraciones confirmadas no cambian.
 */
function BorrarHomologacionMunicipioModal({ municipio, onClose }: { municipio: MunicipioHomologadoIca; onClose: () => void }) {
  const router = useRouter();
  const [state, action, enviando] = useActionState<ActionState, FormData>(borrarHomologacionMunicipioIca, {});
  useEffect(() => {
    if (state.message == null) return;
    if (state.ok) {
      notifySuccess(state.message);
      onClose();
      router.refresh();
    } else notifyError(state.message);
  }, [state, onClose, router]);
  const n = municipio.renglones;
  const { conRenglon, pedidos, noSeUsan } = municipio.resumen;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Borrar la homologación de ${municipio.nombre}`}
      size="md"
      footer={
        <button type="submit" form="borrar-homologacion-municipio-ica" disabled={enviando} className={`ml-auto inline-flex items-center gap-1.5 ${CLASE_BOTON_PELIGRO}`}>
          {enviando ? <EstadoProcesando>Borrando</EstadoProcesando> : <><Icon name="trash" size={13} /> {n === 1 ? "Sí, borrar el renglón" : `Sí, borrar los ${n} renglones`}</>}
        </button>
      }
    >
      <form id="borrar-homologacion-municipio-ica" action={action} className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-600">
        <input type="hidden" name="municipioId" value={municipio.id} />
        <input type="hidden" name="cantidad" value={n} />
        <p>
          Se borra{n === 1 ? " el renglón homologado" : `n los ${n} renglones homologados`} de <span className="font-semibold text-ink-800">{municipio.nombre}</span> ({municipio.departamento}):{" "}
          {conRenglon} de {pedidos} campos con renglón y {noSeUsan} {noSeUsan === 1 ? "renglón que va" : "renglones que van"} a «No se usa».
        </p>
        <p className="font-semibold text-err-700">
          Se borra de las dos pestañas: el municipio desaparece de «Renglones del formulario» y de «Campos de la declaración». No se puede deshacer.
        </p>
        <p>
          Las declaraciones ya confirmadas no cambian. Desde ahora sus rótulos se proponen como lo digan otros municipios o la IA, también en las declaraciones del municipio que
          estén por confirmar (lo clasificado a mano en «Revisar» se conserva), y se vuelven a aprender al confirmar. La bitácora guarda cada renglón con su campo.
        </p>
      </form>
    </Modal>
  );
}

/** «Campos de la declaración» de un municipio: los campos de la declaración, como en «Revisar», y sus renglones. */
function ResumenMunicipio({
  homologaciones,
  nombre,
  puedeConfigurar,
  onEditar,
  onVerNoSeUsan,
  onVolver,
}: {
  homologaciones: FilaHomologacionIca[];
  nombre: string;
  puedeConfigurar: boolean;
  onEditar: (h: FilaHomologacionIca) => void;
  onVerNoSeUsan: () => void;
  onVolver: () => void;
}) {
  const resumen = useMemo(() => resumenHomologacionIca(homologaciones), [homologaciones]);

  const seccion = (titulo: string, nota: string) => (
    <tr className="border-b border-ink-150 bg-white">
      <th colSpan={3} scope="colgroup" className="px-4 pb-1.5 pt-3 text-left font-normal">
        <span className="text-[12px] font-semibold text-navy-800">{titulo}</span> <span className="text-[11px] text-ink-500">· {nota}</span>
      </th>
    </tr>
  );
  const fila = (c: CampoHomologadoIca<FilaHomologacionIca>) => {
    const esTotal = c.clave === "total_a_pagar";
    const delCalendario = c.clave === "fecha_vencimiento";
    return (
      <tr key={c.clave} className={`align-top ${esTotal ? "border-t-2 border-navy-700 bg-ink-50" : "border-b border-ink-100 last:border-0"}`}>
        <td className="w-[34%] px-4 py-2">
          {c.numero && <span className="font-semibold text-navy-800">{c.numero}</span>} <span className={esTotal ? "font-bold text-navy-800" : "text-ink-700"}>{c.nombre}</span>
          {c.nota && <span className="block text-[11px] text-ink-500">{c.nota}</span>}
        </td>
        <td className="whitespace-nowrap px-4 py-2">
          {delCalendario ? (
            <span className="text-[11.5px] text-ink-500">Del calendario de vencimientos</span>
          ) : c.renglones.length > 0 ? (
            <Chip label="Con renglón" tone="ok" />
          ) : (
            <Chip label="Sin renglón" tone="info" />
          )}
        </td>
        <td className="px-4 py-2">
          {c.renglones.length === 0 ? (
            <span className="text-ink-400">—</span>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {c.renglones.map((h) => (
                <li key={h.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="break-words">
                      {h.renglonVisto && <span className="tabular-nums text-ink-500">{h.renglonVisto} · </span>}
                      <span className="font-semibold text-ink-900">{h.rotulo}</span>
                      {h.columna && <span className="text-ink-600"> · columna {h.columna}</span>}
                      {h.aparicion > 1 && <span className="text-ink-600"> · aparición {h.aparicion}</span>}
                    </div>
                    <div className="text-[11px] text-ink-500">
                      {etiquetaOrigen(h.origen)} · {vecesUsada(h.usos)}
                    </div>
                  </div>
                  {puedeConfigurar && <BotonEditar h={h} onEditar={onEditar} />}
                </li>
              ))}
            </ul>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="overflow-x-auto">
      <EncabezadoMunicipio nombre={nombre} detalle={`${resumen.conRenglon} de ${resumen.pedidos} campos con renglón`} onVolver={onVolver} />
      <p className="px-4 pt-1 text-[11.5px] leading-relaxed text-ink-500">
        Un campo sin renglón no lo propone esta homologación: en la próxima lectura lo proponen la de otro municipio o la IA, si lo encuentran, y si no, se clasifica en
        «Revisar» o se marca «No viene».
      </p>
      <table className="mt-2 w-full min-w-[820px] text-[12.5px]">
        <thead>
          <tr className="border-y border-ink-150 bg-ink-50">
            <th className={TH}>Campo</th>
            <th className={`${TH} w-[150px]`}>Estado</th>
            <th className={TH}>Renglón del formulario</th>
          </tr>
        </thead>
        <tbody>
          {seccion("Datos de la presentación", "fechas y radicado: no entran en el total")}
          {resumen.datos.map(fila)}
        </tbody>
        <tbody className="border-t border-ink-150">
          {seccion("Valores", "suman o restan para llegar al total a pagar")}
          {resumen.valores.map(fila)}
        </tbody>
      </table>
      {(resumen.noSeUsan > 0 || resumen.enPausa.length > 0) && (
        <div className="flex flex-col gap-1 border-t border-ink-100 px-4 py-2.5 text-[11.5px] text-ink-500">
          {resumen.noSeUsan > 0 && (
            <p>
              {resumen.noSeUsan === 1 ? "1 renglón va" : `${resumen.noSeUsan} renglones van`} a «No se usa»:{" "}
              <button type="button" onClick={onVerNoSeUsan} className="font-medium text-blue-700 hover:underline">
                verlos en «Renglones del formulario»
              </button>
              .
            </p>
          )}
          {resumen.enPausa.length > 0 && (
            <p>
              Van a un campo en pausa: {resumen.enPausa.map((h) => `${h.renglonVisto ? `${h.renglonVisto} · ` : ""}«${h.rotulo}» (${nombreCampo(h.campo)})`).join(", ")}.
            </p>
          )}
        </div>
      )}
    </div>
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
