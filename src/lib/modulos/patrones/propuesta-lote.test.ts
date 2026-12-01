import { describe, expect, it } from "vitest";
import { leerPropuestaPatronDeLote } from "./propuesta-lote";

const specIng = { hoja: "Ventas", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, valor: 2 } };

describe("propuesta de patrón de los cargues de antes (histórica)", () => {
  it("lee la propuesta del spec del lote y descarta lo que no la trae o viene mal", () => {
    const propuesta = { version: 1, erpId: 4, encabezado: ["Concepto", "Valor"], spec: specIng };
    expect(leerPropuestaPatronDeLote({ ...specIng, propuestaPatron: propuesta })).toMatchObject({ erpId: 4, encabezado: ["Concepto", "Valor"] });
    expect(leerPropuestaPatronDeLote(specIng)).toBeNull();
    expect(leerPropuestaPatronDeLote({ propuestaPatron: { ...propuesta, erpId: "4" } })).toBeNull();
    expect(leerPropuestaPatronDeLote(null)).toBeNull();
  });
});
