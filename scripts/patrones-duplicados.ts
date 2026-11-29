// ============================================================
// Versiones de PATRÓN DE ARCHIVO repetidas: las que reconocen el archivo por los mismos rótulos y
// lo leen con el mismo mapeo que otra versión del mismo aplicativo y módulo. La regla de qué se
// conserva y qué sobra está en `src/lib/modulos/patrones/duplicados.ts`.
//
// Retirar una versión es lo mismo que hace un administrador en «Patrones de archivo»: si está
// aprobada o es del cliente, primero se desactiva; después se borra, con su muestra del almacén.
// Los cargues ya hechos con ella no cambian (guardan su propio mapeo; `patron_version_id` es solo
// una referencia informativa). Cada retiro queda en la auditoría.
//
// Ejecutar (.env apunta a PRODUCCIÓN):
//   npm run db:patrones:duplicados                 # simulación: informe, no escribe
//   npm run db:patrones:duplicados -- --aplicar    # desactiva y borra las repetidas
// ============================================================

import "dotenv/config";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { descriptorModulo } from "../src/lib/modulos/descriptores";
import { versionesRepetidas, type VersionGuardada } from "../src/lib/modulos/patrones/duplicados";

const APLICAR = process.argv.includes("--aplicar");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const BUCKET = process.env.S3_BUCKET ?? "";
const s3 = BUCKET
  ? new S3Client({
      region: process.env.S3_REGION ?? "us-east-1",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "" },
    })
  : null;

const fecha = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "nunca");
const describir = (v: VersionGuardada) =>
  `v${v.version} (${v.estado}${v.clienteOrigenNombre ? `, de ${v.clienteOrigenNombre}` : ""}; ${v.vecesUsado} uso${v.vecesUsado === 1 ? "" : "s"}, último ${fecha(v.ultimoUsoEn)}; ${v.tieneMuestra ? "con muestra" : "sin muestra"})`;

async function main() {
  const filas = await prisma.versionPatronArchivoModulo.findMany({
    select: {
      id: true, erpId: true, moduloCodigo: true, version: true, estado: true, hoja: true,
      clienteOrigenId: true, clienteOrigenNombre: true, encabezadoJson: true, specJson: true,
      vecesUsado: true, ultimoUsoEn: true, muestraClaveObjeto: true, muestraNombre: true,
      erp: { select: { name: true } },
    },
    orderBy: [{ moduloCodigo: "asc" }, { erpId: "asc" }, { version: "asc" }],
  });
  const versiones: (VersionGuardada & { muestraClaveObjeto: string | null; muestraNombre: string | null })[] = filas.map((f) => ({
    id: f.id,
    erpId: f.erpId,
    erpNombre: f.erp.name,
    moduloCodigo: f.moduloCodigo,
    version: f.version,
    estado: f.estado,
    clienteOrigenId: f.clienteOrigenId,
    clienteOrigenNombre: f.clienteOrigenNombre,
    encabezadoJson: f.encabezadoJson,
    specJson: f.specJson,
    hoja: f.hoja,
    vecesUsado: f.vecesUsado,
    ultimoUsoEn: f.ultimoUsoEn,
    tieneMuestra: f.muestraClaveObjeto != null,
    muestraClaveObjeto: f.muestraClaveObjeto,
    muestraNombre: f.muestraNombre,
  }));
  const { retiros, porCliente, ilegibles } = versionesRepetidas(versiones, descriptorModulo);

  console.log(`\n${versiones.length} versiones de patrón revisadas. ${APLICAR ? "APLICANDO" : "SIMULACIÓN (no escribe)"}.\n`);
  if (retiros.length === 0) {
    console.log("No hay versiones repetidas.");
  } else {
    console.log(`Versiones repetidas que sobran: ${retiros.length}\n`);
    let grupoActual = "";
    for (const r of retiros) {
      const grupo = `${r.version.moduloCodigo} · ${r.version.erpNombre}`;
      if (grupo !== grupoActual) { console.log(`  ${grupo}`); grupoActual = grupo; }
      console.log(`    ${describir(r.version)}`);
      console.log(`      igual a ${describir(r.igualA)} → ${r.desactivarAntes ? "desactivar y borrar" : "borrar"}`);
    }
  }
  if (porCliente.length > 0) {
    console.log(`\nIguales pero de clientes distintos (se conservan; aprobar una sirve a todos): ${porCliente.length}`);
    for (const g of porCliente) {
      const v0 = g.versiones[0];
      console.log(`  ${v0.moduloCodigo} · ${v0.erpNombre}: ${g.versiones.map(describir).join(" · ")}`);
    }
  }
  if (ilegibles.length > 0) {
    console.log(`\nCon el mapeo guardado ilegible (no se comparan): ${ilegibles.map((v) => `${v.moduloCodigo} · ${v.erpNombre} v${v.version}`).join(", ")}`);
  }

  if (!APLICAR || retiros.length === 0) {
    if (!APLICAR && retiros.length > 0) console.log("\nPara retirarlas: npm run db:patrones:duplicados -- --aplicar");
    return;
  }

  let hechas = 0;
  for (const r of retiros) {
    const v = versiones.find((x) => x.id === r.version.id)!;
    const etiqueta = `${v.moduloCodigo} · ${v.erpNombre} v${v.version}`;
    try {
      await prisma.$transaction(async (tx) => {
        // Solo si sigue como se vio: si alguien la cambió entretanto, no se toca.
        if (r.desactivarAntes) {
          const desactivada = await tx.versionPatronArchivoModulo.updateMany({ where: { id: v.id, estado: v.estado }, data: { estado: "inactiva" } });
          if (desactivada.count !== 1) throw new Error("cambió mientras se revisaba");
        }
        const borrada = await tx.versionPatronArchivoModulo.deleteMany({ where: { id: v.id, estado: r.desactivarAntes ? "inactiva" : v.estado } });
        if (borrada.count !== 1) throw new Error("cambió mientras se revisaba");
        await tx.auditEntry.create({
          data: {
            user: "Sistema (script)",
            action: "BORRÓ PATRÓN DE ARCHIVO REPETIDO",
            entity: etiqueta,
            detail: `${v.estado} · igual a la v${r.igualA.version} (${r.igualA.estado}) · ${v.vecesUsado} ${v.vecesUsado === 1 ? "uso" : "usos"}${v.muestraNombre ? ` · muestra ${v.muestraNombre}` : ""}`,
          },
        });
      });
      if (v.muestraClaveObjeto && s3) {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: v.muestraClaveObjeto })).catch((e) => {
          console.warn(`    No se pudo borrar la muestra de ${etiqueta} del almacén: ${(e as Error).message}`);
        });
      }
      hechas++;
      console.log(`  Retirada ${etiqueta}`);
    } catch (e) {
      console.warn(`  No se retiró ${etiqueta}: ${(e as Error).message}`);
    }
  }
  console.log(`\n${hechas} de ${retiros.length} versiones retiradas.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
