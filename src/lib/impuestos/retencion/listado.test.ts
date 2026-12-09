import { describe, expect, it } from "vitest";
import { cambiarFiltroPeriodoModulo, SIN_FILTRO_PERIODO_MODULO } from "@/lib/modulos/listado";
import {
  contarRevisionesPorEstado,
  estadoRevision,
  filtrarRevisiones,
  filtrarRevisionesPorPeriodo,
  opcionesPeriodoRevisiones,
  periodoDeRevision,
} from "./listado";

const REVISIONES = [
  { id: 1, nombreCliente: "Inversiones Peñalosa S.A.S.", nitCliente: "900111222", anio: 2026, estado: "en_proceso" },
  { id: 2, nombreCliente: "Inversiones Peñalosa S.A.S.", nitCliente: "900111222", anio: 2025, estado: "en_firme" },
  { id: 3, nombreCliente: "Comercial Andina Ltda", nitCliente: "800333444", anio: 2026, estado: "en_firme" },
];
const ids = (filas: { id: number }[]) => filas.map((f) => f.id);

describe("lista de revisiones de Retención", () => {
  it("busca por razón social sin importar tildes ni mayúsculas", () => {
    expect(ids(filtrarRevisiones(REVISIONES, "  peñalosa ", null))).toEqual([1, 2]);
    expect(ids(filtrarRevisiones(REVISIONES, "ANDINA", null))).toEqual([3]);
  });

  it("busca por NIT con o sin dígito de verificación, y por año", () => {
    expect(ids(filtrarRevisiones(REVISIONES, "800333444", null))).toEqual([3]);
    expect(ids(filtrarRevisiones(REVISIONES, "800.333.444-5", null))).toEqual([3]);
    expect(ids(filtrarRevisiones(REVISIONES, "2025", null))).toEqual([2]);
  });

  it("filtra por estado y lo combina con la búsqueda", () => {
    expect(ids(filtrarRevisiones(REVISIONES, "", "en_firme"))).toEqual([2, 3]);
    expect(ids(filtrarRevisiones(REVISIONES, "", "en_proceso"))).toEqual([1]);
    expect(ids(filtrarRevisiones(REVISIONES, "andina", "en_proceso"))).toEqual([]);
    expect(ids(filtrarRevisiones(REVISIONES, "", null))).toEqual([1, 2, 3]);
  });

  it("cuenta por estado, y lo que no está en firme se trabaja como en proceso", () => {
    expect(contarRevisionesPorEstado(REVISIONES)).toEqual({ en_proceso: 1, en_firme: 2 });
    expect(estadoRevision({ estado: "otro" })).toBe("en_proceso");
  });
});

describe("filtros por año y corte de la lista de revisiones", () => {
  const CORTES = [
    { id: 1, anio: 2026, mesCorte: 9 },
    { id: 2, anio: 2026, mesCorte: 12 },
    { id: 3, anio: 2025, mesCorte: 12 },
    { id: 4, anio: 2026, mesCorte: 9 },
  ];

  it("el corte de una revisión es su año y su mes, como los períodos de los módulos", () => {
    expect(periodoDeRevision({ anio: 2026, mesCorte: 9 })).toBe("2026-09");
    expect(periodoDeRevision({ anio: 2025, mesCorte: 12 })).toBe("2025-12");
  });

  it("filtra por año, por corte o por los dos, y sin filtro no quita nada", () => {
    expect(ids(filtrarRevisionesPorPeriodo(CORTES, SIN_FILTRO_PERIODO_MODULO))).toEqual([1, 2, 3, 4]);
    expect(ids(filtrarRevisionesPorPeriodo(CORTES, { anio: "2026", periodo: null }))).toEqual([1, 2, 4]);
    expect(ids(filtrarRevisionesPorPeriodo(CORTES, { anio: null, periodo: "2025-12" }))).toEqual([3]);
    expect(ids(filtrarRevisionesPorPeriodo(CORTES, { anio: "2026", periodo: "2026-09" }))).toEqual([1, 4]);
  });

  it("ofrece los años y los cortes sin repetir, del más reciente al más antiguo, rotulados como en la tabla", () => {
    expect(opcionesPeriodoRevisiones(CORTES, null)).toEqual({
      anios: ["2026", "2025"],
      cortes: [
        { valor: "2026-12", etiqueta: "Cierre · 31 de diciembre de 2026" },
        { valor: "2026-09", etiqueta: "Precierre · 30 de septiembre de 2026" },
        { valor: "2025-12", etiqueta: "Cierre · 31 de diciembre de 2025" },
      ],
    });
    expect(opcionesPeriodoRevisiones(CORTES, "2025").cortes.map((c) => c.valor)).toEqual(["2025-12"]);
  });

  it("al cambiar a otro año se suelta el corte de un año distinto", () => {
    expect(cambiarFiltroPeriodoModulo({ anio: "2026", periodo: "2026-09" }, { anio: "2025" })).toEqual({ anio: "2025", periodo: null });
    expect(cambiarFiltroPeriodoModulo({ anio: null, periodo: "2026-09" }, { anio: "2026" })).toEqual({ anio: "2026", periodo: "2026-09" });
    expect(cambiarFiltroPeriodoModulo({ anio: "2026", periodo: null }, { periodo: "2026-12" })).toEqual({ anio: "2026", periodo: "2026-12" });
  });
});
