import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { esErrorDisponibilidadIA, mensajeErrorIA, MENSAJE_IA_SIN_CREDITOS } from "./errores";

/** Error con la forma de los del SDK de Anthropic: `status` y el cuerpo en el mensaje. */
function errorApi(status: number, mensaje: string, nombre = "BadRequestError") {
  return Object.assign(new Error(`${status} {"type":"error","error":{"type":"invalid_request_error","message":"${mensaje}"}}`), { status, name: nombre });
}

describe("mensajeErrorIA", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dice que la cuenta de IA se quedó sin créditos, no que el archivo tiene mal formato", () => {
    const e = errorApi(400, "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
    expect(mensajeErrorIA("leerBalance", e)).toBe(MENSAJE_IA_SIN_CREDITOS);
    // No es una caída temporal del proveedor: esperar no lo arregla.
    expect(esErrorDisponibilidadIA(e)).toBe(false);
  });

  it("conserva los mensajes de los demás errores del proveedor", () => {
    expect(mensajeErrorIA("x", errorApi(429, "rate limited", "RateLimitError"))).toMatch(/saturado/);
    expect(mensajeErrorIA("x", errorApi(400, "messages: text content blocks must be non-empty"))).toBe(
      "No se pudo leer el archivo con IA. Revisa el formato del archivo o reintenta.",
    );
  });
});
