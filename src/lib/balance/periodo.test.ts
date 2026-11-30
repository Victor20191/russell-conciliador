import { describe, expect, it } from "vitest";
import { etiquetaPeriodo, fechaLargaPeriodo } from "./periodo";

describe("fechaLargaPeriodo", () => {
  it("escribe día, mes y año sin cero a la izquierda", () => {
    expect(fechaLargaPeriodo("2026-09-01")).toBe("1 Septiembre 2026");
    expect(fechaLargaPeriodo("2026-09-30")).toBe("30 Septiembre 2026");
    expect(fechaLargaPeriodo("2026-01-01")).toBe("1 Enero 2026");
  });
  it("devuelve el texto tal cual si no es una fecha", () => {
    expect(fechaLargaPeriodo("sin fecha")).toBe("sin fecha");
  });
});

describe("etiquetaPeriodo", () => {
  it("un mes o un rango de meses", () => {
    expect(etiquetaPeriodo("2026-09-01", "2026-09-30")).toBe("Septiembre 2026");
    expect(etiquetaPeriodo("2026-01-01", "2026-09-30")).toBe("Enero 2026 – Septiembre 2026");
  });
});
