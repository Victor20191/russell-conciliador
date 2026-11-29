// Las versiones de patrón con que se puede leer un archivo, para elegir entre ellas en la carga.
// Puro, sin BD.
//
// Un aplicativo puede tener varias versiones que reconocen el mismo archivo (p. ej. Cartera por
// edades y por documento, o el formato de antes y el de después de una actualización del ERP).
// La carga propone la que elegiría `mejorVersion` y deja escoger otra; el servidor vuelve a
// comprobar al leer que la elegida coincide.
import type { DescriptorModulo } from "../descriptores";
import { INFO_TIPO_FORMATO, tipoFormatoCartera } from "../cartera/tipo-formato";
import { motivoPropuesta, type UbicacionPatron } from "./mejor-version";

export type VersionCoincidente = {
  versionId: number;
  version: number;
  /** 0 a 100. */
  porcentaje: number;
  estado: "aprobada" | "pendiente" | "validada_cliente";
  /** Hoja del archivo donde la versión encontró su encabezado. */
  hoja: string;
  nota: string | null;
  /** Cartera y CxP: el tipo de formato de la versión («Por documento», «Por edades»…). */
  formato: string | null;
  /** Columnas del archivo que la versión reconoce por su rótulo. */
  columnasReconocidas: number;
  /** La que se propone (la que se usaría sin elegir). */
  propuesta: boolean;
};

/**
 * Las versiones con que se PUEDE leer el archivo (las que alcanzan el umbral y traen las columnas
 * obligatorias), en el orden de `coincidenciasPorVersion`, y por qué se propone la primera.
 */
export function versionesCoincidentes(
  descriptor: DescriptorModulo,
  ubicaciones: readonly UbicacionPatron[],
): { versiones: VersionCoincidente[]; motivo: string | null } {
  const elegibles = ubicaciones.filter((u) => u.coincidencia.elegible);
  const conFormato = descriptor.crucePorTercero.detalleTercero === true;
  return {
    versiones: elegibles.map((u, i) => ({
      versionId: u.version.id,
      version: u.version.version,
      porcentaje: u.coincidencia.porcentaje,
      estado: u.version.estado,
      hoja: u.hoja,
      nota: u.version.nota?.trim() || null,
      formato: conFormato ? INFO_TIPO_FORMATO[tipoFormatoCartera(u.version.spec).tipo].etiqueta : null,
      columnasReconocidas: u.coincidencia.encontradas.length,
      propuesta: i === 0,
    })),
    motivo: elegibles.length > 1 ? motivoPropuesta(elegibles[0], elegibles[1]) : null,
  };
}
