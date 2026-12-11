import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { llaveMunicipio } from "@/lib/impuestos/autoreteica/municipios";
import {
  cierrePeriodoIso,
  crearPlantillaVencimientosIca,
  fechaDeCelda,
  fechaIsoATexto,
  HEADERS_PLANTILLA_VENCIMIENTOS_ICA,
  HOJA_VENCIMIENTOS_ICA,
  nombrePlantillaVencimientosIca,
  parseVencimientosIcaWorkbook,
  problemaFechaVencimiento,
  type MunicipioDelClienteIca,
} from "./vencimientos-ica";

const CLIENTE = { name: "KAKARAKA S.A.S.", nit: "800070771", code: "C-1" };
const OTRO = { name: "OTRO CLIENTE S.A.S.", nit: "900111222", code: "C-2" };

function municipio(municipioId: number, nombre: string, departamento: string, periodicidad: "Mensual" | "Bimestral", activo = true): MunicipioDelClienteIca {
  return { municipioId, nombre, departamento, llave: llaveMunicipio(nombre, departamento), periodicidad, activo };
}

const MUNICIPIOS = [
  municipio(1, "Itagüí", "Antioquia", "Mensual"),
  municipio(2, "Bogotá", "Bogotá, D. C.", "Bimestral"),
  municipio(3, "Rionegro", "Antioquia", "Mensual", false),
];
const CONTEXTO = { anio: 2026, cliente: CLIENTE, municipios: MUNICIPIOS };

async function plantilla(): Promise<Buffer> {
  return crearPlantillaVencimientosIca({ cliente: CLIENTE, anio: 2026, municipios: MUNICIPIOS, existentes: [{ municipioId: 2, mesFinal: 8, fecha: "2026-09-18" }] });
}

async function editar(buffer: Buffer, cambio: (ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  cambio(wb.getWorksheet(HOJA_VENCIMIENTOS_ICA)!, wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("fechas de la plantilla", () => {
  it("lee fechas de Excel, números de serie y texto", () => {
    expect(fechaDeCelda(new Date("2026-09-05T00:00:00.000Z"))).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda(46270)).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda("5/9/2026")).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda("05-09-2026")).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda("2026-09-05")).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda({ formula: "DATE(2026,9,5)", result: new Date("2026-09-05T00:00:00.000Z") } as ExcelJS.CellValue)).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda(null)).toEqual({ vacia: true });
    expect(fechaDeCelda("  ")).toEqual({ vacia: true });
    expect(fechaDeCelda("31/02/2026")).toEqual({ invalida: "31/02/2026" });
    expect(fechaDeCelda("mañana")).toEqual({ invalida: "mañana" });
  });

  it("la fecha va después del cierre del período y a no más de un año", () => {
    expect(cierrePeriodoIso(2026, 2)).toBe("2026-02-28");
    expect(cierrePeriodoIso(2028, 2)).toBe("2028-02-29");
    expect(problemaFechaVencimiento("2026-09-18", 2026, 8)).toBeNull();
    expect(problemaFechaVencimiento("2026-08-31", 2026, 8)).toMatch(/no es posterior al cierre del período \(31\/08\/2026\)/);
    expect(problemaFechaVencimiento("2027-12-01", 2026, 8)).toMatch(/más de un año/);
    expect(problemaFechaVencimiento("2027-01-20", 2026, 12)).toBeNull();
    expect(fechaIsoATexto("2026-01-05")).toBe("05/01/2026");
  });
});

describe("plantilla de vencimientos", () => {
  it("sale llena con los municipios activos del cliente y sus períodos del año", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await plantilla()) as unknown as Parameters<typeof wb.xlsx.load>[0]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Vencimientos", "Instrucciones"]);
    const ws = wb.getWorksheet("Vencimientos")!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual([...HEADERS_PLANTILLA_VENCIMIENTOS_ICA]);
    // Bogotá (bimestral, 6) y luego Itagüí (mensual, 12); Rionegro está desactivado.
    expect(ws.rowCount).toBe(1 + 6 + 12);
    expect((ws.getRow(2).values as unknown[]).slice(1, 6)).toEqual(["Bogotá", "Bogotá, D. C.", 2026, "Bimestre 01 · Enero-Febrero", 2]);
    expect((ws.getRow(5).values as unknown[]).slice(1, 7)).toEqual(["Bogotá", "Bogotá, D. C.", 2026, "Bimestre 04 · Julio-Agosto", 8, new Date("2026-09-18T00:00:00.000Z")]);
    expect((ws.getRow(8).values as unknown[]).slice(1, 6)).toEqual(["Itagüí", "Antioquia", 2026, "Enero", 1]);
    const instrucciones = wb.getWorksheet("Instrucciones")!;
    expect(instrucciones.getCell("B1").value).toBe("KAKARAKA S.A.S. · 800070771");
    expect(instrucciones.getCell("B2").value).toBe(2026);
    expect(nombrePlantillaVencimientosIca(CLIENTE, 2026)).toBe("Vencimientos_ICA_C-1_2026.xlsx");
  });

  it("devuelta sin tocar, lee la fecha ya cargada y omite las vacías", async () => {
    const lectura = await parseVencimientosIcaWorkbook(await plantilla(), CONTEXTO);
    expect(lectura.errores).toEqual([]);
    expect(lectura.filas).toEqual([{ fila: 5, municipioId: 2, municipio: "Bogotá · Bogotá, D. C.", mesFinal: 8, fecha: "2026-09-18" }]);
    expect(lectura.sinFecha).toBe(17);
  });

  it("lee las fechas escritas y valida cada fila", async () => {
    const archivo = await editar(await plantilla(), (ws) => {
      ws.getCell("F8").value = "15/02/2026"; // Itagüí, enero: texto
      ws.getCell("F9").value = new Date("2026-03-13T00:00:00.000Z"); // Itagüí, febrero: fecha
      ws.getCell("E3").value = 3; // Bogotá es bimestral: el 3 no cierra un bimestre
      ws.getCell("F3").value = "15/04/2026";
      ws.getCell("F10").value = "31/02/2026"; // Itagüí, marzo: no existe
      ws.getCell("F11").value = "15/04/2026"; // Itagüí, abril: antes del cierre
      ws.addRow(["Rionegro", "Antioquia", 2026, "", 5, "10/06/2026"]);
      ws.addRow(["Cali", "Valle", 2026, "", 5, "10/06/2026"]);
      ws.addRow(["Itagui", "Antioquia", 2025, "", 5, "10/06/2025"]);
      ws.addRow(["Itagüí", "", 2026, "Septiembre", null, "12/10/2026"]); // sin departamento ni mes: por el nombre y el período
      ws.addRow(["Itagüí", "Antioquia", 2026, "", 9, "13/10/2026"]); // repite septiembre con otra fecha
    });
    const lectura = await parseVencimientosIcaWorkbook(archivo, CONTEXTO);
    expect(lectura.filas.map((f) => [f.fila, f.municipioId, f.mesFinal, f.fecha])).toEqual([
      [5, 2, 8, "2026-09-18"],
      [8, 1, 1, "2026-02-15"],
      [9, 1, 2, "2026-03-13"],
      [23, 1, 9, "2026-10-12"],
    ]);
    expect(lectura.errores).toEqual([
      { hoja: "Vencimientos", fila: 3, mensaje: "Bogotá declara bimestral: el mes final es febrero, abril, junio, agosto, octubre y diciembre, no el 3." },
      { hoja: "Vencimientos", fila: 10, mensaje: "«31/02/2026» no es una fecha válida (DD/MM/AAAA)." },
      { hoja: "Vencimientos", fila: 11, mensaje: "La fecha 15/04/2026 no es posterior al cierre del período (30/04/2026): el vencimiento va después." },
      { hoja: "Vencimientos", fila: 20, mensaje: "«Rionegro · Antioquia» está desactivado para este cliente: actívalo en la pestaña Por cliente." },
      { hoja: "Vencimientos", fila: 21, mensaje: "«Cali · Valle del Cauca» no está entre los municipios del cliente: agrégalo en la pestaña Por cliente." },
      { hoja: "Vencimientos", fila: 22, mensaje: "El año 2025 no es el elegido (2026): carga cada año por separado." },
      { hoja: "Vencimientos", fila: 24, mensaje: "Itagüí · Antioquia, mes final 9, ya viene en la fila 23 con otra fecha (12/10/2026)." },
    ]);
  });

  it("rechaza la plantilla de otro cliente", async () => {
    const lectura = await parseVencimientosIcaWorkbook(await plantilla(), { ...CONTEXTO, cliente: OTRO });
    expect(lectura.filas).toEqual([]);
    expect(lectura.errores).toEqual([
      {
        hoja: "Instrucciones",
        fila: 1,
        mensaje: "La plantilla es de «KAKARAKA S.A.S. · 800070771», no de «OTRO CLIENTE S.A.S. · 900111222», el cliente elegido. Descarga la plantilla del cliente elegido o elige el otro cliente.",
      },
    ]);
  });

  it("exige las columnas del municipio, el período y la fecha", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Vencimientos").addRow(["Municipio", "Departamento", "Año"]);
    const lectura = await parseVencimientosIcaWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), CONTEXTO);
    expect(lectura.errores[0]?.mensaje).toBe("Encabezados incompletos: faltan columnas (Mes final, Fecha de vencimiento).");
  });
});
