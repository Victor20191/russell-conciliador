import { describe, expect, it } from "vitest";
import { mesFinalDePeriodo, periodoDesdeArchivo, periodoDesdeTexto, resolverPeriodoIca } from "./periodo";

describe("mesFinalDePeriodo", () => {
  it("el mes (mensual) o el último mes del bimestre", () => {
    expect(mesFinalDePeriodo(8, "Mensual")).toBe(8);
    expect(mesFinalDePeriodo(4, "Bimestral")).toBe(8);
    expect(mesFinalDePeriodo(1, "Bimestral")).toBe(2);
    expect(mesFinalDePeriodo(7, "Bimestral")).toBeNull();
    expect(mesFinalDePeriodo(13, "Mensual")).toBeNull();
    expect(mesFinalDePeriodo(0, "Mensual")).toBeNull();
  });
});

describe("periodoDesdeTexto (formas de la sección 4 del PROMPT)", () => {
  it.each([
    ["Bimestre: 1", null, 2, "Bimestral"],
    ["PERIODO: 01 MESES: ENERO - FEBRERO", null, 2, "Bimestral"],
    ["PERIODO: 04 MESES: JULIO - AGOSTO", null, 8, "Bimestral"],
    ["Julio-Agosto", null, 8, "Bimestral"],
    ["Bimestre declarado 4", null, 8, "Bimestral"],
    ["BM4", null, 8, "Bimestral"],
    ["BIM 3", null, 6, "Bimestral"],
    ["PERIODO ABRIL", null, 4, "Mensual"],
    ["PERIODO ENE", null, 1, "Mensual"],
    ["SEPTIEMBRE", null, 9, "Mensual"],
    ["Setiembre", null, 9, "Mensual"],
    ["MES 08", null, 8, "Mensual"],
    ["Bimestre agosto", null, 8, "Bimestral"],
  ] as const)("«%s» → mes final %s", (texto, ref, mesFinal, periodicidad) => {
    expect(periodoDesdeTexto(texto, ref)).toEqual({ mesFinal, periodicidad });
  });

  it("el lapso con el año da el mes final del período (sin decir la periodicidad)", () => {
    expect(periodoDesdeTexto("Periodo / Lapso declarado: 2026/02", null)).toEqual({ mesFinal: 2, periodicidad: null });
    expect(periodoDesdeTexto("2026-08", null)).toEqual({ mesFinal: 8, periodicidad: null });
    expect(periodoDesdeTexto("08/2026", null)).toEqual({ mesFinal: 8, periodicidad: null });
    expect(periodoDesdeTexto("2026/13", null)).toBeNull();
  });

  it("un número solo depende de la periodicidad de referencia", () => {
    expect(periodoDesdeTexto("PERIODO A DECLARAR 8", "Mensual")).toEqual({ mesFinal: 8, periodicidad: null });
    expect(periodoDesdeTexto("Periodo 04", "Bimestral")).toEqual({ mesFinal: 8, periodicidad: null });
    expect(periodoDesdeTexto("PERIODO A DECLARAR 8", "Bimestral")).toBeNull();
    expect(periodoDesdeTexto("PERIODO A DECLARAR 8", null)).toBeNull();
    expect(periodoDesdeTexto("PERIODO A DECLARAR 8", "Mensual", false)).toBeNull();
  });

  it("no adivina: una lista de casillas, meses que no son un bimestre o datos que se contradicen", () => {
    expect(periodoDesdeTexto("ENERO FEBRERO MARZO ABRIL MAYO JUNIO", null)).toBeNull();
    expect(periodoDesdeTexto("Enero - Marzo", null)).toBeNull();
    expect(periodoDesdeTexto("Febrero - Marzo", null)).toBeNull();
    expect(periodoDesdeTexto("Bimestre 4 · Marzo-Abril", null)).toBeNull();
    expect(periodoDesdeTexto("Bimestre 9", null)).toBeNull();
    expect(periodoDesdeTexto("", "Mensual")).toBeNull();
    expect(periodoDesdeTexto(null, "Mensual")).toBeNull();
  });
});

describe("periodoDesdeArchivo", () => {
  it("toma el período del nombre, sin números sueltos", () => {
    expect(periodoDesdeArchivo("Reteica Bim 4.pdf", null)).toEqual({ mesFinal: 8, periodicidad: "Bimestral" });
    expect(periodoDesdeArchivo("AUTO ICA AGOSTO.pdf", null)).toEqual({ mesFinal: 8, periodicidad: "Mensual" });
    expect(periodoDesdeArchivo("Declaracion Rete-Autoica BM4.pdf", null)).toEqual({ mesFinal: 8, periodicidad: "Bimestral" });
    expect(periodoDesdeArchivo("BIMESTRE 3 2026.pdf", null)).toEqual({ mesFinal: 6, periodicidad: "Bimestral" });
    expect(periodoDesdeArchivo("ICA 2026 08.pdf", "Mensual")).toBeNull();
    expect(periodoDesdeArchivo("escaneo.pdf", "Mensual")).toBeNull();
  });
});

describe("resolverPeriodoIca", () => {
  const base = { texto: null, numeroPropuesto: null, periodicidadLeida: null, periodicidadElegida: "Bimestral" as const, nombreArchivo: "declaracion.pdf" };

  it("manda el texto impreso; la periodicidad del formulario prevalece", () => {
    expect(resolverPeriodoIca({ ...base, texto: "Julio-Agosto", numeroPropuesto: "3", nombreArchivo: "BIM 2.pdf" })).toEqual({
      mesFinal: 8,
      periodicidad: "Bimestral",
      origen: "texto",
    });
    expect(resolverPeriodoIca({ ...base, texto: "PERIODO A DECLARAR 8", periodicidadLeida: "Mensual" })).toEqual({ mesFinal: 8, periodicidad: "Mensual", origen: "texto" });
  });

  it("sin texto usa el número que propuso la IA con la periodicidad elegida", () => {
    expect(resolverPeriodoIca({ ...base, numeroPropuesto: "4" })).toEqual({ mesFinal: 8, periodicidad: null, origen: "ia" });
  });

  it("al final, el nombre del archivo; si nada sirve, sin período", () => {
    expect(resolverPeriodoIca({ ...base, nombreArchivo: "Reteica Bim 4.pdf" })).toEqual({ mesFinal: 8, periodicidad: "Bimestral", origen: "archivo" });
    expect(resolverPeriodoIca(base)).toEqual({ mesFinal: null, periodicidad: null, origen: null });
  });
});
