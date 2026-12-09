import { describe, expect, it } from "vitest";
import type { SpecModulo } from "../extraccion/esquema";
import { conModoTercero, modoTerceroDe, muestraPareceCabecera } from "./modo-tercero";

const BASE: SpecModulo = {
  hoja: "Hoja1",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { nit: 2, nombre: 3, documento: 1, fecha: 3 },
};

describe("«¿Cómo viene el NIT?» en el editor del mapeo", () => {
  it("en la fila del cliente: los documentos heredan el NIT y el nombre", () => {
    const cabecera = conModoTercero({ ...BASE, arrastrarRoles: ["cuenta"] }, "cabecera");
    expect(cabecera.terceroModo).toBe("cabecera");
    expect(cabecera.arrastrarRoles).toEqual(["cuenta", "nit", "nombre"]);
    expect(modoTerceroDe(cabecera)).toBe("cabecera");
  });

  it("en cada fila: no toca el arrastre que ya tuviera el mapeo", () => {
    const columna = conModoTercero({ ...BASE, terceroModo: "cabecera", arrastrarRoles: ["nit"] }, "columna");
    expect(columna).toMatchObject({ terceroModo: "columna", arrastrarRoles: ["nit"] });
    expect(modoTerceroDe({})).toBe("columna");
  });

  it("solo hereda los roles que el mapeo lee", () => {
    expect(conModoTercero({ ...BASE, columnas: { nit: 2, documento: 1 } }, "cabecera").arrastrarRoles).toEqual(["nit"]);
  });

  it("reconoce en la muestra la fila del cliente con sus documentos debajo", () => {
    const jerarquica = [
      [null, 800111222, "CLIENTE UNO"],
      [101, null, "Sep.22/2026"],
      [102, null, "Sep.23/2026"],
      [null, 900333444, "CLIENTE DOS"],
      [7, null, "Sep.29/2026"],
      [8, null, "Sep.30/2026"],
    ];
    expect(muestraPareceCabecera(jerarquica, BASE.columnas)).toBe(true);
    const plana = [
      [101, 800111222, "Sep.22/2026"],
      [102, 800111222, "Sep.23/2026"],
      [7, 900333444, "Sep.29/2026"],
    ];
    expect(muestraPareceCabecera(plana, BASE.columnas)).toBe(false);
    expect(muestraPareceCabecera(jerarquica, { nit: 2, documento: 0 })).toBe(false);
  });

  // SAP Business One de DARROW: la fila del cliente con su saldo, una vacía y los documentos, que
  // repiten el NIT (primeras filas del archivo real; columnas NIT, documento y saldo).
  const SAP_B1 = { nit: 1, documento: 2, total: 3 };
  const darrow = [
    ["C1000383430", null, 2_344_640],
    ["C1000383430", null, null],
    ["C1000383430", 196459, 2_344_640],
    ["C10004337", null, 9_048_983],
    ["C10004337", null, null],
    ["C10004337", 202470, 8_723_961],
    ["C10004337", 203058, 325_022],
    ["C1000512066", null, 1_554_196],
    ["C1000512066", null, null],
    ["C1000512066", 201582, 1_274_739],
    ["C1000512066", 203144, 279_457],
    ["C1000537236", null, 2_541_740],
  ];

  it("recomienda la fila del cliente aunque los documentos repitan el NIT", () => {
    expect(muestraPareceCabecera(darrow, SAP_B1)).toBe(true);
  });

  it("un solo cliente con fila propia no basta", () => {
    expect(muestraPareceCabecera(darrow.slice(0, 4), SAP_B1)).toBe(false);
  });

  it("una fila suelta sin documento en un archivo plano no la recomienda", () => {
    const plana = [
      ["900567060", null, 500],
      ["900567060", "F1", 500],
      ["800020772", null, 70],
      ["800020772", "F2", 70],
      ["811011909", "F3", 10],
      ["811011909", "F4", 20],
      ["890980782", "F5", 30],
      ["901324175", "F6", 40],
      ["901325046", "F7", 50],
    ];
    expect(muestraPareceCabecera(plana, SAP_B1)).toBe(false);
  });
});
