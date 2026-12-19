"use client";

import { useActionState, useEffect, useState } from "react";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Card, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { fmt, fmtDateTime } from "@/lib/format";
import { notifyActionState } from "@/lib/client-notifications";
import { actualizarUmbral, restaurarUmbral } from "@/app/actions/parametros";
import { cambiarFuncionBeta } from "@/app/actions/funciones-beta";
import type { FuncionBetaVista } from "@/lib/beta/funciones";
import type { ActionState } from "@/lib/definitions";
import { valorUmbralTexto, type SeccionUmbral } from "@/lib/balance/umbrales-alertas";
import type { UmbralVista } from "@/lib/parametros/umbrales";

/** Solo dígitos: el input acepta pegar «$ 50.000» y se queda con 50000. */
const soloDigitos = (s: string) => s.replace(/[^\d]/g, "");
/** Miles con punto mientras se escribe (es-CO), sin símbolo de moneda. */
const conSeparadores = (s: string) => (s === "" ? "" : Number(s).toLocaleString("es-CO"));

const SECCIONES: { seccion: SeccionUmbral; titulo: string; retroactivo: string }[] = [
  {
    seccion: "balance",
    titulo: "Balance de comprobación",
    retroactivo:
      "como las validaciones se recalculan cada vez que se abre un balance, subir o bajar un umbral cambia al instante las alertas de todos los borradores y balances existentes, incluidos los cerrados.",
  },
  {
    seccion: "modulos",
    titulo: "Módulos de conciliación",
    retroactivo:
      "los cruces se recalculan al abrir cada cargue, así que el cambio rige de inmediato para todas las conciliaciones abiertas. Una conciliación en firme conserva el monto con que se cerró.",
  },
  {
    seccion: "impuestos",
    titulo: "Impuestos",
    retroactivo: "el cruce contable de cada revisión y la conciliación de cada cargue de AutoReteICA se recalculan al abrirlos, así que el cambio rige de inmediato para las revisiones abiertas y los cargues.",
  },
];

export default function ParametrosClient({
  umbrales,
  puedeEditar,
  funcionesBeta,
}: {
  umbrales: UmbralVista[];
  /** `parametros:administrar`. Sin él se ven los montos vigentes, sin editarlos (19/Oct/2026). */
  puedeEditar: boolean;
  /** Funciones en beta que este usuario puede encender o apagar (vacío: no ve la sección). */
  funcionesBeta: FuncionBetaVista[];
}) {
  return (
    <div className="flex flex-col gap-6">
      {funcionesBeta.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-500">Funciones en beta</h2>
          <p className="text-[12.5px] leading-relaxed text-ink-500">
            Funciones nuevas que se pueden apagar en cualquier momento. Apagarlas solo las oculta: no borra ningún dato.
          </p>
          {funcionesBeta.map((f) => <FuncionBetaInterruptor key={f.clave} funcion={f} />)}
        </section>
      )}
      {SECCIONES.map(({ seccion, titulo, retroactivo }) => {
        const propios = umbrales.filter((u) => u.seccion === seccion);
        if (propios.length === 0) return null;
        return (
          <section key={seccion} className="flex flex-col gap-4">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-500">{titulo}</h2>
            {puedeEditar && (
              <div className="rounded-md border border-warn-100 bg-warn-100 px-3 py-2.5 text-[12.5px] text-warn-700">
                Los cambios son <span className="font-semibold">retroactivos</span>: {retroactivo}
              </div>
            )}
            {propios.map((u) => (
              <UmbralEditor key={u.clave} umbral={u} soloLectura={!puedeEditar} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function FuncionBetaInterruptor({ funcion }: { funcion: FuncionBetaVista }) {
  const [estado, accion, cambiando] = useActionState<ActionState, FormData>(cambiarFuncionBeta, {});
  useEffect(() => {
    notifyActionState(estado, { success: "Función actualizada.", error: "No se pudo cambiar la función." });
  }, [estado]);

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name="sliders" size={15} />
            <h3 className="text-[14px] font-semibold text-navy-800">{funcion.nombre}</h3>
            <Chip label="Beta" tone="ai" />
            <Chip label={funcion.activa ? "Encendida" : "Apagada"} tone={funcion.activa ? "ok" : "ink"} />
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-500">{funcion.descripcion}</p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-400">
            <span className="font-semibold text-ink-500">Dónde aplica:</span> {funcion.dondeAplica}
          </p>
        </div>
        <div className="shrink-0 text-right text-[11px] text-ink-400">
          {funcion.actualizadoEn ? (
            <>
              Cambiada {fmtDateTime(funcion.actualizadoEn)}
              {funcion.actualizadoPor ? ` · ${funcion.actualizadoPor}` : ""}
            </>
          ) : (
            `Sin cambios · ${funcion.defecto ? "encendida" : "apagada"} de fábrica`
          )}
        </div>
      </div>
      <form action={accion} className="mt-3">
        <input type="hidden" name="clave" value={funcion.clave} />
        <input type="hidden" name="activa" value={funcion.activa ? "false" : "true"} />
        <button
          type="submit"
          disabled={cambiando}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
            funcion.activa ? "border border-ink-200 text-ink-700 hover:bg-ink-50" : "bg-navy-700 text-white hover:bg-navy-600"
          }`}
        >
          {cambiando ? <EstadoProcesando>{funcion.activa ? "Apagando" : "Encendiendo"}</EstadoProcesando> : funcion.activa ? "Apagar" : "Encender"}
        </button>
      </form>
    </Card>
  );
}

function UmbralEditor({ umbral, soloLectura }: { umbral: UmbralVista; soloLectura: boolean }) {
  const [guardarState, guardarAction, guardando] = useActionState<ActionState, FormData>(actualizarUmbral, {});
  const [restaurarState, restaurarAction, restaurando] = useActionState<ActionState, FormData>(restaurarUmbral, {});
  const [valor, setValor] = useState(String(umbral.valor));
  const [valorPrevio, setValorPrevio] = useState(umbral.valor);
  const [confirmarReset, setConfirmarReset] = useState(false);

  // Resincroniza el input cuando el servidor revalida (tras guardar o restaurar).
  // Patrón de ajuste de estado en render (no en efecto).
  if (umbral.valor !== valorPrevio) {
    setValorPrevio(umbral.valor);
    setValor(String(umbral.valor));
    setConfirmarReset(false);
  }

  useEffect(() => {
    notifyActionState(guardarState, { success: "Umbral actualizado.", error: "No se pudo guardar el umbral." });
  }, [guardarState]);

  useEffect(() => {
    notifyActionState(restaurarState, { success: "Umbral restaurado al predeterminado.", error: "No se pudo restaurar el umbral." });
  }, [restaurarState]);

  const porcentaje = umbral.unidad === "porcentaje";
  const texto = (n: number) => valorUmbralTexto(n, umbral.unidad, fmt);
  const numero = valor === "" ? null : Number(valor);
  const fueraDeRango = numero != null && (numero < umbral.minimo || numero > umbral.maximo);
  const sucio = valor !== String(umbral.valor);
  const puedeGuardar = sucio && numero != null && !fueraDeRango && !guardando;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon name="settings" size={15} />
            <h3 className="text-[14px] font-semibold text-navy-800">{umbral.nombre}</h3>
            <Chip label={umbral.esPredeterminado ? "Predeterminado" : "Personalizado"} tone={umbral.esPredeterminado ? "ink" : "ai"} />
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-500">{umbral.descripcion}</p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-400">
            <span className="font-semibold text-ink-500">Dónde aplica:</span> {umbral.dondeAplica}
          </p>
        </div>
        <div className="shrink-0 text-right text-[11px] text-ink-400">
          {umbral.actualizadoEn ? (
            <>
              Editado {fmtDateTime(umbral.actualizadoEn)}
              {umbral.actualizadoPor ? ` · ${umbral.actualizadoPor}` : ""}
            </>
          ) : (
            "Sin ediciones"
          )}
        </div>
      </div>

      {soloLectura ? (
        <p className="mt-3 flex flex-wrap items-baseline gap-2">
          <span className="tabular-nums text-[13px] font-semibold text-ink-800">{texto(umbral.valor)}</span>
          <span className="text-[11px] text-ink-400">Predeterminado {texto(umbral.predeterminado)}</span>
        </p>
      ) : (
      <form action={guardarAction} className="mt-3 flex flex-wrap items-center gap-2">
        <input type="hidden" name="clave" value={umbral.clave} />
        {/* El name va en un hidden con el valor CRUDO: el input visible lleva
            separadores de miles para leerse, pero al servidor viaja el número. */}
        <input type="hidden" name="valor" value={valor} />
        <div className="flex items-center gap-1.5">
          {!porcentaje && <span className="text-[13px] font-semibold text-ink-400">$</span>}
          <input
            inputMode="numeric"
            value={conSeparadores(valor)}
            onChange={(e) => setValor(soloDigitos(e.target.value))}
            aria-label={`${porcentaje ? "Porcentaje" : "Monto"} del umbral ${umbral.nombre}`}
            className={`${porcentaje ? "w-20" : "w-44"} rounded-md border bg-white px-3 py-1.5 text-right tabular-nums text-[13px] text-ink-800 outline-none focus:border-blue-400 ${fueraDeRango ? "border-err-500" : "border-ink-200"}`}
          />
          {porcentaje && <span className="text-[13px] font-semibold text-ink-400">%</span>}
        </div>
        <span className="text-[11px] text-ink-400">
          Predeterminado {texto(umbral.predeterminado)}
        </span>
        {fueraDeRango ? (
          <span className="text-[11.5px] font-medium text-err-700">
            Debe estar entre {texto(umbral.minimo)} y {texto(umbral.maximo)}.
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {/* Restaurar predeterminado: confirmación en dos pasos (descarta cambios). */}
          {confirmarReset ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11.5px] text-ink-500">¿Restaurar {texto(umbral.predeterminado)}?</span>
              <button
                type="submit"
                form={`reset-${umbral.clave}`}
                disabled={restaurando}
                className="rounded-md border border-err-100 px-2.5 py-1.5 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:opacity-60"
              >
                {restaurando ? <EstadoProcesando>Restaurando</EstadoProcesando> : "Sí, restaurar"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmarReset(false)}
                className="rounded-md border border-ink-200 px-2.5 py-1.5 text-[12px] font-semibold text-ink-600 hover:bg-ink-50"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmarReset(true)}
              disabled={umbral.esPredeterminado}
              title={umbral.esPredeterminado ? "Ya está en el valor predeterminado." : undefined}
              className="rounded-md border border-ink-200 px-3 py-1.5 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60"
            >
              Restaurar predeterminado
            </button>
          )}

          <button
            type="submit"
            disabled={!puedeGuardar}
            className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
          >
            {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : "Guardar cambios"}
          </button>
        </div>
      </form>
      )}

      {/* Form separado para restaurar (no puede anidarse en el de guardar). */}
      {!soloLectura && (
        <form id={`reset-${umbral.clave}`} action={restaurarAction} className="hidden">
          <input type="hidden" name="clave" value={umbral.clave} />
        </form>
      )}
    </Card>
  );
}
