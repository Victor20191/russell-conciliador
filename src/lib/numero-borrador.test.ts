import { describe, expect, it } from "vitest";
import { esNumeroBuscado, numeroBuscado } from "./numero-borrador";

describe("numeroBuscado", () => {
  it("reconoce el número solo o con su prefijo", () => {
    expect(numeroBuscado("303")).toBe(303);
    expect(numeroBuscado(" #303 ")).toBe(303);
    expect(numeroBuscado("N.º 303")).toBe(303);
    expect(numeroBuscado("Nº303")).toBe(303);
    expect(numeroBuscado("n° 303")).toBe(303);
    expect(numeroBuscado("No. 303")).toBe(303);
    expect(numeroBuscado("no 303")).toBe(303);
  });

  it("devuelve null para texto que no es un número", () => {
    expect(numeroBuscado("")).toBeNull();
    expect(numeroBuscado("nomina 303")).toBeNull();
    expect(numeroBuscado("900.368.731-2")).toBeNull();
    expect(numeroBuscado("marzo")).toBeNull();
  });
});

describe("esNumeroBuscado", () => {
  it("compara el número exacto, no una parte", () => {
    expect(esNumeroBuscado(303, "N.º 303")).toBe(true);
    expect(esNumeroBuscado(3030, "303")).toBe(false);
    expect(esNumeroBuscado(302, "303")).toBe(false);
  });

  it("un borrador sin número nunca coincide", () => {
    expect(esNumeroBuscado(null, "303")).toBe(false);
    expect(esNumeroBuscado(undefined, "303")).toBe(false);
  });
});
