import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { hojasDeWorkbookXml, leerHojasLibro } from "./hojas-libro";

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView xWindow="0" yWindow="0"/></bookViews>
  <sheets>
    <sheet name="D&amp;I Revisión" sheetId="1" state="hidden" r:id="rId1"/>
    <sheet name="Consolidado Nomina" sheetId="2" r:id="rId2"/>
    <sheet name='Hoja &#x27;3&#x27;' sheetId="3" state="veryHidden" r:id="rId3"/>
    <sheet name="SS A SEPT" sheetId="4" state="visible" r:id="rId4"/>
  </sheets>
</workbook>`;

describe("hojasDeWorkbookXml", () => {
  it("lee los nombres en orden, decodifica las entidades y marca las ocultas", () => {
    expect(hojasDeWorkbookXml(WORKBOOK)).toEqual([
      { nombre: "D&I Revisión", oculta: true },
      { nombre: "Consolidado Nomina", oculta: false },
      { nombre: "Hoja '3'", oculta: true },
      { nombre: "SS A SEPT", oculta: false },
    ]);
  });

  it("acepta las etiquetas con prefijo de espacio de nombres", () => {
    const xml = `<x:workbook xmlns:x="ns"><x:sheets><x:sheet name="Datos" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`;
    expect(hojasDeWorkbookXml(xml)).toEqual([{ nombre: "Datos", oculta: false }]);
  });
});

describe("leerHojasLibro", () => {
  it("lee el índice de un .xlsx sin tocar las hojas", async () => {
    const zip = new JSZip();
    zip.file("xl/workbook.xml", WORKBOOK);
    zip.file("xl/worksheets/sheet1.xml", "no es xml válido: no se lee");
    const contenido = await zip.generateAsync({ type: "arraybuffer" });
    const hojas = await leerHojasLibro(new File([contenido], "Nómina (1).xlsx"));
    expect(hojas.map((h) => h.nombre)).toEqual(["D&I Revisión", "Consolidado Nomina", "Hoja '3'", "SS A SEPT"]);
  });

  it("un CSV no tiene hojas", async () => {
    expect(await leerHojasLibro(new File(["a;b\n1;2"], "datos.csv"))).toEqual([]);
  });
});
