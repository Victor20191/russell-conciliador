import "server-only";
import prisma from "@/lib/prisma";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import {
  completitudIca,
  valoresIca,
  type CausalSinDeclaracionIca,
  type CompletitudIca,
  type DeclaracionCompletitudIca,
  type MunicipioCargueCompletitudIca,
  type VencimientoCompletitudIca,
  type VistaValoresIca,
} from "./completitud";
import { leerControlesGuardados } from "./controles";
import { autorizarAutoreteica } from "./acceso-servidor";
import { cargarConciliacionIca } from "./conciliacion-servidor";
import { digitoVencimientoIca, vencimientosDelClienteIca } from "./vencimientos";
import { COLUMNA_DE_CAMPO_ICA, type ColumnaValorIca, type ValoresConfirmadosIca } from "./revision";
import { tiposSancionDeColumnasIca, type ColumnasTipoSancionIca } from "./sanciones";
import { leerBaseCalculadaGuardadaIca } from "./base-calculada";
import { controlesPorConfirmarIca } from "./revision-servidor";
import { esPeriodicidadIca, etiquetaMesFinal, nombreMes, type PeriodicidadIca } from "./municipios";
import {
  ETIQUETA_CLASE_ICA,
  type CargueIcaResumen,
  type CargueIcaVista,
  type ClienteOpcionIca,
  type ConciliacionIcaVista,
  type DeclaracionConfirmadaIca,
  type DeclaracionPorConfirmarIca,
  type MunicipioOpcionIca,
  type MunicipioSinIncluirIca,
} from "./pantalla";

// Consultas de los cargues de AutoReteICA (Fase 2) y su completitud (Fase 4). Las declaraciones y las
// causales de los períodos sin declaración son del cliente y del año: un cargue muestra las de su
// cliente y su año, hayan entrado por él o por otro cargue del año.

const SIN_DESCARTAR = { not: "descartado" } as const;

// ---------------------------------------------------------------------------------------------
// Completitud (Fase 4): lo que necesita `completitudIca`, leído de la base. Las fechas de calendario
// pasan por `fechaCalendarioISO` (no por SQL) y el dinero, por el texto exacto del Decimal (D7).
// ---------------------------------------------------------------------------------------------

const COLUMNAS_VALOR = Object.values(COLUMNA_DE_CAMPO_ICA) as ColumnaValorIca[];

const SELECT_DECLARACION_COMPLETITUD = {
  id: true,
  clienteId: true,
  anio: true,
  municipioId: true,
  estado: true,
  mesFinal: true,
  periodicidad: true,
  clase: true,
  tipo: true,
  numero: true,
  numeroCorregido: true,
  establecimiento: true,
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
  baseCalculada: true,
  explicacionSuma: true,
  nombreArchivo: true,
  confirmadoEn: true,
  creadoEn: true,
  municipio: { select: { nombre: true, departamento: true } },
} as const;

type DecimalGuardado = { toFixed(decimales: number): string } | null;
type FilaDeclaracionCompletitud = Record<ColumnaValorIca, DecimalGuardado> & ColumnasTipoSancionIca & {
  id: number;
  municipioId: number;
  estado: string;
  mesFinal: number | null;
  periodicidad: string | null;
  clase: string | null;
  tipo: string;
  numero: string | null;
  numeroCorregido: string | null;
  establecimiento: string | null;
  fechaPresentacion: Date | null;
  fechaLimiteLeida: Date | null;
  fechaPago: Date | null;
  /** El cálculo de la base gravable (JSON), si no venía en el formulario. */
  baseCalculada: unknown;
  explicacionSuma: string | null;
  nombreArchivo: string;
  confirmadoEn: Date | null;
  creadoEn: Date;
  municipio: { nombre: string; departamento: string };
};

const fechaIso = (f: Date | null) => (f ? fechaCalendarioISO(f) : null);

function declaracionCompletitud(d: FilaDeclaracionCompletitud): DeclaracionCompletitudIca {
  const valores = {} as ValoresConfirmadosIca;
  for (const c of COLUMNAS_VALOR) valores[c] = d[c] == null ? null : d[c].toFixed(2);
  return {
    id: d.id,
    municipioId: d.municipioId,
    municipio: d.municipio.nombre,
    departamento: d.municipio.departamento,
    estado: d.estado,
    mesFinal: d.mesFinal,
    periodicidad: d.periodicidad,
    clase: d.clase,
    tipo: d.tipo,
    numero: d.numero,
    numeroCorregido: d.numeroCorregido,
    establecimiento: d.establecimiento,
    fechaPresentacion: fechaIso(d.fechaPresentacion),
    fechaLimiteLeida: fechaIso(d.fechaLimiteLeida),
    fechaPago: fechaIso(d.fechaPago),
    valores,
    tiposSancion: tiposSancionDeColumnasIca(d),
    baseCalculada: valores.base != null && leerBaseCalculadaGuardadaIca(d.baseCalculada) != null,
    explicacionSuma: d.explicacionSuma,
    nombreArchivo: d.nombreArchivo,
    confirmadoEn: d.confirmadoEn?.toISOString() ?? null,
    creadoEn: d.creadoEn.toISOString(),
  };
}

type MunicipioCargueGuardado = {
  municipioId: number;
  periodicidad: string;
  estado: string;
  motivoRetiro: string | null;
  retiradoPor: string | null;
  retiradoEn: Date | null;
  municipio: { nombre: string; departamento: string };
};

const SELECT_MUNICIPIO_CARGUE = {
  municipioId: true,
  periodicidad: true,
  estado: true,
  motivoRetiro: true,
  retiradoPor: true,
  retiradoEn: true,
  municipio: { select: { nombre: true, departamento: true } },
} as const;

function municipioCompletitud(m: MunicipioCargueGuardado): MunicipioCargueCompletitudIca {
  return {
    municipioId: m.municipioId,
    nombre: m.municipio.nombre,
    departamento: m.municipio.departamento,
    periodicidad: m.periodicidad,
    estado: m.estado,
    motivoRetiro: m.motivoRetiro,
    retiradoPor: m.retiradoPor,
    retiradoEn: m.retiradoEn?.toISOString() ?? null,
  };
}

const causalCompletitud = (c: { municipioId: number; mesFinal: number; causal: string; registradoPor: string | null; registradoEn: Date }): CausalSinDeclaracionIca => ({
  municipioId: c.municipioId,
  mesFinal: c.mesFinal,
  causal: c.causal,
  registradoPor: c.registradoPor,
  registradoEn: c.registradoEn.toISOString(),
});

/**
 * Todo lo de un cargue para la completitud: declaraciones no descartadas, causales y vencimientos del
 * año. El vencimiento sale del calendario de cada municipio, con la periodicidad del municipio en el
 * cargue y el último dígito del NIT del cliente.
 */
async function datosCompletitudIca(cargue: { clienteId: number; nitCliente: string; anio: number; mesCorte: number; municipios: MunicipioCargueGuardado[] }) {
  const digito = digitoVencimientoIca(cargue.nitCliente);
  const municipioIds = cargue.municipios.map((m) => m.municipioId);
  const [filas, causales, vencimientos] = await Promise.all([
    prisma.declaracionIcaCargada.findMany({
      where: { clienteId: cargue.clienteId, anio: cargue.anio, estado: SIN_DESCARTAR },
      select: SELECT_DECLARACION_COMPLETITUD,
    }),
    prisma.periodoSinDeclaracionIca.findMany({
      where: { clienteId: cargue.clienteId, anio: cargue.anio },
      select: { municipioId: true, mesFinal: true, causal: true, registradoPor: true, registradoEn: true },
    }),
    digito == null
      ? []
      : prisma.vencimientoMunicipioIca.findMany({
          where: { anio: cargue.anio, digito, municipioId: { in: municipioIds } },
          select: { municipioId: true, periodicidad: true, mesFinal: true, digito: true, fecha: true },
        }),
  ]);
  const declaraciones = filas.map(declaracionCompletitud);
  const delCalendario: VencimientoCompletitudIca[] = vencimientosDelClienteIca(
    vencimientos.map((v) => ({ ...v, fecha: fechaCalendarioISO(v.fecha) })),
    { nit: cargue.nitCliente, municipios: cargue.municipios },
  );
  const completitud = completitudIca({
    mesCorte: cargue.mesCorte,
    municipios: cargue.municipios.map(municipioCompletitud),
    declaraciones,
    causales: causales.map(causalCompletitud),
    vencimientos: delCalendario,
  });
  return { declaraciones, vencimientos: delCalendario, completitud, valores: valoresIca(completitud, declaraciones) };
}

/** Para el Excel del cargue: la completitud, los valores, las declaraciones del cliente y el año, y la conciliación. */
export type ExcelCargueIcaDatos = {
  id: number;
  clienteId: number;
  nombreCliente: string;
  nitCliente: string;
  anio: number;
  mesCorte: number;
  declaraciones: DeclaracionCompletitudIca[];
  vencimientos: VencimientoCompletitudIca[];
  completitud: CompletitudIca;
  valores: VistaValoresIca;
  conciliacion: ConciliacionIcaVista;
};

export async function cargarExcelCargueIca(id: number): Promise<ExcelCargueIcaDatos | null> {
  const cargue = await prisma.cargueIca.findUnique({
    where: { id },
    select: { id: true, clienteId: true, nombreCliente: true, nitCliente: true, anio: true, mesCorte: true, municipios: { select: SELECT_MUNICIPIO_CARGUE } },
  });
  if (!cargue) return null;
  const datos = await datosCompletitudIca(cargue);
  return {
    id: cargue.id,
    clienteId: cargue.clienteId,
    nombreCliente: cargue.nombreCliente,
    nitCliente: cargue.nitCliente,
    anio: cargue.anio,
    mesCorte: cargue.mesCorte,
    ...datos,
    conciliacion: await cargarConciliacionIca({ ...cargue, completitud: datos.completitud, valores: datos.valores }),
  };
}

/** Período de una declaración por su mes final, con la periodicidad del formulario o la del municipio. */
function etiquetaPeriodoIca(mesFinal: number | null, periodicidad: string | null): string | null {
  if (mesFinal == null) return null;
  const p: PeriodicidadIca | null = esPeriodicidadIca(periodicidad) ? periodicidad : null;
  if (!p) return nombreMes(mesFinal).replace(/^./, (c) => c.toUpperCase());
  return etiquetaMesFinal(p, mesFinal);
}

/** Los cargues que ve quien consulta (`null` = todos los clientes). */
export async function cargarCarguesIca(clientIds: number[] | null): Promise<CargueIcaResumen[]> {
  const cargues = await prisma.cargueIca.findMany({
    where: clientIds ? { clienteId: { in: clientIds } } : {},
    orderBy: [{ anio: "desc" }, { mesCorte: "desc" }, { nombreCliente: "asc" }],
    select: {
      id: true,
      clienteId: true,
      nombreCliente: true,
      nitCliente: true,
      anio: true,
      mesCorte: true,
      estado: true,
      creadoPor: true,
      creadoEn: true,
      municipios: { select: SELECT_MUNICIPIO_CARGUE },
    },
  });
  if (cargues.length === 0) return [];
  const clienteIds = [...new Set(cargues.map((c) => c.clienteId))];
  const anios = [...new Set(cargues.map((c) => c.anio))];
  // La misma lógica de la pantalla del cargue (`completitudIca`), con las declaraciones y las causales
  // de los clientes y años del listado, leídas de una vez.
  const [filas, causales] = await Promise.all([
    prisma.declaracionIcaCargada.findMany({
      where: { clienteId: { in: clienteIds }, anio: { in: anios }, estado: SIN_DESCARTAR },
      select: SELECT_DECLARACION_COMPLETITUD,
    }),
    prisma.periodoSinDeclaracionIca.findMany({
      where: { clienteId: { in: clienteIds }, anio: { in: anios } },
      select: { clienteId: true, anio: true, municipioId: true, mesFinal: true, causal: true, registradoPor: true, registradoEn: true },
    }),
  ]);
  const llave = (clienteId: number, anio: number) => `${clienteId}|${anio}`;
  const declaracionesDe = new Map<string, DeclaracionCompletitudIca[]>();
  for (const f of filas) {
    const k = llave(f.clienteId, f.anio);
    declaracionesDe.set(k, [...(declaracionesDe.get(k) ?? []), declaracionCompletitud(f)]);
  }
  const causalesDe = new Map<string, CausalSinDeclaracionIca[]>();
  for (const c of causales) {
    const k = llave(c.clienteId, c.anio);
    causalesDe.set(k, [...(causalesDe.get(k) ?? []), causalCompletitud(c)]);
  }
  return cargues.map((c) => {
    const declaraciones = declaracionesDe.get(llave(c.clienteId, c.anio)) ?? [];
    const { resumen } = completitudIca({
      mesCorte: c.mesCorte,
      municipios: c.municipios.map(municipioCompletitud),
      declaraciones,
      causales: causalesDe.get(llave(c.clienteId, c.anio)) ?? [],
    });
    return {
      id: c.id,
      clienteId: c.clienteId,
      nombreCliente: c.nombreCliente,
      nitCliente: c.nitCliente,
      anio: c.anio,
      mesCorte: c.mesCorte,
      estado: c.estado,
      municipios: resumen.municipios,
      documentos: declaraciones.length,
      porConfirmar: declaraciones.filter((d) => d.estado === "por_confirmar").length,
      esperados: resumen.esperados,
      completos: resumen.completos,
      periodosPorConfirmar: resumen.porConfirmar,
      creadoPor: c.creadoPor,
      creadoEn: c.creadoEn.toISOString(),
    };
  });
}

/** Los clientes con los que se puede crear un cargue (`null` = todos). */
export async function clientesParaCargueIca(clientIds: number[] | null): Promise<ClienteOpcionIca[]> {
  return prisma.client.findMany({
    where: clientIds ? { id: { in: clientIds } } : {},
    orderBy: { name: "asc" },
    select: { id: true, name: true, nit: true },
  });
}

/** El catálogo de municipios para la lista de «Agregar documentos» (los inactivos sirven para comparar). */
export async function municipiosOpcionesIca(): Promise<MunicipioOpcionIca[]> {
  const filas = await prisma.municipioIca.findMany({ select: { id: true, nombre: true, departamento: true, activo: true, clase: true } });
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
}

/** Periodicidad vigente de cada municipio del cliente (para que llegue puesta en «Agregar documentos»). */
export async function periodicidadesDelClienteIca(clienteId: number): Promise<Record<number, string>> {
  const filas = await prisma.clienteMunicipioIca.findMany({ where: { clienteId }, select: { municipioId: true, periodicidad: true } });
  return Object.fromEntries(filas.map((f) => [f.municipioId, f.periodicidad]));
}

/** El cargue, si quien pide tiene el permiso con alcance de escritura sobre su cliente. */
export async function cargueConAlcanceIca(cargueId: number, permiso: string) {
  const cargue = await prisma.cargueIca.findUnique({ where: { id: cargueId } });
  if (!cargue) return { ok: false as const, message: "El cargue no existe. Recarga la página." };
  const authz = await autorizarAutoreteica(permiso, { clientId: cargue.clienteId, modo: "escritura" });
  if (!authz.ok) return { ok: false as const, message: authz.message };
  return { ok: true as const, cargue };
}

/** El cargue con sus municipios, los configurados que faltan y las declaraciones por confirmar del año. */
export async function cargarCargueIca(id: number): Promise<CargueIcaVista | null> {
  const cargue = await prisma.cargueIca.findUnique({
    where: { id },
    select: {
      id: true,
      clienteId: true,
      nombreCliente: true,
      nitCliente: true,
      anio: true,
      mesCorte: true,
      municipios: { select: SELECT_MUNICIPIO_CARGUE },
    },
  });
  if (!cargue) return null;

  const [declaraciones, configurados, completitud] = await Promise.all([
    prisma.declaracionIcaCargada.findMany({
      where: { clienteId: cargue.clienteId, anio: cargue.anio, estado: SIN_DESCARTAR },
      orderBy: [{ creadoEn: "desc" }, { id: "desc" }],
      select: {
        id: true,
        municipioId: true,
        estado: true,
        mesFinal: true,
        periodicidad: true,
        clase: true,
        tipo: true,
        numero: true,
        establecimiento: true,
        totalAPagar: true,
        nombreArchivo: true,
        claveObjeto: true,
        confirmadoPor: true,
        confirmadoEn: true,
        reabiertaEn: true,
        controlesJson: true,
        cargadoPor: true,
        creadoEn: true,
        municipio: { select: { nombre: true } },
      },
    }),
    prisma.clienteMunicipioIca.findMany({
      where: { clienteId: cargue.clienteId, activo: true, municipio: { activo: true } },
      select: { municipioId: true, periodicidad: true, municipio: { select: { nombre: true, departamento: true } } },
    }),
    datosCompletitudIca(cargue),
  ]);

  const enCargue = new Set(cargue.municipios.map((m) => m.municipioId));
  const municipios = cargue.municipios
    .map((m) => {
      const suyas = declaraciones.filter((d) => d.municipioId === m.municipioId);
      return {
        municipioId: m.municipioId,
        nombre: m.municipio.nombre,
        departamento: m.municipio.departamento,
        periodicidad: m.periodicidad,
        estado: m.estado,
        motivoRetiro: m.motivoRetiro,
        retiradoPor: m.retiradoPor,
        retiradoEn: m.retiradoEn?.toISOString() ?? null,
        documentos: suyas.length,
        porConfirmar: suyas.filter((d) => d.estado === "por_confirmar").length,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));

  const sinIncluir: MunicipioSinIncluirIca[] = configurados
    .filter((c) => !enCargue.has(c.municipioId))
    .map((c) => ({ municipioId: c.municipioId, nombre: c.municipio.nombre, departamento: c.municipio.departamento, periodicidad: c.periodicidad }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  // Los controles como los muestra «Revisar» hoy, no los que se guardaron al leer el archivo.
  const pendientes = declaraciones.filter((d) => d.estado === "por_confirmar");
  const controlesDeHoy = await controlesPorConfirmarIca(prisma, cargue, pendientes.map((d) => d.id));
  // Las dos listas salen por municipio y período (del bimestre 01 en adelante); a igual período, en el orden en que se cargaron.
  const porMunicipioYPeriodo = (a: (typeof declaraciones)[number], b: (typeof declaraciones)[number]) =>
    a.municipio.nombre.localeCompare(b.municipio.nombre, "es") || (a.mesFinal ?? 0) - (b.mesFinal ?? 0) || a.id - b.id;
  const porConfirmar: DeclaracionPorConfirmarIca[] = [...pendientes]
    .sort(porMunicipioYPeriodo)
    .map((d) => ({
      id: d.id,
      municipioId: d.municipioId,
      municipio: d.municipio.nombre,
      mesFinal: d.mesFinal,
      periodo: etiquetaPeriodoIca(d.mesFinal, d.periodicidad),
      clase: d.clase ? (ETIQUETA_CLASE_ICA[d.clase] ?? d.clase) : null,
      tipo: d.tipo === "correccion" ? "Corrección" : "Inicial",
      numero: d.numero,
      nombreArchivo: d.nombreArchivo,
      tieneOriginal: d.claveObjeto != null,
      controles: (controlesDeHoy.get(d.id) ?? leerControlesGuardados(d.controlesJson)).map((c) => ({ clave: c.clave, nivel: c.nivel, mensaje: c.mensaje })),
      reabierta: d.reabiertaEn != null,
      cargadoPor: d.cargadoPor,
      creadoEn: d.creadoEn.toISOString(),
    }));

  const confirmadas: DeclaracionConfirmadaIca[] = declaraciones
    .filter((d) => d.estado === "confirmado")
    .sort(porMunicipioYPeriodo)
    .map((d) => ({
      id: d.id,
      municipioId: d.municipioId,
      municipio: d.municipio.nombre,
      mesFinal: d.mesFinal,
      periodo: etiquetaPeriodoIca(d.mesFinal, d.periodicidad),
      tipo: d.tipo === "correccion" ? "Corrección" : "Inicial",
      numero: d.numero,
      establecimiento: d.establecimiento,
      totalAPagar: d.totalAPagar == null ? null : d.totalAPagar.toFixed(2),
      nombreArchivo: d.nombreArchivo,
      confirmadoPor: d.confirmadoPor,
      confirmadoEn: d.confirmadoEn?.toISOString() ?? null,
    }));

  return {
    id: cargue.id,
    clienteId: cargue.clienteId,
    nombreCliente: cargue.nombreCliente,
    nitCliente: cargue.nitCliente,
    anio: cargue.anio,
    mesCorte: cargue.mesCorte,
    municipios,
    sinIncluir,
    porConfirmar,
    confirmadas,
    completitud: completitud.completitud,
    valores: completitud.valores,
    conciliacion: await cargarConciliacionIca({ ...cargue, completitud: completitud.completitud, valores: completitud.valores }),
  };
}
