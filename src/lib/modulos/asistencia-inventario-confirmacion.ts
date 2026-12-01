import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { TransactionClient } from "@/lib/concurrency";
import { leerAsistenciaInventario } from "./asistencia-inventario-estado";

/**
 * Cierra la asistencia de Inventarios en la MISMA transacción que confirma sus datos: comprueba
 * que lo confirmado es la lectura revisada, enlaza el cargue con el patrón con que se leyó y deja
 * la asistencia «confirmado». Nunca crea ni cambia un patrón: los patrones se crean solo en
 * «Patrones», y una lectura ajustada en la asistencia vale solo para este cargue.
 */
export async function confirmarAsistenciaInventario(tx: TransactionClient, entrada: {
  loteId: string;
  encabezadoId: number;
}): Promise<void> {
  const original = await tx.archivoOriginalModulo.findUnique({ where: { loteId: entrada.loteId } });
  if (!original || original.moduloCodigo !== "INV") return;
  if (original.asistenciaJson == null) return; // Cargues históricos y archivo manual mantienen su camino.
  const asistencia = leerAsistenciaInventario(original.asistenciaJson);
  if (!asistencia || asistencia.estado !== "borrador_preparado" || !asistencia.aplicado) {
    throw new Error("Resuelve la lectura pendiente y revisa el borrador antes de confirmar la carga.");
  }
  const lote = await tx.moduloImportacionLote.findUnique({ where: { loteId: entrada.loteId } });
  const revisionAplicada = (lote?.specJson as Record<string, unknown> | null)?.asistenciaRevision;
  if (original.estado !== "cargado" || original.encabezadoId !== entrada.encabezadoId
    || !lote || lote.clienteId !== original.clienteId || lote.moduloCodigo !== "INV"
    || original.revisionAsistencia !== asistencia.aplicado.revision
    || revisionAplicada !== asistencia.aplicado.revision) {
    throw new Error("La estructura del borrador cambió antes de confirmar la carga.");
  }
  const patronId = lote.patronVersionId ?? null;
  if (asistencia.aplicado.origen === "patron" && (patronId == null || patronId !== asistencia.aplicado.versionBaseId)) {
    throw new Error("El patrón aplicado no corresponde a la lectura confirmada. Revisa el borrador.");
  }
  if (!original.esAnexo && patronId != null) {
    await tx.moduloDatoEncabezado.update({ where: { id: entrada.encabezadoId }, data: {
      patronVersionId: patronId,
      patronCoincidencia: asistencia.aplicado.origen === "patron" ? lote.patronCoincidencia : null,
    } });
  }
  await tx.archivoOriginalModulo.update({ where: { id: original.id }, data: {
    asistenciaJson: JSON.parse(JSON.stringify({ ...asistencia, estado: "confirmado", patronAprendidoId: patronId })) as Prisma.InputJsonValue,
  } });
}
