import { describe, expect, it } from "vitest";
import { compararConBalance } from "./comparacion-balance";

const comparar = (lados: { etiqueta: string; archivo: number; contable: number; noModular?: number }[]) =>
  compararConBalance({ periodo: "2026-09", balance: "v1", tolerancia: 2_000, lados: lados.map((l) => ({ noModular: 0, ...l })) });

describe("compararConBalance", () => {
  it("coincide por debajo de la tolerancia de la cédula", () => {
    expect(comparar([{ etiqueta: "Cartera", archivo: 1_001_999, contable: 1_000_000 }])).toMatchObject({ coincide: true, lados: [{ diferencia: 1_999, coincide: true }] });
    expect(comparar([{ etiqueta: "Cartera", archivo: 1_002_000, contable: 1_000_000 }])).toMatchObject({ coincide: false });
  });
  it("las cuentas no modulares quedan por fuera, como en la cédula: los anticipos restan en el contable", () => {
    expect(comparar([{ etiqueta: "Cartera", archivo: 4_767_000, contable: 3_885_000, noModular: -882_000 }]))
      .toMatchObject({ coincide: true, lados: [{ balance: 4_767_000, noModular: -882_000, diferencia: 0 }] });
  });
  it("Activos fijos: basta un lado distinto para no coincidir", () => {
    const r = comparar([{ etiqueta: "Costo", archivo: 500, contable: 500 }, { etiqueta: "Depreciación acumulada", archivo: 10_000, contable: 90_000 }]);
    expect(r).toMatchObject({ coincide: false, lados: [{ coincide: true }, { coincide: false, diferencia: -80_000 }] });
  });
});
