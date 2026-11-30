"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { Card, CardHeader, StatCard } from "@/components/ui";
import { PageSizeSelect, PaginationFooter, usePagination } from "@/components/pagination-controls";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { fmtDate } from "@/lib/format";
import { eliminarConceptoNomina } from "@/app/actions/import-conceptos-nomina";
import { ImportCatalogoErpButton, ImportConceptosNominaButton, type ClienteOpcionConceptos } from "./import-conceptos-nomina-modal";
import { EditarConceptoModal } from "./editar-concepto-modal";
import type { AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";

/** Chip de la llave cuando no es el código: lo guardado agrupando por nombre o por cuenta. */
const CHIP_AGRUPAR_POR: Partial<Record<AgruparPorNomina, { texto: string; titulo: string }>> = {
  concepto: { texto: "por nombre", titulo: "Guardado por el nombre del concepto: aplica a los cargues cuyo Consolidado se agrupa por nombre." },
  cuenta: { texto: "por cuenta", titulo: "Guardado por la cuenta contable del cliente: aplica a los cargues cuyo Consolidado se agrupa por cuenta." },
};

/** Un concepto de nómina de un cliente (y centro de costo), con TODAS las cuentas contra las que cruza. */
export type ConceptoRow = {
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
  /** Nombre legible. Null en los mapeos que se crearon a mano antes de la carga masiva. */
  concepto: string | null;
  /** Etiqueta del grupo de cuenta contable (RF-NOM-02), si se conoce. */
  grupo: string | null;
  /** Id del grupo (el que se guarda), para editarlo. */
  grupoId: string | null;
  /** carga_masiva | manual | sugerido_nombre | sugerido_balance */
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

const ETIQUETA_ORIGEN: Record<string, string> = {
  carga_masiva: "Carga masiva",
  manual: "Manual",
  sugerido_nombre: "Sugerido por nombre",
  sugerido_balance: "Sugerido por balance",
};

function normalizarBusqueda(valor: string) {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** ¿La cuenta del cliente es de control (pasivo/activo/ingreso) y no del gasto? */
const esControl = (cuentaCliente: string) => /^[1-4]/.test(cuentaCliente);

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

  // Conceptos del cliente elegido (o de todos): la base de la tabla Y de las tarjetas.
  const delCliente = useMemo(() => {
    if (cliente === "") return [];
    if (cliente === TODOS) return rows;
    const id = Number(cliente);
    return rows.filter((r) => r.clienteId === id);
  }, [rows, cliente]);

  const filtradas = useMemo(() => {
    const q = normalizarBusqueda(busqueda);
    if (!q) return delCliente;
    return delCliente.filter((r) =>
      normalizarBusqueda(
        `${r.clienteNombre} ${r.clienteCodigo} ${r.clienteNit} ${r.codigo} ${r.agrupador} ${r.concepto ?? ""} ${r.grupo ?? ""} ${r.cuentas
          .map((c) => `${c.codigo} ${c.cuentaCliente}`)
          .join(" ")}`,
      ).includes(q),
    );
  }, [delCliente, busqueda]);

  const pg = usePagination(filtradas);
  const buscando = busqueda.trim().length > 0;

  // Las tarjetas cuentan lo del cliente elegido; sin elegir, todo lo que el usuario alcanza.
  const base = cliente === "" ? rows : delCliente;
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

  // Cuántos conceptos (por centro) tiene hoy cada cliente: el selector y el aviso del reemplazo.
  const conceptosPorCliente = useMemo(() => {
    const conteo: Record<number, number> = {};
    for (const r of rows) conteo[r.clienteId] = (conteo[r.clienteId] ?? 0) + 1;
    return conteo;
  }, [rows]);
  // Clientes del selector: los que ya tienen catálogo primero, con cuántos conceptos tiene cada uno.
  const opcionesCliente = useMemo(() => {
    return clientes
      .map((c) => ({ id: c.id, nombre: c.name, conceptos: conceptosPorCliente[c.id] ?? 0 }))
      .sort((a, b) => (b.conceptos > 0 ? 1 : 0) - (a.conceptos > 0 ? 1 : 0) || a.nombre.localeCompare(b.nombre, "es"));
  }, [conceptosPorCliente, clientes]);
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
          <StatCard label="Centros de costo" value={String(totales.centros)} hint="además del catálogo que vale para todos" />
        ) : (
          <StatCard
            label="Clientes con catálogo"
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
            // se carga por cliente y ofrece solo esos.
            clientesEditables.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <ImportCatalogoErpButton
                  clientes={clientesEditables}
                  conceptosPorCliente={conceptosPorCliente}
                  clienteInicial={elegido?.id ?? null}
                />
                <ImportConceptosNominaButton />
              </div>
            ) : undefined
          }
        />
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-4 py-3">
          <label className="flex min-w-[260px] items-center gap-2 text-[11px] font-medium text-ink-600">
            Cliente
            <select
              value={cliente}
              onChange={(evento) => {
                setCliente(evento.target.value);
                pg.resetToFirstPage();
              }}
              aria-label="Cliente cuyos conceptos se muestran"
              className="min-w-0 flex-1 rounded-md border border-ink-200 bg-white px-2.5 py-2 text-[12.5px] text-ink-700 outline-none focus:border-blue-400"
            >
              <option value="">— elige un cliente —</option>
              <option value={TODOS}>Todos los clientes ({rows.length})</option>
              {opcionesCliente.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.nombre}{c.conceptos > 0 ? ` · ${c.conceptos}` : " · sin catálogo"}
                </option>
              ))}
            </select>
          </label>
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

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[12.5px]">
            <thead>
              <tr className="border-b border-ink-100 text-left text-[11px] uppercase tracking-wider text-ink-500">
                <th className="px-4 py-2 font-semibold">Cliente</th>
                <th className="px-4 py-2 font-semibold">Código</th>
                <th className="px-4 py-2 font-semibold">Concepto</th>
                <th className="px-4 py-2 font-semibold">Grupo</th>
                <th className="px-4 py-2 font-semibold">Centro / clase</th>
                <th className="px-4 py-2 font-semibold">Cuenta del cliente → Russell</th>
                <th className="px-4 py-2 font-semibold">Origen</th>
                <th className="px-4 py-2 font-semibold">Actualizado</th>
                <th className="px-4 py-2 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {pg.pageItems.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-[12.5px] text-ink-400">
                    {cliente === ""
                      ? "Elige un cliente para ver sus conceptos de nómina."
                      : buscando
                        ? "Ningún concepto coincide con esa búsqueda."
                        : elegido
                          ? `${elegido.nombre} todavía no tiene conceptos cargados. Carga el catálogo del ERP o la plantilla.`
                          : "Todavía no hay conceptos de nómina cargados. Descarga la plantilla o carga el catálogo del ERP."}
                  </td>
                </tr>
              )}
              {pg.pageItems.map((r) => (
                <tr
                  key={`${r.clienteId}:${r.agruparPor}:${r.codigo}:${r.agrupador}`}
                  className="border-b border-ink-50 last:border-0 hover:bg-ink-50"
                >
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
                  </td>
                  <td className="px-4 py-2.5 text-ink-700">
                    {r.concepto ?? <span className="text-ink-400">Sin nombre (mapeo manual)</span>}
                  </td>
                  <td className="px-4 py-2.5 text-ink-600">{r.grupo ?? <span className="text-ink-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-ink-600">{r.agrupador || <span className="text-ink-400">todos</span>}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-col gap-1">
                      {r.cuentas.map((c, i) => (
                        <div key={`${c.cuentaCliente}|${c.codigo}|${i}`} className="flex flex-wrap items-center gap-1 text-[11px]">
                          {c.cuentaCliente && (
                            <span className="tabular-nums text-ink-500" title={c.subcuentaPuc ? `Subcuenta PUC ${c.subcuentaPuc}` : undefined}>{c.cuentaCliente}</span>
                          )}
                          {c.cuentaCliente && <span className="text-ink-300">→</span>}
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
                  <td className="px-4 py-2.5 text-[11.5px] text-ink-500">{ETIQUETA_ORIGEN[r.origen] ?? r.origen}</td>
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
