import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { llaveMunicipio } from "@/lib/impuestos/autoreteica/municipios";
import {
  anioVencimientoPorDefecto,
  cierrePeriodoIso,
  crearPlantillaVencimientosIca,
  diaODeCelda,
  fechaDeCelda,
  fechaIsoATexto,
  HEADERS_PLANTILLA_VENCIMIENTOS_ICA,
  nombrePlantillaVencimientosIca,
  parseVencimientosIcaWorkbook,
  problemaFechaVencimiento,
  venceAntesDelCierre,
  type MunicipioCalendarioIca,
} from "./vencimientos-ica";

function municipio(id: number, nombre: string, departamento: string, activo = true): MunicipioCalendarioIca {
  return { id, nombre, departamento, llave: llaveMunicipio(nombre, departamento), activo };
}

const CATALOGO = [
  municipio(1, "Apartadó", "Antioquia"),
  municipio(2, "Cúcuta", "Norte de Santander"),
  municipio(3, "Rionegro", "Antioquia", false),
  municipio(4, "Armenia", "Quindío"),
  municipio(5, "Armenia", "Antioquia"),
];
const CONTEXTO = { catalogo: CATALOGO };

/** Las fechas de un período: el día de cada dígito (1 a 9 y 0) en un mes. */
function fechasDe(anio: number, mes: number, dias: readonly number[]): Record<number, string> {
  const digitos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
  return Object.fromEntries(digitos.map((d, i) => [d, `${anio}-${String(mes).padStart(2, "0")}-${String(dias[i]).padStart(2, "0")}`]));
}

const APARTADO_B1 = fechasDe(2026, 3, [10, 11, 12, 13, 16, 17, 18, 19, 20, 24]);

async function plantilla(): Promise<Buffer> {
  return crearPlantillaVencimientosIca({
    anio: 2026,
    // El dígito 0 de Apartadó vence el 1 de abril: en otro mes, va la fecha completa.
    cargados: [{ municipioId: 1, nombre: "Apartadó", departamento: "Antioquia", periodicidad: "Bimestral", anio: 2026, mesFinal: 2, fechas: { ...APARTADO_B1, 0: "2026-04-01" } }],
    faltantes: [
      { nombre: "Cúcuta", departamento: "Norte de Santander", periodicidad: "Bimestral", mesFinal: 4 },
      { nombre: "Cúcuta", departamento: "Norte de Santander", periodicidad: "Bimestral", mesFinal: 2 },
    ],
    catalogo: [
      { nombre: "Cúcuta", departamento: "Norte de Santander" },
      { nombre: "Apartadó", departamento: "Antioquia" },
    ],
  });
}

async function cargar(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  return wb;
}

/** Un archivo con el formato que propuso el usuario: títulos en las filas 1 y 2, encabezados en la 3. */
async function formatoDelUsuario(filas: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Vencimientos");
  ws.mergeCells("H1:Q1");
  ws.mergeCells("H2:Q2");
  ws.getCell("H1").value = "Fecha de vencimiento (DD/MM/AAAA)";
  ws.getCell("H2").value = "Ultimo dígito NIT";
  ws.getRow(3).values = ["Municipio *", "Departamento *", "Periodicidad", "Año reporte", "Período*", "Año vencimiento", "Mes de vencimiento", 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
  filas.forEach((f, i) => {
    ws.getRow(4 + i).values = f as ExcelJS.CellValue[];
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("fechas de la plantilla", () => {
  it("lee fechas de Excel, números de serie y texto", () => {
    expect(fechaDeCelda(new Date("2026-09-05T00:00:00.000Z"))).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda(46270)).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda("5/9/2026")).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda("2026-09-05")).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda({ formula: "DATE(2026,9,5)", result: new Date("2026-09-05T00:00:00.000Z") } as ExcelJS.CellValue)).toEqual({ iso: "2026-09-05" });
    expect(fechaDeCelda(null)).toEqual({ vacia: true });
    expect(fechaDeCelda("31/02/2026")).toEqual({ invalida: "31/02/2026" });
  });

  it("una casilla de dígito trae el día o la fecha completa", () => {
    expect(diaODeCelda(10)).toEqual({ dia: 10 });
    expect(diaODeCelda("24")).toEqual({ dia: 24 });
    expect(diaODeCelda("01/04/2026")).toEqual({ iso: "2026-04-01" });
    expect(diaODeCelda(new Date("2026-04-01T00:00:00.000Z"))).toEqual({ iso: "2026-04-01" });
    expect(diaODeCelda(46113)).toEqual({ iso: "2026-04-01" });
    expect(diaODeCelda(32)).toEqual({ invalida: "32" });
    expect(diaODeCelda(0)).toEqual({ invalida: "0" });
    expect(diaODeCelda("")).toEqual({ vacia: true });
  });

  it("la fecha va desde el último mes del período hasta un año después del cierre", () => {
    expect(cierrePeriodoIso(2028, 2)).toBe("2028-02-29");
    expect(problemaFechaVencimiento("2026-09-18", 2026, 8)).toBeNull();
    expect(venceAntesDelCierre("2026-09-01", 2026, 8)).toBe(false);
    // En el último mes del período sirve, pero se avisa.
    expect(problemaFechaVencimiento("2026-08-01", 2026, 8)).toBeNull();
    expect(venceAntesDelCierre("2026-08-31", 2026, 8)).toBe(true);
    expect(problemaFechaVencimiento("2026-07-31", 2026, 8)).toMatch(/es anterior al último mes del período \(cierra el 31\/08\/2026\)/);
    expect(problemaFechaVencimiento("2027-12-01", 2026, 8)).toMatch(/más de un año/);
    expect(fechaIsoATexto("2026-01-05")).toBe("05/01/2026");
  });

  it("sin año de vencimiento: el mismo si el mes es el último del período o posterior, si no el siguiente", () => {
    expect(anioVencimientoPorDefecto(2026, 2, 3)).toBe(2026);
    expect(anioVencimientoPorDefecto(2026, 12, 1)).toBe(2027);
    expect(anioVencimientoPorDefecto(2026, 12, 12)).toBe(2026);
  });
});

describe("plantilla de vencimientos", () => {
  it("trae lo cargado escrito y lo que falta en blanco, con el formato del municipio", async () => {
    const wb = await cargar(await plantilla());
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Vencimientos", "Listas", "Instrucciones"]);
    const ws = wb.getWorksheet("Vencimientos")!;
    expect(ws.getCell("A1").value).toBe("Vencimientos de ICA · 2026");
    expect(ws.getCell("H2").value).toBe("Último dígito del NIT");
    expect((ws.getRow(3).values as unknown[]).slice(1)).toEqual(HEADERS_PLANTILLA_VENCIMIENTOS_ICA.map((h, i) => (i >= 7 ? Number(h) : h)));
    // Apartadó y luego Cúcuta, por período.
    expect((ws.getRow(4).values as unknown[]).slice(1)).toEqual([
      "Apartadó",
      "Antioquia",
      "Bimestral",
      2026,
      "Bimestre 01 · Enero-Febrero",
      2026,
      "Marzo",
      10,
      11,
      12,
      13,
      16,
      17,
      18,
      19,
      20,
      new Date("2026-04-01T00:00:00.000Z"),
    ]);
    expect((ws.getRow(5).values as unknown[]).slice(1, 6)).toEqual(["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero"]);
    expect(ws.getCell("H5").value).toBeNull();
    expect(ws.getCell("E6").value).toBe("Bimestre 02 · Marzo-Abril");
    const listas = wb.getWorksheet("Listas")!;
    expect(listas.getCell("B8").value).toBe("Mes 01 · Enero");
    expect(listas.getCell("E2").value).toBe("Apartadó");
    expect(nombrePlantillaVencimientosIca(2026)).toBe("Vencimientos_ICA_2026.xlsx");
  });

  it("devuelta sin tocar, lee lo cargado y omite las filas sin días", async () => {
    const lectura = await parseVencimientosIcaWorkbook(await plantilla(), CONTEXTO);
    expect(lectura.errores).toEqual([]);
    expect(lectura.filas).toEqual([
      { fila: 4, municipioId: 1, municipio: "Apartadó · Antioquia", periodicidad: "Bimestral", anio: 2026, mesFinal: 2, fechas: { ...APARTADO_B1, 0: "2026-04-01" } },
    ]);
    expect(lectura.sinFecha).toBe(2);
  });

  it("lee el formato del usuario, con el año de vencimiento y la periodicidad", async () => {
    const archivo = await formatoDelUsuario([
      ["Apartadó", "Antioquia", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", 10, 11, 12, 13, 16, 17, 18, 19, 20, 24],
      ["Apartadó", "Antioquia", "Bimestral", 2026, "Bimestre 06 · Noviembre-Diciembre", 2027, "Enero", 12, 13, 14, 15, 18, 19, 20, 21, 22, 25],
      // Sin año de vencimiento ni periodicidad: se toman del período.
      ["Cúcuta", "Norte de Santander", "", 2026, "Mes 01 · Enero", "", "Febrero", 9, 9, 9, 9, 9, 10, 10, 10, 10, 10],
    ]);
    const lectura = await parseVencimientosIcaWorkbook(archivo, CONTEXTO);
    expect(lectura.errores).toEqual([]);
    expect(lectura.filas.map((f) => [f.fila, f.municipioId, f.periodicidad, f.anio, f.mesFinal, f.fechas[1], f.fechas[0]])).toEqual([
      [4, 1, "Bimestral", 2026, 2, "2026-03-10", "2026-03-24"],
      [5, 1, "Bimestral", 2026, 12, "2027-01-12", "2027-01-25"],
      [6, 2, "Mensual", 2026, 1, "2026-02-09", "2026-02-10"],
    ]);
  });

  it("valida cada fila contra el catálogo y el período", async () => {
    const dias = [10, 11, 12, 13, 16, 17, 18, 19, 20, 24];
    const archivo = await formatoDelUsuario([
      // No está en el catálogo y se parece a Apartadó: no se agrega.
      ["Apartada", "Antioquia", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Rionegro", "Antioquia", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Armenia", "", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Cúcuta", "Norte de Santander", "Mensual", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 02 · Marzo-Abril", 2026, "Mayo", 10, 11, 12, null, 16, 17, 18, 19, null, 24],
      ["Cúcuta", "Norte de Santander", "Mensual", 2026, "Mes 01 · Enero", 2026, "Febrero", 10, 11, 12, 13, 16, 17, 18, 19, 20, 30],
      ["Cúcuta", "Norte de Santander", "Mensual", 2026, "Mes 03 · Marzo", 2026, "Febrero", 10, 11, 12, 13, 16, 17, 18, 19, 20, 24],
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 03 · Mayo-Junio", 2026, "Julio", ...dias],
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 03 · Mayo-Junio", 2026, "Julio", ...dias],
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 04 · Julio-Agosto", 2026, "Septiembre", ...dias],
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 04 · Julio-Agosto", 2026, "Septiembre", 9, 10, 11, 14, 15, 16, 17, 18, 21, 22],
      // Fecha completa en un dígito: vale aunque sea de otro mes.
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 05 · Septiembre-Octubre", 2026, "Noviembre", 11, 12, 13, 17, 18, 19, 20, 23, 24, "01/12/2026"],
    ]);
    const lectura = await parseVencimientosIcaWorkbook(archivo, CONTEXTO);
    expect(lectura.filas.map((f) => [f.fila, f.mesFinal, f.fechas[0]])).toEqual([
      [11, 6, "2026-07-24"],
      [13, 8, "2026-09-24"],
      [15, 10, "2026-12-01"],
    ]);
    expect(lectura.avisos).toEqual(["La fila 12 repite la fila 11 (Cúcuta · Norte de Santander, bimestral, Bimestre 03 · Mayo-Junio de 2026): se toma una vez."]);
    expect(lectura.errores).toEqual([
      {
        hoja: "Vencimientos",
        fila: 4,
        mensaje:
          "«Apartada · Antioquia» no está en el catálogo de Municipios ICA y se parece a «Apartadó · Antioquia»: si es el mismo, escríbelo como está en el catálogo; si es otro municipio, agrégalo primero en la pestaña Municipios.",
      },
      { hoja: "Vencimientos", fila: 5, mensaje: "«Rionegro · Antioquia» está inactivo en el catálogo: reactívalo en la pestaña Municipios." },
      { hoja: "Vencimientos", fila: 6, mensaje: "Hay varios municipios llamados «Armenia» en el catálogo: escribe el departamento." },
      { hoja: "Vencimientos", fila: 7, mensaje: "El período «Bimestre 01 · Enero-Febrero» es bimestral, pero la periodicidad dice Mensual." },
      {
        hoja: "Vencimientos",
        fila: 8,
        mensaje: "Faltan los días de los dígitos 4 y 9: un calendario trae los 10 (si todos vencen el mismo día, escríbelo en las 10 casillas).",
      },
      { hoja: "Vencimientos", fila: 9, mensaje: "Dígito 0: el día 30 no existe en febrero de 2026." },
      {
        hoja: "Vencimientos",
        fila: 10,
        mensaje: "Dígito 1: La fecha 10/02/2026 es anterior al último mes del período (cierra el 31/03/2026): revisa el mes y el año de vencimiento. Lo mismo pasa con los dígitos 2, 3, 4, 5, 6, 7, 8, 9 y 0.",
      },
      { hoja: "Vencimientos", fila: 14, mensaje: "Cúcuta · Norte de Santander, bimestral, Bimestre 04 · Julio-Agosto de 2026 ya viene en la fila 13 con otras fechas." },
    ]);
  });

  it("agrega al catálogo el municipio que no está, si trae el departamento y no se parece a otro", async () => {
    const dias = [10, 11, 12, 13, 16, 17, 18, 19, 20, 24];
    const archivo = await formatoDelUsuario([
      ["Cali", "Valle", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["CALI", "Valle del Cauca", "Bimestral", 2026, "Bimestre 02 · Marzo-Abril", 2026, "Mayo", ...dias],
      // Homónimo de dos del catálogo: se agrega y se avisa.
      ["Armenia", "Caldas", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Dosquebradas", "", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      ["Dosquebradas", "Risaralda", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", ...dias],
      // Se parece al nuevo de la fila 8.
      ["Dosquebrada", "Risaralda", "Bimestral", 2026, "Bimestre 02 · Marzo-Abril", 2026, "Mayo", ...dias],
      // Nuevo, pero su única fila tiene un error: no queda entre los que se agregan.
      ["Pereira", "Risaralda", "Bimestral", 2026, "Bimestre 01 · Enero-Febrero", 2026, "Marzo", 10, 11, 12, 13, 16, 17, 18, 19, 20, null],
    ]);
    const lectura = await parseVencimientosIcaWorkbook(archivo, CONTEXTO);
    expect(lectura.filas.map((f) => [f.fila, f.municipioId, f.municipio, f.mesFinal])).toEqual([
      [4, -1, "Cali · Valle del Cauca", 2],
      [5, -1, "Cali · Valle del Cauca", 4],
      [6, -2, "Armenia · Caldas", 2],
      [8, -3, "Dosquebradas · Risaralda", 2],
    ]);
    expect(lectura.municipiosNuevos).toEqual([
      { idProvisional: -1, nombre: "Cali", departamento: "Valle del Cauca", llave: llaveMunicipio("Cali", "Valle del Cauca"), filas: [4, 5] },
      { idProvisional: -2, nombre: "Armenia", departamento: "Caldas", llave: llaveMunicipio("Armenia", "Caldas"), filas: [6] },
      { idProvisional: -3, nombre: "Dosquebradas", departamento: "Risaralda", llave: llaveMunicipio("Dosquebradas", "Risaralda"), filas: [8] },
    ]);
    expect(lectura.avisos).toEqual([
      "«Armenia · Caldas» se agrega al catálogo y también existe «Armenia · Antioquia»: revisa que el departamento sea el correcto (fila 6).",
      "«Armenia · Caldas» se agrega al catálogo y también existe «Armenia · Quindío»: revisa que el departamento sea el correcto (fila 6).",
    ]);
    expect(lectura.errores).toEqual([
      { hoja: "Vencimientos", fila: 7, mensaje: "«Dosquebradas» no está en el catálogo de Municipios ICA: escribe su departamento para agregarlo con la carga." },
      {
        hoja: "Vencimientos",
        fila: 9,
        mensaje: "«Dosquebrada · Risaralda» se parece a «Dosquebradas · Risaralda» de la fila 8, y ninguno está en el catálogo de Municipios ICA: si es el mismo, escríbelos igual.",
      },
      {
        hoja: "Vencimientos",
        fila: 10,
        mensaje: "Faltan los días del dígito 0: un calendario trae los 10 (si todos vencen el mismo día, escríbelo en las 10 casillas).",
      },
    ]);
  });

  it("un vencimiento en el último mes del período se carga con un aviso", async () => {
    const archivo = await formatoDelUsuario([
      ["Cúcuta", "Norte de Santander", "Bimestral", 2026, "Bimestre 06 · Noviembre-Diciembre", 2026, "Diciembre", ...Array(10).fill(18)],
      // Sin año de vencimiento: diciembre es del mismo año. El 0 vence ya cerrado el período.
      ["Apartadó", "Antioquia", "Bimestral", 2026, "Bimestre 06 · Noviembre-Diciembre", "", "Diciembre", 14, 14, 14, 15, 15, 15, 16, 16, 16, "15/01/2027"],
    ]);
    const lectura = await parseVencimientosIcaWorkbook(archivo, CONTEXTO);
    expect(lectura.errores).toEqual([]);
    expect(lectura.filas.map((f) => [f.fila, f.fechas[1], f.fechas[0]])).toEqual([
      [4, "2026-12-18", "2026-12-18"],
      [5, "2026-12-14", "2027-01-15"],
    ]);
    expect(lectura.avisos).toEqual([
      "Cúcuta · Norte de Santander, bimestral, Bimestre 06 · Noviembre-Diciembre de 2026: vence el 18/12/2026, antes de que termine el período (31/12/2026). Confirma que es la fecha del municipio (fila 4).",
      "Apartadó · Antioquia, bimestral, Bimestre 06 · Noviembre-Diciembre de 2026: vencen los dígitos 1, 2, 3, 4, 5, 6, 7, 8 y 9 entre el 14/12/2026 y el 16/12/2026, antes de que termine el período (31/12/2026). Confirma que es la fecha del municipio (fila 5).",
    ]);
  });

  it("exige las columnas del municipio, el año, el período, el mes y los 10 dígitos", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Vencimientos").addRow(["Municipio", "Departamento", "Período", 1, 2, 3, 4, 5, 6, 7, 8]);
    const lectura = await parseVencimientosIcaWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), CONTEXTO);
    expect(lectura.errores[0]?.mensaje).toBe("Encabezados incompletos: faltan columnas (Año reporte, Mes de vencimiento, las de los dígitos 9 y 0).");
  });
});
