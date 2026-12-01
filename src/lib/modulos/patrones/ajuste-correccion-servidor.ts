import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { tomarCandadoTransaccion, type TransactionClient } from "@/lib/concurrency";
import type { SpecModulo } from "../extraccion/esquema";
import { motivoNoModificable, type DestinoAjuste } from "./ajuste-correccion";
import { siguienteVersionPatron } from "./version";

/** Un ajuste de «Corregir lectura» que no se pudo guardar en el patrón: su mensaje es para el usuario. */
export class ErrorAjustePatron extends Error {}

/** Lo que la lectura dejó listo para guardar en el patrón (ya validado antes de la transacción). */
export type AjusteParaPatron = {
  destino: Exclude<DestinoAjuste, "lectura">;
  /** La versión cuyas columnas se ajustaron. */
  base: { id: number; version: number };
  /** Versión nueva: además deja inactiva la de partida. */
  desactivarAnterior: boolean;
  /** El mapeo reutilizable (`normalizarSpecModulo`) y los rótulos crudos del encabezado de ESTE archivo. */
  spec: SpecModulo;
  encabezado: string[];
  columnaInicial: number;
  filaEncabezadoExcel: number | null;
  primeraFilaDatosExcel: number | null;
};

export type AjusteGuardado = {
  id: number;
  version: number;
  accion: "creó" | "modificó";
  /** Versión que se desactivó al crear la nueva. */
  desactivada: { version: number; estado: string } | null;
};

/**
 * Guarda en el patrón el ajuste de columnas de una corrección, DENTRO de la transacción que crea el
 * borrador corregido (se guardan o revierten juntos). Versión nueva: nace pendiente, sirve solo a
 * este cliente hasta que se apruebe, y su muestra sale del original de esta lectura (la genera quien
 * llama, después de responder). Modificar: solo una versión pendiente de este cliente; su muestra
 * pasa a ser también una copia de este original.
 */
export async function guardarAjusteEnPatron(tx: TransactionClient, entrada: {
  moduloCodigo: string;
  erpId: number;
  clienteId: number;
  clienteNombre: string;
  /** La recepción de esta lectura: su original queda como origen de la versión. */
  loteId: string;
  ajuste: AjusteParaPatron;
  nota: string;
  usuario: { id: number | null; nombre: string | null };
}): Promise<AjusteGuardado> {
  const { ajuste, moduloCodigo, erpId } = entrada;
  const original = await tx.archivoOriginalModulo.findUnique({ where: { loteId: entrada.loteId }, select: { id: true, clienteId: true } });
  if (!original || original.clienteId !== entrada.clienteId) throw new ErrorAjustePatron("No se encontró el original de esta lectura; el patrón no cambió.");
  // Mismo candado que crear una versión desde «Patrones»: numeración sin choques.
  await tomarCandadoTransaccion(tx, `patron-archivo:${erpId}:${moduloCodigo}`);
  const base = await tx.versionPatronArchivoModulo.findUnique({ where: { id: ajuste.base.id } });
  if (!base || base.erpId !== erpId || base.moduloCodigo !== moduloCodigo) {
    throw new ErrorAjustePatron("La versión del patrón ya no existe; vuelve a abrir «Corregir lectura».");
  }
  const ahora = new Date();
  const mapeo = {
    hoja: ajuste.spec.hoja,
    filaEncabezado: ajuste.spec.filaEncabezado,
    primeraFilaDatos: ajuste.spec.primeraFilaDatos,
    columnaInicial: ajuste.columnaInicial,
    filaEncabezadoExcel: ajuste.filaEncabezadoExcel,
    primeraFilaDatosExcel: ajuste.primeraFilaDatosExcel,
    specJson: ajuste.spec as Prisma.InputJsonValue,
    encabezadoJson: ajuste.encabezado,
    archivoOrigenId: original.id,
  };

  if (ajuste.destino === "modificar_version") {
    const motivo = motivoNoModificable(base);
    if (motivo) throw new ErrorAjustePatron(motivo);
    if (base.clienteOrigenId !== entrada.clienteId) throw new ErrorAjustePatron("La versión pendiente es de otro cliente: crea una versión nueva.");
    const actualizada = await tx.versionPatronArchivoModulo.updateMany({
      where: { id: base.id, estado: "pendiente", actualizadoEn: base.actualizadoEn },
      data: { ...mapeo, vecesUsado: { increment: 1 }, ultimoUsoEn: ahora },
    });
    if (actualizada.count !== 1) throw new ErrorAjustePatron("La versión cambió mientras se corregía la lectura; vuelve a intentarlo.");
    return { id: base.id, version: base.version, accion: "modificó", desactivada: null };
  }

  const numeros = await tx.versionPatronArchivoModulo.findMany({ where: { erpId, moduloCodigo }, select: { version: true } });
  const creada = await tx.versionPatronArchivoModulo.create({
    data: {
      erpId, moduloCodigo, version: siguienteVersionPatron(numeros.map((v) => v.version)),
      estado: "pendiente", clienteOrigenId: entrada.clienteId, clienteOrigenNombre: entrada.clienteNombre,
      versionBaseId: base.id, nota: entrada.nota, ...mapeo,
      creadoPor: entrada.usuario.nombre, creadoPorId: entrada.usuario.id,
      vecesUsado: 1, ultimoUsoEn: ahora,
    },
    select: { id: true, version: true },
  });
  let desactivada: AjusteGuardado["desactivada"] = null;
  if (ajuste.desactivarAnterior && base.estado !== "inactiva") {
    const r = await tx.versionPatronArchivoModulo.updateMany({
      where: { id: base.id, estado: base.estado, actualizadoEn: base.actualizadoEn },
      data: { estado: "inactiva" },
    });
    if (r.count !== 1) throw new ErrorAjustePatron("La versión de partida cambió mientras se corregía la lectura; vuelve a intentarlo.");
    desactivada = { version: base.version, estado: base.estado };
  }
  return { id: creada.id, version: creada.version, accion: "creó", desactivada };
}
