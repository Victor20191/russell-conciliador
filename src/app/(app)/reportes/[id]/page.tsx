import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { authorizePermiso, requirePermiso } from "@/lib/rbac";
import { getCurrentUser } from "@/lib/dal";
import { BackLink, Chip, PageHeader } from "@/components/ui";
import { ESTADO_TICKET_VALIDACION_USUARIO, etiquetaEstadoTicket, tonoEstadoTicket } from "@/lib/soporte";
import { etiquetaUbicacionNovedad } from "@/lib/soporte-rutas";
import TicketHistorial from "@/components/ticket-historial";
import TicketUrlPagina from "@/components/ticket-url-pagina";
import TicketMensajeForm from "@/components/ticket-mensaje-form";
import TicketGestionForm from "../../config/soporte/ticket-gestion-form";
import { historialDeTicket, ladoParaEscribir, SELECT_HISTORIAL } from "@/lib/soporte-historial";
import { inicioValidacion, puedeValidarComoUsuario, venceValidacion } from "@/lib/soporte-validacion";
import TicketValidacionUsuario, { AvisoValidacionPendiente } from "@/components/ticket-validacion-usuario";

export default async function ReporteDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermiso("soporte:ver");
  const [{ id: rawId }, actor, admin] = await Promise.all([
    params,
    getCurrentUser(),
    authorizePermiso("soporte:administrar"),
  ]);
  const id = Number(rawId);
  if (!actor || !Number.isInteger(id) || id <= 0) notFound();

  const ticket = await prisma.supportTicket.findUnique({
    where: { id },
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
  });
  if (!ticket) notFound();
  // Los tickets internos son visibles para cualquier usuario de la plataforma.
  // Los tickets públicos permanecen privados por token salvo para Xentria.
  if (!admin.ok && ticket.createdById === null) notFound();

  const historial = historialDeTicket(ticket);
  // Escribir en el hilo es más estrecho que verlo: cualquiera con `soporte:ver`
  // lee las novedades de la plataforma, pero responder solo pueden Xentria y
  // quien abrió ESTE ticket. La Server Action revalida lo mismo.
  const lado = ladoParaEscribir({
    administra: admin.ok,
    usuarioId: actor.id,
    creadoPorId: ticket.createdById,
  });

  const ubicacion = etiquetaUbicacionNovedad(ticket.routeLabel, ticket.menuLabel);
  // «Validación del usuario»: responde quien la reportó (Xentria la gestiona con su caja).
  const enValidacion = ticket.status === ESTADO_TICKET_VALIDACION_USUARIO;
  const puedeValidar =
    !admin.ok &&
    puedeValidarComoUsuario({ status: ticket.status, usuarioId: actor.id, creadoPorId: ticket.createdById });
  const validacionVenceEl = enValidacion
    ? venceValidacion(inicioValidacion(ticket.events, ticket.updatedAt)).toISOString()
    : null;

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/reportes" label="Volver a ayuda" />
      <div className="mt-4">
        <PageHeader
          title={ticket.subject}
          subtitle={`${ticket.code} · ${ticket.reporterFirstName} ${ticket.reporterLastName}`}
          actions={<Chip label={etiquetaEstadoTicket(ticket.status)} tone={tonoEstadoTicket(ticket.status)} />}
        />
      </div>

      {/* El hilo completo: el reporte original con sus imágenes, la conversación
          con Xentria y los cambios de estado. La descripción no se repite
          arriba porque es la primera entrada del historial. */}
      <section className="rounded-lg border border-ink-150 bg-paper p-5 shadow-sm">
        {ubicacion && (
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">{ubicacion}</p>
        )}
        <TicketUrlPagina url={ticket.pageUrl} className="mb-4" />
        <TicketHistorial entradas={historial} />
        {enValidacion &&
          (puedeValidar ? (
            <TicketValidacionUsuario ticketId={ticket.id} code={ticket.code} venceEl={validacionVenceEl} />
          ) : (
            <AvisoValidacionPendiente venceEl={validacionVenceEl} />
          ))}
        {/* Quien administra soporte gestiona AQUÍ, sin salir de Ayuda: la misma
            caja (componente y Server Action) que `/config/soporte/[id]`, solo
            que `navegarAlCerrar={false}` la mantiene en esta página aunque el
            ticket quede cerrado. Quien no administra sigue con la caja simple
            de mensajes, en SU lado del hilo (`lado`). */}
        {admin.ok ? (
          <TicketGestionForm
            ticket={{
              id: ticket.id,
              code: ticket.code,
              status: ticket.status,
              tieneRespuesta: Boolean(ticket.solution),
              updatedAt: ticket.updatedAt.toISOString(),
              publica: ticket.createdById === null,
            }}
            navegarAlCerrar={false}
          />
        ) : (
          lado !== null && <TicketMensajeForm ticketId={ticket.id} code={ticket.code} lado={lado} />
        )}
      </section>
    </div>
  );
}
