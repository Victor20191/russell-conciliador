import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import type { SpecModulo } from "./esquema";
import { conTotalesRecomendados, tieneTotalesRecomendados } from "./respuesta-totales";
import { recomendarTotales } from "./totales-recomendados";

const CAR = descriptorModulo("CAR")!;
const spec: SpecModulo = {
  hoja: "Hoja1",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { nit: 1, nombre: 2, documento: 3, total: 4 },
};
const hoja = (...filas: CeldaCruda[][]): GridHoja => ({ nombre: "Hoja1", filas: [["NIT", "Nombre", "Documento", "Saldo"], ...filas] });

describe("recomendarTotales", () => {
  it("sin filas de total recomienda detectarlas solas: otro archivo del formato puede traerlas", () => {
    const r = recomendarTotales(CAR, hoja(["800000001", "ALFA S.A.S.", "F-1", 100], ["800000002", "TOTAL ELÉCTRICOS S.A.S.", "F-2", 200]), spec);
    expect(r.modo).toBe("auto");
    expect(r.motivo).toContain("no vimos filas");
  });

  it("si el total se reconoce solo, no hay nada que indicar", () => {
    const r = recomendarTotales(CAR, hoja(["800000001", "ALFA S.A.S.", "F-1", 100], ["800000002", "BETA LTDA", "F-2", 200], ["Total", null, null, 300]), spec);
    expect(r.modo).toBe("auto");
    expect(r.motivo).toContain("se reconoce sola");
  });
});

describe("conTotalesRecomendados", () => {
  it("pone la columna y el texto, y los quita al volver a «Detectarlas solas»", () => {
    const r = { modo: "manual" as const, columna: 3, texto: "Total Cliente" };
    const manual = conTotalesRecomendados(spec, r);
    expect(manual).toMatchObject({ subtotales: "manual", subtotalesColumna: 3, subtotalesTexto: "Total Cliente" });
    expect(tieneTotalesRecomendados(manual, r)).toBe(true);
    expect(tieneTotalesRecomendados(spec, r)).toBe(false);
    const solas = conTotalesRecomendados(manual, { modo: "auto" });
    expect(solas.subtotalesColumna).toBeUndefined();
    expect(tieneTotalesRecomendados(solas, { modo: "auto" })).toBe(true);
  });
});
