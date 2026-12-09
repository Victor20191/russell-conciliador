import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  messageCreate: vi.fn(),
  eventCreate: vi.fn(),
  logAudit: vi.fn(),
  registrarError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const cliente = {
    supportTicket: { findMany: mocks.findMany, updateMany: mocks.updateMany },
    supportTicketMessage: { create: mocks.messageCreate },
    supportTicketEvent: { create: mocks.eventCreate },
  };
  return { default: { ...cliente, $transaction: (fn: (tx: typeof cliente) => unknown) => fn(cliente) } };
});
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/errores", () => ({ registrarError: mocks.registrarError }));

import { resolverValidacionesVencidas } from "./soporte-validacion-servidor";
import { NOTA_RESUELTO_SIN_VALIDACION } from "./soporte-validacion";

const AHORA = new Date("2026-12-09T15:00:00.000Z");

const enValidacion = (id: number, desde: string) => ({
  id,
  code: `TKT-${id}`,
  updatedAt: new Date(desde),
  events: [{ newStatus: "validacion_usuario", createdAt: new Date(desde) }],
});

describe("resolverValidacionesVencidas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateMany.mockResolvedValue({ count: 1 });
  });

  it("da por resueltas solo las que cumplieron los 7 días, con nota, hito y auditoría de «Sistema»", async () => {
    mocks.findMany.mockResolvedValue([
      enValidacion(1, "2026-12-02T15:00:00.000Z"), // 7 días exactos
      enValidacion(2, "2026-12-03T09:00:00.000Z"), // le faltan horas
    ]);

    const r = await resolverValidacionesVencidas(AHORA);

    expect(r).toEqual({ revisadas: 2, resueltas: ["TKT-1"] });
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: 1, status: "validacion_usuario" },
      data: { status: "resuelto" },
    });
    expect(mocks.messageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ticketId: 1,
        authorId: null,
        authorName: "Plataforma",
        authorSide: "xentria",
        body: NOTA_RESUELTO_SIN_VALIDACION,
      }),
    });
    expect(mocks.eventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ ticketId: 1, previousStatus: "validacion_usuario", newStatus: "resuelto" }),
    });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({ user: "Sistema", entity: "TKT-1" }));
  });

  it("si otra llamada ya la resolvió, no duplica la nota ni el hito", async () => {
    mocks.findMany.mockResolvedValue([enValidacion(1, "2026-11-20T15:00:00.000Z")]);
    mocks.updateMany.mockResolvedValue({ count: 0 });

    const r = await resolverValidacionesVencidas(AHORA);

    expect(r.resueltas).toEqual([]);
    expect(mocks.messageCreate).not.toHaveBeenCalled();
    expect(mocks.eventCreate).not.toHaveBeenCalled();
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("sin hito registrado cuenta desde la última modificación", async () => {
    mocks.findMany.mockResolvedValue([{ ...enValidacion(3, "2026-11-30T15:00:00.000Z"), events: [] }]);
    expect((await resolverValidacionesVencidas(AHORA)).resueltas).toEqual(["TKT-3"]);
  });

  it("un fallo de la BD no tumba la pantalla que lo llamó", async () => {
    mocks.findMany.mockRejectedValue(new Error("caída"));
    expect(await resolverValidacionesVencidas(AHORA)).toEqual({ revisadas: 0, resueltas: [] });
    expect(mocks.registrarError).toHaveBeenCalledWith("resolverValidacionesVencidas", expect.any(Error));
  });
});
