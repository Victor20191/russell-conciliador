"use client";

import { EstadoProcesando } from "@/components/estado-procesando";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { ActionForm } from "@/components/action-form";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { seccionDeRuta } from "@/lib/nav";
import BotonAyuda from "@/components/ayuda/boton-ayuda";

export type NotificationDTO = {
  id: number;
  kind: string;
  who: string;
  text: string;
  target: string;
  time: string;
  unread: boolean;
};

const CRUMB_LABELS: Record<string, string> = {
  dashboard: "Inicio",
  balance: "Balance de comprobación",
  mapeo: "Plan Estándar Russell",
  conciliacion: "Conciliación",
  nueva: "Nueva",
  "en-proceso": "En proceso",
  resultados: "Resultados",
  impuestos: "Impuestos · DIAN",
  retencion: "Retención en la fuente",
  iva: "IVA",
  rst: "RST - Anticipos bimestrales",
  "mapeos-dian": "Mapeo cuentas DIAN",
  "calendario-tributario": "Calendario tributario",
  "municipios-ica": "Municipios ICA",
  "homologacion-ica": "Homologación de campos ICA",
  autoreteica: "AutoReteICA",
  auditoria: "Auditoría",
  config: "Configuración",
  modulos: "Módulos y campos",
  "publicacion-modulos": "Publicación de módulos",
  clientes: "Clientes",
  maestros: "Maestros",
  parametros: "Parámetros de alertas",
  "conceptos-nomina": "Conceptos de nómina",
  prevalidador: "Filtros de cuentas",
  "mapeo-cliente": "Mapeo cuentas cliente",
  usuarios: "Usuarios",
  estructura: "Estructura",
  permisos: "Permisos por rol",
  "perfiles-carga": "Perfiles de carga",
  "formatos-propios": "Formatos propios",
  conexiones: "Conexiones e integraciones",
  prompts: "Prompts de IA",
  novedades: "Novedades",
  "reportes-ejecutivos": "Reportes para gerencia",
  reportes: "Mesa de ayuda",
  soporte: "Gestión de reportes",
};

// Rutas cuyo segmento se repite con otro nombre (`/modulos/inv` son los módulos de conciliación,
// `/config/modulos` es «Módulos y campos»).
const CRUMB_POR_RUTA: Record<string, string> = {
  "/modulos": "Módulos de conciliación",
};

// Sub-rutas por módulo de conciliación (`/config/prevalidador/cxp`, `/config/perfiles-carga/inv`,
// `/modulos/car`): el segmento es el código del módulo en minúsculas.
const CRUMB_MODULOS: Record<string, string> = {
  ing: "Ingresos",
  car: "Cartera",
  inv: "Inventarios",
  afi: "Activos fijos",
  cxp: "Cuentas por pagar",
  nom: "Nómina",
};

// Agrupadores de navegación que no tienen una página propia.
const CRUMB_GROUPS = new Set(["/config", "/conciliacion", "/modulos"]);

// AutoReteICA vive bajo `/impuestos`, pero en el menú es «Impuestos · Municipios» (no «Impuestos ·
// DIAN»): la primera miga es ese grupo, sin enlace (`/impuestos` lleva a Retención), el id es el cargue
// y `/declaraciones/<id>` es «Revisar» (`/declaraciones` sola no es una página: va sin enlace).
const RUTA_AUTORETEICA = "/impuestos/autoreteica";
function migaAutoreteica(pathname: string, href: string, index: number): { label: string; grupo: boolean } | null {
  if (pathname !== RUTA_AUTORETEICA && !pathname.startsWith(`${RUTA_AUTORETEICA}/`)) return null;
  if (href === "/impuestos") return { label: "Impuestos · Municipios", grupo: true };
  const seg = href.split("/").pop() ?? "";
  if (index === 2 && /^[1-9]\d*$/.test(seg)) return { label: "Cargue", grupo: false };
  if (index === 3 && seg === "declaraciones") return { label: "Declaraciones", grupo: true };
  if (index === 4 && /^[1-9]\d*$/.test(seg)) return { label: "Revisar", grupo: false };
  return null;
}

export default function Topbar({
  notifications,
  onOpenMobileNav,
}: {
  notifications: NotificationDTO[];
  onOpenMobileNav?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [bellOpen, setBellOpen] = useState(false);
  const unread = notifications.filter((n) => n.unread).length;
  const hasNotifications = notifications.length > 0;

  const crumbs = pathname
    .split("/")
    .filter(Boolean)
    .map((seg, index, segments) => {
      const href = `/${segments.slice(0, index + 1).join("/")}`;
      const ica = migaAutoreteica(pathname, href, index);
      if (ica) return { href, ...ica };
      const label = CRUMB_POR_RUTA[href]
        ?? CRUMB_LABELS[seg]
        ?? (index > 0 ? CRUMB_MODULOS[seg] : undefined)
        ?? (/^[1-9]\d*$/.test(seg) ? "Detalle" : seg.charAt(0).toUpperCase() + seg.slice(1));
      return { href, label, grupo: CRUMB_GROUPS.has(href) };
    });
  if (crumbs.length === 0) crumbs.push({ href: "/", label: "Inicio", grupo: false });
  // La primera miga es la sección del menú (Catálogos contables, Parametrización…), no
  // «Configuración»: reemplaza el prefijo `/config` o, en las rutas sin él (Estructura, Novedades,
  // Mesa de ayuda), se antepone.
  const seccion = seccionDeRuta(pathname);
  if (seccion) {
    if (crumbs[0]?.href === "/config") crumbs[0] = { href: "/config", label: seccion, grupo: true };
    else crumbs.unshift({ href: "#seccion", label: seccion, grupo: true });
  }

  return (
    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-ink-150 bg-white px-4 py-2.5 sm:px-5">
      {/* Botón de menú: abre el drawer de navegación en pantallas angostas */}
      <button
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Abrir menú"
        className="-ml-1 shrink-0 rounded-md border border-ink-200 bg-white p-1.5 text-ink-600 transition hover:bg-ink-50 lg:hidden"
      >
        <Icon name="menu" size={18} />
      </button>
      {/* Breadcrumbs */}
      <nav aria-label="Ruta de navegación" className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-500">
        {crumbs.map((c, i) => (
          <span key={c.href} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <Icon name="chev-r" size={11} className="text-ink-400" />}
            {i === crumbs.length - 1 ? (
              <b aria-current="page" className="truncate text-ink-800">{c.label}</b>
            ) : c.grupo ? (
              <span className="truncate">{c.label}</span>
            ) : (
              <Link href={c.href} className="truncate rounded-sm font-medium text-blue-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">{c.label}</Link>
            )}
          </span>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2.5">
        <BotonAyuda />
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              if (hasNotifications) setBellOpen((o) => !o);
            }}
            disabled={!hasNotifications}
            aria-label={hasNotifications ? "Notificaciones" : "Sin procesos activos"}
            title={hasNotifications ? "Notificaciones" : "Sin procesos activos"}
            className={`relative rounded-md border border-ink-200 bg-white p-2 text-ink-600 transition ${
              hasNotifications ? "hover:bg-ink-50" : "cursor-default opacity-40"
            }`}
          >
            <Icon name="bell" size={16} />
            {unread > 0 && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-err-500" />
            )}
          </button>

          {bellOpen && hasNotifications && (
            <div className="absolute right-0 mt-2 w-[calc(100vw-2rem)] max-w-xs overflow-hidden rounded-lg border border-ink-150 bg-white shadow-lg sm:w-80 sm:max-w-none">
              <div className="flex items-center gap-2 border-b border-ink-100 px-4 py-2.5">
                <b className="text-[13px] text-ink-800">Notificaciones</b>
                <span className="rounded-full bg-ai-100 px-1.5 py-0.5 text-[10px] font-semibold text-ai-700">
                  {unread} sin leer
                </span>
                {unread > 0 && (
                  <ActionForm
                    action={markAllNotificationsRead}
                    successMessage="Notificaciones marcadas como leídas."
                    errorMessage="No se pudieron marcar las notificaciones."
                    className="ml-auto"
                    showInlineError={false}
                    onSuccess={() => {
                      setBellOpen(false);
                      router.refresh();
                    }}
                  >
                    {(pending) => (
                      <button
                        type="submit"
                        disabled={pending}
                        className="text-[11px] font-medium text-blue-600 hover:underline disabled:opacity-60"
                      >
                        {pending ? <EstadoProcesando>Marcando</EstadoProcesando> : "Marcar todo leído"}
                      </button>
                    )}
                  </ActionForm>
                )}
              </div>
              <div className="max-h-96 overflow-y-auto">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`flex gap-2.5 border-b border-ink-100 px-4 py-2.5 last:border-0 ${
                      n.unread ? "bg-blue-50" : ""
                    }`}
                  >
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                        n.kind === "assign"
                          ? "bg-blue-100 text-navy-700"
                          : n.kind === "comment"
                            ? "bg-ai-100 text-ai-700"
                            : "bg-ink-100 text-ink-700"
                      }`}
                    >
                      <Icon
                        name={
                          n.kind === "assign"
                            ? "users"
                            : n.kind === "comment"
                              ? "msg"
                              : "settings"
                        }
                        size={12}
                      />
                    </div>
                    <div className="text-[12px] leading-snug text-ink-700">
                      <b>{n.who}</b> {n.text} <b>{n.target}</b>
                      <div className="mt-0.5 text-[11px] text-ink-400">{n.time}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
