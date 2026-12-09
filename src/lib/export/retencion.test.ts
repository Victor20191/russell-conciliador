import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { F350_2026, F490_2026 } from "@/lib/impuestos/__fixtures__/retencion-2026";
import { periodosRevision } from "@/lib/impuestos/retencion/periodos-revision";
import { vistasRevision } from "@/lib/impuestos/retencion/vistas";
import { cruceRetencion, type CruceRetencionVista } from "@/lib/impuestos/retencion/cruce";
import { CUENTAS_SIN_RESTA_DIAN_FABRICA, MAPEO_F350_FABRICA, TERCEROS_DIAN_FABRICA } from "@/lib/impuestos/mapeo-dian";
import { CALENDARIO_RETEFUENTE_2026 } from "@/lib/impuestos/__fixtures__/calendario-retefuente-2026";
import { oportunidadRevision } from "@/lib/impuestos/retencion/oportunidad";
import { pagosRevision } from "@/lib/impuestos/retencion/pagos";
import { excelRetencion, libroRetencion } from "./retencion";

const periodos = periodosRevision({ periodicidad: "Mensual", mesCorte: 8, formularios350: F350_2026, formularios490: F490_2026, porConfirmar: [], causales: [] });
const vista = vistasRevision(periodos);
const tercero = (nit: string | null, nombre: string, saldoFinal: number) => ({ cuentaCliente: "23650501", nombreCuenta: "Retención salarios", cuentaRussell: "236505", nit, nombreTercero: nombre, saldoInicial: 0, saldoFinal });
const cruce: CruceRetencionVista = {
  estado: "listo", mensaje: null, umbral: 6_000, inicioEnero: true,
  balance: { id: 1, periodo: "Enero 2026 – Agosto 2026", descripcion: "Balance agosto 2026 · v1", periodoInicio: "2026-01-01", periodoFin: "2026-08-31" },
  resultado: cruceRetencion({
    periodos, mapeo: MAPEO_F350_FABRICA, sinRestaDian: new Set(CUENTAS_SIN_RESTA_DIAN_FABRICA), tercerosDian: TERCEROS_DIAN_FABRICA, nombresRussell: new Map(),
    filasContables: [tercero("800111222", "PROVEEDOR A", -1_074_373_000), tercero("800197268", "DIAN", 900_000_000)], inicioEnero: true, restarSaldoInicial: false, umbral: 6_000,
    marcas: [{ clave: "236705", numero: 1, nota: "Falta la contabilidad del reteIVA", referenciaAnexo: "PT-RET-02", diferencia: 17_817_000, marcadoPor: "Senior", marcadoEn: "2026-10-31T15:00:00.000Z" }],
  }),
};
const meta = { cliente: "CLIENTE DE PRUEBA S.A.S.", nit: "900123456", anio: 2026, corte: "Precierre con fecha de corte al 31 de agosto de 2026", periodicidad: "Mensual" };
const formularios = [{ periodo: "Enero", formulario: "350", numero: "3510673781751", estado: "Confirmado", correccionDe: "3510669606483", concepto: null, numeroPagado: null, fecha: "2026-04-07", autoadhesivo: "91900433058007", corregidoAMano: "" }];

/** Valor de la última columna de la fila cuya primera celda es `etiqueta`. */
function totalDe(ws: ExcelJS.Worksheet, etiqueta: string): unknown {
  let valor: unknown;
  ws.eachRow((fila) => { if (fila.getCell(1).value === etiqueta) valor = fila.getCell(fila.cellCount).value; });
  return valor;
}

describe("Excel de una revisión de Retención en la fuente", () => {
  it("tres hojas: por meses, acumulado y formularios", () => {
    expect(libroRetencion(meta, vista, formularios).worksheets.map((w) => w.name)).toEqual(["Por meses", "Acumulado", "Formularios"]);
  });

  it("los totales acumulados son los de la pantalla", () => {
    const wb = libroRetencion(meta, vista, formularios);
    for (const nombre of ["Por meses", "Acumulado"]) {
      const ws = wb.getWorksheet(nombre)!;
      expect(totalDe(ws, "Total retenciones renta y complementario"), nombre).toBe(1_074_373_000);
      expect(totalDe(ws, "Total retenciones IVA"), nombre).toBe(17_817_000);
      expect(totalDe(ws, "Total pagado"), nombre).toBe(1_085_860_000);
    }
  });

  it("con el cruce: hoja «Cruce contable» con el total 136, todos los terceros (la DIAN tachada) y las marcas", () => {
    const wb = libroRetencion(meta, vista, formularios, { cruce });
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Por meses", "Acumulado", "Formularios", "Cruce contable"]);
    const ws = wb.getWorksheet("Cruce contable")!;
    const filas: ExcelJS.Row[] = [];
    ws.eachRow((f) => filas.push(f));
    const total = filas.find((f) => f.getCell(1).value === "Total retenciones (136)")!;
    expect([total.getCell(4).value, total.getCell(5).value]).toEqual([1_092_190_000, 1_074_373_000]);
    const dian = filas.find((f) => f.getCell(4).value === "800197268")!;
    expect(dian.getCell(8).value).toBe("DIAN · se resta");
    expect(dian.font?.strike).toBe(true);
    const marca = filas.find((f) => f.getCell(3).value === "Falta la contabilidad del reteIVA")!;
    expect([marca.getCell(1).value, marca.getCell(4).value]).toEqual([1, "PT-RET-02"]);
  });

  it("con la resta del saldo inicial: lo dice arriba, tacha al tercero sin movimiento y del que se movió solo su saldo inicial", () => {
    const conInicial = (nit: string, nombre: string, saldoFinal: number, saldoInicial: number) => ({ ...tercero(nit, nombre, saldoFinal), saldoInicial });
    const resultado = cruceRetencion({
      periodos, mapeo: MAPEO_F350_FABRICA, sinRestaDian: new Set(CUENTAS_SIN_RESTA_DIAN_FABRICA), tercerosDian: TERCEROS_DIAN_FABRICA, nombresRussell: new Map(),
      filasContables: [conInicial("Generico", "Genérico", -500_000, -500_000), conInicial("800111222", "PROVEEDOR A", -150_000, -100_000)], inicioEnero: true, restarSaldoInicial: true, umbral: 6_000, marcas: [],
    });
    const ws = libroRetencion(meta, vista, formularios, { cruce: { ...cruce, resultado } }).getWorksheet("Cruce contable")!;
    const filas: ExcelJS.Row[] = [];
    ws.eachRow((f) => filas.push(f));
    expect(filas.some((f) => String(f.getCell(1).value).startsWith("Se restó el saldo inicial de 2 terceros en 1 cuenta, por 600.000 (el balance empieza el 1 de enero: se resta siempre)"))).toBe(true);
    const generico = filas.find((f) => f.getCell(4).value === "Generico")!;
    expect(generico.getCell(8).value).toBe("Saldo inicial · se resta");
    expect(generico.font?.strike).toBe(true);
    const proveedor = filas.find((f) => f.getCell(4).value === "800111222")!;
    expect(proveedor.getCell(8).value).toBe("Saldo inicial · se resta");
    expect(proveedor.font?.strike).toBeFalsy();
    expect(proveedor.getCell(6).font?.strike).toBe(true);
    const total = filas.find((f) => f.getCell(1).value === "Total retenciones (136)")!;
    expect(total.getCell(5).value).toBe(50_000);
  });

  it("sin balance para el cruce, la hoja lo explica", () => {
    const ws = libroRetencion(meta, vista, formularios, { cruce: { estado: "sin_balance", mensaje: "No hay un balance cerrado con corte en 2026-08.", balance: null, umbral: 6_000 } }).getWorksheet("Cruce contable")!;
    expect(ws.getRow(4).getCell(1).value).toBe("No hay un balance cerrado con corte en 2026-08.");
  });

  it("con oportunidad y pagos: sus dos hojas con los estados y la diferencia de enero", () => {
    const oportunidad = oportunidadRevision({ anio: 2026, nit: "900123459", periodos, calendario: CALENDARIO_RETEFUENTE_2026, calendarioAplica: true, marcas: [] });
    const pagos = pagosRevision({ anio: 2026, periodos, marcas: [] });
    const wb = libroRetencion(meta, vista, formularios, { cruce, oportunidad, pagos });
    expect(wb.worksheets.map((w) => w.name).slice(-2)).toEqual(["Oportunidad", "Pagos efectuados"]);
    const filasDe = (ws: ExcelJS.Worksheet) => { const f: ExcelJS.Row[] = []; ws.eachRow((r) => f.push(r)); return f; };
    const enero = filasDe(wb.getWorksheet("Oportunidad")!).find((r) => r.getCell(1).value === "Enero")!;
    expect([4, 6, 8, 10, 11, 12, 13, 14].map((c) => enero.getCell(c).value)).toEqual(["4911086421291", "", "20/02/2026", "20/02/2026", "", "Falta el original", "Oportuno", "Sin pago"]);
    const agosto = filasDe(wb.getWorksheet("Oportunidad")!).find((r) => r.getCell(1).value === "Agosto")!;
    expect([6, 11, 14].map((c) => agosto.getCell(c).value)).toEqual(["4911175045977", "18/09/2026", "Oportuno"]);
    const pagoEnero = filasDe(wb.getWorksheet("Pagos efectuados")!).find((r) => r.getCell(1).value === "Enero")!;
    expect([pagoEnero.getCell(8).value, pagoEnero.getCell(9).value, pagoEnero.getCell(10).value, pagoEnero.getCell(11).value]).toEqual([6_786_000, "Diferencia en el pago", 8_942_000, -2_156_000]);
    expect(pagoEnero.getCell(7).value).toBe(122_704_000);
    expect(pagoEnero.getCell(13).value).toBe("Falta el 490 concepto 62");
    expect(pagoEnero.getCell(14).value).toBe(0);
  });

  it("con saldos restados: su hoja con cada tercero, el total y la marca; sin resta no hay hoja", () => {
    const detalle = {
      filas: [{ nit: "900000002", nombre: "Alfa S.A.S.", cuentaCliente: "23651501", nombreCuenta: "Honorarios", cuentaRussell: "236515", saldoInicial: 20_000, saldoFinal: 20_000, restado: 20_000 }],
      terceros: 1, cuentas: 1, total: 20_000,
      marcas: {
        marcas: [{ numero: 3, nota: "Retenciones de diciembre pagadas en enero", referenciaAnexo: null, diferencia: 20_000, monto: 20_000, marcadoPor: null, marcadoEn: "2026-11-06T00:00:00.000Z" }],
        explicado: 20_000, porExplicar: 0, explicada: true,
      },
    };
    const ws = libroRetencion(meta, vista, formularios, { cruce, saldoInicialRestado: detalle }).getWorksheet("Saldos restados")!;
    const filas: unknown[][] = [];
    ws.eachRow((r) => filas.push((r.values as unknown[]).slice(1)));
    expect(filas.some((f) => String(f[0]).startsWith("Marca 3: Retenciones de diciembre"))).toBe(true);
    expect(filas).toContainEqual(["900000002", "Alfa S.A.S.", "23651501", "Honorarios", "236515", 20_000, 20_000, 20_000]);
    const total = filas.at(-1)!;
    expect([total[0], total[7]]).toEqual(["Total restado", 20_000]);
    expect(libroRetencion(meta, vista, formularios, { cruce }).getWorksheet("Saldos restados")).toBeUndefined();
  });

  it("se escribe con la marca y se vuelve a leer", async () => {
    const buffer = await excelRetencion(meta, vista, formularios);
    const leido = new ExcelJS.Workbook();
    await leido.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(leido.getWorksheet("Formularios")!.getRow(5).getCell(3).value).toBe("3510673781751");
  });
});
