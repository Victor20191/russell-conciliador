import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { llaveMunicipio, type MunicipioCatalogo } from "@/lib/impuestos/autoreteica/municipios";
import {
  crearPlantillaMunicipiosCliente,
  firmaCargaMunicipiosCliente,
  HEADERS_PLANTILLA_MUNICIPIOS_CLIENTE,
  HOJA_MUNICIPIOS_CLIENTE,
  parseMunicipiosClienteWorkbook,
  planCargaMunicipiosCliente,
  resolvedorClientes,
  vistaCargaMunicipiosCliente,
  type ClienteMunicipioExistente,
  type FilaMunicipioCliente,
} from "./municipios-ica";

const KAKARAKA = { id: 1, code: "C-1", name: "KAKARAKA S.A.S.", nit: "800070771" };
const OTRO = { id: 2, code: "C-2", name: "OTRO CLIENTE S.A.S.", nit: "900111222-3" };
const CLIENTES = [KAKARAKA, OTRO, { id: 3, code: "C-3", name: "GEMELO", nit: "111" }, { id: 4, code: "C-4", name: "GEMELO", nit: "222" }];

function municipio(id: number, nombre: string, departamento: string, activo = true): MunicipioCatalogo {
  return { id, nombre, departamento, llave: llaveMunicipio(nombre, departamento), activo };
}

async function libroConFilas(filas: (string | null)[][]): Promise<Buffer> {
  const plantilla = await crearPlantillaMunicipiosCliente({ clientes: [KAKARAKA], municipios: [{ nombre: "Itagüí", departamento: "Antioquia" }] });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(plantilla as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const ws = wb.getWorksheet(HOJA_MUNICIPIOS_CLIENTE)!;
  filas.forEach((valores, i) => {
    valores.forEach((v, c) => {
      ws.getCell(4 + i, c + 1).value = v;
    });
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("plantilla de municipios por cliente", () => {
  it("trae las tres hojas, los encabezados y las filas de ejemplo que el lector omite", async () => {
    const buffer = await crearPlantillaMunicipiosCliente({ clientes: [KAKARAKA], municipios: [{ nombre: "Itagüí", departamento: "Antioquia" }] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Municipios", "Referencias", "Instrucciones"]);
    const ws = wb.getWorksheet("Municipios")!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual([...HEADERS_PLANTILLA_MUNICIPIOS_CLIENTE]);
    expect(ws.getCell("A2").value).toBe("KAKARAKA S.A.S. · 800070771");
    const ref = wb.getWorksheet("Referencias")!;
    expect(ref.getCell("B2").value).toBe("Amazonas");
    expect(ref.getCell("D2").value).toBe("Itagüí");

    const lectura = await parseMunicipiosClienteWorkbook(buffer);
    expect(lectura).toEqual({ filas: [], errores: [] });
  });

  it("lee cada fila y normaliza departamento y periodicidad", async () => {
    const lectura = await parseMunicipiosClienteWorkbook(
      await libroConFilas([
        ["KAKARAKA S.A.S. · 800070771", "  Itagüí ", "antioquia", "bimestral", ""],
        ["900111222", "Bogotá", "Bogota DC", "MENSUAL", "Declara en línea"],
      ]),
    );
    expect(lectura.errores).toEqual([]);
    expect(lectura.filas).toEqual([
      { fila: 4, cliente: "800070771", municipio: "Itagüí", departamento: "Antioquia", periodicidad: "Bimestral", nota: null },
      { fila: 5, cliente: "900111222", municipio: "Bogotá", departamento: "Bogotá, D. C.", periodicidad: "Mensual", nota: "Declara en línea" },
    ]);
  });

  it("reporta los errores por fila y salta las vacías", async () => {
    const lectura = await parseMunicipiosClienteWorkbook(
      await libroConFilas([
        ["", "Cali", "Valle", "Mensual", ""],
        [null, null, null, null, null],
        ["C-1", "Pasto", "Narinyo", "Trimestral", ""],
        ["C-1", "", "Antioquia", "", ""],
      ]),
    );
    expect(lectura.filas).toEqual([]);
    expect(lectura.errores).toEqual([
      { hoja: "Municipios", fila: 4, mensaje: "Falta el cliente." },
      { hoja: "Municipios", fila: 6, mensaje: "«Narinyo» no es un departamento de Colombia: elígelo de la lista. «Trimestral» no es una periodicidad: escribe Mensual o Bimestral." },
      { hoja: "Municipios", fila: 7, mensaje: "Falta el municipio. Falta la periodicidad (Mensual o Bimestral)." },
    ]);
  });

  it("rechaza un archivo que no es la plantilla", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Hoja1").addRow(["Cliente", "Ciudad"]);
    const sinHoja = await parseMunicipiosClienteWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(sinHoja.errores[0]?.mensaje).toMatch(/No se encontró la hoja «Municipios»/);

    const wb2 = new ExcelJS.Workbook();
    wb2.addWorksheet("Municipios").addRow(["Cliente", "Municipio"]);
    const incompleta = await parseMunicipiosClienteWorkbook(Buffer.from(await wb2.xlsx.writeBuffer()));
    expect(incompleta.errores[0]?.mensaje).toBe("Encabezados incompletos: faltan columnas (Departamento, Periodicidad).");

    const ilegible = await parseMunicipiosClienteWorkbook(Buffer.from("no es un excel"));
    expect(ilegible.errores[0]?.hoja).toBe("Archivo");
  });
});

describe("cliente de cada fila", () => {
  const resolver = resolvedorClientes(CLIENTES);
  it("por NIT (con o sin DV), código o nombre único", () => {
    expect(resolver("800070771")).toEqual({ id: 1, name: "KAKARAKA S.A.S." });
    expect(resolver("900.111.222-3")).toEqual({ id: 2, name: "OTRO CLIENTE S.A.S." });
    expect(resolver("c-2")).toEqual({ id: 2, name: "OTRO CLIENTE S.A.S." });
    expect(resolver("kakaraka s.a.s.")).toEqual({ id: 1, name: "KAKARAKA S.A.S." });
  });
  it("un nombre repetido o desconocido es error", () => {
    expect(resolver("GEMELO")).toEqual({ error: "Hay varios clientes llamados «GEMELO»: elígelo de la lista o escribe su NIT." });
    expect(resolver("NADIE")).toEqual({ error: "No existe un cliente con NIT, código o nombre «NADIE»." });
  });
});

describe("plan de la carga", () => {
  const catalogo = [
    municipio(1, "Itagüí", "Antioquia"),
    municipio(2, "Bogotá", "Bogotá, D. C."),
    municipio(3, "Rionegro", "Antioquia", false),
    municipio(4, "Armenia", "Quindío"),
  ];
  const existentes: ClienteMunicipioExistente[] = [
    { id: 10, clienteId: 1, municipioId: 1, periodicidad: "Mensual", activo: true, nota: null },
    { id: 11, clienteId: 1, municipioId: 2, periodicidad: "Bimestral", activo: false, nota: "Antigua" },
    { id: 12, clienteId: 2, municipioId: 2, periodicidad: "Mensual", activo: true, nota: "En línea" },
  ];
  const fila = (n: number, cliente: string, municipio: string, departamento: string, periodicidad: "Mensual" | "Bimestral", nota: string | null = null): FilaMunicipioCliente => ({
    fila: n,
    cliente,
    municipio,
    departamento,
    periodicidad,
    nota,
  });
  const filas = [
    fila(2, "800070771", "Itagui", "Antioquia", "Bimestral"),
    fila(3, "C-1", "BOGOTA", "Bogotá, D. C.", "Bimestral"),
    fila(4, "C-1", "Armenia", "Antioquia", "Mensual"),
    fila(5, "C-2", "Armenia", "Antioquia", "Mensual", "Nueva sede"),
    fila(6, "C-1", "Rionegro", "Antioquia", "Mensual"),
    fila(7, "GEMELO", "Itagüí", "Antioquia", "Mensual"),
    fila(8, "999", "Itagüí", "Antioquia", "Mensual"),
    fila(9, "C-1", "Itagüí", "Antioquia", "Mensual"),
    fila(10, "C-1", "Armenia", "Antioquia", "Mensual"),
    fila(11, "C-2", "Bogota", "Bogotá, D. C.", "Mensual"),
    fila(12, "C-2", "Itagi", "Antioquia", "Bimestral"),
  ];
  const plan = planCargaMunicipiosCliente({ filas, clientes: CLIENTES, enAlcance: null, catalogo, existentes });

  it("crea en el catálogo los municipios que no existen, una vez, con sus parecidos", () => {
    expect(plan.municipiosNuevos).toEqual([
      { llave: "ARMENIA|ANTIOQUIA", nombre: "Armenia", departamento: "Antioquia", filas: [4, 5, 10], avisos: [{ tipo: "homonimo", mensaje: expect.stringContaining("Armenia · Quindío") }] },
      { llave: "ITAGI|ANTIOQUIA", nombre: "Itagi", departamento: "Antioquia", filas: [12], avisos: [{ tipo: "parecido", mensaje: expect.stringMatching(/Se parece a «Itagüí · Antioquia»/) }] },
    ]);
    expect(plan.municipiosNuevos[0]!.avisos[0]!.mensaje).toMatch(/^También existe/);
  });

  it("separa lo que se crea, lo que se actualiza y lo que queda igual", () => {
    expect(plan.crear.map((f) => [f.fila, f.clienteId, f.municipio, f.municipioId])).toEqual([
      [4, 1, "Armenia · Antioquia", null],
      [5, 2, "Armenia · Antioquia", null],
      [12, 2, "Itagi · Antioquia", null],
    ]);
    expect(plan.actualizar.map((f) => [f.fila, f.existenteId, f.cambios])).toEqual([
      [2, 10, ["Periodicidad: Mensual → Bimestral"]],
      [3, 11, ["Se vuelve a activar"]],
    ]);
    // Sin nota en el archivo, la que ya tenía se conserva: no es un cambio.
    expect(plan.sinCambios.map((f) => [f.fila, f.existenteId])).toEqual([[11, 12]]);
  });

  it("reporta los errores por fila y avisa las filas repetidas iguales", () => {
    expect(plan.errores).toEqual([
      { hoja: "Municipios", fila: 6, mensaje: "El municipio «Rionegro · Antioquia (inactivo)» está inactivo en el catálogo: reactívalo primero en la pestaña Municipios." },
      { hoja: "Municipios", fila: 7, mensaje: "Hay varios clientes llamados «GEMELO»: elígelo de la lista o escribe su NIT." },
      { hoja: "Municipios", fila: 8, mensaje: "No existe un cliente con NIT, código o nombre «999»." },
      { hoja: "Municipios", fila: 9, mensaje: "El municipio «Itagüí · Antioquia» del cliente «KAKARAKA S.A.S.» ya viene en la fila 2 con otra periodicidad o nota." },
    ]);
    expect(plan.avisos).toEqual(["La fila 10 repite la fila 4 (KAKARAKA S.A.S. · Armenia · Antioquia): se toma una vez."]);
  });

  it("una nota distinta es un cambio; la nota vacía la conserva", () => {
    const p = planCargaMunicipiosCliente({
      filas: [fila(2, "C-2", "Bogotá", "Bogotá, D. C.", "Mensual", "Ventanilla")],
      clientes: CLIENTES,
      enAlcance: null,
      catalogo,
      existentes,
    });
    expect(p.actualizar[0]?.cambios).toEqual(["Nota: «En línea» → «Ventanilla»"]);
  });

  it("solo acepta clientes de la cartera de quien carga", () => {
    const p = planCargaMunicipiosCliente({ filas: [fila(2, "C-2", "Itagüí", "Antioquia", "Mensual")], clientes: CLIENTES, enAlcance: new Set([1]), catalogo, existentes });
    expect(p.errores).toEqual([{ hoja: "Municipios", fila: 2, mensaje: "No puedes configurar el cliente «OTRO CLIENTE S.A.S.»: no está en tu cartera." }]);
    expect(p.crear).toEqual([]);
  });

  it("la vista resume el plan y la firma cambia si cambia el plan", () => {
    const vista = vistaCargaMunicipiosCliente(plan);
    expect(vista.clientes).toBe(2);
    expect(vista.sinCambios).toBe(1);
    expect(vista.crear[0]).toEqual({ fila: 4, cliente: "KAKARAKA S.A.S.", municipio: "Armenia · Antioquia", periodicidad: "Mensual", nota: null });
    expect(vista.municipiosNuevos.map((m) => m.nombre)).toEqual(["Armenia", "Itagi"]);

    const igual = planCargaMunicipiosCliente({ filas, clientes: CLIENTES, enAlcance: null, catalogo, existentes });
    expect(firmaCargaMunicipiosCliente(igual)).toBe(firmaCargaMunicipiosCliente(plan));
    const otro = planCargaMunicipiosCliente({ filas, clientes: CLIENTES, enAlcance: null, catalogo: [...catalogo, municipio(5, "Armenia", "Antioquia")], existentes });
    expect(firmaCargaMunicipiosCliente(otro)).not.toBe(firmaCargaMunicipiosCliente(plan));
  });
});
