// Mensajes que recibe el modelo al leer un balance (puro, sin SDK ni BD).
//
// Los arma `extraer.ts` en producción y también `npm run balance:probar` cuando
// compara modelos: así la comparación pregunta EXACTAMENTE lo mismo que la app.
import { PREFIJO_LETRAS_PEGADAS } from "@/lib/balance/identidad-tercero";
import type { SubtotalesTercero } from "./esquema";
import type { ParamsExtraccion } from "./transformar";

/** Se adjunta al prompt de sistema vigente (algunos prompts personalizados de BD
 * todavía llaman «tercero» indistintamente al NIT o al nombre). */
export const CONTRATO_IDENTIDAD_TERCERO =
  "Contrato vigente de columnas de identidad: columnas.tercero es la columna del documento (Identificación, NIT, cédula o Código SN); columnas.nombreTercero es la columna del nombre o razón social (Tercero si contiene nombres, Nombre NIT, Nombre SN o Razón social). Si ambas existen, mapea ambas por separado; columnas.nombre sigue siendo el nombre de la cuenta. Usa 0 para un rol ausente. Si documento y nombre comparten celda, mapea esa celda en tercero y deja nombreTercero=0. Un nombre con documento vacío sigue siendo un tercero.";

/** Prompt de sistema del modo ESTRUCTURA: el vigente + el contrato de identidad. */
export function promptSistemaEstructura(promptVigente: string): string {
  return [promptVigente, CONTRATO_IDENTIDAD_TERCERO].join("\n\n");
}

export function bloqueParametros(params: ParamsExtraccion): string {
  return [
    "PARÁMETROS EXTERNOS (tienen prioridad):",
    `- NIT_ESPERADO: ${params.nit ?? "(vacío)"}`,
    `- PERIODO_ESPERADO: ${params.periodoInicial ?? "?"} a ${params.periodoFinal ?? "?"}`,
    `- ESTANDAR_CONTABLE: ${params.estandar}`,
  ].join("\n");
}

/** Contexto declarado por el usuario en el panel «Reconocer terceros» del
 * modal de carga (o memorizado como indicación libre del cliente), para
 * "Releer con IA usando este contexto". Todo opcional. */
export type ContextoUsuarioTerceros = {
  colDocumento?: number;
  colNombre?: number;
  colTipoDocumento?: number;
  colDv?: number;
  prefijoDocumento?: string | null;
  subtotales?: SubtotalesTercero;
  indicaciones?: string | null;
};

/** Bloque de instrucciones para el prompt; null si no hay nada que decir. */
export function bloqueIndicacionesTerceros(ctx: ContextoUsuarioTerceros | undefined): string | null {
  if (!ctx) return null;
  const partes: string[] = [];
  if (ctx.indicaciones) partes.push(ctx.indicaciones);
  if (ctx.prefijoDocumento === PREFIJO_LETRAS_PEGADAS) {
    partes.push("El documento del tercero puede traer letras pegadas al inicio del número (p. ej. \"C0709802\"): no son parte del número, la plataforma las separa sola.");
  } else if (ctx.prefijoDocumento) {
    partes.push(
      `El documento del tercero trae pegado el prefijo de letras "${ctx.prefijoDocumento}" (p. ej. "${ctx.prefijoDocumento}0709802"): no es parte del número, la plataforma lo separa sola.`,
    );
  }
  if (ctx.subtotales === "tercero_totalizado") {
    partes.push("Cada tercero aparece en UN solo renglón por cuenta, ya totalizado.");
  } else if (ctx.subtotales === "total_mas_detalle") {
    partes.push("Cada tercero trae un renglón de TOTAL y debajo renglones de detalle del mismo tercero (p. ej. por centro de costo) que suman ese total: la plataforma conserva solo el total.");
  }
  if (partes.length === 0) return null;
  return [
    "INDICACIONES DEL USUARIO SOBRE TERCEROS (verifícalas contra la vista previa; si contradicen el archivo, repórtalo en excepciones):",
    ...partes.map((p) => `- ${p}`),
  ].join("\n");
}

/** Mensaje de usuario del modo ESTRUCTURA (la vista previa la arma `construirVistaPrevia`). */
export function mensajeEstructura(p: {
  params: ParamsExtraccion;
  contexto?: ContextoUsuarioTerceros;
  hojaElegida?: string | null;
  vistaPrevia: string;
}): string {
  const bloqueTerceros = bloqueIndicacionesTerceros(p.contexto);
  const lineas = [
    bloqueParametros(p.params),
    ...(bloqueTerceros ? ["", bloqueTerceros] : []),
    "",
    "Modo ESTRUCTURA: describe el mapa del balance (no transcribas filas). Índices de columna 1-based (A=1).",
  ];
  if (p.hojaElegida) {
    lineas.push(`HOJA SELECCIONADA POR EL USUARIO (obligatoria): «${p.hojaElegida}». Devuelve el mapeo SOLO de esta hoja; ignora cualquier otra.`);
  }
  lineas.push("Vista previa del archivo:", p.vistaPrevia);
  return lineas.join("\n");
}
