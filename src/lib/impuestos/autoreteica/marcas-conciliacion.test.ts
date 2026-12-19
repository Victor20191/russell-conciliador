import { describe, expect, it } from "vitest";
import {
  claveMunicipioIca,
  cuentasExcluidasIca,
  exclusionesParaTraerIca,
  municipioDeClaveIca,
  periodoMarcasIca,
  valorarExclusionesIca,
  type ExclusionGuardadaIca,
} from "./marcas-conciliacion";

const exclusion = (numero: number, ...cuentas: string[]): ExclusionGuardadaIca => ({
  numero, nota: "No hace parte de la base", referenciaAnexo: null, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z", soportes: [], cuentas: cuentas.map((cuenta) => ({ cuenta, nombre: null })),
});
const ingresos = [{ codigo: "413501", valor: "900.10" }, { codigo: "421005", valor: "50.25" }, { codigo: "429505", valor: "-0.05" }];

describe("claves de las marcas de la conciliación", () => {
  it("la del municipio va y vuelve, y el período lleva el mes con dos cifras", () => {
    expect(municipioDeClaveIca(claveMunicipioIca(37))).toBe(37);
    for (const ajena of ["exclusion", "municipio:", "municipio:0", "municipio:3;4", "pago:2026-02"]) expect(municipioDeClaveIca(ajena)).toBeNull();
    expect(periodoMarcasIca({ anio: 2026, mesCorte: 8 })).toBe("2026-08");
  });
});

describe("cuentas excluidas", () => {
  it("valora cada exclusión con los ingresos de hoy; una cuenta que ya no viene vale cero", () => {
    const r = valorarExclusionesIca([exclusion(3, "429505", "421005"), exclusion(1, "428000")], ingresos);
    expect(r.map((e) => [e.numero, e.total])).toEqual([[1, "0.00"], [3, "50.20"]]);
    expect(r[1]!.cuentas.map((c) => [c.cuenta, c.valor])).toEqual([["421005", "50.25"], ["429505", "-0.05"]]);
  });

  it("del corte anterior trae solo las cuentas del auxiliar que faltan por excluir", () => {
    const actuales = [exclusion(1, "421005")];
    const traer = exclusionesParaTraerIca([exclusion(1, "421005", "429505"), exclusion(2, "428000")], ingresos, cuentasExcluidasIca(actuales));
    expect(traer.map((e) => e.cuentas.map((c) => c.cuenta))).toEqual([["429505"]]);
  });
});
