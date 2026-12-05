import { beforeEach, describe, expect, it, vi } from "vitest";

// Declarar qué trae un archivo ya cargado, sobre una base en memoria.
const m = vi.hoisted(() => ({
  permiso: vi.fn(), audit: vi.fn(), cierre: vi.fn(), candados: [] as string[],
  bd: {} as { encabezado: Record<string, unknown> | null; detalle: Record<string, unknown>[] },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: m.permiso }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 8, name: "Ana" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: m.audit }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: (_c: string, e: unknown) => (e instanceof Error ? e.message : String(e)), registrarError: vi.fn() }));
vi.mock("@/lib/concurrency", async () => {
  const { default: prisma } = await import("@/lib/prisma");
  return {
    transaccionSerializable: async (fn: (tx: unknown) => unknown) => fn(prisma),
    tomarCandadoTransaccion: vi.fn(async (_tx: unknown, clave: string) => { m.candados.push(clave); }),
  };
});
vi.mock("@/lib/prisma", () => ({ default: {
  moduloDatoEncabezado: {
    findUnique: vi.fn(async () => m.bd.encabezado && { ...m.bd.encabezado }),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(m.bd.encabezado!, data); }),
  },
  moduloDatoDetalle: { findMany: vi.fn(async () => m.bd.detalle) },
  conciliacionModuloCierre: { findFirst: m.cierre },
} }));

import { consultarQueTraeArchivo, declararQueTraeArchivo } from "./que-trae-archivo";

const fila = (filaNum: number, valor: number, datos: Record<string, unknown> = {}) => ({ filaNum, valor, nivel: null, nitCanonico: null, datos });
const declarar = (contenido: string, loteId: string | null = "l0") => declararQueTraeArchivo({ encabezadoId: 7, loteId, contenido });
const guardado = () => m.bd.encabezado!.contenidoArchivos as { loteId: string; contenido: string | null; posterior?: unknown }[] | null;

beforeEach(() => {
  vi.clearAllMocks();
  m.candados.length = 0;
  m.permiso.mockResolvedValue({ ok: true });
  m.cierre.mockResolvedValue(null);
  m.bd = {
    encabezado: {
      id: 7, clienteId: 5, moduloCodigo: "AFI", nombreCliente: "Cliente de prueba", periodo: "2025-12", version: 1, esOficial: true, estaCongelado: false,
      loteId: "l0", archivoNombre: "activos.xlsx", filas: 2, total: 300, observaciones: null, contenidoArchivos: null, formatosCartera: null,
    },
    detalle: [fila(4, 100, { depreciacion: 20 }), fila(5, 200)],
  };
});

describe("declarar qué trae un archivo ya cargado", () => {
  it("guarda el rótulo con quién lo declaró y lo deja en la auditoría", async () => {
    expect(await declarar("ambos")).toEqual({ ok: true, message: "«activos.xlsx» quedó declarado como costo y depreciación." });
    expect(guardado()).toEqual([
      { loteId: "l0", archivo: "activos.xlsx", contenido: "ambos", signoInvertido: false, filas: 2, total: 300, posterior: { por: "Ana", en: expect.any(String) } },
    ]);
    expect(m.candados).toContain("modulo-cargue:5:AFI:2025-12");
    expect(m.permiso).toHaveBeenCalledWith("modulos_datos:editar", { clientId: 5 });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "DECLARÓ QUÉ TRAE UN ARCHIVO DE UN CARGUE",
      detail: "AFI · 2025-12 · v1 · «activos.xlsx» · Costo y depreciación · no cambia filas ni totales",
    }));
  });

  it("la consulta marca lo que dicen sus filas y apaga lo que las contradice", async () => {
    const r = await consultarQueTraeArchivo({ encabezadoId: 7, loteId: "l0" });
    expect(r).toMatchObject({ ok: true, sugerida: "ambos", actual: null });
    expect(r.opciones?.map((o) => [o.id, o.motivo == null])).toEqual([["ambos", true], ["costo", false], ["depreciacion", false]]);
    expect(await declarar("depreciacion")).toMatchObject({ ok: false, message: expect.stringContaining("se cargaron como costo") });
    expect(guardado()).toBeNull();
  });

  it("lo declarado así se puede cambiar; lo que se respondió al cargar, no", async () => {
    m.bd.detalle = [fila(4, 100), fila(5, 200)];
    await declarar("ambos");
    expect(await declarar("costo")).toMatchObject({ ok: true });
    expect(guardado()![0].contenido).toBe("costo");
    expect(m.audit).toHaveBeenLastCalledWith(expect.objectContaining({ detail: expect.stringContaining("Solo costo (antes: Costo y depreciación)") }));
    m.bd.encabezado!.contenidoArchivos = [{ loteId: "l0", archivo: "activos.xlsx", contenido: "ambos", signoInvertido: false, filas: 2, total: 300 }];
    expect(await declarar("costo")).toMatchObject({ ok: false, message: expect.stringContaining("se registró al cargarlo («Costo y depreciación»)") });
  });

  it("un archivo agregado se declara aparte, con sus propias filas", async () => {
    Object.assign(m.bd.encabezado!, { filas: 3, total: 350, observaciones: "Anexo: dep.xlsx (+1 ítems) · 2026-12-03 [lote:l1]" });
    m.bd.detalle = [fila(4, 100), fila(5, 200), fila(6, 50, { _soloDepreciacion: 1 })];
    expect(await declarar("ambos", "l1")).toMatchObject({ ok: false });
    expect(await declarar("depreciacion", "l1")).toMatchObject({ ok: true });
    expect(guardado()!.map((e) => [e.loteId, e.contenido])).toEqual([["l0", null], ["l1", "depreciacion"]]);
    expect(await declarar("costo", "otro")).toMatchObject({ ok: false, message: expect.stringContaining("cambió desde que abriste") });
  });

  it("no se declara con la conciliación en firme, en otra versión, sin permiso o en un módulo que no lo pregunta", async () => {
    m.cierre.mockResolvedValue({ id: 1, estado: "firme", cerradoPor: "Camila", cerradoEn: new Date() });
    expect((await declarar("ambos")).ok).toBe(false);
    m.cierre.mockResolvedValue(null);
    m.bd.encabezado!.esOficial = false;
    expect(await declarar("ambos")).toMatchObject({ ok: false, message: expect.stringContaining("versión vigente") });
    m.bd.encabezado!.esOficial = true;
    m.bd.encabezado!.moduloCodigo = "INV";
    expect(await declarar("ambos")).toMatchObject({ ok: false, message: "Este módulo no pregunta qué trae el archivo." });
    m.bd.encabezado!.moduloCodigo = "AFI";
    m.permiso.mockResolvedValue({ ok: false, message: "Sin permiso" });
    expect(await declarar("ambos")).toEqual({ ok: false, message: "Sin permiso" });
    expect(guardado()).toBeNull();
  });
});
