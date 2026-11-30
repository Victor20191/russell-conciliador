import "server-only";

// Marcas de las OBLIGACIONES CON MÁS DE 360 DÍAS (Cartera y CxP). Las obligaciones se calculan con
// las validaciones del auxiliar (`obligacionesConMasDe360Dias`); aquí se les pegan las marcas del
// período (dimensión `antiguedad`, el tercero en `clave`). Lo comparten la página del cargue y el
// cierre de la conciliación, para que el cierre evalúe lo mismo que se ve en Novedades.
import prisma from "@/lib/prisma";
import { fmtDateTime } from "@/lib/format";
import { anotarObligacionesAntiguasConMarcas, type MarcaCruce, type ObligacionesAntiguasMarcadas } from "../marcas-cruce";
import type { ObligacionesAntiguas } from "./validaciones-tercero";

/** Marcas de obligaciones de más de 360 días del período, con sus soportes. */
async function marcasAntiguedadDelPeriodo(p: { clienteId: number; moduloCodigo: string; periodo: string }): Promise<MarcaCruce[]> {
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

/**
 * Los terceros con obligaciones de más de 360 días del cargue, con sus marcas y lo pendiente. null
 * si el cargue no tiene validaciones del auxiliar (otros módulos).
 */
export async function obligacionesAntiguasMarcadas(
  periodo: { clienteId: number; moduloCodigo: string; periodo: string },
  obligaciones: ObligacionesAntiguas | null | undefined,
): Promise<ObligacionesAntiguasMarcadas | null> {
  if (!obligaciones) return null;
  const marcas = await marcasAntiguedadDelPeriodo(periodo);
  const { filas, resumen } = anotarObligacionesAntiguasConMarcas(obligaciones.terceros, marcas);
  const claves = new Set(obligaciones.terceros.map((t) => t.clave));
  return { ...obligaciones, terceros: filas, resumen, sinRenglon: marcas.filter((m) => !m.clave || !claves.has(m.clave)) };
}
