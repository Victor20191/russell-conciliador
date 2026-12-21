"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/modal";
import { Card, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { EstadoProcesando } from "@/components/estado-procesando";
import { fmtContable, fmtDateTime } from "@/lib/format";
import { notifyActionState, notifyError, notifySuccess } from "@/lib/client-notifications";
import {
  eliminarSoporteMarcaImpuesto,
  guardarMarcaImpuesto,
  quitarMarcaImpuesto,
  quitarMarcaImpuestoDeFila,
  usarMarcaImpuestoEnFila,
} from "@/app/actions/impuestos-revisiones";
import { CampoMontoMarca, EditorSoportesMarca, InsigniaMarca, ListaSoportesMarca } from "@/app/(app)/modulos/[codigo]/[id]/soportes-marca";
import { leerMontoMarca, textoMontoMarca } from "@/lib/modulos/marcas-cruce";
import type { ActionState } from "@/lib/definitions";
import { marcasParaUsar, textoMontoFila, type MarcaCruceRetencion, type MarcaFila, type MarcasFila } from "@/lib/impuestos/retencion/marcas";

// Marcas de una revisión de impuestos. En el cruce contable, en cada mes de Pagos y en los saldos
// restados una diferencia puede llevar varias marcas, cada una con el monto que explica, y una marca
// del cruce (o de Pagos) puede explicar también otra fila de la misma pestaña. La de oportunidad es
// una por mes y sin monto.

// La conciliación de AutoReteICA usa las mismas piezas con sus propias acciones (`acciones`); allí
// `revisionId` es el id del cargue.

/** Con qué se guardan las marcas. */
export type AccionesMarcas = {
  guardar: typeof guardarMarcaImpuesto;
  quitar: typeof quitarMarcaImpuesto;
  usarEnFila: typeof usarMarcaImpuestoEnFila;
  quitarDeFila: typeof quitarMarcaImpuestoDeFila;
  eliminarSoporte: typeof eliminarSoporteMarcaImpuesto;
};
const ACCIONES_REVISION: AccionesMarcas = {
  guardar: guardarMarcaImpuesto,
  quitar: quitarMarcaImpuesto,
  usarEnFila: usarMarcaImpuestoEnFila,
  quitarDeFila: quitarMarcaImpuestoDeFila,
  eliminarSoporte: eliminarSoporteMarcaImpuesto,
};

const BOTON_PRIMARIO = "rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "rounded-md border border-ink-200 px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const MAX_NOTA = 2000;
const MAX_REFERENCIA = 120;
const redondear2 = (v: number) => Math.round(v * 100) / 100 + 0;

/** La marca de oportunidad (una por mes, sin monto): vigente mientras falte el original. */
export type MarcaVm = (MarcaCruceRetencion & { vigente: boolean }) | null;

/** El ancla de la observación de una marca: los números son únicos en el período de la revisión. */
export const anclaMarcaImpuesto = (numero: number) => `marca-impuesto-${numero}`;

/** Una marca que se puede usar también en otra fila: su número, la fila donde se escribió, su nota y lo que explica allí. */
export type MarcaCompartible = { numero: number; fila: string; nota: string; monto: number };

/** Una fila con marcas: su clave, cómo se nombra, la cifra que explican sus marcas y sus marcas. */
export type FilaConMarcas = { clave: string; titulo: string; cifra: number; marcas: MarcasFila };

/** Las marcas de otras filas de la misma pestaña que se pueden usar en `fila`. */
export function compartiblesPara(filas: readonly FilaConMarcas[], fila: FilaConMarcas): MarcaCompartible[] {
  const propias = filas.flatMap((f) => f.marcas.marcas.filter((m) => !m.compartidaDe).map((m) => ({ m, titulo: f.titulo })));
  const usables = new Set(marcasParaUsar(propias.map((p) => p.m), fila.marcas.marcas).map((m) => m.numero));
  return propias
    .filter((p) => usables.has(p.m.numero))
    .sort((a, b) => a.m.numero - b.m.numero)
    .map(({ m, titulo }) => ({ numero: m.numero, fila: titulo, nota: m.nota, monto: m.monto }));
}

export function MarcaModal({
  revisionId,
  clave,
  titulo,
  resumen,
  marca,
  monto,
  compartibles = [],
  tambien = [],
  placeholder,
  acciones = ACCIONES_REVISION,
  onClose,
}: {
  revisionId: number;
  clave: string;
  titulo: string;
  resumen: React.ReactNode;
  /** La marca que se reescribe; null para poner una nueva. */
  marca: (MarcaCruceRetencion & { monto?: number }) | null;
  /** Con monto (cruce, pagos y saldos restados): la cifra de la fila y lo que explican sus marcas. Sin él, la marca no lleva monto (oportunidad). */
  monto?: { cifra: number; fila: MarcasFila };
  /** Marcas de otras filas que se pueden usar en esta (solo al poner una nueva). */
  compartibles?: MarcaCompartible[];
  /** Otras filas por explicar que una marca nueva puede explicar completas de una vez. */
  tambien?: readonly FilaConMarcas[];
  placeholder: string;
  acciones?: AccionesMarcas;
  onClose: () => void;
}) {
  const [state, action, guardando] = useActionState<ActionState, FormData>(acciones.guardar, {});
  const [stateQuitar, actionQuitar, quitando] = useActionState<ActionState, FormData>(acciones.quitar, {});
  const [nota, setNota] = useState(marca?.nota ?? "");
  const [referencia, setReferencia] = useState(marca?.referenciaAnexo ?? "");
  // Los soportes nuevos se suben al guardar la marca; los ya guardados se eliminan en el acto.
  const [nuevos, setNuevos] = useState<File[]>([]);
  // Lo que explican las DEMÁS marcas de la fila y lo que falta sin contar esta.
  const cifra = monto?.cifra ?? 0;
  const otras = monto ? redondear2(monto.fila.explicado - (marca?.monto ?? 0)) : 0;
  const faltante = redondear2(cifra - otras);
  // Una marca nueva propone lo que falta (y lo sigue mientras no se toque); al editar, su monto.
  const [montoTexto, setMontoTexto] = useState(marca?.monto != null ? textoMontoMarca(marca.monto) : "");
  const [montoTocado, setMontoTocado] = useState(marca?.monto != null);
  const textoMonto = montoTocado ? montoTexto : textoMontoMarca(faltante);
  const montoLeido = leerMontoMarca(textoMonto);
  // «Usar una marca que ya existe»: explica también esta fila, con su monto aquí.
  const puedeUsarExistente = !marca && monto != null && compartibles.length > 0;
  const [modo, setModo] = useState<"nueva" | "existente">("nueva");
  const [elegida, setElegida] = useState<number | null>(compartibles.length === 1 ? compartibles[0].numero : null);
  const [montoUsoTexto, setMontoUsoTexto] = useState(textoMontoMarca(monto?.fila.porExplicar ?? 0));
  const montoUso = leerMontoMarca(montoUsoTexto);
  const [usando, startUsar] = useTransition();
  const router = useRouter();

  // Cerrar cambia el estado de la pantalla que abrió el panel: en un efecto, no al dibujar.
  useEffect(() => {
    if (state.ok || stateQuitar.ok) onClose();
  }, [state, stateQuitar, onClose]);
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Marca guardada.", error: "No se pudo guardar la marca." });
  }, [state]);
  useEffect(() => {
    notifyActionState(stateQuitar, { success: stateQuitar.message ?? "Marca quitada.", error: "No se pudo quitar la marca." });
  }, [stateQuitar]);
  const ocupado = guardando || quitando || usando;

  const usarExistente = () => {
    if (elegida == null || montoUso == null || ocupado) return;
    startUsar(async () => {
      const r = await acciones.usarEnFila({ revisionId, numero: elegida, clave, monto: montoUso });
      if (r.ok) {
        notifySuccess(r.message ?? "Marca aplicada a esta fila.");
        router.refresh();
        onClose();
      } else {
        notifyError(r.message ?? "No se pudo usar la marca en esta fila.");
      }
    });
  };

  const selectorModo = puedeUsarExistente ? <SelectorModoMarca modo={modo} onCambiar={setModo} cantidad={compartibles.length} /> : null;

  if (puedeUsarExistente && modo === "existente" && monto) {
    return (
      <Modal
        open
        onClose={onClose}
        title={`Usar una marca · ${titulo}`}
        size="lg"
        footer={
          <button type="button" onClick={usarExistente} disabled={elegida == null || montoUso == null || ocupado} className={`ml-auto ${BOTON_PRIMARIO}`}>
            {usando ? <EstadoProcesando>Guardando</EstadoProcesando> : elegida != null ? `Usar la marca ${elegida} en esta fila` : "Elige una marca"}
          </button>
        }
      >
        <div className="flex flex-col gap-3 text-[12.5px]">
          {selectorModo}
          <div className="text-ink-600">{resumen}</div>
          <p className="text-[12px] text-ink-600">
            La marca que elijas explicará también esta fila, con el monto que indiques aquí. Su explicación, su referencia y sus soportes son los
            mismos, y en Observaciones se lee una sola vez, con todas sus filas.
          </p>
          <ul className="flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto">
            {compartibles.map((m) => (
              <li key={m.numero}>
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-[12px] ${elegida === m.numero ? "border-navy-700 bg-blue-50/60" : "border-ink-150 hover:bg-ink-50"}`}>
                  <input type="radio" name="marca-existente" className="mt-1" checked={elegida === m.numero} onChange={() => setElegida(m.numero)} />
                  <InsigniaMarca numero={m.numero} tono="ok" titulo={`Marca ${m.numero}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink-800">
                      {m.fila} <span className="font-normal tabular-nums text-ink-500">· explica {fmtContable(m.monto)}</span>
                    </span>
                    <span className="line-clamp-2 text-ink-600">{m.nota}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <CampoMontoMarca texto={montoUsoTexto} onCambiar={setMontoUsoTexto} faltante={monto.fila.porExplicar} cifra={cifra} otras={monto.fila.explicado} unidad="fila" />
        </div>
      </Modal>
    );
  }

  const nuevaEnFilaConMarcas = !marca && (monto?.fila.marcas.length ?? 0) > 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={marca ? `Marca ${marca.numero} · ${titulo}` : `${nuevaEnFilaConMarcas ? "Otra marca" : "Marcar"} · ${titulo}`}
      size="lg"
      footer={
        <div className="flex w-full items-center gap-2">
          {marca && (
            <button type="submit" form="quitar-marca-impuesto" disabled={ocupado} className="rounded-md border border-err-100 px-2.5 py-1 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:opacity-60">
              {quitando ? <EstadoProcesando>Quitando</EstadoProcesando> : "Quitar marca"}
            </button>
          )}
          <button type="submit" form="marca-impuesto" disabled={ocupado || nota.trim().length < 10 || (monto != null && montoLeido == null)} className={`ml-auto ${BOTON_PRIMARIO}`}>
            {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : "Guardar marca"}
          </button>
        </div>
      }
    >
      <form
        id="marca-impuesto"
        action={(datos) => {
          if (monto && montoLeido != null) datos.set("monto", String(montoLeido));
          for (const archivo of nuevos) datos.append("soportes", archivo);
          action(datos);
        }}
        className="flex flex-col gap-2 text-[12.5px]"
      >
        {selectorModo}
        <input type="hidden" name="revisionId" value={revisionId} />
        <input type="hidden" name="clave" value={clave} />
        {marca && <input type="hidden" name="numero" value={marca.numero} />}
        <div className="text-ink-600">{resumen}</div>
        {monto && (
          <>
            <p className="text-[11.5px] text-ink-500">
              Una diferencia puede llevar varias marcas: cada una explica su monto, y la fila queda explicada cuando entre todas cubren la cifra.
            </p>
            {marca && redondear2(marca.diferencia) !== redondear2(cifra) && (
              <p className="text-warn-700">Se escribió cuando la cifra era {fmtContable(marca.diferencia)} y hoy es {fmtContable(cifra)}: revisa el monto que explica.</p>
            )}
            <CampoMontoMarca
              texto={textoMonto}
              onCambiar={(t) => {
                setMontoTexto(t);
                setMontoTocado(true);
              }}
              faltante={faltante}
              cifra={cifra}
              otras={otras}
              unidad="fila"
            />
          </>
        )}
        {!marca && tambien.length > 0 && <TambienExplica filas={tambien} />}
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold text-ink-500">Explicación</span>
          <textarea
            name="nota"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={4}
            maxLength={MAX_NOTA}
            placeholder={placeholder}
            className="rounded-md border border-ink-200 bg-white px-2 py-1.5"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold text-ink-500">Referencia del anexo (opcional)</span>
          <input
            name="referenciaAnexo"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            maxLength={MAX_REFERENCIA}
            placeholder="Ej.: PT-RET-02"
            className="rounded-md border border-ink-200 bg-white px-2 py-1.5"
          />
        </label>
        <EditorSoportesMarca
          yaGuardados={marca?.soportes ?? []}
          nuevos={nuevos}
          onCambiarNuevos={setNuevos}
          disabled={ocupado}
          eliminarSoporte={(soporteId) => acciones.eliminarSoporte({ revisionId, soporteId })}
        />
      </form>
      {marca && (
        <form id="quitar-marca-impuesto" action={actionQuitar} className="hidden">
          <input type="hidden" name="revisionId" value={revisionId} />
          <input type="hidden" name="numero" value={marca.numero} />
        </form>
      )}
    </Modal>
  );
}

/** Las otras filas que la misma explicación cubre completas: se marcan aquí y no una por una. */
function TambienExplica({ filas }: { filas: readonly FilaConMarcas[] }) {
  const [elegidas, setElegidas] = useState<ReadonlySet<string>>(new Set());
  const todas = filas.every((f) => elegidas.has(f.clave));
  const cambiar = (clave: string, incluir: boolean) => setElegidas((previas) => {
    const nuevas = new Set(previas);
    if (incluir) nuevas.add(clave);
    else nuevas.delete(clave);
    return nuevas;
  });
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">También explica</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-ink-500">
          La misma explicación también sirve para ({elegidas.size} de {filas.length}):
        </span>
        <button type="button" onClick={() => setElegidas(todas ? new Set() : new Set(filas.map((f) => f.clave)))} className={BOTON_SECUNDARIO}>
          {todas ? "Desmarcar todas" : "Marcar todas"}
        </button>
      </div>
      <ul className="max-h-[24vh] divide-y divide-ink-100 overflow-y-auto rounded-md border border-ink-150">
        {filas.map((f) => (
          <li key={f.clave}>
            <label className="flex cursor-pointer items-start gap-2.5 px-3 py-1.5 text-[12px] hover:bg-ink-50">
              <input type="checkbox" name="tambien" value={f.clave} className="mt-0.5" checked={elegidas.has(f.clave)} onChange={(e) => cambiar(f.clave, e.target.checked)} />
              <span className="min-w-0 flex-1 text-ink-800">{f.titulo}</span>
              <span className="whitespace-nowrap tabular-nums text-ink-700">{fmtContable(f.marcas.porExplicar)}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** «Nueva marca» o «Usar una marca que ya existe» al marcar una fila. */
function SelectorModoMarca({ modo, onCambiar, cantidad }: { modo: "nueva" | "existente"; onCambiar: (modo: "nueva" | "existente") => void; cantidad: number }) {
  const opcion = (valor: "nueva" | "existente", etiqueta: string) => (
    <button
      type="button"
      aria-pressed={modo === valor}
      onClick={() => onCambiar(valor)}
      className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${modo === valor ? "border-navy-700 bg-navy-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"}`}
    >
      {etiqueta}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {opcion("nueva", "Nueva marca")}
      {opcion("existente", `Usar una marca que ya existe (${cantidad})`)}
    </div>
  );
}

/** Cambia lo que explica una marca en otra fila donde se usa, o la quita de ella (la explicación se edita en su fila). */
function ModalMontoCompartido({
  revisionId,
  numero,
  fila,
  montoActual,
  acciones,
  onClose,
}: {
  revisionId: number;
  numero: number;
  fila: FilaConMarcas;
  montoActual: number;
  acciones: AccionesMarcas;
  onClose: () => void;
}) {
  const otras = redondear2(fila.marcas.explicado - montoActual);
  const [texto, setTexto] = useState(textoMontoMarca(montoActual));
  const monto = leerMontoMarca(texto);
  const [guardando, startGuardar] = useTransition();
  const router = useRouter();
  const ejecutar = (accion: () => Promise<ActionState>, exito: string, error: string) => {
    if (guardando) return;
    startGuardar(async () => {
      const r = await accion();
      if (r.ok) {
        notifySuccess(r.message ?? exito);
        router.refresh();
        onClose();
      } else {
        notifyError(r.message ?? error);
      }
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Marca ${numero} · ${fila.titulo}`}
      footer={
        <div className="flex w-full items-center gap-2">
          <button
            type="button"
            disabled={guardando}
            onClick={() => ejecutar(() => acciones.quitarDeFila({ revisionId, numero, clave: fila.clave }), "Marca quitada de la fila.", "No se pudo quitar la marca de la fila.")}
            className="rounded-md border border-err-100 px-2.5 py-1 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:opacity-60"
          >
            Quitar de esta fila
          </button>
          <button
            type="button"
            disabled={monto == null || guardando}
            onClick={() => monto != null && ejecutar(() => acciones.usarEnFila({ revisionId, numero, clave: fila.clave, monto }), "Monto actualizado.", "No se pudo cambiar el monto.")}
            className={`ml-auto ${BOTON_PRIMARIO}`}
          >
            {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : "Guardar monto"}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-2.5 text-[12.5px]">
        <p className="text-[12px] text-ink-600">
          La marca {numero} se usa también en esta fila. Aquí solo cambia lo que explica en ella; la explicación, la referencia y los soportes se editan en
          su fila.
        </p>
        <CampoMontoMarca texto={texto} onCambiar={setTexto} faltante={redondear2(fila.cifra - otras)} cifra={fila.cifra} otras={otras} unidad="fila" />
      </div>
    </Modal>
  );
}

/** Los soportes de una marca en su observación al pie (enlaces de descarga; nada si no tiene). */
export function SoportesDeMarca({ marca }: { marca: MarcaCruceRetencion }) {
  return <ListaSoportesMarca adjuntos={marca.soportes ?? []} />;
}

/**
 * Las marcas de una fila en la tabla: un número por marca (enlace a su observación) y, a quien puede
 * editar, «+» para agregar otra. En ámbar si entre todas no explican la cifra.
 */
export function CeldaMarcas({
  fila,
  cifra,
  requiereMarca,
  admiteMarca,
  puedeEditar,
  onAgregar,
}: {
  fila: MarcasFila;
  cifra: number;
  requiereMarca: boolean;
  /** Hay algo que marcar (una diferencia o un recibo por explicar). */
  admiteMarca: boolean;
  puedeEditar: boolean;
  onAgregar: () => void;
}) {
  const { marcas, porExplicar } = fila;
  const falta = marcas.length > 0 && !fila.explicada;
  const titulo = (m: MarcaFila) =>
    `Marca ${m.numero}${m.compartidaDe ? " (de otra fila)" : ""} · explica ${fmtContable(m.monto)}`
    + (falta ? ` · la cifra es ${fmtContable(cifra)} y faltan ${fmtContable(porExplicar)} por explicar` : "")
    + " · ver la observación al pie";
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-0.5">
      {marcas.map((m) => (
        <a key={m.numero} href={`#${anclaMarcaImpuesto(m.numero)}`} className="inline-flex">
          <InsigniaMarca numero={m.numero} tono={falta ? "warn" : "ok"} titulo={titulo(m)} />
        </a>
      ))}
      {admiteMarca && (puedeEditar ? (
        <button
          type="button"
          onClick={onAgregar}
          title={marcas.length > 0
            ? `Agregar otra marca${falta ? ` (faltan ${fmtContable(porExplicar)} por explicar)` : ""}`
            : requiereMarca ? "Poner una marca" : "La marca es opcional"}
          aria-label={marcas.length > 0 ? "Agregar otra marca" : "Poner una marca"}
          className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full border border-dashed px-1 transition hover:border-navy-700 hover:text-navy-700 ${
            (marcas.length === 0 && requiereMarca) || falta ? "border-warn-500 text-warn-700" : "border-ink-300 text-ink-400"
          }`}
        >
          <Icon name="plus" size={12} />
        </button>
      ) : marcas.length === 0 ? (
        <span className={`text-[11.5px] font-semibold ${requiereMarca ? "text-warn-700" : "text-ink-400"}`} title={requiereMarca ? "Sin marca" : "La marca es opcional"}>
          —
        </span>
      ) : null)}
    </span>
  );
}

/**
 * Observaciones de las marcas de una pestaña (cruce, pagos o saldos restados): cada marca una sola
 * vez, en su fila, con lo que explica allí y las otras filas donde se usa.
 */
export function ObservacionesDeMarcas({
  revisionId,
  titulo,
  filas,
  puedeEditar,
  onEditar,
  vacio,
  acciones = ACCIONES_REVISION,
}: {
  revisionId: number;
  titulo: string;
  filas: readonly FilaConMarcas[];
  puedeEditar: boolean;
  onEditar: (clave: string, numero: number) => void;
  /** Texto cuando no hay marcas; sin él, nada. */
  vacio?: string;
  acciones?: AccionesMarcas;
}) {
  const [cambiando, setCambiando] = useState<{ numero: number; clave: string; monto: number } | null>(null);
  const filaDe = new Map(filas.map((f) => [f.clave, f]));
  const entradas = filas
    .flatMap((f) => f.marcas.marcas.filter((m) => !m.compartidaDe || !filaDe.has(m.compartidaDe)).map((m) => ({ fila: f, m })))
    .sort((a, b) => a.m.numero - b.m.numero);
  if (entradas.length === 0 && !vacio) return null;
  const filaCambiando = cambiando ? filaDe.get(cambiando.clave) : undefined;
  return (
    <Card className="p-0">
      <div className="border-b border-ink-100 px-3 py-2">
        <h3 className="text-[12.5px] font-semibold text-navy-800">Observaciones · {titulo}</h3>
      </div>
      {entradas.length === 0 ? (
        <p className="px-3 py-5 text-center text-[12px] text-ink-400">{vacio}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {entradas.map(({ fila, m }) => {
            const falta = !fila.marcas.explicada;
            const huerfana = m.compartidaDe != null;
            return (
              <li key={`${fila.clave}|${m.numero}`} id={huerfana ? undefined : anclaMarcaImpuesto(m.numero)} className="flex flex-col gap-0.5 px-3 py-2 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  <InsigniaMarca numero={m.numero} tono={falta ? "warn" : "ok"} titulo={`Marca ${m.numero}`} />
                  <span className="font-semibold text-ink-800">{fila.titulo}</span>
                  <span className="tabular-nums text-ink-500">{textoMontoFila(m.monto, fila.cifra, fmtContable)}</span>
                  {falta && <Chip label={`Faltan ${fmtContable(fila.marcas.porExplicar)} por explicar`} tone="warn" />}
                  {huerfana && <Chip label="Su fila ya no está en la revisión" tone="warn" />}
                  {puedeEditar && !huerfana && (
                    <button type="button" onClick={() => onEditar(fila.clave, m.numero)} className={`ml-auto ${BOTON_SECUNDARIO}`}>
                      Editar
                    </button>
                  )}
                  {puedeEditar && huerfana && (
                    <button type="button" onClick={() => setCambiando({ numero: m.numero, clave: fila.clave, monto: m.monto })} className={`ml-auto ${BOTON_SECUNDARIO}`}>
                      Cambiar o quitar
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-line text-ink-700">{m.nota}</p>
                <SoportesDeMarca marca={m} />
                {(m.compartidaEn ?? []).length > 0 && (
                  <ul className="mt-0.5 flex flex-col gap-0.5">
                    {(m.compartidaEn ?? []).map((o) => {
                      const otra = filaDe.get(o.clave);
                      return (
                        <li key={o.clave} className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-600">
                          <span>
                            También explica <span className="font-semibold text-ink-800">{otra?.titulo ?? o.clave}</span>: {otra ? textoMontoFila(o.monto, otra.cifra, fmtContable) : fmtContable(o.monto)}
                          </span>
                          {otra && !otra.marcas.explicada && <Chip label={`Faltan ${fmtContable(otra.marcas.porExplicar)}`} tone="warn" />}
                          {!otra && <Chip label="Esa fila ya no está en la revisión" tone="warn" />}
                          {puedeEditar && (
                            <button type="button" onClick={() => setCambiando({ numero: m.numero, clave: o.clave, monto: o.monto })} className="font-semibold text-blue-600 hover:underline">
                              Cambiar o quitar
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-[11px] text-ink-400">
                  {m.referenciaAnexo ? `Ref. ${m.referenciaAnexo} · ` : ""}
                  {m.marcadoPor ?? "—"} · {fmtDateTime(m.marcadoEn)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {cambiando && (
        <ModalMontoCompartido
          key={`${cambiando.numero}|${cambiando.clave}`}
          revisionId={revisionId}
          numero={cambiando.numero}
          // Una fila que ya no está en la revisión solo se puede quitar: su cifra no se conoce.
          fila={filaCambiando ?? { clave: cambiando.clave, titulo: cambiando.clave, cifra: cambiando.monto, marcas: { marcas: [], explicado: cambiando.monto, porExplicar: 0, explicada: true } }}
          montoActual={cambiando.monto}
          acciones={acciones}
          onClose={() => setCambiando(null)}
        />
      )}
    </Card>
  );
}

/** El número de la marca de oportunidad en la tabla (enlace a su observación al pie) o el botón para crearla. */
export function CeldaMarca({
  marca,
  requiereMarca,
  admiteMarca,
  puedeEditar,
  tituloDesactualizada,
  onMarcar,
}: {
  marca: MarcaVm;
  requiereMarca: boolean;
  /** Hay algo que marcar (falta el original). */
  admiteMarca: boolean;
  puedeEditar: boolean;
  tituloDesactualizada?: string;
  onMarcar: () => void;
}) {
  if (marca) {
    return (
      <a
        href={`#${anclaMarcaImpuesto(marca.numero)}`}
        title={marca.vigente ? `Marca ${marca.numero} · ver la observación al pie` : (tituloDesactualizada ?? `Marca ${marca.numero} · desactualizada`)}
        className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full border px-1 text-[11.5px] font-bold tabular-nums ${marca.vigente ? "border-navy-700 bg-white text-navy-700" : "border-warn-500 bg-warn-100 text-warn-700"}`}
      >
        {marca.numero}
      </a>
    );
  }
  if (!admiteMarca) return null;
  if (!puedeEditar) {
    return (
      <span className={`text-[11.5px] font-semibold ${requiereMarca ? "text-warn-700" : "text-ink-400"}`} title={requiereMarca ? "Sin marca" : "La marca es opcional"}>
        —
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onMarcar}
      title={requiereMarca ? "Poner una marca" : "La marca es opcional"}
      className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full border border-dashed px-1 transition hover:border-navy-700 hover:text-navy-700 ${requiereMarca ? "border-warn-500 text-warn-700" : "border-ink-300 text-ink-400"}`}
    >
      <Icon name="plus" size={12} />
    </button>
  );
}
