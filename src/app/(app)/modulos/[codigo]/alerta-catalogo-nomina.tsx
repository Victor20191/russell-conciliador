"use client";

// Nómina: alerta del catálogo de conceptos del cliente, debajo del mapa del proceso (borrador, cargue
// y en firme). Sin catálogo suficiente ofrece cargarlo o declarar que el cliente definitivamente no lo
// tiene, con una justificación que aprueba el gerente o el socio. Reglas en `nomina/estado-catalogo.ts`.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alerta } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { declararSinCatalogoNomina, resolverDeclaracionCatalogo, retirarDeclaracionCatalogo } from "@/app/actions/catalogo-nomina-declaracion";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import { fmtCalendarDate, fmtDate } from "@/lib/format";
import {
  DIAS_AVISO_RENOVACION,
  enlaceCatalogo,
  MAX_JUSTIFICACION_SIN_CATALOGO,
  MESES_VIGENCIA_SIN_CATALOGO,
  MIN_JUSTIFICACION_SIN_CATALOGO,
  notaOtraLlave,
  textoCobertura,
  type DeclaracionSinCatalogo,
  type EstadoCatalogoNomina,
} from "@/lib/modulos/nomina/estado-catalogo";

const PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-ink-700 hover:bg-ink-50 disabled:opacity-60";

export type DialogoCatalogo = { tipo: "declarar" } | { tipo: "aprobar" | "rechazar" | "retirar"; declaracion: DeclaracionSinCatalogo };

export function AlertaCatalogoNomina({
  estado: e,
  enFirme = false,
  puedeDeclarar,
  puedeAprobar,
  usuarioId,
  className = "",
}: {
  estado: EstadoCatalogoNomina;
  enFirme?: boolean;
  /** Staff, senior o gerente asignados al cliente. */
  puedeDeclarar: boolean;
  /** Gerente o socio de la cartera y administradores. */
  puedeAprobar: boolean;
  usuarioId: number;
  className?: string;
}) {
  const [dialogo, setDialogo] = useState<DialogoCatalogo | null>(null);
  const catalogo = (textoBoton: string, primario = true) => (
    <Link href={enlaceCatalogo(e.clienteId)} className={primario ? PRIMARIO : SECUNDARIO}>
      <Icon name="doc" size={13} /> {textoBoton}
    </Link>
  );
  const declarar = !enFirme && puedeDeclarar && !e.pendiente
    ? <button type="button" className={SECUNDARIO} onClick={() => setDialogo({ tipo: "declarar" })}>{e.vigente ? "Renovar la declaración" : "Declarar que el cliente no tiene catálogo"}</button>
    : null;
  const cierre = enFirme ? "" : " Puedes seguir con los demás pasos, pero la conciliación no se puede cerrar en firme.";
  const botones = (...b: React.ReactNode[]) => <div className="mt-2 flex flex-wrap items-center gap-2">{b.map((x, i) => <span key={i} className="contents">{x}</span>)}</div>;
  const pendiente = e.pendiente;

  const porAprobar = pendiente && (
    <>
      <p>
        «{pendiente.justificacion}» — {pendiente.declaradoPor ?? "Sin nombre"}, {fmtDate(pendiente.declaradoEn)}.
        {!puedeAprobar && " La aprueba el gerente o el socio del cliente."}
      </p>
      {!enFirme && botones(
        puedeAprobar && <button type="button" className={PRIMARIO} onClick={() => setDialogo({ tipo: "aprobar", declaracion: pendiente })}>Aprobar</button>,
        puedeAprobar && <button type="button" className={SECUNDARIO} onClick={() => setDialogo({ tipo: "rechazar", declaracion: pendiente })}>Rechazar</button>,
        (puedeAprobar || pendiente.declaradoPorId === usuarioId) && <button type="button" className={SECUNDARIO} onClick={() => setDialogo({ tipo: "retirar", declaracion: pendiente })}>Retirar</button>,
      )}
    </>
  );

  let alerta: React.ReactNode = null;
  if (e.tipo === "completo") {
    alerta = (
      <Alerta nivel="resuelta" rotulo="Catálogo cargado" titulo={`El catálogo de conceptos de nómina tiene ${textoCobertura(e.cobertura)} de este archivo`} accion={catalogo("Ver catálogo", false)} className={className} />
    );
  } else if (e.tipo === "exceptuado" && e.vigente) {
    const v = e.vigente;
    const porVencer = !enFirme && e.diasRestantes != null && e.diasRestantes <= DIAS_AVISO_RENOVACION;
    alerta = (
      <Alerta nivel="resuelta" rotulo="Aprobada" titulo="El cliente no tiene catálogo de conceptos de nómina" className={className}>
        <p>
          «{v.justificacion}» — {v.declaradoPor ?? "Sin nombre"}. Aprobada por {v.resueltoPor ?? "Sin nombre"}: vigente desde el <b>{fmtCalendarDate(v.vigenteDesde)}</b> hasta el <b>{fmtCalendarDate(v.vigenteHasta)}</b>.
          {v.notaResolucion && ` Nota: ${v.notaResolucion}`}
        </p>
        {porVencer && (
          <p className="mt-1 font-semibold text-warn-700">
            {e.diasRestantes === 0 ? "Vence hoy." : `Vence en ${e.diasRestantes} ${e.diasRestantes === 1 ? "día" : "días"}.`} Si el cliente sigue sin catálogo, renueva la declaración.
          </p>
        )}
        {porVencer && porAprobar ? <div className="mt-1"><b>Renovación por aprobar.</b> {porAprobar}</div> : null}
        {!enFirme && botones(
          catalogo("Cargar catálogo", false),
          porVencer && declarar,
          puedeAprobar && <button type="button" className={SECUNDARIO} onClick={() => setDialogo({ tipo: "retirar", declaracion: v })}>Retirar aprobación</button>,
        )}
      </Alerta>
    );
  } else if (e.tipo === "en_aprobacion") {
    alerta = (
      <Alerta nivel="accion" rotulo="Falta aprobación" titulo="Se declaró que el cliente no tiene catálogo de conceptos de nómina" className={className} accion={catalogo("Cargar catálogo", false)}>
        {porAprobar}
      </Alerta>
    );
  } else if (e.tipo === "sin_catalogo" || e.tipo === "incompleto") {
    const sin = e.tipo === "sin_catalogo";
    alerta = (
      <Alerta
        nivel="bloquea"
        rotulo={enFirme ? "Sin catálogo" : "Impide cerrar"}
        titulo={sin ? "Este cliente NO tiene catálogo de conceptos de nómina" : `Catálogo incompleto: ${textoCobertura(e.cobertura)} (mínimo ${e.minimo} %)`}
        className={className}
      >
        <p>
          {sin
            ? "Solicítale el catálogo al cliente y cárgalo en Conceptos de nómina."
            : notaOtraLlave(e) ?? "El catálogo cargado no cubre los conceptos de este archivo. Solicítale al cliente el catálogo completo y cárgalo."}
          {cierre}
        </p>
        {e.anterior && (
          <p className="mt-1">
            {e.anterior.estado === "rechazada"
              ? <>La declaración anterior fue rechazada por {e.anterior.resueltoPor ?? "Sin nombre"}{e.anterior.notaResolucion ? `: «${e.anterior.notaResolucion}»` : ""}.</>
              : <>La aprobación anterior venció el {fmtCalendarDate(e.anterior.vigenteHasta)}.</>}
          </p>
        )}
        {!enFirme && botones(catalogo(sin ? "Cargar catálogo" : "Completar catálogo"), declarar)}
      </Alerta>
    );
  }
  if (!alerta) return null;
  return (
    <>
      {alerta}
      {dialogo && <DialogoDeclaracion dialogo={dialogo} clienteId={e.clienteId} onClose={() => setDialogo(null)} />}
    </>
  );
}

const TITULO: Record<DialogoCatalogo["tipo"], string> = {
  declarar: "Declarar que el cliente no tiene catálogo",
  aprobar: "Aprobar que el cliente no tiene catálogo",
  rechazar: "Rechazar la declaración",
  retirar: "Retirar la declaración",
};
const BOTON: Record<DialogoCatalogo["tipo"], string> = { declarar: "Enviar a aprobación", aprobar: "Aprobar", rechazar: "Rechazar", retirar: "Retirar" };

export function DialogoDeclaracion({ dialogo, clienteId, onClose }: { dialogo: DialogoCatalogo; clienteId: number; onClose: () => void }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [guardando, startGuardar] = useTransition();
  const { tipo } = dialogo;
  const obligatorio = tipo === "declarar" || tipo === "rechazar";
  const largo = texto.trim().length;
  const valido = !obligatorio || largo >= MIN_JUSTIFICACION_SIN_CATALOGO;

  const guardar = () => startGuardar(async () => {
    let r: ActionState;
    if (dialogo.tipo === "declarar") r = await declararSinCatalogoNomina({ clienteId, justificacion: texto });
    else if (dialogo.tipo === "retirar") r = await retirarDeclaracionCatalogo({ id: dialogo.declaracion.id });
    else r = await resolverDeclaracionCatalogo({ id: dialogo.declaracion.id, decision: dialogo.tipo, nota: texto });
    if (!r.ok) { notifyError(r.message ?? "No se pudo guardar."); return; }
    notifySuccess(r.message ?? "Guardado.");
    onClose();
    router.refresh();
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={TITULO[tipo]}
      footer={<button type="button" onClick={guardar} disabled={!valido || guardando} className={PRIMARIO}>{guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : BOTON[tipo]}</button>}
    >
      <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        {dialogo.tipo === "declarar" && (
          <p>Explica por qué el cliente definitivamente no tiene catálogo de conceptos de nómina. El gerente o el socio lo aprueba y la aprobación vale {MESES_VIGENCIA_SIN_CATALOGO} meses para todos los períodos de Nómina de este cliente.</p>
        )}
        {dialogo.tipo !== "declarar" && <p>«{dialogo.declaracion.justificacion}» — {dialogo.declaracion.declaradoPor ?? "Sin nombre"}, {fmtDate(dialogo.declaracion.declaradoEn)}.</p>}
        {tipo === "aprobar" && <p>La aprobación vale desde hoy y durante {MESES_VIGENCIA_SIN_CATALOGO} meses, para todos los períodos de Nómina de este cliente. Mientras tanto se puede cerrar en firme sin catálogo.</p>}
        {tipo === "retirar" && <p>Al retirarla, sin catálogo no se podrá cerrar en firme. Las conciliaciones que ya están en firme siguen en firme.</p>}
        {tipo !== "retirar" && (
          <>
            <textarea
              value={texto}
              onChange={(ev) => setTexto(ev.target.value)}
              rows={4}
              maxLength={MAX_JUSTIFICACION_SIN_CATALOGO}
              aria-label={tipo === "declarar" ? "Justificación" : "Nota"}
              placeholder={tipo === "declarar" ? "Justificación" : tipo === "rechazar" ? "Por qué se rechaza" : "Nota (opcional)"}
              className="w-full rounded-md border border-ink-200 px-3 py-2 text-[12.5px] text-ink-800 outline-none focus:border-blue-400"
            />
            {obligatorio && (
              <span className="text-right text-[11px] text-ink-500">
                {largo < MIN_JUSTIFICACION_SIN_CATALOGO ? `Mínimo ${MIN_JUSTIFICACION_SIN_CATALOGO} caracteres (${largo})` : `${largo} / ${MAX_JUSTIFICACION_SIN_CATALOGO}`}
              </span>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** El aviso de «Cargar nómina» al elegir el cliente: antes de subir el archivo todavía no se mide la cobertura. */
export function AvisoCatalogoCarga({ clienteId, conceptos, vigenteHasta, porAprobar }: { clienteId: number; conceptos: number; vigenteHasta: string | null; porAprobar: boolean }) {
  if (conceptos > 0) return null;
  if (vigenteHasta) {
    return (
      <Alerta nivel="resuelta" rotulo="Aprobada" titulo="El cliente no tiene catálogo de conceptos de nómina">
        Está aprobado hasta el {fmtCalendarDate(vigenteHasta)}.
      </Alerta>
    );
  }
  return (
    <Alerta nivel={porAprobar ? "accion" : "bloquea"} rotulo={porAprobar ? "Falta aprobación" : "Falta el catálogo"} titulo="Este cliente no tiene catálogo de conceptos de nómina">
      {porAprobar && "Ya se declaró que no lo tiene y falta que el gerente o el socio lo apruebe. "}
      Recuerda solicitarle el catálogo al cliente y adjuntarlo por el menú{" "}
      <Link href={enlaceCatalogo(clienteId)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Conceptos de nómina</Link>.
      {" "}Puedes cargar el archivo, pero sin catálogo no se podrá cerrar la conciliación.
    </Alerta>
  );
}
