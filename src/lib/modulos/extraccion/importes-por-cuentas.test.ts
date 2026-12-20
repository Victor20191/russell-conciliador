import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { ContenidoHoja } from "./contenido-columnas";
import { baseSinImpuestos, coincideConEdades, cuentasEntreColumnas, importesDeActivos, yaIncluye } from "./importes-por-cuentas";
import { norm } from "./sugerir";

const contenido = (titulos: string[], filas: CeldaCruda[][]) =>
  new ContenidoHoja({ nombre: "Hoja1", filas: [titulos, ...filas] } satisfies GridHoja, 1);
const n = [1, 2, 3, 4, 5, 6, 7, 8];
const SIN_PROPUESTA = { costo: 0, depreciacion: 0, valorNeto: 0 };

describe("cuentasEntreColumnas", () => {
  it("encuentra total = a + b y no se deja convencer por filas en cero", () => {
    const c = contenido(["Costo", "Depreciación", "Neto"], [
      ...n.map((i) => [i * 100_000, i * 30_000, i * 70_000]),
      ...n.map(() => [50_000, 50_000, 0]),
    ]);
    expect(cuentasEntreColumnas(c)).toEqual([{ total: 1, sumandos: [2, 3] }]);
    // Todos depreciados: ninguna fila prueba la cuenta.
    expect(cuentasEntreColumnas(contenido(["Costo", "Depreciación", "Neto"], n.map((i) => [i * 50_000, i * 50_000, 0])))).toEqual([]);
  });
});

describe("importesDeActivos", () => {
  it("toma el costo que es igual a la depreciación más el neto, no el que se parece por título", () => {
    const c = contenido(["Costo", "Costo total", "Dep. acumulada", "Valor en libros"], n.map((i) => [i * 80_000, i * 100_000, i * 30_000, i * 70_000]));
    expect(importesDeActivos(c, { costo: 1, depreciacion: 3, valorNeto: 4 }, norm)).toEqual({ costo: 2, depreciacion: 3, valorNeto: 4 });
  });

  it("entre varios cierres del mismo costo toma el más reciente", () => {
    const c = contenido(
      ["Costo", "Dep. acumulada 2024", "Neto", "Dep. acumulada 2025", "Neto 2025"],
      n.map((i) => [i * 100_000, i * 30_000, i * 70_000, i * 40_000, i * 60_000]),
    );
    expect(importesDeActivos(c, { costo: 1, depreciacion: 2, valorNeto: 3 }, norm)).toEqual({ costo: 1, depreciacion: 4, valorNeto: 5 });
  });

  it("en un cuadro mes a mes toma las últimas columnas", () => {
    const c = contenido(
      ["Costo total", "Total depreciación", "Saldo activos", "Total depreciación", "Saldo activos"],
      n.map((i) => [i * 100_000, i * 30_000, i * 70_000, i * 40_000, i * 60_000]),
    );
    expect(importesDeActivos(c, SIN_PROPUESTA, norm)).toEqual({ costo: 1, depreciacion: 4, valorNeto: 5 });
  });

  it("no toma los importes de la fecha de inicio, y «por depreciar» es el neto", () => {
    const sap = contenido(
      ["CAP en fecha inicio", "CAP en fecha de fin", "VNC en fecha de fin", "Depreciación en fecha de fin"],
      n.map((i) => [i * 100_000, i * 100_000, i * 60_000, i * 40_000]),
    );
    expect(importesDeActivos(sap, SIN_PROPUESTA, norm)).toEqual({ costo: 2, depreciacion: 4, valorNeto: 3 });
    const hgi = contenido(["Vr Activo", "Vr Depreciacion", "Vr Por Depreciar"], n.map((i) => [i * 100_000, i * 40_000, i * 60_000]));
    expect(importesDeActivos(hgi, SIN_PROPUESTA, norm)).toEqual({ costo: 1, depreciacion: 2, valorNeto: 3 });
  });
});

describe("yaIncluye", () => {
  it("reconoce el costo que ya trae las mejoras y resta el deterioro", () => {
    const c = contenido(["Compra", "Mejora", "Deterioro", "Total activo"], n.map((i) => [i * 100_000, i * 20_000, i * 5_000, i * 115_000]));
    expect(yaIncluye(c, 4, 1, [{ columna: 2, signo: 1 }, { columna: 3, signo: -1 }])).toBe(true);
    expect(yaIncluye(c, 4, 1, [{ columna: 2, signo: 1 }])).toBe(false);
  });
});

describe("baseSinImpuestos", () => {
  it("distingue la base del total por la cuenta con el IVA", () => {
    const c = contenido(["Total movimiento", "IVA", "Total"], n.map((i) => [i * 100_000, i * 19_000, i * 119_000]));
    expect(baseSinImpuestos(c, norm)).toEqual({ base: 1, conImpuestos: 3 });
    expect(baseSinImpuestos(contenido(["Valor", "% IVA"], n.map((i) => [i * 100_000, 19])), norm)).toBeNull();
  });
});

describe("coincideConEdades", () => {
  it("mide en cuántas filas la columna es la suma de los rangos", () => {
    const c = contenido(["Monto", "Saldo", "1-30", "31-60"], n.map((i) => [i * 90_000, i * 50_000, i * 20_000, i * 30_000]));
    const edades = [{ columna: 3 }, { columna: 4 }];
    expect(coincideConEdades(c, 2, edades)).toBe(1);
    expect(coincideConEdades(c, 1, edades)).toBe(0);
  });
});
