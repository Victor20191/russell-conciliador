"use client";

// Período de un balance, elegido por MESES: el período siempre va del día 1 de un mes al último
// día de un mes, así que los campos no dejan escoger días. Quien lo usa sigue guardando las dos
// fechas completas («AAAA-MM-DD»); aquí se convierten desde y hacia el mes elegido.
// Devuelve los dos campos sueltos (un fragmento) para que caigan en la rejilla de quien lo usa.
import { finDePeriodo } from "@/lib/modulos/cartera/fecha-corte";
import { inicioDeMes, mesDeFecha, ultimoMesCerradoColombia } from "@/lib/fecha-cargue";

const CLASE_CAMPO =
  "rounded-md border border-ink-200 bg-white px-2.5 py-2 text-[12.5px] text-ink-700 outline-none focus:border-blue-400";

export function CamposPeriodoMeses({
  desde,
  hasta,
  onDesde,
  onHasta,
  onBlur,
  conNombres = false,
  obligatorio = false,
  claseEtiqueta = "text-[11.5px] font-medium text-ink-600",
}: {
  /** Fechas completas del período («AAAA-MM-DD») o "". */
  desde: string;
  hasta: string;
  /** Recibe el día 1 del mes elegido, o "" si se borró. */
  onDesde: (fecha: string) => void;
  /** Recibe el último día del mes elegido, o "" si se borró. */
  onHasta: (fecha: string) => void;
  onBlur?: () => void;
  /** Envía `periodoInicio` y `periodoFin` (fechas completas) con el formulario que los contiene. */
  conNombres?: boolean;
  obligatorio?: boolean;
  claseEtiqueta?: string;
}) {
  const max = ultimoMesCerradoColombia();
  const marca = obligatorio ? <span className="text-warn-700"> *</span> : null;
  return (
    <>
      <label className="flex flex-col gap-1.5">
        <span className={claseEtiqueta}>Período desde (mes){marca}</span>
        <input
          type="month"
          required
          max={max}
          value={mesDeFecha(desde)}
          onChange={(e) => onDesde(inicioDeMes(e.target.value))}
          onBlur={onBlur}
          className={CLASE_CAMPO}
        />
        {conNombres && <input type="hidden" name="periodoInicio" value={desde} />}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={claseEtiqueta}>Período hasta (mes){marca}</span>
        <input
          type="month"
          required
          max={max}
          value={mesDeFecha(hasta)}
          onChange={(e) => onHasta(finDePeriodo(e.target.value) ?? "")}
          onBlur={onBlur}
          className={CLASE_CAMPO}
        />
        {conNombres && <input type="hidden" name="periodoFin" value={hasta} />}
      </label>
    </>
  );
}
