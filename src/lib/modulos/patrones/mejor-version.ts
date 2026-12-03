// Cuál versión de patrón corresponde a un archivo, y dónde está su encabezado — puro.
//
// El archivo no dice en qué fila está su encabezado ni cuál de sus hojas es el auxiliar. Se
// prueba cada versión aplicable contra las primeras filas de cada hoja visible y gana la que sirve
// y reconoce más columnas del archivo (ver `mejorQue`); se devuelve aunque no alcance el umbral,
// para explicar por qué no se leyó. Un aplicativo puede tener varias versiones aprobadas a la vez
// (p. ej. Cartera por edades y por documento).
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { coincidenciaPatron, type ResultadoCoincidencia } from "./coincidencia";
import { normalizarRotulo } from "./rotulos";

/** Filas en que se busca el encabezado (SAP imprime un bloque técnico largo antes). */
export const FILAS_BUSQUEDA_ENCABEZADO_PATRON = 60;

export type EstadoVersionAplicable = "pendiente" | "validada_cliente" | "aprobada";

export type VersionCandidata = {
  id: number;
  version: number;
  estado: EstadoVersionAplicable;
  /** Solo las versiones migradas de un perfil: mientras están pendientes sirven a ese cliente. */
  clienteOrigenId: number | null;
  hoja: string;
  filaEncabezado: number;
  primeraFilaDatos: number;
  encabezado: readonly unknown[];
  spec: SpecModulo;
  /** Nota del administrador (versión del ERP, informe del que sale): ayuda a elegir entre versiones. */
  nota?: string | null;
  /** Columnas vacías con que empieza la hoja de la muestra: solo para nombrar columnas por su letra. */
  columnaInicial?: number;
  /** Qué trae el archivo, si el administrador lo declaró (`contenido-version.ts`). */
  contenidoDeclarado?: string | null;
  creadoEn?: Date;
};

export type UbicacionPatron = {
  version: VersionCandidata;
  hoja: string;
  /** Fila de la grilla compacta (1-based) donde está el encabezado en ESTE archivo. */
  filaEncabezado: number;
  encabezadoArchivo: readonly CeldaCruda[];
  coincidencia: ResultadoCoincidencia;
};

/** Las aprobadas, y las pendientes solo para el cliente del que salieron. */
export function versionesAplicables<T extends { estado: string; clienteOrigenId: number | null }>(
  versiones: readonly T[],
  clienteId: number,
): T[] {
  return versiones.filter((v) => v.estado === "aprobada" || ((v.estado === "pendiente" || v.estado === "validada_cliente") && v.clienteOrigenId === clienteId));
}

const celdasConDato = (fila: readonly unknown[]): number =>
  fila.reduce<number>((n, celda) => (celda != null && String(celda).trim() !== "" ? n + 1 : n), 0);

/** Hojas donde buscar: la elegida si existe; si no, las visibles (o todas, si todas están ocultas). */
function hojasCandidatas(hojas: readonly GridHoja[], hojaElegida: string | null | undefined): GridHoja[] {
  if (hojaElegida) {
    const elegida = hojas.find((h) => h.nombre === hojaElegida);
    if (elegida) return [elegida];
  }
  const visibles = hojas.filter((h) => !h.oculta);
  return visibles.length > 0 ? visibles : [...hojas];
}

type Opciones = {
  /** Hoja que nombró el usuario: solo se busca en ella. */
  hojaElegida?: string | null;
  /** Hoja que propone el contenido o la preferencia del cliente: desempata. */
  hojaPropuesta?: string | null;
  filasBusqueda?: number;
};

/** Cuántas columnas del ARCHIVO reconoce la versión por su rótulo. */
const columnasReconocidas = (u: UbicacionPatron): number => u.coincidencia.encontradas.length;

/** Peso de las columnas del ARCHIVO que la versión reconoce (las que lee pesan doble). */
const pesoReconocido = (u: UbicacionPatron): number =>
  u.coincidencia.encontradas.reduce((suma, columna) => suma + columna.peso, 0);

/**
 * ¿`a` es mejor candidata que `b`? En empate total se queda la primera encontrada.
 *
 * Una versión que sirve gana siempre a una que no (una con más % pero sin una columna
 * obligatoria no debe detener la carga). Entre las que sirven gana la que explica MÁS columnas
 * del archivo: las columnas de más no descuentan del %, así que un formato por edades cuyos
 * rótulos también trae el detallado coincidiría al 100 % con un archivo por documento. Se cuentan
 * las columnas, no su peso: si reconocen las mismas, gana la de mayor %, aunque la otra lea más de
 * ellas (una fórmula lee dos columnas donde otra versión lee una).
 */
function mejorQue(a: UbicacionPatron, b: UbicacionPatron, hojaPropuesta: string | null): boolean {
  const criterios: [number, number][] = [
    [Number(a.coincidencia.elegible), Number(b.coincidencia.elegible)],
    [columnasReconocidas(a), columnasReconocidas(b)],
    [a.coincidencia.porcentaje, b.coincidencia.porcentaje],
    [pesoReconocido(a), pesoReconocido(b)],
    [Number(a.version.estado === "validada_cliente"), Number(b.version.estado === "validada_cliente")],
    [Number(a.version.estado === "aprobada"), Number(b.version.estado === "aprobada")],
    [Number(a.hoja === hojaPropuesta), Number(b.hoja === hojaPropuesta)],
    [
      Number(normalizarRotulo(a.hoja) === normalizarRotulo(a.version.hoja)),
      Number(normalizarRotulo(b.hoja) === normalizarRotulo(b.version.hoja)),
    ],
    [a.version.version, b.version.version],
  ];
  for (const [x, y] of criterios) if (x !== y) return x > y;
  return false;
}

export function mejorVersion(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  versiones: readonly VersionCandidata[],
  opciones: Opciones = {},
): UbicacionPatron | null {
  const limite = opciones.filasBusqueda ?? FILAS_BUSQUEDA_ENCABEZADO_PATRON;
  const propuesta = opciones.hojaPropuesta ?? null;
  let mejor: UbicacionPatron | null = null;
  for (const hoja of hojasCandidatas(hojas, opciones.hojaElegida)) {
    const filas = hoja.filas.slice(0, limite);
    for (let i = 0; i < filas.length; i++) {
      const fila = filas[i] ?? [];
      const celdas = celdasConDato(fila);
      if (celdas < 1) continue;
      for (const version of versiones) {
        // Reportes de impresión en una columna: la gramática completa se valida después,
        // sobre todas las filas. Los patrones tabulares conservan su mínimo histórico.
        if (celdas < 2 && !(descriptor.codigo === "INV" && version.spec.lecturaEstructurada)) continue;
        const candidata: UbicacionPatron = {
          version,
          hoja: hoja.nombre,
          filaEncabezado: i + 1,
          encabezadoArchivo: fila,
          coincidencia: coincidenciaPatron(descriptor, { encabezado: version.encabezado, spec: version.spec }, fila),
        };
        if (!mejor || mejorQue(candidata, mejor, propuesta)) mejor = candidata;
      }
    }
  }
  return mejor;
}

/**
 * Cada versión con su mejor ubicación en el archivo, de la que se propone a la última: el mismo
 * orden de `mejorVersion`, así que la primera es la que ella elegiría. Sirve para mostrar entre
 * qué versiones se puede elegir cuando el archivo coincide con varias.
 */
export function coincidenciasPorVersion(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  versiones: readonly VersionCandidata[],
  opciones: Opciones = {},
): UbicacionPatron[] {
  const propuesta = opciones.hojaPropuesta ?? null;
  const porVersion = versiones.flatMap((version) => {
    const ubicacion = mejorVersion(descriptor, hojas, [version], opciones);
    return ubicacion ? [ubicacion] : [];
  });
  return porVersion.sort((a, b) => (mejorQue(a, b, propuesta) ? -1 : mejorQue(b, a, propuesta) ? 1 : 0));
}

/**
 * Por qué se propone `a` antes que `b`, en palabras del modal: el primer criterio de `mejorQue`
 * en que se diferencian.
 */
export function motivoPropuesta(a: UbicacionPatron, b: UbicacionPatron): string {
  if (columnasReconocidas(a) !== columnasReconocidas(b)) return "reconoce más columnas del archivo";
  if (a.coincidencia.porcentaje !== b.coincidencia.porcentaje) return "tiene mayor coincidencia";
  if (pesoReconocido(a) !== pesoReconocido(b)) return "lee más columnas del archivo";
  if (a.version.estado !== b.version.estado) {
    return a.version.estado === "validada_cliente" ? "es la versión de este cliente" : "está aprobada";
  }
  if (a.hoja !== b.hoja) return "está en la hoja propuesta para el archivo";
  return "es la más reciente";
}
