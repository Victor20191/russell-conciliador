import "server-only";

// Los archivos de un cargue con lo que dicen sus filas, para declarar qué trae cada uno (`que-trae.ts`).
import type { TransactionClient } from "@/lib/concurrency";
import { contenidoDelCargue } from "./activos/contenido-archivo";
import { parsearAnexosConLote } from "./archivos-carga";
import { nivelDeFilas, tipoFormatoDeFilas } from "./cartera/controles-formato";
import type { DescriptorModulo } from "./descriptores";
import type { ArchivoMedido } from "./que-trae";
import { medirTramos, totalesComprobados, tramosDelCargue } from "./reparto-archivos";

export type CargueAMedir = { id: number; filas: number; total: number; loteId: string | null; archivoNombre: string | null; observaciones: string | null };

/**
 * El principal primero y los agregados en su orden. `null` si no se puede establecer con certeza qué
 * filas son de cada uno.
 */
export async function archivosMedidos(db: Pick<TransactionClient, "moduloDatoDetalle">, descriptor: DescriptorModulo, cargue: CargueAMedir): Promise<ArchivoMedido[] | null> {
  const anexos = parsearAnexosConLote(cargue.observaciones);
  const tramos = tramosDelCargue(cargue.filas, cargue.loteId, anexos);
  if (!tramos) return null;
  // En Ingresos basta cuánto aportó cada archivo: sus cargues llegan a decenas de miles de filas.
  const conDatos = descriptor.confirmarContenidoEnCarga !== true;
  const detalle = await db.moduloDatoDetalle.findMany({
    where: { encabezadoId: cargue.id, imputable: true },
    select: { filaNum: true, valor: true, nivel: true, nitCanonico: true, ...(conDatos ? { datos: true } : {}) },
    orderBy: [{ filaNum: "asc" }, { id: "asc" }],
  });
  const filas = detalle.map((d) => ({
    filaNum: d.filaNum,
    valor: Number(d.valor),
    nivel: d.nivel,
    nitCanonico: d.nitCanonico,
    imputable: true,
    datos: ((d as { datos?: unknown }).datos ?? {}) as Record<string, unknown>,
  }));
  if (filas.length !== cargue.filas) return null;
  const totales = totalesComprobados(tramos, medirTramos(tramos, filas), cargue.total);
  if (!totales) return null;
  return tramos.map((t, i) => {
    const suyas = filas.slice(t.desde - 1, t.hasta);
    return {
      loteId: t.loteId,
      archivo: t.esAnexo ? anexos[i - 1].archivo : cargue.archivoNombre ?? "archivo principal",
      esAnexo: t.esAnexo,
      filas: totales[i].filas,
      total: totales[i].total,
      hechos: {
        total: totales[i].total,
        lados: descriptor.confirmarContenidoActivosEnCarga ? contenidoDelCargue(suyas) : null,
        tipoFilas: descriptor.crucePorTercero.detalleTercero ? tipoFormatoDeFilas(suyas, nivelDeFilas(suyas)) : null,
      },
    };
  });
}
