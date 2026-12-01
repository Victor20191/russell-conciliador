// ============================================================
// Diagnóstico previo a la migración `20261201120000_conceptos_nomina_capas` (Nómina: catálogo y
// memoria manual en dos capas; docs/nomina/catalogo-y-memoria-manual.md). SOLO LEE.
//
// Lista los conceptos de Nómina que hoy mezclan, en el mismo centro, filas de carga masiva con
// filas manuales o «del archivo». Al separar las capas, en esos conceptos rige solo lo manual: el
// informe dice qué cuentas Russell regían antes (todas) y cuáles después (solo las manuales), para
// revisarlos antes de desplegar.
//
// Ejecutar ANTES de la migración (.env apunta a PRODUCCIÓN):
//   npm run db:conceptos:capas
// ============================================================

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { conceptosConCapasMezcladas } from "../src/lib/modulos/nomina/memoria-capas";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  // Sin la columna `capa` (puede no existir todavía): solo lo que ya había.
  const filas = await prisma.consolidacionModuloCliente.findMany({
    where: { moduloCodigo: "NOM" },
    select: { clienteId: true, agruparPor: true, clasificador: true, agrupador: true, origen: true, cuenta4: true, cuenta6: true, cuentaCliente: true },
  });
  const clientes = new Map((await prisma.client.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  const porOrigen = new Map<string, number>();
  for (const f of filas) porOrigen.set(f.origen, (porOrigen.get(f.origen) ?? 0) + 1);

  console.log(`Memoria de Nómina: ${filas.length} filas · ${[...porOrigen].map(([o, n]) => `${o} ${n}`).join(" · ")}`);
  console.log(`A la capa del catálogo irán ${porOrigen.get("carga_masiva") ?? 0} filas; el resto, a la capa manual.\n`);

  const mezclados = conceptosConCapasMezcladas(filas);
  if (mezclados.length === 0) {
    console.log("Ningún concepto mezcla carga masiva y asignación manual en el mismo centro: la migración no cambia ningún cruce.");
    return;
  }
  console.log(`${mezclados.length} concepto(s) mezclan carga masiva y asignación manual en el mismo centro (rige lo manual):\n`);
  for (const m of mezclados.sort((a, b) => (clientes.get(a.clienteId) ?? "").localeCompare(clientes.get(b.clienteId) ?? "", "es"))) {
    const cambia = m.antes.join(",") !== m.despues.join(",");
    console.log(
      `- ${clientes.get(m.clienteId) ?? `Cliente ${m.clienteId}`} · ${m.clasificador}` +
        `${m.agruparPor !== "codigo" ? ` (por ${m.agruparPor === "cuenta" ? "cuenta" : "nombre"})` : ""}` +
        `${m.agrupador ? ` · centro ${m.agrupador}` : ""}` +
        ` · antes ${m.antes.join(", ") || "sin Russell"} → después ${m.despues.join(", ") || "sin Russell"}` +
        `${cambia ? "  [CAMBIA]" : ""}` +
        ` · catálogo ${m.catalogo.length} fila(s), manual ${m.manual.length}`,
    );
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
