// Cola de lectura de archivos con IA (formularios DIAN, declaraciones de ICA) — puro, sin BD.
//
// Cada lectura tarda unos segundos: se leen de a pocos a la vez y un fallo no detiene los demás.
// La pantalla muestra «Leyendo N de M» y, al final, cuántos se leyeron y cuáles se rechazaron.

/** Cuántos archivos se leen a la vez. */
export const CONCURRENCIA_LECTURA = 2;

export type EstadoEnCola = "pendiente" | "leyendo" | "ok" | "error";

export type EnCola = { nombre: string; estado: EstadoEnCola; mensaje?: string };

/**
 * Procesa los elementos con `concurrencia` trabajadores: cada uno toma el siguiente libre. `trabajar`
 * no debe lanzar (si lanza, el error se traga y se sigue con el siguiente).
 */
export async function procesarEnCola<T>(
  elementos: readonly T[],
  concurrencia: number,
  trabajar: (elemento: T, indice: number) => Promise<void>,
): Promise<void> {
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < elementos.length) {
      const i = siguiente++;
      try {
        await trabajar(elementos[i]!, i);
      } catch {
        // Cada elemento informa su propio fallo; la cola sigue.
      }
    }
  };
  const cuantos = Math.max(1, Math.min(concurrencia, elementos.length));
  await Promise.all(Array.from({ length: cuantos }, trabajador));
}

export type ResumenCola = {
  /** Terminados (leídos o rechazados). */
  terminados: number;
  leidos: number;
  rechazados: EnCola[];
};

export function resumenCola(cola: readonly EnCola[]): ResumenCola {
  const rechazados = cola.filter((c) => c.estado === "error");
  const leidos = cola.filter((c) => c.estado === "ok").length;
  return { terminados: leidos + rechazados.length, leidos, rechazados };
}
