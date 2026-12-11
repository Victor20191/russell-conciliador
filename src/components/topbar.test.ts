import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Topbar from "./topbar";

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/app/actions/notifications", () => ({ markAllNotificationsRead: vi.fn() }));
vi.mock("@/components/action-form", () => ({ ActionForm: () => null }));
vi.stubGlobal("React", React);

function breadcrumbs(pathname: string) {
  navigation.pathname = pathname;
  const html = renderToStaticMarkup(React.createElement(Topbar, { notifications: [] }));
  return html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)![0];
}

describe("navegación superior", () => {
  it.each([
    ["/balance/borradores/297eaba6-5fad-4425-8ecc-7d66448cd16b", ["/balance", "/balance/borradores"]],
    ["/balance/245/terceros", ["/balance", "/balance/245"]],
    ["/modulos/1105/borradores/lote", ["/modulos/1105", "/modulos/1105/borradores"]],
    ["/conciliacion/resultados/12", ["/conciliacion/resultados"]],
    ["/config/soporte/12", ["/config/soporte"]],
    ["/config/perfiles-carga/balance", ["/config/perfiles-carga"]],
  ])("enlaza cada página anterior de %s", (pathname, expected) => {
    const html = breadcrumbs(pathname);
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(links).toEqual(expected);
    expect(html).toContain('aria-current="page"');
    expect(links).not.toContain(pathname);
  });

  it.each(["/", "/dashboard", "/balance", "/config/clientes"])("no inventa destinos en %s", (pathname) => {
    const html = breadcrumbs(pathname);
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-current="page"');
  });

  it("AutoReteICA va bajo «Impuestos · Municipios», sin enlazar a Impuestos · DIAN", () => {
    const listado = breadcrumbs("/impuestos/autoreteica");
    expect(listado).toContain("Impuestos · Municipios");
    expect(listado).toContain("AutoReteICA");
    expect(listado).not.toContain("Impuestos · DIAN");
    expect(listado).not.toContain("href=");

    const cargue = breadcrumbs("/impuestos/autoreteica/12");
    const links = [...cargue.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(links).toEqual(["/impuestos/autoreteica"]);
    expect(cargue).toContain("Cargue");
    expect(cargue).not.toContain("Detalle");
  });

  it("«Revisar» una declaración de AutoReteICA enlaza al cargue, no a una página de declaraciones", () => {
    const html = breadcrumbs("/impuestos/autoreteica/12/declaraciones/34");
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(links).toEqual(["/impuestos/autoreteica", "/impuestos/autoreteica/12"]);
    expect(html).toContain("Cargue");
    expect(html).toContain("Revisar");
    expect(html).not.toContain("Detalle");
    expect(html).not.toContain("Impuestos · DIAN");
  });

  it("«Homologación de campos ICA» tiene su nombre en las migas", () => {
    const html = breadcrumbs("/config/homologacion-ica");
    expect(html).toContain("Homologación de campos ICA");
    expect(html).not.toContain("href=");
  });

  it("Retención sigue bajo «Impuestos · DIAN»", () => {
    expect(breadcrumbs("/impuestos/retencion/3")).toContain("Impuestos · DIAN");
  });

  it("muestra el botón de ayuda en todas las pantallas, cerrado", () => {
    navigation.pathname = "/config/clientes";
    const html = renderToStaticMarkup(React.createElement(Topbar, { notifications: [] }));
    const boton = html.match(/<button[^>]*id="boton-ayuda"[^>]*>/)?.[0] ?? "";
    expect(boton).toContain('aria-label="Ayuda de esta pantalla"');
    expect(boton).toContain('aria-expanded="false"');
    expect(boton).not.toContain("aria-controls");
  });
});
