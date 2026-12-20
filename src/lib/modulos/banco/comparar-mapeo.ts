// Banco de casos de patrones iniciales — puro, sin BD.
//
// Cada caso es un archivo real con el mapeo que terminó siendo correcto (el que se guardó después
// de corregirlo a mano). `npm run modulos:probar` corre el sugeridor sobre todos y compara campo
// por campo: así una mejora se mide, y se ve enseguida si arregló un archivo dañando otro.
//
// Los archivos y los mapeos viven en `outputs/banco-patrones/`, fuera de Git: son datos de clientes.
import { z } from "zod";
import { letraColumnaModulo } from "../perfil-modulo";

/** Marca de «este campo se deja sin mapear» en el banco. */
export const SIN_MAPEAR = "-";

export const CasoBancoSchema = z.object({
  id: z.string().min(1),
  modulo: z.enum(["INV", "AFI", "CAR", "CXP", "ING", "NOM"]),
  /** Ruta del archivo, relativa a la carpeta del banco. */
  archivo: z.string().min(1),
  /** Hoja correcta del libro. */
  hoja: z.string().min(1),
  /**
   * Campo → letras de Excel que se aceptan («G» o «G|F» si cualquiera vale; «-» = sin mapear).
   * Un campo que no se cita no se juzga.
   */
  columnas: z.record(z.string(), z.string().regex(/^(-|[A-Z]{1,3})(\|(-|[A-Z]{1,3}))*$/)),
  /** Total del archivo con el mapeo correcto. */
  total: z.number().optional(),
  /** Respuestas del mapeo que no son columnas y hacen falta para leer bien el archivo. */
  ajustes: z.record(z.string(), z.unknown()).optional(),
  nota: z.string().optional(),
});
export type CasoBanco = z.infer<typeof CasoBancoSchema>;

/** Un archivo que NO sirve para el módulo, con el motivo que el sistema debe dar (`archivo-apto.ts`). */
export const CasoNoAptoSchema = z.object({
  id: z.string().min(1),
  modulo: CasoBancoSchema.shape.modulo,
  archivo: z.string().min(1),
  motivo: z.enum(["balance", "sin_documento", "sin_nomina", "asiento", "movimientos", "contrapartidas"]),
  nota: z.string().optional(),
});

/** Número de columna (A = 1) de una letra de Excel. */
export function columnaDeLetra(letra: string): number {
  return [...letra.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
}

export type ErrorCampo = {
  rol: string;
  /** Letra que propone el sugeridor, o `SIN_MAPEAR`. */
  propuesta: string;
  /** Letras aceptadas, como están en el caso. */
  correcta: string;
};

export type ResultadoCaso = {
  id: string;
  modulo: string;
  campos: number;
  aciertos: number;
  errores: ErrorCampo[];
  hojaPropuesta: string | null;
  hojaCorrecta: boolean;
  /** Total leído con lo que propone el sistema, sin tocar nada. */
  total: number | null;
  totalEsperado: number | null;
  totalCuadra: boolean | null;
};

/** Diferencia que se tolera entre el total leído y el esperado (redondeos de Excel). */
export const TOLERANCIA_TOTAL = 1;

/** Letra real de Excel de una columna de la grilla (que puede empezar después de la A). */
export function letraEnExcel(columna: number, columnaInicial = 0): string {
  return columna >= 1 ? letraColumnaModulo(columna + columnaInicial) : SIN_MAPEAR;
}

/** Compara las columnas propuestas con las del caso, campo por campo. */
export function compararColumnas(
  correctas: Readonly<Record<string, string>>,
  propuestas: Readonly<Record<string, number>>,
  columnaInicial = 0,
): { campos: number; aciertos: number; errores: ErrorCampo[] } {
  const errores: ErrorCampo[] = [];
  const roles = Object.keys(correctas);
  for (const rol of roles) {
    const propuesta = letraEnExcel(propuestas[rol] ?? 0, columnaInicial);
    if (!correctas[rol].split("|").includes(propuesta)) errores.push({ rol, propuesta, correcta: correctas[rol] });
  }
  return { campos: roles.length, aciertos: roles.length - errores.length, errores };
}

export type ResumenModulo = { modulo: string; casos: number; sinCorregir: number; campos: number; aciertos: number; totales: number; totalesQueCuadran: number };

/** Aciertos por módulo, en el orden en que aparecen, y el total al final. */
export function resumirBanco(resultados: readonly ResultadoCaso[]): ResumenModulo[] {
  const vacio = (modulo: string): ResumenModulo => ({ modulo, casos: 0, sinCorregir: 0, campos: 0, aciertos: 0, totales: 0, totalesQueCuadran: 0 });
  const porModulo = new Map<string, ResumenModulo>();
  const total = vacio("TOTAL");
  for (const r of resultados) {
    const modulo = porModulo.get(r.modulo) ?? vacio(r.modulo);
    porModulo.set(r.modulo, modulo);
    for (const s of [modulo, total]) {
      s.casos++;
      if (r.errores.length === 0 && r.hojaCorrecta) s.sinCorregir++;
      s.campos += r.campos;
      s.aciertos += r.aciertos;
      if (r.totalCuadra != null) s.totales++;
      if (r.totalCuadra) s.totalesQueCuadran++;
    }
  }
  return [...porModulo.values(), total];
}

export type CambioCaso = { id: string; mejoras: string[]; retrocesos: string[] };

/** Qué cambió contra una medición anterior: campos, hoja y total, por caso. */
export function cambiosContra(anterior: readonly ResultadoCaso[], actual: readonly ResultadoCaso[]): CambioCaso[] {
  const previos = new Map(anterior.map((r) => [r.id, r]));
  const cambios: CambioCaso[] = [];
  for (const r of actual) {
    const previo = previos.get(r.id);
    if (!previo) continue;
    const malAntes = new Set(previo.errores.map((e) => e.rol));
    const malAhora = new Map(r.errores.map((e) => [e.rol, e]));
    const mejoras = [...malAntes].filter((rol) => !malAhora.has(rol));
    const retrocesos = [...malAhora.values()].filter((e) => !malAntes.has(e.rol)).map((e) => `${e.rol} (${e.propuesta}, debe ser ${e.correcta})`);
    if (!previo.hojaCorrecta && r.hojaCorrecta) mejoras.push("hoja");
    if (previo.hojaCorrecta && !r.hojaCorrecta) retrocesos.push(`hoja (${r.hojaPropuesta ?? "ninguna"})`);
    if (previo.totalCuadra === false && r.totalCuadra) mejoras.push("total");
    if (previo.totalCuadra && r.totalCuadra === false) retrocesos.push("total");
    if (mejoras.length || retrocesos.length) cambios.push({ id: r.id, mejoras, retrocesos });
  }
  return cambios;
}
