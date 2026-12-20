import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { columnasConNit } from "./columna-nit";
import { ContenidoHoja } from "./contenido-columnas";

const hoja = (filas: (string | number | null)[][]): ContenidoHoja => new ContenidoHoja({ nombre: "Cartera", filas } as GridHoja, 1);

describe("columnasConNit", () => {
  it("prefiere el NIT al código interno del cliente", () => {
    const c = hoja([
      ["Cuenta", "Clave referencia 1", "Nombre", "Importe"],
      [1000000002, "900111222", "ALFA SAS", 1500],
      [1000000003, "800333444", "BETA SAS", 2500],
      [1000000004, "900555666-1", "GAMA SAS", 3500],
      [1000000005, "43111222", "ANA PEREZ", 4500],
    ]);
    expect(columnasConNit(c, new Set())).toEqual([2]);
  });

  it("lo encuentra cuando solo va en la fila del cliente", () => {
    const c = hoja([
      ["TR", "Documento", "Saldo"],
      [900111222, null, 100], [23, 45, 100],
      [800333444, null, 200], [23, 46, 200],
      ["900.555.666", null, 300], [23, 47, 300],
    ]);
    expect(columnasConNit(c, new Set())).toEqual([1]);
  });

  it("no propone la de otro campo ni una de importes", () => {
    const c = hoja([
      ["Vendedor", "Saldo"],
      [900111222, 150000.5], [800333444, 2500000], [900555666, 123456789], [900777888, 12500000], [900999000, 77000000],
    ]);
    expect(columnasConNit(c, new Set([1]))).toEqual([]);
  });
});
