import { describe, expect, it } from "vitest";
import {
  digitoVencimientoIca,
  etiquetaPeriodoCalendarioIca,
  mesVencimientoIca,
  periodicidadDelPeriodoIca,
  periodosPlantillaIca,
  vencimientosDelClienteIca,
} from "./vencimientos";

describe("calendario de vencimientos de ICA", () => {
  it("el dígito es el último del NIT sin el de verificación", () => {
    expect(digitoVencimientoIca("811041214")).toBe(4);
    expect(digitoVencimientoIca("811.041.214-6")).toBe(4);
    expect(digitoVencimientoIca("900451220")).toBe(0);
    expect(digitoVencimientoIca("")).toBeNull();
  });

  it("nombra los períodos como la plantilla y deduce su periodicidad", () => {
    expect(etiquetaPeriodoCalendarioIca("Bimestral", 8)).toBe("Bimestre 04 · Julio-Agosto");
    expect(etiquetaPeriodoCalendarioIca("Mensual", 1)).toBe("Mes 01 · Enero");
    expect(periodosPlantillaIca()).toHaveLength(18);
    expect(periodicidadDelPeriodoIca("Bimestre 04 · Julio-Agosto")).toBe("Bimestral");
    expect(periodicidadDelPeriodoIca("Mes 08 · Agosto")).toBe("Mensual");
    expect(periodicidadDelPeriodoIca("Agosto")).toBe("Mensual");
    expect(periodicidadDelPeriodoIca("Julio-Agosto")).toBeNull();
    expect(periodicidadDelPeriodoIca("8")).toBeNull();
  });

  it("el mes de vencimiento es el que más se repite", () => {
    expect(mesVencimientoIca(["2026-03-10", "2026-03-24", "2026-04-01"])).toEqual({ anio: 2026, mes: 3 });
    expect(mesVencimientoIca([])).toBeNull();
  });

  it("el cliente toma la fecha de su dígito y de la periodicidad de cada municipio", () => {
    const calendario = [
      { municipioId: 1, periodicidad: "Bimestral", mesFinal: 2, digito: 4, fecha: "2026-03-13" },
      { municipioId: 1, periodicidad: "Bimestral", mesFinal: 2, digito: 5, fecha: "2026-03-16" },
      { municipioId: 1, periodicidad: "Mensual", mesFinal: 1, digito: 4, fecha: "2026-02-10" },
      { municipioId: 2, periodicidad: "Mensual", mesFinal: 1, digito: 4, fecha: "2026-02-12" },
    ];
    const cliente = { nit: "811041214", municipios: [{ municipioId: 1, periodicidad: "Bimestral" }, { municipioId: 2, periodicidad: "Mensual" }] };
    expect(vencimientosDelClienteIca(calendario, cliente)).toEqual([
      { municipioId: 1, mesFinal: 2, fecha: "2026-03-13" },
      { municipioId: 2, mesFinal: 1, fecha: "2026-02-12" },
    ]);
    expect(vencimientosDelClienteIca(calendario, { ...cliente, nit: "" })).toEqual([]);
  });
});
