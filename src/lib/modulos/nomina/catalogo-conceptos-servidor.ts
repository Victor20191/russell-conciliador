import "server-only";
// Cuántos conceptos tiene el catálogo CARGADO de nómina de un cliente (capa catálogo de
// /config/conceptos-nomina), por la dimensión con que se guardaron («Agrupar por»). Lo asignado a mano
// en el Consolidado no cuenta: no es un catálogo. Un concepto es (llave, centro de costo), igual que
// en la tabla del catálogo: sus varias cuentas cuentan una vez.

import prisma from "@/lib/prisma";
import { MODULO_CONCEPTOS_NOMINA } from "@/lib/import/conceptos-nomina";
import { esAgruparPor, type AgruparPorNomina } from "./agrupar-por";
import { CAPA_CATALOGO } from "./memoria-capas";

export async function conceptosDelCatalogoPorDimension(clienteId: number): Promise<Partial<Record<AgruparPorNomina, number>>> {
  const llaves = await prisma.consolidacionModuloCliente.groupBy({
    by: ["agruparPor", "clasificador", "agrupador"],
    where: { clienteId, moduloCodigo: MODULO_CONCEPTOS_NOMINA, capa: CAPA_CATALOGO },
  });
  const conteo: Partial<Record<AgruparPorNomina, number>> = {};
  for (const l of llaves) {
    if (esAgruparPor(l.agruparPor)) conteo[l.agruparPor] = (conteo[l.agruparPor] ?? 0) + 1;
  }
  return conteo;
}
