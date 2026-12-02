// Detección de filas TOTALIZADORAS que se están imputando al módulo.
//
// Los archivos de ERP suelen traer un renglón de GRAN TOTAL al final. Si ese renglón entra
// como un ítem más, el módulo queda al DOBLE de su valor real y el cruce contable acusa una
// diferencia que no existe. El motor ya lo evita por dos vías (negrita → omitida, y el
// tri-estado `omitida` del borrador), pero ninguna es infalible: un archivo sin negrita, o
// un «Incluir» hecho a mano, vuelve a colarlo.
//
// La señal es aritmética y no depende del formato: si el valor de UNA fila equivale a la
// suma de TODAS las demás, esa fila es el total, no un ítem. Algunos reportes imprimen el mismo
// total dos o tres veces al pie («Total Mes» y «TOTAL GENERAL»): ninguna de esas filas vale lo que
// suman las demás —las otras copias están entre ellas—, así que las de igual valor se prueban
// juntas contra el resto. Lógica pura, sin BD.

/** Fila imputable reducida a lo que necesita la detección. */
export type FilaValorModulo = { filaNum: number; valor: number };

export type FilaTotalizadora = {
  filaNum: number;
  /** Valor de la fila sospechosa. */
  valor: number;
  /** Suma de las demás filas imputables (con la que coincide), sin las copias del mismo total. */
  resto: number;
  /** |valor − resto|: qué tan exacta es la coincidencia. */
  diferencia: number;
  /** Cuántas filas traen ese mismo total: 1 = una sola; 2 o 3 = el total viene repetido. */
  repetidas: number;
};

/**
 * Margen relativo al valor de la fila. No se exige coincidencia exacta: el gran total del
 * ERP casi nunca cuadra al centavo con la suma de sus líneas (redondeos del propio archivo,
 * la misma causa que dispara la novedad de «valor total ≠ cantidad × valor unitario»).
 */
export const TOLERANCIA_FILA_TOTALIZADORA = 0.01; // 1 %

/**
 * Con muy pocas filas la coincidencia deja de ser informativa (en un archivo de 2 líneas
 * iguales siempre se cumple), así que por debajo de este conteo no se avisa.
 */
export const MINIMO_FILAS_TOTALIZADORA = 3;

/** Copias del mismo total que se reconocen juntas (mes, acumulado y general). */
export const MAXIMO_TOTALES_REPETIDOS = 3;

/** Dos importes son «el mismo total» si difieren a lo sumo en un peso (redondeo del reporte). */
const MARGEN_MISMO_TOTAL = 1;

/** Qué le pasa al módulo si esas filas se cargan: con una copia queda al doble; con dos, al triple. */
export function inflacionPorTotales(repetidas: number): string {
  return repetidas >= 3 ? "al cuádruple" : repetidas === 2 ? "al triple" : "al doble";
}

/**
 * Devuelve las filas cuyo valor equivale a la suma de todas las demás — candidatas a ser el
 * renglón de gran total del archivo imputado por error. Ordenadas de mayor a menor valor.
 * Un total repetido (2 o 3 filas del mismo valor) se compara contra lo que queda sin sus copias, y
 * ese resto debe tener más filas que copias: así cuatro ítems iguales no se toman por un total.
 */
export function detectarFilasTotalizadoras(
  filas: readonly FilaValorModulo[],
  tolerancia: number = TOLERANCIA_FILA_TOTALIZADORA,
  minimoFilas: number = MINIMO_FILAS_TOTALIZADORA,
): FilaTotalizadora[] {
  if (filas.length < minimoFilas) return [];
  const total = filas.reduce((s, f) => s + f.valor, 0);
  const hallazgos: FilaTotalizadora[] = [];
  for (const f of filas) {
    if (f.valor === 0) continue; // una fila en cero «coincide» con cualquier resto en cero
    const resto = total - f.valor;
    const diferencia = Math.abs(f.valor - resto);
    if (diferencia <= Math.abs(f.valor) * tolerancia) hallazgos.push({ filaNum: f.filaNum, valor: f.valor, resto, diferencia, repetidas: 1 });
  }
  if (hallazgos.length === 0) hallazgos.push(...totalesRepetidos(filas, total, tolerancia, minimoFilas));
  return hallazgos.sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor));
}

/** Grupos de 2 o 3 filas del mismo valor que equivale a la suma del resto del archivo. */
function totalesRepetidos(
  filas: readonly FilaValorModulo[],
  total: number,
  tolerancia: number,
  minimoFilas: number,
): FilaTotalizadora[] {
  const conValor = filas.filter((f) => f.valor !== 0).sort((a, b) => a.valor - b.valor);
  for (let desde = 0; desde < conValor.length;) {
    let hasta = desde + 1;
    while (hasta < conValor.length && conValor[hasta].valor - conValor[hasta - 1].valor <= MARGEN_MISMO_TOTAL) hasta++;
    const copias = conValor.slice(desde, hasta);
    desde = hasta;
    if (copias.length < 2 || copias.length > MAXIMO_TOTALES_REPETIDOS) continue;
    if (conValor.length - copias.length < Math.max(minimoFilas, copias.length + 1)) continue;
    const resto = total - copias.reduce((s, f) => s + f.valor, 0);
    if (copias.some((f) => Math.abs(f.valor - resto) > Math.abs(f.valor) * tolerancia)) continue;
    return copias.map((f) => ({ filaNum: f.filaNum, valor: f.valor, resto, diferencia: Math.abs(f.valor - resto), repetidas: copias.length }));
  }
  return [];
}
