import "server-only";
import { randomUUID } from "crypto";
import prisma from "@/lib/prisma";
import { almacenamientoDisponible, eliminarObjeto, subirObjeto } from "@/lib/storage/objetos";
import { claveSoporteMarca, nombreArchivoSeguro, SOPORTES_MARCA_MAX, validarSoporteMarca, type TipoSoporteMarca } from "./marcas-adjuntos";

/**
 * Soportes de una marca de auditoría (`adjuntos_marca_cruce`): validar y subir los archivos que llegan
 * con la marca. Lo comparten las marcas de los módulos y las de Impuestos · DIAN, que viven en la
 * misma tabla de marcas.
 */

export type SoporteMarcaPreparado = { bytes: Uint8Array; tipo: TipoSoporteMarca; contentType: string; nombre: string; tamano: number };

/** Los archivos que vienen del formulario de la marca (campo `soportes`), ya filtrados. */
export function soportesDelFormulario(formData: FormData): File[] {
  return formData.getAll("soportes").filter((v): v is File => v instanceof File && v.size > 0);
}

/**
 * Valida los soportes ANTES de tocar la BD (contenido real, no extensión) y los devuelve
 * listos para subir. Que un anexo inválido no deje la marca escrita a medias.
 */
export async function prepararSoportesMarca(
  archivos: File[],
  yaGuardados: number,
): Promise<{ ok: true; soportes: SoporteMarcaPreparado[] } | { ok: false; message: string }> {
  if (archivos.length === 0) return { ok: true, soportes: [] };
  if (yaGuardados + archivos.length > SOPORTES_MARCA_MAX) {
    return { ok: false, message: `Una marca admite hasta ${SOPORTES_MARCA_MAX} soportes (ya tiene ${yaGuardados}).` };
  }
  if (!almacenamientoDisponible()) {
    return { ok: false, message: "El almacenamiento de soportes no está configurado. Avisa al administrador o guarda la marca sin adjuntos." };
  }

  const soportes: SoporteMarcaPreparado[] = [];
  for (const archivo of archivos) {
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const val = validarSoporteMarca(bytes, archivo.name);
    if (!val.ok) return { ok: false, message: val.error };
    soportes.push({ bytes, tipo: val.tipo, contentType: val.contentType, nombre: nombreArchivoSeguro(archivo.name, val.tipo), tamano: bytes.length });
  }
  return { ok: true, soportes };
}

/**
 * Sube los soportes y los registra. Si un archivo falla a mitad, se barre lo ya subido:
 * un objeto huérfano en el almacenamiento no le sirve a nadie. La marca en sí ya está
 * guardada — el detalle no se pierde porque el anexo no haya podido subir.
 */
export async function persistirSoportesMarca(marcaId: number, userId: number | null, soportes: SoporteMarcaPreparado[]): Promise<number> {
  if (soportes.length === 0) return 0;
  const claves: string[] = [];
  try {
    for (const soporte of soportes) {
      const clave = claveSoporteMarca(marcaId, randomUUID().slice(0, 12), soporte.tipo);
      await subirObjeto({ key: clave, cuerpo: soporte.bytes, contentType: soporte.contentType });
      claves.push(clave);
      await prisma.adjuntoMarcaCruce.create({
        data: {
          marcaId,
          claveObjeto: clave,
          nombreArchivo: soporte.nombre,
          tipoContenido: soporte.contentType,
          tamanoBytes: soporte.tamano,
          subidoPorId: userId,
        },
      });
    }
    return soportes.length;
  } catch (e) {
    await Promise.allSettled(claves.map((clave) => eliminarObjeto(clave)));
    throw e;
  }
}
