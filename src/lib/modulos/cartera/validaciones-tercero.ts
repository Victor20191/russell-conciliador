// VALIDACIONES DEL AUXILIAR POR TERCERO (Cartera y CxP) — puras, sin BD.
//
// Se recalculan al leer, desde el detalle promovido y el cruce por tercero; no se guardan y
// ninguna bloquea: son lo que el auditor tiene que mirar antes de cerrar.
//  - Edades vs total: el archivo trae las dos cosas y no coinciden (RF-CXP-11). Cuando manda
//    la columna (CxP) las edades deberían explicarla; cuando mandan las edades (Cartera) es la
//    columna la que se desvía. En ambos casos faltan baldes o alguien sumó mal. Si la columna
//    trae el saldo del cliente solo en su primera fila (SIIGO), se compara por cliente.
//  - Documento repetido entre terceros: el MISMO documento por el MISMO valor bajo dos
//    terceros distintos. El número solo no basta: en CxP es la factura del proveedor, y dos
//    proveedores emiten su factura 25 sin que nada esté mal.
//  - Posible colisión de clave: dos identificaciones distintas del archivo que terminan en la
//    misma clave con nombres distintos (un NIT de 9 y una cédula de 10 cuyo último dígito
//    resulta ser un DV válido), o una cédula de 10 cuyo núcleo existe como otro tercero.
//  - Saldo contrario a la naturaleza en la contabilidad del tercero, por encima del umbral de
//    `/config/parametros`: un proveedor con saldo débito en 2205, un anticipo con saldo
//    crédito en 1330.
//  - Fecha de corte y días: la fecha a la que el archivo calculó sus días vencidos cuando no es
//    la del cargue, los documentos cuyos días no corresponden al corte, los que están en un
//    balde de edad que no es el suyo y los vencimientos imposibles.
import { claveNit } from "@/lib/nit";
import { controlesFormatoCartera, diferenciasEdadesVsTotal, nivelDeFilas, tipoFormatoDeFilas, type ControlesFormatoCartera, type DiferenciaEdadesFila } from "./controles-formato";
import { leerEdades } from "./detalle-cartera";
import { esRotuloEdad, type RotuloEdad } from "./edades";
import { deducirFechaCorte, diasEntre, fechaISO, type CorteDeducido } from "./fecha-corte";
import { claveSinNit } from "./tercero-cartera";
import type { NivelCartera } from "./saldos-tercero";
import type { FormatoArchivoCartera, TipoFormatoCartera } from "./tipo-formato";
import { nombreComparable, type ResumenCruceTerceroCartera } from "./cruce-tercero-cartera";

/** Filas que se listan por validación; el conteo sí es completo. */
const MAX_FILAS = 200;
/** Holgura en días entre lo que dice el archivo y lo que da el corte (el ERP puede contar el día). */
const TOLERANCIA_DIAS = 1;

export type FilaValidacionTercero = {
  filaNum: number;
  valor: number;
  imputable: boolean;
  nitCanonico: string | null;
  datos: Record<string, unknown>;
  nivel?: string | null;
};

export type DiferenciaEdades = DiferenciaEdadesFila;

export type DocumentoRepetido = {
  documento: string;
  valor: number;
  terceros: { clave: string; nombre: string | null; filas: number[] }[];
};

export type PosibleColision = {
  /** Clave con la que se cruzan (o núcleo compartido). */
  clave: string;
  /** Las identificaciones del archivo que caen en ella, con su nombre. */
  identificaciones: { documento: string; nombre: string | null }[];
};

export type SaldoContrarioTercero = { clave: string; nombre: string | null; cuenta: string; valor: number };

export type DiferenciaDias = {
  filaNum: number;
  tercero: string;
  documento: string | null;
  vencimiento: string;
  diasArchivo: number;
  diasAlCorte: number;
};

export type EdadFueraDeRango = {
  filaNum: number;
  tercero: string;
  documento: string | null;
  rango: string;
  diasAlCorte: number;
};

export type VencimientoAtipico = { filaNum: number; tercero: string; documento: string | null; vencimiento: string };

/** Días vencidos al corte desde los que una obligación es antigua: con más de 360 exige marca. */
export const DIAS_OBLIGACION_ANTIGUA = 360;

/** Una obligación con más de 360 días vencida al corte. */
export type ObligacionAntigua = {
  filaNum: number;
  documento: string | null;
  vencimiento: string | null;
  /** Días vencidos al corte: desde el vencimiento o, sin él, los del archivo. null si sale del rango de edad. */
  dias: number | null;
  /** Rango(s) de edad del archivo de donde sale el saldo, cuando la fila no trae vencimiento ni días. */
  rango: string | null;
  /** Saldo de la obligación con más de 360 días. */
  valor: number;
};

/** Un tercero con obligaciones de más de 360 días: el renglón que exige marca. */
export type TerceroObligacionesAntiguas = {
  clave: string;
  nombre: string | null;
  /** Obligaciones (filas del archivo) con saldo de más de 360 días. */
  cantidad: number;
  /** Σ de ese saldo: la cifra que explican sus marcas. */
  saldo: number;
  /** Las primeras, para listarlas. */
  obligaciones: ObligacionAntigua[];
};

/** Las obligaciones con más de 360 días del cargue, por tercero (de mayor a menor saldo). */
export type ObligacionesAntiguas = {
  /** Obligaciones en total. */
  cantidad: number;
  saldo: number;
  terceros: TerceroObligacionesAntiguas[];
  /**
   * Saldo en un rango abierto que empieza antes de los 360 días («Más de 90»), en filas sin
   * vencimiento ni días: no se puede saber si pasa de 360. Se informa; no exige marca.
   */
  sinMedir: { cantidad: number; saldo: number; rangos: string[] };
};

/** `suma`: Σ de los importes de TODOS los casos (no solo de los listados); solo donde hay importe. */
type Lista<T> = { cantidad: number; filas: T[]; suma?: number };

export type ValidacionesTercero = {
  /** Controles que pide el tipo de formato del cargue (por documento, por edades o ambos). */
  formato: ControlesFormatoCartera;
  edadesVsTotal: Lista<DiferenciaEdades> & { suma: number };
  documentosRepetidos: { cantidad: number; grupos: DocumentoRepetido[] };
  posiblesColisiones: PosibleColision[];
  saldosContrarios: Lista<SaldoContrarioTercero> & { suma: number };
  /** Fecha de corte del cargue y, cuando es otra, la fecha a la que el archivo calculó sus días. */
  corte: { fecha: string | null; deducido: CorteDeducido | null };
  diasVsCorte: Lista<DiferenciaDias>;
  edadVsCorte: Lista<EdadFueraDeRango>;
  vencimientosAtipicos: Lista<VencimientoAtipico>;
  /** Obligaciones con más de 360 días vencidas al corte: cada tercero exige marca para cerrar. */
  obligacionesAntiguas?: ObligacionesAntiguas;
  /** Alertas en total, para el contador de la pestaña. */
  total: number;
};

const redondear = (v: number): number => Math.round(v * 100) / 100 + 0 || 0;

const numero = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const texto = (v: unknown): string | null => {
  const s = v == null ? "" : String(v).trim();
  return s || null;
};

const nuevaLista = <T>(): Lista<T> => ({ cantidad: 0, filas: [] });
function agregar<T>(lista: Lista<T>, item: T): void {
  lista.cantidad += 1;
  if (lista.filas.length < MAX_FILAS) lista.filas.push(item);
}

/** Naturaleza propia de una cuenta por su clase PUC: activos, gastos y costos débito; pasivos, patrimonio e ingresos crédito. */
export function naturalezaDeCuenta(cuenta: string): "D" | "C" | null {
  const clase = cuenta.trim()[0];
  if (clase === "1" || clase === "5" || clase === "6" || clase === "7") return "D";
  if (clase === "2" || clase === "3" || clase === "4") return "C";
  return null;
}

/** ¿Alguna de las identificaciones lleva un nombre distinto del de las demás? */
function nombresDistintos(identificaciones: readonly { nombre: string | null }[]): boolean {
  const nombres = new Set(identificaciones.map((i) => nombreComparable(i.nombre)).filter((n): n is string => n != null));
  return nombres.size > 1;
}

/**
 * ¿Un documento con `dias` al corte está fuera del balde en que lo puso el archivo? Lo corriente
 * no puede estar vencido; un rango vencido tiene que contener sus días. Un rango que empieza en
 * 0 («0 - 30») admite también lo que aún no vence: varios ERP ponen ahí lo corriente.
 */
function fueraDelBalde(rotulo: RotuloEdad, dias: number): boolean {
  if (rotulo.clase === "corriente") return dias > TOLERANCIA_DIAS;
  if (rotulo.clase !== "vencido" || rotulo.desde == null) return false;
  if (rotulo.desde > 0 && dias < rotulo.desde - TOLERANCIA_DIAS) return true;
  return rotulo.hasta != null && dias > rotulo.hasta + TOLERANCIA_DIAS;
}

/** Fila mínima para las dos validaciones que también corren en el borrador. */
export type FilaReporteTercero = Pick<FilaValidacionTercero, "filaNum" | "valor" | "nitCanonico" | "datos">;

/**
 * El MISMO documento por el MISMO valor bajo dos terceros distintos (o más). El número solo no
 * basta: en CxP es la factura del proveedor y dos proveedores emiten su factura 25 sin error.
 * Es un reporte con errores: bloquea aprobar el borrador.
 */
export function documentosRepetidosEntreTerceros(filas: readonly FilaReporteTercero[]): DocumentoRepetido[] {
  const porDocumento = new Map<string, { documento: string; valor: number; terceros: Map<string, { clave: string; nombre: string | null; filas: number[] }> }>();
  for (const f of filas) {
    const documento = texto(f.datos.documento);
    // Un número de documento lleva dígitos: «IMPSALDO» o «SALDO INICIAL» son rótulos del ERP.
    if (!documento || !/\d/.test(documento) || documento.replace(/[^A-Za-z0-9]/g, "").length < 3 || f.valor === 0) continue;
    const clave = f.nitCanonico ?? claveSinNit(texto(f.datos.nombre));
    if (!clave) continue;
    const tipo = texto(f.datos.tipoDocumento);
    const valor = redondear(f.valor);
    const llave = `${(tipo ?? "").toUpperCase()}|${documento.toUpperCase().replace(/\s+/g, "")}|${valor}`;
    const grupo = porDocumento.get(llave) ?? { documento: tipo ? `${tipo} ${documento}` : documento, valor, terceros: new Map() };
    const tercero = grupo.terceros.get(clave) ?? { clave, nombre: texto(f.datos.nombre), filas: [] };
    tercero.filas.push(f.filaNum);
    grupo.terceros.set(clave, tercero);
    porDocumento.set(llave, grupo);
  }
  return [...porDocumento.values()]
    .filter((g) => g.terceros.size >= 2)
    .map((g) => ({ documento: g.documento, valor: g.valor, terceros: [...g.terceros.values()] }))
    .sort((a, b) => b.terceros.length - a.terceros.length || Math.abs(b.valor) - Math.abs(a.valor) || a.documento.localeCompare(b.documento));
}

/** ¿El año del vencimiento es imposible para el corte? Antes de 1990 o más de 30 años después. */
export function esVencimientoImposible(vencimiento: string, fechaCorte: string): boolean {
  const anio = Number(vencimiento.slice(0, 4));
  return anio < 1990 || anio > Number(fechaCorte.slice(0, 4)) + 30;
}

/** Documentos con un vencimiento imposible para la fecha de corte. Es un reporte con errores: bloquea aprobar el borrador. */
export function vencimientosImposibles(filas: readonly FilaReporteTercero[], fechaCorte: string): Lista<VencimientoAtipico> {
  const lista = nuevaLista<VencimientoAtipico>();
  for (const f of filas) {
    const vencimiento = fechaISO(f.datos.vencimiento);
    if (vencimiento && esVencimientoImposible(vencimiento, fechaCorte)) {
      agregar(lista, { filaNum: f.filaNum, tercero: terceroDeFila(f), documento: texto(f.datos.documento), vencimiento });
    }
  }
  return lista;
}

const terceroDeFila = (f: FilaReporteTercero) => texto(f.datos.nombre) ?? f.nitCanonico ?? texto(f.datos.nit) ?? "—";

/**
 * ¿El rango de edad es todo de más de 360 días? «Más de 360», «360+», «361 - 720». Un rango
 * abierto que empieza antes («Más de 90», «181+») mezcla obligaciones de un lado y del otro.
 */
export function rangoDeObligacionAntigua(rotulo: RotuloEdad): boolean {
  return rotulo.clase === "vencido" && rotulo.desde != null && rotulo.desde >= DIAS_OBLIGACION_ANTIGUA;
}

/** Rango abierto que empieza antes de los 360 días: su saldo no se puede medir contra ellos. */
const rangoAbiertoSinMedir = (rotulo: RotuloEdad): boolean =>
  rotulo.clase === "vencido" && rotulo.desde != null && rotulo.desde < DIAS_OBLIGACION_ANTIGUA && rotulo.hasta == null;

/**
 * OBLIGACIONES CON MÁS DE 360 DÍAS vencidas al corte, por tercero. Cada fila se mide con lo mejor
 * que trae: el vencimiento contra la fecha de corte; sin vencimiento, los días vencidos del archivo;
 * sin ninguno, el saldo en sus rangos de edad de más de 360 días. Un saldo a favor del tercero no
 * envejece, y el vencimiento imposible tiene su propia alerta. Toda obligación con saldo cuenta:
 * cada tercero exige una marca que explique su saldo de más de 360 días para cerrar.
 */
export function obligacionesConMasDe360Dias(filas: readonly FilaReporteTercero[], fechaCorte: string | null): ObligacionesAntiguas {
  const porTercero = new Map<string, TerceroObligacionesAntiguas>();
  const sinMedir = { cantidad: 0, saldo: 0, rangos: new Set<string>() };
  let cantidad = 0;
  let saldo = 0;
  for (const f of filas) {
    let obligacion: ObligacionAntigua | null = null;
    const documento = texto(f.datos.documento);
    const vencimiento = fechaISO(f.datos.vencimiento);
    const diasArchivo = numero(f.datos.diasVencidos);
    if (vencimiento && fechaCorte) {
      if (esVencimientoImposible(vencimiento, fechaCorte)) continue;
      const dias = diasEntre(vencimiento, fechaCorte);
      if (f.valor > 0 && dias > DIAS_OBLIGACION_ANTIGUA) obligacion = { filaNum: f.filaNum, documento, vencimiento, dias, rango: null, valor: redondear(f.valor) };
    } else if (diasArchivo != null && Number.isInteger(diasArchivo)) {
      if (f.valor > 0 && diasArchivo > DIAS_OBLIGACION_ANTIGUA) obligacion = { filaNum: f.filaNum, documento, vencimiento, dias: diasArchivo, rango: null, valor: redondear(f.valor) };
    } else {
      let antiguo = 0;
      const rangos: string[] = [];
      for (const [etiqueta, importe] of Object.entries(leerEdades(f.datos) ?? {})) {
        const rotulo = esRotuloEdad(etiqueta);
        if (!rotulo || importe === 0) continue;
        if (rangoDeObligacionAntigua(rotulo)) {
          antiguo += importe;
          rangos.push(etiqueta);
        } else if (rangoAbiertoSinMedir(rotulo) && importe > 0) {
          sinMedir.cantidad += 1;
          sinMedir.saldo += importe;
          sinMedir.rangos.add(etiqueta);
        }
      }
      if (redondear(antiguo) > 0) obligacion = { filaNum: f.filaNum, documento, vencimiento: null, dias: null, rango: rangos.join(", "), valor: redondear(antiguo) };
    }
    if (!obligacion) continue;
    const clave = f.nitCanonico ?? claveSinNit(texto(f.datos.nombre)) ?? `fila:${f.filaNum}`;
    const tercero = porTercero.get(clave) ?? { clave, nombre: texto(f.datos.nombre), cantidad: 0, saldo: 0, obligaciones: [] };
    tercero.cantidad += 1;
    tercero.saldo = redondear(tercero.saldo + obligacion.valor);
    if (!tercero.nombre) tercero.nombre = texto(f.datos.nombre);
    if (tercero.obligaciones.length < MAX_FILAS) tercero.obligaciones.push(obligacion);
    porTercero.set(clave, tercero);
    cantidad += 1;
    saldo = redondear(saldo + obligacion.valor);
  }
  const terceros = [...porTercero.values()]
    .map((t) => ({ ...t, obligaciones: t.obligaciones.sort((a, b) => (b.dias ?? Infinity) - (a.dias ?? Infinity) || b.valor - a.valor) }))
    .sort((a, b) => b.saldo - a.saldo || a.clave.localeCompare(b.clave));
  return {
    cantidad,
    saldo,
    terceros,
    sinMedir: { cantidad: sinMedir.cantidad, saldo: redondear(sinMedir.saldo), rangos: [...sinMedir.rangos] },
  };
}

export function validarAuxiliarTercero(input: {
  filas: readonly FilaValidacionTercero[];
  cruce: ResumenCruceTerceroCartera | null;
  /** Naturaleza del módulo: con ella llegan firmados los valores del cruce. */
  naturaleza?: "D" | "C";
  /** Umbral de saldos contrarios de `/config/parametros`. */
  umbralNaturaleza: number;
  /** Fecha de corte del cargue (AAAA-MM-DD); sin ella no se evalúan los días. */
  fechaCorte?: string | null;
  /** Nivel que imputa en el cargue y formatos de sus archivos (`formatos_cartera`). */
  /** Sin él, el del nivel de las filas (tercero si no dicen nada). */
  nivelImputable?: NivelCartera;
  /** null o ausente = cargue anterior: el tipo se deduce de las filas. */
  formatos?: readonly FormatoArchivoCartera[] | null;
  tipoDeducido?: TipoFormatoCartera;
}): ValidacionesTercero {
  const imputables = input.filas.filter((f) => f.imputable);
  const terceroDe = terceroDeFila;

  // ===== Controles del tipo de formato =====
  const nivelImputable = input.nivelImputable ?? nivelDeFilas(input.filas);
  const formato = controlesFormatoCartera({
    filas: input.filas,
    nivelImputable,
    formatos: input.formatos ?? null,
    tipoDeducido: input.tipoDeducido ?? tipoFormatoDeFilas(input.filas, nivelImputable),
  });

  // ===== Edades vs total ===== (en cualquier archivo que traiga las dos cifras; por cliente si
  // el archivo imprime su saldo solo en la primera fila, la misma regla de «Validación del archivo»)
  const edades = { ...nuevaLista<DiferenciaEdades>(), suma: 0 };
  for (const diferencia of diferenciasEdadesVsTotal(input.filas).diferencias) {
    agregar(edades, diferencia);
    edades.suma = redondear(edades.suma + diferencia.diferencia);
  }

  // ===== Documento repetido entre terceros =====
  const repetidos = documentosRepetidosEntreTerceros(imputables);

  // ===== Posible colisión de clave =====
  // Identificaciones del archivo (solo dígitos) por clave, con el primer nombre que traen.
  const porClave = new Map<string, Map<string, string | null>>();
  for (const f of imputables) {
    if (!f.nitCanonico) continue;
    const documento = claveNit(String(f.datos.nit ?? "")) || f.nitCanonico;
    const documentos = porClave.get(f.nitCanonico) ?? new Map<string, string | null>();
    if (!documentos.get(documento)) documentos.set(documento, texto(f.datos.nombre));
    porClave.set(f.nitCanonico, documentos);
  }
  const colisiones: PosibleColision[] = [];
  for (const [clave, documentos] of porClave) {
    // Dos identificaciones que la clave canónica juntó.
    const identificaciones = [...documentos].map(([documento, nombre]) => ({ documento, nombre }));
    if (identificaciones.length > 1 && nombresDistintos(identificaciones)) {
      colisiones.push({ clave, identificaciones: identificaciones.sort((a, b) => b.documento.length - a.documento.length) });
      continue;
    }
    // Una cédula de 10 cuyo núcleo de 9 es otro tercero del archivo.
    if (!/^\d{10}$/.test(clave) || !porClave.has(clave.slice(0, 9))) continue;
    const delNucleo = [...porClave.get(clave.slice(0, 9))!].map(([documento, nombre]) => ({ documento, nombre }));
    const juntas = [...identificaciones, ...delNucleo];
    if (nombresDistintos(juntas)) colisiones.push({ clave: clave.slice(0, 9), identificaciones: juntas });
  }

  // ===== Saldo contrario a la naturaleza (lado contable del cruce) =====
  const contrarios: SaldoContrarioTercero[] = [];
  if (input.cruce && input.naturaleza) {
    for (const fila of input.cruce.filas) {
      for (const [cuenta, valor] of Object.entries(fila.contable.porCuenta)) {
        const natural = naturalezaDeCuenta(cuenta);
        if (!natural || valor === 0) continue;
        const contrario = natural === input.naturaleza ? valor < 0 : valor > 0;
        if (contrario && Math.abs(valor) > input.umbralNaturaleza) contrarios.push({ clave: fila.clave, nombre: fila.nombre, cuenta, valor });
      }
    }
    contrarios.sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor) || a.clave.localeCompare(b.clave));
  }

  // ===== Fecha de corte y días =====
  const fechaCorte = input.fechaCorte ?? null;
  const deducido = fechaCorte
    ? deducirFechaCorte(imputables.map((f) => ({ vencimiento: f.datos.vencimiento, diasVencidos: f.datos.diasVencidos })))
    : null;
  const diasVsCorte = nuevaLista<DiferenciaDias>();
  const edadVsCorte = nuevaLista<EdadFueraDeRango>();
  const atipicos = nuevaLista<VencimientoAtipico>();
  if (fechaCorte) {
    for (const f of imputables) {
      const vencimiento = fechaISO(f.datos.vencimiento);
      if (!vencimiento) continue;
      const documento = texto(f.datos.documento);
      if (esVencimientoImposible(vencimiento, fechaCorte)) {
        agregar(atipicos, { filaNum: f.filaNum, tercero: terceroDe(f), documento, vencimiento });
        continue;
      }
      // Un saldo a favor del tercero (nota crédito, anticipo) no envejece: los ERP lo dejan en
      // corriente con 0 días (SIESA de Zarzal, 5.146 documentos). Ya lo señala «saldos contrarios».
      if (f.valor < 0) continue;
      const diasAlCorte = diasEntre(vencimiento, fechaCorte);
      const diasArchivo = numero(f.datos.diasVencidos);
      if (diasArchivo != null && Number.isInteger(diasArchivo)) {
        // 0 días en lo que aún no vence es la forma de varios ERP de decir «corriente».
        const cuadra = Math.abs(diasArchivo - diasAlCorte) <= TOLERANCIA_DIAS || (diasArchivo === 0 && diasAlCorte <= 0);
        if (!cuadra) agregar(diasVsCorte, { filaNum: f.filaNum, tercero: terceroDe(f), documento, vencimiento, diasArchivo, diasAlCorte });
      }
      // Solo cuando el documento está en un único balde: repartido entre varios no hay un rango que exigir.
      const conImporte = Object.entries(leerEdades(f.datos) ?? {}).filter(([, v]) => v !== 0);
      if (conImporte.length === 1) {
        const rotulo = esRotuloEdad(conImporte[0][0]);
        if (rotulo && fueraDelBalde(rotulo, diasAlCorte)) {
          agregar(edadVsCorte, { filaNum: f.filaNum, tercero: terceroDe(f), documento, rango: conImporte[0][0], diasAlCorte });
        }
      }
    }
  }
  const corteDeducido = fechaCorte && deducido && deducido.fecha !== fechaCorte ? deducido : null;

  // ===== Obligaciones con más de 360 días ===== (exigen marca por tercero para cerrar)
  const antiguas = obligacionesConMasDe360Dias(imputables, fechaCorte);

  return {
    formato,
    edadesVsTotal: edades,
    documentosRepetidos: { cantidad: repetidos.length, grupos: repetidos.slice(0, MAX_FILAS) },
    posiblesColisiones: colisiones,
    saldosContrarios: {
      cantidad: contrarios.length,
      filas: contrarios.slice(0, MAX_FILAS),
      suma: redondear(contrarios.reduce((t, c) => t + c.valor, 0)),
    },
    corte: { fecha: fechaCorte, deducido: corteDeducido },
    diasVsCorte,
    edadVsCorte,
    vencimientosAtipicos: atipicos,
    obligacionesAntiguas: antiguas,
    total: edades.cantidad + (formato.documentosVsCliente?.diferencias.cantidad ?? 0) + repetidos.length + colisiones.length + contrarios.length
      + (corteDeducido ? 1 : 0) + diasVsCorte.cantidad + edadVsCorte.cantidad + atipicos.cantidad + antiguas.cantidad,
  };
}
