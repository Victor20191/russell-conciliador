import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/config/reportes-ejecutivos" }));
import { DIAS_TABLERO_POR_DEFECTO, ultimosDias } from "@/lib/auditoria/reporte-ejecutivo/periodo-sugerido";
import { SelectorPeriodoTablero } from "./selector-periodo-tablero";

const HOY = "2026-12-03";
const pintar = (rango: { desde: string; hasta: string }) =>
  renderToStaticMarkup(createElement(SelectorPeriodoTablero, { periodo: { ...rango, elegido: false, hoy: HOY } }));
/** Los atajos en orden, con el que está marcado. */
const atajos = (html: string) =>
  [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]+)<\/button>/g)].map((m) => ({
    texto: m[2],
    activo: m[1] === "true",
  }));

describe("selector de período de «Reportes para gerencia»", () => {
  it("ofrece «Hoy» antes de «Últimos: 7, 15, 30 y 90 días»", () => {
    const html = pintar(ultimosDias(HOY, DIAS_TABLERO_POR_DEFECTO));
    expect(atajos(html).map((a) => a.texto)).toEqual(["Hoy", "7 días", "15 días", "30 días", "90 días"]);
    expect(html.indexOf(">Hoy<")).toBeLessThan(html.indexOf("Últimos:"));
  });

  it("el período por defecto son los últimos 7 días y queda marcado", () => {
    expect(ultimosDias(HOY, DIAS_TABLERO_POR_DEFECTO)).toEqual({ desde: "2026-11-27", hasta: "2026-12-03" });
    expect(atajos(pintar({ desde: "2026-11-27", hasta: HOY })).filter((a) => a.activo).map((a) => a.texto)).toEqual(["7 días"]);
  });

  it("con el día de hoy queda marcado «Hoy»; con otro rango, ninguno", () => {
    expect(atajos(pintar({ desde: HOY, hasta: HOY })).filter((a) => a.activo).map((a) => a.texto)).toEqual(["Hoy"]);
    expect(atajos(pintar({ desde: "2026-11-18", hasta: "2026-11-24" })).some((a) => a.activo)).toBe(false);
  });
});
