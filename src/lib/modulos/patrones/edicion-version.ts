// Editar una versión de patrón que ya leyó cargues en firme — puro, sin BD.
//
// Un cargue en firme es un archivo confirmado (no un borrador): el archivo principal de un cargue o
// uno agregado después. El principal guarda su versión en el encabezado; el agregado no, y se sabe
// por la auditoría de su lectura. Quien edita ve esos cargues y lo confirma, o crea otra versión.
import { versionDeLectura, type LecturaAuditada } from "./version-desde-auditoria";

/** Un cargue en firme leído con la versión. `clave` lo identifica: «c12» (cargue) o «a34» (agregado). */
export type CargueConVersion = {
  clave: string;
  clienteId: number;
  nombreCliente: string;
  periodo: string;
  version: number;
  /** El archivo se agregó a un cargue que ya existía. */
  agregado: boolean;
  archivoNombre: string | null;
  cargadoEn: Date;
  cargadoPor: string | null;
};

export type UsoEdicionVm = {
  /** Cargues en firme leídos con la versión, incluidos los de clientes fuera de la cartera. */
  total: number;
  cargues: {
    clave: string;
    cliente: string;
    periodo: string;
    version: number;
    agregado: boolean;
    archivo: string | null;
    cargadoEn: string;
    cargadoPor: string | null;
  }[];
  /** Cargues de clientes fuera de la cartera de quien edita: no se nombran. */
  fueraDeCartera: number;
  /** Lo que se confirma: si al guardar hay otros cargues, se vuelve a preguntar. */
  huella: string;
};

export type ArchivoAgregado = { id: number; clienteId: number; huellaSha256: string | null; creadoEn: Date };

/**
 * La lectura de un archivo en la auditoría: la primera de ese cliente y ese contenido (SHA-256)
 * desde que se recibió.
 */
export function lecturaDeArchivo(archivo: ArchivoAgregado, lecturas: readonly LecturaAuditada[]): LecturaAuditada | null {
  if (!archivo.huellaSha256) return null;
  const marca = `SHA-256 ${archivo.huellaSha256.slice(0, 12)}`;
  let lectura: LecturaAuditada | null = null;
  for (const l of lecturas) {
    if (l.clientId !== archivo.clienteId || l.createdAt < archivo.creadoEn || !l.detail.includes(marca)) continue;
    if (!lectura || l.createdAt < lectura.createdAt) lectura = l;
  }
  return lectura;
}

/** Los archivos agregados a un cargue que se leyeron con la versión. */
export function agregadosLeidosCon<T extends ArchivoAgregado>(
  archivos: readonly T[],
  lecturas: readonly LecturaAuditada[],
  version: { erpNombre: string; version: number },
): T[] {
  return archivos.filter((archivo) => {
    const lectura = lecturaDeArchivo(archivo, lecturas);
    const leida = lectura ? versionDeLectura(lectura.detail) : null;
    return leida != null && leida.erpNombre === version.erpNombre && leida.version === version.version;
  });
}

/** Lo que ve quien va a editar la versión, del cargue más reciente al más antiguo. */
export function usoParaEditar(
  cargues: readonly CargueConVersion[],
  enCartera: (clienteId: number) => boolean,
): UsoEdicionVm {
  const visibles = cargues.filter((c) => enCartera(c.clienteId));
  return {
    total: cargues.length,
    cargues: [...visibles]
      .sort((a, b) => b.cargadoEn.getTime() - a.cargadoEn.getTime())
      .map((c) => ({
        clave: c.clave,
        cliente: c.nombreCliente,
        periodo: c.periodo,
        version: c.version,
        agregado: c.agregado,
        archivo: c.archivoNombre,
        cargadoEn: c.cargadoEn.toISOString(),
        cargadoPor: c.cargadoPor,
      })),
    fueraDeCartera: cargues.length - visibles.length,
    huella: cargues.map((c) => c.clave).sort().join(","),
  };
}

/** Los cargues afectados, para la auditoría de la edición: hasta cinco por nombre. */
export function detalleAuditoriaUso(cargues: readonly CargueConVersion[]): string {
  if (cargues.length === 0) return "";
  const nombrados = cargues.slice(0, 5).map((c) => `${c.nombreCliente} ${c.periodo} v${c.version}`);
  const resto = cargues.length - nombrados.length;
  return ` · confirmó modificarla con ${cargues.length === 1 ? "un cargue en firme" : `${cargues.length} cargues en firme`}: ${nombrados.join("; ")}${resto > 0 ? ` y ${resto} más` : ""}`;
}
