import "server-only";
// Conciliación de AutoReteICA: los archivos de ingresos del cargue, la tabla de centros del cliente y el
// balance cerrado del corte, con lo que `conciliarIca` calcula. El cálculo es puro (`conciliacion.ts`).
import prisma from "@/lib/prisma";
import { cargarMarcasImpuesto } from "@/lib/impuestos/retencion/marcas-servidor";
import { cargarCandidatosBalanceCruce, resolverBalanceCruceDelPeriodo } from "@/lib/modulos/balance-cruce-servidor";
import { describirBalanceCruce, motivoSinBalanceCruce } from "@/lib/modulos/compuerta-cruce";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import type { MarcaGuardada } from "@/lib/impuestos/retencion/marcas";
import { codigoCuentaIca, cuentasAgrupadorasIca } from "./auxiliar-ingresos";
import { mesesSinAuxiliarIca, type FilaAuxiliarIca, type MapeoGuardadoIca } from "./auxiliar-mapeo";
import { compararBalanceIca, marcasDeCuentasIca } from "./balance-ingresos";
import type { CompletitudIca, VistaValoresIca } from "./completitud";
import { centrosDelAuxiliarIca, conciliarIca, type MunicipioIcaRef, type RenglonDetalleIca, type UbicacionIngresoIca } from "./conciliacion";
import {
  CLAVE_EXCLUSION_ICA,
  CODIGO_MARCAS_ICA,
  cuentasExcluidasIca,
  exclusionesParaTraerIca,
  periodoMarcasIca,
  valorarExclusionesIca,
  type ExclusionGuardadaIca,
} from "./marcas-conciliacion";
import { nombreMes } from "./municipios";
import type { BalanceConciliacionIcaVista, ConciliacionIcaVista } from "./pantalla";

/** Llave con la que se buscaría un balance escogido a mano para esta conciliación. */
const CODIGO_CONCILIACION = "autoreteica";

/** «2026-08» → «agosto de 2026». */
const corteDePeriodo = (periodo: string) => `${nombreMes(Number(periodo.slice(5)))} de ${periodo.slice(0, 4)}`;

type CargueConciliacion = { id: number; clienteId: number; anio: number; mesCorte: number; completitud: CompletitudIca; valores: VistaValoresIca };

/** La tabla del cliente: de qué municipio es cada centro de costo o ciudad. */
export async function ubicacionesDelClienteIca(clienteId: number): Promise<UbicacionIngresoIca[]> {
  const filas = await prisma.ubicacionIngresoIca.findMany({
    where: { clienteId },
    select: { tipo: true, llave: true, municipioId: true, municipioTexto: true },
  });
  return filas.map((f) => ({ tipo: f.tipo === "centro" ? "centro" : "municipio", llave: f.llave, municipioId: f.municipioId, municipio: f.municipioTexto }));
}

export async function municipiosActivosIca(): Promise<MunicipioIcaRef[]> {
  const filas = await prisma.municipioIca.findMany({ where: { activo: true }, select: { id: true, nombre: true, departamento: true } });
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
}

/** Los ingresos de todos los archivos del cargue. */
export async function ingresosDelCargueIca(cargueId: number): Promise<FilaAuxiliarIca[]> {
  const filas = await prisma.auxiliarIngresoIcaRenglon.findMany({
    where: { auxiliar: { cargueId } },
    select: { cuenta: true, nombreCuenta: true, centro: true, nombreCentro: true, municipio: true, mes: true, valor: true },
  });
  return filas.map((f) => ({ ...f, valor: f.valor.toFixed(2) }));
}

/** Las columnas del último archivo del cliente, para proponerlas en el siguiente. */
export async function mapeoGuardadoDelClienteIca(clienteId: number): Promise<MapeoGuardadoIca | null> {
  const ultimo = await prisma.auxiliarIngresoIca.findFirst({ where: { cargue: { clienteId } }, orderBy: { id: "desc" }, select: { mapeoJson: true } });
  const mapeo = ultimo?.mapeoJson as (MapeoGuardadoIca & { hoja?: string }) | null | undefined;
  return mapeo?.titulos ? { modo: mapeo.modo, titulos: mapeo.titulos } : null;
}

/**
 * Las cuentas excluidas del corte y las del último corte anterior del cliente que tuvo alguna, para
 * traerlas sin escribirlas otra vez.
 */
export async function exclusionesDelCargueIca(
  cargue: { clienteId: number; anio: number; mesCorte: number },
  db: Pick<typeof prisma, "marcaCruceModulo"> = prisma,
): Promise<{ actuales: ExclusionGuardadaIca[]; anteriores: { periodo: string; exclusiones: ExclusionGuardadaIca[] } | null }> {
  const periodo = periodoMarcasIca(cargue);
  const filas = await db.marcaCruceModulo.findMany({
    where: { clienteId: cargue.clienteId, moduloCodigo: CODIGO_MARCAS_ICA, dimension: "control", clave: CLAVE_EXCLUSION_ICA, periodo: { lte: periodo } },
    orderBy: [{ periodo: "desc" }, { numero: "asc" }],
    select: {
      periodo: true,
      numero: true,
      nota: true,
      referenciaAnexo: true,
      marcadoPor: true,
      marcadoEn: true,
      noModulares: { select: { cuenta8: true, nombreCuenta: true } },
      adjuntos: { select: { id: true, nombreArchivo: true, tipoContenido: true, tamanoBytes: true }, orderBy: { id: "asc" } },
    },
  });
  const del = (p: string) =>
    filas.filter((f) => f.periodo === p).map((f): ExclusionGuardadaIca => ({
      numero: f.numero,
      nota: f.nota,
      referenciaAnexo: f.referenciaAnexo,
      marcadoPor: f.marcadoPor,
      marcadoEn: f.marcadoEn.toISOString(),
      soportes: f.adjuntos,
      cuentas: f.noModulares.map((c) => ({ cuenta: c.cuenta8, nombre: c.nombreCuenta || null })),
    }));
  const anterior = filas.find((f) => f.periodo !== periodo)?.periodo;
  return { actuales: del(periodo), anteriores: anterior ? { periodo: anterior, exclusiones: del(anterior) } : null };
}

/**
 * La clase 4 del balance cerrado que termina en la fecha de corte. El saldo de una cuenta de resultado
 * viene acumulado desde enero, así que el final es el ingreso del año a esa fecha (crédito: negativo).
 */
async function compararConBalance(
  cargue: CargueConciliacion,
  datos: { auxiliar: readonly RenglonDetalleIca[]; excluidas: ReadonlySet<string>; marcas: readonly MarcaGuardada[]; umbral: number },
): Promise<BalanceConciliacionIcaVista> {
  const periodo = `${cargue.anio}-${String(cargue.mesCorte).padStart(2, "0")}`;
  const { candidatos, vigentes } = await cargarCandidatosBalanceCruce(cargue.clienteId, false);
  const { balance } = await resolverBalanceCruceDelPeriodo({ clienteId: cargue.clienteId, moduloCodigo: CODIGO_CONCILIACION, periodo, candidatos, opciones: { vigentes } });
  if (!balance) {
    return {
      hay: false,
      mensaje: motivoSinBalanceCruce(candidatos, periodo, { vigentes })?.mensaje ?? "No hay un balance cerrado a la fecha de corte.",
      marcasSinFila: marcasDeCuentasIca(datos.marcas),
    };
  }
  const cuentas = await prisma.balancePruebaDetalle.findMany({ where: { encabezadoId: balance.id, cuenta8: { startsWith: "4" } }, select: { cuenta8: true, nombreCuenta: true, saldoFinal: true } });
  const agrupadoras = cuentasAgrupadorasIca(cuentas.map((c) => c.cuenta8));
  const saldos = cuentas
    .filter((c) => !agrupadoras.has(c.cuenta8))
    .map((c): RenglonDetalleIca => ({ codigo: codigoCuentaIca(c.cuenta8), nombre: c.nombreCuenta || null, valor: c.saldoFinal.negated().toFixed(2) }));
  return { hay: true, id: balance.id, descripcion: describirBalanceCruce(balance), ...compararBalanceIca({ ...datos, balance: saldos }) };
}

export async function cargarConciliacionIca(cargue: CargueConciliacion): Promise<ConciliacionIcaVista> {
  const [archivos, umbrales] = await Promise.all([
    prisma.auxiliarIngresoIca.findMany({ where: { cargueId: cargue.id }, orderBy: [{ mesDesde: "asc" }, { id: "asc" }] }),
    getUmbralesAlertas(),
  ]);
  const umbral = umbrales.ica_ingresos_municipio;
  const vista = {
    archivos: archivos.map((a) => ({
      id: a.id,
      nombreArchivo: a.nombreArchivo,
      hoja: (a.mapeoJson as { hoja?: string } | null)?.hoja ?? "",
      conFecha: a.conFecha,
      mesDesde: a.mesDesde,
      mesHasta: a.mesHasta,
      filas: a.filas,
      total: a.total.toFixed(2),
      avisos: Array.isArray(a.avisosJson) ? a.avisosJson.map(String) : [],
      cargadoPor: a.cargadoPor,
      cargadoEn: a.cargadoEn.toISOString(),
    })),
    mesesSinAuxiliar: archivos.length > 0 ? mesesSinAuxiliarIca(archivos, cargue.mesCorte) : [],
    umbral,
  };
  if (archivos.length === 0) return { ...vista, resultado: null, balance: null, exclusiones: [], exclusionesAnteriores: null, centros: [], municipios: [] };

  const [auxiliar, ubicaciones, municipios, marcas, { actuales, anteriores }] = await Promise.all([
    ingresosDelCargueIca(cargue.id),
    ubicacionesDelClienteIca(cargue.clienteId),
    municipiosActivosIca(),
    cargarMarcasImpuesto({ clienteId: cargue.clienteId, moduloCodigo: CODIGO_MARCAS_ICA, periodo: periodoMarcasIca(cargue), dimension: "control" }),
    exclusionesDelCargueIca(cargue),
  ]);
  const excluidas = cuentasExcluidasIca(actuales);
  const resultado = conciliarIca({ completitud: cargue.completitud, valores: cargue.valores, auxiliar, catalogo: municipios, ubicaciones, excluidas, marcas, umbral, mesCorte: cargue.mesCorte });
  const paraTraer = exclusionesParaTraerIca(anteriores?.exclusiones ?? [], resultado.cuentas, excluidas);
  return {
    ...vista,
    resultado,
    balance: await compararConBalance(cargue, { auxiliar: resultado.cuentas, excluidas, marcas, umbral }),
    exclusiones: valorarExclusionesIca(actuales, resultado.cuentas),
    exclusionesAnteriores: anteriores && paraTraer.length > 0 ? { corte: corteDePeriodo(anteriores.periodo), cuentas: paraTraer.flatMap((e) => e.cuentas.map((c) => c.cuenta)) } : null,
    // Un centro que solo tiene cuentas excluidas no necesita municipio.
    centros: centrosDelAuxiliarIca(auxiliar.filter((f) => !excluidas.has(f.cuenta)), ubicaciones, municipios),
    municipios,
  };
}
