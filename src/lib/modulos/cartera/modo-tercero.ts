// «¿Cómo viene el NIT del tercero?» en el editor del mapeo (Cartera y CxP). Puro: lo usa la
// pantalla.
//
// Hasta ahora solo la SUGERENCIA automática decidía si el reporte es de cabecera (una fila trae el
// tercero y sus documentos van debajo, sin NIT). Si el mapeo se armaba a mano, o la sugerencia
// tomaba otra columna como NIT, no había cómo decirlo y los documentos quedaban sin tercero
// (INDAER, 27/Nov/2026: los 65 documentos sin NIT).
import type { CeldaCruda } from "@/lib/balance/extraccion/ingesta";
import type { SpecModulo } from "../extraccion/esquema";
import { detectarTerceroModo } from "../extraccion/sugerir";
import { esIdentificadorVacio } from "./identificador-compartido";

export type ModoTercero = "columna" | "cabecera";

/** Los roles del tercero en Cartera y CxP (`crucePorTercero.rolClave` / `rolNombre`). */
const ROL_CLAVE = "nit";
const ROL_NOMBRE = "nombre";

export function modoTerceroDe(spec: Pick<SpecModulo, "terceroModo">): ModoTercero {
  return spec.terceroModo === "cabecera" ? "cabecera" : "columna";
}

/**
 * El mapeo con el modo elegido. En «cabecera» los documentos heredan el NIT y el nombre de la
 * fila del cliente (arrastre); en «columna» cada fila trae el suyo y el arrastre que ya tuviera el
 * mapeo no se toca: solo actúa cuando una celda viene vacía.
 */
export function conModoTercero(spec: SpecModulo, modo: ModoTercero): SpecModulo {
  if (modo === "columna") return { ...spec, terceroModo: "columna" };
  const heredados = [ROL_CLAVE, ROL_NOMBRE].filter((rol) => (spec.columnas[rol] ?? 0) >= 1);
  return { ...spec, terceroModo: "cabecera", arrastrarRoles: [...new Set([...(spec.arrastrarRoles ?? []), ...heredados])] };
}

/**
 * ¿Las primeras filas de datos parecen de cabecera? El mismo criterio que la sugerencia
 * (`detectarTerceroModo`): filas con NIT y sin documento, y documentos sin NIT. O bien clientes
 * con fila propia encima de documentos que repiten su NIT (`clientesConFilaPropia`): eso solo
 * pesa aquí, en la recomendación de la tarjeta, no en el mapeo que se sugiere.
 */
export function muestraPareceCabecera(muestraFilas: readonly (readonly CeldaCruda[])[], columnas: SpecModulo["columnas"]): boolean {
  const colNit = columnas[ROL_CLAVE] ?? 0;
  const colDocumento = columnas.documento ?? 0;
  if (colNit < 1 || colDocumento < 1) return false;
  return detectarTerceroModo({ nombre: "muestra", filas: muestraFilas.map((f) => [...f]) }, { primeraFilaDatos: 1, columnas }, ROL_CLAVE) === "cabecera"
    || clientesConFilaPropia(muestraFilas, colNit, colDocumento);
}

/**
 * La fila del cliente también existe cuando sus documentos REPITEN el NIT. La «Antigüedad de saldos
 * de clientes» de SAP Business One (EMPAQUETADURAS DARROW) trae el cliente con su saldo y sus
 * edades sin documento, una fila vacía y sus documentos, todos con el NIT. Leída «en cada fila»,
 * la fila del cliente de UN solo documento sumaba y lo duplicaba.
 *
 * Se agrupan las filas seguidas del mismo NIT: el cliente tiene fila propia si la primera no trae
 * documento y debajo vienen documentos. Parece cabecera cuando así vienen al menos dos clientes y
 * son la mayoría de los que traen documentos en la muestra: una fila suelta sin documento en un
 * archivo plano no basta.
 */
function clientesConFilaPropia(filas: readonly (readonly CeldaCruda[])[], colNit: number, colDocumento: number): boolean {
  const texto = (v: unknown): string => String(v ?? "").trim();
  let conFila = 0;
  let sinFila = 0;
  let nitActual: string | null = null;
  let empiezaSinDocumento = false;
  let conDocumentos = false;
  const cerrar = () => {
    if (nitActual != null && conDocumentos) {
      if (empiezaSinDocumento) conFila++;
      else sinFila++;
    }
    nitActual = null;
  };
  for (const fila of filas) {
    const crudo = texto(fila[colNit - 1]);
    const nit = esIdentificadorVacio(crudo) ? "" : crudo;
    const documento = texto(fila[colDocumento - 1]);
    if (!nit) {
      // Un documento sin NIT es la otra forma de cabecera, que ya mira `detectarTerceroModo`.
      if (documento) cerrar();
      continue;
    }
    if (nit !== nitActual) {
      cerrar();
      nitActual = nit;
      empiezaSinDocumento = !documento;
      conDocumentos = false;
    }
    if (documento) conDocumentos = true;
  }
  cerrar();
  return conFila >= 2 && conFila > sinFila;
}
