import "server-only";

// Las respuestas con que arranca la prueba del mapeo de una versión; las reglas, en `respuestas-version.ts`.
import prisma from "@/lib/prisma";
import { registrarError } from "@/lib/errores";
import type { DescriptorModulo } from "../descriptores";
import type { RespuestasPrueba } from "../respuestas-carga-prueba";
import { respuestasDeVersion } from "./respuestas-version";

export async function respuestasPruebaDeVersion(
  descriptor: DescriptorModulo,
  version: { version: number; creadoEn: Date; respuestasPrueba: unknown; contenidoDeclarado: string | null; erp: { name: string } },
): Promise<RespuestasPrueba> {
  let lectura: string | null = null;
  if (version.respuestasPrueba == null && (descriptor.confirmarContenidoEnCarga || descriptor.confirmarContenidoActivosEnCarga)) {
    try {
      const ultima = await prisma.auditEntry.findFirst({
        // « (» cierra el número: «v1 (» no toma la lectura de la v10.
        where: { action: `LEYÓ archivo de ${descriptor.label}`, createdAt: { gte: version.creadoEn }, detail: { contains: `· patrón ${version.erp.name} v${version.version} (` } },
        orderBy: { createdAt: "desc" },
        select: { detail: true },
      });
      lectura = ultima?.detail ?? null;
    } catch (e) {
      // Es una comodidad del editor: sin ese dato arranca en lo habitual.
      registrarError("respuestasPruebaDeVersion", e);
    }
  }
  return respuestasDeVersion(descriptor, { guardadas: version.respuestasPrueba, contenidoDeclarado: version.contenidoDeclarado, lectura });
}
