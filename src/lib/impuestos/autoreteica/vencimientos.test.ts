import { describe, expect, it } from "vitest";
import {
  calendariosEmpezadosIca,
  digitoVencimientoIca,
  etiquetaPeriodoCalendarioIca,
  mesVencimientoIca,
  periodicidadDelPeriodoIca,
  periodosPlantillaIca,
  periodosSinCalendarioIca,
  vencimientosDelClienteIca,
} from "./vencimientos";

describe("períodos sin calendario", () => {
  const meses = (municipioId: number, lista: number[], anio = 2026) => lista.map((mesFinal) => ({ municipioId, periodicidad: "Mensual", anio, mesFinal }));
  // 2: a medias y sin clientes. 3: a medias, inactivo. 4: solo lo de otro año.
  const cargados = [
    { municipioId: 1, periodicidad: "Bimestral", anio: 2026, mesFinal: 2 },
    ...meses(2, [1, 2, 5, 6, 7, 8, 9, 10, 11, 12]),
    ...meses(3, [1]),
    ...meses(4, [1], 2025),
  ];
  const activos = new Set([1, 2, 4, 5]);
  const claves = (f: { municipioId: number; periodicidad: string; mesFinal: number }[]) => f.map((x) => `${x.municipioId} ${x.periodicidad} ${x.mesFinal}`);

  it("faltan los que usan los clientes, sin repetir el municipio", () => {
    const usos = [{ municipioId: 1, periodicidad: "Bimestral" }, { municipioId: 1, periodicidad: "Bimestral" }];
    expect(claves(periodosSinCalendarioIca(usos, cargados, 2026))).toEqual(["1 Bimestral 4", "1 Bimestral 6", "1 Bimestral 8", "1 Bimestral 10", "1 Bimestral 12"]);
  });

  it("faltan los huecos de un calendario empezado aunque ningún cliente lo use; no los de uno inactivo ni los de otro año", () => {
    const empezados = calendariosEmpezadosIca(cargados, 2026, activos).filter((c) => c.municipioId !== 1);
    expect(claves(periodosSinCalendarioIca(empezados, cargados, 2026))).toEqual(["2 Mensual 3", "2 Mensual 4"]);
  });

  it("el municipio con cliente y calendario empezado cuenta una vez", () => {
    const usos = [{ municipioId: 2, periodicidad: "Mensual" }];
    const esperados = [...usos, ...calendariosEmpezadosIca(cargados, 2026, new Set([2]))];
    expect(claves(periodosSinCalendarioIca(esperados, cargados, 2026))).toEqual(["2 Mensual 3", "2 Mensual 4"]);
  });
});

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
