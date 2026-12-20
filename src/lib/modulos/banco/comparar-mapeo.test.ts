import { describe, expect, it } from "vitest";
import { cambiosContra, columnaDeLetra, compararColumnas, resumirBanco, type ResultadoCaso } from "./comparar-mapeo";

const caso = (parcial: Partial<ResultadoCaso>): ResultadoCaso => ({
  id: "X", modulo: "CAR", campos: 2, aciertos: 2, errores: [], hojaPropuesta: "Hoja1", hojaCorrecta: true,
  total: 100, totalEsperado: 100, totalCuadra: true, ...parcial,
});

describe("banco de patrones", () => {
  it("convierte letras de Excel en columnas", () => {
    expect([columnaDeLetra("A"), columnaDeLetra("Z"), columnaDeLetra("AA"), columnaDeLetra("AT")]).toEqual([1, 26, 27, 46]);
  });

  it("compara con la letra real de Excel cuando la grilla no empieza en A", () => {
    const r = compararColumnas({ nit: "F", documento: "E" }, { nit: 5, documento: 2 }, 1);
    expect(r).toEqual({ campos: 2, aciertos: 1, errores: [{ rol: "documento", propuesta: "C", correcta: "E" }] });
  });

  it("acepta alternativas y «sin mapear»", () => {
    const r = compararColumnas({ tipoDocumento: "G|F", dv: "-", total: "H" }, { tipoDocumento: 6, dv: 0, total: 0 });
    expect(r.errores).toEqual([{ rol: "total", propuesta: "-", correcta: "H" }]);
  });

  it("resume por módulo y cuenta como sin corregir solo lo que no pide ningún cambio", () => {
    const resumen = resumirBanco([
      caso({ id: "A" }),
      caso({ id: "B", aciertos: 1, errores: [{ rol: "nit", propuesta: "I", correcta: "H" }], totalCuadra: false }),
      caso({ id: "C", modulo: "AFI", hojaCorrecta: false, totalCuadra: null }),
    ]);
    expect(resumen.map((r) => [r.modulo, r.sinCorregir, r.casos, r.aciertos, r.campos, r.totalesQueCuadran, r.totales])).toEqual([
      ["CAR", 1, 2, 3, 4, 1, 2],
      ["AFI", 0, 1, 2, 2, 0, 0],
      ["TOTAL", 1, 3, 5, 6, 1, 2],
    ]);
  });

  it("separa mejoras de retrocesos contra la medición anterior", () => {
    const antes = [caso({ errores: [{ rol: "nit", propuesta: "I", correcta: "H" }], totalCuadra: false })];
    const ahora = [caso({ errores: [{ rol: "fecha", propuesta: "J", correcta: "S" }] })];
    expect(cambiosContra(antes, ahora)).toEqual([{ id: "X", mejoras: ["nit", "total"], retrocesos: ["fecha (J, debe ser S)"] }]);
    expect(cambiosContra(ahora, ahora)).toEqual([]);
  });
});
