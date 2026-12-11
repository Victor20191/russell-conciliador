import "server-only";
import { redirect } from "next/navigation";
import { authorizePermiso, type AuthzOpts, type AuthzResult } from "@/lib/rbac";
import { moduloDisponibleParaRol } from "@/lib/rbac/publicacion";

/**
 * Acceso a AutoReteICA (D4): usa los permisos `impuestos:*`, pero se publica aparte, con el módulo
 * «Impuestos municipales». `authorizePermiso` revisa la publicación del módulo del permiso
 * (`impuestos`); aquí se revisa además la de `impuestos_municipales`, para que publicar Impuestos
 * DIAN no abra el ICA municipal ni al revés. Las pantallas, las acciones y las plantillas pasan por aquí.
 */
export const MODULO_IMPUESTOS_MUNICIPALES = "impuestos_municipales";

const NO_PUBLICADO = "Este módulo no está habilitado para tu rol.";

/** Para Server Actions y route handlers: no lanza, devuelve el resultado. */
export async function autorizarAutoreteica(permiso: string, opts: AuthzOpts = {}): Promise<AuthzResult> {
  const authz = await authorizePermiso(permiso, opts);
  if (!authz.ok) return authz;
  if (!(await moduloDisponibleParaRol(authz.role, MODULO_IMPUESTOS_MUNICIPALES))) return { ok: false, message: NO_PUBLICADO };
  return authz;
}

/** Para páginas: redirige al inicio si no cumple. */
export async function requerirAutoreteica(permiso: string, opts: AuthzOpts = {}): Promise<{ userId: number; role: string }> {
  const authz = await autorizarAutoreteica(permiso, opts);
  if (!authz.ok) redirect("/dashboard");
  return authz;
}
