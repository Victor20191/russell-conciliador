import { describe, expect, it } from "vitest";
import {
  nivelesDisponibles,
  parseAlcanceHomologacion,
  parseNivelGrupo,
  previaAlcanceHomologacion,
  resolverAlcanceHomologacion,
} from "./alcance-homologacion";

const CONTEXTO = { detalleId: 41, encabezadoId: 7, cuenta6: "112005", cuenta8: "11200501" };

describe("alcance de la homologación manual", () => {
  it("rechaza una acción que no confirmó el alcance", () => {
    expect(parseAlcanceHomologacion(undefined)).toBeNull();
    expect(parseAlcanceHomologacion("todas")).toBeNull();
  });

  it("limita la opción individual al detalle seleccionado y la memoriza como excepción de esa cuenta", () => {
    const alcance = parseAlcanceHomologacion("solo");
    expect(alcance).toBe("solo");
    expect(resolverAlcanceHomologacion(alcance!, CONTEXTO)).toEqual({
      prefijo: null,
      filtroDetalle: { id: 41 },
      filtroTercero: { cuenta8: "11200501" },
      memoriaCliente: { codigo: "11200501", origen: "manual_cuenta", propagaGrupo: false },
    });
  });

  it("conserva para la opción grupal el filtro histórico y la regla de grupo del cliente", () => {
    const alcance = parseAlcanceHomologacion("grupo");
    expect(alcance).toBe("grupo");
    expect(resolverAlcanceHomologacion(alcance!, CONTEXTO)).toEqual({
      prefijo: "112005",
      filtroDetalle: { encabezadoId: 7, cuenta6: "112005" },
      filtroTercero: { cuenta6: "112005" },
      memoriaCliente: { codigo: "112005", origen: "manual", propagaGrupo: true },
    });
  });

  it("con nivel 2 o 4 toma el prefijo de la cuenta y lo memoriza como regla de nivel", () => {
    const laminaire = { detalleId: 9, encabezadoId: 3, cuenta6: "740548", cuenta8: "74054810" };
    expect(resolverAlcanceHomologacion("grupo", laminaire, 2)).toEqual({
      prefijo: "74",
      filtroDetalle: { encabezadoId: 3, cuenta8: { startsWith: "74" } },
      filtroTercero: { cuenta8: { startsWith: "74" } },
      memoriaCliente: { codigo: "74", origen: "manual_nivel", propagaGrupo: true },
    });
    expect(resolverAlcanceHomologacion("grupo", laminaire, 4).memoriaCliente.codigo).toBe("7405");
    // «Solo esta cuenta» ignora el nivel.
    expect(resolverAlcanceHomologacion("solo", laminaire, 2).memoriaCliente.codigo).toBe("74054810");
  });

  it("sin nivel es el grupo de 6 y un nivel inválido se rechaza", () => {
    expect(parseNivelGrupo(null)).toBe(6);
    expect(parseNivelGrupo("")).toBe(6);
    expect(parseNivelGrupo("2")).toBe(2);
    expect(parseNivelGrupo("4")).toBe(4);
    expect(parseNivelGrupo("1")).toBeNull();
    expect(parseNivelGrupo("8")).toBeNull();
  });

  it("ofrece solo los prefijos más cortos que la cuenta (y el grupo de 6 si lo tiene)", () => {
    expect(nivelesDisponibles("74054810")).toEqual([2, 4, 6]);
    expect(nivelesDisponibles("740548")).toEqual([2, 4, 6]);
    expect(nivelesDisponibles("7405")).toEqual([2]);
    expect(nivelesDisponibles("74051")).toEqual([2, 4]);
  });
});

describe("vista previa del alcance", () => {
  it("cuenta las cuentas del prefijo, las que cambian y las que traían 100 %", () => {
    const hojas = [
      { code: "74053305", name: "INTERESES SOBRE LAS CESANTIAS", std: "720530", coincidencia: 90 },
      { code: "74053905", name: "VACACIONES", std: "720539", coincidencia: 100 },
      { code: "74054810", name: "AUXILIO VACACIONES", std: "740505", coincidencia: 100 },
      { code: "74056105", name: "INDEMNIZACION", std: null, coincidencia: null },
      { code: "73053005", name: "OTRA", std: "730530", coincidencia: 90 },
    ];
    const previa = previaAlcanceHomologacion(hojas, "74", "740505");
    expect(previa.cuentas).toBe(4);
    expect(previa.yaEstaban).toBe(1);
    expect(previa.cambian.map((c) => c.code)).toEqual(["74053305", "74053905", "74056105"]);
    expect(previa.alCien).toBe(1);
  });
});
