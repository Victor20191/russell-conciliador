import { describe, expect, it } from "vitest";
import { leerRespuestasPrueba, RESPUESTAS_PRUEBA_INICIALES } from "./respuestas-carga-prueba";

describe("leerRespuestasPrueba", () => {
  it("toma lo válido y deja lo demás en lo habitual", () => {
    expect(leerRespuestasPrueba({ total: "si", celdaTotal: " M160 ", contenido: "devoluciones", signoNotasCredito: "positivo", signoVentas: "otro", mes: "2026-9", extra: 1 })).toEqual({
      ...RESPUESTAS_PRUEBA_INICIALES, total: "si", celdaTotal: "M160", contenido: "devoluciones", signoNotasCredito: "positivo",
    });
    expect(leerRespuestasPrueba({ contenido: "inventado" })).toEqual(RESPUESTAS_PRUEBA_INICIALES);
  });

  it("sin nada guardado es null", () => {
    for (const v of [null, undefined, "x", 3, []]) expect(leerRespuestasPrueba(v)).toBeNull();
  });
});
