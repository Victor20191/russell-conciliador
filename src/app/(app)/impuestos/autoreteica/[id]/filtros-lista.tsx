"use client";

// Filtros y orden de las listas «Por confirmar» y «Confirmadas» de un cargue de AutoReteICA. Solo
// cambian lo que se ve: «Confirmar seleccionadas» toma todas las escogidas, también las que se ocultan.

import { useMemo, useState } from "react";
import { EncabezadoOrdenable } from "@/components/encabezado-ordenable";
import { Icon } from "@/components/icons";
import {
  FILTROS_LISTA_VACIOS,
  filtrarDeclaracionesIca,
  hayFiltrosIca,
  OPCIONES_CONTROLES_ICA,
  opcionesFiltrosIca,
  ordenarDeclaracionesIca,
  type FilaListaIca,
  type FiltroControlesIca,
  type FiltrosListaIca,
} from "@/lib/impuestos/autoreteica/lista-declaraciones";
import { alternarOrden, type DireccionOrden, type OrdenTabla } from "@/lib/modulos/orden-tabla";

const CLASE_FILTRO = "min-w-0 rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400";

/** Las columnas que empiezan de mayor a menor (lo que más falta, el total más alto, lo más reciente). */
const PRIMERA_DESC = new Set(["controles", "total", "confirmada"]);

/** El estado de los filtros y el orden de una lista, y las filas que se ven. */
export function useListaIca<T extends FilaListaIca>(filas: readonly T[]) {
  const [filtros, setFiltros] = useState<FiltrosListaIca>(FILTROS_LISTA_VACIOS);
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const visibles = useMemo(() => ordenarDeclaracionesIca(filtrarDeclaracionesIca(filas, filtros), orden), [filas, filtros, orden]);
  return {
    filtros,
    cambiar: <K extends keyof FiltrosListaIca>(k: K, v: FiltrosListaIca[K]) => setFiltros((f) => ({ ...f, [k]: v })),
    limpiar: () => setFiltros(FILTROS_LISTA_VACIOS),
    filtrando: hayFiltrosIca(filtros),
    orden,
    ordenar: (columna: string) => setOrden((o) => alternarOrden(o, columna, primeraDe(columna))),
    visibles,
  };
}

const primeraDe = (columna: string): DireccionOrden => (PRIMERA_DESC.has(columna) ? "desc" : "asc");

/** Encabezado de columna que ordena al pulsarlo. */
export function ThOrden({ etiqueta, columna, orden, onOrdenar, numerica = false, className = "" }: {
  etiqueta: string;
  columna: string;
  orden: OrdenTabla;
  onOrdenar: (columna: string) => void;
  numerica?: boolean;
  className?: string;
}) {
  return (
    <th className={`px-3 py-2 ${numerica ? "text-right" : ""} ${className}`} aria-sort={orden?.columna === columna ? (orden.direccion === "asc" ? "ascending" : "descending") : undefined}>
      <EncabezadoOrdenable etiqueta={etiqueta} columna={columna} orden={orden} onOrdenar={onOrdenar} numerica={numerica} primera={primeraDe(columna)} className="uppercase tracking-wide" />
    </th>
  );
}

function Selector({ etiqueta, valor, opciones, onCambiar }: { etiqueta: string; valor: string; opciones: { value: string; label: string }[]; onCambiar: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
      {etiqueta}
      <select value={valor} onChange={(e) => onCambiar(e.target.value)} className={`${CLASE_FILTRO} max-w-[240px]`}>
        <option value="">Todos</option>
        {opciones.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/**
 * La barra de filtros de una lista: buscar, municipio, período y tipo; en «Por confirmar», también la
 * clase y los controles. Las listas de opciones solo traen lo que hay en la lista.
 */
export function BarraFiltrosIca({
  filas,
  lista,
  conClase = false,
  conControles = false,
  textoBusqueda,
}: {
  filas: readonly FilaListaIca[];
  lista: ReturnType<typeof useListaIca>;
  conClase?: boolean;
  conControles?: boolean;
  textoBusqueda: string;
}) {
  const opciones = useMemo(() => opcionesFiltrosIca(filas), [filas]);
  const { filtros, cambiar } = lista;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-3 py-2.5">
      <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-ink-400 focus-within:border-blue-400">
        <Icon name="search" size={13} />
        <input
          value={filtros.texto}
          onChange={(e) => cambiar("texto", e.target.value)}
          placeholder={textoBusqueda}
          aria-label={textoBusqueda}
          className="min-w-0 flex-1 bg-transparent text-[12px] text-ink-700 outline-none placeholder:text-ink-400"
        />
      </div>
      {opciones.municipios.length > 1 && <Selector etiqueta="Municipio" valor={filtros.municipio} opciones={opciones.municipios} onCambiar={(v) => cambiar("municipio", v)} />}
      <Selector etiqueta="Período" valor={filtros.periodo} opciones={opciones.periodos} onCambiar={(v) => cambiar("periodo", v)} />
      {opciones.tipos.length > 1 && <Selector etiqueta="Tipo" valor={filtros.tipo} opciones={opciones.tipos} onCambiar={(v) => cambiar("tipo", v)} />}
      {conClase && opciones.clases.length > 1 && <Selector etiqueta="Clase" valor={filtros.clase} opciones={opciones.clases} onCambiar={(v) => cambiar("clase", v)} />}
      {conControles && (
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-600">
          Controles
          <select value={filtros.controles} onChange={(e) => cambiar("controles", e.target.value as FiltroControlesIca)} className={CLASE_FILTRO}>
            {OPCIONES_CONTROLES_ICA.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {lista.filtrando && (
        <button type="button" onClick={lista.limpiar} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-blue-600 hover:underline">
          <Icon name="x" size={11} /> Limpiar filtros
        </button>
      )}
    </div>
  );
}

/** La fila que se ve cuando ninguna declaración cumple los filtros. */
export function SinCoincidencias({ columnas, onLimpiar }: { columnas: number; onLimpiar: () => void }) {
  return (
    <tr>
      <td colSpan={columnas} className="px-3 py-8 text-center text-[12.5px] text-ink-400">
        Ninguna declaración coincide con los filtros.{" "}
        <button type="button" onClick={onLimpiar} className="font-semibold text-blue-600 hover:underline">Limpiar filtros</button>
      </td>
    </tr>
  );
}
