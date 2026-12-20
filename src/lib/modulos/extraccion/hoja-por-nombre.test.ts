import { describe, expect, it } from "vitest";
import { hojaPorNombre } from "./hoja-por-nombre";

const libro = (...nombres: string[]) => nombres.map((nombre) => ({ nombre }));

describe("hojaPorNombre", () => {
  it("encuentra la hoja cuyo nombre termina en espacio", () => {
    expect(hojaPorNombre(libro("Marcas", "MODULO COSTO "), "MODULO COSTO")?.nombre).toBe("MODULO COSTO ");
  });
  it("prefiere la que se llama exactamente así", () => {
    expect(hojaPorNombre(libro("Activos ", "Activos"), "Activos")?.nombre).toBe("Activos");
  });
  it("no escoge entre dos que solo difieren en espacios", () => {
    expect(hojaPorNombre(libro(" Activos", "Activos "), "Activos")).toBeUndefined();
  });
  it("sin nombre no hay hoja", () => {
    expect(hojaPorNombre(libro("Activos", " "), " ")?.nombre).toBe(" ");
    expect(hojaPorNombre(libro("Activos"), "")).toBeUndefined();
    expect(hojaPorNombre(libro("Activos"), null)).toBeUndefined();
  });
});
