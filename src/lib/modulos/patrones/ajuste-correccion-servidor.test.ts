import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TransactionClient } from "@/lib/concurrency";

const m = vi.hoisted(() => ({
  candado: vi.fn(),
  original: vi.fn(),
  version: vi.fn(),
  numeros: vi.fn(),
  crear: vi.fn(),
  actualizar: vi.fn(),
}));
vi.mock("@/lib/concurrency", () => ({ tomarCandadoTransaccion: m.candado }));

import { ErrorAjustePatron, guardarAjusteEnPatron, type AjusteParaPatron } from "./ajuste-correccion-servidor";

const tx = {
  archivoOriginalModulo: { findUnique: m.original },
  versionPatronArchivoModulo: { findUnique: m.version, findMany: m.numeros, create: m.crear, updateMany: m.actualizar },
} as unknown as TransactionClient;

const spec = { hoja: "Ventas", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, valor: 2 } };
const actualizadoEn = new Date("2026-12-01T15:00:00Z");
const ajuste = (cambios: Partial<AjusteParaPatron> = {}): AjusteParaPatron => ({
  destino: "version_nueva", base: { id: 20, version: 2 }, desactivarAnterior: false,
  spec, encabezado: ["Concepto", "Valor"], columnaInicial: 0, filaEncabezadoExcel: 8, primeraFilaDatosExcel: 9, ...cambios,
});
const entrada = (a: AjusteParaPatron) => ({
  moduloCodigo: "ING", erpId: 4, clienteId: 7, clienteNombre: "ACME", loteId: "lote-nuevo", ajuste: a,
  nota: "Desde «Corregir lectura»", usuario: { id: 1, nombre: "Admin" },
});

beforeEach(() => {
  vi.clearAllMocks();
  m.original.mockResolvedValue({ id: 99, clienteId: 7 });
  m.version.mockResolvedValue({ id: 20, version: 2, estado: "aprobada", erpId: 4, moduloCodigo: "ING", clienteOrigenId: null, actualizadoEn });
  m.numeros.mockResolvedValue([{ version: 1 }, { version: 2 }, { version: 3 }]);
  m.crear.mockResolvedValue({ id: 30, version: 4 });
  m.actualizar.mockResolvedValue({ count: 1 });
});

describe("guardar en el patrón el ajuste de «Corregir lectura»", () => {
  it("crea la versión siguiente, pendiente, para el cliente y con este original como origen de la muestra", async () => {
    const r = await guardarAjusteEnPatron(tx, entrada(ajuste()));
    expect(r).toEqual({ id: 30, version: 4, accion: "creó", desactivada: null });
    expect(m.candado).toHaveBeenCalledWith(tx, "patron-archivo:4:ING");
    expect(m.crear).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      erpId: 4, moduloCodigo: "ING", version: 4, estado: "pendiente", clienteOrigenId: 7, clienteOrigenNombre: "ACME",
      versionBaseId: 20, archivoOrigenId: 99, specJson: spec, encabezadoJson: ["Concepto", "Valor"],
      filaEncabezadoExcel: 8, primeraFilaDatosExcel: 9, nota: "Desde «Corregir lectura»",
    }) }));
    expect(m.actualizar).not.toHaveBeenCalled();
  });

  it("si se pide, deja inactiva la versión de partida", async () => {
    const r = await guardarAjusteEnPatron(tx, entrada(ajuste({ desactivarAnterior: true })));
    expect(r.desactivada).toEqual({ version: 2, estado: "aprobada" });
    expect(m.actualizar).toHaveBeenCalledWith({ where: { id: 20, estado: "aprobada", actualizadoEn }, data: { estado: "inactiva" } });
  });

  it("modifica una versión pendiente del cliente con el mapeo y el original nuevos", async () => {
    m.version.mockResolvedValue({ id: 20, version: 2, estado: "pendiente", erpId: 4, moduloCodigo: "ING", clienteOrigenId: 7, actualizadoEn });
    const r = await guardarAjusteEnPatron(tx, entrada(ajuste({ destino: "modificar_version" })));
    expect(r).toEqual({ id: 20, version: 2, accion: "modificó", desactivada: null });
    expect(m.crear).not.toHaveBeenCalled();
    expect(m.actualizar).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 20, estado: "pendiente", actualizadoEn },
      data: expect.objectContaining({ specJson: spec, archivoOrigenId: 99 }),
    }));
  });

  it("no modifica una versión aprobada ni la pendiente de otro cliente", async () => {
    await expect(guardarAjusteEnPatron(tx, entrada(ajuste({ destino: "modificar_version" })))).rejects.toThrow("La v2 está aprobada");
    m.version.mockResolvedValue({ id: 20, version: 2, estado: "pendiente", erpId: 4, moduloCodigo: "ING", clienteOrigenId: 8, actualizadoEn });
    await expect(guardarAjusteEnPatron(tx, entrada(ajuste({ destino: "modificar_version" })))).rejects.toBeInstanceOf(ErrorAjustePatron);
    expect(m.actualizar).not.toHaveBeenCalled();
  });

  it("rechaza una versión de otro aplicativo o un original ajeno", async () => {
    m.version.mockResolvedValueOnce({ id: 20, version: 2, estado: "aprobada", erpId: 5, moduloCodigo: "ING", clienteOrigenId: null, actualizadoEn });
    await expect(guardarAjusteEnPatron(tx, entrada(ajuste()))).rejects.toThrow("ya no existe");
    m.original.mockResolvedValueOnce({ id: 99, clienteId: 8 });
    await expect(guardarAjusteEnPatron(tx, entrada(ajuste()))).rejects.toThrow("original de esta lectura");
    expect(m.crear).not.toHaveBeenCalled();
  });

  it("si la versión cambió en el camino, no guarda nada (la transacción se revierte)", async () => {
    m.version.mockResolvedValue({ id: 20, version: 2, estado: "pendiente", erpId: 4, moduloCodigo: "ING", clienteOrigenId: 7, actualizadoEn });
    m.actualizar.mockResolvedValue({ count: 0 });
    await expect(guardarAjusteEnPatron(tx, entrada(ajuste({ destino: "modificar_version" })))).rejects.toThrow("cambió");
  });
});
