// Franja «mapa del proceso»: los pasos en orden, con los cumplidos marcados y el paso en el
// que está el usuario resaltado, más una línea que dice qué falta para avanzar. Debajo puede ir
// un paso OPCIONAL en paralelo (Nómina: el catálogo de conceptos) con su aviso. Sin estado:
// sirve igual en componentes de servidor y de cliente. La lógica vive en `lib/mapa-proceso`.
import Link from "next/link";
import { Icon } from "@/components/icons";
import { pasoActual, type PasoMapa, type PasoParalelo } from "@/lib/mapa-proceso/mapa";

const ROTULO_ESTADO = { hecho: "cumplido", actual: "estás aquí", pendiente: "pendiente" } as const;

export function MapaProceso({
  pasos,
  paralelo = null,
  className = "",
}: {
  pasos: readonly PasoMapa[];
  /** Paso opcional que corre en paralelo: no cuenta para el «estás aquí». */
  paralelo?: PasoParalelo | null;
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
              className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 ${p.estado === "actual" ? "bg-blue-50" : ""}`}
              title={p.estado === "hecho" ? undefined : p.detalle ?? undefined}
            >
              <span
                aria-hidden
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold ${
                  p.estado === "hecho"
                    ? "bg-ok-500 text-white"
                    : p.estado === "actual"
                      ? "bg-navy-700 text-white"
                      : "border border-ink-200 bg-white text-ink-500"
                }`}
              >
                {p.estado === "hecho" ? <Icon name="check" size={11} stroke={2.5} /> : i + 1}
              </span>
              <span
                className={`text-[11.5px] leading-none ${
                  p.estado === "actual" ? "font-semibold text-navy-700" : p.estado === "hecho" ? "text-ink-700" : "text-ink-500"
                }`}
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
      {paralelo && <AvisoPasoParalelo paso={paralelo} />}
    </nav>
  );
}

/**
 * El paso en paralelo, como aviso de color propio (verde si está cumplido, azul si no): se lee
 * aparte de los avisos naranja de la carga y del paso resaltado de la franja.
 */
function AvisoPasoParalelo({ paso }: { paso: PasoParalelo }) {
  return (
    <div
      role="status"
      className={`mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-l-4 px-3 py-2.5 ${
        paso.hecho ? "border-ok-200 border-l-ok-500 bg-ok-50" : "border-blue-200 border-l-blue-500 bg-blue-50"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <span
          aria-hidden
          className={`mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
            paso.hecho ? "bg-ok-500 text-white" : "bg-blue-500 text-white"
          }`}
        >
          <Icon name={paso.hecho ? "check" : "info"} size={13} stroke={2.5} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-navy-600">
            En paralelo · {paso.titulo}
            <span className="sr-only"> ({paso.hecho ? "cumplido" : "pendiente"})</span>
          </span>
          <span className="text-[13.5px] font-bold leading-snug text-navy-700">{paso.titular}</span>
          <span className="text-[12px] leading-snug text-ink-700">{paso.detalle}</span>
        </div>
      </div>
      <Link
        href={paso.enlace.href}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-navy-600"
      >
        <Icon name="doc" size={13} /> {paso.enlace.texto}
      </Link>
    </div>
  );
}
