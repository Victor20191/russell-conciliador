import "server-only";

// Comentarios y marcas de las OBLIGACIONES VENCIDAS (Cartera y CxP). Las obligaciones se calculan con
// las validaciones del auxiliar (`obligacionesConMasDe`, con los días de la ficha del cliente); aquí se
// les pegan los comentarios del período y las marcas (dimensión `antiguedad`) que se pusieron cuando
// la alerta las exigía: se conservan y se pueden retirar, pero ya no se ponen ni impiden cerrar.
import prisma from "@/lib/prisma";
import { fmtDateTime } from "@/lib/format";
import { fechaCorteDelCargue } from "../comentarios-alertas-servidor";
import type { MarcaCruce } from "../marcas-cruce";
import {
  anotarObligacionesConComentarios,
  claveDeComentarioObligacion,
  PREFIJO_COMENTARIO_OBLIGACION,
  type ComentarioObligacion,
  type ObligacionesAntiguasComentadas,
} from "./comentarios-obligaciones";
import { obligacionesConMasDe, type ObligacionesAntiguas } from "./validaciones-tercero";

type Periodo = { clienteId: number; moduloCodigo: string; periodo: string };

/** Marcas de antigüedad del período, con sus soportes. */
async function marcasAntiguedadDelPeriodo(p: Periodo): Promise<MarcaCruce[]> {
  const filas = await prisma.marcaCruceModulo.findMany({
    where: { clienteId: p.clienteId, moduloCodigo: p.moduloCodigo, periodo: p.periodo, dimension: "antiguedad" },
    orderBy: { numero: "asc" },
    select: {
      clave: true, numero: true, nota: true, referenciaAnexo: true, diferencia: true, monto: true, comentarioId: true, marcadoPor: true, marcadoEn: true,
      adjuntos: { orderBy: { id: "asc" }, select: { id: true, nombreArchivo: true, tipoContenido: true, tamanoBytes: true } },
    },
  });
  return filas.map((m) => ({
    dimension: "antiguedad",
    cuenta4: "",
    clave: m.clave,
    numero: m.numero,
    nota: m.nota,
    referenciaAnexo: m.referenciaAnexo,
    diferencia: Number(m.diferencia),
    ...(m.monto != null ? { monto: Number(m.monto) } : {}),
    comentarioId: m.comentarioId,
    marcadoPor: m.marcadoPor,
    marcadoEn: fmtDateTime(m.marcadoEn),
    adjuntos: m.adjuntos,
    noModulares: [],
  }));
}

/** Los comentarios por tercero del período. */
async function comentariosObligacionesDelPeriodo(p: Periodo): Promise<ComentarioObligacion[]> {
  const filas = await prisma.comentarioAlertaModulo.findMany({
    where: { clienteId: p.clienteId, moduloCodigo: p.moduloCodigo, periodo: p.periodo, tipo: { startsWith: PREFIJO_COMENTARIO_OBLIGACION } },
    select: { tipo: true, comentario: true, referencias: true, valor: true, comentadoPor: true, comentadoEn: true },
  });
  return filas.flatMap((f) => {
    const clave = claveDeComentarioObligacion(f.tipo);
    return clave
      ? [{ clave, comentario: f.comentario, cantidad: f.referencias, saldo: Number(f.valor), comentadoPor: f.comentadoPor, comentadoEn: fmtDateTime(f.comentadoEn) }]
      : [];
  });
}

/**
 * Los terceros con obligaciones vencidas del cargue, con sus comentarios. null si el cargue no tiene
 * validaciones del auxiliar (otros módulos).
 */
export async function obligacionesAntiguasComentadas(
  periodo: Periodo,
  obligaciones: ObligacionesAntiguas | null | undefined,
): Promise<ObligacionesAntiguasComentadas | null> {
  if (!obligaciones) return null;
  const [comentarios, marcas] = await Promise.all([comentariosObligacionesDelPeriodo(periodo), marcasAntiguedadDelPeriodo(periodo)]);
  return anotarObligacionesConComentarios(obligaciones, comentarios, marcas);
}

/**
 * Para el Excel: las mismas obligaciones de la tarjeta, con sus comentarios, pero con TODAS las de
 * cada tercero (la pantalla lista hasta 50). `dias`: los de la ficha del cliente o los del cierre.
 */
export async function obligacionesVencidasCompletas(
  encabezado: Periodo & { id: number; fechaCorte: Date | string | null },
  dias: number,
): Promise<ObligacionesAntiguasComentadas> {
  const filas = await prisma.moduloDatoDetalle.findMany({
    where: { encabezadoId: encabezado.id, imputable: true },
    select: { filaNum: true, valor: true, nitCanonico: true, datos: true },
    orderBy: { filaNum: "asc" },
  });
  const obligaciones = obligacionesConMasDe(
    filas.map((f) => ({ ...f, valor: Number(f.valor), datos: (f.datos ?? {}) as Record<string, unknown> })),
    fechaCorteDelCargue(encabezado),
    dias,
    Infinity,
  );
  const [comentarios, marcas] = await Promise.all([comentariosObligacionesDelPeriodo(encabezado), marcasAntiguedadDelPeriodo(encabezado)]);
  return anotarObligacionesConComentarios(obligaciones, comentarios, marcas);
}
