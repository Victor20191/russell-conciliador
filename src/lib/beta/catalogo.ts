// Catálogo de las FUNCIONES EN BETA (puro): qué funciones se pueden encender o
// apagar en Parametrización › Parámetros de alertas y su valor de fábrica. La tabla
// `funciones_beta` solo guarda lo que un administrador cambió; sin fila manda el
// valor de fábrica de aquí.

export const CLAVES_FUNCION_BETA = ["balance_probar_variantes", "modulos_probar_variantes"] as const;
export type ClaveFuncionBeta = (typeof CLAVES_FUNCION_BETA)[number];

export type FuncionBetaDef = {
  clave: ClaveFuncionBeta;
  nombre: string;
  descripcion: string;
  dondeAplica: string;
  /** Valor cuando nadie la ha cambiado. */
  defecto: boolean;
  /**
   * Permiso para usarla y para encenderla o apagarla. Tipo literal a propósito:
   * las acciones lo citan textual y el compilador obliga a que coincidan.
   */
  permiso: "perfiles_carga:administrar";
};

export const FUNCIONES_BETA: readonly FuncionBetaDef[] = [
  {
    clave: "balance_probar_variantes",
    nombre: "Probar variantes de lectura del balance",
    descripcion:
      "Vuelve a leer el archivo cargado con el motor actual combinando opciones por rondas (convención del crédito, débitos y créditos, columnas de montos, columna de código, primera fila, hoja, cuentas de detalle, terceros, «Imputar solo hojas» y las correcciones guardadas) y muestra cuál deja el borrador cuadrado. Si ninguna lo logra, propone los arreglos por cuenta del borrador y dice si la diferencia viene del archivo. No usa IA ni guarda nada: la variante elegida se aplica con «Reprocesar sin IA».",
    dondeAplica: "Cargar balance › Ajustar estructura del archivo. Solo la ven los administradores.",
    defecto: true,
    permiso: "perfiles_carga:administrar",
  },
  {
    clave: "modulos_probar_variantes",
    nombre: "Probar variantes del mapeo de un patrón",
    descripcion:
      "Cuando la prueba del mapeo no queda lista, vuelve a leer la muestra con otra hoja, otra fila de títulos, otra columna del valor, los campos señalados, los rangos de vencimiento, las filas de total, la forma del NIT y el tipo de formato, y muestra las lecturas que sí coinciden con el archivo. Descarta las que cuadran porque dejan de leer filas. Si ninguna sirve, dice de dónde sale la diferencia. No usa IA ni guarda nada: la variante elegida llena el mapeo y se guarda con el patrón.",
    dondeAplica: "Módulos › Patrones de archivo › editor del patrón, en la prueba del mapeo. Solo la ven los administradores.",
    defecto: true,
    permiso: "perfiles_carga:administrar",
  },
];

export function esClaveFuncionBeta(valor: unknown): valor is ClaveFuncionBeta {
  return typeof valor === "string" && (CLAVES_FUNCION_BETA as readonly string[]).includes(valor);
}

export function getFuncionBetaDef(clave: ClaveFuncionBeta): FuncionBetaDef {
  return FUNCIONES_BETA.find((f) => f.clave === clave)!;
}
