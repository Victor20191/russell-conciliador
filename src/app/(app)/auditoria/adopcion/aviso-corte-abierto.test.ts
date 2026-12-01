import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { corteAbiertoDelReporte } from "@/lib/auditoria/reporte-ejecutivo/comparativo";
import { AvisoCorteAbierto } from "./aviso-corte-abierto";

describe("aviso del corte antes de ver el reporte", () => {
  it("dice hasta dónde llegan las cifras y que el período anterior se mide hasta la misma hora", () => {
    // El caso del usuario: 25-nov al 1-dic, generado el 1-dic a las 10:28 a. m. (Colombia).
    const aviso = corteAbiertoDelReporte({ desde: "2026-11-25", hasta: "2026-12-01", generadoEn: "2026-12-01T15:28:00.000Z" });
    expect(aviso).not.toBeNull();
    const html = renderToStaticMarkup(createElement(AvisoCorteAbierto, { aviso: aviso! }));
    expect(html).toContain("Ten en cuenta:");
    expect(html).toContain("el período del reporte todavía no había terminado cuando se generó");
    expect(html).toContain("01/Dic/2026 10:28 a. m.");
    expect(html).toContain("18/Nov/2026 al 24/Nov/2026");
    expect(html).toContain("24/Nov/2026 10:28 a. m.");
    expect(html).toContain("que cuenta sus días completos");
  });
});
