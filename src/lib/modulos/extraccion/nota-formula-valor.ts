// Nota bajo el campo del valor al mapear (patrón y carga): cuándo conviene armarlo como FÓRMULA de
// varias columnas (`valor-formula.ts`) y cuándo no, según el módulo — puro, sin BD.

const FORMULA = "con una fórmula que suma o resta columnas";

const NOTAS: Readonly<Record<string, string>> = {
  INV: `Nota: si el valor total viene repartido en varias columnas, calcúlalo ${FORMULA}. Por ejemplo: Valor bodega 1 + Valor bodega 2. Si el archivo solo trae cantidad y valor unitario, déjalo sin mapear: el sistema los multiplica.`,
  AFI: `Nota: si el costo viene repartido en varias columnas, calcúlalo ${FORMULA}. Por ejemplo: Valor histórico + Ajustes. No incluyas aquí adiciones, mejoras, valorización, depreciación ni deterioro: cada uno tiene su propio campo.`,
  CAR: `Nota: si el saldo no viene en una sola columna, calcúlalo ${FORMULA}. Por ejemplo: Deuda − Pagado. No sumes los rangos de edades: mapéalos en sus campos y el saldo sale de ellos.`,
  CXP: `Nota: si el saldo no viene en una sola columna, calcúlalo ${FORMULA}. Por ejemplo: Valor factura − Abonos. No sumes los rangos de edades: mapéalos en sus campos y el saldo sale de ellos.`,
  ING: `Nota: si el archivo no trae el ingreso neto en una sola columna, calcúlalo ${FORMULA}. Por ejemplo, para restar los descuentos: Subtotal − Descuentos.`,
  NOM: `Nota: si el valor de cada concepto viene repartido en varias columnas, calcúlalo ${FORMULA}. Por ejemplo: Primera quincena + Segunda quincena. Si el archivo separa devengos y deducciones, o débitos y créditos, no uses fórmula: mapea cada columna en su campo.`,
};

/** La nota del módulo, o `null` si ese módulo no la tiene. */
export function notaFormulaValor(moduloCodigo: string): string | null {
  return NOTAS[moduloCodigo.toUpperCase()] ?? null;
}
