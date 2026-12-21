import { describe, expect, it } from "vitest";
import type { MarcaGuardada } from "@/lib/impuestos/retencion/marcas";
import { compararBalanceIca, marcasDeCuentasIca } from "./balance-ingresos";
import type { RenglonDetalleIca } from "./conciliacion";
import { claveBalanceIca, cuentaDeClaveIca, municipioDeClaveIca } from "./marcas-conciliacion";

const cuenta = (codigo: string, valor: string, nombre: string | null = null): RenglonDetalleIca => ({ codigo, nombre, valor });
const marca = (codigo: string, monto: number, extra: Partial<MarcaGuardada> = {}): MarcaGuardada => ({
  clave: claveBalanceIca(codigo), numero: 1, nota: "El auxiliar vino sin esa cuenta", referenciaAnexo: null, diferencia: monto, monto, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z", ...extra,
});
const comparar = (auxiliar: RenglonDetalleIca[], balance: RenglonDetalleIca[], extra: { excluidas?: string[]; marcas?: MarcaGuardada[] } = {}) =>
  compararBalanceIca({ auxiliar, balance, excluidas: new Set(extra.excluidas), marcas: extra.marcas ?? [], umbral: 2_000 });

const VENTAS = cuenta("41350501", "1000000.00", "Ventas");
const RENDIMIENTOS = cuenta("42100101", "50000.00", "Rendimientos");

describe("claves de las marcas de una cuenta", () => {
  it("van y vuelven, y no se confunden con las de un municipio", () => {
    expect(cuentaDeClaveIca(claveBalanceIca("42100101"))).toBe("42100101");
    for (const ajena of ["municipio:4", "balance:", "balance:51", "balance:42;1", "exclusion"]) expect(cuentaDeClaveIca(ajena)).toBeNull();
    expect(municipioDeClaveIca(claveBalanceIca("4"))).toBeNull();
  });
});

describe("auxiliar de ingresos frente al balance, por cuenta", () => {
  it("si todo vale lo mismo, coincide y no lista ninguna cuenta", () => {
    const r = comparar([VENTAS, RENDIMIENTOS], [VENTAS, RENDIMIENTOS]);
    expect(r).toMatchObject({ total: "1050000.00", excluido: "0.00", base: "1050000.00", diferencia: "0.00", estado: "coincide", filas: [], iguales: 2, codigosDistintos: false });
  });

  it("dice qué cuenta falta en el auxiliar y cuál vale distinto", () => {
    const r = comparar([VENTAS, cuenta("41350502", "10000.00")], [VENTAS, cuenta("41350502", "15000.00"), RENDIMIENTOS]);
    expect(r).toMatchObject({ diferencia: "-55000.00", estado: "no_coincide", iguales: 1 });
    expect(r.filas.map((f) => [f.cuenta, f.auxiliar, f.balance, f.diferencia, f.estado])).toEqual([
      ["41350502", "10000.00", "15000.00", "-5000.00", "por_explicar"],
      ["42100101", null, "50000.00", "-50000.00", "sin_auxiliar"],
    ]);
  });

  it("con las marcas que la cubren queda explicada, también si una marca explica varias cuentas", () => {
    const balance = [VENTAS, RENDIMIENTOS, cuenta("42950501", "8000.00")];
    const una = marca("42100101", -50_000);
    expect(comparar([VENTAS], balance, { marcas: [una] })).toMatchObject({ estado: "no_coincide" });
    const r = comparar([VENTAS], balance, { marcas: [{ ...una, compartidaEn: [{ clave: claveBalanceIca("42950501"), monto: -8_000, diferencia: -8_000 }] }] });
    expect(r.estado).toBe("explicada");
    expect(r.filas.map((f) => f.estado)).toEqual(["explicada", "explicada"]);
  });

  it("una marca que ya no cubre la diferencia vuelve a pedir explicación", () => {
    const r = comparar([VENTAS], [VENTAS, RENDIMIENTOS], { marcas: [marca("42100101", -30_000)] });
    expect(r).toMatchObject({ estado: "no_coincide" });
    expect(r.filas[0]).toMatchObject({ estado: "sin_auxiliar", marcas: { porExplicar: -20_000, explicada: false } });
  });

  it("varias diferencias pequeñas que juntas pasan del umbral no se dan por explicadas", () => {
    const pequenas = (valor: string) => ["41350501", "41350502", "41350503"].map((c) => cuenta(c, valor));
    const r = comparar(pequenas("10000.00"), pequenas("11000.00"));
    expect(r).toMatchObject({ diferencia: "-3000.00", estado: "no_coincide" });
    expect(r.filas.map((f) => f.estado)).toEqual(["informativa", "informativa", "informativa"]);
    expect(comparar(pequenas("10000.00"), pequenas("11000.00"), { marcas: [marca("41350501", -1_000), marca("41350502", -1_000, { numero: 2 })] }).estado).toBe("explicada");
  });

  it("si los totales coinciden, las cuentas que se compensan solo informan", () => {
    const r = comparar([cuenta("41350501", "90000.00"), cuenta("41350502", "10000.00")], [cuenta("41350501", "100000.00")]);
    expect(r).toMatchObject({ diferencia: "0.00", estado: "coincide" });
    expect(r.filas.map((f) => f.estado)).toEqual(["informativa", "informativa"]);
  });

  it("la misma lista de excluidas se resta del balance; los totales se comparan completos", () => {
    const r = comparar([VENTAS, RENDIMIENTOS], [VENTAS, cuenta("42100101", "50500.00")], { excluidas: ["42100101"] });
    expect(r).toMatchObject({ total: "1050500.00", excluido: "50500.00", base: "1000000.00", diferencia: "-500.00", estado: "coincide" });
    expect(r.filas).toMatchObject([{ cuenta: "42100101", excluida: true, estado: "informativa" }]);
  });

  it("si uno trae la cuenta más detallada que el otro, la compara sumada", () => {
    const detalladas = [cuenta("41350501", "700.00", "Almacén 1"), cuenta("41350502", "300.00", "Almacén 2")];
    expect(comparar(detalladas, [cuenta("413505", "1000.00")])).toMatchObject({ estado: "coincide", iguales: 1, filas: [] });
    const r = comparar(detalladas, [cuenta("413505", "9000.00", "Comercio")], { excluidas: ["41350502"] });
    expect(r.filas).toMatchObject([{ cuenta: "413505", nombre: "Comercio", sumadas: 2, auxiliar: "1000.00", balance: "9000.00", excluida: false }]);
    expect(r.excluido).toBe("300.00");
    expect(comparar([cuenta("413505", "9000.00")], detalladas, { excluidas: ["413505"] }).excluido).toBe("1000.00");
  });

  it("avisa si ninguna cuenta está en los dos", () => {
    expect(comparar([cuenta("41350501", "10.00")], [cuenta("41400101", "10.00")]).codigosDistintos).toBe(true);
    expect(comparar([], [VENTAS]).codigosDistintos).toBe(false);
  });

  it("conserva las marcas de una cuenta que ya cuadra, que ya no está o sin balance con qué comparar", () => {
    const suelta = marca("42950101", 10, { numero: 2 });
    const r = comparar([VENTAS], [VENTAS], { marcas: [marca("41350501", 500), suelta] });
    expect(r.filas).toMatchObject([{ cuenta: "41350501", diferencia: "0.00", estado: "cuadra" }]);
    expect(r.marcasSinFila.map((m) => m.cuenta)).toEqual(["42950101"]);
    expect(marcasDeCuentasIca([suelta, { ...suelta, clave: "municipio:3" }]).map((m) => m.cuenta)).toEqual(["42950101"]);
  });
});
