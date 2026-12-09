// Paso automático de «Validación del usuario» a «Resuelto».
//
// Si quien reportó no responde en `DIAS_VALIDACION_USUARIO` días, la novedad se
// da por resuelta: hito en el historial y nota en el hilo, en la misma
// transacción, para que el hilo nunca cuente una historia a medias.
//
// No hay programador dentro de la app (PM2 reinicia el proceso y un temporizador
// se perdería): esto lo llaman el cron de `/api/tareas/notificaciones` y la
// carga de las listas de novedades (`/reportes` y `/config/soporte`), así que
// se aplica aunque el cron no esté configurado. Es idempotente: el `where` por
// estado hace que dos llamadas simultáneas resuelvan cada novedad una sola vez.
//
// Nunca lanza: un fallo aquí no puede tumbar la pantalla que lo llamó.
import "server-only";
import prisma from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { registrarError } from "@/lib/errores";
import {
  DIAS_VALIDACION_USUARIO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_VALIDACION_USUARIO,
} from "@/lib/soporte-estados";
import {
  AUTOR_PLATAFORMA,
  inicioValidacion,
  NOTA_RESUELTO_SIN_VALIDACION,
  validacionVencida,
} from "@/lib/soporte-validacion";

export type ResultadoValidacionesVencidas = {
  /** Novedades que estaban en validación. */
  revisadas: number;
  /** Códigos de las que se dieron por resueltas en esta llamada. */
  resueltas: string[];
};

export async function resolverValidacionesVencidas(ahora: Date = new Date()): Promise<ResultadoValidacionesVencidas> {
  try {
    const enValidacion = await prisma.supportTicket.findMany({
      where: { status: ESTADO_TICKET_VALIDACION_USUARIO },
      select: {
        id: true,
        code: true,
        updatedAt: true,
        events: {
          where: { newStatus: ESTADO_TICKET_VALIDACION_USUARIO },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { newStatus: true, createdAt: true },
        },
      },
    });

    const resueltas: string[] = [];
    for (const ticket of enValidacion) {
      if (!validacionVencida(inicioValidacion(ticket.events, ticket.updatedAt), ahora)) continue;
      const resuelta = await prisma.$transaction(async (tx) => {
        const actualizado = await tx.supportTicket.updateMany({
          where: { id: ticket.id, status: ESTADO_TICKET_VALIDACION_USUARIO },
          data: { status: ESTADO_TICKET_RESUELTO },
        });
        if (actualizado.count !== 1) return false;
        await tx.supportTicketMessage.create({
          data: {
            ticketId: ticket.id,
            authorId: null,
            authorName: AUTOR_PLATAFORMA,
            authorSide: "xentria",
            body: NOTA_RESUELTO_SIN_VALIDACION,
          },
        });
        await tx.supportTicketEvent.create({
          data: {
            ticketId: ticket.id,
            authorId: null,
            authorName: AUTOR_PLATAFORMA,
            previousStatus: ESTADO_TICKET_VALIDACION_USUARIO,
            newStatus: ESTADO_TICKET_RESUELTO,
          },
        });
        return true;
      });
      if (!resuelta) continue;
      resueltas.push(ticket.code);
      // «Sistema» es el actor técnico que el reporte para gerencia no cuenta como uso.
      await logAudit({
        user: "Sistema",
        action: "DIO POR RESUELTA UNA NOVEDAD SIN VALIDACIÓN",
        entity: ticket.code,
        detail: `Pasaron ${DIAS_VALIDACION_USUARIO} días en «Validación del usuario» sin respuesta de quien la reportó.`,
      });
    }
    return { revisadas: enValidacion.length, resueltas };
  } catch (e) {
    registrarError("resolverValidacionesVencidas", e);
    return { revisadas: 0, resueltas: [] };
  }
}
