// Franja «mapa del proceso»: los pasos en orden, con los cumplidos marcados y el paso en el
// que está el usuario resaltado, más una línea que dice qué falta para avanzar. Un paso que
// no detiene a los demás (Nómina: el catálogo de conceptos) queda en magenta o en ámbar. Sin estado:
// sirve igual en componentes de servidor y de cliente. La lógica vive en `lib/mapa-proceso`.
import { Icon } from "@/components/icons";
import { pasoActual, type EstadoPaso, type PasoMapa } from "@/lib/mapa-proceso/mapa";

const ROTULO_ESTADO = { hecho: "cumplido", actual: "estás aquí", pendiente: "pendiente", falta: "falta", espera: "por aprobar" } as const;

const CIRCULO: Record<EstadoPaso, string> = {
  hecho: "bg-ok-500 text-white",
  actual: "bg-navy-700 text-white",
  pendiente: "border border-ink-200 bg-white text-ink-500",
  falta: "bg-err-700 text-white",
  espera: "bg-warn-500 text-warn-700",
};

const TEXTO: Record<EstadoPaso, string> = {
  hecho: "text-ink-700",
  actual: "font-semibold text-navy-700",
  pendiente: "text-ink-500",
  falta: "font-semibold text-err-700",
  espera: "font-semibold text-warn-700",
};

const FONDO: Partial<Record<EstadoPaso, string>> = { actual: "bg-blue-50", falta: "bg-err-100", espera: "bg-warn-100" };

export function MapaProceso({
  pasos,
  className = "",
}: {
  pasos: readonly PasoMapa[];
  className?: string;
}) {
  const actual = pasoActual(pasos);
  return (
    <nav aria-label="Mapa del proceso" className={`rounded-lg border border-ink-200 bg-white px-3 py-2 ${className}`}>
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        {pasos.map((p, i) => (
          <li key={p.clave} className="flex items-center gap-1" aria-current={p.estado === "actual" ? "step" : undefined}>
            {i > 0 && <Icon name="chev-r" size={12} className="text-ink-300" />}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 ${FONDO[p.estado] ?? ""}`}
              title={p.estado === "hecho" ? undefined : p.detalle ?? undefined}
            >
              <span
                aria-hidden
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ${CIRCULO[p.estado]}`}
              >
                {p.estado === "hecho" ? <Icon name="check" size={11} stroke={2.5} /> : i + 1}
              </span>
              <span
                className={`text-[11.5px] leading-none ${TEXTO[p.estado]}`}
              >
                {p.titulo}
              </span>
              <span className="sr-only"> ({ROTULO_ESTADO[p.estado]})</span>
            </span>
          </li>
        ))}
      </ol>
      {actual?.detalle && (
        <p className="mt-1.5 border-t border-ink-100 pt-1.5 text-[11.5px] leading-snug text-ink-600">
          <b className="text-navy-700">Para avanzar a «{actual.titulo}»:</b> {actual.detalle}
        </p>
      )}
    </nav>
  );
}
