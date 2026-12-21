import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import type { FilaAuxiliarIca } from "@/lib/impuestos/autoreteica/auxiliar-mapeo";
import { completitudIca, textoCeldaCompletitudIca, valoresIca, type DeclaracionCompletitudIca, type MunicipioCargueCompletitudIca } from "@/lib/impuestos/autoreteica/completitud";
import { compararBalanceIca } from "@/lib/impuestos/autoreteica/balance-ingresos";
import { conciliarIca } from "@/lib/impuestos/autoreteica/conciliacion";
import { claveBalanceIca, claveMunicipioIca, valorarExclusionesIca } from "@/lib/impuestos/autoreteica/marcas-conciliacion";
import type { ValoresConfirmadosIca } from "@/lib/impuestos/autoreteica/revision";
import { excelAutoreteica, libroAutoreteica, type DatosCargueIcaExcel } from "./autoreteica";

// Fixture ANONIMIZADO: cliente ficticio; municipios y cifras de los casos del PROMPT §8.

const VACIOS: ValoresConfirmadosIca = {
  base: null, autorretencionIca: null, sancion1: null, sancion2: null, intereses: null, bomberil: null,
  avisosTableros: null, seguridad: null, retencionesAFavor: null, totalAPagar: null, reteicaTerceros: null, saldoFavorAnterior: null, saldoAFavor: null, otroSuma: null, otroResta: null,
};

const municipio = (municipioId: number, nombre: string, periodicidad: string, extra: Partial<MunicipioCargueCompletitudIca> = {}): MunicipioCargueCompletitudIca => ({
  municipioId, nombre, departamento: "Departamento", periodicidad, estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null, ...extra,
});

const declaracion = (id: number, municipioId: number, nombre: string, mesFinal: number | null, extra: Partial<DeclaracionCompletitudIca> = {}): DeclaracionCompletitudIca => ({
  id, municipioId, municipio: nombre, departamento: "Departamento", estado: "confirmado", mesFinal, periodicidad: null, clase: "rete_auto", tipo: "inicial",
  numero: `N-${id}`, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaLimiteLeida: null, fechaPago: null, valores: VACIOS, tiposSancion: {},
  nombreArchivo: `archivo-${id}.pdf`, confirmadoEn: `2026-09-0${(id % 9) + 1}T15:00:00.000Z`, creadoEn: "2026-09-01T14:00:00.000Z", ...extra,
});

const municipios = [
  municipio(1, "Neiva", "Mensual"),
  municipio(2, "Cúcuta", "Bimestral"),
  municipio(3, "Ibagué", "Bimestral", { estado: "retirado", motivoRetiro: "El cliente no opera allí", retiradoPor: "Senior", retiradoEn: "2026-09-10T15:00:00.000Z" }),
];
const declaraciones = [
  declaracion(1, 1, "Neiva", 1, {
    fechaPresentacion: "2026-02-20",
    valores: { ...VACIOS, base: "208179000.00", autorretencionIca: "833000.00", reteicaTerceros: "15000.00", otroResta: "5000.00", totalAPagar: "848000.00" },
  }),
  declaracion(2, 1, "Neiva", 2, { estado: "por_confirmar" }),
  declaracion(3, 2, "Cúcuta", 8, { numero: "042408", valores: { ...VACIOS, totalAPagar: "3500000.00" } }),
  declaracion(4, 2, "Cúcuta", 8, {
    tipo: "correccion",
    numero: "051120",
    numeroCorregido: "042408",
    valores: { ...VACIOS, sancion1: "262000.00", totalAPagar: "4067000.00" },
    tiposSancion: { sancion_1: { tipo: "otra", cual: "por no enviar información" } },
  }),
  // La base no viene en el formulario: se calculó con la tarifa (2.100.000 ÷ 4,2 por mil).
  declaracion(5, 1, "Neiva", 9, { periodicidad: "Mensual", baseCalculada: true, explicacionSuma: "El pago se hizo con otro formulario.", valores: { ...VACIOS, base: "500000000.00", autorretencionIca: "2100000.00" } }),
  declaracion(6, 3, "Ibagué", 2),
];
const causales = [{ municipioId: 2, mesFinal: 2, causal: "Sin operaciones en el bimestre", registradoPor: "Staff", registradoEn: "2026-09-02T15:00:00.000Z" }];
const vencimientos = [{ municipioId: 1, mesFinal: 1, fecha: "2026-02-18" }];
const completitud = completitudIca({ mesCorte: 8, municipios, declaraciones, causales, vencimientos });
const meta = { cliente: "COMERCIALIZADORA EJEMPLO S.A.S.", nit: "900123456", anio: 2026, corte: "Precierre con fecha de corte al 31 de agosto de 2026" };
const datos: DatosCargueIcaExcel = { completitud, declaraciones, vencimientos, conciliacion: { archivos: [], mesesSinAuxiliar: [], resultado: null, balance: null, exclusiones: [] } };

function filas(ws: ExcelJS.Worksheet): ExcelJS.Row[] {
  const salida: ExcelJS.Row[] = [];
  ws.eachRow((f) => salida.push(f));
  return salida;
}

describe("Excel de un cargue de AutoReteICA", () => {
  it("sin el auxiliar de ingresos, dos hojas: Completitud y Declaraciones", () => {
    expect(libroAutoreteica(meta, datos).worksheets.map((w) => w.name)).toEqual(["Completitud", "Declaraciones"]);
  });

  it("Completitud: el resumen, una columna por mes hasta el corte y el estado de cada período en texto", () => {
    const ws = libroAutoreteica(meta, datos).getWorksheet("Completitud")!;
    const todas = filas(ws);
    expect(todas.some((f) => f.getCell(1).value === "3 de 12 períodos completos · 1 por confirmar · 0 municipios sin documentos")).toBe(true);
    const encabezado = todas.find((f) => f.getCell(1).value === "Municipio")!;
    expect(encabezado.getCell(4).value).toBe("Enero");
    expect(encabezado.getCell(11).value).toBe("Agosto");
    expect(encabezado.getCell(12).value).toBe("Completos");
    const neiva = todas.find((f) => f.getCell(1).value === "Neiva")!;
    expect(neiva.getCell(4).value).toBe("Completo");
    expect(neiva.getCell(5).value).toBe("Por confirmar");
    expect(neiva.getCell(6).value).toBe("Falta");
    expect(neiva.getCell(12).value).toBe("1 de 8");
    const cucuta = todas.find((f) => f.getCell(1).value === "Cúcuta")!;
    // El bimestre ocupa sus dos meses: la celda de enero (unida con febrero) lleva el estado.
    expect(cucuta.getCell(4).value).toBe("Sin declaración · causal: Sin operaciones en el bimestre");
    expect(cucuta.getCell(4).isMerged).toBe(true);
    expect(cucuta.getCell(10).value).toBe("Completo · con corrección");
    // Retirados y fuera de los períodos esperados, aparte.
    expect(todas.some((f) => f.getCell(1).value === "Ibagué" && f.getCell(4).value === "El cliente no opera allí")).toBe(true);
    const fuera = todas.find((f) => f.getCell(1).value === "Neiva" && f.getCell(2).value === "Septiembre")!;
    expect(fuera.getCell(6).value).toBe("Septiembre es posterior al corte (agosto).");
  });

  it("Declaraciones: una fila por confirmada o por confirmar, con los campos, el vencimiento, los días y si cuenta", () => {
    const ws = libroAutoreteica(meta, datos).getWorksheet("Declaraciones")!;
    const todas = filas(ws);
    const encabezado = todas.find((f) => f.getCell(1).value === "Municipio")!;
    const columna = (titulo: string) => encabezado.values instanceof Array ? (encabezado.values as unknown[]).indexOf(titulo) : -1;
    const cuerpo = todas.filter((f) => f.number > encabezado.number);
    expect(cuerpo).toHaveLength(6);
    const enero = cuerpo.find((f) => f.getCell(1).value === "Neiva" && f.getCell(3).value === "Enero")!;
    expect(enero.getCell(columna("4 Base gravable")).value).toBe(208_179_000);
    expect(enero.getCell(columna("13 Total a pagar")).value).toBe(848_000);
    expect(enero.getCell(columna("10 Sanción 1")).value).toBeNull(); // «No viene» queda vacío
    expect(enero.getCell(columna("Tipo de la sanción 1 (10)")).value).toBe("");
    expect(enero.getCell(columna("7 ReteICA a terceros")).value).toBe(15_000);
    // El orden de «Revisar»: la ReteICA (7) después del 6.3, los otros que suman o restan entre el 12 y
    // el 13, y el saldo a favor (14) al final.
    expect(columna("7 ReteICA a terceros")).toBe(columna("6.3 Seguridad") + 1);
    expect(columna("8 Retenciones que le practicaron")).toBe(columna("7 ReteICA a terceros") + 1);
    expect(columna("9 Saldo a favor anterior")).toBe(columna("8 Retenciones que le practicaron") + 1);
    expect(columna("Otros que suman")).toBe(columna("12 Intereses de mora") + 1);
    expect(columna("Otros que restan")).toBe(columna("12 Intereses de mora") + 2);
    expect(columna("13 Total a pagar")).toBe(columna("12 Intereses de mora") + 3);
    expect(columna("14 Saldo a favor")).toBe(columna("13 Total a pagar") + 1);
    // Como en «Revisar», los datos de la presentación van antes que los valores.
    expect(columna("1 Fecha de vencimiento (Excel)")).toBe(columna("Estado") + 1);
    expect(columna("4 Base gravable")).toBe(columna("Días calendario (presentación menos vencimiento)") + 1);
    // El tipo de cada sanción va después de los valores.
    expect(columna("Tipo de la sanción 1 (10)")).toBe(columna("14 Saldo a favor") + 1);
    expect(columna("Tipo de la sanción 2 (11)")).toBe(columna("14 Saldo a favor") + 2);
    // Después, si la base gravable se calculó con la tarifa (el formulario no la trae).
    expect(columna("Base gravable (4) calculada")).toBe(columna("14 Saldo a favor") + 3);
    // Y la explicación de la diferencia en la suma, como la escribió quien revisó.
    expect(columna("Explicación de la diferencia en la suma")).toBe(columna("14 Saldo a favor") + 4);
    expect(columna("Cuenta en la completitud")).toBe(columna("14 Saldo a favor") + 5);
    expect(enero.getCell(columna("Base gravable (4) calculada")).value).toBe("");
    expect(enero.getCell(columna("Explicación de la diferencia en la suma")).value).toBe("");
    const septiembre = cuerpo.find((f) => f.getCell(1).value === "Neiva" && f.getCell(3).value === "Septiembre")!;
    expect(septiembre.getCell(columna("4 Base gravable")).value).toBe(500_000_000);
    expect(septiembre.getCell(columna("Base gravable (4) calculada")).value).toBe("Sí: no viene en el formulario; valor ÷ tarifa");
    expect(septiembre.getCell(columna("Explicación de la diferencia en la suma")).value).toBe("El pago se hizo con otro formulario.");
    // La fecha de pago está en pausa: después de la presentación va el radicado.
    expect(columna("3 Radicado")).toBe(columna("2 Fecha de presentación") + 1);
    expect((encabezado.values as unknown[]).some((t) => /fecha de pago/i.test(String(t)))).toBe(false);
    expect(enero.getCell(columna("Otros que suman")).value).toBeNull();
    expect(enero.getCell(columna("Otros que restan")).value).toBe(5_000);
    expect(enero.getCell(columna("1 Fecha de vencimiento (Excel)")).value).toEqual(new Date(Date.UTC(2026, 1, 18)));
    expect(enero.getCell(columna("Días calendario (presentación menos vencimiento)")).value).toBe(2);
    expect(enero.getCell(columna("Cuenta en la completitud")).value).toBe("Sí");
    const inicialCucuta = cuerpo.find((f) => f.getCell(columna("3 Radicado")).value === "042408")!;
    expect(inicialCucuta.getCell(columna("Cuenta en la completitud")).value).toBe("No: la reemplaza una corrección.");
    const correccion = cuerpo.find((f) => f.getCell(columna("3 Radicado")).value === "051120")!;
    expect(correccion.getCell(5).value).toBe("Corrección");
    expect(correccion.getCell(6).value).toBe("042408");
    expect(correccion.getCell(columna("10 Sanción 1")).value).toBe(262_000);
    expect(correccion.getCell(columna("Tipo de la sanción 1 (10)")).value).toBe("Otra: por no enviar información");
    expect(cuerpo.find((f) => f.getCell(1).value === "Ibagué")!.getCell(columna("Cuenta en la completitud")).value).toBe("No: el municipio está retirado de este cargue.");
    expect(cuerpo.find((f) => f.getCell(8).value === "Por confirmar")!.getCell(columna("Cuenta en la completitud")).value).toBe("No: está por confirmar.");
  });

  it("el texto de la celda dice la corrección, los establecimientos y lo que queda por confirmar", () => {
    const celda = completitud.filas.find((f) => f.nombre === "Cúcuta")!.celdas.find((c) => c.mesFinal === 8)!;
    expect(textoCeldaCompletitudIca({ ...celda, establecimientos: 3, porConfirmar: 1 })).toBe("Completo · con corrección · 3 establecimientos · 1 por confirmar");
  });

  it("Conciliación: los totales, cada municipio con sus marcas, las cuentas excluidas y lo que no cae en un municipio", () => {
    const ingreso = (valor: string, extra: Partial<FilaAuxiliarIca>): FilaAuxiliarIca => ({ cuenta: "413501", nombreCuenta: "Ventas", centro: null, nombreCentro: null, municipio: null, mes: null, valor, ...extra });
    const delCargue = [municipio(1, "Neiva", "Mensual"), municipio(2, "Cúcuta", "Mensual")];
    const bases = [declaracion(11, 1, "Neiva", 1, { valores: { ...VACIOS, base: "100000.00" } }), declaracion(12, 2, "Cúcuta", 1, { estado: "por_confirmar" })];
    const enero = completitudIca({ mesCorte: 1, municipios: delCargue, declaraciones: bases, causales: [] });
    const resultado = conciliarIca({
      completitud: enero,
      valores: valoresIca(enero, bases),
      auxiliar: [
        ingreso("150000.50", { municipio: "Neiva" }),
        ingreso("7000.00", { cuenta: "421005", nombreCuenta: "Rendimientos", municipio: "Neiva" }),
        ingreso("900.00", { municipio: "Sabaneta" }),
        ingreso("80.00", { centro: "12", nombreCentro: "Bodega" }),
      ],
      catalogo: [],
      ubicaciones: [],
      excluidas: new Set(["421005"]),
      marcas: [
        { clave: claveMunicipioIca(1), numero: 2, nota: "Facturado desde otra ciudad", referenciaAnexo: "PT-1", diferencia: 50_000.5, monto: 50_000, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z" },
        { clave: claveMunicipioIca(9), numero: 3, nota: "De un municipio retirado", referenciaAnexo: null, diferencia: 10, monto: 10, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z" },
      ],
      umbral: 2_000,
      mesCorte: 1,
    });
    const exclusiones = valorarExclusionesIca(
      [{ numero: 1, nota: "No se declaran en el ICA", referenciaAnexo: null, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z", soportes: [], cuentas: [{ cuenta: "421005", nombre: "Rendimientos" }] }],
      resultado.cuentas,
    );
    const ws = libroAutoreteica(meta, {
      ...datos,
      completitud: enero,
      conciliacion: { archivos: [], mesesSinAuxiliar: [], resultado, balance: { hay: false, mensaje: "No hay un balance cerrado.", marcasSinFila: [] }, exclusiones },
    }).getWorksheet("Conciliación")!;
    const todas = filas(ws);
    const fila = (columnaA: string, desde = 0) => todas.find((f) => f.number > desde && f.getCell(1).value === columnaA)!;
    expect(fila("Base declarada (campo 4)").getCell(5).value).toBe(100_000);
    expect(fila("Auxiliar de ingresos").getCell(5).value).toBe(157_980.5);
    expect(fila("Balance cerrado (cuentas 4)").getCell(6).value).toBe("No hay un balance cerrado.");
    expect(fila("Cuentas excluidas de la base").getCell(5).value).toBe(7_000);
    const tabla = fila("Por municipio").number;
    const neiva = fila("Neiva", tabla);
    expect([5, 6, 7, 8, 9, 10, 11].map((c) => neiva.getCell(c).value)).toEqual([100_000, 150_000.5, 50_000.5, "2", 50_000, 0.5, "Explicada"]);
    expect(neiva.getCell(12).value).toBe("Aparte, 7.000 de cuentas excluidas de la base");
    expect([7, 9, 11].map((c) => fila("Cúcuta", tabla).getCell(c).value)).toEqual([null, null, "Falta confirmar"]);
    const marcas = fila("Marcas de los municipios").number;
    expect([2, 3, 5, 6, 12].map((c) => fila("Neiva", marcas).getCell(c).value)).toEqual([2, "PT-1", 50_000, "Ana", "Facturado desde otra ciudad"]);
    expect(fila("Municipio (retirado del cargue)", marcas).getCell(5).value).toBe(10);
    expect([2, 5, 12].map((c) => fila("421005 · Rendimientos").getCell(c).value)).toEqual([1, 7_000, "No se declaran en el ICA"]);
    expect(fila("Sabaneta").getCell(5).value).toBe(900);
    expect(fila("12 · Bodega").getCell(5).value).toBe(80);
    expect(todas.some((f) => String(f.getCell(1).value).startsWith("Auxiliar frente al balance"))).toBe(false);
  });

  it("Conciliación: con balance, resta las excluidas de los dos y lista las cuentas que valen distinto con sus marcas", () => {
    const uno = completitudIca({ mesCorte: 1, municipios: [municipio(1, "Neiva", "Mensual")], declaraciones: [], causales: [] });
    const ingreso = (cuenta: string, nombreCuenta: string, valor: string): FilaAuxiliarIca => ({ cuenta, nombreCuenta, centro: null, nombreCentro: null, municipio: "Neiva", mes: null, valor });
    const excluidas = new Set(["421005"]);
    const resultado = conciliarIca({
      completitud: uno, valores: valoresIca(uno, []), auxiliar: [ingreso("413501", "Ventas", "90000.00"), ingreso("421005", "Rendimientos", "7000.00")],
      catalogo: [], ubicaciones: [], excluidas, marcas: [], umbral: 2_000, mesCorte: 1,
    });
    const marca = (cuenta: string, numero: number, monto: number) => ({ clave: claveBalanceIca(cuenta), numero, nota: "Vienen en otro anexo", referenciaAnexo: "PT-9", diferencia: monto, monto, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z" });
    const comparacion = compararBalanceIca({
      auxiliar: resultado.cuentas,
      balance: [{ codigo: "413501", nombre: "Ventas", valor: "90000.00" }, { codigo: "421005", nombre: "Rendimientos", valor: "7000.00" }, { codigo: "429505", nombre: "Aprovechamientos", valor: "5000.00" }],
      excluidas, marcas: [marca("429505", 1, -5_000), marca("428000", 2, 30)], umbral: 2_000,
    });
    const ws = libroAutoreteica(meta, {
      ...datos, completitud: uno,
      conciliacion: { archivos: [], mesesSinAuxiliar: [], resultado, balance: { hay: true, id: 1, descripcion: "Balance enero 2026", ...comparacion }, exclusiones: [] },
    }).getWorksheet("Conciliación")!;
    const todas = filas(ws);
    const fila = (columnaA: string, desde = 0) => todas.find((f) => f.number > desde && f.getCell(1).value === columnaA)!;
    const delBalance = fila("Balance cerrado (cuentas 4)").number;
    expect([fila("Auxiliar de ingresos"), fila("  Queda en la base"), fila("  Menos cuentas excluidas", delBalance), fila("  Queda en la base", delBalance)].map((f) => f.getCell(5).value)).toEqual([97_000, 90_000, 7_000, 95_000]);
    expect([5, 6].map((c) => fila("Auxiliar menos balance").getCell(c).value)).toEqual([-5_000, "Diferencia explicada"]);
    const tabla = fila("Auxiliar frente al balance, por cuenta").number;
    expect([5, 6, 7, 8, 9, 10, 11].map((c) => fila("429505 · Aprovechamientos", tabla).getCell(c).value)).toEqual([null, 5_000, -5_000, "1", -5_000, 0, "Explicada"]);
    const marcas = fila("Marcas de las cuentas frente al balance").number;
    expect([2, 3, 5, 12].map((c) => fila("429505 · Aprovechamientos", marcas).getCell(c).value)).toEqual([1, "PT-9", -5_000, "Vienen en otro anexo"]);
    expect(fila("428000 (ya no está en ninguno de los dos)", marcas).getCell(2).value).toBe(2);
  });

  it("se escribe con la marca (Arial)", async () => {
    const buffer = await excelAutoreteica(meta, datos);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Completitud", "Declaraciones"]);
    expect(wb.getWorksheet("Completitud")!.getCell("A1").font?.name).toBe("Arial");
  });
});
