// Transformación DETERMINISTA del balance (sin IA, sin BD): aplica el plan que
// detectó el modelo (MappingSpec) a todas las filas, o valida las filas que el
// modelo extrajo directamente (PDF). Normaliza montos multi-formato, conserva la
// CUENTA como texto, filtra padres/totales, agrega por tercero y valida la
// ecuación de control fila por fila. Es puro y testeable (`transformar.test.ts`).
import { CUADRE_NO_APLICA, normalizarSubtotalesTercero } from "./esquema";
import { ACCION_RESPALDO_NO_IMPORTABLE, REGLA_ARCHIVO_NO_IMPORTABLE, REGLA_HOJA_NO_ENCONTRADA } from "./causa-sin-cuentas";
import type { CuadreTotales, Estandar, Excepcion, ExtraccionDirecta, MappingSpec, Origen, ResumenAuditoria } from "./esquema";
import { conForzarHoja } from "@/lib/balance/calcular";
import type { CuentaCruda } from "@/lib/balance/calcular";
import type { CeldaCruda, GridHoja } from "./ingesta";
import type { FilaTerceroCruda } from "@/lib/balance/staging-tercero";
import { normalizarTerceroModulo } from "@/lib/modulos/tercero";
import { PREFIJO_LETRAS_PEGADAS, detectarLetrasPegadasDocumento, reconocerIdentidadTercero } from "@/lib/balance/identidad-tercero";
import { clasificarBloquesCuentaTercero, mismoNombre, type FilaBloque } from "./bloques-cuenta-tercero";
import { cuentasConSaldoSinTercero } from "./saldo-sin-tercero";
import { UMBRALES_ALERTAS_DEFECTO } from "@/lib/balance/umbrales-alertas";

// Nivel mínimo de imputación del PUC: ninguna cuenta de MOVIMIENTO es más corta
// que la subcuenta (6 dígitos). Clases/grupos/cuentas (1/2/4 díg.) nunca son
// hojas aunque el archivo las traiga "sueltas" (sin subcuentas debajo).
const LONGITUD_MIN_IMPUTABLE = 6;

export const REGLA_CUENTA_REPETIDA_OTRA_NOTACION = "Cuenta repetida en otra notación";
export const REGLA_TERCERO_SIN_DOCUMENTO = "Tercero sin documento dentro del detalle de la cuenta";
export const REGLA_CUENTA_CONSTRUIDA_DESDE_TERCEROS = "Saldo de la cuenta construido desde sus terceros";
export const REGLA_TERCEROS_NO_SUMAN_TOTAL_PIE = "Los terceros no suman el total al pie de la cuenta";
export const REGLA_TERCERO_EN_COLUMNA_DE_CUENTA = "Tercero en la columna de la cuenta";
export const REGLA_TERCEROS_NO_SUMAN_CUENTA = "Los terceros no suman el saldo de su cuenta";
export const REGLA_SALDO_SIN_TERCERO = "Saldo sin tercero sumado a su cuenta";

export type Cabecera = {
  nit: Origen;
  periodoInicial: Origen;
  periodoFinal: Origen;
  estandar: Estandar;
};

export type ParamsExtraccion = {
  nit: string | null;
  periodoInicial: string | null;
  periodoFinal: string | null;
  estandar: Estandar;
};

// Clasificación de cada fila parseada del archivo. La importación promueve solo
// las `movimiento`; el resto se conserva en staging (paso 1) sin descartarse.
export type TipoFila = "movimiento" | "agrupadora" | "total" | "descuadre";

// Fila CRUDA normalizada (un registro por fila leída del archivo), para el
// staging del paso 1. NO se descarta ninguna: padres, totales y descuadres se
// etiquetan con `tipoFila` en vez de tirarse.
export type FilaCruda = {
  hoja: string | null;
  filaNum: number; // índice 1-based de la fila origen
  codigoCrudo: string;
  codigo: string; // normalizado ("" si no numérico)
  nombre: string;
  nivel: number | null; // longitud del código (2/4/6/8)
  tipoFila: TipoFila;
  saldoInicial: number;
  debitos: number;
  creditos: number;
  saldoFinal: number;
};

// Votación de ORIENTACIÓN débito/crédito sobre los valores CRUDOS del archivo
// (antes de que `elegirMovimiento` normalice): cuántas filas de movimiento
// cumplen la ecuación de control solo en la orientación DIRECTA
// (saldo = si + db − cr), solo en la INVERTIDA (saldo = si − db + cr), o en
// ambas (AMBIGUAS: db=cr o sin movimiento — no votan). Una mayoría invertida
// delata columnas débito↔crédito intercambiadas en el mapping spec, que la
// partida doble no detecta por simetría.
export type OrientacionControl = { directa: number; invertida: number; ambiguas: number };

export type ResultadoTransform = {
  importReady: CuentaCruda[];
  filasCrudas: FilaCruda[]; // TODAS las filas leídas (clasificadas), para staging
  excepciones: Excepcion[];
  resumen: ResumenAuditoria;
  cabecera: Cabecera;
  cuadre: CuadreTotales; // cuadre de las hojas contra la fila TOTALES del archivo
  // Metadatos de la lectura para la HUELLA DIAGNÓSTICA (medición): cómo se leyó el
  // archivo («tabular» | «documento» | «plantilla») y la confianza 0..1 que la IA
  // declaró en su mapping spec (solo modo tabular; null/ausente en los demás).
  modo?: string;
  confianza?: number | null;
  // Solo modo tabular con control por fila disponible (saldo inicial + movimientos).
  orientacionControl?: OrientacionControl;
  // Detalle por tercero (cuenta × NIT) capturado del propio spec — columna Tercero
  // mapeada o descarte por negrita — ANTES de agregarse por cuenta. Alimenta el
  // staging paralelo `balance_importacion_staging_tercero`; ausente si no aplica.
  filasTercero?: FilaTerceroCruda[];
};

// ---------------- Normalización numérica ----------------

/**
 * Convierte un texto numérico a número aceptando formato es-CO (`1.234.567,89`),
 * US (`1,234,567.89`), `COP`, `$`, espacios y negativos entre paréntesis.
 * Devuelve null si no es numérico; 0 si está vacío.
 */
export function parseNumeroFlexible(raw: string): number | null {
  let s = (raw ?? "").trim();
  if (s === "" || s === "-") return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[^\d.,\-]/g, ""); // quita $, COP, espacios, NBSP, letras
  if (s.startsWith("-")) neg = true;
  s = s.replace(/-/g, "");
  if (s === "") return null; // tenía contenido pero ningún dígito → no numérico

  const comas = (s.match(/,/g) ?? []).length;
  const puntos = (s.match(/\./g) ?? []).length;
  let norm: string;
  if (comas > 0 && puntos > 0) {
    // El último separador es el decimal.
    norm = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (comas > 0) {
    norm = comas === 1 && /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (puntos > 0) {
    norm = puntos === 1 && /\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, "");
  } else {
    norm = s;
  }
  const n = Number(norm);
  if (Number.isNaN(n)) return null;
  return neg ? -n : n;
}

/** Monto desde una celda: número exacto si la celda es numérica; si no, parsea texto. */
export function normalizarMonto(c: CeldaCruda): number | null {
  if (c == null || c === "") return 0;
  if (typeof c === "number") return c;
  if (typeof c === "boolean") return c ? 1 : 0;
  return parseNumeroFlexible(String(c));
}

/**
 * CUENTA como texto normalizado. Maneja dos casos del archivo:
 *  - código SOLO: `11050501` → `11050501`.
 *  - código EMBEBIDO en el nombre: `11050501 - Caja General` → toma el token de
 *    código inicial → `11050501` (algunos ERP no traen columna de código aparte).
 * Además quita espacios/puntos y el SUFIJO alfabético final (INAC/A/AS):
 * `236550INAC` → `236550`. Si al quitar el sufijo queda vacío (texto puro, p. ej.
 * un rótulo de total), conserva el token para que el filtro `/^\d+$/` lo excluya.
 */
export function normalizarCodigo(c: CeldaCruda): string {
  if (c == null) return "";
  // 0) Filas de SUBTOTAL "al final": algunos ERP rotulan el subtotal en la columna de
  //    código como "TOTAL 110505" / "SUBTOTAL 1105" (el detalle va ANTES y el subtotal
  //    después). Se extrae el código numérico para identificarlas como AGRUPADORAS
  //    (si no, quedan sin código y sin clasificar).
  const tot = /^\s*(?:sub)?total\s*:?\s*([0-9][0-9.\s]*)\s*$/i.exec(String(c));
  if (tot) return tot[1].replace(/[\s.]/g, "");
  // 1) Quita espacios/puntos de FORMATO dentro del código: `0110.05` → `011005`,
  //    ` 11 05 05 ` → `110505`.
  const limpio = String(c).replace(/[\s.]/g, "").trim();
  // 1b) Código PUC RE-LISTADO en notación de GUIONES: la cuenta (grupo) seguida de tramos
  //     de EXACTAMENTE 2 dígitos («1105-05-04», «1130-05-04», «1305-05-05») → son los
  //     NIVELES de la cuenta y se CONCATENAN → `11050504`. El «exactamente 2 díg» lo
  //     distingue de: (a) «código - nombre» (`11050501-CajaGeneral`, tras el guion hay
  //     TEXTO); y (b) el DETALLE POR TERCERO (`120520-0-00-800011002`), que trae un tramo
  //     `-0-` de 1 díg y/o un NIT de ≥7 díg — ese se maneja aparte (truncar en el 1er guion).
  if (/^\d+(?:-\d{2})+$/.test(limpio)) return limpio.replace(/-/g, "");
  // 2) Toma el token de código inicial (por si el nombre va pegado tras un guion:
  //    `11050501-CajaGeneral` → `11050501`).
  const m = /^([0-9][0-9A-Za-z]*)/.exec(limpio);
  const base = m ? m[1] : limpio;
  // 3) Quita el sufijo alfabético final (INAC/A/AS): `236550INAC` → `236550`.
  const sinSufijo = base.replace(/[A-Za-z]+$/, "");
  const codigo = sinSufijo.length > 0 ? sinSufijo : base;
  // 4) Código y nombre en la MISMA celda separados por espacio, con NÚMEROS dentro del
  //    nombre («251010 LEY 50 DE 1990 Y NORMAS POSTERIORES», «417501 DEVOLUCIONES 6810»):
  //    el token pegado deja de ser numérico y la cuenta se perdía como rótulo. Solo se
  //    aplica cuando el resultado anterior NO es un código (no cambia lo que ya se leía).
  if (!/^\d+$/.test(codigo)) {
    const conNombre = /^\s*(\d+(?:[.\s]\d+)*)\s+[^\d\s]/.exec(String(c));
    if (conNombre) return conNombre[1].replace(/[\s.]/g, "");
  }
  return codigo;
}

/** Quita el código del inicio del nombre cuando ambos comparten celda («110515 CAJA» → «CAJA»). */
function nombreSinCodigo(nombre: string, codigo: string): string {
  const m = /^\s*(\d+(?:[.\s]\d+)*)\s+(\D.*)$/.exec(nombre);
  return m && m[1].replace(/[\s.]/g, "") === codigo ? m[2].trim() : nombre;
}

/** Código de un rótulo de total al pie, aunque traiga el nombre («Total 110515 CAJA MENOR»). */
function codigoDeRotuloTotal(crudo: string): string | null {
  const m = /^\s*(?:sub)?total\s*:?\s*(\d+(?:[.\s]\d+)*)(?=\s|$)/i.exec(crudo);
  return m ? m[1].replace(/[\s.]/g, "") : null;
}

// Rótulos que SÍ cierran el bloque de terceros de una cuenta: totales y renglones de
// resultado/cuadre del pie del informe. Nunca son un tercero.
const ROTULO_TOTAL_O_RESULTADO = /^\s*(?:(?:sub|gran\s*)?total(?:es)?\b|sumas?\s+iguales|utilidad\b|p[eé]rdida\b|resultado\b|diferencia\b)/i;

const texto = (c: CeldaCruda): string => (c == null ? "" : String(c).replace(/\s+/g, " ").trim());

/**
 * Ecuación de control. Acepta ambas orientaciones del signo (firmado vs
 * magnitud por cuenta de crédito): la fila cuadra si el movimiento explica el
 * cambio de saldo en cualquiera de las dos.
 */
export function controlConcuerda(si: number, db: number, cr: number, saldo: number, tol = 1): boolean {
  return Math.abs(saldo - (si + db - cr)) <= tol || Math.abs(saldo - (si - db + cr)) <= tol;
}

/** Qué pide la excepción de una cuenta que no pasa `controlConcuerda`: se carga igual. */
export const ACCION_CONTROL_POR_CUENTA = "Se carga con el saldo final del archivo; revisa la cuenta.";

/**
 * Elige los movimientos (débito/crédito) que EXPLICAN el saldo final reportado.
 * El SIGNO ya viene NORMALIZADO por columna aguas arriba (`transformarTabular`
 * detecta el signo dominante de cada columna por mayoría y deja: dominante →
 * positivo, contrario → negativo). Aquí solo se decide, con el SALDO como verdad
 * (identidad `si + db − cr = saldo`):
 *  1) si los valores TAL CUAL la cumplen, se conservan con su signo (preserva un
 *     valor con signo contrario —reversa— sin marcarlo como falso «invertido»);
 *  2) si no, se devuelven en magnitud — notas débito sin saldo final, donde la
 *     verdad ES la magnitud (la validación de control posterior decide si entra).
 *
 * Para archivos de magnitudes (sin negativos) el resultado es idéntico a
 * `Math.abs`, así que los cargues normales no cambian de comportamiento.
 */
export function elegirMovimiento(si: number, db: number, cr: number, saldo: number, tol = 1): { db: number; cr: number } {
  if (Math.abs(saldo - (si + db - cr)) <= tol) return { db, cr };
  return { db: Math.abs(db), cr: Math.abs(cr) };
}

// Subtotal DUPLICADO: en algunos ERP una cuenta de 6 díg (subtotal) trae saldo
// PROPIO y, además, su detalle vive en una subcuenta de 8 díg del MISMO grupo de
// 4 díg con las CUATRO columnas idénticas (el ERP no anidó el detalle bajo su
// subtotal por código). Contar ambas duplica el monto. Se detecta la de 6 díg (el
// subtotal) para NO importarla: su detalle de 8 díg ya lleva el valor. El match
// EXACTO en las 4 columnas (saldo ini/débito/crédito/saldo final, todas ≠ 0) hace
// casi imposible un falso positivo… salvo en cuentas SIN MOVIMIENTO del período
// (débito y crédito en 0), donde la firma se reduce al saldo y dos fondos redondos
// coinciden sin ser la misma plata (110510 CAJAS MENORES = 11050505 CAJA BASE =
// $3.500.000). Por eso, si se pasan las AGRUPADORAS del archivo, el total del grupo
// de 4 díg decide: cuando sus movimientos lo cuadran CONTANDO la de 6 díg y dejan de
// cuadrarlo sin ella, la de 6 díg es una cuenta real y no se marca. Sin total del
// grupo (o con uno ambiguo) rige solo la firma, como antes.
export type FilaMontos = { codigo: string; saldoInicial: number; debitos: number; creditos: number; saldoFinal: number; omitida?: boolean | null };
export function marcarSubtotalesDuplicados<T extends FilaMontos>(
  filas: T[],
  agrupadoras: readonly FilaMontos[] = [],
  tol = 1,
): Set<T> {
  const dup = new Set<T>();
  const firma = (f: FilaMontos) => `${f.saldoInicial}|${f.debitos}|${f.creditos}|${f.saldoFinal}`;
  const trivial = (f: FilaMontos) => f.saldoInicial === 0 && f.debitos === 0 && f.creditos === 0 && f.saldoFinal === 0;
  const porGrupo = new Map<string, T[]>();
  for (const f of filas) {
    if (!/^\d+$/.test(f.codigo)) continue;
    const g = f.codigo.slice(0, 4);
    (porGrupo.get(g) ?? porGrupo.set(g, []).get(g)!).push(f);
  }
  // Total del archivo por grupo de 4 díg: solo si hay UNA fila con ese código (varias
  // —p. ej. una por sucursal— no dicen cuál es el total del grupo).
  const totalesGrupo = new Map<string, number | null>();
  for (const a of agrupadoras) {
    if (a.omitida || a.codigo.length !== 4 || !/^\d+$/.test(a.codigo)) continue;
    totalesGrupo.set(a.codigo, totalesGrupo.has(a.codigo) ? null : a.saldoFinal);
  }
  for (const [g, grupo] of porGrupo) {
    const firmasOcho = new Set(grupo.filter((f) => f.codigo.length === 8 && !trivial(f)).map(firma));
    if (firmasOcho.size === 0) continue;
    const total = totalesGrupo.get(g);
    const sumaGrupo = grupo.reduce((s, f) => s + (f.omitida ? 0 : f.saldoFinal), 0);
    const elGrupoLaNecesita = (s: T) =>
      total != null && Math.abs(sumaGrupo - total) <= tol && Math.abs(sumaGrupo - s.saldoFinal - total) > tol;
    for (const s of grupo) {
      if (s.codigo.length === 6 && !trivial(s) && firmasOcho.has(firma(s)) && !elGrupoLaNecesita(s)) dup.add(s);
    }
  }
  return dup;
}

// Código REPETIDO: algunos ERP usan el MISMO código para un encabezado (agrupadora)
// y una línea de MOVIMIENTO consecutiva ("una agrupa, la otra contiene movimiento",
// p. ej. `1105 EFECTIVO` = total y `1105 CAJA GENERAL` = la caja real). La detección
// por prefijo marca AMBAS como agrupadora → la línea de movimiento se PERDERÍA al
// cargar. Se conserva la PRIMERA aparición como agrupadora y las repeticiones
// consecutivas del mismo código pasan a MOVIMIENTO. Muta `tipoFila` y devuelve las
// filas reclasificadas (para agregarlas al conjunto imputable). Opera en orden de
// archivo (`filaNum`).
export function reclasificarRepetidos<T extends { filaNum: number; codigo: string; tipoFila: TipoFila }>(filas: T[]): T[] {
  const ord = [...filas].sort((a, b) => a.filaNum - b.filaNum);
  const cambiadas: T[] = [];
  for (let i = 1; i < ord.length; i++) {
    const cur = ord[i];
    const prev = ord[i - 1];
    if (/^\d+$/.test(cur.codigo) && cur.codigo === prev.codigo && cur.tipoFila === "agrupadora" && prev.tipoFila === "agrupadora") {
      cur.tipoFila = "movimiento";
      cambiadas.push(cur);
    }
  }
  return cambiadas;
}

// Filas de PIE/TOTAL del reporte, clasificadas por error como MOVIMIENTO, cuyo
// código NO es numérico: el «Total general» / «Totales» del final, o la marca del
// software del ERP («Siesa Enterprise Net 1.25.0»). Sin código imputable NO son
// cuentas: si quedan como movimiento (a) se cuelgan por ORDEN de la última
// agrupadora abierta, inflando su Δ con el gran total, y (b) se cuentan al cargar.
// Se reclasifican a «total» (no se cuentan; en el árbol quedan como raíz). MUTA
// `filas` y devuelve las reclasificadas.
export function reclasificarNoImputables<T extends { codigo: string; tipoFila: TipoFila }>(filas: T[]): T[] {
  const cambiadas: T[] = [];
  for (const f of filas) {
    if (f.tipoFila === "movimiento" && !/^\d+$/.test(f.codigo)) {
      f.tipoFila = "total";
      cambiadas.push(f);
    }
  }
  return cambiadas;
}

// ---------------- Resolución de cabecera ----------------

function elegir(param: string | null, detectado: Origen): Origen {
  if (param != null && param !== "") return { valor: param, fuente: "PARAMETRO" };
  return detectado;
}

function resolverCabecera(
  det: { nit: Origen; periodoInicial: Origen; periodoFinal: Origen; estandar: Estandar },
  params: ParamsExtraccion,
): Cabecera {
  return {
    nit: elegir(params.nit, det.nit),
    periodoInicial: elegir(params.periodoInicial, det.periodoInicial),
    periodoFinal: elegir(params.periodoFinal, det.periodoFinal),
    estandar: params.estandar !== "AUTO" ? params.estandar : det.estandar,
  };
}

// ---------------- Ruta tabular (MappingSpec → filas) ----------------

type FilaParcial = { code: string; name: string; si: number; db: number; cr: number; saldo: number };

// Rótulo de encabezado que identifica SIN AMBIGÜEDAD la columna del NOMBRE del
// tercero (razón social), distinta de "Nombre cuenta contable" (no trae
// tercero/proveedor/cliente) y de dimensiones sin identidad propia como
// "Sucursal"/"Centro de costo".
const ENCABEZADO_NOMBRE_TERCERO = /(nombre|raz[oó]n)\s*(de\s*|del\s*)?(tercero|proveedor|cliente|acreedor|deudor|social|nit|sn)\b/i;

/**
 * Sana en LECTURA (sin tocar el perfil guardado) un spec que mapeó la columna
 * del DOCUMENTO del tercero (`tercero`) pero no la de su NOMBRE
 * (`nombreTercero`): algunos perfiles quedaron guardados así porque el modelo
 * no marcó esa columna al crear el perfil. Busca en la fila de encabezado
 * declarada (`spec.filaEncabezado`) una columna aún sin uso cuyo rótulo
 * identifique el nombre del tercero. Si no hay rótulo, admite la columna
 * adyacente solo con pares consistentes en filas que heredan la cuenta.
 * Las coincidencias ambiguas y las dimensiones con rótulo no se reinterpretan.
 */
export function resolverColumnaNombreTercero(spec: MappingSpec, hoja: GridHoja): MappingSpec["columnas"] {
  // La columna del nombre de la CUENTA no sirve para identificar al tercero aunque en
  // las filas de detalle traiga su nombre (QUIFARMA: «Descripcion» es la cuenta o el
  // tercero según la fila): toda fila de cuenta tiene nombre, así que como identidad
  // volvería terceros a todas. Con documento en su columna, el nombre del tercero se
  // toma de esa misma columna al capturar el detalle.
  const cols = spec.columnas.tercero > 0 && spec.columnas.nombreTercero && spec.columnas.nombreTercero === spec.columnas.nombre
    ? { ...spec.columnas, nombreTercero: 0 }
    : spec.columnas;
  if (cols.nombreTercero || cols.tercero <= 0) return cols;
  const encabezado = hoja.filas[spec.filaEncabezado - 1];
  if (!encabezado) return cols;
  const usadas = new Set<number>([
    cols.codigo,
    cols.nombre,
    cols.saldoInicial,
    cols.debitos,
    cols.creditos,
    cols.saldoFinal,
    cols.saldoFinalDebito,
    cols.saldoFinalCredito,
    cols.tercero,
    cols.tipoDocumentoTercero ?? 0,
    cols.dvTercero ?? 0,
    ...(cols.codigoFragmentos ?? []),
  ]);
  const candidatas: number[] = [];
  const documentoExplicito = /^(?:identificaci[oó]n|nit|documento|c[oó]digo sn)$/i.test(texto(cell(encabezado, cols.tercero)));
  for (let i = 0; i < encabezado.length; i++) {
    const col = i + 1;
    if (usadas.has(col)) continue;
    const rotulo = texto(encabezado[i]);
    if (ENCABEZADO_NOMBRE_TERCERO.test(rotulo) || (documentoExplicito && /^tercero$/i.test(rotulo))) candidatas.push(col);
  }
  if (candidatas.length === 1) return { ...cols, nombreTercero: candidatas[0] };
  if (candidatas.length > 1) return cols;
  // CIB deja sin rótulo el nombre, inmediatamente después del documento.
  // Exige pares consistentes; nunca sustituye una dimensión con encabezado.
  const adyacente = cols.tercero + 1;
  if (usadas.has(adyacente) || texto(cell(encabezado, adyacente))) return cols;
  let documentos = 0, nombres = 0;
  for (const fila of hoja.filas.slice(spec.primeraFilaDatos - 1, spec.primeraFilaDatos + 499)) {
    if (!/^\d[\d. -]*$/.test(texto(cell(fila, cols.tercero)))) continue;
    documentos++;
    if (!texto(celdaCodigo(fila, cols)) && !texto(cell(fila, cols.nombre))
      && /[a-záéíóúñ]/i.test(texto(cell(fila, adyacente)))) nombres++;
  }
  return nombres >= 3 && nombres / documentos >= 0.8 ? { ...cols, nombreTercero: adyacente } : cols;
}

/**
 * Columna ALTERNA del documento del tercero. Algunos ERP traen el documento en dos
 * columnas — el código del socio de negocio («P1000655076») y el NIT real
 * («1000655076», «860079174-3») — y dejan VACÍA la primera en los terceros que no son
 * socio de negocio (IGB: 12 mil filas de clientes con nombre y NIT, sin código). Sin
 * esta columna esos terceros quedaban sin documento («Genérico»). Se acepta solo con
 * evidencia: una columna sin otro uso cuyo valor coincide con el documento mapeado en
 * ≥ 90 % de al menos 20 filas (tolerando letras pegadas y el dígito de verificación).
 * Devuelve 0 si no hay ninguna.
 */
export function resolverColumnaDocumentoAlterno(spec: MappingSpec, hoja: GridHoja, cols: MappingSpec["columnas"]): number {
  if (cols.tercero <= 0) return 0;
  const usadas = new Set<number>(Object.values(cols).flat().filter((v): v is number => typeof v === "number" && v > 0));
  if (spec.reglaDetalle.columna) usadas.add(spec.reglaDetalle.columna);
  const digitos = (v: CeldaCruda): string => texto(v).replace(/^[A-Za-z]+(?=\d)/, "").replace(/-\d$/, "").replace(/\D/g, "");
  const coincide = (a: string, b: string): boolean =>
    a.length >= 5 && b.length >= 5 && (a === b || (Math.abs(a.length - b.length) === 1 && (a.startsWith(b) || b.startsWith(a))));
  const muestra: CeldaCruda[][] = [];
  let ancho = 0;
  for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length && muestra.length < 2000; r++) {
    const fila = hoja.filas[r] ?? [];
    if (digitos(cell(fila, cols.tercero)).length < 5) continue;
    muestra.push(fila);
    ancho = Math.max(ancho, fila.length);
  }
  if (muestra.length < 20) return 0;
  let mejor = 0;
  let mejorAciertos = 0;
  for (let col = 1; col <= ancho; col++) {
    if (usadas.has(col)) continue;
    let aciertos = 0;
    for (const fila of muestra) if (coincide(digitos(cell(fila, cols.tercero)), digitos(cell(fila, col)))) aciertos++;
    if (aciertos > mejorAciertos) { mejor = col; mejorAciertos = aciertos; }
  }
  return mejorAciertos / muestra.length >= 0.9 ? mejor : 0;
}

// Mínimo de filas de tercero para reconocer el formato «Cuenta / Cta» (abajo).
const MIN_TERCEROS_CUENTA_REFERENCIA = 20;

export type CuentaDeReferencia = {
  columnas: MappingSpec["columnas"];
  /** Columna que trae SIEMPRE la cuenta («Cta»): queda como código. */
  columnaCuenta: number;
  /** Columna con el código en la fila de la cuenta y el NIT en la del tercero («Cuenta»). */
  columnaDocumento: number;
  /** La estructura declarada leía otras columnas: se corrigió en la lectura. */
  corregida: boolean;
};

/**
 * Balance por tercero con la cuenta en DOS columnas (GAF «09 X TER», 2026): «Cuenta» trae
 * el código en la fila de cada cuenta y el NIT en la de cada tercero, y «Cta» repite
 * SIEMPRE la cuenta, también en el tercero (más «Ampliado» U/N, que no todos traen). Leído
 * por «Cuenta», cada tercero quedaba como una cuenta más (su NIT de código); leído por
 * «Cta» sin columna de tercero, como una repetición de la cuenta sin NIT: el balance salía
 * «por cuenta» y no se guardaba ningún tercero.
 *
 * Se reconoce por la estructura, sin rótulos: en la fila de la cuenta las dos columnas
 * coinciden y en la del tercero difieren, con la columna de referencia en la última cuenta
 * abierta. Sirve sea cual sea la que la estructura tomó como código. Devuelve las columnas
 * para leerlo (código = referencia, documento del tercero = la otra) o `null` si el archivo
 * no tiene esa forma. Sana en LECTURA, igual que `resolverColumnaNombreTercero`.
 */
export function resolverCuentaDeReferencia(spec: MappingSpec, hoja: GridHoja): CuentaDeReferencia | null {
  const cols = spec.columnas;
  if (cols.codigo <= 0 || (cols.codigoFragmentos ?? []).some((c) => c >= 1)) return null;
  const importes = new Set([cols.saldoInicial, cols.debitos, cols.creditos, cols.saldoFinal, cols.saldoFinalDebito, cols.saldoFinalCredito].filter((c) => c > 0));
  const filas = hoja.filas.slice(Math.max(spec.primeraFilaDatos - 1, 0));
  const ancho = filas.reduce((m, f) => Math.max(m, f.length), 0);

  type Lectura = { referencia: number; documento: number; cuentas: number; terceros: number; filasTercero: CeldaCruda[][]; filasCuenta: CeldaCruda[][] };
  let mejor: Lectura | null = null;
  for (let otra = 1; otra <= ancho; otra++) {
    if (otra === cols.codigo || otra === cols.nombre || importes.has(otra)) continue;
    for (const [referencia, documento] of [[cols.codigo, otra], [otra, cols.codigo]] as const) {
      let cuentas = 0, terceros = 0, otras = 0;
      let ultimaCuenta = "";
      const filasTercero: CeldaCruda[][] = [];
      const filasCuenta: CeldaCruda[][] = [];
      for (const fila of filas) {
        const cuenta = normalizarCodigo(cell(fila, referencia));
        const doc = texto(cell(fila, documento));
        if (!cuenta && !doc) continue; // separador entre bloques
        if (/^\d+$/.test(cuenta) && repiteCodigo(cell(fila, documento), cuenta)) {
          cuentas++;
          ultimaCuenta = cuenta;
          filasCuenta.push(fila);
        } else if (doc && cuenta && cuenta === ultimaCuenta) {
          terceros++;
          filasTercero.push(fila);
        } else if (++otras > Math.max(2, filas.length * 0.01)) break; // ya no puede ser
      }
      // Unas pocas filas fuera del patrón (pie del reporte, encabezado repetido) no lo anulan.
      if (cuentas < 3 || terceros < MIN_TERCEROS_CUENTA_REFERENCIA || otras > Math.max(2, (cuentas + terceros) * 0.01)) continue;
      if (!mejor || terceros > mejor.terceros) mejor = { referencia, documento, cuentas, terceros, filasTercero, filasCuenta };
    }
  }
  if (!mejor) return null;

  // Una columna de documento ya declarada se respeta si de verdad identifica a los terceros.
  const llena = (fila: CeldaCruda[], col: number) => !!col && !/^0*$/.test(texto(cell(fila, col)));
  const proporcion = (filasX: CeldaCruda[][], col: number) => filasX.filter((f) => llena(f, col)).length / filasX.length;
  const documentoDeclarado = cols.tercero > 0 && cols.tercero !== mejor.referencia && cols.tercero !== mejor.documento
    && proporcion(mejor.filasTercero, cols.tercero) >= 0.5 ? cols.tercero : mejor.documento;
  // El nombre del tercero viene en la columna del nombre de la cuenta (lo toma la captura).
  // Una columna de nombre declarada que se llena en las cuentas y no en los terceros
  // («Descripción Niif») no es del tercero: como identidad volvería tercero a cada cuenta.
  const nombreTercero = cols.nombreTercero && cols.nombreTercero !== cols.nombre
    && proporcion(mejor.filasTercero, cols.nombreTercero) >= 0.5 && proporcion(mejor.filasCuenta, cols.nombreTercero) < 0.5
    ? cols.nombreTercero : 0;
  const columnas = { ...cols, codigo: mejor.referencia, tercero: documentoDeclarado, nombreTercero };
  return {
    columnas,
    columnaCuenta: mejor.referencia,
    columnaDocumento: mejor.documento,
    corregida: columnas.codigo !== cols.codigo || columnas.tercero !== cols.tercero || (columnas.nombreTercero ?? 0) !== (cols.nombreTercero ?? 0),
  };
}

/** Copia de la hoja con la celda del tercero vacía en las filas donde repite el código de la
 * fila (las filas de CUENTA del formato «Cuenta / Cta»). Las demás filas no se copian. */
function sinCuentaComoTercero(hoja: GridHoja, cols: MappingSpec["columnas"]): GridHoja {
  if (cols.tercero <= 0 || cols.tercero === cols.codigo) return hoja;
  return {
    ...hoja,
    filas: hoja.filas.map((fila) => {
      const codigo = normalizarCodigo(cell(fila, cols.codigo));
      if (!/^\d+$/.test(codigo) || !repiteCodigo(cell(fila, cols.tercero), codigo)) return fila;
      const copia = [...fila];
      copia[cols.tercero - 1] = null;
      return copia;
    }),
  };
}

export function transformarTabular(spec: MappingSpec, hojas: GridHoja[], params: ParamsExtraccion): ResultadoTransform {
  const excepciones: Excepcion[] = [...spec.excepciones];
  const cabecera = resolverCabecera({ ...spec }, params);

  if (!spec.importable) {
    return {
      importReady: [],
      filasCrudas: [],
      excepciones: [
        ...excepciones,
        { hoja: spec.hoja, fila: null, campo: null, valor: null, regla: REGLA_ARCHIVO_NO_IMPORTABLE, accion: spec.motivoNoImportable ?? ACCION_RESPALDO_NO_IMPORTABLE },
      ],
      resumen: resumenVacio(cabecera, spec.signoCredito),
      cabecera,
      cuadre: CUADRE_NO_APLICA,
    };
  }

  const hojaArchivo = hojas.find((h) => h.nombre === spec.hoja) ?? hojas[0];
  if (!hojaArchivo) {
    return {
      importReady: [],
      filasCrudas: [],
      excepciones: [...excepciones, { hoja: spec.hoja, fila: null, campo: "hoja", valor: spec.hoja, regla: REGLA_HOJA_NO_ENCONTRADA, accion: "Revisar el nombre de la hoja." }],
      resumen: resumenVacio(cabecera, spec.signoCredito),
      cabecera,
      cuadre: CUADRE_NO_APLICA,
    };
  }

  // La hoja no es la del archivo tal cual (p. ej. reporte SAP de posiciones): se informa
  // qué se convirtió y qué se dejó fuera.
  if (hojaArchivo.lecturaConvertida) {
    excepciones.push({ hoja: hojaArchivo.nombre, fila: null, campo: null, valor: null, ...hojaArchivo.lecturaConvertida });
  }

  // Guardia de `primeraFilaDatos`: si el spec dejó filas de DATOS reales entre el
  // encabezado y la primera fila declarada, se amplía el rango (y se avisa).
  const primeraAjustada = ajustarPrimeraFilaDatos(hojaArchivo, spec);
  if (primeraAjustada !== spec.primeraFilaDatos) {
    excepciones.push({
      hoja: hojaArchivo.nombre,
      fila: primeraAjustada,
      campo: "primeraFilaDatos",
      valor: `F${spec.primeraFilaDatos} → F${primeraAjustada}`,
      regla: "Primera fila de datos corregida (había cuentas antes de la declarada)",
      accion: "Verificar el rango en el editor de estructura si el ajuste no corresponde.",
    });
    spec = { ...spec, primeraFilaDatos: primeraAjustada };
  }

  // Cuenta en dos columnas, una con el NIT del tercero en su detalle («Cuenta»/«Cta»).
  const cuentaReferencia = resolverCuentaDeReferencia(spec, hojaArchivo);
  if (cuentaReferencia) {
    if (cuentaReferencia.corregida) {
      const rotulo = (col: number) => texto(cell(hojaArchivo.filas[spec.filaEncabezado - 1] ?? [], col)) || `columna ${col}`;
      excepciones.push({
        hoja: hojaArchivo.nombre,
        fila: null,
        campo: "tercero",
        valor: `código: ${rotulo(cuentaReferencia.columnaCuenta)} · tercero: ${rotulo(cuentaReferencia.columnaDocumento)}`,
        regla: REGLA_TERCERO_EN_COLUMNA_DE_CUENTA,
        accion: `«${rotulo(cuentaReferencia.columnaDocumento)}» trae el código en la fila de cada cuenta y el NIT en la de cada tercero, y «${rotulo(cuentaReferencia.columnaCuenta)}» repite siempre la cuenta: se leyó la cuenta de «${rotulo(cuentaReferencia.columnaCuenta)}» y el tercero de «${rotulo(cuentaReferencia.columnaDocumento)}», sin sumar los terceros a su cuenta.`,
      });
    }
    spec = { ...spec, columnas: cuentaReferencia.columnas };
  }

  // La celda del tercero de la fila de cada CUENTA repite su código: se vacía para que la
  // cuenta sea el consolidado y no un tercero de sí misma. Solo en este formato: en otros
  // archivos un tercero con el código de la cuenta en su columna sí es un tercero.
  const hoja = cuentaReferencia ? sinCuentaComoTercero(hojaArchivo, cuentaReferencia.columnas) : hojaArchivo;

  const cols = resolverColumnaNombreTercero(spec, hoja);
  const tieneColumnaTercero = cols.tercero > 0 || (cols.nombreTercero ?? 0) > 0;
  // La estructura puede dejar el tercero en la MISMA columna del código (Melonn ene–ago 2026):
  // ahí la celda del tercero de la fila de la cuenta es su propio código y capturarla la volvía
  // tercero de sí misma, con su total, en cada cuenta (todo lo que suma por tercero la doblaba).
  const terceroEnColumnaCodigo = cols.tercero > 0
    && (cols.tercero === cols.codigo || (cols.codigoFragmentos ?? []).includes(cols.tercero));
  let filasCuentaNoCapturadasComoTercero = 0;
  const tieneInicial = cols.saldoInicial > 0;
  const tieneMovimientos = cols.debitos > 0 || cols.creditos > 0;
  const validarControl = tieneInicial && tieneMovimientos;
  // Reportes "balance por tercero": algunos ERP traen, para el mismo código,
  // una fila consolidada sin tercero y debajo el desglose por tercero/centro de
  // costo. Si sumamos ambos niveles duplicamos saldos. Cuando el propio reporte
  // marca la fila `Cuenta`, esa señal manda sobre el contenido (a veces vacío o
  // inconsistente) de la columna tercero. Si NO trae `Cuenta`, el detalle NIT es
  // la única fuente contable y debe conservarse/agregarse por código.
  const codigosConConsolidado = new Set<string>();
  const codigosConDetalleTercero = new Set<string>();
  // Filas contables que el propio reporte marca con `reglaDetalle`
  // (p. ej. Rompimiento=Cuenta). En reportes jerárquicos la misma cuenta puede
  // reaparecer luego como NIT/auxiliar/centro de costo con tercero vacío. Si el
  // archivo marca una o más filas Cuenta, se conservan TODAS las marcadas y se
  // omiten únicamente las vistas alternativas sin tercero y sin esa marca. Sin
  // ninguna marca autoritativa se preservan todas las filas vacías (fail-safe).
  const filasConsolidadasMarcadasPorCodigo = new Map<string, Set<number>>();
  if (tieneColumnaTercero) {
    for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
      const fila = hoja.filas[r] ?? [];
      const code = normalizarCodigo(celdaCodigo(fila, cols));
      if (!/^\d+$/.test(code)) continue;
      if (filaCoincideReglaDetalle(fila, spec)) {
        const marcadas = filasConsolidadasMarcadasPorCodigo.get(code) ?? new Set<number>();
        marcadas.add(r);
        filasConsolidadasMarcadasPorCodigo.set(code, marcadas);
      }
      if (!tieneIdentidadTercero(fila, cols)) {
        codigosConConsolidado.add(code);
      } else {
        codigosConDetalleTercero.add(code);
      }
    }
  }
  // Sin columna marcadora conservamos el fallback histórico: una fila sin
  // tercero más filas con tercero del mismo código se interpreta como
  // consolidado + detalle. Con `reglaDetalle=columna`, en cambio, solo `Cuenta`
  // es consolidado; una fila NIT con tercero vacío no puede usarse para descartar
  // las demás porque puede ser una contraparte legítima sin código de tercero.
  const omitirDetalleTerceroPorConsolidadoInferido = (code: string, fila: CeldaCruda[]): boolean =>
    tieneColumnaTercero &&
    spec.reglaDetalle.tipo !== "columna" &&
    codigosConConsolidado.has(code) &&
    codigosConDetalleTercero.has(code) &&
    !saldoSinTercero.has(code) &&
    tieneIdentidadTercero(fila, cols);
  // Renglones de DETALLE bajo el total de su tercero (p. ej. el mismo tercero
  // partido por centro de costo): se omiten para no sumar dos veces al tercero
  // ni a la cuenta. Ver `detectarDetalleBajoTotalTercero`.
  const detalleBajoTotalTercero = detectarDetalleBajoTotalTercero(hoja, spec, cols, excepciones);
  // Pasada 1 (jerarquía por PREFIJO): reúne TODOS los códigos numéricos de la
  // hoja. Una cuenta es HOJA (movimiento real) si su código no es prefijo de
  // ningún otro más largo del archivo; es AGRUPADORA si tiene hijos debajo. Esto
  // reemplaza la antigua heurística por longitud fija, que perdía las hojas de 6
  // dígitos sin auxiliares cuando OTRAS cuentas del archivo llegaban al nivel 8.
  const codigos: string[] = [];
  const saldosNumericos: { code: string; saldo: number }[] = [];
  // Signo DOMINANTE por columna (mayoría de valores no-cero). Un valor con el signo
  // opuesto al dominante de SU columna es "contrario": se sube en negativo y se marca
  // como magnitud en el borrador. En una columna con dominante NEGATIVO (Haber firmado
  // estilo SAP) se niega toda la columna → normales+, contrarios−; en una con dominante
  // POSITIVO (magnitud) se conserva el signo del archivo.
  let dbPos = 0, dbNeg = 0, crPos = 0, crNeg = 0;
  for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const code = normalizarCodigo(celdaCodigo(fila, cols));
    if (!/^\d+$/.test(code)) continue;
    codigos.push(code);
    const si = tieneInicial ? normalizarMonto(cell(fila, cols.saldoInicial)) : 0;
    const db = cols.debitos > 0 ? normalizarMonto(cell(fila, cols.debitos)) : 0;
    const cr = cols.creditos > 0 ? normalizarMonto(cell(fila, cols.creditos)) : 0;
    if (db) { if (db > 0) dbPos++; else dbNeg++; }
    if (cr) { if (cr > 0) crPos++; else crNeg++; }
    saldosNumericos.push({ code, saldo: leerSaldoFinal(fila, cols, si ?? 0, db ?? 0, cr ?? 0) ?? 0 });
  }
  const debitoDominanteNeg = dbNeg > dbPos;
  const creditoDominanteNeg = crNeg > crPos;
  const normDb = (v: number) => (debitoDominanteNeg ? -v : v);
  const normCr = (v: number) => (creditoDominanteNeg ? -v : v);
  const ancestros = prefijosDe(codigos);
  // Σ saldo de las HOJAS descendientes por cada código agrupador PRESENTE en el
  // archivo. Distingue, entre los padres SIN negrita, al que ya está explicado
  // por su detalle (importarlo doblaría el saldo) del que trae saldo PROPIO no
  // cubierto (el ERP mal-anidó un imputable — caso 135510 — y hay que rescatarlo).
  const codigosPresentes = new Set(codigos);
  const saldoHojasBajo = new Map<string, number>();
  for (const f of saldosNumericos) {
    if (ancestros.has(f.code)) continue; // solo las hojas suman
    for (let i = 1; i < f.code.length; i++) {
      const p = f.code.slice(0, i);
      if (codigosPresentes.has(p)) saldoHojasBajo.set(p, (saldoHojasBajo.get(p) ?? 0) + f.saldo);
    }
  }

  // ¿La hoja usa NEGRITA como marcador de agrupadora? Es marcador VÁLIDO solo si la
  // negrita marca de verdad las AGRUPADORAS: la mayoría de los PADRES estructurales
  // (código que es prefijo de otro) están en negrita, Y la mayoría de las HOJAS NO.
  // No basta el acuerdo GLOBAL: en un archivo con miles de hojas, unas pocas
  // agrupadoras mal marcadas (p. ej. el ERP solo pone en negrita las de 6 díg y no
  // las clases/grupos) quedan enmascaradas. Si la negrita no marca los padres de
  // forma consistente, se ignora y se clasifica por prefijo (`esHoja`).
  // ¿Balance ABIERTO POR TERCERO con las CUENTAS EN NEGRITA? (SIIGO «balance por tercero»):
  // bajo cada cuenta imputable viene su detalle por tercero; la CUENTA va en negrita y el
  // detalle (código `0` «GENERAL» o un NIT/cédula) va SIN negrita, y la cuenta YA trae el
  // total consolidado. Aquí la negrita marca las HOJAS (no los padres), así que la heurística
  // `usaNegrita` de abajo NO aplica; se descarta el detalle sin negrita (lo hace el bucle) y se
  // conservan solo las cuentas. Detección en ORDEN: fila numérica en negrita = cuenta; fila
  // numérica SIN negrita cuyo código NO EXTIENDE (no empieza por) la última cuenta = tercero.
  // Contraprueba: en ese formato casi ninguna fila sin negrita EXTIENDE la cuenta de arriba
  // (sus terceros son `0`/NIT). Si las que la extienden son mayoría, la negrita marca las
  // AGRUPADORAS y las «que no extienden» son auxiliares que el ERP listó bajo una subcuenta
  // ajena (SIESA de LABORATORIOS DELTA: 13059901 bajo 130505, las 1592 bajo 151690…): no es
  // este formato, y tomarlo por él borraba esos auxiliares del borrador.
  const descartarTerceroNegrita = ((): boolean => {
    if (!hoja.negrita) return false;
    let cuentas = 0;
    let terceros = 0;
    let extienden = 0;
    let cuentaBold = "";
    for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
      const codigoCrudo = celdaCodigo(hoja.filas[r] ?? [], cols);
      // Zeus y otros reportes paginados imprimen «TOTAL 110505» al PIE del
      // detalle. Su negrita identifica un subtotal, no la cabecera de terceros
      // de la siguiente cuenta. No aporta evidencia ni deja contexto abierto.
      if (/^\s*(?:sub)?total\s*:?\s*\d/i.test(String(codigoCrudo ?? ""))) {
        cuentaBold = "";
        continue;
      }
      const code = normalizarCodigo(codigoCrudo);
      if (!/^\d+$/.test(code)) continue;
      if (filaEnNegrita(hoja.negrita[r], cols.codigo, cols.nombre)) { cuentas++; cuentaBold = code; }
      else if (cuentaBold && !code.startsWith(cuentaBold)) terceros++;
      else if (cuentaBold && code.length > cuentaBold.length) extienden++;
    }
    return cuentas >= 20 && terceros / (cuentas + terceros) > 0.2 && terceros > extienden;
  })();

  // Cortocircuitado en el patrón por-tercero-negrita: ahí TODAS las cuentas van en negrita
  // (padres Y hojas), así que el gate padres-bold/hojas-no-bold no aplica; manda el prefijo.
  const usaNegrita = !descartarTerceroNegrita && ((): boolean => {
    if (!hoja.negrita) return false;
    let padres = 0;
    let padresBold = 0;
    let hojas = 0;
    let hojasBold = 0;
    for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
      const code = normalizarCodigo(celdaCodigo(hoja.filas[r] ?? [], cols));
      if (!/^\d+$/.test(code)) continue;
      const enNegrita = filaEnNegrita(hoja.negrita[r], cols.codigo, cols.nombre);
      if (ancestros.has(code)) { padres++; if (enNegrita) padresBold++; }
      else { hojas++; if (enNegrita) hojasBold++; }
    }
    // La negrita debe marcar los padres (≥80%) y NO las hojas (≥80% sin negrita).
    return padres > 0 && hojas > 0 && padresBold / padres >= 0.8 && (hojas - hojasBold) / hojas >= 0.8;
  })();

  // Cuenta RE-LISTADA antes de sus terceros (ver `bloques-cuenta-tercero.ts`): la repetición
  // de la cuenta en otra notación no se suma y las filas sin documento del detalle
  // («*SIN NOMBRE*») son terceros de la cuenta, no más cuenta. Solo con el detalle inferido
  // por fila consolidada (sin columna marcadora ni el formato de cuentas en negrita).
  const filasBloque: FilaBloque[] = [];
  const bloques = ((): ReturnType<typeof clasificarBloquesCuentaTercero> | null => {
    if (!tieneColumnaTercero || spec.reglaDetalle.tipo === "columna" || descartarTerceroNegrita) return null;
    for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
      if (detalleBajoTotalTercero.has(r)) continue;
      const fila = hoja.filas[r] ?? [];
      const codigo = normalizarCodigo(celdaCodigo(fila, cols));
      if (!/^\d+$/.test(codigo)) continue;
      const si = (tieneInicial ? normalizarMonto(cell(fila, cols.saldoInicial)) : 0) ?? 0;
      const db = (cols.debitos > 0 ? normalizarMonto(cell(fila, cols.debitos)) : 0) ?? 0;
      const cr = (cols.creditos > 0 ? normalizarMonto(cell(fila, cols.creditos)) : 0) ?? 0;
      filasBloque.push({
        indice: r,
        codigo,
        crudo: texto(celdaCodigo(fila, cols)),
        conIdentidad: tieneIdentidadTercero(fila, cols),
        nombre: texto(cell(fila, cols.nombre)),
        saldoInicial: si,
        debitos: db,
        creditos: cr,
        saldoFinal: leerSaldoFinal(fila, cols, si, db, cr) ?? 0,
      });
    }
    return clasificarBloquesCuentaTercero(filasBloque);
  })();
  // Cuentas cuya fila sin tercero (NIT «0») es una parte de su saldo y no su total: el archivo
  // solo cuadra si se suma con sus terceros. Ver `saldo-sin-tercero.ts`.
  const saldoSinTercero = cuentasConSaldoSinTercero(
    filasBloque
      .filter((f) => f.codigo.length >= LONGITUD_MIN_IMPUTABLE && !ancestros.has(f.codigo))
      .map((f) => ({ ...f, debitos: normDb(f.debitos), creditos: normCr(f.creditos) })),
    UMBRALES_ALERTAS_DEFECTO.descuadre,
  );
  let filasRepeticionCuenta = 0;
  let filasTerceroSinDocumento = 0;
  // Cuentas cuya fila consolidada mandó sobre su detalle por tercero (se avisa si no suman).
  const codigosConsolidadoInferido = new Set<string>();

  let filasLeidas = 0;
  let filasExcluidas = 0;
  const parciales: FilaParcial[] = [];
  let filasDetalleTerceroExcluidas = 0;
  let filasResumenTerceroExcluidas = 0;
  let filasDetalleBajoTotalTercero = 0;
  let filasTerceroNegritaExcluidas = 0; // detalle por tercero descartado por negrita
  let cuentaNegritaActual = ""; // código de la última cuenta EN NEGRITA (contexto del descarte)
  let nombreCuentaNegritaActual = "";
  let totalCuentaNegritaActual = { si: 0, db: 0, cr: 0, saldo: 0 };
  let filasTerceroGuionCapturadas = 0; // detalle "-NIT" (guion inicial) capturado por tercero
  // Confirma bloques completos antes de interpretar un número negativo como NIT:
  // cuenta sin valores propios, detalle «-documento» y TOTAL de esa misma cuenta.
  // Los encabezados de página no cortan el bloque; otra cuenta o un subtotal sí.
  const cuentaPorFilaGuion = new Map<number, { codigo: string; nombre: string }>();
  let bloqueGuion: { codigo: string; nombre: string; filas: number[] } | null = null;
  for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const crudo = texto(celdaCodigo(fila, cols));
    const codigo = normalizarCodigo(celdaCodigo(fila, cols));
    if (/^\s*(?:sub)?total\b/i.test(crudo)) {
      if (bloqueGuion && codigo === bloqueGuion.codigo) {
        for (const indice of bloqueGuion.filas) cuentaPorFilaGuion.set(indice, { codigo, nombre: bloqueGuion.nombre });
      }
      bloqueGuion = null;
    } else if (/^\d+$/.test(codigo)) {
      const sinValoresPropios = [cols.saldoInicial, cols.debitos, cols.creditos, cols.saldoFinal, cols.saldoFinalDebito, cols.saldoFinalCredito]
        .filter((columna) => columna > 0)
        .every((columna) => {
          const valor = cell(fila, columna);
          return texto(valor) === "" || normalizarMonto(valor) === 0;
        });
      if (codigo.length >= LONGITUD_MIN_IMPUTABLE && sinValoresPropios && texto(cell(fila, cols.nombre))) {
        bloqueGuion = { codigo, nombre: texto(cell(fila, cols.nombre)), filas: [] };
      } else bloqueGuion = null;
    } else if (/^-[A-Z0-9][A-Z0-9./_-]*$/i.test(crudo) && texto(cell(fila, cols.nombre))) {
      bloqueGuion?.filas.push(r);
    }
  }
  // Tabla dinámica «por tercero» (RESTREPO HERMANOS, 2026): la cuenta imputable viene SIN
  // valores («110515 TARJETA PREPAGO…»), debajo sus terceros SOLO con el nombre en esa misma
  // columna y sus importes, y al pie «Total 110515 TARJETA PREPAGO…». La fila de la cuenta
  // no trae saldo: se CONSTRUYE sumando sus terceros y el total al pie solo lo verifica.
  // El bloque se confirma por su estructura completa: cuenta sin valores → renglones con
  // importes que no son subcuentas de ella → «Total» con el MISMO código. Otra cuenta, un
  // renglón sin rótulo o un detalle «-documento» (formato de guion) lo anulan.
  type BloqueNombre = { codigo: string; filaCuenta: number; filas: number[]; total: { si: number; db: number; cr: number; saldo: number } };
  const bloqueNombrePorCuenta = new Map<number, BloqueNombre>();
  const terceroDeBloqueNombre = new Map<number, BloqueNombre>();
  const totalPiePorCodigo = new Map<string, { si: number; db: number; cr: number; saldo: number }>();
  const columnasImporte = [cols.saldoInicial, cols.debitos, cols.creditos, cols.saldoFinal, cols.saldoFinalDebito, cols.saldoFinalCredito].filter((c) => c > 0);
  const montosFila = (fila: CeldaCruda[]): { si: number; db: number; cr: number; saldo: number } => {
    const si = (tieneInicial ? normalizarMonto(cell(fila, cols.saldoInicial)) : 0) ?? 0;
    const db = normDb((cols.debitos > 0 ? normalizarMonto(cell(fila, cols.debitos)) : 0) ?? 0);
    const cr = normCr((cols.creditos > 0 ? normalizarMonto(cell(fila, cols.creditos)) : 0) ?? 0);
    return { si, db, cr, saldo: leerSaldoFinal(fila, cols, si, db, cr) ?? 0 };
  };
  {
    let abierto: { codigo: string; filaCuenta: number; filas: number[] } | null = null;
    const encabezado = hoja.filas[spec.filaEncabezado - 1] ?? [];
    for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
      const fila = hoja.filas[r] ?? [];
      const crudo = texto(celdaCodigo(fila, cols));
      // Celdas de importe VACÍAS (no en cero): un tercero con todo en 0 sigue siendo tercero.
      const sinImportes = columnasImporte.every((c) => texto(cell(fila, c)) === "");
      if (/^\s*(?:sub)?total\b/i.test(crudo)) {
        // «Total 1105 CAJA»: el total de la agrupadora está al pie, no en su fila (que viene
        // vacía). Se guarda para que la agrupadora lo muestre y se compare con sus cuentas.
        const codigoTotal = codigoDeRotuloTotal(crudo);
        if (codigoTotal && !/^\d+$/.test(normalizarCodigo(celdaCodigo(fila, cols))) && !totalPiePorCodigo.has(codigoTotal)) {
          totalPiePorCodigo.set(codigoTotal, montosFila(fila));
        }
        if (abierto && abierto.filas.length > 0 && codigoDeRotuloTotal(crudo) === abierto.codigo) {
          const bloque: BloqueNombre = { ...abierto, total: montosFila(fila) };
          bloqueNombrePorCuenta.set(bloque.filaCuenta, bloque);
          for (const indice of bloque.filas) terceroDeBloqueNombre.set(indice, bloque);
        }
        abierto = null;
        continue;
      }
      if (esEncabezadoRepetido(fila, encabezado)) continue;
      const codigo = normalizarCodigo(celdaCodigo(fila, cols));
      if (sinImportes) {
        // Cuenta sin valores propios: abre bloque (las agrupadoras lo reabren hasta la imputable).
        if (/^\d+$/.test(codigo)) abierto = codigo.length >= LONGITUD_MIN_IMPUTABLE ? { codigo, filaCuenta: r, filas: [] } : null;
        else if (crudo) abierto = null;
        continue;
      }
      if (!abierto) continue;
      const esSubcuenta = /^\d+$/.test(codigo) && codigo.startsWith(abierto.codigo);
      if (!crudo || esSubcuenta || /^-[A-Z0-9]/i.test(crudo) || ROTULO_TOTAL_O_RESULTADO.test(crudo)) abierto = null;
      else abierto.filas.push(r);
    }
  }
  let cuentasConstruidasDesdeTerceros = 0;
  const cuentasNoSumanTotalPie: string[] = [];
  // Detalle por tercero del spec: se acumula aquí porque tras `agregarPorCuenta`
  // (o el descarte por negrita) el desglose individual ya no existe.
  const filasTercero: FilaTerceroCruda[] = [];
  // Prefijo del documento: manda lo que declaró el usuario; sin declaración, se detecta
  // solo cuando la columna trae letras pegadas de forma dominante (códigos de socio de
  // negocio de SAP: «C1065880120»), para que el NIT no quede vacío en todo el archivo.
  const letrasPegadasDetectadas = !spec.prefijoDocumentoTercero && cols.tercero > 0
    && detectarLetrasPegadasDocumento((function* () {
      for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) yield cell(hoja.filas[r] ?? [], cols.tercero);
    })());
  const prefijoDocumentoEfectivo = letrasPegadasDetectadas ? PREFIJO_LETRAS_PEGADAS : spec.prefijoDocumentoTercero;
  const colDocumentoAlterno = resolverColumnaDocumentoAlterno(spec, hoja, cols);
  let tercerosConDocumentoAlterno = 0;
  // ¿A la cuenta en negrita abierta le falta detalle por explicar? Compara su total con
  // la Σ de los terceros ya capturados del bloque (contiguos al final de `filasTercero`).
  const bloqueNegritaIncompleto = (): boolean => {
    const suma = { si: 0, db: 0, cr: 0, saldo: 0 };
    for (let i = filasTercero.length - 1; i >= 0 && filasTercero[i].codigo === cuentaNegritaActual; i--) {
      suma.si += filasTercero[i].saldoInicial;
      suma.db += filasTercero[i].debitos;
      suma.cr += filasTercero[i].creditos;
      suma.saldo += filasTercero[i].saldoFinal;
    }
    const t = totalCuentaNegritaActual;
    return Math.abs(t.si - suma.si) > 1 || Math.abs(t.db - suma.db) > 1 || Math.abs(t.cr - suma.cr) > 1 || Math.abs(t.saldo - suma.saldo) > 1;
  };
  const orientacion: OrientacionControl = { directa: 0, invertida: 0, ambiguas: 0 };
  // Todas las filas leídas (sin descartar), para el staging del paso 1.
  const filasCrudas: FilaCruda[] = [];
  // Índices en `filasCrudas` por código de movimiento → re-etiqueta a "descuadre"
  // las que no cuadren tras la agregación.
  const crudasPorCodigo = new Map<string, number[]>();

  let cuentaHeredada: { codigo: string; nombre: string } | null = null;
  for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const filaNum = r + 1;
    let codigoCrudo = texto(celdaCodigo(fila, cols));
    let code = normalizarCodigo(celdaCodigo(fila, cols));
    let name = texto(cell(fila, cols.nombre));
    // Si el código va embebido en el nombre ("11050501 - Caja General", "1105 - CAJA"),
    // deja solo el nombre (quita el prefijo "código -"). Requiere dígitos iniciales +
    // guion, así no afecta nombres normales que empiecen por texto. Además, si la fila NO
    // trae código en su columna (ERP que ponen el código de las AGRUPADORAS SOLO en el
    // nombre, y el de las hojas en otra columna), se ADOPTA ese código embebido: así la
    // cuenta se clasifica y anida, en vez de perderse como «total» sin código.
    const emb = /^\s*([0-9][0-9A-Za-z]*)\s*[-–—]\s*(.+)$/.exec(name);
    if (emb) {
      if (!code) {
        code = normalizarCodigo(emb[1]);
        if (code) codigoCrudo = emb[1].trim();
      }
      name = emb[2].trim();
    } else if (cols.nombre > 0 && cols.nombre === cols.codigo && /^\d+$/.test(code)) {
      // Código y nombre en la misma celda separados por espacio («110515 CAJA MENOR»).
      name = nombreSinCodigo(name, code);
    }
    const encabezadoRepetido = esEncabezadoRepetido(fila, hoja.filas[spec.filaEncabezado - 1] ?? []);
    const identidadPresente = tieneIdentidadTercero(fila, cols);
    const heredaCuenta = !code && !name && identidadPresente && cuentaHeredada !== null;
    if ((code || name) && !encabezadoRepetido) {
      cuentaHeredada = /^\d+$/.test(code) && code.length >= LONGITUD_MIN_IMPUTABLE && !identidadPresente
        ? { codigo: code, nombre: name } : null;
    }
    if (!code && !name && !heredaCuenta) {
      if (identidadPresente) excepciones.push({ hoja: hoja.nombre, fila: filaNum, campo: "tercero", valor: texto(cell(fila, cols.tercero)), regla: "Tercero sin cuenta de referencia", accion: "Revisar la cuenta que corresponde a esta fila; no se incorpora el tercero." });
      continue;
    }
    filasLeidas++;

    const esNum = /^\d+$/.test(code);
    const si = tieneInicial ? normalizarMonto(cell(fila, cols.saldoInicial)) : 0;
    // Normaliza por el signo DOMINANTE de cada columna: dominante → +, contrario → −.
    const dbRaw = cols.debitos > 0 ? normalizarMonto(cell(fila, cols.debitos)) : 0;
    const crRaw = cols.creditos > 0 ? normalizarMonto(cell(fila, cols.creditos)) : 0;
    const db = dbRaw == null ? null : normDb(dbRaw);
    const cr = crRaw == null ? null : normCr(crRaw);
    const saldo = leerSaldoFinal(fila, cols, si ?? 0, db ?? 0, cr ?? 0);

    // Registra la fila CRUDA (sin descartar). El tipo es provisional para las de
    // movimiento (puede pasar a "descuadre" tras validar el control).
    const registrar = (tipoFila: TipoFila, m: { si: number; db: number; cr: number; saldo: number }): number => {
      filasCrudas.push({
        hoja: hoja.nombre,
        filaNum,
        codigoCrudo,
        codigo: esNum ? code : "",
        nombre: name || code || codigoCrudo,
        nivel: esNum ? code.length : null,
        tipoFila,
        saldoInicial: m.si,
        debitos: m.db,
        creditos: m.cr,
        saldoFinal: m.saldo,
      });
      return filasCrudas.length - 1;
    };
    if (detalleBajoTotalTercero.has(r)) {
      // El desglose de un tercero (p. ej. por centro de costo) NO entra al staging: llevaba
      // el código de la cuenta y, como fila «total» sin hijos, el borrador la revivía como
      // movimiento (`reclasificarHuerfanas`) y la cuenta se cargaba DOBLE (Corpo Mujer
      // 370505, 16984005, 11100501…). Mismo trato que el detalle omitido por fila consolidada.
      filasExcluidas++;
      filasDetalleBajoTotalTercero++;
      continue;
    }
    // Captura una fila (cuenta × tercero) para el staging paralelo. El NIT queda en
    // su clave canónica (la misma bajo la que cruzan los módulos); sin NIT ni nombre
    // reconocibles queda como tercero «Genérico».
    // `nombreRespaldo`: nombre del tercero cuando no tiene columna propia y la del nombre
    // de la cuenta lo trae en la fila de detalle (último recurso, tras la celda del documento).
    const capturarTercero = (codigoCuenta: string, nombreCuenta: string, terceroRaw: string, m: { si: number; db: number; cr: number; saldo: number }, identidadExplicita?: { documento: string; nombre: string }, nombreRespaldo?: string): void => {
      if (!codigoCuenta) return;
      const prefijoDocumento = prefijoDocumentoEfectivo;
      // Sin documento en su columna, se toma el de la columna alterna (ver
      // `resolverColumnaDocumentoAlterno`): el tercero deja de quedar «Genérico».
      const documentoAlterno = !identidadExplicita && colDocumentoAlterno > 0 && texto(cell(fila, cols.tercero)) === ""
        ? texto(cell(fila, colDocumentoAlterno)) : "";
      if (documentoAlterno) {
        tercerosConDocumentoAlterno++;
        terceroRaw = documentoAlterno;
      }
      const t = normalizarTerceroModulo(identidadExplicita?.documento ?? terceroRaw, { prefijo: prefijoDocumento });
      const nitTercero = identidadExplicita && /[a-z]/i.test(identidadExplicita.documento) ? null : t.nitCanonico;
      // El archivo puede traer el nombre del tercero en su PROPIA columna
      // (separada de la de identificación): es la fuente más confiable, mejor
      // que el resto que `normalizarTerceroModulo` intenta desprender de la
      // celda de documento (que aquí solo trae el número).
      const nombreColumna = cols.nombreTercero ? texto(cell(fila, cols.nombreTercero)) : "";
      // Un documento alfanumérico sin nombre pegado («TCM-0761», «L23000424818») vuelve
      // entero como «nombre»: con respaldo, ese no es el nombre del tercero.
      const nombreDelDocumento = t.nombre && !(nombreRespaldo && /\d/.test(t.nombre) && !/\s/.test(t.nombre)) ? t.nombre : null;
      const nombreTercero = identidadExplicita?.nombre || nombreColumna || nombreDelDocumento || nombreRespaldo || null;
      const identidadTercero = reconocerIdentidadTercero({
        documento: identidadExplicita?.documento ?? (documentoAlterno || (cols.tercero > 0 ? cell(fila, cols.tercero) : terceroRaw)),
        // Sin columna de nombre, manda el nombre pegado al documento (lo separa
        // `reconocerIdentidadTercero`); el respaldo solo cuando el documento no lo trae.
        nombre: identidadExplicita?.nombre ?? (nombreColumna ? cell(fila, cols.nombreTercero ?? 0) : nombreDelDocumento ? null : nombreRespaldo ?? null),
        tipo: cell(fila, cols.tipoDocumentoTercero ?? 0),
        dv: cell(fila, cols.dvTercero ?? 0),
      }, prefijoDocumento);
      if (identidadExplicita && !identidadTercero.numeroDocumento && /^[a-z]+$/i.test(identidadExplicita.documento)) {
        // En este bloque la columna separada identifica al tercero, incluso
        // cuando su código contiene solo letras. Se conserva sin deducir tipo.
        identidadTercero.numeroDocumento = identidadExplicita.documento;
        identidadTercero.observaciones.push("Identificación alfabética del archivo; tipo de documento por revisar.");
      }
      filasTercero.push({
        filaNum,
        codigo: codigoCuenta,
        codigoCrudo: codigoCrudo || null,
        nombreCuenta: nombreCuenta || null,
        nitTercero,
        nombreTercero: nitTercero === null && nombreTercero === null ? "Genérico" : nombreTercero,
        identidadTercero,
        saldoInicial: m.si,
        debitos: m.db,
        creditos: m.cr,
        saldoFinal: m.saldo,
      });
    };

    // Bloque «cuenta sin valores + terceros por nombre + Total al pie»: el tercero se guarda
    // con su nombre (el reporte no trae documento) y no entra como cuenta ni como rótulo.
    const bloqueDelTercero = terceroDeBloqueNombre.get(r);
    if (bloqueDelTercero) {
      filasExcluidas++;
      const cuentaFila = hoja.filas[bloqueDelTercero.filaCuenta] ?? [];
      const nombreCuenta = nombreSinCodigo(texto(cell(cuentaFila, cols.nombre)), bloqueDelTercero.codigo);
      capturarTercero(bloqueDelTercero.codigo, nombreCuenta, "", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 }, { documento: "", nombre: codigoCrudo });
      continue;
    }
    // …y la fila de la cuenta toma la suma de esos terceros (viene sin importes propios).
    const bloqueDeLaCuenta = bloqueNombrePorCuenta.get(r);
    if (bloqueDeLaCuenta) {
      const suma = { si: 0, db: 0, cr: 0, saldo: 0 };
      for (const indice of bloqueDeLaCuenta.filas) {
        const m = montosFila(hoja.filas[indice] ?? []);
        suma.si += m.si; suma.db += m.db; suma.cr += m.cr; suma.saldo += m.saldo;
      }
      const t = bloqueDeLaCuenta.total;
      if (Math.abs(t.si - suma.si) > 1 || Math.abs(t.db - suma.db) > 1 || Math.abs(t.cr - suma.cr) > 1 || Math.abs(t.saldo - suma.saldo) > 1) {
        cuentasNoSumanTotalPie.push(code);
      }
      cuentasConstruidasDesdeTerceros++;
      name = nombreSinCodigo(name, code);
      const mov = elegirMovimiento(suma.si, suma.db, suma.cr, suma.saldo);
      const idx = registrar("movimiento", { si: suma.si, db: mov.db, cr: mov.cr, saldo: suma.saldo });
      (crudasPorCodigo.get(code) ?? crudasPorCodigo.set(code, []).get(code)!).push(idx);
      parciales.push({ code, name: name || code, si: suma.si, db: mov.db, cr: mov.cr, saldo: suma.saldo });
      continue;
    }

    if (heredaCuenta && cuentaHeredada) {
      filasExcluidas++;
      filasDetalleTerceroExcluidas++;
      if (si === null || db === null || cr === null || saldo === null) {
        excepciones.push({ hoja: hoja.nombre, fila: filaNum, campo: "monto", valor: null, regla: "Monto no numérico", accion: "Corregir el importe del tercero en el archivo." });
      } else {
        capturarTercero(cuentaHeredada.codigo, cuentaHeredada.nombre, texto(cell(fila, cols.tercero)), { si, db, cr, saldo });
      }
      registrar("total", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
      continue;
    }

    // En este formato confirmado, el documento y el nombre pueden compartir A.
    // Se separan ANTES de normalizar códigos: los números de «T3 TEXTILES»
    // pertenecen al nombre, y «Genérico» también es una contraparte válida.
    // El documento también puede ser ALFANUMÉRICO (tercero del exterior: «IE6364992H
    // ADOBE SYSTEMS», «EU826015023 ELEGANT THEMES»): token de ≥5 caracteres con algún
    // dígito. Sin esto la fila caía a «totales/secciones», CERRABA el bloque de la cuenta
    // y se perdían todos los terceros que venían después (Karibik 23359501, Aceros Mapa).
    const terceroEmbebido = /^\s*(\d[\d.,-]*|(?=[A-Za-z0-9.\-]*\d)[A-Za-z][A-Za-z0-9.\-]{4,}|gen[eé]rico)\s+(.+)$/i.exec(codigoCrudo);
    const generico = /^gen[eé]rico$/i.test(codigoCrudo);
    if (descartarTerceroNegrita && cuentaNegritaActual && !filaEnNegrita(hoja.negrita?.[r], cols.codigo, cols.nombre)
      && (generico || (terceroEmbebido && !normalizarCodigo(terceroEmbebido[1]).startsWith(cuentaNegritaActual)))) {
      const documento = terceroEmbebido?.[1] ?? "";
      const nombre = terceroEmbebido?.[2].trim() || name || "Genérico";
      filasExcluidas++;
      filasTerceroNegritaExcluidas++;
      capturarTercero(cuentaNegritaActual, nombreCuentaNegritaActual, codigoCrudo,
        { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 },
        { documento: /^gen[eé]rico$/i.test(documento) ? "" : documento, nombre });
      continue;
    }

    // El detalle confirmado conserva la cuenta del bloque y la identidad del
    // tercero por separado. Sus importes no se duplican en el balance por cuenta:
    // el TOTAL del bloque sigue siendo la fuente de ese consolidado.
    if (cuentaPorFilaGuion.has(r) || /^-\d+$/.test(code)) {
      filasExcluidas++;
      const cuenta = cuentaPorFilaGuion.get(r);
      if (cuenta) {
        filasTerceroGuionCapturadas++;
        const documento = codigoCrudo.slice(1);
        capturarTercero(cuenta.codigo, cuenta.nombre, `${documento} ${name}`.trim(), { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 }, { documento, nombre: name });
      }
      registrar("total", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
      continue;
    }
    // Balance por tercero con cuentas EN NEGRITA — detalle con documento
    // ALFANUMÉRICO (activo fijo, factura del exterior: «OTE2003102G1»,
    // «PD-506»): falla el filtro numérico de abajo y, sin este bloque, caería
    // al cajón genérico de "totales/secciones" perdiendo la cuenta padre y los
    // cuatro importes. Se evalúa ANTES del filtro `!esNum` con las mismas
    // garantías que el bloque de detalle numérico (solo dentro de un bloque de
    // cuenta en negrita abierto): exige un NOMBRE no vacío y descarta
    // explícitamente cualquier rótulo TOTAL/SUBTOTAL para no arrastrarlo como
    // tercero ni modificar el cuadre. Sin dígito en el código tampoco captura
    // (evita encabezados de página repetidos, p. ej. "CÓDIGO CONTABLE").
    if (descartarTerceroNegrita && !esNum && cuentaNegritaActual && !filaEnNegrita(hoja.negrita?.[r], cols.codigo, cols.nombre) && name && /\d/.test(codigoCrudo) && !/^\s*(?:sub)?total\b/i.test(codigoCrudo)) {
      filasExcluidas++;
      filasTerceroNegritaExcluidas++;
      capturarTercero(
        cuentaNegritaActual,
        nombreCuentaNegritaActual,
        `${codigoCrudo} ${name}`.trim(),
        { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 },
        { documento: codigoCrudo, nombre: name },
      );
      continue;
    }
    // Red de seguridad del bloque ABIERTO de una cuenta en negrita: una fila sin negrita
    // que no se reconoció como tercero (nombre sin documento, rótulo raro, pie de página)
    // NO cierra el bloque — solo lo cierran otra cuenta en negrita o un rótulo TOTAL. Si
    // trae importes y a la cuenta todavía le falta detalle por explicar (Σ terceros ≠
    // total de la cuenta), es un tercero sin documento; con el bloque ya completo o sin
    // importes se ignora sin perder el contexto.
    if (descartarTerceroNegrita && !esNum && cuentaNegritaActual && !encabezadoRepetido
      && !filaEnNegrita(hoja.negrita?.[r], cols.codigo, cols.nombre)
      && !ROTULO_TOTAL_O_RESULTADO.test(codigoCrudo || name)) {
      filasExcluidas++;
      const m = { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 };
      const conImporte = m.si !== 0 || m.db !== 0 || m.cr !== 0 || m.saldo !== 0;
      if (conImporte && bloqueNegritaIncompleto()) {
        filasTerceroNegritaExcluidas++;
        capturarTercero(cuentaNegritaActual, nombreCuentaNegritaActual, "", m, { documento: "", nombre: `${codigoCrudo} ${name}`.trim() });
      }
      continue;
    }
    // Totales/secciones: código no numérico.
    if (!esNum) {
      if (!encabezadoRepetido) {
        cuentaNegritaActual = "";
        nombreCuentaNegritaActual = "";
      }
      filasExcluidas++;
      registrar("total", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
      continue;
    }
    // Balance por tercero con cuentas EN NEGRITA: la cuenta va en negrita; su detalle por
    // tercero (código `0`/NIT que NO extiende la cuenta) va sin negrita → se DESCARTA (la
    // cuenta ya trae el total consolidado). Doble condición (sin-negrita Y no-extiende) para
    // conservar una hoja real no-negrita que SÍ cuelga por prefijo de un padre en negrita.
    if (descartarTerceroNegrita) {
      if (filaEnNegrita(hoja.negrita?.[r], cols.codigo, cols.nombre)) {
        cuentaNegritaActual = code; // cuenta en negrita → nuevo contexto
        nombreCuentaNegritaActual = name;
        totalCuentaNegritaActual = { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 };
      } else if (cuentaNegritaActual && !code.startsWith(cuentaNegritaActual)) {
        filasExcluidas++;
        filasTerceroNegritaExcluidas++;
        // El código de la fila descartada ES el tercero (NIT/`0`); su nombre lo completa.
        capturarTercero(cuentaNegritaActual, nombreCuentaNegritaActual, `${codigoCrudo} ${name}`.trim(), { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
        continue; // tercero → descartar
      }
    }
    // Cuenta re-listada en otra notación con los mismos importes: ya está contada una vez.
    if (bloques?.repeticiones.has(r)) {
      filasExcluidas++;
      filasRepeticionCuenta++;
      continue;
    }
    // Fila sin documento dentro del detalle de la cuenta («*SIN NOMBRE*»): es un tercero
    // más (sin él los terceros no suman la cuenta) y su importe ya está en la cuenta.
    if (bloques?.tercerosSinDocumento.has(r)) {
      filasExcluidas++;
      filasTerceroSinDocumento++;
      capturarTercero(code, bloques.nombreCuenta.get(code) ?? name, "", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 }, { documento: "", nombre: name });
      continue;
    }
    // Variante jerárquica del balance por terceros: puede haber más de una fila
    // sin tercero para el mismo código (Cuenta + subtotales de dimensiones
    // internas). La señal autoritativa es `reglaDetalle` (p. ej. Cuenta frente a
    // NIT/Auxiliar/Centro): el valor de la celda Tercero no basta, porque el ERP
    // también deja esas dimensiones vacías. Puede haber varias filas Cuenta
    // legítimas para un mismo código, por ejemplo una por sucursal; se conservan
    // todas y solo se excluyen las filas no marcadas. Si no existe ninguna marca,
    // las repeticiones se conservan para no borrar movimientos reales.
    const consolidadasMarcadas = filasConsolidadasMarcadasPorCodigo.get(code) ?? new Set<number>();
    if (tieneColumnaTercero && consolidadasMarcadas.size > 0 && !consolidadasMarcadas.has(r)) {
      filasExcluidas++;
      if (filaEsDetalleTercero(fila, spec, cols)) {
        filasDetalleTerceroExcluidas++;
        // Formato «Cuenta / Cta» marcado por columna («Ampliado» = U): la columna del nombre
        // trae el del TERCERO en su fila; la cuenta se nombra por su fila marcada.
        const nombreCuenta = cuentaReferencia ? texto(cell(hoja.filas[[...consolidadasMarcadas][0]] ?? [], cols.nombre)) : "";
        const nombreRespaldo = nombreCuenta && !cols.nombreTercero && name && !mismoNombre(name, nombreCuenta) ? name : undefined;
        capturarTercero(code, nombreCuenta || name, texto(cell(fila, cols.tercero)), { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 }, undefined, nombreRespaldo);
      } else filasResumenTerceroExcluidas++;
      continue;
    }
    if (omitirDetalleTerceroPorConsolidadoInferido(code, fila)) {
      filasExcluidas++;
      filasDetalleTerceroExcluidas++;
      codigosConsolidadoInferido.add(code);
      // La cuenta se nombra por su fila consolidada. Sin columna para el nombre del
      // tercero, si la del nombre trae otro texto que el de la cuenta, es el del tercero.
      const nombreCuenta = bloques?.nombreCuenta.get(code);
      const nombreRespaldo = nombreCuenta && !cols.nombreTercero && name && !mismoNombre(name, nombreCuenta) ? name : undefined;
      capturarTercero(code, nombreCuenta ?? name, texto(cell(fila, cols.tercero)), { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 }, undefined, nombreRespaldo);
      continue;
    }
    // También la cuenta cuyo detalle es solo un tercero sin documento («*SIN NOMBRE*»):
    // su negrita es la de la cuenta, no la de una agrupadora.
    const consolidadoConDetalleTercero = (codigosConConsolidado.has(code) && codigosConDetalleTercero.has(code))
      || (bloques?.codigos.has(code) ?? false);
    // SAP/otros ERP pueden omitir la fila `Cuenta` cuando un auxiliar termina en
    // saldo neto cero, aunque sus filas NIT sí contengan saldo inicial o rotación
    // débito/crédito. En ausencia de cualquier `Cuenta` marcada para ESE código,
    // las filas NIT son el movimiento autoritativo: se conservan todas y la
    // agregación posterior suma las cuatro columnas sin perder movimientos.
    const detalleTerceroSinCuenta =
      tieneColumnaTercero &&
      consolidadasMarcadas.size === 0 &&
      code.length >= LONGITUD_MIN_IMPUTABLE &&
      filaEsDetalleTercero(fila, spec, cols);
    // ¿Es agrupadora? Con la NEGRITA como marcador (gate 80/80), la negrita manda
    // PERO no anula la evidencia estructural: un padre SIN negrita cuyo saldo ya
    // está CUBIERTO por sus hojas descendientes es agrupadora igual (importarlo
    // doblaría el saldo — el gate tolera hasta 20% de padres sin marcar). En
    // cambio, un padre sin negrita con saldo PROPIO no cubierto por su detalle se
    // conserva como movimiento (rescate del imputable mal-anidado, caso 135510).
    // En balances por tercero, la negrita de la fila consolidada suele significar
    // "subtotal del desglose por tercero", no cuenta padre contable; ahí manda el
    // prefijo (`esHoja`).
    const cubiertoPorHijos = ancestros.has(code) && Math.abs((saldo ?? 0) - (saldoHojasBajo.get(code) ?? 0)) <= 1;
    const esAgrupadora = spec.reglaDetalle.tipo === "movimiento"
      ? false // "Todas son movimiento": lista plana de cuentas imputables, sin agrupadoras.
      : detalleTerceroSinCuenta
        ? false // sin fila Cuenta, el desglose NIT es la única fuente del movimiento
      : usaNegrita && !consolidadoConDetalleTercero
        ? filaEnNegrita(hoja.negrita?.[r], cols.codigo, cols.nombre) || cubiertoPorHijos
        : !esHoja(code, fila, spec, ancestros);
    if (esAgrupadora) {
      filasExcluidas++;
      // Agrupadora con la fila vacía y su total al pie («Total 1105 CAJA»): lleva ese total.
      const totalPie = bloqueNombrePorCuenta.size > 0 && columnasImporte.every((c) => texto(cell(fila, c)) === "")
        ? totalPiePorCodigo.get(code) : undefined;
      registrar("agrupadora", totalPie ?? { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
      continue;
    }

    if (si === null || db === null || cr === null || saldo === null) {
      excepciones.push({ hoja: hoja.nombre, fila: filaNum, campo: "monto", valor: null, regla: "Monto no numérico", accion: "Corregir el valor en el archivo." });
      registrar("descuadre", { si: si ?? 0, db: db ?? 0, cr: cr ?? 0, saldo: saldo ?? 0 });
      continue;
    }
    // Voto de orientación sobre los valores CRUDOS (antes de normalizar): si la
    // fila solo cuadra con débitos y créditos intercambiados, es evidencia de un
    // mapeo de columnas invertido.
    if (validarControl) {
      const directaOk = Math.abs(saldo - (si + db - cr)) <= 1;
      const invertidaOk = Math.abs(saldo - (si - db + cr)) <= 1;
      if (directaOk && invertidaOk) orientacion.ambiguas++;
      else if (directaOk) orientacion.directa++;
      else if (invertidaOk) orientacion.invertida++;
    }
    const mov = elegirMovimiento(si, db, cr, saldo);
    const idx = registrar("movimiento", { si, db: mov.db, cr: mov.cr, saldo });
    // Movimiento que ES una fila de detalle por tercero (celda Tercero con valor):
    // se conserva y se agrega por cuenta más abajo, pero su desglose individual solo
    // sobrevive aquí — se captura para el staging paralelo.
    if (tieneColumnaTercero) {
      const terceroCelda = texto(cell(fila, cols.tercero));
      // Con el tercero en la columna del código y sin nombre de tercero aparte, la «identidad» de
      // la fila es el código de la cuenta: es la cuenta, no un tercero.
      const esLaCuenta = terceroEnColumnaCodigo && !texto(cell(fila, cols.nombreTercero ?? 0));
      if (identidadPresente && esLaCuenta) filasCuentaNoCapturadasComoTercero++;
      else if (identidadPresente) capturarTercero(code, name, terceroCelda, { si, db: mov.db, cr: mov.cr, saldo });
      // El saldo sin tercero se guarda como uno más: sin él, los terceros no suman la cuenta.
      else if (saldoSinTercero.has(code)) capturarTercero(code, name, "", { si, db: mov.db, cr: mov.cr, saldo }, { documento: "", nombre: "Sin tercero" });
    }
    (crudasPorCodigo.get(code) ?? crudasPorCodigo.set(code, []).get(code)!).push(idx);
    parciales.push({
      code,
      name: name || code,
      si, // movimiento del período: firmado si el ERP trae reversas, magnitud si no
      db: mov.db,
      cr: mov.cr,
      saldo,
    });
  }

  // El destino del balance no conserva tercero. Si el archivo trae esa columna,
  // varias filas pueden representar el mismo código; se agregan aunque el modelo
  // no active explícitamente `agregarPorTercero`, para que el borrador coincida
  // con la promoción final (que también agrupa staging por cuenta).
  const agregadas = (spec.agregarPorTercero || tieneColumnaTercero) ? agregarPorCuenta(parciales) : parciales;

  const importReady: CuentaCruda[] = [];
  let filasDescuadre = 0;
  for (const f of agregadas) {
    if (validarControl && !controlConcuerda(f.si, f.db, f.cr, f.saldo)) {
      filasDescuadre++;
      excepciones.push({
        hoja: hoja.nombre,
        fila: null,
        campo: "saldo",
        valor: `${f.code}: SI ${f.si} + D ${f.db} − C ${f.cr} ≠ ${f.saldo}`,
        regla: "Descuadre (SALDO ≠ SALDO_INICIAL + DÉBITOS − CRÉDITOS)",
        accion: ACCION_CONTROL_POR_CUENTA,
      });
      // Queda fuera de `importReady`, pero NO del balance: `reclasificarHuerfanas` rescata
      // la hoja «descuadre» como movimiento al preparar el borrador y al cargarlo, y entra
      // con su saldo final. El borrador la señala con «No cuadra su control».
      for (const idx of crudasPorCodigo.get(f.code) ?? []) filasCrudas[idx].tipoFila = "descuadre";
      continue;
    }
    importReady.push({ code: f.code, name: f.name, prevBalance: f.si, balance: f.saldo, debitos: f.db, creditos: f.cr });
  }

  // Subtotales DUPLICADOS: una cuenta de 6 díg cuyas 4 columnas coinciden EXACTO
  // con una subcuenta de 8 díg del mismo grupo (el ERP mal-numeró el detalle). Se
  // re-clasifica como agrupadora y NO se importa: su detalle ya lleva el valor.
  const dupSubtotales = marcarSubtotalesDuplicados(
    filasCrudas.filter((f) => f.tipoFila === "movimiento"),
    filasCrudas.filter((f) => f.tipoFila === "agrupadora"),
  );
  if (dupSubtotales.size > 0) {
    const codigosDup = new Set<string>();
    for (const f of dupSubtotales) { f.tipoFila = "agrupadora"; codigosDup.add(f.codigo); }
    for (let i = importReady.length - 1; i >= 0; i--) {
      if (codigosDup.has(importReady[i].code)) importReady.splice(i, 1);
    }
  }

  // Códigos REPETIDOS (encabezado + línea de movimiento con el mismo código): la
  // repetición pasa a movimiento y se agrega a lo importable (si no, su saldo se
  // pierde). Su ecuación de control se valida como cualquier fila.
  for (const f of reclasificarRepetidos(filasCrudas)) {
    if (!validarControl || controlConcuerda(f.saldoInicial, f.debitos, f.creditos, f.saldoFinal)) {
      importReady.push({ code: f.codigo, name: f.nombre, prevBalance: f.saldoInicial, balance: f.saldoFinal, debitos: f.debitos, creditos: f.creditos });
    } else {
      f.tipoFila = "descuadre";
    }
  }

  // Cuadre OBLIGATORIO contra el gran total del archivo, sobre lo que
  // EFECTIVAMENTE se importa/persiste (importReady, ya sin las filas de descuadre
  // de control): así "cuadra" garantiza que lo guardado coincide con TOTALES, no
  // un conjunto distinto al persistido.
  // Σ firmada (no `|x|`): así una reversión (débito neto negativo) resta del lado
  // correcto y la partida doble Σdéb = Σcré cuadra igual que en el archivo origen.
  const sumaDebitos = importReady.reduce((s, f) => s + (f.debitos ?? 0), 0);
  const sumaCreditos = importReady.reduce((s, f) => s + (f.creditos ?? 0), 0);
  const cuadre = construirCuadre(detectarTotales(hoja, spec), sumaDebitos, sumaCreditos);
  if (filasDetalleTerceroExcluidas > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasDetalleTerceroExcluidas} fila(s)`,
      regla: "Detalle por tercero omitido por fila consolidada",
      accion: "Se usó la fila consolidada sin tercero del mismo código para evitar doble conteo.",
    });
  }
  if (filasRepeticionCuenta > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "codigo",
      valor: `${filasRepeticionCuenta} fila(s)`,
      regla: REGLA_CUENTA_REPETIDA_OTRA_NOTACION,
      accion: "La cuenta venía dos veces con los mismos importes (p. ej. 11050501 y 1105-05-01) antes de sus terceros; se contó una sola vez.",
    });
  }
  if (filasTerceroSinDocumento > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasTerceroSinDocumento} fila(s)`,
      regla: REGLA_TERCERO_SIN_DOCUMENTO,
      accion: "Filas sin NIT dentro del detalle de una cuenta (p. ej. «*SIN NOMBRE*»): se guardaron como tercero sin documento y no se sumaron otra vez a la cuenta. Con ellas, los terceros suman el total de cada cuenta.",
    });
  }
  if (saldoSinTercero.size > 0) {
    const cuentas = [...saldoSinTercero];
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${cuentas.length} cuenta(s): ${cuentas.slice(0, 15).join(", ")}${cuentas.length > 15 ? "…" : ""}`,
      regla: REGLA_SALDO_SIN_TERCERO,
      accion: "La fila sin NIT (o con NIT «0») de estas cuentas no es su total, es el saldo que no tiene tercero: se sumó con los demás terceros. Así cuadra el archivo. No hay que corregir nada.",
    });
  }
  if (cuentasConstruidasDesdeTerceros > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${cuentasConstruidasDesdeTerceros} cuenta(s)`,
      regla: REGLA_CUENTA_CONSTRUIDA_DESDE_TERCEROS,
      accion: "La fila de cada cuenta venía sin importes, con sus terceros debajo y el total al pie: el saldo de la cuenta es la suma de sus terceros, que se guardaron por nombre (el archivo no trae documento).",
    });
  }
  if (cuentasNoSumanTotalPie.length > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "saldo",
      valor: `${cuentasNoSumanTotalPie.length} cuenta(s): ${cuentasNoSumanTotalPie.slice(0, 15).join(", ")}${cuentasNoSumanTotalPie.length > 15 ? "…" : ""}`,
      regla: REGLA_TERCEROS_NO_SUMAN_TOTAL_PIE,
      accion: "Se cargó la suma de los terceros; el renglón «Total» de esas cuentas trae otro valor. Revisar el archivo.",
    });
  }
  // Formato «Cuenta / Cta»: la fila de la cuenta manda; si sus terceros suman otra cosa (un
  // «NIT CIERRE» o la propia empresa en GAF), se avisa con las cuentas para revisarlas.
  // Igual con la fila consolidada sin tercero sobre su detalle (LABORATORIO MARIA SALOME:
  // la línea de la DIAN en 13551505 no está en el total de la cuenta): manda la cuenta.
  if ((cuentaReferencia || codigosConsolidadoInferido.size > 0) && filasTercero.length > 0) {
    const sumas = new Map<string, { si: number; db: number; cr: number; saldo: number }>();
    for (const t of filasTercero) {
      if (!cuentaReferencia && !codigosConsolidadoInferido.has(t.codigo)) continue;
      const s = sumas.get(t.codigo) ?? { si: 0, db: 0, cr: 0, saldo: 0 };
      s.si += t.saldoInicial; s.db += t.debitos; s.cr += t.creditos; s.saldo += t.saldoFinal;
      sumas.set(t.codigo, s);
    }
    const cuentaDe = new Map<string, FilaCruda>();
    for (const f of filasCrudas) if (f.codigo && !cuentaDe.has(f.codigo)) cuentaDe.set(f.codigo, f);
    const noSuman: string[] = [];
    for (const [codigo, s] of sumas) {
      const c = cuentaDe.get(codigo);
      if (c && (Math.abs(c.saldoInicial - s.si) > 1 || Math.abs(c.debitos - s.db) > 1 || Math.abs(c.creditos - s.cr) > 1 || Math.abs(c.saldoFinal - s.saldo) > 1)) noSuman.push(codigo);
    }
    if (noSuman.length > 0) {
      excepciones.push({
        hoja: hoja.nombre,
        fila: null,
        campo: "tercero",
        valor: `${noSuman.length} cuenta(s): ${noSuman.slice(0, 15).join(", ")}${noSuman.length > 15 ? "…" : ""}`,
        regla: REGLA_TERCEROS_NO_SUMAN_CUENTA,
        accion: "Se cargó el saldo de la fila de la cuenta; sus terceros suman otro valor. Revisar el detalle por tercero de esas cuentas en el archivo.",
      });
    }
  }
  if (filasDetalleBajoTotalTercero > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasDetalleBajoTotalTercero} fila(s)`,
      regla: "Detalle omitido bajo el total de su tercero",
      accion: "Cada tercero traía un renglón de total y renglones de desglose; se conservó solo el total para no duplicar.",
    });
  }
  if (filasResumenTerceroExcluidas > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasResumenTerceroExcluidas} fila(s)`,
      regla: "Resumen por tercero omitido por fila consolidada",
      accion: "Se conservó la fila o filas Cuenta marcadas por la estructura del archivo para evitar sumar varias jerarquías del reporte.",
    });
  }
  if (filasTerceroNegritaExcluidas > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasTerceroNegritaExcluidas} fila(s)`,
      regla: "Detalle por tercero descartado (sin negrita)",
      accion: "Balance abierto por tercero: se conservaron solo las cuentas en negrita (que ya traen el total consolidado) y se descartó el detalle por tercero.",
    });
  }
  if (tercerosConDocumentoAlterno > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: spec.primeraFilaDatos,
      campo: "tercero",
      valor: `${tercerosConDocumentoAlterno} fila(s)`,
      regla: "Documento del tercero tomado de una columna alterna",
      accion: `La columna del tercero venía vacía en esas filas; el documento se tomó de la columna ${colDocumentoAlterno}, que repite el mismo documento en el resto del archivo.`,
    });
  }
  if (letrasPegadasDetectadas && filasTercero.length > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: spec.primeraFilaDatos,
      campo: "tercero",
      valor: null,
      regla: "Letras pegadas al documento del tercero retiradas",
      accion: "La columna del tercero trae letras pegadas al número (p. ej. «C1065880120»); se retiraron para reconocer el documento. El valor original se conserva en la identidad del tercero.",
    });
  }
  if (filasCuentaNoCapturadasComoTercero > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasCuentaNoCapturadasComoTercero} fila(s)`,
      regla: "Columna del tercero igual a la del código",
      accion: "La estructura toma el tercero de la columna del código: las filas de cuenta no se guardaron como tercero de sí mismas (repetían el total de la cuenta). Revisa la columna del tercero en el editor de estructura.",
    });
  }
  if (filasTerceroGuionCapturadas > 0) {
    excepciones.push({
      hoja: hoja.nombre,
      fila: null,
      campo: "tercero",
      valor: `${filasTerceroGuionCapturadas} fila(s)`,
      regla: "Detalle por tercero capturado (código con guion inicial)",
      accion: "Se conservaron las identificaciones y valores de terceros en bloques cerrados por el total de su cuenta; el consolidado contable no cambia.",
    });
  }

  // Conteos por la clasificación FINAL de las filas (refleja la negrita y las
  // reclasificaciones), por código único. Una cuenta que quedó como movimiento no
  // se cuenta también como agrupadora.
  const codigosMovimiento = new Set(filasCrudas.filter((f) => f.tipoFila === "movimiento").map((f) => f.codigo));
  const codigosAgrupadora = new Set(filasCrudas.filter((f) => f.tipoFila === "agrupadora" && !codigosMovimiento.has(f.codigo)).map((f) => f.codigo));

  return {
    // Respeta como hojas los imputables de nivel alto ya clasificados (código
    // repetido/desacople) que el filtro por prefijo de `calcularBalance` descartaría.
    importReady: conForzarHoja(importReady),
    filasCrudas,
    ...(filasTercero.length > 0 ? { filasTercero } : {}),
    excepciones,
    resumen: {
      filasLeidas,
      filasExcluidas,
      filasImportables: importReady.length,
      filasDescuadre,
      cuentasMovimiento: codigosMovimiento.size,
      cuentasAgrupadoras: codigosAgrupadora.size,
      nit: cabecera.nit,
      periodoInicial: cabecera.periodoInicial,
      periodoFinal: cabecera.periodoFinal,
      estandar: cabecera.estandar,
      convencionCredito: spec.signoCredito,
    },
    cabecera,
    cuadre,
    ...(validarControl ? { orientacionControl: orientacion } : {}),
  };
}

// ---------------- Ruta directa (PDF/texto → filas del modelo) ----------------

export function validarDirecta(extr: ExtraccionDirecta, params: ParamsExtraccion): ResultadoTransform {
  const excepciones: Excepcion[] = [...extr.excepciones];
  const cabecera = resolverCabecera({ ...extr }, params);

  if (!extr.importable) {
    return {
      importReady: [],
      filasCrudas: [],
      excepciones: [...excepciones, { hoja: null, fila: null, campo: null, valor: null, regla: REGLA_ARCHIVO_NO_IMPORTABLE, accion: extr.motivoNoImportable ?? ACCION_RESPALDO_NO_IMPORTABLE }],
      resumen: resumenVacio(cabecera, "firmado"),
      cabecera,
      cuadre: CUADRE_NO_APLICA,
    };
  }

  // Misma detección de jerarquía por prefijo que la ruta tabular: descarta las
  // cuentas padre que el modelo haya devuelto junto a sus auxiliares.
  const codigos = extr.filas.map((f) => normalizarCodigo(f.cuenta)).filter((c) => /^\d+$/.test(c));
  const ancestros = prefijosDe(codigos);
  const base: FilaParcial[] = [];
  const filasCrudas: FilaCruda[] = [];
  const crudasPorCodigo = new Map<string, number[]>();
  extr.filas.forEach((f, i) => {
    const code = normalizarCodigo(f.cuenta);
    const esNum = /^\d+$/.test(code);
    const mov = elegirMovimiento(f.saldoInicial ?? 0, f.debitos ?? 0, f.creditos ?? 0, f.saldo ?? 0);
    const esMovimiento = esNum && code.length >= LONGITUD_MIN_IMPUTABLE && !ancestros.has(code);
    const tipoFila: TipoFila = !esNum ? "total" : esMovimiento ? "movimiento" : "agrupadora";
    filasCrudas.push({
      hoja: null,
      filaNum: i + 1,
      codigoCrudo: f.cuenta,
      codigo: esNum ? code : "",
      nombre: f.nombre || code || f.cuenta,
      nivel: esNum ? code.length : null,
      tipoFila,
      saldoInicial: f.saldoInicial ?? 0,
      debitos: mov.db,
      creditos: mov.cr,
      saldoFinal: f.saldo ?? 0,
    });
    if (esMovimiento) {
      const idx = filasCrudas.length - 1;
      (crudasPorCodigo.get(code) ?? crudasPorCodigo.set(code, []).get(code)!).push(idx);
      base.push({ code, name: f.nombre || code, si: f.saldoInicial ?? 0, db: mov.db, cr: mov.cr, saldo: f.saldo ?? 0 });
    }
  });
  const filasLeidas = extr.filas.length;
  const filasExcluidas = filasLeidas - base.length;
  const { movimiento, agrupadoras } = contarJerarquia(codigos, ancestros);
  const agregadas = extr.agregarPorTercero ? agregarPorCuenta(base) : base;

  const importReady: CuentaCruda[] = [];
  let filasDescuadre = 0;
  for (const f of agregadas) {
    // En PDF solo validamos si hay movimientos informados.
    const hayMov = f.db !== 0 || f.cr !== 0 || f.si !== 0;
    if (hayMov && !controlConcuerda(f.si, f.db, f.cr, f.saldo)) {
      filasDescuadre++;
      excepciones.push({ hoja: null, fila: null, campo: "saldo", valor: `${f.code}`, regla: "Descuadre (SALDO ≠ SALDO_INICIAL + DÉBITOS − CRÉDITOS)", accion: ACCION_CONTROL_POR_CUENTA });
      for (const idx of crudasPorCodigo.get(f.code) ?? []) filasCrudas[idx].tipoFila = "descuadre";
      continue;
    }
    importReady.push({ code: f.code, name: f.name, prevBalance: f.si, balance: f.saldo, debitos: f.db, creditos: f.cr });
  }

  return {
    // Respeta como hojas los imputables de nivel alto ya clasificados (código
    // repetido/desacople) que el filtro por prefijo de `calcularBalance` descartaría.
    importReady: conForzarHoja(importReady),
    filasCrudas,
    excepciones,
    resumen: {
      filasLeidas,
      filasExcluidas,
      filasImportables: importReady.length,
      filasDescuadre,
      cuentasMovimiento: movimiento,
      cuentasAgrupadoras: agrupadoras,
      nit: cabecera.nit,
      periodoInicial: cabecera.periodoInicial,
      periodoFinal: cabecera.periodoFinal,
      estandar: cabecera.estandar,
      convencionCredito: "firmado",
    },
    cabecera,
    // La extracción directa de PDF no expone una fila TOTALES fiable: el cuadre
    // queda a la validación interna por partida doble (no bloquea).
    cuadre: CUADRE_NO_APLICA,
  };
}

// ---------------- Auxiliares ----------------

// Mínimo de bloques «total + detalle» que cuadran para detectarlo SOLO («auto»).
const MIN_BLOQUES_TOTAL_TERCERO = 20;

/** Omite el desglose de un total de tercero. La columna Centro de costo aporta
 * evidencia estructural (total vacío seguido de centros informados). Sin ella,
 * exige igualdad de los cuatro importes y, en modo auto, un patrón dominante. */
export function detectarDetalleBajoTotalTercero(
  hoja: GridHoja, spec: MappingSpec, cols: MappingSpec["columnas"], excepciones: Excepcion[] = [],
): Set<number> {
  const omitir = new Set<number>();
  const modo = normalizarSubtotalesTercero(spec.subtotalesTercero);
  if ((cols.tercero <= 0 && !cols.nombreTercero) || modo === "tercero_totalizado") return omitir;
  const usadas = new Set(Object.values(cols).flat().filter((v): v is number => typeof v === "number"));
  const centros = (hoja.filas[spec.filaEncabezado - 1] ?? []).flatMap((v, i) =>
    !usadas.has(i + 1) && /^centro\s*(?:de\s*)?costos?$/i.test(texto(v)) ? [i + 1] : []);
  const colCentro = centros.length === 1 ? centros[0] : 0;
  const centro = (r: number) => texto(cell(hoja.filas[r] ?? [], colCentro));
  type Importes = [number, number, number, number];
  const importes = (fila: CeldaCruda[]): Importes | null => {
    const si = cols.saldoInicial > 0 ? normalizarMonto(cell(fila, cols.saldoInicial)) : 0;
    const db = cols.debitos > 0 ? normalizarMonto(cell(fila, cols.debitos)) : 0;
    const cr = cols.creditos > 0 ? normalizarMonto(cell(fila, cols.creditos)) : 0;
    if (si === null || db === null || cr === null) return null;
    const sf = leerSaldoFinal(fila, cols, si, db, cr);
    return sf === null ? null : [si, db, cr, sf];
  };
  const colAlterna = resolverColumnaDocumentoAlterno(spec, hoja, cols);
  const bloques: number[][] = [];
  let actual: number[] = [];
  let clave = "";
  const cerrar = () => { if (actual.length) bloques.push(actual); actual = []; clave = ""; };
  for (let r = spec.primeraFilaDatos - 1; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const code = normalizarCodigo(celdaCodigo(fila, cols));
    if (!/^\d+$/.test(code) || !tieneIdentidadTercero(fila, cols)) { cerrar(); continue; }
    // Con columna alterna del documento, ESA identifica al tercero: el total puede venir
    // sin código de socio de negocio (y con otra razón social) y sus asientos con él.
    const documentoAlterno = colAlterna > 0 ? texto(cell(fila, colAlterna)) : "";
    const k = JSON.stringify(documentoAlterno ? [code, documentoAlterno] : [code, texto(cell(fila, cols.tercero)), texto(cell(fila, cols.nombreTercero ?? 0))]);
    // Un nuevo total sin centro abre otro bloque, incluso para la misma identidad.
    if (k !== clave || (colCentro > 0 && !centro(r))) { cerrar(); clave = k; }
    actual.push(r);
  }
  cerrar();
  const aritmeticos: number[][] = [];
  const asientos: number[][] = [];
  const estructurales: { filas: number[]; cuadra: boolean; diferencia: string }[] = [];
  for (const b of bloques) {
    if (b.length < 2) continue;
    const valores = b.map(r => importes(hoja.filas[r] ?? []));
    const total = valores[0];
    if (!total) continue; // Un total inválido nunca autoriza descartar el detalle.
    const detalle = valores.slice(1);
    const suma = detalle.reduce<Importes>((s, d) => d ? [s[0] + d[0], s[1] + d[1], s[2] + d[2], s[3] + d[3]] : s, [0, 0, 0, 0]);
    const cuadra = detalle.every(d => d !== null) && total.every((v, i) => Math.abs(v - suma[i]) <= 0.5);
    if (colCentro > 0) {
      // Dos centros independientes no son total + detalle aunque sumen igual.
      if (centro(b[0]) || !b.slice(1).every(r => centro(r))) continue;
      estructurales.push({ filas: b, cuadra,
        diferencia: detalle.some(d => d === null) ? "El desglose contiene importes no numéricos" : `Diferencias SI/D/C/SF: ${total.map((v, i) => (v - suma[i]).toFixed(2)).join(" / ")}`,
      });
    } else if (cuadra) aritmeticos.push(b);
    if (colCentro > 0) continue;
    // Total del tercero + sus ASIENTOS (SAP «BC terceros» con el detalle de documentos):
    // los renglones de abajo solo traen débito/crédito — sin saldo inicial — y suman el
    // movimiento del total. No cuadran en las cuatro columnas (los saldos son del total),
    // pero capturarlos como terceros DUPLICA débitos y créditos de la cuenta.
    // (Un bloque que además cuadra en las cuatro columnas —tercero que abre y cierra en
    // cero— cuenta igual como evidencia de este patrón.)
    if (detalle.every(d => d !== null && d[0] === 0)
      && (total[1] !== 0 || total[2] !== 0)
      // Cada asiento viene redondeado por su cuenta: la tolerancia crece con su número.
      && Math.abs(total[1] - suma[1]) <= 0.5 * detalle.length && Math.abs(total[2] - suma[2]) <= 0.5 * detalle.length) asientos.push(b);
  }
  const conDetalle = bloques.filter(b => b.length >= 2).length;
  if (modo === "total_mas_detalle" || (asientos.length >= MIN_BLOQUES_TOTAL_TERCERO && asientos.length / conDetalle >= 0.8)) {
    for (const b of asientos) for (const r of b.slice(1)) omitir.add(r);
  }
  // Un centro vacío también puede ser un movimiento sin asignar. En auto,
  // confirma el patrón en el archivo antes de tratarlo como total autoritativo.
  const confirmados = estructurales.filter(b => b.cuadra).length;
  const aplicarEstructura = modo === "total_mas_detalle"
    || (confirmados >= MIN_BLOQUES_TOTAL_TERCERO && confirmados / bloques.length >= 0.8);
  if (aplicarEstructura) for (const b of estructurales) {
    for (const r of b.filas.slice(1)) omitir.add(r);
    if (!b.cuadra) excepciones.push({
      hoja: hoja.nombre, fila: b.filas[0] + 1, campo: "tercero", valor: b.diferencia,
      regla: "Desglose por centro de costo no coincide con el total del tercero",
      accion: "Se conserva el total del tercero una sola vez. Revisar la diferencia en el archivo original.",
    });
  }
  const aplicar = modo === "total_mas_detalle"
    || (aritmeticos.length >= MIN_BLOQUES_TOTAL_TERCERO && aritmeticos.length / bloques.length >= 0.8);
  if (aplicar) for (const b of aritmeticos) for (const r of b.slice(1)) omitir.add(r);
  return omitir;
}

function esEncabezadoRepetido(fila: CeldaCruda[], encabezado: CeldaCruda[]): boolean {
  const rotulos = encabezado.map((v, i) => ({ valor: texto(v).toLocaleLowerCase("es"), i })).filter(v => v.valor);
  return rotulos.length >= 2 && rotulos.every(v => texto(fila[v.i]).toLocaleLowerCase("es") === v.valor);
}

/** La celda trae exactamente ese código (sin espacios ni puntos de formato). */
function repiteCodigo(celda: CeldaCruda, codigo: string): boolean {
  return codigo !== "" && texto(celda).replace(/[\s.]/g, "") === codigo;
}

// Un «0» no identifica a nadie: hay ERP que llenan NIT y tercero con 0 en la fila de la
// CUENTA (LABORATORIO MARIA SALOME). Tomarlo por tercero escondía el consolidado y se
// sumaban la cuenta y sus terceros. Con nombre («0 GENERAL») sigue siendo un tercero.
const celdaIdentifica = (c: CeldaCruda): boolean => {
  const t = texto(c);
  return t !== "" && t !== "0";
};

function tieneIdentidadTercero(fila: CeldaCruda[], cols: MappingSpec["columnas"]): boolean {
  return celdaIdentifica(cell(fila, cols.tercero)) || celdaIdentifica(cell(fila, cols.nombreTercero ?? 0));
}

function cell(fila: CeldaCruda[], col1: number | null): CeldaCruda {
  if (col1 == null || col1 < 1) return null; // 0/negativo = columna ausente
  return fila[col1 - 1] ?? null;
}

// Valor CRUDO del código PUC de una fila. Normalmente una sola columna (`cols.codigo`),
// pero algunos ERP (SIIGO «Balance de prueba auxiliares») lo traen FRAGMENTADO en varias
// columnas de jerarquía (GRUPO|CUENTA|SUBCUENTA|AUXILIAR|SUBAUXILIAR). Si `codigoFragmentos`
// trae índices, se CONCATENAN sus celdas en ese orden (`11`+`05`+`10`+`01` → `11051001`).
// Los tramos bajo el grupo son de 2 díg en el PUC: si el ERP los exportó como número (perdió
// el cero a la izquierda, `5` en vez de `05`) se re-completan. La entrega como cadena la
// consumen igual `normalizarCodigo` y `texto`; sin fragmentos devuelve la celda original.
function celdaCodigo(fila: CeldaCruda[], cols: MappingSpec["columnas"]): CeldaCruda {
  // La IA a veces expresa «sin fragmentos» como `[0]` (generaliza el 0=ausente de
  // los campos escalares al arreglo): un índice <1 no es columna → se descarta.
  const frag = cols.codigoFragmentos?.filter((c) => c >= 1);
  if (!frag || frag.length === 0) return cell(fila, cols.codigo);
  let out = "";
  for (let i = 0; i < frag.length; i++) {
    const t = texto(cell(fila, frag[i])).replace(/[\s.]/g, "");
    if (t === "") continue;
    out += i > 0 && /^\d$/.test(t) ? "0" + t : t; // completa el tramo de 2 díg
  }
  return out;
}

// Una fila "en negrita" (marca de agrupadora del ERP) = su código o su nombre en
// negrita. `negritaFila` viene de la ingesta Excel, alineada 0-based con la fila.
function filaEnNegrita(negritaFila: boolean[] | undefined, codigoCol: number | null, nombreCol: number | null): boolean {
  const cn = (col: number | null) => col != null && col >= 1 && negritaFila?.[col - 1] === true;
  return cn(nombreCol) || cn(codigoCol);
}

/**
 * Conjunto de prefijos PROPIOS de todos los códigos. Un código que aparece aquí
 * es AGRUPADORA (es prefijo de otro más largo → tiene hijos); si no aparece, es
 * HOJA (movimiento real: nadie cuelga de él). Mismo criterio que la detección de
 * hojas de `calcular.ts`, pero aplicado YA en la selección de filas.
 */
function prefijosDe(codigos: Iterable<string>): Set<string> {
  const prefijos = new Set<string>();
  for (const code of codigos) {
    for (let i = 1; i < code.length; i++) prefijos.add(code.slice(0, i));
  }
  return prefijos;
}

/**
 * ¿La fila es una cuenta de MOVIMIENTO (hoja)? Base estructural: código de ≥6
 * dígitos (nivel imputable del PUC) que NO sea prefijo de otro. Si el archivo
 * trae una columna marcadora de imputable, esta REFINA la base (no la sustituye):
 * nunca se importa una cuenta con hijos en el archivo aunque la marca la señale,
 * para no doble-contar una agrupadora marcada por error.
 */
function esHoja(code: string, fila: CeldaCruda[], spec: MappingSpec, ancestros: Set<string>): boolean {
  const estructural = code.length >= LONGITUD_MIN_IMPUTABLE && !ancestros.has(code);
  if (spec.reglaDetalle.tipo === "columna" && spec.reglaDetalle.columna != null) {
    const esperado = (spec.reglaDetalle.valor ?? "").trim();
    if (esperado) return filaCoincideReglaDetalle(fila, spec) && estructural;
  }
  return estructural;
}

/** La fila coincide exactamente con el marcador estructural declarado por el
 * mapping (p. ej. columna Rompimiento = Cuenta). Se comparte entre la selección
 * de hojas y la deduplicación segura de reportes abiertos por tercero. */
function filaCoincideReglaDetalle(fila: CeldaCruda[], spec: MappingSpec): boolean {
  if (spec.reglaDetalle.tipo !== "columna" || spec.reglaDetalle.columna == null) return false;
  const esperado = (spec.reglaDetalle.valor ?? "").toLocaleLowerCase("es").trim();
  if (!esperado) return false;
  return texto(cell(fila, spec.reglaDetalle.columna)).toLocaleLowerCase("es") === esperado;
}

/**
 * Reconoce una fila del desglose por tercero. La columna de tercero puede venir
 * vacía en una fila NIT legítima, por eso también se usa la etiqueta estructural
 * del reporte (`NIT`, `Tercero` o `Detalle`). No interpreta como detalle otros
 * rompimientos jerárquicos (`Cta Nivel`, `Auxiliar`, `Centro`, etc.).
 */
function filaEsDetalleTercero(
  fila: CeldaCruda[],
  spec: MappingSpec,
  cols: MappingSpec["columnas"],
): boolean {
  if (cols.tercero <= 0 && !cols.nombreTercero) return false;
  if (tieneIdentidadTercero(fila, cols)) return true;
  if (spec.reglaDetalle.tipo !== "columna" || spec.reglaDetalle.columna == null) return false;
  const marcador = texto(cell(fila, spec.reglaDetalle.columna))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
  return /^(?:nit|tercero|detalle(?: por tercero)?)$/.test(marcador);
}

// Mínimo de filas con código numérico "saltadas" para corregir `primeraFilaDatos`:
// evita que un NIT o un dato suelto del encabezado dispare el ajuste.
const MIN_FILAS_SALTADAS_AJUSTE = 3;

/**
 * Guardia DETERMINISTA de `primeraFilaDatos`: si entre el encabezado y la
 * primera fila de datos declarada quedaron 3+ filas con código de cuenta
 * numérico, el spec está corrido (encabezado partido que confundió al modelo, o
 * un perfil guardado ante un layout desplazado) y esas filas de datos reales se
 * perderían. Devuelve la primera fila con código numérico de ese rango; si no
 * hay evidencia suficiente, la original.
 */
export function ajustarPrimeraFilaDatos(hoja: GridHoja, spec: MappingSpec): number {
  const desde = Math.max(spec.filaEncabezado + 1, 1);
  const hasta = spec.primeraFilaDatos - 1;
  if (hasta < desde || spec.columnas.codigo <= 0) return spec.primeraFilaDatos;
  let primera = 0;
  let saltadas = 0;
  for (let f = desde; f <= hasta; f++) {
    const code = normalizarCodigo(cell(hoja.filas[f - 1] ?? [], spec.columnas.codigo));
    if (!/^\d+$/.test(code)) continue;
    saltadas++;
    if (primera === 0) primera = f;
  }
  return saltadas >= MIN_FILAS_SALTADAS_AJUSTE ? primera : spec.primeraFilaDatos;
}

/** Cuenta hojas (movimiento) vs. agrupadoras entre los códigos numéricos únicos. */
function contarJerarquia(codigos: Iterable<string>, ancestros: Set<string>): { movimiento: number; agrupadoras: number } {
  let movimiento = 0;
  let agrupadoras = 0;
  for (const code of new Set(codigos)) {
    if (code.length >= LONGITUD_MIN_IMPUTABLE && !ancestros.has(code)) movimiento++;
    else agrupadoras++;
  }
  return { movimiento, agrupadoras };
}

/**
 * Busca la fila del GRAN TOTAL del archivo para cuadrar contra ella. La señal
 * definitoria es que el gran total de un balance de prueba **cuadra**: la suma de
 * débitos ≈ la suma de créditos (partida doble). Por eso una candidata válida
 * debe: tener código NO imputable, un rótulo con "total"† que NO sea un subtotal
 * por sección (TOTAL ACTIVOS, PASIVOS, INGRESOS…, plural/acentos incluidos), y
 * traer AMBOS lados (débito>0 y crédito>0) con `|débito − crédito|` dentro del 1 %.
 * Entre las válidas toma la de mayor magnitud (el gran total ≥ cualquier
 * subtotal). Esto descarta los subtotales de una sola sección y las filas
 * narrativas/ruido con la palabra "total". Si no halla ninguna válida (o falta
 * alguna columna de movimiento) devuelve no detectado y NO se bloquea el cargue
 * (queda la validación interna por partida doble).
 * † también "sumas iguales", el rótulo clásico del cuadre contable.
 */
function detectarTotales(hoja: GridHoja, spec: MappingSpec): { detectado: boolean; debitos: number; creditos: number } {
  const cols = spec.columnas;
  if (cols.debitos < 1 || cols.creditos < 1) return { detectado: false, debitos: 0, creditos: 0 };
  let mejor: { debitos: number; creditos: number; mag: number } | null = null;
  for (let r = Math.max(spec.primeraFilaDatos - 1, 0); r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const code = normalizarCodigo(celdaCodigo(fila, cols));
    if (/^\d+$/.test(code)) continue; // una fila con código imputable no es la de totales
    const rotulo = fila.map((c) => texto(c)).join(" ").toLowerCase();
    if (!/\btotal(es)?\b|sumas?\s+iguales|gran\s+total/.test(rotulo)) continue;
    // Excluye los SUBTOTALES por sección/clase (en singular y plural, con o sin
    // acentos): solo el GRAN total del reporte cuadra contra todas las hojas.
    if (/\b(activos?|pasivos?|patrimonios?|ingresos?|gastos?|costos?|[oó]rdenes?|orden|resultados?|corrientes?|clases?|grupos?)\b/.test(rotulo)) continue;
    const d = Math.abs(normalizarMonto(cell(fila, cols.debitos)) ?? 0);
    const c = Math.abs(normalizarMonto(cell(fila, cols.creditos)) ?? 0);
    if (d <= 0 || c <= 0) continue; // el gran total tiene AMBOS lados informados
    if (Math.abs(d - c) > Math.max(1, Math.max(d, c) * 0.01)) continue; // … y cuadra (Σdéb ≈ Σcré)
    const mag = d + c;
    if (!mejor || mag > mejor.mag) mejor = { debitos: d, creditos: c, mag };
  }
  return mejor ? { detectado: true, debitos: mejor.debitos, creditos: mejor.creditos } : { detectado: false, debitos: 0, creditos: 0 };
}

/** Arma el resultado del cuadre con tolerancia max(1 COP, 0.5% del total). Puro:
 *  lo reusa la Server Action para RE-evaluar el cuadre en el servidor sobre las
 *  cuentas validadas (no se confía en el veredicto del payload del cliente). */
export function construirCuadre(totales: { detectado: boolean; debitos: number; creditos: number }, sumaDebitos: number, sumaCreditos: number): CuadreTotales {
  const toleranciaDebitos = Math.max(1, Math.abs(totales.debitos) * 0.005);
  const toleranciaCreditos = Math.max(1, Math.abs(totales.creditos) * 0.005);
  const diferenciaDebitos = sumaDebitos - totales.debitos;
  const diferenciaCreditos = sumaCreditos - totales.creditos;
  const cuadra = totales.detectado && Math.abs(diferenciaDebitos) <= toleranciaDebitos && Math.abs(diferenciaCreditos) <= toleranciaCreditos;
  // Partida doble de los movimientos: Σ débitos = Σ créditos, EXACTO (1 COP por
  // redondeo, sin %). No depende de la fila TOTALES del archivo.
  const diferenciaPartidaDoble = sumaDebitos - sumaCreditos;
  const partidaDobleCuadra = Math.abs(diferenciaPartidaDoble) <= 1;
  return {
    detectado: totales.detectado,
    totalDebitos: totales.debitos,
    totalCreditos: totales.creditos,
    sumaDebitos,
    sumaCreditos,
    diferenciaDebitos,
    diferenciaCreditos,
    toleranciaDebitos,
    toleranciaCreditos,
    cuadra,
    diferenciaPartidaDoble,
    partidaDobleCuadra,
  };
}

function leerSaldoFinal(fila: CeldaCruda[], cols: MappingSpec["columnas"], si: number, db: number, cr: number): number | null {
  if (cols.saldoFinal > 0) return normalizarMonto(cell(fila, cols.saldoFinal));
  if (cols.saldoFinalDebito > 0 || cols.saldoFinalCredito > 0) {
    const d = cols.saldoFinalDebito > 0 ? normalizarMonto(cell(fila, cols.saldoFinalDebito)) : 0;
    const c = cols.saldoFinalCredito > 0 ? normalizarMonto(cell(fila, cols.saldoFinalCredito)) : 0;
    if (d === null || c === null) return null;
    return d - c;
  }
  return si + Math.abs(db) - Math.abs(cr); // sin columna de saldo final: se computa con los movimientos en magnitud (igual que el control)
}

function agregarPorCuenta(filas: FilaParcial[]): FilaParcial[] {
  const m = new Map<string, FilaParcial>();
  for (const f of filas) {
    const k = f.code;
    const prev = m.get(k);
    if (!prev) m.set(k, { ...f });
    else {
      prev.si += f.si;
      prev.db += f.db;
      prev.cr += f.cr;
      prev.saldo += f.saldo;
      if (!prev.name && f.name) prev.name = f.name;
    }
  }
  return [...m.values()];
}

function resumenVacio(cabecera: Cabecera, conv: "firmado" | "magnitud"): ResumenAuditoria {
  return {
    filasLeidas: 0,
    filasExcluidas: 0,
    filasImportables: 0,
    filasDescuadre: 0,
    cuentasMovimiento: 0,
    cuentasAgrupadoras: 0,
    nit: cabecera.nit,
    periodoInicial: cabecera.periodoInicial,
    periodoFinal: cabecera.periodoFinal,
    estandar: cabecera.estandar,
    convencionCredito: conv,
  };
}
