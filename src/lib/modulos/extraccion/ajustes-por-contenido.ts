// Ajustes del mapeo sugerido según lo que traen las columnas — puro, sin BD.
//
// `sugerirSpec` reparte por título; estas funciones corrigen lo que el contenido desmiente. Todas
// siguen la misma regla: sin evidencia clara no se toca lo que dio el título.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo, RolColumna } from "../descriptores";
import { parsearFechaCelda } from "../nomina/periodo";
import {
  afinidadConRol,
  contradiceRol,
  esCandidataDebil,
  pareceTipoDeDocumento,
  type ContenidoHoja,
} from "./contenido-columnas";
import type { SpecModulo } from "./esquema";
import { baseSinImpuestos, coincideConEdades, columnasDeImporte, importesDeActivos, yaIncluye } from "./importes-por-cuentas";

export type Candidata = { col: number; rol: string; score: number };
type Columnas = Record<string, number>;
type Normalizar = (texto: unknown) => string;

const texto = (v: unknown): string => String(v ?? "").trim();
/** Desde este puntaje el título nombra el campo; por debajo es un fragmento suelto. */
const TITULO_CLARO = 500;
/** Qué tan bien debe responder al campo una columna sin título para tomarlo. */
const AFINIDAD_MINIMA = 0.6;
/** El número del documento se repite entre tipos y cuotas: se le exige menos. */
const AFINIDAD_MINIMA_DOCUMENTO = 0.3;
/** Con una o dos letras («A», «De») el parecido con el nombre de un campo es casualidad. */
const PUNTAJE_MINIMO = 3;
/** Un título que es el comienzo del nombre de un campo: «Fecha de v», «Saldo pen». */
const TITULO_CORTADO = 8;
const ES_IDENTIFICADOR = /^\d{6,13}(?:\s*-\s*\d)?$/;

const ocupadas = (columnas: Columnas): Set<number> => new Set(Object.values(columnas).filter((c) => c >= 1));

/** Nombran a otra persona o cosa: no reemplazan al nombre ni al NIT del tercero. */
const DE_OTRO = /vendedor|asesor|ejecutivo|cobrador|sucursal|banco|ciudad|empresa|compania|usuario/;
/** Nombran al tercero: aunque el archivo traiga uno solo, la columna es la suya. */
const DEL_TERCERO = /tercero|cliente|proveedor|acreedor|deudor/;
/** En Ingresos, columnas que llevan «valor» en el título y no son la base de la venta. */
const VALOR_UNITARIO = /unit|\bprecio/;
const PARTE_DEL_VALOR = /\biva\b|impuesto|retenc|\brete|descuento|\bdesc\b|dcto|dscto/;
const YA_SIN_IMPUESTOS = /\bsin\b|antes|\bbase\b|\bnet[oa]\b|subtotal/;
/** En Activos fijos, la del mes, la tarifa o los meses de vida no son la acumulada. */
const DEPRECIACION_PARCIAL = /mensual|\bmes(?:es)?\b|\btasa\b|\bvida\b/;
/** «Costo del activo» no es la placa, aunque diga «activo». */
const ES_IMPORTE = /^(?:costo|valor|vr|depreciacion|saldo)\b/;
/** «Cuenta depreciación» trae el código de la cuenta, no su importe. */
const ES_CUENTA = /^(?:cuenta|cta|cod|codigo)\b/;
/** «C. Costo» y «CCosto» traen el código del centro, no un importe. */
const ES_CENTRO_DE_COSTO = /\bc ?costos?\b|\bcentros? (?:de )?costos?\b/;
/** Solo una parte de la cartera: lo vencido o lo que falta por vencer. */
const PARTE_DEL_SALDO = /vencid|vencer/;

/**
 * Filtra las candidatas que el contenido desmiente y separa las débiles que tienen reemplazo: van al
 * final del reparto, así solo ganan si la otra columna terminó en un campo que la necesitaba más.
 */
export function candidatasSegunContenido(
  descriptor: DescriptorModulo,
  contenido: ContenidoHoja,
  candidatas: readonly Candidata[],
  normalizar: Normalizar,
): { candidatas: Candidata[]; aplazadas: Candidata[] } {
  if (contenido.detalle.length < 3) return { candidatas: [...candidatas], aplazadas: [] };
  const roles = new Map(descriptor.columnas.map((rc) => [rc.nombre, rc]));
  const titulo = (c: Candidata) => normalizar(contenido.titulo(c.col));
  const esValorDeIngresos = (c: Candidata) => descriptor.codigo === "ING" && c.rol === descriptor.valor;
  const utiles = candidatas.filter((c) => {
    // «FA» con «FA-0000000839» debajo (ZEUS) sí es el número del documento.
    if (c.score < PUNTAJE_MINIMO && !(c.rol === "documento" && pareceNumeroDeDocumento(contenido, c.col))) return false;
    // «DOCUMEN» con 45, 47… (HGI) es el número del documento y no el de identificación.
    if (c.rol === "nit" && c.score < TITULO_CLARO && !traeEnLaHoja(contenido, c.col, esIdentificador)) return false;
    if (c.rol === "depreciacion" && DEPRECIACION_PARCIAL.test(titulo(c)) && !titulo(c).includes("acum")) return false;
    if (c.rol === "placa" && ES_IMPORTE.test(titulo(c))) return false;
    if (roles.get(c.rol)!.tipo === "moneda" && (ES_CUENTA.test(titulo(c)) || ES_CENTRO_DE_COSTO.test(titulo(c)))) return false;
    // «#Ter.» de SIESA, no «Edad de CarTERa».
    if (c.rol === "marcaSeccion" && !/\bter\b|\bterceros\b/.test(titulo(c))) return false;
    if (esValorDeIngresos(c) && (VALOR_UNITARIO.test(titulo(c)) || (PARTE_DEL_VALOR.test(titulo(c)) && !YA_SIN_IMPUESTOS.test(titulo(c))))) return false;
    return !contradiceColumna(roles.get(c.rol)!, c.col, contenido);
  });
  /** «FECHA DE V»: el título cortado de otro campo que no tiene una columna mejor. */
  const esTituloDeOtro = (c: Candidata): boolean => utiles.some((o) =>
    o.col === c.col && o.rol !== c.rol && o.score >= TITULO_CORTADO && o.score < TITULO_CLARO
    && !utiles.some((x) => x.rol === o.rol && x.col !== c.col && x.score >= TITULO_CLARO));
  const debil = (c: Candidata): boolean => {
    // «Nombre» a secas es el del producto cuando al lado hay un «Nombre tercero» (SIIGO).
    if ((c.rol === "nombre" || c.rol === "tercero") && titulo(c) === "nombre"
      && utiles.some((o) => o.rol === c.rol && o.col !== c.col && DEL_TERCERO.test(titulo(o)))) return true;
    if ((c.rol === "nombre" || c.rol === "nit") && DEL_TERCERO.test(titulo(c)) && !contenido.sinDatos(c.col)) return false;
    // Una fecha igual en todos los documentos es la de corte del reporte. En Nómina sí es la del pago.
    if (c.rol === "fecha" && !descriptor.nomina) {
      const p = contenido.perfil(c.col);
      if (p.llenas >= 5 && p.distintos === 1) return true;
    }
    return esCandidataDebil(roles.get(c.rol)!, c.col, contenido);
  };
  const debiles = new Set(utiles.filter(debil));
  const conReemplazo = new Set(
    utiles
      .filter((c) => !debiles.has(c) && c.score >= TITULO_CLARO && !DE_OTRO.test(titulo(c)) && !esTituloDeOtro(c))
      .map((c) => c.rol),
  );
  const seAplaza = (c: Candidata) => debiles.has(c) && conReemplazo.has(c.rol);
  return { candidatas: utiles.filter((c) => !seAplaza(c)), aplazadas: utiles.filter(seAplaza) };
}

/**
 * El NIT y el nombre pueden venir en la fila del cliente y no en las de detalle (SAP, INDAER): antes
 * de descartarlos se mira la hoja entera.
 */
export function contradiceColumna(rol: RolColumna, columna: number, contenido: ContenidoHoja): boolean {
  if (!contradiceRol(rol, contenido.perfil(columna))) return false;
  if (rol.nombre !== "nit" && rol.nombre !== "nombre") return true;
  return !traeEnLaHoja(contenido, columna, rol.nombre === "nit" ? esIdentificador : (v) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(texto(v)));
}

const esIdentificador = (v: unknown): boolean => texto(v).replace(/\D/g, "").length >= 5;

/** ¿La columna trae tres valores de esos en cualquier fila de la hoja, no solo en las de detalle? */
function traeEnLaHoja(contenido: ContenidoHoja, columna: number, sirve: (v: unknown) => boolean): boolean {
  let hay = 0;
  for (let r = contenido.filaEncabezado; r < contenido.hoja.filas.length; r++) {
    const v = contenido.hoja.filas[r]?.[columna - 1];
    if (v == null || texto(v) === contenido.titulo(columna)) continue;
    if (sirve(v) && ++hay >= 3) return true;
  }
  return false;
}

/** Códigos con letras y dígitos, casi todos distintos: «FA-0000000839», «FE-4312». */
function pareceNumeroDeDocumento(contenido: ContenidoHoja, columna: number): boolean {
  const p = contenido.perfil(columna);
  return p.llenas >= 5 && p.conLetras / p.llenas >= 0.9 && p.conDigitos / p.llenas >= 0.9 && p.distintos / p.llenas >= 0.5 && p.fechas === 0;
}

/**
 * A igual título, la fecha de adquisición es la más antigua: «Fecha recepción» va antes que «Fecha
 * trans MA» (KONDOR), y la de compra antes que la de activación.
 */
export function fechaDeAdquisicion(contenido: ContenidoHoja, columnas: Columnas, candidatas: readonly Candidata[]): void {
  const actual = columnas.fechaAdquisicion ?? 0;
  if (actual < 1) return;
  const puntaje = candidatas.find((c) => c.rol === "fechaAdquisicion" && c.col === actual)?.score ?? 0;
  const usadas = ocupadas(columnas);
  const mediana = (col: number): string | null => {
    const fechas = contenido.valores(col).map(parsearFechaCelda).filter((f): f is string => f != null && f > "1950").sort();
    return fechas.length >= contenido.detalle.length * 0.5 ? fechas[Math.floor(fechas.length / 2)] : null;
  };
  let mejor = actual;
  let fecha = mediana(actual);
  for (const c of candidatas) {
    if (c.rol !== "fechaAdquisicion" || c.score !== puntaje || usadas.has(c.col)) continue;
    const otra = mediana(c.col);
    if (otra != null && (fecha == null || otra < fecha)) [mejor, fecha] = [c.col, otra];
  }
  columnas.fechaAdquisicion = mejor;
}

/**
 * Títulos CORRIDOS respecto de sus datos (OASISCOM de DERMAPAU: «Tercero» en N y los NIT en M): si la
 * columna titulada no trae un solo dato, el campo pasa a la columna sin título de al lado cuyo
 * contenido le corresponde. De paso toma lo que el ERP deja sin título junto al documento (su tipo) y
 * junto al NIT (el nombre).
 */
export function corregirTitulosCorridos(
  descriptor: DescriptorModulo,
  contenido: ContenidoHoja,
  columnas: Columnas,
  reservadas: ReadonlySet<number>,
  prefijosCuenta: readonly string[],
): void {
  if (contenido.detalle.length < 3) return;
  const libres = (cols: number[]) => {
    const usadas = ocupadas(columnas);
    return cols.filter((c) => !usadas.has(c) && !reservadas.has(c));
  };
  const titulos = { ...columnas };
  let corrido = false;
  for (const rol of descriptor.columnas) {
    const columna = columnas[rol.nombre] ?? 0;
    if (columna < 1 || !contenido.sinDatos(columna)) continue;
    const [mejor] = libres(contenido.vecinasSinTitulo(columna))
      .map((c) => ({ c, afinidad: afinidadConRol(rol, contenido.perfil(c), prefijosCuenta, contenido.valores(c)) }))
      .filter((x) => x.afinidad >= (rol.nombre === "documento" ? AFINIDAD_MINIMA_DOCUMENTO : AFINIDAD_MINIMA))
      .sort((a, b) => b.afinidad - a.afinidad || Math.abs(a.c - columna) - Math.abs(b.c - columna));
    if (!mejor) continue;
    columnas[rol.nombre] = mejor.c;
    corrido = true;
  }
  const tiene = (rol: string) => rol in columnas;
  // «Documento» rotula el TIPO y el número va al lado, sin título (INDAER: «FN | 525»).
  const colDocumento = columnas.documento ?? 0;
  if (tiene("tipoDocumento") && colDocumento >= 1 && colDocumento === titulos.documento && (columnas.tipoDocumento ?? 0) < 1) {
    const p = contenido.perfil(colDocumento);
    if (pareceTipoDeDocumento(p) && p.conLetras / p.llenas >= 0.8) {
      const numero = libres(contenido.vecinasSinTitulo(colDocumento)).find((c) => {
        const q = contenido.perfil(c);
        return c > colDocumento && q.llenas >= p.llenas * 0.9 && q.conDigitos / q.llenas >= 0.9 && q.distintos / q.llenas > 0.5;
      });
      if (numero) {
        columnas.tipoDocumento = colDocumento;
        columnas.documento = numero;
      }
    }
  }
  if (corrido && tiene("tipoDocumento") && (columnas.tipoDocumento ?? 0) < 1 && (titulos.documento ?? 0) >= 1) {
    const tipo = libres(contenido.vecinasSinTitulo(titulos.documento)).find((c) => {
      const p = contenido.perfil(c);
      return c < columnas.documento && p.conLetras / p.llenas >= 0.8 && p.distintos / p.llenas < 0.3
        && contenido.valores(c).every((v) => texto(v).length <= 6);
    });
    if (tipo) columnas.tipoDocumento = tipo;
  }
  // El nombre, sin título, a la derecha del NIT: un solo título «Tercero» sobre el código y el nombre.
  if (tiene("nit") && tiene("nombre") && (columnas.nombre ?? 0) < 1 && (columnas.nit ?? 0) >= 1 && columnas.nit !== columnas.documento) {
    const nombre = libres(contenido.vecinasSinTitulo(titulos.nit >= 1 ? titulos.nit : columnas.nit, 8)).find((c) => {
      const p = contenido.perfil(c);
      return c > columnas.nit && p.llenas >= contenido.detalle.length * 0.5 && p.conLetras / p.llenas >= 0.9
        && p.distintos > 1 && contenido.valores(c).some((v) => texto(v).length > 6);
    });
    if (nombre) columnas.nombre = nombre;
  }
}

/**
 * Cartera y CxP: un título que el contenido descartó para un campo suele ser el de otro. «Edad de
 * Cartera» con 45, 120… son los días vencidos; «Cliente» con nombres, junto a «ID Cliente», es el
 * nombre del tercero.
 */
export function reasignarDescartadas(
  descriptor: DescriptorModulo,
  contenido: ContenidoHoja,
  columnas: Columnas,
  candidatas: readonly Candidata[],
): void {
  if (contenido.detalle.length < 3) return;
  const roles = new Map(descriptor.columnas.map((rc) => [rc.nombre, rc]));
  for (const [desde, hacia] of [["edadEtiqueta", "diasVencidos"], ["dv", "diasVencidos"], ["nit", "nombre"]] as const) {
    const destino = roles.get(hacia);
    if (!destino || !roles.has(desde) || (columnas[hacia] ?? 0) >= 1) continue;
    const usadas = ocupadas(columnas);
    const otra = candidatas
      .filter((c) => c.rol === desde && c.score >= TITULO_CLARO && !usadas.has(c.col) && contradiceRol(roles.get(desde)!, contenido.perfil(c.col)))
      .sort((a, b) => b.score - a.score)
      .find((c) => {
        const p = contenido.perfil(c.col);
        if (p.distintos < 2 || contradiceRol(destino, p)) return false;
        return hacia === "nombre" ? p.conLetras / p.llenas >= 0.9 && !DE_OTRO.test(contenido.titulo(c.col).toLowerCase()) : p.dias / p.llenas >= 0.9;
      });
    if (otra) columnas[hacia] = otra.col;
  }
}

/**
 * El cliente en su propia FILA, con el NIT y el nombre en columnas que sus documentos usan para otra
 * cosa o dejan vacías (INDAER: «860042945 | CENTRAL DE INVERSIONES» y debajo las facturas). Con la
 * columna del documento, la fila del cliente es la que no lo trae, aunque imprima sus saldos (HGI).
 */
export function detectarFilaDelCliente(contenido: ContenidoHoja, documento = 0): { nit: number; nombre: number } | null {
  if (contenido.detalle.length < 3) return null;
  const documentos = documento >= 1 ? contenido.detalle.filter((f) => texto(f[documento - 1]) !== "") : contenido.detalle;
  const detalle = new Set(documentos);
  const conteo = new Map<number, { filas: number; nombres: Map<number, number>; distintos: Set<string> }>();
  for (let r = contenido.filaEncabezado; r < contenido.hoja.filas.length; r++) {
    const fila = contenido.hoja.filas[r] ?? [];
    if (detalle.has(fila) || fila.some((v) => typeof v === "string" && /total/i.test(v))) continue;
    for (let c = 1; c <= fila.length; c++) {
      if (!ES_IDENTIFICADOR.test(texto(fila[c - 1]))) continue;
      let nombre = c + 1;
      while (nombre <= fila.length && texto(fila[nombre - 1]) === "") nombre++;
      if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(texto(fila[nombre - 1]))) continue;
      const e = conteo.get(c) ?? { filas: 0, nombres: new Map<number, number>(), distintos: new Set<string>() };
      e.filas++;
      e.nombres.set(nombre, (e.nombres.get(nombre) ?? 0) + 1);
      e.distintos.add(texto(fila[c - 1]));
      conteo.set(c, e);
    }
  }
  let mejor: { nit: number; nombre: number; filas: number } | null = null;
  for (const [nit, e] of conteo) {
    const [nombre, veces] = [...e.nombres].sort((a, b) => b[1] - a[1])[0];
    if (e.filas < 3 || e.distintos.size < 3 || veces / e.filas < 0.8) continue;
    // En los documentos esa columna va vacía. Si trae datos (un número de factura, o el tipo de
    // documento en HGI) no se propone: la lectura los tomaría como el NIT de cada documento.
    if (documentos.filter((f) => texto(f[nit - 1]) !== "").length > documentos.length * 0.05) continue;
    if (!mejor || e.filas > mejor.filas) mejor = { nit, nombre, filas: e.filas };
  }
  return mejor ? { nit: mejor.nit, nombre: mejor.nombre } : null;
}

/**
 * La cuenta en renglones rotulados («Cuenta: | 21010306 TC BANCOLOMBIA») encima de sus documentos.
 * Devuelve la columna donde va la cuenta, o 0.
 */
export function columnaDeCuentaEnSeccion(hoja: GridHoja, filaEncabezado: number): number {
  const conteo = new Map<number, number>();
  let rotulos = 0;
  for (let r = filaEncabezado; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const i = fila.findIndex((v) => typeof v === "string" && /^\s*cuenta(?:\s+contable)?\s*:\s*$/i.test(v));
    if (i < 0) continue;
    rotulos++;
    const j = fila.findIndex((v, c) => c > i && texto(v) !== "");
    if (j >= 0 && /^\s*\d{4,12}(\s|$)/.test(String(fila[j]))) conteo.set(j + 1, (conteo.get(j + 1) ?? 0) + 1);
  }
  const [mejor] = [...conteo].sort((a, b) => b[1] - a[1]);
  return mejor && mejor[1] >= 2 && mejor[1] / rotulos >= 0.9 ? mejor[0] : 0;
}

/** Cartera y CxP: el saldo que coincide con las edades, y la moneda cuando el saldo ya va en pesos. */
export function ajustarSaldo(descriptor: DescriptorModulo, contenido: ContenidoHoja, spec: SpecModulo, normalizar: Normalizar): void {
  const { columnas } = spec;
  const edades = spec.familias?.edades ?? [];
  const actual = columnas[descriptor.valor] ?? 0;
  if (edades.length >= 2 && actual >= 1 && (columnas.saldoTercero ?? 0) < 1) {
    const coincide = coincideConEdades(contenido, actual, edades);
    if (coincide < 0.999) {
      const usadas = ocupadas(columnas);
      const deEdades = new Set(edades.map((e) => e.columna));
      const otra = columnasDeImporte(contenido).find((c) => !usadas.has(c) && !deEdades.has(c)
        && !PARTE_DEL_SALDO.test(normalizar(contenido.titulo(c))) && coincideConEdades(contenido, c, edades) >= 0.999);
      if (otra) columnas[descriptor.valor] = otra;
    }
  }
  // Con el saldo ya en pesos, una columna de moneda que dice otra cosa («OTRA MONEDA», PLASMAR)
  // describe el valor original del documento y no el que se carga.
  if (!/\bpesos\b|\bcop\b/.test(normalizar(contenido.titulo(columnas[descriptor.valor] ?? 0)))) return;
  const colMoneda = columnas.moneda ?? 0;
  if (colMoneda >= 1 && contenido.valores(colMoneda).some((v) => !/^\s*(cop|pesos?|\$)\s*$/i.test(String(v)))) columnas.moneda = 0;
}

const CUENTA_DE_ACTIVOS = /^1[567]\d{2}/;
const NO_ES_LA_CUENTA_DEL_COSTO = /depr|\bdep\b|gasto|\bgto\b|correc|ajuste|valoriz|deterior/;
const TITULO_DE_CUENTA = /cta|cuenta|grupo|clase|tipo|codigo|puc|contable|categoria/;

/** Cuántos caracteres van antes de la cuenta («AF151605» → 2), o -1 si la columna no trae cuentas. */
function caracteresAntesDeLaCuenta(valores: readonly unknown[]): number {
  if (valores.length < 3) return -1;
  for (let n = 0; n <= 6; n++) {
    const cumplen = valores.filter((v) => CUENTA_DE_ACTIVOS.test(texto(v).slice(n)) && (n === 0 || /[A-Za-z]/.test(texto(v).slice(0, n)))).length;
    if (cumplen / valores.length >= 0.9) return n;
  }
  return -1;
}

/** Activos fijos: la cuenta de cada activo y el juego costo, depreciación y neto que cuadra entre sí. */
export function ajustarActivos(contenido: ContenidoHoja, spec: SpecModulo, normalizar: Normalizar): void {
  const { columnas } = spec;
  if (contenido.detalle.length < 3) return;
  const titulo = (c: number) => normalizar(contenido.titulo(c));
  const deCuenta = (c: number) => caracteresAntesDeLaCuenta(contenido.valores(c));
  if ((columnas.grupo ?? 0) < 1 || deCuenta(columnas.grupo) < 0) {
    const libres = ocupadas({ ...columnas, grupo: 0 });
    for (let c = 1; c <= contenido.ancho; c++) {
      if (libres.has(c) || !TITULO_DE_CUENTA.test(titulo(c)) || NO_ES_LA_CUENTA_DEL_COSTO.test(titulo(c))) continue;
      if (contenido.perfil(c).llenas < contenido.detalle.length * 0.9 || deCuenta(c) < 0) continue;
      columnas.grupo = c;
      break;
    }
  }
  // La cuenta va dentro del código del activo («1520010500001», LAMINAIRE).
  if ((columnas.grupo ?? 0) < 1 && (columnas.placa ?? 0) >= 1) {
    const codigos = contenido.valores(columnas.placa);
    if (codigos.length >= 3 && codigos.every((v) => texto(v).length >= 8) && deCuenta(columnas.placa) === 0) columnas.grupo = columnas.placa;
  }
  if ((columnas.grupo ?? 0) >= 1) {
    const antes = deCuenta(columnas.grupo);
    if (antes > 0) spec.prefijoClasificador = antes;
  }

  const propuestas = { costo: columnas.costo ?? 0, depreciacion: columnas.depreciacion ?? 0, valorNeto: columnas.valorNeto ?? 0 };
  const importes = importesDeActivos(contenido, propuestas, normalizar);
  if (!importes) return;
  const componentes = ([["adiciones", 1], ["mejoras", 1], ["valorizacion", 1], ["deterioro", -1]] as const)
    .filter(([rol]) => (columnas[rol] ?? 0) >= 1)
    .map(([rol, signo]) => ({ rol, columna: columnas[rol], signo }));
  if (importes.costo !== propuestas.costo && propuestas.costo >= 1 && componentes.length > 0) {
    // El costo nuevo solo sirve si ya trae dentro las mejoras y demás: si no, se perderían o se
    // contarían dos veces.
    if (!yaIncluye(contenido, importes.costo, propuestas.costo, componentes)) return;
    for (const c of componentes) columnas[c.rol] = 0;
  }
  const nuevas = new Set([importes.costo, importes.depreciacion, importes.valorNeto]);
  for (const rol of Object.keys(columnas)) if (nuevas.has(columnas[rol])) columnas[rol] = 0;
  Object.assign(columnas, importes);
}

/**
 * Ingresos: la base de la venta cuando el archivo trae la base, el IVA y el total. Devuelve si el
 * valor quedó demostrado por esa cuenta: «Total Movimiento» es la base aunque diga «total».
 */
export function ajustarValorDeIngresos(contenido: ContenidoHoja, columnas: Columnas, rolValor: string, normalizar: Normalizar): boolean {
  const base = baseSinImpuestos(contenido, normalizar);
  if (!base) return false;
  const actual = columnas[rolValor] ?? 0;
  if (actual >= 1 && actual !== base.conImpuestos && YA_SIN_IMPUESTOS.test(normalizar(contenido.titulo(actual)))) return false;
  if (Object.entries(columnas).some(([rol, c]) => rol !== rolValor && c === base.base)) return false;
  columnas[rolValor] = base.base;
  return true;
}
