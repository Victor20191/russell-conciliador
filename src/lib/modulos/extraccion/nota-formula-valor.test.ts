import { describe, expect, it } from "vitest";
import { modulosSoportados } from "../descriptores";
import { notaFormulaValor } from "./nota-formula-valor";

describe("nota de la fórmula bajo el valor", () => {
  it("los módulos que se cargan tienen la suya y dice que el valor se calcula con una fórmula", () => {
    for (const codigo of modulosSoportados()) {
      expect(notaFormulaValor(codigo), codigo).toMatch(/^Nota: si .+calcúlalo con una fórmula que suma o resta columnas\. Por ejemplo/);
    }
    expect(notaFormulaValor("IMP")).toBeNull();
  });

  it("cada una advierte lo que no se debe sumar en ese módulo", () => {
    expect(notaFormulaValor("INV")).toContain("cantidad y valor unitario, déjalo sin mapear");
    expect(notaFormulaValor("AFI")).toContain("No incluyas aquí adiciones, mejoras, valorización, depreciación ni deterioro");
    for (const codigo of ["CAR", "CXP"]) expect(notaFormulaValor(codigo)).toContain("No sumes los rangos de edades");
    expect(notaFormulaValor("ing")).toContain("Subtotal − Descuentos");
    expect(notaFormulaValor("NOM")).toContain("mapea cada columna en su campo");
  });
});
