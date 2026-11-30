"use client";

import { Icon } from "@/components/icons";
import { ID_BOTON_AYUDA, ID_PANEL_AYUDA, useAccionesAyuda, useEstadoAyuda } from "./contexto";

/** Trae el código del panel antes del clic (al pasar el mouse o enfocar el botón). */
function precargarPanel() {
  void import("./panel-ayuda");
}

/**
 * Botón «Ayuda» de la barra superior: abre y cierra la ayuda de la pantalla actual. Va en azul cielo
 * para que se vea entre los demás botones; con la ayuda abierta, en azul espacial. En pantallas
 * angostas queda solo el ícono.
 */
export default function BotonAyuda() {
  const { alternar } = useAccionesAyuda();
  const { abierta } = useEstadoAyuda();
  return (
    <button
      id={ID_BOTON_AYUDA}
      type="button"
      onClick={alternar}
      onPointerEnter={precargarPanel}
      onFocus={precargarPanel}
      aria-label="Ayuda de esta pantalla"
      title="Ayuda de esta pantalla"
      aria-expanded={abierta}
      aria-controls={abierta ? ID_PANEL_AYUDA : undefined}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-2 text-[12px] font-semibold leading-4 transition sm:px-3 ${
        abierta ? "border-navy-700 bg-navy-700 text-white" : "border-blue-500 bg-blue-500 text-navy-800 hover:border-blue-300 hover:bg-blue-300"
      }`}
    >
      <Icon name="help-circle" size={16} />
      <span className="hidden sm:inline">Ayuda</span>
    </button>
  );
}
