import "server-only";
import prisma from "@/lib/prisma";
import type { MarcaGuardada } from "./marcas";

/**
 * Las marcas de una revisión de impuestos (tabla de marcas de los módulos, con el código del
 * impuesto y el período de la revisión) de una dimensión: `cuenta4` (filas del cruce contable,
 * la clave en `cuenta4`) o `control` (meses de Pagos y de Oportunidad y los saldos restados, la
 * clave en `clave`). Trae el monto, los soportes y las otras filas donde se usa cada marca.
 */
export async function cargarMarcasImpuesto(where: { clienteId: number; moduloCodigo: string; periodo: string; dimension: "cuenta4" | "control" }): Promise<MarcaGuardada[]> {
  const filas = await prisma.marcaCruceModulo.findMany({
    where,
    orderBy: { numero: "asc" },
    include: {
      adjuntos: { select: { id: true, nombreArchivo: true, tipoContenido: true, tamanoBytes: true }, orderBy: { id: "asc" } },
      renglonesCompartidos: { where: { dimension: where.dimension }, select: { renglon: true, monto: true, diferencia: true } },
    },
  });
  return filas.flatMap((m): MarcaGuardada[] => {
    const clave = where.dimension === "cuenta4" ? m.cuenta4 : m.clave;
    if (!clave) return [];
    return [
      {
        clave,
        numero: m.numero,
        nota: m.nota,
        referenciaAnexo: m.referenciaAnexo,
        diferencia: Number(m.diferencia),
        monto: m.monto == null ? null : Number(m.monto),
        marcadoPor: m.marcadoPor,
        marcadoEn: m.marcadoEn.toISOString(),
        soportes: m.adjuntos,
        ...(m.renglonesCompartidos.length
          ? { compartidaEn: m.renglonesCompartidos.map((r) => ({ clave: r.renglon, monto: Number(r.monto), diferencia: Number(r.diferencia) })) }
          : {}),
      },
    ];
  });
}
