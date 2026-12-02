// ============================================================
// Completa con qué se leyó cada archivo AGREGADO a un cargue (`archivos_originales_modulo`:
// origen_extraccion, patron_version_id, patron_coincidencia).
//
// Hasta el 2/Dic/2026 solo el encabezado guardaba el patrón, y era el del archivo principal: un
// cargue armado con dos archivos y dos patrones mostraba uno (KP EMPAQUES, Ingresos 2025-12).
// La lectura de cada agregado sale de la auditoría (`src/lib/modulos/patrones/lectura-agregado.ts`) y,
// en Inventarios, de su asistencia confirmada. Lo que no se sabe se deja vacío.
//
// Ejecutar (.env apunta a PRODUCCIÓN; antes, la migración 20261202233000_archivo_lectura):
//   npm run db:cargues:lectura-anexos                 # simulación: informe, no escribe
//   npm run db:cargues:lectura-anexos -- --aplicar    # completa los archivos
// ============================================================

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { leerAsistenciaInventario } from "../src/lib/modulos/asistencia-inventario-estado";
import { descriptorModulo } from "../src/lib/modulos/descriptores";
import { lecturaDeAgregado } from "../src/lib/modulos/patrones/lectura-agregado";

const APLICAR = process.argv.includes("--aplicar");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const archivos = await prisma.archivoOriginalModulo.findMany({
    where: { esAnexo: true, estado: "cargado", encabezadoId: { not: null }, origenExtraccion: null, patronVersionId: null },
    select: { id: true, encabezadoId: true, clienteId: true, nombreCliente: true, moduloCodigo: true, periodo: true, nombreArchivo: true, huellaSha256: true, creadoEn: true, asistenciaJson: true },
    orderBy: [{ moduloCodigo: "asc" }, { nombreCliente: "asc" }, { id: "asc" }],
  });
  const acciones = [...new Set(archivos.map((a) => a.moduloCodigo))].flatMap((m) => {
    const d = descriptorModulo(m);
    return d ? [`LEYÓ archivo de ${d.label}`] : [];
  });
  const [lecturas, versiones] = await Promise.all([
    prisma.auditEntry.findMany({
      where: { action: { in: acciones }, clientId: { in: [...new Set(archivos.map((a) => a.clienteId))] } },
      select: { action: true, clientId: true, detail: true, createdAt: true },
    }),
    prisma.versionPatronArchivoModulo.findMany({ select: { id: true, moduloCodigo: true, version: true, creadoEn: true, archivoOrigenId: true, erp: { select: { name: true } } } }),
  ]);

  const completar: { id: number; datos: { origenExtraccion: string; patronVersionId: number | null; patronCoincidencia: number | null }; texto: string }[] = [];
  const sinDato: string[] = [];
  for (const a of archivos) {
    const etiqueta = `${a.moduloCodigo} · ${a.nombreCliente.trim()} · ${a.periodo ?? "sin período"} (cargue ${a.encabezadoId}) · ${a.nombreArchivo}`;
    const delModulo = versiones.filter((v) => v.moduloCodigo === a.moduloCodigo).map((v) => ({ ...v, erpNombre: v.erp.name }));
    const asistencia = a.asistenciaJson != null ? leerAsistenciaInventario(a.asistenciaJson) : null;
    if (asistencia?.aplicado) {
      const patronId = (a.asistenciaJson as { patronAprendidoId?: number | null }).patronAprendidoId ?? null;
      const version = delModulo.find((v) => v.id === patronId);
      completar.push({
        id: a.id,
        datos: { origenExtraccion: asistencia.aplicado.origen, patronVersionId: version?.id ?? null, patronCoincidencia: null },
        texto: `${etiqueta} → asistencia (${asistencia.aplicado.origen})${version ? `, ${version.erpNombre} v${version.version}` : ""}`,
      });
      continue;
    }
    const label = descriptorModulo(a.moduloCodigo)?.label;
    const r = lecturaDeAgregado(a, lecturas.filter((l) => l.action === `LEYÓ archivo de ${label}`), delModulo);
    if (!r) { sinDato.push(etiqueta); continue; }
    const { texto, ...datos } = r;
    completar.push({ id: a.id, datos, texto: `${etiqueta} → ${texto}` });
  }

  console.log(`Archivos agregados sin su lectura: ${archivos.length}`);
  console.log(`\nSe completan (${completar.length}):`);
  for (const c of completar) console.log(`  ${c.texto}`);
  console.log(`\nSin dato en la auditoría, quedan vacíos (${sinDato.length}):`);
  for (const s of sinDato) console.log(`  ${s}`);
  if (!APLICAR) { console.log("\nSimulación: no se escribió nada. Con --aplicar se guardan."); return; }
  let hechos = 0;
  for (const c of completar) {
    const r = await prisma.archivoOriginalModulo.updateMany({ where: { id: c.id, origenExtraccion: null, patronVersionId: null }, data: c.datos });
    hechos += r.count;
  }
  console.log(`\nCompletados: ${hechos}.`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
