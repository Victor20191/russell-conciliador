import { describe, expect, it } from "vitest";
import { usoDeFormatoPropio, type CargueConFormato } from "./uso-formato-propio";

const dia = (d: number) => new Date(Date.UTC(2026, 10, d));
const cargue = (id: number, periodo: string, version: number, formatoManualId: number | null, d: number, esOficial = true): CargueConFormato => ({
  id, periodo, version, esOficial, formatoManualId, creadoEn: dia(d), cargadoPor: "Yuli",
});

describe("usoDeFormatoPropio", () => {
  it("lista los cargues con este formato, del más reciente al más viejo, y dice si lo usa hoy", () => {
    const r = usoDeFormatoPropio(12, [
      cargue(1, "2025-12", 1, 12, 3, false),
      cargue(2, "2025-12", 2, 12, 10),
      cargue(3, "2026-01", 1, null, 5),
    ], []);
    expect(r.cargues.map((c) => [c.id, c.vigente])).toEqual([[2, true], [1, false]]);
    expect(r.loUsaHoy).toBe(true);
  });

  it("si el último cargue se leyó de otra forma, ya no lo usa hoy", () => {
    const r = usoDeFormatoPropio(12, [cargue(1, "2025-12", 1, 12, 3), cargue(2, "2026-01", 1, 13, 20)], []);
    expect(r.loUsaHoy).toBe(false);
    expect(r.cargues.map((c) => c.id)).toEqual([1]);
  });

  it("incluye los borradores leídos con este formato", () => {
    const r = usoDeFormatoPropio(12, [], [
      { loteId: "a", archivoNombre: "x.xlsx", creadoEn: dia(1), formatoUsadoId: 12 },
      { loteId: "b", archivoNombre: "y.xlsx", creadoEn: dia(2), formatoUsadoId: 9 },
    ]);
    expect(r.borradores.map((b) => b.loteId)).toEqual(["a"]);
    expect(r.loUsaHoy).toBe(false);
  });
});
