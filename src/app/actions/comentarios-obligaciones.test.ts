import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  autorizar: vi.fn(),
  exigirAbierto: vi.fn(),
  encabezado: vi.fn(),
  detalle: vi.fn(),
  cliente: vi.fn(),
  anteriores: vi.fn(),
  anterior: vi.fn(),
  borrarVarios: vi.fn(),
  borrar: vi.fn(),
  crear: vi.fn(),
  auditoria: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 8, name: "Ana Staff" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: m.auditoria }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: (_c: string, e: unknown) => (e instanceof Error ? e.message : String(e)) }));
vi.mock("@/lib/conciliacion/verificar-bloqueo", () => ({
  autorizarComentarioAlertaModulo: m.autorizar,
  exigirPeriodoAbierto: m.exigirAbierto,
  respuestaPeriodoEnFirme: vi.fn(async () => null),
}));
vi.mock("@/lib/parametros/umbrales", () => ({ getUmbralesAlertas: vi.fn(async () => ({ tercero_naturaleza: 50_000 })) }));
vi.mock("@/lib/prisma", () => {
  const tx = {
    comentarioAlertaModulo: { findMany: m.anteriores, findUnique: m.anterior, deleteMany: m.borrarVarios, delete: m.borrar, createMany: m.crear },
  };
  return {
    default: {
      moduloDatoEncabezado: { findUnique: m.encabezado },
      moduloDatoDetalle: { findMany: m.detalle },
      client: { findUnique: m.cliente },
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});

import { guardarComentarioObligaciones, quitarComentarioObligacion } from "./comentarios-obligaciones";

const ENCABEZADO = { id: 74, clienteId: 5, moduloCodigo: "CAR", periodo: "2025-12", nombreCliente: "Cliente de prueba", fechaCorte: null, nivelSaldo: "documento", formatosCartera: null };
const COMENTARIO = "Se está validando con el cliente.";
const fila = (filaNum: number, nit: string, valor: number, vencimiento: string) =>
  ({ filaNum, valor, imputable: true, nitCanonico: nit, nivel: "documento", datos: { nit, nombre: `TERCERO ${nit}`, documento: `F-${filaNum}`, vencimiento } });

beforeEach(() => {
  vi.clearAllMocks();
  m.encabezado.mockResolvedValue(ENCABEZADO);
  m.autorizar.mockResolvedValue({ ok: true, userId: 8, role: "staff" });
  m.cliente.mockResolvedValue({ diasAlertaVencimiento: 90 });
  m.anteriores.mockResolvedValue([]);
  m.anterior.mockResolvedValue(null);
  m.detalle.mockResolvedValue([
    fila(2, "900000001", 500, "2025-06-30"),
    fila(3, "900000001", 100, "2025-07-31"),
    fila(4, "900000002", 300, "2025-08-31"),
    fila(5, "900000003", 900, "2025-11-30"), // 31 días: con 90 no alerta
  ]);
});

describe("guardarComentarioObligaciones", () => {
  it("pone el mismo comentario a los seleccionados y congela lo que tenía cada uno", async () => {
    const r = await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001", "900000002", "900000001"], comentario: `  ${COMENTARIO} ` });
    expect(r).toEqual({ ok: true, message: "Comentario guardado en 2 terceros." });
    expect(m.exigirAbierto).toHaveBeenCalledWith(expect.anything(), ENCABEZADO, expect.objectContaining({ enTransaccion: true }));
    const filas = m.crear.mock.calls[0][0].data;
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({ clienteId: 5, moduloCodigo: "CAR", periodo: "2025-12", tipo: "obligacion_vencida:900000001", comentario: COMENTARIO, referencias: 2, valor: 600, comentadoPor: "Ana Staff", comentadoPorId: 8 });
    expect(filas[1]).toMatchObject({ tipo: "obligacion_vencida:900000002", referencias: 1, valor: 300 });
    expect(m.borrarVarios).not.toHaveBeenCalled();
    expect(m.auditoria).toHaveBeenCalledTimes(1);
    expect(m.auditoria).toHaveBeenCalledWith(expect.objectContaining({ action: "COMENTÓ ALERTA", detail: expect.stringContaining("más de 90 días") }));
  });

  it("reemplaza los que ya tenían y deja el texto anterior en la auditoría", async () => {
    const creadoEn = new Date("2025-12-01T00:00:00Z");
    m.anteriores.mockResolvedValue([{ tipo: "obligacion_vencida:900000001", comentario: "Texto viejo", creadoEn }]);
    expect(await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001"], comentario: COMENTARIO })).toEqual({ ok: true, message: "Comentario actualizado." });
    expect(m.borrarVarios).toHaveBeenCalledWith({ where: { clienteId: 5, moduloCodigo: "CAR", periodo: "2025-12", tipo: { in: ["obligacion_vencida:900000001"] } } });
    expect(m.crear.mock.calls[0][0].data[0]).toMatchObject({ comentario: COMENTARIO, creadoEn });
    expect(m.auditoria).toHaveBeenCalledWith(expect.objectContaining({ action: "EDITÓ COMENTARIO DE ALERTA", detail: expect.stringContaining("antes: «Texto viejo»") }));
  });

  it("mide con los días de la ficha del cliente", async () => {
    expect((await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000003"], comentario: COMENTARIO }))?.message).toContain("ya no tiene");
    m.cliente.mockResolvedValue({ diasAlertaVencimiento: 30 });
    expect((await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000003"], comentario: COMENTARIO }))?.ok).toBe(true);
  });

  it("rechaza sin permiso, sin terceros, con un comentario corto o en otro módulo", async () => {
    m.autorizar.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });
    expect(await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001"], comentario: COMENTARIO })).toEqual({ ok: false, message: "Sin permiso." });
    expect((await guardarComentarioObligaciones({ encabezadoId: 74, claves: [], comentario: COMENTARIO }))?.ok).toBe(false);
    expect((await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001"], comentario: "corto" }))?.ok).toBe(false);
    m.encabezado.mockResolvedValueOnce({ ...ENCABEZADO, moduloCodigo: "INV" });
    expect((await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001"], comentario: COMENTARIO }))?.ok).toBe(false);
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("con la conciliación en firme no guarda ni quita", async () => {
    m.exigirAbierto.mockRejectedValue(new Error("La conciliación de este período está en firme."));
    expect(await guardarComentarioObligaciones({ encabezadoId: 74, claves: ["900000001"], comentario: COMENTARIO })).toMatchObject({ ok: false, message: expect.stringContaining("en firme") });
    expect(await quitarComentarioObligacion({ encabezadoId: 74, clave: "900000001" })).toMatchObject({ ok: false });
    expect(m.crear).not.toHaveBeenCalled();
    expect(m.borrar).not.toHaveBeenCalled();
    m.exigirAbierto.mockReset();
  });
});

describe("quitarComentarioObligacion", () => {
  it("quita el del tercero y lo audita con lo que decía", async () => {
    m.anterior.mockResolvedValue({ id: 33, comentario: "Texto viejo" });
    expect(await quitarComentarioObligacion({ encabezadoId: 74, clave: "900000001" })).toEqual({ ok: true, message: "Comentario retirado." });
    expect(m.borrar).toHaveBeenCalledWith({ where: { id: 33 } });
    expect(m.auditoria).toHaveBeenCalledWith(expect.objectContaining({ action: "QUITÓ COMENTARIO DE ALERTA", detail: expect.stringContaining("decía: «Texto viejo»") }));
  });

  it("si ya no existe, lo dice", async () => {
    expect((await quitarComentarioObligacion({ encabezadoId: 74, clave: "900000001" }))?.ok).toBe(false);
    expect(m.borrar).not.toHaveBeenCalled();
  });
});
