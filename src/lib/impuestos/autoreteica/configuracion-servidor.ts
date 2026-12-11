import "server-only";
import prisma from "@/lib/prisma";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import type { AlcanceLectura } from "@/lib/rbac/contexto";
import { esPeriodicidadIca, etiquetaMesFinal, type MunicipioCatalogo } from "./municipios";
import type { MunicipioDelClienteIca } from "@/lib/import/vencimientos-ica";
import type { FilaCatalogoMunicipioIca, FilaMunicipioClienteIca, FilaVencimientoIcaPantalla } from "./pantalla";

// Lecturas de AutoReteICA para /config/municipios-ica, sus acciones y sus plantillas. La
// autorización la hace quien llama (`acceso-servidor.ts`).

/** Todo el catálogo, con cuántos clientes y vencimientos usan cada municipio. */
export async function cargarCatalogoMunicipiosIca(): Promise<FilaCatalogoMunicipioIca[]> {
  const filas = await prisma.municipioIca.findMany({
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
      _count: { select: { clientes: true, vencimientos: true } },
    },
  });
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
    vencimientos: m._count.vencimientos,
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

/** Los municipios de un cliente con su periodicidad vigente, para la plantilla y la carga de vencimientos. */
export async function municipiosDelClienteIca(clienteId: number): Promise<MunicipioDelClienteIca[]> {
  const filas = await prisma.clienteMunicipioIca.findMany({
    where: { clienteId },
    select: { periodicidad: true, activo: true, municipio: { select: { id: true, nombre: true, departamento: true, llave: true } } },
  });
  return filas
    .filter((f) => esPeriodicidadIca(f.periodicidad))
    .map((f) => ({
      municipioId: f.municipio.id,
      nombre: f.municipio.nombre,
      departamento: f.municipio.departamento,
      llave: f.municipio.llave,
      periodicidad: f.periodicidad as MunicipioDelClienteIca["periodicidad"],
      activo: f.activo,
    }));
}

/** Vencimientos cargados de un cliente y un año, en ISO. */
export async function vencimientosGuardadosIca(clienteId: number, anio: number): Promise<{ id: number; municipioId: number; mesFinal: number; fecha: string; cargadoPor: string | null; cargadoEn: Date }[]> {
  const filas = await prisma.vencimientoIca.findMany({
    where: { clienteId, anio },
    select: { id: true, municipioId: true, mesFinal: true, fecha: true, cargadoPor: true, cargadoEn: true },
  });
  return filas.map((f) => ({ ...f, fecha: fechaCalendarioISO(f.fecha) }));
}

/** Los vencimientos de un cliente y un año para la pestaña, con el nombre del período. */
export async function cargarVencimientosIcaPantalla(clienteId: number, anio: number): Promise<FilaVencimientoIcaPantalla[]> {
  const [municipios, guardados] = await Promise.all([municipiosDelClienteIca(clienteId), vencimientosGuardadosIca(clienteId, anio)]);
  const nombres = new Map(
    (await prisma.municipioIca.findMany({ where: { id: { in: [...new Set(guardados.map((g) => g.municipioId))] } }, select: { id: true, nombre: true, departamento: true } })).map((m) => [m.id, m]),
  );
  const periodicidad = new Map(municipios.map((m) => [m.municipioId, m.periodicidad]));
  return guardados
    .map((g) => {
      const m = nombres.get(g.municipioId);
      const p = periodicidad.get(g.municipioId);
      return {
        id: g.id,
        municipioId: g.municipioId,
        municipio: m?.nombre ?? `Municipio ${g.municipioId}`,
        departamento: m?.departamento ?? "",
        mesFinal: g.mesFinal,
        periodo: p ? etiquetaMesFinal(p, g.mesFinal) : `Mes ${g.mesFinal}`,
        fecha: g.fecha,
        cargadoPor: g.cargadoPor,
        cargadoEn: g.cargadoEn.toISOString(),
      };
    })
    .sort((a, b) => a.municipio.localeCompare(b.municipio, "es") || a.departamento.localeCompare(b.departamento, "es") || a.mesFinal - b.mesFinal);
}

/** Años con vencimientos cargados del cliente (para el selector). */
export async function aniosConVencimientosIca(clienteId: number): Promise<number[]> {
  const filas = await prisma.vencimientoIca.findMany({ where: { clienteId }, distinct: ["anio"], select: { anio: true }, orderBy: { anio: "desc" } });
  return filas.map((f) => f.anio);
}
