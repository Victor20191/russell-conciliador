// Qué trae y qué lee una versión de patrón, en palabras: la misma descripción en la carga y en el
// listado de patrones.
import { Chip } from "@/components/ui";
import { capitalizarLectura } from "@/lib/modulos/lectura-usada";
import type { ContenidoVersionVm } from "@/lib/modulos/patrones/contenido-version";

/** ¿La versión tiene algo que decir? (la carga no muestra un recuadro vacío). */
export function hayDescripcion(contenido: ContenidoVersionVm | null, resumen: readonly string[]): boolean {
  return contenido?.texto != null || resumen.length > 0;
}

export function DescripcionVersion({
  contenido,
  resumen,
  sinDeclarar,
}: {
  /** null en los módulos que no preguntan qué trae el archivo. */
  contenido: ContenidoVersionVm | null;
  resumen: readonly string[];
  /** Listado: lo que se dice cuando la versión no lo declara (la carga calla). */
  sinDeclarar?: string;
}) {
  const declarado = contenido?.declarado != null;
  const chip = !contenido
    ? null
    : declarado
      ? contenido.texto
      : [sinDeclarar, contenido.texto].filter(Boolean).join(" · ") || null;
  if (!chip && resumen.length === 0) return null;
  const [primera, ...resto] = resumen;
  return (
    <span className="flex flex-col items-start gap-1">
      {chip && <Chip label={capitalizarLectura(chip)} tone={declarado ? "blue" : "ink"} />}
      {primera && (
        <span className="block break-words text-[11.5px] leading-snug text-ink-700">
          <span className="font-semibold text-ink-800">{primera}</span>
          {resto.length > 0 && ` · ${resto.join(" · ")}`}
        </span>
      )}
    </span>
  );
}
