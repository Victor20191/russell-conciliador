import "server-only";
// El catálogo CARGADO de nómina de un cliente (capa catálogo de /config/conceptos-nomina), sus
// declaraciones «el cliente NO tiene catálogo» y el estado que resulta frente a un archivo. Lo
// asignado a mano en el Consolidado no cuenta: no es un catálogo.

import prisma from "@/lib/prisma";
import { registrarError } from "@/lib/errores";
import { fechaCalendarioISO, fechaColombiaISO } from "@/lib/fecha-hora";
import { MODULO_CONCEPTOS_NOMINA } from "@/lib/import/conceptos-nomina";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import type { AgruparPorNomina } from "./agrupar-por";
import { CAPA_CATALOGO } from "./memoria-capas";
import {
  coberturaCatalogo, estadoCatalogoNomina, ESTADOS_DECLARACION,
  type DeclaracionPorAprobar, type DeclaracionSinCatalogo, type EstadoCatalogoNomina, type EstadoDeclaracion,
} from "./estado-catalogo";

/** Conceptos distintos del catálogo del cliente, con la llave con que se guardaron. */
export async function conceptosDelCatalogo(clienteId: number): Promise<{ agruparPor: string; clasificador: string }[]> {
  const llaves = await prisma.consolidacionModuloCliente.groupBy({
    by: ["agruparPor", "clasificador"],
    where: { clienteId, moduloCodigo: MODULO_CONCEPTOS_NOMINA, capa: CAPA_CATALOGO },
  });
  return llaves;
}

/** La tabla todavía no existe (código desplegado antes que la migración). */
const esTablaInexistente = (e: unknown): boolean => (e as { code?: string } | null)?.code === "P2021";

type FilaDeclaracion = NonNullable<Awaited<ReturnType<typeof prisma.declaracionSinCatalogoNomina.findFirst>>>;

function paraPantalla(f: FilaDeclaracion): DeclaracionSinCatalogo {
  return {
    id: f.id,
    justificacion: f.justificacion,
    estado: (ESTADOS_DECLARACION as readonly string[]).includes(f.estado) ? (f.estado as EstadoDeclaracion) : "retirada",
    declaradoPor: f.declaradoPor,
    declaradoPorId: f.declaradoPorId,
    declaradoEn: f.declaradoEn.toISOString(),
    resueltoPor: f.resueltoPor,
    resueltoEn: f.resueltoEn?.toISOString() ?? null,
    notaResolucion: f.notaResolucion,
    vigenteDesde: f.vigenteDesde ? fechaCalendarioISO(f.vigenteDesde) : null,
    vigenteHasta: f.vigenteHasta ? fechaCalendarioISO(f.vigenteHasta) : null,
  };
}

/** Las declaraciones por aprobar de una cartera (null = todos los clientes), de la más antigua a la más reciente. */
export async function declaracionesPorAprobar(clienteIds: number[] | null): Promise<DeclaracionPorAprobar[]> {
  if (clienteIds?.length === 0) return [];
  try {
    const filas = await prisma.declaracionSinCatalogoNomina.findMany({
      where: { estado: "pendiente", ...(clienteIds ? { clienteId: { in: clienteIds } } : {}) },
      orderBy: { id: "asc" },
    });
    if (filas.length === 0) return [];
    const ids = filas.map((f) => f.clienteId);
    const [clientes, cargues] = await Promise.all([
      prisma.client.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
      prisma.moduloDatoEncabezado.findMany({
        where: { clienteId: { in: ids }, moduloCodigo: MODULO_CONCEPTOS_NOMINA, esOficial: true },
        orderBy: [{ periodo: "desc" }, { id: "desc" }],
        distinct: ["clienteId"],
        select: { id: true, clienteId: true },
      }),
    ]);
    const nombre = new Map(clientes.map((c) => [c.id, c.name]));
    const cargue = new Map(cargues.map((c) => [c.clienteId, c.id]));
    // Un cliente borrado no deja nada que aprobar (FK suave).
    return filas.filter((f) => nombre.has(f.clienteId)).map((f) => ({
      clienteId: f.clienteId,
      cliente: nombre.get(f.clienteId)!,
      cargueId: cargue.get(f.clienteId) ?? null,
      declaracion: paraPantalla(f),
    }));
  } catch (e) {
    // La lista no puede tumbar Inicio, que es la página de llegada de todos.
    registrarError("declaracionesPorAprobar", e);
    return [];
  }
}

/** Historial de declaraciones del cliente, de la más reciente a la más antigua. */
export async function declaracionesSinCatalogo(clienteId: number): Promise<DeclaracionSinCatalogo[]> {
  try {
    const filas = await prisma.declaracionSinCatalogoNomina.findMany({ where: { clienteId }, orderBy: { id: "desc" } });
    return filas.map(paraPantalla);
  } catch (e) {
    // Sin la tabla no hay ninguna declaración: las pantallas de Nómina siguen abriendo.
    if (!esTablaInexistente(e)) throw e;
    registrarError("declaracionesSinCatalogo", e);
    return [];
  }
}

/** Estado del catálogo frente a los conceptos de un archivo (cargue o borrador). */
export async function estadoCatalogoDelArchivo(p: {
  clienteId: number;
  agruparPor: AgruparPorNomina;
  conceptos: readonly string[];
  /** Con la conciliación en firme, cuándo se cerró: la declaración se mide a esa fecha. */
  cerradoEn?: Date | null;
}): Promise<EstadoCatalogoNomina> {
  const [catalogo, declaraciones, umbrales] = await Promise.all([
    conceptosDelCatalogo(p.clienteId),
    declaracionesSinCatalogo(p.clienteId),
    getUmbralesAlertas(),
  ]);
  return estadoCatalogoNomina({
    clienteId: p.clienteId,
    agruparPor: p.agruparPor,
    cobertura: coberturaCatalogo(p.agruparPor, p.conceptos, catalogo.filter((c) => c.agruparPor === p.agruparPor).map((c) => c.clasificador)),
    totalCatalogo: catalogo.length,
    minimo: umbrales.nomina_cobertura_catalogo,
    declaraciones,
    fechaISO: fechaColombiaISO(p.cerradoEn ?? new Date()),
  });
}
