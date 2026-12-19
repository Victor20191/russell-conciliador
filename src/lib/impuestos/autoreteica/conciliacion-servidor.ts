import "server-only";
// Conciliación de AutoReteICA: los archivos de ingresos del cargue, la tabla de centros del cliente y el
// balance cerrado del corte, con lo que `conciliarIca` calcula. El cálculo es puro (`conciliacion.ts`).
import prisma from "@/lib/prisma";
import { requiereMarcaPorUmbral } from "@/lib/balance/umbrales-alertas";
import { cargarCandidatosBalanceCruce, resolverBalanceCruceDelPeriodo } from "@/lib/modulos/balance-cruce-servidor";
import { describirBalanceCruce, motivoSinBalanceCruce } from "@/lib/modulos/compuerta-cruce";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import { cuentasAgrupadorasIca } from "./auxiliar-ingresos";
import { mesesSinAuxiliarIca, type FilaAuxiliarIca, type MapeoGuardadoIca } from "./auxiliar-mapeo";
import { centavosIca, sumarValoresIca, textoDeCentavosIca, type CompletitudIca, type VistaValoresIca } from "./completitud";
import { centrosDelAuxiliarIca, conciliarIca, type MunicipioIcaRef, type UbicacionIngresoIca } from "./conciliacion";
import type { BalanceConciliacionIcaVista, ConciliacionIcaVista } from "./pantalla";

const CERO = BigInt(0);
/** Llave con la que se buscaría un balance escogido a mano para esta conciliación. */
const CODIGO_CONCILIACION = "autoreteica";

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
 * La clase 4 del balance cerrado que termina en la fecha de corte. El saldo de una cuenta de resultado
 * viene acumulado desde enero, así que el final es el ingreso del año a esa fecha (crédito: negativo).
 */
async function ingresosDelBalance(cargue: CargueConciliacion, auxiliar: string, umbral: number): Promise<BalanceConciliacionIcaVista> {
  const periodo = `${cargue.anio}-${String(cargue.mesCorte).padStart(2, "0")}`;
  const { candidatos, vigentes } = await cargarCandidatosBalanceCruce(cargue.clienteId, false);
  const { balance } = await resolverBalanceCruceDelPeriodo({ clienteId: cargue.clienteId, moduloCodigo: CODIGO_CONCILIACION, periodo, candidatos, opciones: { vigentes } });
  if (!balance) {
    return { hay: false, mensaje: motivoSinBalanceCruce(candidatos, periodo, { vigentes })?.mensaje ?? "No hay un balance cerrado a la fecha de corte." };
  }
  const cuentas = await prisma.balancePruebaDetalle.findMany({ where: { encabezadoId: balance.id, cuenta8: { startsWith: "4" } }, select: { cuenta8: true, saldoFinal: true } });
  const agrupadoras = cuentasAgrupadorasIca(cuentas.map((c) => c.cuenta8));
  const saldo = centavosIca(sumarValoresIca(cuentas.filter((c) => !agrupadoras.has(c.cuenta8)).map((c) => c.saldoFinal.toFixed(2)))) ?? CERO;
  const diferencia = (centavosIca(auxiliar) ?? CERO) + saldo;
  return {
    hay: true,
    id: balance.id,
    descripcion: describirBalanceCruce(balance),
    total: textoDeCentavosIca(-saldo),
    diferencia: textoDeCentavosIca(diferencia),
    coincide: !requiereMarcaPorUmbral(Number(diferencia) / 100, umbral),
  };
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
  if (archivos.length === 0) return { ...vista, resultado: null, balance: null, centros: [], municipios: [] };

  const [auxiliar, ubicaciones, municipios] = await Promise.all([ingresosDelCargueIca(cargue.id), ubicacionesDelClienteIca(cargue.clienteId), municipiosActivosIca()]);
  const resultado = conciliarIca({ completitud: cargue.completitud, valores: cargue.valores, auxiliar, catalogo: municipios, ubicaciones, umbral, mesCorte: cargue.mesCorte });
  return {
    ...vista,
    resultado,
    balance: await ingresosDelBalance(cargue, resultado.totales.auxiliar, umbral),
    centros: centrosDelAuxiliarIca(auxiliar, ubicaciones, municipios),
    municipios,
  };
}
