"use server";

import { randomBytes } from "node:crypto";
import * as z from "zod";
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/request";
import { consumirCuotaSolicitud, CUOTA_SOPORTE_PUBLICO } from "@/lib/seguridad/limite-solicitudes";
import { mensajeErrorBD, registrarError } from "@/lib/errores";
import {
  SupportTicketCreateSchema,
  SupportTicketDeleteSchema,
  SupportTicketDetailSchema,
  SupportTicketGestionSchema,
  SupportTicketInternalCreateSchema,
  SupportTicketMessageSchema,
  SupportTicketSolutionSchema,
  SupportTicketStatusSchema,
  SupportTicketValidacionSchema,
  type ActionState,
  type DetalleTicketState,
  type SupportTicketCreateState,
  type SupportTicketInternalCreateState,
} from "@/lib/definitions";
import {
  ADJUNTO_DOCUMENTO_MAX_BYTES,
  ADJUNTOS_MAX,
  crearCodigoTicket,
  crearTokenAccesoTicket,
  crearUrlSeguimiento,
  ESTADO_TICKET_CERRADO,
  ESTADO_TICKET_RESUELTO,
  ESTADO_TICKET_VALIDACION_USUARIO,
  etiquetaEstadoTicket,
  huellaTokenAcceso,
  keyAdjuntoTicket,
  nombreReportanteDesdeSesion,
  requiereSolucion,
} from "@/lib/soporte";
import {
  estadoTrasValidacion,
  inicioValidacion,
  NOTA_CONFIRMADO_POR_XENTRIA,
  puedeValidarComoUsuario,
  validarComentarioValidacion,
  venceValidacion,
} from "@/lib/soporte-validacion";
import {
  etiquetaUbicacionNovedad as resolverEtiquetaUbicacion,
  resolverUbicacionNovedad,
} from "@/lib/soporte-rutas";
import { historialDeTicket, ladoParaEscribir, SELECT_HISTORIAL } from "@/lib/soporte-historial";
import { getPublicacionModulos } from "@/lib/rbac/publicacion";
import { getMatriz } from "@/lib/rbac/contexto";
import { nombreAdjuntoTicket, validarAdjuntoTicket, type TipoAdjunto } from "@/lib/soporte-adjuntos";
import {
  almacenamientoEvidenciasTicketsDisponible,
  eliminarEvidenciaTicket,
  subirEvidenciaTicket,
} from "@/lib/storage/evidencias-tickets";

const ADMIN_PATH = "/config/soporte";
const USER_PATH = "/reportes";

/**
 * Consecutivo del código visible. `nextval` es atómico, así que dos altas
 * simultáneas nunca reciben el mismo número; si el insert posterior falla el
 * consecutivo se pierde (queda un hueco), igual que al eliminar un ticket.
 */
async function siguienteCodigoTicket(): Promise<string> {
  const filas = await prisma.$queryRaw<{ consecutivo: bigint }[]>`
    SELECT nextval('secuencia_codigo_ticket_soporte') AS consecutivo
  `;
  return crearCodigoTicket(Number(filas[0]?.consecutivo ?? 0));
}

function archivosAdjuntos(formData: FormData): File[] {
  return formData
    .getAll("adjuntos")
    .filter((valor): valor is File => valor instanceof File && valor.size > 0);
}

async function persistirAdjuntos(ticketId: number, archivos: File[]): Promise<void> {
  if (archivos.length === 0) return;
  if (archivos.length > ADJUNTOS_MAX) {
    throw new Error(`Puedes adjuntar hasta ${ADJUNTOS_MAX} archivos.`);
  }
  if (!almacenamientoEvidenciasTicketsDisponible()) {
    throw new Error("El almacenamiento de imágenes no está configurado. Avisa al administrador o envía la novedad sin capturas.");
  }

  const preparados: {
    bytes: Uint8Array;
    tipo: TipoAdjunto;
    contentType: string;
    fileName: string;
    size: number;
  }[] = [];
  for (const archivo of archivos) {
    if (archivo.size > ADJUNTO_DOCUMENTO_MAX_BYTES) {
      throw new Error(`«${archivo.name}» supera ${Math.round(ADJUNTO_DOCUMENTO_MAX_BYTES / 1024 / 1024)} MB.`);
    }
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const val = validarAdjuntoTicket(bytes, archivo.name);
    if (!val.ok) throw new Error(val.error);
    preparados.push({
      bytes,
      tipo: val.tipo,
      contentType: val.contentType,
      fileName: nombreAdjuntoTicket(archivo.name, val.tipo),
      size: bytes.length,
    });
  }

  const keys: string[] = [];
  try {
    for (const item of preparados) {
      const key = keyAdjuntoTicket(ticketId, randomBytes(8).toString("hex"), item.tipo);
      await subirEvidenciaTicket({ key, cuerpo: item.bytes, contentType: item.contentType });
      keys.push(key);
      await prisma.supportTicketAttachment.create({
        data: {
          ticketId,
          objectKey: key,
          fileName: item.fileName,
          contentType: item.contentType,
          sizeBytes: item.size,
        },
      });
    }
  } catch (e) {
    await Promise.all(keys.map((key) => eliminarEvidenciaTicket(key).catch(() => {})));
    throw e;
  }
}

/** Alta publica deliberada: no exige sesion, pero valida todos los campos. */
export async function crearTicketSoporte(
  _prev: SupportTicketCreateState | undefined,
  formData: FormData,
): Promise<SupportTicketCreateState> {
  const parsed = SupportTicketCreateSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    subject: formData.get("subject"),
    description: formData.get("description"),
    website: formData.get("website") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }

  const token = crearTokenAccesoTicket();
  try {
    const cuota = await consumirCuotaSolicitud(CUOTA_SOPORTE_PUBLICO, await getClientIp());
    if (!cuota.permitida) {
      return { ok: false, message: "Se alcanzó el límite de solicitudes de soporte. Intenta nuevamente en 15 minutos." };
    }
    const code = await siguienteCodigoTicket();
    await prisma.supportTicket.create({
      data: {
        code,
        reporterFirstName: parsed.data.firstName,
        reporterLastName: parsed.data.lastName,
        subject: parsed.data.subject,
        description: parsed.data.description,
        publicAccessTokenHash: huellaTokenAcceso(token),
      },
    });
    await logAudit({
      user: `${parsed.data.firstName} ${parsed.data.lastName}`,
      action: "REPORTÓ TICKET DE SOPORTE",
      entity: code,
      detail: parsed.data.subject,
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(USER_PATH);
    return {
      ok: true,
      code,
      trackingUrl: crearUrlSeguimiento(code, token),
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("crearTicketSoporte", e) };
  }
}

export async function crearNovedadInterna(
  _prev: SupportTicketInternalCreateState | undefined,
  formData: FormData,
): Promise<SupportTicketInternalCreateState> {
  const authz = await authorizePermiso("soporte:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketInternalCreateSchema.safeParse({
    subject: formData.get("subject"),
    description: formData.get("description"),
    routeKey: formData.get("routeKey"),
    menuKey: formData.get("menuKey"),
    pageUrl: formData.get("pageUrl") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }
  const [publicacionModulos, matriz] = await Promise.all([
    getPublicacionModulos(),
    getMatriz(),
  ]);
  const permisosUsuario = matriz[authz.role] ?? [];
  const ubicacion = resolverUbicacionNovedad(parsed.data.routeKey, parsed.data.menuKey, {
    modulos: publicacionModulos,
    permisos: permisosUsuario,
    rol: authz.role,
  });
  if (!ubicacion) {
    return { ok: false, errors: { menuKey: ["Selecciona una ruta y el menú de esa ruta."] } };
  }

  const actor = await getCurrentUser();
  if (!actor) return { ok: false, message: "Sesión no válida." };

  const adjuntos = archivosAdjuntos(formData);
  if (adjuntos.length > ADJUNTOS_MAX) {
    return { ok: false, message: `Puedes adjuntar hasta ${ADJUNTOS_MAX} archivos.` };
  }
  if (adjuntos.length > 0 && !almacenamientoEvidenciasTicketsDisponible()) {
    return {
      ok: false,
      message: "El almacenamiento de imágenes no está configurado. Avisa al administrador o envía la novedad sin capturas.",
    };
  }

  const reportante = nombreReportanteDesdeSesion(actor.name);
  const token = crearTokenAccesoTicket();
  try {
    const code = await siguienteCodigoTicket();
    const ticket = await prisma.supportTicket.create({
      data: {
        code,
        createdById: actor.id,
        reporterFirstName: reportante.firstName,
        reporterLastName: reportante.lastName,
        subject: parsed.data.subject,
        description: parsed.data.description,
        routeKey: ubicacion.ruta.clave,
        routeLabel: ubicacion.ruta.etiqueta,
        menuKey: ubicacion.menu.clave,
        menuLabel: ubicacion.menu.etiqueta,
        pageUrl: parsed.data.pageUrl,
        publicAccessTokenHash: huellaTokenAcceso(token),
      },
      select: { id: true },
    });
    try {
      await persistirAdjuntos(ticket.id, adjuntos);
    } catch (e) {
      await prisma.supportTicket.delete({ where: { id: ticket.id } }).catch(() => {});
      throw e;
    }

    await logAudit({
      user: actor.name,
      action: "REPORTÓ NOVEDAD",
      entity: code,
      detail: `${ubicacion.ruta.etiqueta} · ${ubicacion.menu.etiqueta}: ${parsed.data.subject}`,
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(USER_PATH);
    return { ok: true, ticketId: ticket.id, code };
  } catch (e) {
    if (e instanceof Error && !("code" in e)) {
      return { ok: false, message: e.message };
    }
    return { ok: false, message: mensajeErrorBD("crearNovedadInterna", e) };
  }
}

/**
 * Detalle de una novedad para el modal de `/reportes`, que lo pide al abrir la
 * tarjeta en vez de traer la descripción y los adjuntos de los 200 tickets del
 * listado. Es una LECTURA, así que replica exactamente el gate de
 * `/reportes/[id]`: permiso `soporte:ver` y, para los tickets públicos (sin
 * usuario creador), solo Xentria — su acceso normal es el token de seguimiento.
 */
export async function obtenerDetalleTicket(ticketId: number): Promise<DetalleTicketState> {
  const authz = await authorizePermiso("soporte:ver");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketDetailSchema.safeParse({ ticketId });
  if (!parsed.success) return { ok: false, message: "Reporte inválido." };

  try {
    const [ticket, admin] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: {
          id: true,
          code: true,
          createdById: true,
          reporterFirstName: true,
          reporterLastName: true,
          subject: true,
          description: true,
          routeLabel: true,
          menuLabel: true,
          pageUrl: true,
          status: true,
          solution: true,
          resolvedByName: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          attachments: {
            orderBy: { createdAt: "asc" },
            select: { id: true, fileName: true },
          },
          ...SELECT_HISTORIAL,
        },
      }),
      authorizePermiso("soporte:administrar"),
    ]);
    if (!ticket) return { ok: false, message: "Este reporte ya no existe." };
    if (!admin.ok && ticket.createdById === null) {
      return { ok: false, message: "Este reporte no está disponible." };
    }
    const enValidacion = ticket.status === ESTADO_TICKET_VALIDACION_USUARIO;

    return {
      ok: true,
      ticket: {
        id: ticket.id,
        code: ticket.code,
        subject: ticket.subject,
        reportante: `${ticket.reporterFirstName} ${ticket.reporterLastName}`,
        ubicacion: resolverEtiquetaUbicacion(ticket.routeLabel, ticket.menuLabel),
        pageUrl: ticket.pageUrl,
        status: ticket.status,
        createdAt: ticket.createdAt.toISOString(),
        // El modal gestiona en línea (`gestionarTicket`) con la MISMA caja que
        // `/config/soporte/[id]`: necesita `updatedAt` (guard optimista) y
        // `tieneRespuesta` (decide si el próximo texto es la respuesta oficial).
        updatedAt: ticket.updatedAt.toISOString(),
        tieneRespuesta: Boolean(ticket.solution),
        adjuntos: ticket.attachments,
        historial: historialDeTicket(ticket),
        puedeEscribir:
          ladoParaEscribir({
            administra: admin.ok,
            usuarioId: authz.userId ?? null,
            creadoPorId: ticket.createdById,
          }) !== null,
        esPublica: ticket.createdById === null,
        // Xentria no responde la validación: la gestiona desde su caja, moviendo el estado.
        puedeValidar:
          !admin.ok &&
          puedeValidarComoUsuario({
            status: ticket.status,
            usuarioId: authz.userId ?? null,
            creadoPorId: ticket.createdById,
          }),
        validacionVenceEl: enValidacion
          ? venceValidacion(inicioValidacion(ticket.events, ticket.updatedAt)).toISOString()
          : null,
      },
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("obtenerDetalleTicket", e) };
  }
}

/**
 * Mueve el estado del ticket y deja el hito en el hilo, todo o nada.
 *
 * Va en una transacción y no como dos escrituras seguidas porque el hito NO es
 * auditoría paralela (para eso está `logAudit`, que sí puede fallar sin tumbar
 * nada): es lo que el usuario lee en el historial. Un cambio sin hito deja el
 * hilo contando una historia incompleta, y un hito sin cambio, una falsa.
 *
 * El `where` conserva el guard optimista por `updatedAt`: si otra persona tocó
 * el ticket entretanto, no se actualiza —ni se registra— y la transacción sale
 * con `count: 0` para que la acción avise en vez de pisar el trabajo ajeno.
 */
async function moverEstadoTicket({
  ticketId,
  updatedAt,
  estadoAnterior,
  data,
  autorId,
  autor,
  notaXentria,
}: {
  ticketId: number;
  updatedAt: Date;
  estadoAnterior: string;
  data: { status: string } & Record<string, unknown>;
  autorId: number | null;
  autor: string;
  /** Nota automática de Xentria que acompaña el cambio (va en la misma transacción). */
  notaXentria?: string;
}): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const actualizado = await tx.supportTicket.updateMany({
      where: { id: ticketId, updatedAt },
      data,
    });
    if (actualizado.count === 1 && notaXentria) {
      await tx.supportTicketMessage.create({
        data: { ticketId, authorId: autorId, authorName: autor, authorSide: "xentria", body: notaXentria },
      });
    }
    if (actualizado.count === 1 && data.status !== estadoAnterior) {
      await tx.supportTicketEvent.create({
        data: {
          ticketId,
          authorId: autorId,
          authorName: autor,
          previousStatus: estadoAnterior,
          newStatus: data.status,
        },
      });
    }
    return actualizado.count;
  });
}

/**
 * Reglas de Xentria al mover el estado que dependen de la novedad:
 *
 * - Una novedad pública (sin cuenta que la creara) no puede ir a «Validación
 *   del usuario»: quien la reportó no tiene cómo responder en la plataforma.
 * - Pasar de «Validación del usuario» a «Resuelto» es confirmar en nombre de
 *   quien la reportó: si Xentria no escribe nada, queda una nota que lo dice
 *   (salvo que quien la mueve sea quien la reportó).
 */
function reglasMovimientoXentria(p: {
  estadoAnterior: string;
  destino: string;
  creadoPorId: number | null;
  actorId: number | null;
  hayTexto: boolean;
}): { error: string } | { notaXentria?: string } {
  if (p.destino === ESTADO_TICKET_VALIDACION_USUARIO && p.estadoAnterior !== p.destino && p.creadoPorId === null) {
    return {
      error:
        "Esta novedad se reportó sin cuenta en la plataforma: nadie puede validarla aquí. Pásala a «Resuelto».",
    };
  }
  const confirmaPorElUsuario =
    p.estadoAnterior === ESTADO_TICKET_VALIDACION_USUARIO &&
    p.destino === ESTADO_TICKET_RESUELTO &&
    p.actorId !== p.creadoPorId;
  return confirmaPorElUsuario && !p.hayTexto ? { notaXentria: NOTA_CONFIRMADO_POR_XENTRIA } : {};
}

/**
 * La BD exige `resuelto_en` en «Validación del usuario» y «Resuelto»
 * (`tickets_soporte_resolucion_check`). Una respuesta oficial siempre se guarda
 * con su fecha, pero si una novedad vieja la tuviera sin fecha, se completa al
 * entrar a esos estados en vez de fallar contra la restricción.
 */
function completarResolucion(
  destino: string,
  ticket: { solution: string | null; resolvedAt: Date | null },
  actorId: number | null,
  autor: string,
): { resolvedById?: number | null; resolvedByName?: string; resolvedAt?: Date } {
  if (!requiereSolucion(destino) || !ticket.solution || ticket.resolvedAt !== null) return {};
  return { resolvedById: actorId, resolvedByName: autor, resolvedAt: new Date() };
}

/**
 * Aviso en la campana de quien reportó: Xentria dejó la novedad lista para que
 * la pruebe. Es un efecto secundario: si falla, no tumba el cambio de estado.
 */
async function avisarValidacionPendiente(p: {
  ticketId: number;
  code: string;
  creadoPorId: number | null;
  actorId: number | null;
  actor: string;
}): Promise<void> {
  if (p.creadoPorId === null || p.creadoPorId === p.actorId) return;
  try {
    await prisma.notification.create({
      data: {
        userId: p.creadoPorId,
        clientId: null,
        entityType: "soporte",
        entityId: p.ticketId,
        kind: "system",
        who: p.actor,
        // La campana pinta «<who> <text> <target>».
        text: "solucionó tu novedad; pruébala y confirma en Ayuda si funciona:",
        target: p.code,
        unread: true,
      },
    });
  } catch (e) {
    registrarError("avisarValidacionPendiente", e);
  }
}

export async function guardarSolucionTicket(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  // Autorizacion antes de interpretar el payload: el panel es interno y solo
  // Administrador/Superadministrador deben poder leer o resolver tickets.
  const authz = await authorizePermiso("soporte:administrar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketSolutionSchema.safeParse({
    ticketId: formData.get("ticketId"),
    updatedAt: formData.get("updatedAt"),
    solution: formData.get("solution"),
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }

  try {
    const [ticket, actor] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: { code: true, status: true, createdById: true },
      }),
      getCurrentUser(),
    ]);
    if (!ticket) return { ok: false, message: "El ticket ya no existe." };
    // Misma regla que en `cambiarEstadoTicket`: la respuesta de un ticket
    // cerrado es definitiva.
    if (ticket.status === ESTADO_TICKET_CERRADO) {
      return {
        ok: false,
        errors: {
          solution: [
            "Este ticket está cerrado y su respuesta ya no se puede editar. Escribe un mensaje en el hilo.",
          ],
        },
      };
    }

    const count = await moverEstadoTicket({
      ticketId: parsed.data.ticketId,
      updatedAt: new Date(parsed.data.updatedAt),
      estadoAnterior: ticket.status,
      data: {
        solution: parsed.data.solution,
        status: ESTADO_TICKET_RESUELTO,
        resolvedById: authz.userId,
        resolvedByName: actor?.name ?? "Administrador",
        resolvedAt: new Date(),
      },
      autorId: authz.userId ?? null,
      autor: actor?.name ?? "Administrador",
    });
    if (count !== 1) {
      return {
        ok: false,
        message: "Otra persona actualizó este ticket. Recarga la página antes de guardar.",
      };
    }

    await logAudit({
      user: actor?.name ?? "Administrador",
      action: "DOCUMENTÓ SOLUCIÓN DE TICKET",
      entity: ticket.code,
      detail: "El ticket quedó resuelto y la solución está visible en su enlace de seguimiento.",
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${parsed.data.ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${parsed.data.ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarSolucionTicket", e) };
  }
}

export async function cambiarEstadoTicket(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("soporte:administrar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketStatusSchema.safeParse({
    ticketId: formData.get("ticketId"),
    updatedAt: formData.get("updatedAt"),
    status: formData.get("status"),
    solution: formData.get("solution") || undefined,
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }

  try {
    const [ticket, actor] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: { code: true, status: true, solution: true, resolvedAt: true, createdById: true },
      }),
      getCurrentUser(),
    ]);
    if (!ticket) return { ok: false, message: "El ticket ya no existe." };

    const reglas = reglasMovimientoXentria({
      estadoAnterior: ticket.status,
      destino: parsed.data.status,
      creadoPorId: ticket.createdById,
      actorId: authz.userId ?? null,
      hayTexto: false,
    });
    if ("error" in reglas) return { ok: false, errors: { status: [reglas.error] } };

    // La respuesta oficial se escribe UNA vez, como en «Guardar cambios» del detalle
    // (`gestionarTicket`): pasar a «Validación del usuario» o a «Resuelto» la exige
    // solo si el ticket todavía no tiene, y una ya escrita nunca se reescribe —tampoco
    // en un ticket cerrado—. Lo que haya que añadir después va como mensaje del hilo
    // (`agregarMensajeTicket`).
    const yaTieneRespuesta = !!ticket.solution?.trim();
    const esRespuesta =
      requiereSolucion(parsed.data.status) && parsed.data.status !== ticket.status && !yaTieneRespuesta;
    if (esRespuesta && (parsed.data.solution ?? "").length < 10) {
      return { ok: false, errors: { solution: ["Explica cómo se solucionó la solicitud."] } };
    }
    if (yaTieneRespuesta && parsed.data.solution && parsed.data.solution !== ticket.solution?.trim()) {
      return {
        ok: false,
        errors: {
          solution: ["Este ticket ya tiene respuesta oficial y no se reescribe. Escribe un mensaje en el hilo."],
        },
      };
    }

    // Quién respondió y cuándo acompañan a la respuesta oficial: se escriben con
    // ella y no en cada paso a «Resuelto», que también puede ser la confirmación
    // de quien reportó (y moverlos cambiaría el autor de la respuesta en el hilo).
    const autor = actor?.name ?? "Administrador";
    const count = await moverEstadoTicket({
      ticketId: parsed.data.ticketId,
      updatedAt: new Date(parsed.data.updatedAt),
      estadoAnterior: ticket.status,
      data: {
        status: parsed.data.status,
        ...(esRespuesta
          ? {
              solution: parsed.data.solution,
              resolvedById: authz.userId,
              resolvedByName: autor,
              resolvedAt: new Date(),
            }
          : completarResolucion(parsed.data.status, ticket, authz.userId ?? null, autor)),
      },
      autorId: authz.userId ?? null,
      autor,
      notaXentria: reglas.notaXentria,
    });
    if (count !== 1) {
      return {
        ok: false,
        message: "Otra persona actualizó este ticket. Recarga la página antes de guardar.",
      };
    }

    if (parsed.data.status === ESTADO_TICKET_VALIDACION_USUARIO && ticket.status !== parsed.data.status) {
      await avisarValidacionPendiente({
        ticketId: parsed.data.ticketId,
        code: ticket.code,
        creadoPorId: ticket.createdById,
        actorId: authz.userId ?? null,
        actor: autor,
      });
    }

    await logAudit({
      user: autor,
      action: "ACTUALIZÓ ESTADO DE REPORTE",
      entity: ticket.code,
      detail: `Estado: ${etiquetaEstadoTicket(parsed.data.status)}.`,
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${parsed.data.ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${parsed.data.ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarEstadoTicket", e) };
  }
}

/**
 * Gestión del ticket en UNA sola pasada: el texto para quien reportó y el estado
 * en que queda. Sustituye a la pareja «responder» + «cambiar estado» que la
 * bandeja mostraba como dos formularios distintos con dos cajas de texto que,
 * de cara a quien gestiona, hacían lo mismo.
 *
 * La regla que ordena todo es una sola: **el destino del texto lo decide la
 * transición de estado, no un campo aparte.** Al pasar a «Validación del
 * usuario» o a «Resuelto» un ticket que aún no tiene respuesta oficial, el
 * texto queda como esa respuesta (la
 * burbuja destacada del hilo, la que también ve el portal público). En cualquier
 * otro caso entra al hilo como un mensaje más de Xentria.
 *
 * De ahí sale gratis la vieja regla de congelación: una respuesta oficial ya
 * escrita NUNCA se reescribe —ni reabriendo ni volviendo a resolver—, porque
 * `!ticket.solution` deja de cumplirse y el texto se va al hilo. El estado, en
 * cambio, sigue siendo editable siempre: un cierre por equivocación tiene que
 * poder deshacerse.
 *
 * El estado se mueve ANTES de escribir el mensaje: si el guard optimista por
 * `updatedAt` detecta que otra persona tocó el ticket, se sale sin dejar un
 * mensaje suelto en un hilo cuyo estado no se pudo cambiar.
 */
export async function gestionarTicket(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("soporte:administrar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketGestionSchema.safeParse({
    ticketId: formData.get("ticketId"),
    updatedAt: formData.get("updatedAt"),
    status: formData.get("status"),
    texto: formData.get("texto") ?? undefined,
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }
  const texto = parsed.data.texto ?? "";

  try {
    const [ticket, actor] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: { code: true, status: true, solution: true, resolvedAt: true, createdById: true },
      }),
      getCurrentUser(),
    ]);
    if (!ticket) return { ok: false, message: "El ticket ya no existe." };

    const autor = actor?.name ?? "Administrador";
    const cambiaEstado = parsed.data.status !== ticket.status;
    const esRespuesta =
      cambiaEstado && requiereSolucion(parsed.data.status) && !ticket.solution;
    const reglas = reglasMovimientoXentria({
      estadoAnterior: ticket.status,
      destino: parsed.data.status,
      creadoPorId: ticket.createdById,
      actorId: authz.userId ?? null,
      hayTexto: texto.length > 0,
    });
    if ("error" in reglas) return { ok: false, errors: { status: [reglas.error] } };

    if (esRespuesta && texto.length < 10) {
      return { ok: false, errors: { texto: ["Explica cómo se solucionó la solicitud."] } };
    }
    if (!esRespuesta && texto.length > 0 && texto.length < 5) {
      return { ok: false, errors: { texto: ["Escribe el mensaje que quieres enviar."] } };
    }
    // Enviar el formulario sin tocar nada no es un error de datos, pero tampoco
    // debe registrar una gestión vacía en el hilo ni en la auditoría.
    if (!cambiaEstado && texto.length === 0) {
      return { ok: false, message: "Escribe un mensaje o cambia el estado del ticket." };
    }

    if (cambiaEstado) {
      const count = await moverEstadoTicket({
        ticketId: parsed.data.ticketId,
        updatedAt: new Date(parsed.data.updatedAt),
        estadoAnterior: ticket.status,
        data: {
          status: parsed.data.status,
          ...(esRespuesta
            ? {
                solution: texto,
                resolvedById: authz.userId,
                resolvedByName: autor,
                resolvedAt: new Date(),
              }
            : completarResolucion(parsed.data.status, ticket, authz.userId ?? null, autor)),
        },
        autorId: authz.userId ?? null,
        autor,
        notaXentria: reglas.notaXentria,
      });
      if (count !== 1) {
        return {
          ok: false,
          message: "Otra persona actualizó este ticket. Recarga la página antes de guardar.",
        };
      }
      if (parsed.data.status === ESTADO_TICKET_VALIDACION_USUARIO) {
        await avisarValidacionPendiente({
          ticketId: parsed.data.ticketId,
          code: ticket.code,
          creadoPorId: ticket.createdById,
          actorId: authz.userId ?? null,
          actor: autor,
        });
      }
    }

    if (texto.length > 0 && !esRespuesta) {
      await prisma.supportTicketMessage.create({
        data: {
          ticketId: parsed.data.ticketId,
          authorId: authz.userId ?? null,
          authorName: autor,
          authorSide: "xentria",
          body: texto,
        },
      });
    }

    await logAudit({
      user: autor,
      action: esRespuesta ? "DOCUMENTÓ SOLUCIÓN DE TICKET" : "GESTIONÓ REPORTE",
      entity: ticket.code,
      detail:
        `Estado: ${etiquetaEstadoTicket(parsed.data.status)}.` +
        (esRespuesta
          ? " La respuesta quedó visible en el enlace de seguimiento."
          : texto.length > 0
            ? " Mensaje de Xentria visible para quien reportó la novedad."
            : ""),
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${parsed.data.ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${parsed.data.ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("gestionarTicket", e) };
  }
}

/**
 * Respuesta de quien reportó a una novedad en «Validación del usuario»:
 * «Sí, funciona» la pasa a «Resuelto» (comentario opcional) y «No, sigue
 * fallando» a «Reabierto» (con lo que pasó, obligatorio). El comentario entra al
 * hilo del lado de quien reportó y el hito del cambio queda a su nombre, todo en
 * una transacción.
 *
 * Solo la puede dar quien reportó la novedad: `soporte:ver` deja ver todas, pero
 * validar es de su autor (`puedeValidarComoUsuario`). El guard es por ESTADO y no
 * por `updatedAt`: lo único que importa es que siga en validación, y así un
 * mensaje de Xentria mientras la prueba no le hace perder la respuesta.
 */
export async function responderValidacionTicket(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("soporte:ver");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketValidacionSchema.safeParse({
    ticketId: formData.get("ticketId"),
    decision: formData.get("decision"),
    comentario: formData.get("comentario") ?? undefined,
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }
  const { ticketId, decision } = parsed.data;
  const comentario = validarComentarioValidacion(decision, parsed.data.comentario ?? "");
  if (!comentario.ok) return { ok: false, errors: { comentario: [comentario.error] } };

  try {
    const [ticket, actor] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: ticketId },
        select: { code: true, status: true, createdById: true },
      }),
      getCurrentUser(),
    ]);
    if (!ticket) return { ok: false, message: "Este reporte ya no existe." };
    if (ticket.status !== ESTADO_TICKET_VALIDACION_USUARIO) {
      return { ok: false, message: "Esta novedad ya no está en «Validación del usuario». Recarga la página." };
    }
    if (!puedeValidarComoUsuario({ status: ticket.status, usuarioId: authz.userId ?? null, creadoPorId: ticket.createdById })) {
      return { ok: false, message: "Solo quien reportó la novedad puede validarla." };
    }

    const destino = estadoTrasValidacion(decision);
    const autor = actor?.name ?? "Usuario de la plataforma";
    const autorId = authz.userId ?? null;
    const aplicado = await prisma.$transaction(async (tx) => {
      const actualizado = await tx.supportTicket.updateMany({
        where: { id: ticketId, status: ESTADO_TICKET_VALIDACION_USUARIO },
        data: { status: destino },
      });
      if (actualizado.count !== 1) return false;
      if (comentario.comentario) {
        await tx.supportTicketMessage.create({
          data: { ticketId, authorId: autorId, authorName: autor, authorSide: "reportante", body: comentario.comentario },
        });
      }
      await tx.supportTicketEvent.create({
        data: {
          ticketId,
          authorId: autorId,
          authorName: autor,
          previousStatus: ESTADO_TICKET_VALIDACION_USUARIO,
          newStatus: destino,
        },
      });
      return true;
    });
    if (!aplicado) {
      return { ok: false, message: "Esta novedad cambió mientras la revisabas. Recarga la página." };
    }

    await logAudit({
      user: autor,
      action: decision === "funciona" ? "CONFIRMÓ LA SOLUCIÓN DE UNA NOVEDAD" : "REABRIÓ UNA NOVEDAD",
      entity: ticket.code,
      detail:
        decision === "funciona"
          ? "Quien la reportó la probó y funciona: pasó a «Resuelto»."
          : "Quien la reportó la probó y sigue fallando: pasó a «Reabierto».",
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("responderValidacionTicket", e) };
  }
}

/**
 * Agrega un mensaje al hilo del ticket. Es la conversación entre quien reportó y
 * Xentria: no toca `solution` ni el estado, así que tampoco pide `updatedAt` —
 * dos mensajes simultáneos no se pisan, se apilan.
 *
 * La autorización es en DOS pasos porque el hilo tiene dos públicos: `soporte:ver`
 * deja leer el listado entero, pero escribir solo pueden Xentria (que administra)
 * y quien abrió ese ticket. `ladoParaEscribir` resuelve ambas cosas a la vez —si
 * puede y de qué lado— y devolver `null` deniega, así que un tercero con permiso
 * de lectura no se cuela en la conversación de otro.
 */
export async function agregarMensajeTicket(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("soporte:ver");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketMessageSchema.safeParse({
    ticketId: formData.get("ticketId"),
    body: formData.get("body"),
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }

  try {
    const [ticket, actor, admin] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: { code: true, createdById: true },
      }),
      getCurrentUser(),
      authorizePermiso("soporte:administrar"),
    ]);
    if (!ticket) return { ok: false, message: "El ticket ya no existe." };

    const lado = ladoParaEscribir({
      administra: admin.ok,
      usuarioId: authz.userId ?? null,
      creadoPorId: ticket.createdById,
    });
    if (lado === null) {
      return { ok: false, message: "Solo Xentria y quien reportó la novedad pueden escribir en este hilo." };
    }

    const autor = actor?.name ?? (lado === "xentria" ? "Xentria" : "Usuario de la plataforma");
    await prisma.supportTicketMessage.create({
      data: {
        ticketId: parsed.data.ticketId,
        authorId: authz.userId ?? null,
        authorName: autor,
        authorSide: lado,
        body: parsed.data.body,
      },
    });

    await logAudit({
      user: autor,
      action: "ESCRIBIÓ EN EL HILO DE UN REPORTE",
      entity: ticket.code,
      detail:
        lado === "xentria"
          ? "Mensaje de Xentria visible para quien reportó la novedad."
          : "Respuesta de quien reportó la novedad.",
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${parsed.data.ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${parsed.data.ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("agregarMensajeTicket", e) };
  }
}

/**
 * Borrado definitivo de un ticket. Reservado al Superadministrador
 * (`soporte:eliminar`): el Administrador gestiona y cierra, pero no destruye la
 * trazabilidad de lo reportado. Sirve para depurar pruebas y duplicados.
 *
 * El detalle en BD lo arrastra la cascada de `SupportTicketAttachment`; los
 * objetos del bucket aislado se borran a mano ANTES (una vez borrada la fila ya
 * no habría forma de saber qué claves quedaron huérfanas). Si el almacenamiento
 * falla, el borrado sigue: se registra en la auditoría cuántas imágenes
 * quedaron sin limpiar.
 */
export async function eliminarTicketSoporte(
  _prev: ActionState | undefined,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("soporte:eliminar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = SupportTicketDeleteSchema.safeParse({
    ticketId: formData.get("ticketId"),
    code: formData.get("code"),
  });
  if (!parsed.success) {
    return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
  }

  try {
    const [ticket, actor] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: parsed.data.ticketId },
        select: {
          code: true,
          subject: true,
          attachments: { select: { objectKey: true } },
        },
      }),
      getCurrentUser(),
    ]);
    if (!ticket) return { ok: false, message: "El ticket ya no existe." };
    // La confirmación viaja con el código visible: si la bandeja estaba
    // desactualizada y el id apunta ya a otro ticket, no se borra el equivocado.
    if (ticket.code !== parsed.data.code) {
      return { ok: false, message: "Este ticket cambió. Recarga la página antes de eliminarlo." };
    }

    let sinLimpiar = 0;
    if (ticket.attachments.length > 0 && almacenamientoEvidenciasTicketsDisponible()) {
      const resultados = await Promise.all(
        ticket.attachments.map((adjunto) =>
          eliminarEvidenciaTicket(adjunto.objectKey).then(
            () => true,
            () => false,
          ),
        ),
      );
      sinLimpiar = resultados.filter((ok) => !ok).length;
    } else {
      sinLimpiar = ticket.attachments.length;
    }

    await prisma.supportTicket.delete({ where: { id: parsed.data.ticketId } });

    await logAudit({
      user: actor?.name ?? "Superadministrador",
      action: "ELIMINÓ REPORTE",
      entity: ticket.code,
      detail:
        `${ticket.subject}. Borrado definitivo del ticket y sus ${ticket.attachments.length} imagen(es).` +
        (sinLimpiar > 0 ? ` ${sinLimpiar} archivo(s) no se pudieron borrar del almacenamiento.` : ""),
    });
    revalidatePath(ADMIN_PATH);
    revalidatePath(`${ADMIN_PATH}/${parsed.data.ticketId}`);
    revalidatePath(USER_PATH);
    revalidatePath(`${USER_PATH}/${parsed.data.ticketId}`);
    revalidatePath(`/soporte/tickets/${ticket.code}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarTicketSoporte", e) };
  }
}
