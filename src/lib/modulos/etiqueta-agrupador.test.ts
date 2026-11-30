import { describe, expect, it } from "vitest";
import { MODULOS_IMPORT } from "./descriptores";
import { etiquetaAgrupador } from "./etiqueta-agrupador";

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
