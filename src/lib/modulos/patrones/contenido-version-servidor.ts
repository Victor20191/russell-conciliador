import "server-only";

// Lo que ya se cargó con cada versión de patrón que no declara qué trae (Ingresos y Activos fijos):
// archivos en firme y su lectura en la auditoría. La lógica vive en `contenido-version.ts`.
import prisma from "@/lib/prisma";
import { registrarError } from "@/lib/errores";
import type { DescriptorModulo } from "../descriptores";
import { contenidoCargadoPorVersion, opcionesContenido, type ContenidoCargado, type VersionLeible } from "./contenido-version";

/**
 * Por versión, qué se ha cargado con ella. Se cuentan los cargues de todos los clientes, sin
 * nombrarlos. Es informativo: si la consulta falla, la carga y el listado siguen sin el dato.
 */
export async function contenidoCargadoDe(
  descriptor: DescriptorModulo,
  versiones: readonly VersionLeible[],
): Promise<Map<number, ContenidoCargado[]>> {
  if (versiones.length === 0 || opcionesContenido(descriptor).length === 0) return new Map();
  try {
    const archivos = await prisma.archivoOriginalModulo.findMany({
      where: { moduloCodigo: descriptor.codigo, estado: "cargado", encabezadoId: { not: null } },
      select: { id: true, clienteId: true, encabezadoId: true, huellaSha256: true, creadoEn: true },
    });
    if (archivos.length === 0) return new Map();
    const lecturas = await prisma.auditEntry.findMany({
      where: {
        action: `LEYÓ archivo de ${descriptor.label}`,
        clientId: { in: [...new Set(archivos.map((a) => a.clienteId))] },
      },
      select: { clientId: true, detail: true, createdAt: true },
    });
    return contenidoCargadoPorVersion(descriptor, versiones, archivos, lecturas);
  } catch (e) {
    registrarError("contenidoCargadoDe", e);
    return new Map();
  }
}
