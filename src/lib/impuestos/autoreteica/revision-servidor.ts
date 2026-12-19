import "server-only";
import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";
import type { TransactionClient } from "@/lib/concurrency";
import { fechaCalendarioISO, fechaColombiaISO } from "@/lib/fecha-hora";
import { leerBaseCalculadaGuardadaIca, tarifasRecordadasIca, type BaseCalculadaGuardadaIca, type MemoriaBaseCalculadaIca } from "./base-calculada";
import { esClasificacionIca } from "./campos";
import { llaveComparableIca, llavesParaBuscarIca, type HomologacionIca } from "./homologacion";
import { esClaseMunicipioIca, normalizarLecturaIca, parsearLecturaGuardadaIca, type CampoLeidoIca, type DeclaracionLeidaIca } from "./lectura";
import { tiposSancionDeColumnasIca } from "./sanciones";
import { entidadCoincide, type ControlIca } from "./controles";
import { esPeriodicidadIca, type PeriodicidadIca } from "./municipios";
import { digitoVencimientoIca } from "./vencimientos";
import type { PeriodoIca } from "./periodo";
import type { RevisionIcaVista } from "./pantalla";
import {
  anioCorregidoIca,
  COLUMNA_DE_CAMPO_ICA,
  controlesRevisionIca,
  leerCorreccionesIca,
  estadoDesdeGuardadoIca,
  estadoDesdeLecturaIca,
  leerAusentesGuardados,
  leerControlesJsonIca,
  prepararEstadoIca,
  propuestasRenglonesIca,
  type ContextoRevisionIca,
  type EstadoRevisionIca,
  type OtraDeclaracionIca,
  type PropuestaRenglonIca,
  type ValoresConfirmadosIca,
} from "./revision";

// Consultas de «Revisar» y de la confirmación de AutoReteICA (Fase 3). Arman el estado de una
// declaración con lo guardado y, si está por confirmar, con la homologación vigente (la página no
// escribe: la precedencia se calcula en memoria cada vez).

type Db = typeof prisma | TransactionClient;

/** El cargue desde el que se revisa: da el año, el corte y el NIT de los controles. */
export type CargueParaRevisarIca = { id: number; clienteId: number; nombreCliente: string; nitCliente: string; anio: number; mesCorte: number };

const SELECT_DECLARACION = {
  id: true,
  clienteId: true,
  municipioId: true,
  anio: true,
  mesFinal: true,
  periodicidad: true,
  clase: true,
  tipo: true,
  numero: true,
  numeroCorregido: true,
  establecimiento: true,
  estado: true,
  presentada: true,
  borrador: true,
  entidadLeida: true,
  nitLeido: true,
  dvLeido: true,
  razonSocial: true,
  fechaPresentacion: true,
  fechaLimiteLeida: true,
  fechaPago: true,
  base: true,
  autorretencionIca: true,
  sancion1: true,
  sancion2: true,
  intereses: true,
  bomberil: true,
  avisosTableros: true,
  seguridad: true,
  retencionesAFavor: true,
  totalAPagar: true,
  reteicaTerceros: true,
  saldoFavorAnterior: true,
  saldoAFavor: true,
  otroSuma: true,
  otroResta: true,
  tipoSancion1: true,
  cualSancion1: true,
  tipoSancion2: true,
  cualSancion2: true,
  camposAusentes: true,
  baseCalculada: true,
  nombreArchivo: true,
  tipoArchivo: true,
  claveObjeto: true,
  huellaSha256: true,
  lecturaJson: true,
  modeloLectura: true,
  controlesJson: true,
  corregidoAMano: true,
  cargueOrigenId: true,
  cargadoPor: true,
  confirmadoPor: true,
  confirmadoEn: true,
  descartadoPor: true,
  descartadoEn: true,
  reabiertaPor: true,
  reabiertaEn: true,
  motivoReapertura: true,
  creadoEn: true,
  municipio: { select: { id: true, nombre: true, departamento: true, clase: true } },
  campos: { orderBy: { orden: "asc" as const } },
} as const;

export type DeclaracionGuardadaIca = NonNullable<Awaited<ReturnType<typeof leerDeclaracionIcaGuardada>>>;

/** La declaración con sus renglones y su municipio. */
export function leerDeclaracionIcaGuardada(db: Db, id: number) {
  return db.declaracionIcaCargada.findUnique({ where: { id }, select: SELECT_DECLARACION });
}

const fechaIso = (f: Date | null) => (f ? fechaCalendarioISO(f) : null);

/** La declaración leída (la elegida del archivo); si la lectura guardada no se entiende, la arma con lo guardado. */
function leidaDeGuardado(d: DeclaracionGuardadaIca, indice: number): DeclaracionLeidaIca {
  const cruda = parsearLecturaGuardadaIca(d.lecturaJson);
  const leida = cruda.success ? normalizarLecturaIca(cruda.data).declaraciones[indice] : undefined;
  if (leida) return leida;
  const campos: CampoLeidoIca[] = d.campos
    .filter((c) => !c.digitado)
    .map((c) => ({
      orden: c.orden,
      renglon: c.renglon,
      rotulo: c.rotulo,
      columna: c.columna,
      seccion: c.seccion,
      valorTexto: c.valorTexto,
      valor: c.valor == null ? null : Number(c.valor),
      campo: esClasificacionIca(c.campo) ? c.campo : null,
      origenCampo: null,
      llave: c.llave,
    }));
  const presentacion = fechaIso(d.fechaPresentacion);
  const limite = fechaIso(d.fechaLimiteLeida);
  return {
    entidad: d.entidadLeida,
    departamento: null,
    municipioDireccion: null,
    tituloFormulario: null,
    codigoFormato: null,
    clase: d.clase === "auto" || d.clase === "rete_auto" || d.clase === "ica" ? d.clase : null,
    nit: d.nitLeido,
    dv: d.dvLeido,
    razonSocial: d.razonSocial,
    establecimiento: d.establecimiento,
    anio: d.anio,
    periodoImpreso: null,
    periodoNumero: null,
    periodicidadLeida: d.periodicidad,
    opcionUso: null,
    tipo: d.tipo === "correccion" ? "correccion" : "inicial",
    numeroCorregido: d.numeroCorregido,
    presentada: d.presentada,
    constancia: null,
    borrador: d.borrador,
    senalesBorrador: null,
    tipoSancionMarcado: null,
    tiposSancion: {},
    numero: d.numero,
    fechaPresentacion: presentacion ? { texto: presentacion, iso: presentacion } : null,
    fechaLimite: limite ? { texto: limite, iso: limite } : null,
    campos,
  };
}

/**
 * Las homologaciones que pueden decidir el campo de estas llaves: todas las del municipio (también
 * para las casi iguales) y las de otros municipios con la misma llave.
 */
export async function homologacionesParaLlavesIca(db: Db, municipioId: number, llaves: readonly string[]): Promise<HomologacionIca[]> {
  const filas = await db.homologacionCampoIca.findMany({
    where: { OR: [{ municipioId }, ...(llaves.length > 0 ? [{ llave: { in: llavesParaBuscarIca(llaves) } }] : [])] },
    select: { municipioId: true, llave: true, campo: true, usos: true, renglonVisto: true, municipio: { select: { nombre: true } } },
  });
  return filas.flatMap((h) => (esClasificacionIca(h.campo) ? [{ municipioId: h.municipioId, municipio: h.municipio.nombre, llave: h.llave, campo: h.campo, usos: h.usos, renglon: h.renglonVisto }] : []));
}

/** Lo declarado «No viene» en la última declaración confirmada del municipio, de cualquier cliente. */
export async function ausentesUltimaConfirmadaIca(db: Db, municipioId: number, excluirId?: number): Promise<string[]> {
  const ultima = await db.declaracionIcaCargada.findFirst({
    where: { municipioId, estado: "confirmado", ...(excluirId ? { id: { not: excluirId } } : {}) },
    orderBy: [{ confirmadoEn: "desc" }, { id: "desc" }],
    select: { camposAusentes: true },
  });
  return leerAusentesGuardados(ultima?.camposAusentes) ?? [];
}

/** Lo que recuerda la última declaración confirmada del municipio, de cualquier cliente: lo que no viene y con qué renglones se calcula la base. */
export async function ultimaConfirmadaIca(db: Db, municipioId: number, excluirId?: number): Promise<{ ausentes: string[]; baseCalculada: BaseCalculadaGuardadaIca | null }> {
  const ultima = await db.declaracionIcaCargada.findFirst({
    where: { municipioId, estado: "confirmado", ...(excluirId ? { id: { not: excluirId } } : {}) },
    orderBy: [{ confirmadoEn: "desc" }, { id: "desc" }],
    select: { camposAusentes: true, baseCalculada: true },
  });
  return { ausentes: leerAusentesGuardados(ultima?.camposAusentes) ?? [], baseCalculada: leerBaseCalculadaGuardadaIca(ultima?.baseCalculada) };
}

/** Cuántas confirmadas del cliente en el municipio se miran para recordar sus tarifas (tres años de mensuales). */
const CONFIRMADAS_PARA_TARIFAS_ICA = 36;

/**
 * Lo recordado para proponer el cálculo de la base gravable: los renglones de la última confirmada del
 * municipio y la tarifa de cada uno en las confirmadas de este cliente allí (la más reciente). null si
 * la última confirmada no calcula la base.
 */
export async function memoriaBaseCalculadaIca(db: Db, clienteId: number, municipioId: number, ultima: BaseCalculadaGuardadaIca | null): Promise<MemoriaBaseCalculadaIca | null> {
  if (!ultima || ultima.fuentes.length === 0) return null;
  const delCliente = await db.declaracionIcaCargada.findMany({
    where: { clienteId, municipioId, estado: "confirmado" },
    orderBy: [{ confirmadoEn: "desc" }, { id: "desc" }],
    take: CONFIRMADAS_PARA_TARIFAS_ICA,
    select: { baseCalculada: true },
  });
  return { fuentes: ultima.fuentes, tarifas: tarifasRecordadasIca(delCliente.map((x) => leerBaseCalculadaGuardadaIca(x.baseCalculada))) };
}

/** La primera periodicidad válida: la del cargue, la del cliente o la del formulario. */
function elegirPeriodicidad(...candidatas: (string | null | undefined)[]): PeriodicidadIca {
  for (const p of candidatas) if (esPeriodicidadIca(p)) return p;
  return "Mensual";
}

/** Periodicidad elegida para el municipio: la del cargue, la del cliente o la del formulario. */
async function periodicidadElegida(db: Db, cargue: CargueParaRevisarIca, municipioId: number, delFormulario: string | null): Promise<PeriodicidadIca> {
  const [delCargue, delCliente] = await Promise.all([
    db.cargueIcaMunicipio.findUnique({ where: { cargueId_municipioId: { cargueId: cargue.id, municipioId } }, select: { periodicidad: true } }),
    db.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: cargue.clienteId, municipioId } }, select: { periodicidad: true } }),
  ]);
  return elegirPeriodicidad(delCargue?.periodicidad, delCliente?.periodicidad, delFormulario);
}

/** Lo que, además de la declaración, decide su revisión. Se consulta para una o para varias a la vez. */
type DatosRevisionIca = {
  /** «No viene» de la última confirmada del municipio (solo si la declaración no tiene los suyos guardados). */
  ausentesAnterior: readonly string[];
  /** Lo recordado para proponer el cálculo de la base gravable (con la misma condición). */
  memoriaBase: MemoriaBaseCalculadaIca | null;
  /** Las del municipio y las de otros municipios con las llaves de la declaración. */
  homologaciones: HomologacionIca[];
  periodicidad: PeriodicidadIca;
  /** El calendario del municipio para el dígito del NIT del cliente (de las dos periodicidades, si las tiene). */
  vencimientos: readonly { periodicidad: string; mesFinal: number; fecha: Date }[];
  otras: OtraDeclaracionIca[];
};

export type RevisionServidorIca = {
  declaracion: DeclaracionGuardadaIca;
  indice: number;
  periodoLeido: PeriodoIca;
  /** El estado de la lectura, sin cambios (para lo corregido a mano). */
  leida: EstadoRevisionIca;
  /** Lo guardado, sin precedencia nueva. */
  guardado: EstadoRevisionIca;
  /** Lo que se revisa: por confirmar, con la homologación vigente; si no, lo guardado. */
  estado: EstadoRevisionIca;
  /** Por confirmar: la propuesta de cada renglón leído, aunque el usuario lo haya clasificado. */
  propuestas: PropuestaRenglonIca[];
  contexto: ContextoRevisionIca;
  homologaciones: HomologacionIca[];
};

/** Arma la revisión de una declaración del cliente y el año del cargue; null si no es de ese cargue. */
export async function revisionServidorIca(db: Db, cargue: CargueParaRevisarIca, declaracionId: number): Promise<RevisionServidorIca | null> {
  const d = await leerDeclaracionIcaGuardada(db, declaracionId);
  if (!d || d.clienteId !== cargue.clienteId || d.anio !== cargue.anio) return null;
  return revisionDeDeclaracionIca(db, cargue, d);
}

/** Igual que `revisionServidorIca`, con la declaración ya leída. */
export async function revisionDeDeclaracionIca(db: Db, cargue: CargueParaRevisarIca, d: DeclaracionGuardadaIca): Promise<RevisionServidorIca> {
  const ausentesGuardados = leerAusentesGuardados(d.camposAusentes);
  const porConfirmar = d.estado === "por_confirmar";

  const [ultima, homologaciones, periodicidad, vencimientos, otras] = await Promise.all([
    porConfirmar && ausentesGuardados == null ? ultimaConfirmadaIca(db, d.municipioId, d.id) : Promise.resolve(null),
    porConfirmar ? homologacionesParaLlavesIca(db, d.municipioId, d.campos.filter((c) => !c.digitado).map((c) => c.llave)) : Promise.resolve([]),
    periodicidadElegida(db, cargue, d.municipioId, d.periodicidad),
    vencimientosDelDigitoIca(db, cargue, [d.municipioId]),
    db.declaracionIcaCargada.findMany({
      where: { clienteId: d.clienteId, municipioId: d.municipioId, anio: d.anio, estado: { not: "descartado" }, id: { not: d.id } },
      select: { id: true, mesFinal: true, numero: true, establecimiento: true, tipo: true, estado: true },
    }),
  ]);
  const memoriaBase = ultima ? await memoriaBaseCalculadaIca(db, d.clienteId, d.municipioId, ultima.baseCalculada) : null;
  return armarRevisionIca(cargue, d, { ausentesAnterior: ultima?.ausentes ?? [], memoriaBase, homologaciones, periodicidad, vencimientos, otras });
}

/**
 * Los controles de las declaraciones por confirmar tal como los muestra «Revisar» al abrirlas (con la
 * homologación vigente y lo guardado), consultando en bloque: la lista del cargue no usa los que se
 * guardaron al leer el archivo, que pueden haber quedado atrás. Las que no están por confirmar o no
 * son del cliente y el año del cargue no aparecen.
 */
export async function controlesPorConfirmarIca(db: Db, cargue: CargueParaRevisarIca, ids: readonly number[]): Promise<Map<number, ControlIca[]>> {
  const resultado = new Map<number, ControlIca[]>();
  if (ids.length === 0) return resultado;
  const declaraciones = (await db.declaracionIcaCargada.findMany({ where: { id: { in: [...ids] }, estado: "por_confirmar" }, select: SELECT_DECLARACION })).filter(
    (d) => d.clienteId === cargue.clienteId && d.anio === cargue.anio,
  );
  if (declaraciones.length === 0) return resultado;
  const municipioIds = [...new Set(declaraciones.map((d) => d.municipioId))];
  const llavesDe = new Map(declaraciones.map((d) => [d.id, new Set(d.campos.filter((c) => !c.digitado).map((c) => c.llave))]));
  const todasLasLlaves = llavesParaBuscarIca([...llavesDe.values()].flatMap((s) => [...s]));
  const sinAusentesGuardados = [...new Set(declaraciones.filter((d) => leerAusentesGuardados(d.camposAusentes) == null).map((d) => d.municipioId))];

  const [homologaciones, ultimasConfirmadas, delCargue, delCliente, vencimientos, otras] = await Promise.all([
    db.homologacionCampoIca.findMany({
      where: { OR: [{ municipioId: { in: municipioIds } }, ...(todasLasLlaves.length > 0 ? [{ llave: { in: todasLasLlaves } }] : [])] },
      select: { municipioId: true, llave: true, campo: true, usos: true, renglonVisto: true, municipio: { select: { nombre: true } } },
    }),
    // La última confirmada de cada municipio (`distinct` se queda con la primera según el orden).
    sinAusentesGuardados.length > 0
      ? db.declaracionIcaCargada.findMany({
          where: { municipioId: { in: sinAusentesGuardados }, estado: "confirmado" },
          orderBy: [{ confirmadoEn: "desc" }, { id: "desc" }],
          distinct: ["municipioId"],
          select: { municipioId: true, camposAusentes: true, baseCalculada: true },
        })
      : Promise.resolve([]),
    db.cargueIcaMunicipio.findMany({ where: { cargueId: cargue.id, municipioId: { in: municipioIds } }, select: { municipioId: true, periodicidad: true } }),
    db.clienteMunicipioIca.findMany({ where: { clienteId: cargue.clienteId, municipioId: { in: municipioIds } }, select: { municipioId: true, periodicidad: true } }),
    vencimientosDelDigitoIca(db, cargue, municipioIds),
    db.declaracionIcaCargada.findMany({
      where: { clienteId: cargue.clienteId, municipioId: { in: municipioIds }, anio: cargue.anio, estado: { not: "descartado" } },
      select: { id: true, municipioId: true, mesFinal: true, numero: true, establecimiento: true, tipo: true, estado: true },
    }),
  ]);

  const homologacionesIca: HomologacionIca[] = homologaciones.flatMap((h) =>
    esClasificacionIca(h.campo) ? [{ municipioId: h.municipioId, municipio: h.municipio.nombre, llave: h.llave, campo: h.campo, usos: h.usos, renglon: h.renglonVisto }] : [],
  );
  const ausentesPorMunicipio = new Map(ultimasConfirmadas.map((u) => [u.municipioId, leerAusentesGuardados(u.camposAusentes) ?? []]));
  // La base calculada: los renglones de la última confirmada de cada municipio y las tarifas de este cliente allí.
  const calculoPorMunicipio = new Map(ultimasConfirmadas.flatMap((u) => { const b = leerBaseCalculadaGuardadaIca(u.baseCalculada); return b && b.fuentes.length > 0 ? [[u.municipioId, b] as const] : []; }));
  const delClienteConCalculo =
    calculoPorMunicipio.size > 0
      ? await db.declaracionIcaCargada.findMany({
          where: { clienteId: cargue.clienteId, municipioId: { in: [...calculoPorMunicipio.keys()] }, estado: "confirmado" },
          orderBy: [{ confirmadoEn: "desc" }, { id: "desc" }],
          select: { municipioId: true, baseCalculada: true },
        })
      : [];
  const memoriaBaseDe = (municipioId: number): MemoriaBaseCalculadaIca | null => {
    const ultima = calculoPorMunicipio.get(municipioId);
    if (!ultima) return null;
    const guardadas = delClienteConCalculo.filter((x) => x.municipioId === municipioId).slice(0, CONFIRMADAS_PARA_TARIFAS_ICA);
    return { fuentes: ultima.fuentes, tarifas: tarifasRecordadasIca(guardadas.map((x) => leerBaseCalculadaGuardadaIca(x.baseCalculada))) };
  };
  const periodicidadDe = (lista: readonly { municipioId: number; periodicidad: string }[], municipioId: number) => lista.find((p) => p.municipioId === municipioId)?.periodicidad;

  for (const d of declaraciones) {
    const llaves = new Set([...llavesDe.get(d.id)!].map(llaveComparableIca));
    const r = armarRevisionIca(cargue, d, {
      ausentesAnterior: ausentesPorMunicipio.get(d.municipioId) ?? [],
      memoriaBase: memoriaBaseDe(d.municipioId),
      // Lo mismo que `homologacionesParaLlavesIca`: todas las del municipio y las de otros con sus llaves.
      homologaciones: homologacionesIca.filter((h) => h.municipioId === d.municipioId || llaves.has(llaveComparableIca(h.llave))),
      periodicidad: elegirPeriodicidad(periodicidadDe(delCargue, d.municipioId), periodicidadDe(delCliente, d.municipioId), d.periodicidad),
      vencimientos: vencimientos.filter((v) => v.municipioId === d.municipioId),
      otras: otras
        .filter((o) => o.municipioId === d.municipioId && o.id !== d.id)
        .map((o) => ({ id: o.id, mesFinal: o.mesFinal, numero: o.numero, establecimiento: o.establecimiento, tipo: o.tipo, estado: o.estado })),
    });
    resultado.set(d.id, controlesRevisionIca(r.estado, r.contexto).controles);
  }
  return resultado;
}

/**
 * El calendario de vencimientos de los municipios en el año del cargue, para el último dígito del NIT
 * del cliente (sin dígito, ninguno). La periodicidad se elige al armar la revisión.
 */
async function vencimientosDelDigitoIca(db: Db, cargue: CargueParaRevisarIca, municipioIds: readonly number[]) {
  const digito = digitoVencimientoIca(cargue.nitCliente);
  if (digito == null || municipioIds.length === 0) return [];
  return db.vencimientoMunicipioIca.findMany({
    where: { municipioId: { in: [...municipioIds] }, anio: cargue.anio, digito },
    select: { municipioId: true, periodicidad: true, mesFinal: true, fecha: true },
  });
}

/** Arma la revisión con lo consultado (sin tocar la base): la misma para una declaración o para varias. */
function armarRevisionIca(cargue: CargueParaRevisarIca, d: DeclaracionGuardadaIca, datos: DatosRevisionIca): RevisionServidorIca {
  const { indice, periodoLeido } = leerControlesJsonIca(d.controlesJson);
  const leidaDecl = leidaDeGuardado(d, indice);
  const leida = estadoDesdeLecturaIca(leidaDecl, periodoLeido);
  const ausentesGuardados = leerAusentesGuardados(d.camposAusentes);
  const porConfirmar = d.estado === "por_confirmar";
  const { ausentesAnterior, memoriaBase, homologaciones, periodicidad, vencimientos, otras } = datos;

  const guardado = estadoDesdeGuardadoIca({
    leida: leidaDecl,
    periodoLeido,
    cabecera: {
      mesFinal: d.mesFinal,
      periodicidad: d.periodicidad,
      clase: d.clase,
      tipo: d.tipo,
      numero: d.numero,
      numeroCorregido: d.numeroCorregido,
      establecimiento: d.establecimiento,
      fechaPresentacion: fechaIso(d.fechaPresentacion),
      fechaPago: fechaIso(d.fechaPago),
      tiposSancion: tiposSancionDeColumnasIca(d),
    },
    renglones: d.campos.map((c) => ({ ...c, valor: c.valor == null ? null : Number(c.valor) })),
    ausentesGuardados,
    ausentesAnterior,
    anioCorregido: anioCorregidoIca(d.corregidoAMano),
    baseGuardada: leerBaseCalculadaGuardadaIca(d.baseCalculada),
    memoriaBase,
  });
  const estado = porConfirmar ? prepararEstadoIca(guardado, d.municipioId, homologaciones) : guardado;
  const propuestas = porConfirmar ? propuestasRenglonesIca(guardado, d.municipioId, homologaciones) : [];
  const contexto: ContextoRevisionIca = {
    nitCliente: cargue.nitCliente,
    nombreCliente: cargue.nombreCliente,
    municipio: { nombre: d.municipio.nombre, departamento: d.municipio.departamento },
    anio: cargue.anio,
    mesCorte: cargue.mesCorte,
    periodicidadElegida: periodicidad,
    // La de hoy en Municipios ICA: si se cambia allá, el aviso cambia también aquí.
    claseElegida: esClaseMunicipioIca(d.municipio.clase) ? d.municipio.clase : null,
    nombreArchivo: d.nombreArchivo,
    // El calendario del municipio con la periodicidad elegida y el dígito del NIT del cliente.
    vencimientos: Object.fromEntries(vencimientos.filter((v) => v.periodicidad === periodicidad).map((v) => [v.mesFinal, fechaCalendarioISO(v.fecha)])),
    otras: otras satisfies OtraDeclaracionIca[],
    hoy: fechaColombiaISO(),
  };
  return { declaracion: d, indice, periodoLeido, leida, guardado, estado, propuestas, contexto, homologaciones };
}

/** Los municipios del catálogo a los que se puede pasar la declaración: primero los que coinciden con lo leído. */
export async function municipiosParaPasarIca(entidad: string | null, actualId: number) {
  const filas = await prisma.municipioIca.findMany({ where: { activo: true, id: { not: actualId } }, select: { id: true, nombre: true, departamento: true } });
  return filas
    .map((m) => ({ ...m, sugerido: !!entidad && entidadCoincide(entidad, m.nombre) }))
    .sort((a, b) => Number(b.sugerido) - Number(a.sugerido) || a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
}

/**
 * Lo que pinta «Revisar»: la declaración con su estado (por confirmar: con la homologación vigente),
 * lo que se leyó, el contexto de los controles y los municipios a los que se puede pasar. null si la
 * declaración no es del cliente y el año del cargue.
 */
export async function cargarRevisionIca(cargueId: number, declaracionId: number): Promise<RevisionIcaVista | null> {
  const cargue = await prisma.cargueIca.findUnique({ where: { id: cargueId }, select: { id: true, clienteId: true, nombreCliente: true, nitCliente: true, anio: true, mesCorte: true } });
  if (!cargue) return null;
  const r = await revisionServidorIca(prisma, cargue, declaracionId);
  if (!r) return null;
  const d = r.declaracion;
  const porConfirmar = d.estado === "por_confirmar";
  const municipiosParaPasar = porConfirmar ? await municipiosParaPasarIca(d.entidadLeida, d.municipioId) : [];
  const valores: ValoresConfirmadosIca | null =
    d.estado === "confirmado"
      ? (Object.fromEntries(Object.values(COLUMNA_DE_CAMPO_ICA).map((col) => [col, d[col] == null ? null : d[col]!.toFixed(2)])) as ValoresConfirmadosIca)
      : null;
  const fechaHora = (f: Date | null) => f?.toISOString() ?? null;
  return {
    id: d.id,
    version: createHash("sha1").update(JSON.stringify([d.municipioId, d.estado, r.estado])).digest("hex").slice(0, 16),
    cargueId: cargue.id,
    clienteId: cargue.clienteId,
    nombreCliente: cargue.nombreCliente,
    anioCargue: cargue.anio,
    municipioId: d.municipioId,
    municipio: d.municipio.nombre,
    departamento: d.municipio.departamento,
    estadoDeclaracion: d.estado,
    nombreArchivo: d.nombreArchivo,
    tipoArchivo: d.tipoArchivo,
    tieneOriginal: !!d.claveObjeto,
    modeloLectura: d.modeloLectura,
    cargadoPor: d.cargadoPor,
    creadoEn: d.creadoEn.toISOString(),
    confirmadoPor: d.confirmadoPor,
    confirmadoEn: fechaHora(d.confirmadoEn),
    descartadoPor: d.descartadoPor,
    descartadoEn: fechaHora(d.descartadoEn),
    reabiertaPor: d.reabiertaPor,
    reabiertaEn: fechaHora(d.reabiertaEn),
    motivoReapertura: d.motivoReapertura,
    estado: r.estado,
    propuestas: r.propuestas,
    cabeceraLeida: r.leida.cabecera,
    contexto: r.contexto,
    valores,
    corregidoAMano: leerCorreccionesIca(d.corregidoAMano),
    municipiosParaPasar,
  };
}
