"use client";

import { CampoArchivo } from "@/components/campo-archivo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { useAnunciarPestanaAyuda } from "@/components/ayuda/contexto";
import { ProgresoCola, useColaLectura } from "@/components/cola-lectura";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { LeyendaAlertas } from "@/components/leyenda-alertas";
import { Modal } from "@/components/modal";
import { SeleccionOculta } from "@/components/seleccion-oculta";
import { BarraPestanas, Pestana } from "@/components/pestanas";
import { SelectBuscable } from "@/components/select-buscable";
import { Card, Chip } from "@/components/ui";
import {
  confirmarDeclaracionesIca,
  descartarDeclaracionesIca,
  descartarDeclaracionIca,
  importarDeclaracionIca,
  incluirMunicipiosCargueIca,
  prepararMunicipioCargueIca,
} from "@/app/actions/autoreteica-cargues";
import { notifyActionState, notifyError, notifySuccess } from "@/lib/client-notifications";
import { numeroCampoIca } from "@/lib/impuestos/autoreteica/campos";
import { formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";
import { resumenCola } from "@/lib/cola-lectura";
import type { ActionState } from "@/lib/definitions";
import { fechaCorteTexto, tipoCorte } from "@/lib/impuestos/impuestos-dian";
import { ACEPTA_ARCHIVO_FORMULARIO } from "@/lib/impuestos/retencion/archivo-formulario";
import { DEPARTAMENTOS, PERIODICIDADES_ICA } from "@/lib/impuestos/autoreteica/municipios";
import { marcaMunicipioIca, periodosTardeIca, textoResumenCompletitudIca, type FilaCompletitudIca } from "@/lib/impuestos/autoreteica/completitud";
import { municipiosPorExplicarIca } from "@/lib/impuestos/autoreteica/conciliacion";
import { nivelAlertaControlIca } from "@/lib/impuestos/autoreteica/revision";
import { separarEscogidasIca } from "@/lib/impuestos/autoreteica/lista-declaraciones";
import { alternarVisibles, conClaves, estadoSeleccionVisible } from "@/lib/ui/seleccion-filas";
import { hrefMunicipiosIca } from "@/app/(app)/config/municipios-ica/tabs";
import type {
  CargueIcaVista,
  DeclaracionConfirmadaIca,
  DeclaracionPorConfirmarIca,
  MunicipioCargueIcaVista,
  MunicipioOpcionIca,
  ResultadoConfirmacionBloqueIca,
  ResultadoMunicipioDocumentosIca,
} from "@/lib/impuestos/autoreteica/pantalla";
import { ETIQUETA_CLASE_ICA, OPCIONES_CLASE_MUNICIPIO_ICA } from "@/lib/impuestos/autoreteica/pantalla";
import type { TabCargueIca } from "./tabs";
import { PestanaCompletitud, PestanaOportunidad, PestanaValores, RetirarMunicipioModal, VolverAIncluir, type MunicipioParaRetirar, type RetiroMunicipioIca } from "./completitud-client";
import { PestanaConciliacion } from "./conciliacion-client";
import { BarraFiltrosIca, SinCoincidencias, ThOrden, useListaIca } from "./filtros-lista";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const CLASE_CAMPO = "h-9 w-full rounded-md border border-ink-200 bg-white px-2.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400";

/** Lo que llega puesto al abrir «Agregar documentos»: el municipio de la fila, o ninguno. */
type Apertura = { municipioId: number | null };

/** Lo que muestra el modal de descarte (una por confirmar o una confirmada). */
type ParaDescartar = { id: number; municipio: string; periodo: string | null; nombreArchivo: string; confirmada: boolean };

const rutaRevisar = (cargueId: number, id: number) => `/impuestos/autoreteica/${cargueId}/declaraciones/${id}`;

export default function CargueIcaClient({
  cargue,
  puedeCargar,
  puedeMarcar,
  puedeEliminar,
  municipiosCatalogo,
  periodicidadesCliente,
}: {
  cargue: CargueIcaVista;
  puedeCargar: boolean;
  /** Excluye cuentas de la conciliación y pone marcas a sus diferencias (`impuestos:editar`). */
  puedeMarcar: boolean;
  /** Descarta declaraciones confirmadas (`impuestos:eliminar`). */
  puedeEliminar: boolean;
  municipiosCatalogo: MunicipioOpcionIca[];
  /** Periodicidad de cada municipio en la configuración del cliente. */
  periodicidadesCliente: Record<number, string>;
}) {
  const [tab, setTab] = useState<TabCargueIca>("municipios");
  useAnunciarPestanaAyuda(tab);
  const [agregando, setAgregando] = useState<Apertura | null>(null);
  const [descartando, setDescartando] = useState<ParaDescartar | null>(null);
  const [retirando, setRetirando] = useState<RetiroMunicipioIca | null>(null);
  // Lo que se descarta al retirar: sus declaraciones del año sin descartar, por confirmar y confirmadas.
  const retirar = (m: MunicipioParaRetirar) => {
    const x = cargue.municipios.find((c) => c.municipioId === m.municipioId);
    const porConfirmar = x?.porConfirmar ?? 0;
    setRetirando({ ...m, porConfirmar, confirmadas: Math.max(0, (x?.documentos ?? 0) - porConfirmar) });
  };
  const activos = cargue.municipios.filter((m) => m.estado === "activo");
  const resumen = cargue.completitud.resumen;
  const tardias = periodosTardeIca(cargue.valores);

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3 text-[12.5px]">
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <Dato etiqueta="NIT" valor={cargue.nitCliente} />
            <Dato etiqueta="Año" valor={String(cargue.anio)} />
            <Dato etiqueta="Fecha de corte" valor={`${fechaCorteTexto(cargue.anio, cargue.mesCorte)} · ${tipoCorte(cargue.mesCorte).toLowerCase()}`} />
            <Dato etiqueta="Municipios" valor={String(activos.length)} />
          </div>
          <span className="inline-flex flex-wrap gap-1.5">
            <a href={`/api/impuestos/autoreteica/cargues/${cargue.id}/excel`} download className={BOTON_SECUNDARIO}>
              <Icon name="download" size={13} /> Descargar Excel
            </a>
            {puedeCargar && (
              <button type="button" onClick={() => setAgregando({ municipioId: null })} className={BOTON_PRIMARIO}>
                <Icon name="upload" size={13} /> Agregar documentos
              </button>
            )}
          </span>
        </div>
        <p className="mt-2 text-[12.5px] font-semibold text-ink-800">{textoResumenCompletitudIca(resumen)}</p>
        <p className="mt-1 text-[11.5px] text-ink-400">Las declaraciones y las causales son del cliente y el año: las comparten el precierre y el cierre del año.</p>
      </Card>

      <LeyendaAlertas />

      <BarraPestanas etiqueta="Vistas del cargue">
        <Pestana activa={tab === "municipios"} label="Municipios" conteo={activos.length} onClick={() => setTab("municipios")} />
        <Pestana activa={tab === "completitud"} label="Completitud" conteo={resumen.faltan} onClick={() => setTab("completitud")} />
        <Pestana activa={tab === "oportunidad"} label="Oportunidad" conteo={tardias} onClick={() => setTab("oportunidad")} />
        <Pestana activa={tab === "valores"} label="Valores" onClick={() => setTab("valores")} />
        <Pestana activa={tab === "conciliacion"} label="Conciliación" conteo={municipiosPorExplicarIca(cargue.conciliacion.resultado)} onClick={() => setTab("conciliacion")} />
      </BarraPestanas>

      {tab === "completitud" && (
        <PestanaCompletitud
          cargueId={cargue.id}
          completitud={cargue.completitud}
          hrefVencimientos={hrefMunicipiosIca({ pestana: "vencimientos", clienteId: cargue.clienteId, anio: cargue.anio })}
          puedeCargar={puedeCargar}
          onAgregar={(municipioId) => setAgregando({ municipioId })}
          onRetirar={retirar}
        />
      )}

      {tab === "oportunidad" && <PestanaOportunidad valores={cargue.valores} />}
      {tab === "valores" && <PestanaValores valores={cargue.valores} />}
      {tab === "conciliacion" && <PestanaConciliacion cargue={cargue} puedeCargar={puedeCargar} puedeMarcar={puedeMarcar} />}

      {tab === "municipios" && cargue.sinIncluir.length > 0 && <SinIncluir cargue={cargue} puedeCargar={puedeCargar} />}

      {tab === "municipios" && (
        <TablaMunicipios
          cargueId={cargue.id}
          municipios={cargue.municipios}
          filas={cargue.completitud.filas}
          puedeCargar={puedeCargar}
          onVerCompletitud={() => setTab("completitud")}
          onAgregar={(municipioId) => setAgregando({ municipioId })}
          onRetirar={retirar}
        />
      )}

      {tab === "municipios" && cargue.porConfirmar.length > 0 && (
        <ListaPorConfirmar
          cargueId={cargue.id}
          declaraciones={cargue.porConfirmar}
          puedeCargar={puedeCargar}
          onDescartar={(d) => setDescartando({ id: d.id, municipio: d.municipio, periodo: d.periodo, nombreArchivo: d.nombreArchivo, confirmada: false })}
        />
      )}

      {tab === "municipios" && cargue.confirmadas.length > 0 && (
        <ListaConfirmadas
          cargueId={cargue.id}
          declaraciones={cargue.confirmadas}
          puedeEliminar={puedeEliminar}
          onDescartar={(d) => setDescartando({ id: d.id, municipio: d.municipio, periodo: d.periodo, nombreArchivo: d.nombreArchivo, confirmada: true })}
        />
      )}

      {agregando && (
        <AgregarDocumentosModal
          cargue={cargue}
          apertura={agregando}
          municipiosCatalogo={municipiosCatalogo}
          periodicidadesCliente={periodicidadesCliente}
          onClose={() => setAgregando(null)}
        />
      )}
      {descartando && <DescartarModal declaracion={descartando} onClose={() => setDescartando(null)} />}
      {retirando && <RetirarMunicipioModal cargueId={cargue.id} municipio={retirando} puedeEliminar={puedeEliminar} onClose={() => setRetirando(null)} />}
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <span className="text-ink-500">{etiqueta}: </span>
      <span className="font-semibold text-ink-800">{valor}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Municipios
// ---------------------------------------------------------------------------------------------

/** Los períodos del municipio hasta el corte: completo (verde) o qué le falta, con paso a «Completitud». */
function MarcaMunicipio({ fila, onVerCompletitud }: { fila: FilaCompletitudIca | undefined; onVerCompletitud: () => void }) {
  if (!fila) return null;
  const { nivel, conteo, detalle } = marcaMunicipioIca(fila);
  if (nivel == null) return <span className="text-[11.5px] text-ink-500">{conteo}</span>;
  if (nivel === "resuelta") {
    return (
      <span title={`Completo: ${conteo} períodos hasta el corte`}>
        <RotuloNivel nivel={nivel} rotulo={conteo} />
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onVerCompletitud}
      title="Ver en Completitud qué período falta"
      aria-label={`${fila.nombre}: incompleto, ${conteo} períodos hasta el corte. ${detalle}. Ver en Completitud`}
      className="inline-flex flex-wrap items-center gap-1.5 text-left hover:underline"
    >
      <RotuloNivel nivel={nivel} rotulo={conteo} />
      <span className="text-[11.5px] text-ink-600">{detalle}</span>
    </button>
  );
}

function TablaMunicipios({
  cargueId,
  municipios,
  filas,
  puedeCargar,
  onVerCompletitud,
  onAgregar,
  onRetirar,
}: {
  cargueId: number;
  municipios: MunicipioCargueIcaVista[];
  /** La completitud de los municipios activos. */
  filas: FilaCompletitudIca[];
  puedeCargar: boolean;
  onVerCompletitud: () => void;
  onAgregar: (municipioId: number) => void;
  onRetirar: (m: MunicipioParaRetirar) => void;
}) {
  if (municipios.length === 0) {
    return (
      <Card className="px-4 py-6 text-[12.5px] text-ink-500">
        El cargue todavía no tiene municipios. {puedeCargar ? "Agrégalos con «Agregar documentos»: el municipio queda también en la configuración del cliente." : ""}
      </Card>
    );
  }
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full min-w-[720px] text-[12.5px]">
        <thead>
          <tr className="border-b border-ink-150 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
            <th className="px-3 py-2">Municipio</th>
            <th className="px-3 py-2">Periodicidad</th>
            <th className="px-3 py-2 text-right">Declaraciones del año</th>
            <th className="py-2 pl-8 pr-3">Períodos al corte</th>
            <th className="px-3 py-2 text-right">Por confirmar</th>
            {puedeCargar && <th className="px-3 py-2"><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        <tbody>
          {municipios.map((m) => {
            const retirado = m.estado !== "activo";
            return (
              <tr key={m.municipioId} className={`border-b border-ink-100 last:border-0 ${retirado ? "text-ink-400" : ""}`}>
                <td className="px-3 py-2">
                  <div className="font-semibold text-navy-800">{m.nombre}</div>
                  <div className="text-[11px] text-ink-400">{m.departamento}</div>
                </td>
                <td className="px-3 py-2">{m.periodicidad}</td>
                <td className="px-3 py-2 text-right tabular-nums">{m.documentos}</td>
                <td className="py-2 pl-8 pr-3 tabular-nums">
                  {retirado ? <Chip label="Retirado" tone="ink" /> : <MarcaMunicipio fila={filas.find((f) => f.municipioId === m.municipioId)} onVerCompletitud={onVerCompletitud} />}
                  {retirado && m.motivoRetiro && <div className="mt-1 max-w-[280px] text-[11px] text-ink-500">Motivo: {m.motivoRetiro}</div>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{m.porConfirmar > 0 ? <span className="font-semibold text-warn-700">{m.porConfirmar}</span> : "0"}</td>
                {puedeCargar && (
                  <td className="px-3 py-2 text-right">
                    {retirado ? (
                      <span className="inline-flex justify-end">
                        <VolverAIncluir cargueId={cargueId} municipioId={m.municipioId} />
                      </span>
                    ) : (
                      <span className="inline-flex gap-1.5">
                        <button type="button" onClick={() => onAgregar(m.municipioId)} className={BOTON_SECUNDARIO}>
                          <Icon name="upload" size={12} /> Agregar documentos
                        </button>
                        <button type="button" onClick={() => onRetirar({ municipioId: m.municipioId, nombre: m.nombre, departamento: m.departamento })} className={BOTON_SECUNDARIO}>
                          <Icon name="x" size={12} /> Retirar
                        </button>
                      </span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/** Municipios configurados para el cliente que no están en el cargue: se incluyen con su periodicidad. */
function SinIncluir({ cargue, puedeCargar }: { cargue: CargueIcaVista; puedeCargar: boolean }) {
  const [state, action, incluyendo] = useActionState<ActionState, FormData>(incluirMunicipiosCargueIca, {});
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Municipios incluidos.", error: "No se pudieron incluir los municipios." });
  }, [state]);
  const n = cargue.sinIncluir.length;
  const titulo = n === 1 ? "1 municipio configurado para el cliente no está en este cargue" : `${n} municipios configurados para el cliente no están en este cargue`;
  return (
    <Alerta
      nivel={puedeCargar ? "accion" : "informativa"}
      rotulo={puedeCargar ? "Inclúyelos si declaran en el año" : undefined}
      titulo={titulo}
      accion={puedeCargar && n > 1 ? (
        <form action={action}>
          <input type="hidden" name="cargueId" value={cargue.id} />
          {cargue.sinIncluir.map((m) => <input key={m.municipioId} type="hidden" name="municipioId" value={m.municipioId} />)}
          <button type="submit" disabled={incluyendo} className={BOTON_SECUNDARIO}>{incluyendo ? <EstadoProcesando>Incluyendo</EstadoProcesando> : "Incluir todos"}</button>
        </form>
      ) : undefined}
    >
      <ul className="flex flex-col gap-1">
        {cargue.sinIncluir.map((m) => (
          <li key={m.municipioId} className="flex flex-wrap items-center gap-2">
            <span><span className="font-semibold text-ink-800">{m.nombre}</span> <span className="text-ink-500">({m.departamento}) · {m.periodicidad}</span></span>
            {puedeCargar && (
              <form action={action}>
                <input type="hidden" name="cargueId" value={cargue.id} />
                <input type="hidden" name="municipioId" value={m.municipioId} />
                <button type="submit" disabled={incluyendo} className={BOTON_SECUNDARIO}>Incluir</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </Alerta>
  );
}

// ---------------------------------------------------------------------------------------------
// Por confirmar
// ---------------------------------------------------------------------------------------------

/**
 * Los controles son los de «Revisar» al abrirla, con sus colores: magenta si hay que corregir un dato,
 * ámbar si se resuelve eligiendo (clasificar, «No viene», el tipo de la sanción), azul claro el aviso.
 */
function ResumenControles({ d }: { d: DeclaracionPorConfirmarIca }) {
  const bloquean = d.controles.filter((c) => c.nivel === "bloquea");
  const avisos = d.controles.length - bloquean.length;
  const nivelBloqueo = bloquean.some((c) => nivelAlertaControlIca(c) === "bloquea") ? "bloquea" : "accion";
  if (d.controles.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-ok-700">
        <Icon name="check" size={13} stroke={2.4} /> Sin observaciones
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {bloquean.length > 0 && <RotuloNivel nivel={nivelBloqueo} rotulo={bloquean.length === 1 ? "1 por resolver" : `${bloquean.length} por resolver`} />}
      {avisos > 0 && <RotuloNivel nivel="informativa" rotulo={avisos === 1 ? "1 aviso" : `${avisos} avisos`} />}
    </span>
  );
}

function ListaPorConfirmar({
  cargueId,
  declaraciones,
  puedeCargar,
  onDescartar,
}: {
  cargueId: number;
  declaraciones: DeclaracionPorConfirmarIca[];
  puedeCargar: boolean;
  onDescartar: (d: DeclaracionPorConfirmarIca) => void;
}) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const [seleccion, setSeleccion] = useState<ReadonlySet<number>>(() => new Set());
  const [confirmando, setConfirmando] = useState(false);
  const [descartandoEscogidas, setDescartandoEscogidas] = useState(false);
  const cerrarDescarte = useCallback(() => setDescartandoEscogidas(false), []);
  // Sin cambio si ya está vacía: no vuelve a pintar la lista.
  const soltarSeleccion = useCallback(() => setSeleccion((s) => (s.size === 0 ? s : new Set())), []);
  const lista = useListaIca(declaraciones);
  const th = { orden: lista.orden, onOrdenar: lista.ordenar };
  // Filtrar no suelta lo marcado: confirmar o descartar va sobre todas las escogidas, se vean o no.
  const escogidas = declaraciones.filter((d) => seleccion.has(d.id));
  const visibles = lista.visibles.map((d) => d.id);
  const sel = estadoSeleccionVisible(seleccion, visibles, escogidas.length);
  const columnas = puedeCargar ? 9 : 8;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-500">
          Por confirmar ({lista.filtrando ? `${lista.visibles.length} de ${declaraciones.length}` : declaraciones.length})
        </h2>
        {puedeCargar && (
          <span className="inline-flex flex-wrap items-center gap-2 text-[12px] text-ink-600">
            {escogidas.length > 0 && (
              <>
                <span>
                  {escogidas.length === 1 ? "1 escogida" : `${escogidas.length} escogidas`} <SeleccionOculta ocultas={sel.ocultas} />
                </span>
                <button type="button" onClick={soltarSeleccion} className="font-semibold text-blue-600 hover:underline">
                  Limpiar
                </button>
              </>
            )}
            <button
              type="button"
              disabled={escogidas.length === 0}
              onClick={() => setDescartandoEscogidas(true)}
              className={BOTON_SECUNDARIO}
              title={escogidas.length === 0 ? "Escoge las declaraciones con las casillas de la lista" : undefined}
            >
              <Icon name="trash" size={12} /> Descartar seleccionadas{escogidas.length > 0 ? ` (${escogidas.length})` : ""}
            </button>
            <button
              type="button"
              disabled={escogidas.length === 0}
              onClick={() => setConfirmando(true)}
              className={BOTON_PRIMARIO}
              title={escogidas.length === 0 ? "Escoge las declaraciones con las casillas de la lista" : undefined}
            >
              <Icon name="file-check" size={12} /> Confirmar seleccionadas{escogidas.length > 0 ? ` (${escogidas.length})` : ""}
            </button>
          </span>
        )}
      </div>
      <Card className="overflow-x-auto p-0">
        <BarraFiltrosIca filas={declaraciones} lista={lista} conClase conControles textoBusqueda="Buscar por municipio, período, número o archivo" />
        <table className="w-full min-w-[960px] text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-150 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
              {puedeCargar && (
                <th className="w-9 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Escoger todas las que se ven"
                    title="Escoger todas las que se ven"
                    checked={sel.todas}
                    ref={(el) => {
                      if (el) el.indeterminate = sel.algunas;
                    }}
                    disabled={visibles.length === 0}
                    onChange={() => setSeleccion((s) => alternarVisibles(s, visibles))}
                  />
                </th>
              )}
              <ThOrden etiqueta="Municipio" columna="municipio" {...th} />
              <ThOrden etiqueta="Período" columna="periodo" {...th} />
              <ThOrden etiqueta="Clase" columna="clase" {...th} />
              <ThOrden etiqueta="Tipo" columna="tipo" {...th} />
              <ThOrden etiqueta="Número" columna="numero" {...th} />
              <ThOrden etiqueta="Archivo" columna="archivo" {...th} />
              <ThOrden etiqueta="Controles" columna="controles" {...th} />
              <th className="px-3 py-2"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {lista.visibles.length === 0 && <SinCoincidencias columnas={columnas} onLimpiar={lista.limpiar} />}
            {lista.visibles.map((d) => (
              <FilaPorConfirmar
                key={d.id}
                cargueId={cargueId}
                d={d}
                columnas={columnas}
                abierta={abierta === d.id}
                onAlternar={() => setAbierta((a) => (a === d.id ? null : d.id))}
                escoger={puedeCargar ? { marcada: seleccion.has(d.id), onCambiar: () => setSeleccion((s) => conClaves(s, [d.id], !s.has(d.id))) } : null}
                puedeDescartar={puedeCargar}
                onDescartar={() => onDescartar(d)}
              />
            ))}
          </tbody>
        </table>
      </Card>
      {confirmando && (
        <ConfirmarSeleccionadasModal cargueId={cargueId} escogidas={escogidas} onClose={() => setConfirmando(false)} onConfirmadas={soltarSeleccion} />
      )}
      {descartandoEscogidas && (
        <DescartarSeleccionadasModal cargueId={cargueId} escogidas={escogidas} onClose={cerrarDescarte} onDescartadas={soltarSeleccion} />
      )}
    </section>
  );
}

function FilaPorConfirmar({
  cargueId,
  d,
  columnas,
  abierta,
  onAlternar,
  escoger,
  puedeDescartar,
  onDescartar,
}: {
  cargueId: number;
  d: DeclaracionPorConfirmarIca;
  columnas: number;
  abierta: boolean;
  onAlternar: () => void;
  /** La casilla para «Confirmar seleccionadas», o null sin permiso para confirmar. */
  escoger: { marcada: boolean; onCambiar: () => void } | null;
  puedeDescartar: boolean;
  onDescartar: () => void;
}) {
  return (
    <>
      <tr className={`border-b border-ink-100 last:border-0 align-top ${escoger?.marcada ? "bg-blue-50/60" : ""}`}>
        {escoger && (
          <td className="w-9 px-3 py-2">
            <input
              type="checkbox"
              checked={escoger.marcada}
              onChange={escoger.onCambiar}
              aria-label={`Escoger ${d.municipio}${d.periodo ? ` · ${d.periodo}` : ""} (${d.nombreArchivo})`}
            />
          </td>
        )}
        <td className="px-3 py-2 font-semibold text-navy-800">
          {d.municipio}
          {d.reabierta && <span className="block text-[11px] font-normal text-ink-500" title="Estuvo confirmada y se reabrió para corregirla">Reabierta</span>}
        </td>
        <td className="whitespace-nowrap px-3 py-2">{d.periodo ?? <span className="text-err-700">Sin período</span>}</td>
        <td className="px-3 py-2">{d.clase ?? <span className="text-ink-400">—</span>}</td>
        <td className="px-3 py-2">{d.tipo}</td>
        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-ink-600">{d.numero ?? <span className="text-ink-400">—</span>}</td>
        <td className="max-w-[220px] truncate px-3 py-2 text-[11.5px] text-ink-500" title={d.nombreArchivo}>{d.nombreArchivo}</td>
        <td className="px-3 py-2">
          <button type="button" onClick={onAlternar} disabled={d.controles.length === 0} className="text-left disabled:cursor-default" aria-expanded={abierta} title={d.controles.length ? "Ver los controles" : undefined}>
            <ResumenControles d={d} />
          </button>
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-right">
          <span className="inline-flex gap-1.5">
            <Link href={rutaRevisar(cargueId, d.id)} className={BOTON_PRIMARIO}>
              <Icon name="edit" size={12} /> Revisar
            </Link>
            {d.tieneOriginal && (
              <a href={`/api/impuestos/autoreteica/declaraciones/${d.id}`} target="_blank" rel="noopener noreferrer" className={BOTON_SECUNDARIO}>
                <Icon name="eye" size={12} /> Ver original
              </a>
            )}
            {puedeDescartar && (
              <button type="button" onClick={onDescartar} className={BOTON_SECUNDARIO}>
                <Icon name="trash" size={12} /> Descartar
              </button>
            )}
          </span>
        </td>
      </tr>
      {abierta && d.controles.length > 0 && (
        <tr className="border-b border-ink-100 bg-ink-50/60">
          <td colSpan={columnas} className="px-3 py-2">
            <ul className="flex flex-col gap-1.5">
              {/* Primero lo que impide confirmar, como en «Revisar». */}
              {[...d.controles.filter((c) => c.nivel === "bloquea"), ...d.controles.filter((c) => c.nivel !== "bloquea")].map((c, i) => (
                <li key={`${c.clave}-${i}`} className="flex items-start gap-2 text-[12px] text-ink-700">
                  <RotuloNivel nivel={nivelAlertaControlIca(c)} rotulo={c.nivel === "bloquea" ? "Por resolver" : "Aviso"} className="mt-0.5 shrink-0" />
                  <span>{c.mensaje}</span>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function DescartarModal({ declaracion, onClose }: { declaracion: ParaDescartar; onClose: () => void }) {
  const [state, action, enviando] = useActionState<ActionState, FormData>(descartarDeclaracionIca, {});
  useEffect(() => {
    notifyActionState(state, { success: "Declaración descartada.", error: "No se pudo descartar la declaración." });
    if (state.ok) onClose();
  }, [state, onClose]);
  return (
    <Modal open onClose={onClose} title="Descartar declaración" size="md" footer={
      <button
        type="submit"
        form="descartar-declaracion-ica"
        disabled={enviando}
        className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-err-400 disabled:opacity-60"
      >
        {enviando ? <EstadoProcesando>Descartando</EstadoProcesando> : <><Icon name="trash" size={14} /> Sí, descartar</>}
      </button>
    }>
      <form id="descartar-declaracion-ica" action={action} className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <input type="hidden" name="id" value={declaracion.id} />
        <p>
          Se descarta la declaración de <span className="font-semibold text-ink-900">{declaracion.municipio}</span>
          {declaracion.periodo ? ` · ${declaracion.periodo}` : ""} ({declaracion.nombreArchivo}){declaracion.confirmada ? ", que está confirmada" : ""}.
        </p>
        <p className="text-ink-500">
          Deja de contar en el cargue y el archivo se puede volver a cargar.{declaracion.confirmada ? " Sus valores confirmados dejan de usarse; la homologación aprendida se conserva." : ""} El descarte queda en la bitácora.
        </p>
      </form>
    </Modal>
  );
}

/** «Descartar seleccionadas»: con confirmación, descarta las escogidas de «Por confirmar», también las que el filtro oculta. */
function DescartarSeleccionadasModal({
  cargueId,
  escogidas,
  onClose,
  onDescartadas,
}: {
  cargueId: number;
  escogidas: DeclaracionPorConfirmarIca[];
  onClose: () => void;
  /** Suelta la selección cuando se descartaron. */
  onDescartadas: () => void;
}) {
  const [state, action, enviando] = useActionState<ActionState, FormData>(descartarDeclaracionesIca, {});
  useEffect(() => {
    if (state.message == null) return;
    if (state.ok) {
      notifySuccess(state.message);
      onDescartadas();
      onClose();
    } else notifyError(state.message);
  }, [state, onClose, onDescartadas]);
  const n = escogidas.length;
  return (
    <Modal open onClose={onClose} title="Descartar seleccionadas" size="lg" footer={
      <button
        type="submit"
        form="descartar-seleccionadas-ica"
        disabled={enviando || n === 0}
        className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-err-400 disabled:opacity-60"
      >
        {enviando ? <EstadoProcesando>Descartando</EstadoProcesando> : <><Icon name="trash" size={14} /> {n === 1 ? "Sí, descartarla" : `Sí, descartar las ${n}`}</>}
      </button>
    }>
      <form id="descartar-seleccionadas-ica" action={action} className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <input type="hidden" name="cargueId" value={cargueId} />
        {escogidas.map((d) => <input key={d.id} type="hidden" name="ids" value={d.id} />)}
        <p>{n === 1 ? "Se descarta esta declaración por confirmar:" : `Se descartan estas ${n} declaraciones por confirmar:`}</p>
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {escogidas.map((d) => (
            <li key={d.id} className="flex items-start gap-2">
              <Icon name="trash" size={12} className="mt-0.5 shrink-0 text-ink-500" />
              <NombreDeclaracion d={d} />
            </li>
          ))}
        </ul>
        <p className="text-ink-500">Dejan de contar en el cargue y sus archivos se pueden volver a cargar. Cada descarte queda en la bitácora.</p>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Confirmadas y confirmación en bloque
// ---------------------------------------------------------------------------------------------

const fechaHoraCorta = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

/** Las confirmadas ya se atendieron: llegan contraídas, con su conteo. Al contraerlas se conservan los filtros. */
function ListaConfirmadas({
  cargueId,
  declaraciones,
  puedeEliminar,
  onDescartar,
}: {
  cargueId: number;
  declaraciones: DeclaracionConfirmadaIca[];
  puedeEliminar: boolean;
  onDescartar: (d: DeclaracionConfirmadaIca) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const lista = useListaIca(declaraciones);
  const th = { orden: lista.orden, onOrdenar: lista.ordenar };
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-500">
        <button
          type="button"
          onClick={() => setAbierta((a) => !a)}
          aria-expanded={abierta}
          title={abierta ? "Contraer la lista" : "Expandir la lista"}
          className="inline-flex items-center gap-1.5 rounded uppercase tracking-wide hover:text-navy-700"
        >
          Confirmadas ({lista.filtrando ? `${lista.visibles.length} de ${declaraciones.length}` : declaraciones.length})
          <Icon name={abierta ? "chev-d" : "chev-r"} size={15} stroke={2.2} />
        </button>
      </h2>
      {abierta && <Card className="overflow-x-auto p-0">
        <BarraFiltrosIca filas={declaraciones} lista={lista} textoBusqueda="Buscar por municipio, período, número, archivo o establecimiento" />
        <table className="w-full min-w-[960px] text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-150 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
              <ThOrden etiqueta="Municipio" columna="municipio" {...th} />
              <ThOrden etiqueta="Período" columna="periodo" {...th} />
              <ThOrden etiqueta="Tipo" columna="tipo" {...th} />
              <ThOrden etiqueta="Número" columna="numero" {...th} />
              <ThOrden etiqueta={`Total a pagar (${numeroCampoIca("total_a_pagar")})`} columna="total" numerica {...th} />
              <ThOrden etiqueta="Confirmada" columna="confirmada" {...th} />
              <th className="px-3 py-2"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {lista.visibles.length === 0 && <SinCoincidencias columnas={7} onLimpiar={lista.limpiar} />}
            {lista.visibles.map((d) => (
              <tr key={d.id} className="border-b border-ink-100 align-top last:border-0">
                <td className="px-3 py-2">
                  <div className="font-semibold text-navy-800">{d.municipio}</div>
                  {d.establecimiento && <div className="text-[11px] text-ink-500">{d.establecimiento}</div>}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{d.periodo ?? "—"}</td>
                <td className="px-3 py-2">{d.tipo}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-ink-600">{d.numero ?? <span className="text-ink-400">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-800">{d.totalAPagar == null ? <span className="text-ink-400">No viene</span> : `$ ${formatoPesosIca(Number(d.totalAPagar))}`}</td>
                <td className="px-3 py-2 text-[11.5px] text-ink-500">{d.confirmadoPor ?? "—"} · {fechaHoraCorta(d.confirmadoEn)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <span className="inline-flex gap-1.5">
                    <Link href={rutaRevisar(cargueId, d.id)} className={BOTON_SECUNDARIO}>
                      <Icon name="eye" size={12} /> Ver
                    </Link>
                    {puedeEliminar && (
                      <button type="button" onClick={() => onDescartar(d)} className={BOTON_SECUNDARIO}>
                        <Icon name="trash" size={12} /> Descartar
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>}
    </section>
  );
}

/** Municipio, período y archivo de una declaración, en una línea. */
function NombreDeclaracion({ d }: { d: { municipio: string; periodo: string | null; nombreArchivo: string } }) {
  return (
    <span>
      <span className="font-semibold text-ink-800">{d.municipio}</span>
      {d.periodo ? ` · ${d.periodo}` : ""} <span className="text-ink-500">({d.nombreArchivo})</span>
    </span>
  );
}

/**
 * «Confirmar seleccionadas»: separa las escogidas. Las que tienen algo (por resolver o un aviso) se
 * confirman una por una en «Revisar», y se dice cuáles; las demás se confirman aquí. El servidor vuelve
 * a calcular cada una antes de confirmarla y deja por confirmar la que cambió, diciendo por qué.
 */
function ConfirmarSeleccionadasModal({
  cargueId,
  escogidas,
  onClose,
  onConfirmadas,
}: {
  cargueId: number;
  escogidas: DeclaracionPorConfirmarIca[];
  onClose: () => void;
  /** Suelta la selección cuando se confirmó alguna. */
  onConfirmadas: () => void;
}) {
  const router = useRouter();
  const [state, action, enviando] = useActionState<ResultadoConfirmacionBloqueIca, FormData>(confirmarDeclaracionesIca, {});
  // Lo que se separó al abrir: al confirmar, la lista se recarga y las confirmadas salen de ella.
  const [{ confirmables, aRevisar }] = useState(() => separarEscogidasIca(escogidas));
  useEffect(() => {
    if (state.message == null) return;
    if ((state.confirmadas ?? 0) > 0) {
      notifySuccess(state.message);
      onConfirmadas();
      router.refresh();
    } else notifyError(state.message);
  }, [state, router, onConfirmadas]);
  const terminado = state.message != null && state.confirmadas != null;
  const n = confirmables.length;
  return (
    <Modal open onClose={onClose} title="Confirmar seleccionadas" size="xl" footer={
      terminado || n === 0 ? undefined : (
        <button type="submit" form="confirmar-seleccionadas-ica" disabled={enviando} className={BOTON_PRIMARIO}>
          {enviando ? <EstadoProcesando>Confirmando</EstadoProcesando> : <><Icon name="file-check" size={13} /> {n === 1 ? "Confirmar la que se puede" : `Confirmar las ${n} que se pueden`}</>}
        </button>
      )
    }>
      <form id="confirmar-seleccionadas-ica" action={action} className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <input type="hidden" name="cargueId" value={cargueId} />
        {confirmables.map((d) => <input key={d.id} type="hidden" name="ids" value={d.id} />)}
        {terminado && <Alerta nivel={(state.confirmadas ?? 0) > 0 ? "resuelta" : "informativa"} titulo={state.message} />}
        {aRevisar.length > 0 && (
          <Alerta
            nivel="accion"
            rotulo="Una por una"
            titulo={aRevisar.length === 1 ? "Esta hay que confirmarla en «Revisar»" : `Estas ${aRevisar.length} hay que confirmarlas en «Revisar»`}
          >
            <p>Tienen algo por resolver o avisos: es obligatorio entrar a cada una, revisarla contra su original y confirmarla allá.</p>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {aRevisar.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <NombreDeclaracion d={d} />
                  <ResumenControles d={d} />
                  <Link href={rutaRevisar(cargueId, d.id)} className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline">
                    <Icon name="edit" size={11} /> Revisar
                  </Link>
                </li>
              ))}
            </ul>
          </Alerta>
        )}
        {!terminado && n > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold text-ink-800">{n === 1 ? "Esta se puede confirmar" : `Estas ${n} se pueden confirmar`}</span>
            <ul className="flex flex-col gap-1">
              {confirmables.map((d) => (
                <li key={d.id} className="flex items-start gap-2">
                  <Icon name="check" size={13} stroke={2.4} className="mt-0.5 shrink-0 text-ok-700" />
                  <NombreDeclaracion d={d} />
                </li>
              ))}
            </ul>
            <p className="text-ink-500">
              No tienen nada por resolver ni avisos. Al confirmar se vuelven a calcular una por una, porque cada confirmación agrega homologación para las siguientes: si a
              alguna le aparece algo, sigue por confirmar y se dice por qué. Cada una guarda su homologación y queda en la bitácora.
            </p>
          </div>
        )}
        {!terminado && n === 0 && <Alerta nivel="informativa" titulo="Ninguna de las escogidas se puede confirmar desde aquí." />}
        {terminado && (state.noConfirmadas?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold text-ink-800">Siguen por confirmar</span>
            <ul className="flex flex-col gap-1">
              {state.noConfirmadas!.map((x, i) => (
                <li key={`${x.nombreArchivo}-${i}`} className="flex items-start gap-2">
                  <RotuloNivel nivel="accion" rotulo="Revísala" className="mt-0.5 shrink-0" />
                  <span>
                    <NombreDeclaracion d={x} />: {x.motivo}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Agregar documentos
// ---------------------------------------------------------------------------------------------

function AgregarDocumentosModal({
  cargue,
  apertura,
  municipiosCatalogo,
  periodicidadesCliente,
  onClose,
}: {
  cargue: CargueIcaVista;
  apertura: Apertura;
  municipiosCatalogo: MunicipioOpcionIca[];
  periodicidadesCliente: Record<number, string>;
  onClose: () => void;
}) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const periodicidadDe = (id: number | null) => {
    if (id == null) return "";
    return cargue.municipios.find((m) => m.municipioId === id)?.periodicidad ?? periodicidadesCliente[id] ?? "";
  };
  const [municipioId, setMunicipioId] = useState(apertura.municipioId != null ? String(apertura.municipioId) : "");
  // Un municipio que no está en el catálogo: su nombre y su departamento.
  const [nuevo, setNuevo] = useState<{ nombre: string; departamento: string } | null>(null);
  const [periodicidad, setPeriodicidad] = useState(periodicidadDe(apertura.municipioId));
  // La clase es del municipio (Municipios ICA): llega la guardada y se confirma o se elige aquí.
  const claseDe = (id: number | null) => (id == null ? "" : (municipiosCatalogo.find((m) => m.id === id)?.clase ?? ""));
  const [clase, setClase] = useState(claseDe(apertura.municipioId));
  const [archivos, setArchivos] = useState<File[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [parecidos, setParecidos] = useState<NonNullable<ResultadoMunicipioDocumentosIca["parecidos"]>>([]);
  const [confirmaParecidos, setConfirmaParecidos] = useState(false);
  // El municipio ya guardado en el cargue: lo leen los archivos de la cola (un ref, porque la cola
  // arranca en el mismo clic, antes de que React vuelva a dibujar).
  const municipioParaLeer = useRef<number | null>(null);

  const { cola, trabajando, leer } = useColaLectura({
    procesar: (archivo) => {
      const datos = new FormData();
      datos.set("cargueId", String(cargue.id));
      datos.set("municipioId", String(municipioParaLeer.current ?? ""));
      datos.set("archivo", archivo);
      return importarDeclaracionIca(datos);
    },
    // Cada declaración leída aparece de una vez en «Por confirmar».
    onLeido: () => router.refresh(),
    onTerminar: () => {
      if (entrada.current) entrada.current.value = "";
      setArchivos([]);
      router.refresh();
    },
  });

  const opciones = municipiosCatalogo
    .filter((m) => m.activo)
    .map((m) => ({ value: String(m.id), label: m.nombre, sublabel: m.departamento }));
  const elegido = municipiosCatalogo.find((m) => String(m.id) === municipioId) ?? null;
  const listoMunicipio = nuevo ? nuevo.nombre.trim().length >= 2 && nuevo.departamento !== "" : elegido != null;
  const ocupado = preparando || trabajando;
  const puedeLeer = listoMunicipio && periodicidad !== "" && clase !== "" && archivos.length > 0 && !ocupado && (parecidos.length === 0 || confirmaParecidos);
  const claseGuardada = elegido?.clase ?? "";
  const resumen = !trabajando && cola.length > 0 ? resumenCola(cola) : null;
  // Terminada la lectura, el botón se va hasta que se elijan más archivos: no queda nada por hacer aquí
  // y la ventana se cierra con la X.
  const mostrarLeer = ocupado || archivos.length > 0 || !resumen;

  const cambiarMunicipio = (valor: string) => {
    setMunicipioId(valor);
    setNuevo(null);
    setParecidos([]);
    setConfirmaParecidos(false);
    municipioParaLeer.current = null;
    setPeriodicidad(periodicidadDe(valor ? Number(valor) : null));
    setClase(claseDe(valor ? Number(valor) : null));
  };

  async function leerDocumentos() {
    if (!puedeLeer) return;
    // Antes del primer archivo: el municipio (y, si es nuevo, el catálogo) y su periodicidad quedan en
    // el cargue y en la configuración del cliente.
    setPreparando(true);
    const datos = new FormData();
    datos.set("cargueId", String(cargue.id));
    datos.set("municipioId", nuevo ? "" : municipioId);
    datos.set("nombreNuevo", nuevo?.nombre ?? "");
    datos.set("departamentoNuevo", nuevo?.departamento ?? "");
    datos.set("confirmaParecidos", confirmaParecidos ? "1" : "");
    datos.set("periodicidad", periodicidad);
    datos.set("clase", clase);
    let r: ResultadoMunicipioDocumentosIca;
    try {
      r = await prepararMunicipioCargueIca({}, datos);
    } catch {
      r = { ok: false, message: "No se pudo guardar el municipio. Vuelve a intentarlo." };
    }
    setPreparando(false);
    if (!r.ok || r.municipioId == null) {
      if (r.parecidos?.length) setParecidos(r.parecidos);
      notifyError(r.message ?? "No se pudo guardar el municipio.");
      return;
    }
    municipioParaLeer.current = r.municipioId;
    if (nuevo) {
      // Ya está en el catálogo: la próxima vez se elige de la lista.
      setNuevo(null);
      setMunicipioId(String(r.municipioId));
    }
    router.refresh();
    await leer(archivos);
  }

  return (
    <Modal open onClose={onClose} title="Agregar documentos" size="xl" footer={
      mostrarLeer ? (
        <button type="button" onClick={leerDocumentos} disabled={!puedeLeer} className={BOTON_PRIMARIO}>
          {preparando ? <EstadoProcesando>Guardando el municipio</EstadoProcesando> : trabajando ? <EstadoProcesando>Leyendo</EstadoProcesando> : archivos.length > 1 ? `Leer ${archivos.length} documentos` : "Leer documento"}
        </button>
      ) : undefined
    }>
      <div className="flex flex-col gap-4 text-[12.5px]">
        <p className="text-ink-600">
          Declaraciones de ICA de <span className="font-semibold text-ink-800">{cargue.nombreCliente}</span> de {cargue.anio}, en PDF o imagen (JPG, PNG, WEBP o GIF). La IA las lee, las controla y quedan por confirmar. Un documento de Word se guarda primero como PDF o imagen.
        </p>
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-ink-700">Municipio</span>
          {nuevo ? (
            <div className="flex flex-col gap-2 rounded-md border border-ink-150 bg-ink-50/60 p-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex min-w-[220px] flex-1 flex-col gap-1">
                  <span className="text-[11.5px] font-medium text-ink-600">Nombre del municipio nuevo</span>
                  <input
                    value={nuevo.nombre}
                    onChange={(e) => {
                      setNuevo({ ...nuevo, nombre: e.target.value });
                      setParecidos([]);
                      setConfirmaParecidos(false);
                    }}
                    disabled={ocupado}
                    maxLength={80}
                    className={CLASE_CAMPO}
                  />
                </label>
                <label className="flex min-w-[220px] flex-1 flex-col gap-1">
                  <span className="text-[11.5px] font-medium text-ink-600">Departamento</span>
                  <select
                    value={nuevo.departamento}
                    onChange={(e) => {
                      setNuevo({ ...nuevo, departamento: e.target.value });
                      setParecidos([]);
                      setConfirmaParecidos(false);
                    }}
                    disabled={ocupado}
                    className={CLASE_CAMPO}
                  >
                    <option value="">Elige el departamento</option>
                    {DEPARTAMENTOS.map((d) => <option key={d.nombre} value={d.nombre}>{d.nombre}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => cambiarMunicipio("")} disabled={ocupado} className={BOTON_SECUNDARIO}>Elegir de la lista</button>
              </div>
              <span className="text-[11.5px] text-ink-500">Se agrega al catálogo de Municipios ICA con este nombre (con sus tildes, como debe verse) y queda en la configuración del cliente.</span>
            </div>
          ) : (
            <SelectBuscable
              opciones={opciones}
              value={municipioId}
              onChange={cambiarMunicipio}
              placeholder="Busca el municipio"
              ariaLabel="Municipio"
              agregar={{
                etiqueta: (texto) => `Agregar "${texto}" como municipio nuevo`,
                alAgregar: (texto) => {
                  setMunicipioId("");
                  setNuevo({ nombre: texto, departamento: "" });
                  setPeriodicidad("");
                  setClase("");
                  setParecidos([]);
                  setConfirmaParecidos(false);
                  municipioParaLeer.current = null;
                },
              }}
            />
          )}
        </div>
        {parecidos.length > 0 && (
          <Alerta nivel="accion" rotulo="Confirma el municipio" titulo="Hay municipios del catálogo con un nombre parecido">
            <ul className="mb-2 list-disc pl-5">
              {parecidos.map((p, i) => <li key={i}>{p.mensaje}</li>)}
            </ul>
            <label className="flex items-start gap-2 text-ink-800">
              <input type="checkbox" checked={confirmaParecidos} onChange={(e) => setConfirmaParecidos(e.target.checked)} className="mt-0.5" />
              <span>Es otro municipio: agregarlo de todos modos. Si es uno de esos, elígelo de la lista.</span>
            </label>
          </Alerta>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-ink-700">Periodicidad</span>
            <select value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value)} disabled={ocupado} className={CLASE_CAMPO}>
              <option value="">Elige la periodicidad</option>
              {PERIODICIDADES_ICA.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <span className="text-[11.5px] text-ink-500">
              {elegido && periodicidadDe(elegido.id) && periodicidad && periodicidad !== periodicidadDe(elegido.id)
                ? `Cambia de ${periodicidadDe(elegido.id)} a ${periodicidad} en el cargue y en la configuración del cliente.`
                : "Llega la del municipio en el cargue o en la configuración del cliente; si la cambias, se actualiza en los dos."}
            </span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-ink-700">Clase</span>
            <select value={clase} onChange={(e) => setClase(e.target.value)} disabled={ocupado} aria-label="Clase del municipio" className={CLASE_CAMPO}>
              <option value="">Elige la clase</option>
              {OPCIONES_CLASE_MUNICIPIO_ICA.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}
            </select>
            <span className={`text-[11.5px] ${claseGuardada && clase && clase !== claseGuardada ? "text-warn-700" : "text-ink-500"}`}>
              {claseGuardada && clase && clase !== claseGuardada
                ? `Cambia de «${ETIQUETA_CLASE_ICA[claseGuardada] ?? claseGuardada}» a «${ETIQUETA_CLASE_ICA[clase] ?? clase}» en Municipios ICA, para todos los clientes.`
                : claseGuardada
                  ? "Llega la del municipio en Municipios ICA: confírmala. Es la misma para todos los clientes."
                  : "Es del municipio: confirma si sus declaraciones son solo de autorretención o de retención y autorretención. Queda guardada en Municipios ICA para todos los clientes."}
            </span>
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-ink-700">Documentos</span>
          <CampoArchivo
            ref={entrada}
            accept={ACEPTA_ARCHIVO_FORMULARIO}
            multiple
            disabled={ocupado}
            onChange={(e) => setArchivos(Array.from(e.target.files ?? []))}
            aria-label="PDF o imágenes de las declaraciones de ICA"
            className="max-w-full text-[12px] text-ink-600"
            claseBoton="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white group-hover:bg-navy-600"
          />
          <span className="text-[11.5px] text-ink-500">Puedes elegir varios a la vez; se leen de a dos. Un soporte de pago, otro documento o la declaración de otro contribuyente se rechaza y no se guarda.</span>
        </label>
        {resumen && (
          <Alerta
            nivel={resumen.rechazados.length > 0 ? "bloquea" : "resuelta"}
            rotulo={resumen.rechazados.length > 0 ? "Revisa los rechazados" : "Leídos"}
            titulo={`${resumen.leidos === 1 ? "1 documento leído" : `${resumen.leidos} documentos leídos`}${resumen.rechazados.length ? ` · ${resumen.rechazados.length} rechazado(s)` : ""}`}
          >
            {resumen.rechazados.length > 0 && (
              <ul className="mb-1.5 list-disc pl-5">
                {resumen.rechazados.map((c, i) => <li key={`${c.nombre}-${i}`}>{c.mensaje ?? `${c.nombre}: no se pudo leer.`}</li>)}
              </ul>
            )}
            <span>
              {resumen.leidos === 0
                ? "No se guardó ninguno. Cierra con la X de arriba, o elige otros archivos."
                : `${resumen.rechazados.length > 0 ? "Los leídos ya quedaron guardados en «Por confirmar»; los rechazados no se guardaron." : "Ya quedaron guardados en «Por confirmar»."} No hay que hacer nada más: cierra con la X de arriba para revisarlos, o elige más archivos de este u otro municipio.`}
            </span>
          </Alerta>
        )}
        <ProgresoCola cola={cola} trabajando={trabajando} className="" />
      </div>
    </Modal>
  );
}
