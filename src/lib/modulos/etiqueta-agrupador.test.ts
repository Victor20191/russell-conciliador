import { describe, expect, it } from "vitest";
import { MODULOS_IMPORT } from "./descriptores";
import { agrupadorDeDescriptor, etiquetaAgrupador, faltaAgrupador } from "./etiqueta-agrupador";

describe("etiquetaAgrupador", () => {
  it("nombra el agrupador de cada módulo con «u otro campo como agrupador»", () => {
    const etiquetas = Object.fromEntries(Object.values(MODULOS_IMPORT).map((d) => [
      d.codigo,
      etiquetaAgrupador(d.columnas.find((c) => c.nombre === d.clasificador)!.etiqueta),
    ]));
    expect(etiquetas).toEqual({
      INV: "Tipo de inventario u otro campo como agrupador",
      AFI: "Cuenta contable o grupo de activo u otro campo como agrupador",
      CAR: "Cuenta contable del archivo u otro campo como agrupador",
      CXP: "Cuenta contable del archivo u otro campo como agrupador",
      ING: "Concepto / línea u otro campo como agrupador",
      NOM: "Código del concepto u otro campo como agrupador",
    });
  });

  it("no lo repite si ya lo trae", () => {
    expect(etiquetaAgrupador("Tipo de inventario u otro campo como agrupador")).toBe("Tipo de inventario u otro campo como agrupador");
  });
});

describe("faltaAgrupador", () => {
  const CAR = agrupadorDeDescriptor(MODULOS_IMPORT.CAR);
  it("Cartera y CxP: sin columna y sin «Un único clasificador» no se puede armar el mapeo", () => {
    expect(faltaAgrupador(CAR, { columnas: { nit: 2 } })).toBe(
      "Falta «Cuenta contable del archivo u otro campo como agrupador»: escoge su columna o, si el archivo no lo trae, «Un único clasificador para todo el archivo».",
    );
    expect(faltaAgrupador(agrupadorDeDescriptor(MODULOS_IMPORT.CXP), { columnas: { cuenta: 0 } })).not.toBeNull();
  });

  it("con su columna o con «Un único clasificador para todo el archivo», sí", () => {
    expect(faltaAgrupador(CAR, { columnas: { cuenta: 5 } })).toBeNull();
    expect(faltaAgrupador(CAR, { columnas: {}, clasificadorModo: "global" })).toBeNull();
  });

  it("Nómina no lo exige (agrupa por el concepto) y los demás ya lo exigen como columna obligatoria", () => {
    expect(faltaAgrupador(agrupadorDeDescriptor(MODULOS_IMPORT.NOM), { columnas: {} })).toBeNull();
    for (const codigo of ["INV", "AFI", "ING"]) {
      expect(faltaAgrupador(agrupadorDeDescriptor(MODULOS_IMPORT[codigo]), { columnas: {} })).toBeNull();
    }
  });
});
