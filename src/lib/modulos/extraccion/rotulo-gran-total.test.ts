import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { filasRotuloGranTotal, totalesQueSeSumarian } from "./rotulo-gran-total";

// CxP SIIGO de CORPORACION SUPERARSE: el «Total General» va en la columna de la identificación y su
// celda del total (E) está vacía; la negrita del rótulo no lo aparta.
const hoja = (negritaTotal: boolean[] = [true, false, false, true, false]): GridHoja => ({
  nombre: "Cue-por-cob-pag-det-por-doc",
  filas: [
    ["Identificación", "Nombre", "Documento", "Saldo a favor", "Total"],
    ["3482413", "RICARDO ALFREDO OCHOA ALVAREZ", "DS-3672", 0, 1_480_310],
    ["1069465913", "TOTAL ENERGIES SAS", "RP-1-33748", 150_000, -150_000],
    ["Total General", null, null, 150_000, null],
    Array(5).fill("Procesado en: noviembre 26 2026 08:47"),
  ],
  filasFisicas: [7, 8, 9, 179, 181],
  negrita: [[], [], [], negritaTotal, []],
});

const columnas = { cuenta: 0, nit: 1, nombre: 2, documento: 3, total: 5 };
const roles = { clasificador: "cuenta", valor: "total" };

describe("filas rotuladas como el gran total", () => {
  it("ubica el «Total General» con su celda de Excel y sus negritas; un proveedor «TOTAL ENERGIES» no cuenta", () => {
    expect(filasRotuloGranTotal(hoja(), 1)).toEqual([
      { filaNum: 179, columna: 1, celda: "A179", texto: "Total General", negritas: [1, 4] },
    ]);
  });

  it("la celda respeta las columnas vacías con que empieza la hoja", () => {
    expect(filasRotuloGranTotal({ ...hoja(), columnaInicial: 2 }, 1)[0].celda).toBe("C179");
  });

  it("con «No trae totales» y el rótulo en una columna mapeada, la fila se sumaría aunque el rótulo vaya en negrita", () => {
    const filas = filasRotuloGranTotal(hoja(), 1);
    expect(totalesQueSeSumarian({ subtotales: "nunca", columnas }, filas, roles).map((f) => f.celda)).toEqual(["A179"]);
  });

  it("no avisa con otro modo, con la celda del valor en negrita ni con el rótulo fuera del mapeo", () => {
    const filas = filasRotuloGranTotal(hoja(), 1);
    expect(totalesQueSeSumarian({ subtotales: "rotulo", columnas }, filas, roles)).toEqual([]);
    expect(totalesQueSeSumarian({ subtotales: undefined, columnas }, filas, roles)).toEqual([]);
    // PRUEBA.xlsx (Cartera): la fila del total va en negrita en su celda del valor y la lectura la aparta.
    expect(totalesQueSeSumarian({ subtotales: "nunca", columnas }, filasRotuloGranTotal(hoja([true, true, true, true, true]), 1), roles)).toEqual([]);
    expect(totalesQueSeSumarian({ subtotales: "nunca", columnas: { ...columnas, nit: 0 } }, filas, roles)).toEqual([]);
    expect(totalesQueSeSumarian({ subtotales: "nunca", columnas }, undefined, roles)).toEqual([]);
  });
});
