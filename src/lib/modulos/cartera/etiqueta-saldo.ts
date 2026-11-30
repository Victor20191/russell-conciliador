// Cómo se llama, en el editor del mapeo de Cartera y CxP, el campo del saldo (30/Nov/2026). Puro.
//
// «Saldo / total» no decía de qué era el saldo, y su «total» se confundía con el total del archivo
// y con los subtotales: en INDAER se buscaba la M porque dice «Total cliente». En las demás
// pantallas el campo se llama «Saldo»; en el editor dice de qué fila es, según el tipo de formato.
import type { TipoFormatoCartera } from "./tipo-formato";

/** Nombre del campo del saldo en el editor del mapeo, según el tipo de formato declarado. */
export function etiquetaSaldoMapeo(tipo: TipoFormatoCartera | undefined | null): string {
  switch (tipo) {
    case "documento":
    case "documento_edades":
      return "Saldo de cada documento";
    case "edades":
      return "Saldo de cada cliente";
    default:
      return "Saldo de cada fila (documento o cliente)";
  }
}

/** La línea de ayuda debajo del campo del saldo. */
export const AYUDA_SALDO_MAPEO =
  "En su mismo renglón. No es el subtotal del cliente ni el total del archivo. Con edades, si ninguna columna lo trae, déjalo sin mapear: el saldo sale de las edades.";
