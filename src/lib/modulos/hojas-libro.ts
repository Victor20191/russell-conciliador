// Hojas de un libro de Excel leídas en el navegador al adjuntarlo, para que quien carga diga en
// cuál están los datos. De un .xlsx/.xlsm solo se lee el índice del libro (`xl/workbook.xml`),
// sin descomprimir las celdas: un archivo grande no congela la página (16 MB en ~70 ms). La
// lectura completa sigue en el servidor.

export type HojaLibro = { nombre: string; oculta: boolean };

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificarXml(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entidad, codigo: string) => {
    if (codigo[0] === "#") {
      const numero = codigo[1] === "x" || codigo[1] === "X" ? parseInt(codigo.slice(2), 16) : parseInt(codigo.slice(1), 10);
      return Number.isFinite(numero) ? String.fromCodePoint(numero) : entidad;
    }
    return ENTIDADES[codigo.toLowerCase()] ?? entidad;
  });
}

function atributo(etiqueta: string, nombre: string): string | null {
  const m = new RegExp(`\\s${nombre}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(etiqueta);
  return m ? (m[1] ?? m[2] ?? "") : null;
}

/** Las hojas que declara `workbook.xml`, en el orden del libro. */
export function hojasDeWorkbookXml(xml: string): HojaLibro[] {
  const hojas: HojaLibro[] = [];
  for (const m of xml.matchAll(/<(?:[\w-]+:)?sheet\s[^>]*>/g)) {
    const nombre = atributo(m[0], "name");
    if (!nombre) continue;
    const estado = atributo(m[0], "state");
    hojas.push({ nombre: decodificarXml(nombre), oculta: estado === "hidden" || estado === "veryHidden" });
  }
  return hojas;
}

/**
 * Las hojas del libro. Un CSV o un archivo que no se pudo abrir devuelve `[]`: la carga sigue
 * como siempre y el sistema busca la hoja. De un .xls/.xlsb no se sabe cuáles están ocultas.
 */
export async function leerHojasLibro(archivo: File): Promise<HojaLibro[]> {
  if (/\.(xlsx|xlsm)$/i.test(archivo.name)) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await archivo.arrayBuffer());
    const indice = zip.file("xl/workbook.xml") ?? zip.file(/(^|\/)workbook\d*\.xml$/i)[0];
    return indice ? hojasDeWorkbookXml(await indice.async("string")) : [];
  }
  if (/\.(xls|xlsb)$/i.test(archivo.name)) {
    const XLSX = await import("xlsx");
    const libro = XLSX.read(new Uint8Array(await archivo.arrayBuffer()), { type: "array", bookSheets: true });
    return libro.SheetNames.map((nombre) => ({ nombre, oculta: false }));
  }
  return [];
}
