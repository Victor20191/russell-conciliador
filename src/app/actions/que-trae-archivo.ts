"use server";

// «Declarar qué trae» un archivo que ya está cargado (lista de cargues): facturas, notas crédito…,
// costo y depreciación, o el tipo de formato. Es un rótulo para reconocerlo: no cambia filas, signos ni
// totales, y no puede contradecir cómo quedaron cargadas sus filas. Lo que se respondió al cargarlo no
// se cambia aquí: con eso se leyó el archivo.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { logAudit } from "@/lib/audit";
import { documentoConciliacion } from "@/lib/auditoria/documento-auditoria";
import { exigirPeriodoAbierto, respuestaPeriodoEnFirme } from "@/lib/conciliacion/verificar-bloqueo";
import { tomarCandadoTransaccion, transaccionSerializable, type TransactionClient } from "@/lib/concurrency";
import { getCurrentUser } from "@/lib/dal";
import type { ActionState } from "@/lib/definitions";
import { mensajeErrorBD } from "@/lib/errores";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { declararQueTrae, entradaDeArchivo, leerQueTrae, opcionesDeclarables, opcionesQueTrae, queTraeDelCargue, type OpcionDeclarable } from "@/lib/modulos/que-trae";
import { archivosMedidos } from "@/lib/modulos/que-trae-servidor";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";

const OPERACION = "declarar qué trae un archivo del cargue";
const TIMEOUT_MS = 60_000;

/** Rechazo de una regla: su mensaje ya le dice al usuario qué pasa. */
class ErrorQueTrae extends Error {}

const ArchivoSchema = z.object({
  encabezadoId: z.number().int().positive(),
  /** El lote del archivo; null = el principal de un cargue que no guardó el suyo. */
  loteId: z.string().min(1).max(200).nullable(),
});
const DeclararSchema = ArchivoSchema.extend({ contenido: z.string().min(1).max(40) });

/** El cargue, el permiso sobre su cliente y que el módulo diga qué trae cada archivo. */
async function contexto(encabezadoId: number) {
  const permiso = await authorizePermiso("modulos_datos:editar");
  if (!permiso.ok) return { ok: false as const, message: permiso.message };
  const cargue = await prisma.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { id: true, clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true },
  });
  if (!cargue) return { ok: false as const, message: "Ese cargue ya no existe." };
  const alcance = await authorizePermiso("modulos_datos:editar", { clientId: cargue.clienteId });
  if (!alcance.ok) return { ok: false as const, message: alcance.message };
  const descriptor = descriptorModulo(cargue.moduloCodigo);
  if (!descriptor || opcionesQueTrae(descriptor).length === 0) return { ok: false as const, message: "Este módulo no pregunta qué trae el archivo." };
  return { ok: true as const, cargue, descriptor };
}

type Contexto = Extract<Awaited<ReturnType<typeof contexto>>, { ok: true }>;

/** El archivo pedido, con lo que dicen sus filas y lo que ya tenía guardado. */
async function archivoPedido(db: Pick<TransactionClient, "moduloDatoEncabezado" | "moduloDatoDetalle">, { cargue, descriptor }: Contexto, loteId: string | null) {
  const actual = await db.moduloDatoEncabezado.findUnique({
    where: { id: cargue.id },
    select: { id: true, version: true, filas: true, total: true, loteId: true, archivoNombre: true, observaciones: true, contenidoArchivos: true, formatosCartera: true, esOficial: true, estaCongelado: true },
  });
  if (!actual) throw new ErrorQueTrae("Ese cargue ya no existe.");
  if (!actual.esOficial || actual.estaCongelado) throw new ErrorQueTrae("Solo se declara qué trae un archivo en la versión vigente del período.");
  const archivos = await archivosMedidos(db, descriptor, { ...actual, total: Number(actual.total) });
  if (!archivos) throw new ErrorQueTrae("No se pudo establecer con certeza qué filas son de cada archivo del cargue, así que no se declaró nada.");
  const indice = archivos.findIndex((a) => a.loteId === loteId && (loteId != null || !a.esAnexo));
  if (indice < 0) throw new ErrorQueTrae("El cargue cambió desde que abriste la pantalla. Actualízala y vuelve a intentarlo.");
  const lista = leerQueTrae(descriptor, actual.contenidoArchivos);
  const guardada = entradaDeArchivo(lista, archivos[indice]);
  const rotulo = queTraeDelCargue(descriptor, actual).find((q) => !q.previo && q.loteId === loteId)?.rotulo;
  if (rotulo && !rotulo.posterior) {
    throw new ErrorQueTrae(`Lo que trae este archivo se registró al cargarlo («${rotulo.texto}») y con eso se leyó. Para cambiarlo hay que volver a cargarlo.`);
  }
  return { version: actual.version, archivos, indice, lista, guardada };
}

export type OpcionesQueTraeArchivo = ActionState & { opciones?: OpcionDeclarable[]; actual?: string | null; sugerida?: string | null };

/** Lo que se puede declarar de ese archivo, según cómo quedaron cargadas sus filas. */
export async function consultarQueTraeArchivo(input: z.input<typeof ArchivoSchema>): Promise<OpcionesQueTraeArchivo> {
  const parsed = ArchivoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Selecciona de nuevo el archivo." };
  const ctx = await contexto(parsed.data.encabezadoId);
  if (!ctx.ok) return ctx;
  try {
    const { archivos, indice, guardada } = await archivoPedido(prisma, ctx, parsed.data.loteId);
    return { ok: true, ...opcionesDeclarables(ctx.descriptor, archivos[indice].hechos), actual: guardada?.contenido ?? null };
  } catch (e) {
    if (e instanceof ErrorQueTrae) return { ok: false, message: e.message };
    return { ok: false, message: mensajeErrorBD("consultarQueTraeArchivo", e) };
  }
}

export async function declararQueTraeArchivo(input: z.input<typeof DeclararSchema>): Promise<ActionState> {
  const parsed = DeclararSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Indica qué trae el archivo." };
  const { encabezadoId, loteId, contenido } = parsed.data;
  const ctx = await contexto(encabezadoId);
  if (!ctx.ok) return ctx;
  const { cargue, descriptor } = ctx;

  try {
    const user = await getCurrentUser();
    const resultado = await transaccionSerializable(async (tx) => {
      // El mismo candado con que se agrega o se retira un archivo: los tres cambian la lista del cargue.
      await tomarCandadoTransaccion(tx, `modulo-cargue:${cargue.clienteId}:${cargue.moduloCodigo}:${cargue.periodo}`);
      await exigirPeriodoAbierto(tx, cargue, { operacion: OPERACION, enTransaccion: true });
      const { version, archivos, indice, lista, guardada } = await archivoPedido(tx, ctx, loteId);
      const archivo = archivos[indice];
      const opcion = opcionesDeclarables(descriptor, archivo.hechos).opciones.find((o) => o.id === contenido);
      if (!opcion) throw new ErrorQueTrae("Indica qué trae el archivo.");
      if (opcion.motivo) throw new ErrorQueTrae(opcion.motivo);
      const nueva = declararQueTrae(lista, archivos, indice, contenido, { por: user?.name ?? null, en: new Date().toISOString() });
      await tx.moduloDatoEncabezado.update({
        where: { id: cargue.id },
        data: { contenidoArchivos: nueva as unknown as Prisma.InputJsonValue },
      });
      const antes = opcionesQueTrae(descriptor).find((o) => o.id === guardada?.contenido)?.rotulo ?? null;
      return { version, archivo: archivo.archivo, rotulo: opcion.rotulo, antes };
    }, { timeoutMs: TIMEOUT_MS });

    await logAudit({
      user: user?.name ?? "Sistema",
      action: "DECLARÓ QUÉ TRAE UN ARCHIVO DE UN CARGUE",
      entity: cargue.nombreCliente,
      detail: `${cargue.moduloCodigo} · ${cargue.periodo} · v${resultado.version} · «${resultado.archivo}» · ${resultado.rotulo}${resultado.antes && resultado.antes !== resultado.rotulo ? ` (antes: ${resultado.antes})` : ""} · no cambia filas ni totales`,
      clientId: cargue.clienteId,
      documento: documentoConciliacion(cargue),
    });
    const ruta = `/modulos/${cargue.moduloCodigo.toLowerCase()}`;
    revalidatePath(ruta);
    revalidatePath(`${ruta}/${cargue.id}`);
    return { ok: true, message: `«${resultado.archivo}» quedó declarado como ${resultado.rotulo.toLocaleLowerCase("es")}.` };
  } catch (e) {
    if (e instanceof ErrorQueTrae) return { ok: false, message: e.message };
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: cargue.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("declararQueTraeArchivo", e) };
  }
}
