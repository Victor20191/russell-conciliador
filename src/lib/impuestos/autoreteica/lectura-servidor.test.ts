// La llamada a la IA con la API simulada (`vi.mock`): nunca se llama a la API real.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lecturaDe, NEIVA_ENERO, NIT_FICTICIO_ICA, RAZON_SOCIAL_FICTICIA_ICA, reclasificar, SOPORTE_DE_PAGO } from "./__fixtures__/declaraciones-ica";
import type { ContextoControlesIca } from "./controles";

type Respuesta = { texto: string; stop_reason: string };
const mocks = vi.hoisted(() => ({
  respuestas: [] as (Respuesta | Error)[],
  llamadas: [] as { model: string; max_tokens: number; system: string; pedido: string; tipo: string }[],
  registrarError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/errores", () => ({ registrarError: mocks.registrarError }));
vi.mock("@/lib/ia/prompts", () => ({ getPromptContenido: vi.fn(async (clave: string) => `prompt de ${clave}`) }));
vi.mock("@/lib/ia/modelos", () => ({ MODELO_EXTRACCION_RAPIDA: "modelo-rapido" }));
vi.mock("@/lib/anthropic", () => ({
  MODELO_EXTRACCION: "modelo-capaz",
  conReintentoSinTemperatura: (llamar: (ajustes: object) => Promise<unknown>) => llamar({}),
  getAnthropic: async () => ({
    messages: {
      // Como el SDK: el texto de la respuesta pasa por el `parse` del formato pedido.
      parse: async (params: {
        model: string;
        max_tokens: number;
        system: string;
        messages: { content: { type: string; text?: string }[] }[];
        output_config: { format: { parse: (texto: string) => unknown } };
      }) => {
        const contenido = params.messages[0]!.content;
        mocks.llamadas.push({
          model: params.model,
          max_tokens: params.max_tokens,
          system: params.system,
          pedido: contenido.find((c) => c.type === "text")!.text!,
          tipo: contenido[0]!.type,
        });
        const r = mocks.respuestas.shift();
        if (!r) throw new Error("sin respuesta simulada");
        if (r instanceof Error) throw r;
        return { stop_reason: r.stop_reason, usage: { input_tokens: 100, output_tokens: 50 }, parsed_output: params.output_config.format.parse(r.texto) };
      },
    },
  }),
}));

import { leerDeclaracionIcaConIA, MAX_TOKENS_DECLARACION_ICA, motivoSinLectura, pedidoLecturaIca } from "./lectura-servidor";

const json = (x: unknown): Respuesta => ({ texto: JSON.stringify(x), stop_reason: "end_turn" });
const NEIVA_MAL = lecturaDe(NEIVA_ENERO); // la IA propone el 22 en 0: la suma no cuadra
const NEIVA_BIEN = lecturaDe(reclasificar(NEIVA_ENERO, { "19": "total_a_pagar", "22": "no_se_usa" }));
const PDF = { base64: "JVBERi0=", mime: "application/pdf" as const };
const PEDIDO = { municipio: "Neiva", departamento: "Huila", anio: 2026, periodicidad: "Mensual" };
const CTX: ContextoControlesIca = {
  nitCliente: NIT_FICTICIO_ICA,
  nombreCliente: RAZON_SOCIAL_FICTICIA_ICA,
  municipio: { nombre: "Neiva", departamento: "Huila" },
  anio: 2026,
  mesCorte: 12,
  periodicidadElegida: "Mensual",
  nombreArchivo: "neiva enero.pdf",
};

beforeEach(() => {
  mocks.respuestas = [];
  mocks.llamadas = [];
  mocks.registrarError.mockClear();
});

describe("leerDeclaracionIcaConIA", () => {
  it("con una buena lectura del modelo rápido no relee", async () => {
    mocks.respuestas.push(json(NEIVA_BIEN));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modelo).toBe("modelo-rapido");
    expect(r.evaluacion.suma).toMatchObject({ cuadra: true });
    expect(r.usos).toEqual([{ tipoOperacion: "lectura_declaracion_ica", modelo: "modelo-rapido", usage: { input_tokens: 100, output_tokens: 50 } }]);
    expect(mocks.llamadas).toHaveLength(1);
    expect(mocks.llamadas[0]).toMatchObject({ model: "modelo-rapido", max_tokens: MAX_TOKENS_DECLARACION_ICA, system: "prompt de declaracion_ica", tipo: "document" });
  });

  it("si la suma no cuadra, relee con el modelo capaz y se queda con la mejor", async () => {
    mocks.respuestas.push(json(NEIVA_MAL), json(NEIVA_BIEN));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(mocks.llamadas.map((l) => l.model)).toEqual(["modelo-rapido", "modelo-capaz"]);
    expect(r.ok && r.modelo).toBe("modelo-capaz");
    expect(r.usos).toHaveLength(2);
  });

  it("si la relectura no es mejor, conserva la primera", async () => {
    mocks.respuestas.push(json(NEIVA_MAL), json(SOPORTE_DE_PAGO));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r.ok && r.modelo).toBe("modelo-rapido");
  });

  it("un rechazo del rápido se relee; si el capaz también lo rechaza, queda el rechazo", async () => {
    mocks.respuestas.push(json(SOPORTE_DE_PAGO), json(SOPORTE_DE_PAGO));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(mocks.llamadas).toHaveLength(2);
    expect(r.ok && r.evaluacion.rechazo).toBe("Es un soporte de pago. Por ahora solo se cargan declaraciones.");
  });

  it("un NIT mal leído con la razón social del cliente se relee y gana la lectura con el NIT bueno", async () => {
    const mal = lecturaDe({ ...reclasificar(NEIVA_ENERO, { "19": "total_a_pagar", "22": "no_se_usa" }), nit: "900128456", dv: "" });
    mocks.respuestas.push(json(mal), json(NEIVA_BIEN));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r.ok && r.modelo).toBe("modelo-capaz");
    expect(r.ok && r.evaluacion.controles.map((c) => c.clave)).not.toContain("nit_distinto");
    // Si el capaz lee lo mismo, entra con el aviso en vez de rechazarse.
    mocks.respuestas.push(json(mal), json(mal));
    const igual = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(igual.ok && igual.evaluacion.rechazo).toBeNull();
    expect(igual.ok && igual.evaluacion.controles.map((c) => c.clave)).toContain("nit_distinto");
  });

  it("una respuesta cortada (max_tokens) no lanza: relee con el capaz", async () => {
    mocks.respuestas.push({ texto: JSON.stringify(NEIVA_BIEN).slice(0, 200), stop_reason: "max_tokens" }, json(NEIVA_BIEN));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r.ok && r.modelo).toBe("modelo-capaz");
  });

  it("si ninguno lee, «No se pudo leer» con el motivo del último, sin error crudo", async () => {
    mocks.respuestas.push({ texto: "{", stop_reason: "max_tokens" }, { texto: "", stop_reason: "refusal" });
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r).toMatchObject({ ok: false, motivo: "la IA no quiso leer el documento" });
    expect(r.usos).toHaveLength(2);
  });

  it("una salida que no cumple el esquema tampoco lanza", async () => {
    mocks.respuestas.push(json({ tipoDocumento: "factura" }), json({ declaraciones: 3 }));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r).toMatchObject({ ok: false, motivo: "la IA no devolvió la lectura en el formato esperado" });
  });

  it("si la relectura falla en la API, conserva la primera y registra el error", async () => {
    mocks.respuestas.push(json(NEIVA_MAL), new Error("529 overloaded"));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r.ok && r.modelo).toBe("modelo-rapido");
    expect(mocks.registrarError).toHaveBeenCalledTimes(1);
  });

  it("si la relectura falla en la API y la primera no leyó, queda su motivo y su consumo", async () => {
    mocks.respuestas.push({ texto: "{", stop_reason: "max_tokens" }, new Error("529 overloaded"));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX);
    expect(r).toMatchObject({ ok: false, motivo: "la declaración es demasiado larga para leerla de una vez" });
    expect(r.usos).toHaveLength(1);
    expect(mocks.registrarError).toHaveBeenCalledTimes(1);
  });

  it("un error de la API en la primera llamada sube (la acción lo traduce)", async () => {
    mocks.respuestas.push(new Error("401 invalid x-api-key"));
    await expect(leerDeclaracionIcaConIA(PDF, PEDIDO, CTX)).rejects.toThrow("401");
  });

  it("con soloCapaz lee una vez con el modelo capaz, aunque la suma no cuadre", async () => {
    mocks.respuestas.push(json(NEIVA_MAL));
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX, undefined, { soloCapaz: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modelo).toBe("modelo-capaz");
    expect(r.evaluacion.suma).toMatchObject({ cuadra: false });
    expect(mocks.llamadas.map((l) => l.model)).toEqual(["modelo-capaz"]);
    expect(r.usos.map((u) => u.modelo)).toEqual(["modelo-capaz"]);
  });

  it("con soloCapaz, si no lee, queda su motivo y su consumo", async () => {
    mocks.respuestas.push({ texto: "{", stop_reason: "max_tokens" });
    const r = await leerDeclaracionIcaConIA(PDF, PEDIDO, CTX, undefined, { soloCapaz: true });
    expect(r).toMatchObject({ ok: false, motivo: motivoSinLectura("max_tokens") });
    expect(r.usos).toHaveLength(1);
    expect(mocks.llamadas.map((l) => l.model)).toEqual(["modelo-capaz"]);
  });

  it("una imagen va como imagen", async () => {
    mocks.respuestas.push(json(NEIVA_BIEN));
    await leerDeclaracionIcaConIA({ base64: "iVBORw0=", mime: "image/png" }, PEDIDO, CTX);
    expect(mocks.llamadas[0]!.tipo).toBe("image");
  });
});

describe("el mensaje de usuario", () => {
  it("lleva el municipio, el año y la periodicidad, sin el NIT", () => {
    const pedido = pedidoLecturaIca(true, PEDIDO);
    expect(pedido).toContain("Neiva (Huila)");
    expect(pedido).toContain("2026");
    expect(pedido).toContain("mensual");
    expect(pedido).not.toContain(NIT_FICTICIO_ICA);
  });

  it("el motivo de una lectura sin resultado es legible", () => {
    expect(motivoSinLectura("max_tokens")).toBe("la declaración es demasiado larga para leerla de una vez");
    expect(motivoSinLectura("refusal")).toBe("la IA no quiso leer el documento");
    expect(motivoSinLectura("end_turn")).toBe("la IA no devolvió la lectura en el formato esperado");
  });
});
