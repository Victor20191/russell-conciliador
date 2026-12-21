"use server";

// Nómina: declaración «el cliente definitivamente NO tiene catálogo de conceptos» (por cliente). La
// escribe quien trabaja el cargue, con su justificación; la aprueba o rechaza el gerente o el socio
// de la cartera (o un administrador), una sola vez por cliente: no vence. Los avisos van a la campana.
// Reglas en `src/lib/modulos/nomina/estado-catalogo.ts`.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { authorizePermiso } from "@/lib/rbac";
import { mensajeErrorBD, registrarError } from "@/lib/errores";
import { fechaCalendarioPrisma, fechaColombiaISO } from "@/lib/fecha-hora";
import type { ActionState } from "@/lib/definitions";
import { autorizarComentarioAlertaModulo } from "@/lib/conciliacion/verificar-bloqueo";
import { usuariosDestinatariosAviso } from "@/lib/correo/destinatarios";
import { conceptosDelCatalogo, declaracionesSinCatalogo } from "@/lib/modulos/nomina/catalogo-conceptos-servidor";
import {
  declaracionPendiente,
  declaracionVigente,
  MAX_JUSTIFICACION_SIN_CATALOGO,
  MIN_JUSTIFICACION_SIN_CATALOGO,
} from "@/lib/modulos/nomina/estado-catalogo";

const id = z.number().int().positive();
const texto = (nombre: string) => z.string().trim()
  .min(MIN_JUSTIFICACION_SIN_CATALOGO, `Escribe ${nombre} (mínimo ${MIN_JUSTIFICACION_SIN_CATALOGO} caracteres).`)
  .max(MAX_JUSTIFICACION_SIN_CATALOGO, `No puede superar ${MAX_JUSTIFICACION_SIN_CATALOGO} caracteres.`);

const DeclararSchema = z.object({ clienteId: id, justificacion: texto("la justificación") });
const ResolverSchema = z.discriminatedUnion("decision", [
  z.object({ id, decision: z.literal("aprobar"), nota: z.string().trim().max(MAX_JUSTIFICACION_SIN_CATALOGO).optional() }),
  z.object({ id, decision: z.literal("rechazar"), nota: texto("por qué se rechaza") }),
]);

const YA_RESUELTA = "Esa declaración ya no está por aprobar. Recarga la página.";

/** Aviso en la campana; si falla, no tumba la operación. */
async function avisar(p: { clienteId: number; cliente: string; permiso: string; usuarioIds?: number[]; actorId: number; actor: string; text: string }) {
  try {
    const destinatarios = await usuariosDestinatariosAviso({ clienteId: p.clienteId, permiso: p.permiso, usuarioIds: p.usuarioIds, actorId: p.actorId });
    if (destinatarios.length === 0) return;
    await prisma.notification.createMany({
      data: destinatarios.map((d) => ({
        userId: d.id, clientId: p.clienteId, entityType: "clientes", entityId: p.clienteId,
        kind: "system", who: p.actor, text: p.text, target: p.cliente, unread: true,
      })),
    });
  } catch (e) {
    registrarError("avisarDeclaracionCatalogo", e);
  }
}

function revalidar() {
  revalidatePath("/modulos", "layout");
  revalidatePath("/dashboard");
}

export async function declararSinCatalogoNomina(input: { clienteId: number; justificacion: string }): Promise<ActionState> {
  const parsed = DeclararSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { clienteId, justificacion } = parsed.data;
  const authz = await autorizarComentarioAlertaModulo(clienteId);
  if (!authz.ok) return { ok: false, message: authz.message };
  try {
    const [cliente, user] = await Promise.all([
      prisma.client.findUnique({ where: { id: clienteId }, select: { name: true } }),
      getCurrentUser(),
    ]);
    if (!cliente) return { ok: false, message: "Cliente inexistente." };
    // La aprobación es una sola por cliente: con una vigente no hay nada que declarar.
    if (declaracionVigente(await declaracionesSinCatalogo(clienteId), fechaColombiaISO())) {
      return { ok: false, message: "Ya está aprobado que este cliente no tiene catálogo: no hay que declararlo otra vez. Recarga la página." };
    }
    await prisma.declaracionSinCatalogoNomina.create({
      data: { clienteId, justificacion, declaradoPor: user?.name ?? null, declaradoPorId: authz.userId },
    });
    const actor = user?.name ?? "Sistema";
    await logAudit({
      user: actor, action: "DECLARÓ CLIENTE SIN CATÁLOGO DE NÓMINA", entity: cliente.name,
      detail: `Por aprobar. Justificación: ${justificacion}`, clientId: clienteId,
    });
    await avisar({
      clienteId, cliente: cliente.name, permiso: "clientes:configurar", actorId: authz.userId, actor,
      text: `declaró que ${cliente.name} no tiene catálogo de conceptos de nómina: falta tu aprobación`,
    });
    revalidar();
    return { ok: true, message: "Declaración enviada: falta que el gerente o el socio la apruebe." };
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return { ok: false, message: "Este cliente ya tiene una declaración por aprobar. Recarga la página." };
    return { ok: false, message: mensajeErrorBD("declararSinCatalogoNomina", e) };
  }
}

export async function resolverDeclaracionCatalogo(input: { id: number; decision: "aprobar" | "rechazar"; nota?: string }): Promise<ActionState> {
  const parsed = ResolverSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const datos = parsed.data;
  try {
    const fila = await prisma.declaracionSinCatalogoNomina.findUnique({ where: { id: datos.id } });
    if (!fila) return { ok: false, message: YA_RESUELTA };
    const authz = await authorizePermiso("clientes:configurar", { clientId: fila.clienteId, modo: "lectura" });
    if (!authz.ok) return { ok: false, message: "Solo el gerente o el socio del cliente puede aprobar o rechazar esta declaración." };
    const [cliente, user] = await Promise.all([
      prisma.client.findUnique({ where: { id: fila.clienteId }, select: { name: true } }),
      getCurrentUser(),
    ]);
    const aprobada = datos.decision === "aprobar";
    const ahora = new Date();
    const nota = datos.nota || null;
    const cambio = await prisma.declaracionSinCatalogoNomina.updateMany({
      where: { id: fila.id, estado: "pendiente" },
      data: {
        estado: aprobada ? "aprobada" : "rechazada",
        resueltoPor: user?.name ?? null,
        resueltoPorId: authz.userId,
        resueltoEn: ahora,
        notaResolucion: nota,
        ...(aprobada ? { vigenteDesde: fechaCalendarioPrisma(fechaColombiaISO(ahora)) } : {}),
      },
    });
    if (cambio.count === 0) return { ok: false, message: YA_RESUELTA };
    const actor = user?.name ?? "Sistema";
    const nombre = cliente?.name ?? `Cliente ${fila.clienteId}`;
    await logAudit({
      user: actor,
      action: aprobada ? "APROBÓ CLIENTE SIN CATÁLOGO DE NÓMINA" : "RECHAZÓ CLIENTE SIN CATÁLOGO DE NÓMINA",
      entity: nombre,
      detail: `${aprobada ? "Sin vencimiento, para todos los períodos del cliente. " : ""}Justificación: ${fila.justificacion}${nota ? ` · Nota: ${nota}` : ""}`,
      clientId: fila.clienteId,
    });
    if (fila.declaradoPorId) {
      await avisar({
        clienteId: fila.clienteId, cliente: nombre, permiso: "modulos_datos:ver", usuarioIds: [fila.declaradoPorId], actorId: authz.userId, actor,
        text: aprobada
          ? `aprobó que ${nombre} no tiene catálogo de conceptos de nómina`
          : `rechazó la declaración de que ${nombre} no tiene catálogo de conceptos de nómina`,
      });
    }
    revalidar();
    return { ok: true, message: aprobada ? "Declaración aprobada: vale para todos los períodos de Nómina del cliente y no vence." : "Declaración rechazada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("resolverDeclaracionCatalogo", e) };
  }
}

/** Retira una declaración: por aprobar, quien la escribió o quien aprueba; aprobada, quien aprueba. */
export async function retirarDeclaracionCatalogo(input: { id: number }): Promise<ActionState> {
  const parsed = z.object({ id }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  try {
    const fila = await prisma.declaracionSinCatalogoNomina.findUnique({ where: { id: parsed.data.id } });
    if (!fila || (fila.estado !== "pendiente" && fila.estado !== "aprobada")) return { ok: false, message: "Esa declaración ya no se puede retirar. Recarga la página." };
    let authz = await authorizePermiso("clientes:configurar", { clientId: fila.clienteId, modo: "lectura" });
    if (!authz.ok && fila.estado === "pendiente") {
      const comentar = await autorizarComentarioAlertaModulo(fila.clienteId);
      if (comentar.ok && comentar.userId === fila.declaradoPorId) authz = comentar;
    }
    if (!authz.ok) return { ok: false, message: "Solo quien la declaró (mientras esté por aprobar), el gerente o el socio del cliente pueden retirarla." };
    const cambio = await prisma.declaracionSinCatalogoNomina.updateMany({ where: { id: fila.id, estado: fila.estado }, data: { estado: "retirada" } });
    if (cambio.count === 0) return { ok: false, message: "La declaración cambió entretanto. Recarga la página." };
    const [cliente, user] = await Promise.all([
      prisma.client.findUnique({ where: { id: fila.clienteId }, select: { name: true } }),
      getCurrentUser(),
    ]);
    await logAudit({
      user: user?.name ?? "Sistema", action: "RETIRÓ DECLARACIÓN SIN CATÁLOGO DE NÓMINA", entity: cliente?.name ?? `Cliente ${fila.clienteId}`,
      detail: `Estaba ${fila.estado}. Justificación: ${fila.justificacion}`, clientId: fila.clienteId,
    });
    revalidar();
    return { ok: true, message: "Declaración retirada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("retirarDeclaracionCatalogo", e) };
  }
}

/** Para «Cargar nómina»: si el cliente tiene catálogo o declaración, antes de subir el archivo. */
export async function catalogoNominaDelCliente(clienteId: number): Promise<{
  ok: boolean;
  conceptos: number;
  /** Día en que se aprobó que no tiene catálogo; null si no está aprobado. */
  aprobadaDesde: string | null;
  porAprobar: boolean;
}> {
  const vacio = { ok: false, conceptos: 0, aprobadaDesde: null, porAprobar: false };
  const parsed = id.safeParse(clienteId);
  if (!parsed.success) return vacio;
  const authz = await authorizePermiso("modulos_datos:crear", { clientId: parsed.data, modo: "lectura" });
  if (!authz.ok) return vacio;
  try {
    const [catalogo, declaraciones] = await Promise.all([conceptosDelCatalogo(parsed.data), declaracionesSinCatalogo(parsed.data)]);
    return {
      ok: true,
      conceptos: catalogo.length,
      aprobadaDesde: declaracionVigente(declaraciones, fechaColombiaISO())?.vigenteDesde ?? null,
      porAprobar: declaracionPendiente(declaraciones) != null,
    };
  } catch (e) {
    registrarError("catalogoNominaDelCliente", e);
    return vacio;
  }
}
