import { describe, expect, it } from "vitest";
import {
  DIAS_VALIDACION_USUARIO,
  ESTADOS_TICKET,
  etiquetaEstadoTicket,
  requiereSolucion,
  tonoEstadoTicket,
} from "./soporte-estados";
import {
  estadoTrasValidacion,
  inicioValidacion,
  NOTA_RESUELTO_SIN_VALIDACION,
  puedeValidarComoUsuario,
  validacionVencida,
  validarComentarioValidacion,
  venceValidacion,
} from "./soporte-validacion";

describe("estados de la mesa de ayuda", () => {
  it("siguen el orden del flujo, con «Reabierto» junto a «Abierto»", () => {
    expect(ESTADOS_TICKET).toEqual([
      "abierto",
      "reabierto",
      "en_evaluacion",
      "en_proceso",
      "validacion_usuario",
      "resuelto",
      "cerrado",
    ]);
    expect(etiquetaEstadoTicket("validacion_usuario")).toBe("Validación del usuario");
    expect(etiquetaEstadoTicket("reabierto")).toBe("Reabierto");
  });

  it("usan los colores de las alertas: azul claro espera, magenta exige corregir", () => {
    expect(tonoEstadoTicket("validacion_usuario")).toBe("info");
    expect(tonoEstadoTicket("reabierto")).toBe("err");
  });

  it("entregar a validación o resolver exigen la respuesta oficial; reabrir no", () => {
    expect(requiereSolucion("validacion_usuario")).toBe(true);
    expect(requiereSolucion("resuelto")).toBe(true);
    expect(requiereSolucion("reabierto")).toBe(false);
    expect(requiereSolucion("en_proceso")).toBe(false);
  });
});

describe("validación del usuario", () => {
  it("«Sí, funciona» resuelve y «No, sigue fallando» reabre", () => {
    expect(estadoTrasValidacion("funciona")).toBe("resuelto");
    expect(estadoTrasValidacion("no_funciona")).toBe("reabierto");
  });

  it("solo quien la reportó responde, y solo mientras está en validación", () => {
    const base = { status: "validacion_usuario", usuarioId: 3, creadoPorId: 3 };
    expect(puedeValidarComoUsuario(base)).toBe(true);
    expect(puedeValidarComoUsuario({ ...base, usuarioId: 4 })).toBe(false);
    expect(puedeValidarComoUsuario({ ...base, status: "resuelto" })).toBe(false);
    // Una novedad pública no tiene creador: nadie la valida en la plataforma.
    expect(puedeValidarComoUsuario({ ...base, creadoPorId: null })).toBe(false);
    expect(puedeValidarComoUsuario({ ...base, usuarioId: null })).toBe(false);
  });

  it("al reabrir exige contar qué pasó; al confirmar el comentario es opcional", () => {
    expect(validarComentarioValidacion("no_funciona", "  no  ").ok).toBe(false);
    expect(validarComentarioValidacion("no_funciona", "  Sigue saliendo en cero.  ")).toEqual({
      ok: true,
      comentario: "Sigue saliendo en cero.",
    });
    expect(validarComentarioValidacion("funciona", "")).toEqual({ ok: true, comentario: "" });
  });

  it("cuenta los días desde el ÚLTIMO paso a validación (si se reabrió y volvió, cuenta la vuelta)", () => {
    const primera = new Date("2026-12-01T15:00:00.000Z");
    const vuelta = new Date("2026-12-05T10:00:00.000Z");
    const eventos = [
      { newStatus: "validacion_usuario", createdAt: primera },
      { newStatus: "reabierto", createdAt: new Date("2026-12-02T09:00:00.000Z") },
      { newStatus: "validacion_usuario", createdAt: vuelta },
    ];
    const respaldo = new Date("2026-12-06T00:00:00.000Z");
    expect(inicioValidacion(eventos, respaldo)).toEqual(vuelta);
    // Sin hito registrado se usa la última modificación del ticket.
    expect(inicioValidacion([], respaldo)).toEqual(respaldo);
  });

  it(`vence a los ${DIAS_VALIDACION_USUARIO} días exactos`, () => {
    const inicio = new Date("2026-12-01T15:00:00.000Z");
    expect(venceValidacion(inicio)).toEqual(new Date("2026-12-08T15:00:00.000Z"));
    expect(validacionVencida(inicio, new Date("2026-12-08T14:59:59.999Z"))).toBe(false);
    expect(validacionVencida(inicio, new Date("2026-12-08T15:00:00.000Z"))).toBe(true);
  });

  it("la nota automática dice cuántos días pasaron", () => {
    expect(NOTA_RESUELTO_SIN_VALIDACION).toContain(`${DIAS_VALIDACION_USUARIO} días`);
  });
});
