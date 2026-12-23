// La cédula es obligatoria para las personas del equipo (Socio, Gerente, Senior y Staff) con la
// cuenta activa. Las cuentas administrativas y las inactivas no la exigen.

import { ROLES_MAESTRO } from "@/lib/import/maestros";

export const MENSAJE_CEDULA_OBLIGATORIA = "La cédula es obligatoria para socios, gerentes, seniors y staff.";

export function rolExigeCedula(rol: string): boolean {
  return (ROLES_MAESTRO as readonly string[]).includes(rol);
}

/** Quita puntos, espacios y guiones; vacío → null. */
export function limpiarCedula(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const cedula = valor.replace(/[.\s-]/g, "").trim();
  return cedula === "" ? null : cedula;
}
