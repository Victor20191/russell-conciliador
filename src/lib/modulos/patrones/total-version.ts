// El total que daría el archivo con una versión del patrón o con un formato propio: la forma del dato
// y su texto. Sin importaciones a propósito: lo usan el servidor, que lo calcula
// (`total-por-version.ts`), y el modal de carga, que lo muestra.

/** El total impreso en el archivo, si la lectura lo reconoce, contra lo que sumó la lectura. */
export type TotalDelArchivo = {
  /** Fila de Excel donde está. */
  filaNum: number;
  total: number;
  /** Total del archivo − lo leído. */
  diferencia: number;
  cuadra: boolean;
};

export type FilasTrasElTotal = {
  /** Fila de Excel del total del archivo. */
  filaTotal: number;
  /** Filas de Excel que suman después de él (hasta 10). */
  filas: number[];
  cantidad: number;
  /** Lo que suman entre todas. */
  valor: number;
};

export type TotalVersion =
  | {
      /** La versión del patrón o el formato propio. */
      id: number;
      ok: true;
      /** Lo que sumaría el borrador leído así y con lo respondido hasta ahora. */
      total: number;
      /** Filas que sumarían. */
      filas: number;
      /** null = el archivo no trae un total con que comparar. */
      archivo: TotalDelArchivo | null;
      /** Filas que suman DESPUÉS del total del archivo (casi siempre un pie de página sin reconocer). */
      trasElTotal?: FilasTrasElTotal;
      /** Falta alguna respuesta de la carga: el total puede cambiar al darla. */
      provisional: boolean;
    }
  | {
      id: number;
      ok: false;
      /** Por qué no hay total (la carga tampoco crearía el borrador). */
      motivo: string;
    };

/**
 * Filas (del archivo × versiones o formatos) que se leen solas al abrir la lista. La lectura es sincrónica
 * —mientras corre, el servidor no atiende nada—: por encima de esto se calcula solo si se pide.
 */
export const FILAS_TOTALES_AUTOMATICOS = 15_000;

/** ¿Los totales se calculan solos, o con el botón «Calcular totales»? */
export function totalesAutomaticos(filasArchivo: number | undefined, opciones: number): boolean {
  return filasArchivo != null && filasArchivo * opciones <= FILAS_TOTALES_AUTOMATICOS;
}
