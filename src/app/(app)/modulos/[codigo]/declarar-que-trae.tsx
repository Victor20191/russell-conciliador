"use client";

// «Declarar qué trae» un archivo ya cargado que no lo registró, o cambiar lo que se declaró así. Es un
// rótulo: las respuestas que chocan con cómo quedaron cargadas sus filas salen apagadas, con el motivo.
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { consultarQueTraeArchivo, declararQueTraeArchivo } from "@/app/actions/que-trae-archivo";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { OpcionDeclarable } from "@/lib/modulos/que-trae";
import type { CargueDelArchivo } from "./retirar-archivo-modal";

export function DeclararQueTraeButton({
  cargue,
  archivo,
  hoja,
  loteId,
  cambiar = false,
}: {
  cargue: CargueDelArchivo;
  archivo: string;
  hoja: string | null;
  loteId: string | null;
  /** Ya se declaró después de cargarlo: el botón es un lápiz junto al rótulo. */
  cambiar?: boolean;
}) {
  const router = useRouter();
  const grupo = useId();
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<OpcionDeclarable[] | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [actual, setActual] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consultando, startConsultar] = useTransition();
  const [guardando, startGuardar] = useTransition();
  const identidad = { encabezadoId: cargue.encabezadoId, loteId };

  const abrir = () => {
    setAbierto(true);
    setOpciones(null);
    setError(null);
    startConsultar(async () => {
      const r = await consultarQueTraeArchivo(identidad);
      if (!r.ok || !r.opciones) {
        setError(r.message ?? "No se pudo consultar el archivo.");
        return;
      }
      setOpciones(r.opciones);
      setActual(r.actual ?? null);
      setElegida(r.actual ?? r.sugerida ?? null);
    });
  };

  const guardar = () => {
    if (!elegida) return;
    startGuardar(async () => {
      const r = await declararQueTraeArchivo({ ...identidad, contenido: elegida });
      if (!r.ok) {
        notifyError(r.message ?? "No se pudo declarar qué trae el archivo.");
        return;
      }
      setAbierto(false);
      notifySuccess(r.message ?? "Declarado.");
      router.refresh();
    });
  };

  return (
    <>
      {cambiar ? (
        <button type="button" onClick={abrir} title="Cambiar qué trae" aria-label={`Cambiar qué trae «${archivo}»`} className="inline-flex shrink-0 rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-navy-700">
          <Icon name="edit" size={10} />
        </button>
      ) : (
        <button
          type="button"
          onClick={abrir}
          title="Este archivo no registró qué trae al cargarlo"
          aria-label={`Declarar qué trae «${archivo}»`}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-dashed border-ink-300 px-1 text-[9.5px] font-medium uppercase tracking-wide text-ink-500 hover:border-navy-600 hover:text-navy-700"
        >
          <Icon name="plus" size={9} /> Declarar qué trae
        </button>
      )}

      <Modal
        open={abierto}
        onClose={() => {
          if (!guardando) setAbierto(false);
        }}
        title="¿Qué trae este archivo?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              disabled={guardando}
              className="rounded-md border border-ink-200 px-3 py-2 text-[12.5px] font-medium text-ink-600 hover:bg-ink-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={guardar}
              disabled={guardando || !opciones || !elegida || elegida === actual}
              className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
            >
              {guardando ? <EstadoProcesando etiqueta="Guardando" /> : "Declarar"}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-[12.5px]">
          <div className="rounded-lg border border-ink-150 bg-ink-50 px-4 py-3">
            <p className="break-words text-[13px] font-semibold text-ink-800">{archivo}</p>
            <p className="mt-0.5 text-[12px] text-ink-500">
              {hoja ? `Hoja «${hoja}» · ` : ""}
              {cargue.clienteNombre} · {cargue.moduloLabel} · {cargue.periodo} · v{cargue.version}
            </p>
          </div>

          {consultando && <p className="text-[12px] text-ink-500"><EstadoProcesando>Revisando sus filas</EstadoProcesando></p>}
          {error && <p className="text-[12px] text-err-700">{error}</p>}
          {opciones && (
            <div role="radiogroup" aria-label="¿Qué trae este archivo?" className="flex flex-col gap-1.5">
              {opciones.map((o) => (
                <label
                  key={o.id}
                  className={`flex items-start gap-2 rounded-md border px-3 py-2 ${elegida === o.id ? "border-navy-700 bg-blue-50" : "border-ink-200 bg-white"} ${o.motivo ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                >
                  <input
                    type="radio"
                    name={grupo}
                    className="mt-0.5"
                    checked={elegida === o.id}
                    disabled={o.motivo != null || guardando}
                    onChange={() => setElegida(o.id)}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[12px] font-semibold text-ink-800">{o.opcion}</span>
                    {(o.motivo ?? o.ayuda) && <span className="text-[11.5px] leading-snug text-ink-600">{o.motivo ?? o.ayuda}</span>}
                  </span>
                </label>
              ))}
            </div>
          )}

          <p className="text-[11.5px] leading-relaxed text-ink-500">
            Sirve para reconocer el archivo: no cambia sus filas, sus signos ni el total del cargue.
          </p>
        </div>
      </Modal>
    </>
  );
}
