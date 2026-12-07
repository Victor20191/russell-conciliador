import "server-only";

// Un pie de página que la plataforma todavía no reconoce sola y que el analista marcó en la carga
// («¿El archivo trae pie de página?»): se avisa en la campana a quienes administran los patrones,
// con el texto, el aplicativo y el módulo, para que se agregue al reconocimiento automático
// (`src/lib/modulos/extraccion/pie-reporte.ts`). Mientras tanto, el cargue ya lo excluyó.
import prisma from "@/lib/prisma";
import { usuariosDestinatariosAviso } from "@/lib/correo/destinatarios";
import { registrarError } from "@/lib/errores";

/** Quién administra los patrones de archivo (`Patrones` y `Perfiles de carga`). */
export const PERMISO_AVISO_PIE = "perfiles_carga:administrar";

export type AvisoPieSinReconocer = {
  clienteId: number;
  cliente: string;
  /** Nombre del módulo («Cartera»). */
  modulo: string;
  /** Aplicativo del archivo («SIIGO»). */
  aplicativo: string;
  texto: string;
  celda: string;
  actorId: number | null;
  actor: string;
};

/** Texto del aviso: qué pie, de qué aplicativo y en qué módulo. */
export function textoAvisoPie(a: Pick<AvisoPieSinReconocer, "modulo" | "aplicativo" | "texto" | "celda">): string {
  return `Pie de página sin reconocer en ${a.modulo} · ${a.aplicativo}: «${a.texto}» (${a.celda}). Se excluyó a mano en la carga; agrégalo al reconocimiento automático.`;
}

/** Aviso en la campana; si falla, no tumba la carga. */
export async function avisarPieSinReconocer(a: AvisoPieSinReconocer): Promise<void> {
  try {
    const usuarios = await prisma.user.findMany({ where: { active: true }, select: { id: true } });
    const destinatarios = await usuariosDestinatariosAviso({
      clienteId: a.clienteId,
      permiso: PERMISO_AVISO_PIE,
      usuarioIds: usuarios.map((u) => u.id),
      actorId: a.actorId,
    });
    if (destinatarios.length === 0) return;
    await prisma.notification.createMany({
      data: destinatarios.map((d) => ({
        userId: d.id,
        clientId: a.clienteId,
        entityType: "clientes",
        entityId: a.clienteId,
        kind: "system",
        who: a.actor,
        text: textoAvisoPie(a),
        target: a.cliente,
        unread: true,
      })),
    });
  } catch (e) {
    registrarError("avisarPieSinReconocer", e);
  }
}
