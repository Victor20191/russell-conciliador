// «Corregir lectura» de un borrador: se vuelve a analizar y a leer el original que el borrador ya
// conservó, sin subirlo otra vez, y el borrador nuevo reemplaza al anterior en la misma transacción.
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorizePermiso: vi.fn(),
  getCurrentUser: vi.fn(),
  clientFindUnique: vi.fn(),
  loteFindUnique: vi.fn(),
  loteDeleteMany: vi.fn(),
  stagingDeleteMany: vi.fn(),
  commentDeleteMany: vi.fn(),
  commentCount: vi.fn(),
  originalFindUnique: vi.fn(),
  originalCreate: vi.fn(),
  originalUpdateMany: vi.fn(),
  versionFindUnique: vi.fn(),
  erpProcesoFindFirst: vi.fn(),
  encabezadoFindUnique: vi.fn(),
  transaction: vi.fn(),
  subirObjeto: vi.fn(),
  obtenerObjeto: vi.fn(),
  ingerir: vi.fn(),
  aplicativoConfirmadoDeCarga: vi.fn(),
  exigirPeriodoAbierto: vi.fn(),
}));

vi.mock("@/lib/modulos/patrones/servidor", () => ({
  aplicativoConfirmadoDeCarga: mocks.aplicativoConfirmadoDeCarga,
  versionesPatronCandidatas: vi.fn(async () => ({ versiones: [], total: 0 })),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: mocks.authorizePermiso }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/errores", () => ({
  mensajeErrorBD: (_contexto: string, error: unknown) => error instanceof Error ? error.message : String(error),
  registrarError: vi.fn(),
}));
vi.mock("@/lib/conciliacion/verificar-bloqueo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conciliacion/verificar-bloqueo")>()),
  exigirPeriodoAbierto: mocks.exigirPeriodoAbierto,
}));
vi.mock("@/lib/storage/objetos", () => ({
  almacenamientoDisponible: () => true,
  subirObjeto: mocks.subirObjeto,
  obtenerObjeto: mocks.obtenerObjeto,
  eliminarObjeto: vi.fn(),
}));
vi.mock("@/lib/balance/extraccion/ingesta", () => ({ ingerir: mocks.ingerir, leerCeldaFisicaArchivo: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  const cliente = {
    client: { findUnique: mocks.clientFindUnique },
    moduloImportacionLote: { findUnique: mocks.loteFindUnique, deleteMany: mocks.loteDeleteMany },
    moduloImportacionStaging: { deleteMany: mocks.stagingDeleteMany },
    comment: { deleteMany: mocks.commentDeleteMany, count: mocks.commentCount },
    archivoOriginalModulo: { findUnique: mocks.originalFindUnique, create: mocks.originalCreate, updateMany: mocks.originalUpdateMany },
    versionPatronArchivoModulo: { findUnique: mocks.versionFindUnique },
    clientErpProcess: { findFirst: mocks.erpProcesoFindFirst },
    moduloDatoEncabezado: { findUnique: mocks.encabezadoFindUnique },
    $transaction: mocks.transaction,
  };
  return { default: cliente };
});

import {
  analizarArchivoModulo,
  descartarBorradorModulo,
  leerDatosModulo,
  prepararCorreccionLecturaModulo,
} from "./modulos-datos";

const BYTES = new Uint8Array([80, 75, 3, 4, 0, 255, 10]);
const SHA = createHash("sha256").update(BYTES).digest("hex");
const LOTE = "9b4e5d99-b1b2-4b1d-a231-2d1f47f27ec2";

const originalDelBorrador = {
  clienteId: 17,
  moduloCodigo: "CXP",
  nombreArchivo: "CXPEdades.xls",
  tipoContenido: "application/vnd.ms-excel",
  tamanoBytes: BYTES.byteLength,
  huellaSha256: SHA,
  claveObjeto: `modulos/cxp/17/${LOTE}/CXPEdades.xls`,
  disponible: true,
  estado: "borrador",
};

function formulario(campos: Record<string, string>): FormData {
  const datos = new FormData();
  datos.set("moduloCodigo", "CXP");
  datos.set("clienteId", "17");
  datos.set("erpId", "3");
  for (const [k, v] of Object.entries(campos)) datos.set(k, v);
  return datos;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorizePermiso.mockResolvedValue({ ok: true });
  mocks.getCurrentUser.mockResolvedValue({ id: 9, name: "Analista" });
  mocks.clientFindUnique.mockResolvedValue({ name: "Cliente prueba", nit: "900123456" });
  mocks.aplicativoConfirmadoDeCarga.mockResolvedValue({ ok: true, aplicativo: { id: 3, code: "SIESA", name: "SIESA", manual: false } });
  mocks.loteFindUnique.mockResolvedValue({ id: 41, clienteId: 17, moduloCodigo: "CXP" });
  mocks.originalFindUnique.mockResolvedValue(originalDelBorrador);
  mocks.obtenerObjeto.mockResolvedValue({ cuerpo: BYTES, contentType: "application/vnd.ms-excel" });
  mocks.originalUpdateMany.mockResolvedValue({ count: 1 });
  mocks.originalCreate.mockResolvedValue({});
  mocks.subirObjeto.mockResolvedValue(undefined);
  mocks.ingerir.mockRejectedValue(new Error("XLS corrupto"));
  mocks.exigirPeriodoAbierto.mockResolvedValue(undefined);
});

describe("analizarArchivoModulo · corregir lectura", () => {
  it("analiza el original del borrador sin registrar ni subir nada", async () => {
    const r = await analizarArchivoModulo(formulario({ corrigeLoteId: LOTE }));

    expect(mocks.obtenerObjeto).toHaveBeenCalledWith(originalDelBorrador.claveObjeto);
    expect(mocks.ingerir.mock.calls[0][1]).toBe("CXPEdades.xls");
    expect(mocks.originalCreate).not.toHaveBeenCalled();
    expect(mocks.originalUpdateMany).not.toHaveBeenCalled();
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
    // Si el archivo no se puede leer, el borrador sigue intacto: no se marca como no procesable.
    expect(r).toMatchObject({ ok: false, recepcionLoteId: LOTE });
    expect(r.message).not.toContain("Bitácora");
  });

  it("no corrige el borrador de otro cliente", async () => {
    mocks.loteFindUnique.mockResolvedValue({ id: 41, clienteId: 99, moduloCodigo: "CXP" });
    const r = await analizarArchivoModulo(formulario({ corrigeLoteId: LOTE }));
    expect(r.ok).toBe(false);
    expect(r.message).toContain("ya no existe");
    expect(mocks.obtenerObjeto).not.toHaveBeenCalled();
  });

  it("sin archivo y sin borrador que corregir, pide el archivo", async () => {
    const r = await analizarArchivoModulo(formulario({}));
    expect(r).toEqual({ ok: false, message: "Adjunta el archivo del módulo." });
  });
});

describe("leerDatosModulo · corregir lectura", () => {
  it("el borrador nuevo nace con su propio original, copia del que conservó el borrador", async () => {
    const r = await leerDatosModulo(undefined, formulario({ reemplazaLoteId: LOTE }));

    const creado = mocks.originalCreate.mock.calls[0][0].data;
    expect(creado.loteId).not.toBe(LOTE);
    expect(creado).toMatchObject({ nombreArchivo: "CXPEdades.xls", tamanoBytes: BYTES.byteLength, huellaSha256: SHA, clienteId: 17 });
    const subida = mocks.subirObjeto.mock.calls[0][0];
    expect(subida.cuerpo).toEqual(BYTES);
    expect(subida.key).toContain(creado.loteId);
    // La lectura falló: el borrador que se corregía sigue intacto.
    expect(r.ok).toBe(false);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.loteDeleteMany).not.toHaveBeenCalled();
  });

  it("si el borrador ya se confirmó o se descartó, no lee nada", async () => {
    mocks.loteFindUnique.mockResolvedValue(null);
    const r = await leerDatosModulo(undefined, formulario({ reemplazaLoteId: LOTE }));
    expect(r.ok).toBe(false);
    expect(r.message).toContain("ya no existe");
    expect(mocks.originalCreate).not.toHaveBeenCalled();
  });
});

describe("descartarBorradorModulo · el retiro que comparte con la corrección", () => {
  it("descarta el original y borra comentarios, filas y lote en una transacción", async () => {
    const tx = {
      archivoOriginalModulo: { updateMany: vi.fn(async () => ({ count: 1 })) },
      comment: { deleteMany: vi.fn(async () => ({ count: 2 })) },
      moduloImportacionStaging: { deleteMany: vi.fn(async () => ({ count: 30 })) },
      moduloImportacionLote: { deleteMany: vi.fn(async () => ({ count: 1 })) },
    };
    mocks.transaction.mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
    const r = await descartarBorradorModulo(LOTE);
    expect(r.ok).toBe(true);
    expect(tx.archivoOriginalModulo.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { loteId: LOTE } }));
    expect(tx.comment.deleteMany).toHaveBeenCalledWith({ where: { entityType: "modulos_borrador", entityId: 41 } });
    expect(tx.moduloImportacionLote.deleteMany).toHaveBeenCalledWith({ where: { loteId: LOTE } });
  });

  it("si el lote ya no estaba, revierte", async () => {
    const tx = {
      archivoOriginalModulo: { updateMany: vi.fn(async () => ({ count: 1 })) },
      comment: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      moduloImportacionStaging: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      moduloImportacionLote: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    };
    mocks.transaction.mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
    const r = await descartarBorradorModulo(LOTE);
    expect(r.ok).toBe(false);
  });
});

describe("prepararCorreccionLecturaModulo", () => {
  const lote = {
    id: 41, clienteId: 17, moduloCodigo: "CXP",
    periodoInicial: new Date("2026-10-01T00:00:00Z"), periodoFinal: new Date("2026-10-01T00:00:00Z"),
    anexoEncabezadoId: null, patronVersionId: null, correccionesAplicadas: 3,
    specJson: {
      hoja: "CXP", filaEncabezado: 6, primeraFilaDatos: 7, columnas: { nit: 6, documento: 5, total: 13 }, tipoFormato: "documento",
      correccion: {
        erpId: 3, hoja: "CXP", configurada: true, sinFormatoManual: false,
        spec: { hoja: "CXP", filaEncabezado: 6, primeraFilaDatos: 7, columnas: { nit: 6, documento: 5, total: 13 }, tipoFormato: "documento" },
        respuestas: { fechaCorte: "2026-10-31" },
      },
    },
  };

  beforeEach(() => {
    mocks.loteFindUnique.mockResolvedValue(lote);
    mocks.originalFindUnique.mockResolvedValue({ disponible: true, estado: "borrador", nombreArchivo: "CXPEdades.xls", softwareOrigen: "SIESA" });
    mocks.commentCount.mockResolvedValue(2);
  });

  it("devuelve cómo quedó el borrador: cliente, período, aplicativo, mapeo, respuestas y lo que se perdería", async () => {
    const r = await prepararCorreccionLecturaModulo(LOTE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.correccion).toMatchObject({
      loteId: LOTE, clienteId: 17, clienteNombre: "Cliente prueba", periodo: "2026-10", erpId: 3,
      nombreArchivo: "CXPEdades.xls", hoja: "CXP", configurada: true, conPatron: false, parcial: false,
      ajustesManuales: 3, comentarios: 2, anexo: null,
    });
    expect(r.correccion.spec?.columnas.nit).toBe(6);
    expect(r.correccion.respuestas.fechaCorte).toBe("2026-10-31");
    // Solo lee: no toca el borrador ni su original.
    expect(mocks.originalUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("Inventarios se corrige con su asistencia, no por aquí", async () => {
    mocks.loteFindUnique.mockResolvedValue({ ...lote, moduloCodigo: "INV" });
    const r = await prepararCorreccionLecturaModulo(LOTE);
    expect(r).toMatchObject({ ok: false });
  });

  it("sin el original disponible no se puede corregir", async () => {
    mocks.originalFindUnique.mockResolvedValue({ disponible: false, estado: "borrador", nombreArchivo: "x.xls", softwareOrigen: "SIESA" });
    const r = await prepararCorreccionLecturaModulo(LOTE);
    expect(r).toMatchObject({ ok: false });
  });

  it("un borrador anterior encuentra el aplicativo por el nombre que quedó en la bitácora", async () => {
    mocks.loteFindUnique.mockResolvedValue({ ...lote, specJson: { hoja: "CXP", filaEncabezado: 6, primeraFilaDatos: 7, columnas: { nit: 6 } } });
    mocks.erpProcesoFindFirst.mockResolvedValue({ erpId: 3 });
    const r = await prepararCorreccionLecturaModulo(LOTE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.correccion.erpId).toBe(3);
    expect(r.correccion.parcial).toBe(true);
    expect(mocks.erpProcesoFindFirst.mock.calls[0][0].where).toMatchObject({ clientId: 17, erp: { name: "SIESA" } });
  });
});
