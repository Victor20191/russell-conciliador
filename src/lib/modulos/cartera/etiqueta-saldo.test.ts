import { describe, expect, it } from "vitest";
import { MODULOS_IMPORT } from "../descriptores";
import { etiquetaSaldoMapeo } from "./etiqueta-saldo";

describe("etiquetaSaldoMapeo", () => {
  it("dice de qué fila es el saldo según el tipo de formato", () => {
    expect(etiquetaSaldoMapeo("documento")).toBe("Saldo de cada documento");
    expect(etiquetaSaldoMapeo("documento_edades")).toBe("Saldo de cada documento");
    expect(etiquetaSaldoMapeo("edades")).toBe("Saldo de cada cliente");
    expect(etiquetaSaldoMapeo(undefined)).toBe("Saldo de cada fila (documento o cliente)");
  });

  it("en las demás pantallas Cartera y CxP lo llaman «Saldo», sin «total»", () => {
    for (const codigo of ["CAR", "CXP"]) {
      const d = MODULOS_IMPORT[codigo];
      expect(d.columnas.find((c) => c.nombre === d.valor)?.etiqueta).toBe("Saldo");
    }
  });
});
