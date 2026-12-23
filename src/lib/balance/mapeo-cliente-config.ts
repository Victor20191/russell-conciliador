// Valores de `cuentas_cliente.origen_mapeo`. La memoria de mapeo tiene DOS
// granularidades, la cuenta y su grupo, y el origen dice quién lo decidió:
//   - `manual`        → regla del GRUPO de 6 dígitos (vale para todas sus
//                       imputables); es lo que escriben /config/mapeo y la
//                       homologación con alcance «todas las cuentas del grupo».
//   - `manual_cuenta` → EXCEPCIÓN de esa sola cuenta (homologación con alcance
//                       «solo esta cuenta»): no participa en la decisión del
//                       grupo y solo se aplica al código exacto.
//   - `manual_nivel`  → regla de un PREFIJO más corto que el grupo de 6 (2 o 4
//                       dígitos: «74*», «7405*»), puesta con «Todas las cuentas
//                       que empiezan por…». Vale para toda cuenta del prefijo que
//                       no tenga una regla manual más específica, y le gana a lo
//                       automático. Tiene origen propio para que las filas de 4
//                       dígitos que ya están en la memoria (cuentas exactas) no
//                       empiecen a arrastrar a sus subcuentas.
//   - `automatico`    → lo que dedujo la cascada (exacto/descripción/IA). En una
//                       auxiliar es la homologación con la que quedó en su última
//                       carga: si difiere de la de su grupo, vale para esa cuenta.
//   - `pendiente`     → marcador «Pendiente por Asignar»: la cuenta se deja
//                       deliberadamente SIN estándar (`cuenta_6_russell = null`)
//                       en vez de forzar una homologación. Sigue contando como
//                       sin homologar para el prevalidador (no es un mapeo),
//                       pero es STICKY: la cascada no debe auto-mapearla en la
//                       siguiente carga, y el volcado automático del PUC no
//                       debe pisarla. Ver `esPendienteCodigo`.
import { cruzaClaseContable } from "./clase-contable";

export const ORIGEN_AUTOMATICO = "automatico";
export const ORIGEN_MANUAL_GRUPO = "manual";
export const ORIGEN_MANUAL_CUENTA = "manual_cuenta";
export const ORIGEN_MANUAL_NIVEL = "manual_nivel";
export const ORIGEN_PENDIENTE = "pendiente";

/** Longitudes de prefijo que admite una regla de nivel (el grupo de 6 tiene su propio origen). */
export const LONGITUDES_REGLA_NIVEL = [4, 2] as const;

/** Cualquier mapeo puesto por una persona: el volcado automático nunca lo pisa. */
export function esMapeoManual(origen: string | null | undefined): boolean {
  return origen === ORIGEN_MANUAL_GRUPO || origen === ORIGEN_MANUAL_CUENTA || origen === ORIGEN_MANUAL_NIVEL;
}

/** Regla de un prefijo de 2 o 4 dígitos («74*», «7405*»). */
export function esReglaNivel(origen: string | null | undefined): boolean {
  return origen === ORIGEN_MANUAL_NIVEL;
}

/** Clave de una regla de nivel en el mapa de `construirConfigMapeoCliente`: «74*». Nunca choca
 *  con el código exacto de una cuenta corta («7405» imputable). */
export function claveReglaNivel(prefijo: string): string {
  return `${prefijo}*`;
}

/** ¿Este código puede llevar una regla de nivel? Solo prefijos de 2 o 4 dígitos. */
export function esPrefijoReglaNivel(code: string): boolean {
  return /^\d+$/.test(code) && (LONGITUDES_REGLA_NIVEL as readonly number[]).includes(code.length);
}

/** Marcador «Pendiente por Asignar»: decisión humana de NO homologar todavía. */
export function esPendiente(origen: string | null | undefined): boolean {
  return origen === ORIGEN_PENDIENTE;
}

/**
 * ¿El volcado automático del PUC (`persistirCargue`) debe respetar esta fila
 * sin pisarla? Cubre tanto lo puesto a mano (`esMapeoManual`) como el
 * marcador «Pendiente por Asignar»: ambos son decisiones humanas explícitas
 * que una carga automática nunca debe revertir en silencio.
 */
export function esProtegidoDeAutomatico(origen: string | null | undefined): boolean {
  return esMapeoManual(origen) || esPendiente(origen);
}

/** Excepción de una sola cuenta (no arrastra al resto del grupo de 6 dígitos). */
export function esExcepcionCuenta(origen: string | null | undefined): boolean {
  return origen === ORIGEN_MANUAL_CUENTA;
}

/**
 * ¿Esta fila de memoria puede gobernar la homologación de su cuenta?
 *
 * Una regla AUTOMÁTICA que cruza de clase contable no entra: la memoria tiene
 * PRIORIDAD sobre toda la cascada (`calcularBalance` la consulta antes que el
 * barrido exacto), así que un error de la IA guardado en `cuentas_cliente` se
 * volvía permanente —nunca se volvía a revisar en las cargas siguientes— y se
 * reaplicaba período tras período. Descartarla aquí devuelve esa cuenta a la
 * cascada (que sí respeta la clase) sin borrar nada en base de datos, y hace la
 * corrección retroactiva: cualquier cliente con reglas ya contaminadas se limpia
 * en su próxima carga, cuando el volcado del PUC reescriba la fila con lo que
 * calculó la cascada.
 *
 * Lo MANUAL siempre gobierna: es una decisión humana explícita y a veces cruzar
 * de clase es justo lo que se quiere (reclasificar una cuenta mal codificada por
 * el ERP). Ver `clase-contable.ts`.
 */
export function reglaMapeoAplicable(fila: FilaMapeoCliente): boolean {
  if (esMapeoManual(fila.origenMapeo)) return true;
  return !cruzaClaseContable(fila.code, fila.cuenta6Russell);
}

/**
 * ¿Este código puede ser una cuenta del PUC del cliente? Solo dígitos. Las filas
 * de pie de un archivo («Total general», «Totales», «Procesado en: …») llegaban
 * al detalle con código VACÍO en cargues de julio de 2026 —antes de que
 * `reclasificarNoImputables` las apartara— y el volcado del PUC las escribía en
 * `cuentas_cliente` como una cuenta más (código "", nivel 2). Son inertes para la
 * homologación (`construirConfigMapeoCliente` ignora códigos cortos) pero
 * ensucian el PUC del cliente en /config/mapeo. El volcado las descarta con esto.
 */
export function esCodigoCuentaCliente(code: string): boolean {
  return /^\d+$/.test(code);
}

/** Nivel PUC que corresponde a la longitud del código del cliente. */
export function nivelPorCodigo(code: string): number {
  return code.length;
}

export type FilaMapeoCliente = {
  id?: number;
  code: string;
  cuenta6Russell: string | null;
  coincidencia: unknown;
  origenMapeo: string | null;
  actualizadoEn?: Date | string | null;
};

export type ConfigMapeoCliente = {
  std: string;
  coincidencia: number | null;
};

function instante(valor: Date | string | null | undefined): number {
  if (valor instanceof Date) return valor.getTime();
  if (typeof valor === "string") {
    const n = Date.parse(valor);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/**
 * Orden canónico de una memoria por grupo de seis dígitos:
 * manual > automático; fila exacta de nivel 6 > descendiente; edición más
 * reciente > antigua; mayor coincidencia; y finalmente código/id para que nunca
 * dependa del orden que PostgreSQL decida devolver.
 */
function comparar(a: FilaMapeoCliente, b: FilaMapeoCliente, cuenta6: string): number {
  const manualA = a.origenMapeo === "manual" ? 1 : 0;
  const manualB = b.origenMapeo === "manual" ? 1 : 0;
  if (manualA !== manualB) return manualB - manualA;

  const exactaA = a.code === cuenta6 ? 1 : 0;
  const exactaB = b.code === cuenta6 ? 1 : 0;
  if (exactaA !== exactaB) return exactaB - exactaA;

  const fechaA = instante(a.actualizadoEn);
  const fechaB = instante(b.actualizadoEn);
  if (fechaA !== fechaB) return fechaB - fechaA;

  const coincidenciaA = a.coincidencia == null ? -1 : Number(a.coincidencia);
  const coincidenciaB = b.coincidencia == null ? -1 : Number(b.coincidencia);
  if (coincidenciaA !== coincidenciaB) return coincidenciaB - coincidenciaA;

  const porCodigo = a.code.localeCompare(b.code);
  if (porCodigo !== 0) return porCodigo;
  return (a.id ?? 0) - (b.id ?? 0);
}

/**
 * Memoria de mapeo del cliente lista para consultar, con DOS tipos de clave en el
 * mismo mapa: la cuenta de 6 dígitos (regla del grupo) y el código exacto de las
 * cuentas con excepción propia. Se lee siempre con `resolverMapeoCliente`, que
 * prueba primero la cuenta exacta y luego su grupo.
 *
 * Una auxiliar `automatico` que quedó distinta de su grupo entra también con su código
 * exacto: así la carga siguiente la homologa igual que la anterior. No le quita nada a lo
 * manual: poner una regla de grupo o de nivel reescribe como `manual` todas sus cuentas.
 *
 * Las excepciones (`manual_cuenta`) quedan FUERA de la elección del grupo: si
 * participaran, arreglar una sola auxiliar movería a todas sus hermanas (una fila
 * `manual` gana la elección) y ese es justo el efecto que la excepción evita.
 *
 * Las reglas de nivel (`manual_nivel`, prefijos de 2 o 4 dígitos) entran con su
 * propia clave («74*», `claveReglaNivel`) y DESPLAZAN a lo automático que cubren:
 * una memoria automática de grupo (o de una cuenta corta) bajo «74*» sale del mapa
 * para que la cuenta caiga en la regla puesta por una persona. Lo manual más
 * específico (regla de grupo, excepción de cuenta, regla de 4 bajo una de 2) se
 * conserva y gana.
 */
export function construirConfigMapeoCliente(
  filas: FilaMapeoCliente[],
): Map<string, ConfigMapeoCliente> {
  const grupos = new Map<string, FilaMapeoCliente[]>();
  const excepciones = new Map<string, FilaMapeoCliente>();
  const niveles = new Map<string, FilaMapeoCliente>();
  for (const fila of filas) {
    if (!fila.cuenta6Russell) continue;
    if (esReglaNivel(fila.origenMapeo) && esPrefijoReglaNivel(fila.code)) {
      const previa = niveles.get(fila.code);
      if (!previa || comparar(fila, previa, fila.code) < 0) niveles.set(fila.code, fila);
      continue;
    }
    if (fila.code.length < 4) continue;
    // Una regla automática que cruza de clase contable no gobierna: vuelve a la
    // cascada en vez de blindar el error para siempre (`reglaMapeoAplicable`).
    if (!reglaMapeoAplicable(fila)) continue;
    if (esExcepcionCuenta(fila.origenMapeo) || fila.code.length < 6) {
      // `code` es único por cliente, pero el desempate deja el resultado estable
      // aunque lleguen filas repetidas desde otra fuente.
      const previa = excepciones.get(fila.code);
      if (!previa || comparar(fila, previa, fila.code) < 0) excepciones.set(fila.code, fila);
      continue;
    }
    const cuenta6 = fila.code.slice(0, 6);
    const grupo = grupos.get(cuenta6);
    if (grupo) grupo.push(fila);
    else grupos.set(cuenta6, [fila]);
  }

  // Lo automático que una regla de nivel cubre no gobierna: la decisión de una
  // persona sobre todo el prefijo manda sobre lo que dedujo la cascada.
  const prefijosNivel = [...niveles.keys()];
  const cubiertaPorNivel = (code: string) => prefijosNivel.some((p) => code.startsWith(p));

  const config = new Map<string, ConfigMapeoCliente>();
  for (const [cuenta6, grupo] of grupos) {
    const elegida = [...grupo].sort((a, b) => comparar(a, b, cuenta6))[0];
    if (!elegida?.cuenta6Russell) continue;
    if (!esMapeoManual(elegida.origenMapeo) && cubiertaPorNivel(cuenta6)) continue;
    config.set(cuenta6, {
      std: elegida.cuenta6Russell,
      coincidencia:
        elegida.coincidencia == null ? null : Number(elegida.coincidencia),
    });
    for (const fila of grupo) {
      if (fila.code.length <= 6 || esMapeoManual(fila.origenMapeo)) continue;
      if (fila.cuenta6Russell === elegida.cuenta6Russell) continue;
      excepciones.set(fila.code, fila);
    }
  }
  // Después del grupo: si la excepción es de una cuenta de 6 dígitos, la cuenta ES
  // el grupo y debe ganar.
  for (const [code, fila] of excepciones) {
    if (!esMapeoManual(fila.origenMapeo) && cubiertaPorNivel(code)) continue;
    config.set(code, {
      std: fila.cuenta6Russell!,
      coincidencia: fila.coincidencia == null ? null : Number(fila.coincidencia),
    });
  }
  for (const [prefijo, fila] of niveles) {
    config.set(claveReglaNivel(prefijo), {
      std: fila.cuenta6Russell!,
      coincidencia: fila.coincidencia == null ? null : Number(fila.coincidencia),
    });
  }
  return config;
}

/**
 * Lee la memoria para una cuenta del cliente: primero su excepción por código
 * exacto, luego la regla de su grupo de 6 dígitos y, si no hay, la regla de nivel
 * más específica que la cubra (4 dígitos antes que 2).
 */
export function resolverMapeoCliente<T>(
  config: ReadonlyMap<string, T> | undefined,
  code: string,
): T | undefined {
  if (!config) return undefined;
  const directa = config.get(code) ?? config.get(code.slice(0, 6));
  if (directa !== undefined) return directa;
  for (const largo of LONGITUDES_REGLA_NIVEL) {
    if (code.length < largo) continue;
    const porNivel = config.get(claveReglaNivel(code.slice(0, largo)));
    if (porNivel !== undefined) return porNivel;
  }
  return undefined;
}

/**
 * ¿Esta cuenta del cliente quedó marcada «Pendiente por Asignar»? `pendientes`
 * guarda códigos con AMBAS granularidades (grupo de 6 dígitos o excepción de
 * una cuenta exacta), igual que `resolverMapeoCliente`: primero el código
 * exacto y, si no hay, su grupo. Así una cuenta NUEVA que aparezca en una carga
 * futura bajo un grupo ya marcado pendiente hereda el marcador sin tener su
 * propia fila en `cuentas_cliente` todavía.
 */
export function esPendienteCodigo(
  pendientes: Set<string> | undefined,
  code: string,
): boolean {
  if (!pendientes || pendientes.size === 0) return false;
  return pendientes.has(code) || pendientes.has(code.slice(0, 6));
}

/**
 * Fila que GOBIERNA un grupo de seis dígitos entre `filas`: aplica el mismo orden
 * canónico que `construirConfigMapeoCliente` (manual > exacta de nivel 6 > más
 * reciente > mayor coincidencia > código/id) y descarta lo que no puede gobernar:
 * filas sin estándar, códigos cortos, reglas automáticas que cruzan de clase y
 * excepciones de cuenta. `undefined` si nadie gobierna el grupo.
 *
 * Sirve para explicar UNA decisión —qué regla manda sobre esta auxiliar y de dónde
 * sale— sin construir el mapa completo; el mapa sigue siendo la autoridad de la carga.
 */
export function elegirReglaGrupo(
  filas: readonly FilaMapeoCliente[],
  cuenta6: string,
): FilaMapeoCliente | undefined {
  const candidatas = filas.filter(
    (f) =>
      !!f.cuenta6Russell &&
      f.code.length >= 6 &&
      f.code.slice(0, 6) === cuenta6 &&
      !esExcepcionCuenta(f.origenMapeo) &&
      reglaMapeoAplicable(f),
  );
  if (candidatas.length === 0) return undefined;
  return [...candidatas].sort((a, b) => comparar(a, b, cuenta6))[0];
}
