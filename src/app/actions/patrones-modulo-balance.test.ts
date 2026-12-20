import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorizePermiso: vi.fn(), comparar: vi.fn(), registrarError: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: mocks.authorizePermiso }));
vi.mock("@/lib/rbac/contexto", () => ({ alcanceLecturaUsuario: vi.fn() }));
vi.mock("@/lib/modulos/patrones/edicion-version-servidor", () => ({ carguesDeVersion: vi.fn(), usoVersionParaEditar: vi.fn() }));
vi.mock("@/lib/modulos/patrones/comparacion-balance-servidor", () => ({ compararTotalConBalance: mocks.comparar }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 1, name: "Admin" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: () => "No se pudo completar.", registrarError: mocks.registrarError }));
vi.mock("@/lib/prisma", () => ({ default: {} }));

import { compararPruebaConBalance } from "./patrones-modulo";

const PEDIDO = { moduloCodigo: "CAR", clienteId: 7, periodo: "2026-09", total: 2_100_000, depreciacion: null };
const COMPARACION = { estado: "comparado", periodo: "2026-09", balance: "v2", coincide: true, lados: [] };

describe("compararPruebaConBalance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.comparar.mockResolvedValue(COMPARACION);
  });

  it("exige alcance sobre el cliente del balance, en lectura", async () => {
    expect(await compararPruebaConBalance(PEDIDO)).toEqual({ ok: true, comparacion: COMPARACION });
    expect(mocks.authorizePermiso).toHaveBeenCalledWith("perfiles_carga:administrar", { clientId: 7, modo: "lectura" });
    expect(mocks.comparar.mock.calls[0][0]).toMatchObject({ clienteId: 7, periodo: "2026-09", total: 2_100_000, depreciacion: null, descriptor: { codigo: "CAR" } });
  });
  it("sin permiso no consulta el balance", async () => {
    mocks.authorizePermiso.mockResolvedValue({ ok: false, message: "Sin acceso al cliente." });
    expect(await compararPruebaConBalance(PEDIDO)).toEqual({ ok: false, message: "Sin acceso al cliente." });
    expect(mocks.comparar).not.toHaveBeenCalled();
  });
  it.each([["2026-13"], ["2026-9"], [""]])("rechaza el mes «%s» antes de mirar permisos", async (periodo) => {
    expect(await compararPruebaConBalance({ ...PEDIDO, periodo })).toMatchObject({ ok: false });
    expect(mocks.authorizePermiso).not.toHaveBeenCalled();
  });
  it("Nómina no se compara por total", async () => {
    expect(await compararPruebaConBalance({ ...PEDIDO, moduloCodigo: "NOM" })).toMatchObject({ ok: false });
    expect(mocks.comparar).not.toHaveBeenCalled();
  });
});
