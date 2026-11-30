import { describe, expect, it } from "vitest";
import { filaConMarcaTotales } from "./fila-marca-totales";

// INDAER: la grilla salta filas vacías; los datos empiezan en la 7 de la grilla (la 9 de Excel).
const filasExcel = [1, 3, 4, 6, 7, 8, 9, 11, 13, 14, 15, 17];
const muestraFilas = [
  [null, null, null, null, null], // 9
  [null, "BOGOTA", "", "", "860042945"], // 11: cliente
  [null, "FN", null, "525", null], // 13: factura
  [null, null, null, "Total Cliente .....", null], // 14: total del cliente
];

describe("filaConMarcaTotales", () => {
  it("encuentra la primera fila con la marca del patrón y da su fila de Excel", () => {
    expect(filaConMarcaTotales({ muestraFilas, filasExcel }, 7, 4, "Total cliente")).toBe(14);
  });

  it("también la busca en las últimas filas del archivo", () => {
    const muestraCola = [{ filaNum: 160, celdas: [null, null, null, "TOTAL CLIENTE", null] }];
    expect(filaConMarcaTotales({ muestraFilas: muestraFilas.slice(0, 3), muestraCola, filasExcel }, 7, 4, "total cliente")).toBe(160);
  });

  it("sin texto, sin columna o sin la marca en la muestra no ubica nada", () => {
    expect(filaConMarcaTotales({ muestraFilas, filasExcel }, 7, 4, "")).toBeNull();
    expect(filaConMarcaTotales({ muestraFilas, filasExcel }, 7, 0, "Total cliente")).toBeNull();
    expect(filaConMarcaTotales({ muestraFilas, filasExcel }, 7, 4, "Gran total")).toBeNull();
  });
});
