"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import {
  subscribeClientNotifications,
  type ClientNotification,
} from "@/lib/client-notifications";

const MAX_VISIBLE = 5;

/**
 * Los errores y los avisos informativos se quedan hasta que el usuario los cierra: suelen
 * explicar qué pasó y qué hacer, y no deben irse antes de leerlos. Solo las confirmaciones
 * («Guardado», «Cargado»…) se cierran solas, con más tiempo cuanto más largo es el texto y
 * nunca mientras el mouse o el teclado están sobre ellas.
 */
function cierreAutomaticoMs(item: ClientNotification): number | null {
  if (item.tone !== "success") return null;
  const largo = item.title.length + (item.message?.length ?? 0);
  return Math.min(15000, 5200 + Math.max(0, largo - 80) * 50);
}

const mismoContenido = (a: ClientNotification, b: ClientNotification) =>
  a.tone === b.tone && a.title === b.title && (a.message ?? "") === (b.message ?? "");

export function ActionToaster() {
  const [items, setItems] = useState<ClientNotification[]>([]);

  const cerrar = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return subscribeClientNotifications((notification) => {
      // Un aviso repetido no se apila: sube arriba y vuelve a contar su tiempo.
      setItems((current) =>
        [notification, ...current.filter((item) => !mismoContenido(item, notification))].slice(0, MAX_VISIBLE),
      );
    });
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
      aria-live="polite"
      aria-atomic="true"
    >
      {items.length > 1 && (
        <button
          type="button"
          onClick={() => setItems([])}
          className="pointer-events-auto self-end rounded-md border border-ink-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-600 shadow-sm hover:bg-ink-100 hover:text-ink-800"
        >
          Cerrar todos
        </button>
      )}
      {items.map((item) => (
        <Aviso key={item.id} item={item} onClose={cerrar} />
      ))}
    </div>
  );
}

function Aviso({ item, onClose }: { item: ClientNotification; onClose: (id: string) => void }) {
  const [enUso, setEnUso] = useState(false);
  const espera = cierreAutomaticoMs(item);

  useEffect(() => {
    if (espera == null || enUso) return;
    const reloj = window.setTimeout(() => onClose(item.id), espera);
    return () => window.clearTimeout(reloj);
  }, [espera, enUso, onClose, item.id]);

  const isError = item.tone === "error";
  const isSuccess = item.tone === "success";
  return (
    <div
      role={isError ? "alert" : "status"}
      onMouseEnter={() => setEnUso(true)}
      onMouseLeave={() => setEnUso(false)}
      onFocus={() => setEnUso(true)}
      onBlur={() => setEnUso(false)}
      className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-white px-3 py-2.5 shadow-lg ${
        isError
          ? "border-err-100 text-err-700"
          : isSuccess
            ? "border-ok-100 text-ok-700"
            : "border-blue-100 text-navy-700"
      }`}
    >
      <span
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md ${
          isError ? "bg-err-500 text-white" : isSuccess ? "bg-ok-500 text-navy-800" : "bg-blue-500 text-navy-800"
        }`}
      >
        <Icon name={isError ? "warn" : isSuccess ? "check" : "bell"} size={13} />
      </span>
      <span className="min-w-0">
        <span className="block text-[12.5px] font-semibold">{item.title}</span>
        {item.message && (
          <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-600">
            {item.message}
          </span>
        )}
      </span>
      <button
        type="button"
        aria-label="Cerrar notificación"
        title="Cerrar"
        onClick={() => onClose(item.id)}
        className="ml-auto rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
      >
        <Icon name="x" size={12} />
      </button>
    </div>
  );
}
