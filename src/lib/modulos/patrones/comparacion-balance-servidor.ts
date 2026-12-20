import "server-only";

// Lo que dice el balance del cliente de las cuentas de un módulo, para «Probar el mapeo».
//
// Es el lado contable del MISMO cruce de la conciliación (`construirCruceContableModulo`), con un cargue
// vacío: el balance cerrado del corte, la aprobación del prevalidador, las cuentas del módulo y las no
// modulares se resuelven ahí, y aquí no se repite ninguna regla. Solo lee.
import prisma from "@/lib/prisma";
import { UMBRAL_CEDULA_MODULOS } from "@/lib/balance/umbrales-alertas";
import { resolverDescriptorVigente } from "@/lib/parametros/cuentas-conciliacion";
import { totalesColumnasActivos } from "../activos/cedula-activos";
import { cargarCuentasEstandarDeCedula, cierreFijadoDe, construirCruceContableModulo } from "../cruce-contable-servidor";
import type { DescriptorModulo } from "../descriptores";
import { cargarInsumosPeriodo } from "../insumos-periodo-servidor";
import { compararConBalance, type ComparacionBalance } from "./comparacion-balance";

export async function compararTotalConBalance(p: {
  descriptor: DescriptorModulo;
  clienteId: number;
  /** AAAA-MM. */
  periodo: string;
  /** Lo que sumó la prueba. */
  total: number;
  /** Activos fijos: la depreciación que sumó; null si el mapeo no la lee. */
  depreciacion: number | null;
}): Promise<ComparacionBalance> {
  const { clienteId, periodo } = p;
  const moduloCodigo = p.descriptor.codigo;
  const [descriptor, insumos, subgrupos] = await Promise.all([
    resolverDescriptorVigente(p.descriptor, { clienteId, periodo }),
    cargarInsumosPeriodo({ clienteId, moduloCodigo, periodo, esNomina: false }),
    prisma.subgrupoEstandar.findMany({ select: { codigo: true, nombre: true }, orderBy: { codigo: "asc" } }),
  ]);
  const cuentasEstandar = await cargarCuentasEstandarDeCedula(descriptor, insumos.consolidacion.filasPeriodo.map((f) => f.cuenta6));
  const cruce = await construirCruceContableModulo({
    descriptor,
    encabezado: {
      id: 0,
      clienteId,
      nombreCliente: "",
      moduloCodigo,
      periodo,
      // No hay cargue que verificar: las preguntas críticas son del archivo y aquí solo se lee el balance.
      verificaciones: Object.fromEntries((descriptor.verificacionesCriticasSi ?? []).map((id) => [id, { respuesta: "si" as const }])),
      detalles: [],
    },
    consolidacionRows: [],
    asignacionesPeriodo: insumos.consolidacion.filasPeriodo,
    subgrupos,
    cuentasEstandar,
    catalogoPrevalidador: insumos.catalogoPrevalidador,
    cierreFijado: cierreFijadoDe(insumos),
    umbralDescuadre: insumos.umbralDescuadre,
    toleranciaCedula: insumos.toleranciaCedula,
    toleranciaDetalleActivos: insumos.toleranciaDetalleActivos,
  });
  if (!cruce.cruceContable || !cruce.balanceEmparejado) {
    return { estado: "sin_balance", periodo, motivo: cruce.bloqueo ?? cruce.motivoSinBalance?.mensaje ?? "No hay un balance cerrado con ese corte." };
  }
  // Activos fijos: la cédula va por el neto; el archivo se compara columna por columna.
  const activos = cruce.cedulaActivos ? totalesColumnasActivos(cruce.cruceContable.filas) : null;
  const { totales } = cruce.cruceContable;
  // La depreciación va en magnitud en los dos lados: un balance con el signo al revés no es otra cifra.
  const signo = activos && activos.depreciacion.contable < 0 ? -1 : 1;
  return compararConBalance({
    periodo,
    balance: cruce.balanceEmparejado.descripcion,
    tolerancia: cruce.toleranciaCedula ?? UMBRAL_CEDULA_MODULOS,
    lados: activos
      ? [
        { etiqueta: "Costo", archivo: p.total, contable: activos.costo.contable, noModular: activos.costo.noModular },
        ...(p.depreciacion != null ? [{ etiqueta: "Depreciación acumulada", archivo: Math.abs(p.depreciacion), contable: signo * activos.depreciacion.contable, noModular: signo * activos.depreciacion.noModular }] : []),
      ]
      : [{ etiqueta: descriptor.label, archivo: p.total, contable: totales.contable, noModular: totales.noModular }],
  });
}
