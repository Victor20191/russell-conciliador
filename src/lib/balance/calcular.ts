// ============================================================
// Cálculo PURO del balance de comprobación (sin BD, sin Excel).
//
// A partir de las cuentas crudas de un archivo (código, nombre, saldo
// anterior y saldo final) y del plan de cuentas estándar (346 cuentas
// de 6 dígitos), produce los agregados que consumen las pantallas de
// Balance: `sums`, `breakdown` (por grupo PUC), `validations` y los
// contadores de mapeo. Es determinista y testeable en memoria
// (`calcular.test.ts`); la persistencia y el versionado viven en la
// promoción oficial del borrador (`persistirCargue`).
// ============================================================
import { fmt } from "@/lib/format";
import { cruzaClaseContable } from "./clase-contable";
import { esPendienteCodigo, resolverMapeoCliente } from "./mapeo-cliente-config";
import { esSaldoContrarioAccionable, nivelDiferencia, UMBRALES_ALERTAS_DEFECTO, type NivelDiferencia, type UmbralesAlertas } from "./umbrales-alertas";

// ---- Tipos de entrada ----
// `debitos`/`creditos` son los movimientos del período (normalmente magnitud
// positiva, pero firmados si el ERP reporta reversas como neto negativo);
// opcionales porque algunos balances solo traen saldos.
// `forzarHoja`: la cuenta es imputable AUNQUE su código sea prefijo de otra del
// conjunto (el caller ya la clasificó como movimiento — p. ej. el borrador marcó
// una cuenta de 4 díg como movimiento y sus "hijos" por código son hermanos). Evita
// que el filtro de hojas por prefijo de `calcularBalance` la descarte.
export type CuentaCruda = { code: string; name: string; prevBalance: number; balance: number; debitos?: number; creditos?: number; forzarHoja?: boolean };
// El plan estándar puede llegar «rico» (con descripciones) para el segundo
// barrido por coincidencia; los campos descriptivos son opcionales.
export type CuentaEstandar = {
  code: string;
  nature: string;
  critical: boolean;
  name?: string;
  russellAccount?: string | null;
  possibleAccounts?: string | null;
  includes?: string | null;
  categoryType?: string | null;
};

// ---- Tipos de salida (coinciden con el JSON que renderiza el detalle) ----
export type Sums = { activo: number; pasivo: number; patrimonio: number; ingresos: number; gastos: number; costos: number; utilidad: number };
// `info`: se muestra pero no es alerta (no cuenta en la pestaña, la nota del cargue ni el estado).
export type Validation = { id: string; rule: string; status: "ok" | "warn" | "info"; detail: string; count?: number };
export type BreakdownItem = { code: string; name: string; balance: number; prevBalance: number; variation: number | null; std: string | null; coincidencia: number | null; mapped: boolean; critical: boolean; nature: string; saldoOk: boolean; debe?: number; haber?: number };
export type BreakdownGroup = { code: string; name: string; balance: number; prevBalance: number; variation: number | null; mapped: boolean; critical: boolean; nature: string; saldoOk: boolean; items: BreakdownItem[]; debe?: number; haber?: number };

export type ResultadoBalance = {
  sums: Sums;
  validations: Validation[];
  breakdown: BreakdownGroup[];
  balanced: boolean; // Gate 2: |A − P − Patrimonio − Resultado| por debajo del umbral «descuadre» (no es alerta)
  diffCuadre: number; // = A − P − Patrimonio − Resultado (Σ saldos firmados, clases 1–7)
  movimientosCuadran: boolean; // Gate 1: |Σdébitos − Σcréditos| por debajo del umbral «descuadre» (no es alerta)
  diffMov: number; // = Σdébitos − Σcréditos del período
  totalDebe: number; // Σ débitos del período (sobre el detalle YA depurado; = base de diffMov)
  totalHaber: number; // Σ créditos del período (sobre el detalle YA depurado; = base de diffMov)
  totalRows: number;
  mapped: number;
  unmapped: number;
  critical: number;
  // Convención de signo DETECTADA en el archivo al calcular. Solo la fija
  // `calcularBalance`; `reconstruirBalance` la deja indefinida porque sobre el
  // detalle persistido (ya firmado) la convención de origen no se conoce.
  convencionSigno?: ConvencionSignoDetectada;
  // Correctoras (naturaleza distinta a la de su clase) que conservaron el signo del
  // archivo por la convención relativa a la clase. 0 en cualquier otra convención.
  correctorasConservadas?: number;
  // Factor de signo que se aplicó a CADA cuenta (por `cuenta8`): +1 conservada, −1
  // invertida. Es la misma decisión de `aSigno`, expuesta para que la captura por
  // tercero firme los saldos de cada tercero igual que quedó su cuenta en el detalle
  // oficial — de lo contrario el visor y los cruces comparan firmado contra crudo.
  signoAplicado?: ReadonlyMap<string, 1 | -1>;
};

export type ConvencionSignoDetectada = "firmado" | "magnitud" | "relativo_clase";

// Margen absoluto (COP) de FÁBRICA para el cruce de los totales por clase contra los del archivo y
// la tolerancia por defecto de las reubicaciones. Los dos gates contables del cargue —débitos =
// créditos (Gate 1) y A − P = Patrimonio + Resultado (Gate 2)— NO lo usan: desde el 20/Oct/2026
// los decide el umbral «Diferencias y descuadres del balance» (`descuadre`, /config/parametros,
// fábrica $2.000, inclusive), con `nivelDiferencia`: el balance se promueve igual, pero queda
// marcado CUADRADO solo si ninguna de las dos identidades alcanza el umbral.
export const MARGEN_CUADRE = 1000;

// Validación contable del BORRADOR (paso 1): compara los totales de Activo /
// Pasivo / Patrimonio CALCULADOS del detalle contra los que TRAE el archivo (si
// vienen), y verifica la ecuación A = Pasivo + Patrimonio + Resultado. Todo en
// magnitudes (sin signo) y con margen ±MARGEN_CUADRE. Los `*Archivo`/`*Cuadra`
// por clase son null cuando el archivo no trae ese total (solo hay calculado).
export type ValidacionContable = {
  // Calculado del detalle de movimiento (magnitudes naturales por clase).
  activo: number;
  pasivo: number;
  patrimonio: number;
  ingresos: number;
  gastos: number;
  costos: number;
  resultado: number; // ingresos − gastos − costos
  // Totales que trae el archivo (filas clase 1/2/3 y 4/5/6+7), en magnitud; null si ausentes.
  activoArchivo: number | null;
  pasivoArchivo: number | null;
  patrimonioArchivo: number | null;
  ingresosArchivo: number | null;
  gastosArchivo: number | null;
  costosArchivo: number | null;
  resultadoArchivo: number | null; // = |ingresos| − |gastos| − |costos| del archivo (firmado)
  // Validación 1 — ecuación contable A = P + Patrimonio + Resultado.
  ecuacionDiff: number; // = activo − pasivo − patrimonio − resultado
  ecuacionCuadra: boolean; // |ecuacionDiff| por debajo del umbral «descuadre» (no es alerta)
  // Validación 2 — archivo vs detalle por clase (|archivo| − calculado).
  activoDiff: number | null;
  activoCuadra: boolean | null;
  pasivoDiff: number | null;
  pasivoCuadra: boolean | null;
  patrimonioDiff: number | null;
  patrimonioCuadra: boolean | null;
  ingresosDiff: number | null;
  ingresosCuadra: boolean | null;
  gastosDiff: number | null;
  gastosCuadra: boolean | null;
  costosDiff: number | null;
  costosCuadra: boolean | null;
  resultadoDiff: number | null; // = resultadoArchivo − resultado calculado (firmado, sin abs)
  resultadoCuadra: boolean | null;
};

/**
 * Construye la validación contable del borrador a partir del balance calculado y
 * los totales A/P/Patrimonio que trae el archivo (en magnitud). Pura y testeable.
 * La comparación archivo↔detalle usa `Math.abs` en AMBOS lados para ser agnóstica a
 * la convención de signo (firmado vs magnitud) del reporte: así un patrimonio en
 * DÉFICIT o una pérdida (calculado negativo) cruza cuando su magnitud coincide con
 * el archivo, en vez de reportar el doble por la diferencia de signo.
 */
export function construirValidacionContable(
  calc: ResultadoBalance,
  totalesArchivo: {
    activo: number | null; pasivo: number | null; patrimonio: number | null;
    ingresos?: number | null; gastos?: number | null; costos?: number | null;
  },
): ValidacionContable {
  const s = calc.sums;
  const mag = (v: number | null | undefined) => (v == null ? null : Math.abs(v));
  const cmp = (arch: number | null | undefined, calculado: number): { diff: number | null; cuadra: boolean | null } => {
    if (arch == null) return { diff: null, cuadra: null };
    const diff = Math.abs(arch) - Math.abs(calculado);
    return { diff, cuadra: Math.abs(diff) <= MARGEN_CUADRE };
  };
  const a = cmp(totalesArchivo.activo, s.activo);
  const p = cmp(totalesArchivo.pasivo, s.pasivo);
  const pat = cmp(totalesArchivo.patrimonio, s.patrimonio);
  const ing = cmp(totalesArchivo.ingresos, s.ingresos);
  const gas = cmp(totalesArchivo.gastos, s.gastos);
  const cos = cmp(totalesArchivo.costos, s.costos);
  // Resultado del archivo = |ingresos| − |gastos| − |costos| (mismo cálculo que la
  // utilidad calculada). Solo si el archivo trae las tres clases. Sin `abs` en el
  // diff: el resultado puede ser negativo (pérdida) y debe compararse con signo.
  const ingA = mag(totalesArchivo.ingresos);
  const gasA = mag(totalesArchivo.gastos);
  const cosA = mag(totalesArchivo.costos);
  const resultadoArchivo = ingA != null && gasA != null && cosA != null ? ingA - gasA - cosA : null;
  const resDiff = resultadoArchivo == null ? null : resultadoArchivo - s.utilidad;
  return {
    activo: s.activo,
    pasivo: s.pasivo,
    patrimonio: s.patrimonio,
    ingresos: s.ingresos,
    gastos: s.gastos,
    costos: s.costos,
    resultado: s.utilidad,
    activoArchivo: mag(totalesArchivo.activo),
    pasivoArchivo: mag(totalesArchivo.pasivo),
    patrimonioArchivo: mag(totalesArchivo.patrimonio),
    ingresosArchivo: ingA,
    gastosArchivo: gasA,
    costosArchivo: cosA,
    resultadoArchivo,
    ecuacionDiff: calc.diffCuadre,
    ecuacionCuadra: calc.balanced,
    activoDiff: a.diff,
    activoCuadra: a.cuadra,
    pasivoDiff: p.diff,
    pasivoCuadra: p.cuadra,
    patrimonioDiff: pat.diff,
    patrimonioCuadra: pat.cuadra,
    ingresosDiff: ing.diff,
    ingresosCuadra: ing.cuadra,
    gastosDiff: gas.diff,
    gastosCuadra: gas.cuadra,
    costosDiff: cos.diff,
    costosCuadra: cos.cuadra,
    resultadoDiff: resDiff,
    resultadoCuadra: resDiff == null ? null : Math.abs(resDiff) <= MARGEN_CUADRE,
  };
}

// Nombres de los grupos del PUC colombiano (Decreto 2650) — el plan
// estándar solo trae cuentas de 6 dígitos, así que los nombres de grupo
// (2 dígitos) se aportan como referencia. Fallback: "Grupo NN".
export const GRUPOS_PUC: Record<string, string> = {
  // Clase 1 · Activo
  "11": "Disponible", "12": "Inversiones", "13": "Deudores", "14": "Inventarios",
  "15": "Propiedades, planta y equipo", "16": "Intangibles", "17": "Diferidos",
  "18": "Otros activos", "19": "Valorizaciones",
  // Clase 2 · Pasivo
  "21": "Obligaciones financieras", "22": "Proveedores", "23": "Cuentas por pagar",
  "24": "Impuestos, gravámenes y tasas", "25": "Obligaciones laborales",
  "26": "Pasivos estimados y provisiones", "27": "Diferidos", "28": "Otros pasivos",
  "29": "Bonos y papeles comerciales",
  // Clase 3 · Patrimonio
  "31": "Capital social", "32": "Superávit de capital", "33": "Reservas",
  "34": "Revalorización del patrimonio", "35": "Dividendos o participaciones decretados",
  "36": "Resultados del ejercicio", "37": "Resultados de ejercicios anteriores",
  "38": "Superávit por valorizaciones",
  // Clase 4 · Ingresos
  "41": "Operacionales", "42": "No operacionales", "47": "Ajustes por inflación",
  // Clase 5 · Gastos
  "51": "Operacionales de administración", "52": "Operacionales de ventas",
  "53": "No operacionales", "54": "Impuesto de renta y complementarios",
  "59": "Ganancias y pérdidas",
  // Clase 6 · Costos de ventas
  "61": "Costo de ventas y prestación de servicios", "62": "Compras",
  // Clase 7 · Costos de producción
  "71": "Materia prima", "72": "Mano de obra directa", "73": "Costos indirectos",
  "74": "Contratos de servicios",
};

const CODIGO_SIN_CLASIFICAR = "99";

/** Naturaleza esperada por CLASE (primer dígito): D=débito, C=crédito. */
export function claseNatura(code: string): "D" | "C" | "-" {
  const c = code.charAt(0);
  if (c === "1" || c === "5" || c === "6" || c === "7" || c === "8") return "D";
  if (c === "2" || c === "3" || c === "4" || c === "9") return "C";
  return "-";
}

/** ¿El signo del saldo concuerda con la naturaleza? (0 siempre concuerda). */
function saldoConcuerda(balance: number, nature: string): boolean {
  if (balance === 0) return true;
  if (nature === "D") return balance > 0;
  if (nature === "C") return balance < 0;
  return true;
}

/** Variación porcentual vs período anterior; null si no hay base (saldo anterior 0). */
function variacion(prev: number, balance: number): number | null {
  if (prev === 0) return null;
  return Math.round(((balance - prev) / Math.abs(prev)) * 1000) / 10;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const fmtDiferencia = (valor: number): string => fmt(Math.abs(valor) < 0.005 ? 0 : valor);

/** Cola del texto de V1/V5: nada si cuadra en cero; si no, si es informativa o alerta frente al umbral. */
function textoNivelDiferencia(nivel: NivelDiferencia, umbrales: UmbralesAlertas): string {
  if (nivel === "cero") return "";
  return nivel === "informativa"
    ? ` (diferencia informativa: menor a ${fmt(umbrales.descuadre)})`
    : ` (desde ${fmt(umbrales.descuadre)} es alerta)`;
}

/**
 * Normaliza un código de cuenta a su forma canónica de clave: dígitos sin
 * espacios ni puntos de miles. Replica la limpieza de `normalizarCodigo` de la
 * ingesta (módulo puro, sin dependencia inversa) para que la consolidación y la
 * descomposición PUC sean robustas ante códigos sin pre-normalizar.
 */
export function limpiarCodigo(code: string): string {
  // Quita espacios/puntos y el SUFIJO ALFABÉTICO final que algunos ERP agregan a
  // cuentas inactivas/variantes (INAC, A, AS…): `236550INAC` → `236550`. Así la
  // cuenta con sufijo se normaliza a su código base y consolida con él (los PUC
  // colombianos son numéricos, por lo que cualquier letra al final es un sufijo).
  // Si al quitar el sufijo el código quedara vacío (código todo-letras), se
  // conserva el original limpio para no perder la fila.
  const limpio = (code ?? "").replace(/[\s.]/g, "").trim();
  const sinSufijo = limpio.replace(/[A-Za-z]+$/, "");
  return sinSufijo.length > 0 ? sinSufijo : limpio;
}

// ---- Segundo barrido: coincidencia por descripción ----
// Umbral mínimo de similitud (0..1) para aceptar un match por descripción.
export const UMBRAL_DESCRIPCION = 0.55;
const STOPWORDS = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "por", "para", "a", "con", "o", "u", "e", "su", "sus"]);

/** Normaliza texto: minúsculas, sin acentos, sin puntuación, espacios colapsados. */
export function normalizarTexto(s: string): string {
  // NFD separa los acentos en marcas combinantes; `[^a-z0-9\s]` las elimina
  // (junto con la puntuación), dejando solo letras/dígitos ASCII y espacios.
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): Set<string> {
  return new Set(normalizarTexto(s).split(" ").filter((t) => t && !STOPWORDS.has(t)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

// Plan estándar pre-tokenizado para el barrido por descripción: se construye
// una sola vez por cargue, evitando re-tokenizar las ~346 cuentas del plan por
// cada cuenta del cliente sin mapear.
export type CuentaPlanTokenizada = { code: string; clase: string; frasesTok: Set<string>[]; frasesNorm: string[] };

/** Pre-tokeniza el plan (nombre + cuenta Russell + cuentas posibles) una vez. */
export function tokenizarPlan(estandar: CuentaEstandar[]): CuentaPlanTokenizada[] {
  return estandar.map((s) => {
    const frases: string[] = [];
    if (s.name) frases.push(s.name);
    if (s.russellAccount) frases.push(s.russellAccount);
    if (s.possibleAccounts) frases.push(...s.possibleAccounts.split(","));
    return { code: s.code, clase: s.code.charAt(0), frasesTok: frases.map((f) => tokens(f)), frasesNorm: frases.map((f) => normalizarTexto(f)) };
  });
}

/**
 * Mejor cuenta estándar para el nombre de una cuenta del cliente, comparando por
 * descripción (nombre + cuenta Russell + cuentas posibles) dentro de la MISMA
 * clase PUC (primer dígito). Recibe el plan YA tokenizado. Devuelve `{ code, score }` (0..1) o null.
 */
export function mejorPorDescripcion(nombre: string, clase: string, plan: CuentaPlanTokenizada[]): { code: string; score: number } | null {
  const q = tokens(nombre);
  if (q.size === 0) return null;
  const qNorm = normalizarTexto(nombre);
  let best: { code: string; score: number } | null = null;
  for (const s of plan) {
    if (s.clase !== clase) continue; // restringe a la misma clase
    let local = 0;
    for (let i = 0; i < s.frasesTok.length; i++) {
      const score = s.frasesNorm[i] === qNorm ? 1 : jaccard(q, s.frasesTok[i]);
      if (score > local) local = score;
    }
    if (!best || local > best.score) best = { code: s.code, score: local };
  }
  return best;
}

export type MapeoCuenta = { std: string | null; coincidencia: number | null; mapped: boolean };

/**
 * Mapea una cuenta del cliente al plan estándar: 1) exacto por prefijo de 6
 * dígitos (coincidencia 100); 2) si falla y hay descripciones, por similitud de
 * texto (coincidencia = score%) si supera el umbral. El tercer barrido (IA) se
 * inyecta aparte vía `override` en `calcularBalance`.
 */
export function mapearCuenta(code: string, name: string, stdByCode: Map<string, CuentaEstandar>, estandar: CuentaEstandar[], hayDescripcion: boolean, planTok?: CuentaPlanTokenizada[]): MapeoCuenta {
  const key = code.length >= 6 ? code.slice(0, 6) : null;
  if (key && stdByCode.get(key)) return { std: key, coincidencia: 100, mapped: true };
  if (hayDescripcion) {
    const plan = planTok ?? tokenizarPlan(estandar); // construido aparte por `calcularBalance`; perezoso para llamadas sueltas/tests
    const m = mejorPorDescripcion(name, code.charAt(0), plan);
    if (m && m.score >= UMBRAL_DESCRIPCION) return { std: m.code, coincidencia: Math.round(m.score * 100), mapped: true };
  }
  return { std: null, coincidencia: null, mapped: false };
}

/**
 * Consolida cuentas crudas con el MISMO código en una sola fila: suma saldos
 * (anterior/final) y movimientos (débitos/créditos), conserva el primer nombre y
 * el orden de aparición. Un archivo que trae la misma cuenta repetida (o que la
 * IA extrae dos veces) no debe producir detalle duplicado al persistir. La clave
 * de agrupación es el código `trim`-eado (también se normaliza el `code` de salida).
 */
export function consolidarPorCodigo(cuentas: CuentaCruda[]): CuentaCruda[] {
  const porCodigo = new Map<string, CuentaCruda>();
  for (const c of cuentas) {
    const key = limpiarCodigo(c.code);
    const prev = porCodigo.get(key);
    if (!prev) {
      porCodigo.set(key, { ...c, code: key });
      continue;
    }
    prev.prevBalance += c.prevBalance;
    prev.balance += c.balance;
    if (c.debitos != null) prev.debitos = (prev.debitos ?? 0) + c.debitos;
    if (c.creditos != null) prev.creditos = (prev.creditos ?? 0) + c.creditos;
    if (c.forzarHoja) prev.forzarHoja = true;
  }
  return [...porCodigo.values()];
}

/**
 * Marca como HOJA FORZADA las cuentas cuyo código es prefijo ESTRICTO de otra del
 * conjunto. Se aplica a un conjunto de imputables YA clasificado (el borrador/la
 * extracción): así `calcularBalance` no descarta por su filtro de prefijo una
 * cuenta que el ERP codificó a un nivel alto pero es realmente imputable (p. ej.
 * `1105 CAJA GENERAL` junto a `110505`/`110510`, que son sus hermanos, no sus
 * hijos). NO cambia montos; solo agrega el flag.
 */
export function conForzarHoja(cuentas: CuentaCruda[]): CuentaCruda[] {
  // O(n·L): el conjunto de prefijos estrictos de todos los códigos responde en O(1)
  // «¿este código es prefijo de otro más largo?» (con 50k+ filas, el par código×código
  // congelaba el navegador).
  const prefijos = new Set<string>();
  for (const { code } of cuentas) {
    for (let i = 1; i < code.length; i++) prefijos.add(code.slice(0, i));
  }
  return cuentas.map((c) => (c.code.length > 0 && prefijos.has(c.code) ? { ...c, forzarHoja: true } : c));
}

/**
 * Quita "padres redundantes" en archivos cuya jerarquía NO anida por prefijo: el
 * ERP agrupa por estructura/indentación con códigos HERMANOS (p. ej. el padre
 * `221005 PROVEEDORES INTERNACIONALES` y su único hijo `221006 …USD`, con el MISMO
 * saldo). La detección por prefijo no los ve como padre/hijo y cargaría AMBOS →
 * duplica el monto. Regla determinista y conservadora: dentro del MISMO grupo de 4
 * díg, si dos cuentas tienen montos IDÉNTICOS y NO triviales (no todo en 0) y el
 * nombre de una es prefijo del de la otra, la de nombre más corto (el encabezado)
 * se descarta y se conserva el detalle. Solo aplica a montos idénticos, así que es
 * casi imposible que afecte a cuentas genuinamente distintas.
 */
/**
 * ¿El texto que distingue a dos cuentas con el mismo saldo DESCRIBE (encabezado vs detalle:
 * «PROVEEDORES INTERNACIONALES» → «… USD») o solo ENUMERA hermanas («BASE RAPIDAN» → «… 2»,
 * «… N°2», «… No. 3», «… #4», «… (2)», «… II»)? Una enumeración trae letras («N°», «No»,
 * romanos) pero no describe: tratarla como descriptor descartaba una cuenta real (TKT-71:
 * «CAJA GENERAL BASE RAPIDAN ITAGUI» y «… N°2», 200.000 cada una).
 */
export function esSufijoDescriptor(sufijo: string): boolean {
  const s = sufijo.trim();
  if (!/[a-záéíóúüñ]/i.test(s)) return false;
  const enumeracion = /^[-.,:;(\[]*\s*(?:(?:N[°ºo]?|NO|NRO|NUM|NUMERO|NÚMERO)\.?\s*|#\s*)?(?:\d+|[IVX]{1,4})\s*[)\]]?\.?$/i;
  return !enumeracion.test(s);
}

export function quitarPadresRedundantes(cuentas: CuentaCruda[]): CuentaCruda[] {
  const norm = (s: string) => (s ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  const trivial = (c: CuentaCruda) => c.prevBalance === 0 && c.balance === 0 && (c.debitos ?? 0) === 0 && (c.creditos ?? 0) === 0;
  // Firma: mismo grupo de 4 díg + montos idénticos.
  const firma = (c: CuentaCruda) => `${c.code.slice(0, 4)}|${c.prevBalance}|${c.balance}|${c.debitos ?? 0}|${c.creditos ?? 0}`;
  const grupos = new Map<string, CuentaCruda[]>();
  for (const c of cuentas) {
    if (trivial(c)) continue; // los de monto 0 no se deduplican (muchos coinciden)
    const k = firma(c);
    (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(c);
  }
  const descartar = new Set<CuentaCruda>();
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    for (const a of g) {
      for (const b of g) {
        if (a === b) continue;
        const na = norm(a.name);
        const nb = norm(b.name);
        // `a` (encabezado) es prefijo de `b` (detalle más específico) → se descarta `a`.
        // PERO el sufijo que los distingue debe ser un DESCRIPTOR (con letras), no
        // una mera enumeración: "BASE RAPIDAN" vs "BASE RAPIDAN 2" son cuentas
        // HERMANAS distintas (mismo saldo por coincidencia), no encabezado/detalle,
        // y NO deben deduplicarse. "PROVEEDORES INTERNACIONALES" vs "… USD" sí.
        if (na.length > 0 && nb.length > na.length && nb.startsWith(na) && esSufijoDescriptor(nb.slice(na.length))) {
          descartar.add(a);
        }
      }
    }
  }
  return descartar.size === 0 ? cuentas : cuentas.filter((c) => !descartar.has(c));
}

/**
 * Calcula los agregados del balance. `cuentas` son las filas crudas del
 * Excel; `estandar` el plan de cuentas (6 dígitos, con descripciones opcionales).
 * Mapeo en cascada: 1) exacto por prefijo de 6 dígitos; 2) por descripción si el
 * plan trae `possibleAccounts`/`name`; 3) IA, inyectada vía `override`
 * (code de cliente → cuenta estándar) desde la Server Action.
 *
 * `umbrales` es la parametrización vigente de alertas (/config/parametros); solo
 * afecta a las VALIDACIONES (cuántos saldos contrarios son accionables), no a
 * las sumas. El default de fábrica está para las pruebas: en runtime debe llegar
 * el valor resuelto con `getUmbralesAlertas()`.
 */
export function calcularBalance(
  cuentas: CuentaCruda[],
  estandar: CuentaEstandar[],
  override?: Map<string, { std: string | null; coincidencia: number | null }>,
  planTok?: CuentaPlanTokenizada[],
  // Configuración de mapeo GUARDADA del cliente (claves: cuenta de 6 dígitos para
  // la regla del grupo y código exacto para las excepciones por cuenta). Tiene
  // PRIORIDAD sobre la cascada: lo que ya se parametrizó no se recalcula.
  configCliente?: Map<string, { std: string | null; coincidencia: number | null }>,
  umbrales: UmbralesAlertas = UMBRALES_ALERTAS_DEFECTO,
  // Códigos (grupo de 6 díg. o cuenta exacta) marcados «Pendiente por Asignar»
  // en `cuentas_cliente`. Tienen PRIORIDAD sobre toda la cascada —incluida la
  // config guardada, que nunca los contiene porque su estándar es null—: se
  // fuerza `std = null` y NO se intenta mapear, para que el marcador sea
  // STICKY entre cargas (ver `esPendienteCodigo`).
  pendientes?: Set<string>,
): ResultadoBalance {
  const stdByCode = new Map(estandar.map((s) => [s.code, s]));
  const hayDescripcion = estandar.some((s) => s.possibleAccounts || s.name);
  // Plan pre-tokenizado para el barrido por descripción: se calcula una vez (o
  // se recibe ya construido para no repetirlo entre la pasada determinista y la
  // pasada con override de IA — ver `persistirCargue`).
  const plan = hayDescripcion ? (planTok ?? tokenizarPlan(estandar)) : [];

  // 0) Consolida cuentas repetidas (mismo código) ANTES del filtro de hojas:
  //    una cuenta partida en varias filas se fusiona sumando saldos/movimientos.
  const consolidadas = consolidarPorCodigo(cuentas);

  // 1) Hojas: cuentas que no son prefijo de otra (evita doble conteo de
  //    filas de resumen como clase/grupo/cuenta cuando el archivo las trae).
  //    O(n·L): se marcan los prefijos propios de cada código como "ancestros";
  //    una cuenta es hoja si su código no es ancestro de ninguna otra.
  const ancestros = new Set<string>();
  for (const { code } of consolidadas) {
    for (let i = 1; i < code.length; i++) ancestros.add(code.slice(0, i));
  }
  // Hojas por prefijo + guard para jerarquías de código hermano (padre/hijo con
  // mismo saldo) que el prefijo no detecta. `forzarHoja` respeta las cuentas que el
  // caller ya clasificó como imputables aunque su código sea prefijo de otra.
  const hojas = quitarPadresRedundantes(consolidadas.filter((c) => c.forzarHoja || !ancestros.has(c.code)));

  // 2) Mapeo en cascada: config guardada del cliente → exacto → descripción →
  //    override IA. La config manda sobre todo lo demás; dentro de ella gana la
  //    excepción de la cuenta exacta sobre la regla de su grupo de 6 díg.
  const mapeadas = hojas.map((c) => {
    let mp: MapeoCuenta;
    if (esPendienteCodigo(pendientes, c.code)) {
      // Marcador «Pendiente por Asignar»: se salta la cascada por completo,
      // incluida la IA. La cuenta queda sin estándar hasta que alguien la
      // asigne o quite el marcador.
      mp = { std: null, coincidencia: null, mapped: false };
    } else {
      const cfg = resolverMapeoCliente(configCliente, c.code);
      if (cfg?.std) {
        mp = { std: cfg.std, coincidencia: cfg.coincidencia, mapped: true };
      } else {
        mp = mapearCuenta(c.code, c.name, stdByCode, estandar, hayDescripcion, plan);
        if (!mp.mapped) {
          const ov = override?.get(c.code);
          if (ov?.std) mp = { std: ov.std, coincidencia: ov.coincidencia, mapped: true };
        }
      }
    }
    const ref = mp.std ? stdByCode.get(mp.std) : undefined;
    return {
      ...c,
      std: mp.std,
      coincidencia: mp.coincidencia,
      mapped: mp.mapped,
      nature: ref ? ref.nature : claseNatura(c.code),
      critical: ref ? ref.critical : false,
    };
  });

  // 3) Convención de signos. Internamente se usa "firmado": débito +, crédito −
  //    (las cuentas de crédito quedan negativas). Si el archivo trae magnitudes
  //    (todo positivo), las cuentas de naturaleza crédito aparecen en positivo:
  //    se detecta y se normalizan invirtiendo su signo.
  //
  //    Nivel 1 (partida doble): se prueban las convenciones sobre las clases
  //    de balance (1–7; se excluyen 8/9, igual que el cuadre de `agregarDetalle`)
  //    y se elige la que cuadre mejor (|Σ saldos firmados| menor). Es infalible
  //    cuando el archivo cuadra o casi cuadra: uno YA firmado da Σ≈0 sin flip;
  //    uno en magnitudes da Σ≈0 con flip.
  //
  //    El flip se prueba de DOS formas: por la naturaleza de la cuenta estándar y
  //    por la de la clase de la cuenta del CLIENTE. La primera depende de la
  //    homologación, que al confirmar todavía puede traer errores: en la
  //    Corporación del Oriente Antioqueño (balance 424) una cuenta del pasivo
  //    homologada a una de naturaleza débito descuadró esa prueba, ganó «firmado»
  //    y el balance quedó en firme con pasivo, patrimonio e ingresos en positivo,
  //    aunque el archivo cuadraba. La segunda no depende de la homologación.
  //    Nivel 2 (respaldo, solo si el nivel 1 empata o no aporta información):
  //    se decide por MAGNITUD ACUMULADA de las cuentas crédito, NO por conteo
  //    de filas — un conteo deja que muchas cuentas pequeñas en saldo
  //    contrario le "ganen la votación" a pocas cuentas grandes bien firmadas
  //    (caso real: balance por tercero con decenas de auxiliares en saldo
  //    contrario menor frente a unas pocas cuentas grandes).
  const creditos = mapeadas.filter((m) => m.nature === "C");
  const paraCuadreSigno = mapeadas.filter((m) => m.code.charAt(0) !== "8" && m.code.charAt(0) !== "9");
  const descuadreInvirtiendo = (esCredito: (m: { code: string; nature: string }) => boolean) =>
    Math.abs(sum(paraCuadreSigno.map((m) => (esCredito(m) ? -m.balance : m.balance))));
  const sinFlip = descuadreInvirtiendo(() => false);
  const flipPorCuenta = descuadreInvirtiendo((m) => m.nature === "C");
  const flipPorClase = descuadreInvirtiendo((m) => claseNatura(m.code) === "C");
  const EPS = 0.01; // margen de redondeo (centavos)
  let flip = false;
  if (creditos.length > 0) {
    const conFlip = Math.min(flipPorCuenta, flipPorClase);
    if (Math.abs(sinFlip - conFlip) > EPS) {
      flip = conFlip < sinFlip;
    } else {
      const magPositiva = sum(creditos.filter((m) => m.balance > 0).map((m) => Math.abs(m.balance)));
      const magNegativa = sum(creditos.filter((m) => m.balance < 0).map((m) => Math.abs(m.balance)));
      flip = magPositiva > magNegativa;
    }
  }

  // Tercera convención: signo RELATIVO A LA CLASE (World Office). Cada saldo viene
  // con signo según SUME o RESTE al total de su clase: pasivos, patrimonio e
  // ingresos en positivo (igual que en magnitud), pero una CORRECTORA —cuenta cuya
  // naturaleza difiere de la de su clase, p. ej. depreciación acumulada: clase 1
  // débito, naturaleza crédito— llega YA firmada en negativo, porque resta del
  // activo. El flip por naturaleza de la cuenta la invertiría de más: en FUNDACIÓN
  // INFANTIL SANTIAGO CORAZÓN las tres depreciaciones (−240.594.668) pasaron a
  // positivo y el activo quedó inflado en exactamente el doble (481.189.336)
  // frente al total que declara el propio archivo.
  //
  // Se detecta SOLO con flip (el archivo ya se leyó como magnitud) y SOLO sobre las
  // correctoras homologadas (sin plan estándar no existen: `nature = claseNatura`,
  // así que el borrador nunca entra aquí). Decide primero la partida doble, igual
  // que el flip: gana la forma de invertir que deje el menor descuadre. Solo si las
  // dos empatan se mira la MAGNITUD (no el conteo): si las correctoras que llegan
  // restando (negativas) pesan más que las que llegan sumando, el archivo firma
  // relativo a la clase. En ese caso la inversión se decide por la naturaleza de la
  // CLASE, no de la cuenta. Para toda cuenta cuya naturaleza coincide con su clase
  // ambos criterios dan lo mismo: solo cambian las correctoras.
  const esCorrectora = (m: { code: string; nature: string }) => {
    const deClase = claseNatura(m.code);
    return m.nature !== "-" && deClase !== "-" && m.nature !== deClase;
  };
  let relativoAClase = false;
  let correctorasConservadas = 0;
  if (flip) {
    const correctoras = mapeadas.filter((m) => esCorrectora(m) && m.balance !== 0);
    if (correctoras.length > 0) {
      const restan = sum(correctoras.filter((m) => m.balance < 0).map((m) => Math.abs(m.balance)));
      const suman = sum(correctoras.filter((m) => m.balance > 0).map((m) => Math.abs(m.balance)));
      relativoAClase = Math.abs(flipPorCuenta - flipPorClase) > EPS ? flipPorClase < flipPorCuenta : restan > suman;
      if (relativoAClase) correctorasConservadas = correctoras.length;
    }
  }

  // Bajo magnitud se INVIERTE el signo de las cuentas de naturaleza crédito
  // (no se fuerza a -Math.abs): así una cuenta crédito con saldo deudor —saldo
  // contrario legítimo a su naturaleza— conserva su anomalía y la validación V2
  // la detecta, en vez de "corregirla" silenciosamente al signo de su clase.
  // Con la convención relativa a la clase manda la naturaleza de la CLASE.
  const factorSigno = (nature: string, code: string): 1 | -1 => {
    if (!flip) return 1;
    const natParaSigno = relativoAClase ? claseNatura(code) : nature;
    return natParaSigno === "C" ? -1 : 1;
  };
  const aSigno = (nature: string, code: string, v: number) => (factorSigno(nature, code) === -1 ? -v : v);
  // Se registra por `cuenta8` —la misma llave con que `aFilasDetalle` persiste la
  // cuenta— para que la captura por tercero encuentre el factor de cada una.
  const signoAplicado = new Map<string, 1 | -1>();

  const detalle: BreakdownItem[] = mapeadas.map((m) => {
    signoAplicado.set(descomponerCuenta(m.code).cuenta8, factorSigno(m.nature, m.code));
    const balance = aSigno(m.nature, m.code, m.balance);
    const prevBalance = aSigno(m.nature, m.code, m.prevBalance);
    return {
      code: m.code,
      name: m.name,
      balance,
      prevBalance,
      variation: variacion(prevBalance, balance),
      std: m.std,
      coincidencia: m.coincidencia,
      mapped: m.mapped,
      critical: m.critical,
      nature: m.nature,
      saldoOk: saldoConcuerda(balance, m.nature),
      debe: m.debitos ?? 0, // movimientos del período (magnitud, sin flip)
      haber: m.creditos ?? 0,
    };
  });

  const resultado = agregarDetalle(detalle, umbrales);
  resultado.convencionSigno = !flip ? "firmado" : relativoAClase ? "relativo_clase" : "magnitud";
  resultado.correctorasConservadas = correctorasConservadas;
  resultado.signoAplicado = signoAplicado;
  return resultado;
}

/**
 * Agregación común (sumas, validaciones, desglose, cuadre) a partir del detalle
 * ya mapeado y firmado (débito +, crédito −). La comparten `calcularBalance`
 * (detalle proveniente del archivo) y `reconstruirBalance` (detalle proveniente
 * de las filas persistidas en `balance_prueba_detalle`).
 */
function agregarDetalle(detalle: BreakdownItem[], umbrales: UmbralesAlertas): ResultadoBalance {
  // 4) Sumas por clase (primer dígito). Las clases de crédito se muestran
  //    como magnitud natural positiva (pasivo, patrimonio, ingresos).
  const porClase: Record<string, number> = {};
  for (const d of detalle) {
    const k = d.code.charAt(0);
    porClase[k] = (porClase[k] ?? 0) + d.balance;
  }
  const activo = porClase["1"] ?? 0;
  const pasivo = -(porClase["2"] ?? 0);
  const patrimonio = -(porClase["3"] ?? 0);
  const ingresos = -(porClase["4"] ?? 0);
  const gastos = porClase["5"] ?? 0;
  const costos = (porClase["6"] ?? 0) + (porClase["7"] ?? 0);
  const utilidad = ingresos - gastos - costos;
  const sums: Sums = { activo, pasivo, patrimonio, ingresos, gastos, costos, utilidad };

  // Cuadre por PARTIDA DOBLE: en un balance de comprobación los débitos igualan
  // a los créditos, es decir Σ(saldos firmados) ≈ 0. Es el invariante válido en
  // cualquier momento del período (a diferencia de A = P + Pat, que solo se
  // cumple tras el cierre). Equivale a A = P + Pat + Resultado.
  // Las cuentas de ORDEN (clases 8 y 9) no forman parte de la ecuación de
  // partida doble patrimonio-resultado: se excluyen del cuadre (siguen visibles
  // en el desglose y en las sumas no entran de por sí).
  const paraCuadre = detalle.filter((d) => d.code.charAt(0) !== "8" && d.code.charAt(0) !== "9");
  const diffCuadre = sum(paraCuadre.map((d) => d.balance));
  // Gate 2 (A − P = Patrimonio + Resultado): cuadra mientras la diferencia no sea alerta, es decir,
  // por debajo del umbral «descuadre» (fábrica $2.000, inclusive). Por debajo es informativa.
  const nivelCuadre = nivelDiferencia(diffCuadre, umbrales);
  const balanced = nivelCuadre !== "alerta";

  // 5) Desglose por grupo PUC (2 dígitos). Códigos sin grupo conocido → "99".
  const buckets = new Map<string, BreakdownItem[]>();
  for (const d of detalle) {
    const g2 = GRUPOS_PUC[d.code.slice(0, 2)] ? d.code.slice(0, 2) : CODIGO_SIN_CLASIFICAR;
    (buckets.get(g2) ?? buckets.set(g2, []).get(g2)!).push(d);
  }
  const breakdown: BreakdownGroup[] = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([g2, items]) => {
      items.sort((a, b) => a.code.localeCompare(b.code));
      const gBalance = sum(items.map((i) => i.balance));
      const gPrev = sum(items.map((i) => i.prevBalance));
      const noClasificado = g2 === CODIGO_SIN_CLASIFICAR;
      const nature = noClasificado ? "-" : claseNatura(g2);
      return {
        code: g2,
        name: noClasificado ? "Sin clasificar (cuentas no mapeadas)" : GRUPOS_PUC[g2],
        balance: gBalance,
        prevBalance: gPrev,
        variation: variacion(gPrev, gBalance),
        mapped: !noClasificado,
        critical: items.some((i) => i.critical),
        nature,
        saldoOk: noClasificado ? true : saldoConcuerda(gBalance, nature),
        items,
        debe: sum(items.map((i) => i.debe ?? 0)),
        haber: sum(items.map((i) => i.haber ?? 0)),
      };
    });

  // 6) Validaciones.
  const sinMapeo = detalle.filter((d) => !d.mapped).length;
  // Homologaciones que mueven la cuenta de clase contable. Es la alerta que
  // faltaba: las sumas y el cuadre se calculan sobre el código del CLIENTE, así
  // que un mapeo cruzado no descuadra nada y pasaba inadvertido, aunque reubique
  // el saldo en el árbol por estándar y en el cruce contable de los módulos. Se
  // acumula en MAGNITUD (no el neto) para que unas cuentas no tapen a otras.
  const fueraDeClase = detalle.filter((d) => cruzaClaseContable(d.code, d.std));
  const montoFueraDeClase = sum(fueraDeClase.map((d) => Math.abs(d.balance)));
  const contrario = detalle.filter((d) => esSaldoContrarioAccionable(d.balance, d.saldoOk, umbrales)).length;
  const contrarioInformativo = detalle.filter((d) => !d.saldoOk && !esSaldoContrarioAccionable(d.balance, d.saldoOk, umbrales)).length;
  const variaciones = detalle.filter((d) => d.variation != null && Math.abs(d.variation) > 25).length;
  const validations: Validation[] = [
    {
      id: "V1",
      rule: "Cuadre de saldos finales",
      status: balanced ? "ok" : "warn",
      detail: `Activo = Pasivo + Patrimonio + Resultado · diferencia: ${fmtDiferencia(diffCuadre)}${textoNivelDiferencia(nivelCuadre, umbrales)}`,
      ...(balanced ? {} : { count: 1 }),
    },
    {
      id: "V2",
      rule: "Naturaleza de cuenta vs saldo",
      status: contrario > 0 ? "warn" : "ok",
      detail: contrario > 0
        ? `${contrario} cuenta(s) con naturaleza contraria por encima de ${fmt(umbrales.naturaleza)}`
        : contrarioInformativo > 0
          ? `${contrarioInformativo} cuenta(s) con naturaleza contraria de hasta ${fmt(umbrales.naturaleza)} · informativas`
          : "Sin cuentas con naturaleza contraria",
      ...(contrario > 0 ? { count: contrario } : {}),
    },
    {
      id: "V3",
      rule: "Cuentas sin mapeo al estándar",
      status: sinMapeo > 0 ? "warn" : "ok",
      detail: sinMapeo > 0 ? `${sinMapeo} cuenta(s) sin mapeo al estándar` : `${detalle.length} cuentas validadas`,
      ...(sinMapeo > 0 ? { count: sinMapeo } : {}),
    },
    {
      id: "V6",
      rule: "Homologación fuera de la clase contable",
      status: fueraDeClase.length > 0 ? "warn" : "ok",
      detail: fueraDeClase.length > 0
        ? `${fueraDeClase.length} cuenta(s) homologadas a una clase contable distinta · ${fmt(montoFueraDeClase)} en saldos reubicados`
        : "Todas las cuentas homologadas conservan su clase contable",
      ...(fueraDeClase.length > 0 ? { count: fueraDeClase.length } : {}),
    },
    {
      id: "V4",
      rule: "Variaciones > 25% vs período anterior",
      // Solo informa (20/Oct/2026): una variación no es un error y casi todo balance la tiene.
      status: variaciones > 0 ? "info" : "ok",
      detail: variaciones > 0 ? `${variaciones} cuenta(s) con variación significativa` : "Sin variaciones significativas",
      ...(variaciones > 0 ? { count: variaciones } : {}),
    },
  ];

  // V5 / Gate 1: cuadre de los MOVIMIENTOS del período (Σ débitos = Σ créditos),
  // distinto del cuadre de saldos (V1). El veredicto del cargue usa el umbral «descuadre»
  // (fábrica $2.000, inclusive); por debajo la diferencia queda como informativa en el texto.
  const totalDebe = sum(detalle.map((d) => d.debe ?? 0));
  const totalHaber = sum(detalle.map((d) => d.haber ?? 0));
  const hayMovimientos = totalDebe !== 0 || totalHaber !== 0;
  const diffMov = totalDebe - totalHaber;
  // Si el archivo no trajo movimientos (solo saldos), el gate no aplica → cuadra.
  const nivelMov = nivelDiferencia(diffMov, umbrales);
  const movimientosCuadran = !hayMovimientos || nivelMov !== "alerta";
  if (hayMovimientos) {
    // Junto a V1 en la tabla para contrastar la foto final con la actividad.
    validations.splice(1, 0, {
      id: "V5",
      rule: "Cuadre de movimientos del período",
      status: movimientosCuadran ? "ok" : "warn",
      detail: `Total débitos = total créditos · diferencia: ${fmtDiferencia(diffMov)}${textoNivelDiferencia(nivelMov, umbrales)}`,
      ...(movimientosCuadran ? {} : { count: 1 }),
    });
  }

  return {
    sums,
    validations,
    breakdown,
    balanced,
    diffCuadre,
    movimientosCuadran,
    diffMov,
    totalDebe,
    totalHaber,
    totalRows: detalle.length,
    mapped: detalle.length - sinMapeo,
    unmapped: sinMapeo,
    critical: detalle.filter((d) => d.critical).length,
  };
}

// ============================================================
// Puente con el modelo normalizado (balance_prueba_detalle).
// ============================================================

/** Descompone un código imputable en sus prefijos PUC (niveles 2/4/6/8). */
export function descomponerCuenta(code: string): { cuenta2: string; cuenta4: string; cuenta6: string; cuenta8: string } {
  const c = limpiarCodigo(code);
  return { cuenta2: c.slice(0, 2), cuenta4: c.slice(0, 4), cuenta6: c.slice(0, 6), cuenta8: c };
}

// Fila lista para insertar en `balance_prueba_detalle` (montos firmados).
export type FilaDetalle = {
  cuenta2: string; cuenta4: string; cuenta6: string; cuenta8: string;
  nombreCuenta: string; cuenta6Russell: string | null; coincidencia: number | null;
  saldoInicial: number; debitos: number; creditos: number; saldoFinal: number;
};

/** Aplana el desglose calculado a filas de detalle para persistir (1 por cuenta). */
export function aFilasDetalle(breakdown: BreakdownGroup[]): FilaDetalle[] {
  const filas: FilaDetalle[] = [];
  for (const g of breakdown) {
    for (const it of g.items) {
      filas.push({
        ...descomponerCuenta(it.code),
        nombreCuenta: it.name,
        cuenta6Russell: it.std,
        coincidencia: it.coincidencia,
        saldoInicial: it.prevBalance,
        debitos: it.debe ?? 0,
        creditos: it.haber ?? 0,
        saldoFinal: it.balance,
      });
    }
  }
  return filas;
}

// Fila tal como se lee de `balance_prueba_detalle` (montos ya firmados; los
// Decimal de Prisma deben convertirse a number antes de pasar aquí).
export type FilaDetallePersistida = {
  id?: number; cuenta8: string; nombreCuenta: string; cuenta6Russell: string | null; coincidencia?: number | null;
  saldoInicial: number; debitos: number; creditos: number; saldoFinal: number;
};

/**
 * Reconstruye los agregados (sumas, validaciones, desglose, cuadre) a partir de
 * las filas persistidas. NO re-aplica la normalización de signo: los saldos ya
 * están firmados desde el cargue. `estandar` aporta naturaleza/criticidad.
 *
 * Los agregados NO se persisten: al recalcularse en cada lectura, cambiar un
 * umbral en /config/parametros se refleja de inmediato en TODOS los balances ya
 * cargados (comportamiento retroactivo, decidido a propósito).
 */
export function reconstruirBalance(
  filas: FilaDetallePersistida[],
  estandar: CuentaEstandar[],
  umbrales: UmbralesAlertas = UMBRALES_ALERTAS_DEFECTO,
): ResultadoBalance {
  const stdByCode = new Map(estandar.map((s) => [s.code, s]));
  const detalle: BreakdownItem[] = filas.map((f) => {
    const ref = f.cuenta6Russell ? stdByCode.get(f.cuenta6Russell) : undefined;
    const nature = ref ? ref.nature : claseNatura(f.cuenta8);
    return {
      code: f.cuenta8,
      name: f.nombreCuenta,
      balance: f.saldoFinal,
      prevBalance: f.saldoInicial,
      variation: variacion(f.saldoInicial, f.saldoFinal),
      std: f.cuenta6Russell,
      coincidencia: f.coincidencia ?? (f.cuenta6Russell != null ? 100 : null),
      mapped: f.cuenta6Russell != null,
      critical: ref ? ref.critical : false,
      nature,
      saldoOk: saldoConcuerda(f.saldoFinal, nature),
      debe: f.debitos,
      haber: f.creditos,
    };
  });
  return agregarDetalle(detalle, umbrales);
}

// ============================================================
// Vista NORMALIZADA a Russell para la pantalla de detalle.
// Agrupa por la cuenta estándar Russell (cuenta_6_russell), adoptando SU nombre,
// y hace drill-down a las cuentas imputables (cuenta_8) del cliente. Es una vista
// de presentación; NO sustituye al `breakdown` por clase PUC que alimenta sumas,
// validaciones y estado de resultado.
// ============================================================
export type RussellItem = {
  code: string; name: string; prevBalance: number; balance: number;
  debe: number; haber: number; variation: number | null; std: string | null;
  coincidencia: number | null; saldoOk: boolean; critical: boolean;
};
export type RussellGroup = {
  code: string; name: string; prevBalance: number; balance: number;
  debe: number; haber: number; variation: number | null; mapped: boolean;
  saldoOk: boolean; critical: boolean; items: RussellItem[];
};

/**
 * Agrupa las cuentas del cliente por su cuenta estándar Russell. `nombres` mapea
 * código estándar → nombre Russell (de `StandardAccount`). Las cuentas sin mapeo
 * caen en un grupo «Sin mapeo» al final.
 */
export function agruparPorRussell(
  filas: FilaDetallePersistida[],
  estandar: CuentaEstandar[],
  nombres: Map<string, string>,
): RussellGroup[] {
  const stdByCode = new Map(estandar.map((s) => [s.code, s]));
  const buckets = new Map<string, RussellItem[]>();
  for (const f of filas) {
    const std = f.cuenta6Russell;
    const ref = std ? stdByCode.get(std) : undefined;
    const nature = ref ? ref.nature : claseNatura(f.cuenta8);
    const item: RussellItem = {
      code: f.cuenta8,
      name: f.nombreCuenta,
      prevBalance: f.saldoInicial,
      balance: f.saldoFinal,
      debe: f.debitos,
      haber: f.creditos,
      variation: variacion(f.saldoInicial, f.saldoFinal),
      std,
      coincidencia: f.coincidencia ?? (std != null ? 100 : null),
      saldoOk: saldoConcuerda(f.saldoFinal, nature),
      critical: ref ? ref.critical : false,
    };
    const key = std ?? "SIN";
    (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(item);
  }

  const grupos: RussellGroup[] = [...buckets.entries()].map(([key, items]) => {
    items.sort((a, b) => a.code.localeCompare(b.code));
    const mapped = key !== "SIN";
    const ref = mapped ? stdByCode.get(key) : undefined;
    const nature = ref ? ref.nature : "-";
    const balance = sum(items.map((i) => i.balance));
    const prevBalance = sum(items.map((i) => i.prevBalance));
    return {
      code: mapped ? key : "—",
      name: mapped ? nombres.get(key) ?? `Cuenta ${key}` : "Sin mapeo (cuentas no mapeadas)",
      prevBalance,
      balance,
      debe: sum(items.map((i) => i.debe)),
      haber: sum(items.map((i) => i.haber)),
      variation: variacion(prevBalance, balance),
      mapped,
      saldoOk: mapped ? saldoConcuerda(balance, nature) : true,
      critical: items.some((i) => i.critical),
      items,
    };
  });

  // Orden: por código Russell ascendente; el grupo «Sin mapeo» (—) al final.
  grupos.sort((a, b) => (a.code === "—" ? 1 : 0) - (b.code === "—" ? 1 : 0) || a.code.localeCompare(b.code));
  return grupos;
}

// ============================================================
// Árbol jerárquico para el detalle: clase (2) → subgrupo (4) → cuenta estándar
// Russell (6) → cuenta del cliente (8). Las cuentas mapeadas cuelgan del código
// ESTÁNDAR (normalizado a Russell); las no mapeadas, de su propio código de
// cliente bajo un nodo «Sin mapeo» en su clase. Es una vista de presentación.
// ============================================================
export type NodoBalance = {
  key: string;
  nivel: 2 | 4 | 6 | 8;
  code: string;
  name: string;
  prevBalance: number;
  balance: number;
  debe: number;
  haber: number;
  variation: number | null;
  mapped: boolean;
  saldoOk: boolean;
  // Naturaleza esperada (D/C, «-» si indefinida): en las HOJAS mapeadas viene del PLAN
  // estándar Russell (no de la clase), y las AGRUPADORAS la HEREDAN de sus cuentas — así
  // una cuenta contra-naturaleza (p. ej. «Pérdidas acumuladas», clase 3 pero débito) no
  // marca «Saldo contrario» en sus agrupadoras cuando el auxiliar está bien.
  nature: string;
  critical: boolean;
  clase: string; // primer dígito (filtro Balance 1-3 / Estado de Resultado 4-7)
  detalleId: number | null; // solo hojas (nivel 8): id de balance_prueba_detalle
  std: string | null;
  coincidencia: number | null;
  // Solo hojas (nivel 8): la cuenta quedó marcada «Pendiente por Asignar»
  // (`cuentas_cliente.origen_mapeo = "pendiente"`), sin estándar a propósito.
  // Es display puro; el prevalidador sigue tratándola como sin homologar.
  pendiente: boolean;
  hijos: NodoBalance[];
};

// Nombres de los niveles 4 (subgrupo) y 2 (grupo) — de la tabla `subgrupos_estandar`.
export type NombresJerarquia = { nombre4: Map<string, string>; nombre2: Map<string, string> };

export function agruparJerarquia(
  filas: FilaDetallePersistida[],
  estandar: CuentaEstandar[],
  nombres: Map<string, string>,
  sub?: NombresJerarquia,
  // Códigos del cliente marcados «Pendiente por Asignar» (grupo o cuenta
  // exacta), para pintar el badge en vez de «Asignar» en las hojas sin std.
  pendientes?: Set<string>,
): NodoBalance[] {
  const stdByCode = new Map(estandar.map((s) => [s.code, s]));
  type N6 = { code: string; name: string; mapped: boolean; std: string | null; hojas: NodoBalance[] };
  type N4 = { code: string; n6: Map<string, N6> };
  type N2 = { name: string; clase: string; n4: Map<string, N4> };
  const arbol = new Map<string, N2>();

  for (const f of filas) {
    const std = f.cuenta6Russell;
    const mapped = std != null;
    const ref = std ? stdByCode.get(std) : undefined;
    const nature = ref ? ref.nature : claseNatura(f.cuenta8);
    const base = mapped ? std! : f.cuenta8; // de dónde derivar nivel 2/4
    const c2 = base.slice(0, 2);
    const c4 = base.slice(0, 4) || c2;
    const c6 = mapped ? std! : `${c4}-SIN`;
    const hoja: NodoBalance = {
      key: `${c2}/${c4}/${c6}/${f.cuenta8}#${f.id ?? ""}`,
      nivel: 8,
      code: f.cuenta8,
      name: f.nombreCuenta,
      prevBalance: f.saldoInicial,
      balance: f.saldoFinal,
      debe: f.debitos,
      haber: f.creditos,
      variation: variacion(f.saldoInicial, f.saldoFinal),
      mapped,
      saldoOk: saldoConcuerda(f.saldoFinal, nature),
      nature,
      critical: ref ? ref.critical : false,
      clase: c2.charAt(0),
      detalleId: f.id ?? null,
      std: std ?? null,
      coincidencia: f.coincidencia ?? (mapped ? 100 : null),
      pendiente: !mapped && esPendienteCodigo(pendientes, f.cuenta8),
      hijos: [],
    };
    const n2 = arbol.get(c2) ?? arbol.set(c2, { name: sub?.nombre2.get(c2) ?? GRUPOS_PUC[c2] ?? `Grupo ${c2}`, clase: c2.charAt(0), n4: new Map() }).get(c2)!;
    const n4 = n2.n4.get(c4) ?? n2.n4.set(c4, { code: c4, n6: new Map() }).get(c4)!;
    const n6 = n4.n6.get(c6) ?? n4.n6.set(c6, { code: mapped ? std! : "—", name: mapped ? nombres.get(std!) ?? `Cuenta ${std}` : "Sin mapeo", mapped, std: std ?? null, hojas: [] }).get(c6)!;
    n6.hojas.push(hoja);
  }

  const agg = (hijos: NodoBalance[]) => ({
    prevBalance: sum(hijos.map((h) => h.prevBalance)),
    balance: sum(hijos.map((h) => h.balance)),
    debe: sum(hijos.map((h) => h.debe)),
    haber: sum(hijos.map((h) => h.haber)),
    critical: hijos.some((h) => h.critical),
  });
  // Naturaleza HEREDADA de los hijos: la común si es ÚNICA (D o C); «-» si es mixta o no
  // hay hijos con naturaleza definida. Con «-», `saldoConcuerda` devuelve true → la
  // agrupadora no marca «Saldo contrario». Así una cuenta contra-naturaleza (p. ej.
  // «Pérdidas acumuladas», clase 3 pero débito) hereda la naturaleza del plan de sus
  // auxiliares en vez de la de su clase, y un grupo MIXTO (utilidades C + pérdidas D) no
  // se marca falsamente.
  const naturaAgrupada = (hijos: NodoBalance[]): string => {
    const nats = new Set(hijos.map((h) => h.nature).filter((n) => n === "D" || n === "C"));
    return nats.size === 1 ? [...nats][0] : "-";
  };

  return [...arbol.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([c2, v2]) => {
      const n4nodes = [...v2.n4.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([c4, v4]) => {
          const n6nodes = [...v4.n6.entries()]
            .sort((a, b) => (a[1].mapped ? 0 : 1) - (b[1].mapped ? 0 : 1) || a[0].localeCompare(b[0]))
            .map(([c6, v6]) => {
              v6.hojas.sort((x, y) => x.code.localeCompare(y.code));
              const a = agg(v6.hojas);
              // Naturaleza HEREDADA de las hojas (del plan estándar), no de la clase.
              const nature = naturaAgrupada(v6.hojas);
              return {
                key: `${c2}/${c4}/${c6}`, nivel: 6 as const, code: v6.code, name: v6.name, ...a,
                variation: variacion(a.prevBalance, a.balance), mapped: v6.mapped,
                saldoOk: v6.mapped ? saldoConcuerda(a.balance, nature) : true, nature,
                clase: c2.charAt(0), detalleId: null, std: v6.std, coincidencia: null, pendiente: false, hijos: v6.hojas,
              } satisfies NodoBalance;
            });
          const a = agg(n6nodes);
          const nature = naturaAgrupada(n6nodes);
          return {
            key: `${c2}/${c4}`, nivel: 4 as const, code: c4, name: sub?.nombre4.get(c4) ?? `Subgrupo ${c4}`, ...a,
            variation: variacion(a.prevBalance, a.balance), mapped: true, saldoOk: saldoConcuerda(a.balance, nature), nature,
            clase: c2.charAt(0), detalleId: null, std: null, coincidencia: null, pendiente: false, hijos: n6nodes,
          } satisfies NodoBalance;
        });
      const a = agg(n4nodes);
      const nature = naturaAgrupada(n4nodes);
      return {
        key: c2, nivel: 2 as const, code: c2, name: v2.name, ...a,
        variation: variacion(a.prevBalance, a.balance), mapped: true, saldoOk: saldoConcuerda(a.balance, nature), nature,
        clase: v2.clase, detalleId: null, std: null, coincidencia: null, pendiente: false, hijos: n4nodes,
      } satisfies NodoBalance;
    });
}

// ---- Comparativo entre versiones (para el campo `diff`) ----
export type DiffRow = { type: "added" | "removed" | "changed"; code: string; name: string; before: number; after: number; delta: number };
export type DiffBalance = { summary: { added: number; removed: number; changed: number; totalAffected: number }; rows: DiffRow[] };

/** Aplana el desglose a un mapa código → {nombre, saldo} para comparar versiones. */
export function aplanarBreakdown(breakdown: BreakdownGroup[]): Map<string, { name: string; balance: number }> {
  const m = new Map<string, { name: string; balance: number }>();
  for (const g of breakdown) for (const it of g.items) m.set(it.code, { name: it.name, balance: it.balance });
  return m;
}

/**
 * Compara la versión nueva contra la anterior (mapas código → saldo).
 * Devuelve cuentas agregadas, removidas y con cambio de saldo, ordenadas
 * por impacto (|delta|) descendente.
 */
export function compararBalances(
  anterior: Map<string, { name: string; balance: number }>,
  nuevo: Map<string, { name: string; balance: number }>,
): DiffBalance {
  const rows: DiffRow[] = [];
  for (const [code, n] of nuevo) {
    const a = anterior.get(code);
    if (!a) rows.push({ type: "added", code, name: n.name, before: 0, after: n.balance, delta: n.balance });
    else if (a.balance !== n.balance) rows.push({ type: "changed", code, name: n.name, before: a.balance, after: n.balance, delta: n.balance - a.balance });
  }
  for (const [code, a] of anterior) {
    if (!nuevo.has(code)) rows.push({ type: "removed", code, name: a.name, before: a.balance, after: 0, delta: -a.balance });
  }
  rows.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  return {
    summary: {
      added: rows.filter((r) => r.type === "added").length,
      removed: rows.filter((r) => r.type === "removed").length,
      changed: rows.filter((r) => r.type === "changed").length,
      totalAffected: sum(rows.map((r) => Math.abs(r.delta))),
    },
    rows,
  };
}
