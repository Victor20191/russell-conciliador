// «CORREGIR LECTURA» de un borrador de módulo (Cartera, CxP, Ingresos, Activos fijos, Nómina).
// Puro, sin BD.
//
// Cuando el mapeo quedó mal, el borrador no se descarta para empezar de cero: se vuelve a abrir la
// carga con el mismo original (que el borrador ya conservó), el mismo cliente, período y
// aplicativo, las mismas respuestas y, si se leyó sin patrón o con formato propio, el mismo mapeo.
// Al leer de nuevo, el borrador nuevo reemplaza al anterior en la misma transacción.
//
// Para eso cada lectura deja en el spec del lote (`correccion`) con qué se leyó. Los borradores
// leídos antes de esto no lo tienen: se recupera lo que el spec del lote sí guarda.
import * as z from "zod";
import { SpecModuloSchema, type SpecModulo } from "./extraccion/esquema";
import type { RespuestasCarga } from "./mapeo-de-carga";
import { leerContenidoDeLote } from "./ingresos/contenido-archivo";
import { leerContenidoActivosDeLote } from "./activos/contenido-archivo";
import { leerAgruparPorDeLote } from "./nomina/agrupar-por";

const RespuestasSchema = z.object({
  fechaCorte: z.string().nullish(),
  trmCierre: z.number().nullish(),
  total: z.object({ trae: z.boolean().nullable(), columna: z.number().optional(), fila: z.number().optional() }).nullish(),
  celdaTotal: z.string().nullish(),
  subtotalesFila: z.number().nullish(),
  pie: z.union([
    z.object({ trae: z.literal("auto") }),
    z.object({ trae: z.literal(false) }),
    z.object({ trae: z.literal(true), columna: z.number(), fila: z.number() }),
  ]).nullish(),
  celdaPie: z.string().nullish(),
  clasificador: z.object({ columna: z.number(), modo: z.string().nullish() }).nullish(),
  separarAgrupador: z.boolean().nullish(),
  excluirCodigos: z.boolean().nullish(),
  agruparPor: z.string().nullish(),
  contenidoArchivo: z.string().nullish(),
  signoNotasCredito: z.string().nullish(),
  signoVentas: z.string().nullish(),
  contenidoActivos: z.string().nullish(),
  periodo: z.string().nullish(),
});

const LecturaParaCorregirSchema = z.object({
  /** El aplicativo con que se leyó. */
  erpId: z.number().int().positive(),
  hoja: z.string(),
  /** Lectura configurada en la carga (sin patrón, o con las columnas del patrón ajustadas). */
  configurada: z.boolean(),
  /** Formato propio: «No usar este formato». */
  sinFormatoManual: z.boolean(),
  /** El mapeo del modal antes de las respuestas de la carga; `null` si se leyó con patrón. */
  spec: SpecModuloSchema.nullable(),
  respuestas: RespuestasSchema,
});
export type LecturaParaCorregir = z.infer<typeof LecturaParaCorregirSchema>;

/**
 * Lo que `leerDatosModulo` guarda en el spec del lote, ya en forma de JSON. Nunca impide leer: si
 * algo no encaja, el borrador queda sin esos datos y «Corregir lectura» recupera lo que puede.
 */
export function lecturaParaCorregir(datos: LecturaParaCorregir): LecturaParaCorregir | undefined {
  const parsed = LecturaParaCorregirSchema.safeParse(JSON.parse(JSON.stringify(datos)));
  return parsed.success ? parsed.data : undefined;
}

/** Claves del spec del lote que son de ESE cargue, no del mapeo: no vuelven al editor. */
const CLAVES_DEL_LOTE = [
  "reconciliacion",
  "detalleValor",
  "signoContenido",
  "propuestaPatron",
  "propuestaPatronMotivo",
  "propuestaFormatoManual",
  "correccion",
  "agruparPor",
  "asistenciaRevision",
] as const;

/** Lo que la carga necesita para abrirse como quedó el borrador. */
export type DatosCorreccion = {
  /** `null`: el borrador es anterior y no guardó el aplicativo; se busca por su nombre. */
  erpId: number | null;
  hoja: string | null;
  configurada: boolean;
  sinFormatoManual: boolean;
  spec: SpecModulo | null;
  respuestas: RespuestasCarga;
  /** El borrador es anterior a «Corregir lectura»: algunas respuestas hay que darlas otra vez. */
  parcial: boolean;
};

/**
 * Con qué se leyó un borrador. `conPatron`: el lote tiene versión de patrón. Del spec del lote
 * manda siempre «Agrupar por» (se puede cambiar en el borrador) sobre lo que se respondió al leer.
 */
export function datosCorreccionDeLote(specJson: unknown, conPatron: boolean): DatosCorreccion {
  const lote = specJson != null && typeof specJson === "object" ? (specJson as Record<string, unknown>) : {};
  const agruparPor = leerAgruparPorDeLote(specJson);
  const guardada = LecturaParaCorregirSchema.safeParse(lote.correccion);
  if (guardada.success) {
    const g = guardada.data;
    return {
      erpId: g.erpId,
      hoja: g.hoja,
      configurada: g.configurada,
      sinFormatoManual: g.sinFormatoManual,
      spec: g.spec,
      respuestas: { ...g.respuestas, ...(agruparPor ? { agruparPor } : {}) } as RespuestasCarga,
      parcial: false,
    };
  }
  // Borrador anterior: el mapeo es el del lote (con las respuestas ya aplicadas) y de las
  // respuestas solo se sabe lo que dejó escrito.
  const crudo = Object.fromEntries(Object.entries(lote).filter(([k]) => !(CLAVES_DEL_LOTE as readonly string[]).includes(k)));
  const spec = SpecModuloSchema.safeParse(crudo);
  const contenido = leerContenidoDeLote(specJson);
  const s = spec.success ? spec.data : null;
  return {
    erpId: null,
    hoja: s?.hoja ?? null,
    configurada: false,
    sinFormatoManual: false,
    spec: conPatron ? null : s,
    respuestas: {
      fechaCorte: s?.fechaCorte ?? null,
      trmCierre: s?.trmCierre ?? null,
      total: s?.subtotalesFila != null && (s.subtotalesColumna ?? 0) >= 1
        ? { trae: true, columna: s.subtotalesColumna, fila: s.subtotalesFila }
        : null,
      agruparPor,
      contenidoArchivo: contenido?.contenido ?? null,
      signoNotasCredito: contenido?.declarado ?? null,
      signoVentas: contenido?.ventas ?? null,
      contenidoActivos: leerContenidoActivosDeLote(specJson),
    },
    parcial: true,
  };
}
