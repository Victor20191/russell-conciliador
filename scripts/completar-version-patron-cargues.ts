// ============================================================
// Completa con qué VERSIÓN DE PATRÓN se leyó cada cargue confirmado que no la guardó.
//
// Hasta el 29/Nov/2026 la confirmación de Cartera, CxP, Ingresos, Activos fijos y Nómina no copiaba
// al cargue (`modulo_dato_encabezado.patron_version_id`) la versión con que se leyó el borrador;
// solo Inventarios lo hacía. Sin ella, «Quién la usa» en Patrones de archivo no ve esos cargues y
// la carga no reconoce la agrupación que el cliente usó la última vez con ese patrón.
//
// La versión sale de la auditoría: cada lectura dejó «LEYÓ archivo de <módulo>» con el cliente, el
// archivo y «· patrón <aplicativo> v<n> (<p> %)». El cargue es la última lectura de ese archivo y
// cliente antes de confirmarse (`src/lib/modulos/patrones/version-desde-auditoria.ts`). Si esa
// versión ya se borró, el cargue queda sin versión.
//
// Ejecutar (.env apunta a PRODUCCIÓN):
//   npm run db:cargues:version-patron                 # simulación: informe, no escribe
//   npm run db:cargues:version-patron -- --aplicar    # completa los cargues
// ============================================================

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { descriptorModulo } from "../src/lib/modulos/descriptores";
import { lecturaDelCargue, versionDeLectura } from "../src/lib/modulos/patrones/version-desde-auditoria";

const APLICAR = process.argv.includes("--aplicar");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const cargues = await prisma.moduloDatoEncabezado.findMany({
    where: { patronVersionId: null, origenExtraccion: "patron" },
    select: { id: true, moduloCodigo: true, clienteId: true, nombreCliente: true, periodo: true, version: true, archivoNombre: true, creadoEn: true },
    orderBy: [{ moduloCodigo: "asc" }, { nombreCliente: "asc" }, { periodo: "asc" }, { version: "asc" }],
  });
  const modulos = [...new Set(cargues.map((c) => c.moduloCodigo))];
  const accionDe = new Map(modulos.flatMap((m) => {
    const d = descriptorModulo(m);
    return d ? [[m, `LEYÓ archivo de ${d.label}`] as const] : [];
  }));
  const [lecturas, versiones] = await Promise.all([
    prisma.auditEntry.findMany({
      where: { action: { in: [...accionDe.values()] } },
      select: { action: true, clientId: true, detail: true, createdAt: true },
    }),
    prisma.versionPatronArchivoModulo.findMany({ select: { id: true, moduloCodigo: true, version: true, erp: { select: { name: true } } } }),
  ]);
  const idVersion = new Map(versiones.map((v) => [`${v.moduloCodigo}|${v.erp.name}|${v.version}`, v.id]));

  type Completar = { id: number; versionId: number; porcentaje: number; texto: string };
  const completar: Completar[] = [];
  const borradas: string[] = [];
  const sinLectura: string[] = [];
  for (const c of cargues) {
    const etiqueta = `${c.moduloCodigo} · ${c.nombreCliente} · ${c.periodo} v${c.version} · ${c.archivoNombre ?? "sin archivo"}`;
    const accion = accionDe.get(c.moduloCodigo);
    const lectura = accion ? lecturaDelCargue(c, lecturas.filter((l) => l.action === accion)) : null;
    const leida = lectura ? versionDeLectura(lectura.detail) : null;
    if (!leida) { sinLectura.push(etiqueta); continue; }
    const versionId = idVersion.get(`${c.moduloCodigo}|${leida.erpNombre}|${leida.version}`);
    if (versionId == null) { borradas.push(`${etiqueta} → ${leida.erpNombre} v${leida.version} (ya no existe)`); continue; }
    completar.push({ id: c.id, versionId, porcentaje: leida.porcentaje, texto: `${etiqueta} → ${leida.erpNombre} v${leida.version} (${leida.porcentaje} %)` });
  }

  console.log(`\n${cargues.length} cargues leídos con patrón sin la versión guardada. ${APLICAR ? "APLICANDO" : "SIMULACIÓN (no escribe)"}.\n`);
  console.log(`Se completan: ${completar.length}`);
  for (const c of completar) console.log(`  ${c.texto}`);
  if (borradas.length) {
    console.log(`\nSu versión ya se borró (quedan sin versión): ${borradas.length}`);
    for (const t of borradas) console.log(`  ${t}`);
  }
  if (sinLectura.length) {
    console.log(`\nSin una lectura con patrón en la auditoría (quedan sin versión): ${sinLectura.length}`);
    for (const t of sinLectura) console.log(`  ${t}`);
  }
  if (!APLICAR) {
    if (completar.length) console.log("\nPara completarlos: npm run db:cargues:version-patron -- --aplicar");
    return;
  }

  let hechos = 0;
  for (const c of completar) {
    // Solo si sigue sin versión: no pisa lo que haya guardado una confirmación entretanto.
    const r = await prisma.moduloDatoEncabezado.updateMany({
      where: { id: c.id, patronVersionId: null },
      data: { patronVersionId: c.versionId, patronCoincidencia: c.porcentaje },
    });
    hechos += r.count;
  }
  if (hechos > 0) {
    await prisma.auditEntry.create({
      data: {
        user: "Sistema (script)",
        action: "COMPLETÓ VERSIÓN DE PATRÓN DE CARGUES",
        entity: "Módulos de conciliación",
        detail: `${hechos} cargues confirmados quedaron con la versión de patrón con que se leyeron, tomada de la auditoría de su lectura.`,
      },
    });
  }
  console.log(`\n${hechos} de ${completar.length} cargues completados.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
