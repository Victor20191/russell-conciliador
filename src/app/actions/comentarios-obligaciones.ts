"use server";

// Comentario OPCIONAL de los terceros con obligaciones vencidas (Cartera y CxP, Novedades): uno por
// tercero y período, y el mismo para varios de una vez. No hace falta para cerrar la conciliación.
// Guardarlo de nuevo lo reemplaza y congela cómo está hoy el tercero.
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { documentoConciliacion } from "@/lib/auditoria/documento-auditoria";
import { mensajeErrorBD } from "@/lib/errores";
import { fmt } from "@/lib/format";
import type { ActionState } from "@/lib/definitions";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { validarComentarioAlerta } from "@/lib/modulos/comentarios-alertas";
import { cargarValidacionesTercero } from "@/lib/modulos/comentarios-alertas-servidor";
import { leerClavesComentario, tipoComentarioObligacion } from "@/lib/modulos/cartera/comentarios-obligaciones";
import { textoMasDeDias } from "@/lib/modulos/cartera/dias-alerta-vencimiento";
import { autorizarComentarioAlertaModulo, exigirPeriodoAbierto, respuestaPeriodoEnFirme } from "@/lib/conciliacion/verificar-bloqueo";

const OPERACION = "comentar las obligaciones vencidas";
/** Filas por INSERT: con miles de terceros una sola instrucción pasaría el tope de parámetros. */
const LOTE = 1_000;
/** Terceros que se nombran en la auditoría; el resto se cuenta. */
const MAX_EN_AUDITORIA = 20;

/** Cargue y permiso (los de los comentarios de las alertas: staff, senior o gerente asignados). */
async function contexto(encabezadoId: number) {
  if (!Number.isSafeInteger(encabezadoId)) return { ok: false as const, message: "Cargue inválido." };
  const encabezado = await prisma.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { id: true, clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true },
  });
  if (!encabezado) return { ok: false as const, message: "El cargue ya no existe." };
  const authz = await autorizarComentarioAlertaModulo(encabezado.clienteId);
  if (!authz.ok) return { ok: false as const, message: authz.message };
  const descriptor = descriptorModulo(encabezado.moduloCodigo);
  if (!descriptor?.crucePorTercero.detalleTercero) return { ok: false as const, message: "Este módulo no tiene obligaciones por tercero." };
  return { ok: true as const, encabezado, descriptor, userId: authz.userId };
}

const contarTerceros = (n: number) => `${n.toLocaleString("es-CO")} ${n === 1 ? "tercero" : "terceros"}`;

export async function guardarComentarioObligaciones(input: { encabezadoId: number; claves: string[]; comentario: string }): Promise<ActionState> {
  const ctx = await contexto(input.encabezadoId);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const { encabezado, descriptor } = ctx;
  const claves = leerClavesComentario(input.claves);
  if (!claves) return { ok: false, message: "Selecciona los terceros que vas a comentar." };
  const validado = validarComentarioAlerta(input.comentario);
  if (!validado.ok) return { ok: false, message: validado.message };

  try {
    // Las obligaciones se recalculan del detalle en el servidor: lo que se congela es lo que hay hoy.
    const obligaciones = (await cargarValidacionesTercero(descriptor, encabezado.id, null))?.obligacionesAntiguas;
    const porClave = new Map((obligaciones?.terceros ?? []).map((t) => [t.clave, t]));
    const terceros = claves.flatMap((c) => porClave.get(c) ?? []);
    if (!obligaciones || terceros.length < claves.length) {
      const faltan = claves.length - terceros.length;
      return { ok: false, message: `${faltan === 1 ? "Un tercero ya no tiene" : `${faltan} terceros ya no tienen`} obligaciones vencidas en la alerta. Recarga la pantalla.` };
    }

    const user = await getCurrentUser();
    const periodo = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo };
    const tipos = terceros.map((t) => tipoComentarioObligacion(t.clave));
    const previos = await prisma.$transaction(async (tx) => {
      // Toma el candado del período, así que dos personas comentando a la vez no chocan.
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION, enTransaccion: true });
      const anteriores = await tx.comentarioAlertaModulo.findMany({
        where: { ...periodo, tipo: { in: tipos } },
        select: { tipo: true, comentario: true, creadoEn: true },
      });
      const porTipo = new Map(anteriores.map((a) => [a.tipo, a]));
      if (anteriores.length > 0) await tx.comentarioAlertaModulo.deleteMany({ where: { ...periodo, tipo: { in: tipos } } });
      const ahora = new Date();
      const filas = terceros.map((t, i) => ({
        ...periodo,
        tipo: tipos[i],
        comentario: validado.texto,
        referencias: t.cantidad,
        valor: t.saldo,
        comentadoPor: user?.name ?? null,
        comentadoPorId: ctx.userId,
        comentadoEn: ahora,
        creadoEn: porTipo.get(tipos[i])?.creadoEn ?? ahora,
      }));
      for (let i = 0; i < filas.length; i += LOTE) await tx.comentarioAlertaModulo.createMany({ data: filas.slice(i, i + LOTE) });
      return porTipo;
    }, { timeout: 20_000, maxWait: 5_000 });

    const saldo = terceros.reduce((s, t) => s + t.saldo, 0);
    const nombrados = terceros.slice(0, MAX_EN_AUDITORIA).map((t) => {
      const antes = previos.get(tipoComentarioObligacion(t.clave))?.comentario;
      return `${t.clave}${antes && antes !== validado.texto ? ` (antes: «${antes}»)` : ""}`;
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: previos.size === terceros.length ? "EDITÓ COMENTARIO DE ALERTA" : "COMENTÓ ALERTA",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · «Obligaciones con ${textoMasDeDias(obligaciones.dias)}» (${contarTerceros(terceros.length)}, ${fmt(saldo)}) · «${validado.texto}» · ${nombrados.join("; ")}`
        + (terceros.length > nombrados.length ? ` y ${terceros.length - nombrados.length} más` : ""),
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`/modulos/${encabezado.moduloCodigo.toLowerCase()}/${encabezado.id}`);
    return {
      ok: true,
      message: terceros.length > 1 ? `Comentario guardado en ${contarTerceros(terceros.length)}.` : previos.size > 0 ? "Comentario actualizado." : "Comentario guardado.",
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("guardarComentarioObligaciones", e) };
  }
}

/** Quita el comentario de un tercero. */
export async function quitarComentarioObligacion(input: { encabezadoId: number; clave: string }): Promise<ActionState> {
  const ctx = await contexto(input.encabezadoId);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const { encabezado } = ctx;
  const clave = leerClavesComentario([input.clave])?.[0];
  if (!clave) return { ok: false, message: "Tercero inválido." };

  try {
    const llave = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo, tipo: tipoComentarioObligacion(clave) };
    const anterior = await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION, enTransaccion: true });
      const fila = await tx.comentarioAlertaModulo.findUnique({
        where: { clienteId_moduloCodigo_periodo_tipo: llave },
        select: { id: true, comentario: true },
      });
      if (fila) await tx.comentarioAlertaModulo.delete({ where: { id: fila.id } });
      return fila;
    });
    if (!anterior) return { ok: false, message: "Ese comentario ya no existe. Recarga la pantalla." };

    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "QUITÓ COMENTARIO DE ALERTA",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · «Obligaciones vencidas» · tercero ${clave} · decía: «${anterior.comentario}»`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`/modulos/${encabezado.moduloCodigo.toLowerCase()}/${encabezado.id}`);
    return { ok: true, message: "Comentario retirado." };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("quitarComentarioObligacion", e) };
  }
}
