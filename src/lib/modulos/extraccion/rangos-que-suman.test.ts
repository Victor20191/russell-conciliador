import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { ContenidoHoja } from "./contenido-columnas";
import { rangosQueSuman } from "./rangos-que-suman";

const hoja = (encabezado: string[], filas: (string | number | null)[][]): ContenidoHoja =>
  new ContenidoHoja({ nombre: "Cartera", filas: [encabezado, ...filas] } as GridHoja, 1);

const NOMBRES = ["ALFA SAS", "BETA SAS", "GAMA SAS", "DELTA SAS", "OMEGA SAS", "SIGMA SAS"];

describe("rangosQueSuman", () => {
  const conAbierto = hoja(
    ["NIT", "Cliente", "Saldo", "Corriente", "1 a 30", "361 >"],
    NOMBRES.map((n, i) => [900100200 + i, n, 1000 * (i + 1), i % 3 === 0 ? 1000 * (i + 1) : 0, i % 3 === 1 ? 1000 * (i + 1) : 0, i % 3 === 2 ? 1000 * (i + 1) : 0]),
  );
  const reconocidos = [{ columna: 4, etiqueta: "Corriente", clase: "corriente" as const }, { columna: 5, etiqueta: "1 a 30", clase: "vencido" as const }];

  it("agrega el rango seguido que completa el saldo", () => {
    expect(rangosQueSuman(conAbierto, 3, reconocidos, new Set([1, 2, 3]))).toEqual([...reconocidos, { columna: 6, etiqueta: "361 >", clase: "vencido" }]);
  });

  it("no toca los que ya suman el saldo", () => {
    expect(rangosQueSuman(conAbierto, 3, [...reconocidos, { columna: 6, etiqueta: "361 >", clase: "vencido" }], new Set([1, 2, 3]))).toBeNull();
  });

  it("deja sin sumar el que queda fuera del tramo", () => {
    const c = hoja(
      ["NIT", "Cliente", "CORRIENTE", "A 30 DIAS", "A MAS DE 90", "TOTAL", "MAYOR A 360"],
      NOMBRES.map((n, i) => [900100200 + i, n, i * 10, 200, i, 200 + i * 11, i]),
    );
    expect(rangosQueSuman(c, 6, [{ columna: 3, etiqueta: "CORRIENTE", clase: "corriente" }, { columna: 7, etiqueta: "MAYOR A 360", clase: "vencido" }], new Set([1, 2, 6]))).toEqual([
      { columna: 3, etiqueta: "CORRIENTE", clase: "corriente" },
      { columna: 4, etiqueta: "A 30 DIAS", clase: "vencido" },
      { columna: 5, etiqueta: "A MAS DE 90", clase: "vencido" },
      { columna: 7, etiqueta: "MAYOR A 360", clase: "excluir" },
    ]);
  });

  it("reconoce «Cartera Por Vencer» y no mete el subtotal de lo vencido", () => {
    const c = hoja(
      ["NIT", "Cliente", "Cartera Por Vencer", "Cartera 1 a 30", "Cartera Mayor a 120", "Cartera Vencida", "Saldo Total"],
      NOMBRES.map((n, i) => [900100200 + i, n, 500, i * 10, i, i * 11, 500 + i * 11]),
    );
    const r = rangosQueSuman(c, 7, [{ columna: 4, etiqueta: "Cartera 1 a 30", clase: "vencido" }, { columna: 5, etiqueta: "Cartera Mayor a 120", clase: "vencido" }], new Set([1, 2, 7]));
    expect(r?.map((x) => [x.columna, x.clase])).toEqual([[3, "corriente"], [4, "vencido"], [5, "vencido"]]);
  });

  it("sin ningún rango reconocido pide tres columnas o más", () => {
    const tres = hoja(["NIT", "Cliente", "Saldo", "Tramo A", "Tramo B", "Tramo C"], NOMBRES.map((n, i) => [900100200 + i, n, 111 * (i + 1), 100 * (i + 1), 10 * (i + 1), i + 1]));
    expect(rangosQueSuman(tres, 3, [], new Set([1, 2, 3]))).toHaveLength(3);
    const dos = hoja(["NIT", "Cliente", "Saldo", "Base", "IVA"], NOMBRES.map((n, i) => [900100200 + i, n, 119 * (i + 1), 100 * (i + 1), 19 * (i + 1)]));
    expect(rangosQueSuman(dos, 3, [], new Set([1, 2, 3]))).toBeNull();
  });

  it("sin filas suficientes o sin columna de saldo no propone nada", () => {
    const pocas = hoja(["NIT", "Cliente", "Saldo", "Corriente", "361 >"], [[900100200, "ALFA SAS", 10, 4, 6], [900100201, "BETA SAS", 20, 5, 15]]);
    expect(rangosQueSuman(pocas, 3, [{ columna: 4, etiqueta: "Corriente", clase: "corriente" }], new Set())).toBeNull();
    expect(rangosQueSuman(conAbierto, 0, reconocidos, new Set())).toBeNull();
  });

  it("una columna igual al saldo junto a otra en cero no es un reparto", () => {
    const c = hoja(["NIT", "Cliente", "Saldo", "Corriente", "Saldo moneda local", "Cupo"], NOMBRES.map((n, i) => [900100200 + i, n, 50 * (i + 1), 0, 50 * (i + 1), 0]));
    expect(rangosQueSuman(c, 3, [{ columna: 4, etiqueta: "Corriente", clase: "corriente" }], new Set([1, 2, 3]))).toBeNull();
  });
});
