// ============================================================
// Completa con qué FORMATO PROPIO se leyó cada cargue confirmado que no lo guardó.
//
// Hasta el 29/Nov/2026 la confirmación contaba el uso del formato propio del cliente pero no anotaba
// en el cargue cuál (`modulo_dato_encabezado.formato_manual_id`). Sin él, «Formatos propios» no puede
// decir en qué cargues se usó cada formato.
//
// Se usó un formato si el cargue se leyó con él tal cual (origen «perfil»), si es a mano de antes del
// 21/Oct/2026 (el formato se guardaba al leer) o si la auditoría de la
// confirmación («CARGÓ <módulo>», «<período> · v<versión> · … · formato propio: sumó un uso») lo
// anota. Ninguno dice cuál: solo se asigna cuando el cliente tiene UN formato propio en el módulo
// (`src/lib/modulos/formato-propio-desde-auditoria.ts`). Los demás quedan sin dato; nada se adivina.
//
// Ejecutar (.env apunta a PRODUCCIÓN; antes, la migración 20261129230000_cargue_formato_manual):
//   npm run db:cargues:formato-propio                 # simulación: informe, no escribe
//   npm run db:cargues:formato-propio -- --aplicar    # completa los cargues
// ============================================================

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { descriptorModulo } from "../src/lib/modulos/descriptores";
import { cargueUsoFormatoPropio, decidirFormatoCargue, usoFormatoPropioDelCargue } from "../src/lib/modulos/formato-propio-desde-auditoria";

const APLICAR = process.argv.includes("--aplicar");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  const cargues = await prisma.moduloDatoEncabezado.findMany({
    where: { formatoManualId: null, origenExtraccion: { in: ["perfil", "manual"] } },
    select: { id: true, moduloCodigo: true, clienteId: true, nombreCliente: true, periodo: true, version: true, archivoNombre: true, origenExtraccion: true, creadoEn: true },
    orderBy: [{ moduloCodigo: "asc" }, { nombreCliente: "asc" }, { periodo: "asc" }, { version: "asc" }],
  });
  const modulos = [...new Set(cargues.map((c) => c.moduloCodigo))];
  const accionDe = new Map(modulos.flatMap((m) => {
    const d = descriptorModulo(m);
    return d ? [[m, `CARGÓ ${d.label}`] as const] : [];
  }));
  const [confirmaciones, formatos] = await Promise.all([
    prisma.auditEntry.findMany({ where: { action: { in: [...accionDe.values()] } }, select: { action: true, clientId: true, detail: true } }),
    prisma.perfilCargaModulo.findMany({ select: { id: true, clienteId: true, moduloCodigo: true } }),
  ]);
  const formatosDe = new Map<string, number[]>();
  for (const f of formatos) {
    const clave = `${f.clienteId}|${f.moduloCodigo}`;
    formatosDe.set(clave, [...(formatosDe.get(clave) ?? []), f.id]);
  }

  const asignar: { id: number; formatoId: number; texto: string }[] = [];
  const otros = new Map<string, string[]>([["varios_formatos", []], ["sin_formato", []]]);
  let sinUso = 0;
  for (const c of cargues) {
    const etiqueta = `${c.moduloCodigo} · ${c.nombreCliente} · ${c.periodo} v${c.version} · ${c.archivoNombre ?? "sin archivo"}`;
    const accion = accionDe.get(c.moduloCodigo);
    // «perfil»: se leyó con el formato guardado tal cual. «manual»: si la confirmación lo contó o si es
    // de antes del 21/Oct, cuando el formato se guardaba al leer.
    const anotado = accion != null && cargueUsoFormatoPropio(c, confirmaciones.filter((a) => a.action === accion));
    const uso = usoFormatoPropioDelCargue({ origen: c.origenExtraccion, creadoEn: c.creadoEn }, anotado);
    const decision = decidirFormatoCargue(uso, formatosDe.get(`${c.clienteId}|${c.moduloCodigo}`) ?? []);
    if (decision.tipo === "asignar") asignar.push({ id: c.id, formatoId: decision.formatoId, texto: etiqueta });
    else if (decision.tipo === "sin_uso") sinUso++;
    else otros.get(decision.tipo)!.push(decision.tipo === "varios_formatos" ? `${etiqueta} (el cliente tiene ${decision.cuantos})` : etiqueta);
  }

  console.log(`\n${cargues.length} cargues leídos con formato propio o mapeo a mano sin el formato guardado. ${APLICAR ? "APLICANDO" : "SIMULACIÓN (no escribe)"}.\n`);
  console.log(`Se completan: ${asignar.length}`);
  for (const a of asignar) console.log(`  ${a.texto}`);
  console.log(`\nMapeo a mano que no se guardó como formato propio (quedan sin dato): ${sinUso}`);
  const varios = otros.get("varios_formatos")!;
  if (varios.length) {
    console.log(`\nEl cliente tiene varios formatos y la auditoría no dice cuál (quedan sin dato): ${varios.length}`);
    for (const t of varios) console.log(`  ${t}`);
  }
  const sinFormato = otros.get("sin_formato")!;
  if (sinFormato.length) {
    console.log(`\nEl formato del cliente ya se borró (quedan sin dato): ${sinFormato.length}`);
    for (const t of sinFormato) console.log(`  ${t}`);
  }
  if (!APLICAR) {
    if (asignar.length) console.log("\nPara completarlos: npm run db:cargues:formato-propio -- --aplicar");
    return;
  }

  let hechos = 0;
  for (const a of asignar) {
    // Solo si sigue sin formato: no pisa lo que haya guardado una confirmación entretanto.
    const r = await prisma.moduloDatoEncabezado.updateMany({ where: { id: a.id, formatoManualId: null }, data: { formatoManualId: a.formatoId } });
    hechos += r.count;
  }
  if (hechos > 0) {
    await prisma.auditEntry.create({
      data: {
        user: "Sistema (script)",
        action: "COMPLETÓ FORMATO PROPIO DE CARGUES",
        entity: "Módulos de conciliación",
        detail: `${hechos} cargues confirmados quedaron con el formato propio con que se leyeron (el único del cliente en el módulo), según la auditoría de su confirmación.`,
      },
    });
  }
  console.log(`\n${hechos} de ${asignar.length} cargues completados.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
