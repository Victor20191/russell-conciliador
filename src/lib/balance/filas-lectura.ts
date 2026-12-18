// Filas del BORRADOR a partir de una lectura del archivo (puro, sin BD).
//
// Es el tramo de `prepararFilasLectura` (Server Action de balance) que no toca la
// base: reclasifica pies y totales sin código, aplica «imputar solo hojas» si el
// cliente lo tiene, rescata las agrupadoras huérfanas y re-aplica las correcciones
// por cuenta memorizadas. Vive aquí para que la carga real y la prueba de
// variantes de lectura (`extraccion/variantes.ts`) recorran EXACTAMENTE el mismo
// camino: si una variante cuadra en la prueba, cuadra igual al reprocesar.
import { reclasificarHuerfanas, reclasificarSoloHojas, type FilaBorrador } from "./borrador";
import { planAplicarCorrecciones, type CorreccionCuenta, type FilaStagingCorreccion } from "./correcciones";
import { reclasificarNoImputables, type FilaCruda, type ResultadoTransform } from "./extraccion/transformar";

export type FilaPersistenciaBorrador = FilaCruda & {
  tipoFilaForzado: "agrupadora" | "movimiento" | null;
  desacoplada: boolean;
  omitida: boolean | null;
  padreManual: number | null;
};

function filaPersistenciaAStagingCorreccion(fila: FilaPersistenciaBorrador): FilaStagingCorreccion {
  return {
    filaNum: fila.filaNum,
    codigo: fila.codigo,
    codigoCrudo: fila.codigoCrudo,
    nombre: fila.nombre,
    tipoFila: fila.tipoFila,
    tipoFilaForzado: fila.tipoFilaForzado,
    saldoInicial: fila.saldoInicial,
    debitos: fila.debitos,
    creditos: fila.creditos,
    saldoFinal: fila.saldoFinal,
    desacoplada: fila.desacoplada,
    omitida: fila.omitida,
    padreManual: fila.padreManual,
  };
}

export function filaPersistenciaABorrador(fila: FilaPersistenciaBorrador): FilaBorrador {
  return {
    filaNum: fila.filaNum,
    codigo: fila.codigo,
    codigoCrudo: fila.codigoCrudo,
    nombre: fila.nombre,
    nivel: fila.nivel,
    tipoFila: fila.tipoFila,
    tipoFilaForzado: fila.tipoFilaForzado,
    desacoplada: fila.desacoplada,
    omitida: fila.omitida ?? undefined,
    padreManual: fila.padreManual,
    saldoInicial: fila.saldoInicial,
    debitos: fila.debitos,
    creditos: fila.creditos,
    saldoFinal: fila.saldoFinal,
  };
}

/** Registro de `correcciones_carga_balance` (solo los campos que se re-aplican). */
export type RegistroCorreccionCarga = {
  cuenta: string;
  nombre: string | null;
  tipoFilaForzado: string | null;
  desacoplada: boolean | null;
  omitida: boolean | null;
  padreCodigo: string | null;
};

/** Registros guardados del cliente → correcciones que entiende `planAplicarCorrecciones`. */
export function correccionesDeRegistros(registros: readonly RegistroCorreccionCarga[]): CorreccionCuenta[] {
  return registros.map((correccion) => ({
    cuenta: correccion.cuenta,
    nombre: correccion.nombre,
    tipoFilaForzado:
      correccion.tipoFilaForzado === "agrupadora" || correccion.tipoFilaForzado === "movimiento"
        ? correccion.tipoFilaForzado
        : null,
    desacoplada: correccion.desacoplada,
    omitida: correccion.omitida,
    padreCodigo: correccion.padreCodigo,
  }));
}

export type PreparacionCorrecciones = {
  filas: FilaPersistenciaBorrador[];
  cuentasAplicadas: string[];
  cantidad: number;
};

export function prepararFilasConCorreccionesGuardadas(
  filasCrudas: FilaCruda[],
  correcciones: CorreccionCuenta[],
): PreparacionCorrecciones {
  const filas: FilaPersistenciaBorrador[] = filasCrudas.map((fila) => ({
    ...fila,
    tipoFilaForzado: null,
    desacoplada: false,
    omitida: null,
    padreManual: null,
  }));
  if (correcciones.length === 0) {
    return { filas, cuentasAplicadas: [], cantidad: 0 };
  }

  const plan = planAplicarCorrecciones(filas.map(filaPersistenciaAStagingCorreccion), correcciones);
  const porFila = new Map(filas.map((fila) => [fila.filaNum, fila]));
  for (const cambio of plan.cambios) {
    const fila = porFila.get(cambio.filaNum);
    if (!fila) continue;
    if (cambio.tipoFila !== undefined) fila.tipoFila = cambio.tipoFila;
    if (cambio.tipoFilaForzado !== undefined) {
      fila.tipoFilaForzado = cambio.tipoFilaForzado;
    }
    if (cambio.desacoplada !== undefined) fila.desacoplada = cambio.desacoplada;
    if (cambio.omitida !== undefined) fila.omitida = cambio.omitida;
    if (cambio.padreManual !== undefined) fila.padreManual = cambio.padreManual;
  }
  return {
    filas,
    cuentasAplicadas: plan.cuentasAplicadas,
    cantidad: plan.cambios.length,
  };
}

/**
 * Prepara las filas del borrador de una lectura. MUTA `extr.filasCrudas` y
 * `extr.importReady` (igual que siempre lo hizo la Server Action: el staging
 * guarda las filas ya reclasificadas); quien necesite conservar la lectura
 * original pasa un clon.
 */
export function prepararFilasBorradorLectura(
  extr: Pick<ResultadoTransform, "filasCrudas" | "importReady">,
  correcciones: CorreccionCuenta[],
  opciones: { imputarSoloHojas: boolean },
): {
  preparacionCorrecciones: PreparacionCorrecciones;
  filasPersistencia: FilaPersistenciaBorrador[];
  filasBorrador: FilaBorrador[];
} {
  // Pie/total sin código («Total general», «Totales», marca del ERP) mal marcado
  // como movimiento → «total»: si no, se cuelga de la última agrupadora inflando su
  // Δ y se cuenta al cargar.
  reclasificarNoImputables(extr.filasCrudas);
  // Export TOTALMENTE JERÁRQUICO (opción del cliente `imputarSoloHojas`): imputar SOLO
  // las hojas — los subtotales (subcuenta + auxiliares listados como filas) se marcan
  // agrupadora para no contar doble. ANTES de reclasificarHuerfanas (para que el árbol
  // anide el detalle por orden) y del cálculo del borrador (para que el snapshot del
  // encabezado no cuente doble). `importReady` se sincroniza quitando los promovidos.
  if (opciones.imputarSoloHojas) {
    const promovidas = reclasificarSoloHojas(extr.filasCrudas);
    if (promovidas.length > 0) {
      const codigosProm = new Set(promovidas.map((f) => f.codigo));
      extr.importReady = extr.importReady.filter((c) => !codigosProm.has(c.code));
    }
  }
  // Agrupadoras HUÉRFANAS (sin hijos, con saldo) → movimiento: hojas imputables
  // que el ERP exportó sin desglose. Se suman al detalle para que el snapshot del
  // encabezado (chip Cuadrado/Descuadrado) refleje lo mismo que verá el borrador.
  const huerfanas = reclasificarHuerfanas(extr.filasCrudas);
  for (const f of huerfanas) {
    extr.importReady.push({ code: f.codigo, name: f.nombre, prevBalance: f.saldoInicial, balance: f.saldoFinal, debitos: f.debitos, creditos: f.creditos });
  }
  const preparacionCorrecciones = prepararFilasConCorreccionesGuardadas(extr.filasCrudas, correcciones);
  const filasPersistencia = preparacionCorrecciones.filas;
  const filasBorrador = filasPersistencia.map(filaPersistenciaABorrador);
  return { preparacionCorrecciones, filasPersistencia, filasBorrador };
}
