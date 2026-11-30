// Mapa del proceso: la franja de pasos que va arriba de Balance y de los Módulos. Lógica
// PURA: cada pantalla entrega qué pasos ya se cumplieron (con lo que ya calculó) y aquí se
// decide cuál es el paso en el que está el usuario. No consulta nada.

import { etiquetaAgruparPor, type AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";

/** Un paso tal como lo entrega la pantalla. `detalle` dice qué falta para cumplirlo. */
export type PasoEntrada = { clave: string; titulo: string; hecho: boolean; detalle?: string | null };

export type EstadoPaso = "hecho" | "actual" | "pendiente";

export type PasoMapa = { clave: string; titulo: string; estado: EstadoPaso; detalle: string | null };

/**
 * El primer paso sin cumplir es el ACTUAL («estás aquí»); los demás sin cumplir quedan
 * pendientes. Un paso posterior ya cumplido se muestra cumplido aunque falte uno anterior
 * (p. ej. alertas atendidas con el mapeo incompleto): el mapa informa, no impone el orden.
 */
export function armarMapa(pasos: readonly PasoEntrada[]): PasoMapa[] {
  let hayActual = false;
  return pasos.map((p) => {
    const estado: EstadoPaso = p.hecho ? "hecho" : hayActual ? "pendiente" : "actual";
    if (estado === "actual") hayActual = true;
    return { clave: p.clave, titulo: p.titulo, estado, detalle: p.detalle?.trim() || null };
  });
}

/** El paso en el que está el usuario; null cuando todo el proceso terminó. */
export function pasoActual(mapa: readonly PasoMapa[]): PasoMapa | null {
  return mapa.find((p) => p.estado === "actual") ?? null;
}

const plural = (n: number, uno: string, varios: string): string => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

// ---------------- Balance ----------------

const TITULOS_BALANCE = {
  borrador: "Borrador",
  cargue: "Cargue",
  mapeo: "Mapeo completo",
  alertas: "Alertas atendidas",
  prevalidador: "Prevalidador aprobado",
  habilitado: "Habilitado para cierre",
  cerrado: "Balance cerrado",
} as const;

/** Mapa en la pantalla del BORRADOR de balance: lo que falta para cargarlo. */
export function mapaBorradorBalance(p: { motivoNoCargable: string | null }): PasoMapa[] {
  return armarMapa([
    { clave: "borrador", titulo: TITULOS_BALANCE.borrador, hecho: true },
    { clave: "cargue", titulo: TITULOS_BALANCE.cargue, hecho: false, detalle: p.motivoNoCargable ?? "El borrador está listo: usa «Cargar balance»." },
    { clave: "mapeo", titulo: TITULOS_BALANCE.mapeo, hecho: false },
    { clave: "alertas", titulo: TITULOS_BALANCE.alertas, hecho: false },
    { clave: "prevalidador", titulo: TITULOS_BALANCE.prevalidador, hecho: false },
    { clave: "habilitado", titulo: TITULOS_BALANCE.habilitado, hecho: false },
    { clave: "cerrado", titulo: TITULOS_BALANCE.cerrado, hecho: false },
  ]);
}

export type EntradaMapaBalance = {
  /** Cuentas sin homologar al plan estándar. */
  sinMapeo: number;
  /** Cuentas con naturaleza contraria sin «Dar OK». */
  alertasPendientes: number;
  /** Por qué el prevalidador no deja cerrar; null = aprobado y vigente. */
  mensajePrevalidador: string | null;
  /** Por qué no se puede cerrar todavía; null = se puede cerrar. */
  mensajeCierre: string | null;
  cerrado: boolean;
};

/** Mapa en la pantalla del BALANCE cargado. Cerrado = todo cumplido (así quedó en firme). */
export function mapaBalance(p: EntradaMapaBalance): PasoMapa[] {
  const c = p.cerrado;
  return armarMapa([
    { clave: "borrador", titulo: TITULOS_BALANCE.borrador, hecho: true },
    { clave: "cargue", titulo: TITULOS_BALANCE.cargue, hecho: true },
    {
      clave: "mapeo", titulo: TITULOS_BALANCE.mapeo, hecho: c || p.sinMapeo === 0,
      detalle: `${plural(p.sinMapeo, "cuenta sin homologar", "cuentas sin homologar")} al plan estándar.`,
    },
    {
      clave: "alertas", titulo: TITULOS_BALANCE.alertas, hecho: c || p.alertasPendientes === 0,
      detalle: `${plural(p.alertasPendientes, "cuenta con naturaleza contraria", "cuentas con naturaleza contraria")} sin «Dar OK».`,
    },
    { clave: "prevalidador", titulo: TITULOS_BALANCE.prevalidador, hecho: c || p.mensajePrevalidador === null, detalle: p.mensajePrevalidador },
    { clave: "habilitado", titulo: TITULOS_BALANCE.habilitado, hecho: c || p.mensajeCierre === null, detalle: p.mensajeCierre },
    { clave: "cerrado", titulo: TITULOS_BALANCE.cerrado, hecho: c, detalle: "Ya se puede cerrar: usa «Cerrar balance»." },
  ]);
}

// ---------------- Módulos ----------------

const TITULOS_MODULO = {
  patron: "Patrón",
  borrador: "Borrador",
  cargue: "Cargue",
  cuentas: "Asignación de cuentas",
  cruce: "Cruce contable",
  marcas: "Alertas y marcas atendidas",
  habilitado: "Habilitado para cierre",
  cerrado: "Conciliación en firme",
} as const;

/** Mapa en la pantalla del BORRADOR de un módulo. */
export function mapaBorradorModulo(p: { motivoNoConfirmable?: string | null } = {}): PasoMapa[] {
  return armarMapa([
    { clave: "patron", titulo: TITULOS_MODULO.patron, hecho: true },
    { clave: "borrador", titulo: TITULOS_MODULO.borrador, hecho: true },
    { clave: "cargue", titulo: TITULOS_MODULO.cargue, hecho: false, detalle: p.motivoNoConfirmable ?? "Revisa el borrador y confírmalo para cargarlo." },
    { clave: "cuentas", titulo: TITULOS_MODULO.cuentas, hecho: false },
    { clave: "cruce", titulo: TITULOS_MODULO.cruce, hecho: false },
    { clave: "marcas", titulo: TITULOS_MODULO.marcas, hecho: false },
    { clave: "habilitado", titulo: TITULOS_MODULO.habilitado, hecho: false },
    { clave: "cerrado", titulo: TITULOS_MODULO.cerrado, hecho: false },
  ]);
}

export type EntradaMapaModulo = {
  /** Conceptos del cargue sin cuenta contable asignada. */
  sinCuenta: number;
  /** Conceptos asignados a más de una cuenta. */
  multiAsignado: number;
  /** El cruce contable se pudo calcular (hay balance cerrado y nada lo bloquea). */
  cruceCalculado: boolean;
  /** Por qué no hay cruce (falta el balance cerrado, el prevalidador, etc.). */
  motivoSinCruce: string | null;
  /** Diferencias sin marca vigente (cédula, terceros y control de deducciones). */
  marcasPendientes: number;
  /** Cartera y CxP: terceros con obligaciones de más de 360 días sin marcas que expliquen su saldo. */
  obligacionesAntiguasPendientes?: number;
  /** Alertas sin comentario, sin aprobación del Senior o con comentario por revisar. */
  alertasPendientes: number;
  /** Por qué no se puede cerrar en firme todavía; null = se puede cerrar. */
  motivoNoCerrable: string | null;
  enFirme: boolean;
};

/**
 * Paso OPCIONAL que corre en paralelo a los pasos del proceso: no cuenta para el «estás aquí» ni
 * bloquea nada. Va debajo de la franja con su aviso y un enlace para resolverlo.
 */
export type PasoParalelo = {
  clave: string;
  titulo: string;
  hecho: boolean;
  /** Lo primero que se lee del aviso. */
  titular: string;
  /** La explicación que lo acompaña. */
  detalle: string;
  enlace: { href: string; texto: string };
};

/**
 * Nómina: el catálogo de conceptos del cliente (/config/conceptos-nomina), en paralelo al
 * proceso. Cuenta como cargado si tiene conceptos guardados por la dimensión con que se agrupa
 * este archivo («Agrupar por»): los de otra dimensión no se usan en la asignación de cuentas.
 */
export function pasoCatalogoConceptosNomina(p: {
  clienteId: number;
  agruparPor: AgruparPorNomina;
  /** Conceptos del catálogo del cliente (por centro de costo), por dimensión. */
  porDimension: Partial<Record<AgruparPorNomina, number>>;
}): PasoParalelo {
  const total = Object.values(p.porDimension).reduce((s: number, n) => s + (n ?? 0), 0);
  const enDimension = p.porDimension[p.agruparPor] ?? 0;
  const base = { clave: "catalogo-conceptos", titulo: "Catálogo de conceptos (opcional)" };
  const href = `/config/conceptos-nomina?cliente=${p.clienteId}`;
  if (enDimension > 0) {
    return {
      ...base,
      hecho: true,
      titular: `Este cliente ya tiene cargado un catálogo de conceptos de nómina: ${plural(total, "concepto", "conceptos")}.`,
      detalle: "La asignación de cuentas lo usa. Si cambió, lo puedes reemplazar o editar.",
      enlace: { href, texto: "Ver catálogo" },
    };
  }
  // Agrupado por la cuenta contable del cliente, cada renglón cruza por su cuenta: el catálogo (que
  // la carga guarda por código o por nombre) no interviene.
  if (p.agruparPor === "cuenta") {
    return {
      ...base,
      hecho: false,
      titular: total === 0
        ? "Este cliente NO tiene cargado un catálogo de conceptos de nómina."
        : `Este cliente tiene un catálogo de conceptos de nómina (${plural(total, "concepto", "conceptos")}).`,
      detalle: "Este archivo se agrupa por la cuenta contable del cliente: cruza por esa cuenta y no necesita el catálogo.",
      enlace: { href, texto: total === 0 ? "Cargar catálogo" : "Ver catálogo" },
    };
  }
  if (total === 0) {
    return {
      ...base,
      hecho: false,
      titular: "Este cliente NO tiene cargado un catálogo de conceptos de nómina.",
      detalle: "Recuerda que es opcional y puede facilitarte la asignación de cuentas.",
      enlace: { href, texto: "Cargar catálogo" },
    };
  }
  return {
    ...base,
    hecho: false,
    titular: `Este cliente tiene un catálogo de conceptos de nómina (${plural(total, "concepto", "conceptos")}), pero ninguno por «${etiquetaAgruparPor(p.agruparPor)}».`,
    detalle: "Así se agrupa este archivo, de modo que el catálogo no ayudará en la asignación de cuentas. Es opcional: puedes cargarlo con esa llave.",
    enlace: { href, texto: "Ver catálogo" },
  };
}

/** Mapa en la pantalla del CARGUE de un módulo. En firme = todo cumplido. */
export function mapaCargueModulo(p: EntradaMapaModulo): PasoMapa[] {
  const f = p.enFirme;
  const faltaCuentas = [
    p.sinCuenta > 0 ? plural(p.sinCuenta, "concepto sin cuenta", "conceptos sin cuenta") : null,
    p.multiAsignado > 0 ? plural(p.multiAsignado, "concepto con más de una cuenta", "conceptos con más de una cuenta") : null,
  ].filter(Boolean).join(" y ");
  const antiguas = p.obligacionesAntiguasPendientes ?? 0;
  const faltaMarcas = [
    p.marcasPendientes > 0 ? plural(p.marcasPendientes, "diferencia sin marca", "diferencias sin marca") : null,
    antiguas > 0 ? plural(antiguas, "tercero con obligaciones de más de 360 días sin marca", "terceros con obligaciones de más de 360 días sin marca") : null,
    p.alertasPendientes > 0 ? plural(p.alertasPendientes, "alerta por atender", "alertas por atender") : null,
  ].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " y $1");
  const cruceListo = f || p.cruceCalculado;
  return armarMapa([
    { clave: "patron", titulo: TITULOS_MODULO.patron, hecho: true },
    { clave: "borrador", titulo: TITULOS_MODULO.borrador, hecho: true },
    { clave: "cargue", titulo: TITULOS_MODULO.cargue, hecho: true },
    { clave: "cuentas", titulo: TITULOS_MODULO.cuentas, hecho: f || (p.sinCuenta === 0 && p.multiAsignado === 0), detalle: faltaCuentas ? `${faltaCuentas}.` : null },
    { clave: "cruce", titulo: TITULOS_MODULO.cruce, hecho: cruceListo, detalle: p.motivoSinCruce ?? "El cruce contable todavía no se puede calcular." },
    // Sin cruce no hay diferencias que marcar: el paso no se da por cumplido antes de tiempo.
    { clave: "marcas", titulo: TITULOS_MODULO.marcas, hecho: f || (cruceListo && p.marcasPendientes === 0 && antiguas === 0 && p.alertasPendientes === 0), detalle: faltaMarcas ? `${faltaMarcas}.` : null },
    { clave: "habilitado", titulo: TITULOS_MODULO.habilitado, hecho: f || p.motivoNoCerrable === null, detalle: p.motivoNoCerrable },
    { clave: "cerrado", titulo: TITULOS_MODULO.cerrado, hecho: f, detalle: "Ya se puede cerrar la conciliación en firme." },
  ]);
}
