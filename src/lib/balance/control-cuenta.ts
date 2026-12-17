// Control por cuenta en el borrador: saldo inicial + débitos − créditos = saldo final.
//
// La lectura lo prueba en cada cuenta (`controlConcuerda`) y anota la que falla en la tabla
// de excepciones, pero esa cuenta SÍ se carga: `reclasificarHuerfanas` rescata la hoja como
// movimiento al preparar el borrador y al cargarlo, y entra con el saldo final del archivo.
// El staging no conserva la marca, así que el borrador vuelve a hacer la prueba sobre lo que
// muestra y señala la cuenta para que se revise antes de cargar. No cambia ninguna cifra.
import { controlConcuerda } from "./extraccion/transformar";
import type { FilaBorrador, NodoBorrador } from "./borrador";

/**
 * Diferencia del control: saldo final − saldo esperado, en la naturaleza que más se acerca
 * (débito: inicial + débitos − créditos; crédito en magnitud: inicial − débitos + créditos).
 */
export function diferenciaControl(si: number, db: number, cr: number, saldo: number): number {
  const directa = saldo - (si + db - cr);
  const inversa = saldo - (si - db + cr);
  return Math.abs(inversa) < Math.abs(directa) ? inversa : directa;
}

/**
 * ¿La lectura aplicó el control? Solo cuando el mapeo trae la columna del saldo inicial y
 * alguna de movimientos (la misma condición de `transformar`). null = el lote no guardó
 * un mapeo por columnas (PDF, lotes viejos): se decide con `controlPorCuentaDesdeFilas`.
 */
export function controlPorCuentaDelMapeo(specJson: unknown): boolean | null {
  if (specJson == null || typeof specJson !== "object") return null;
  const columnas = (specJson as { columnas?: unknown }).columnas;
  if (columnas == null || typeof columnas !== "object") return null;
  const { saldoInicial, debitos, creditos } = columnas as Record<string, unknown>;
  if (typeof saldoInicial !== "number") return null;
  const columna = (valor: unknown) => typeof valor === "number" && valor > 0;
  return columna(saldoInicial) && (columna(debitos) || columna(creditos));
}

/**
 * Sin mapeo guardado: el control aplica si alguna cuenta trae saldo inicial y alguna trae
 * movimientos. Sin una de las dos columnas el saldo final no se puede explicar y marcar
 * todas las cuentas sería ruido.
 */
export function controlPorCuentaDesdeFilas(filas: readonly FilaBorrador[]): boolean {
  const cuentan = filas.filter((f) => (f.tipoFila === "movimiento" || f.tipoFila === "descuadre") && !f.omitida);
  return cuentan.some((f) => Math.abs(f.saldoInicial) > 0.005)
    && cuentan.some((f) => Math.abs(f.debitos) > 0.005 || Math.abs(f.creditos) > 0.005);
}

/**
 * Marca en el árbol del borrador las cuentas que se cargan y no pasan el control: deja en
 * `controlNoCuadra` su diferencia. Solo hojas que cuentan (ni omitidas ni subtotales
 * duplicados); las agrupadoras ya tienen su propio Δ. Devuelve cuántas marcó.
 */
export function marcarControlPorCuenta(arbol: NodoBorrador[]): number {
  let marcadas = 0;
  const recorrer = (n: NodoBorrador) => {
    if (
      n.hijos.length === 0
      && (n.tipoFila === "movimiento" || n.tipoFila === "descuadre")
      && !n.omitida
      && !n.subtotalDuplicado
      && !controlConcuerda(n.saldoInicial, n.debitos, n.creditos, n.saldoFinal)
    ) {
      n.controlNoCuadra = diferenciaControl(n.saldoInicial, n.debitos, n.creditos, n.saldoFinal);
      marcadas++;
    }
    n.hijos.forEach(recorrer);
  };
  arbol.forEach(recorrer);
  return marcadas;
}
