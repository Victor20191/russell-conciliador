import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ versiones: vi.fn(), originales: vi.fn(), alcance: vi.fn(), auditoria: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ default: {
  versionPatronArchivoModulo: { findMany: mocks.versiones },
  archivoOriginalModulo: { findMany: mocks.originales },
  auditEntry: { findMany: mocks.auditoria },
  clientErpProcess: { groupBy: vi.fn(async () => []) },
} }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: mocks.alcance }));
vi.mock("@/lib/rbac/contexto", () => ({ alcanceLecturaUsuario: vi.fn(async () => ({ todos: true })) }));

import { listarPatronesDeModulo, versionesPatronCandidatas } from "./servidor";
import { descriptorModulo } from "../descriptores";

const INV = descriptorModulo("INV")!;
const fecha = new Date("2026-10-03T00:00:00Z");
function version(extra: Record<string, unknown> = {}) {
  return { id: 4, version: 1, erpId: 3, erp: { id: 3, name: "SIIGO", active: true }, estado: "validada_cliente", clienteOrigenId: 5, clienteOrigenNombre: "Cliente privado", archivoOrigenId: 9,
    specJson: { hoja: "H", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { tipo: 1, valorTotal: 2 } },
    encabezadoJson: ["Tipo", "Valor total"], nota: "Nota privada", creadoEn: fecha, actualizadoEn: fecha, ...extra };
}

describe("lectura de patrones privados y compartidos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.versiones.mockResolvedValue([version()]);
    mocks.alcance.mockResolvedValue({ ok: true });
    mocks.originales.mockResolvedValue([{ id: 9, nombreArchivo: "Original privado.xlsx", loteId: "lote", actualizadoEn: fecha }]);
  });

  it("no lista patrones locales ni consulta originales fuera del alcance", async () => {
    mocks.alcance.mockResolvedValue({ ok: false });
    expect(await listarPatronesDeModulo(INV)).toEqual([]);
    expect(mocks.originales).not.toHaveBeenCalled();
  });

  it("la aprobación global comparte el formato, no la evidencia ni el nombre del cliente", async () => {
    mocks.versiones.mockResolvedValue([version({ estado: "aprobada" })]);
    mocks.alcance.mockResolvedValue({ ok: false });
    const [patron] = await listarPatronesDeModulo(INV);
    expect(patron.versiones[0]).toMatchObject({ estado: "aprobada", evidencia: null, clienteOrigenId: null, clienteOrigenNombre: null, nota: null });
    expect(mocks.originales).not.toHaveBeenCalled();
  });

  it("el cliente de la muestra se ve sin depender del alcance (21/Oct/2026, decisión del usuario)", async () => {
    mocks.versiones.mockResolvedValue([
      version({ estado: "aprobada", muestraClaveObjeto: "m", muestraNombre: "kardex.xlsx", muestraClienteId: 5, muestraClienteNombre: "KAKARAKA S.A.S." }),
      version({ id: 5, version: 2, estado: "aprobada", clienteOrigenId: null, muestraClaveObjeto: "m2", muestraNombre: "viejo.xlsx" }),
    ]);
    mocks.alcance.mockResolvedValue({ ok: false });
    const [patron] = await listarPatronesDeModulo(INV);
    expect(patron.versiones[0].muestra).toMatchObject({ nombre: "kardex.xlsx", cliente: "KAKARAKA S.A.S." });
    expect(patron.versiones[0].clienteOrigenNombre).toBeNull();
    // Las anteriores quedan sin el dato hasta que alguien lo indique.
    expect(patron.versiones[1].muestra).toMatchObject({ nombre: "viejo.xlsx", cliente: null });
  });

  it("el usuario con alcance recibe la evidencia del archivo confirmado", async () => {
    const [patron] = await listarPatronesDeModulo(INV);
    expect(patron.versiones[0].evidencia).toMatchObject({ nombreArchivo: "Original privado.xlsx", loteId: "lote" });
    expect(mocks.alcance).toHaveBeenCalledWith("modulos_datos:crear", { clientId: 5, modo: "lectura" });
  });

  it("cada versión dice en palabras qué lee; Inventarios no pregunta qué trae el archivo", async () => {
    const [patron] = await listarPatronesDeModulo(INV);
    expect(patron.versiones[0]).toMatchObject({ resumen: ["Valor total = Valor total", "Tipo de inventario en «Tipo»"], contenido: null });
    expect(mocks.auditoria).not.toHaveBeenCalled();
  });

  it("Ingresos: qué trae, declarado o según lo ya cargado", async () => {
    const ING = descriptorModulo("ING")!;
    const deIngresos = (extra: Record<string, unknown>) => version({
      estado: "aprobada", clienteOrigenId: null, archivoOrigenId: null, erp: { id: 3, name: "HGI", active: true },
      specJson: { hoja: "H", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, valor: 0 }, valorFormula: [{ columna: 2, signo: "+" }, { columna: 3, signo: "-" }] },
      encabezadoJson: ["Concepto", "Subtotal", "Dcto. Cial."], ...extra,
    });
    mocks.versiones.mockResolvedValue([deIngresos({ id: 5, version: 5, contenidoDeclarado: "notas_credito" }), deIngresos({ id: 4, version: 4 }), deIngresos({ id: 3, version: 3 })]);
    const huellaSha256 = "abcdef123456".padEnd(64, "0");
    mocks.originales.mockResolvedValue([{ id: 1, clienteId: 5, encabezadoId: 8, huellaSha256, creadoEn: fecha }]);
    mocks.auditoria.mockResolvedValue([{ clientId: 5, createdAt: fecha, detail: `9 filas · v.xlsx · patrón HGI v4 (100 %) · contenido: Facturas · ventas declaradas en positivo · original conservado · SHA-256 ${huellaSha256.slice(0, 12)}…` }]);
    const [{ versiones: [v5, v4, v3] }] = await listarPatronesDeModulo(ING);
    expect(v5.contenido).toEqual({ declarado: "notas_credito", texto: "Solo notas crédito" });
    expect(v4.contenido).toEqual({ declarado: null, texto: "hasta ahora: solo facturas (un cargue)" });
    expect(v3.contenido).toEqual({ declarado: null, texto: null });
    expect(v4.resumen[0]).toBe("Ingreso neto sin impuestos = Subtotal − Dcto. Cial.");
    expect(mocks.auditoria.mock.calls[0][0].where).toMatchObject({ action: "LEYÓ archivo de Ingresos", clientId: { in: [5] } });
  });

  it("si la consulta de lo ya cargado falla, el listado sigue", async () => {
    mocks.versiones.mockResolvedValue([version({ estado: "aprobada", clienteOrigenId: null, archivoOrigenId: null })]);
    mocks.originales.mockRejectedValue(new Error("sin conexión"));
    const [patron] = await listarPatronesDeModulo(descriptorModulo("AFI")!);
    expect(patron.versiones[0].contenido).toEqual({ declarado: null, texto: null });
  });

  it("la candidata local mantiene su estado y solo se ofrece a su cliente", async () => {
    expect((await versionesPatronCandidatas(INV, 3, 5)).versiones[0].estado).toBe("validada_cliente");
    expect((await versionesPatronCandidatas(INV, 3, 6)).versiones).toEqual([]);
  });
});
