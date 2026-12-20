import { beforeEach, describe, expect, it, vi } from "vitest";
import { descriptorModulo } from "../descriptores";

const mocks = vi.hoisted(() => ({ cruce: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ default: { subgrupoEstandar: { findMany: vi.fn(async () => []) } } }));
vi.mock("@/lib/parametros/cuentas-conciliacion", () => ({ resolverDescriptorVigente: vi.fn(async (d: unknown) => d) }));
vi.mock("../insumos-periodo-servidor", () => ({ cargarInsumosPeriodo: vi.fn(async () => ({ consolidacion: { filas: [], filasPeriodo: [] }, catalogoPrevalidador: [], cierre: null, umbralDescuadre: 2_000, toleranciaCedula: 2_000, toleranciaDetalleActivos: null })) }));
vi.mock("../cruce-contable-servidor", () => ({ cargarCuentasEstandarDeCedula: vi.fn(async () => []), cierreFijadoDe: () => null, construirCruceContableModulo: mocks.cruce }));

import { compararTotalConBalance } from "./comparacion-balance-servidor";

const cifras = (contable: number, noModular = 0) => ({ contable, inventario: 0, noModular, noModularModulo: 0, diferencia: contable - noModular, cuadra: false });
const cruce = (extra: object) => ({ balanceEmparejado: { descripcion: "v2" }, cedulaActivos: false, toleranciaCedula: 2_000, bloqueo: null, motivoSinBalance: null, ...extra });
const comparar = (modulo: string, total: number, depreciacion: number | null = null) =>
  compararTotalConBalance({ descriptor: descriptorModulo(modulo)!, clienteId: 7, periodo: "2026-09", total, depreciacion });

describe("compararTotalConBalance", () => {
  beforeEach(() => vi.clearAllMocks());

  it("usa el saldo que se concilia: el de la cédula sin las cuentas no modulares", async () => {
    mocks.cruce.mockResolvedValue(cruce({ cruceContable: { filas: [], totales: { ...cifras(3_885_000, -882_000), diferenciaBruta: 0 } } }));
    expect(await comparar("CAR", 4_767_000)).toMatchObject({ estado: "comparado", coincide: true, lados: [{ balance: 4_767_000, noModular: -882_000 }] });
    // Sin cargue: el cruce recibe el lado del módulo vacío y solo se lee el contable.
    expect(mocks.cruce.mock.calls[0][0]).toMatchObject({ consolidacionRows: [], encabezado: { id: 0, clienteId: 7, periodo: "2026-09", detalles: [] } });
  });
  it("Activos fijos: costo y depreciación por separado, la depreciación en magnitud", async () => {
    const filas = [{ columnas: { costo: cifras(1_000_000, 200_000), depreciacion: { ...cifras(-300_000, -50_000), cuentas: [] } } }];
    mocks.cruce.mockResolvedValue(cruce({ cedulaActivos: true, cruceContable: { filas, totales: { ...cifras(0), diferenciaBruta: 0 } } }));
    expect(await comparar("AFI", 800_000, -250_000)).toMatchObject({ coincide: true, lados: [{ etiqueta: "Costo", balance: 800_000 }, { etiqueta: "Depreciación acumulada", archivo: 250_000, balance: 250_000 }] });
    // Si el mapeo no lee la depreciación, no se compara.
    expect(await comparar("AFI", 800_000)).toMatchObject({ coincide: true, lados: [{ etiqueta: "Costo" }] });
  });
  it("sin balance dice el motivo del cruce", async () => {
    mocks.cruce.mockResolvedValue(cruce({ cruceContable: null, balanceEmparejado: null, motivoSinBalance: { mensaje: "No hay un balance cerrado con corte al 30/09/2026." } }));
    expect(await comparar("CAR", 1)).toEqual({ estado: "sin_balance", periodo: "2026-09", motivo: "No hay un balance cerrado con corte al 30/09/2026." });
  });
});
