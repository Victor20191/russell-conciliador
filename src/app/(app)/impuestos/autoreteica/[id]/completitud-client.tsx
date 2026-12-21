"use client";

// Pestañas «Completitud», «Oportunidad» y «Valores» de un cargue de AutoReteICA, y lo que se hace desde ellas:
// registrar o quitar la causal de un período sin declaración, retirar un municipio del cargue (con su
// motivo) o volver a incluirlo. Los datos ya llegan calculados del servidor (`completitudIca` y
// `valoresIca`, la misma lógica del listado y del Excel).

import Link from "next/link";
import { Fragment, useActionState, useEffect, useState } from "react";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { Card, Chip } from "@/components/ui";
import { BotonPantallaCompleta, CLASE_TARJETA, claseScrollTabla, propsRegionPantallaCompleta, usePantallaCompletaTabla } from "@/components/tabla-pantalla-completa";
import {
  quitarPeriodoSinDeclaracionIca,
  registrarPeriodoSinDeclaracionIca,
  retirarMunicipioCargueIca,
  volverAIncluirMunicipioCargueIca,
} from "@/app/actions/autoreteica-cargues";
import { CLASES_NIVEL, ICONO_NIVEL } from "@/lib/alertas/nivel";
import { notifyActionState } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import {
  COLUMNAS_VALORES_ICA,
  NIVEL_ESTADO_PERIODO_ICA,
  ROTULO_ESTADO_PERIODO_ICA,
  SANCION_DE_COLUMNA_ICA,
  textoCeldaCompletitudIca,
  textoCumplimientoIca,
  type CeldaCompletitudIca,
  type CumplimientoIca,
  type CompletitudIca,
  type EstadoPeriodoIca,
  type FilaCompletitudIca,
  type TiposSancionPeriodoIca,
  type ValoresVistaIca,
  type VistaValoresIca,
} from "@/lib/impuestos/autoreteica/completitud";
import { numeroCampoIca } from "@/lib/impuestos/autoreteica/campos";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const CLASE_TEXTO = "w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400";

const rutaRevisar = (cargueId: number, id: number) => `/impuestos/autoreteica/${cargueId}/declaraciones/${id}`;
const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
/** «2026-03-14» → «14/03/2026». */
const fechaCorta = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : null);
const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const pesos = (v: string | null) => (v == null ? "" : formatoPesosIca(Number(v)));
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Un municipio para retirar del cargue. */
export type MunicipioParaRetirar = { municipioId: number; nombre: string; departamento: string };
/** Lo que se descarta al retirarlo: sus declaraciones del año sin descartar. */
export type RetiroMunicipioIca = MunicipioParaRetirar & { porConfirmar: number; confirmadas: number };

// ---------------------------------------------------------------------------------------------
// Completitud
// ---------------------------------------------------------------------------------------------

const ORDEN_LEYENDA: EstadoPeriodoIca[] = ["completo", "sin_declaracion", "por_confirmar", "falta"];
const SIGNIFICADO_ESTADO: Record<EstadoPeriodoIca, string> = {
  completo: "hay una declaración confirmada",
  sin_declaracion: "con la causal registrada",
  por_confirmar: "confírmala en «Revisar»",
  falta: "agrega el documento o registra la causal",
};

/** Las celdas de una fila, mes a mes hasta el corte: el bimestre ocupa sus dos meses. */
function celdasPorMes(fila: FilaCompletitudIca, mesCorte: number): ({ tipo: "celda"; celda: CeldaCompletitudIca } | { tipo: "vacio"; mes: number })[] {
  const salida: ({ tipo: "celda"; celda: CeldaCompletitudIca } | { tipo: "vacio"; mes: number })[] = [];
  for (let mes = 1; mes <= mesCorte; ) {
    const celda = fila.celdas.find((c) => c.mesFinal - c.meses + 1 === mes);
    if (celda) {
      salida.push({ tipo: "celda", celda });
      mes += celda.meses;
    } else {
      salida.push({ tipo: "vacio", mes });
      mes += 1;
    }
  }
  return salida;
}

function marcasCelda(c: CeldaCompletitudIca): string {
  return [
    c.conCorreccion ? "Corrección" : null,
    c.establecimientos > 1 ? `${c.establecimientos} establ.` : null,
    c.estado === "completo" && c.porConfirmar > 0 ? `+${c.porConfirmar} por confirmar` : null,
    c.estado === "sin_declaracion" ? "Con causal" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function PestanaCompletitud({
  cargueId,
  completitud,
  hrefVencimientos,
  puedeCargar,
  onAgregar,
  onRetirar,
}: {
  cargueId: number;
  completitud: CompletitudIca;
  /** Municipios ICA › Vencimientos con el cliente y el año del cargue. */
  hrefVencimientos: string;
  puedeCargar: boolean;
  onAgregar: (municipioId: number) => void;
  onRetirar: (m: MunicipioParaRetirar) => void;
}) {
  const [abierta, setAbierta] = useState<{ fila: FilaCompletitudIca; mesFinal: number } | null>(null);
  const meses = Array.from({ length: completitud.mesCorte }, (_, i) => i + 1);
  // La celda abierta se busca en los datos de ahora: tras registrar o quitar una causal, el modal se cierra.
  const filaAbierta = abierta ? completitud.filas.find((f) => f.municipioId === abierta.fila.municipioId) : undefined;
  const celdaAbierta = filaAbierta?.celdas.find((c) => c.mesFinal === abierta?.mesFinal);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-ink-500">
        {ORDEN_LEYENDA.map((e) => (
          <span key={e} className="inline-flex items-center gap-1.5">
            <RotuloNivel nivel={NIVEL_ESTADO_PERIODO_ICA[e]} rotulo={ROTULO_ESTADO_PERIODO_ICA[e]} />
            {SIGNIFICADO_ESTADO[e]}
          </span>
        ))}
      </div>

      {completitud.filas.length === 0 ? (
        <Card className="px-4 py-6 text-[12.5px] text-ink-500">El cargue no tiene municipios activos: no se espera ningún período.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-[12px]" style={{ minWidth: `${260 + meses.length * 92}px` }}>
            <thead>
              <tr className="border-b border-ink-150 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                <th className="px-3 py-2">Municipio</th>
                {meses.map((m) => (
                  <th key={m} className="px-1 py-2 text-center">{mayuscula(nombreMes(m)).slice(0, 3)}</th>
                ))}
                <th className="px-3 py-2 text-right">Completos</th>
              </tr>
            </thead>
            <tbody>
              {completitud.filas.map((f) => (
                <tr key={f.municipioId} className="border-b border-ink-100 align-top last:border-0">
                  <td className="px-3 py-2">
                    <div className="font-semibold text-navy-800">{f.nombre}</div>
                    <div className="text-[11px] text-ink-400">{f.departamento} · {f.periodicidad}</div>
                    {puedeCargar && (
                      <button
                        type="button"
                        onClick={() => onRetirar({ municipioId: f.municipioId, nombre: f.nombre, departamento: f.departamento })}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-ink-500 hover:text-navy-700"
                      >
                        <Icon name="x" size={11} /> Retirar del cargue
                      </button>
                    )}
                  </td>
                  {celdasPorMes(f, completitud.mesCorte).map((x) =>
                    x.tipo === "vacio" ? (
                      <td key={`v-${x.mes}`} className="px-1 py-2 text-center text-ink-300" title="No cierra un período de este municipio">—</td>
                    ) : (
                      <td key={x.celda.mesFinal} colSpan={x.celda.meses} className="p-1">
                        <button
                          type="button"
                          onClick={() => setAbierta({ fila: f, mesFinal: x.celda.mesFinal })}
                          title={`${x.celda.etiqueta}: ${textoCeldaCompletitudIca(x.celda)}`}
                          aria-label={`${f.nombre} · ${x.celda.etiqueta}: ${textoCeldaCompletitudIca(x.celda)}`}
                          className={`flex min-h-[42px] w-full flex-col items-start gap-0.5 rounded border px-1.5 py-1 text-left hover:shadow-sm ${CLASES_NIVEL[x.celda.nivel].caja}`}
                        >
                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${CLASES_NIVEL[x.celda.nivel].acento}`}>
                            <Icon name={ICONO_NIVEL[x.celda.nivel]} size={11} stroke={2.2} /> {ROTULO_ESTADO_PERIODO_ICA[x.celda.estado]}
                          </span>
                          {marcasCelda(x.celda) && <span className="text-[10.5px] leading-tight text-ink-600">{marcasCelda(x.celda)}</span>}
                        </button>
                      </td>
                    ),
                  )}
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    <div className="font-semibold text-ink-800">{f.completos} de {f.esperados}</div>
                    {f.faltan > 0 && <div className="text-[11px] text-err-700">{plural(f.faltan, "falta", "faltan")}</div>}
                    {f.porConfirmar > 0 && <div className="text-[11px] text-warn-700">{f.porConfirmar} por confirmar</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {completitud.retirados.length > 0 && <MunicipiosRetirados cargueId={cargueId} completitud={completitud} puedeCargar={puedeCargar} />}

      {completitud.fuera.length > 0 && (
        <Alerta nivel="informativa" titulo={`${plural(completitud.fuera.length, "declaración", "declaraciones")} fuera de los períodos esperados`}>
          <p className="mb-1.5 text-ink-600">No cuentan en la completitud ni en los valores.</p>
          <ul className="flex flex-col gap-1">
            {completitud.fuera.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  <span className="font-semibold text-ink-800">{d.municipio}</span> · {d.periodo ?? "Sin período"} · {d.estado === "confirmado" ? "confirmada" : "por confirmar"}
                  {d.numero ? ` · N.º ${d.numero}` : ""}: {d.explicacion}
                </span>
                <Link href={rutaRevisar(cargueId, d.id)} className={BOTON_SECUNDARIO}>
                  <Icon name={d.estado === "confirmado" ? "eye" : "edit"} size={12} /> {d.estado === "confirmado" ? "Ver" : "Revisar"}
                </Link>
              </li>
            ))}
          </ul>
        </Alerta>
      )}

      {abierta && filaAbierta && celdaAbierta && (
        <PeriodoModal
          cargueId={cargueId}
          fila={filaAbierta}
          celda={celdaAbierta}
          hrefVencimientos={hrefVencimientos}
          puedeCargar={puedeCargar}
          onClose={() => setAbierta(null)}
          onAgregar={() => {
            setAbierta(null);
            onAgregar(filaAbierta.municipioId);
          }}
        />
      )}
    </div>
  );
}

function MunicipiosRetirados({ cargueId, completitud, puedeCargar }: { cargueId: number; completitud: CompletitudIca; puedeCargar: boolean }) {
  const n = completitud.retirados.length;
  return (
    <Alerta nivel="informativa" titulo={n === 1 ? "1 municipio retirado de este cargue" : `${n} municipios retirados de este cargue`}>
      <p className="mb-1.5 text-ink-600">No se esperan en este cargue ni entran en los totales. Retirar un municipio descarta sus declaraciones del año; sus causales y la configuración del cliente no cambian.</p>
      <ul className="flex flex-col gap-1.5">
        {completitud.retirados.map((r) => (
          <li key={r.municipioId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              <span className="font-semibold text-ink-800">{r.nombre}</span> <span className="text-ink-500">({r.departamento}) · {r.periodicidad}</span>
              {r.motivo ? ` · Motivo: ${r.motivo}` : ""}
              <span className="text-ink-500"> · {r.retiradoPor ?? "—"} · {fechaHora(r.retiradoEn)} · {r.documentos > 0 ? `${plural(r.documentos, "declaración", "declaraciones")} del año sin descartar` : "sin declaraciones del año"}</span>
            </span>
            {puedeCargar && <VolverAIncluir cargueId={cargueId} municipioId={r.municipioId} />}
          </li>
        ))}
      </ul>
    </Alerta>
  );
}

function explicacionCelda(c: CeldaCompletitudIca): string {
  switch (c.estado) {
    case "completo": {
      const partes = [c.establecimientos > 1 ? `Cuentan ${c.establecimientos} declaraciones confirmadas, una por establecimiento: se suman.` : "Hay una declaración confirmada que cuenta."];
      if (c.conCorreccion) partes.push("Con correcciones, cuenta la última.");
      if (c.porConfirmar > 0) partes.push(`Además hay ${plural(c.porConfirmar, "declaración", "declaraciones")} por confirmar.`);
      return partes.join(" ");
    }
    case "por_confirmar":
      return "Solo hay declaraciones por confirmar: confírmalas en «Revisar» para que el período quede completo.";
    case "sin_declaracion":
      return "No hay declaración del período y se registró la causal: cuenta como resuelto.";
    default:
      return "No hay declaración del período. Agrega el documento o, si el cliente no tenía que declarar, registra la causal.";
  }
}

function PeriodoModal({
  cargueId,
  fila,
  celda,
  hrefVencimientos,
  puedeCargar,
  onClose,
  onAgregar,
}: {
  cargueId: number;
  fila: FilaCompletitudIca;
  celda: CeldaCompletitudIca;
  hrefVencimientos: string;
  puedeCargar: boolean;
  onClose: () => void;
  onAgregar: () => void;
}) {
  const [state, action, guardando] = useActionState<ActionState, FormData>(registrarPeriodoSinDeclaracionIca, {});
  const [causal, setCausal] = useState("");
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Causal registrada.", error: "No se pudo registrar la causal." });
  }, [state]);
  // Cerrar cambia el estado de la pantalla que abrió el modal: en un efecto, no al dibujar.
  useEffect(() => {
    if (state.ok) onClose();
  }, [state, onClose]);
  const puedeRegistrar = puedeCargar && celda.confirmadas === 0 && !celda.causal;

  return (
    <Modal
      open
      onClose={onClose}
      title={`${fila.nombre} · ${celda.etiqueta}`}
      size="lg"
      footer={
        puedeRegistrar ? (
          <button type="submit" form="causal-periodo-ica" disabled={guardando || causal.trim() === ""} className={BOTON_PRIMARIO}>
            {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : "Registrar la causal"}
          </button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <div className="flex flex-wrap items-start gap-2">
          <RotuloNivel nivel={celda.nivel} rotulo={ROTULO_ESTADO_PERIODO_ICA[celda.estado]} className="mt-0.5 shrink-0" />
          <span>{explicacionCelda(celda)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
          <span>
            <span className="text-ink-500">Vencimiento (calendario del municipio): </span>
            <span className="font-semibold text-ink-800">{fechaCorta(celda.vencimiento) ?? "sin cargar"}</span>
          </span>
          {/* Se carga en Municipios ICA, con el municipio, el cliente y el año del cargue ya escogidos. */}
          {!celda.vencimiento && (
            <Link href={`${hrefVencimientos}&municipio=${fila.municipioId}`} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-blue-600 hover:underline">
              <Icon name="calendar" size={11} /> Cargar vencimientos
            </Link>
          )}
        </div>

        {celda.declaraciones.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold text-ink-800">Declaraciones del período</span>
            <ul className="flex flex-col gap-1.5">
              {celda.declaraciones.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  {d.estado !== "confirmado" ? (
                    <RotuloNivel nivel="accion" rotulo="Por confirmar" />
                  ) : d.vigente ? (
                    <RotuloNivel nivel="resuelta" rotulo="Cuenta" />
                  ) : (
                    <RotuloNivel nivel="informativa" rotulo="La reemplaza una corrección" />
                  )}
                  <span>
                    <span className="font-semibold text-ink-800">{d.tipo === "correccion" ? "Corrección" : "Inicial"}</span>
                    {d.numero ? ` · N.º ${d.numero}` : " · sin número"}
                    {d.tipo === "correccion" && d.numeroCorregido ? ` · corrige el ${d.numeroCorregido}` : ""}
                    {d.establecimiento ? ` · ${d.establecimiento}` : ""}
                    <span className="text-[11.5px] text-ink-500"> · {d.nombreArchivo}</span>
                  </span>
                  <Link href={rutaRevisar(cargueId, d.id)} className={BOTON_SECUNDARIO}>
                    <Icon name={d.estado === "confirmado" ? "eye" : "edit"} size={12} /> {d.estado === "confirmado" ? "Ver" : "Revisar"}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-ink-500">No hay declaraciones cargadas de este período.</p>
        )}

        {celda.causal && (
          <Alerta
            nivel={celda.estado === "sin_declaracion" ? "resuelta" : "informativa"}
            rotulo="Causal"
            titulo={celda.estado === "sin_declaracion" ? "Período sin declaración" : "La causal ya no hace falta: el período tiene declaraciones"}
            accion={puedeCargar ? <QuitarCausal cargueId={cargueId} municipioId={fila.municipioId} mesFinal={celda.mesFinal} onQuitada={onClose} /> : undefined}
          >
            <p className="text-ink-800">{celda.causal.causal}</p>
            <p className="text-[11.5px] text-ink-500">{celda.causal.registradoPor ?? "—"} · {fechaHora(celda.causal.registradoEn)}</p>
          </Alerta>
        )}

        {puedeRegistrar && (
          <form id="causal-periodo-ica" action={action} className="flex flex-col gap-1.5">
            <input type="hidden" name="cargueId" value={cargueId} />
            <input type="hidden" name="municipioId" value={fila.municipioId} />
            <input type="hidden" name="mesFinal" value={celda.mesFinal} />
            <span className="font-semibold text-ink-800">Período sin declaración</span>
            <span className="text-[11.5px] text-ink-500">
              Si el cliente no tenía que declarar este período, escribe por qué: el período cuenta como resuelto. La causal es del cliente y del año, así que la ven también los otros cargues del año.
            </span>
            <textarea
              name="causal"
              value={causal}
              onChange={(e) => setCausal(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Ej.: el cliente no tuvo operaciones en el municipio en el período."
              aria-label="Causal"
              className={CLASE_TEXTO}
            />
          </form>
        )}

        {puedeCargar && celda.estado === "falta" && (
          <div>
            <button type="button" onClick={onAgregar} className={BOTON_SECUNDARIO}>
              <Icon name="upload" size={12} /> Agregar documentos de {fila.nombre}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function QuitarCausal({ cargueId, municipioId, mesFinal, onQuitada }: { cargueId: number; municipioId: number; mesFinal: number; onQuitada: () => void }) {
  const [state, action, quitando] = useActionState<ActionState, FormData>(quitarPeriodoSinDeclaracionIca, {});
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Causal quitada.", error: "No se pudo quitar la causal." });
  }, [state]);
  useEffect(() => {
    if (state.ok) onQuitada();
  }, [state, onQuitada]);
  return (
    <form action={action}>
      <input type="hidden" name="cargueId" value={cargueId} />
      <input type="hidden" name="municipioId" value={municipioId} />
      <input type="hidden" name="mesFinal" value={mesFinal} />
      <button type="submit" disabled={quitando} className={BOTON_SECUNDARIO}>
        {quitando ? <EstadoProcesando>Quitando</EstadoProcesando> : "Quitar la causal"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Retirar un municipio del cargue y volver a incluirlo
// ---------------------------------------------------------------------------------------------

export function RetirarMunicipioModal({
  cargueId,
  municipio,
  puedeEliminar,
  onClose,
}: {
  cargueId: number;
  municipio: RetiroMunicipioIca;
  /** Descartar confirmadas pide el permiso para eliminar en impuestos. */
  puedeEliminar: boolean;
  onClose: () => void;
}) {
  const [state, action, enviando] = useActionState<ActionState, FormData>(retirarMunicipioCargueIca, {});
  const [motivo, setMotivo] = useState("");
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Municipio retirado del cargue.", error: "No se pudo retirar el municipio." });
  }, [state]);
  useEffect(() => {
    if (state.ok) onClose();
  }, [state, onClose]);
  const total = municipio.porConfirmar + municipio.confirmadas;
  const bloqueado = municipio.confirmadas > 0 && !puedeEliminar;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Retirar ${municipio.nombre} de este cargue`}
      size="md"
      footer={
        <button
          type="submit"
          form="retirar-municipio-ica"
          disabled={enviando || bloqueado || motivo.trim() === ""}
          className={
            total > 0
              ? "inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-err-400 disabled:opacity-60"
              : BOTON_PRIMARIO
          }
        >
          {enviando ? (
            <EstadoProcesando>Retirando</EstadoProcesando>
          ) : total > 0 ? (
            <>
              <Icon name="trash" size={14} /> {total === 1 ? "Retirar y descartar su declaración" : `Retirar y descartar sus ${total} declaraciones`}
            </>
          ) : (
            "Retirar del cargue"
          )}
        </button>
      }
    >
      <form id="retirar-municipio-ica" action={action} className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <input type="hidden" name="cargueId" value={cargueId} />
        <input type="hidden" name="municipioId" value={municipio.municipioId} />
        <p>
          <span className="font-semibold text-ink-900">{municipio.nombre}</span> ({municipio.departamento}) deja de esperarse en este cargue y sale de los totales de la completitud.
        </p>
        {total > 0 ? (
          <Alerta
            nivel={bloqueado ? "bloquea" : "accion"}
            titulo={
              total === 1
                ? `También se descarta su declaración del año (${municipio.confirmadas === 1 ? "confirmada" : "por confirmar"}).`
                : `También se descartan sus ${total} declaraciones del año: ${[municipio.porConfirmar > 0 ? `${municipio.porConfirmar} por confirmar` : null, municipio.confirmadas > 0 ? plural(municipio.confirmadas, "confirmada", "confirmadas") : null].filter(Boolean).join(" y ")}.`
            }
          >
            <p>
              Las declaraciones son del cliente y el año: también dejan de contar en el otro cargue del año (precierre o cierre). Si se vuelve a incluir el municipio, no regresan: hay que
              cargar los archivos otra vez. La homologación aprendida se conserva.
            </p>
            {bloqueado && <p className="mt-1 font-semibold">Hay confirmadas: solo el senior del cliente las descarta, y con ellas retira el municipio.</p>}
          </Alerta>
        ) : (
          <p className="text-ink-500">No tiene declaraciones del año.</p>
        )}
        <p className="text-ink-500">
          Sus causales no se borran y la configuración del cliente no cambia: si tampoco debe esperarse en los próximos cargues, desactívalo en Configuración › Municipios ICA. Se puede volver a incluir.
        </p>
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-ink-700">Motivo</span>
          <textarea
            name="motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            maxLength={300}
            placeholder="Ej.: el cliente cerró el establecimiento y no declara en el municipio este año."
            className={CLASE_TEXTO}
          />
        </label>
      </form>
    </Modal>
  );
}

export function VolverAIncluir({ cargueId, municipioId }: { cargueId: number; municipioId: number }) {
  const [state, action, enviando] = useActionState<ActionState, FormData>(volverAIncluirMunicipioCargueIca, {});
  useEffect(() => {
    notifyActionState(state, { success: state.message ?? "Municipio incluido de nuevo.", error: "No se pudo volver a incluir el municipio." });
  }, [state]);
  return (
    <form action={action}>
      <input type="hidden" name="cargueId" value={cargueId} />
      <input type="hidden" name="municipioId" value={municipioId} />
      <button type="submit" disabled={enviando} className={BOTON_SECUNDARIO}>
        {enviando ? <EstadoProcesando>Incluyendo</EstadoProcesando> : <><Icon name="plus" size={12} /> Volver a incluir</>}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------------------------

/** Los valores de una fila; en la de un período, debajo de cada sanción va su tipo. */
function CeldasValores({ valores, tiposSancion, baseCalculada = false, negrita = false }: { valores: ValoresVistaIca; tiposSancion?: TiposSancionPeriodoIca; baseCalculada?: boolean; negrita?: boolean }) {
  return (
    <>
      {COLUMNAS_VALORES_ICA.map((c) => {
        const sancion = SANCION_DE_COLUMNA_ICA[c.columna];
        const tipo = sancion && tiposSancion ? tiposSancion[sancion] : null;
        return (
          <td key={c.columna} className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${negrita ? "font-semibold text-ink-900" : "text-ink-700"}`}>
            {pesos(valores[c.columna])}
            {tipo && <div className="whitespace-normal text-[10.5px] font-normal text-ink-500">{tipo}</div>}
            {/* La base que no viene en el formulario y se calculó con la tarifa. */}
            {c.columna === "base" && baseCalculada && valores.base != null && <div className="whitespace-normal text-[10.5px] font-normal text-ink-500">Calculada</div>}
          </td>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Oportunidad: las fechas de cada período
// ---------------------------------------------------------------------------------------------

/** A tiempo en verde (ya está bien); tarde informa (no se corrige); sin calendario, en gris. */
const TONO_CUMPLIMIENTO: Record<CumplimientoIca, "ok" | "info" | "ink"> = { a_tiempo: "ok", tarde: "info", sin_calendario: "ink" };

export function PestanaOportunidad({ valores }: { valores: VistaValoresIca }) {
  if (valores.municipios.length === 0) {
    return <Card className="px-4 py-6 text-[12.5px] text-ink-500">El cargue no tiene municipios activos.</Card>;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11.5px] text-ink-500">
        Las fechas de las declaraciones confirmadas que cuentan: el vencimiento sale del calendario del municipio (debajo, la fecha límite del formulario si es otra); la presentación, de la última vigente. «A tiempo» es presentada el día del vencimiento o antes; «Tarde», después. Los días son calendario, no hábiles.
      </p>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[900px] text-[12px]">
          <thead>
            <tr className="border-b border-ink-150 bg-ink-50 text-left text-[10.5px] font-semibold uppercase tracking-wide text-ink-500">
              <th className="px-2 py-2">Período</th>
              <th className="px-2 py-2">Estado</th>
              <th className="px-2 py-2">{numeroCampoIca("fecha_vencimiento")} · Vencimiento</th>
              <th className="px-2 py-2">{numeroCampoIca("fecha_presentacion")} · Presentación</th>
              <th className="px-2 py-2">Cumplimiento</th>
              <th className="px-2 py-2">{numeroCampoIca("radicado")} · Radicado</th>
            </tr>
          </thead>
          <tbody>
            {valores.municipios.map((m) => (
              <Fragment key={m.municipioId}>
                <tr className="border-b border-ink-150 bg-ink-50/60">
                  <td colSpan={6} className="px-2 py-1.5">
                    <span className="font-semibold text-navy-800">{m.nombre}</span> <span className="text-[11px] text-ink-500">{m.departamento} · {m.periodicidad}</span>
                  </td>
                </tr>
                {m.periodos.map((p) => (
                  <tr key={p.mesFinal} className="border-b border-ink-100 align-top">
                    <td className="whitespace-nowrap px-2 py-1.5 text-ink-700">
                      {p.etiqueta}
                      {(p.conCorreccion || p.establecimientos > 1) && (
                        <div className="text-[10.5px] text-ink-500">{[p.conCorreccion ? "corrección" : null, p.establecimientos > 1 ? `${p.establecimientos} establecimientos` : null].filter(Boolean).join(" · ")}</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <RotuloNivel nivel={NIVEL_ESTADO_PERIODO_ICA[p.estado]} rotulo={ROTULO_ESTADO_PERIODO_ICA[p.estado]} />
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {fechaCorta(p.vencimiento) ?? <span className="text-ink-400">Sin calendario</span>}
                      {p.fechaLimiteLeida && p.fechaLimiteLeida !== p.vencimiento && (
                        <div className="text-[10.5px] text-ink-400">Formulario: {fechaCorta(p.fechaLimiteLeida)}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{fechaCorta(p.fechaPresentacion) ?? ""}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">
                      {p.cumplimiento && <Chip label={textoCumplimientoIca(p.cumplimiento, p.dias)} tone={TONO_CUMPLIMIENTO[p.cumplimiento]} />}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums text-ink-600">{p.radicado ?? ""}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/** Los títulos quedan fijos al desplazarse en pantalla completa. */
const TITULO_FIJO_VALORES = "sticky top-0 z-10 bg-ink-50 px-2 py-2 shadow-[inset_0_-1px_0_var(--color-ink-150)]";

export function PestanaValores({ valores }: { valores: VistaValoresIca }) {
  const { pantallaCompleta, alternar } = usePantallaCompletaTabla();
  if (valores.municipios.length === 0) {
    return <Card className="px-4 py-6 text-[12.5px] text-ink-500">El cargue no tiene municipios activos.</Card>;
  }
  const columnas = 2 + COLUMNAS_VALORES_ICA.length;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11.5px] text-ink-500">
        Valores en pesos de las declaraciones confirmadas que cuentan: con correcciones, la última; con varios establecimientos, la suma. Lo que el formulario no trae queda vacío. «Otros que suman» y «Otros que restan» explican un total distinto de la suma de los campos (por ejemplo, lo pagado en la declaración que se corrige o una exención). El saldo a favor (14) no entra en la suma. Las fechas están en la pestaña «Oportunidad».
      </p>
      {/* Región propia (no `<Card>`): en pantalla completa ocupa el viewport y solo la tabla se desplaza. */}
      <div role="region" aria-label="Valores por municipio y período" {...propsRegionPantallaCompleta(pantallaCompleta, CLASE_TARJETA)}>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink-100 bg-white px-3 py-2">
          <span className="text-[12px] font-semibold text-navy-800">Valores por municipio y período</span>
          <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternar} />
        </div>
        <div className={claseScrollTabla(pantallaCompleta, null)}>
        <table className="w-full min-w-[1800px] text-[12px]">
          <thead>
            <tr className="text-left text-[10.5px] font-semibold uppercase tracking-wide text-ink-500">
              <th className={TITULO_FIJO_VALORES}>Período</th>
              <th className={TITULO_FIJO_VALORES}>Estado</th>
              {COLUMNAS_VALORES_ICA.map((c) => (
                <th key={c.columna} className={`${TITULO_FIJO_VALORES} text-right`}>{c.numero ? `${c.numero} · ` : ""}{c.nombre}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {valores.municipios.map((m) => (
              <Fragment key={m.municipioId}>
                <tr className="border-b border-ink-150 bg-ink-50/60">
                  <td colSpan={columnas} className="px-2 py-1.5">
                    <span className="font-semibold text-navy-800">{m.nombre}</span> <span className="text-[11px] text-ink-500">{m.departamento} · {m.periodicidad}</span>
                  </td>
                </tr>
                {m.periodos.map((p) => (
                  <tr key={p.mesFinal} className="border-b border-ink-100 align-top">
                    <td className="whitespace-nowrap px-2 py-1.5 text-ink-700">
                      {p.etiqueta}
                      {(p.conCorreccion || p.establecimientos > 1) && (
                        <div className="text-[10.5px] text-ink-500">{[p.conCorreccion ? "corrección" : null, p.establecimientos > 1 ? `${p.establecimientos} establecimientos` : null].filter(Boolean).join(" · ")}</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <RotuloNivel nivel={NIVEL_ESTADO_PERIODO_ICA[p.estado]} rotulo={ROTULO_ESTADO_PERIODO_ICA[p.estado]} />
                    </td>
                    <CeldasValores valores={p.valores} tiposSancion={p.tiposSancion} baseCalculada={p.baseCalculada} />
                  </tr>
                ))}
                <tr className="border-b border-ink-200">
                  <td colSpan={2} className="px-2 py-1.5 font-semibold text-ink-800">Acumulado {m.nombre}</td>
                  <CeldasValores valores={m.acumulado} negrita />
                </tr>
              </Fragment>
            ))}
            <tr className="border-t-2 border-navy-700 bg-ink-50">
              <td colSpan={2} className="px-2 py-2 font-bold text-navy-800">Total del cargue</td>
              <CeldasValores valores={valores.total} negrita />
            </tr>
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
