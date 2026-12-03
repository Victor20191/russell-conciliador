// Alerta única de la plataforma: el color, el ícono y el rótulo dicen qué hacer con ella.
// Niveles y clases en `src/lib/alertas/nivel.ts`; la regla completa en `docs/alertas-niveles.md`.
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { CLASES_NIVEL, ICONO_NIVEL, ROTULO_NIVEL, type NivelAlerta } from "@/lib/alertas/nivel";

/** Píldora con el nivel, para filas de tabla, encabezados y avisos que arman su propia caja. */
export function RotuloNivel({ nivel, rotulo, className = "" }: { nivel: NivelAlerta; rotulo?: string; className?: string }) {
  return (
    <span
      className={`inline-flex w-fit max-w-full items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide ${CLASES_NIVEL[nivel].pildora} ${className}`}
    >
      <Icon name={ICONO_NIVEL[nivel]} size={11} stroke={2.2} className="shrink-0" />
      {rotulo ?? ROTULO_NIVEL[nivel]}
    </span>
  );
}

export function Alerta({
  nivel,
  titulo,
  rotulo,
  accion,
  role,
  className = "",
  children,
}: {
  nivel: NivelAlerta;
  titulo?: ReactNode;
  /** Qué pide o qué impide («Requiere marca», «Bloquea la carga»); sin él, el nombre del nivel. */
  rotulo?: string;
  /** Botón o enlace con el que se atiende. */
  accion?: ReactNode;
  role?: "alert" | "status" | "note";
  className?: string;
  children?: ReactNode;
}) {
  const c = CLASES_NIVEL[nivel];
  return (
    <div
      role={role ?? (nivel === "bloquea" ? "alert" : nivel === "informativa" ? "note" : "status")}
      data-nivel-alerta={nivel}
      className={`flex items-start gap-2.5 rounded-md border border-l-4 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-700 ${c.caja} ${c.franja} ${className}`}
    >
      <Icon name={ICONO_NIVEL[nivel]} size={16} stroke={2} className={`mt-0.5 shrink-0 ${c.acento}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <RotuloNivel nivel={nivel} rotulo={rotulo} />
          {titulo && <span className={`font-semibold ${c.acento}`}>{titulo}</span>}
        </div>
        {children && <div className="mt-1">{children}</div>}
      </div>
      {accion && <div className="shrink-0 self-center">{accion}</div>}
    </div>
  );
}
