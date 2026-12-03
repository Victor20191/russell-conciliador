"use client";

// Cartera, CxP y Nómina: cuando el período ya tiene un cargue, la carga pregunta si el archivo se
// agrega a esa versión o crea una nueva que la reemplaza. Ingresos y Activos fijos lo preguntan según
// lo que trae el archivo. La regla vive en `destino-carga.ts`; al agregar, el servidor la vuelve a exigir.
import { fmtContable, fmtNum } from "@/lib/format";
import { ofertaAgregarAlVigente, type CargueDelPeriodo, type DestinoCarga } from "@/lib/modulos/destino-carga";

export function PreguntaDestinoCarga({
  vigente,
  destino,
  onDestino,
}: {
  vigente: CargueDelPeriodo & { filas: number; total: number };
  destino: DestinoCarga | null;
  onDestino: (valor: DestinoCarga) => void;
}) {
  const oferta = ofertaAgregarAlVigente(vigente);
  if (!oferta.ofrecer) {
    return oferta.aviso
      ? <p className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[11px] leading-snug text-info-700">{oferta.aviso}</p>
      : null;
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-700">
        {vigente.periodo} ya tiene la v{vigente.version} cargada ({fmtNum(vigente.filas)} {vigente.filas === 1 ? "fila" : "filas"} · total {fmtContable(vigente.total)}).
        ¿Este archivo se agrega a ese cargue o crea una versión nueva? <span className="text-err-600">*</span>
      </span>
      <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Agregar al cargue existente o crear una versión nueva?">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="destino-carga-modulo" checked={destino === "agregar"} onChange={() => onDestino("agregar")} />
          Agregarlo a la v{vigente.version} (se suma a lo cargado)
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="destino-carga-modulo" checked={destino === "nueva"} onChange={() => onDestino("nueva")} />
          Crear una versión nueva que reemplace a la v{vigente.version}
        </label>
      </div>
    </div>
  );
}
