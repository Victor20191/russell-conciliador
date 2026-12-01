import { describe, expect, it } from "vitest";
import { MENSAJE_MAPEO_FORMATO_PROPIO, MENSAJE_SIN_FORMATO_PROPIO, mensajeSinPatron, rechazoFormatoPropio } from "./sin-patron";

describe("carga sin patrón ni formato propio", () => {
  it("sin patrón, la carga remite a «Patrones» y a un administrador", () => {
    const texto = mensajeSinPatron("SIESA");
    expect(texto).toContain("ningún patrón de SIESA");
    expect(texto).toContain("Un administrador debe crear el patrón en «Patrones»");
  });

  it("el administrador mapea con o sin formato guardado", () => {
    for (const sinFormato of [true, false]) {
      for (const hayFormato of [true, false]) {
        expect(rechazoFormatoPropio({ administra: true, sinFormato, hayFormato, mapeoCambiado: true })).toBeNull();
      }
    }
  });

  it("los demás leen con el formato guardado tal cual", () => {
    expect(rechazoFormatoPropio({ administra: false, sinFormato: false, hayFormato: true, mapeoCambiado: false })).toBeNull();
  });

  it("sin formato que coincida, quien no administra no sigue", () => {
    expect(rechazoFormatoPropio({ administra: false, sinFormato: false, hayFormato: false, mapeoCambiado: false })).toBe(MENSAJE_SIN_FORMATO_PROPIO);
  });

  it("quien no administra no cambia el mapeo ni lee sin el formato", () => {
    expect(rechazoFormatoPropio({ administra: false, sinFormato: false, hayFormato: true, mapeoCambiado: true })).toBe(MENSAJE_MAPEO_FORMATO_PROPIO);
    expect(rechazoFormatoPropio({ administra: false, sinFormato: true, hayFormato: false, mapeoCambiado: false })).toBe(MENSAJE_MAPEO_FORMATO_PROPIO);
  });
});
