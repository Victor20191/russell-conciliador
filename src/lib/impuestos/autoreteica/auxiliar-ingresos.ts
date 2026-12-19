// Auxiliar de ingresos de AutoReteICA — puro, sin BD ni archivos.
//
// El balance no abre los ingresos por municipio. Para conciliar la base declarada, el cliente saca de su
// ERP un reporte de la clase 4 que sí permite ubicarlos, de dos formas (reunión del 17/Dic/2026):
//  - con el municipio en una columna (MEDIPIEL, SAP: un resumen por centro y cuenta, sin fecha);
//  - con el centro de costo del almacén (BOSI: movimiento por movimiento, con fecha), que se lleva al
//    municipio con la tabla del cliente.
// Aquí se mapean las columnas y se agrega el archivo por cuenta, centro, municipio y mes. Los ingresos
// quedan en positivo (crédito − débito) y las devoluciones y descuentos, en negativo.
import { z } from "zod";
import { montoCelda, textoCelda, valorCelda } from "@/lib/balance/movimientos-tercero";
import {
  problemaMapeoAuxiliarIca,
  rolesDelMapeoIca,
  type FilaAuxiliarIca,
  type MapeoAuxiliarIca,
  type MapeoGuardadoIca,
  type RolAuxiliarIca,
  type TitulosMapeoIca,
} from "./auxiliar-mapeo";
import { mesDePalabra, normalizarTextoMunicipio } from "./municipios";

// ---------------------------------------------------------------------------------------------
// Mapeo de columnas
// ---------------------------------------------------------------------------------------------

const columna = z.number().int().min(0).max(300);

/** Columnas contadas desde 1; 0 = el archivo no la trae. */
export const MapeoAuxiliarIcaSchema = z
  .object({
    hoja: z.string().max(200),
    filaEncabezado: z.number().int().min(1).max(100),
    cuenta: columna,
    nombreCuenta: columna,
    municipio: columna,
    centro: columna,
    nombreCentro: columna,
    fecha: columna,
    modo: z.enum(["debito_credito", "importe"]),
    debito: columna,
    credito: columna,
    importe: columna,
  })
  .superRefine((m, ctx) => {
    const problema = problemaMapeoAuxiliarIca(m);
    if (problema) ctx.addIssue({ code: "custom", message: problema });
  });

const claveEncabezado = (v: unknown) => normalizarTextoMunicipio(textoCelda(v)).toLowerCase();

const PATRONES: Record<RolAuxiliarIca, readonly RegExp[]> = {
  // El nombre de la cuenta se busca antes que la cuenta: «Desc cta mayor» también dice «cta».
  nombreCuenta: [/^(nombre|desc\w*|denominacion)( de)?( la)? (cuenta|cta)\b/],
  cuenta: [/^cuenta$/, /^(cod|codigo|numero|no)( de)?( la)? (cuenta|cta)\b/, /^(cuenta|cta)\b/],
  municipio: [/^(municipio|ciudad)$/, /^(nombre|desc\w*)( del?)?( la)? (municipio|ciudad)\b/, /^(?!.*\b(nit|cod|codigo)\b).*\b(municipio|ciudad)\b/],
  nombreCentro: [/^(nombre|desc\w*|denominacion)( del?)? (centro|almacen|tienda|sucursal)\b/],
  centro: [/^(cod |codigo )?centros?( de)? costos?$/, /^(cod|codigo)( de)? (centro|almacen|tienda|sucursal)\b/, /^(centro|ceco|almacen|tienda|sucursal)\b/],
  fecha: [/^fecha( de)?( contab\w*| documento| doc| movimiento)?$/, /^(mes|periodo)$/],
  debito: [/^(db|deb|debe|debito|debitos)$/, /^(valor |total |saldo )?(de )?(debito|debitos|debe)\b/],
  credito: [/^(cr|cre|haber|credito|creditos)$/, /^(valor |total |saldo )?(de )?(credito|creditos|haber)\b/],
  importe: [/^neto$/, /^importe en moneda local$/, /^importe\b/, /\bneto\b/, /^(valor|monto|saldo)( total| final)?$/],
};
const ORDEN_BUSQUEDA: readonly RolAuxiliarIca[] = ["nombreCuenta", "cuenta", "municipio", "nombreCentro", "centro", "fecha", "debito", "credito", "importe"];

/** Las columnas que se reconocen por su título. Lo que no se reconoce queda en 0, para elegirlo. */
export function sugerirMapeoAuxiliarIca(encabezados: readonly string[], hoja: string, filaEncabezado: number): MapeoAuxiliarIca {
  const claves = Array.from(encabezados, claveEncabezado);
  const usadas = new Set<number>();
  const hallada = {} as Record<RolAuxiliarIca, number>;
  for (const rol of ORDEN_BUSQUEDA) {
    hallada[rol] = 0;
    for (const patron of PATRONES[rol]) {
      const i = claves.findIndex((c, idx) => !usadas.has(idx) && patron.test(c));
      if (i < 0) continue;
      usadas.add(i);
      hallada[rol] = i + 1;
      break;
    }
  }
  const porLados = hallada.debito > 0 && hallada.credito > 0;
  return { hoja, filaEncabezado, ...hallada, modo: porLados ? "debito_credito" : "importe", ...(porLados ? { importe: 0 } : { debito: 0, credito: 0 }) };
}

/**
 * La fila de títulos: la primera con una columna de cuenta y al menos otras tres con texto. Los
 * parámetros que SAP escribe arriba del reporte («Cuenta de mayor | 4*») tienen menos columnas.
 */
export function filaEncabezadoAuxiliarIca(filas: readonly (readonly unknown[])[]): number {
  const i = filas.findIndex((f) => {
    const textos = Array.from(f, claveEncabezado).filter(Boolean);
    return textos.length >= 4 && textos.some((t) => /\b(cuenta|cta)\b/.test(t)) && !textos.some((t) => /^\d{4,}$/.test(t));
  });
  return i >= 0 ? i + 1 : 1;
}

export function titulosDelMapeoIca(m: MapeoAuxiliarIca, encabezados: readonly string[]): TitulosMapeoIca {
  const titulos: TitulosMapeoIca = {};
  for (const r of rolesDelMapeoIca(m.modo)) {
    const titulo = m[r] > 0 ? encabezados[m[r] - 1] : undefined;
    if (titulo && claveEncabezado(titulo)) titulos[r] = titulo;
  }
  return titulos;
}

/**
 * El mapeo del último archivo del cliente, si el de ahora trae los mismos títulos (aunque hayan
 * cambiado de lugar). null = no es el mismo formato: se usa lo que se reconoce.
 */
export function mapeoRecordadoIca(
  encabezados: readonly string[],
  hoja: string,
  filaEncabezado: number,
  guardado: MapeoGuardadoIca | null,
): MapeoAuxiliarIca | null {
  if (!guardado || Object.keys(guardado.titulos).length === 0) return null;
  const claves = Array.from(encabezados, claveEncabezado);
  const m: MapeoAuxiliarIca = {
    hoja, filaEncabezado, cuenta: 0, nombreCuenta: 0, municipio: 0, centro: 0, nombreCentro: 0, fecha: 0, modo: guardado.modo, debito: 0, credito: 0, importe: 0,
  };
  for (const r of rolesDelMapeoIca(guardado.modo)) {
    const titulo = guardado.titulos[r];
    if (!titulo) continue;
    const i = claves.indexOf(claveEncabezado(titulo));
    if (i < 0) return null;
    m[r] = i + 1;
  }
  return problemaMapeoAuxiliarIca(m) ? null : m;
}

// ---------------------------------------------------------------------------------------------
// Celdas
// ---------------------------------------------------------------------------------------------

/** «41-35-24-04», «0041350501», «41351501 VENTAS» → solo el código. Vacío si no empieza por dígitos. */
export function codigoCuentaIca(v: unknown): string {
  const m = /^\s*(\d[\d.\- ]*)/.exec(textoCelda(v));
  return m ? m[1]!.replace(/\D/g, "").replace(/^0+/, "") : "";
}

export type MesDeCeldaIca = { mes: number; anio: number | null };

const enAnio = (anio: number, mes: number): MesDeCeldaIca | null =>
  anio >= 2000 && anio <= 2100 && mes >= 1 && mes <= 12 ? { anio, mes } : null;

/**
 * El mes de una fecha o de una columna de mes: fecha de Excel (también como número de serie), «21/01/2026»,
 * «Ene/21/2026», «2026-01-21», «202601», «01.2026», «Enero» o «1». null si no se reconoce.
 */
export function mesDeCeldaIca(v: unknown): MesDeCeldaIca | null {
  const valor = valorCelda(v);
  if (valor == null || valor === "") return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : enAnio(valor.getUTCFullYear(), valor.getUTCMonth() + 1);
  if (typeof valor === "number" || /^\d+$/.test(String(valor).trim())) {
    const n = Math.floor(Number(valor));
    if (n >= 1 && n <= 12) return { mes: n, anio: null };
    if (n >= 200_001 && n <= 210_012) return enAnio(Math.floor(n / 100), n % 100);
    if (n >= 20_000_101 && n <= 21_001_231) return enAnio(Math.floor(n / 10_000), Math.floor(n / 100) % 100);
    if (n >= 36_526 && n <= 73_415) {
      const d = new Date(Date.UTC(1899, 11, 30) + n * 86_400_000);
      return enAnio(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    return null;
  }
  const partes = normalizarTextoMunicipio(String(valor)).split(" ");
  const palabra = partes.map((p) => (/^[A-Z]/.test(p) ? mesDePalabra(p) : null)).find((m) => m != null) ?? null;
  const numeros = partes.filter((p) => /^\d+$/.test(p)).map(Number);
  if (palabra != null) return { mes: palabra, anio: numeros.find((n) => n >= 2000 && n <= 2100) ?? null };
  if (numeros.length >= 3) {
    // «2026 01 21» o «21 01 2026»; si el segundo no puede ser mes, vino mes primero.
    if (numeros[0]! >= 2000) return enAnio(numeros[0]!, numeros[1]!);
    if (numeros[2]! >= 2000) return enAnio(numeros[2]!, numeros[1]! > 12 ? numeros[0]! : numeros[1]!);
    return null;
  }
  if (numeros.length === 2) return numeros[0]! >= 2000 ? enAnio(numeros[0]!, numeros[1]!) : enAnio(numeros[1]!, numeros[0]!);
  return null;
}

/** Lo que algunos ERP escriben cuando la fila no tiene ciudad o centro. */
const SIN_DATO = new Set(["", "0", "SIN ASIGNAR", "NO ASIGNADO", "SIN CIUDAD", "SIN MUNICIPIO", "N A", "NA", "NINGUNO"]);

/** El texto de la ciudad o el centro; null si la fila no lo trae. */
export function textoUbicacionIca(v: unknown): string | null {
  const texto = textoCelda(v).replace(/\s+/g, " ").slice(0, 200);
  return SIN_DATO.has(normalizarTextoMunicipio(texto)) ? null : texto;
}

// ---------------------------------------------------------------------------------------------
// Agregación
// ---------------------------------------------------------------------------------------------

type Acumulado = Omit<FilaAuxiliarIca, "valor"> & { centavos: number; filas: number };

export type AgregadoAuxiliarIca = {
  renglones: Map<string, Acumulado>;
  anio: number;
  filasLeidas: number;
  filasUsadas: number;
  /** Filas de cuentas que no son de la clase 4: no entran. */
  filasOtraClase: number;
  /** Filas de la clase 4 de otro año: no entran. */
  filasOtroAnio: number;
  /** Primeras filas con un valor o una fecha que no se pudo leer: impiden guardar. */
  valoresIlegibles: number[];
  fechasIlegibles: number[];
};

const MAX_ILEGIBLES = 10;

export function nuevoAgregadoIca(anio: number): AgregadoAuxiliarIca {
  return { renglones: new Map(), anio, filasLeidas: 0, filasUsadas: 0, filasOtraClase: 0, filasOtroAnio: 0, valoresIlegibles: [], fechasIlegibles: [] };
}

const nombreDe = (celdas: readonly unknown[], c: number) => (c > 0 ? textoCelda(celdas[c]).slice(0, 200) || null : null);

/** Suma una fila. `celdas[n]` es la columna n, contada desde 1 (como la entrega `exceljs`). */
export function agregarFilaAuxiliarIca(a: AgregadoAuxiliarIca, celdas: readonly unknown[], m: MapeoAuxiliarIca, numeroFila: number): void {
  const cuenta = codigoCuentaIca(celdas[m.cuenta]);
  if (!cuenta) return; // títulos repetidos, totales y filas en blanco
  a.filasLeidas += 1;
  if (!cuenta.startsWith("4")) {
    a.filasOtraClase += 1;
    return;
  }
  let valor: number | null;
  if (m.modo === "importe") valor = montoCelda(celdas[m.importe]);
  else {
    const debito = montoCelda(celdas[m.debito]);
    const credito = montoCelda(celdas[m.credito]);
    valor = debito == null || credito == null ? null : credito - debito;
  }
  if (valor == null) {
    if (a.valoresIlegibles.length < MAX_ILEGIBLES) a.valoresIlegibles.push(numeroFila);
    return;
  }
  let mes: number | null = null;
  if (m.fecha > 0) {
    const leido = mesDeCeldaIca(celdas[m.fecha]);
    if (!leido) {
      if (a.fechasIlegibles.length < MAX_ILEGIBLES) a.fechasIlegibles.push(numeroFila);
      return;
    }
    if (leido.anio != null && leido.anio !== a.anio) {
      a.filasOtroAnio += 1;
      return;
    }
    mes = leido.mes;
  }
  a.filasUsadas += 1;
  const centro = m.centro > 0 ? textoUbicacionIca(celdas[m.centro]) : null;
  const municipio = m.municipio > 0 ? textoUbicacionIca(celdas[m.municipio]) : null;
  const llave = [cuenta, centro ?? "", municipio ?? "", mes ?? ""].join("|");
  const centavos = Math.round(valor * 100);
  const previo = a.renglones.get(llave);
  if (previo) {
    previo.centavos += centavos;
    previo.filas += 1;
    previo.nombreCuenta ??= nombreDe(celdas, m.nombreCuenta);
    previo.nombreCentro ??= nombreDe(celdas, m.nombreCentro);
    return;
  }
  a.renglones.set(llave, { cuenta, nombreCuenta: nombreDe(celdas, m.nombreCuenta), centro, nombreCentro: nombreDe(celdas, m.nombreCentro), municipio, mes, centavos, filas: 1 });
}

export type AuxiliarLeidoIca = {
  filas: FilaAuxiliarIca[];
  total: string;
  /** Meses que trae; null si el archivo no tiene fecha. */
  mesDesde: number | null;
  mesHasta: number | null;
  /** El archivo traía el ingreso en negativo (como los saldos de SAP) y se volteó. */
  signoInvertido: boolean;
  /** Cuentas que agrupan a otras del mismo archivo: no se suman, para no contar dos veces. */
  agrupadoras: string[];
};

/** Las cuentas que son el comienzo de otra más larga de la misma lista («4135» si está «41350501»). */
export function cuentasAgrupadorasIca(cuentas: Iterable<string>): Set<string> {
  const todas = [...new Set(cuentas)].sort();
  return new Set(todas.filter((c, i) => todas[i + 1]?.startsWith(c)));
}

export function cerrarAgregadoIca(a: AgregadoAuxiliarIca, modo: MapeoAuxiliarIca["modo"]): AuxiliarLeidoIca {
  const agrupadoras = cuentasAgrupadorasIca([...a.renglones.values()].map((r) => r.cuenta));
  const renglones = [...a.renglones.values()].filter((r) => !agrupadoras.has(r.cuenta));
  const suma = renglones.reduce((t, r) => t + r.centavos, 0);
  // El neto de un ERP suele venir débito − crédito: los ingresos en negativo.
  const signoInvertido = modo === "importe" && suma < 0;
  const pesos = (centavos: number) => ((signoInvertido ? -centavos : centavos) / 100).toFixed(2);
  const meses = renglones.map((r) => r.mes).filter((m): m is number => m != null);
  return {
    filas: renglones
      .filter((r) => r.centavos !== 0)
      .map((r) => ({ cuenta: r.cuenta, nombreCuenta: r.nombreCuenta, centro: r.centro, nombreCentro: r.nombreCentro, municipio: r.municipio, mes: r.mes, valor: pesos(r.centavos) })),
    total: pesos(suma),
    mesDesde: meses.length ? meses.reduce((x, y) => Math.min(x, y)) : null,
    mesHasta: meses.length ? meses.reduce((x, y) => Math.max(x, y)) : null,
    signoInvertido,
    agrupadoras: [...agrupadoras],
  };
}

/** Cuántas filas del archivo quedan en el total: sin las posteriores al corte ni las de cuentas agrupadoras. */
export function filasSumadasIca(a: AgregadoAuxiliarIca, agrupadoras: readonly string[], mesCorte: number): number {
  const fuera = new Set(agrupadoras);
  let filas = 0;
  for (const r of a.renglones.values()) if (!fuera.has(r.cuenta) && (r.mes == null || r.mes <= mesCorte)) filas += r.filas;
  return filas;
}

/** Lo que no se sumó o se cambió al leer el archivo, para mostrarlo con él. */
export function avisosAuxiliarIca(a: AgregadoAuxiliarIca, leido: AuxiliarLeidoIca, posterior: { filas: number; valor: string } | null, enPesos: (valor: string) => string): string[] {
  const avisos: string[] = [];
  const filas = (n: number) => `${n.toLocaleString("es-CO")} ${n === 1 ? "fila" : "filas"}`;
  if (leido.signoInvertido) avisos.push("El archivo trae los ingresos en negativo: aquí se muestran en positivo.");
  if (a.filasOtraClase > 0) avisos.push(`${filas(a.filasOtraClase)} de cuentas que no empiezan por 4 no se sumaron.`);
  if (a.filasOtroAnio > 0) avisos.push(`${filas(a.filasOtroAnio)} con fecha de un año distinto a ${a.anio} no se sumaron.`);
  if (posterior) avisos.push(`Los ingresos posteriores a la fecha de corte (${enPesos(posterior.valor)}) no se sumaron.`);
  if (leido.agrupadoras.length > 0) {
    const algunas = leido.agrupadoras.slice(0, 8).join(", ");
    avisos.push(`No se sumaron las cuentas que agrupan a otras del mismo archivo, para no contarlas dos veces: ${algunas}${leido.agrupadoras.length > 8 ? "…" : ""}.`);
  }
  return avisos;
}
