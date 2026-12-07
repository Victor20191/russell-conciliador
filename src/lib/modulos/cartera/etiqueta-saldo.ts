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

/**
 * Cartera y CxP con rangos de vencimiento: el aviso junto al campo del saldo. El saldo de cada fila es
 * la suma de sus rangos; el campo solo se mapea si el archivo trae además una columna con el saldo de
 * ese mismo renglón, y entonces se compara contra la suma.
 */
export function notaSaldoConEdades(tipo: TipoFormatoCartera | undefined | null): { titulo: string; texto: string } {
  const de = tipo === "edades" ? "cada cliente" : tipo === "documento" || tipo === "documento_edades" ? "cada documento" : "cada fila";
  return {
    titulo: `Saldo de ${de} = suma de los rangos de vencimiento`,
    texto: `Si el archivo no trae una columna con el saldo de ${de}, deja este campo en «— sin mapear —» y no armes una fórmula con las edades. Revisa que cada rango esté en la columna de sus cifras (son los de «Rangos de vencimiento detectados», más abajo):`,
  };
}
