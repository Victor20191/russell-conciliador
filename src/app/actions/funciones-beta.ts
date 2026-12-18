"use server";

import { revalidatePath, updateTag } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { authorizePermiso } from "@/lib/rbac";
import { mensajeErrorBD } from "@/lib/errores";
import { CambiarFuncionBetaSchema, type ActionState } from "@/lib/definitions";
import { getFuncionBetaDef, type FuncionBetaDef } from "@/lib/beta/catalogo";
import { FUNCIONES_BETA_CACHE_TAG } from "@/lib/beta/funciones";

// El del catálogo (el tipo obliga a que coincidan).
const PERMISO: FuncionBetaDef["permiso"] = "perfiles_carga:administrar";

/**
 * Enciende o apaga una función en beta. Upsert por `clave`. Apagarla solo la
 * oculta y la bloquea en sus acciones: no borra ningún dato.
 */
export async function cambiarFuncionBeta(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = CambiarFuncionBetaSchema.safeParse({
    clave: formData.get("clave"),
    activa: formData.get("activa"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { clave, activa } = parsed.data;
  const def = getFuncionBetaDef(clave);

  const authz = await authorizePermiso(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };

  try {
    const user = await getCurrentUser();
    await prisma.funcionBeta.upsert({
      where: { clave },
      create: { clave, activa, actualizadoPor: user?.name ?? null },
      update: { activa, actualizadoPor: user?.name ?? null },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: activa ? "ENCENDIÓ FUNCIÓN BETA" : "APAGÓ FUNCIÓN BETA",
      entity: `Parámetros · Funciones en beta · ${def.nombre}`,
      detail: `${activa ? "Encendió" : "Apagó"} «${def.nombre}»`,
    });
    updateTag(FUNCIONES_BETA_CACHE_TAG);
    revalidatePath("/config/parametros");
    revalidatePath("/balance", "layout");
    return { ok: true, message: activa ? "Función encendida." : "Función apagada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarFuncionBeta", e) };
  }
}
