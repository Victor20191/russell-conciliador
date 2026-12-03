import { beforeEach, describe, expect, it, vi } from "vitest";

// Retirar un archivo de un cargue armado con varios, sobre una base en memoria.
type Detalle = { id: number; encabezadoId: number; filaNum: number; valor: number; imputable: boolean; nivel: string | null; datos: Record<string, unknown>; cuentaCliente: null; origenCartera: null };
type Rango = { gte?: number; lte?: number };

const m = vi.hoisted(() => ({
  permiso: vi.fn(), audit: vi.fn(), cierre: vi.fn(), candados: [] as string[],
  bd: {} as { encabezado: Record<string, unknown> | null; detalle: unknown[]; comentarios: Record<string, unknown>[]; originales: Record<string, unknown>[]; saldos: Record<string, unknown>[] },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: m.permiso }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 8, name: "Senior" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: m.audit }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: (_c: string, e: unknown) => (e instanceof Error ? e.message : String(e)), registrarError: vi.fn() }));
vi.mock("@/lib/storage/objetos", () => ({ almacenamientoDisponible: () => false, subirObjeto: vi.fn(), obtenerObjeto: vi.fn(), eliminarObjeto: vi.fn() }));
vi.mock("@/lib/modulos/patrones/servidor", () => ({ aplicativoConfirmadoDeCarga: vi.fn(), versionesPatronCandidatas: vi.fn() }));
vi.mock("@/lib/concurrency", async () => {
  const { default: prisma } = await import("@/lib/prisma");
  return {
    // Como la de verdad: si algo falla, no queda nada escrito.
    transaccionSerializable: async (fn: (tx: unknown) => unknown) => {
      const copia = structuredClone(m.bd);
      try {
        return await fn(prisma);
      } catch (e) {
        m.bd = copia;
        throw e;
      }
    },
    tomarCandadoTransaccion: vi.fn(async (_tx: unknown, clave: string) => { m.candados.push(clave); }),
  };
});
vi.mock("@/lib/prisma", () => {
  const enRango = (n: number, r: Rango = {}) => (r.gte == null || n >= r.gte) && (r.lte == null || n <= r.lte);
  const detalle = () => m.bd.detalle as Detalle[];
  const filtrar = (w: { encabezadoId: number; imputable?: boolean; filaNum?: Rango }) =>
    detalle().filter((d) => d.encabezadoId === w.encabezadoId && (w.imputable == null || d.imputable === w.imputable) && enRango(d.filaNum, w.filaNum));
  return { default: {
    moduloDatoEncabezado: {
      findUnique: vi.fn(async () => m.bd.encabezado && { ...m.bd.encabezado }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(m.bd.encabezado!, data); }),
    },
    moduloDatoDetalle: {
      findMany: vi.fn(async ({ where }: { where: { encabezadoId: number; imputable?: boolean } }) => filtrar(where).sort((a, b) => a.filaNum - b.filaNum)),
      deleteMany: vi.fn(async ({ where }: { where: { encabezadoId: number; imputable?: boolean; filaNum?: Rango } }) => {
        const fuera = new Set(filtrar(where).map((d) => d.id));
        m.bd.detalle = detalle().filter((d) => !fuera.has(d.id));
        return { count: fuera.size };
      }),
    },
    comment: {
      findMany: vi.fn(async () => m.bd.comentarios.filter((c) => String(c.anchor ?? "").startsWith("fila:"))),
      updateMany: vi.fn(async ({ where, data }: { where: { id: { in: number[] } }; data: Record<string, unknown> }) => {
        for (const c of m.bd.comentarios) if (where.id.in.includes(c.id as number)) Object.assign(c, data);
      }),
    },
    archivoOriginalModulo: {
      findUnique: vi.fn(async ({ where }: { where: { loteId: string } }) => m.bd.originales.find((o) => o.loteId === where.loteId) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const suyos = m.bd.originales.filter((o) => Object.entries(where).every(([k, v]) => o[k] === v));
        for (const o of suyos) Object.assign(o, data);
        return { count: suyos.length };
      }),
    },
    saldoTerceroModulo: {
      deleteMany: vi.fn(async () => { m.bd.saldos = []; }),
      createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => { m.bd.saldos.push(...data); }),
    },
    conciliacionModuloCierre: { findFirst: m.cierre },
  } };
});

import { retirarArchivoCargueModulo } from "./modulos-datos";

let siguienteId = 1;
const d = (filaNum: number, valor: number, extra: Partial<Detalle> = {}): Detalle => ({
  id: siguienteId++, encabezadoId: 7, filaNum, valor, imputable: true, nivel: null, datos: {}, cuentaCliente: null, origenCartera: null, ...extra,
});
const original = (loteId: string, esAnexo: boolean, patronVersionId: number) => ({
  loteId, esAnexo, encabezadoId: 7, estado: "cargado", tamanoBytes: 2048, origenExtraccion: "patron", patronVersionId, patronCoincidencia: 100, formatoManualId: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.candados.length = 0;
  m.permiso.mockResolvedValue({ ok: true });
  m.cierre.mockResolvedValue(null);
  m.bd = {
    // Tres archivos: facturas (2 filas), notas crédito (2) y facturas de agosto (1).
    encabezado: {
      id: 7, clienteId: 5, moduloCodigo: "ING", nombreCliente: "Cliente de prueba", periodo: "2026-08", version: 2, esOficial: true, estaCongelado: false,
      loteId: "l0", archivoNombre: "facturas.xlsx", hoja: "Ventas", filas: 5, total: 260, totalDeclarado: 260, archivosDelCargue: 3, archivosConTotal: 3,
      observaciones: "Nota mía.\nAnexo: notas.xlsx · hoja: NCP (+2 ítems) · Notas crédito · 2026-12-02 [lote:l1]\nAnexo: agosto.xlsx (+1 ítems) · Facturas · 2026-12-02 [lote:l2]",
      contenidoArchivos: [
        { loteId: "l0", archivo: "facturas.xlsx", contenido: "facturas", signoInvertido: false, filas: 2, total: 300 },
        { loteId: "l1", archivo: "notas.xlsx", contenido: "notas_credito", signoInvertido: true, filas: 2, total: -50 },
        { loteId: "l2", archivo: "agosto.xlsx", contenido: "facturas", signoInvertido: false, filas: 1, total: 10 },
      ],
      formatosCartera: null, nivelSaldo: null, trmCierre: null,
    },
    detalle: [d(4, 100), d(9, 200), d(10, -30), d(11, -20), d(12, 10)],
    comentarios: [{ id: 1, anchor: "fila:11" }, { id: 2, anchor: "fila:4" }, { id: 3, anchor: null }],
    originales: [original("l0", false, 4), original("l1", true, 3), original("l2", true, 5)],
    saldos: [],
  };
});

const retirar = (loteId: string | null, filas: number, archivos = 3) => retirarArchivoCargueModulo({ encabezadoId: 7, loteId, filas, archivos });
const numeros = () => (m.bd.detalle as Detalle[]).map((x) => x.filaNum);

describe("retirarArchivoCargueModulo", () => {
  it("un archivo agregado: salen sus filas y el cargue queda como si no se hubiera sumado", async () => {
    const r = await retirar("l1", 2);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("«notas.xlsx». El cargue queda con 2 archivos") });
    expect(numeros()).toEqual([4, 9, 12]);
    expect(m.bd.encabezado).toMatchObject({
      filas: 3, total: 310, loteId: "l0", archivoNombre: "facturas.xlsx", totalDeclarado: 310, archivosDelCargue: 2, archivosConTotal: 2,
      observaciones: "Nota mía.\nAnexo: agosto.xlsx (+1 ítems) · Facturas · 2026-12-02 [lote:l2]",
    });
    expect((m.bd.encabezado!.contenidoArchivos as { loteId: string }[]).map((c) => c.loteId)).toEqual(["l0", "l2"]);
    expect(m.bd.originales[1]).toMatchObject({ encabezadoId: null, estado: "cargue_eliminado" });
    expect(m.bd.originales[0]).toMatchObject({ encabezadoId: 7, estado: "cargado" });
    // El comentario de una fila retirada pasa a la conversación general; los demás no se tocan.
    expect(m.bd.comentarios.map((c) => c.anchor)).toEqual([null, "fila:4", null]);
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "RETIRÓ ARCHIVO DE UN CARGUE DE MÓDULO", detail: expect.stringContaining("−2 filas") }));
    expect(m.candados).toContain("modulo-cargue:5:ING:2026-08");
  });

  it("el principal: el primero de los agregados toma su lugar, con lo que se sabe de su lectura", async () => {
    expect(await retirar("l0", 2)).toMatchObject({ ok: true });
    expect(numeros()).toEqual([10, 11, 12]);
    expect(m.bd.encabezado).toMatchObject({
      filas: 3, total: -40, loteId: "l1", archivoNombre: "notas.xlsx", hoja: "NCP", patronVersionId: 3, archivoTam: "2 KB",
      observaciones: "Nota mía.\nAnexo: agosto.xlsx (+1 ítems) · Facturas · 2026-12-02 [lote:l2]",
    });
    expect(m.bd.originales.map((o) => [o.encabezadoId, o.esAnexo])).toEqual([[null, false], [7, false], [7, true]]);
    // Y después se puede retirar otro: los archivos se siguen reconociendo.
    expect(await retirar("l2", 1, 2)).toMatchObject({ ok: true });
    expect(numeros()).toEqual([10, 11]);
    expect(m.bd.encabezado).toMatchObject({ filas: 2, total: -50, observaciones: "Nota mía." });
  });

  it("Cuentas por Pagar: salen también sus cabeceras y el saldo por tercero se rehace", async () => {
    const doc = (filaNum: number, valor: number, nit: string, extra: Partial<Detalle> = {}) =>
      d(filaNum, valor, { nivel: "documento", datos: { nit, nombre: `T${nit}`, documento: `F${filaNum}`, total: valor }, ...extra });
    Object.assign(m.bd.encabezado!, { moduloCodigo: "CXP", contenidoArchivos: null, total: 260, trmCierre: 4000, nivelSaldo: "documento" });
    m.bd.detalle = [
      doc(4, 100, "900111222"), doc(9, 200, "900111222"),
      doc(10, -30, "800333444"), doc(11, -20, "800333444"), doc(12, 0, "800333444", { imputable: false }),
      doc(13, 10, "700555666"),
    ];
    expect(await retirar("l1", 2)).toMatchObject({ ok: true });
    expect(numeros()).toEqual([4, 9, 13]);
    expect(m.bd.saldos.filter((s) => s.origen === "imputable" || s.origen === "agregado").map((s) => Number(s.saldo)).filter((v) => v !== 0)).toEqual(expect.arrayContaining([300, 10]));
    expect(JSON.stringify(m.bd.saldos)).not.toContain("800333444");
    // Ninguna fila que quede está en divisa: la TRM ya no es de nadie.
    expect(m.bd.encabezado).toMatchObject({ trmCierre: null, total: 310 });
  });

  it.each([
    ["el cargue cambió (otras filas)", () => retirar("l1", 3), "cambió"],
    ["el cargue cambió (otro número de archivos)", () => retirar("l1", 2, 4), "cambió"],
    ["un archivo que ya no está", () => retirar("l9", 2), "cambió"],
    ["una entrada inválida", () => retirarArchivoCargueModulo({ encabezadoId: 7, loteId: "l1", filas: 2, archivos: 1 }), "Selecciona de nuevo"],
  ])("no retira nada: %s", async (_caso, accion, mensaje) => {
    expect(await accion()).toMatchObject({ ok: false, message: expect.stringContaining(mensaje) });
    expect(numeros()).toEqual([4, 9, 10, 11, 12]);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("sin certeza de qué filas son del archivo no retira nada", async () => {
    m.bd.encabezado!.total = 999;
    expect(await retirar("l1", 2)).toMatchObject({ ok: false, message: expect.stringContaining("certeza") });
    expect(numeros()).toHaveLength(5);
  });

  it("ni con la conciliación del período en firme, ni sobre una versión que no es la vigente", async () => {
    m.cierre.mockResolvedValueOnce({ id: 1, moduloCodigo: "ING", periodo: "2026-08", balancePeriodo: "x", balanceEncabezadoId: 1, moduloDatoEncabezadoId: 7, cerradoPor: "Gerente", cerradoEn: new Date(), cuentasRussell: [], cuentasRussell6: [] });
    expect(await retirar("l1", 2)).toMatchObject({ ok: false });
    m.bd.encabezado!.esOficial = false;
    expect(await retirar("l1", 2)).toMatchObject({ ok: false, message: expect.stringContaining("versión vigente") });
    expect(numeros()).toHaveLength(5);
  });

  it("exige el permiso de eliminar, también sobre el cliente del cargue", async () => {
    m.permiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });
    expect(await retirar("l1", 2)).toEqual({ ok: false, message: "Sin permiso." });
    m.permiso.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, message: "Fuera de tu cartera." });
    expect(await retirar("l1", 2)).toEqual({ ok: false, message: "Fuera de tu cartera." });
    expect(m.permiso).toHaveBeenLastCalledWith("modulos_datos:eliminar", { clientId: 5 });
    expect(numeros()).toHaveLength(5);
  });
});
