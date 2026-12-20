// ¿Este archivo sirve? — con datos inventados y la forma de los reportes reales.
import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { MODULOS_IMPORT } from "../descriptores";
import { avisoDelArchivo, avisoResuelto, avisoSinNomina, impedimentoArchivo } from "./archivo-apto";
import { seleccionarHojaModulo } from "./seleccion-hoja";
import { sugerirSpec } from "./sugerir";

const { CAR, CXP, NOM, AFI, ING, INV } = MODULOS_IMPORT;
const hoja = (nombre: string, filas: CeldaCruda[][], extra: Partial<GridHoja> = {}): GridHoja => ({ nombre, filas, ...extra });
const nit = (i: number) => String(900_100_200 + i * 137);
const filas = (n: number, f: (i: number) => CeldaCruda[]) => Array.from({ length: n }, (_, i) => f(i));
const avisar = (d: typeof CAR, hojas: GridHoja[], opciones: { hoja?: string; corte?: string; nombreArchivo?: string } = {}) => {
  const seleccion = seleccionarHojaModulo(d, hojas);
  const leida = hojas.find((h) => h.nombre === (opciones.hoja ?? seleccion.propuesta))!;
  return avisoDelArchivo(d, hojas, leida, { seleccion, corte: opciones.corte, nombreArchivo: opciones.nombreArchivo });
};

const SOLO_SALDO = hoja("CXP", [["Proveedor", "Nombre", "TOTAL"], ...filas(12, (i) => [nit(i), `PROVEEDOR ${"ABCDEFGHIJKL"[i]}`, 150_000 + i * 1000])]);
const CON_FACTURAS = hoja("Detalle", [
  ["NIT", "Proveedor", "Factura", "Fecha", "Vencimiento", "Saldo"],
  ...filas(12, (i) => [nit(i % 4), `PROVEEDOR ${"ABCD"[i % 4]}`, `FV-${100 + i}`, "2025-11-10", "2025-12-10", 80_000 + i]),
]);
const BALANCE = hoja("Balance", [
  ["Cuenta", "Nombre cuenta", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
  ...["110505", "130505", "220505", "236505", "310505", "413505", "510506", "519595"].map((c, i) => [c, `CUENTA ${i}`, 100, 50, 20, 130]),
]);
const ASIENTO = hoja("Interfaz", [
  ["Cuenta", "Cédula", "Empleado", "Comprobante", "Fecha", "Débito", "Crédito"],
  ...filas(10, (i) => [i % 2 ? "250505" : "510506", String(43_100_200 + i), `EMPLEADA ${"ABCDEFGHIJ"[i]}`, "7030-1", "2025-12-30", i % 2 ? 0 : 1_200_000, i % 2 ? 1_200_000 : 0]),
]);
const NOMINA = hoja("Nómina", [
  ["Cédula", "Empleado", "Código", "Concepto", "Fecha", "Devengo", "Deducción"],
  ...filas(10, (i) => [String(43_100_200 + (i >> 1)), `EMPLEADA ${"ABCDE"[i >> 1]}`, i % 2 ? "200" : "001", i % 2 ? "SALUD" : "SUELDO", "2025-12-30", i % 2 ? 0 : 1_200_000, i % 2 ? 48_000 : 0]),
]);

describe("Cartera y CxP: solo el saldo de cada tercero", () => {
  it("lo detiene y escribe qué pedir, con el corte y el nombre del archivo", () => {
    const aviso = avisar(CXP, [SOLO_SALDO], { corte: "2025-12", nombreArchivo: "CXP NAL.xlsx" });
    expect(aviso).toMatchObject({ motivo: "sin_documento", nivel: "bloquea" });
    expect(aviso?.solicitud).toBe("El archivo «CXP NAL.xlsx» trae solo el NIT y el saldo de cada proveedor. Para conciliar necesitamos el auxiliar con corte al 31 de diciembre de 2025, con una fila por factura: NIT, proveedor, número de documento, fecha, vencimiento y saldo. También sirve el reporte por edades.");
    expect(avisar(CXP, [SOLO_SALDO])?.solicitud).toContain("con corte a la fecha de corte");
    expect(avisar(CXP, [SOLO_SALDO], { corte: "2024-02" })?.solicitud).toContain("al 29 de febrero de 2024");
  });

  it("«Cupo» y «Posfechados» no son rangos de vencimiento", () => {
    const siesa = hoja("Hoja 1", [["Código", "Descripción", "Cupo", "Saldo", "Posfechados"], ...filas(12, (i) => [nit(i), `CLIENTE ${"ABCDEFGHIJKL"[i]}`, 0, 90_000 + i, 0])]);
    expect(avisar(CAR, [siesa])).toMatchObject({ motivo: "sin_documento", nivel: "bloquea" });
  });

  it("no toca el que trae facturas, rangos o una columna que puede ser el documento", () => {
    expect(avisar(CXP, [CON_FACTURAS])).toBeNull();
    const edades = hoja("Edades", [["NIT", "Cliente", "Corriente", "1 - 30", "31 - 60", "Más de 60", "Total"], ...filas(12, (i) => [nit(i), `CLIENTE ${"ABCDEFGHIJKL"[i]}`, 10, 20, 30, 40, 100])]);
    expect(avisar(CAR, [edades])).toBeNull();
    const sinTitulo = hoja("Auxiliar", [["NIT", "Proveedor", "Detalle", "Saldo"], ...filas(12, (i) => [nit(i % 3), `PROVEEDOR ${"ABC"[i % 3]}`, `FVE-${1000 + i}`, 5000 + i])]);
    expect(avisar(CXP, [sinTitulo])).toBeNull();
  });

  it("si otra hoja visible trae las facturas, la nombra para escogerla", () => {
    const aviso = avisar(CXP, [SOLO_SALDO, CON_FACTURAS], { hoja: "CXP" });
    expect(aviso?.titulo).toBe("La hoja «CXP» solo trae el saldo de cada proveedor");
    expect(aviso?.detalle).toContain("La hoja «Detalle» sí los trae");
    expect(avisar(CXP, [SOLO_SALDO, { ...CON_FACTURAS, oculta: true }], { hoja: "CXP" })?.detalle).not.toContain("Detalle");
  });

  it("se da por atendido cuando el mapeo señala el documento o los rangos", () => {
    const aviso = avisar(CXP, [SOLO_SALDO])!;
    const spec = sugerirSpec(CXP, SOLO_SALDO);
    expect(avisoResuelto(aviso, spec)).toBe(false);
    expect(avisoResuelto(aviso, { ...spec, columnas: { ...spec.columnas, documento: 2 } })).toBe(true);
  });
});

describe("el balance", () => {
  it("se detiene en todos los módulos", () => {
    for (const d of [CAR, CXP, NOM, AFI, ING, INV]) {
      expect(avisar(d, [BALANCE]), d.codigo).toMatchObject({ motivo: "balance", nivel: "bloquea" });
      expect(impedimentoArchivo(d, [BALANCE], BALANCE, sugerirSpec(d, BALANCE)), d.codigo).toContain("balance");
    }
  });

  it("un kardex con saldo inicial y final no es un balance", () => {
    const kardex = hoja("Kardex", [["Producto", "Descripción", "Saldo inicial", "Débitos", "Créditos", "Saldo final"], ...filas(12, (i) => [`PT${100 + i}`, `PRODUCTO ${i}`, 10, 5, 2, 13])]);
    expect(avisar(INV, [kardex])).toBeNull();
    expect(impedimentoArchivo(INV, [kardex], kardex, sugerirSpec(INV, kardex))).toBeNull();
  });

  it("con la hoja del detalle en el mismo libro, manda a escogerla", () => {
    const aviso = avisar(CXP, [CON_FACTURAS, BALANCE], { hoja: "Balance" });
    expect(aviso?.detalle).toContain("«Detalle»");
    expect(aviso?.solicitud).toBeNull();
  });
});

describe("Nómina: el asiento contable", () => {
  it("pide confirmarlo, y con la confirmación se puede guardar", () => {
    const aviso = avisar(NOM, [ASIENTO])!;
    expect(aviso).toMatchObject({ motivo: "asiento", nivel: "accion" });
    const spec = sugerirSpec(NOM, ASIENTO);
    expect(impedimentoArchivo(NOM, [ASIENTO], ASIENTO, spec)).toContain("confírmalo");
    expect(avisoResuelto(aviso, { ...spec, asientoConfirmado: true })).toBe(true);
    expect(impedimentoArchivo(NOM, [ASIENTO], ASIENTO, { ...spec, asientoConfirmado: true })).toBeNull();
  });

  it("devengos y deducciones que no se cancelan son la nómina", () => {
    expect(avisar(NOM, [NOMINA])).toBeNull();
    expect(impedimentoArchivo(NOM, [NOMINA], NOMINA, sugerirSpec(NOM, NOMINA))).toBeNull();
  });

  it("sin ninguna hoja de nómina, también escribe qué pedir", () => {
    expect(avisoSinNomina(NOM, { corte: "2026-01" }).solicitud).toContain("el reporte de nómina de enero de 2026");
    expect(avisoSinNomina(NOM, { corte: "2025-11" }).solicitud).toContain("de enero a noviembre de 2025");
  });
});

describe("los que solo informan", () => {
  it("Activos fijos con el mismo activo mes a mes", () => {
    const movimientos = hoja("Sheet1", [
      ["Activo fijo", "Desc. activo", "Documento", "Fecha", "Costo adquisición", "Depreciación"],
      ...filas(24, (i) => [`0000${10 + (i >> 2)}`, `EQUIPO ${i >> 2}`, `DP-${i}`, `2025-0${1 + (i % 4)}-28`, 0, 628_727]),
    ]);
    expect(avisar(AFI, [movimientos])).toMatchObject({ motivo: "movimientos", nivel: "informativa" });
    const listado = hoja("Sheet1", [
      ["Placa", "Descripción", "Fecha de compra", "Costo", "Depreciación acumulada", "Valor neto"],
      ...filas(12, (i) => [`0000${10 + i}`, `EQUIPO ${i}`, "2020-03-15", 1000 + i, 400, 600 + i]),
    ]);
    expect(avisar(AFI, [listado])).toBeNull();
  });

  it("Ingresos con las cuentas de la otra parte del registro", () => {
    const registro = (cuentas: string[]) => hoja("Ventas", [["Cuenta", "Documento", "Fecha", "Cliente", "Valor"], ...filas(12, (i) => [cuentas[i % cuentas.length], `FV-${i}`, "2025-05-10", `CLIENTE ${i}`, 1000])]);
    const aviso = avisar(ING, [registro(["41350501", "41350502", "24080501", "13050501"])]);
    expect(aviso).toMatchObject({ motivo: "contrapartidas", nivel: "informativa", solicitud: null });
    expect(aviso?.detalle).toContain("6 renglones son de las cuentas 13 y 24");
    expect(avisar(ING, [registro(["41350501", "42100501"])])).toBeNull();
  });
});
