"use client";

// Cuentas excluidas de la base en la pestaña «Conciliación» de AutoReteICA: la lista con su explicación
// y el diálogo para excluir, editar o devolver cuentas. Cada exclusión toma un número de la misma
// serie que las marcas de los municipios.

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { Card, CardHeader } from "@/components/ui";
import { EditorSoportesMarca, InsigniaMarca, ListaSoportesMarca } from "@/app/(app)/modulos/[codigo]/[id]/soportes-marca";
import { eliminarSoporteMarcaIca, guardarExclusionIca, quitarMarcaIca, traerExclusionesIca } from "@/app/actions/autoreteica-marcas";
import { notifyActionState, notifyError, notifySuccess } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import { fmtDateTime } from "@/lib/format";
import { sumarValoresIca } from "@/lib/impuestos/autoreteica/completitud";
import type { RenglonDetalleIca } from "@/lib/impuestos/autoreteica/conciliacion";
import type { ExclusionIca } from "@/lib/impuestos/autoreteica/marcas-conciliacion";
import { normalizarTextoMunicipio } from "@/lib/impuestos/autoreteica/municipios";
import { formatoCentavosIca } from "@/lib/impuestos/autoreteica/numeros";
import type { ConciliacionIcaVista } from "@/lib/impuestos/autoreteica/pantalla";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const CAMPO = "rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12.5px]";
const pesos = (v: string) => formatoCentavosIca(Number(v));
/** Cuántas cuentas se listan completas en un aviso. */
const CUENTAS_EN_AVISO = 8;

/** Lo que se abre en el diálogo: una exclusión para editarla, o una nueva con las cuentas ya elegidas. */
export type AperturaExclusion = { exclusion: ExclusionIca | null; cuentas: string[] };

export function CuentasExcluidas({
  cargueId,
  conciliacion,
  puedeMarcar,
  onAbrir,
}: {
  cargueId: number;
  conciliacion: ConciliacionIcaVista;
  puedeMarcar: boolean;
  onAbrir: (apertura: AperturaExclusion) => void;
}) {
  const { exclusiones, exclusionesAnteriores } = conciliacion;
  return (
    <Card>
      <CardHeader
        title={exclusiones.length > 0 ? `Cuentas excluidas de la base (${exclusiones.reduce((n, e) => n + e.cuentas.length, 0)})` : "Cuentas excluidas de la base"}
        right={
          puedeMarcar && (
            <button type="button" onClick={() => onAbrir({ exclusion: null, cuentas: [] })} className={BOTON_SECUNDARIO}>
              <Icon name="plus" size={13} /> Excluir cuentas
            </button>
          )
        }
      />
      <div className="flex flex-col gap-3 px-4 py-3 text-[12px] text-ink-600">
        <div className="flex flex-col gap-1">
          <p>
            Si el cliente no declara en el ICA alguna cuenta 4 del <b className="text-ink-800">auxiliar de ingresos</b>, exclúyela aquí con su explicación: sus ingresos se restan de la comparación de todos los municipios con lo declarado.
          </p>
          <p>No hace falta tener el balance cargado. Cuando esté, estas cuentas se restan también de él. Para comprobar que al auxiliar no le falte nada, los dos se comparan completos.</p>
        </div>
        {exclusionesAnteriores && <DelCorteAnterior cargueId={cargueId} anteriores={exclusionesAnteriores} puedeMarcar={puedeMarcar} />}
      </div>
      {exclusiones.length > 0 && (
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {exclusiones.map((e) => (
            <li key={e.numero} id={`marca-impuesto-${e.numero}`} className="flex flex-col gap-1 px-4 py-2.5 text-[12px]">
              <div className="flex flex-wrap items-center gap-2">
                <InsigniaMarca numero={e.numero} tono="ok" titulo={`Exclusión ${e.numero}`} />
                <span className="font-semibold tabular-nums text-ink-800">{pesos(e.total)}</span>
                {puedeMarcar && (
                  <button type="button" onClick={() => onAbrir({ exclusion: e, cuentas: e.cuentas.map((c) => c.cuenta) })} className={`ml-auto ${BOTON_SECUNDARIO}`}>
                    Editar
                  </button>
                )}
              </div>
              <ul className="flex flex-col">
                {e.cuentas.map((c) => (
                  <li key={c.cuenta} className="flex max-w-2xl justify-between gap-4 text-ink-700">
                    <span><span className="tabular-nums">{c.cuenta}</span>{c.nombre ? ` · ${c.nombre}` : ""}</span>
                    <span className="whitespace-nowrap tabular-nums">{pesos(c.valor)}</span>
                  </li>
                ))}
              </ul>
              <p className="whitespace-pre-line text-ink-700">{e.nota}</p>
              <ListaSoportesMarca adjuntos={e.soportes} />
              <p className="text-[11px] text-ink-400">
                {e.referenciaAnexo ? `Ref. ${e.referenciaAnexo} · ` : ""}
                {e.marcadoPor ?? "—"} · {fmtDateTime(e.marcadoEn)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** El último corte del cliente que excluyó cuentas, si en este todavía entran. */
function DelCorteAnterior({ cargueId, anteriores, puedeMarcar }: { cargueId: number; anteriores: { corte: string; cuentas: string[] }; puedeMarcar: boolean }) {
  const router = useRouter();
  const [trayendo, iniciar] = useTransition();
  const { corte, cuentas } = anteriores;
  const traer = () => iniciar(async () => {
    const r = await traerExclusionesIca({ cargueId });
    if (!r?.ok) {
      notifyError("No se excluyeron las cuentas", r?.message);
      return;
    }
    notifySuccess("Conciliación actualizada", r.message);
    router.refresh();
  });
  return (
    <Alerta
      nivel="informativa"
      rotulo="Corte anterior"
      titulo={`En el corte de ${corte} ${cuentas.length === 1 ? "se excluyó 1 cuenta que aquí todavía entra" : `se excluyeron ${cuentas.length} cuentas que aquí todavía entran`}`}
      accion={
        puedeMarcar && (
          <button type="button" onClick={traer} disabled={trayendo} className={BOTON_SECUNDARIO}>
            {trayendo ? <EstadoProcesando>Excluyendo</EstadoProcesando> : "Excluirlas también aquí"}
          </button>
        )
      }
    >
      <span className="tabular-nums">{cuentas.slice(0, CUENTAS_EN_AVISO).join(", ")}</span>
      {cuentas.length > CUENTAS_EN_AVISO ? ` y ${cuentas.length - CUENTAS_EN_AVISO} más` : ""}. Se excluyen con la misma explicación, sin sus soportes.
    </Alerta>
  );
}

export function ExcluirCuentasModal({
  cargueId,
  conciliacion,
  apertura,
  onCerrar,
}: {
  cargueId: number;
  conciliacion: ConciliacionIcaVista;
  apertura: AperturaExclusion;
  onCerrar: () => void;
}) {
  const { exclusion } = apertura;
  const [estado, guardar, guardando] = useActionState<ActionState, FormData>(guardarExclusionIca, {});
  const [estadoQuitar, quitar, quitando] = useActionState<ActionState, FormData>(quitarMarcaIca, {});
  const [elegidas, setElegidas] = useState<ReadonlySet<string>>(() => new Set(apertura.cuentas));
  const [busqueda, setBusqueda] = useState("");
  const [nota, setNota] = useState(exclusion?.nota ?? "");
  const [referencia, setReferencia] = useState(exclusion?.referenciaAnexo ?? "");
  const [nuevos, setNuevos] = useState<File[]>([]);
  const ocupado = guardando || quitando;

  useEffect(() => {
    if (estado.ok || estadoQuitar.ok) onCerrar();
  }, [estado, estadoQuitar, onCerrar]);
  useEffect(() => {
    notifyActionState(estado, { success: estado.message ?? "Cuentas excluidas", error: "No se excluyeron las cuentas" });
  }, [estado]);
  useEffect(() => {
    notifyActionState(estadoQuitar, { success: estadoQuitar.message ?? "Exclusión quitada", error: "No se quitó la exclusión" });
  }, [estadoQuitar]);

  // Las del auxiliar que no están en otra exclusión y, al editar, las suyas aunque hoy no vengan.
  const enOtras = new Set(conciliacion.exclusiones.filter((e) => e.numero !== exclusion?.numero).flatMap((e) => e.cuentas.map((c) => c.cuenta)));
  const delAuxiliar = (conciliacion.resultado?.cuentas ?? []).filter((c) => !enOtras.has(c.codigo));
  const conocidas = new Set(delAuxiliar.map((c) => c.codigo));
  const todas: RenglonDetalleIca[] = [
    ...delAuxiliar,
    ...(exclusion?.cuentas ?? []).filter((c) => !conocidas.has(c.cuenta)).map((c) => ({ codigo: c.cuenta, nombre: c.nombre, valor: c.valor })),
  ];
  // Las que ya venían elegidas, primero: la lista puede tener cientos. No se reordena al marcar.
  const yaVenia = (c: RenglonDetalleIca) => apertura.cuentas.includes(c.codigo);
  const cuentas = [...todas.filter(yaVenia), ...todas.filter((c) => !yaVenia(c))];
  const buscado = normalizarTextoMunicipio(busqueda);
  const visibles = buscado === "" ? cuentas : cuentas.filter((c) => c.codigo.startsWith(buscado) || normalizarTextoMunicipio(c.nombre ?? "").includes(buscado));
  const todasVisibles = visibles.length > 0 && visibles.every((c) => elegidas.has(c.codigo));
  const cambiar = (codigos: readonly string[], incluir: boolean) => setElegidas((previas) => {
    const nuevas = new Set(previas);
    for (const c of codigos) {
      if (incluir) nuevas.add(c);
      else nuevas.delete(c);
    }
    return nuevas;
  });
  const total = sumarValoresIca(cuentas.filter((c) => elegidas.has(c.codigo)).map((c) => c.valor)) ?? "0.00";

  return (
    <Modal
      open
      onClose={onCerrar}
      title={exclusion ? `Exclusión ${exclusion.numero} · cuentas fuera de la base` : "Excluir cuentas de la base"}
      size="lg"
      footer={
        <div className="flex w-full items-center gap-2">
          {exclusion && (
            <button type="submit" form="quitar-exclusion-ica" disabled={ocupado} className="rounded-md border border-err-100 px-2.5 py-1 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:opacity-60">
              {quitando ? <EstadoProcesando>Quitando</EstadoProcesando> : "Quitar la exclusión"}
            </button>
          )}
          <button type="submit" form="exclusion-ica" disabled={ocupado || elegidas.size === 0 || nota.trim().length < 10} className={`ml-auto ${BOTON_PRIMARIO}`}>
            {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : exclusion ? "Guardar los cambios" : `Excluir ${elegidas.size === 1 ? "1 cuenta" : `${elegidas.size} cuentas`}`}
          </button>
        </div>
      }
    >
      <form
        id="exclusion-ica"
        action={(datos) => {
          for (const c of elegidas) datos.append("cuentas", c);
          for (const archivo of nuevos) datos.append("soportes", archivo);
          guardar(datos);
        }}
        className="flex flex-col gap-3 text-[12.5px]"
      >
        <input type="hidden" name="revisionId" value={cargueId} />
        {exclusion && <input type="hidden" name="numero" value={exclusion.numero} />}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            // Enter busca, no guarda.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            placeholder="Buscar por cuenta o nombre"
            aria-label="Buscar una cuenta del auxiliar"
            className={`w-72 ${CAMPO}`}
          />
          {buscado !== "" && visibles.length > 0 && (
            <button type="button" onClick={() => cambiar(visibles.map((c) => c.codigo), !todasVisibles)} className={BOTON_SECUNDARIO}>
              {todasVisibles ? "Desmarcar" : "Marcar"} {visibles.length === 1 ? "la encontrada" : `las ${visibles.length} encontradas`}
            </button>
          )}
        </div>
        <div className="max-h-[34vh] overflow-y-auto rounded-md border border-ink-150">
          {visibles.length === 0 ? (
            <p className="px-3 py-4 text-center text-[12px] text-ink-500">{cuentas.length === 0 ? "Todas las cuentas del auxiliar ya están excluidas." : "Ninguna cuenta coincide con la búsqueda."}</p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {visibles.map((c) => (
                <li key={c.codigo}>
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-1.5 text-[12px] hover:bg-ink-50">
                    <input type="checkbox" className="mt-0.5" checked={elegidas.has(c.codigo)} onChange={(e) => cambiar([c.codigo], e.target.checked)} />
                    <span className="min-w-0 flex-1 text-ink-800"><span className="tabular-nums">{c.codigo}</span>{c.nombre ? ` · ${c.nombre}` : ""}</span>
                    <span className="whitespace-nowrap tabular-nums text-ink-700">{pesos(c.valor)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-ink-700">
          {elegidas.size === 1 ? "1 cuenta elegida" : `${elegidas.size} cuentas elegidas`} · <b className="tabular-nums">{pesos(total)}</b> salen de la base.
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold text-ink-500">Por qué no entran en la base</span>
          <textarea
            name="nota"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Ej.: rendimientos de un CDT que el cliente no declara en ningún municipio."
            className={CAMPO}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold text-ink-500">Referencia del anexo (opcional)</span>
          <input name="referenciaAnexo" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Ej.: PT-ICA-01" className={CAMPO} />
        </label>
        <EditorSoportesMarca
          yaGuardados={exclusion?.soportes ?? []}
          nuevos={nuevos}
          onCambiarNuevos={setNuevos}
          disabled={ocupado}
          eliminarSoporte={(soporteId) => eliminarSoporteMarcaIca({ revisionId: cargueId, soporteId })}
        />
      </form>
      {exclusion && (
        <form id="quitar-exclusion-ica" action={quitar} className="hidden">
          <input type="hidden" name="revisionId" value={cargueId} />
          <input type="hidden" name="numero" value={exclusion.numero} />
        </form>
      )}
    </Modal>
  );
}
