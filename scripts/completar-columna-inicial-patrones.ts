// ============================================================
// Completa en qué columna empieza el archivo de cada versión de patrón (`columna_inicial`).
//
// Las columnas del mapeo cuentan desde la primera columna de la hoja con datos. Un .xls que empieza
// en la B (INDAER, CXCEdades.xls) trae su columna 1 en la B: sin `columna_inicial`, el listado de
// «Patrones de archivo» mostraba las letras corridas una (D y L donde el editor dice E y M).
// Hasta el 30/Nov/2026 las versiones no lo guardaban; este script lo lee del archivo de cada una:
//  - versión de un cliente (salió de un cargue): su original, y si ya no está, su muestra;
//  - versión compartida: su muestra, que es el archivo con que se armó el mapeo.
// Solo cambia las versiones cuyo archivo NO empieza en la A; las demás ya tienen el 0 correcto.
//
// Ejecutar (.env apunta a PRODUCCIÓN; antes, la migración 20261130150000_patron_columna_inicial):
//   npm run db:patrones:columna-inicial                 # simulación: informe, no escribe
//   npm run db:patrones:columna-inicial -- --aplicar    # guarda la columna inicial
// ============================================================

import "dotenv/config";
import { createHash } from "node:crypto";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { ingerir } from "../src/lib/balance/extraccion/ingesta";
import { letraColumnaModulo } from "../src/lib/modulos/perfil-modulo";

const APLICAR = process.argv.includes("--aplicar");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// Mismo almacenamiento que `src/lib/storage/objetos.ts` (que es server-only y no se importa aquí).
const BUCKET = process.env.S3_BUCKET ?? "";
const s3 = new S3Client({
  region: process.env.S3_REGION ?? "us-east-1",
  endpoint: process.env.S3_ENDPOINT || undefined,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "" },
});

async function bajar(clave: string): Promise<Uint8Array | null> {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: clave }));
    return r.Body ? new Uint8Array(await r.Body.transformToByteArray()) : null;
  } catch {
    return null;
  }
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

type Archivo = { origen: "original" | "muestra"; nombre: string; clave: string; sha: string | null };

/** Columnas vacías con que empieza la hoja `hoja` del archivo, o el motivo por el que no se supo. */
async function columnaInicialDe(archivo: Archivo, hoja: string): Promise<number | string> {
  const bytes = await bajar(archivo.clave);
  if (!bytes) return `no se pudo bajar ${archivo.origen === "original" ? "el original" : "la muestra"}`;
  if (archivo.sha && sha256(bytes) !== archivo.sha) return `${archivo.origen === "original" ? "el original" : "la muestra"} no pasa la verificación de integridad`;
  try {
    const ingesta = await ingerir(bytes.slice().buffer as ArrayBuffer, archivo.nombre);
    if (ingesta.modo !== "tabular") return "el archivo no es tabular";
    const grilla = ingesta.hojas.find((h) => h.nombre === hoja);
    return grilla ? grilla.columnaInicial ?? 0 : `el archivo no tiene la hoja «${hoja}»`;
  } catch {
    return "no se pudo leer el archivo";
  }
}

async function main() {
  if (!BUCKET || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) throw new Error("Falta la configuración del almacenamiento de objetos (S3_*).");
  const versiones = await prisma.versionPatronArchivoModulo.findMany({
    where: { columnaInicial: 0 },
    select: {
      id: true, moduloCodigo: true, version: true, estado: true, hoja: true, clienteOrigenId: true, archivoOrigenId: true,
      muestraClaveObjeto: true, muestraNombre: true, muestraSha256: true, erp: { select: { name: true } },
    },
    orderBy: [{ moduloCodigo: "asc" }, { erpId: "asc" }, { version: "asc" }],
  });
  const idsOriginales = versiones.flatMap((v) => (v.clienteOrigenId != null && v.archivoOrigenId != null ? [v.archivoOrigenId] : []));
  const originales = new Map((await prisma.archivoOriginalModulo.findMany({
    where: { id: { in: idsOriginales }, disponible: true },
    select: { id: true, claveObjeto: true, nombreArchivo: true, huellaSha256: true },
  })).flatMap((o) => (o.claveObjeto ? [[o.id, o] as const] : [])));

  const cambian: { id: number; columnaInicial: number; texto: string }[] = [];
  const sinArchivo: string[] = [];
  let enLaA = 0;
  for (const v of versiones) {
    const etiqueta = `${v.moduloCodigo} · ${v.erp.name} v${v.version} (${v.estado})`;
    const archivos: Archivo[] = [];
    const original = v.archivoOrigenId != null && v.clienteOrigenId != null ? originales.get(v.archivoOrigenId) : undefined;
    if (original?.claveObjeto) archivos.push({ origen: "original", nombre: original.nombreArchivo, clave: original.claveObjeto, sha: original.huellaSha256 });
    if (v.muestraClaveObjeto) archivos.push({ origen: "muestra", nombre: v.muestraNombre ?? "muestra.xlsx", clave: v.muestraClaveObjeto, sha: v.muestraSha256 });
    if (archivos.length === 0) {
      sinArchivo.push(`${etiqueta}: sin muestra ni original`);
      continue;
    }
    let resultado: number | string = "";
    let usado: Archivo | null = null;
    for (const archivo of archivos) {
      resultado = await columnaInicialDe(archivo, v.hoja);
      usado = archivo;
      if (typeof resultado === "number") break;
    }
    if (typeof resultado !== "number") sinArchivo.push(`${etiqueta}: ${resultado}`);
    else if (resultado === 0) enLaA++;
    else cambian.push({ id: v.id, columnaInicial: resultado, texto: `${etiqueta} · ${usado?.origen} «${usado?.nombre}» empieza en la ${letraColumnaModulo(resultado + 1)}` });
  }

  console.log(`\n${versiones.length} versiones de patrón sin columna inicial. ${APLICAR ? "APLICANDO" : "SIMULACIÓN (no escribe)"}.\n`);
  console.log(`Su archivo empieza en la A (se quedan en 0, que ya es lo correcto): ${enLaA}`);
  console.log(`\nSu archivo empieza más a la derecha (se completan): ${cambian.length}`);
  for (const c of cambian) console.log(`  ${c.texto}`);
  if (sinArchivo.length) {
    console.log(`\nNo se pudo saber (se quedan en 0): ${sinArchivo.length}`);
    for (const t of sinArchivo) console.log(`  ${t}`);
  }
  if (!APLICAR) {
    if (cambian.length) console.log("\nPara completarlas: npm run db:patrones:columna-inicial -- --aplicar");
    return;
  }

  let hechas = 0;
  for (const c of cambian) {
    // Solo si sigue en 0: no pisa lo que haya guardado una versión creada o editada entretanto.
    const r = await prisma.versionPatronArchivoModulo.updateMany({ where: { id: c.id, columnaInicial: 0 }, data: { columnaInicial: c.columnaInicial } });
    hechas += r.count;
  }
  if (hechas > 0) {
    await prisma.auditEntry.create({
      data: {
        user: "Sistema (script)",
        action: "COMPLETÓ COLUMNA INICIAL DE PATRONES",
        entity: "Módulos de conciliación",
        detail: `${hechas} versiones de patrón quedaron con la columna en que empieza su archivo; el listado de patrones muestra ahora las letras del archivo.`,
      },
    });
  }
  console.log(`\n${hechas} de ${cambian.length} versiones completadas.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
