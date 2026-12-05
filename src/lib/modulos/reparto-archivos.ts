// QUÉ FILAS SON DE CADA ARCHIVO de un cargue armado con varios, y cómo queda el cargue al retirar uno.
//
// El detalle no guarda de qué archivo salió cada fila, pero su numeración lo dice: las del principal
// conservan la suya y cada archivo agregado recibe un tramo corrido después del último número que ya
// existía (`remapFilas`). Como la línea «Anexo: … (+N ítems)» dice cuántas aportó cada uno, los tramos
// se reconstruyen contando desde el final; lo que sobra es del principal. Si los números no cuadran
// con lo que guardó el cargue, no se afirma nada: ni se muestra el total ni se deja retirar.
//
// Puro, sin BD: lo usan el listado de cargues y la acción que retira un archivo.
import type { AnexoDeCargue } from "./archivos-carga";
import type { ContenidoArchivoCargue } from "./ingresos/contenido-archivo";
import { TOLERANCIA_CONTROL } from "./subtotales";

const redondear = (v: number): number => Math.round(v * 100) / 100 + 0 || 0;

/** Un archivo del cargue y las posiciones (desde 1) de sus filas imputables, ordenadas por número. */
export type TramoArchivo = { esAnexo: boolean; loteId: string | null; filas: number; desde: number; hasta: number };

/**
 * Los tramos del cargue: el principal primero y los agregados en el orden en que se agregaron.
 * `null` si los agregados suman tanto o más que el cargue entero (no queda nada para el principal).
 */
export function tramosDelCargue(
  filasCargue: number,
  loteIdPrincipal: string | null,
  anexos: readonly Pick<AnexoDeCargue, "items" | "loteId">[],
): TramoArchivo[] | null {
  const filasPrincipal = filasCargue - anexos.reduce((s, a) => s + a.items, 0);
  if (filasPrincipal < 1 || anexos.some((a) => a.items < 1)) return null;
  const tramos: TramoArchivo[] = [{ esAnexo: false, loteId: loteIdPrincipal, filas: filasPrincipal, desde: 1, hasta: filasPrincipal }];
  let ultima = filasPrincipal;
  for (const a of anexos) {
    tramos.push({ esAnexo: true, loteId: a.loteId, filas: a.items, desde: ultima + 1, hasta: ultima + a.items });
    ultima += a.items;
  }
  return tramos;
}

/** Lo que se midió en el detalle para un tramo: cuántas filas, su suma y entre qué números están. */
export type MedidaTramo = { filas: number; total: number; primeraFila: number; ultimaFila: number };

/** Un archivo del cargue con lo que aportó. */
export type TotalArchivo = { loteId: string | null; filas: number; total: number };

/**
 * Lo medido, ya comprobado: cada tramo trae las filas que dice, los agregados están corridos (así los
 * numera la carga) y la suma da el total del cargue. `null` si algo no cuadra.
 */
export function totalesComprobados(
  tramos: readonly TramoArchivo[],
  medidas: readonly (MedidaTramo | undefined)[],
  totalCargue: number,
): TotalArchivo[] | null {
  let suma = 0;
  const salida: TotalArchivo[] = [];
  for (const [i, t] of tramos.entries()) {
    const m = medidas[i];
    if (!m || m.filas !== t.filas) return null;
    if (t.esAnexo && m.ultimaFila - m.primeraFila + 1 !== m.filas) return null;
    suma += m.total;
    salida.push({ loteId: t.loteId, filas: m.filas, total: redondear(m.total) });
  }
  return Math.abs(redondear(suma) - totalCargue) > TOLERANCIA_CONTROL ? null : salida;
}

/** Mide los tramos sobre el detalle imputable ya ordenado por número de fila (la acción que retira). */
export function medirTramos(tramos: readonly TramoArchivo[], detalle: readonly { filaNum: number; valor: number }[]): (MedidaTramo | undefined)[] {
  return tramos.map((t) => {
    const filas = detalle.slice(t.desde - 1, t.hasta);
    if (filas.length === 0) return undefined;
    return {
      filas: filas.length,
      total: redondear(filas.reduce((s, f) => s + f.valor, 0)),
      primeraFila: filas[0].filaNum,
      ultimaFila: filas[filas.length - 1].filaNum,
    };
  });
}

/**
 * Entre qué números de fila está TODO lo del archivo, también lo que no imputa (las cabeceras de
 * tercero de Cartera y CxP van numeradas justo después de sus documentos): desde su primera fila
 * hasta la primera del archivo siguiente. `null` = sin límite por ese lado.
 */
export function rangoDeFilas(medidas: readonly (MedidaTramo | undefined)[], indice: number): { desde: number | null; hasta: number | null } {
  return {
    desde: indice === 0 ? null : medidas[indice]?.primeraFila ?? null,
    hasta: medidas[indice + 1] ? medidas[indice + 1]!.primeraFila - 1 : null,
  };
}

export type ValidacionCongelada = { totalDeclarado: number | null; archivosDelCargue: number | null; archivosConTotal: number | null };

/**
 * La validación del archivo tras retirar uno. El cargue solo guarda la SUMA de los totales que
 * declararon sus archivos, así que lo del retirado se sabe únicamente si todos declararon total y la
 * suma cuadraba con lo cargado. En cualquier otro caso no hay con qué comparar y se deja sin medir
 * (el panel no se muestra), en vez de afirmar un descuadre que no existe.
 */
export function validacionSinArchivo(v: ValidacionCongelada & { total: number }, totalArchivo: number): ValidacionCongelada {
  const sinMedir: ValidacionCongelada = { totalDeclarado: null, archivosDelCargue: null, archivosConTotal: null };
  if (v.archivosDelCargue == null) return sinMedir;
  const conTotal = v.archivosConTotal ?? 0;
  if (conTotal === 0) return { totalDeclarado: null, archivosDelCargue: v.archivosDelCargue - 1, archivosConTotal: 0 };
  if (conTotal === v.archivosDelCargue && v.totalDeclarado != null && Math.abs(redondear(v.totalDeclarado - v.total)) <= TOLERANCIA_CONTROL) {
    return { totalDeclarado: redondear(v.totalDeclarado - totalArchivo), archivosDelCargue: v.archivosDelCargue - 1, archivosConTotal: conTotal - 1 };
  }
  return sinMedir;
}

/**
 * La lista «qué trae cada archivo» sin el retirado. Si ese archivo está dentro de la entrada `previo`
 * (lo cargado antes de guardar este dato), se le resta a esa entrada. `null` = la lista quedó vacía.
 */
export function contenidosSinArchivo<C extends string>(
  lista: readonly ContenidoArchivoCargue<C>[] | null,
  retirado: { loteId: string | null; filas: number; total: number },
): ContenidoArchivoCargue<C>[] | null {
  if (!lista) return null;
  const propio = lista.findIndex((c) => !c.previo && c.loteId != null && c.loteId === retirado.loteId);
  const salida = propio >= 0
    ? lista.filter((_, i) => i !== propio)
    : lista.flatMap((c) => {
        if (!c.previo) return [c];
        const filas = c.filas - retirado.filas;
        return filas > 0 ? [{ ...c, filas, total: redondear(c.total - retirado.total) }] : [];
      });
  return salida.length > 0 ? salida : null;
}
