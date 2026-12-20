// DESCRIPTORES por módulo de conciliación (Inventarios, Cartera, CxP, Ingresos,
// Activos Fijos, Nómina). Fuente ÚNICA de la forma de cada módulo: sus columnas, cuál
// es el CLASIFICADOR (la dimensión por la que se consolida → cuenta de 4 díg) y cuál es
// el VALOR monetario (lo que se suma). El motor genérico de importación
// (`src/lib/modulos/extraccion/*`) se parametriza con esto — NO hay tablas por módulo ni
// pipelines duplicados; agregar un módulo = agregar un descriptor.
//
// Es «esquema fijo por módulo»: las columnas están fijas en código, pero el MOTOR que las
// procesa es genérico. `moduloCodigo` reutiliza los `Module.code` de `/config/modulos`
// (INV, CAR, CXP, ING, AFI, NOM) para alinear con los «campos mínimos» y `ClientModule`.

import { esRotuloEdad } from "./cartera/edades";
import { etiquetaAgruparPor, OPCIONES_AGRUPAR_POR, rolDeAgruparPor, type AgruparPorNomina } from "./nomina/agrupar-por";
import type { TipoAlertaComentario } from "./comentarios-alertas";

// "numero" = cantidad/conteo (miles, sin $); "moneda" = monto en pesos (con $).
export type TipoColumna = "texto" | "numero" | "moneda" | "fecha";

/** Una columna esperada del archivo del módulo (rol interno + cómo se mapea/valida). */
export type RolColumna = {
  /** Clave interna estable, p. ej. "valorTotal". Se usa en el spec y en `datos`. */
  nombre: string;
  /** Etiqueta legible para el editor de columnas del wizard. */
  etiqueta: string;
  /**
   * Plural de la etiqueta, para los textos de la asignación masiva («a estos 12 …»). Solo hace
   * falta cuando pluralizar la primera palabra no sirve: «Cuenta contable o grupo de activo» da
   * «cuentas contable o grupo…». Ausente → se deduce (`pluralClasificador`).
   */
  etiquetaPlural?: string;
  tipo: TipoColumna;
  /** Si es obligatoria en el archivo (bloquea la confirmación si falta). */
  requerido: boolean;
  /** Palabras clave del encabezado para el auto-mapeo heurístico (además de la etiqueta). */
  sinonimos?: string[];
};

/**
 * Regla de derivación de una columna faltante:
 *  - `producto`  = multiplica dos columnas (valorTotal = cantidad × valorUnitario).
 *  - `cociente`  = divide dos columnas (valorUnitario = valorTotal ÷ cantidad).
 * Si el archivo trae la columna destino, el transform la respeta (no la pisa) y, en el
 * caso `producto`, avisa si no concuerda con el cálculo.
 */
export type Derivacion = { producto: [string, string] } | { cociente: [string, string] };

/** Punto de verificación MANUAL al cargar (checklist de novedades, estilo balance). */
export type Verificacion = { id: string; texto: string };

/**
 * Configuración del cruce entre el auxiliar del módulo y el balance por tercero.
 * La activación es explícita por módulo para que habilitarlo o retirarlo no requiera
 * cambiar la página, las consultas ni la pestaña que presentan el resultado.
 */
export interface ConfiguracionCrucePorTercero {
  habilitado: boolean;
  /** Rol que identifica al tercero (default `"tercero"`). */
  rolClave?: string;
  /** Rol con el nombre del tercero cuando viene en una columna aparte. */
  rolNombre?: string;
  /** Rol con el dígito de verificación, cuando el reporte lo trae en columna aparte. */
  rolDv?: string;
  /** Rol con la sucursal/agencia del tercero. */
  rolSucursal?: string;
  /**
   * Cuentas Russell de SEIS dígitos contra las que se concilia el módulo. Acota el lado
   * contable dentro de las cuentas de 4 díg. del prevalidador: Cartera concilia
   * 130505/130510/280505, no todo el grupo 13 (RF-CXC-04/05). Lo que el tercero tenga en
   * las demás cuentas del grupo se informa aparte, sin entrar al renglón.
   * Vacío/ausente = sin acotar (comportamiento actual).
   *
   * Desde el 27/Sep/2026 es el valor de FÁBRICA: la lista vigente (y el origen nacional/exterior)
   * se administra en /config/prevalidador (`cuentas_conciliacion_modulo`) y el servidor la aplica
   * con `resolverDescriptorVigente`. Aquí sirve para la siembra y los cierres anteriores.
   */
  cuentasRussell6?: readonly string[];
  /**
   * El módulo concilia por tercero con DETALLE: guarda el nivel de cada fila (tercero o
   * documento), su imputabilidad, la clave canónica del NIT, la cuenta y el origen del
   * archivo; materializa los saldos por tercero y exige que todo el saldo quede atribuido.
   * Es lo que comparten Cartera y Cuentas por Pagar. Ausente = cruce por tercero simple.
   */
  detalleTercero?: boolean;
  /**
   * Cuentas Russell de 6 dígitos que dicen el ORIGEN de una fila por su cuenta: la del exterior
   * (se factura en divisa) y la nacional. El resto de cuentas del módulo no deciden el origen.
   */
  cuentasExterior?: string[];
  cuentasNacional?: string[];
  /** El cierre en firme del módulo exige además que el cruce por tercero esté resuelto. */
  exigidoParaCierre?: boolean;
  /**
   * Solo cruzar contra un balance cerrado que conserve el detalle por tercero (Cartera y CxP,
   * 18/Oct/2026; antes solo se PREFERÍA): el cruce contable y el por tercero usan ese mismo balance.
   * Sin él, la cédula no se calcula y la pestaña pide cargar y cerrar uno «Por terceros».
   */
  exigirBalanceConTerceros?: boolean;
  /**
   * Naturaleza del MÓDULO para el lado contable del cruce por tercero: «D» (cartera) lee
   * todas sus cuentas con el signo del balance (débito +, crédito −) y «C» (cuentas por
   * pagar) con el signo invertido. El factor por cuenta del prevalidador muestra positiva
   * cada cuenta según su clase, y así un anticipo (280505 en cartera) SUMABA al saldo del
   * tercero en vez de restarlo, como sí lo resta el auxiliar: una diferencia falsa del doble
   * del anticipo. Ausente = factor por cuenta (comportamiento anterior).
   */
  naturaleza?: "D" | "C";
}

/**
 * FAMILIA de columnas dinámicas: un grupo de columnas cuyo NÚMERO y cuyos RÓTULOS los pone
 * el archivo, no el descriptor. Nace con los rangos de vencimiento de cartera, donde cada
 * ERP publica entre 4 y 9 baldes («1 - 30 DIAS», «De 1 a 90», «<== 90-») y ninguno coincide
 * con otro: declararlos como columnas fijas era imposible.
 *
 * El sugeridor detecta las columnas con `detector`, las retira del reparto de roles y las
 * guarda en `SpecModulo.familias[nombre]`; el transform las lee a `datos[nombre]` como un
 * objeto `rótulo → valor`.
 */
export type FamiliaDinamica = {
  /** Clave interna, p. ej. "edades". Es la llave en el spec y en `datos`. */
  nombre: string;
  etiqueta: string;
  tipo: TipoColumna;
  /** ¿El encabezado de esta columna pertenece a la familia? (puro, sin estado). */
  detector: (encabezado: unknown) => boolean;
};

/**
 * Deriva el VALOR monetario de la fila a partir de una familia cuando el archivo no trae
 * la columna de total, o cuando la trae vacía. `prevalece: "familia"` implementa la regla
 * acordada con la firma para cartera (RF-CXC-09): si la suma de las edades y el total
 * reportado difieren, manda la suma de las edades.
 */
export type ValorDerivadoFamilia = {
  deFamilia: string;
  prevalece: "familia" | "columna";
};

/**
 * Cuenta Russell de 6 dígitos que la cédula contable concilia aunque su subgrupo NO esté en los
 * prefijos del prevalidador del módulo (Nómina 251010, Ingresos 422005). El prevalidador no se
 * toca (su huella y sus aprobaciones siguen igual): la cuenta se lee por su saldo final, como toda
 * la cédula, y el signo sale de su clase (crédito positivo).
 */
export type CuentaAdicionalCedula = { cuenta: string };

/**
 * Subgrupo de 4 dígitos que, en una cédula a 4, se ABRE a sus cuentas de 6 (Activos fijos 1592:
 * cada depreciación acumulada es su propio renglón). `naturaleza` fija el signo de presentación de
 * esas cuentas: la 1592 es correctora del activo (crédito) aunque su clase sea débito.
 */
export type SubgrupoAbiertoCedula = { subgrupo: string; naturaleza: "D" | "C" };

/**
 * Roles de importe que se suman entre sí. `efecto` completa la frase del aviso de columna doble:
 * «Los dos {efecto}» («se suman al costo del activo»).
 */
export type GrupoImportesQueSeSuman = { roles: readonly string[]; efecto: string };

/**
 * Segundo valor del archivo que cruza contra una cuenta RELACIONADA con la del clasificador:
 * en Activos fijos, la depreciación acumulada de un activo de 1520 cruza contra la 159210.
 */
export type ValorRelacionadoCedula = {
  /** Rol monetario del archivo (p. ej. `depreciacion`). Se suma en valor absoluto. */
  rol: string;
  /** Subgrupo del activo → cuenta de 6 donde cruza su valor relacionado. */
  pares: readonly { subgrupo: string; cuenta6: string }[];
};

/**
 * Lo que la cédula contable concilia además de los prefijos del prevalidador. `cuentas6` y
 * `cuentasAdicionales` son valores de FÁBRICA y `subgrupos4` no tiene: los vigentes se administran en
 * /config/prevalidador (`resolverDescriptorVigente`); los subgrupos abiertos y el valor relacionado
 * siguen aquí.
 */
export interface ConfiguracionCedula {
  /**
   * Cuentas de 6 que acotan una cédula a 6 SOLO en la cédula (Ingresos: las siete de la 41). Manda
   * sobre `crucePorTercero.cuentasRussell6` para la cédula y deja intacto el cruce por tercero.
   */
  cuentas6?: readonly string[];
  /**
   * Subgrupos de 4 que concilia una cédula a 4 (Inventarios, Activos fijos): las cuentas PROPIAS del
   * módulo, independientes de las reglas del prevalidador. SIN valor de fábrica: ausente = todos los
   * subgrupos bajo los prefijos (cómo se concilió hasta el 29/Sep/2026). La pone
   * `resolverDescriptorVigente` desde /config/prevalidador o desde el cierre en firme.
   */
  subgrupos4?: readonly string[];
  cuentasAdicionales?: readonly CuentaAdicionalCedula[];
  /**
   * Cuentas de 6 que se MUESTRAN sin conciliar (Nómina, 1/Oct/2026): al final del cruce, colapsadas,
   * con su saldo y lo que el módulo les asigna, fuera de los totales, las marcas y el cierre. Se
   * pueden asignar en el Consolidado. Valor de fábrica; los vigentes salen de /config/prevalidador.
   */
  cuentasVisibles?: readonly string[];
  subgruposAbiertos?: readonly SubgrupoAbiertoCedula[];
  valorRelacionado?: ValorRelacionadoCedula;
  /**
   * Roles monetarios que se capitalizan en la cuenta del activo y SUMAN a su costo en la cédula
   * (Activos fijos: adiciones, mejoras y valorización, 17/Oct/2026). El valor del archivo (y su
   * control de total) sigue siendo solo el costo.
   */
  sumaAlCosto?: readonly string[];
  /**
   * Rol que cruza contra una cuenta correctora fija y RESTA del neto (Activos fijos: el deterioro
   * contra la 159916, renglón 1599). Se presenta en negativo, como el saldo crédito del balance.
   */
  correctoraFija?: { rol: string; cuenta6: string };
}

export type DescriptorModulo = {
  /** Código del módulo (= `Module.code`). */
  codigo: string;
  label: string;
  columnas: RolColumna[];
  /** Columna que clasifica cada fila (→ consolidación `clasificador → cuenta4`). */
  clasificador: string;
  /**
   * Columna de respaldo cuando la del clasificador viene VACÍA en el archivo.
   * Nómina clasifica por CÓDIGO del concepto (estable entre períodos, es lo que se
   * carga masivamente en `/config/conceptos-nomina`), pero los archivos que no traen
   * la columna de código siguen clasificándose por el texto del concepto.
   */
  clasificadorAlterno?: string;
  /** Columna monetaria que se suma en la consolidación. */
  valor: string;
  /** Derivaciones de columnas faltantes (clave = columna destino). */
  derivar?: Record<string, Derivacion>;
  /** Columnas que NO deberían ser negativas (existencias/costos): generan alerta automática. */
  noNegativos?: string[];
  /**
   * Alertas de costo por referencia (Inventarios): costo cero con existencias, sin existencias
   * y con costo, y costo unitario 1. Nombra las columnas de cantidad, costo unitario y valor
   * total; sin este bloque el módulo no calcula estas alertas. Solo informan.
   */
  alertasCosto?: { cantidad: string; unitario: string; total: string };
  /**
   * Alertas que, presentes en el cargue, exigen un comentario por tipo para cerrar la conciliación
   * (`comentarios-alertas.ts`). No bloquean la carga ni el cruce.
   */
  alertasConComentario?: TipoAlertaComentario[];
  /**
   * Qué hacer con las filas en NEGRITA (subtotales del ERP) al importar:
   *  - sin bandera → se marcan `agrupadora` (no imputan, no se pueden rescatar por fila).
   *  - `true` → entran como `movimiento` OMITIDAS: tampoco imputan, pero el borrador las
   *    muestra tachadas con «Incluir», así que un falso positivo de la negrita se rescata
   *    a mano en vez de quedar invisible. Inventarios lo usa porque sus archivos marcan en
   *    negrita tanto el gran total como ítems corrientes.
   */
  negritaComoOmitida?: boolean;
  /**
   * Con un patrón de archivo, la carga pide SIEMPRE confirmar la columna del clasificador
   * (Inventarios: «Tipo de inventario»), igual que la fila del total. La respuesta vale solo
   * para ese cargue: la versión del patrón no cambia (`aplicarClasificadorDeCarga`).
   */
  confirmarClasificadorEnCarga?: boolean;
  /**
   * Con un patrón de archivo, la carga pregunta SIEMPRE «¿El archivo trae el valor total?»: Sí
   * con su ubicación (columna y fila) o No. Vale solo para ese cargue (`aplicarTotalDeCarga`).
   * Los seis módulos lo declaran desde el 19/Oct/2026 (antes solo Inventarios): sin la pregunta,
   * con un patrón que detecta solo, no había cómo asegurar que el control del total se hiciera.
   */
  confirmarTotalEnCarga?: boolean;
  /**
   * Con un patrón que lee la columna `agrupador` (Nómina: centro de costo / grupo), la carga
   * pregunta «¿Separar por centro de costo?». Con «No» ese cargue no lee la columna y consolida
   * solo por concepto; vale solo para ese cargue (`aplicarAgrupadorDeCarga`).
   */
  confirmarAgrupadorEnCarga?: boolean;
  /**
   * La carga pregunta SIEMPRE qué trae el archivo —facturas y notas crédito, o solo facturas, notas
   * crédito, devoluciones o notas débito— (Ingresos). Las notas crédito y las devoluciones restan, las
   * notas débito suman, y las tres van a renglones propios del Consolidado. Vale solo para ese
   * cargue (`aplicarContenidoDeCarga`, `ingresos/contenido-archivo.ts`).
   */
  confirmarContenidoEnCarga?: boolean;
  /**
   * El valor se concilia contra cuentas SIN impuestos (Ingresos → la 41). Cuando la columna o la
   * fórmula del valor lleva «total» en el rótulo, el editor pregunta UNA vez —al mapear— si
   * excluye el IVA, y la firma de lo confirmado viaja en el spec (`valor-sin-impuestos.ts`).
   */
  confirmarValorSinImpuestos?: boolean;
  /**
   * El clasificador trae pegada la CUENTA DEL CLIENTE (Activos fijos: «AF152805», «1524010500098»).
   * Al leer el archivo se extrae con el prefijo que declara el patrón (`SpecModulo.prefijoClasificador`)
   * y se guarda en la fila; el Consolidado la homologa como el balance y la PROPONE sin guardarla
   * (`cuenta-clasificador.ts`). Sin esto, el clasificador es solo un nombre de grupo.
   */
  cuentaDesdeClasificador?: boolean;
  /**
   * La carga pregunta QUÉ TRAE EL ARCHIVO: costo y depreciación, solo costo o solo depreciación
   * (Activos fijos). Unos ERP sacan las dos columnas juntas y otros imprimen dos reportes; leer la
   * depreciación como si fuera costo inflaría el activo y dejaría la 1592 en cero. Es del cargue,
   * no del formato: la respuesta va en el spec del lote y nunca en el perfil ni en el patrón.
   */
  confirmarContenidoActivosEnCarga?: boolean;
  /**
   * Con «Cargar», si el período ya tiene un cargue, la carga pregunta SIEMPRE si el archivo se agrega
   * a esa versión o crea una nueva que la reemplaza (Cartera, CxP y Nómina). Ingresos y Activos fijos
   * lo preguntan según lo que trae el archivo (`destino-carga.ts`).
   */
  preguntaDestinoEnCarga?: boolean;
  /** Preguntas de verificación manual que el usuario responde al confirmar la carga. */
  verificaciones?: Verificacion[];
  /** Verificaciones que obligatoriamente deben responderse «Sí» para promover. */
  verificacionesCriticasSi?: string[];
  /** Compuerta única del cruce por tercero y sus roles de columna. */
  crucePorTercero: ConfiguracionCrucePorTercero;
  /**
   * Columnas cuyo número y rótulos los pone el ARCHIVO (ver `FamiliaDinamica`). Un módulo
   * que no las declara se comporta exactamente como antes: el spec descarta cualquier
   * familia guardada y el transform no lee ninguna.
   */
  familiasDinamicas?: FamiliaDinamica[];
  /** De dónde sale `valor` cuando la columna del descriptor no basta. */
  valorDerivado?: ValorDerivadoFamilia;
  /**
   * Roles que admiten FORWARD-FILL: el archivo los imprime una vez (en una cabecera o en
   * la primera fila del bloque) y las filas siguientes los heredan. Hasta ahora solo el
   * clasificador podía arrastrarse; los reportes jerárquicos de cartera necesitan arrastrar
   * también el tercero y su nombre.
   */
  arrastrables?: string[];
  /**
   * Roles que identifican un ÍTEM para el fraccionamiento (`fraccionamiento.ts`). Sin esto
   * la llave se deduce por el nombre del rol (`/ref/i`), que en cartera no existe y deja la
   * llave en solo el clasificador: dos facturas distintas del mismo tercero se leían como
   * el mismo ítem.
   */
  rolesLlaveItem?: string[];
  /**
   * La NEGRITA del archivo marca estructura (encabezados de cuenta, subtotales por
   * tercero) y no solo decoración. Habilita la compuerta que verifica esa correlación
   * antes de usarla; sin ella la negrita nunca reclasifica una fila.
   */
  usarNegritaComoEstructura?: boolean;
  /**
   * Roles de texto que están LLENOS en una fila de detalle y VACÍOS en un subtotal (señal
   * `sin_detalle` de `subtotales.ts`). Por defecto se deducen: todo texto que no sea el
   * clasificador. Cartera lo declara porque su descriptor tiene nueve columnas de texto y
   * la mayoría (moneda, rango de edad, marca de sección) también viene vacía en las filas
   * de detalle: deducirlas apagaría la señal o la volvería un falso positivo.
   */
  rolesDetalle?: string[];
  /**
   * Roles que cambiaron de nombre: `{ nombreViejo: nombreNuevo }`. Los perfiles guardados
   * y el `datos` de los cargues anteriores se leen a través de este mapa, así que renombrar
   * un rol no deja huérfana la memoria del cliente.
   */
  aliasLegado?: Record<string, string>;
  /**
   * Nivel de la cuenta Russell contra la que cruza la cédula contable: 4 dígitos (el de
   * siempre: la fila del cruce es un subgrupo, 1435) o 6 (Nómina, RF-NOM-05: 510506 y
   * 720506 son renglones distintos aunque compartan la 5105/7205; Cartera y CxP, que concilian
   * contra sus `cuentasRussell6`: 130505 y 130510 no son la misma cartera). A 6 la homologación del
   * cliente guarda la cuenta completa (`consolidacion_modulo_cliente.cuenta_6`), las marcas
   * y el cierre en firme se llavean por ella y el lado contable se agrega por
   * `cuenta_6_russell`. Ausente = 4.
   */
  nivelCruce?: 4 | 6;
  /**
   * Ampliaciones de la cédula contable que no dependen del prevalidador: cuentas de 6 adicionales,
   * subgrupos abiertos a 6 y el valor relacionado del archivo (ver `ConfiguracionCedula`).
   * Ausente = la cédula es exactamente la de `nivelCruce` y los prefijos del prevalidador.
   */
  cedula?: ConfiguracionCedula;
  /**
   * Roles que hacen las veces de la columna de VALOR cuando el archivo no la trae: Nómina
   * separa devengos y deducciones (o débito y crédito) y el valor de la fila se deriva de
   * ellos (`valor-nomina.ts`). Con alguno mapeado, `valor` deja de contar como faltante.
   */
  valorAlterno?: string[];
  /**
   * Roles de importe que el módulo SUMA entre sí (Activos fijos: el costo y lo que se capitaliza
   * sobre él; la depreciación y el deterioro, que restan los dos del neto). Dos de un mismo grupo
   * mapeados a la misma columna toman su importe dos veces y el valor queda duplicado: el mapeo lo
   * avisa (`columna-doble.ts`). Roles que se restan o se excluyen entre sí no van aquí: compartir
   * columna los anula o los ignora, no los duplica (Nómina: devengo y deducción).
   */
  importesQueSeSuman?: readonly GrupoImportesQueSeSuman[];
  /**
   * Importes, además del valor, que el borrador suma en el renglón de cada grupo y en el total
   * general al pie (Activos fijos: la depreciación y el costo neto junto al costo de cada cuenta).
   * Un rol del descriptor o la clave de una familia de columnas (`CLAVE_EDADES`: todos los rangos
   * de vencimiento). Solo los que tiene sentido sumar: un valor unitario no va aquí.
   */
  sumasPorGrupo?: readonly string[];
  /** Capacidades propias de Nómina (ver `ConfiguracionNomina`). Ausente en los demás módulos. */
  nomina?: ConfiguracionNomina;
  /**
   * «Agrupar por» del Consolidado (11/Oct/2026): las dimensiones por las que se pueden agrupar los
   * renglones del cargue. `id` es lo que se guarda en `agrupar_por`; `rol`, la columna del descriptor
   * cuyos datos forman la clave. Se pregunta en cada carga (solo las que el mapeo trae) y se cambia
   * en el Consolidado. Hoy solo Nómina (código, nombre o cuenta del cliente); es el gancho para
   * evaluarlo en los demás módulos. Ausente = la clave es el clasificador, como siempre.
   */
  consolidado?: { agruparPor: { id: AgruparPorNomina; rol: string; etiqueta: string }[] };
};

/**
 * Lo que el motor hace de más cuando el descriptor es de NÓMINA. Cada capacidad es explícita
 * para que ningún otro módulo cambie de comportamiento por accidente.
 */
export interface ConfiguracionNomina {
  /**
   * Cada fila recibe su período (`datos.periodoDesde`/`periodoHasta`, «YYYY-MM») a partir de
   * la fecha de liquidación, el período impreso o el rango del acumulado (`nomina/periodo.ts`).
   * Como el cruce compara contra el SALDO FINAL del balance al corte, entran las filas del año del
   * corte hasta su mes (`spec.periodoHasta`); las posteriores y las de años anteriores quedan
   * como agrupadora con motivo `fuera_de_periodo`.
   */
  periodoPorFila: boolean;
  /**
   * El valor de la fila sale de devengo/deducción, débito/crédito o valor+tipo (devengo +,
   * deducción −) y se anota `datos.naturaleza`; el neto de Novasoft, los pies repetidos del
   * ERP y las filas sin concepto no imputan (`nomina/valor-nomina.ts`).
   */
  valorPorNaturaleza: boolean;
  /** Los roles `tipo: "fecha"` se guardan en ISO («YYYY-MM-DD»), también los seriales de Excel. */
  normalizarFechas: boolean;
}

const col =(nombre: string, etiqueta: string, tipo: TipoColumna, requerido = false, sinonimos?: string[]): RolColumna => ({ nombre, etiqueta, tipo, requerido, sinonimos });

/** Las cuatro clases del gasto y costo de personal con la misma numeración de subcuentas. */
const CLASES_GASTO_PERSONAL = ["5105", "5205", "7205", "7305"] as const;
const enLasCuatroClases = (subcuentas: readonly string[]): string[] =>
  CLASES_GASTO_PERSONAL.flatMap((clase) => subcuentas.map((s) => `${clase}${s}`));

/**
 * Subcuentas del gasto de personal que Nómina CONCILIA contra el archivo (1/Oct/2026, «cuentas
 * nomina.xlsx» en verde): salario integral, apoyo de sostenimiento, sueldos, horas extras,
 * comisiones, incapacidades, auxilio de transporte, primas extralegales, auxilios, bonificaciones,
 * dotación, seguros, indemnizaciones, licencias y otros.
 */
export const SUBCUENTAS_CONCILIA_NOMINA: readonly string[] = ["03", "05", "06", "15", "18", "24", "27", "42", "45", "48", "51", "54", "60", "86", "95"];

/**
 * Subcuentas que el auditor quiere VER pero no se concilian con el archivo de nómina (en rojo):
 * provisiones de prestaciones (cesantías, intereses, prima, vacaciones), capacitación, aportes
 * parafiscales y de seguridad social, y gastos médicos.
 */
export const SUBCUENTAS_VISIBLES_NOMINA: readonly string[] = ["30", "33", "36", "39", "63", "68", "69", "70", "72", "75", "78", "84"];

/**
 * Cuentas Russell de 6 dígitos que Nómina CONCILIA (RF-NOM-05; 1/Oct/2026): las 15 subcuentas de
 * `SUBCUENTAS_CONCILIA_NOMINA` en administración (5105), ventas (5205), mano de obra directa (7205)
 * y mano de obra indirecta (7305), que comparten numeración. Son las del PUC maestro Russell
 * (`prisma/data`). Hasta el 30/Sep eran 25 (las ocho de 5105, 5205 y 7205 y la 730505).
 */
export const CUENTAS_RUSSELL_NOMINA: readonly string[] = enLasCuatroClases(SUBCUENTAS_CONCILIA_NOMINA);

/**
 * Pasivos laborales de Nómina: cesantías consolidadas, intereses sobre cesantías, prima de servicios
 * y vacaciones consolidadas. Conciliaron por saldo final del 16/Sep al 1/Oct/2026; desde entonces son
 * SOLO VISIBLES (`CUENTAS_VISIBLES_NOMINA`). Fuera de los prefijos del prevalidador.
 */
export const CUENTAS_PASIVO_NOMINA: readonly string[] = ["251010", "251505", "252005", "252505"];

/**
 * Cuentas que Nómina muestra SIN conciliar (1/Oct/2026): las 12 subcuentas de
 * `SUBCUENTAS_VISIBLES_NOMINA` en las cuatro clases y los pasivos laborales. Van al final del cruce,
 * colapsadas, con su saldo y lo que el archivo les asigna, sin sumar a los totales ni pesar en el cierre.
 */
export const CUENTAS_VISIBLES_NOMINA: readonly string[] = [...enLasCuatroClases(SUBCUENTAS_VISIBLES_NOMINA), ...CUENTAS_PASIVO_NOMINA];

/**
 * Cuentas Russell de 6 dígitos de la 41 que concilia Ingresos (16/Sep/2026): los ingresos por
 * tarifa, exentos, excluidos y las devoluciones. Son todas las de la 41 en el plan estándar.
 */
export const CUENTAS_RUSSELL_INGRESOS: readonly string[] = ["410505", "410510", "410515", "410520", "410525", "410530", "417505"];

/**
 * Activos fijos: cada subgrupo depreciable y la cuenta de depreciación acumulada contra la que
 * cruza la depreciación del archivo. 1504, 1508 y 1512 no se deprecian.
 */
export const RELACION_DEPRECIACION_AFI: readonly { subgrupo: string; cuenta6: string }[] = [
  { subgrupo: "1516", cuenta6: "159205" },
  { subgrupo: "1520", cuenta6: "159210" },
  { subgrupo: "1524", cuenta6: "159215" },
  { subgrupo: "1528", cuenta6: "159220" },
  { subgrupo: "1540", cuenta6: "159235" },
  { subgrupo: "1584", cuenta6: "159280" },
];

/** Nivel de la cuenta Russell de la cédula contable del módulo (4 salvo que el descriptor diga 6). */
export function nivelCruceModulo(descriptor: Pick<DescriptorModulo, "nivelCruce"> | null | undefined): 4 | 6 {
  return descriptor?.nivelCruce === 6 ? 6 : 4;
}

/**
 * Catálogo de descriptores. Se pilotea con Inventarios (INV); los demás módulos se
 * agregan aquí con sus columnas + clasificador/valor y reusan TODO el motor.
 */
/**
 * Cartera y CxP: validaciones del auxiliar por tercero que exigen un comentario por tipo para cerrar
 * la conciliación. El documento repetido entre terceros no va aquí: bloquea aprobar el borrador. El
 * vencimiento imposible sí: su comentario es la aprobación de un senior o gerente del cliente.
 */
const ALERTAS_TERCERO_CON_COMENTARIO: TipoAlertaComentario[] = [
  "documentos_vs_cliente",
  "edades_vs_total",
  "saldo_contrario_tercero",
  "dias_vs_corte",
  "edad_vs_corte",
  "corte_deducido",
  // No bloquea: para cerrar, un senior o gerente del cliente lo aprueba con su comentario.
  "vencimiento_imposible",
];

export const MODULOS_IMPORT: Record<string, DescriptorModulo> = {
  INV: {
    codigo: "INV",
    label: "Inventarios",
    columnas: [
      col("tipo", "Tipo de inventario", "texto", true, ["tipo", "clase", "categoria", "grupo inventario", "cuenta", "cuenta lm"]),
      col("referencia", "Referencia", "texto", false, ["referencia", "ref", "codigo", "sku", "item", "articulo", "producto", "id de pieza", "id pieza", "pieza", "id"]),
      col("descripcion", "Descripción", "texto", false, ["descripcion", "detalle", "nombre", "desc item", "desc articulo", "desc producto", "nombre item"]),
      col("cantidad", "Cantidad", "numero", false, ["cantidad", "cant", "unidades", "existencia", "qty"]),
      col("valorUnitario", "Valor unitario", "moneda", false, ["valor unitario", "vr unitario", "costo unitario", "precio unitario", "unitario"]),
      col("valorTotal", "Valor total", "moneda", true, ["valor total", "vr total", "costo total", "valor", "total", "valor liquidable", "liquidable"]),
    ],
    clasificador: "tipo",
    valor: "valorTotal",
    sumasPorGrupo: ["cantidad"],
    // valorTotal = cantidad × unitario; si falta el unitario, se deriva = valorTotal ÷ cantidad.
    derivar: {
      valorTotal: { producto: ["cantidad", "valorUnitario"] },
      valorUnitario: { cociente: ["valorTotal", "cantidad"] },
    },
    noNegativos: ["cantidad", "valorUnitario", "valorTotal"],
    alertasCosto: { cantidad: "cantidad", unitario: "valorUnitario", total: "valorTotal" },
    // Para cerrar la conciliación, un comentario por cada tipo presente (17/Oct/2026).
    alertasConComentario: ["valores_negativos", "costo_cero_con_existencias", "sin_existencias_con_costo", "costo_uno"],
    // La negrita en los inventarios NO es confiable como «es un subtotal»: se omite por
    // defecto (excluida del total) pero queda rescatable desde el borrador.
    negritaComoOmitida: true,
    // Con patrón, el analista confirma el tipo de inventario en cada cargue (otra columna o uno
    // global) sin tocar la versión.
    confirmarClasificadorEnCarga: true,
    // Y si el archivo trae el valor total (Sí con su celda, o No), sin tocar la versión.
    confirmarTotalEnCarga: true,
    crucePorTercero: { habilitado: false },
    verificaciones: [
      { id: "consignacion_recibida", texto: "Confirme si la compañía maneja mercancías recibidas en consignación." },
      { id: "consignacion_entregada", texto: "Verifique la existencia de bienes entregados en consignación." },
      { id: "mercancia_transito", texto: "Confirme si la compañía tiene mercancía en tránsito." },
    ],
  },

  // ===== Activos Fijos (AFI) → toda la 15 a 4 dígitos, la 1592 a 6 =====
  // El costo de cada activo cruza contra su subgrupo (1520) y su depreciación acumulada contra la
  // 1592xx relacionada (`RELACION_DEPRECIACION_AFI`). La 1592 no es renglón de 4: se abre a 6.
  AFI: {
    codigo: "AFI",
    label: "Activos Fijos",
    columnas: [
      // La etiqueta nombra primero la CUENTA: de este campo se extrae la cuenta del cliente
      // («AF152805» → 152805) y, cuando el archivo solo trae una categoría sin cuenta, sigue
      // siendo el grupo que se asigna a mano en el Consolidado.
      { ...col("grupo", "Cuenta contable o grupo de activo", "texto", true, ["grupo", "tipo", "clase", "cuenta", "cta contable", "categoria"]), etiquetaPlural: "cuentas o grupos de activo" },
      col("placa", "Placa / código", "texto", true, ["placa", "codigo", "activo", "id", "referencia"]),
      col("descripcion", "Descripción", "texto", false, ["descripcion", "detalle", "nombre"]),
      col("fechaAdquisicion", "Fecha de adquisición", "fecha", false, ["fecha", "adquisicion", "compra", "ingreso"]),
      col("costo", "Costo de adquisición", "moneda", true, ["costo", "valor", "costo historico", "costo adquisicion", "valor adquisicion", "valor compra"]),
      col("depreciacion", "Depreciación acumulada", "moneda", false, ["depreciacion", "dep acumulada", "depreciacion acumulada"]),
      // Opcionales (17/Oct/2026): adiciones, mejoras y valorización suman al costo en la cédula; el
      // deterioro cruza contra la 159916 y resta. Costo neto = costo + adiciones + mejoras +
      // valorización − depreciación − deterioro.
      col("adiciones", "Adiciones", "moneda", false, ["adiciones", "adicion"]),
      col("mejoras", "Mejoras", "moneda", false, ["mejoras", "mejora"]),
      col("valorizacion", "Valorización", "moneda", false, ["valorizacion", "valorizaciones", "revaluacion"]),
      col("deterioro", "Deterioro", "moneda", false, ["deterioro", "deterioros", "deterioro acumulado"]),
      col("valorNeto", "Costo neto", "moneda", false, ["neto", "valor neto", "costo neto", "valor en libros", "saldo"]),
    ],
    clasificador: "grupo",
    valor: "costo",
    noNegativos: ["costo"],
    sumasPorGrupo: ["adiciones", "mejoras", "valorizacion", "depreciacion", "deterioro", "valorNeto"],
    // Para cerrar, un comentario por tipo: activos con costo o neto negativo, y depreciación sin
    // costo de adquisición en el cargue (17/Oct/2026).
    alertasConComentario: ["activos_negativos", "falta_costo"],
    // El grupo del activo suele traer pegada la cuenta del cliente: se extrae y se homologa.
    cuentaDesdeClasificador: true,
    // El costo y la depreciación pueden venir en el mismo archivo o en dos: se pregunta al cargar.
    confirmarContenidoActivosEnCarga: true,
    // Con patrón, si el archivo trae el valor total (Sí con su celda, o No), como Inventarios.
    confirmarTotalEnCarga: true,
    cedula: {
      subgruposAbiertos: [{ subgrupo: "1592", naturaleza: "C" }],
      valorRelacionado: { rol: "depreciacion", pares: RELACION_DEPRECIACION_AFI },
      sumaAlCosto: ["adiciones", "mejoras", "valorizacion"],
      correctoraFija: { rol: "deterioro", cuenta6: "159916" },
    },
    // La misma columna en dos de estos campos duplica el importe (KOEN PACK, 6/Nov/2026: la
    // valorización leía la columna del costo y el activo salía al doble en la cédula).
    importesQueSeSuman: [
      { roles: ["costo", "adiciones", "mejoras", "valorizacion"], efecto: "se suman al costo del activo" },
      { roles: ["depreciacion", "deterioro"], efecto: "se restan del costo neto del activo" },
    ],
    crucePorTercero: { habilitado: false },
    // Sin verificaciones manuales en el borrador (4/Oct/2026, decisión del usuario), como Ingresos
    // y Nómina: leasing, activos totalmente depreciados y bajas se ven en la cédula y se explican
    // con una marca de auditoría, que queda pegada a la cifra. Los cargues anteriores conservan
    // las respuestas que dieron.
  },

  // ===== Cartera / Cuentas por cobrar (CAR) → 130505, 130510 y 280505 =====
  // Se concilia POR TERCERO (NIT), no por agrupador: cada NIT es un renglón (RF-CXC-02).
  // Los catorce reportes reales de clientes analizados se reparten en cinco formas —resumen
  // por tercero, documentos planos (con la edad en columna o como etiqueta), jerárquico
  // tercero→documentos, y documentos con subtotales rotulados—, así que casi ninguna
  // columna puede exigirse salvo el identificador del tercero.
  CAR: {
    codigo: "CAR",
    label: "Cartera",
    columnas: [
      // «Código» a secas NO es una cuenta contable: en la mitad de los reportes es el
      // identificador del tercero. La cuenta se reconoce por su propio nombre.
      col("cuenta", "Cuenta contable del archivo", "texto", false, ["cuenta", "cta", "cuenta contable", "codigo contable", "codigo cuenta"]),
      col("nit", "NIT / cédula del tercero", "texto", true, ["nit", "identificacion", "tercero", "cliente", "codigo", "codigo de cliente", "cedula", "documento identidad"]),
      // Sin «descripcion»: en SIIGO rotula la descripción de la CUENTA y le ganaba a la
      // columna que se llama «NOMBRE». Donde el nombre del tercero vive bajo «Descripción»
      // (SIESA jerárquico) lo resuelve el modo de identificador compartido, que lo toma de
      // la columna contigua a la del identificador.
      col("nombre", "Nombre / razón social", "texto", false, ["nombre", "nombres", "razon social", "nombre del cliente", "nombre tercero", "proveedor acreedor", "deudor"]),
      col("dv", "Dígito de verificación", "texto", false, ["dig ver", "digito verificacion", "digito de verificacion"]),
      col("sucursal", "Sucursal / agencia", "texto", false, ["sucursal", "sucurs", "agencia"]),
      // Sin «doc» ni «justificante»: el primero rotula el TIPO en World Office y el segundo
      // es una columna paralela de LIBRA que le ganaba a la que se llama «DOCUMENTO».
      col("documento", "Documento / factura", "texto", false, ["documento", "factura", "comprobante", "n documento", "num", "numero documento"]),
      col("tipoDocumento", "Tipo de documento", "texto", false, ["tipo documento", "t dcto", "t op", "doc", "serie"]),
      col("fecha", "Fecha del documento", "fecha", false, ["fecha", "fecha factura", "f expedic", "fecha de contabilizacion", "f doc", "emision"]),
      col("vencimiento", "Fecha de vencimiento", "fecha", false, ["vencimiento", "vence", "f vcto", "fecha vto", "f vto", "vto", "fec vence", "fecha vencimiento", "f venc", "f vencim"]),
      col("diasVencidos", "Días vencidos", "numero", false, ["dias vencidos", "diasvc", "numdias", "dias de mora", "dias"]),
      col("total", "Saldo", "moneda", false, ["saldo", "total", "valor total", "total cartera", "importe", "saldo pendiente", "monto"]),
      col("edadEtiqueta", "Rango de edad (etiqueta)", "texto", false, ["edad", "edades", "rango", "estado cartera"]),
      col("moneda", "Moneda", "texto", false, ["moneda", "divisa"]),
      col("tasaCambio", "Tasa de cambio", "numero", false, ["tc", "trm", "tasa de cambio", "tasa cambio"]),
      col("marcaSeccion", "Marca de renglón de cuenta", "texto", false, ["ter", "no terceros", "cantidad terceros"]),
    ],
    // Las columnas de vencimiento las pone el archivo: entre 4 y 9, con rótulos distintos
    // en cada ERP. Ver `src/lib/modulos/cartera/edades.ts`.
    familiasDinamicas: [
      {
        nombre: "edades",
        etiqueta: "Rangos de vencimiento",
        tipo: "moneda",
        detector: (encabezado: unknown) => esRotuloEdad(encabezado) != null,
      },
    ],
    clasificador: "cuenta",
    valor: "total",
    // Los rangos de vencimiento, cada uno bajo su columna: se comparan contra el saldo.
    sumasPorGrupo: ["_edades"],
    // RF-CXC-06/09: si el archivo no trae total, el saldo es la suma de las edades; si trae
    // ambos y difieren, manda la suma de las edades y la diferencia se alerta.
    valorDerivado: { deFamilia: "edades", prevalece: "familia" },
    // Se concilia por cuenta Russell de 6 dígitos (130505 nacional, 130510 exterior, 280505
    // anticipos), no por subgrupo: el resto del grupo 13/28 se informa «fuera del módulo».
    nivelCruce: 6,
    // Sin `noNegativos`: un saldo negativo es un anticipo o una nota crédito sin cruzar —se
    // alerta como «naturaleza contraria», nunca se rechaza el cargue.
    // Validaciones del auxiliar que exigen un comentario por tipo para cerrar (17/Oct/2026).
    alertasConComentario: ALERTAS_TERCERO_CON_COMENTARIO,
    // Con patrón, si el archivo trae el valor total (Sí con su celda, o No), como Inventarios.
    confirmarTotalEnCarga: true,
    // Si el período ya tiene cargue: ¿agregar el archivo o crear una versión nueva?
    preguntaDestinoEnCarga: true,
    arrastrables: ["nit", "nombre", "cuenta"],
    rolesLlaveItem: ["nit", "documento"],
    // Un renglón de cartera es un DOCUMENTO; los subtotales por tercero o por cuenta lo
    // traen vacío. El NIT no sirve de señal: los reportes jerárquicos lo repiten en la
    // fila de subtotal del propio tercero.
    rolesDetalle: ["documento", "tipoDocumento"],
    usarNegritaComoEstructura: true,
    aliasLegado: { saldo: "total", tercero: "nit", tipo: "cuenta" },
    crucePorTercero: {
      habilitado: true,
      rolClave: "nit",
      rolNombre: "nombre",
      rolDv: "dv",
      rolSucursal: "sucursal",
      cuentasRussell6: ["130505", "130510", "280505"],
      cuentasNacional: ["130505"],
      cuentasExterior: ["130510"],
      exigidoParaCierre: true,
      naturaleza: "D",
      detalleTercero: true,
      exigirBalanceConTerceros: true,
    },
    // Sin verificaciones manuales al cargar: el borrador no pide confirmar anticipos, cartera
    // vencida ni vinculados (los cargues anteriores conservan las respuestas que guardaron).
  },

  // ===== Cuentas por Pagar (CXP) → 2205/2210/2335 y anticipos 1330 =====
  // Estructura análoga a Cartera, contra el pasivo (RF-CXP-01…14): comparte su motor de
  // detalle por tercero. Lo propio de CxP sale de los 16 auxiliares reales analizados: varios
  // ERP imprimen la deuda en negativo y SIIGO pone el saldo del proveedor solo en la primera
  // fila de su bloque.
  CXP: {
    codigo: "CXP",
    label: "Cuentas por Pagar",
    columnas: [
      col("cuenta", "Cuenta contable del archivo", "texto", false, ["cuenta", "cta", "cuenta contable", "codigo contable", "codigo cuenta", "cuenta asociada"]),
      col("nit", "NIT / cédula del proveedor", "texto", true, ["nit", "identificacion", "tercero", "proveedor", "codigo", "codigo de proveedor", "cod provedor", "cod proveedor", "cedula", "documento identidad"]),
      col("nombre", "Nombre / razón social", "texto", false, ["nombre", "nombres", "razon social", "nombre tercero", "nombre proveedor", "nombre de acreedor", "nombre del acreedor", "nombre acreedor", "proveedor acreedor"]),
      col("dv", "Dígito de verificación", "texto", false, ["dig ver", "digito verificacion", "digito de verificacion"]),
      col("sucursal", "Sucursal / agencia", "texto", false, ["sucursal", "sucurs", "agencia"]),
      col("documento", "Documento / factura", "texto", false, ["documento", "factura", "comprobante", "n documento", "no documento", "num", "numero documento", "nro dcto", "nro fact", "nro factura"]),
      col("tipoDocumento", "Tipo de documento", "texto", false, ["tipo documento", "tipo dcto", "tipo", "t dcto", "t op", "doc", "serie"]),
      // Sin «fecha de contabilización»: en SAP convive con «Fecha de documento» y le ganaba.
      col("fecha", "Fecha del documento", "fecha", false, ["fecha", "fecha factura", "fecha de documento", "fecha dcto", "fech exp", "f expedic", "fecha asiento", "f doc", "emision"]),
      col("vencimiento", "Fecha de vencimiento", "fecha", false, ["vencimiento", "vence", "f vcto", "fecha vto", "f vto", "vto", "fec vence", "fecha vence", "fecha vencimiento", "fecha de vencimiento", "fech ven", "f venc", "f vencim"]),
      col("diasVencidos", "Días vencidos", "numero", false, ["dias vencidos", "dias vcto", "dias ven", "d m", "numdias", "dias de mora", "dias"]),
      // «Saldo vencido» es, en SAP, el saldo ABIERTO del documento, no solo lo vencido.
      // Mismo nombre que en Cartera (5/Oct/2026): es el saldo total de la fila, sea una factura o un
      // proveedor; antes «Saldo del documento o del proveedor» se confundía con «Saldo del proveedor».
      col("total", "Saldo", "moneda", false, ["saldo", "total", "valor total", "importe", "saldo pendiente", "monto", "saldo vencido", "total proveedor", "total cxp", "deuda pesos", "saldo cop"]),
      // Sin sinónimos: lo propone el sugeridor cuando la columna de saldo solo trae dato en la
      // primera fila de cada bloque (SIIGO). Es el control del proveedor; nunca imputa.
      col("saldoTercero", "Saldo del proveedor (1.ª fila del bloque)", "moneda", false, []),
      col("edadEtiqueta", "Rango de edad (etiqueta)", "texto", false, ["edad", "edades", "rango"]),
      col("moneda", "Moneda", "texto", false, ["moneda", "divisa"]),
      col("tasaCambio", "Tasa de cambio", "numero", false, ["tc", "trm", "tasa de cambio", "tasa cambio", "t cambio"]),
      col("marcaSeccion", "Marca de renglón de cuenta", "texto", false, ["ter", "no terceros", "cantidad terceros"]),
    ],
    familiasDinamicas: [
      {
        nombre: "edades",
        etiqueta: "Rangos de vencimiento",
        tipo: "moneda",
        detector: (encabezado: unknown) => esRotuloEdad(encabezado) != null,
      },
    ],
    clasificador: "cuenta",
    valor: "total",
    // Los rangos de vencimiento, cada uno bajo su columna: se comparan contra el saldo.
    sumasPorGrupo: ["_edades"],
    // Igual que Cartera (5/Oct/2026, decisión del usuario; antes D2 del 12/Sep: mandaba la columna):
    // si el archivo trae saldo y rangos y no cuadran, manda la SUMA de los rangos y la diferencia se
    // alerta. Una fila sin ningún rango (SAP deja sin edad los documentos por vencer) sigue tomando
    // el saldo de la columna, y sin columna el valor es la suma. Al cambiarlo, ningún cargue de CxP
    // en producción tenía filas con las dos cifras distintas.
    valorDerivado: { deFamilia: "edades", prevalece: "familia" },
    // Se concilia por cuenta Russell de 6 dígitos (las 13 de `cuentasRussell6`), no por subgrupo.
    nivelCruce: 6,
    // Sin «noNegativos»: un anticipo o una nota a favor es un saldo negativo legítimo.
    alertasConComentario: ALERTAS_TERCERO_CON_COMENTARIO,
    // Con patrón, si el archivo trae el valor total (Sí con su celda, o No), como Inventarios.
    confirmarTotalEnCarga: true,
    // Si el período ya tiene cargue: ¿agregar el archivo o crear una versión nueva?
    preguntaDestinoEnCarga: true,
    arrastrables: ["nit", "nombre", "cuenta"],
    rolesLlaveItem: ["nit", "documento"],
    rolesDetalle: ["documento", "tipoDocumento"],
    usarNegritaComoEstructura: true,
    // Perfiles guardados con el descriptor anterior (tipo/tercero/saldo).
    aliasLegado: { saldo: "total", tercero: "nit", tipo: "cuenta" },
    crucePorTercero: {
      habilitado: true,
      rolClave: "nit",
      rolNombre: "nombre",
      rolDv: "dv",
      rolSucursal: "sucursal",
      // D1 (12/Sep/2026): RF-CXP-06 depurado contra el PUC Russell.
      cuentasRussell6: ["220505", "221005", "233505", "233510", "233520", "233525", "233530", "233540", "233555", "233595", "133005", "133010", "133095"],
      cuentasNacional: ["220505"],
      cuentasExterior: ["221005"],
      exigidoParaCierre: true,
      naturaleza: "C",
      detalleTercero: true,
      exigirBalanceConTerceros: true,
    },
    // Sin verificaciones manuales al cargar: el borrador no pide confirmar vinculados, moneda
    // extranjera ni partidas conciliatorias (los cargues anteriores conservan sus respuestas).
  },

  // ===== Ingresos / Facturación (ING) → la 41 a 6 dígitos + 422005 =====
  ING: {
    codigo: "ING",
    label: "Ingresos",
    columnas: [
      col("concepto", "Concepto / línea", "texto", true, ["concepto", "linea", "tipo", "cuenta", "rubro"]),
      col("documento", "Documento", "texto", false, ["factura", "documento", "comprobante", "recibo", "numero", "referencia"]),
      col("tercero", "Tercero / cliente", "texto", false, ["tercero", "cliente", "nombre", "nit"]),
      col("fecha", "Fecha", "fecha", false, ["fecha", "emision"]),
      col("valor", "Ingreso neto sin impuestos", "moneda", true, ["ingreso neto", "venta neta", "subtotal", "base gravable", "valor sin iva", "valor sin impuestos", "total sin iva", "total sin impuestos", "ingreso", "venta"]),
    ],
    clasificador: "concepto",
    valor: "valor",
    // Sin noNegativos: las devoluciones/notas crédito (valores negativos) son normales en ingresos.
    // La cédula concilia por cuenta Russell de 6 dígitos (16/Sep/2026): las siete de la 41
    // (`CUENTAS_RUSSELL_INGRESOS`) y los arrendamientos no operacionales (422005); el resto de la
    // 4220 no es del módulo. La lista vive en `cedula.cuentas6`, no en `crucePorTercero`, para que
    // el cruce por tercero siga como estaba (sobre toda la 41, sin asignación por cuenta).
    nivelCruce: 6,
    cedula: {
      cuentas6: CUENTAS_RUSSELL_INGRESOS,
      cuentasAdicionales: [{ cuenta: "422005" }],
    },
    // El cruce POR TERCERO queda apagado en Ingresos (26/Sep/2026): la conciliación del módulo
    // se hace contra la cédula de la 41 y el detalle por tercero no aporta. La columna del
    // tercero se sigue mapeando y guardando, así que volver a encenderlo es cambiar esta línea.
    crucePorTercero: { habilitado: false },
    // Sin verificaciones manuales al cargar (28/Sep/2026): el borrador ya no pregunta por el IVA, los
    // vinculados, la clasificación ni las devoluciones (los cargues anteriores conservan las
    // respuestas que guardaron). La confirmación de que el valor excluye el IVA se hace UNA vez, al
    // mapear la columna o la fórmula del valor, y queda en el patrón o en el perfil del cliente.
    confirmarValorSinImpuestos: true,
    // Facturas y notas crédito pueden venir juntas o en archivos aparte (29/Sep/2026): cada carga
    // declara qué trae, y un archivo de solo notas crédito en positivo se invierte para que reste. Lo
    // mismo con las devoluciones; las notas débito suman en su propio renglón (2/Dic/2026).
    confirmarContenidoEnCarga: true,
    // Con patrón, si el archivo trae el valor total (Sí con su celda, o No), como Inventarios.
    confirmarTotalEnCarga: true,
  },

  // ===== Nómina (NOM) → gasto y costo de personal a SEIS dígitos =====
  // Requisitos (Levantamiento Requisitos Módulos V3 §4.7):
  //  - RF-NOM-01 campos mínimos: grupo de cuenta contable, código y nombre del concepto,
  //    cantidad y total. RF-NOM-02 los grupos son sueldos, horas extras, comisiones,
  //    incapacidades, auxilio de transporte, cesantías, intereses, prima, vacaciones,
  //    auxilios y bonificaciones.
  //  - RF-NOM-03 la conciliación es POR CONCEPTO, no por tercero (el cruce por cédula queda
  //    apagado). RF-NOM-04 requiere el balance por cuenta.
  //  - RF-NOM-05 el módulo se maneja a 6 dígitos. Desde el 1/Oct/2026 concilian 15 subcuentas en
  //    5105, 5205, 7205 y 7305 (`CUENTAS_RUSSELL_NOMINA`, 60 cuentas) y otras 12 más los pasivos
  //    251010, 251505, 252005 y 252505 son SOLO VISIBLES (`CUENTAS_VISIBLES_NOMINA`: se ven al final
  //    del cruce sin conciliar). Los demás conceptos de pasivo (libranzas, retenciones) siguen en el
  //    control de deducciones.
  //  - RF-NOM-06/07 el cliente trabaja con códigos de concepto propios y cada concepto tiene
  //    una cuenta contable del cliente; el cuadro de homologación lo entrega TI del cliente.
  //  - RF-NOM-08/09 carga masiva de la homologación (/config/conceptos-nomina), persistente,
  //    con mantenimiento cuando un concepto nace o cambia de cuenta.
  //  - RF-NOM-10 la cuenta Russell se deriva de la cuenta del cliente ya homologada en el
  //    balance (`cuentas_cliente`). RF-NOM-11 varios conceptos pueden ir a una cuenta.
  //  - RF-NOM-12 cuando una cuenta aparece en varias clases (51/52/72/73) la porción de cada
  //    lado la define el auditor en la conciliación, no el sistema. Desde el 1/Oct/2026 un
  //    concepto con varias cuentas cruza contra la SUMA de ellas en un renglón agrupado de la
  //    cédula. RETIRADO el 14/Oct/2026: repartirlo entre sus cuentas ya no existe (nadie lo usaba).
  //  - RF-NOM-13 hay reportes con detalle por empleado y reportes con solo el total por
  //    concepto: la cédula no es requerida.
  // Clasifica por CÓDIGO del concepto, no por su texto: el código es lo estable entre
  // períodos y es la llave de la carga masiva de conceptos (/config/conceptos-nomina).
  // El archivo puede no traerlo (columna opcional): ahí manda `clasificadorAlterno`.
  // Los sinónimos salen de los encabezados reales de 16 archivos de 14 clientes (LIBRA,
  // NOMINAI, Heinsohn, Ofimática, Novasoft/SAP, SIESA, SIEVENSOFT, SIIGO, Buk, World Office):
  // fixture `nomina/__fixtures__/encabezados-nom.json`. Varios encabezados son ambiguos por
  // texto («Concepto» es el código en Novasoft y el nombre en Buk; «Empleado» es la cédula en
  // Ofimática y el nombre en SIIGO): `ajustarRolesNomina` (sugerir.ts) los decide por CONTENIDO.
  NOM: {
    codigo: "NOM",
    label: "Nómina",
    columnas: [
      col("codigo", "Código del concepto", "texto", false, ["codigo concepto", "cod concepto", "codigo del concepto", "codigo nomina", "id concepto", "codigo interno buk", "codigo concepto mm", "concepto codigo"]),
      col("concepto", "Concepto", "texto", true, ["concepto", "nombre concepto", "descripcion concepto", "nombre del concepto", "novedad", "conceptos", "rubro", "dmc refe"]),
      col("cedula", "Cédula / documento", "texto", false, ["cedula", "documento", "identificacion", "nit", "codigo empleado", "tercero", "numero de documento", "no identificacion", "codigo sn", "ter coda"]),
      col("empleado", "Empleado", "texto", false, ["empleado", "nombre", "nombres", "trabajador", "nombre empleado", "nombres empleado", "nombre completo", "nombre sn"]),
      col("agrupador", "Centro de costo / grupo", "texto", false, ["centro de costos", "centro de costo", "centro costo", "centro", "c cos", "grupo", "area", "dependencia", "division", "centro contable", "grupo de ccostos", "arb coda"]),
      col("cuenta", "Cuenta contable del cliente", "texto", false, ["cuenta contable", "cuenta", "cta", "cuenta asociada", "cue codi"]),
      col("cuentaAdmin", "Cuenta · administración", "texto", false, ["administrativo", "administracion", "cuenta administracion"]),
      col("cuentaVentas", "Cuenta · ventas", "texto", false, ["ventas", "cuenta ventas"]),
      col("cuentaMOD", "Cuenta · mano de obra directa", "texto", false, ["mano de obra directa", "mod"]),
      col("cuentaMOI", "Cuenta · mano de obra indirecta", "texto", false, ["mano de obra indirecta", "moi"]),
      col("devengo", "Devengo", "moneda", false, ["devengo", "devengos", "devengado", "percepcion", "ingreso", "ingresos", "valor devengado"]),
      col("deduccion", "Deducción", "moneda", false, ["deduccion", "deducciones", "descuento", "descuentos", "valor deducido"]),
      col("debito", "Débito", "moneda", false, ["debito", "debitos", "debe", "dmc vadb"]),
      col("credito", "Crédito", "moneda", false, ["credito", "creditos", "haber", "dmc vacr"]),
      col("valor", "Valor", "moneda", true, ["valor", "monto", "total", "suma de valor", "valor total", "importe", "vlr"]),
      col("neto", "Neto pagado", "moneda", false, ["neto pagado", "neto a pagar", "neto", "total neto"]),
      col("cantidad", "Cantidad / horas / días", "numero", false, ["cantidad", "horas", "cantidad horas", "dias", "horas dias", "horas movto", "unidades", "tiempo"]),
      col("tipo", "Tipo (devengo / deducción)", "texto", false, ["tipo", "clasificacion", "categoria", "naturaleza", "tipo concepto", "tipo de concepto"]),
      col("fecha", "Fecha de liquidación / pago", "fecha", false, ["fecha de liquidacion", "fecha liquidacion", "fecha de paga", "fecha pago", "fecha de pago", "fecha final", "fecha", "mco fech"]),
      col("fechaCorte", "Fecha de corte", "fecha", false, ["fecha de corte", "fecha corte", "fecha inicial"]),
      col("periodo", "Período", "texto", false, ["periodo", "aaaamm", "ano mes", "periodo nomina", "mes periodo"]),
      col("mes", "Mes", "texto", false, ["mes"]),
      col("anio", "Año", "texto", false, ["ano", "anio", "ejercicio", "year"]),
      // «De» y «A» de SIIGO no van como sinónimos: dos letras coinciden con cualquier encabezado.
      // Los asigna `ajustarRolesNomina` por rótulo exacto y contenido AAAAMM.
      col("periodoDesde", "Período desde", "texto", false, ["desde", "periodo desde", "periodo inicial", "fecha desde"]),
      col("periodoHasta", "Período hasta", "texto", false, ["hasta", "periodo hasta", "periodo final", "fecha hasta"]),
      col("tipoDocumento", "Tipo de liquidación / documento", "texto", false, ["tipo de liquidacion", "tipo liquidacion", "tipo dcto", "tipo docto", "tipo doc", "tipo de documento", "no documento", "documento no"]),
    ],
    clasificador: "codigo",
    clasificadorAlterno: "concepto",
    valor: "valor",
    sumasPorGrupo: ["devengo", "deduccion", "debito", "credito", "neto"],
    valorAlterno: ["devengo", "deduccion", "debito", "credito"],
    // Sin `noNegativos`: una deducción es un valor negativo legítimo.
    aliasLegado: { area: "agrupador" },
    // Un subtotal no trae cédula ni empleado (Santiago Corazón imprime «Total <concepto>» y
    // «Total <empleado>» en las mismas columnas del detalle).
    rolesDetalle: ["cedula", "empleado"],
    // Una fila sin cédula, código ni período no es un ítem (pie del ERP). Sin empleado (RF-NOM-13)
    // basta el código o el concepto.
    rolesLlaveItem: ["cedula", "codigo", "concepto", "periodo"],
    // Heinsohn imprime el mes y el concepto solo en la 1.ª fila del bloque; Santiago repite el nombre.
    arrastrables: ["periodo", "mes", "anio", "cedula", "empleado", "codigo", "concepto"],
    // Novasoft cierra cada empleado con «TOTALES» en negrita: es un subtotal, no un ítem.
    usarNegritaComoEstructura: true,
    nivelCruce: 6,
    cedula: { cuentasVisibles: CUENTAS_VISIBLES_NOMINA },
    nomina: { periodoPorFila: true, valorPorNaturaleza: true, normalizarFechas: true },
    // Una cédula con más de un nombre de empleado no impide aprobar el borrador: para cerrar, un
    // comentario que explique por qué (9/Nov/2026, «Alertas-Modulos. Version 2»).
    alertasConComentario: ["cedulas_varios_nombres"],
    // Un mismo patrón sirve para cargar con o sin separar por centro de costo.
    confirmarAgrupadorEnCarga: true,
    // Con patrón, si el archivo trae el valor total (Sí con su celda, o No), como Inventarios.
    confirmarTotalEnCarga: true,
    // Si el período ya tiene cargue: ¿agregar el archivo o crear una versión nueva?
    preguntaDestinoEnCarga: true,
    // «Agrupar por» (11/Oct/2026): el Consolidado se agrupa por el código del concepto, por su
    // nombre (ERP sin código) o por la cuenta contable del cliente (el archivo la trae completa).
    consolidado: { agruparPor: OPCIONES_AGRUPAR_POR.map((id) => ({ id, rol: rolDeAgruparPor(id), etiqueta: etiquetaAgruparPor(id) })) },
    // El cruce por tercero queda apagado (RF-NOM-03); si se reactiva es contra la CÉDULA del
    // empleado. `cuentasRussell6` acota el lado contable a las cuentas de RF-NOM-05 aunque el
    // cruce por tercero no exista: es lo que decide «fuera del módulo» y el cierre en firme.
    crucePorTercero: {
      habilitado: false,
      rolClave: "cedula",
      rolNombre: "empleado",
      cuentasRussell6: CUENTAS_RUSSELL_NOMINA,
    },
    // Sin verificaciones manuales al cargar (21/Sep/2026): el borrador ya no pregunta por aportes,
    // contratistas, provisiones ni seguridad social (los cargues anteriores conservan las
    // respuestas que guardaron). Los aportes no traídos se siguen marcando no modulares en el cruce.
  },
};

/** Descriptor del módulo por su código, o `null` si no está registrado. */
export function descriptorModulo(codigo: string): DescriptorModulo | null {
  return MODULOS_IMPORT[codigo] ?? null;
}

/** ¿El código corresponde a un módulo con importación soportada? */
export function esModuloSoportado(codigo: string): boolean {
  return codigo in MODULOS_IMPORT;
}

/** Códigos de módulos con importación soportada, en orden de declaración. */
export function modulosSoportados(): string[] {
  return Object.keys(MODULOS_IMPORT);
}

export function bloqueoVerificacionesCriticasModulo(
  descriptor: DescriptorModulo,
  respuestas: Record<string, { respuesta: "si" | "no" | "na" } | undefined>,
): string | null {
  for (const id of descriptor.verificacionesCriticasSi ?? []) {
    if (respuestas[id]?.respuesta === "si") continue;
    const texto = descriptor.verificaciones?.find((item) => item.id === id)?.texto ?? id;
    return `Para cargar ${descriptor.label}, la verificación «${texto}» debe responderse Sí.`;
  }
  return null;
}

/**
 * Impide presentar como confiable un cruce histórico que no dejó evidencia de las
 * confirmaciones críticas hoy exigidas por el módulo.
 */
export function bloqueoCrucePorVerificacionesCriticasModulo(
  descriptor: DescriptorModulo,
  respuestas: Record<string, { respuesta: "si" | "no" | "na" } | undefined>,
): string | null {
  for (const id of descriptor.verificacionesCriticasSi ?? []) {
    if (respuestas[id]?.respuesta === "si") continue;
    const texto = descriptor.verificaciones?.find((item) => item.id === id)?.texto ?? id;
    return `El cargue histórico de ${descriptor.label} no acredita la verificación «${texto}» con respuesta Sí. Revisa el archivo y vuelve a cargarlo antes de usar el cruce contable.`;
  }
  return null;
}

/** Un anexo nunca puede certificar retroactivamente filas históricas no verificadas. */
export function bloqueoAnexoPorVerificacionesCriticasModulo(
  descriptor: DescriptorModulo,
  respuestasVigentes: Record<string, { respuesta: "si" | "no" | "na" } | undefined>,
): string | null {
  for (const id of descriptor.verificacionesCriticasSi ?? []) {
    if (respuestasVigentes[id]?.respuesta === "si") continue;
    return `No se puede agregar un archivo al cargue vigente de ${descriptor.label} porque no acredita el valor neto sin impuestos. Se requiere una recarga completa como nueva versión, no un anexo parcial.`;
  }
  return null;
}
