import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { ContenidoHoja } from "../extraccion/contenido-columnas";
import { conceptosEnColumnas } from "./conceptos-en-columnas";

const hoja = (encabezado: string[], fila: (i: number) => (string | number)[]): ContenidoHoja =>
  new ContenidoHoja({ nombre: "Nomina", filas: [encabezado, ...Array.from({ length: 8 }, (_, i) => fila(i))] } as GridHoja, 1);

describe("conceptosEnColumnas", () => {
  it("cuenta los conceptos numerados que van en columnas", () => {
    const c = hoja(
      ["Empleado", "Nombre", "Concepto 003 Valor", "Concepto 010 Valor", "Concepto 011 Valor", "Concepto 024 Valor", "Concepto 026 Valor"],
      (i) => [1000 + i, `EMPLEADO ${i}`, 100000 + i, 20000 + i, 30000 + i, 0, 50000 + i],
    );
    expect(conceptosEnColumnas(c, 0)).toBe(5);
    expect(conceptosEnColumnas(c, 4)).toBe(5);
  });

  it("reconoce los conceptos por su nombre", () => {
    const c = hoja(
      ["Cedula", "Nombre", "Sueldo", "Auxilio de transporte", "Horas extras", "Salud", "Pensión", "Neto"],
      (i) => [1000 + i, `EMPLEADO ${i}`, 1500000 + i, 200000, 30000 + i, 60000 + i, 60000 + i, 1610000 - i],
    );
    expect(conceptosEnColumnas(c, 0)).toBe(5);
  });

  it("no lo dice de un archivo con un concepto por fila", () => {
    const c = hoja(
      ["Cedula", "Nombre", "Concepto", "Valor", "Sueldo básico", "Salud", "Pensión", "Prima", "Cesantías"],
      (i) => [1000 + i, `EMPLEADO ${i}`, i % 2 ? "SUELDO" : "AUXILIO", 1500000 + i, 1500000, 60000 + i, 60000 + i, 10000 + i, 10000 + i],
    );
    expect(conceptosEnColumnas(c, 3)).toBe(0);
  });

  it("con pocas columnas de concepto no se pronuncia", () => {
    const c = hoja(["Cedula", "Nombre", "Sueldo", "Auxilio"], (i) => [1000 + i, `EMPLEADO ${i}`, 1500000 + i, 200000]);
    expect(conceptosEnColumnas(c, 0)).toBe(0);
  });
});
