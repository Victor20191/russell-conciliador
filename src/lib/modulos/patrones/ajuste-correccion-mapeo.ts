// Lo que el servidor valida antes de guardar en el patrón el ajuste de «Corregir lectura» — puro,
// sin BD. Aparte de `ajuste-correccion.ts` porque los rótulos arrastran código que el navegador no carga.
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { validarSpecModulo } from "../perfil-modulo";
import { normalizarRotulo } from "./rotulos";

/**
 * Por qué el mapeo ajustado no se puede guardar en el patrón, o `null`: debe ser válido y su
 * encabezado traer rótulos, que son los que reconocen el archivo (como al crear una versión).
 */
export function motivoNoVersionable(descriptor: DescriptorModulo, spec: SpecModulo, encabezado: readonly string[]): string | null {
  const error = validarSpecModulo(descriptor, spec);
  if (error) return error;
  if (encabezado.filter((rotulo) => normalizarRotulo(rotulo) !== "").length < 2) {
    return "El encabezado no tiene rótulos suficientes para guardarlo en el patrón: son los que reconocen el archivo. Usa «Solo para esta lectura».";
  }
  return null;
}

/** La nota de la versión que nace de una corrección. */
export function notaVersionDeCorreccion(entrada: { archivo: string; cliente: string; periodo: string | null; versionBase: number }): string {
  return `Desde «Corregir lectura» de ${entrada.archivo} (${entrada.cliente}${entrada.periodo ? `, ${entrada.periodo}` : ""}): columnas de la v${entrada.versionBase} ajustadas.`;
}
