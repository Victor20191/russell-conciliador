import { describe, expect, it } from "vitest";
import { descriptorModulo } from "../descriptores";
import { leerDestinoAjuste, motivoNoModificable } from "./ajuste-correccion";
import { motivoNoVersionable, notaVersionDeCorreccion } from "./ajuste-correccion-mapeo";

const ING = descriptorModulo("ING")!;
const specIng = { hoja: "Ventas", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, valor: 2 } };

describe("ajuste de columnas al corregir la lectura", () => {
  it("sin un destino válido, el ajuste es solo para esta lectura", () => {
    expect(leerDestinoAjuste("version_nueva")).toBe("version_nueva");
    expect(leerDestinoAjuste("modificar_version")).toBe("modificar_version");
    for (const valor of [null, "", "lectura", "aprobar", 1]) expect(leerDestinoAjuste(valor)).toBe("lectura");
  });

  it("solo una versión pendiente se modifica; una aprobada pide crear otra", () => {
    expect(motivoNoModificable({ version: 3, estado: "pendiente" })).toBeNull();
    expect(motivoNoModificable({ version: 3, estado: "aprobada" })).toContain("La v3 está aprobada");
    expect(motivoNoModificable({ version: 2, estado: "validada_cliente" })).toContain("Crea una versión nueva");
  });

  it("para guardarlo en el patrón el mapeo debe ser válido y el encabezado traer rótulos", () => {
    expect(motivoNoVersionable(ING, specIng, ["Concepto", "Valor"])).toBeNull();
    expect(motivoNoVersionable(ING, specIng, ["Concepto", ""])).toContain("rótulos suficientes");
    expect(motivoNoVersionable(ING, { ...specIng, columnas: { valor: 2 } }, ["Concepto", "Valor"])).toContain("Falta la columna obligatoria");
  });

  it("la nota cuenta de dónde salió la versión", () => {
    expect(notaVersionDeCorreccion({ archivo: "ventas.xlsx", cliente: "ACME", periodo: "2026-09", versionBase: 2 }))
      .toBe("Desde «Corregir lectura» de ventas.xlsx (ACME, 2026-09): columnas de la v2 ajustadas.");
  });
});
