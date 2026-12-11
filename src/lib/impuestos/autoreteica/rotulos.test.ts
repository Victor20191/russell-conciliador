import { describe, expect, it } from "vitest";
import { llaveRotuloIca, llavesRotulosIca, normalizarRotuloIca } from "./rotulos";

describe("normalizarRotuloIca", () => {
  it.each([
    ["22. TOTAL A PAGAR", "TOTAL A PAGAR"],
    ["19.3 Autorretención", "AUTORRETENCION"],
    ["C4 Autorretención", "AUTORRETENCION"],
    ["Renglón 16: Base gravable", "BASE GRAVABLE"],
    ["TOTAL AUTORRETENCIONES (17+19+20)", "TOTAL AUTORRETENCIONES"],
    ["Total a pagar [renglón 25 - 21]", "TOTAL A PAGAR"],
    ["Sanción", "SANCION"],
    ["  MÁS   SANCIONES ", "MAS SANCIONES"],
  ])("«%s» → «%s»", (rotulo, esperado) => {
    expect(normalizarRotuloIca(rotulo)).toBe(esperado);
  });

  it("conserva un paréntesis que no es fórmula", () => {
    expect(normalizarRotuloIca("Intereses (reducidos según acuerdo)")).toBe("INTERESES REDUCIDOS SEGUN ACUERDO");
  });
});

describe("llave del rótulo con su aparición", () => {
  it("rótulo normalizado, columna y número de aparición", () => {
    expect(llaveRotuloIca({ rotulo: "22. Total a pagar", columna: null }, 1)).toBe("TOTAL A PAGAR||1");
    expect(llaveRotuloIca({ rotulo: "Autorretención", columna: "Valor" }, 2)).toBe("AUTORRETENCION|VALOR|2");
  });

  it("sin rótulo usa el código del renglón", () => {
    expect(llaveRotuloIca({ rotulo: "", renglon: "C4" }, 1)).toBe("RENGLON C4||1");
    expect(llaveRotuloIca({ rotulo: null, renglon: null }, 1)).toBe("SIN ROTULO||1");
  });

  it("distingue el mismo rótulo repetido (Girardot «SANCIÓN» en el 11 y el 14)", () => {
    expect(
      llavesRotulosIca([
        { rotulo: "SANCIÓN", renglon: "11" },
        { rotulo: "INTERESES", renglon: "15" },
        { rotulo: "SANCIÓN", renglon: "14" },
      ]),
    ).toEqual(["SANCION||1", "INTERESES||1", "SANCION||2"]);
  });

  it("la misma columna cuenta aparte: el renglón 18 de Apartadó en base y en valor", () => {
    expect(
      llavesRotulosIca([
        { rotulo: "AUTORRETENCIÓN", columna: "BASE", renglon: "18" },
        { rotulo: "AUTORRETENCIÓN", columna: "VALOR", renglon: "18" },
      ]),
    ).toEqual(["AUTORRETENCION|BASE|1", "AUTORRETENCION|VALOR|1"]);
  });

  it("resiste el cambio de numeración entre bimestres (Valledupar BIM 1 frente a BIM 4)", () => {
    const bim1 = llavesRotulosIca([
      { rotulo: "20. AUTORRETENCIÓN", renglon: "20" },
      { rotulo: "33. TOTAL A PAGAR", renglon: "33" },
    ]);
    const bim4 = llavesRotulosIca([
      { rotulo: "23. Autorretención", renglon: "23" },
      { rotulo: "35. Total a pagar", renglon: "35" },
    ]);
    expect(bim4).toEqual(bim1);
  });
});
