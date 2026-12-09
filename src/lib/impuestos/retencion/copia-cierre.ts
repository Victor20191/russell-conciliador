import { createHash } from "node:crypto";
import type { CruceRetencionVista } from "./cruce";
import { marcasDesdeAntigua, type MarcaAntigua } from "./marcas";
import type { FilaOportunidad } from "./oportunidad";
import type { ResultadoPagos } from "./pagos";
import type { PeriodoRevision } from "./periodos-revision";

/**
 * Copia congelada de una revisión de Retención en la fuente en firme (pura). Guarda el resultado
 * completo tal como se evaluó al cerrar —períodos con sus formularios vigentes, cruce contable con
 * todos los terceros y sus marcas, oportunidad y pagos efectuados— en
 * `conciliacion_modulo_cierre.copia_congelada`. Mientras la revisión esté en firme la pantalla y el
 * Excel leen esta copia: una corrección del mismo año importada después (desde la revisión del
 * cierre, por ejemplo) no cambia lo que quedó en firme.
 */

export type CopiaRetencionV1 = {
  /** El `slug` del impuesto: «retencion» o «iva». */
  tipo: "retencion" | "iva" | "rst";
  version: 1;
  tomadaEn: string;
  periodos: PeriodoRevision[];
  cruce: CruceRetencionVista;
  oportunidad: FilaOportunidad[];
  pagos: ResultadoPagos;
  /** SHA-256 del contenido (sin la fecha): la auditoría del cierre la cita. */
  huella: string;
};

type Contenido = Pick<CopiaRetencionV1, "periodos" | "cruce" | "oportunidad" | "pagos">;

const huellaDe = (c: Contenido) => createHash("sha256").update(JSON.stringify([c.periodos, c.cruce, c.oportunidad, c.pagos])).digest("hex");

export function construirCopiaRetencion(c: Contenido & { tomadaEn: Date; tipo?: CopiaRetencionV1["tipo"] }): CopiaRetencionV1 {
  const contenido = { periodos: c.periodos, cruce: c.cruce, oportunidad: c.oportunidad, pagos: c.pagos };
  return { tipo: c.tipo ?? "retencion", version: 1, tomadaEn: c.tomadaEn.toISOString(), ...contenido, huella: huellaDe(contenido) };
}

/** La copia guardada, o null si no es una copia válida del impuesto (falta, es de otro o la alteraron). */
export function leerCopiaRetencion(valor: unknown, tipo: CopiaRetencionV1["tipo"] = "retencion"): CopiaRetencionV1 | null {
  if (!valor || typeof valor !== "object") return null;
  const c = valor as Partial<CopiaRetencionV1>;
  if (c.tipo !== tipo || c.version !== 1 || !Array.isArray(c.periodos) || !Array.isArray(c.oportunidad) || !c.cruce || !c.pagos || typeof c.huella !== "string") return null;
  const copia = c as CopiaRetencionV1;
  return huellaDe(copia) === copia.huella ? conMarcasDeHoy(copia) : null;
}

/**
 * Las copias anteriores a las marcas con monto (9/Dic/2026) traen en cada fila del cruce y de Pagos
 * una sola `marca` con `vigente`, y `marcaSaldoInicial` en el cruce: se leen en la forma de hoy
 * (`marcas`, `explicado`, `porExplicar`, `explicada`) con el mismo resultado. La huella ya se
 * verificó sobre lo guardado.
 */
function conMarcasDeHoy(copia: CopiaRetencionV1): CopiaRetencionV1 {
  type Antigua = { marca?: MarcaAntigua; marcas?: unknown };
  const convertir = <F extends { diferencia: number }>(f: F): F => {
    const a = f as F & Antigua;
    if (Array.isArray(a.marcas)) return f;
    const { marca, ...resto } = a;
    return { ...resto, ...marcasDesdeAntigua(f.diferencia, marca) } as unknown as F;
  };
  const pagos = { ...copia.pagos, filas: copia.pagos.filas.map(convertir) };
  if (copia.cruce.estado !== "listo") return { ...copia, pagos };
  const r = copia.cruce.resultado as typeof copia.cruce.resultado & { marcaSaldoInicial?: MarcaAntigua };
  const { marcaSaldoInicial, ...resultado } = r;
  const marcasSaldoInicial = resultado.marcasSaldoInicial ?? (marcaSaldoInicial !== undefined ? marcasDesdeAntigua(resultado.saldoInicial?.monto ?? 0, marcaSaldoInicial) : undefined);
  return {
    ...copia,
    pagos,
    cruce: {
      ...copia.cruce,
      resultado: {
        ...resultado,
        grupos: resultado.grupos.map((g) => ({ ...g, filas: g.filas.map(convertir) })),
        ...(marcasSaldoInicial !== undefined ? { marcasSaldoInicial } : {}),
      },
    },
  };
}
