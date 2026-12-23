// Filas de `cuentas_cliente` que deja una carga de balance: la memoria con la que se
// homologa la carga siguiente. Lógica PURA (sin BD) para poder comprobar lo único que
// importa: que volver a cargar el mismo archivo dé la misma homologación.
//
// Cada imputable recuerda la homologación con la que QUEDÓ en el balance. Hasta el
// 22/Dic/2026 se guardaba para todas la del grupo de 6 dígitos (la de mayor coincidencia
// entre sus cuentas): el balance decía una cosa, la memoria otra, y la carga siguiente
// cambiaba cuentas sin que nadie lo pidiera. Caso real (GRUPO AFIN, 413538): «Venta de
// mercancía excluida» quedó en 410530 en el balance por cuenta y pasó sola a 410505
// (gravados) en el de por terceros, arrastrada por su hermana «Mercancía gravada».
//
// La fila del grupo de 6 dígitos sigue existiendo, para las cuentas que el cliente abra
// después y para las que quedaron sin homologar.
import { construirConfigMapeoCliente, esCodigoCuentaCliente, nivelPorCodigo, ORIGEN_AUTOMATICO, type ConfigMapeoCliente } from "./mapeo-cliente-config";

export type FilaDetalleMemoria = {
  cuenta8: string;
  cuenta6: string;
  nombreCuenta: string;
  cuenta6Russell: string | null;
  coincidencia: number | null;
};

export type FilaMemoriaCarga = {
  code: string;
  level: number;
  name: string;
  std: string | null;
  coincidencia: number | null;
};

export function filasMemoriaDeCarga(
  filas: readonly FilaDetalleMemoria[],
  configCliente: ReadonlyMap<string, ConfigMapeoCliente>,
  nombreDeGrupo: (cuenta6: string) => string | null | undefined = () => undefined,
): FilaMemoriaCarga[] {
  const configCalculada = construirConfigMapeoCliente(
    filas.map((f, id) => ({
      id,
      code: f.cuenta8,
      cuenta6Russell: f.cuenta6Russell,
      coincidencia: f.coincidencia,
      origenMapeo: ORIGEN_AUTOMATICO,
    })),
  );
  // Una sola regla canónica por grupo: la memoria existente gana; en grupos nuevos se
  // elige de forma determinista entre los resultados del cálculo. Las claves de más de 6
  // dígitos (cuenta exacta) no son reglas de grupo y no entran.
  const reglaGrupo = new Map(configCalculada);
  for (const [clave, config] of configCliente) {
    if (clave.length === 6) reglaGrupo.set(clave, config);
  }

  // Una fila por código: imputables con su nombre real y grupos de seis con el rótulo
  // REAL del PUC si ya existe; nunca el nombre del estándar Russell.
  const memoria = new Map<string, FilaMemoriaCarga>();
  for (const f of filas) {
    // Un pie de archivo sin código («Total general», «Procesado en: …») no es una
    // cuenta del PUC: no se memoriza aunque hubiera llegado al detalle.
    if (!esCodigoCuentaCliente(f.cuenta8)) continue;
    const grupo = reglaGrupo.get(f.cuenta6);
    const stdGrupo = grupo?.std ?? f.cuenta6Russell;
    const coincidenciaGrupo = grupo?.coincidencia ?? f.coincidencia;
    // Una cuenta de 6 dígitos o menos ES la regla que se guarda bajo su código.
    const propia = f.cuenta8.length > 6 && f.cuenta6Russell != null;
    memoria.set(f.cuenta8, {
      code: f.cuenta8,
      level: nivelPorCodigo(f.cuenta8),
      name: f.nombreCuenta || f.cuenta8,
      std: propia ? f.cuenta6Russell : stdGrupo,
      coincidencia: propia ? f.coincidencia : coincidenciaGrupo,
    });
    if (f.cuenta6 !== f.cuenta8 && !memoria.has(f.cuenta6)) {
      memoria.set(f.cuenta6, {
        code: f.cuenta6,
        level: 6,
        name: nombreDeGrupo(f.cuenta6) ?? f.cuenta6,
        std: stdGrupo,
        coincidencia: coincidenciaGrupo,
      });
    }
  }
  return [...memoria.values()];
}
