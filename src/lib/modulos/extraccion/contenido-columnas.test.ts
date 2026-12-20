import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { ContenidoHoja, contradiceRol, esCandidataDebil, esFechaDeColumna, filasDeDetalle } from "./contenido-columnas";

const hoja = (filas: CeldaCruda[][]): GridHoja => ({ nombre: "Hoja1", filas });
const rol = (nombre: string, tipo = "texto") => ({ nombre, tipo }) as Parameters<typeof contradiceRol>[0];

describe("filasDeDetalle", () => {
  it("deja fuera las filas del cliente, las de total y el encabezado repetido", () => {
    const h = hoja([
      ["NIT", "Documento", "Fecha", "Saldo"],
      ["800000001", null, null, null],
      [null, "F-1", "2026-01-05", 100],
      [null, "F-2", "2026-01-06", 200],
      ["Total cliente", null, null, 300],
      ["NIT", "Documento", "Fecha", "Saldo"],
      [null, "F-3", "2026-01-07", 50],
    ]);
    expect(filasDeDetalle(h, 1).map((f) => f[1])).toEqual(["F-1", "F-2", "F-3"]);
  });
});

describe("contradiceRol", () => {
  const contenido = new ContenidoHoja(hoja([
    ["Cliente", "Edad", "Vence", "DV"],
    ["ALFA S.A.S.", 45, "2026-01-05", 3],
    ["BETA LTDA", 120, "20260131", 7],
    ["GAMA S.A.", -10, "31012026", 1],
  ]), 1);

  it("un NIT sin dígitos y una fecha que trae días no son lo que dice el título", () => {
    expect(contradiceRol(rol("nit"), contenido.perfil(1))).toBe(true);
    expect(contradiceRol(rol("nombre"), contenido.perfil(1))).toBe(false);
    expect(contradiceRol(rol("vencimiento", "fecha"), contenido.perfil(2))).toBe(true);
    expect(contradiceRol(rol("diasVencidos", "numero"), contenido.perfil(2))).toBe(false);
  });

  it("reconoce las fechas pegadas en los dos órdenes", () => {
    expect(contradiceRol(rol("vencimiento", "fecha"), contenido.perfil(3))).toBe(false);
    expect(esFechaDeColumna("29112025")).toBe(true);
    expect(esFechaDeColumna("99112025")).toBe(false);
  });

  it("con uno o dos valores manda el título", () => {
    const poco = new ContenidoHoja(hoja([["NIT"], ["ALFA"], ["BETA"]]), 1);
    expect(contradiceRol(rol("nit"), poco.perfil(1))).toBe(false);
  });
});

describe("esCandidataDebil", () => {
  it("lo es la columna vacía y la que repite el mismo valor en un campo que identifica", () => {
    const c = new ContenidoHoja(hoja([
      ["Nombre empresa", "Nombre cliente", "Remisión"],
      ...["ALFA", "BETA", "GAMA", "DELTA", "OMEGA"].map((n) => ["MI EMPRESA", n, null]),
    ]), 1);
    expect(esCandidataDebil(rol("nombre"), 1, c)).toBe(true);
    expect(esCandidataDebil(rol("nombre"), 2, c)).toBe(false);
    expect(esCandidataDebil(rol("documento"), 3, c)).toBe(true);
  });
});
