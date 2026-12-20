// Qué trae de verdad cada columna — puro, sin BD.
//
// El sugeridor reparte las columnas por el TÍTULO, y el título engaña: en KONDOR «Nombre Empresa»
// repite la misma empresa en todas las filas, en QUIFARMA «Cliente» es el nombre y no el NIT, en
// DERMAPAU los títulos van corridos y debajo no hay nada. Aquí se mira el contenido de las filas de
// detalle para responder tres preguntas:
//   1. ¿La columna CONTRADICE el campo? (un NIT sin dígitos, una fecha que trae días): se descarta.
//   2. ¿Es una candidata DÉBIL? (vacía, o siempre el mismo valor): cede ante otra que sí traiga
//      datos, pero se respeta si es la única. Una columna vacía en esta muestra puede venir llena
//      el mes entrante.
//   3. ¿El título está corrido de sus datos?: se proponen las columnas sin título de al lado.
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { esRotuloEdad } from "../cartera/edades";
import { montoConDivisa, normalizarMoneda } from "../cartera/moneda";
import type { RolColumna } from "../descriptores";
import { parsearFechaCelda } from "../nomina/periodo";

/** Filas de detalle que se miran: bastan para el perfil y no cargan los archivos grandes. */
const MAXIMO_FILAS = 3000;
/** Con menos valores que estos no hay evidencia para contradecir un título. */
const MINIMO_VALORES = 3;
/** Por debajo de esta proporción, la columna no trae lo que el campo pide. */
const PROPORCION_MINIMA = 0.3;

export type PerfilColumna = {
  /** Valores no vacíos en las filas de detalle. */
  llenas: number;
  distintos: number;
  cifras: number;
  ceros: number;
  fechas: number;
  /** Enteros de pocas cifras, como los días vencidos. */
  dias: number;
  conLetras: number;
  conDigitos: number;
  /** Un solo dígito, como el de verificación. */
  unDigito: number;
  /** Cinco dígitos o más, como un NIT o una cédula. */
  identificadores: number;
  rangosEdad: number;
  monedas: number;
};

const texto = (v: unknown): string => String(v ?? "").trim();
const vacia = (v: unknown): boolean => v == null || texto(v) === "";

/** Cifra escrita como número o como texto («1.234,50», «(300)», «USD (54,323.40)»). */
export function esCifraDeColumna(v: unknown): boolean {
  if (typeof v === "number") return true;
  if (typeof v !== "string") return false;
  return /^\(?\s*-?\s*\$?\s*\d[\d.,\s]*-?\)?$/.test(v.trim()) || montoConDivisa(v) != null;
}

/** Fecha en cualquiera de las formas que imprimen los ERP, incluidas «20260131» y «31012026». */
export function esFechaDeColumna(v: unknown): boolean {
  if (/^(19|20)\d{2}(0[1-9]|1[0-2])([0-2]\d|3[01])$/.test(texto(v))) return true;
  if (/^([0-2]?\d|3[01])(0[1-9]|1[0-2])(19|20)\d{2}$/.test(texto(v))) return true;
  return parsearFechaCelda(v) != null;
}

const DIAS_MAXIMOS = 18_300;
const esDias = (v: unknown): boolean => {
  const n = typeof v === "number" ? v : /^-?\d{1,5}$/.test(texto(v)) ? Number(texto(v)) : Number.NaN;
  return Number.isInteger(n) && Math.abs(n) <= DIAS_MAXIMOS;
};

/**
 * Las filas de DETALLE de la hoja: las que traen al menos la mitad de las celdas que suele traer una
 * fila llena. Deja fuera las de cliente, cuenta y sección, que tienen pocas, las rotuladas «Total…» y
 * las que repiten el encabezado (QUIFARMA lo imprime 53 veces).
 */
export function filasDeDetalle(hoja: GridHoja, filaEncabezado: number, maxFilas = MAXIMO_FILAS): CeldaCruda[][] {
  const encabezado = hoja.filas[filaEncabezado - 1] ?? [];
  const filas = hoja.filas.slice(filaEncabezado, filaEncabezado + maxFilas);
  const llenas = filas.map((f) => (f ?? []).reduce<number>((n, v) => n + (vacia(v) ? 0 : 1), 0));
  const ordenadas = llenas.filter((n) => n > 0).sort((a, b) => a - b);
  if (ordenadas.length === 0) return [];
  const habitual = ordenadas[Math.floor((ordenadas.length - 1) * 0.9)];
  const minimo = Math.max(2, habitual * 0.5);
  return filas.filter((f, i) => {
    if (llenas[i] < minimo || f.some((v) => typeof v === "string" && /^\s*(?:sub\s*)?total\b/i.test(v))) return false;
    let repetidas = 0;
    for (let c = 0; c < encabezado.length && repetidas < 2; c++) {
      if (typeof f[c] === "string" && !vacia(encabezado[c]) && texto(f[c]) === texto(encabezado[c])) repetidas++;
    }
    return repetidas < 2;
  });
}

export class ContenidoHoja {
  readonly detalle: CeldaCruda[][];
  readonly ancho: number;
  private readonly perfiles = new Map<number, PerfilColumna>();
  private readonly vacias = new Map<number, boolean>();

  constructor(readonly hoja: GridHoja, readonly filaEncabezado: number) {
    this.detalle = filasDeDetalle(hoja, filaEncabezado);
    this.ancho = hoja.filas.reduce((m, f) => Math.max(m, f?.length ?? 0), 0);
  }

  titulo(columna: number): string {
    return texto(this.hoja.filas[this.filaEncabezado - 1]?.[columna - 1]);
  }

  valores(columna: number): CeldaCruda[] {
    return this.detalle.map((f) => f[columna - 1] ?? null).filter((v) => !vacia(v));
  }

  /** Sin un solo dato en TODA la hoja, no solo en las filas que se perfilan. */
  sinDatos(columna: number): boolean {
    let es = this.vacias.get(columna);
    if (es === undefined) {
      es = true;
      for (let r = this.filaEncabezado; es && r < this.hoja.filas.length; r++) es = vacia(this.hoja.filas[r]?.[columna - 1]);
      this.vacias.set(columna, es);
    }
    return es;
  }

  perfil(columna: number): PerfilColumna {
    let p = this.perfiles.get(columna);
    if (p) return p;
    p = { llenas: 0, distintos: 0, cifras: 0, ceros: 0, fechas: 0, dias: 0, conLetras: 0, conDigitos: 0, unDigito: 0, identificadores: 0, rangosEdad: 0, monedas: 0 };
    const distintos = new Set<string>();
    for (const v of this.valores(columna)) {
      const t = texto(v);
      p.llenas++;
      distintos.add(t);
      if (esCifraDeColumna(v)) p.cifras++;
      if (v === 0 || /^0(?:[.,]0+)?$/.test(t)) p.ceros++;
      if (esFechaDeColumna(v)) p.fechas++;
      if (esDias(v)) p.dias++;
      if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(t)) p.conLetras++;
      if (/\d/.test(t)) p.conDigitos++;
      if (/^\d$/.test(t)) p.unDigito++;
      if (t.replace(/\D/g, "").length >= 5) p.identificadores++;
      if (typeof v === "string" && esRotuloEdad(v) != null) p.rangosEdad++;
      if (normalizarMoneda(v) != null) p.monedas++;
    }
    p.distintos = distintos.size;
    this.perfiles.set(columna, p);
    return p;
  }

  /**
   * Columnas SIN título y con datos entre el título anterior y el siguiente, a `maximo` columnas o
   * menos: donde un encabezado corrido o una celda combinada dejó lo que el título nombra.
   */
  vecinasSinTitulo(columna: number, maximo = 3): number[] {
    const vecinas: number[] = [];
    for (const lado of [-1, 1]) {
      for (let paso = 1; paso <= maximo; paso++) {
        const c = columna + lado * paso;
        if (c < 1 || c > this.ancho || this.titulo(c) !== "") break;
        if (this.perfil(c).llenas > 0) vecinas.push(c);
      }
    }
    return vecinas;
  }
}

/**
 * ¿El contenido de la columna CONTRADICE lo que el campo pide? Solo con evidencia (tres valores o
 * más) y por una mayoría clara: ante la duda manda el título.
 */
export function contradiceRol(rol: Pick<RolColumna, "nombre" | "tipo">, p: PerfilColumna): boolean {
  if (p.llenas < MINIMO_VALORES) return false;
  const pocos = (n: number, minimo = PROPORCION_MINIMA) => n / p.llenas < minimo;
  if (rol.tipo === "fecha") return pocos(p.fechas);
  if (rol.nombre === "diasVencidos") return pocos(p.dias);
  if (rol.tipo === "moneda" || rol.tipo === "numero") return pocos(p.cifras);
  switch (rol.nombre) {
    case "nit":
    case "cedula":
      return pocos(p.conDigitos);
    case "nombre":
      return pocos(p.conLetras);
    case "dv":
      return pocos(p.unDigito, 0.5);
    case "edadEtiqueta":
      return pocos(p.rangosEdad);
    case "moneda":
      return pocos(p.monedas, 0.5);
    case "concepto":
      // Importes: una nómina con cada concepto en su propia columna («Concepto 003» y debajo la plata).
      return p.llenas >= 10 && p.cifras / p.llenas >= 0.95 && p.identificadores / p.llenas > 0.5 && p.distintos / p.llenas > 0.5;
    case "tipoDocumento":
      // Casi todos distintos: es el número del documento, no su tipo.
      return p.llenas >= 20 && p.distintos / p.llenas > 0.6;
    default:
      return false;
  }
}

/** Con estas o menos, la columna clasifica los productos y no los identifica. */
const REFERENCIAS_MINIMAS = 5;

/** Campos que identifican cada renglón: con el mismo valor en todos no dicen nada. */
const ROLES_QUE_VARIAN = new Set(["nit", "nombre", "documento", "grupo", "placa", "tercero", "cedula"]);

/** ¿Los valores se repiten tanto que son un TIPO («FAVE», «NDVE») y no el número de un documento? */
export const pareceTipoDeDocumento = (p: PerfilColumna): boolean => p.llenas >= 20 && p.distintos / p.llenas < 0.1;

/**
 * Candidata débil: cede ante otra columna cuyo título también sirva y traiga datos, pero se queda si
 * es la única (un archivo con un solo cliente repite el NIT en todas las filas).
 */
export function esCandidataDebil(rol: Pick<RolColumna, "nombre" | "tipo">, columna: number, contenido: ContenidoHoja): boolean {
  if (contenido.sinDatos(columna)) return true;
  const p = contenido.perfil(columna);
  if (p.llenas === 0 && contenido.detalle.length >= 20) return true;
  if (ROLES_QUE_VARIAN.has(rol.nombre) && p.llenas >= 5 && p.distintos === 1) return true;
  // Todo en cero («Valor trans.» de la auditoría de stocks de SAP, con la cifra en «Valor acumulado»).
  if ((rol.tipo === "moneda" || rol.tipo === "numero") && p.llenas >= 5 && p.ceros === p.llenas) return true;
  // Dos o tres valores en todo el inventario son una clase o una unidad de medida, no la referencia.
  if (rol.nombre === "referencia") return p.llenas >= 20 && p.distintos <= REFERENCIAS_MINIMAS;
  return rol.nombre === "documento" && pareceTipoDeDocumento(p);
}

/**
 * Qué tan bien responde una columna sin título a un campo, de 0 a 1: decide entre las vecinas de un
 * título corrido («Documento» de DERMAPAU tiene al lado el tipo, el número y la cuota).
 */
export function afinidadConRol(rol: Pick<RolColumna, "nombre" | "tipo">, p: PerfilColumna, prefijosCuenta: readonly string[], valores: readonly unknown[]): number {
  if (p.llenas === 0) return 0;
  const parte = (n: number) => n / p.llenas;
  if (rol.nombre === "cuenta") {
    return parte(valores.filter((v) => /^\d{4,12}$/.test(texto(v)) && prefijosCuenta.some((pre) => texto(v).startsWith(pre))).length);
  }
  if (rol.nombre === "documento") return parte(p.conDigitos) * parte(p.distintos);
  if (rol.nombre === "nit" || rol.nombre === "cedula") return parte(p.identificadores);
  if (rol.nombre === "referencia") return p.distintos > REFERENCIAS_MINIMAS ? parte(p.conDigitos) : 0;
  if (rol.nombre === "diasVencidos") return parte(p.dias);
  if (rol.tipo === "fecha") return parte(p.fechas);
  if (rol.tipo === "moneda" || rol.tipo === "numero") return parte(p.cifras);
  return parte(p.conLetras);
}
