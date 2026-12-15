// PLAN DE ESCRITURA de «Guardar cambios» en el borrador de un módulo — puro, sin BD.
//
// Guardar iba fila por fila: una sentencia por cada fila cambiada, todas dentro de una transacción.
// Desde que la casilla del renglón de un grupo marca todas sus filas (5da8736c), omitir de una vez
// varios conceptos de Nómina son miles de filas; la tabla del borrador solo tiene índice por lote,
// así que cada sentencia recorría las 75.187 filas del lote y la transacción se pasaba del tiempo
// permitido: «La carga tardó más de lo permitido…» (P2028, borrador de Nómina, 14/Dic/2026).
//
// Las filas que reciben lo mismo van juntas, una sentencia por tanda. Solo la fila apartada que se
// vuelve a incluir lleva su propio importe y va sola (son pocas: el usuario las incluye a mano).
// La regla de qué se escribe en cada fila no cambia.

/** Un cambio de la pantalla sobre una fila del borrador. */
export type CambioFilaBorrador = { filaNum: number; tipoFila?: string; omitida?: boolean | null };

/** Lo que se escribe en la fila. */
export type DatosFilaBorrador = {
  tipoFila?: string;
  tipoFilaForzado?: string;
  omitida?: boolean | null;
  valor?: number;
};

export type GrupoEscrituraBorrador = { data: DatosFilaBorrador; filas: number[] };

/** Filas por sentencia: deja holgura bajo el tope de parámetros de Postgres y no alarga ninguna. */
export const FILAS_POR_SENTENCIA_BORRADOR = 5_000;

const TIPOS_FORZABLES = new Set(["agrupadora", "movimiento", "total"]);

/** Lo que se escribe en una fila por su cambio (vacío si no hay nada que escribir). */
export function datosDeCambioBorrador(c: CambioFilaBorrador, recuperado?: number): DatosFilaBorrador {
  return {
    // `total` = subtotal del archivo (control). Al cambiar de tipo se limpia el tri-estado
    // `omitida` para no dejar estados mixtos (un total nunca se «omite»).
    ...(c.tipoFila && TIPOS_FORZABLES.has(c.tipoFila) ? { tipoFila: c.tipoFila, tipoFilaForzado: c.tipoFila, omitida: null } : {}),
    ...(recuperado ? { valor: recuperado } : {}),
    ...(c.omitida !== undefined ? { omitida: c.omitida } : {}),
  };
}

/** Parte una lista en tandas de `tamano`. */
export function enTandas<T>(lista: readonly T[], tamano = FILAS_POR_SENTENCIA_BORRADOR): T[][] {
  const tandas: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) tandas.push(lista.slice(i, i + tamano));
  return tandas;
}

/**
 * Las sentencias para guardar estos cambios: una por cada combinación distinta de lo que se escribe
 * y por tanda de filas. Si una fila viene dos veces vale su último cambio, como la pantalla.
 * `recuperado` da el importe de la fila apartada que se vuelve a incluir (`tipoFila` «movimiento»).
 */
export function planCambiosBorrador(
  cambios: readonly CambioFilaBorrador[],
  recuperado: (filaNum: number) => number | undefined = () => undefined,
  tamano = FILAS_POR_SENTENCIA_BORRADOR,
): GrupoEscrituraBorrador[] {
  const ultimo = new Map<number, CambioFilaBorrador>();
  for (const c of cambios) if (Number.isInteger(c.filaNum)) ultimo.set(c.filaNum, c);
  const grupos = new Map<string, GrupoEscrituraBorrador>();
  const plan: GrupoEscrituraBorrador[] = [];
  for (const c of ultimo.values()) {
    const data = datosDeCambioBorrador(c, c.tipoFila === "movimiento" ? recuperado(c.filaNum) : undefined);
    if (Object.keys(data).length === 0) continue;
    // Con importe propio va sola: no comparte lo que se escribe con ninguna otra fila.
    if (data.valor !== undefined) { plan.push({ data, filas: [c.filaNum] }); continue; }
    const llave = JSON.stringify([data.tipoFila ?? null, data.tipoFilaForzado ?? null, "omitida" in data ? data.omitida : "—"]);
    const grupo = grupos.get(llave);
    if (grupo) grupo.filas.push(c.filaNum);
    else grupos.set(llave, { data, filas: [c.filaNum] });
  }
  for (const g of grupos.values()) for (const filas of enTandas(g.filas, tamano)) plan.push({ data: g.data, filas });
  return plan;
}
