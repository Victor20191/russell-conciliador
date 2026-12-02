// Con qué se leyó un archivo AGREGADO a un cargue antes de que su bitácora lo guardara
// (`archivos_originales_modulo.patron_version_id`, 2/Dic/2026). Puro, sin BD; lo usa
// `scripts/completar-lectura-anexos.ts`.
//
// Cada lectura dejó en la auditoría «LEYÓ archivo de <módulo>», con el cliente, «SHA-256 <12>…» y
// «· patrón <aplicativo> v<n> (<p> %)» o «lectura configurada en la carga». La del archivo es la
// primera desde que se recibió: al corregir una lectura nace una recepción nueva.
import { versionDeLectura, type LecturaAuditada } from "./version-desde-auditoria";

export type VersionConocida = { id: number; erpNombre: string; version: number; creadoEn: Date; archivoOrigenId: number | null };

export type LecturaDeducida = {
  origenExtraccion: "patron" | "manual";
  patronVersionId: number | null;
  patronCoincidencia: number | null;
  /** Lo que dice la auditoría, para el informe. */
  texto: string;
};

/** La lectura del archivo en la auditoría: la primera de ese cliente y ese contenido desde que se recibió. */
function primeraLectura(
  archivo: { clienteId: number; huellaSha256: string | null; creadoEn: Date },
  lecturas: readonly LecturaAuditada[],
): LecturaAuditada | null {
  if (!archivo.huellaSha256) return null;
  const marca = `SHA-256 ${archivo.huellaSha256.slice(0, 12)}`;
  let primera: LecturaAuditada | null = null;
  for (const l of lecturas) {
    if (l.clientId !== archivo.clienteId || l.createdAt < archivo.creadoEn || !l.detail.includes(marca)) continue;
    if (!primera || l.createdAt < primera.createdAt) primera = l;
  }
  return primera;
}

/**
 * Con qué se leyó, o `null` si la auditoría no lo dice (las lecturas viejas y las de archivo manual
 * no se inventan). Una versión que ya se borró —o que se creó después con el mismo número— queda sin
 * versión: «patrón de archivo (versión no registrada)».
 */
export function lecturaDeAgregado(
  archivo: { id: number; clienteId: number; huellaSha256: string | null; creadoEn: Date },
  lecturas: readonly LecturaAuditada[],
  versiones: readonly VersionConocida[],
): LecturaDeducida | null {
  const lectura = primeraLectura(archivo, lecturas);
  if (!lectura) return null;
  const leida = versionDeLectura(lectura.detail);
  if (leida) {
    const version = versiones.find((v) => v.erpNombre === leida.erpNombre && v.version === leida.version && v.creadoEn <= lectura.createdAt);
    return {
      origenExtraccion: "patron",
      patronVersionId: version?.id ?? null,
      patronCoincidencia: leida.porcentaje,
      texto: `patrón ${leida.erpNombre} v${leida.version} (${leida.porcentaje} %)${version ? "" : " — la versión ya no existe"}`,
    };
  }
  if (!/lectura configurada en la carga|columnas (del patrón|de la v\d+) ajustadas/.test(lectura.detail)) return null;
  // De una lectura configurada pudo salir una versión al confirmar (como la guarda el encabezado).
  const nacida = versiones.find((v) => v.archivoOrigenId === archivo.id);
  return {
    origenExtraccion: "manual",
    patronVersionId: nacida?.id ?? null,
    patronCoincidencia: null,
    texto: `lectura configurada en la carga${nacida ? `; de ella salió ${nacida.erpNombre} v${nacida.version}` : ""}`,
  };
}
