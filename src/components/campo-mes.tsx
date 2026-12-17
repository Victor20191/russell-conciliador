"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as EventoTeclado } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { ATRIBUTO_EMERGENTE, CLASE_EMERGENTE, seguirAlControl, ubicarJunto } from "@/components/controles-marca/comun";
import { mesActualColombia } from "@/lib/fecha-cargue";
import { MESES, aIso, deIso, fechaLegible, permitido, sumarMeses } from "@/lib/marca/emergentes";

/**
 * Campo para elegir un MES («AAAA-MM»). No usa `<input type="month">`: Firefox y Safari
 * no lo tienen (lo vuelven un campo de texto), así que el mismo campo se veía y se
 * comportaba distinto según el navegador. Este se ve igual en todos: muestra «noviembre
 * de 2026» y abre la cuadrícula de meses de la marca.
 */
export function CampoMes({
  value,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  title,
  id,
  name,
  placeholder = "Elige el mes",
  className = "",
  "aria-label": etiquetaAria,
}: {
  /** Mes elegido («AAAA-MM») o "". */
  value: string;
  onChange: (mes: string) => void;
  min?: string;
  max?: string;
  /** Obligatorio: la ventana no ofrece «Borrar». */
  required?: boolean;
  disabled?: boolean;
  title?: string;
  id?: string;
  /** Envía el mes con el formulario que lo contiene. */
  name?: string;
  placeholder?: string;
  /** Aspecto del campo (borde, fondo, relleno, letra). */
  className?: string;
  "aria-label"?: string;
}) {
  const boton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [abierto, setAbierto] = useState<{ anio: number; foco: string } | null>(null);
  const hoy = mesActualColombia();
  const valido = deIso(value) ? value : "";

  const abrir = () => {
    const base = deIso(valido || (max && max < hoy ? max : hoy)) ?? deIso(hoy)!;
    setAbierto({ anio: base.anio, foco: aIso(base.anio, base.mes) });
  };
  const cerrar = (devolverFoco: boolean) => {
    setAbierto(null);
    if (devolverFoco) boton.current?.focus({ preventScroll: true });
  };
  const elegir = (mes: string) => {
    if (mes && !permitido(mes, min, max)) return;
    if (mes !== valido) onChange(mes);
    cerrar(true);
  };

  // Un clic fuera la cierra (el de su propia etiqueta no: esa vuelve a abrirla); la
  // página que se desplaza la lleva consigo.
  useEffect(() => {
    if (!abierto) return;
    const alPresionar = (evento: MouseEvent | TouchEvent) => {
      const objetivo = evento.target instanceof Node ? evento.target : null;
      if (!objetivo || panel.current?.contains(objetivo)) return;
      const propio = boton.current?.closest("label") ?? boton.current;
      if (propio?.contains(objetivo)) return;
      setAbierto(null);
    };
    const alDesplazar = (evento: Event) =>
      seguirAlControl(evento, panel.current, boton.current, () => panel.current && boton.current && ubicarJunto(panel.current, boton.current), () => setAbierto(null));
    const alRedimensionar = () => setAbierto(null);
    document.addEventListener("mousedown", alPresionar, true);
    document.addEventListener("touchstart", alPresionar, true);
    window.addEventListener("scroll", alDesplazar, true);
    window.addEventListener("resize", alRedimensionar);
    return () => {
      document.removeEventListener("mousedown", alPresionar, true);
      document.removeEventListener("touchstart", alPresionar, true);
      window.removeEventListener("scroll", alDesplazar, true);
      window.removeEventListener("resize", alRedimensionar);
    };
  }, [abierto]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!abierto || !el || !boton.current) return;
    ubicarJunto(el, boton.current);
    el.querySelector<HTMLElement>(`[data-mes="${abierto.foco}"]`)?.focus({ preventScroll: true });
  }, [abierto]);

  const alTeclearEnBoton = (evento: EventoTeclado) => {
    if ((evento.altKey && (evento.key === "ArrowDown" || evento.key === "ArrowUp")) || evento.key === "F4") {
      evento.preventDefault();
      abrir();
    }
  };
  const alTeclearEnPanel = (evento: EventoTeclado) => {
    if (!abierto) return;
    const foco = deIso(abierto.foco);
    const paso: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (foco && evento.key in paso) {
      evento.preventDefault();
      const s = sumarMeses(foco.anio, foco.mes, paso[evento.key]);
      setAbierto({ anio: s.anio, foco: aIso(s.anio, s.mes) });
    } else if (foco && (evento.key === "PageUp" || evento.key === "PageDown")) {
      evento.preventDefault();
      const anio = abierto.anio + (evento.key === "PageUp" ? -1 : 1);
      setAbierto({ anio, foco: aIso(anio, foco.mes) });
    } else if (evento.key === "Escape") {
      // No llega al modal que lo contiene.
      evento.preventDefault();
      evento.stopPropagation();
      cerrar(true);
    }
  };
  const navegarAnio = (n: number) => {
    if (!abierto) return;
    const mes = deIso(abierto.foco)?.mes ?? 1;
    setAbierto({ anio: abierto.anio + n, foco: aIso(abierto.anio + n, mes) });
  };

  return (
    <>
      <button
        ref={boton}
        type="button"
        id={id}
        disabled={disabled}
        title={title}
        aria-label={etiquetaAria}
        aria-haspopup="dialog"
        aria-expanded={abierto != null}
        onClick={() => (abierto ? cerrar(false) : abrir())}
        onKeyDown={alTeclearEnBoton}
        className={`flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed ${className}`}
      >
        <span className={valido ? "" : "text-ink-400"}>{valido ? fechaLegible(valido) : placeholder}</span>
        <Icon name="calendar" size={14} className="shrink-0 text-ink-500" />
      </button>
      {name && <input type="hidden" name={name} value={valido} />}
      {abierto &&
        createPortal(
          <div
            ref={panel}
            {...{ [ATRIBUTO_EMERGENTE]: "mes" }}
            role="dialog"
            aria-label="Elegir mes"
            style={{ top: 0, left: 0, visibility: "hidden" }}
            onKeyDown={alTeclearEnPanel}
            className={`${CLASE_EMERGENTE} w-[264px] p-3`}
          >
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => navegarAnio(-1)} aria-label="Año anterior" className="rounded p-1 text-ink-500 hover:bg-ink-50 hover:text-navy-800">
                <Icon name="chev-l" size={15} />
              </button>
              <span className="text-[13px] font-semibold text-navy-800">{abierto.anio}</span>
              <button type="button" onClick={() => navegarAnio(1)} aria-label="Año siguiente" className="rounded p-1 text-ink-500 hover:bg-ink-50 hover:text-navy-800">
                <Icon name="chev-r" size={15} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {MESES.map((nombre, i) => {
                const mes = aIso(abierto.anio, i + 1);
                const fuera = !permitido(mes, min, max);
                const clase =
                  mes === valido
                    ? "bg-navy-700 font-semibold text-white"
                    : fuera
                      ? "cursor-not-allowed text-ink-200"
                      : `text-ink-800 hover:bg-blue-50 ${mes === hoy ? "font-semibold text-navy-800 ring-1 ring-inset ring-blue-500" : ""}`;
                return (
                  <button
                    key={mes}
                    type="button"
                    data-mes={mes}
                    tabIndex={mes === abierto.foco ? 0 : -1}
                    disabled={fuera}
                    aria-label={fechaLegible(mes)}
                    aria-pressed={mes === valido}
                    onClick={() => elegir(mes)}
                    className={`h-9 rounded text-[12.5px] capitalize focus-visible:outline-2 focus-visible:outline-blue-500 ${clase}`}
                  >
                    {nombre.slice(0, 3)}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-ink-100 pt-2">
              {!required ? (
                <button type="button" onClick={() => elegir("")} className="rounded px-2 py-1 text-[12px] font-medium text-ink-600 hover:bg-ink-50">
                  Borrar
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={!permitido(hoy, min, max)}
                onClick={() => elegir(hoy)}
                className="rounded px-2 py-1 text-[12px] font-semibold text-navy-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:text-ink-300"
              >
                Este mes
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
