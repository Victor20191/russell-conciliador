"use server";

// AutoReteICA · Fase 3: «Homologación de campos ICA» (/config/homologacion-ica).
//  - El inventario global de rótulos por municipio y el campo al que van. Se llena solo al confirmar
//    declaraciones; aquí se corrige el campo de una, se agrega una a mano, se elimina una o se borra
//    toda la de un municipio.
//  - Editarla no cambia las declaraciones ya confirmadas: sus valores quedaron guardados. Aplica a
//    las que se lean o se abran por confirmar desde ese momento.
//
// Todo pide `impuestos:configurar` (Gerente, Socio y administradores) y que el módulo «Impuestos
// municipales» esté publicado para el rol (`autorizarAutoreteica`). El inventario no es de un cliente.

import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { mensajeErrorBD } from "@/lib/errores";
import { BorrarHomologacionMunicipioIcaSchema, HomologacionIcaSchema, RegistroIcaIdSchema, type ActionState } from "@/lib/definitions";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { esClasificacionIca, nombreClasificacionIca } from "@/lib/impuestos/autoreteica/campos";
import { llaveRotuloIca, normalizarRotuloIca } from "@/lib/impuestos/autoreteica/rotulos";
import { nombreCompletoMunicipio } from "@/lib/impuestos/autoreteica/municipios";

const PERMISO = "impuestos:configurar";
const RUTA = "/config/homologacion-ica";

const primerError = (issues: { message: string }[]) => issues[0]?.message ?? "Datos inválidos.";
const esCodigoPrisma = (e: unknown, code: string) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === code;
const nombreCampo = (campo: string) => (esClasificacionIca(campo) ? nombreClasificacionIca(campo) : campo);

/**
 * Agrega una homologación a mano (municipio, rótulo como viene en el formulario, columna si la hay,
 * aparición y campo) o cambia el campo de una existente. La llave se arma igual que al leer (D6).
 */
export async function guardarHomologacionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = HomologacionIcaSchema.safeParse({
    id: formData.get("id") ?? "",
    municipioId: formData.get("municipioId") ?? "",
    rotulo: formData.get("rotulo") ?? "",
    columna: formData.get("columna") ?? "",
    aparicion: formData.get("aparicion") ?? "1",
    campo: formData.get("campo"),
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const { id, municipioId, rotulo, columna, aparicion, campo } = parsed.data;

  try {
    const user = await getCurrentUser();
    if (id) {
      const actual = await prisma.homologacionCampoIca.findUnique({ where: { id }, select: { id: true, rotulo: true, columna: true, campo: true, municipio: { select: { nombre: true, departamento: true } } } });
      if (!actual) return { ok: false, message: "La homologación ya no existe. Recarga la página." };
      if (actual.campo === campo) return { ok: true, message: "Sin cambios." };
      await prisma.homologacionCampoIca.update({ where: { id }, data: { campo, origen: "manual", actualizadoPor: user?.name ?? null } });
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "EDITÓ HOMOLOGACIÓN ICA",
        entity: `Homologación ICA · ${nombreCompletoMunicipio(actual.municipio)}`,
        detail: `«${actual.rotulo}»${actual.columna ? ` (${actual.columna})` : ""}: ${nombreCampo(actual.campo)} → ${nombreClasificacionIca(campo)}`,
      });
      revalidatePath(RUTA);
      return { ok: true, message: "Homologación actualizada. Las declaraciones ya confirmadas no cambian." };
    }

    if (!municipioId) return { ok: false, message: "Elige el municipio." };
    if (normalizarRotuloIca(rotulo) === "") return { ok: false, message: "Escribe el rótulo como viene en el formulario (sin el número del renglón)." };
    const municipio = await prisma.municipioIca.findUnique({ where: { id: municipioId }, select: { id: true, nombre: true, departamento: true } });
    if (!municipio) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    const llave = llaveRotuloIca({ rotulo, columna: columna || null }, aparicion);
    try {
      await prisma.homologacionCampoIca.create({
        data: { municipioId, llave, rotulo, columna: columna || null, campo, origen: "manual", usos: 0, actualizadoPor: user?.name ?? null },
      });
    } catch (e) {
      if (esCodigoPrisma(e, "P2002")) return { ok: false, message: `Ese rótulo ya está homologado en ${municipio.nombre}: edítalo en la lista.` };
      throw e;
    }
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CREÓ HOMOLOGACIÓN ICA",
      entity: `Homologación ICA · ${nombreCompletoMunicipio(municipio)}`,
      detail: `«${rotulo}»${columna ? ` (${columna})` : ""}${aparicion > 1 ? `, aparición ${aparicion}` : ""} → ${nombreClasificacionIca(campo)}`,
    });
    revalidatePath(RUTA);
    return { ok: true, message: "Homologación agregada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarHomologacionIca", e) };
  }
}

/** Elimina una homologación: el rótulo vuelve a proponerse como lo diga la IA u otro municipio. */
export async function eliminarHomologacionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = RegistroIcaIdSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const actual = await prisma.homologacionCampoIca.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, rotulo: true, columna: true, campo: true, usos: true, municipio: { select: { nombre: true, departamento: true } } },
    });
    if (!actual) return { ok: true, message: "La homologación ya no existía." };
    await prisma.homologacionCampoIca.delete({ where: { id: actual.id } });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ELIMINÓ HOMOLOGACIÓN ICA",
      entity: `Homologación ICA · ${nombreCompletoMunicipio(actual.municipio)}`,
      detail: `«${actual.rotulo}»${actual.columna ? ` (${actual.columna})` : ""} → ${nombreCampo(actual.campo)} · usada ${actual.usos} vez/veces`,
    });
    revalidatePath(RUTA);
    return { ok: true, message: "Homologación eliminada. Las declaraciones ya confirmadas no cambian." };
  } catch (e) {
    if (esCodigoPrisma(e, "P2025")) return { ok: true, message: "La homologación ya no existía." };
    return { ok: false, message: mensajeErrorBD("eliminarHomologacionIca", e) };
  }
}

/**
 * Borra toda la homologación de un municipio (sus renglones, en las dos pestañas de la pantalla). Las
 * declaraciones ya confirmadas no cambian; desde ahí sus rótulos se proponen como lo digan otros
 * municipios o la IA, y se vuelven a aprender al confirmar. Si el municipio tiene otra cantidad de
 * renglones que la que se vio en pantalla (se aprendió o se borró alguno entretanto), no borra nada.
 * La bitácora guarda cada renglón con su campo.
 */
export async function borrarHomologacionMunicipioIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const authz = await autorizarAutoreteica(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = BorrarHomologacionMunicipioIcaSchema.safeParse({ municipioId: formData.get("municipioId"), cantidad: formData.get("cantidad") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  try {
    const municipio = await prisma.municipioIca.findUnique({ where: { id: parsed.data.municipioId }, select: { nombre: true, departamento: true } });
    if (!municipio) return { ok: false, message: "El municipio ya no existe. Recarga la página." };
    const nombre = nombreCompletoMunicipio(municipio);
    const renglones = await prisma.homologacionCampoIca.findMany({
      where: { municipioId: parsed.data.municipioId },
      orderBy: [{ id: "asc" }],
      select: { id: true, rotulo: true, columna: true, campo: true, usos: true },
    });
    if (renglones.length === 0) return { ok: true, message: `${nombre} ya no tenía homologación.` };
    if (renglones.length !== parsed.data.cantidad) {
      return { ok: false, message: `La homologación de ${nombre} cambió mientras tanto: ahora tiene ${renglones.length} renglones. Recarga la página.` };
    }
    const { count } = await prisma.homologacionCampoIca.deleteMany({ where: { id: { in: renglones.map((r) => r.id) } } });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "BORRÓ LA HOMOLOGACIÓN ICA DEL MUNICIPIO",
      entity: `Homologación ICA · ${nombre}`,
      detail: `${count} ${count === 1 ? "renglón" : "renglones"}: ${renglones
        .map((r) => `«${r.rotulo}»${r.columna ? ` (${r.columna})` : ""} → ${nombreCampo(r.campo)} (${r.usos})`)
        .join("; ")}`,
    });
    revalidatePath(RUTA);
    return {
      ok: true,
      message: `Se borró la homologación de ${nombre}: ${count === 1 ? "1 renglón" : `${count} renglones`}. Las declaraciones ya confirmadas no cambian.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("borrarHomologacionMunicipioIca", e) };
  }
}
