import "server-only";
import prisma from "@/lib/prisma";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import type { AlcanceLectura } from "@/lib/rbac/contexto";
import { esPeriodicidadIca, type MunicipioCatalogo, type PeriodicidadIca } from "./municipios";
import { etiquetaPeriodoCalendarioIca, llavePeriodoCalendarioIca, type PeriodoCalendarioIca } from "./vencimientos";
import type { FilaCalendarioIcaPantalla, FilaCatalogoMunicipioIca, FilaMunicipioClienteIca } from "./pantalla";

// Lecturas de AutoReteICA para /config/municipios-ica, sus acciones y sus plantillas. La
// autorización la hace quien llama (`acceso-servidor.ts`).

/** Todo el catálogo, con cuántos clientes lo usan y cuántos períodos de calendario tiene cada municipio. */
export async function cargarCatalogoMunicipiosIca(): Promise<FilaCatalogoMunicipioIca[]> {
  const [filas, periodos] = await Promise.all([
    prisma.municipioIca.findMany({
      orderBy: [{ nombre: "asc" }, { departamento: "asc" }],
      select: {
        id: true,
        nombre: true,
        departamento: true,
        codigoDane: true,
        clase: true,
        llave: true,
        activo: true,
        creadoPor: true,
        _count: { select: { clientes: true } },
      },
    }),
    periodosCalendarioPorMunicipioIca(),
  ]);
  return filas.map((m) => ({
    id: m.id,
    nombre: m.nombre,
    departamento: m.departamento,
    codigoDane: m.codigoDane,
    clase: m.clase,
    llave: m.llave,
    activo: m.activo,
    creadoPor: m.creadoPor,
    clientes: m._count.clientes,
    vencimientos: periodos.get(m.id) ?? 0,
  }));
}

/** El catálogo para buscar parecidos y llaves (activos e inactivos). */
export async function catalogoParaComparar(): Promise<MunicipioCatalogo[]> {
  return prisma.municipioIca.findMany({ select: { id: true, nombre: true, departamento: true, llave: true, activo: true } });
}

/** Municipios de los clientes que el usuario alcanza (null = todos). */
export async function cargarMunicipiosClientesIca(alcance: AlcanceLectura): Promise<FilaMunicipioClienteIca[]> {
  const filas = await prisma.clienteMunicipioIca.findMany({
    where: alcance.todos ? {} : { clienteId: { in: alcance.clientIds } },
    select: {
      id: true,
      clienteId: true,
      periodicidad: true,
      activo: true,
      origen: true,
      nota: true,
      actualizadoPor: true,
      actualizadoEn: true,
      municipio: { select: { id: true, nombre: true, departamento: true, activo: true } },
    },
  });
  const clientes = await prisma.client.findMany({
    where: { id: { in: [...new Set(filas.map((f) => f.clienteId))] } },
    select: { id: true, name: true, nit: true },
  });
  const porId = new Map(clientes.map((c) => [c.id, c]));
  return filas
    .map((f) => ({
      id: f.id,
      clienteId: f.clienteId,
      cliente: porId.get(f.clienteId)?.name ?? `Cliente ${f.clienteId}`,
      nit: porId.get(f.clienteId)?.nit ?? "",
      municipioId: f.municipio.id,
      municipio: f.municipio.nombre,
      departamento: f.municipio.departamento,
      municipioActivo: f.municipio.activo,
      periodicidad: f.periodicidad,
      activo: f.activo,
      origen: f.origen,
      nota: f.nota,
      actualizadoPor: f.actualizadoPor,
      actualizadoEn: f.actualizadoEn.toISOString(),
    }))
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "es") || a.municipio.localeCompare(b.municipio, "es") || a.departamento.localeCompare(b.departamento, "es"));
}

/** Un municipio que usa un cliente (activo, con periodicidad), para la plantilla y los indicadores. */
export type UsoMunicipioIca = { clienteId: number; municipioId: number; nombre: string; departamento: string; periodicidad: PeriodicidadIca };

/** Los municipios activos de los clientes (todos o los indicados) con su periodicidad. */
export async function municipiosEnUsoIca(filtro: { clienteIds?: readonly number[]; municipioId?: number } = {}): Promise<UsoMunicipioIca[]> {
  const filas = await prisma.clienteMunicipioIca.findMany({
    where: {
      activo: true,
      ...(filtro.clienteIds ? { clienteId: { in: [...filtro.clienteIds] } } : {}),
      ...(filtro.municipioId != null ? { municipioId: filtro.municipioId } : {}),
    },
    select: { clienteId: true, periodicidad: true, municipio: { select: { id: true, nombre: true, departamento: true } } },
  });
  return filas.flatMap((f) =>
    esPeriodicidadIca(f.periodicidad)
      ? [{ clienteId: f.clienteId, municipioId: f.municipio.id, nombre: f.municipio.nombre, departamento: f.municipio.departamento, periodicidad: f.periodicidad }]
      : [],
  );
}

/** Un período guardado del calendario, con el nombre de su municipio y quién lo cargó por última vez. */
export type PeriodoGuardadoIca = PeriodoCalendarioIca & { nombre: string; departamento: string; cargadoPor: string | null; cargadoEn: Date };

/** El calendario guardado de los años indicados (de uno o varios municipios), agrupado por período. */
export async function calendarioIcaGuardado(filtro: { anios: readonly number[]; municipioIds?: readonly number[] }): Promise<PeriodoGuardadoIca[]> {
  const filas = await prisma.vencimientoMunicipioIca.findMany({
    where: { anio: { in: [...filtro.anios] }, ...(filtro.municipioIds ? { municipioId: { in: [...filtro.municipioIds] } } : {}) },
    select: {
      municipioId: true,
      periodicidad: true,
      anio: true,
      mesFinal: true,
      digito: true,
      fecha: true,
      cargadoPor: true,
      cargadoEn: true,
      municipio: { select: { nombre: true, departamento: true } },
    },
  });
  const periodos = new Map<string, PeriodoGuardadoIca>();
  for (const f of filas) {
    if (!esPeriodicidadIca(f.periodicidad)) continue;
    const clave = llavePeriodoCalendarioIca({ municipioId: f.municipioId, periodicidad: f.periodicidad, anio: f.anio, mesFinal: f.mesFinal });
    let p = periodos.get(clave);
    if (!p) {
      p = {
        municipioId: f.municipioId,
        periodicidad: f.periodicidad,
        anio: f.anio,
        mesFinal: f.mesFinal,
        fechas: {},
        nombre: f.municipio.nombre,
        departamento: f.municipio.departamento,
        cargadoPor: f.cargadoPor,
        cargadoEn: f.cargadoEn,
      };
      periodos.set(clave, p);
    }
    p.fechas[f.digito] = fechaCalendarioISO(f.fecha);
    if (f.cargadoEn > p.cargadoEn) {
      p.cargadoEn = f.cargadoEn;
      p.cargadoPor = f.cargadoPor;
    }
  }
  return [...periodos.values()];
}

/** El calendario de un año para la pestaña (de todos los municipios o de uno), en orden. */
export async function cargarCalendarioIcaPantalla(anio: number, municipioId?: number): Promise<FilaCalendarioIcaPantalla[]> {
  const periodos = await calendarioIcaGuardado({ anios: [anio], municipioIds: municipioId != null ? [municipioId] : undefined });
  return periodos
    .map((p) => ({
      municipioId: p.municipioId,
      municipio: p.nombre,
      departamento: p.departamento,
      periodicidad: p.periodicidad,
      anio: p.anio,
      mesFinal: p.mesFinal,
      periodo: etiquetaPeriodoCalendarioIca(p.periodicidad, p.mesFinal),
      fechas: p.fechas,
      cargadoPor: p.cargadoPor,
      cargadoEn: p.cargadoEn.toISOString(),
    }))
    .sort(
      (a, b) =>
        a.municipio.localeCompare(b.municipio, "es") || a.departamento.localeCompare(b.departamento, "es") || a.periodicidad.localeCompare(b.periodicidad, "es") || a.mesFinal - b.mesFinal,
    );
}

/** Años con calendario cargado (para el selector). */
export async function aniosConCalendarioIca(): Promise<number[]> {
  const filas = await prisma.vencimientoMunicipioIca.findMany({ distinct: ["anio"], select: { anio: true }, orderBy: { anio: "desc" } });
  return filas.map((f) => f.anio);
}

/** Cuántos períodos de calendario tiene cada municipio (de todos los años). */
export async function periodosCalendarioPorMunicipioIca(municipioIds?: readonly number[]): Promise<Map<number, number>> {
  const grupos = await prisma.vencimientoMunicipioIca.groupBy({
    by: ["municipioId", "periodicidad", "anio", "mesFinal"],
    where: municipioIds ? { municipioId: { in: [...municipioIds] } } : {},
  });
  const conteo = new Map<number, number>();
  for (const g of grupos) conteo.set(g.municipioId, (conteo.get(g.municipioId) ?? 0) + 1);
  return conteo;
}
