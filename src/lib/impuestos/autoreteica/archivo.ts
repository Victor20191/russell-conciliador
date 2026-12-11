// Qué archivos se aceptan para una declaración de ICA — puro, sin BD.
//
// Los mismos que para un formulario DIAN (PDF de hasta 10 MB o imagen de hasta 5 MB, reconocidos
// por sus primeros bytes), más un mensaje propio para el DOCX: uno de los ejemplos era un Word que
// solo contenía la imagen de la declaración (PROMPT §4).

import { motivoRechazoArchivo } from "../retencion/archivo-formulario";

/** Un documento de Word (DOCX): es un ZIP que trae la carpeta `word/`. */
export function esDocx(bytes: Uint8Array, nombre = ""): boolean {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (!zip) return false;
  if (/\.docx?$/i.test(nombre)) return true;
  // Sin el nombre, se busca «word/» en los primeros nombres del ZIP.
  const inicio = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.byteLength, 64 * 1024)));
  return inicio.includes("word/");
}

/** ¿Es un documento de Word antiguo (DOC, formato OLE)? */
function esDoc(bytes: Uint8Array, nombre: string): boolean {
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b, i) => bytes[i] === b);
  return ole && /\.doc$/i.test(nombre);
}

/**
 * Por qué no se acepta el archivo de una declaración, o null si se acepta. El mensaje va después del
 * nombre del archivo («bim2.docx: …»).
 */
export function motivoRechazoArchivoIca(bytes: Uint8Array, nombre: string): string | null {
  if (esDocx(bytes, nombre) || esDoc(bytes, nombre)) return "es un documento de Word: guárdalo como PDF o imagen y vuelve a cargarlo.";
  return motivoRechazoArchivo(bytes);
}
