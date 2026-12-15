// Transformación DETERMINISTA y PURA (sin BD/IA) de un archivo de módulo: aplica el
// `SpecModulo` (mapeo de columnas) a la grilla y produce las filas listas para el staging.
// Genérico: la forma sale del descriptor. Reutiliza los helpers numéricos del balance.
//
// Reglas:
//  - Lee cada columna mapeada del rol → `datos[rol]` (número o texto según el descriptor).
//  - DERIVA columnas faltantes (`descriptor.derivar`, p. ej. valorTotal = cantidad×valorUnit)
//    y AVISA (excepción) si el archivo trae ambas y no concuerdan (no las pisa).
//  - PROMUEVE `clasificador` y `valor` (las columnas que el descriptor marca) a campos
//    propios, para consolidar sin abrir el JSON.
//  - Marca AGRUPADOR las filas en NEGRITA/subrayado (subtotales); no cuentan en el valor.
//  - Marca `total` las filas de SUBTOTAL por grupo y el gran total (`../subtotales.ts`:
//    rótulo, sin detalle, negrita, aritmética); no cuentan en el valor y sirven de CONTROL.
//    En el modo `manual`, una coordenada ubicada en el archivo actual manda como gran total;
//    los perfiles legados sin coordenada conservan el patrón columna+texto.
import { normalizarMonto } from "@/lib/balance/extraccion/transformar";
import { nitCoincide } from "@/lib/nit";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "./esquema";
import { origenInventarioDeTraza, prepararSpecLecturaEstructurada, type TrazaRegistroLectura } from "./lectura-estructurada";
import { norm, puntajeRol } from "./sugerir";
import { coincideMarcaSubtotal, columnasDetalle, detectarSubtotales, esRotuloTotal, filtrarTotalesSinDueno, marcaFilasDelPatron, motivoDe } from "../subtotales";
import { archivoConDocumentos, esIdentificadorVacio, esNumeroDocumento, prefijosCuentaDeCedula, rolDeCeldaCompartida } from "../cartera/identificador-compartido";
import { esPieDeReporte, esPieMarcado } from "./pie-reporte";
import { totalEnTexto } from "./total-en-texto";
import { aPesos, esMonedaExtranjera, montoConDivisa } from "../cartera/moneda";
import { saldoFavorQueResta, saldoFavorRedundante, type FilaMuestraEdades } from "../cartera/edades";
import { nivelCarteraDeSpec } from "../cartera/tipo-formato";
import { totalesPorTercero } from "../cartera/total-tercero";
import { evaluarFilaNomina, nombreSinCedula, normalizarCedula, signoDeduccionDeArchivo, valorFilaNomina } from "../nomina/valor-nomina";
import { codigoEnRangos } from "../nomina/codigos-deduccion";
import { codigoConceptoCanonico } from "../nomina/homologacion";
import { detectarFilasDeEmpleado, type FilaDeEmpleado } from "../nomina/filas-empleado";
import { cuentaDelClasificador } from "../cuenta-clasificador";
import { MARCA_SOLO_DEPRECIACION } from "../activos/contenido-archivo";
import { filaHastaElCorte, parsearAnio, parsearFechaCelda, rangoDeFila, type Mes } from "../nomina/periodo";
import { letraColumnaModulo } from "../perfil-modulo";
import { claveTerminoFormula, evaluarValorFormula, tieneValorFormula } from "./valor-formula";
import {
  clasificadorRenglonPropio,
  contarSignos,
  contenidoResta,
  esContenidoArchivo,
  invertirNotasCredito,
  esFilaNotaCredito,
  esSignoNotasCredito,
  esSignoVentas,
  exigeSignoNotasCredito,
  exigeSignoVentas,
  notasConSignoDeVentas,
  tieneRenglonPropio,
  type ContenidoArchivo,
  type SignoContenido,
} from "../ingresos/contenido-archivo";

export type TipoFilaModulo = "movimiento" | "agrupadora" | "total";
export type ValorCelda = string | number | null;

// Etiqueta del clasificador cuando el inventario es GLOBAL (un solo valor para todo el archivo).
export const CLASIFICADOR_GLOBAL = "GLOBAL";

export type FilaModulo = {
  filaNum: number; // 1-based en la hoja origen
  clasificador: string | null;
  valor: number;
  datos: Record<string, ValorCelda>; // rol → valor (todas las columnas mapeadas)
  tipoFila: TipoFilaModulo;
  /** Tri-estado del staging: `true` entra omitida (negrita en módulos con
   *  `negritaComoOmitida`), `undefined` la deja sin tocar. */
  omitida?: boolean;
  /** Por qué el motor clasificó la fila como `total` (`motivoDe`), p. ej. «subtotal:rotulo,aritmetica». */
  motivo?: string;
  // ===== Columnas de FAMILIA (rótulo del ERP → importe). Solo los módulos que las declaran.
  /** Importe de cada balde, llaveado por su rótulo LITERAL («De 1 a 90», «POR VENCER»). */
  familias?: Record<string, Record<string, number>>;
  /** Σ de los baldes que suman (excluye los de clase `excluir`, p. ej. «Deuda dudosa»). */
  sumaFamilia?: number;
  /** El valor que declaraba la columna del descriptor, cuando existe y se derivó otro. */
  valorReportado?: number | null;
  /** De dónde salió `valor`: la columna, la familia, ambas coincidiendo, o la fórmula del mapeo. */
  origenValor?: "columna" | "familia" | "columna_y_familia" | "formula";
  /** Con el valor por FÓRMULA: el aporte de cada término, llaveado «M · Total sin Descuento». */
  terminosFormula?: Record<string, number>;
  /** Saldo que la CABECERA de un tercero declara para todo su bloque (`terceroModo`). */
  saldoDeclarado?: number;
  /** Importe calculado de una fila apartada con valor 0: lo recupera «Incluir» en el borrador. */
  valorApartado?: number;
  /** Importe en divisa del que salió `valor` (hoja en USD o celda «USD (54,323.40)»), su moneda y la TRM. */
  saldoDivisa?: number;
  moneda?: string;
  trm?: number;
  /** Ingresos: la fila vino de un archivo de solo notas crédito, devoluciones o notas débito (y si se invirtió su signo). */
  contenido?: ContenidoArchivo;
  signoInvertido?: boolean;
  /**
   * Fila de total cuyo importe se leyó de la columna que el mapeo declara para los totales
   * (`subtotalesImporteColumna`): `valor` es lo que imprime el archivo, y la Σ de sus edades se
   * compara contra él en «Edades vs total».
   */
  totalImpreso?: boolean;
};

export type ExcepcionModulo = { filaNum: number; mensaje: string };

/** Fila con valor real que quedó por ENCIMA del inicio efectivo y no se cargó (ver `filasOmitidasArriba`). */
export type FilaOmitidaModulo = { filaNum: number; valor: number };

export type ResultadoTransformModulo = {
  filas: FilaModulo[];
  filasLeidas: number; // filas de datos no vacías
  filasExcluidas: number; // agrupadoras/totales/negritas omitidas (no cuentan en el valor)
  excepciones: ExcepcionModulo[];
  // Red de seguridad de integridad: filas con VALOR real que quedaron por encima del
  // inicio efectivo (fuera del bloque contiguo que recuperó la Parte A) y por lo tanto
  // NO se cargaron. Debe ser 0 en el caso típico; > 0 es una señal de que el spec/perfil
  // sigue perdiendo datos y hay que avisarlo (no descartarlo en silencio).
  filasOmitidasArriba: number;
  omitidasMuestra: FilaOmitidaModulo[]; // hasta 8 referencias (filaNum + valor) para el mensaje
  /** Baldes de saldo a favor que el archivo imprime como desglose y NO suman (`saldoFavorRedundante`). */
  edadesNoSumadas?: string[];
  /** Baldes de saldo a favor que el archivo imprime en positivo y RESTA: se leen en negativo (`saldoFavorQueResta`). */
  edadesQueRestan?: string[];
  /** Ingresos: qué declaró el analista que trae el archivo y qué se hizo con su signo. */
  contenido?: SignoContenido;
  /** Fuentes físicas de registros reconstruidos; la asistencia valida su cobertura completa. */
  trazasLectura?: TrazaRegistroLectura[];
  erroresLectura?: string[];
  advertenciasLectura?: string[];
  /**
   * Cartera y CxP: celdas con su divisa escrita («USD (54,323.40)») que no se convirtieron porque el
   * cargue no trae TRM de cierre. La carga se detiene y pide la TRM (17/Oct/2026).
   */
  importesSinTrm?: { filaNum: number; columna: string; texto: string }[];
  /**
   * Ingresos, archivo mixto declarado con las notas crédito del MISMO signo que las ventas, sin
   * ninguna fila cuyo concepto o documento nombre una nota crédito: no hay a qué aplicar el signo.
   * La carga se detiene.
   */
  sinNotasCreditoReconocidas?: true;
};

/**
 * Forma persistida de la reconciliación (Parte B) para sobrevivir a la navegación entre la
 * lectura del archivo y el borrador: se guarda como un campo adicional dentro del JSON del
 * spec del lote (`ModuloImportacionLote.specJson`, columna libre, sin tocar el esquema
 * Prisma) SOLO cuando hubo algo que avisar. `resultadoAReconciliacion` arma este objeto.
 */
export type ReconciliacionModulo = { filasOmitidasArriba: number; muestra: FilaOmitidaModulo[] };

/** Arma la reconciliación a partir del resultado del transform, o `null` si no hay nada que avisar. */
export function resultadoAReconciliacion(resultado: ResultadoTransformModulo): ReconciliacionModulo | null {
  return resultado.filasOmitidasArriba > 0
    ? { filasOmitidasArriba: resultado.filasOmitidasArriba, muestra: resultado.omitidasMuestra }
    : null;
}

/** Redondea a 2 decimales (Decimal 18,2) y normaliza el −0. */
function redondear(v: number): number {
  return Math.round(v * 100) / 100 + 0 || 0;
}

const celda = (fila: CeldaCruda[], col1: number): CeldaCruda => (col1 >= 1 ? (fila[col1 - 1] ?? null) : null);
/** Importe con código de divisa escrito como texto: «USD (54,323.40)», «EUR 1.200,00». */
const MONTO_EN_DIVISA = /^[A-Z]{3}\s*\(?-?[\d.,]+\)?$/;
const CON_LETRAS = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;
/** Hasta cuántas filas debajo de un renglón de sección se busca el primer NIT (`cabeceraTerceroEnSeccion`). */
const FILAS_HASTA_EL_DOCUMENTO = 5;
const aTexto = (c: CeldaCruda): string | null => (c == null ? null : String(c).replace(/\s+/g, " ").trim() || null);
const aNumero = (c: CeldaCruda): number | null =>
  typeof c === "number" ? c : typeof c === "boolean" ? (c ? 1 : 0) : c == null ? null : normalizarMonto(String(c));

/**
 * ¿La fila es AGRUPADORA (subtotal/encabezado en negrita)? Se decide por la señal de
 * negrita de las columnas CLAVE (clasificador + valor): un renglón donde esas celdas van
 * en negrita es un subtotal del ERP, no un ítem. Si el archivo no trae negrita (xls/csv),
 * nunca marca agrupadora aquí (el usuario lo hace a mano en el borrador).
 *
 * Inventarios: la negrita SOLO en la celda del tipo no la hace agrupadora si la fila trae su
 * producto en letra normal —referencia o descripción y un valor—. QUIFARMA resalta así la cuenta
 * en el primer producto de cada bloque y tras cada salto de página.
 */
function esAgrupadoraPorNegrita(negritaFila: boolean[] | undefined, spec: SpecModulo, descriptor: DescriptorModulo, fila?: CeldaCruda[]): boolean {
  if (!negritaFila) return false;
  const colValor = spec.columnas[descriptor.valor] ?? 0;
  const cols = [spec.columnas[descriptor.clasificador] ?? 0, colValor].filter((c) => c >= 1);
  if (cols.length === 0) return false;
  if (!cols.some((c) => negritaFila[c - 1] === true)) return false;
  if (fila && descriptor.codigo === "INV" && colValor >= 1 && negritaFila[colValor - 1] !== true && aNumero(celda(fila, colValor)) != null) {
    const detalle = columnasDetalle(descriptor, spec).map((rol) => spec.columnas[rol] ?? 0).filter((c) => c >= 1);
    if (detalle.some((c) => aTexto(celda(fila, c)) != null) && detalle.every((c) => negritaFila[c - 1] !== true)) return false;
  }
  return true;
}

/**
 * Con el valor por FÓRMULA no hay una celda del valor: la negrita se mira en las columnas que la
 * forman. La fila cuenta si TODAS sus celdas de la fórmula con número van en negrita, salvo que
 * traiga su propio documento (una factura resaltada sigue siendo una factura; «Nro. Clientes» en
 * esa columna no es un documento). Si más de la mitad de las filas van así, la negrita es el
 * estilo del reporte y no separa nada. `esDato` descarta encabezados y pies. Devuelve los índices
 * de la hoja.
 */
function filasEnNegritaPorFormula(
  hoja: GridHoja,
  spec: SpecModulo,
  formula: readonly { columna: number }[],
  esDato: (fila: CeldaCruda[], r: number) => boolean,
): Set<number> {
  const enNegrita = new Set<number>();
  if (!hoja.negrita) return enNegrita;
  const colDocumento = spec.columnas.documento ?? 0;
  let conValor = 0;
  let resaltadas = 0;
  for (let r = Math.max(0, spec.primeraFilaDatos - 1); r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const conNumero = formula.filter((t) => aNumero(celda(fila, t.columna)) != null);
    if (conNumero.length === 0 || !esDato(fila, r)) continue;
    conValor++;
    if (!conNumero.every((t) => hoja.negrita?.[r]?.[t.columna - 1] === true)) continue;
    resaltadas++;
    if (/\d/.test(aTexto(celda(fila, colDocumento)) ?? "")) continue;
    enNegrita.add(r);
  }
  return resaltadas * 2 > conValor ? new Set() : enNegrita;
}

/**
 * Aplica un spec a una hoja y devuelve las filas del módulo. Puro y determinista.
 */
export function transformarModulo(descriptor: DescriptorModulo, spec: SpecModulo, hoja: GridHoja): ResultadoTransformModulo {
  if (descriptor.codigo === "INV" && spec.lecturaEstructurada) {
    const preparado = prepararSpecLecturaEstructurada(spec, hoja);
    const resultado = transformarModulo(descriptor, preparado.spec, preparado.hoja);
    const trazas = new Map(preparado.trazas.map((t) => [t.filaAncla, t]));
    for (const fila of resultado.filas) {
      const traza = trazas.get(fila.filaNum);
      if (traza) fila.datos.__origenInventario = origenInventarioDeTraza(traza);
    }
    const movimientos = new Set(resultado.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum));
    for (const traza of preparado.trazas) {
      if (traza.tipo === "registro" && !movimientos.has(traza.filaAncla)) preparado.errores.push(`El registro reconstruido de la fila ${traza.filaAncla} no produjo un movimiento. Revisa sus campos antes de continuar.`);
    }
    return { ...resultado, trazasLectura: preparado.trazas, erroresLectura: preparado.errores, advertenciasLectura: preparado.advertencias };
  }
  const filas: FilaModulo[] = [];
  const excepciones: ExcepcionModulo[] = [];
  let filasLeidas = 0;
  let filasExcluidas = 0;
  const esNumerica = new Map(descriptor.columnas.map((c) => [c.nombre, c.tipo === "numero" || c.tipo === "moneda"]));
  const filaFisicaDe = (indice: number): number => hoja.filasFisicas?.[indice] ?? indice + 1;

  // Modo del clasificador. `arrastrarClasificador` legado ≡ "arrastrar".
  const modo = spec.clasificadorModo ?? (spec.arrastrarClasificador ? "arrastrar" : "columna");
  const clasCol = spec.columnas[descriptor.clasificador] ?? 0;
  const esTotal = (s: string) => esRotuloTotal(s.trim());
  let ultimoClasificador: string | null = null; // modo "arrastrar" (forward-fill)
  const rolClasificador = descriptor.columnas.find((rc) => rc.nombre === descriptor.clasificador);
  // ¿La fila trae, en la columna del clasificador, la ETIQUETA del encabezado (sinónimo del
  // rol)? Señal de que es el título de la columna, no una fila de datos real. Misma
  // salvaguarda que usaban el seed del arrastre y ahora también el inicio efectivo (Parte A).
  const esEncabezadoClasificador = (filaR: CeldaCruda[]): boolean => {
    if (clasCol < 1 || !rolClasificador) return false;
    const txt = aTexto(celda(filaR, clasCol));
    return txt != null && puntajeRol(norm(txt), rolClasificador) > 0;
  };

  /**
   * ¿La fila ES la de encabezado? Se reconoce por su CONTENIDO, no por su número: el spec
   * puede venir de un perfil memorizado y el ERP mover el encabezado una fila arriba o abajo
   * de un mes a otro (una línea de banner de más o de menos) sin cambiar su huella.
   *
   * Hace falta porque la señal de «esto no es un dato» que usaban las redes de seguridad era
   * «la celda de valor no es numérica», y eso deja de servir en cuanto la columna de valor es
   * un rango de vencimiento: `normalizarMonto("1 - 30 DIAS")` da 130. Sin esta comprobación,
   * la Parte A se traga la propia fila de encabezado y la Parte B la denuncia como perdida.
   */
  const esFilaDeEncabezado = (filaR: CeldaCruda[]): boolean => {
    if (esEncabezadoClasificador(filaR)) return true;
    // Una columna de familia cuyo contenido es su propio rótulo: es el encabezado, literal.
    for (const f of familiasSpec) {
      for (const c of f.columnas) {
        const txt = aTexto(celda(filaR, c.columna));
        if (txt != null && norm(txt) === norm(c.etiqueta)) return true;
      }
    }
    // O dos o más columnas mapeadas que contienen el nombre de su propio rol.
    let coincidencias = 0;
    for (const rc of descriptor.columnas) {
      const col = spec.columnas[rc.nombre] ?? 0;
      if (col < 1) continue;
      const txt = aTexto(celda(filaR, col));
      if (txt != null && puntajeRol(norm(txt), rc) > 0 && ++coincidencias >= 2) return true;
    }
    return false;
  };

  // PARTE A — INICIO EFECTIVO: `primeraFilaDatos` (a veces heredado de un perfil guardado)
  // puede haber quedado fijado DEMASIADO ABAJO, dejando filas de datos reales entre el
  // encabezado y el inicio declarado. Sube desde `primeraFilaDatos` mientras encuentre filas
  // de DATOS contiguas (celda de valor numérica y que no sea el encabezado); se detiene en
  // la primera fila en blanco/título (valor no numérico) o de encabezado. Si `primeraFilaDatos`
  // ya era correcto, la fila anterior es justo el encabezado o está en blanco → no sube nada.
  // Columnas de cada FAMILIA declarada por el descriptor y presentes en el spec.
  let familiasSpec = (descriptor.familiasDinamicas ?? [])
    .map((f) => ({ nombre: f.nombre, columnas: spec.familias?.[f.nombre] ?? [] }))
    .filter((f) => f.columnas.length > 0);
  const hayFamilias = familiasSpec.length > 0;

  // ENCABEZADO REPETIDO: muchos ERP vuelven a imprimir el encabezado en cada bloque (QUIFARMA, por
  // cliente) o al cambiar de página. No es un dato, y leído como uno suma sus rótulos de edades
  // («1 a 30 dias» da 130). Se reconoce comparándolo con la fila de encabezado del mapa, celda por
  // celda: dos o más columnas mapeadas con su mismo rótulo, y al menos una de importe, donde un
  // dato real trae una cifra y nunca letras. Por eso un mapa con la fila de encabezado mal ubicada
  // no aparta datos que se parezcan entre sí («COP», «FACTURA»).
  const filaEncabezadoMapa = hoja.filas[spec.filaEncabezado - 1] ?? [];
  const columnasConRotulo = new Map<number, boolean>(); // columna → ¿es de importe?
  const anotarColumna = (columna: number, deImporte: boolean) => {
    if (columna >= 1) columnasConRotulo.set(columna, deImporte || columnasConRotulo.get(columna) === true);
  };
  for (const rc of descriptor.columnas) anotarColumna(spec.columnas[rc.nombre] ?? 0, rc.tipo === "numero" || rc.tipo === "moneda");
  for (const f of familiasSpec) for (const c of f.columnas) anotarColumna(c.columna, true);
  if (tieneValorFormula(spec)) for (const t of spec.valorFormula) anotarColumna(t.columna, true);
  const repiteElEncabezado = (filaR: CeldaCruda[], r: number): boolean => {
    if (r === spec.filaEncabezado - 1) return false;
    let iguales = 0;
    let deImporte = false;
    for (const [columna, esImporte] of columnasConRotulo) {
      const rotulo = aTexto(celda(filaEncabezadoMapa, columna));
      if (rotulo == null || !CON_LETRAS.test(rotulo)) continue;
      const txt = aTexto(celda(filaR, columna));
      if (txt == null || norm(txt) !== norm(rotulo)) continue;
      iguales++;
      if (esImporte) deImporte = true;
    }
    return iguales >= 2 && deImporte;
  };

  // Convención de signo del archivo (CxP): la deuda que el ERP imprime en negativo se guarda
  // en positivo. Se aplica a los importes al leerlos, así el valor, las edades, el saldo
  // declarado y los controles quedan todos en la misma convención.
  const conDetalleTercero = descriptor.crucePorTercero.detalleTercero === true;
  // `let`: un archivo de solo notas crédito en positivo (Ingresos) lo invierte más abajo, antes de leer.
  let factorSigno = spec.invertirSigno === true && conDetalleTercero ? -1 : 1;
  const conSigno = (v: number | null): number | null => (v == null || v === 0 ? v : v * factorSigno);

  // Cuando el archivo NO trae la columna del descriptor (ILIMITADA no publica total) pero sí
  // los baldes, el primero hace de columna de valor para las redes de seguridad (inicio
  // efectivo y reconciliación). Sin esto se apagan en silencio justo donde más se necesitan.
  const valCol = (spec.columnas[descriptor.valor] ?? 0) || (familiasSpec[0]?.columnas[0]?.columna ?? 0);
  // Tope duro: NADA por encima del encabezado es dato. Antes bastaba con que la celda de
  // valor no fuera numérica para detenerse, pero un rótulo como «1 - 30 DIAS» sí parsea
  // como número y la red se tragaba la propia fila de encabezado.
  let inicio = spec.primeraFilaDatos - 1; // 0-based, como antes
  if (valCol >= 1) {
    for (let r = inicio - 1; r >= 0; r--) {
      const filaR = hoja.filas[r] ?? [];
      const val = aNumero(celda(filaR, valCol));
      if (val == null || esFilaDeEncabezado(filaR)) break; // frontera: detente
      inicio = r; // fila de datos real: se recupera
    }
  }

  // Modo "arrastrar": SEMBRAR el forward-fill cuando el clasificador del PRIMER bloque está
  // declarado una sola vez, por ENCIMA del inicio efectivo. Sin esto, el bucle principal
  // arranca con `ultimoClasificador = null` y las primeras filas del bloque quedan
  // "(sin clasificar)" hasta la siguiente celda con dato. Sube desde la fila anterior al
  // inicio buscando el primer valor no vacío de esa columna; si ese valor es la ETIQUETA del
  // encabezado, NO se usa como semilla —sería el título de la columna, no una cuenta real— y
  // se detiene sin sembrar.
  if (modo === "arrastrar" && clasCol >= 1) {
    for (let r = inicio - 1; r >= 0; r--) {
      const valor = aTexto(celda(hoja.filas[r] ?? [], clasCol));
      if (valor == null) continue; // fila en blanco: sigue subiendo
      if (rolClasificador && puntajeRol(norm(valor), rolClasificador) > 0) break; // es el encabezado: no sembrar
      ultimoClasificador = valor;
      break;
    }
  }

  let seccionActual: string | null = null; // modo "seccion" (encabezados de grupo)
  // Nombre que el renglón de sección trae en la columna del clasificador alterno (Nómina: el
  // concepto). NATUFAR imprime «01 SALARIO BASICO» como título y debajo cada empleado en esas
  // mismas columnas (cédula en la del código, nombre en la del concepto): el código se hereda de
  // la sección y su nombre también; sin esto el concepto de cada fila era el nombre del empleado.
  let seccionAlterno: string | null = null;
  // Renglón de sección que es la cabecera de un TERCERO y no una cuenta (`cabeceraTerceroEnSeccion`):
  // su NIT y su nombre, para dárselo a los documentos que siguen.
  let terceroDeSeccion: { nit: string; nombre: string | null } | null = null;
  // Forward-fill de roles que el archivo imprime UNA vez: en la cabecera del tercero
  // (`terceroModo: "cabecera"`) o en la primera fila de su bloque. Solo se arrastran los
  // roles que el descriptor autoriza y el spec declara.
  const rolesArrastrados = (spec.arrastrarRoles ?? []).filter(
    (rol) => (descriptor.arrastrables ?? []).includes(rol) && (spec.columnas[rol] ?? 0) >= 1,
  );
  const ultimoPorRol = new Map<string, string>();
  // Reporte jerárquico: una fila trae el tercero y sus documentos van debajo sin él.
  const rolClave = descriptor.crucePorTercero.rolClave;
  // La fila rotulada (SEVEN) solo vale con el identificador en la columna contigua a su rótulo, que
  // es como la propone el sugeridor. Si el mapeo lo apunta a otra columna manda el mapeo: el ajuste
  // queda sin efecto, y con él el modo jerárquico que trajo. Aplicarlo vaciaba el NIT de todas las
  // filas y dejaba fuera del total las que coincidían con el «rótulo» (SAP FBL5N de MUMA).
  const filaTerceroObsoleta = spec.filaTercero != null
    && (!rolClave || spec.columnas[rolClave] !== spec.filaTercero.columnaClave);
  const modoCabecera = spec.terceroModo === "cabecera"
    && !filaTerceroObsoleta
    && !!rolClave
    && (spec.columnas[rolClave] ?? 0) >= 1
    && (spec.columnas.documento ?? 0) >= 1;

  // Roles que IDENTIFICAN una fila (a quién y a qué documento corresponde). Una fila con
  // importe pero sin ninguno de ellos no es un ítem: es un pie de página del ERP («SBS
  // 1.25.0»), una fila de porcentajes o un resto de formato. Sumarla mete plata de nadie
  // en la conciliación. Solo aplica a los módulos que declaran su llave de ítem.
  const rolesIdentidad = [
    ...(descriptor.rolesLlaveItem ?? []),
    ...(descriptor.crucePorTercero.rolNombre ? [descriptor.crucePorTercero.rolNombre] : []),
  ].filter((rol) => (spec.columnas[rol] ?? 0) >= 1);
  const exigeIdentidad = (descriptor.rolesLlaveItem?.length ?? 0) > 0 && rolesIdentidad.length > 0;

  // ===== SIESA: secciones de cuenta e identificador compartido =====
  // SIESA imprime en la columna del identificador, según la fila, la CUENTA contable (con
  // «#Ter.», la cantidad de terceros de la sección), el TERCERO y —en Zarzal, que no le da
  // columna propia— el número del DOCUMENTO. El motor asigna un rol por columna: sin esto la
  // cuenta se leía como un tercero y en Zarzal ningún documento tenía dueño.
  // Solo en los módulos con detalle por tercero (Cartera, CxP) y cuando el archivo trae
  // «#Ter.»: es la firma del formato, y fuera de él
  // la negrita no significa lo mismo.
  const rolIdentificador = rolClave ?? "";
  const colIdentidad = rolIdentificador ? (spec.columnas[rolIdentificador] ?? 0) : 0;
  const colMarcaSeccion = spec.columnas.marcaSeccion ?? 0;
  const colDocumento = spec.columnas.documento ?? 0;
  const rolNombre = descriptor.crucePorTercero.rolNombre ?? "";
  // Reporte de cabecera con el NOMBRE en la columna de otro campo (INDAER: la razón social en la
  // fila del cliente y la FECHA en la de cada factura, las dos en la J). Fuera de la cabecera esa
  // celda es del otro campo, no un nombre: el documento hereda el de su cliente.
  const colNombreTercero = rolNombre ? (spec.columnas[rolNombre] ?? 0) : 0;
  const nombreCompartido = spec.terceroModo === "cabecera"
    && colNombreTercero >= 1
    && descriptor.columnas.some((rc) => rc.nombre !== rolNombre && (spec.columnas[rc.nombre] ?? 0) === colNombreTercero);
  const formatoSiesa = descriptor.crucePorTercero.detalleTercero === true
    && colIdentidad >= 1
    && colMarcaSeccion >= 1;
  const columnaCompartida = formatoSiesa && colIdentidad === colDocumento;
  // La negrita significa cosas OPUESTAS según el archivo traiga o no documentos (ver
  // «identificador-compartido.ts»): se decide una vez, mirando la columna del documento.
  const hayDocumentos = formatoSiesa && colDocumento >= 1
    && archivoConDocumentos(hoja.filas.slice(inicio).map((f) => celda(f ?? [], colDocumento)));
  // Export SIN «#Ter.» (el detalle de Mineralin de sep/2026): la columna de la marca está mapeada
  // pero no trae nada. Ahí la cuenta va DEBAJO de su tercero y justo encima de sus documentos: se
  // reconoce por el prefijo de las cuentas del módulo y por los documentos que la siguen, y NO
  // reinicia al tercero (con «#Ter.» la cuenta va ARRIBA y sí lo reinicia).
  const sinMarcaSeccion = hayDocumentos
    && !hoja.filas.slice(inicio).some((f) => !esIdentificadorVacio(celda(f ?? [], colMarcaSeccion)));
  const prefijosCuenta = sinMarcaSeccion ? prefijosCuentaDeCedula(descriptor.crucePorTercero.cuentasRussell6 ?? []) : [];
  // ¿El siguiente renglón con identidad (identificador o documento) es un documento?
  const siguenDocumentos: boolean[] = [];
  if (sinMarcaSeccion) {
    let proximoEsDocumento = false;
    for (let r = hoja.filas.length - 1; r >= inicio; r--) {
      siguenDocumentos[r] = proximoEsDocumento;
      const filaR = hoja.filas[r] ?? [];
      if (esNumeroDocumento(celda(filaR, colDocumento))) proximoEsDocumento = true;
      else if (!esIdentificadorVacio(celda(filaR, colIdentidad))) proximoEsDocumento = false;
    }
  }
  // Lo que la sección y la cabecera del tercero declaran una vez y sus filas heredan.
  let ultimaCuentaSeccion: string | null = null;
  let ultimoNombreTercero: string | null = null;
  /** Primer texto con letras a la derecha del identificador que no es un documento: el nombre. */
  const nombreJuntoAlIdentificador = (filaR: CeldaCruda[]): { nombre: string; columna: number } | null => {
    for (let c = colIdentidad + 1; c <= colIdentidad + 3; c++) {
      const v = aTexto(celda(filaR, c));
      if (v != null && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(v) && !esNumeroDocumento(v)) return { nombre: v, columna: c };
    }
    return null;
  };
  // Filas que esperan a la detección de subtotales y, si no resultan subtotal, vuelven a
  // agrupadora con este motivo.
  const motivoAlDegradar = new Map<number, string>();
  // «Total» sin identidad en una columna mapeada, fuera de SIESA (ver `rotuloTotalSuelto`): solo
  // queda como total si cuadra con su bloque; si no, vuelve a ser la fila sin dueño de siempre.
  // Índice de la fila → columna donde trae el rótulo.
  const totalSoloSiCuadra = new Map<number, number>();
  const columnasConRol = [...new Set(Object.values(spec.columnas).filter((c): c is number => typeof c === "number" && c >= 1))];
  // Fila rotulada de proveedor (SEVEN): el identificador solo existe en esas filas.
  const filaTercero = conDetalleTercero && rolIdentificador && !filaTerceroObsoleta ? spec.filaTercero ?? null : null;
  // Señales crudas por fila (paralelas a `filas`) para la detección de subtotales: no van a `datos`.
  const crudo: { negrita: boolean; rotuloClasificador: string | null; marcaManual: boolean; marcaManualExacta: boolean; importeTotal?: number | null }[] = [];
  // Columna con el importe de las filas de total (INDAER: la M, que en las facturas trae días). Se
  // lee en todas las filas, pero solo se usa en las que la detección deja como total.
  const colImporteTotal = spec.subtotales !== "nunca" ? (spec.subtotalesImporteColumna ?? 0) : 0;
  // Filas en negrita cuya clasificación se decide DESPUÉS de detectar subtotales (ver
  // «negrita diferida» más abajo). En los módulos con `usarNegritaComoEstructura` y, en todos,
  // con el valor por fórmula.
  const negritaDiferida = new Set<number>();
  // Modo "manual" de subtotales: columna (1-based del ARCHIVO, no necesariamente mapeada a
  // un rol) cuyo contenido marca las filas de subtotal.
  const colMarcaSubtotal = spec.subtotales === "manual" ? (spec.subtotalesColumna ?? 0) : 0;
  // La marcadora del PATRÓN que el cargue conservó aparte de la celda del total («la columna D
  // cuando contiene "Total cliente"»): marca filas en cualquier modo, con o sin coordenada.
  const marcaPatron = spec.subtotalesMarcaColumna != null ? marcaFilasDelPatron(spec) : null;
  // INVENTARIOS · los roles de texto del producto que el mapa lee (referencia, descripción): una
  // fila sin ninguno no es un producto, sea un total suelto o el pie del informe.
  const esInventario = descriptor.codigo === "INV";
  const detalleInventario = esInventario ? columnasDetalle(descriptor, spec) : [];
  const numericosInventario = esInventario ? descriptor.columnas.filter((c) => c.tipo !== "texto").map((c) => c.nombre) : [];
  const colValorSpec = spec.columnas[descriptor.valor] ?? 0;
  /**
   * Importe de una fila de total que no lo trae en la columna del valor: el único número distinto
   * de cero de la fila (QUIFARMA lo imprime bajo «Cantidad»). Con varios no se adivina cuál es. La
   * celda prestada no es el dato de su propio rol en esta fila: no es una cantidad.
   */
  const tomarImporteFueraDeLaColumna = (fila: CeldaCruda[], datos: Record<string, ValorCelda>): void => {
    if (colValorSpec < 1 || aTexto(celda(fila, colValorSpec)) != null) return;
    const numeros = fila.flatMap((c, i) => (typeof c === "number" && Number.isFinite(c) && c !== 0 ? [{ valor: c, columna: i + 1 }] : []));
    if (numeros.length !== 1) return;
    const [{ valor, columna }] = numeros;
    datos[descriptor.valor] = conSigno(valor);
    for (const rc of descriptor.columnas) {
      if (rc.nombre !== descriptor.valor && (spec.columnas[rc.nombre] ?? 0) === columna) datos[rc.nombre] = null;
    }
  };
  // ¿La fila es un ENCABEZADO DE SECCIÓN? (modo "seccion"): su clasificador tiene texto y,
  // o bien la columna marcada viene vacía (título, no ítem), o el clasificador va en negrita.
  const rolVacioSeccion = spec.seccionColumnaVaciaRol;
  // La señal por "columna vacía" SOLO vale si esa columna está mapeada (col ≥ 1); si no,
  // datos[rol] sería siempre null y TODAS las filas se verían como sección (footgun).
  const seccionPorVacia = !!rolVacioSeccion && (spec.columnas[rolVacioSeccion] ?? 0) >= 1;
  const esRenglonSeccion = (datos: Record<string, ValorCelda>, negritaFila: boolean[] | undefined): boolean => {
    const etiqueta = aTexto(datos[descriptor.clasificador]);
    if (etiqueta == null) return false;
    const marcaVacia = seccionPorVacia ? datos[rolVacioSeccion!] == null || datos[rolVacioSeccion!] === "" : false;
    const negrita = negritaFila && clasCol >= 1 ? negritaFila[clasCol - 1] === true : false;
    return marcaVacia || negrita;
  };
  /**
   * ¿El renglón de sección es la cabecera de un TERCERO? OASISCOM (CxP de DERMAPAU, dic/2026)
   * imprime bajo cada cuenta («Cuenta: 21010306 TC BANCOLOMBIA») un renglón igual por tercero
   * («Tercero: 890903938 BANCOLOMBIA S.A»), en la misma columna y con los documentos debajo, que
   * traen el NIT en su propia columna. Leído como sección, el tercero reemplazaba a la cuenta. Se
   * reconoce porque empieza por el NIT del documento que lo sigue: no cambia la sección y le da
   * a sus documentos el nombre que escribe junto al NIT. Solo con el NIT en otra columna.
   */
  const cabeceraTerceroEnSeccion = (etiqueta: string, r: number): { nit: string; nombre: string | null } | null => {
    if (!conDetalleTercero || colIdentidad < 1 || colIdentidad === clasCol) return null;
    const partes = /^\s*(\d[\d.-]*)(?:\s+(.*\S))?\s*$/.exec(etiqueta);
    if (!partes) return null;
    for (let k = r + 1; k < Math.min(hoja.filas.length, r + 1 + FILAS_HASTA_EL_DOCUMENTO); k++) {
      const nit = aTexto(celda(hoja.filas[k] ?? [], colIdentidad));
      if (nit == null) continue;
      return nitCoincide(partes[1], nit) ? { nit, nombre: partes[2]?.trim() || null } : null;
    }
    return null;
  };

  // Importes en DIVISA, de toda la hoja (`spec.monedaArchivo`) o de una celda con su código: se
  // convierten a pesos con la TRM de cierre del cargue (D3 de Cartera). Sin TRM no se inventa.
  const trmCierre = conDetalleTercero && spec.trmCierre != null && spec.trmCierre > 0 ? spec.trmCierre : null;
  const monedaArchivo = conDetalleTercero && esMonedaExtranjera(spec.monedaArchivo) ? (spec.monedaArchivo as string) : null;
  /** El importe que la fila trae en la columna de los totales, con el signo y la moneda del archivo. */
  const importeDeTotal = (fila: CeldaCruda[]): number | null => {
    if (colImporteTotal < 1) return null;
    const v = conSigno(aNumero(celda(fila, colImporteTotal)));
    return v == null ? null : monedaArchivo && trmCierre ? aPesos(v, trmCierre) : v;
  };
  /**
   * La cifra de la celda que el usuario ubicó como el total del archivo (o escrita junto a su rótulo,
   * «Valor stock : 6,042,080,922.47»). Es el total declarado aunque la fila, leída como las demás,
   * dé otra cosa: DERMAPAU sumaba su fila «Total Moneda:» con la misma fórmula de las edades que
   * dejaba por fuera la columna 91-180, y el control cuadraba consigo mismo.
   */
  const tipoDelValor = descriptor.columnas.find((c) => c.nombre === descriptor.valor)?.tipo;
  const importeUbicado = (fila: CeldaCruda[]): number | null => {
    const raw = celda(fila, spec.subtotalesColumna ?? 0);
    // Un rótulo sin cifra («Total Moneda:», «Gran Total:») no declara nada: manda la fila.
    const leido = typeof raw === "string" && CON_LETRAS.test(raw) ? (totalEnTexto(raw)?.importe ?? null) : aNumero(raw);
    const v = tipoDelValor === "moneda" ? conSigno(leido) : leido;
    return v == null ? null : monedaArchivo && trmCierre ? aPesos(v, trmCierre) : v;
  };
  if (monedaArchivo && !trmCierre) {
    excepciones.push({
      filaNum: spec.primeraFilaDatos,
      mensaje: `Los importes están en ${monedaArchivo} y falta la TRM de cierre: se leyeron sin convertir a pesos.`,
    });
  }
  /**
   * Importe escrito con su divisa («USD (27,322.40)», SAP), en el saldo o en un rango de edades:
   * el paréntesis es el signo y la convención del archivo se aplica igual que a los pesos. En una
   * hoja en divisa queda en la divisa (el paso 4.7 convierte la fila entera); en una hoja en pesos
   * se convierte ya con la TRM. `undefined` = no es un importe con divisa; `null` = lo es, pero sin
   * TRM (o ilegible) no se lee.
   */
  const importeConDivisa = (raw: CeldaCruda): { valor: number; divisa: { moneda: string; valor: number } } | null | undefined => {
    if (!conDetalleTercero || typeof raw !== "string" || !MONTO_EN_DIVISA.test(raw.trim())) return undefined;
    const enDivisa = montoConDivisa(raw);
    if (!enDivisa || !trmCierre) return null;
    const divisa = conSigno(enDivisa.valor) ?? 0;
    return { valor: monedaArchivo ? divisa : aPesos(divisa, trmCierre), divisa: { moneda: enDivisa.moneda, valor: divisa } };
  };
  const importesSinTrm: { filaNum: number; columna: string; texto: string }[] = [];
  const avisoSinTrm = (filaNum: number, etiqueta: string, raw: string) => {
    importesSinTrm.push({ filaNum, columna: etiqueta, texto: raw.trim() });
    excepciones.push({
      filaNum,
      mensaje: "Importe en moneda extranjera sin convertir en «" + etiqueta + "»: " + raw.trim() + ". Indica la TRM de cierre para convertirlo a pesos.",
    });
  };

  // El VALOR como FÓRMULA de varias columnas (SAP: «Total sin Descuento» + los «Total Fletes»).
  // Cada término se lee como un importe más —con el signo del archivo y su divisa— y el resultado
  // ocupa el lugar de la columna del valor; los términos quedan en `datos._formula` como evidencia.
  const formulaValor = tieneValorFormula(spec) ? spec.valorFormula : null;
  const negritaDeFormula = formulaValor
    ? filasEnNegritaPorFormula(hoja, spec, formulaValor, (fila, r) => !esPieDeReporte(fila) && !esFilaDeEncabezado(fila) && !repiteElEncabezado(fila, r))
    : new Set<number>();
  const encabezadoHoja = hoja.filas[spec.filaEncabezado - 1] ?? [];
  const letraHoja = (columna: number): string => letraColumnaModulo(columna + (hoja.columnaInicial ?? 0));
  const claveTermino = (columna: number): string => claveTerminoFormula(columna, letraHoja, encabezadoHoja);
  const leerTermino = (fila: CeldaCruda[], filaNum: number) => (columna: number): number | null => {
    const raw = celda(fila, columna);
    const conDivisa = importeConDivisa(raw);
    if (conDivisa === null) avisoSinTrm(filaNum, claveTermino(columna), String(raw));
    return conDivisa !== undefined ? (conDivisa?.valor ?? null) : conSigno(aNumero(raw));
  };

  // ===== INGRESOS: qué trae el archivo (`spec.contenidoArchivo`, declarado en cada carga) =====
  // Con «solo notas crédito» o «solo devoluciones» el SIGNO se decide mirando el archivo entero antes de leer las filas,
  // como la deducción de nómina: si la mayoría viene en positivo, el archivo se invierte por la
  // misma vía que la convención de signo (`conSigno`). Así el valor, los términos de la fórmula y
  // la fila del total quedan en la misma convención y el control de totales sigue cuadrando. Se
  // cuentan las filas de datos: sin pie del ERP, encabezados repetidos, rótulos «Total…», la celda
  // del total ubicada por el usuario ni negritas.
  const contenidoArchivo = descriptor.confirmarContenidoEnCarga && esContenidoArchivo(spec.contenidoArchivo)
    ? spec.contenidoArchivo
    : null;
  let signoContenido: SignoContenido | undefined;
  if (contenidoArchivo) {
    const colValor = spec.columnas[descriptor.valor] ?? 0;
    const crudos: (number | null)[] = [];
    for (let r = inicio; r < hoja.filas.length; r++) {
      const fila = hoja.filas[r] ?? [];
      if (esPieDeReporte(fila) || esFilaDeEncabezado(fila) || repiteElEncabezado(fila, r)) continue;
      if ((spec.subtotalesColumna ?? 0) >= 1 && spec.subtotalesFila === filaFisicaDe(r)) continue;
      if (esAgrupadoraPorNegrita(hoja.negrita?.[r], spec, descriptor, fila) || negritaDeFormula.has(r)) continue;
      const rotulo = clasCol >= 1 ? aTexto(celda(fila, clasCol)) : null;
      if (rotulo != null && esTotal(rotulo)) continue;
      if (formulaValor) {
        const evaluado = evaluarValorFormula(formulaValor, (columna) => aNumero(celda(fila, columna)), claveTermino);
        crudos.push(evaluado.algunDato ? evaluado.valor : null);
      } else {
        crudos.push(colValor >= 1 ? aNumero(celda(fila, colValor)) : null);
      }
    }
    const conteo = contarSignos(crudos);
    // El signo DECLARADO manda (17/Oct/2026); sin declaración (lotes anteriores) decide la mayoría.
    const declarado = exigeSignoNotasCredito(contenidoArchivo) && esSignoNotasCredito(spec.signoNotasCredito) ? spec.signoNotasCredito : undefined;
    // Ventas (o notas débito) declaradas en negativo (19/Oct/2026): el archivo trae el signo CONTABLE —los ingresos
    // son créditos— y se invierte ENTERO por la misma vía, como un archivo de notas crédito en
    // positivo. Sin declaración (lotes anteriores) se lee con el signo del archivo, como siempre.
    const ventas = exigeSignoVentas(contenidoArchivo) && esSignoVentas(spec.signoVentas) ? spec.signoVentas : undefined;
    const invertido = contenidoResta(contenidoArchivo)
      ? (declarado ? declarado === "positivo" : invertirNotasCredito(conteo))
      : ventas === "negativo";
    if (invertido) factorSigno = -factorSigno;
    signoContenido = {
      contenido: contenidoArchivo,
      invertido,
      positivos: conteo.positivos,
      negativos: conteo.negativos,
      ...(declarado ? { declarado } : {}),
      ...(ventas ? { ventas } : {}),
    };
  }

  // ===== NÓMINA (ver `ConfiguracionNomina`) =====
  const nomina = descriptor.nomina ?? null;
  // Roles mapeados en el spec (los que el archivo trae) y, de ellos, los de texto: la regla
  // del valor mira los primeros y el pie repetido del ERP los segundos.
  const rolesMapeados = new Set(descriptor.columnas.filter((rc) => (spec.columnas[rc.nombre] ?? 0) >= 1).map((rc) => rc.nombre));
  const rolesTextoMapeados = descriptor.columnas.filter((rc) => rc.tipo === "texto" && rolesMapeados.has(rc.nombre)).map((rc) => rc.nombre);
  // Cómo firma ESTE archivo su columna de deducción: se mira la columna entera antes de leer las
  // filas, porque una reversa (deducción en negativo) solo se distingue mirando el resto.
  const colDeduccion = spec.columnas.deduccion ?? 0;
  const signoDeduccion = nomina?.valorPorNaturaleza && colDeduccion >= 1
    ? signoDeduccionDeArchivo(hoja.filas.slice(spec.primeraFilaDatos - 1).map((f) => celda(f ?? [], colDeduccion)))
    : "magnitud";
  // Mes de corte del cargue y año de contexto para los períodos que no lo traen («PERIODO 3»). El
  // cruce compara contra el saldo final del balance al corte: entran las filas del año hasta ese mes.
  const corteCargue: Mes | null = nomina?.periodoPorFila ? spec.periodoHasta ?? spec.periodoDesde ?? null : null;
  const anioCargue = corteCargue ? parsearAnio(corteCargue.slice(0, 4)) : null;
  // Reporte POR EMPLEADO (HGI «LIQUIDACION»): la fila del empleado trae la cédula en la columna del
  // código, el nombre en la del concepto y su total en la del valor (= Σ de sus conceptos). No es un
  // concepto: da la cédula y el nombre a las filas que la siguen y no suma (`nomina/filas-empleado.ts`).
  const colCodigoNomina = nomina ? (spec.columnas.codigo ?? 0) : 0;
  const colConceptoNomina = nomina ? (spec.columnas.concepto ?? 0) : 0;
  const colValorNomina = nomina && !tieneValorFormula(spec) ? (spec.columnas[descriptor.valor] ?? 0) : 0;
  const filasDeEmpleado: Map<number, FilaDeEmpleado> = colCodigoNomina >= 1 && colConceptoNomina >= 1 && colValorNomina >= 1
    ? detectarFilasDeEmpleado(hoja.filas.slice(inicio).map((f) => ({
        codigo: aTexto(celda(f ?? [], colCodigoNomina)),
        nombre: aTexto(celda(f ?? [], colConceptoNomina)),
        valor: aNumero(celda(f ?? [], colValorNomina)),
      })))
    : new Map();
  let empleadoVigente: { cedula: string; nombre: string } | null = null;

  // Saldo a favor impreso como DESGLOSE («Anticipos» de CEMCO SAFIX): el mismo crédito ya está
  // en otro balde y la columna de total no lo cuenta dos veces. Se decide una vez por archivo,
  // con la columna de total como evidencia (`saldoFavorRedundante`), y ese balde deja de sumar.
  //
  // Saldo a favor impreso en POSITIVO que el total RESTA (SIIGO, «detallada por documento»): sumado
  // como un balde más, la nota a favor quedaba como deuda. Misma evidencia (`saldoFavorQueResta`);
  // ese balde se lee con el signo cambiado.
  const colTotal = spec.columnas[descriptor.valor] ?? 0;
  const edadesNoSumadas: string[] = [];
  const edadesQueRestan: string[] = [];
  if (conDetalleTercero && descriptor.valorDerivado && colTotal >= 1) {
    const leerImporte = (raw: CeldaCruda): number | null => {
      const conDivisa = importeConDivisa(raw);
      return conDivisa !== undefined ? (conDivisa?.valor ?? null) : conSigno(aNumero(raw));
    };
    for (const f of familiasSpec) {
      const muestra: FilaMuestraEdades[] = [];
      for (let r = inicio; r < hoja.filas.length; r++) {
        const fila = hoja.filas[r] ?? [];
        if (repiteElEncabezado(fila, r) || esPieDeReporte(fila) || esPieMarcado(fila, spec.pieColumna, spec.pieTexto)) continue;
        const baldes: Record<string, number | null> = {};
        for (const c of f.columnas) baldes[c.etiqueta] = leerImporte(celda(fila, c.columna));
        muestra.push({ total: leerImporte(celda(fila, colTotal)), baldes });
      }
      const noSuman = saldoFavorRedundante(muestra, f.columnas);
      edadesNoSumadas.push(...noSuman);
      const conExcluidos = f.columnas.map((c) => (noSuman.includes(c.etiqueta) ? { ...c, clase: "excluir" as const } : c));
      // Un balde que ya viene marcado (lote reprocesado, patrón con la marca) no se vuelve a mirar.
      edadesQueRestan.push(...saldoFavorQueResta(muestra, conExcluidos.filter((c) => !c.resta)));
    }
    if (edadesNoSumadas.length > 0 || edadesQueRestan.length > 0) {
      const noSuman = new Set(edadesNoSumadas);
      const restan = new Set(edadesQueRestan);
      familiasSpec = familiasSpec.map((f) => ({
        nombre: f.nombre,
        columnas: f.columnas.map((c) => ({
          ...c,
          ...(noSuman.has(c.etiqueta) ? { clase: "excluir" as const } : {}),
          ...(restan.has(c.etiqueta) ? { resta: true } : {}),
        })),
      }));
    }
  }

  // La celda del total que ubicó el usuario puede estar ENCIMA del encabezado (Sofsin, Activos
  // fijos de KONDOR: los totales de cada columna en la fila 1). Esa fila no es dato, pero sí el
  // total del archivo: se lee al final, como un total al pie.
  const recorrido: number[] = [];
  for (let r = inicio; r < hoja.filas.length; r++) recorrido.push(r);
  const filaTotalArriba = (spec.subtotalesColumna ?? 0) >= 1 && spec.subtotalesFila != null
    ? hoja.filas.findIndex((_, r) => r < inicio && filaFisicaDe(r) === spec.subtotalesFila)
    : -1;
  if (filaTotalArriba >= 0) recorrido.push(filaTotalArriba);

  for (const r of recorrido) {
    const fila = hoja.filas[r] ?? [];
    const filaNum = filaFisicaDe(r);
    // Pie de página del ERP («Siesa Enterprise Net 1.25.0 · Pág. 1 / 1»): nunca es un ítem, aunque su
    // texto caiga en la columna del identificador y el número de página en la del saldo.
    // Y el que el analista marcó en la carga porque todavía no se reconoce solo (`pieColumna`).
    const esPieErp = esPieDeReporte(fila) || esPieMarcado(fila, spec.pieColumna, spec.pieTexto);
    // La coordenada del total que ubicó el usuario vale en cualquier modo de subtotales (con
    // patrón, Inventarios la pide aunque la versión detecte sola); el legado por texto, solo en «manual».
    const marcaManualExacta = (spec.subtotalesColumna ?? 0) >= 1 && spec.subtotalesFila === filaNum;

    // Nómina: el ERP repite el encabezado al cambiar de página (o el auditor pegó dos reportes
    // uno debajo del otro). Se reconoce por contenido y no entra como dato.
    if (nomina && r !== spec.filaEncabezado - 1 && esFilaDeEncabezado(fila)) continue;
    // En cualquier módulo, la fila que repite el encabezado del mapa (ver `repiteElEncabezado`).
    if (repiteElEncabezado(fila, r)) continue;

    // 1) Leer cada columna mapeada según su tipo.
    const datos: Record<string, ValorCelda> = {};
    let divisaFila: { moneda: string; valor: number } | null = null;
    for (const rc of descriptor.columnas) {
      const col = spec.columnas[rc.nombre] ?? 0;
      if (col < 1) { datos[rc.nombre] = null; continue; }
      const raw = celda(fila, col);
      if (!esNumerica.get(rc.nombre)) {
        // Las fechas en ISO (también las que llegan como serial de Excel sin estilo): el
        // período de la fila (Nómina) y las validaciones contra la fecha de corte (Cartera, CxP)
        // las comparan como texto.
        datos[rc.nombre] = rc.tipo === "fecha" && (nomina?.normalizarFechas || conDetalleTercero) ? parsearFechaCelda(raw) ?? aTexto(raw) : aTexto(raw);
        continue;
      }
      // Importe en moneda extranjera escrito como texto («USD (54,323.40)», SAP): con la TRM de
      // cierre se convierte a pesos y la divisa queda como constancia; sin ella no se lee como
      // pesos, pero se avisa para que no desaparezca en silencio.
      const conDivisa = rc.tipo === "moneda" ? importeConDivisa(raw) : undefined;
      if (conDivisa !== undefined) {
        if (conDivisa) {
          datos[rc.nombre] = conDivisa.valor;
          if (rc.nombre === descriptor.valor || !divisaFila) divisaFila = conDivisa.divisa;
        } else {
          datos[rc.nombre] = null;
          avisoSinTrm(filaNum, rc.etiqueta, String(raw));
        }
        continue;
      }
      datos[rc.nombre] = rc.tipo === "moneda" ? conSigno(aNumero(raw)) : aNumero(raw);
    }
    // 1.1) El valor por FÓRMULA ocupa el lugar de la columna del valor: desde aquí la fila se lee
    //      igual que si el archivo la trajera (fila vacía, derivaciones, identidad, subtotales).
    let terminosFormula: Record<string, number> | undefined;
    if (formulaValor) {
      const evaluado = evaluarValorFormula(formulaValor, leerTermino(fila, filaNum), claveTermino);
      // Sin ningún término con dato, la fila no trae valor (no un cero inventado): así la
      // detección de fila vacía y de pie de reporte la sigue viendo como antes.
      datos[descriptor.valor] = evaluado.algunDato ? evaluado.valor : null;
      if (evaluado.algunDato) terminosFormula = evaluado.terminos;
    }
    // 1.15) La fila ubicada como total puede traer su importe junto al rótulo, en la celda ubicada
    //       y no en la del valor («Valor stock : 6,042,080,922.47»): ese es su valor.
    if (marcaManualExacta && !formulaValor && aTexto(celda(fila, spec.columnas[descriptor.valor] ?? 0)) == null) {
      const enTexto = totalEnTexto(celda(fila, spec.subtotalesColumna ?? 0));
      const tipoValor = descriptor.columnas.find((c) => c.nombre === descriptor.valor)?.tipo;
      if (enTexto) datos[descriptor.valor] = tipoValor === "moneda" ? conSigno(enTexto.importe) : enTexto.importe;
      // Inventarios: o bajo otra columna de la misma fila («Gran Total:» de QUIFARMA, bajo «Cantidad»).
      else if (esInventario) tomarImporteFueraDeLaColumna(fila, datos);
    }

    // 1.2) SIESA · marcas de relleno en los roles de identidad («*» en la columna del NIT de
    //      los documentos de Mineralin): no identifican a nadie, y dejarlas impediría que el
    //      documento heredara el tercero de su cabecera.
    if (formatoSiesa) {
      for (const rol of rolesIdentidad) if (esIdentificadorVacio(datos[rol])) datos[rol] = null;
    }

    // 1.3) SIESA · la celda del identificador deja UN solo rol —cuenta, tercero o documento—
    //      antes del arrastre y de la cabecera, que así trabajan igual que con columnas
    //      separadas. «Total» se deja tal cual: lo resuelve la detección de totales.
    let esSeccionCuenta = false;
    const identificador = formatoSiesa ? aTexto(celda(fila, colIdentidad)) : null;
    // La celda del total que ubicó el usuario tampoco se reinterpreta como cuenta o tercero.
    if (formatoSiesa && !marcaManualExacta && !(identificador != null && esTotal(identificador))) {
      const negritaIdentificador = hoja.negrita?.[r]?.[colIdentidad - 1] === true;
      let rolCelda = rolDeCeldaCompartida({
        valor: identificador,
        negrita: negritaIdentificador,
        marcaSeccion: celda(fila, colMarcaSeccion),
        hayDocumentos,
        sinMarcaSeccion: sinMarcaSeccion ? { prefijosCuenta, siguenDocumentos: siguenDocumentos[r] === true } : undefined,
      });
      // Con documentos, la negrita sin «#Ter.» marca al tercero aunque su identificador no sea
      // solo dígitos (pasaportes, códigos del exterior): perderlo haría que sus documentos
      // heredaran el tercero anterior.
      if (rolCelda === "otro" && hayDocumentos && negritaIdentificador) rolCelda = "tercero";

      if (rolCelda === "cuenta") {
        // Encabezado de sección: fija la cuenta de lo que sigue y no es de ningún tercero.
        esSeccionCuenta = true;
        ultimaCuentaSeccion = identificador;
        // Sin «#Ter.» la cuenta es un subnivel del tercero de encima: sus documentos siguen siendo
        // de ese tercero. Con «#Ter.» abre una sección nueva y reinicia al tercero.
        if (!sinMarcaSeccion) {
          ultimoNombreTercero = null;
          ultimoPorRol.delete(rolIdentificador);
          ultimoPorRol.delete(rolNombre);
        }
        datos[rolIdentificador] = null;
        if (colDocumento >= 1) datos.documento = null;
        datos[descriptor.clasificador] = identificador;
      } else {
        // Sin «#Ter.» un tercero nuevo abre su bloque: su cuenta viene debajo, no es la anterior.
        if (sinMarcaSeccion && rolCelda === "tercero") ultimaCuentaSeccion = null;
        // Con documentos, la columna solo identifica al tercero en su cabecera; en el resumen
        // (sin documentos) el tercero va en letra normal y cualquier texto puede serlo.
        if (rolCelda === "vacia" || (hayDocumentos && rolCelda !== "tercero")) datos[rolIdentificador] = null;
        if (columnaCompartida && rolCelda !== "documento") datos.documento = null;

        // Nombre del tercero cuando su rol no tiene columna: SIESA lo imprime junto al
        // identificador, en la columna que el encabezado rotula «Fecha» (en las filas de
        // documento ahí va la fecha). Lo toma la fila del tercero y lo heredan sus documentos.
        if (rolNombre && (spec.columnas[rolNombre] ?? 0) < 1) {
          if (rolCelda === "tercero") {
            const hallado = nombreJuntoAlIdentificador(fila);
            ultimoNombreTercero = hallado?.nombre ?? null;
            if (hallado) {
              datos[rolNombre] = hallado.nombre;
              // La columna prestada no trae su propio dato en la fila del tercero.
              for (const rc of descriptor.columnas) {
                if (rc.nombre !== rolNombre && (spec.columnas[rc.nombre] ?? 0) === hallado.columna) datos[rc.nombre] = null;
              }
            }
          } else if (hayDocumentos && aTexto(datos.documento) != null && ultimoNombreTercero != null) {
            datos[rolNombre] = ultimoNombreTercero;
          }
        }

        // La cuenta de la sección vigente clasifica a sus terceros y documentos: cada fila sabe
        // a qué cuenta pertenece y los bloques de control no cruzan de una cuenta a otra.
        const conIdentidad = aTexto(datos[rolIdentificador]) != null || aTexto(datos.documento) != null;
        if (conIdentidad && ultimaCuentaSeccion != null && aTexto(datos[descriptor.clasificador]) == null) {
          datos[descriptor.clasificador] = ultimaCuentaSeccion;
        }
      }
    }

    // 1.4) Fila rotulada de proveedor (SEVEN): solo ella identifica al proveedor. En las demás
    //      la columna del NIT trae otro dato (el consecutivo del documento, o el nombre en
    //      «TOTAL PROVEEDOR»), así que se vacía y el documento hereda el de su cabecera.
    let esFilaRotuladaTercero = false;
    if (filaTercero) {
      const rotuloFila = aTexto(celda(fila, filaTercero.columnaRotulo));
      if (rotuloFila != null && norm(rotuloFila) === norm(filaTercero.texto)) {
        esFilaRotuladaTercero = true;
        const nombreFila = filaTercero.columnaNombre ? aTexto(celda(fila, filaTercero.columnaNombre)) : null;
        datos[rolIdentificador] = aTexto(celda(fila, filaTercero.columnaClave));
        if (rolNombre) datos[rolNombre] = nombreFila;
        ultimoNombreTercero = nombreFila;
        for (const rol of descriptor.rolesDetalle ?? []) datos[rol] = null;
      } else if (rotuloFila != null && esTotal(rotuloFila) && !marcaManualExacta) {
        // Cierre del proveedor («TOTAL PROVEEDOR | nombre | saldo | edades…») o del reporte
        // («TOTALES | saldo | …»). SEVEN corre sus cifras a la izquierda: el importe es la
        // primera cifra a la derecha del rótulo, no la columna del saldo. Sin esto cada cierre
        // entraba como un documento en cero y su cifra (en la columna de la cuenta) armaba un
        // grupo propio (Cámara de Comercio de Medellín, 270 grupos «todo en cero»).
        let importe: number | null = null;
        for (let c = filaTercero.columnaRotulo + 1; c <= fila.length && importe == null; c++) {
          const v = celda(fila, c);
          // El nombre del proveedor va antes de la cifra: un texto con letras no es un importe.
          if (typeof v === "string" && /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(v)) continue;
          importe = aNumero(v);
        }
        const delProveedor = norm(rotuloFila) === norm(`TOTAL ${filaTercero.texto}`);
        const vacios: Record<string, ValorCelda> = Object.fromEntries(Object.keys(datos).map((k) => [k, null]));
        filasExcluidas++;
        if (delProveedor) {
          // El total del proveedor es el saldo que su fila «PROVEEDOR» no trae: se le declara a
          // ella, y el control de Cartera lo compara contra la Σ de sus documentos aunque estén
          // en varias cuentas. La fila del cierre queda como renglón del archivo.
          const cabecera = [...filas].reverse().find((f) => f.motivo === "subtotal_tercero:cabecera");
          if (cabecera && importe != null) cabecera.saldoDeclarado = redondear(importe);
          filas.push({ filaNum, clasificador: null, valor: 0, datos: { ...vacios, [rolIdentificador]: aTexto(cabecera?.datos[rolIdentificador] ?? null) ?? null, ...(rolNombre ? { [rolNombre]: ultimoNombreTercero } : {}) }, tipoFila: "agrupadora", motivo: "subtotal_tercero:cierre" });
        } else {
          // El total del reporte es el gran total si el usuario no ubicó otra celda; si la ubicó,
          // queda como cuadro de cierre: dos grandes totales no se comparan entre sí.
          const otraCeldaTotal = (spec.subtotalesColumna ?? 0) >= 1 && spec.subtotalesFila != null;
          const valorTotal = importe ?? 0;
          filas.push(
            otraCeldaTotal
              ? { filaNum, clasificador: null, valor: 0, datos: { ...vacios, [descriptor.valor]: valorTotal }, tipoFila: "agrupadora", motivo: "cola_control:rotulo", ...(valorTotal !== 0 ? { valorApartado: valorTotal } : {}) }
              : { filaNum, clasificador: null, valor: valorTotal, datos: { ...vacios, [descriptor.valor]: valorTotal }, tipoFila: "total", motivo: "gran_total:rotulo" },
          );
        }
        crudo.push({ negrita: hoja.negrita?.[r]?.some(Boolean) === true, rotuloClasificador: rotuloFila, marcaManual: false, marcaManualExacta: false });
        continue;
      } else {
        datos[rolIdentificador] = null;
        if (rolNombre && (spec.columnas[rolNombre] ?? 0) < 1 && aTexto(datos.documento) != null) datos[rolNombre] = ultimoNombreTercero;
      }
    }

    // 1.45) NÓMINA · fila de EMPLEADO (reporte por empleado): fija la cédula y el nombre de los
    //       conceptos que la siguen y queda fuera del total; su cifra se conserva como control.
    const filaDeEmpleado = filasDeEmpleado.get(r - inicio);
    if (filaDeEmpleado) {
      empleadoVigente = { cedula: filaDeEmpleado.cedula, nombre: filaDeEmpleado.nombre };
      datos.cedula = filaDeEmpleado.cedula;
      datos.empleado = filaDeEmpleado.nombre;
      datos.codigo = null;
      datos.concepto = null;
      if (!filaDeEmpleado.cuadra) {
        const pesos = (v: number) => v.toLocaleString("es-CO", { maximumFractionDigits: 2 });
        excepciones.push({
          filaNum,
          mensaje: `El total del empleado ${filaDeEmpleado.nombre} (${filaDeEmpleado.cedula}) es ${pesos(filaDeEmpleado.total)} y sus conceptos suman ${pesos(filaDeEmpleado.sumaConceptos)}.`,
        });
      }
      filasExcluidas++;
      filas.push({ filaNum, clasificador: null, valor: 0, datos, tipoFila: "agrupadora", motivo: "empleado:cabecera" });
      crudo.push({ negrita: hoja.negrita?.[r]?.some(Boolean) === true, rotuloClasificador: null, marcaManual: false, marcaManualExacta: false });
      continue;
    }
    if (empleadoVigente) {
      const esRotuloDeTotal = [datos.codigo, datos.concepto].some((v) => { const t = aTexto(v); return t != null && esTotal(t); });
      if (!esRotuloDeTotal) {
        if (aTexto(datos.cedula) == null) datos.cedula = empleadoVigente.cedula;
        if (aTexto(datos.empleado) == null) datos.empleado = empleadoVigente.nombre;
      }
    }

    // 1.5) Modo "seccion": los ENCABEZADOS de grupo fijan el clasificador de los ítems que
    //      siguen y NO se cargan como ítems. Un renglón «Total …» NO fija sección: sigue
    //      adelante como candidato a subtotal (se marca `total` abajo y sirve de control).
    const rotuloClasificadorCrudo = clasCol >= 1 ? aTexto(celda(fila, clasCol)) : null;
    if (modo === "seccion" && !marcaManualExacta && esRenglonSeccion(datos, hoja.negrita?.[r])) {
      const etiqueta = aTexto(datos[descriptor.clasificador]);
      if (!(etiqueta && esTotal(etiqueta))) {
        const tercero = etiqueta ? cabeceraTerceroEnSeccion(etiqueta, r) : null;
        if (tercero) {
          terceroDeSeccion = tercero;
        } else if (etiqueta) {
          seccionActual = etiqueta;
          seccionAlterno = descriptor.clasificadorAlterno ? aTexto(datos[descriptor.clasificadorAlterno]) : null;
          terceroDeSeccion = null;
        }
        filasExcluidas++;
        continue;
      }
    }

    // 1.55) INVENTARIOS · fila sin producto (sin referencia ni descripción) que dice «Subtotal:» o
    //       «Gran Total:». Su importe puede venir bajo otra columna (QUIFARMA lo deja bajo
    //       «Cantidad»): ese es su valor. Si el rótulo va en una columna sin rol (QUIFARMA lo
    //       imprime en la J) es un total SUELTO: espera a la detección de subtotales y, si no
    //       resulta, queda fuera del total; no hereda el tipo, el bloque de arriba le da su grupo.
    const sinProductoInventario = esInventario && detalleInventario.every((rol) => aTexto(datos[rol]) == null);
    const rotuloEnLaFila = sinProductoInventario && !marcaManualExacta
      ? (fila.map((c) => aTexto(c)).find((t): t is string => t != null && esTotal(t)) ?? null)
      : null;
    const rotuloTotalInventario = rotuloClasificadorCrudo == null ? rotuloEnLaFila : null;
    if (rotuloEnLaFila != null && !formulaValor) tomarImporteFueraDeLaColumna(fila, datos);

    // 1.6) Columnas de FAMILIA: `{ rótulo del ERP → importe }` por familia, más la Σ de los
    //      baldes que suman. Un balde de clase `excluir` («Deuda dudosa» de SAP) se guarda
    //      —el auditor tiene que verlo— pero no entra en la suma: ya está contado en los otros.
    let familias: Record<string, Record<string, number>> | undefined;
    let sumaFamilia: number | undefined;
    // ¿Algún balde trae una cifra? Un cero escrito cuenta; una celda vacía no.
    let algunBalde = false;
    if (hayFamilias) {
      familias = {};
      let suma = 0;
      for (const f of familiasSpec) {
        const baldes: Record<string, number> = {};
        for (const c of f.columnas) {
          const raw = celda(fila, c.columna);
          // Un rango con su divisa escrita se lee como el saldo: con su signo y en pesos. Sin
          // esto, «USD (27,322.40)» perdía el paréntesis y quedaba en dólares con el signo al revés.
          const conDivisa = importeConDivisa(raw);
          if (conDivisa === null) avisoSinTrm(filaNum, c.etiqueta, String(raw));
          const leido = conDivisa !== undefined ? (conDivisa?.valor ?? null) : conSigno(aNumero(raw));
          // Saldo a favor que el archivo resta: se guarda y se suma en negativo, como cuenta.
          const v = leido != null && c.resta ? -leido : leido;
          if (conDivisa && !divisaFila) divisaFila = conDivisa.divisa;
          baldes[c.etiqueta] = v == null ? 0 : v;
          if (v != null) algunBalde = true;
          if (v != null && c.clase !== "excluir") suma += v;
        }
        familias[f.nombre] = baldes;
      }
      sumaFamilia = redondear(suma);
    }

    // 2) Fila vacía (nada útil en ninguna columna) → se salta. Los baldes cuentan: en
    //    SIESA Zarzal el importe del documento vive SOLO en su balde y la columna «Total»
    //    viene en cero, así que sin esto se perderían miles de documentos.
    const vaciaEnRoles = descriptor.columnas.every((rc) => {
      const v = datos[rc.nombre];
      return v == null || v === "" || v === 0;
    });
    const vaciaEnFamilias = !familias
      || Object.values(familias).every((baldes) => Object.values(baldes).every((v) => v === 0));
    if (vaciaEnRoles && vaciaEnFamilias) continue;

    // 3) Derivaciones: producto (a×b) o cociente (a÷b). Solo rellenan la columna
    //    destino cuando falta; el producto además avisa si el archivo la trae y no cuadra.
    for (const [destino, regla] of Object.entries(descriptor.derivar ?? {})) {
      // Con fórmula, el valor lo decide el usuario: una derivación no lo rellena ni lo discute.
      if (formulaValor && destino === descriptor.valor) continue;
      const actual = aNumero(datos[destino]);
      // En inventarios un cero explícito también es una cifra del origen: puede
      // representar una existencia sin costo. Sólo la ausencia permite derivar.
      const yaEsta = actual != null && (descriptor.codigo === "INV" || actual !== 0);
      if ("producto" in regla) {
        const a = aNumero(datos[regla.producto[0]]);
        const b = aNumero(datos[regla.producto[1]]);
        if (a == null || b == null) continue;
        const producto = redondear(a * b);
        if (!yaEsta) datos[destino] = producto;
        else if (Math.abs(actual - producto) > 1) {
          excepciones.push({ filaNum, mensaje: `${destino} (${actual}) ≠ ${regla.producto[0]}×${regla.producto[1]} (${producto})` });
        }
      } else {
        // cociente: valorUnitario = valorTotal ÷ cantidad (respeta el existente, evita ÷0).
        if (yaEsta) continue;
        const num = aNumero(datos[regla.cociente[0]]);
        const den = aNumero(datos[regla.cociente[1]]);
        if (num == null || den == null || den === 0) continue;
        datos[destino] = redondear(num / den);
      }
    }

    // 4) Promover clasificador + valor (los campos que consolida el descriptor), según el modo.
    // Si la columna llave viene vacía y el descriptor declara una alterna, se clasifica por
    // ella (Nómina: sin código de concepto, clasifica por el texto del concepto).
    let clasificador = aTexto(datos[descriptor.clasificador]);
    if (clasificador == null && descriptor.clasificadorAlterno) {
      clasificador = aTexto(datos[descriptor.clasificadorAlterno]);
    }
    if (modo === "global") {
      // Inventario GLOBAL: todo el archivo cae en un único clasificador.
      clasificador = CLASIFICADOR_GLOBAL;
      datos[descriptor.clasificador] = CLASIFICADOR_GLOBAL;
    } else if (modo === "seccion") {
      // El tipo del ítem es la sección vigente (la columna del clasificador trae otro dato,
      // p. ej. el código, que se conserva en su rol propio —referencia—).
      clasificador = seccionActual;
      datos[descriptor.clasificador] = seccionActual;
      // El nombre va con el código: si el título lo trae, manda sobre lo que la fila tenga en esa
      // columna. Un título sin nombre (la columna vacía es la señal) deja el de cada fila.
      if (descriptor.clasificadorAlterno && seccionAlterno != null) datos[descriptor.clasificadorAlterno] = seccionAlterno;
    } else if (modo === "arrastrar") {
      if (clasificador != null) ultimoClasificador = clasificador;
      else if (rotuloTotalInventario == null) { clasificador = ultimoClasificador; datos[descriptor.clasificador] = clasificador; }
    }

    // 4.5) Forward-fill de los roles arrastrables: la fila que los trae los fija; las de
    //      abajo que vengan en blanco los heredan. Nunca se siembra desde una fila
    //      rotulada «Total …»: sería sembrar con el subtotal, no con el dato.
    // Los valores PROPIOS de la fila, antes de heredar nada: son los que distinguen una
    // cabecera de tercero (identificador sí, documento no) de uno de sus documentos.
    const claveEnLaFila = rolClave ? aTexto(datos[rolClave]) : null;
    // SIESA con el NIT repetido en cada fila imprime en la cabecera del tercero su NOMBRE también
    // bajo «Documento»: un «documento» igual al nombre de la misma fila no es un documento.
    const documentoCrudo = aTexto(datos.documento);
    const nombreEnLaFila = rolNombre && (spec.columnas[rolNombre] ?? 0) >= 1 ? aTexto(datos[rolNombre]) : null;
    const documentoEnLaFila = documentoCrudo != null && nombreEnLaFila != null && norm(documentoCrudo) === norm(nombreEnLaFila)
      ? null
      : documentoCrudo;
    // Identidad PROPIA: la que la fila trae antes de heredar nada. Un pie de página del ERP
    // que quede debajo del último tercero heredaría su NIT y pasaría por cartera; lo que lo
    // delata es que no trae identidad suya.
    const tieneIdentidadPropia = rolesIdentidad.some((rol) => aTexto(datos[rol]) != null);
    // Fila sin identidad propia que dice «Total» en una columna sin rol (Zarzal lo imprime en
    // la tercera, lejos del identificador): es el total del archivo, no un pie sin dueño. Solo
    // se busca en filas sin identidad (en las demás, «TOTAL ENERGIES» es un cliente) y solo en
    // SIESA: en SIIGO y World Office esas filas son subtotales por tercero y, como candidatas,
    // llenaban el panel «Validación del archivo» de descuadres falsos.
    // Fuera de SIESA se busca solo en las columnas MAPEADAS (OASISCOM escribe «Total Tercero:» y
    // «Total Cuenta:» bajo el tipo de documento) y la fila solo queda como total si cuadra con su
    // bloque (`totalSoloSiCuadra`): sin eso, el control por cliente no tenía con qué comparar.
    const sinIdentidadNiRotulo = exigeIdentidad && !tieneIdentidadPropia && rotuloClasificadorCrudo == null && claveEnLaFila == null;
    const columnaTotalSinDueno = sinIdentidadNiRotulo && !formatoSiesa && !marcaManualExacta
      ? columnasConRol.find((c) => { const t = aTexto(celda(fila, c)); return t != null && esTotal(t); }) ?? null
      : null;
    const rotuloTotalSuelto = sinIdentidadNiRotulo && formatoSiesa
      ? (fila.map((c) => aTexto(c)).find((t): t is string => t != null && esTotal(t)) ?? null)
      : columnaTotalSinDueno != null ? aTexto(celda(fila, columnaTotalSinDueno)) : null;
    const rotuloDeFila = rotuloClasificadorCrudo ?? claveEnLaFila ?? rotuloTotalSuelto;
    // La fila que el usuario ubicó como total lo es aunque no lo diga: ni cabecera de tercero ni
    // fila sin dueño, y no siembra el arrastre.
    const esFilaDeTotal = marcaManualExacta || (rotuloDeFila != null && esTotal(rotuloDeFila));
    const esCabeceraTercero = modoCabecera && !esFilaDeTotal && !esPieErp && claveEnLaFila != null && documentoEnLaFila == null;
    if (nombreCompartido && modoCabecera && !esCabeceraTercero) datos[rolNombre] = null;
    // NÓMINA · el subtotal por empleado de SIESA («Total 1000533578» bajo la cédula, sin concepto)
    // no es un concepto: heredar el de la fila de arriba lo volvía movimiento y el cargue sumaba
    // cada empleado dos veces (LAMINAIRE, 221 empleados: 15.345 millones por 7.672). Sin concepto
    // propio queda fuera como siempre; la cédula y el empleado sí se heredan.
    const subtotalNomina = nomina != null && !marcaManualExacta
      && fila.some((c) => { const t = aTexto(c); return t != null && esTotal(t); });
    for (const rol of rolesArrastrados) {
      const propio = aTexto(datos[rol]);
      if (propio != null) {
        if (!esFilaDeTotal && !esPieErp && !subtotalNomina) ultimoPorRol.set(rol, propio);
      } else if (subtotalNomina && (rol === "codigo" || rol === "concepto")) {
        continue;
      } else {
        const heredado = ultimoPorRol.get(rol);
        if (heredado != null) datos[rol] = heredado;
      }
    }
    // El documento toma el nombre que la cabecera de su tercero escribe junto al NIT (OASISCOM).
    if (
      terceroDeSeccion?.nombre && rolNombre && rolClave && !esFilaDeTotal
      && aTexto(datos[rolNombre]) == null && nitCoincide(aTexto(datos[rolClave]), terceroDeSeccion.nit)
    ) datos[rolNombre] = terceroDeSeccion.nombre;

    // 4.6) Valor de la fila. Con familias declaradas, la Σ de los baldes MANDA sobre la
    //      columna de total (regla acordada con la firma: si difieren, la verdad es la
    //      suma de las edades). La columna se conserva para poder alertar la diferencia.
    const valorColumna = aNumero(datos[descriptor.valor]);
    let valor = redondear(valorColumna ?? 0);
    let valorReportado: number | null | undefined;
    let origenValor: FilaModulo["origenValor"];
    if (hayFamilias && descriptor.valorDerivado) {
      const desdeFamilia = redondear(sumaFamilia ?? 0);
      const hayColumna = valorColumna != null && redondear(valorColumna) !== 0;
      const hayFamilia = desdeFamilia !== 0;
      if (descriptor.valorDerivado.prevalece === "familia" && hayFamilia) {
        valor = desdeFamilia;
        origenValor = hayColumna ? "columna_y_familia" : "familia";
      } else if (!hayColumna && hayFamilia) {
        valor = desdeFamilia;
        origenValor = "familia";
      } else {
        origenValor = "columna";
      }
      valorReportado = valorColumna;
    }
    // El valor salió de la FÓRMULA (la columna del valor no se lee): el detalle lo muestra como
    // calculado por el motor y el título de la celda explica de qué columnas sale.
    if (terminosFormula && origenValor == null) origenValor = "formula";

    // 4.7) Hoja en DIVISA: todo se leyó en la divisa y se convierte a pesos con la TRM de cierre
    //      —baldes, su suma, el valor y el total reportado—, dejando la divisa como constancia.
    let saldoDivisa: number | undefined = divisaFila?.valor;
    let monedaFila: string | undefined = divisaFila?.moneda;
    if (monedaArchivo && trmCierre) {
      saldoDivisa = valor;
      monedaFila = monedaArchivo;
      if (familias) {
        let suma = 0;
        for (const f of familiasSpec) {
          const baldes = familias[f.nombre];
          for (const c of f.columnas) {
            baldes[c.etiqueta] = aPesos(baldes[c.etiqueta] ?? 0, trmCierre);
            if (c.clase !== "excluir") suma += baldes[c.etiqueta];
          }
        }
        sumaFamilia = redondear(suma);
      }
      valor = origenValor === "familia" || origenValor === "columna_y_familia" ? (sumaFamilia ?? 0) : aPesos(valor, trmCierre);
      if (valorReportado != null) valorReportado = aPesos(valorReportado, trmCierre);
    }

    // 4.8) NÓMINA: valor con signo por naturaleza, cédula normalizada, período de la fila y
    //      exclusiones propias (neto de Novasoft, pie repetido, sin concepto, fuera del rango
    //      del cargue). Las excluidas quedan como agrupadora, visibles y rescatables.
    let exclusionNomina: string | null = null;
    if (nomina) {
      // NOMINAI imprime «001 - BASICO» y «8032318 - GALLEGO GUZMAN»: código y nombre juntos.
      const conceptoCrudo = aTexto(datos.concepto);
      if (conceptoCrudo && aTexto(datos.codigo) == null && !rolesMapeados.has("codigo")) {
        const m = /^([A-Za-z]?\d{1,6})\s*-\s*(.+)$/.exec(conceptoCrudo);
        if (m) { datos.codigo = m[1]; datos.concepto = m[2].trim(); clasificador = m[1]; }
      }
      // …y lo mismo cuando el CÓDIGO está mapeado a esa celda (NOMINAI v2 de KP: código y concepto en
      // la columna C, 6/Oct/2026). Sin partirla la llave era «541 - DEDUC. FESERT»: no casaba con el
      // catálogo de conceptos (llavea por «541») ni con los códigos de deducción del formato.
      const codigoCelda = aTexto(datos.codigo);
      const partido = codigoCelda ? /^([A-Za-z]?\d{1,6})\s*-\s*(.+)$/.exec(codigoCelda) : null;
      if (partido) {
        datos.codigo = partido[1];
        // El nombre de su propia columna manda; si es la misma celda, el que traía pegado.
        if (conceptoCrudo == null || norm(conceptoCrudo) === norm(codigoCelda!)) datos.concepto = partido[2].trim();
        if (clasificador === codigoCelda) clasificador = partido[1];
      }
      // El código de concepto se guarda CANÓNICO (« 01 », «001» y «1» son el mismo concepto):
      // así llavea igual en la memoria de homologación, en el catálogo del ERP y en el cruce.
      const codigoCrudo = aTexto(datos.codigo);
      if (codigoCrudo != null) {
        const canonico = codigoConceptoCanonico(codigoCrudo);
        if (canonico) { datos.codigo = canonico; if (clasificador === codigoCrudo) clasificador = canonico; }
      }
      const cedula = normalizarCedula(datos.cedula ?? datos.empleado);
      if (cedula) datos.cedula = cedula;
      const empleadoCrudo = aTexto(datos.empleado);
      if (empleadoCrudo) datos.empleado = nombreSinCedula(empleadoCrudo.replace(/^\s*\d{2,12}\s*-?\s*/, "")) ?? empleadoCrudo;
      if (nomina.valorPorNaturaleza) {
        const ev = evaluarFilaNomina(datos, rolesMapeados, rolesTextoMapeados, signoDeduccion, spec.codigosDeduccion);
        // La celda del total que ubicó el usuario conserva su cifra aunque parezca un neto o un
        // pie: es la que se compara con la suma de los movimientos.
        valor = marcaManualExacta ? valorFilaNomina(datos, rolesMapeados, signoDeduccion, spec.codigosDeduccion).valor : ev.valor;
        if (ev.naturaleza) datos.naturaleza = ev.naturaleza;
        if (ev.excluir) exclusionNomina = ev.excluir;
      }
      // «Códigos que no se cargan» del formato (ZARZAL: 500-1000): la fila se lee pero no suma.
      if (!exclusionNomina && codigoEnRangos(datos.codigo ?? clasificador, spec.codigosExcluidos)) exclusionNomina = "codigo_excluido";
      if (nomina.periodoPorFila) {
        const rango = rangoDeFila(
          { fecha: datos.fecha, fechaCorte: datos.fechaCorte, periodo: datos.periodo, mes: datos.mes, anio: datos.anio, periodoDesde: datos.periodoDesde, periodoHasta: datos.periodoHasta },
          anioCargue,
        );
        if (rango) {
          datos.periodoDesde = rango.desde;
          datos.periodoHasta = rango.hasta;
          if (corteCargue && !filaHastaElCorte(rango, corteCargue)) exclusionNomina ??= "fuera_de_periodo";
        } else {
          datos.periodoDesde = corteCargue;
          datos.periodoHasta = corteCargue;
        }
      }
    }
    // Un rótulo «Total …» en cualquier columna de texto de nómina es un SUBTOTAL del archivo:
    // «TOTALES» por empleado (Novasoft), «Total <concepto>» y «Total <empleado>» (Santiago
    // Corazón, en la columna del nombre), «Total general» (Ofimática, en la del grupo). No
    // imputa y se conserva con su cifra como control; sin esto el total por empleado, que
    // ninguna aritmética por concepto reconoce, entraba como movimiento y duplicaba el archivo.
    const rotuloTotalNomina = nomina
      ? rolesTextoMapeados.map((rol) => aTexto(datos[rol])).find((t): t is string => t != null && esTotal(t)) ?? null
      : null;
    // La fila que el usuario ubicó como total sigue hasta la detección, que la marca gran total;
    // por estos atajos quedaría como subtotal o excluida y su coordenada no se aceptaría.
    if (rotuloTotalNomina != null && !marcaManualExacta) {
      filasExcluidas++;
      filas.push({ filaNum, clasificador, valor, datos, tipoFila: "total", motivo: "subtotal:rotulo" });
      crudo.push({ negrita: hoja.negrita?.[r]?.some(Boolean) === true, rotuloClasificador: rotuloClasificadorCrudo ?? rotuloTotalNomina, marcaManual: false, marcaManualExacta: false });
      continue;
    }
    // Las filas que se apartan abajo valen 0, pero el importe ya calculado (signo, TRM, edades) se
    // conserva: si quien revisa la incluye a mano, entra con esta cifra y no en cero.
    const apartado = valor !== 0 ? { valorApartado: valor } : {};
    if (exclusionNomina && !marcaManualExacta) {
      filasExcluidas++;
      filas.push({ filaNum, clasificador, valor: 0, datos, tipoFila: "agrupadora", motivo: exclusionNomina, ...apartado });
      crudo.push({ negrita: hoja.negrita?.[r]?.some(Boolean) === true, rotuloClasificador: rotuloClasificadorCrudo, marcaManual: false, marcaManualExacta: false });
      continue;
    }

    // 5) Negrita = subtotal del ERP → no cuenta en el valor. Según el descriptor, se
    //    marca `agrupadora` (rígido) o entra como movimiento OMITIDO (rescatable en el
    //    borrador). En ambos casos queda fuera del total.
    // La coordenada validada es autoridad incluso si el ERP pinta el total en negrita.
    // 5.a) CABECERA DE TERCERO (reporte jerárquico): trae el identificador y el saldo del
    //      bloque, y sus documentos van debajo. NO imputa —sumaría dos veces lo mismo— pero
    //      su saldo se conserva como DECLARADO para contrastarlo contra la Σ de sus
    //      documentos: en SAP y SIESA ese control cuadra al centavo y certifica la lectura.
    if (esCabeceraTercero) {
      filasExcluidas++;
      filas.push({
        filaNum,
        clasificador,
        valor: 0,
        datos,
        tipoFila: "agrupadora",
        motivo: "subtotal_tercero:cabecera",
        // La fila rotulada de SEVEN solo nombra al proveedor: no declara su saldo.
        // Solo si la cabecera trae un importe: la de INDAER no trae ninguno, y un «saldo 0» inventado
        // descuadraba a todos los clientes y tapaba los «Total Cliente» que sí lo declaran.
        ...(esFilaRotuladaTercero || (valorColumna == null && !algunBalde) ? {} : { saldoDeclarado: valor }),
        ...apartado,
        ...(familias ? { familias, sumaFamilia } : {}),
      });
      crudo.push({
        negrita: hoja.negrita?.[r]?.some(Boolean) === true,
        rotuloClasificador: rotuloClasificadorCrudo,
        marcaManual: false,
        marcaManualExacta: false,
      });
      continue;
    }

    // 5.b) Fila SIN IDENTIDAD: trae importe pero no dice de quién ni de qué documento es.
    //      Son los pies del ERP y las filas de porcentaje. Quedan como agrupadora (fuera
    //      del total) pero visibles en el borrador, para que se puedan rescatar si la
    //      detección se equivoca.
    // Una SECCIÓN de cuenta de SIESA entra por la misma puerta: tampoco es de ningún tercero.
    if (!marcaManualExacta && (esSeccionCuenta || esPieErp || (exigeIdentidad && !esFilaDeTotal && !tieneIdentidadPropia))) {
      filasExcluidas++;
      filas.push({
        filaNum,
        clasificador,
        valor: 0,
        datos,
        tipoFila: "agrupadora",
        motivo: esSeccionCuenta ? "seccion_cuenta" : esPieErp ? "pie_pagina" : "sin_identificador",
        ...apartado,
        ...(familias ? { familias, sumaFamilia } : {}),
      });
      crudo.push({
        negrita: hoja.negrita?.[r]?.some(Boolean) === true,
        rotuloClasificador: rotuloClasificadorCrudo,
        marcaManual: false,
        marcaManualExacta: false,
      });
      continue;
    }

    // 5.c) INVENTARIOS · fila de solo texto: sin producto y sin ninguna cifra (cantidad, unitario,
    //      valor). Es un título o el pie del informe («Reporte Inventario Valotizado por Cuenta LM,
    //      INVVALGL.RPT» bajo la columna del tipo), no un producto sin valor: queda fuera del total,
    //      visible en el borrador.
    if (sinProductoInventario && !marcaManualExacta && rotuloEnLaFila == null && numericosInventario.every((rol) => aNumero(datos[rol]) == null)) {
      filasExcluidas++;
      filas.push({ filaNum, clasificador, valor: 0, datos, tipoFila: "agrupadora", motivo: "sin_producto" });
      crudo.push({ negrita: hoja.negrita?.[r]?.some(Boolean) === true, rotuloClasificador: rotuloClasificadorCrudo, marcaManual: false, marcaManualExacta: false });
      continue;
    }

    const enNegritaClave = !marcaManualExacta && esAgrupadoraPorNegrita(hoja.negrita?.[r], spec, descriptor, fila);
    const enNegritaFormula = !marcaManualExacta && !enNegritaClave && negritaDeFormula.has(r);
    const enNegrita = enNegritaClave || enNegritaFormula;
    const omitidaPorNegrita = enNegrita && descriptor.negritaComoOmitida === true;
    // Con `usarNegritaComoEstructura` la negrita NO decide aquí. La fila entra como
    // CANDIDATA —movimiento con la señal de negrita— para que la detección de subtotales
    // pueda reconocer el gran total que el ERP imprime en negrita al pie. Si no resulta
    // subtotal, recupera su clasificación de siempre justo después de detectar.
    // Con el valor por fórmula se difiere en todos los módulos: excluirla de una vez dejaba sin
    // control el «TOTAL GENERAL» en negrita que la lectura sí reconoce por su rótulo.
    const diferir = (enNegrita && !omitidaPorNegrita && (descriptor.usarNegritaComoEstructura === true || enNegritaFormula))
      // El «Total» suelto también espera a la detección; si no resulta subtotal, vuelve a ser
      // lo que era —una fila sin dueño— y nunca imputa.
      || rotuloTotalSuelto != null || rotuloTotalInventario != null;
    const tipoFila: TipoFilaModulo = enNegrita && !omitidaPorNegrita && !diferir ? "agrupadora" : "movimiento";
    // La diferida cuenta como leída por ahora: la detección de subtotales y la degradación
    // posterior hacen el traspaso a excluidas con la misma contabilidad que ya usan.
    if (enNegrita && !diferir) filasExcluidas++;
    else filasLeidas++;
    if (diferir) negritaDiferida.add(filas.length);
    if (enNegritaFormula) motivoAlDegradar.set(filas.length, "negrita");
    if (rotuloTotalSuelto != null) motivoAlDegradar.set(filas.length, "sin_identificador");
    if (columnaTotalSinDueno != null) totalSoloSiCuadra.set(filas.length, columnaTotalSinDueno);
    if (rotuloTotalInventario != null) motivoAlDegradar.set(filas.length, "sin_producto");
    // Saldo del proveedor impreso en la 1.ª fila de su bloque (SIIGO): control, nunca imputa.
    const saldoBloqueLeido = aNumero(datos.saldoTercero);
    const saldoDelBloque = saldoBloqueLeido != null && monedaArchivo && trmCierre ? aPesos(saldoBloqueLeido, trmCierre) : saldoBloqueLeido;

    // La cuenta del CLIENTE que viene pegada al clasificador (Activos fijos: «AF152805»). Se
    // guarda en la fila porque el cargue promovido no conserva el spec, y el prefijo con que se
    // leyó es del formato de ESTE archivo. Homologarla es cosa del Consolidado, no de la lectura.
    if (descriptor.cuentaDesdeClasificador) {
      const cuentaCliente = cuentaDelClasificador(clasificador, spec.prefijoClasificador);
      if (cuentaCliente) datos._cuentaCliente = cuentaCliente;
    }

    // QUÉ TRAE EL ARCHIVO (Activos fijos). Con «solo depreciación» el valor de la fila NO es costo:
    // se copia a la columna de depreciación y la fila se marca para que la cédula no la sume al
    // activo. El valor se conserva para que el control del total del archivo siga cuadrando.
    // Con «solo costo» se descarta cualquier depreciación leída, para no inventar la mitad que falta.
    const rolDepreciacion = descriptor.cedula?.valorRelacionado?.rol;
    if (descriptor.confirmarContenidoActivosEnCarga && rolDepreciacion) {
      if (spec.contenidoActivos === "depreciacion") {
        datos[rolDepreciacion] = valor;
        datos[MARCA_SOLO_DEPRECIACION] = 1;
      } else if (spec.contenidoActivos === "costo") {
        datos[rolDepreciacion] = null;
      }
    }

    filas.push({
      filaNum,
      clasificador,
      valor,
      datos,
      tipoFila,
      ...(omitidaPorNegrita ? { omitida: true } : {}),
      ...(familias ? { familias, sumaFamilia } : {}),
      ...(valorReportado !== undefined ? { valorReportado } : {}),
      ...(origenValor ? { origenValor } : {}),
      ...(terminosFormula ? { terminosFormula } : {}),
      ...(saldoDivisa != null && monedaFila && trmCierre ? { saldoDivisa, moneda: monedaFila, trm: trmCierre } : {}),
      ...(saldoDelBloque != null && saldoDelBloque !== 0 ? { saldoDeclarado: redondear(saldoDelBloque) } : {}),
    });
    crudo.push({
      negrita: enNegrita,
      rotuloClasificador: rotuloClasificadorCrudo ?? rotuloTotalSuelto ?? rotuloTotalInventario,
      marcaManual: marcaManualExacta || (
        spec.subtotalesFila == null
        && colMarcaSubtotal >= 1
        && coincideMarcaSubtotal(celda(fila, colMarcaSubtotal), spec.subtotalesTexto)
      ) || (marcaPatron != null && coincideMarcaSubtotal(celda(fila, marcaPatron.columna), marcaPatron.texto)),
      marcaManualExacta,
      importeTotal: (marcaManualExacta ? importeUbicado(fila) : null) ?? importeDeTotal(fila),
    });
  }

  // 6) SUBTOTALES por grupo y gran total (`spec.subtotales`: auto | rotulo | nunca | manual). Las filas
  //    detectadas pasan a `total`: no imputan, no se pueden «omitir» (ya están fuera) y el
  //    borrador las usa como CONTROL contra la Σ de los movimientos de su bloque. Una fila
  //    en negrita que además es subtotal queda `total` (no `omitida`) para entrar al control.
  // El rótulo de un «Total» sin dueño es su rótulo, no detalle: la detección lo ve en
  // `rotuloClasificador` y la columna donde vino (el tipo de documento en OASISCOM) le llega vacía.
  const rolesDeColumna = (columna: number) => Object.entries(spec.columnas).filter(([, c]) => c === columna).map(([rol]) => [rol, null]);
  const candidatas = filas.map((f, i) => {
    const columnaRotulo = totalSoloSiCuadra.get(i);
    return {
      ...f,
      ...(columnaRotulo != null ? { datos: { ...f.datos, ...Object.fromEntries(rolesDeColumna(columnaRotulo)) } } : {}),
      negrita: crudo[i]?.negrita,
      rotuloClasificador: crudo[i]?.rotuloClasificador ?? null,
      marcaManual: crudo[i]?.marcaManual === true,
      marcaManualExacta: crudo[i]?.marcaManualExacta === true,
    };
  });
  // Un «Total» sin identidad de fuera de SIESA queda como total solo si cuadra al peso: si no, no
  // se sabe de quién es y vuelve a ser la fila sin dueño de siempre (`filtrarTotalesSinDueno`).
  const detecciones = filtrarTotalesSinDueno(
    candidatas,
    detectarSubtotales(candidatas, descriptor, { modo: spec.subtotales ?? "auto", columnasDetalle: columnasDetalle(descriptor, spec) }),
    new Set(totalSoloSiCuadra.keys()),
  );
  for (const d of detecciones) {
    const f = filas[d.indice];
    if (f.tipoFila !== "movimiento") continue;
    if (f.omitida === true) filasExcluidas--; else filasLeidas--;
    filasExcluidas++;
    const grupo = d.clase === "gran_total" ? d.grupo : (d.grupo ?? f.clasificador);
    // Un total del archivo no declara el saldo de ningún proveedor: si trajera el del bloque
    // (el «Total <proveedor>» de SIIGO), se contaría dos veces en el control.
    const { omitida: _omitida, saldoDeclarado: _saldoDeclarado, ...resto } = f;
    void _omitida;
    void _saldoDeclarado;
    // El resto del bloque de control al pie (cifras de referencia del cliente y sus
    // diferencias) sale del consolidado como AGRUPADORA: no imputa y tampoco entra al
    // control, porque no es un subtotal del detalle y compararlo daría descuadres falsos.
    // Conserva su rótulo original para que el borrador siga mostrando de qué cifra se trata.
    if (d.clase === "cola_control") {
      filas[d.indice] = { ...resto, tipoFila: "agrupadora", motivo: motivoDe(d) };
      continue;
    }
    // Con la columna del importe de los totales, la fila declara lo que imprime el archivo en ella;
    // sus edades se conservan y «Edades vs total» las compara contra ese importe.
    const importe = crudo[d.indice]?.importeTotal;
    const impreso = importe != null
      ? { valor: redondear(importe), valorReportado: redondear(importe), origenValor: "columna" as const, totalImpreso: true }
      : {};
    filas[d.indice] = {
      ...resto,
      ...impreso,
      clasificador: grupo,
      datos: modo === "global" ? f.datos : { ...f.datos, [descriptor.clasificador]: grupo },
      tipoFila: "total",
      motivo: motivoDe(d),
    };
  }

  // TOTAL POR CLIENTE («Total <cliente>» debajo de sus documentos): el subtotal de un bloque que
  // es de UN solo tercero declara su saldo, igual que una cabecera, y entra al control «Σ de los
  // documentos contra el total del cliente». Sigue siendo total: no imputa.
  if (conDetalleTercero && nivelCarteraDeSpec(spec) === "documento") {
    for (const [indice, identidad] of totalesPorTercero(filas, detecciones)) {
      const f = filas[indice];
      if (f.tipoFila !== "total") continue;
      // La identidad sale de `datos` de otra fila del mismo archivo: ya tiene el tipo de una celda.
      const completar = Object.fromEntries(
        Object.entries(identidad).filter(([, v]) => v != null && String(v).trim() !== ""),
      ) as typeof f.datos;
      filas[indice] = { ...f, datos: { ...f.datos, ...completar }, saldoDeclarado: redondear(f.valor) };
    }
  }

  // NEGRITA DIFERIDA: la fila en negrita que la detección NO reconoció como subtotal
  // recupera su clasificación de siempre —agrupadora, fuera del consolidado—. Diferir solo
  // sirvió para que el gran total en negrita pudiera entrar al control del archivo.
  for (const i of negritaDiferida) {
    const f = filas[i];
    if (!f || f.tipoFila !== "movimiento") continue;
    // Una fila con su propio documento es un documento aunque venga en negrita (PLASMAR marca
    // así tres facturas): la negrita estructura cabeceras y totales, no el detalle.
    // Salvo que diga «Total»: OASISCOM escribe el «Total Cuenta:» bajo la columna del documento y,
    // con la cuenta en cero, la detección no lo toma (no hay cifra que comparar).
    const rotuloPropio = crudo[i]?.rotuloClasificador ?? null;
    const diceTotal = rotuloPropio != null && esTotal(rotuloPropio);
    if (conDetalleTercero && !diceTotal && (descriptor.rolesDetalle ?? []).some((rol) => aTexto(f.datos[rol] ?? null) != null)) continue;
    filasLeidas--;
    filasExcluidas++;
    const motivo = motivoAlDegradar.get(i);
    const { saldoDeclarado: _saldoDeclarado, ...sinDeclarado } = f;
    void _saldoDeclarado;
    // El «Total» que no cuadró queda igual que una fila sin dueño: en cero, con su cifra apartada.
    const apartada = totalSoloSiCuadra.has(i) ? { valor: 0, ...(f.valor !== 0 ? { valorApartado: f.valor } : {}) } : {};
    filas[i] = { ...sinDeclarado, ...apartada, tipoFila: "agrupadora", ...(motivo ? { motivo } : {}) };
  }

  // INGRESOS · las filas de un archivo de SOLO notas crédito, devoluciones o notas débito van a
  // renglones PROPIOS del Consolidado («Notas crédito · <concepto>»), para asignarlas a la 417505 o a
  // la cuenta de la venta. Se rotula al final, después de detectar subtotales —que comparan «Total <grupo>» con el
  // clasificador del bloque—, y el subtotal de cada grupo junto con sus filas, así el control
  // del archivo sigue emparejándolos. El gran total no es de ningún grupo y no se rotula.
  // INGRESOS · archivo MIXTO: las notas crédito se reconocen por su concepto o su documento. Si se
  // declaró que vienen con el MISMO signo de las ventas (en positivo con las ventas en positivo, o
  // en negativo con las ventas en negativo), esas filas cambian de signo para que resten; si se
  // declaró el contrario ya restan —con las ventas en negativo, por la inversión del archivo— y
  // solo se cuentan las que aun así quedaron sumando (el borrador lo avisa). Declarar el mismo signo
  // sin que se reconozca ninguna detiene la carga: no habría a qué aplicarlo. Los valores de `filas`
  // ya traen el archivo invertido, si se invirtió.
  //
  // Con las ventas declaradas en negativo cada fila con valor quedó con el signo contrario al del
  // archivo: se marca (`_signoInvertido`) como en un archivo de notas crédito invertido.
  if (signoContenido?.invertido && !tieneRenglonPropio(signoContenido.contenido)) {
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      if (f.valor === 0 || (f.tipoFila !== "movimiento" && f.tipoFila !== "total")) continue;
      filas[i] = { ...f, signoInvertido: true };
    }
  }
  let sinNotasCreditoReconocidas = false;
  if (signoContenido?.contenido === "mixto" && signoContenido.declarado) {
    const cambiarNotas = notasConSignoDeVentas(signoContenido.declarado, signoContenido.ventas);
    const rolDocumento = descriptor.columnas.some((c) => c.nombre === "documento") ? "documento" : null;
    let reconocidas = 0;
    let enPositivo = 0;
    let invertidas = 0;
    const negar = (v: ValorCelda): ValorCelda => (typeof v === "number" && Number.isFinite(v) ? -v + 0 : v);
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      if (f.tipoFila !== "movimiento") continue;
      if (!esFilaNotaCredito(f.clasificador, rolDocumento ? f.datos[rolDocumento] : null)) continue;
      reconocidas += 1;
      if (f.valor > 0) enPositivo += 1;
      if (!cambiarNotas || f.valor === 0) continue;
      invertidas += 1;
      const { signoInvertido: _marcaPrevia, ...sinMarca } = f;
      void _marcaPrevia;
      filas[i] = {
        ...sinMarca,
        valor: -f.valor + 0,
        datos: { ...f.datos, [descriptor.valor]: negar(f.datos[descriptor.valor] ?? null) },
        // El aporte de cada término de la fórmula cambia con el valor, para que el desglose cuadre.
        ...(f.terminosFormula
          ? { terminosFormula: Object.fromEntries(Object.entries(f.terminosFormula).map(([k, v]) => [k, -v + 0])) }
          : {}),
        // Con el archivo invertido, cambiarla otra vez la deja con el signo que traía el archivo.
        ...(signoContenido.invertido ? {} : { signoInvertido: true }),
      };
    }
    signoContenido = { ...signoContenido, notasCredito: { reconocidas, enPositivo, invertidas } };
    sinNotasCreditoReconocidas = cambiarNotas && reconocidas === 0;
  }

  const renglonPropio = tieneRenglonPropio(signoContenido?.contenido) ? signoContenido.contenido : null;
  if (signoContenido && renglonPropio) {
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      if (f.tipoFila !== "movimiento" && f.clasificador == null) continue;
      // Con un agrupador único queda «Notas crédito · GLOBAL», «Devoluciones · GLOBAL»…: es el nombre
      // sugerido, que el borrador deja cambiar (`nombre-clasificador.ts`).
      const rotulado = clasificadorRenglonPropio(renglonPropio, f.clasificador);
      filas[i] = {
        ...f,
        clasificador: rotulado,
        datos: { ...f.datos, [descriptor.clasificador]: rotulado },
        contenido: renglonPropio,
        ...(signoContenido.invertido ? { signoInvertido: true } : {}),
      };
    }
  } else if (signoContenido?.contenido === "facturas" && modo === "global") {
    // Solo facturas con agrupador único: «Facturas · GLOBAL», como los demás tipos. Un archivo mixto
    // queda «GLOBAL» y uno con columna de agrupador conserva lo que trae.
    const rotulado = clasificadorRenglonPropio("facturas", CLASIFICADOR_GLOBAL);
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      if (f.clasificador !== CLASIFICADOR_GLOBAL) continue;
      filas[i] = { ...f, clasificador: rotulado, datos: { ...f.datos, [descriptor.clasificador]: rotulado } };
    }
  }

  // PARTE B — RECONCILIACIÓN (red de seguridad): ¿queda alguna fila con valor real por
  // ENCIMA del inicio efectivo que la Parte A no arrastró (p. ej. separada del bloque por
  // un blanco/encabezado intermedio)? Con la Parte A el caso típico ya no pierde nada, pero
  // esto garantiza que cualquier exclusión futura sea VISIBLE y no silenciosa.
  let filasOmitidasArriba = 0;
  const omitidasMuestra: FilaOmitidaModulo[] = [];
  if (valCol >= 1) {
    let porEncimaDelEncabezado = false;
    for (let r = inicio - 1; r >= 0; r--) {
      const filaR = hoja.filas[r] ?? [];
      if (esFilaDeEncabezado(filaR)) { porEncimaDelEncabezado = true; continue; }
      if (porEncimaDelEncabezado) continue; // banner y metadatos del ERP: no son datos perdidos
      const val = aNumero(celda(filaR, valCol));
      if (val == null) continue;
      filasOmitidasArriba++;
      if (omitidasMuestra.length < 8) omitidasMuestra.push({ filaNum: filaFisicaDe(r), valor: val });
    }
  }

  return {
    filas,
    filasLeidas,
    filasExcluidas,
    excepciones,
    filasOmitidasArriba,
    omitidasMuestra,
    ...(edadesNoSumadas.length > 0 ? { edadesNoSumadas } : {}),
    ...(edadesQueRestan.length > 0 ? { edadesQueRestan } : {}),
    ...(signoContenido ? { contenido: signoContenido } : {}),
    ...(importesSinTrm.length > 0 ? { importesSinTrm } : {}),
    ...(sinNotasCreditoReconocidas ? { sinNotasCreditoReconocidas: true as const } : {}),
  };
}
