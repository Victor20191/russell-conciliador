import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ permiso: vi.fn(), alcance: vi.fn(), declaraciones: vi.fn(), cargues: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: m.permiso }));
vi.mock("@/lib/rbac/contexto", () => ({ alcanceLecturaUsuario: m.alcance }));
vi.mock("@/lib/errores", () => ({ registrarError: vi.fn() }));
vi.mock("@/lib/parametros/umbrales", () => ({ getUmbralesAlertas: vi.fn() }));
vi.mock("./lista-declaraciones", () => ({ ListaDeclaraciones: () => null }));
vi.mock("@/lib/prisma", () => ({ default: {
  declaracionSinCatalogoNomina: { findMany: m.declaraciones },
  client: { findMany: async () => [{ id: 12, name: "ACME" }] },
  moduloDatoEncabezado: { findMany: m.cargues },
} }));
import DeclaracionesPorAprobar from "./declaraciones-por-aprobar";

const fila = (id: number, clienteId: number) => ({
  id, clienteId, justificacion: "Liquida a mano.", estado: "pendiente", declaradoPor: "Ana", declaradoPorId: 7, declaradoEn: new Date("2026-12-03T15:00:00Z"),
  resueltoPor: null, resueltoEn: null, notaResolucion: null, vigenteDesde: null, vigenteHasta: null,
});
beforeEach(() => {
  vi.resetAllMocks();
  m.permiso.mockResolvedValue({ ok: true });
  m.alcance.mockResolvedValue({ todos: false, clientIds: [12] });
  m.declaraciones.mockResolvedValue([fila(1, 12), fila(2, 99)]);
  m.cargues.mockResolvedValue([{ id: 152, clienteId: 12 }]);
});

describe("Inicio: declaraciones por aprobar", () => {
  it("quien no aprueba no consulta nada", async () => {
    m.permiso.mockResolvedValue({ ok: false });
    expect(await DeclaracionesPorAprobar()).toBeNull();
    expect(m.declaraciones).not.toHaveBeenCalled();
  });
  it("solo las de su cartera, con el enlace a la Nómina del cliente", async () => {
    const el = await DeclaracionesPorAprobar();
    expect(m.declaraciones.mock.calls[0][0].where).toEqual({ estado: "pendiente", clienteId: { in: [12] } });
    expect(el!.props.filas).toMatchObject([{ cliente: "ACME", cargueId: 152, declaracion: { id: 1 } }]);
  });
  it("sin cartera no hay lista; los administradores ven todas", async () => {
    m.alcance.mockResolvedValue({ todos: false, clientIds: [] });
    expect(await DeclaracionesPorAprobar()).toBeNull();
    expect(m.declaraciones).not.toHaveBeenCalled();
    m.alcance.mockResolvedValue({ todos: true });
    await DeclaracionesPorAprobar();
    expect(m.declaraciones.mock.calls[0][0].where).toEqual({ estado: "pendiente" });
  });
  it("sin pendientes, o si la lectura falla, Inicio abre sin la lista", async () => {
    m.declaraciones.mockResolvedValueOnce([]);
    expect(await DeclaracionesPorAprobar()).toBeNull();
    m.declaraciones.mockRejectedValueOnce(new Error("bd"));
    expect(await DeclaracionesPorAprobar()).toBeNull();
  });
});
