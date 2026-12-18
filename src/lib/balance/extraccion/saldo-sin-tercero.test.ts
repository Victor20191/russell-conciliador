import { describe, expect, it } from "vitest";
import type { FilaBloque } from "./bloques-cuenta-tercero";
import { cuentasConSaldoSinTercero } from "./saldo-sin-tercero";

const TOL = 2000;
let indice = 0;
const fila = (codigo: string, conIdentidad: boolean, si: number, db: number, cr: number): FilaBloque => ({
  indice: indice++, codigo, crudo: codigo, conIdentidad, nombre: "CUENTA",
  saldoInicial: si, debitos: db, creditos: cr, saldoFinal: si + db - cr,
});

describe("cuentasConSaldoSinTercero", () => {
  it("lista plana: la fila sin tercero es parte del saldo si solo así cuadra el archivo", () => {
    const filas = [
      fila("11100505", false, 50_000, 100_000, 0),
      fila("42102005", false, 0, 0, 10_000),
      fila("42102005", true, -50_000, 0, 90_000),
    ];
    expect([...cuentasConSaldoSinTercero(filas, TOL)]).toEqual(["42102005"]);
  });

  it("con una cuenta cuyos terceros suman su fila, el archivo trae totales por cuenta", () => {
    const filas = [
      fila("13050505", false, 0, 100_000, 0),
      fila("13050505", true, 0, 60_000, 0),
      fila("13050505", true, 0, 40_000, 0),
      // Su detalle trae una línea que el total no incluye.
      fila("42102005", false, 0, 0, 100_000),
      fila("42102005", true, 0, 0, 70_000),
    ];
    expect(cuentasConSaldoSinTercero(filas, TOL).size).toBe(0);
  });

  it("si el archivo ya cuadra con la fila sin tercero como total, no la suma con su detalle", () => {
    const filas = [
      fila("11100505", false, 0, 100_000, 0),
      fila("42102005", false, 0, 0, 100_000),
      fila("42102005", true, 0, 0, 70_000),
    ];
    expect(cuentasConSaldoSinTercero(filas, TOL).size).toBe(0);
  });

  it("si el archivo no cuadra de ninguna forma, no cambia la lectura", () => {
    const filas = [
      fila("11100505", false, 0, 500_000, 0),
      fila("42102005", false, 0, 0, 10_000),
      fila("42102005", true, 0, 0, 90_000),
    ];
    expect(cuentasConSaldoSinTercero(filas, TOL).size).toBe(0);
  });

  it("sin movimiento en esas cuentas deciden los saldos finales con signo", () => {
    const filas = [
      fila("15201005", false, 60_000, 0, 0),
      fila("15922005", false, -10_000, 0, 0),
      fila("15922005", true, -50_000, 0, 0),
    ];
    expect([...cuentasConSaldoSinTercero(filas, TOL)]).toEqual(["15922005"]);
  });

  it("una cuenta en cero no cuenta como total por cuenta", () => {
    const filas = [
      fila("11100505", false, 50_000, 100_000, 0),
      fila("13300505", false, 0, 0, 0),
      fila("13300505", true, 0, 0, 0),
      fila("42102005", false, 0, 0, 10_000),
      fila("42102005", true, -50_000, 0, 90_000),
    ];
    expect(cuentasConSaldoSinTercero(filas, TOL).has("42102005")).toBe(true);
  });

  it("sin cuentas mixtas no hay nada que decidir", () => {
    expect(cuentasConSaldoSinTercero([fila("11100505", false, 0, 1, 1), fila("13050505", true, 0, 1, 1)], TOL).size).toBe(0);
  });
});
