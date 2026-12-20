// «Probar el mapeo»: las respuestas de la carga que el propio archivo contesta — puro, sin BD.
//
// La prueba pedía escribir a mano la celda del total, la del pie de página y el mes de corte, y por
// eso casi siempre corría sin ellas. Aquí se buscan en el archivo, ya leído con el mapeo:
//   - el total: la fila que la lectura reconoció, una celda fuera del detalle con lo mismo que suma la
//     lectura, o la última fila rotulada «Total» al pie;
//   - el pie de página: la fila de texto que quedó sumando DESPUÉS del total;
//   - el mes (Nómina): el último que traen las filas, si con él no queda ninguna por fuera.
// Solo proponen: quien las acepta o las cambia es el administrador, y la carga pregunta siempre.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { textoPieValido } from "../extraccion/pie-reporte";
import { resumirPeriodos } from "../nomina/periodo";
import { letraColumnaModulo } from "../perfil-modulo";
import { controlSubtotales, esRotuloGranTotal, esRotuloTotal, type FilaCandidata } from "../subtotales";

export type CeldaPropuesta = {
  /** Como en Excel: «M160». */
  celda: string;
  /** Lo que trae: el importe del total o el texto del pie. */
  texto: string;
};
export type TotalPropuesto = CeldaPropuesta & { fila: number; importe: number };

export type PropuestasPrueba = {
  total?: TotalPropuesto;
  pie?: CeldaPropuesta;
  /** AAAA-MM. */
  mes?: string;
};

/** Una fila leída y si suma al dato del módulo. */
export type FilaProbada = FilaCandidata & { imputable: boolean };

/** Cuántas filas del final se miran buscando un «Total» rotulado. */
const FILAS_DEL_PIE = 25;
const TOLERANCIA = 1;

const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const mismaMagnitud = (a: number, b: number): boolean => Math.abs(Math.abs(a) - Math.abs(b)) <= TOLERANCIA;

export function controlDeLaPrueba(descriptor: Pick<DescriptorModulo, "nomina">, filas: readonly FilaProbada[]) {
  const suman = new Set(filas.filter((f) => f.imputable).map((f) => f.filaNum));
  return controlSubtotales(filas, (f) => suman.has(f.filaNum), { soloTotalesDelGrupo: descriptor.nomina != null });
}

/** La celda donde el archivo dice cuánto suma, o `null` si no la trae. */
export function celdaDelTotal(
  descriptor: DescriptorModulo,
  spec: SpecModulo,
  hoja: GridHoja,
  filas: readonly FilaProbada[],
): TotalPropuesto | null {
  const suman = filas.filter((f) => f.imputable);
  if (suman.length < 2) return null;
  const total = suman.reduce((s, f) => s + f.valor, 0);
  const filaDe = (r: number) => hoja.filasFisicas?.[r] ?? r + 1;
  const propuesta = (r: number, c: number, importe: number): TotalPropuesto => ({
    celda: `${letraColumnaModulo(c + 1 + (hoja.columnaInicial ?? 0))}${filaDe(r)}`,
    fila: filaDe(r),
    importe,
    texto: importe.toLocaleString("es-CO", { maximumFractionDigits: 2 }),
  });
  // La columna del importe manda sobre otra celda de la fila con la misma cifra.
  const preferidas = [spec.subtotalesImporteColumna ?? 0, spec.columnas[descriptor.valor] ?? 0].filter((c) => c >= 1).map((c) => c - 1);
  const enFila = (r: number, sirve: (v: number) => boolean): TotalPropuesto | null => {
    const fila = hoja.filas[r] ?? [];
    const orden = [...preferidas, ...fila.keys()];
    const c = orden.find((i) => esNumero(fila[i]) && sirve(fila[i] as number));
    return c == null ? null : propuesta(r, c, fila[c] as number);
  };
  const indice = new Map<number, number>();
  for (let r = 0; r < hoja.filas.length; r++) indice.set(filaDe(r), r);

  // 1. La que la lectura ya reconoció.
  const { granTotal } = controlDeLaPrueba(descriptor, filas);
  const reconocida = granTotal ? indice.get(granTotal.filaNum) : undefined;
  if (granTotal && reconocida != null) {
    const celda = enFila(reconocida, (v) => mismaMagnitud(v, granTotal.subtotalArchivo));
    if (celda) return celda;
  }

  // 2. Una celda fuera del detalle con lo mismo que suma la lectura: un total sin rótulo, en otra
  //    columna o encima de los datos (Sofsin). Gana la rotulada y, si no, la más cercana al pie.
  const delDetalle = new Set(suman.map((f) => f.filaNum));
  if (Math.abs(total) > TOLERANCIA) {
    let hallada: TotalPropuesto | null = null;
    for (let r = hoja.filas.length - 1; r >= 0; r--) {
      if (delDetalle.has(filaDe(r))) continue;
      const celda = enFila(r, (v) => mismaMagnitud(v, total));
      if (!celda) continue;
      hallada ??= celda;
      if ((hoja.filas[r] ?? []).some((v) => typeof v === "string" && esRotuloTotal(v))) return celda;
    }
    if (hallada) return hallada;
  }

  // 3. La última fila del pie que dice «Total» y trae importe en la columna del valor: no cuadra con lo
  //    leído, y por eso mismo hay que compararla.
  for (let r = hoja.filas.length - 1; r >= Math.max(spec.primeraFilaDatos - 1, hoja.filas.length - FILAS_DEL_PIE); r--) {
    if (!(hoja.filas[r] ?? []).some((v) => typeof v === "string" && esRotuloGranTotal(v))) continue;
    const c = preferidas.find((i) => esNumero(hoja.filas[r]?.[i]) && hoja.filas[r][i] !== 0);
    if (c != null) return propuesta(r, c, hoja.filas[r][c] as number);
  }
  return null;
}

/** La celda del pie de página que quedó sumando después del total, o `null`. */
export function celdaDelPie(
  descriptor: DescriptorModulo,
  hoja: GridHoja,
  filas: readonly FilaProbada[],
): CeldaPropuesta | null {
  const { granTotal } = controlDeLaPrueba(descriptor, filas);
  if (!granTotal) return null;
  const suman = filas.filter((f) => f.imputable);
  // Un total encima de los datos no tiene pie: lo que sigue es el archivo entero.
  if (suman.length === 0 || granTotal.filaNum < suman[0].filaNum) return null;
  for (const f of suman) {
    if (f.filaNum <= granTotal.filaNum) continue;
    const r = hoja.filasFisicas ? hoja.filasFisicas.indexOf(f.filaNum) : f.filaNum - 1;
    const c = (hoja.filas[r] ?? []).findIndex((v) => typeof v === "string" && textoPieValido(v));
    if (c >= 0) {
      return {
        celda: `${letraColumnaModulo(c + 1 + (hoja.columnaInicial ?? 0))}${f.filaNum}`,
        texto: String(hoja.filas[r][c]).replace(/\s+/g, " ").trim(),
      };
    }
  }
  return null;
}

/** Nómina: el último mes de las filas que suman; `null` si con él quedarían por fuera las de otro año. */
export function mesDeCorteDelArchivo(filas: readonly FilaProbada[]): string | null {
  const meses = resumirPeriodos(filas.filter((f) => f.imputable).map((f) => ({
    periodoDesde: f.datos.periodoDesde, periodoHasta: f.datos.periodoHasta, valor: f.valor, tipoFila: f.tipoFila,
  })))
    .filter((p) => p.periodo !== "(sin período)")
    .flatMap((p) => p.periodo.split(" → "))
    .sort();
  const ultimo = meses.at(-1);
  return ultimo && meses[0].slice(0, 4) === ultimo.slice(0, 4) ? ultimo : null;
}
