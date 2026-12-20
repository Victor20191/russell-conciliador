// El mapeo que propone el sistema, con las respuestas del editor ya puestas — puro, sin BD.
//
// `sugerirSpec` reparte las columnas; el editor además deja marcadas las respuestas recomendadas (cómo
// viene el NIT, el tipo de formato, los totales). La búsqueda de variantes y la medición del banco leen
// con las dos cosas: es lo que vería quien abre el editor y no cambia nada.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { conModoTercero, muestraPareceCabecera } from "../cartera/modo-tercero";
import { esTipoFormatoDeclarable, tipoFormatoSugerido } from "../cartera/tipo-formato";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { conTotalesRecomendados } from "../extraccion/respuesta-totales";
import { sugerirSpec } from "../extraccion/sugerir";
import { recomendarTotales } from "../extraccion/totales-recomendados";
import { FILAS_MUESTRA_DATOS } from "../extraccion/vista-analisis";

/** Las respuestas recomendadas del editor sobre un reparto de columnas. */
export function conRespuestasRecomendadas(descriptor: DescriptorModulo, hoja: GridHoja, spec: SpecModulo): SpecModulo {
  let marcado = spec;
  if (descriptor.crucePorTercero.detalleTercero) {
    // Sin cuenta en el archivo, el editor propone «Un único clasificador para todo el archivo».
    if ((marcado.columnas[descriptor.clasificador] ?? 0) < 1) marcado = { ...marcado, clasificadorModo: "global" };
    const muestra = hoja.filas.slice(marcado.primeraFilaDatos - 1, marcado.primeraFilaDatos - 1 + FILAS_MUESTRA_DATOS);
    if (muestraPareceCabecera(muestra, marcado.columnas)) marcado = conModoTercero(marcado, "cabecera");
    // Uno que no se puede declarar («Por cuenta y NIT») se deja sin marcar, como en el editor.
    const tipo = tipoFormatoSugerido({ ...marcado, tipoFormato: undefined });
    marcado = { ...marcado, tipoFormato: esTipoFormatoDeclarable(tipo) ? tipo : undefined };
  }
  return conTotalesRecomendados(marcado, recomendarTotales(descriptor, hoja, marcado));
}

/** La propuesta para una hoja; con `filaEncabezado`, leyendo los títulos de esa fila. */
export function propuestaCompleta(descriptor: DescriptorModulo, hoja: GridHoja, opciones: { filaEncabezado?: number } = {}): SpecModulo {
  return conRespuestasRecomendadas(descriptor, hoja, sugerirSpec(descriptor, hoja, opciones));
}
