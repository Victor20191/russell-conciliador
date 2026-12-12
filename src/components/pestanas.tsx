"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// Las pestañas de toda la plataforma tienen un solo aspecto: una barra con una raya gris de lado a
// lado y, encima, las pestañas en texto oscuro; la activa en azul de la marca con una raya gruesa
// debajo. Es el aspecto de las pestañas de los módulos de conciliación, que se reconoce como
// navegación y se encuentra a simple vista.

/** Las clases de una pestaña, para las barras que dibujan sus propios botones (con avisos dentro). */
export function clasePestana(activa: boolean): string {
  return `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-[3px] px-3.5 pb-2 pt-2.5 text-[14px] transition ${
    activa ? "border-navy-800 font-semibold text-navy-800" : "border-transparent font-medium text-ink-700 hover:border-navy-300 hover:text-navy-800"
  }`;
}

/** El número de una pestaña (conteo). */
export function claseConteoPestana(activa: boolean): string {
  return `rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums ${activa ? "bg-blue-50 text-navy-800" : "bg-ink-100 text-ink-600"}`;
}

/**
 * La barra: la raya de lado a lado, las pestañas encima y, a la derecha, lo que no es pestaña
 * (`acciones`: descargar, cargar…), levantado de la raya.
 */
export function BarraPestanas({
  etiqueta,
  children,
  acciones,
  className = "",
}: {
  /** Para lectores de pantalla: qué se elige con las pestañas. */
  etiqueta: string;
  children: ReactNode;
  acciones?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-end gap-x-3 gap-y-2 border-b border-ink-300 ${className}`}>
      <div role="tablist" aria-label={etiqueta} className="-mb-px flex min-w-0 flex-wrap items-end gap-x-1">
        {children}
      </div>
      {acciones && <div className="mb-2 ml-auto flex flex-wrap items-center gap-2">{acciones}</div>}
    </div>
  );
}

/**
 * Una pestaña: botón (cambia la vista en la misma pantalla) o enlace (`href`, cuando la pestaña
 * carga otros datos del servidor, como las de Mapeo cuentas DIAN). Va dentro de `BarraPestanas`.
 * `conteo` muestra un número a la derecha; `title`, una ayuda al pasar el mouse.
 */
export function Pestana({
  activa,
  label,
  onClick,
  href,
  conteo,
  title,
}: {
  activa: boolean;
  label: string;
  onClick?: () => void;
  href?: string;
  conteo?: number;
  title?: string;
}) {
  const clase = clasePestana(activa);
  const contenido = (
    <>
      {label}
      {conteo != null && <span className={claseConteoPestana(activa)}>{conteo}</span>}
    </>
  );
  if (href) {
    return (
      <Link href={href} role="tab" aria-selected={activa} className={clase} title={title} scroll={false}>
        {contenido}
      </Link>
    );
  }
  return (
    <button type="button" role="tab" aria-selected={activa} onClick={onClick} className={clase} title={title}>
      {contenido}
    </button>
  );
}
