import "server-only";
import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";
import type { TransactionClient } from "@/lib/concurrency";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import { esClasificacionIca } from "./campos";
import type { HomologacionIca } from "./homologacion";
import { LecturaDeclaracionIcaSchema, normalizarLecturaIca, type CampoLeidoIca, type DeclaracionLeidaIca } from "./lectura";
import { entidadCoincide } from "./controles";
import { esPeriodicidadIca, type PeriodicidadIca } from "./municipios";
import type { PeriodoIca } from "./periodo";
import type { RevisionIcaVista } from "./pantalla";
import {
  anioCorregidoIca,
  COLUMNA_DE_CAMPO_ICA,
  leerCorreccionesIca,
  estadoDesdeGuardadoIca,
  estadoDesdeLecturaIca,
  leerAusentesGuardados,
  leerControlesJsonIca,
  prepararEstadoIca,
  type ContextoRevisionIca,
  type EstadoRevisionIca,
  type OtraDeclaracionIca,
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
  sancionExtemporaneidad: true,
  sancionCorreccion: true,
  intereses: true,
  bomberil: true,
  avisosTableros: true,
  seguridad: true,
  retencionesAFavor: true,
  totalAPagar: true,
  reteicaTerceros: true,
  otroSuma: true,
  otroResta: true,
  camposAusentes: true,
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
  creadoEn: true,
  municipio: { select: { id: true, nombre: true, departamento: true } },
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
  const cruda = LecturaDeclaracionIcaSchema.safeParse(d.lecturaJson);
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
    where: { OR: [{ municipioId }, ...(llaves.length > 0 ? [{ llave: { in: [...new Set(llaves)] } }] : [])] },
    select: { municipioId: true, llave: true, campo: true, usos: true, municipio: { select: { nombre: true } } },
  });
  return filas.flatMap((h) => (esClasificacionIca(h.campo) ? [{ municipioId: h.municipioId, municipio: h.municipio.nombre, llave: h.llave, campo: h.campo, usos: h.usos }] : []));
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

/** Periodicidad elegida para el municipio: la del cargue, la del cliente o la del formulario. */
async function periodicidadElegida(db: Db, cargue: CargueParaRevisarIca, municipioId: number, delFormulario: string | null): Promise<PeriodicidadIca> {
  const [delCargue, delCliente] = await Promise.all([
    db.cargueIcaMunicipio.findUnique({ where: { cargueId_municipioId: { cargueId: cargue.id, municipioId } }, select: { periodicidad: true } }),
    db.clienteMunicipioIca.findUnique({ where: { clienteId_municipioId: { clienteId: cargue.clienteId, municipioId } }, select: { periodicidad: true } }),
  ]);
  for (const p of [delCargue?.periodicidad, delCliente?.periodicidad, delFormulario]) if (esPeriodicidadIca(p)) return p;
  return "Mensual";
}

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
  const { indice, periodoLeido } = leerControlesJsonIca(d.controlesJson);
  const leidaDecl = leidaDeGuardado(d, indice);
  const leida = estadoDesdeLecturaIca(leidaDecl, periodoLeido);
  const ausentesGuardados = leerAusentesGuardados(d.camposAusentes);
  const porConfirmar = d.estado === "por_confirmar";

  const [ausentesAnterior, homologaciones, periodicidad, vencimientos, otras] = await Promise.all([
    porConfirmar && ausentesGuardados == null ? ausentesUltimaConfirmadaIca(db, d.municipioId, d.id) : Promise.resolve([]),
    porConfirmar ? homologacionesParaLlavesIca(db, d.municipioId, d.campos.filter((c) => !c.digitado).map((c) => c.llave)) : Promise.resolve([]),
    periodicidadElegida(db, cargue, d.municipioId, d.periodicidad),
    db.vencimientoIca.findMany({ where: { clienteId: d.clienteId, municipioId: d.municipioId, anio: cargue.anio }, select: { mesFinal: true, fecha: true } }),
    db.declaracionIcaCargada.findMany({
      where: { clienteId: d.clienteId, municipioId: d.municipioId, anio: d.anio, estado: { not: "descartado" }, id: { not: d.id } },
      select: { id: true, mesFinal: true, numero: true, establecimiento: true, tipo: true, estado: true },
    }),
  ]);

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
    },
    renglones: d.campos.map((c) => ({ ...c, valor: c.valor == null ? null : Number(c.valor) })),
    ausentesGuardados,
    ausentesAnterior,
    anioCorregido: anioCorregidoIca(d.corregidoAMano),
  });
  const estado = porConfirmar ? prepararEstadoIca(guardado, d.municipioId, homologaciones) : guardado;
  const contexto: ContextoRevisionIca = {
    nitCliente: cargue.nitCliente,
    municipio: { nombre: d.municipio.nombre, departamento: d.municipio.departamento },
    anio: cargue.anio,
    mesCorte: cargue.mesCorte,
    periodicidadElegida: periodicidad,
    nombreArchivo: d.nombreArchivo,
    vencimientos: Object.fromEntries(vencimientos.map((v) => [v.mesFinal, fechaCalendarioISO(v.fecha)])),
    otras: otras satisfies OtraDeclaracionIca[],
  };
  return { declaracion: d, indice, periodoLeido, leida, guardado, estado, contexto, homologaciones };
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
    estado: r.estado,
    cabeceraLeida: r.leida.cabecera,
    contexto: r.contexto,
    valores,
    corregidoAMano: leerCorreccionesIca(d.corregidoAMano),
    municipiosParaPasar,
  };
}
