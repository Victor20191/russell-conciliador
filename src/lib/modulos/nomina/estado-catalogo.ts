// Estado del CATÁLOGO DE CONCEPTOS de nómina del cliente frente a un cargue o un borrador: el paso 1
// del mapa del proceso, la alerta de la pantalla y lo que impide cerrar en firme.
//
// El catálogo cuenta como tal si cubre un mínimo (parámetro de alertas) de los conceptos DISTINTOS
// del archivo; no importa el valor ni de dónde tomó cada renglón su cuenta. La salida de un cliente
// que no lo tiene es una declaración justificada, aprobada por el gerente o el socio, que vale
// `MESES_VIGENCIA_SIN_CATALOGO` meses desde la aprobación.
//
// Puro: sin BD. Pruebas en `estado-catalogo.test.ts`.

import { etiquetaAgruparPor, type AgruparPorNomina } from "./agrupar-por";
import { clasificadorCanonico } from "./homologacion";

export const MESES_VIGENCIA_SIN_CATALOGO = 4;
/** Con estos días o menos de vigencia, la pantalla avisa que hay que renovar la declaración. */
export const DIAS_AVISO_RENOVACION = 30;
export const MIN_JUSTIFICACION_SIN_CATALOGO = 10;
export const MAX_JUSTIFICACION_SIN_CATALOGO = 1_000;

export const ESTADOS_DECLARACION = ["pendiente", "aprobada", "rechazada", "retirada"] as const;
export type EstadoDeclaracion = (typeof ESTADOS_DECLARACION)[number];

/** Declaración «el cliente NO tiene catálogo», lista para la pantalla. Vigencia en «AAAA-MM-DD». */
export type DeclaracionSinCatalogo = {
  id: number;
  justificacion: string;
  estado: EstadoDeclaracion;
  declaradoPor: string | null;
  declaradoPorId: number | null;
  declaradoEn: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  notaResolucion: string | null;
  vigenteDesde: string | null;
  vigenteHasta: string | null;
};

/** Una declaración por aprobar en la lista de Inicio; `cargueId` es la Nómina vigente más reciente del cliente. */
export type DeclaracionPorAprobar = { clienteId: number; cliente: string; cargueId: number | null; declaracion: DeclaracionSinCatalogo };

export type CoberturaCatalogo = { enCatalogo: number; total: number };

const SIN_CLASIFICAR = "(sin clasificar)";

/** Cuántos conceptos distintos del archivo existen en el catálogo, para cualquier centro de costo. */
export function coberturaCatalogo(
  agruparPor: AgruparPorNomina,
  conceptosArchivo: readonly string[],
  conceptosCatalogo: readonly string[],
): CoberturaCatalogo {
  const canonicos = (valores: readonly string[]) =>
    new Set(valores.filter((v) => v.trim() !== SIN_CLASIFICAR).map((v) => clasificadorCanonico(agruparPor, v)).filter(Boolean));
  const catalogo = canonicos(conceptosCatalogo);
  const archivo = canonicos(conceptosArchivo);
  return { enCatalogo: [...archivo].filter((c) => catalogo.has(c)).length, total: archivo.size };
}

/** Fecha de calendario + meses; un día que no existe pasa al último del mes (31/Oct + 4 = 28/Feb). */
export function sumarMesesISO(fechaISO: string, meses: number): string {
  const [anio, mes, dia] = fechaISO.split("-").map(Number);
  const indice = anio * 12 + (mes - 1) + meses;
  const a = Math.floor(indice / 12);
  const m = indice % 12;
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${String(m + 1).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/** Vigencia de una aprobación dada el día `aprobadaISO` (fecha de Colombia), ambos días incluidos. */
export function vigenciaDeclaracion(aprobadaISO: string): { desde: string; hasta: string } {
  return { desde: aprobadaISO, hasta: sumarMesesISO(aprobadaISO, MESES_VIGENCIA_SIN_CATALOGO) };
}

export function diasEntreISO(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** La aprobada que cubre esa fecha; con varias, la que vence más tarde. */
export function declaracionVigente(declaraciones: readonly DeclaracionSinCatalogo[], fechaISO: string): DeclaracionSinCatalogo | null {
  return declaraciones
    .filter((d) => d.estado === "aprobada" && d.vigenteDesde != null && d.vigenteHasta != null && d.vigenteDesde <= fechaISO && fechaISO <= d.vigenteHasta)
    .sort((a, b) => b.vigenteHasta!.localeCompare(a.vigenteHasta!) || b.id - a.id)[0] ?? null;
}

export function declaracionPendiente(declaraciones: readonly DeclaracionSinCatalogo[]): DeclaracionSinCatalogo | null {
  return declaraciones.filter((d) => d.estado === "pendiente").sort((a, b) => b.id - a.id)[0] ?? null;
}

export type TipoEstadoCatalogo = "no_aplica" | "completo" | "exceptuado" | "en_aprobacion" | "sin_catalogo" | "incompleto";

export type EstadoCatalogoNomina = {
  tipo: TipoEstadoCatalogo;
  clienteId: number;
  agruparPor: AgruparPorNomina;
  cobertura: CoberturaCatalogo;
  /** Conceptos del catálogo del cliente, por cualquier llave. */
  totalCatalogo: number;
  /** Porcentaje mínimo de cobertura vigente. */
  minimo: number;
  vigente: DeclaracionSinCatalogo | null;
  pendiente: DeclaracionSinCatalogo | null;
  /** La última resuelta que no sirve (rechazada o vencida): explica por qué hay que declarar otra vez. */
  anterior: DeclaracionSinCatalogo | null;
  /** Días que le quedan a la vigente; null si no hay. */
  diasRestantes: number | null;
  impideCierre: boolean;
};

export function estadoCatalogoNomina(p: {
  clienteId: number;
  agruparPor: AgruparPorNomina;
  cobertura: CoberturaCatalogo;
  totalCatalogo: number;
  minimo: number;
  declaraciones: readonly DeclaracionSinCatalogo[];
  /** Hoy en Colombia; con la conciliación en firme, el día en que se cerró. */
  fechaISO: string;
}): EstadoCatalogoNomina {
  const vigente = declaracionVigente(p.declaraciones, p.fechaISO);
  const pendiente = declaracionPendiente(p.declaraciones);
  const ultima = [...p.declaraciones].filter((d) => d.estado === "rechazada" || d.estado === "aprobada").sort((a, b) => b.id - a.id)[0] ?? null;
  const anteriorSirve = ultima != null && (ultima.estado === "rechazada" || (ultima.vigenteHasta != null && ultima.vigenteHasta < p.fechaISO));
  // En enteros: 79,9 % no alcanza el 80 % por redondeo.
  const alcanza = p.cobertura.enCatalogo * 100 >= p.minimo * p.cobertura.total;
  let tipo: TipoEstadoCatalogo;
  if (p.agruparPor === "cuenta" || p.cobertura.total === 0) tipo = "no_aplica";
  else if (p.totalCatalogo > 0 && alcanza) tipo = "completo";
  else if (vigente) tipo = "exceptuado";
  else if (pendiente) tipo = "en_aprobacion";
  else tipo = p.totalCatalogo === 0 ? "sin_catalogo" : "incompleto";
  return {
    tipo,
    clienteId: p.clienteId,
    agruparPor: p.agruparPor,
    cobertura: p.cobertura,
    totalCatalogo: p.totalCatalogo,
    minimo: p.minimo,
    vigente,
    pendiente,
    anterior: !vigente && anteriorSirve ? ultima : null,
    diasRestantes: vigente ? diasEntreISO(p.fechaISO, vigente.vigenteHasta!) : null,
    impideCierre: tipo === "en_aprobacion" || tipo === "sin_catalogo" || tipo === "incompleto",
  };
}

/** «5 de 343 conceptos». */
export function textoCobertura(c: CoberturaCatalogo): string {
  return `${c.enCatalogo} de ${c.total} ${c.total === 1 ? "concepto" : "conceptos"}`;
}

/** Qué le falta al paso 1 del mapa; null si está cumplido. */
export function faltaCatalogo(e: EstadoCatalogoNomina): string | null {
  switch (e.tipo) {
    case "sin_catalogo":
      return "El cliente no tiene catálogo de conceptos de nómina.";
    case "incompleto":
      return `Catálogo incompleto: ${textoCobertura(e.cobertura)} (mínimo ${e.minimo} %).`;
    case "en_aprobacion":
      return "Falta que el gerente o el socio apruebe que el cliente no tiene catálogo de conceptos de nómina.";
    default:
      return null;
  }
}

/** Por qué no se puede cerrar en firme; null si el catálogo no lo impide. */
export function motivoCierreCatalogo(e: EstadoCatalogoNomina | null): string | null {
  if (!e?.impideCierre) return null;
  if (e.tipo === "en_aprobacion") return faltaCatalogo(e);
  return `${faltaCatalogo(e)} ${e.tipo === "sin_catalogo" ? "Cárgalo" : "Complétalo"} en Conceptos de nómina, o declara que el cliente no lo tiene para que el gerente o el socio lo apruebe.`;
}

/** Aclara por qué un catálogo cargado no cubre el archivo: está guardado por otra llave. */
export function notaOtraLlave(e: EstadoCatalogoNomina): string | null {
  return e.tipo === "incompleto" && e.cobertura.enCatalogo === 0
    ? `El cliente tiene ${e.totalCatalogo} ${e.totalCatalogo === 1 ? "concepto" : "conceptos"} en su catálogo, pero ninguno coincide por «${etiquetaAgruparPor(e.agruparPor)}», que es como se agrupa este archivo.`
    : null;
}

export const enlaceCatalogo = (clienteId: number): string => `/config/conceptos-nomina?cliente=${clienteId}`;
