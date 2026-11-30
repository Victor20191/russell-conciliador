import { describe, expect, it } from "vitest";
import { cargueUsoFormatoPropio, decidirFormatoCargue, usoFormatoPropioDelCargue } from "./formato-propio-desde-auditoria";

const confirmaciones = [
  { clientId: 58, detail: "2025-12 · v1 · 120 filas · total 4500 · formato propio: sumó un uso" },
  { clientId: 58, detail: "2025-12 · v2 · 118 filas · total 4400" },
  { clientId: 58, detail: "2026-01 · v1 · 90 filas · total 3000 · formato propio: reemplazó" },
  { clientId: 7, detail: "2025-12 · v3 · 10 filas · total 1 · formato propio: creó" },
];

describe("cargueUsoFormatoPropio", () => {
  it("encuentra la confirmación de ese período y versión que contó el formato", () => {
    expect(cargueUsoFormatoPropio({ clienteId: 58, periodo: "2025-12", version: 1 }, confirmaciones)).toBe(true);
    expect(cargueUsoFormatoPropio({ clienteId: 58, periodo: "2026-01", version: 1 }, confirmaciones)).toBe(true);
  });

  it("no la confunde con otra versión, otro cliente o una confirmación sin formato", () => {
    expect(cargueUsoFormatoPropio({ clienteId: 58, periodo: "2025-12", version: 2 }, confirmaciones)).toBe(false);
    expect(cargueUsoFormatoPropio({ clienteId: 58, periodo: "2025-12", version: 3 }, confirmaciones)).toBe(false);
    expect(cargueUsoFormatoPropio({ clienteId: 99, periodo: "2025-12", version: 1 }, confirmaciones)).toBe(false);
  });
});

describe("usoFormatoPropioDelCargue", () => {
  const antes = new Date("2026-09-15T12:00:00Z");
  const despues = new Date("2026-11-02T12:00:00Z");
  it("leído con el formato tal cual siempre cuenta", () => {
    expect(usoFormatoPropioDelCargue({ origen: "perfil", creadoEn: despues }, false)).toBe(true);
  });
  it("a mano: antes del 21/Oct cuenta (se guardaba al leer); después, solo si la confirmación lo anota", () => {
    expect(usoFormatoPropioDelCargue({ origen: "manual", creadoEn: antes }, false)).toBe(true);
    expect(usoFormatoPropioDelCargue({ origen: "manual", creadoEn: despues }, false)).toBe(false);
    expect(usoFormatoPropioDelCargue({ origen: "manual", creadoEn: despues }, true)).toBe(true);
  });
  it("otros orígenes no cuentan", () => {
    expect(usoFormatoPropioDelCargue({ origen: "patron", creadoEn: antes }, true)).toBe(false);
    expect(usoFormatoPropioDelCargue({ origen: "ia", creadoEn: antes }, false)).toBe(false);
  });
});

describe("decidirFormatoCargue", () => {
  it("asigna solo cuando el cliente tiene un único formato en el módulo", () => {
    expect(decidirFormatoCargue(true, [12])).toEqual({ tipo: "asignar", formatoId: 12 });
    expect(decidirFormatoCargue(true, [12, 13])).toEqual({ tipo: "varios_formatos", cuantos: 2 });
    expect(decidirFormatoCargue(true, [])).toEqual({ tipo: "sin_formato" });
    expect(decidirFormatoCargue(false, [12])).toEqual({ tipo: "sin_uso" });
  });
});
