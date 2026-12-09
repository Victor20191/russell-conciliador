"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { Card, CardHeader, StatCard } from "@/components/ui";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { fmtDate } from "@/lib/format";
import { eliminarConceptoNomina, eliminarConceptosNomina } from "@/app/actions/import-conceptos-nomina";
import { DescargarPlantillaConceptosButton, ImportCatalogoErpButton, ImportConceptosNominaButton, type ClienteOpcionConceptos } from "./import-conceptos-nomina-modal";
import { EditarConceptoModal } from "./editar-concepto-modal";
import { SelectBuscable } from "@/components/select-buscable";
import { SeleccionOculta } from "@/components/seleccion-oculta";
import { conClaves } from "@/lib/ui/seleccion-filas";
import type { AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";
import { CAPA_CATALOGO, CAPA_MANUAL, type CapaMemoria } from "@/lib/modulos/nomina/memoria-capas";
import {
  DE_CONTROL,
  FILTROS_VACIOS,
  SIN_CENTRO,
  SIN_GRUPO,
  SIN_RUSSELL,
  esCuentaControl,
  filtrarConceptos,
  hayFiltros,
  opcionesFiltros,
  ordenarConceptos,
  siguienteOrden,
  type ColumnaOrden,
  type FiltrosConceptos,
  type Orden,
} from "@/lib/modulos/nomina/tabla-conceptos";

/** Chip de la llave cuando no es el código: lo guardado agrupando por nombre o por cuenta. */
const CHIP_AGRUPAR_POR: Partial<Record<AgruparPorNomina, { texto: string; titulo: string }>> = {
  concepto: { texto: "por nombre", titulo: "Guardado por el nombre del concepto: aplica a los cargues cuyo Consolidado se agrupa por nombre." },
  cuenta: { texto: "por cuenta", titulo: "Guardado por la cuenta contable del cliente: aplica a los cargues cuyo Consolidado se agrupa por cuenta." },
};

/** Un concepto de nómina de un cliente (y centro de costo), con TODAS las cuentas contra las que cruza. */
export type ConceptoRow = {
  /** Capa de la memoria: el catálogo cargado o lo asignado en el Consolidado (una pestaña cada una). */
  capa: CapaMemoria;
  /** El mismo concepto (y centro) está también en la otra capa. */
  enOtraCapa: boolean;
  clienteId: number;
  clienteCodigo: string;
  clienteNombre: string;
  clienteNit: string;
  /** Código del concepto: la llave del mapeo (o el nombre / la cuenta, según `agruparPor`). */
  codigo: string;
  /** Dimensión de la llave («Agrupar por» del Consolidado): código, nombre o cuenta del cliente. */
  agruparPor: AgruparPorNomina;
  /** Centro de costo / clase del archivo ('' = aplica a todos). */
  agrupador: string;
  /** Nombre legible. Null cuando ni la carga ni el Consolidado lo guardaron (es opcional). */
  concepto: string | null;
  /** Etiqueta del grupo de cuenta contable (RF-NOM-02), si se conoce. */
  grupo: string | null;
  /** Id del grupo (el que se guarda), para editarlo. */
  grupoId: string | null;
  /** carga_masiva | manual | archivo: el de su cuenta guardada más reciente. */
  origen: string;
  cuentas: {
    /** Cuenta Russell de 6 ('' cuando la cuenta del cliente no llegó a Russell: clase «00» o control). */
    codigo: string;
    nombre: string | null;
    /** Cuenta contable del cliente de la que salió ('' si se escribió la Russell a mano). */
    cuentaCliente: string;
    subcuentaPuc: string | null;
  }[];
  actualizadoEn: number;
};

/** Valor del selector para ver los conceptos de todos los clientes a la vez. */
const TODOS = "todos";

const BOTON_ACCION =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition";

/** De dónde salió la cuenta del concepto (`consolidacion_modulo_cliente.origen`). */
const ETIQUETA_ORIGEN: Record<string, string> = {
  carga_masiva: "Carga masiva",
  manual: "Manual",
  archivo: "Del archivo de nómina",
};

const EXPLICACION_ORIGEN: Record<string, string> = {
  carga_masiva: "Cargado con la plantilla Excel o con el catálogo del ERP.",
  manual:
    "Guardado por una persona: desde el Consolidado de un cargue de Nómina (también al aceptar las propuestas) o con el lápiz de esta pantalla.",
  archivo: "Guardado desde el Consolidado de un cargue cuyo archivo de nómina traía la cuenta contable del cliente.",
};

function normalizarBusqueda(valor: string) {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** ¿La cuenta del cliente es de control (pasivo/activo/ingreso) y no del gasto? */
const esControl = esCuentaControl;

const ETIQUETA_LLAVE: Record<string, string> = { codigo: "Código", concepto: "Nombre", cuenta: "Cuenta del cliente" };
const etiquetaOrigen = (origen: string) => ETIQUETA_ORIGEN[origen] ?? origen;

const CLASE_FILTRO =
  "min-w-0 rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400";

/** Columnas que se pueden ordenar, con su título (encabezados y selector «Ordenar por»). */
const COLUMNAS_ORDEN: { id: ColumnaOrden; titulo: string }[] = [
  { id: "cliente", titulo: "Cliente" },
  { id: "codigo", titulo: "Código" },
  { id: "concepto", titulo: "Concepto" },
  { id: "grupo", titulo: "Grupo" },
  { id: "centro", titulo: "Centro / clase" },
  { id: "cuentaCliente", titulo: "Cuenta del cliente" },
  { id: "russell", titulo: "Cuenta Russell" },
  { id: "origen", titulo: "Origen" },
  { id: "actualizado", titulo: "Actualizado" },
];

/**
 * Encabezado que ordena la tabla: clic = de menor a mayor, otro = de mayor a menor, otro = orden
 * original. Las dos flechas están siempre a la vista; la del sentido activo se resalta.
 */
function EncabezadoOrdenable({
  columna,
  titulo,
  orden,
  onOrdenar,
}: {
  columna: ColumnaOrden;
  titulo: string;
  orden: Orden;
  onOrdenar: (c: ColumnaOrden) => void;
}) {
  const activo = orden?.columna === columna ? orden.dir : null;
  return (
    <th className="px-4 py-2 font-semibold" aria-sort={activo === "asc" ? "ascending" : activo === "desc" ? "descending" : "none"}>
      <button
        type="button"
        onClick={() => onOrdenar(columna)}
        title={activo === "asc" ? "Ordenado de menor a mayor: clic para invertir" : activo === "desc" ? "Ordenado de mayor a menor: clic para quitar el orden" : `Ordenar por ${titulo.toLowerCase()}`}
        className={`group inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 -mx-1 text-left uppercase tracking-wider transition hover:bg-ink-100 hover:text-navy-700 ${activo ? "bg-blue-50 text-navy-700" : ""}`}
      >
        <span aria-hidden className="flex shrink-0 flex-col items-center leading-none">
          <Icon name="chev-d" size={10} stroke={2.5} className={`rotate-180 ${activo === "asc" ? "text-navy-700" : "text-ink-300 group-hover:text-ink-500"}`} />
          <Icon name="chev-d" size={10} stroke={2.5} className={`-mt-1 ${activo === "desc" ? "text-navy-700" : "text-ink-300 group-hover:text-ink-500"}`} />
        </span>
        {titulo}
      </button>
    </th>
  );
}

/** Llave de una fila de la tabla: cliente, dimensión, código, centro y capa. */
const llaveFila = (r: Pick<ConceptoRow, "clienteId" | "agruparPor" | "codigo" | "agrupador" | "capa">) => `${r.clienteId}:${r.agruparPor}:${r.codigo}:${r.agrupador}:${r.capa}`;

/** Las dos pestañas: una por capa de la memoria (`docs/nomina/catalogo-y-memoria-manual.md`). */
const PESTANAS: { capa: CapaMemoria; titulo: string; ayuda: string }[] = [
  {
    capa: CAPA_CATALOGO,
    titulo: "Catálogo cargado",
    ayuda: "Lo cargado con la plantilla o con el catálogo del ERP. Rige en cada concepto que no tenga una asignación en el Consolidado.",
  },
  {
    capa: CAPA_MANUAL,
    titulo: "Asignado en el Consolidado",
    ayuda: "Lo guardado a mano en el Consolidado de un cargue de Nómina. En cada concepto rige sobre el catálogo; desde el Consolidado se puede volver a él.",
  },
];

/**
 * Tablero de los conceptos de nómina cargados, por cliente: se carga en bloque, se revisa el
 * catálogo completo, se corrige un concepto suelto (nombre, grupo, centro y cuentas; también se
 * puede desde el «Consolidado» del cargue) y se retira lo que sobre.
 */
export default function ConceptosNominaClient({
  rows,
  totalClientes,
  clientes,
  puedeEditar,
  editables,
  cuentasRussell,
  clienteInicial = null,
}: {
  rows: ConceptoRow[];
  totalClientes: number;
  clientes: ClienteOpcionConceptos[];
  /** `modulos_datos:editar` del rol. Todos consultan todos los clientes (19/Oct/2026). */
  puedeEditar: boolean;
  /** Clientes donde quien ve la pantalla tiene alcance de escritura (staff/senior asignados). */
  editables: "todos" | number[];
  /** Cuentas Russell de 6 de la cédula de Nómina: las que se eligen al editar un concepto. */
  cuentasRussell: { codigo: string; nombre: string }[];
  /** Cliente con que abre la pantalla (`?cliente=`), o null para elegirlo. */
  clienteInicial?: number | null;
}) {
  const router = useRouter();
  const editablesSet = useMemo(() => (editables === "todos" ? null : new Set(editables)), [editables]);
  const puedeEditarCliente = (clienteId: number) => puedeEditar && (editablesSet == null || editablesSet.has(clienteId));
  const clientesEditables = useMemo(
    () => (puedeEditar ? clientes.filter((c) => editablesSet == null || editablesSet.has(c.id)) : []),
    [clientes, puedeEditar, editablesSet],
  );
  // El catálogo se revisa CLIENTE POR CLIENTE: sin uno elegido la tabla no lista nada, porque
  // mezclar los conceptos de todos los clientes no se puede leer («todos» queda como opción).
  const [cliente, setCliente] = useState<string>(clienteInicial != null ? String(clienteInicial) : "");
  const [busqueda, setBusqueda] = useState("");
  const [borrando, setBorrando] = useState<ConceptoRow | null>(null);
  const [editando, setEditando] = useState<ConceptoRow | null>(null);
  const [enProceso, iniciarBorrado] = useTransition();
  // Selección para eliminar en bloque (llaves de fila). Se conserva al buscar o filtrar (se busca
  // uno más para sumarlo; la barra y la confirmación dicen cuántos no se ven) y se vacía al cambiar
  // de cliente o de pestaña, que es cambiar de lista.
  const [seleccion, setSeleccion] = useState<ReadonlySet<string>>(new Set());
  const [confirmandoBloque, setConfirmandoBloque] = useState(false);
  const [filtros, setFiltros] = useState<FiltrosConceptos>(FILTROS_VACIOS);
  const [orden, setOrden] = useState<Orden>(null);
  // Pestaña = capa de la memoria: el catálogo cargado (abre primero) o lo asignado en el Consolidado.
  const [pestana, setPestana] = useState<CapaMemoria>(CAPA_CATALOGO);
  const rowsPestana = useMemo(() => rows.filter((r) => r.capa === pestana), [rows, pestana]);

  // Conceptos del cliente elegido (o de todos) en la pestaña: la base de la tabla Y de las tarjetas.
  const delCliente = useMemo(() => {
    if (cliente === "") return [];
    if (cliente === TODOS) return rowsPestana;
    const id = Number(cliente);
    return rowsPestana.filter((r) => r.clienteId === id);
  }, [rowsPestana, cliente]);
  // Cuántos conceptos tiene cada pestaña para el cliente elegido (o todos).
  const conteoPestana = (capa: CapaMemoria) =>
    rows.filter((r) => r.capa === capa && (cliente === "" || cliente === TODOS || r.clienteId === Number(cliente))).length;

  // Opciones de los filtros: lo que tiene el cliente elegido.
  const opciones = useMemo(() => opcionesFiltros(delCliente), [delCliente]);

  // Búsqueda → filtros → orden. La paginación va sobre el resultado.
  const filtradas = useMemo(() => {
    const q = normalizarBusqueda(busqueda);
    const buscadas = !q
      ? delCliente
      : delCliente.filter((r) =>
          normalizarBusqueda(
            `${r.clienteNombre} ${r.clienteCodigo} ${r.clienteNit} ${r.codigo} ${r.agrupador} ${r.concepto ?? ""} ${r.grupo ?? ""} ${r.cuentas
              .map((c) => `${c.codigo} ${c.cuentaCliente}`)
              .join(" ")}`,
          ).includes(q),
        );
    return ordenarConceptos(filtrarConceptos(buscadas, filtros), orden, etiquetaOrigen);
  }, [delCliente, busqueda, filtros, orden]);

  const pg = usePagination(filtradas);
  const buscando = busqueda.trim().length > 0;
  const filtrando = hayFiltros(filtros);
  // Cambiar un filtro vuelve a la primera página; lo marcado se conserva (como con la búsqueda).
  const cambiarFiltro = (campo: keyof FiltrosConceptos, valor: string) => {
    setFiltros((previos) => ({ ...previos, [campo]: valor }));
    pg.resetToFirstPage();
  };
  const ordenarPor = (columna: ColumnaOrden) => {
    setOrden((actual) => siguienteOrden(actual, columna));
    pg.resetToFirstPage();
  };
  // Cambiar de pestaña vacía la selección y los filtros (sus opciones son de la otra capa).
  const cambiarPestana = (capa: CapaMemoria) => {
    if (capa === pestana) return;
    setPestana(capa);
    setSeleccion(new Set());
    setFiltros(FILTROS_VACIOS);
    pg.resetToFirstPage();
  };

  // Selección: solo filas de clientes que se pueden editar. Lo marcado cuenta aunque la búsqueda o
  // un filtro lo escondan; la intersección es con la lista del cliente (tras borrar, desaparecen).
  const seleccionables = filtradas.filter((r) => puedeEditarCliente(r.clienteId));
  const seleccionablesPagina = pg.pageItems.filter((r) => puedeEditarCliente(r.clienteId));
  const seleccionadas = delCliente.filter((r) => seleccion.has(llaveFila(r)) && puedeEditarCliente(r.clienteId));
  const llavesFiltradas = new Set(filtradas.map(llaveFila));
  const seleccionadasOcultas = seleccionadas.filter((r) => !llavesFiltradas.has(llaveFila(r))).length;
  const faltanFiltradas = seleccionables.some((r) => !seleccion.has(llaveFila(r)));
  const clientesSeleccionados = new Set(seleccionadas.map((r) => r.clienteId)).size;
  const paginaCompleta = seleccionablesPagina.length > 0 && seleccionablesPagina.every((r) => seleccion.has(llaveFila(r)));
  const paginaParcial = !paginaCompleta && seleccionablesPagina.some((r) => seleccion.has(llaveFila(r)));
  const alternarFila = (r: ConceptoRow) =>
    setSeleccion((previa) => {
      const nueva = new Set(previa);
      const llave = llaveFila(r);
      if (nueva.has(llave)) nueva.delete(llave);
      else nueva.add(llave);
      return nueva;
    });
  const alternarPagina = () =>
    setSeleccion((previa) => {
      const nueva = new Set(previa);
      for (const r of seleccionablesPagina) {
        if (paginaCompleta) nueva.delete(llaveFila(r));
        else nueva.add(llaveFila(r));
      }
      return nueva;
    });
  const confirmarBorradoBloque = () => {
    const objetivo = seleccionadas;
    if (objetivo.length === 0) return;
    iniciarBorrado(async () => {
      const res = await eliminarConceptosNomina({
        conceptos: objetivo.map((r) => ({ clienteId: r.clienteId, codigo: r.codigo, agruparPor: r.agruparPor, agrupador: r.agrupador, capa: r.capa })),
      });
      if (res.ok) {
        notifySuccess(res.message);
        setConfirmandoBloque(false);
        setSeleccion(new Set());
        router.refresh();
      } else {
        notifyError(res.message);
      }
    });
  };

  // Las tarjetas cuentan lo del cliente elegido en la pestaña; sin elegir, todo lo de la pestaña.
  const base = cliente === "" ? rowsPestana : delCliente;
  const totales = useMemo(
    () => ({
      conceptos: base.length,
      clientes: new Set(base.map((r) => r.clienteId)).size,
      centros: new Set(base.map((r) => r.agrupador).filter(Boolean)).size,
      sinRussell: base.filter((r) => r.cuentas.every((c) => !c.codigo && !esControl(c.cuentaCliente))).length,
      control: base.filter((r) => r.cuentas.length > 0 && r.cuentas.every((c) => !c.codigo && esControl(c.cuentaCliente))).length,
    }),
    [base],
  );

  // Cuántos conceptos (por centro) tiene hoy cada cliente en la pestaña (el selector) y en el
  // catálogo cargado (el aviso del reemplazo, que solo borra el catálogo).
  const contarPorCliente = (lista: readonly ConceptoRow[]) => {
    const conteo: Record<number, number> = {};
    for (const r of lista) conteo[r.clienteId] = (conteo[r.clienteId] ?? 0) + 1;
    return conteo;
  };
  const conceptosPorCliente = useMemo(() => contarPorCliente(rowsPestana), [rowsPestana]);
  const catalogoPorCliente = useMemo(() => contarPorCliente(rows.filter((r) => r.capa === CAPA_CATALOGO)), [rows]);
  // Clientes del selector: los que ya tienen catálogo primero, con cuántos conceptos tiene cada uno.
  const opcionesCliente = useMemo(() => {
    return clientes
      .map((c) => ({ id: c.id, nombre: c.name, nit: c.nit, conceptos: conceptosPorCliente[c.id] ?? 0 }))
      .sort((a, b) => (b.conceptos > 0 ? 1 : 0) - (a.conceptos > 0 ? 1 : 0) || a.nombre.localeCompare(b.nombre, "es"));
  }, [conceptosPorCliente, clientes]);
  // El selector se busca escribiendo parte del nombre o del NIT, como los demás filtros de cliente.
  const opcionesSelectorCliente = useMemo(
    () => [
      { value: TODOS, label: "Todos los clientes", sublabel: `${rowsPestana.length} concepto(s)` },
      ...opcionesCliente.map((c) => ({
        value: String(c.id),
        label: c.nombre,
        sublabel: `NIT ${c.nit} · ${c.conceptos > 0 ? `${c.conceptos} concepto(s)` : pestana === CAPA_CATALOGO ? "sin catálogo" : "sin asignaciones"}`,
      })),
    ],
    [opcionesCliente, rowsPestana.length, pestana],
  );
  const elegido = cliente !== "" && cliente !== TODOS ? opcionesCliente.find((c) => String(c.id) === cliente) ?? null : null;

  const confirmarBorrado = () => {
    const objetivo = borrando;
    if (!objetivo) return;
    iniciarBorrado(async () => {
      const res = await eliminarConceptoNomina({
        clienteId: objetivo.clienteId,
        codigo: objetivo.codigo,
        agrupador: objetivo.agrupador,
        agruparPor: objetivo.agruparPor,
        capa: objetivo.capa,
      });
      if (res.ok) {
        notifySuccess(res.message);
        setBorrando(null);
        router.refresh();
      } else {
        notifyError(res.message);
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard
          label="Conceptos mapeados"
          value={String(totales.conceptos)}
          hint={elegido ? `de ${elegido.nombre}, por centro` : "códigos con cuenta asignada (por centro)"}
        />
        {elegido ? (
          <StatCard label="Centros de costo" value={String(totales.centros)} hint="además de lo que vale para todos los centros" />
        ) : (
          <StatCard
            label={pestana === CAPA_CATALOGO ? "Clientes con catálogo" : "Clientes con asignaciones"}
            value={`${totales.clientes} de ${totalClientes}`}
            hint="de todos los clientes"
          />
        )}
        <StatCard
          label="Sin cuenta Russell"
          value={String(totales.sinRussell)}
          tone={totales.sinRussell > 0 ? "warn" : "ok"}
          hint="clase «00» del ERP: la decide el centro de costo"
        />
        <StatCard label="De control" value={String(totales.control)} hint="deducciones a pasivo/activo: no cruzan contra el gasto" />
      </div>

      <Card>
        <CardHeader
          title="Conceptos por cliente"
          right={
            // Cargar solo tiene sentido para quien escribe en algún cliente; el catálogo del ERP
            // se carga por cliente y ofrece solo esos. Las cargas son de la pestaña del catálogo.
            clientesEditables.length > 0 && pestana === CAPA_CATALOGO ? (
              <div className="flex flex-wrap items-center gap-2">
                <ImportCatalogoErpButton
                  clientes={clientesEditables}
                  conceptosPorCliente={catalogoPorCliente}
                  clienteInicial={elegido?.id ?? null}
                />
                <ImportConceptosNominaButton />
                <DescargarPlantillaConceptosButton />
              </div>
            ) : undefined
          }
        />
        {/* Pestañas: una por capa de la memoria (docs/nomina/catalogo-y-memoria-manual.md). */}
        <div role="tablist" aria-label="Capa de la memoria" className="flex flex-wrap items-end gap-1 border-b border-ink-100 px-4 pt-2">
          {PESTANAS.map((p) => {
            const activa = p.capa === pestana;
            return (
              <button
                key={p.capa}
                type="button"
                role="tab"
                aria-selected={activa}
                onClick={() => cambiarPestana(p.capa)}
                title={p.ayuda}
                className={`-mb-px rounded-t-md border px-3 py-2 text-[12.5px] font-semibold transition ${
                  activa ? "border-ink-100 border-b-white bg-white text-navy-700" : "border-transparent text-ink-500 hover:text-navy-700"
                }`}
              >
                {p.titulo}
                <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${activa ? "bg-blue-50 text-navy-700" : "bg-ink-50 text-ink-500"}`}>
                  {conteoPestana(p.capa)}
                </span>
              </button>
            );
          })}
          <p className="mb-2 ml-auto max-w-[520px] text-[11px] leading-snug text-ink-500">{PESTANAS.find((p) => p.capa === pestana)?.ayuda}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
          <div className="flex min-w-[300px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-600">
            <span className="shrink-0">Cliente</span>
            <SelectBuscable
              ariaLabel="Cliente cuyos conceptos se muestran"
              opciones={opcionesSelectorCliente}
              value={cliente}
              onChange={(valor) => {
                setCliente(valor);
                setSeleccion(new Set());
                // Las opciones de los filtros son del cliente: al cambiarlo se limpian.
                setFiltros(FILTROS_VACIOS);
                pg.resetToFirstPage();
              }}
              placeholder="Escribe parte del nombre o del NIT del cliente…"
              sinResultados="Ningún cliente con ese nombre o NIT."
              className="min-w-0 flex-1"
            />
          </div>
          <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-md border border-ink-200 bg-white px-3 py-2 text-ink-400 shadow-sm focus-within:border-blue-400">
            <Icon name="search" size={15} />
            <input
              type="text"
              value={busqueda}
              onChange={(evento) => {
                setBusqueda(evento.target.value);
                pg.resetToFirstPage();
              }}
              placeholder="Buscar por cliente, código, concepto, grupo, centro o cuenta…"
              aria-label="Buscar conceptos por cliente, código, concepto, grupo, centro o cuenta"
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink-700 outline-none placeholder:text-ink-400"
            />
            {busqueda.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setBusqueda("");
                  pg.resetToFirstPage();
                }}
                aria-label="Limpiar búsqueda"
                title="Limpiar búsqueda"
                className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
              >
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
          <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />
        </div>

        {delCliente.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-100 bg-ink-50 px-4 py-2.5 text-[11px] font-medium text-ink-600">
            <span className="inline-flex items-center gap-1 font-semibold text-ink-700">
              <Icon name="filter" size={13} /> Filtros
            </span>
            {/* Código y concepto: texto libre que se busca dentro, con la lista del cliente como sugerencia. */}
            <label className="flex items-center gap-1.5">
              Código
              <input
                type="text"
                list="filtro-conceptos-codigos"
                value={filtros.codigo}
                onChange={(e) => cambiarFiltro("codigo", e.target.value)}
                placeholder="Todos"
                className={`${CLASE_FILTRO} w-28 tabular-nums placeholder:text-ink-400`}
              />
              <datalist id="filtro-conceptos-codigos">
                {opciones.codigos.map((c) => <option key={c} value={c} />)}
              </datalist>
            </label>
            <label className="flex items-center gap-1.5">
              Concepto
              <input
                type="text"
                list="filtro-conceptos-nombres"
                value={filtros.concepto}
                onChange={(e) => cambiarFiltro("concepto", e.target.value)}
                placeholder="Todos"
                className={`${CLASE_FILTRO} w-44 placeholder:text-ink-400`}
              />
              <datalist id="filtro-conceptos-nombres">
                {opciones.conceptos.map((c) => <option key={c} value={c} />)}
              </datalist>
            </label>
            <label className="flex items-center gap-1.5">
              Grupo
              <select value={filtros.grupo} onChange={(e) => cambiarFiltro("grupo", e.target.value)} className={CLASE_FILTRO}>
                <option value="">Todos</option>
                {opciones.grupos.map((g) => <option key={g} value={g}>{g}</option>)}
                {opciones.sinGrupo && <option value={SIN_GRUPO}>Sin grupo</option>}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Centro / clase
              <select value={filtros.centro} onChange={(e) => cambiarFiltro("centro", e.target.value)} className={CLASE_FILTRO}>
                <option value="">Todos</option>
                {opciones.sinCentro && <option value={SIN_CENTRO}>Para todos los centros</option>}
                {opciones.centros.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Cuenta Russell
              <select value={filtros.russell} onChange={(e) => cambiarFiltro("russell", e.target.value)} className={`${CLASE_FILTRO} tabular-nums`}>
                <option value="">Todas</option>
                {opciones.sinRussell && <option value={SIN_RUSSELL}>Sin cuenta Russell</option>}
                {opciones.control && <option value={DE_CONTROL}>De control</option>}
                {opciones.russell.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Origen
              <select value={filtros.origen} onChange={(e) => cambiarFiltro("origen", e.target.value)} className={CLASE_FILTRO}>
                <option value="">Todos</option>
                {opciones.origenes.map((o) => <option key={o} value={o}>{etiquetaOrigen(o)}</option>)}
              </select>
            </label>
            {opciones.llaves.length > 1 && (
              <label className="flex items-center gap-1.5">
                Guardado por
                <select value={filtros.llave} onChange={(e) => cambiarFiltro("llave", e.target.value)} className={CLASE_FILTRO}>
                  <option value="">Todos</option>
                  {opciones.llaves.map((l) => <option key={l} value={l}>{ETIQUETA_LLAVE[l] ?? l}</option>)}
                </select>
              </label>
            )}
            <span aria-hidden className="h-5 w-px bg-ink-200" />
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-ink-700">Ordenar por</span>
              <select
                value={orden?.columna ?? ""}
                onChange={(e) => {
                  const columna = e.target.value as ColumnaOrden | "";
                  setOrden(columna ? { columna, dir: orden?.dir ?? "asc" } : null);
                  pg.resetToFirstPage();
                }}
                className={CLASE_FILTRO}
              >
                <option value="">Orden original</option>
                {COLUMNAS_ORDEN.map((c) => <option key={c.id} value={c.id}>{c.titulo}</option>)}
              </select>
            </label>
            {orden && (
              <button
                type="button"
                onClick={() => {
                  setOrden({ ...orden, dir: orden.dir === "asc" ? "desc" : "asc" });
                  pg.resetToFirstPage();
                }}
                title="Invertir el sentido"
                className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12px] text-ink-700 transition hover:bg-ink-100"
              >
                <Icon name="chev-d" size={11} stroke={2.5} className={orden.dir === "asc" ? "rotate-180" : ""} />
                {orden.dir === "asc" ? "De menor a mayor" : "De mayor a menor"}
              </button>
            )}
            {(filtrando || buscando) && (
              <span className="text-ink-500">
                {filtradas.length} de {delCliente.length} concepto(s)
              </span>
            )}
            {filtrando && (
              <button
                type="button"
                onClick={() => {
                  setFiltros(FILTROS_VACIOS);
                  pg.resetToFirstPage();
                }}
                className="ml-auto inline-flex items-center gap-1 font-semibold text-blue-700 underline-offset-2 hover:underline"
              >
                <Icon name="x" size={12} /> Limpiar filtros
              </button>
            )}
          </div>
        )}

        {seleccionadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-[12.5px] text-navy-700">
            <span className="font-semibold">
              {seleccionadas.length} concepto(s) seleccionado(s)
              {clientesSeleccionados > 1 ? ` de ${clientesSeleccionados} clientes` : ""}
            </span>
            <SeleccionOculta ocultas={seleccionadasOcultas} />
            {paginaCompleta && faltanFiltradas && (
              <button
                type="button"
                onClick={() => setSeleccion((previa) => conClaves(previa, seleccionables.map(llaveFila), true))}
                className="font-semibold text-blue-700 underline-offset-2 hover:underline"
              >
                Seleccionar los {seleccionables.length} {buscando || filtrando ? "que coinciden con la búsqueda y los filtros" : "de la lista"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSeleccion(new Set())}
              className="font-semibold text-ink-600 underline-offset-2 hover:underline"
            >
              Quitar selección
            </button>
            <button
              type="button"
              onClick={() => setConfirmandoBloque(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-err-600 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-err-400"
            >
              <Icon name="trash" size={13} /> Eliminar seleccionados
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[12.5px]">
            <thead>
              <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
                <th className="w-10 py-2 pl-4 pr-0">
                  {seleccionablesPagina.length > 0 && (
                    <input
                      type="checkbox"
                      checked={paginaCompleta}
                      ref={(el) => {
                        if (el) el.indeterminate = paginaParcial;
                      }}
                      onChange={alternarPagina}
                      title={paginaCompleta ? "Quitar la selección de esta página" : "Seleccionar los conceptos de esta página"}
                      aria-label={paginaCompleta ? "Quitar la selección de esta página" : "Seleccionar los conceptos de esta página"}
                      className="h-3.5 w-3.5 cursor-pointer accent-navy-700"
                    />
                  )}
                </th>
                {COLUMNAS_ORDEN.map((c) => (
                  <EncabezadoOrdenable key={c.id} columna={c.id} titulo={c.titulo} orden={orden} onOrdenar={ordenarPor} />
                ))}
                <th className="px-4 py-2 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {pg.pageItems.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                    {cliente === ""
                      ? "Elige un cliente para ver sus conceptos de nómina."
                      : buscando || filtrando
                        ? "Ningún concepto coincide con la búsqueda y los filtros."
                        : pestana === CAPA_MANUAL
                          ? elegido
                            ? `${elegido.nombre} no tiene conceptos asignados a mano en el Consolidado.`
                            : "Todavía no hay conceptos asignados a mano en el Consolidado."
                          : elegido
                            ? `${elegido.nombre} no tiene catálogo de conceptos cargado. Carga el catálogo del ERP o la plantilla.`
                            : "Todavía no hay catálogos de conceptos cargados. Descarga la plantilla o carga el catálogo del ERP."}
                  </td>
                </tr>
              )}
              {pg.pageItems.map((r) => (
                <tr
                  key={llaveFila(r)}
                  className={`border-b border-ink-50 last:border-0 ${seleccion.has(llaveFila(r)) ? "bg-blue-50" : "hover:bg-ink-50"}`}
                >
                  <td className="w-10 py-2.5 pl-4 pr-0 align-middle">
                    {puedeEditarCliente(r.clienteId) && (
                      <input
                        type="checkbox"
                        checked={seleccion.has(llaveFila(r))}
                        onChange={() => alternarFila(r)}
                        aria-label={`Seleccionar el concepto ${r.codigo}${r.agrupador ? ` (${r.agrupador})` : ""} de ${r.clienteNombre}`}
                        className="h-3.5 w-3.5 cursor-pointer accent-navy-700"
                      />
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-ink-800">{r.clienteNombre}</div>
                    <div className="flex flex-wrap gap-x-2 tabular-nums text-[11px] text-ink-400">
                      <span>{r.clienteCodigo}</span>
                      <span>NIT {r.clienteNit}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-ink-700">
                    {r.codigo}
                    {CHIP_AGRUPAR_POR[r.agruparPor] && (
                      <span className="ml-1.5 rounded border border-ink-200 bg-ink-50 px-1 py-0.5 font-sans text-[10.5px] font-semibold text-ink-600" title={CHIP_AGRUPAR_POR[r.agruparPor]!.titulo}>
                        {CHIP_AGRUPAR_POR[r.agruparPor]!.texto}
                      </span>
                    )}
                    {/* El mismo concepto está en la otra capa: cuál rige. */}
                    {r.enOtraCapa && (
                      r.capa === CAPA_CATALOGO ? (
                        <span className="ml-1.5 rounded border border-warn-200 bg-warn-100 px-1 py-0.5 font-sans text-[10.5px] font-semibold text-navy-700" title="Este concepto también tiene cuentas asignadas a mano en el Consolidado: rigen esas, no estas. Desde el Consolidado se puede volver al catálogo.">
                          rige la manual
                        </span>
                      ) : (
                        <span className="ml-1.5 rounded border border-blue-200 bg-blue-50 px-1 py-0.5 font-sans text-[10.5px] font-semibold text-navy-700" title="Este concepto también está en el catálogo cargado: rige esta asignación. Desde el Consolidado se puede volver al catálogo.">
                          reemplaza al catálogo
                        </span>
                      )
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-ink-700">
                    {r.concepto ?? (
                      <span className="text-ink-400" title="El catálogo no tiene su nombre: el Consolidado muestra el que trae el archivo de nómina.">
                        Sin nombre
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-ink-600">{r.grupo ?? <span className="text-ink-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-ink-600">{r.agrupador || <span className="text-ink-400">todos</span>}</td>
                  {/* Cuenta del cliente y cuenta Russell en columnas separadas: cada cuenta ocupa la misma
                      altura en las dos, así el par queda en la misma línea. */}
                  <td className="px-4 py-2.5">
                    <div className="flex flex-col gap-1">
                      {r.cuentas.map((c, i) => (
                        <div key={`${c.cuentaCliente}|${c.codigo}|${i}`} className="flex h-[22px] items-center text-[11.5px]">
                          {c.cuentaCliente ? (
                            <span className="tabular-nums text-ink-700" title={c.subcuentaPuc ? `Subcuenta PUC ${c.subcuentaPuc}` : undefined}>{c.cuentaCliente}</span>
                          ) : (
                            <span className="text-ink-300" title="Sin cuenta del cliente: la cuenta Russell se asignó directamente">—</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-col gap-1">
                      {r.cuentas.map((c, i) => (
                        <div key={`${c.cuentaCliente}|${c.codigo}|${i}`} className="flex h-[22px] items-center text-[11px]">
                          {c.codigo ? (
                            <span
                              title={c.nombre ?? undefined}
                              className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 tabular-nums text-blue-800"
                            >
                              {c.codigo}
                            </span>
                          ) : esControl(c.cuentaCliente) ? (
                            <span className="rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-ink-600" title="Cuenta de pasivo/activo/ingreso: va al control de deducciones, no al gasto">control</span>
                          ) : (
                            <span className="rounded border border-warn-500 bg-warn-100 px-1.5 py-0.5 text-warn-700" title="La clase la pone el centro de costo (clase «00») o la cuenta no llegó a Russell: se cruza por la subcuenta PUC">
                              sin Russell{c.subcuentaPuc ? ` · sub. ${c.subcuentaPuc}` : ""}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[11.5px] text-ink-500" title={EXPLICACION_ORIGEN[r.origen]}>
                    {ETIQUETA_ORIGEN[r.origen] ?? r.origen}
                  </td>
                  <td className="px-4 py-2.5 text-ink-500">{fmtDate(new Date(r.actualizadoEn))}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      {puedeEditarCliente(r.clienteId) ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditando(r)}
                            title="Editar nombre, grupo, centro o cuentas"
                            aria-label={`Editar el concepto ${r.codigo}${r.agrupador ? ` (${r.agrupador})` : ""} de ${r.clienteNombre}`}
                            className={`${BOTON_ACCION} border-ink-200 bg-white text-ink-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800`}
                          >
                            <Icon name="edit" size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setBorrando(r)}
                            title="Eliminar este concepto y sus cuentas"
                            aria-label={`Eliminar el concepto ${r.codigo}${r.agrupador ? ` (${r.agrupador})` : ""} de ${r.clienteNombre}`}
                            className={`${BOTON_ACCION} border-ink-200 bg-white text-ink-600 hover:border-err-300 hover:bg-err-50 hover:text-err-700`}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </>
                      ) : (
                        <span className="text-ink-300" title="Solo consulta: no tienes este cliente asignado">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <PaginationFooter
          rangeLabel={pg.rangeLabel}
          currentPage={pg.page}
          totalPages={pg.totalPages}
          onPageChange={pg.setPage}
        />
      </Card>

      {editando && (
        <EditarConceptoModal
          concepto={editando}
          cuentasRussell={cuentasRussell}
          onClose={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            router.refresh();
          }}
        />
      )}

      {confirmandoBloque && seleccionadas.length > 0 && (
        <Modal
          open
          onClose={() => setConfirmandoBloque(false)}
          title="Eliminar conceptos seleccionados"
          size="md"
          footer={
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmandoBloque(false)}
                className="rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink-700 transition hover:bg-ink-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarBorradoBloque}
                disabled={enProceso}
                className="rounded-md bg-err-600 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-err-400 disabled:opacity-60"
              >
                {enProceso ? "Eliminando…" : `Eliminar ${seleccionadas.length}`}
              </button>
            </div>
          }
        >
          <div className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-600">
            <p>
              Se retirarán <span className="font-semibold text-ink-800">{seleccionadas.length} concepto(s)</span>
              {clientesSeleccionados > 1 ? (
                <> de <span className="font-semibold text-ink-800">{clientesSeleccionados} clientes</span></>
              ) : (
                <> de <span className="font-semibold text-ink-800">{seleccionadas[0].clienteNombre}</span></>
              )}{" "}
              con sus {seleccionadas.reduce((n, r) => n + r.cuentas.length, 0)} cuenta(s) asignada(s). Las filas de nómina
              con esos conceptos dejarán de cruzar contra el balance hasta que vuelvas a asignarles cuenta. Los datos ya
              cargados no se tocan. No se puede deshacer.
            </p>
            {seleccionadasOcultas > 0 && (
              <p className="font-medium text-navy-700">
                {seleccionadasOcultas === 1
                  ? "1 de ellos no se ve en la tabla por la búsqueda o los filtros."
                  : `${seleccionadasOcultas} de ellos no se ven en la tabla por la búsqueda o los filtros.`}{" "}
                Están en la lista de abajo.
              </p>
            )}
            <div className="max-h-40 overflow-y-auto rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[12px] tabular-nums text-ink-700">
              {seleccionadas.slice(0, 30).map((r) => (
                <div key={llaveFila(r)}>
                  {r.codigo}
                  {r.concepto ? ` · ${r.concepto}` : ""}
                  {r.agrupador ? ` · centro ${r.agrupador}` : ""}
                  {clientesSeleccionados > 1 ? ` · ${r.clienteNombre}` : ""}
                </div>
              ))}
              {seleccionadas.length > 30 && <div className="text-ink-500">y {seleccionadas.length - 30} más…</div>}
            </div>
          </div>
        </Modal>
      )}

      {borrando && (
        <Modal
          open
          onClose={() => setBorrando(null)}
          title="Eliminar concepto de nómina"
          size="md"
          footer={
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBorrando(null)}
                className="rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink-700 transition hover:bg-ink-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarBorrado}
                disabled={enProceso}
                className="rounded-md bg-err-600 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-err-400 disabled:opacity-60"
              >
                {enProceso ? "Eliminando…" : "Eliminar"}
              </button>
            </div>
          }
        >
          <p className="text-[12.5px] leading-relaxed text-ink-600">
            Se retirará el concepto{" "}
            <span className="tabular-nums font-semibold text-ink-800">{borrando.codigo}</span>
            {borrando.concepto ? ` («${borrando.concepto}»)` : ""}
            {borrando.agrupador ? ` del centro «${borrando.agrupador}»` : ""} de{" "}
            <span className="font-semibold">{borrando.clienteNombre}</span> y sus{" "}
            {borrando.cuentas.length} cuenta(s) asignada(s). Las filas de nómina con ese código dejarán
            de cruzar contra el balance hasta que vuelvas a asignarles cuenta. Los datos ya cargados no
            se tocan.
          </p>
        </Modal>
      )}
    </div>
  );
}
