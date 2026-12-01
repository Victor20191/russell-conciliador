import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import ExcelJS from "exceljs";
import prisma from "../src/lib/prisma";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "../src/lib/export/marca-excel";
import { ESTADO_CERRADO, estadoBalance } from "../src/lib/balance/estado-balance";
import { fechaHoraColombiaISO } from "../src/lib/fecha-hora";

/**
 * Resumen de SOLO LECTURA: qué clientes ya tienen información montada en la plataforma (balances,
 * módulos e impuestos). Una «X» por cliente y columna; no escribe nada en la base de datos.
 *
 *   npx tsx scripts/resumen-informacion-clientes.ts
 *
 * Criterios (hoja «Criterios» del libro):
 * - Balance firme: al menos un balance cargado (borrador ya confirmado), abierto o cerrado.
 * - Estado del balance firme: el del balance de fecha de corte más reciente (no lleva «X»).
 * - Balance en borrador: al menos un borrador de balance pendiente (los confirmados o descartados ya no existen).
 * - Módulos: «X» con al menos un cargue confirmado del módulo (cualquier período o versión); «Borrador»
 *   si solo hay un borrador pendiente de ese módulo. Los totales cuentan solo las «X».
 * - Impuestos: al menos una revisión del impuesto o un formulario cargado (no descartado).
 */

type Columna = { clave: string; titulo: string; criterio: string };

const COLUMNAS: readonly Columna[] = [
  { clave: "BAL_FIRME", titulo: "Balance firme", criterio: "Al menos un balance cargado (un borrador ya confirmado), abierto o cerrado." },
  { clave: "BAL_BORRADOR", titulo: "Balance en borrador", criterio: "Al menos un borrador de balance pendiente de confirmar. Los borradores confirmados o descartados ya no cuentan aquí." },
  { clave: "INV", titulo: "Inventarios", criterio: "Al menos un cargue confirmado de Inventarios (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "AFI", titulo: "Activos fijos", criterio: "Al menos un cargue confirmado de Activos fijos (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "CAR", titulo: "Cartera", criterio: "Al menos un cargue confirmado de Cartera (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "CXP", titulo: "Cuentas por pagar", criterio: "Al menos un cargue confirmado de Cuentas por pagar (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "ING", titulo: "Ingresos", criterio: "Al menos un cargue confirmado de Ingresos (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "NOM", titulo: "Nómina", criterio: "Al menos un cargue confirmado de Nómina (cualquier período o versión). «Borrador»: solo hay un borrador pendiente del módulo, sin ningún cargue confirmado." },
  { clave: "RET", titulo: "Retención en la fuente", criterio: "Al menos una revisión de Retención en la fuente o un formulario 350/490 cargado (no descartado)." },
  { clave: "IVA", titulo: "IVA", criterio: "Al menos una revisión de IVA o un formulario 300/490 cargado (no descartado)." },
  { clave: "RST", titulo: "RST", criterio: "Al menos una revisión de anticipos del Régimen Simple o un formulario 2593/490 cargado (no descartado)." },
];

/** Va justo después de «Balance firme»: no es una «X», es el estado del balance más reciente. */
const ESTADO_FIRME = {
  titulo: "Estado del balance firme",
  criterio:
    "El estado del balance firme con la fecha de corte más reciente (si hay varias versiones de ese corte, la última cargada): «Cerrado», «En proceso» o «En proceso con alertas». Vacío si el cliente no tiene balance firme.",
};

async function main() {
  const [clientes, balances, borradores, modulos, borradoresModulo, revisiones, formularios] = await Promise.all([
    prisma.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.balancePruebaEncabezado.findMany({
      select: { clienteId: true, estaCongelado: true, estado: true },
      orderBy: [{ periodoFin: "desc" }, { creadoEn: "desc" }],
    }),
    prisma.balanceImportacionLote.groupBy({ by: ["clienteId"], where: { clienteId: { not: null } }, _count: { _all: true } }),
    prisma.moduloDatoEncabezado.groupBy({ by: ["clienteId", "moduloCodigo"], _count: { _all: true } }),
    prisma.moduloImportacionLote.groupBy({ by: ["clienteId", "moduloCodigo"], where: { clienteId: { not: null } }, _count: { _all: true } }),
    prisma.revisionImpuesto.groupBy({ by: ["clienteId", "impuesto"], _count: { _all: true } }),
    prisma.formularioDianCargado.groupBy({ by: ["clienteId", "impuesto"], where: { estado: { not: "descartado" } }, _count: { _all: true } }),
  ]);

  // clave de columna → clientes con información.
  const con = new Map<string, Set<number>>(COLUMNAS.map((c) => [c.clave, new Set<number>()]));
  const marcar = (clave: string, clienteId: number | null) => {
    if (clienteId != null) con.get(clave)?.add(clienteId);
  };
  // El primero de cada cliente es el de fecha de corte más reciente (y, en ese corte, el último cargado).
  const estadoFirme = new Map<number, string>();
  for (const b of balances) {
    marcar("BAL_FIRME", b.clienteId);
    if (!estadoFirme.has(b.clienteId)) estadoFirme.set(b.clienteId, estadoBalance(b));
  }
  // Las columnas de la hoja: las «X» con el estado del balance firme insertado tras «Balance firme».
  const enHoja: (Columna | null)[] = COLUMNAS.flatMap((c) => (c.clave === "BAL_FIRME" ? [c, null] : [c]));
  const titulo = (c: Columna | null) => c?.titulo ?? ESTADO_FIRME.titulo;
  for (const b of borradores) marcar("BAL_BORRADOR", b.clienteId);
  for (const m of modulos) marcar(m.moduloCodigo, m.clienteId);
  // Módulos con un borrador pendiente: «Borrador» donde no hay ningún cargue confirmado (la «X» manda).
  const borradorModulo = new Set(borradoresModulo.map((l) => `${l.clienteId}|${l.moduloCodigo}`));
  const celda = (c: Columna, clienteId: number) =>
    con.get(c.clave)?.has(clienteId) ? "X" : borradorModulo.has(`${clienteId}|${c.clave}`) ? "Borrador" : "";
  for (const r of revisiones) marcar(r.impuesto, r.clienteId);
  for (const f of formularios) marcar(f.impuesto, f.clienteId);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Resumen", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  ws.columns = [{ width: 48 }, ...enHoja.map((c) => ({ width: c ? Math.max(12, c.titulo.length + 3) : 24 }))];

  const encabezado = ws.addRow(["Cliente", ...enHoja.map(titulo)]);
  estiloEncabezado(encabezado);
  encabezado.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  encabezado.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
  encabezado.height = 32;

  clientes.forEach((cliente, i) => {
    const fila = ws.addRow([cliente.name, ...enHoja.map((c) => (c ? celda(c, cliente.id) : (estadoFirme.get(cliente.id) ?? "")))]);
    for (let col = 2; col <= enHoja.length + 1; col++) fila.getCell(col).alignment = { horizontal: "center" };
    if (i % 2 === 1) fila.fill = rellenoMarca(EXCEL.cebra);
  });

  const cerrados = clientes.filter((cl) => estadoFirme.get(cl.id) === ESTADO_CERRADO).length;
  const total = ws.addRow(["Clientes con información", ...enHoja.map((c) => (c ? clientes.filter((cl) => con.get(c.clave)?.has(cl.id)).length : `${cerrados} cerrados`))]);
  total.font = { bold: true };
  total.fill = rellenoMarca(EXCEL.nivel2);
  for (let col = 2; col <= enHoja.length + 1; col++) total.getCell(col).alignment = { horizontal: "center" };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: clientes.length + 1, column: enHoja.length + 1 } };

  const generado = fechaHoraColombiaISO(new Date());
  const criterios = wb.addWorksheet("Criterios");
  criterios.columns = [{ width: 26 }, { width: 110 }];
  criterios.addRow(["Información montada por cliente"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
  criterios.addRow([`Generado el ${generado.slice(0, 10)} a las ${generado.slice(11, 16)} (hora de Colombia) desde la base de datos de producción. ${clientes.length} clientes.`]).font = { color: { argb: EXCEL.textoSecundario } };
  criterios.addRow([]);
  estiloEncabezado(criterios.addRow(["Columna", "Lleva «X» cuando el cliente tiene…"]));
  for (const c of enHoja) criterios.addRow([titulo(c), c?.criterio ?? ESTADO_FIRME.criterio]).getCell(2).alignment = { wrapText: true };

  const destino = "output/resumenes";
  mkdirSync(destino, { recursive: true });
  const archivo = `${destino}/Clientes-informacion-montada-${generado.slice(0, 10)}.xlsx`;
  writeFileSync(archivo, await escribirLibroMarca(wb));

  console.log(`Clientes: ${clientes.length}`);
  for (const c of COLUMNAS) console.log(`  ${c.titulo}: ${clientes.filter((cl) => con.get(c.clave)?.has(cl.id)).length}`);
  console.log(`  ${ESTADO_FIRME.titulo}: ${cerrados} cerrados`);
  console.log(`Excel: ${archivo}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
