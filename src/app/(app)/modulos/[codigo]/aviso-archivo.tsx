"use client";

// «¿Este archivo sirve?»: por qué no, y el texto listo para pedirle el correcto al cliente. Lo
// comparten la carga y el editor de patrones; las reglas están en `archivo-apto.ts`. La app no envía
// nada: el texto se copia.
import type { ReactNode } from "react";
import { Alerta } from "@/components/alerta";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { AvisoArchivo } from "@/lib/modulos/extraccion/archivo-apto";
import { copiarTextoAlPortapapeles } from "@/lib/portapapeles";

export function AvisoArchivoModulo({
  aviso,
  rotuloBloqueo,
  confirmado = false,
  onConfirmar,
  children,
}: {
  aviso: AvisoArchivo;
  /** Qué detiene: «Bloquea la carga» o «Bloquea el patrón». */
  rotuloBloqueo: string;
  /** El asiento contable se confirma aquí mismo, cuando hay dónde guardar la respuesta. */
  confirmado?: boolean;
  onConfirmar?: (confirmado: boolean) => void;
  children?: ReactNode;
}) {
  const copiar = async () => {
    try {
      await copiarTextoAlPortapapeles(aviso.solicitud ?? "");
      notifySuccess("Texto copiado.");
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "No se pudo copiar el texto.");
    }
  };
  const rotulo = { bloquea: rotuloBloqueo, accion: "Requiere confirmación", informativa: undefined }[aviso.nivel];
  return (
    <Alerta nivel={confirmado ? "resuelta" : aviso.nivel} rotulo={confirmado ? "Confirmado" : rotulo} titulo={aviso.titulo}>
      <p>{aviso.detalle}</p>
      {children}
      {aviso.solicitud && !confirmado && (
        <div className="mt-2 rounded-md border border-ink-200 bg-white px-2.5 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink-600">Para pedir el archivo correcto</span>
            <button type="button" onClick={copiar} className="rounded-md border border-navy-700 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-navy-700 hover:bg-blue-50">
              Copiar texto
            </button>
          </div>
          <p className="mt-1.5 break-words text-[12px] leading-relaxed text-ink-700">{aviso.solicitud}</p>
        </div>
      )}
      {aviso.motivo === "asiento" && onConfirmar && (
        <label className="mt-2 flex items-start gap-2 text-[12px] text-ink-700">
          <input type="checkbox" className="mt-0.5" checked={confirmado} onChange={(e) => onConfirmar(e.target.checked)} />
          <span>El cliente no tiene otro reporte de nómina: usar este.</span>
        </label>
      )}
    </Alerta>
  );
}
