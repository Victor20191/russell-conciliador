import "server-only";

// Los cargues en firme que se leyeron con una versión de patrón: los usan «Quién la usa» y el aviso
// al editarla. La lógica vive en `edicion-version.ts`.
import prisma from "@/lib/prisma";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { descriptorModulo } from "../descriptores";
import { agregadosLeidosCon, usoParaEditar, type CargueConVersion, type UsoEdicionVm } from "./edicion-version";

export type VersionConsultada = {
  id: number;
  moduloCodigo: string;
  version: number;
  creadoEn: Date;
  archivoOrigenId: number | null;
  erp: { name: string };
};

const CARGUE = { id: true, clienteId: true, nombreCliente: true, periodo: true, version: true, archivoNombre: true, creadoEn: true, cargadoPor: true } as const;
const ARCHIVO = { id: true, encabezadoId: true, clienteId: true, nombreArchivo: true, huellaSha256: true, esAnexo: true, creadoEn: true, cargadoPor: true } as const;

/**
 * Todos los cargues en firme de la versión, sin filtrar por cartera:
 * - los que la guardan en su encabezado (el archivo principal);
 * - los archivos agregados a un cargue, que la guardan en su bitácora; los que no la registraron se
 *   saben por la auditoría de su lectura o, en Inventarios, por la asistencia confirmada;
 * - el cargue del que salió la versión, si sigue cargado.
 */
export async function carguesDeVersion(version: VersionConsultada): Promise<CargueConVersion[]> {
  const descriptor = descriptorModulo(version.moduloCodigo);
  const cargado = { moduloCodigo: version.moduloCodigo, estado: "cargado", encabezadoId: { not: null } };
  const [principales, agregadosConEsta, agregados, agregadosInv, origen] = await Promise.all([
    prisma.moduloDatoEncabezado.findMany({ where: { patronVersionId: version.id }, select: CARGUE }),
    prisma.archivoOriginalModulo.findMany({ where: { ...cargado, esAnexo: true, patronVersionId: version.id }, select: ARCHIVO }),
    prisma.archivoOriginalModulo.findMany({ where: { ...cargado, esAnexo: true, origenExtraccion: null, creadoEn: { gte: version.creadoEn } }, select: ARCHIVO }),
    version.moduloCodigo === "INV"
      ? prisma.archivoOriginalModulo.findMany({ where: { ...cargado, esAnexo: true, asistenciaJson: { path: ["patronAprendidoId"], equals: version.id } }, select: ARCHIVO })
      : Promise.resolve([]),
    version.archivoOrigenId != null
      ? prisma.archivoOriginalModulo.findFirst({ where: { ...cargado, id: version.archivoOrigenId }, select: ARCHIVO })
      : Promise.resolve(null),
  ]);
  const lecturas = agregados.length && descriptor
    ? await prisma.auditEntry.findMany({
        where: {
          action: `LEYÓ archivo de ${descriptor.label}`,
          clientId: { in: [...new Set(agregados.map((a) => a.clienteId))] },
          createdAt: { gte: version.creadoEn },
        },
        select: { clientId: true, detail: true, createdAt: true },
      })
    : [];
  const archivos = new Map(
    [...agregadosConEsta, ...agregadosLeidosCon(agregados, lecturas, { erpNombre: version.erp.name, version: version.version }), ...agregadosInv, ...(origen ? [origen] : [])]
      .map((a) => [a.id, a]),
  );
  const conocidos = new Set(principales.map((p) => p.id));
  const faltan = [...new Set([...archivos.values()].flatMap((a) => (a.encabezadoId != null && !conocidos.has(a.encabezadoId) ? [a.encabezadoId] : [])))];
  const otros = faltan.length ? await prisma.moduloDatoEncabezado.findMany({ where: { id: { in: faltan } }, select: CARGUE }) : [];
  const encabezados = new Map([...principales, ...otros].map((e) => [e.id, e]));

  const usos = new Map<string, CargueConVersion>();
  for (const p of principales) {
    usos.set(`c${p.id}`, {
      clave: `c${p.id}`, clienteId: p.clienteId, nombreCliente: p.nombreCliente, periodo: p.periodo, version: p.version,
      agregado: false, archivoNombre: p.archivoNombre, cargadoEn: p.creadoEn, cargadoPor: p.cargadoPor,
    });
  }
  for (const a of archivos.values()) {
    const e = a.encabezadoId != null ? encabezados.get(a.encabezadoId) : undefined;
    if (!e) continue;
    const clave = a.esAnexo ? `a${a.id}` : `c${e.id}`;
    if (usos.has(clave)) continue;
    usos.set(clave, {
      clave, clienteId: e.clienteId, nombreCliente: e.nombreCliente, periodo: e.periodo, version: e.version,
      agregado: a.esAnexo, archivoNombre: a.nombreArchivo, cargadoEn: a.creadoEn, cargadoPor: a.cargadoPor,
    });
  }
  return [...usos.values()];
}

/** Los cargues en firme de la versión como los ve quien la va a editar (según su cartera). */
export async function usoVersionParaEditar(version: VersionConsultada): Promise<{ uso: UsoEdicionVm; cargues: CargueConVersion[] }> {
  const [cargues, alcance] = await Promise.all([carguesDeVersion(version), alcanceLecturaUsuario()]);
  return { cargues, uso: usoParaEditar(cargues, (id) => alcance.todos || alcance.clientIds.includes(id)) };
}
