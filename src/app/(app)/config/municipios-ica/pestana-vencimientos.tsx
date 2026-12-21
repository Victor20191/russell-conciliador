"use client";

import { CampoArchivo } from "@/components/campo-archivo";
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
import { fmtDate } from "@/lib/format";
import { esPeriodicidadIca } from "@/lib/impuestos/autoreteica/municipios";
import {
  calendariosEmpezadosIca,
  DIGITOS_NIT_ICA,
  digitoVencimientoIca,
  etiquetaPeriodoCalendarioIca,
  llavePeriodoCalendarioIca,
  mesVencimientoIca,
  nombreMesIca,
  periodosSinCalendarioIca,
} from "@/lib/impuestos/autoreteica/vencimientos";
import type { ClienteOpcionIca, FilaCalendarioIcaPantalla, FilaCatalogoMunicipioIca, FilaMunicipioClienteIca } from "@/lib/impuestos/autoreteica/pantalla";
import type { ImportVencimientosIcaState } from "@/lib/import/vencimientos-ica";
import { AvisosCarga, CLASE_ARCHIVO, CLASE_BOTON, CLASE_BOTON_PRIMARIO, CLASE_ETIQUETA, CLASE_FILTRO, ErroresCarga } from "./componentes";
import { hrefMunicipiosIca } from "./tabs";

type Mostrar = "todo" | "cargados" | "faltan";

/** Una fila de la tabla: un período con calendario o uno que falta (lo usan los clientes o su calendario está a medias). */
type FilaTabla = {
  clave: string;
  municipioId: number;
  municipio: string;
  departamento: string;
  periodicidad: string;
  mesFinal: number;
  periodo: string;
  /** null: el período no tiene calendario. */
  calendario: FilaCalendarioIcaPantalla | null;
};

/** «15» si el dígito vence en el mes del período; si no, «01/04». */
function textoDia(fecha: string | undefined, vence: { anio: number; mes: number } | null): string {
  if (!fecha) return "";
  if (vence && Number(fecha.slice(0, 4)) === vence.anio && Number(fecha.slice(5, 7)) === vence.mes) return String(Number(fecha.slice(8, 10)));
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** Pestaña «Vencimientos»: el calendario de cada municipio por período y último dígito del NIT. */
export default function PestanaVencimientos({
  catalogo,
  municipiosClientes,
  clientes,
  clienteId,
  anio,
  opcionesAnio,
  municipioId,
  calendario,
  puedeConfigurar,
}: {
  catalogo: FilaCatalogoMunicipioIca[];
  municipiosClientes: FilaMunicipioClienteIca[];
  clientes: ClienteOpcionIca[];
  clienteId: number | null;
  anio: number;
  opcionesAnio: number[];
  municipioId: number | null;
  calendario: FilaCalendarioIcaPantalla[];
  puedeConfigurar: boolean;
}) {
  const router = useRouter();
  const [cargando, setCargando] = useState(false);
  const [mostrar, setMostrar] = useState<Mostrar>("todo");
  const cliente = clienteId != null ? (clientes.find((c) => c.id === clienteId) ?? null) : null;
  const digito = cliente ? digitoVencimientoIca(cliente.nit) : null;

  // Lo que usan los clientes (de la cartera o el elegido): municipio activo con su periodicidad.
  const usos = useMemo(
    () => municipiosClientes.filter((f) => f.activo && esPeriodicidadIca(f.periodicidad) && (clienteId == null || f.clienteId === clienteId)),
    [municipiosClientes, clienteId],
  );
  const delCliente = useMemo(() => new Set(usos.map((u) => `${u.municipioId}|${u.periodicidad}`)), [usos]);

  const filas = useMemo<FilaTabla[]>(() => {
    const cargados = calendario.filter((c) => clienteId == null || delCliente.has(`${c.municipioId}|${c.periodicidad}`));
    // Sin cliente, también los huecos de los calendarios a medias, aunque nadie declare en ese municipio.
    const empezados = clienteId == null ? calendariosEmpezadosIca(calendario, anio, new Set(catalogo.filter((m) => m.activo).map((m) => m.id))) : [];
    const faltan = periodosSinCalendarioIca([...usos, ...empezados], calendario, anio);
    const todas: FilaTabla[] = [
      ...cargados.map((c) => ({ clave: llavePeriodoCalendarioIca(c), municipioId: c.municipioId, municipio: c.municipio, departamento: c.departamento, periodicidad: c.periodicidad, mesFinal: c.mesFinal, periodo: c.periodo, calendario: c })),
      ...faltan.map((f) => ({
        clave: llavePeriodoCalendarioIca({ ...f, anio }),
        municipioId: f.municipioId,
        municipio: f.municipio,
        departamento: f.departamento,
        periodicidad: f.periodicidad,
        mesFinal: f.mesFinal,
        periodo: etiquetaPeriodoCalendarioIca(f.periodicidad, f.mesFinal),
        calendario: null,
      })),
    ];
    return todas
      .filter((f) => municipioId == null || f.municipioId === municipioId)
      .sort(
        (a, b) =>
          a.municipio.localeCompare(b.municipio, "es") || a.departamento.localeCompare(b.departamento, "es") || a.periodicidad.localeCompare(b.periodicidad, "es") || a.mesFinal - b.mesFinal,
      );
  }, [calendario, catalogo, usos, delCliente, clienteId, municipioId, anio]);
  const conCalendario = filas.filter((f) => f.calendario != null).length;
  const porCargar = filas.length - conCalendario;
  const visibles = filas.filter((f) => mostrar === "todo" || (mostrar === "cargados" ? f.calendario != null : f.calendario == null));

  // El filtro de municipio: los que tienen calendario en el año o usan los clientes (y el elegido).
  const opcionesMunicipio = useMemo(() => {
    const ids = new Set([...calendario.map((c) => c.municipioId), ...usos.map((u) => u.municipioId), ...(municipioId != null ? [municipioId] : [])]);
    return catalogo.filter((m) => ids.has(m.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
  }, [catalogo, calendario, usos, municipioId]);

  function ir(cambio: { clienteId?: number | null; anio?: number; municipioId?: number | null }) {
    router.replace(
      hrefMunicipiosIca({
        pestana: "vencimientos",
        clienteId: cambio.clienteId !== undefined ? cambio.clienteId : clienteId,
        anio: cambio.anio ?? anio,
        municipioId: cambio.municipioId !== undefined ? cambio.municipioId : municipioId,
      }),
      { scroll: false },
    );
  }

  const params = new URLSearchParams({ anio: String(anio) });
  if (municipioId != null) params.set("municipio", String(municipioId));
  if (clienteId != null) params.set("cliente", String(clienteId));
  const plantilla = `/config/municipios-ica/plantilla-vencimientos?${params.toString()}`;
  const municipiosCliente = [...new Map(usos.map((u) => [u.municipioId, u])).values()];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
            Año
            <select value={anio} onChange={(e) => ir({ anio: Number(e.target.value) })} className={`${CLASE_FILTRO} tabular-nums`}>
              {opcionesAnio.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
            Municipio
            <select value={municipioId ?? ""} onChange={(e) => ir({ municipioId: e.target.value ? Number(e.target.value) : null })} className={`${CLASE_FILTRO} max-w-[260px]`}>
              <option value="">Todos</option>
              {opcionesMunicipio.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre} · {m.departamento}
                </option>
              ))}
            </select>
          </label>
          <div className="flex min-w-[300px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-600">
            <span className="shrink-0">Cliente (opcional)</span>
            <SelectorClienteBuscable clients={clientes} value={clienteId} onChange={(id) => ir({ clienteId: id })} className="min-w-0 flex-1" />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
            Mostrar
            <select value={mostrar} onChange={(e) => setMostrar(e.target.value as Mostrar)} className={CLASE_FILTRO}>
              <option value="todo">Todo</option>
              <option value="cargados">Con calendario</option>
              <option value="faltan">Por cargar</option>
            </select>
          </label>
        </div>
      </Card>

      {cliente && usos.length === 0 ? (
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
          El cliente toma las fechas del calendario de los municipios donde declara: agrégalos primero.
        </Alerta>
      ) : cliente ? (
        <>
          {digito == null && (
            <Alerta nivel="bloquea" titulo={`El NIT de ${cliente.name} no trae dígitos`}>
              La fecha de vencimiento sale del último dígito del NIT (sin el de verificación): corrige el NIT del cliente en Clientes.
            </Alerta>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Municipios activos" value={String(municipiosCliente.length)} hint={municipiosCliente.map((u) => `${u.municipio} (${u.periodicidad.toLowerCase()})`).join(" · ")} />
            <StatCard label="Último dígito del NIT" value={digito != null ? String(digito) : "—"} tone="blue" hint={`NIT ${cliente.nit}: su columna va resaltada`} />
            <StatCard
              label="Con fecha"
              value={`${conCalendario} de ${filas.length}`}
              tone={filas.length > 0 && porCargar === 0 ? "ok" : "warn"}
              hint={`períodos de ${anio} con calendario, según la periodicidad de cada municipio`}
            />
          </div>
        </>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Municipios con calendario" value={String(new Set(filas.filter((f) => f.calendario).map((f) => f.municipioId)).size)} hint={`en ${anio}`} />
          <StatCard label="Períodos cargados" value={String(conCalendario)} hint="cada uno con la fecha de los 10 dígitos" />
          <StatCard label="Por cargar" value={String(porCargar)} tone={porCargar === 0 ? "ok" : "warn"} hint="períodos que usan los clientes o que faltan en un calendario ya empezado" />
        </div>
      )}

      <Card>
        <CardHeader
          title={`Calendario de vencimientos ${anio}${cliente ? ` · ${cliente.name}` : ""}`}
          right={
            puedeConfigurar ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setCargando(true)} className={CLASE_BOTON_PRIMARIO}>
                  <Icon name="upload" size={13} /> Cargar vencimientos
                </button>
                <a href={plantilla} download className={CLASE_BOTON}>
                  <Icon name="download" size={13} /> Descargar plantilla
                </a>
              </div>
            ) : undefined
          }
        />
        {filas.length === 0 ? (
          <EmptyState
            icon="calendar"
            title={`No hay calendarios en ${anio}`}
            description={
              puedeConfigurar
                ? "Descarga la plantilla, escribe el día de vencimiento de cada último dígito del NIT y súbela con «Cargar vencimientos»."
                : "Los vencimientos los cargan el Gerente, el Socio o un administrador."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-[12.5px]">
              <thead>
                <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
                  <th className="px-4 py-2 font-semibold">Municipio</th>
                  <th className="px-3 py-2 font-semibold">Periodicidad</th>
                  <th className="px-3 py-2 font-semibold">Período</th>
                  <th className="px-3 py-2 font-semibold">Vence en</th>
                  {DIGITOS_NIT_ICA.map((d) => (
                    <th
                      key={d}
                      className={`w-10 px-1 py-2 text-center font-semibold tabular-nums ${d === digito ? "bg-navy-50 text-navy-700" : ""}`}
                      title={d === digito ? `Último dígito del NIT de ${cliente?.name}` : `NIT terminado en ${d}`}
                    >
                      {d}
                    </th>
                  ))}
                  <th className="px-4 py-2 font-semibold">Cargado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <tr>
                    <td colSpan={DIGITOS_NIT_ICA.length + 5} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                      {mostrar === "faltan" ? "No falta ningún período." : "Ningún período tiene calendario todavía."}
                    </td>
                  </tr>
                )}
                {visibles.map((f) => {
                  const c = f.calendario;
                  const vence = c ? mesVencimientoIca(Object.values(c.fechas)) : null;
                  return (
                    <tr key={f.clave} className="border-b border-ink-50 last:border-0 hover:bg-ink-50">
                      <td className="px-4 py-2">
                        <div className="text-ink-800">{f.municipio}</div>
                        <div className="text-[11px] text-ink-400">{f.departamento}</div>
                      </td>
                      <td className="px-3 py-2 text-ink-700">{f.periodicidad}</td>
                      <td className="px-3 py-2 text-ink-700">{f.periodo}</td>
                      <td className="px-3 py-2 text-ink-700">{vence ? `${nombreMesIca(vence.mes)} ${vence.anio}` : ""}</td>
                      {c ? (
                        DIGITOS_NIT_ICA.map((d) => (
                          <td
                            key={d}
                            className={`px-1 py-2 text-center tabular-nums ${d === digito ? "bg-navy-50 font-semibold text-navy-700" : "text-ink-700"}`}
                            title={c.fechas[d] ? `NIT terminado en ${d}: ${c.fechas[d]!.split("-").reverse().join("/")}` : undefined}
                          >
                            {textoDia(c.fechas[d], vence)}
                          </td>
                        ))
                      ) : (
                        <td colSpan={DIGITOS_NIT_ICA.length} className="px-3 py-2 text-[11.5px] text-warn-700">
                          Sin calendario: cárgalo con la plantilla.
                        </td>
                      )}
                      <td className="px-4 py-2 text-[11.5px] text-ink-500">
                        {c && (
                          <>
                            <div>{fmtDate(c.cargadoEn)}</div>
                            {c.cargadoPor && <div className="text-ink-400">{c.cargadoPor}</div>}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {cargando && <CargaVencimientosModal anio={anio} plantilla={plantilla} onClose={() => setCargando(false)} />}
    </div>
  );
}

function CargaVencimientosModal({ anio, plantilla, onClose }: { anio: number; plantilla: string; onClose: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ImportVencimientosIcaState, FormData>(importarVencimientosIca, {});
  const [archivo, setArchivo] = useState("");

  const alResponder = useEffectEvent((respuesta: ImportVencimientosIcaState) => {
    if (respuesta.ok) {
      notifySuccess(respuesta.message ?? "Calendario cargado.");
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
      title="Cargar vencimientos"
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
          <Alerta nivel="resuelta" titulo="Calendario cargado">
            {state.resumen
              ? `${state.resumen.creados} período(s) nuevo(s), ${state.resumen.actualizados} cambiado(s) y ${state.resumen.sinCambios} sin cambios. ${state.resumen.sinFecha} fila(s) sin días se omitieron.`
              : state.message}
            {state.municipiosNuevos && state.municipiosNuevos.length > 0 && (
              <span className="mt-1 block">
                Se agregaron al catálogo {state.municipiosNuevos.length} municipio(s), con la clase sin definir: {state.municipiosNuevos.join(", ")}.
              </span>
            )}
          </Alerta>
        ) : (
          <form id="vencimientos-ica-form" action={formAction} className="flex flex-col gap-3">
            <p className="text-[12.5px] leading-relaxed text-ink-600">
              La plantilla de {anio} trae los calendarios ya cargados y, en blanco, los períodos sin fecha que usan los clientes o que faltan en un calendario ya empezado. Va una fila por municipio, periodicidad y
              período, con el año y el mes en que vence y, en las columnas del 1 al 0, el día de vencimiento de los NIT que terminan en ese dígito (si un dígito vence en otro mes, la
              fecha completa, DD/MM/AAAA).
            </p>
            <p className="text-[12.5px] leading-relaxed text-ink-600">
              Puedes subir uno o varios municipios, de cualquier año: cada fila crea o reemplaza el calendario de ese período y lo que no viene en el archivo no cambia. Las filas sin días
              se omiten. Un municipio que no está en el catálogo se agrega con la carga si la fila trae su departamento. Con un solo error no se carga nada.
            </p>
            <a href={plantilla} download className={`${CLASE_BOTON} w-fit self-end`}>
              <Icon name="download" size={13} /> Descargar plantilla
            </a>
            <label className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Archivo Excel (.xlsx)</span>
              <CampoArchivo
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
