import { describe, expect, it } from "vitest";
import { datosDeCambioBorrador, enTandas, planCambiosBorrador } from "./cambios-borrador-escritura";

describe("planCambiosBorrador · pocas sentencias, lo mismo en cada fila", () => {
  it("omitir grupos enteros: miles de filas en una sentencia por tanda, no una por fila", () => {
    const cambios = Array.from({ length: 12_000 }, (_, i) => ({ filaNum: i + 1, omitida: true }));
    const plan = planCambiosBorrador(cambios);
    expect(plan).toHaveLength(3);
    expect(plan.every((g) => g.data.omitida === true && Object.keys(g.data).length === 1)).toBe(true);
    expect(plan.map((g) => g.filas.length)).toEqual([5_000, 5_000, 2_000]);
    expect(plan.flatMap((g) => g.filas)).toEqual(cambios.map((c) => c.filaNum));
  });

  it("omitir e incluir van en sentencias distintas", () => {
    const plan = planCambiosBorrador([
      { filaNum: 1, omitida: true },
      { filaNum: 2, omitida: false },
      { filaNum: 3, omitida: true },
    ]);
    expect(plan).toEqual([
      { data: { omitida: true }, filas: [1, 3] },
      { data: { omitida: false }, filas: [2] },
    ]);
  });

  it("cambiar de tipo limpia la omisión salvo que el cambio la traiga", () => {
    expect(datosDeCambioBorrador({ filaNum: 1, tipoFila: "total" })).toEqual({ tipoFila: "total", tipoFilaForzado: "total", omitida: null });
    expect(datosDeCambioBorrador({ filaNum: 1, tipoFila: "agrupadora", omitida: true })).toEqual({ tipoFila: "agrupadora", tipoFilaForzado: "agrupadora", omitida: true });
    expect(datosDeCambioBorrador({ filaNum: 1, tipoFila: "otro" })).toEqual({});
  });

  it("la fila apartada que se incluye lleva su importe y va sola", () => {
    const recuperado = new Map([[7, 1500]]);
    const plan = planCambiosBorrador(
      [
        { filaNum: 7, tipoFila: "movimiento" },
        { filaNum: 8, tipoFila: "movimiento" },
        { filaNum: 9, tipoFila: "movimiento" },
      ],
      (f) => recuperado.get(f),
    );
    expect(plan).toEqual([
      { data: { tipoFila: "movimiento", tipoFilaForzado: "movimiento", omitida: null, valor: 1500 }, filas: [7] },
      { data: { tipoFila: "movimiento", tipoFilaForzado: "movimiento", omitida: null }, filas: [8, 9] },
    ]);
  });

  it("el importe solo se usa al volver a incluir, y una fila repetida vale por su último cambio", () => {
    const plan = planCambiosBorrador(
      [
        { filaNum: 4, omitida: true },
        { filaNum: 4, omitida: false },
        { filaNum: 5, omitida: true },
      ],
      () => 99,
    );
    expect(plan).toEqual([
      { data: { omitida: false }, filas: [4] },
      { data: { omitida: true }, filas: [5] },
    ]);
  });

  it("sin nada que escribir no hay sentencia", () => {
    expect(planCambiosBorrador([{ filaNum: 1 }, { filaNum: Number.NaN, omitida: true }])).toEqual([]);
  });

  it("enTandas parte sin perder ni repetir", () => {
    expect(enTandas([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(enTandas([], 2)).toEqual([]);
  });
});
