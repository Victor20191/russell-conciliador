import { describe, expect, it } from "vitest";
import { filaExcelDe, filasExcelVentana, indiceDeFilaExcel } from "./filas-excel";

// INDAER: filas vacías arriba (la 2 y la 5 de Excel), títulos en la 8, datos desde la 9.
const filasFisicas = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13];

describe("filasExcelVentana", () => {
  it("solo viaja cuando hay filas vacías", () => {
    expect(filasExcelVentana([1, 2, 3])).toBeUndefined();
    expect(filasExcelVentana(undefined)).toBeUndefined();
    expect(filasExcelVentana(filasFisicas)).toEqual(filasFisicas);
  });
});

describe("filaExcelDe", () => {
  it("la fila de la grilla se muestra como la de Excel", () => {
    expect(filaExcelDe(filasFisicas, 6)).toBe(8);
    expect(filaExcelDe(filasFisicas, 7)).toBe(9);
    expect(filaExcelDe(undefined, 6)).toBe(6);
  });
  it("más allá de la ventana sigue de corrido", () => {
    expect(filaExcelDe(filasFisicas, 12)).toBe(15);
  });
});

describe("indiceDeFilaExcel", () => {
  it("el encabezado escrito en Excel vuelve a la fila de la grilla", () => {
    expect(indiceDeFilaExcel(filasFisicas, 8, "exacta")).toEqual({ ok: true, indice: 6, filaExcel: 8 });
    expect(indiceDeFilaExcel(undefined, 8, "exacta")).toEqual({ ok: true, indice: 8, filaExcel: 8 });
  });
  it("un encabezado en una fila vacía se rechaza", () => {
    const r = indiceDeFilaExcel(filasFisicas, 5, "exacta");
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.motivo).toContain("La fila 5 de Excel está vacía");
  });
  it("la primera fila de datos en una fila vacía toma la siguiente con datos", () => {
    expect(indiceDeFilaExcel(filasFisicas, 11, "siguiente")).toEqual({ ok: true, indice: 9, filaExcel: 12 });
    expect(indiceDeFilaExcel(filasFisicas, 9, "siguiente")).toEqual({ ok: true, indice: 7, filaExcel: 9 });
  });
  it("fuera de la ventana sigue de corrido, y un número inválido se rechaza", () => {
    expect(indiceDeFilaExcel(filasFisicas, 15, "exacta")).toEqual({ ok: true, indice: 12, filaExcel: 15 });
    expect(indiceDeFilaExcel(filasFisicas, 0, "exacta").ok).toBe(false);
  });
});
