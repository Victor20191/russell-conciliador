// Leyenda de los colores de las alertas, plegada por defecto (`<details>`: no necesita estado).
import { RotuloNivel } from "@/components/alerta";
import { NIVELES_ALERTA, SIGNIFICADO_NIVEL } from "@/lib/alertas/nivel";

export function LeyendaAlertas({ className = "" }: { className?: string }) {
  return (
    <details className={`group w-fit max-w-full text-[12px] text-ink-600 ${className}`}>
      <summary className="cursor-pointer font-semibold text-navy-700 hover:underline">Qué significan los colores de las alertas</summary>
      <ul className="mt-2 flex flex-col gap-1.5 rounded-md border border-ink-200 bg-white px-3 py-2.5">
        {NIVELES_ALERTA.map((nivel) => (
          <li key={nivel} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RotuloNivel nivel={nivel} />
            <span>{SIGNIFICADO_NIVEL[nivel]}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
