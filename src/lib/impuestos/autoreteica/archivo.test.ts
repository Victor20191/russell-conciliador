import { describe, expect, it } from "vitest";
import { esDocx, motivoRechazoArchivoIca } from "./archivo";

const bytes = (texto: string, prefijo: number[] = []) => new Uint8Array([...prefijo, ...new TextEncoder().encode(texto)]);
const ZIP = [0x50, 0x4b, 0x03, 0x04];

describe("archivos de una declaración de ICA", () => {
  it("rechaza el DOCX (aunque solo traiga la imagen de la declaración): guárdalo como PDF o imagen", () => {
    const docx = bytes("....[Content_Types].xml....word/document.xml....word/media/image1.png", ZIP);
    expect(esDocx(docx, "Bucaramanga bim 3.docx")).toBe(true);
    expect(esDocx(docx)).toBe(true);
    expect(motivoRechazoArchivoIca(docx, "Bucaramanga bim 3.docx")).toBe("es un documento de Word: guárdalo como PDF o imagen y vuelve a cargarlo.");
  });

  it("un ZIP que no es de Word no se toma por DOCX", () => {
    const zip = bytes("....xl/workbook.xml", ZIP);
    expect(esDocx(zip, "libro.xlsx")).toBe(false);
    expect(motivoRechazoArchivoIca(zip, "libro.xlsx")).toBe("no es un PDF ni una imagen JPG, PNG, WEBP o GIF.");
  });

  it("rechaza el Word antiguo (DOC)", () => {
    const doc = bytes("resto", [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(motivoRechazoArchivoIca(doc, "declaracion.doc")).toContain("documento de Word");
  });

  it("acepta un PDF y una imagen", () => {
    expect(motivoRechazoArchivoIca(bytes("%PDF-1.7\n..."), "bim4.pdf")).toBeNull();
    expect(motivoRechazoArchivoIca(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "Cartagena BIM 1.png")).toBeNull();
  });
});
