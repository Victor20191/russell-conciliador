// ============================================================
// Completa las filas de Excel del encabezado y de la primera fila de datos de cada versión de patrón
// (`fila_encabezado_excel`, `primera_fila_datos_excel`).
//
// La lectura del archivo se salta las filas vacías: el mapeo guarda la fila contando solo las que
// tienen datos (INDAER: títulos en la 8 de Excel, 6 de la grilla). Desde el 30/Nov/2026 el editor
// y el listado de patrones muestran la fila como se ve en Excel; las versiones anteriores no la
// guardaban. Este script la lee del archivo de cada una:
//  - versión de un cliente (salió de un cargue): su original, y si ya no está, su muestra;
//  - versión compartida: su muestra, que es el archivo con que se armó el mapeo.
// Las versiones sin archivo quedan sin dato y el listado sigue mostrando su fila de la grilla.
//
// Ejecutar (.env apunta a PRODUCCIÓN; antes, la migración 20261130170000_patron_filas_excel):
//   npm run db:patrones:filas-excel                 # simulación: informe, no escribe
//   npm run db:patrones:filas-excel -- --aplicar    # guarda las filas de Excel
// ============================================================

import "dotenv/config";
import { createHash } from "node:crypto";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { ingerir } from "../src/lib/balance/extraccion/ingesta";
import { filaExcelDe } from "../src/lib/modulos/filas-excel";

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
type Filas = { encabezado: number; datos: number };

/** Filas de Excel del encabezado y de los datos en la hoja `hoja` del archivo, o el motivo por el que no se supo. */
async function filasExcelDe(archivo: Archivo, hoja: string, enGrilla: Filas): Promise<Filas | string> {
  const que = archivo.origen === "original" ? "el original" : "la muestra";
  const bytes = await bajar(archivo.clave);
  if (!bytes) return `no se pudo bajar ${que}`;
  if (archivo.sha && sha256(bytes) !== archivo.sha) return `${que} no pasa la verificación de integridad`;
  try {
    const ingesta = await ingerir(bytes.slice().buffer as ArrayBuffer, archivo.nombre);
    if (ingesta.modo !== "tabular") return "el archivo no es tabular";
    const grilla = ingesta.hojas.find((h) => h.nombre === hoja);
    if (!grilla) return `el archivo no tiene la hoja «${hoja}»`;
    if (enGrilla.datos > grilla.filas.length) return `la hoja tiene ${grilla.filas.length} filas con datos y la versión empieza en la ${enGrilla.datos}`;
    return { encabezado: filaExcelDe(grilla.filasFisicas, enGrilla.encabezado), datos: filaExcelDe(grilla.filasFisicas, enGrilla.datos) };
  } catch {
    return "no se pudo leer el archivo";
  }
}

async function main() {
  if (!BUCKET || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) throw new Error("Falta la configuración del almacenamiento de objetos (S3_*).");
  const versiones = await prisma.versionPatronArchivoModulo.findMany({
    where: { filaEncabezadoExcel: null },
    select: {
      id: true, moduloCodigo: true, version: true, estado: true, hoja: true, filaEncabezado: true, primeraFilaDatos: true,
      clienteOrigenId: true, archivoOrigenId: true, muestraClaveObjeto: true, muestraNombre: true, muestraSha256: true,
      erp: { select: { name: true } },
    },
    orderBy: [{ moduloCodigo: "asc" }, { erpId: "asc" }, { version: "asc" }],
  });
  const idsOriginales = versiones.flatMap((v) => (v.clienteOrigenId != null && v.archivoOrigenId != null ? [v.archivoOrigenId] : []));
  const originales = new Map((await prisma.archivoOriginalModulo.findMany({
    where: { id: { in: idsOriginales }, disponible: true },
    select: { id: true, claveObjeto: true, nombreArchivo: true, huellaSha256: true },
  })).flatMap((o) => (o.claveObjeto ? [[o.id, o] as const] : [])));

  const completar: { id: number; filas: Filas }[] = [];
  const distintas: string[] = [];
  const sinArchivo: string[] = [];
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
    const enGrilla = { encabezado: v.filaEncabezado, datos: v.primeraFilaDatos };
    let resultado: Filas | string = "";
    for (const archivo of archivos) {
      resultado = await filasExcelDe(archivo, v.hoja, enGrilla);
      if (typeof resultado !== "string") break;
    }
    if (typeof resultado === "string") {
      sinArchivo.push(`${etiqueta}: ${resultado}`);
      continue;
    }
    completar.push({ id: v.id, filas: resultado });
    if (resultado.encabezado !== v.filaEncabezado || resultado.datos !== v.primeraFilaDatos) {
      distintas.push(`${etiqueta}: encabezado ${v.filaEncabezado} → ${resultado.encabezado} · datos ${v.primeraFilaDatos} → ${resultado.datos}`);
    }
  }

  console.log(`\n${versiones.length} versiones de patrón sin filas de Excel. ${APLICAR ? "APLICANDO" : "SIMULACIÓN (no escribe)"}.\n`);
  console.log(`Se completan: ${completar.length}`);
  console.log(`  con el mismo número que hoy (su archivo no tiene filas vacías arriba): ${completar.length - distintas.length}`);
  console.log(`  con otro número, el de Excel: ${distintas.length}`);
  for (const t of distintas) console.log(`    ${t}`);
  if (sinArchivo.length) {
    console.log(`\nNo se pudo saber (siguen mostrando la fila de la grilla): ${sinArchivo.length}`);
    for (const t of sinArchivo) console.log(`  ${t}`);
  }
  if (!APLICAR) {
    if (completar.length) console.log("\nPara completarlas: npm run db:patrones:filas-excel -- --aplicar");
    return;
  }

  let hechas = 0;
  for (const c of completar) {
    // Solo si sigue sin dato: no pisa lo que haya guardado una versión creada o editada entretanto.
    const r = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id: c.id, filaEncabezadoExcel: null },
      data: { filaEncabezadoExcel: c.filas.encabezado, primeraFilaDatosExcel: c.filas.datos },
    });
    hechas += r.count;
  }
  if (hechas > 0) {
    await prisma.auditEntry.create({
      data: {
        user: "Sistema (script)",
        action: "COMPLETÓ FILAS DE EXCEL DE PATRONES",
        entity: "Módulos de conciliación",
        detail: `${hechas} versiones de patrón quedaron con las filas de Excel de su encabezado y de su primera fila de datos (${distintas.length} distintas de la fila de la grilla); el listado de patrones las muestra como se ven en Excel.`,
      },
    });
  }
  console.log(`\n${hechas} de ${completar.length} versiones completadas.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
