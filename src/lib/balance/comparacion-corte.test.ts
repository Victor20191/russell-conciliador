import { describe, expect, it } from "vitest";
import {
  agregarSaldosFinales,
  compararSaldosFinales,
  diferenciasDesde,
  llavesNivelComun,
  esDiferenciaMaterialCorte,
  resumenDiferenciasCorte,
  snapshotComparacion,
  SnapshotComparacionCorteSchema,
  type FilaSaldoFinal,
} from "./comparacion-corte";

const f = (cuenta8: string, saldoFinal: number, nombreCuenta = `Cuenta ${cuenta8}`): FilaSaldoFinal => ({ cuenta8, nombreCuenta, saldoFinal });

describe("compararSaldosFinales", () => {
  it("coincide cuando los saldos finales son iguales aunque cambien los movimientos", () => {
    // El anual y el mensual traen saldo inicial y movimientos distintos: solo se mira el saldo final.
    const r = compararSaldosFinales([f("110505", 1000), f("130505", -250.5)], [f("110505", 1000), f("130505", -250.5)]);
    expect(r).toEqual({ coincide: true, cuentasComparadas: 2, diferencias: [] });
  });

  it("detecta un centavo de diferencia", () => {
    const r = compararSaldosFinales([f("110505", 1000.01)], [f("110505", 1000)]);
    expect(r.coincide).toBe(false);
    expect(r.diferencias).toEqual([{ cuenta8: "110505", nombre: "Cuenta 110505", saldoA: 1000.01, saldoB: 1000, diferencia: 0.01, estado: "descuadre" }]);
  });

  it("una cuenta ausente vale cero: coincide si el otro la trae en cero", () => {
    expect(compararSaldosFinales([f("110505", 100), f("530520", 0)], [f("110505", 100)]).coincide).toBe(true);
  });

  it("marca las cuentas que solo trae un balance", () => {
    const r = compararSaldosFinales([f("110505", 100), f("220505", -40)], [f("110505", 100), f("233525", 12)]);
    expect(r.diferencias.map((d) => [d.cuenta8, d.estado, d.diferencia])).toEqual([
      ["220505", "solo_a", -40],
      ["233525", "solo_b", -12],
    ]);
  });

  it("suma las filas repetidas de la misma cuenta antes de comparar", () => {
    expect(compararSaldosFinales([f("110505", 60), f("110505", 40)], [f("110505", 100)]).coincide).toBe(true);
    expect(agregarSaldosFinales([f("1", 0.1), f("1", 0.2)]).get("1")!.saldoFinal).toBe(0.3);
  });

  it("compara al nivel común: auxiliares contra la subcuenta del balance que no detalla más", () => {
    // MONTACARGAS MASTER: el por cuenta llega a 8 dígitos y el por terceros a 6.
    const porCuenta = [f("11052001", 200_000), f("11052003", 200_000), f("11052009", -25_672), f("11050501", 136_119.5)];
    const porTerceros = [f("110520", 374_328, "TARJETAS PREPAGO"), f("110505", 136_119.5, "CAJA GENERAL")];
    expect(compararSaldosFinales(porCuenta, porTerceros)).toEqual({ coincide: true, cuentasComparadas: 2, diferencias: [] });
  });

  it("una auxiliar larga suma hasta la subcuenta del otro balance", () => {
    expect(compararSaldosFinales([f("1305050101", 10)], [f("130505", 10)]).coincide).toBe(true);
  });

  it("la diferencia al nivel común lleva el código y el nombre de la subcuenta y cuántas cuentas sumó", () => {
    const r = compararSaldosFinales([f("26100501", -167_347_965), f("26100502", 0)], [f("261005", -167_406_898, "PROVISION COSTOS")]);
    expect(r.diferencias).toEqual([
      { cuenta8: "261005", nombre: "PROVISION COSTOS", saldoA: -167_347_965, saldoB: -167_406_898, diferencia: 58_933, estado: "descuadre", agrupadas: { a: 2, b: 1 } },
    ]);
  });

  it("con el mismo detalle en los dos balances se compara cuenta a cuenta", () => {
    // Las dos auxiliares se compensan: sumadas coincidirían, pero los dos balances las traen.
    const r = compararSaldosFinales([f("13050501", 10), f("13050502", -10)], [f("13050501", 0), f("13050502", 0)]);
    expect(r.diferencias.map((d) => [d.cuenta8, d.diferencia, d.agrupadas])).toEqual([["13050501", 10, undefined], ["13050502", -10, undefined]]);
  });

  it("una subcuenta con movimiento propio y auxiliares no se suma si el otro trae esas auxiliares", () => {
    const r = compararSaldosFinales([f("130505", 5), f("13050501", 10)], [f("13050501", 10)]);
    expect(r.diferencias).toEqual([{ cuenta8: "130505", nombre: "Cuenta 130505", saldoA: 5, saldoB: 0, diferencia: 5, estado: "solo_a" }]);
  });

  it("la cuenta del otro balance que no tiene auxiliares aquí queda sola", () => {
    const r = compararSaldosFinales([f("11052001", 100)], [f("110520", 100), f("110530", 7)]);
    expect(r.diferencias.map((d) => [d.cuenta8, d.estado])).toEqual([["110530", "solo_b"]]);
    expect(r.cuentasComparadas).toBe(2);
  });

  it("no agrupa por debajo de la cuenta PUC: una fila de clase o grupo no se traga el detalle del otro", () => {
    const r = compararSaldosFinales([f("13", 0), f("11", 50)], [f("130505", 30), f("110505", 50)]);
    expect(r.diferencias.map((d) => [d.cuenta8, d.estado])).toEqual([["11", "solo_a"], ["110505", "solo_b"], ["130505", "solo_b"]]);
  });

  it("agrupa por la cuenta PUC de 4 dígitos cuando es lo más detallado de un balance", () => {
    expect(compararSaldosFinales([f("1105", 30)], [f("110505", 10), f("11051001", 20)]).coincide).toBe(true);
  });
});

describe("llavesNivelComun", () => {
  it("lleva cada código al prefijo más corto con que se encadena entre los dos balances", () => {
    const llaves = llavesNivelComun(["11052001", "11052003", "1305"], ["110520", "130505", "13050501"]);
    expect(Object.fromEntries(llaves)).toEqual({
      "11052001": "110520", "11052003": "110520", "110520": "110520",
      // 130505 y 13050501 solo los trae B, pero A no detalla más allá de 1305.
      "1305": "1305", "130505": "1305", "13050501": "1305",
    });
  });
});

describe("snapshot y orientación", () => {
  it("el snapshot valida contra su esquema", () => {
    const snap = snapshotComparacion(compararSaldosFinales([f("1", 1)], [f("1", 2)]));
    expect(SnapshotComparacionCorteSchema.parse(snap)).toEqual(snap);
  });

  it("diferenciasDesde invierte los lados cuando este balance es el B", () => {
    const { diferencias } = compararSaldosFinales([f("1", 10), f("2", 5)], [f("1", 4)]);
    expect(diferenciasDesde(diferencias, false)).toEqual([
      { cuenta8: "1", nombre: "Cuenta 1", saldoA: 4, saldoB: 10, diferencia: -6, estado: "descuadre" },
      { cuenta8: "2", nombre: "Cuenta 2", saldoA: 0, saldoB: 5, diferencia: -5, estado: "solo_b" },
    ]);
    expect(diferenciasDesde(diferencias, true)).toEqual(diferencias);
  });

  it("diferenciasDesde también invierte las cuentas sumadas al nivel común", () => {
    const { diferencias } = compararSaldosFinales([f("11052001", 10), f("11052003", 5)], [f("110520", 12)]);
    expect(diferenciasDesde(diferencias, false)).toEqual([
      { cuenta8: "110520", nombre: "Cuenta 110520", saldoA: 12, saldoB: 15, diferencia: -3, estado: "descuadre", agrupadas: { a: 1, b: 2 } },
    ]);
  });

  it("el snapshot acepta las comparaciones guardadas antes del nivel común y las nuevas", () => {
    const viejo = { revision: 1, precision: 0.01, cuentasComparadas: 1, diferencias: [{ cuenta8: "1", nombre: "x", saldoA: 1, saldoB: 2, diferencia: -1, estado: "descuadre" }] };
    expect(SnapshotComparacionCorteSchema.safeParse(viejo).success).toBe(true);
    const nuevo = snapshotComparacion(compararSaldosFinales([f("11052001", 10)], [f("110520", 12)]));
    expect(SnapshotComparacionCorteSchema.parse(nuevo)).toEqual(nuevo);
    expect(nuevo.diferencias[0].agrupadas).toEqual({ a: 1, b: 1 });
  });
});

describe("umbral «Diferencia entre balances del mismo corte»", () => {
  it("vuelve inconsistente desde el monto, inclusive y con cualquier signo", () => {
    expect(esDiferenciaMaterialCorte(-8.6, 1_000)).toBe(false);
    expect(esDiferenciaMaterialCorte(999.99, 1_000)).toBe(false);
    expect(esDiferenciaMaterialCorte(1_000, 1_000)).toBe(true);
    expect(esDiferenciaMaterialCorte(-1_000, 1_000)).toBe(true);
    // Con el umbral en cero cuenta cualquier centavo; cero nunca cuenta.
    expect(esDiferenciaMaterialCorte(0.01, 0)).toBe(true);
    expect(esDiferenciaMaterialCorte(0, 0)).toBe(false);
  });

  it("resume cuántas cuentas impiden cerrar y cuántas solo se muestran", () => {
    const r = compararSaldosFinales([f("53959501", 132_390.9), f("110505", 5_000)], [f("53959501", 132_399.5), f("110505", 3_000)]);
    expect(r.coincide).toBe(false);
    expect(resumenDiferenciasCorte(r.diferencias, 1_000)).toEqual({ inconsistente: true, materiales: 1, menores: 1 });
    expect(resumenDiferenciasCorte(r.diferencias.filter((d) => d.cuenta8 === "53959501"), 1_000)).toEqual({ inconsistente: false, materiales: 0, menores: 1 });
    expect(resumenDiferenciasCorte([], 1_000)).toEqual({ inconsistente: false, materiales: 0, menores: 0 });
  });
});
