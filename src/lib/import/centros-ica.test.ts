import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { crearPlantillaCentrosIca, HOJA_CENTROS_ICA, parseCentrosIcaWorkbook } from "./centros-ica";

async function libro(filas: unknown[][], hoja = "Hoja1"): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet(hoja).addRows(filas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("tabla de centros de costo por Excel", () => {
  it("lo que descarga se puede volver a cargar, con los ceros del centro", async () => {
    const datos = await crearPlantillaCentrosIca({
      centros: [
        { centro: "0001", nombre: "Sede", valor: "1500.50", municipio: null },
        { centro: "0010", nombre: null, valor: null, municipio: "Neiva - Huila" },
      ],
      municipios: ["Neiva - Huila"],
    });
    expect(await parseCentrosIcaWorkbook(datos)).toEqual({ filas: [{ fila: 3, centro: "0010", nombre: null, municipio: "Neiva - Huila" }], errores: [] });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(datos as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const hoja = wb.getWorksheet(HOJA_CENTROS_ICA)!;
    expect(hoja.getCell("A2").value).toBe("0001");
    hoja.getCell("D2").value = "Itagüí";
    const r = await parseCentrosIcaWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(r.filas.map((f) => [f.centro, f.nombre, f.municipio])).toEqual([["0001", "Sede", "Itagüí"], ["0010", null, "Neiva - Huila"]]);
  });

  it("lee el catálogo propio del cliente aunque tenga un título encima", async () => {
    const r = await parseCentrosIcaWorkbook(await libro([["CATÁLOGO DE ALMACENES"], [], ["Cod Almacén", "Nombre Almacén", "Ciudad"], ["12", "Centro comercial", "Cali"], ["13", "Outlet", ""]]));
    expect(r).toEqual({ filas: [{ fila: 4, centro: "12", nombre: "Centro comercial", municipio: "Cali" }], errores: [] });
  });

  it("rechaza un centro con dos municipios, un municipio sin centro y un archivo sin las columnas", async () => {
    const r = await parseCentrosIcaWorkbook(await libro([["Centro de costo", "Municipio"], ["12", "Cali"], ["12", "cali"], ["12", "Palmira"], ["", "Buga"]]));
    expect(r.filas).toHaveLength(1);
    expect(r.errores.map((e) => e.fila)).toEqual([4, 5]);
    expect((await parseCentrosIcaWorkbook(await libro([["Código", "Nombre"], ["1", "x"]]))).errores[0]!.mensaje).toContain("«Centro de costo» y «Municipio»");
    expect((await parseCentrosIcaWorkbook(await libro([["Centro de costo", "Municipio"], ["12", ""]]))).errores[0]!.mensaje).toContain("nada que guardar");
    expect((await parseCentrosIcaWorkbook(Buffer.from("no es un excel"))).errores).toHaveLength(1);
  });
});
