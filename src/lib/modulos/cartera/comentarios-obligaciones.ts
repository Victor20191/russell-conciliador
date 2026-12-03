// COMENTARIOS DE LAS OBLIGACIONES VENCIDAS (Cartera y CxP) — puro, sin BD.
//
// La alerta de obligaciones vencidas hace más días que los de la ficha del cliente informa y no impide
// cerrar; cada tercero admite un comentario OPCIONAL («se está validando con el cliente»). Vive por
// (cliente, módulo, período, tercero) —sobrevive a las versiones nuevas— en la misma tabla de los
// comentarios de alertas (`comentario_alerta_modulo`), con el tercero en el tipo
// («obligacion_vencida:900123456»), y congela cuántas obligaciones y qué saldo tenía al escribirlo.
import type { MarcaCruce } from "../marcas-cruce";
import type { ObligacionesAntiguas, TerceroObligacionesAntiguas } from "./validaciones-tercero";

export const PREFIJO_COMENTARIO_OBLIGACION = "obligacion_vencida:";

/** Terceros que se comentan de una vez, como máximo. */
export const MAX_TERCEROS_COMENTARIO = 10_000;

/** El tipo con que se guarda el comentario de un tercero. */
export function tipoComentarioObligacion(clave: string): string {
  return `${PREFIJO_COMENTARIO_OBLIGACION}${clave}`;
}

/** El tercero de un comentario guardado; null si es de otra alerta. */
export function claveDeComentarioObligacion(tipo: string): string | null {
  return tipo.startsWith(PREFIJO_COMENTARIO_OBLIGACION) ? tipo.slice(PREFIJO_COMENTARIO_OBLIGACION.length) || null : null;
}

/** El comentario de un tercero, con lo que tenía cuando se escribió. */
export type ComentarioObligacion = {
  clave: string;
  comentario: string;
  cantidad: number;
  saldo: number;
  comentadoPor: string | null;
  /** Fecha ya formateada para la UI. */
  comentadoEn: string;
};

/** Un tercero con obligaciones vencidas, su comentario y las marcas que se le pusieron cuando se exigían. */
export type TerceroObligacionesComentado = TerceroObligacionesAntiguas & {
  comentario: ComentarioObligacion | null;
  /** Sus obligaciones o su saldo cambiaron desde que se comentó (informa). */
  cambio: boolean;
  marcas: MarcaCruce[];
};

/** Lo que ve Novedades. */
export type ObligacionesAntiguasComentadas = Omit<ObligacionesAntiguas, "terceros"> & {
  terceros: TerceroObligacionesComentado[];
  /** Terceros con comentario (o con una marca de cuando se exigían). */
  atendidos: number;
  /** Marcas de terceros que ya no están en la alerta: solo se pueden retirar. */
  marcasSinTercero: MarcaCruce[];
};

/** ¿El tercero ya tiene algo escrito? */
export const estaAtendido = (t: Pick<TerceroObligacionesComentado, "comentario" | "marcas">): boolean => t.comentario != null || t.marcas.length > 0;

/** ¿Hay saldo que no se pudo medir? (por el rango de edad o porque el archivo no trae con qué). */
export const haySaldoSinMedir = (o: Pick<ObligacionesAntiguas, "sinMedir" | "sinDatos">): boolean => o.sinMedir.cantidad > 0 || o.sinDatos.cantidad > 0;

/** Pega a cada tercero su comentario y sus marcas. Los comentarios de terceros que ya no están no se muestran. */
export function anotarObligacionesConComentarios(
  obligaciones: ObligacionesAntiguas,
  comentarios: readonly ComentarioObligacion[],
  marcas: readonly MarcaCruce[] = [],
): ObligacionesAntiguasComentadas {
  const porClave = new Map(comentarios.map((c) => [c.clave, c]));
  const marcasDe = new Map<string, MarcaCruce[]>();
  for (const m of marcas) if (m.clave) marcasDe.set(m.clave, [...(marcasDe.get(m.clave) ?? []), m]);
  const terceros = obligaciones.terceros.map((t): TerceroObligacionesComentado => {
    const comentario = porClave.get(t.clave) ?? null;
    return {
      ...t,
      comentario,
      cambio: comentario != null && (comentario.cantidad !== t.cantidad || Math.abs(comentario.saldo - t.saldo) > 0.005),
      marcas: marcasDe.get(t.clave) ?? [],
    };
  });
  const claves = new Set(terceros.map((t) => t.clave));
  return {
    ...obligaciones,
    terceros,
    atendidos: terceros.filter(estaAtendido).length,
    marcasSinTercero: marcas.filter((m) => !m.clave || !claves.has(m.clave)),
  };
}

/** Valida las claves que manda la pantalla: sin repetir, al menos una. */
export function leerClavesComentario(valor: unknown): string[] | null {
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > MAX_TERCEROS_COMENTARIO) return null;
  if (!valor.every((c): c is string => typeof c === "string" && c.trim() !== "" && c.length <= 300)) return null;
  return [...new Set(valor)];
}
