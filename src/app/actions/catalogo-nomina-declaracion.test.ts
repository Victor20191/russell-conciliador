import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  authorizePermiso: vi.fn(),
  comentar: vi.fn(),
  create: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  createMany: vi.fn(),
  logAudit: vi.fn(),
  destinatarios: vi.fn(),
  declaraciones: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: {
    client: { findUnique: vi.fn(async () => ({ name: "ACME" })) },
    declaracionSinCatalogoNomina: { create: m.create, findUnique: m.findUnique, updateMany: m.updateMany },
    notification: { createMany: m.createMany },
  },
}));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 7, name: "Ana" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: m.logAudit }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: m.authorizePermiso }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: () => "error", registrarError: vi.fn() }));
vi.mock("@/lib/conciliacion/verificar-bloqueo", () => ({ autorizarComentarioAlertaModulo: m.comentar }));
vi.mock("@/lib/correo/destinatarios", () => ({ usuariosDestinatariosAviso: m.destinatarios }));
vi.mock("@/lib/modulos/nomina/catalogo-conceptos-servidor", () => ({ conceptosDelCatalogo: vi.fn(), declaracionesSinCatalogo: m.declaraciones }));

import { declararSinCatalogoNomina, resolverDeclaracionCatalogo, retirarDeclaracionCatalogo } from "./catalogo-nomina-declaracion";

const JUSTIFICACION = "El cliente liquida la nómina a mano.";
const fila = { id: 3, clienteId: 9, justificacion: JUSTIFICACION, estado: "pendiente", declaradoPorId: 7 };

beforeEach(() => {
  vi.clearAllMocks();
  m.comentar.mockResolvedValue({ ok: true, userId: 7 });
  m.authorizePermiso.mockResolvedValue({ ok: true, userId: 8 });
  m.findUnique.mockResolvedValue(fila);
  m.updateMany.mockResolvedValue({ count: 1 });
  m.destinatarios.mockResolvedValue([{ id: 8 }]);
  m.declaraciones.mockResolvedValue([]);
});

describe("declaración «el cliente no tiene catálogo»", () => {
  it("exige justificación y asignación al cliente", async () => {
    expect((await declararSinCatalogoNomina({ clienteId: 9, justificacion: "  corta  " })).ok).toBe(false);
    m.comentar.mockResolvedValue({ ok: false, message: "No asignado." });
    expect((await declararSinCatalogoNomina({ clienteId: 9, justificacion: JUSTIFICACION })).ok).toBe(false);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("queda por aprobar y avisa a quien la aprueba", async () => {
    expect((await declararSinCatalogoNomina({ clienteId: 9, justificacion: JUSTIFICACION })).ok).toBe(true);
    expect(m.destinatarios).toHaveBeenCalledWith(expect.objectContaining({ clienteId: 9, permiso: "clientes:configurar" }));
    expect(m.createMany).toHaveBeenCalledOnce();
  });

  it("una segunda por aprobar se rechaza", async () => {
    m.create.mockRejectedValueOnce({ code: "P2002" });
    expect((await declararSinCatalogoNomina({ clienteId: 9, justificacion: JUSTIFICACION })).message).toMatch(/ya tiene una declaración/);
  });

  it("con la aprobación dada no se declara otra vez: es una sola por cliente", async () => {
    m.declaraciones.mockResolvedValue([{ id: 2, estado: "aprobada", vigenteDesde: "2026-08-01" }]);
    const r = await declararSinCatalogoNomina({ clienteId: 9, justificacion: JUSTIFICACION });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Ya está aprobado/);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("solo aprueba quien configura el cliente; aprobar fija desde cuándo, sin vencimiento", async () => {
    m.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "no" });
    expect((await resolverDeclaracionCatalogo({ id: 3, decision: "aprobar" })).ok).toBe(false);
    expect(m.updateMany).not.toHaveBeenCalled();

    expect((await resolverDeclaracionCatalogo({ id: 3, decision: "aprobar" })).ok).toBe(true);
    expect(m.authorizePermiso).toHaveBeenCalledWith("clientes:configurar", { clientId: 9, modo: "lectura" });
    const { where, data } = m.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: 3, estado: "pendiente" });
    expect(data.estado).toBe("aprobada");
    expect(data.vigenteDesde).toBeInstanceOf(Date);
    expect(data).not.toHaveProperty("vigenteHasta");
  });

  it("rechazar exige el porqué y no deja vigencia", async () => {
    expect((await resolverDeclaracionCatalogo({ id: 3, decision: "rechazar" })).ok).toBe(false);
    await resolverDeclaracionCatalogo({ id: 3, decision: "rechazar", nota: "Sí tiene catálogo, pídelo." });
    expect(m.updateMany.mock.calls[0][0].data).not.toHaveProperty("vigenteDesde");
  });

  it("quien la declaró retira la pendiente, no la aprobada", async () => {
    m.authorizePermiso.mockResolvedValue({ ok: false, message: "no" });
    expect((await retirarDeclaracionCatalogo({ id: 3 })).ok).toBe(true);
    m.findUnique.mockResolvedValue({ ...fila, estado: "aprobada" });
    expect((await retirarDeclaracionCatalogo({ id: 3 })).ok).toBe(false);
    m.findUnique.mockResolvedValue({ ...fila, declaradoPorId: 99 });
    expect((await retirarDeclaracionCatalogo({ id: 3 })).ok).toBe(false);
  });
});
