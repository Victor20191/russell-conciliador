import { describe, expect, it } from "vitest";
import { importeMuestra, saldoNoCoincideConEdades } from "./aviso-saldo-edades";

// Columnas: 1 documento · 2 saldo (la M de INDAER) · 3 y 4 edades.
const indaer = [
  ["CENTRAL DE INVERSIONES", null, null, null], // fila del cliente: sin edades, no se compara
  ["525", 36, 15020156, null], // factura: la M trae días
  ["Total Cliente .....", 15020156, 15020156, null], // total del cliente: la M sí trae el total
  ["TECNOQUIMICAS", null, null, null],
  ["75", 12, 21323806, null],
  ["76", 12, 599336, null],
  ["Total Cliente .....", 21923142, 21923142, null],
];

describe("saldoNoCoincideConEdades", () => {
  it("INDAER: la M en «Saldo / total» trae días en las facturas, no el saldo", () => {
    expect(saldoNoCoincideConEdades(indaer, 2, [3, 4])).toEqual({
      distintas: 3,
      comparadas: 5,
      ejemplo: { saldo: 36, edades: 15020156 },
    });
  });

  it("una columna que sí trae el saldo de cada documento no avisa", () => {
    const bien = [["1", 1200, 1000, 200], ["2", "800,00", 800, null], ["3", 500, null, 500]];
    expect(saldoNoCoincideConEdades(bien, 2, [3, 4])).toBeNull();
  });

  it("una columna vacía en los documentos (el total solo en las filas de total) avisa", () => {
    const soloTotales = [["1", null, 1000, null], ["2", null, 800, null], ["Total", 1800, 1800, null]];
    expect(saldoNoCoincideConEdades(soloTotales, 2, [3, 4])?.distintas).toBe(2);
  });

  it("de ejemplo prefiere una fila donde la columna trae algo (los días) a una vacía", () => {
    const conSubtotalArriba = [["Bogotá", null, 15020156, null], ...indaer];
    expect(saldoNoCoincideConEdades(conSubtotalArriba, 2, [3, 4])?.ejemplo).toEqual({ saldo: 36, edades: 15020156 });
  });

  it("sin edades o sin columna de saldo no hay nada que comparar", () => {
    expect(saldoNoCoincideConEdades(indaer, 0, [3, 4])).toBeNull();
    expect(saldoNoCoincideConEdades(indaer, 2, [])).toBeNull();
  });
});

describe("importeMuestra", () => {
  it("lee números y textos con separadores", () => {
    expect(importeMuestra(1500)).toBe(1500);
    expect(importeMuestra("1.234.567,89")).toBe(1234567.89);
    expect(importeMuestra("1,234,567.89")).toBe(1234567.89);
    expect(importeMuestra("(500)")).toBe(-500);
    expect(importeMuestra(null)).toBe(0);
    expect(importeMuestra("FV")).toBeNull();
  });
});
