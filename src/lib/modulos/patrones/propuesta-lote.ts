// Formato propuesto como patrón desde un cargue — puro, sin BD. HISTÓRICO.
//
// Hasta el 1/Dic/2026, un cargue cuyo aplicativo no tenía patrón podía configurar la lectura en el
// modal y, al confirmar, guardarla como versión `validada_cliente`; `leerDatosModulo` dejaba en el
// spec del lote lo que se guardaría (`propuestaPatron`). Ya no: los patrones se crean solo en
// «Patrones» y la carga no escribe la propuesta. Se conserva la lectura para los borradores y
// cargues de entonces (cómo se leyeron, con qué aplicativo se corrigen).
import * as z from "zod";
import { SpecModuloSchema } from "../extraccion/esquema";

export const PropuestaPatronLoteSchema = z.object({
  version: z.literal(1),
  erpId: z.number().int().positive(),
  encabezado: z.array(z.string()),
  spec: SpecModuloSchema,
  /** Columnas vacías con que empieza la hoja del archivo (`GridHoja.columnaInicial`). */
  columnaInicial: z.number().int().min(0).optional(),
  /** Filas de Excel (contando las vacías) del encabezado y de la primera fila de datos del archivo. */
  filaEncabezadoExcel: z.number().int().positive().optional(),
  primeraFilaDatosExcel: z.number().int().positive().optional(),
});
export type PropuestaPatronLote = z.infer<typeof PropuestaPatronLoteSchema>;

/** La propuesta guardada en el spec del lote, o `null` si el cargue no la tiene (o no es válida). */
export function leerPropuestaPatronDeLote(specJson: unknown): PropuestaPatronLote | null {
  if (!specJson || typeof specJson !== "object") return null;
  const parsed = PropuestaPatronLoteSchema.safeParse((specJson as Record<string, unknown>).propuestaPatron);
  return parsed.success ? parsed.data : null;
}
