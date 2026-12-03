import "server-only";

// Cuánto aportó cada archivo de los cargues armados con varios, para el listado. El detalle se suma en
// la base (puede tener decenas de miles de filas); qué filas son de cada archivo lo dice `reparto-archivos`.
import prisma from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { parsearAnexosConLote } from "./archivos-carga";
import { totalesComprobados, tramosDelCargue, type MedidaTramo, type TotalArchivo } from "./reparto-archivos";

export type CargueConArchivos = { id: number; filas: number; total: number; loteId: string | null; observaciones: string | null };

/**
 * Por cargue, el total de cada archivo (el principal primero y los agregados en su orden). Solo los
 * cargues con archivos agregados; uno que no cuadre con lo que guardó el cargue no sale.
 */
export async function totalesPorArchivo(cargues: readonly CargueConArchivos[]): Promise<Map<number, TotalArchivo[]>> {
  const conAnexos = cargues.flatMap((c) => {
    const anexos = parsearAnexosConLote(c.observaciones);
    const tramos = anexos.length > 0 ? tramosDelCargue(c.filas, c.loteId, anexos) : null;
    return tramos ? [{ cargue: c, tramos }] : [];
  });
  const salida = new Map<number, TotalArchivo[]>();
  if (conAnexos.length === 0) return salida;

  const ids = conAnexos.map((x) => x.cargue.id);
  const partes = conAnexos.flatMap((x) => x.tramos.map((t, i) =>
    Prisma.sql`(${x.cargue.id}::int, ${i}::int, ${t.desde}::int, ${t.hasta}::int)`));
  const medidas = await prisma.$queryRaw<{ encabezado_id: number; parte: number; filas: number; total: string; primera: number; ultima: number }[]>`
    SELECT d.encabezado_id, p.parte, COUNT(*)::int AS filas, SUM(d.valor)::text AS total,
           MIN(d.fila_num)::int AS primera, MAX(d.fila_num)::int AS ultima
    FROM (
      SELECT encabezado_id, fila_num, valor,
             ROW_NUMBER() OVER (PARTITION BY encabezado_id ORDER BY fila_num, id) AS posicion
      FROM modulo_dato_detalle
      WHERE imputable AND encabezado_id IN (${Prisma.join(ids)})
    ) d
    JOIN (VALUES ${Prisma.join(partes)}) AS p(encabezado_id, parte, desde, hasta)
      ON p.encabezado_id = d.encabezado_id AND d.posicion BETWEEN p.desde AND p.hasta
    GROUP BY d.encabezado_id, p.parte`;
  const porClave = new Map<string, MedidaTramo>(medidas.map((m) => [
    `${m.encabezado_id}|${m.parte}`,
    { filas: m.filas, total: Number(m.total), primeraFila: m.primera, ultimaFila: m.ultima },
  ]));
  for (const { cargue, tramos } of conAnexos) {
    const totales = totalesComprobados(tramos, tramos.map((_, i) => porClave.get(`${cargue.id}|${i}`)), cargue.total);
    if (totales) salida.set(cargue.id, totales);
  }
  return salida;
}
