import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import { sugerirSpec } from "./sugerir";

/**
 * El mapeo que se propone cuando el título engaña. Las formas son de reportes reales; los terceros,
 * los documentos y los importes son inventados.
 */
const hoja = (filas: CeldaCruda[][]): GridHoja => ({ nombre: "Hoja1", filas });
const columnas = (codigo: string, filas: CeldaCruda[][]) => sugerirSpec(descriptorModulo(codigo)!, hoja(filas)).columnas;
const NOMBRES = ["ALFA S.A.S.", "BETA LTDA", "GAMA S.A.", "DELTA S.A.S.", "OMEGA S.A.", "SIGMA LTDA"];
const filas = (n: number, f: (i: number) => CeldaCruda[]) => Array.from({ length: n }, (_, i) => f(i));
const bloques = (n: number, f: (i: number) => CeldaCruda[][]) => Array.from({ length: n }, (_, i) => f(i)).flat();
const nit = (i: number) => String(800000001 + i);

describe("Cartera y Cuentas por pagar", () => {
  it("toma el nombre del cliente y no el de la propia empresa, y los días vencidos de «Edad de cartera»", () => {
    const c = columnas("CAR", [
      ["NIT", "Nombre Empresa", "Nombre Cliente", "Numero Factura", "Fecha Vencimiento", "Edad de Cartera", "Saldo"],
      ...filas(8, (i) => [nit(i), "MI EMPRESA S.A.", NOMBRES[i % 6], `F-${i + 1}`, "2026-03-05", 12 + i, 100_000 + i]),
    ]);
    expect(c).toMatchObject({ nit: 1, nombre: 3, documento: 4, vencimiento: 5, diasVencidos: 6, total: 7 });
    expect(c.edadEtiqueta ?? 0).toBe(0);
  });

  it("no cambia el nombre del tercero porque el archivo traiga uno solo", () => {
    const c = columnas("CXP", [
      ["Cuenta", "Nombre", "Documento", "Nit", "Nombre Tercero", "Saldo"],
      ...filas(8, (i) => [i < 4 ? "236005" : "238095", i < 4 ? "DIVIDENDOS" : "OTROS", `D-${i + 1}`, "800000001", "ALFA S.A.S.", 100_000 + i]),
    ]);
    expect(c).toMatchObject({ cuenta: 1, nit: 4, nombre: 5 });
  });

  it("deja el saldo total aunque lo vencido coincida con las edades", () => {
    const c = columnas("CAR", [
      ["NIT", "Nombre Cliente", "Documento", "Por Vencer Total", "1 a 30", "31 a 60", "Cartera Vencida", "Saldo Total Cartera"],
      ...filas(8, (i) => [nit(i), NOMBRES[i % 6], `F-${i + 1}`, 50_000, 10_000 + i, 20_000, 30_000 + i, 80_000 + i]),
    ]);
    expect(c.total).toBe(8);
  });

  it("cambia el valor original por el saldo que sí es la suma de las edades", () => {
    const c = columnas("CAR", [
      ["NIT", "Nombre Cliente", "Documento", "Total", "Pendiente pesos", "1 a 30", "31 a 60"],
      ...filas(8, (i) => [nit(i), NOMBRES[i % 6], `F-${i + 1}`, 90_000 + i, 50_000 + i, 20_000 + i, 30_000]),
    ]);
    expect(c.total).toBe(5);
  });

  it("lee los títulos cortados: «FA» es el documento y «FECHA DE V», el vencimiento", () => {
    const c = columnas("CAR", [
      ["NIT", "RAZON SOCIAL", "FA", "FECHA", "FECHA DE V", "DIAS", "TOTAL"],
      ...filas(8, (i) => [nit(i % 2), NOMBRES[i % 2], `FA-000000083${i}`, null, `2026-02-0${i + 1}`, -40 - i, 100_000 + i]),
    ]);
    expect(c).toMatchObject({ documento: 3, fecha: 4, vencimiento: 5 });
  });

  it("reconoce el cliente en su propia fila, con los documentos debajo", () => {
    const spec = sugerirSpec(descriptorModulo("CAR")!, hoja([
      ["", "Documento", "Fecha", "Vencimiento", "Saldo", "Observación"],
      ...bloques(5, (i) => [
        [nit(i), NOMBRES[i], null, null, null, null],
        [null, `F-${i}1`, "2026-01-05", "2026-02-05", 100_000 + i, "x"],
        [null, `F-${i}2`, "2026-01-06", "2026-02-06", 200_000 + i, "x"],
      ]),
    ]));
    expect(spec.columnas).toMatchObject({ nit: 1, documento: 2 });
    expect(spec.terceroModo).toBe("cabecera");
  });

  it("no propone como NIT la columna que en los documentos trae el tipo", () => {
    const c = columnas("CXP", [
      ["TR", "DOCUMEN", "", "FECHA", "VENCE", "EDAD", "AL DIA", "0 A 30", "SALDO"],
      ...bloques(24, (i) => [
        [nit(i), null, NOMBRES[i % 6], null, null, null, 0, 100_000 + i, 100_000 + i],
        ["03G2", 6790 + i, null, "2026-01-05", "2026-02-05", 16, 0, 100_000 + i, 100_000 + i],
      ]),
    ]);
    expect(c.documento).toBe(2);
    expect(c.nit ?? 0).toBe(0);
  });
});

describe("Activos fijos", () => {
  it("toma la cuenta contable, aunque venga con letras delante, y no la depreciación del mes", () => {
    const spec = sugerirSpec(descriptorModulo("AFI")!, hoja([
      ["Placa", "Descripción", "Tipo Activo", "Cta. Contable Costo", "Costo", "Depreciación mensual", "Depreciación acumulada", "Valor neto"],
      ...filas(8, (i) => [`P-${i}`, `EQUIPO ${i}`, "EQUIPOS", "AF152805", 100_000 * (i + 1), 1_000, 40_000 * (i + 1), 60_000 * (i + 1)]),
    ]));
    expect(spec.columnas).toMatchObject({ grupo: 4, costo: 5, depreciacion: 7, valorNeto: 8 });
    expect(spec.prefijoClasificador).toBe(2);
  });
});

describe("Activos fijos: títulos que nombran otra cosa", () => {
  it("«Costo del activo» y «Vida útil» no son la placa; la cuenta y el centro de costo no son importes", () => {
    const c = columnas("AFI", [
      ["Cuenta activo", "Cuenta depreciación", "Descripción", "Vida útil", "C. Costo", "Costo del activo"],
      ...filas(8, (i) => ["152410", "15921510", `EQUIPO ${i}`, 120, 10_080, 1_000_000 + i]),
    ]);
    expect(c).toMatchObject({ grupo: 1, costo: 6 });
    expect(c.placa ?? 0).toBe(0);
    expect(c.depreciacion ?? 0).toBe(0);
  });
});

describe("Ingresos", () => {
  const factura = (i: number, base: number) => [`F-${i + 1}`, "2026-01-05", NOMBRES[i % 6], 2, base / 2, base, base * 0.19, base * 1.19];

  it("propone la base que se demuestra con el IVA, aunque su título diga «total»", () => {
    const c = columnas("ING", [
      ["Numero", "Fecha", "Nombre Tercero", "Cantidad", "Valor Unitario", "Total Movimiento", "IVA", "TOTAL"],
      ...filas(8, (i) => factura(i, 100_000 * (i + 1))),
    ]);
    expect(c.valor).toBe(6);
  });

  it("no propone el valor unitario, el descuento ni el impuesto como la venta", () => {
    const c = columnas("ING", [
      ["Numero", "Fecha", "Nombre", "Nombre tercero", "Valor unitario", "Valor desc.", "Valor Impuesto Cargo"],
      ...filas(8, (i) => [`F-${i + 1}`, "2026-01-05", `PRODUCTO ${i}`, NOMBRES[i % 6], 20_000 + i, 1_000 + i, 3_800 + i]),
    ]);
    expect(c.valor ?? 0).toBe(0);
    expect(c.tercero).toBe(4);
  });
});

describe("Inventarios", () => {
  it("busca la referencia junto a su título vacío y no en una clase de producto", () => {
    const c = columnas("INV", [
      ["Cuenta LM", "ID de Pieza", null, "Descripción", "Código Comodidad", "Cantidad", "Valor Liquidable", "Inventario No-Liquidable"],
      ...filas(24, (i) => ["14300501", null, `PZ${1000 + i}`, `PRODUCTO ${i}`, i % 2 ? "DERMO" : "ORAL", 5 + i, 100_000 + i, i === 23 ? "46021" : null]),
    ]);
    expect(c).toMatchObject({ tipo: 1, referencia: 3, descripcion: 4, cantidad: 6, valorTotal: 7 });
  });

  it("toma el valor acumulado cuando el de la transacción viene todo en cero", () => {
    const c = columnas("INV", [
      ["Número de artículo", "Descripción", "Cantidad", "Valor trans.", "Cantidad acumulada", "Valor acumulado"],
      ...filas(24, (i) => [`AR-${i}`, `PRODUCTO ${i}`, null, 0, 5 + i, 100_000 + i]),
    ]);
    expect(c).toMatchObject({ referencia: 1, cantidad: 5, valorTotal: 6 });
  });
});
