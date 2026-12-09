import { textoOcultasPorFiltro } from "@/lib/ui/seleccion-filas";

/**
 * Junto al conteo de una selección: cuántas marcadas esconde el filtro («3 no se ven con los
 * filtros»). Siguen marcadas y entran en la acción en bloque. Nada si no hay ocultas.
 */
export function SeleccionOculta({ ocultas, className = "font-medium text-blue-700" }: { ocultas: number; className?: string }) {
  const texto = textoOcultasPorFiltro(ocultas);
  if (!texto) return null;
  return (
    <span className={className} title="Siguen marcadas aunque el filtro las esconda y entran en la acción en bloque.">
      ({texto})
    </span>
  );
}
