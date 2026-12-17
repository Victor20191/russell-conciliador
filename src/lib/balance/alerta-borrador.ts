import type { NodoBorrador } from "./borrador";
import {
  esDescuadreAccionable,
  esDescuadreInformativo,
  esMagnitudAccionable,
  esMagnitudInformativo,
  type UmbralesAlertas,
} from "./umbrales-alertas";
import type { FiltroValidacionDetalle } from "./filtros-detalle";

/**
 * ¿La fila merece «Alerta»? Una AGRUPADORA cuyo total ≠ suma de sus hijos (Δ), una
 * agrupadora fijada manualmente que quedó sin hijos pero conserva valores materiales, o un
 * MOVIMIENTO problemático: con un valor de MAGNITUD (débito o crédito que vino con signo
 * CONTRARIO al dominante de su columna → se subió en negativo) o que no pasa el control por
 * cuenta (`controlNoCuadra`, o la marca «descuadre» de la lectura): no cuadra en ninguna
 * orientación. Las filas omitidas no alertan.
 */
export function esAlertaNodo(n: NodoBorrador, umbrales: UmbralesAlertas): boolean {
  if (esDescuadreAccionable(n.descuadre, umbrales)) return true;
  if (n.omitida) return false;
  // Una corrección memorizada puede conservar una cuenta como AGRUPADORA aunque en
  // este archivo ya no tenga movimientos debajo. La vista preserva esa decisión y,
  // por tanto, su saldo queda fuera del cálculo: debe aparecer en «Alertas» para que
  // el revisor pueda localizar la causa del descuadre superior. La materialidad usa
  // el mismo umbral parametrizado que los demás descuadres del borrador.
  if (
    n.tipoFila === "agrupadora"
    && n.tipoFilaForzado === "agrupadora"
    && n.hijos.length === 0
    && [n.saldoInicial, n.debitos, n.creditos, n.saldoFinal]
      .some((valor) => esDescuadreAccionable(valor, umbrales))
  ) return true;
  const control = diferenciaControlNodo(n);
  if (control != null && esDescuadreAccionable(control, umbrales)) return true;
  if (n.tipoFila !== "movimiento" && n.tipoFila !== "descuadre") return false;
  return esMagnitudAccionable(n.debitos) || esMagnitudAccionable(n.creditos);
}

/**
 * Diferencia del control por cuenta de una hoja que no lo pasa; null si lo pasa o no aplica.
 * La vista la deja en `controlNoCuadra`; una fila que la lectura dejó como «descuadre» (y la
 * vista no volvió a probar) usa la diferencia directa.
 */
function diferenciaControlNodo(n: NodoBorrador): number | null {
  if (n.controlNoCuadra != null) return n.controlNoCuadra;
  if (n.tipoFila === "descuadre") return n.saldoInicial + n.debitos - n.creditos - n.saldoFinal;
  return null;
}

/**
 * ¿La alerta de la fila pide algo aquí mismo (ámbar)? Sí la reubicación entre clases por justificar y la
 * agrupadora que no cuadra con su desglose, que se comenta. El control por cuenta, el signo contrario y la
 * agrupadora manual sin movimientos solo informan (azul claro), aunque sigan en el filtro «Alertas».
 */
export function alertaPideAccion(n: NodoBorrador, umbrales: UmbralesAlertas, riesgos: { has(filaNum: number): boolean }): boolean {
  return esDescuadreAccionable(n.descuadre, umbrales) || riesgos.has(n.filaNum);
}

export type EstadoValidacionBorrador = Exclude<FiltroValidacionDetalle, "todas"> | "informativa" | "vacia";

/** Replica lo que pinta la columna Validación del borrador. */
export function estadoValidacionBorrador(
  n: NodoBorrador,
  umbrales: UmbralesAlertas,
  riesgos: { has(filaNum: number): boolean },
): EstadoValidacionBorrador {
  if (esAlertaNodo(n, umbrales) || riesgos.has(n.filaNum)) return "alerta";

  if (esDescuadreInformativo(n.descuadre, umbrales)) return "informativa";
  // Falló el control por menos del umbral: igual se informa, porque la cuenta se carga con
  // el saldo final del archivo.
  const control = diferenciaControlNodo(n);
  if (control != null && !n.omitida) return "informativa";
  if (
    !n.omitida
    && (n.tipoFila === "movimiento" || n.tipoFila === "descuadre")
    && (esMagnitudInformativo(n.debitos) || esMagnitudInformativo(n.creditos))
  ) {
    return "informativa";
  }

  if (!n.omitida && (n.tipoFila === "movimiento" || n.tipoFila === "descuadre")) return "ok";
  return "vacia";
}
