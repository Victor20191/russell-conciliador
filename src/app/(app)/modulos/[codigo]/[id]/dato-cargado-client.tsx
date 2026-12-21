"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, Chip } from "@/components/ui";
import { clasePestana } from "@/components/pestanas";
import { AvisoMarcas, avisoDesdeResumenMarcas, IconoDiferencia, RanuraDiferencia } from "@/components/diferencias";
import { Icon, IconoEnTexto } from "@/components/icons";
import { Modal } from "@/components/modal";
import { fmtContable } from "@/lib/format";
import { ALERTAS_COSTO, resumirAlertasCosto, type TipoAlertaCosto } from "@/lib/modulos/validaciones";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/client-notifications";
import ComentarioAncla from "@/components/comentario-ancla";
import {
  guardarConsolidacionModulo,
  guardarConsolidacionModuloLote,
  usarCatalogoConsolidado,
  cambiarAgruparPorConsolidado,
  guardarClaseAgrupador,
  guardarMarcaCruce,
  quitarMarcaCruce,
  usarMarcaEnRenglon,
  quitarMarcaDeRenglon,
  cerrarConciliacionModulo,
  desbloquearConciliacion,
  consultarCuentasRussell,
  escogerBalanceCruceModulo,
  filasDetalleCargue,
} from "@/app/actions/modulos-datos";
import { SelectorBalanceCruce } from "@/components/selector-balance-cruce";
import type { EleccionBalanceVista } from "@/lib/modulos/compuerta-cruce";
import { aplicarAsignacionMasiva, contarConCuentas, cuentasDeSeleccion, quitarCuentasMasivo, separarResueltosPorArchivo, type ModoAsignacionMasiva } from "@/lib/modulos/consolidacion-masiva";
import { resolverCuenta4, mensajeResolucion, type ResolucionCuenta4 } from "@/lib/modulos/resolver-cuenta4";
import type { NivelCruce } from "@/lib/modulos/cuentas-modulo";
import { resumenCuentaArchivo, type SugerenciaConsolidado } from "@/lib/modulos/nomina/consolidado-nomina";
import type { AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";
import { CLASES_NOMINA, type ClaseNomina } from "@/lib/modulos/nomina/homologacion";
import { grupoConcepto } from "@/lib/modulos/nomina/grupos-concepto";
import { SEPARADOR_AGRUPADOR, SEPARADOR_CUENTA, partirClaveConsolidado } from "@/lib/modulos/nomina/clave-consolidado";
import type { ResultadoCruceNomina } from "@/lib/modulos/nomina/cruce-nomina";
import type { ValidacionesNomina } from "@/lib/modulos/nomina/validaciones-nomina";
import { useAutoguardadoConsolidacion } from "@/lib/modulos/usar-autoguardado-consolidacion";
import { renglonesSinGuardar } from "@/lib/modulos/consolidado-sin-guardar";
import { ModalCuentasSinGuardar, useAvisoCierreNavegador, useInterceptarEnlaces } from "./aviso-salida-consolidado";
import { EstadoGuardado } from "@/components/estado-guardado";
import { BotonPantallaCompleta, CLASE_TARJETA, claseScrollTabla, propsRegionPantallaCompleta, usePantallaCompletaTabla } from "@/components/tabla-pantalla-completa";
import { AYUDA_FILTRO_FILA, FILTRO_FILA, hayFiltrosDetalleModulo, type FiltrosDetalleModulo } from "@/lib/modulos/filtros-detalle-modulo";
import { filtrarConsolidado, hayFiltrosConsolidado, type FiltrosConsolidado } from "@/lib/modulos/filtros-consolidado";
import {
  AYUDA_CATEGORIA,
  CATEGORIAS_CONSOLIDADO,
  categoriaRenglon,
  contarCategorias,
  ETIQUETA_CATEGORIA,
  type CategoriaConsolidado,
} from "@/lib/modulos/categoria-consolidado";
import { agruparConsolidadoPorConcepto, resumirGrupoConcepto } from "@/lib/modulos/nomina/consolidado-por-concepto";
import { filtrarFilasCruce, hayFiltrosCruce, type FiltrosCruce } from "@/lib/modulos/filtros-cruce";
import { alternarOrden, ordenarFilas, type OrdenTabla } from "@/lib/modulos/orden-tabla";
import { AYUDA_COMODIN } from "@/lib/filtro-comodin";
import { EncabezadoOrdenable } from "@/components/encabezado-ordenable";
import { esColumnaRangoVencimiento, soltarFiltrosYOrden, textoCeldaDetalle, tituloCeldaDetalle, valorColumnaDetalle, vistaColumnasDetalle } from "@/lib/modulos/celda-detalle-modulo";
import { esEncabezadoTercero, indiceColumnaValor } from "@/lib/modulos/renglones-archivo";
import { CLAVE_SIN_CUENTA, NOMBRE_SIN_CUENTA, cuentasDeClaveCruce, type ColumnaCifrasCruce, type CuentaDisparCruce, type HijoContableCruce, type ResumenCruceContable } from "@/lib/modulos/cruce-contable";
import { resumenSignoContrario, type ResumenSignoContrario, type SignoContrarioFila } from "@/lib/modulos/signo-contrario-cruce";
import { hayReclasificacionEntreColumnas, totalesColumnasActivos } from "@/lib/modulos/activos/cedula-activos";

/** Renglón sintético que cierra una fila agrupada con el total de sus cuentas. */
const CLAVE_TOTAL_AGRUPADA = "__total_agrupada__";

/** Primer componente de la clave cuando la fila no trae el dato de la agrupación (`SIN_CLASIFICAR`). */
const SIN_CLASIFICAR_CONSOLIDADO = "(sin clasificar)";

/**
 * Renglón único de un concepto partido por cuenta: sus sumas y, a la derecha, qué cuenta del
 * archivo va a qué cuenta Russell y por cuánto. Se despliega para editar cada una.
 */
function FilaConceptoAgrupado({ grupo, abierto, columnas, onAlternar, seleccionadas, onSeleccionar, cuentasDe, nombreDeCuenta }: {
  grupo: { clave: string; filas: ConsolidadoVm[] };
  abierto: boolean;
  columnas: number;
  onAlternar: () => void;
  seleccionadas: number;
  onSeleccionar?: (activar: boolean) => void;
  cuentasDe: (clave: string) => string[];
  nombreDeCuenta: (codigo: string) => string | null;
}) {
  const r = resumirGrupoConcepto(grupo, cuentasDe);
  const todas = seleccionadas === grupo.filas.length;
  return (
    <tr className="border-t border-ink-100 bg-ink-50/40 align-top">
      {onSeleccionar && (
        <td className="px-3 py-2">
          <input
            type="checkbox"
            className="h-4 w-4"
            aria-label={`Seleccionar las ${grupo.filas.length} cuentas de ${r.codigo}`}
            checked={todas}
            ref={(el) => { if (el) el.indeterminate = seleccionadas > 0 && !todas; }}
            onChange={() => onSeleccionar(!todas)}
          />
        </td>
      )}
      <td className="px-3 py-2 font-medium text-ink-800">
        <button type="button" onClick={onAlternar} aria-expanded={abierto} className="inline-flex items-center gap-1.5 font-medium hover:text-navy-700">
          <Icon name={chevronDivulgacion(abierto)} size={13} />
          {r.codigo}
          {r.agrupador && (
            <span className="rounded border border-ink-200 bg-white px-1 py-0.5 text-[10.5px] font-semibold text-ink-600" title="Centro de costo / clase del archivo">{r.agrupador}</span>
          )}
          <span className="rounded border border-ink-200 bg-white px-1 py-0.5 text-[10.5px] font-semibold text-ink-500">{grupo.filas.length} cuentas del archivo</span>
        </button>
        {r.descripcion && <div className="text-[11px] font-normal text-ink-500">{r.descripcion}</div>}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-500">{r.filas}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-ink-800">{fmtContable(r.total)}</td>
      <td className="px-3 py-2">
        <ul className="flex flex-col gap-1">
          {r.cuentas.map((c) => (
            <li key={c.cuentaArchivo} className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
              <span className="rounded border border-ok-300 bg-ok-100 px-1 py-0.5 tabular-nums font-semibold text-ok-700" title="Cuenta contable del cliente que trae el archivo">{c.cuentaArchivo}</span>
              <span className="text-ink-400">→</span>
              {c.russell.length === 0 ? (
                <span className="font-medium text-warn-700">sin cuenta</span>
              ) : c.russell.map((cod) => (
                <span key={cod} className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-blue-800" title={etiquetaRussell(cod, nombreDeCuenta(cod))}>
                  <span className="font-semibold">R - {cod}</span>
                  {nombreDeCuenta(cod) && <span className="max-w-[120px] truncate text-blue-600">{nombreDeCuenta(cod)}</span>}
                </span>
              ))}
              <span className="ml-auto tabular-nums text-ink-600">{fmtContable(c.total)}</span>
            </li>
          ))}
        </ul>
        {!abierto && (
          <button type="button" onClick={onAlternar} className="mt-1 text-[11px] font-semibold text-blue-700 hover:underline">
            Ver y editar cada cuenta
          </button>
        )}
      </td>
      <td className="px-3 py-2" />
      {columnas > 6 && <td />}
    </tr>
  );
}

/**
 * De dónde sale la columna del módulo en una fila del cruce: los clasificadores del archivo que
 * suman a ella, de mayor a menor. Va al lado de las cuentas del cliente, que explican el otro lado.
 */
function DetalleModuloFila({ detalle, etiqueta, descripcionDe, excluidos, onAlternar, onSeleccionarTodos }: {
  detalle: readonly { clasificador: string; total: number; soloEn?: readonly string[] }[];
  etiqueta: string;
  descripcionDe: (clasificador: string) => string | null;
  /** Conceptos marcados NO CONTABILIZADOS: su total no cuenta del lado del módulo. */
  excluidos?: ReadonlySet<string>;
  /** Ausente → solo lectura (sin casillas): la selección se hace en la marca. */
  onAlternar?: (clasificador: string) => void;
  /** Con dos o más conceptos en edición, agrega «Seleccionar todos» arriba. */
  onSeleccionarTodos?: (clasificadores: readonly string[], marcar: boolean) => void;
}) {
  if (detalle.length === 0) {
    return <p className="text-[11.5px] text-ink-400">Esta fila no tiene saldo del módulo que desglosar.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
        {etiqueta} · {detalle.length} {detalle.length === 1 ? "concepto" : "conceptos"}
      </span>
      <ul className="flex flex-col divide-y divide-ink-100 rounded-md border border-ink-150">
        {onAlternar && onSeleccionarTodos && detalle.length > 1 && (
          <FilaSeleccionarTodas
            claves={detalle.map((d) => d.clasificador)}
            seleccion={excluidos ?? new Set<string>()}
            masculino
            onSeleccionarTodas={onSeleccionarTodos}
          />
        )}
        {detalle.map((d) => {
          const descripcion = descripcionDe(d.clasificador);
          const fuera = excluidos?.has(d.clasificador) === true;
          const contenido = (
            <>
              <span className="shrink-0 tabular-nums text-[11.5px] text-ink-600 sm:w-[110px]">{d.clasificador}</span>
              <span className={`min-w-0 flex-1 truncate text-[12px] ${fuera ? "text-ink-400" : "text-ink-700"}`} title={descripcion ?? undefined}>{descripcion ?? ""}</span>
              {/* Renglón agrupado: el concepto que no va a todas sus cuentas dice a cuáles sí. Solo informa. */}
              {d.soloEn && d.soloEn.length > 0 && (
                <span className="shrink-0 whitespace-nowrap tabular-nums text-[10.5px] text-ink-400" title="Este concepto no está asignado a todas las cuentas del renglón. La cifra no cambia: el renglón compara la suma de todas.">
                  solo {d.soloEn.join(", ")}
                </span>
              )}
              <span className={`shrink-0 tabular-nums text-[12px] ${fuera ? "text-ink-400 line-through" : "text-ink-800"}`}>{fmtContable(d.total)}</span>
            </>
          );
          if (!onAlternar) {
            return (
              <li key={d.clasificador} className="flex items-center gap-2 px-2.5 py-1.5">
                {contenido}
                {fuera && <Chip label="No contabilizado" tone="warn" />}
              </li>
            );
          }
          return (
            <li key={d.clasificador}>
              <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 transition hover:bg-ink-50">
                <input type="checkbox" checked={fuera} onChange={() => onAlternar(d.clasificador)} className="size-3.5 shrink-0 accent-navy-700" />
                {contenido}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
import { chevronDivulgacion } from "@/lib/ui/chevron-divulgacion";
import { alternarVisibles, conClaves, estadoSeleccionVisible, seleccionVigente } from "@/lib/ui/seleccion-filas";
import { SeleccionOculta } from "@/components/seleccion-oculta";
import {
  conSeleccionMasiva,
  FilaSeleccionarTodas,
  ListaNoModulares,
  ListaSinCuentaNoModulares,
  ResumenClasificadoresNoModulares,
  ResumenNoModulares,
} from "../lista-no-modulares";
import { CruceTerceroTab, type CruceTerceroVm } from "./cruce-tercero-tab";
import {
  CampoMontoMarca,
  EditorSoportesMarca,
  InsigniaMarca,
  InsigniasMarcasRenglon,
  ListaSoportesMarca,
  ReferenciaMarca,
  type ReferenciaMarcaVm,
} from "./soportes-marca";
import { etiquetaTercero } from "./marca-tercero";
import { ValidacionesTerceroPanel } from "./validaciones-tercero-panel";
import { ComentariosAlertasCard } from "./comentarios-alertas";
import { ANCLA_CONTROL_DEDUCCIONES, ControlDeduccionesCard } from "./control-deducciones";
import { ANCLA_OBLIGACIONES_ANTIGUAS, etiquetaTerceroAntiguo, ObligacionesAntiguasCard } from "./obligaciones-antiguas";
import { ValidacionesActivosCard } from "./validaciones-activos-card";
import type { ValidacionesActivos } from "@/lib/modulos/activos/validaciones-activos";
import type { AlertaConComentario } from "@/lib/modulos/comentarios-alertas";
import type { ValidacionesTercero } from "@/lib/modulos/cartera/validaciones-tercero";
import type { ValidacionCargue } from "@/lib/modulos/validacion-cargue";
import { ValidacionArchivo } from "../validacion-archivo";
import { HeaderOrdenable } from "../listado-compartido";
import {
  direccionInicialCruceContable,
  ordenarCruceContable,
  siguienteOrdenCruce,
  type ColumnaCruceContable,
  type OrdenCruce,
} from "@/lib/modulos/orden-cruce";
import {
  anclaCruce,
  anclaObservacionMarca,
  etiquetaMarca,
  MAX_NOTA_MARCA,
  MAX_REFERENCIA_ANEXO,
  observacionesDeMarcas,
  intercalarObservaciones,
  destinosMarcaSinRenglon,
  leerMontoMarca,
  montoDeMarca,
  textoMontoMarca,
  type MarcaCruce,
  type MarcaPeriodo,
  type ObservacionDeMarca,
  type RelacionMarcaTercerosVm,
  type FilaControlMarcada,
  type FilaCruceMarcada,
  type HijoModuloSinCuenta,
  type ResumenMarcas,
} from "@/lib/modulos/marcas-cruce";
import { haySaldoSinMedir, type ObligacionesAntiguasComentadas } from "@/lib/modulos/cartera/comentarios-obligaciones";
import { MAX_JUSTIFICACION_DESBLOQUEO, MIN_JUSTIFICACION_DESBLOQUEO } from "@/lib/conciliacion/cuentas-bloqueo";
import { useAnunciarPestanaAyuda } from "@/components/ayuda/contexto";
import type { TabCargue } from "./tabs";

export type FilaDetalleVm = { filaNum: number; clasificador: string | null; valor: number; datos: Record<string, string | number | null> };
export type ConsolidadoVm = {
  /** Clave del renglón: el clasificador o, en Nómina con centro de costo, «1 ∥ GYA». */
  clasificador: string;
  descripcion?: string | null;
  total: number;
  filas: number;
  cuentas4: { codigo: string; nombre: string | null }[];
  // ----- Solo Nómina -----
  /** El código del concepto a secas y el centro de costo / clase del archivo. */
  codigo?: string;
  agrupador?: string;
  /** Cuenta contable del cliente que trae el archivo para el renglón (parte el concepto por cuenta). */
  cuentaArchivo?: string | null;
  /** Código del concepto más repetido del renglón (se muestra cuando no se agrupa por código). */
  codigoArchivo?: string | null;
  /** Homologación sugerida cuando no hay memoria exacta (o la misma memoria, ya guardada). */
  sugerencia?: SugerenciaConsolidado;
  /** Sus cuentas valen solo para el período del cargue (llevan una cuenta fuera de la cédula). */
  soloPeriodo?: boolean;
  /**
   * Nómina: de qué capa de la memoria salen sus cuentas guardadas —el catálogo cargado o lo asignado
   * a mano— (`docs/nomina/catalogo-y-memoria-manual.md`). null sin memoria o con la copia congelada.
   */
  capaMemoria?: "catalogo" | "manual" | null;
  /** Nómina: lo manual tapa un catálogo cargado del concepto (se puede volver con «Usar el catálogo»). */
  catalogoDebajo?: boolean;
  /**
   * Activos fijos: la cuenta que el archivo trae pegada al grupo, ya homologada como se homologó
   * el balance. Se PROPONE (queda «sin guardar») y no cruza hasta que el auditor la apruebe; si no
   * se pudo resolver, llega el motivo para el pie del renglón.
   */
  propuestaArchivo?:
    | { cuenta: string; cuentaCliente: string; nombreCliente: string | null; via: "homologacion" | "estructura" }
    | { motivo: string }
    | null;
};
/** Nómina: centros de costo / clases del archivo con su clase contable (panel del consolidado). */
export type AgrupadorVm = { agrupador: string; filas: number; total: number; clase: ClaseNomina | null; sugerida: ClaseNomina | null };
/**
 * Nómina: «Agrupar por» del Consolidado —código del concepto, nombre o cuenta contable del
 * cliente— con las opciones que el cargue trae (las demás van deshabilitadas con su motivo).
 */
export type AgruparPorNominaVm = {
  actual: AgruparPorNomina;
  etiqueta: string;
  etiquetaPlural: string;
  opciones: { id: AgruparPorNomina; etiqueta: string; disponible: boolean; motivo: string | null }[];
};
// Cruce contable (balance vs. archivos del módulo): `resumen` es null cuando NO hay
// balance de comprobación oficial para el período del módulo (estado vacío en la UI).
export type CruceContableVm = {
  balanceEncontrado: boolean;
  periodo: string;
  nombreCliente: string;
  resumen: ResumenCruceContable | null;
  sinMapeoContable: { total: number; filas: number } | null;
  bloqueo: string | null;
  /** Con la conciliación en firme: hoy se elegiría otro balance cerrado del mes (el cruce sigue contra el conciliado). */
  avisoBalance: string | null;
  /** Por qué no hay balance contra el que cruzar: solo cruza uno CERRADO del mes (con terceros en Cartera y CxP). */
  motivoSinBalance?: string | null;
  balanceFuente: {
    id: number;
    version: string;
    periodoInicio: string;
    periodoFin: string;
    estaCongelado: boolean;
    descripcion: string;
  } | null;
  /** Si sirve más de un balance cerrado del corte: cómo se escogió y la lista para escoger. */
  eleccionBalance?: EleccionBalanceVista | null;
  /** Puede escoger el balance del cruce: edita el cargue y el período está abierto. */
  puedeEscogerBalance?: boolean;
  /** Filas contables omitidas conservadoramente porque no resolvieron una regla activa. */
  sinReglaContableFilas: number;
  /** Las filas del cruce con su marca de auditoría pegada (vacío si no hay balance). */
  filasMarcadas: FilaCruceMarcada[];
  /** Marcas de cuenta del período cuyo renglón ya no aparece en el cruce. */
  marcasSinRenglon?: MarcaCruce[];
  resumenMarcas: ResumenMarcas | null;
  /** Tolerancia de la cédula (`/config/parametros` o la del cierre): desde ella una diferencia exige marca. */
  toleranciaCedula?: number | null;
  /** Cuentas del cliente que componen cada fila: el desglose que se ve al expandirla. */
  detalleContablePorCuenta: Record<string, HijoContableCruce[]>;
  /** Clasificadores del renglón del saldo sin cuenta, con los marcados no modulares. */
  detalleSinCuenta?: HijoModuloSinCuenta[];
  /** Parte de «Contabilidad» que está en cuentas Russell de seis que el módulo no concilia. */
  fueraDelModulo: { total: number; filas: number; porCuenta: Record<string, number> } | null;
  /** Cuentas solo visibles (Nómina): su cruce aparte, fuera de totales, marcas y cierre. */
  soloVisibles?: ResumenCruceContable | null;
  /** Activos fijos: la cédula se presenta por el neto, con las columnas de costo y depreciación. */
  cedulaActivos?: boolean;
  /** Depreciaciones que no se pudieron emparejar porque agrupan activos de renglones distintos. */
  sinEmparejarActivos?: string[];
  /** Nómina: el control de deducciones con sus marcas (solo consulta: la marca es opcional y no impide cerrar). */
  controlMarcado?: FilaControlMarcada[];
  resumenMarcasControl?: ResumenMarcas | null;
  /** Activos fijos: depreciaciones con saldo que ninguna pareja reclama (impiden cerrar). */
  depreciacionSinActivo?: string[];
  /** Activos fijos: desde qué diferencia del detalle (con el neto cuadrado) se exige marca. */
  toleranciaDetalleActivos?: number | null;
  /** El cargue solo trae costo o solo depreciación: todavía falta el otro archivo. */
  avisoContenidoActivos?: string | null;
  /** Conciliación en firme del (cliente, módulo, período). */
  conciliacion: CierreConciliacionVm;
  /** Solo Nómina: rango, base contable, vista por subcuenta y control de deducciones. */
  nomina?: ResultadoCruceNomina | null;
  /** Cuentas fuera de la cédula que el Consolidado asignó solo para este período. */
  cuentasPeriodo?: string[];
};
export type CierreConciliacionVm = {
  cierre: {
    id: number;
    enFirme: boolean;
    balancePeriodo: string;
    balanceEncabezadoId: number;
    moduloDatoEncabezadoId: number;
    cuentasBloqueadas: number;
    cerradoPor: string;
    cerradoEn: string;
    desbloqueadoPor: string | null;
    desbloqueadoEn: string | null;
    justificacionDesbloqueo: string | null;
    /** En firme: de dónde salen los insumos del cruce (copia congelada al cerrar, respaldo o en vivo). */
    insumos?: string | null;
  } | null;
  puedeCerrar: boolean;
  puedeDesbloquear: boolean;
  /** Por qué NO se puede cerrar todavía (null = cerrable). */
  motivoNoCerrable: string | null;
  /** Balance contra el que el usuario ve el cruce: el cierre se niega si entretanto se escogió otro. */
  balanceId?: number | null;
};
export type { CruceTerceroVm } from "./cruce-tercero-tab";
export type NovedadesVm = {
  negativos: { filaNum: number; etiqueta: string; referencia: string | null; valor: number }[];
  descuadres: { filaNum: number; referencia: string | null; etiqueta: string; declarado: number; esperado: number }[];
  /** Inventarios: referencias con alertas de costo. `null`/ausente = el módulo no las calcula. */
  alertasCosto?: { tipo: TipoAlertaCosto; filaNum: number; referencia: string | null; cantidad: number | null; unitario: number | null; total: number | null }[] | null;
  observaciones: string | null;
  /** Ingresos y Activos fijos: qué trae cada archivo del cargue; null en cargues anteriores o en otros módulos. */
  archivosCargue?: { loteId: string | null; archivo: string; queTrae: string; filas: number; total: number }[] | null;
  verificaciones: { texto: string; respuesta: "si" | "no" | "na" | null; nota: string | null }[];
  /** Cartera y CxP: validaciones del auxiliar por tercero (reemplazan las de existencias). */
  tercero?: ValidacionesTercero | null;
  /** Cliente que no maneja balance por terceros (excepción). */
  sinBalanceTerceros?: boolean;
  /** Nómina: netos, conceptos sin cuenta / con varias cuentas, control, cédulas y meses. */
  nomina?: ValidacionesNomina | null;
  /** Total declarado por el archivo vs. Σ cargada, congelado al promover. `null` en los
   *  cargues anteriores a esta validación: ahí el panel no se muestra. */
  validacionArchivo: ValidacionCargue | null;
  /** Alertas que exigen un comentario por tipo para cerrar la conciliación (Inventarios). */
  comentariosAlertas?: AlertaConComentario[];
  /** Staff, senior o gerente asignados, con la conciliación abierta. */
  puedeComentarAlertas?: boolean;
  /** Senior o gerente asignado (quien puede cerrar): aprueba las alertas que lo exigen. */
  puedeAprobarAlertas?: boolean;
  /** Activos fijos: validaciones por activo (negativos, neto del archivo vs calculado, lados). */
  activos?: ValidacionesActivos | null;
  /** Cartera y CxP: terceros con obligaciones vencidas hace más días que los de la ficha del cliente, con sus comentarios. */
  obligacionesAntiguas?: ObligacionesAntiguasComentadas | null;
  /** Esos días son los del cierre (conciliación en firme), no los vigentes del cliente. */
  obligacionesDelCierre?: boolean;
};
export type VersionModuloVm = {
  id: number;
  version: number;
  esOficial: boolean;
  filas: number;
  total: number;
  archivoNombre: string | null;
  archivoTam: string | null;
  origenExtraccion: string | null;
  observaciones: string | null;
  cargadoPor: string | null;
  ultimaCarga: string;
};
/**
 * Una columna de la tabla de detalle. Casi todas salen del descriptor, pero los módulos con
 * columnas dinámicas (los rangos de vencimiento de cartera: entre 4 y 9, con rótulos que
 * pone cada ERP) añaden las suyas leyendo el JSON de la fila, no un rol fijo.
 */
type Columna = {
  nombre: string;
  etiqueta: string;
  tipo: string;
  /** La columna del valor del descriptor: muestra el saldo con que suma la fila. */
  esValor?: boolean;
  /** Clave dentro del mapa de baldes de `datos`. Solo en las columnas por archivo. */
  familia?: { clave: string; etiqueta: string };
};
type CuentaOpt = { codigo: string; nombre: string };
/** Cuenta del plan estándar Russell hallada en el servidor; `deCedula` = ya es del módulo. */
type CuentaPlan = CuentaOpt & { deCedula: boolean };
type CuentaCliente = { codigo: string; nombre: string };
// Cuentas del cliente homologadas a cada subgrupo Russell (14XX → [{143505, "…"}]).
export type HomologacionCliente = Record<string, CuentaCliente[]>;
// Índice INVERSO: cuenta del cliente → su cuenta Russell de 4 díg. (y de 6, cuando la homologación
// llega a ese nivel) SIN filtrar por módulo, para poder avisar cuando la homologación cae fuera
// de él en vez de decir «no existe».
export type ResolucionCliente = Record<string, { cuenta4: string; cuenta6?: string | null; nombre: string }>;
// Etiqueta de una cuenta Russell: «R - 1435 · Mercancías no fabricadas».
const etiquetaRussell = (codigo: string, nombre?: string | null) => `R - ${codigo}${nombre ? ` · ${nombre}` : ""}`;

/**
 * Clasificadores que originan una fila agrupada, para su etiqueta. Los de Nómina llegan como
 * clave del Consolidado («1 ∥ GYA # 51050601»): se muestra el código del concepto, una vez.
 */
/**
 * Valor por el que se ordena cada columna del Consolidado: el clasificador ordena por su nombre
 * cuando lo tiene (en Nómina el código es «1», «10»… y el auditor busca «Sueldos»), y las cuentas,
 * por la primera que muestra la fila.
 */
function valorColumnaConsolidado(fila: ConsolidadoVm & { cuentas?: { codigo: string }[] }, columna: string): unknown {
  if (columna === "clasificador") return fila.descripcion?.trim() || fila.clasificador;
  if (columna === "filas") return fila.filas;
  if (columna === "total") return fila.total;
  if (columna === "cuentas") return (fila.cuentas ?? fila.cuentas4.map((c) => ({ codigo: c.codigo })))[0]?.codigo ?? "";
  return null;
}

/**
 * Nombre del lado del archivo en el cruce contable («Módulo nómina», «Módulo activos fijos»),
 * para que no se confunda con el lado de Contabilidad.
 */
function ladoModuloCruce(moduloLabel: string): string {
  return `Módulo ${moduloLabel.toLocaleLowerCase("es")}`;
}

/** Campo de filtro de una columna de las tablas del cruce (mismo aspecto que los del Detalle). */
function FiltroColumnaCruce({ etiqueta, valor, onChange, numerico = false }: {
  etiqueta: string;
  valor: string | undefined;
  onChange: (v: string) => void;
  numerico?: boolean;
}) {
  return (
    <input
      type="text"
      value={valor ?? ""}
      onChange={(e) => onChange(e.target.value)}
      aria-label={`Filtrar por ${etiqueta}`}
      placeholder={numerico ? "> < = …" : "Filtrar…"}
      title={numerico ? undefined : AYUDA_COMODIN}
      className={`w-full min-w-[70px] rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] font-normal text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none ${numerico ? "text-right" : ""}`}
    />
  );
}

/** Campo de filtro de una columna del Consolidado (mismo aspecto que los del Detalle). */
function FiltroConsolidado({ etiqueta, valor, onChange, numerico = false }: {
  etiqueta: string;
  valor: string | undefined;
  onChange: (v: string) => void;
  numerico?: boolean;
}) {
  return (
    <input
      type="text"
      value={valor ?? ""}
      onChange={(e) => onChange(e.target.value)}
      aria-label={`Filtrar por ${etiqueta}`}
      placeholder={numerico ? "> < = …" : "Filtrar…"}
      title={numerico ? undefined : AYUDA_COMODIN}
      className={`w-full min-w-[80px] rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] font-normal text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none ${numerico ? "text-right" : ""}`}
    />
  );
}

const clasificadoresDeGrupo = (clasificadores: readonly string[]): string[] => [
  ...new Set(
    clasificadores.map((c) => (c.includes(SEPARADOR_AGRUPADOR) || c.includes(SEPARADOR_CUENTA) ? partirClaveConsolidado(c).clasificador : c)),
  ),
];

/** Etiqueta de una fila del cruce contable; la agrupada nombra sus cuentas y los clasificadores que la originan. */
const etiquetaFilaCruce = (fila: Pick<FilaCruceMarcada, "cuenta4" | "nombre" | "cuentas" | "clasificadores">) =>
  fila.cuenta4 === CLAVE_SIN_CUENTA
    ? NOMBRE_SIN_CUENTA
    : fila.cuentas && fila.cuentas.length > 1
    ? `${fila.cuentas.map((c) => `R - ${c}`).join(" + ")}${fila.clasificadores?.length ? ` · ${clasificadoresDeGrupo(fila.clasificadores).join(", ")}` : ""}`
    : etiquetaRussell(fila.cuenta4, fila.nombre);

/** «A», «A y B», «A, B y C». */
const unirConY = (partes: readonly string[]): string =>
  partes.length <= 1 ? partes.join("") : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;

/**
 * Fila agrupada cuyos conceptos no tienen las mismas cuentas (A y B → 1, 2 y 3; C → 1 y 2). La cifra
 * no cambia —el renglón compara la suma de todas—, así que una cuenta olvidada en el Consolidado no
 * se notaría: se avisa, plegado, con lo que le falta a cada concepto y quién sí la tiene.
 */
/**
 * «Agrupada» de un renglón de la cédula con varias cuentas: el concepto (si es uno) o cuántos son, y
 * al hacer clic la lista completa en letra pequeña. La lista entera en el distintivo, repetida en cada
 * cuenta del grupo, volvía la columna tan ancha que la tabla no se podía leer (Nómina).
 */
function ChipAgrupada({ clasificadores, abierta, onAlternar }: { clasificadores: string[]; abierta: boolean; onAlternar: () => void }) {
  const n = clasificadores.length;
  const etiqueta = n === 0 ? "Agrupada" : n === 1 ? `Agrupada · ${clasificadores[0]}` : `Agrupada · ${n} conceptos`;
  const ayuda = `${n === 1 ? `«${clasificadores[0]}» está asignado` : n > 1 ? `Estos ${n} conceptos están asignados` : "El concepto está asignado"} a varias cuentas y se concilia contra la suma de ellas.`;
  return (
    <>
      <button
        type="button"
        onClick={onAlternar}
        disabled={n === 0}
        aria-expanded={abierta}
        title={n > 0 ? `${ayuda} Clic para ${abierta ? "ocultar" : "ver"} ${n === 1 ? "el concepto" : "los conceptos"}.` : ayuda}
        className="inline-flex max-w-[16rem] items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-navy-700 hover:underline disabled:no-underline"
      >
        <span className="truncate">{etiqueta}</span>
        {n > 0 && <Icon name={chevronDivulgacion(abierta)} size={11} />}
      </button>
      {abierta && n > 0 && (
        <p className="basis-full text-[11px] font-normal leading-snug text-ink-600">{clasificadores.join(" · ")}</p>
      )}
    </>
  );
}

function AvisoCuentasDispares({ dispares, etiqueta }: { dispares: CuentaDisparCruce[]; etiqueta: (clave: string) => string }) {
  return (
    <details className="mt-1 w-full rounded border border-info-500 bg-info-100 px-2 py-1 text-[11px] font-normal leading-snug text-info-700">
      <summary className="cursor-pointer font-semibold">
        Revisa las cuentas: {dispares.length === 1 ? "1 concepto no tiene" : `${dispares.length} conceptos no tienen`} todas las cuentas de este renglón
      </summary>
      <p className="mt-1 text-ink-600">
        La cifra no cambia, porque el renglón compara la suma de todas las cuentas, pero puede faltar una cuenta en el Consolidado.
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-700">
        {dispares.map((d) => (
          <li key={d.clasificador}>
            {etiqueta(d.clasificador)} no tiene{" "}
            {d.faltan.map((falta, i) => (
              <Fragment key={falta.cuenta}>
                {i > 0 && (i === d.faltan.length - 1 ? " ni " : ", ")}
                <span className="whitespace-nowrap font-semibold">R - {falta.cuenta}</span>
                <span className="text-ink-500"> ({falta.tienen.length === 1 ? "la tiene" : "la tienen"} {unirConY(falta.tienen.map(etiqueta))})</span>
              </Fragment>
            ))}
            <span className="text-ink-500"> · asignadas: {d.cuentas.join(", ")}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Distintivo de una cuenta que no es de la cédula y vale solo para el período del cargue. */
function ChipSoloPeriodo({ periodo }: { periodo: string }) {
  return (
    <span title={`Cuenta fuera de la cédula del módulo: vale solo para ${periodo}; los demás meses no la usan.`}>
      <Chip label={`Solo ${periodo}`} tone="warn" />
    </span>
  );
}

const etiquetaResp = (r: "si" | "no" | "na" | null) => (r === "si" ? "Sí" : r === "no" ? "No" : r === "na" ? "No aplica" : "—");

export default function DatoCargadoClient({
  moduloCodigo,
  moduloLabel,
  encabezadoId,
  comentarios,
  clienteId,
  total,
  columnas,
  clasificadorEtiqueta,
  clasificadorEtiquetaPlural,
  totalFilasDetalle,
  columnasVisiblesDetalle,
  consolidado,
  cruceContable,
  cruceTercero,
  marcasPeriodo = [],
  novedades,
  cuentas,
  cuentasPeriodo = [],
  nivelCruce,
  homologacionCliente,
  resolucionCliente,
  agrupadores = [],
  agruparPorNomina = null,
  puedeEditar,
  avisoSoloLectura = null,
  versiones,
  versionActualId,
  tabInicial,
}: {
  moduloCodigo: string;
  moduloLabel: string;
  encabezadoId: number;
  comentarios: Record<string, number>;
  clienteId: number;
  total: number;
  columnas: Columna[];
  clasificadorEtiqueta: string;
  /** Plural declarado por el descriptor; sin él se deduce de la etiqueta. */
  clasificadorEtiquetaPlural?: string | null;
  /** Cuántas filas tiene el cargue: la pestaña «Detalle» las pide por páginas. */
  totalFilasDetalle: number;
  /** Columnas que el archivo trae (las decide el servidor mirando el cargue entero). */
  columnasVisiblesDetalle: Columna[];
  consolidado: ConsolidadoVm[];
  cruceContable: CruceContableVm;
  cruceTercero: CruceTerceroVm;
  /** Todas las marcas del período: cuenta y tercero comparten la numeración. */
  marcasPeriodo?: MarcaPeriodo[];
  novedades: NovedadesVm;
  cuentas: CuentaOpt[];
  /** Cuentas del plan Russell fuera de la cédula asignadas solo para este período, con su nombre. */
  cuentasPeriodo?: CuentaOpt[];
  /** Nivel de la cuenta Russell de la cédula: subgrupo (4) o cuenta completa (6, Nómina). */
  nivelCruce: NivelCruce;
  homologacionCliente: HomologacionCliente;
  resolucionCliente: ResolucionCliente;
  /** Nómina: centros de costo del archivo y su clase contable. Vacío en los demás módulos. */
  agrupadores?: AgrupadorVm[];
  /** Nómina: por qué se agrupan los renglones del Consolidado y a qué se puede cambiar. */
  agruparPorNomina?: AgruparPorNominaVm | null;
  /** Ya trae la conciliación en firme: con ella el cargue es de solo lectura (`estadoEdicionCargue`). */
  puedeEditar: boolean;
  /** Por qué el cargue es de solo lectura (conciliación del período en firme); null = se edita. */
  avisoSoloLectura?: string | null;
  versiones: VersionModuloVm[];
  versionActualId: number;
  tabInicial: "versiones" | "cruceTercero" | null;
}) {
  type TabId = TabCargue;
  const [tab, setTab] = useState<TabId>(tabInicial ?? "consolidado");
  useAnunciarPestanaAyuda(tab);
  const router = useRouter();
  // El Consolidado decide cuándo se puede salir: con cuentas propuestas sin grabar abre su modal
  // y llama a `continuar` cuando el usuario elige guardar o salir sin guardar.
  const comprobarSalidaConsolidado = useRef<((continuar: () => void) => void) | null>(null);
  // Algo se grabó en el Consolidado: al salir de él, UNA recarga para que los cruces lo usen.
  const consolidadoGuardo = useRef(false);
  const tabActual = useRef(tab);
  useEffect(() => { tabActual.current = tab; }, [tab]);
  // En pantallas angostas la barra de pestañas se desplaza en horizontal: se lleva la activa a la
  // vista (solo ese desplazamiento; `scrollIntoView` movería también la página).
  const barraTabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const barra = barraTabsRef.current;
    const activa = barra?.querySelector<HTMLElement>("[data-activa]");
    if (!barra || !activa) return;
    if (activa.offsetLeft < barra.scrollLeft) barra.scrollLeft = activa.offsetLeft;
    else if (activa.offsetLeft + activa.offsetWidth > barra.scrollLeft + barra.clientWidth) {
      barra.scrollLeft = activa.offsetLeft + activa.offsetWidth - barra.clientWidth;
    }
  }, [tab]);
  // Una edición que el autoguardado termina de enviar DESPUÉS de salir del Consolidado (se vacía
  // la cola al desmontar) también tiene que verse en el cruce: se recarga en ese momento.
  const alGuardarConsolidado = () => {
    if (tabActual.current === "consolidado") consolidadoGuardo.current = true;
    else router.refresh();
  };
  // Nómina, «Usar el catálogo»: se recarga y, cuando llega el Consolidado nuevo, la pestaña se remonta
  // para tomar las cuentas del catálogo como guardadas (estado derivado de las props, sin efecto).
  const [versionConsolidado, setVersionConsolidado] = useState(0);
  const [remontarConsolidado, setRemontarConsolidado] = useState(false);
  const [consolidadoVisto, setConsolidadoVisto] = useState(consolidado);
  if (consolidado !== consolidadoVisto) {
    setConsolidadoVisto(consolidado);
    if (remontarConsolidado) {
      setRemontarConsolidado(false);
      setVersionConsolidado((v) => v + 1);
    }
  }
  const alVolverAlCatalogo = () => {
    setRemontarConsolidado(true);
    router.refresh();
  };
  // Nombre legible de cada clasificador, para que el desglose del cruce diga «1050 · Salario» y
  // no solo el código.
  const descripcionPorClasificador = useMemo(
    () => Object.fromEntries(consolidado.filter((c) => c.descripcion?.trim()).map((c) => [c.clasificador, c.descripcion!.trim()])),
    [consolidado],
  );
  const filasNovedad = new Set([...novedades.negativos, ...novedades.descuadres, ...(novedades.alertasCosto ?? [])].map((n) => n.filaNum));
  const alertas = filasNovedad.size + (novedades.tercero?.total ?? 0);
  // Aparte y en azul claro: la alerta de obligaciones vencidas informa, no hay que resolverla.
  const obligacionesSinComentario = novedades.obligacionesAntiguas ? novedades.obligacionesAntiguas.terceros.length - novedades.obligacionesAntiguas.atendidos : 0;
  // Sin terceros en la lista, el saldo que no se pudo medir es el único aviso de que hay algo que leer.
  const soloSaldoSinMedir = !!novedades.obligacionesAntiguas && novedades.obligacionesAntiguas.terceros.length === 0 && haySaldoSinMedir(novedades.obligacionesAntiguas);
  const tabs: TabId[] = [
    "consolidado",
    "detalle",
    "cruce",
    // Nómina: la vista por subcuenta de las cuentas del CLIENTE va en su propia pestaña (17/Oct/2026).
    ...(cruceContable.nomina?.vistaSubcuenta ? (["subcuenta"] as const) : []),
    ...(cruceTercero.aplica ? (["cruceTercero"] as const) : []),
    "novedades",
    "versiones",
  ];
  // La pestaña se llama siempre «Novedades»; el nombre largo del análisis de
  // inventarios vive como título dentro del panel.
  const tituloPanelNovedades = moduloCodigo === "INV" ? "Evaluación del inventario teórico" : null;
  const etiquetaTab = (t: TabId) =>
    t === "consolidado" ? "Consolidado"
    : t === "detalle" ? "Detalle"
    : t === "cruce" ? "Cruce contable"
    : t === "subcuenta" ? "Cruce por subcuenta - Cuentas cliente"
    : t === "cruceTercero" ? "Cruce por tercero"
    : t === "novedades" ? "Novedades"
    : "Versiones";
  const cambiarTab = (t: TabId) => {
    const saleDelConsolidado = tab === "consolidado" && t !== "consolidado";
    setTab(t);
    if (saleDelConsolidado && consolidadoGuardo.current) {
      consolidadoGuardo.current = false;
      router.refresh();
    }
  };
  const irATab = (t: TabId) => {
    if (t === tab) return;
    const comprobar = comprobarSalidaConsolidado.current;
    if (comprobar) comprobar(() => cambiarTab(t));
    else cambiarTab(t);
  };

  // Las marcas del período con el nombre de su renglón y la pestaña donde viven: cada pestaña del
  // cruce cita las de la otra para que la numeración compartida se lea sin huecos.
  const filasCuentaMarcadas = new Map(cruceContable.filasMarcadas.map((f) => [f.cuenta4, f]));
  const filasTerceroMarcadas = new Map((cruceTercero.resumen?.filas ?? []).map((f) => [f.clave, f]));
  const filasControlMarcadas = new Map((cruceContable.controlMarcado ?? []).map((f) => [f.cuentaCliente, f]));
  const filasAntiguasMarcadas = new Map((novedades.obligacionesAntiguas?.terceros ?? []).map((f) => [f.clave, f]));
  const referenciasMarcas: ReferenciaMarcaVm[] = marcasPeriodo.map((m) => {
    if (m.dimension === "antiguedad") {
      const fila = filasAntiguasMarcadas.get(m.llave);
      return {
        ...m,
        etiqueta: `Obligaciones vencidas · ${etiquetaTerceroAntiguo(fila ?? { clave: m.llave, nombre: null })}`,
        // Se lee y se retira en su tarjeta de Novedades (también si el tercero ya no está).
        destino: {
          etiqueta: "Novedades",
          ir: () => {
            irATab("novedades");
            setTimeout(() => document.getElementById(ANCLA_OBLIGACIONES_ANTIGUAS)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          },
        },
      };
    }
    if (m.dimension === "control") {
      const fila = filasControlMarcadas.get(m.llave);
      return {
        ...m,
        etiqueta: `Control de deducciones · ${m.llave}${fila?.nombre ? ` ${fila.nombre}` : ""}`,
        destino: fila
          ? {
              etiqueta: "Control de deducciones",
              ir: () => {
                irATab("cruce");
                setTimeout(() => document.getElementById(ANCLA_CONTROL_DEDUCCIONES)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
              },
            }
          : null,
      };
    }
    if (m.dimension === "tercero") {
      const fila = filasTerceroMarcadas.get(m.llave);
      return {
        ...m,
        etiqueta: fila ? etiquetaTercero(fila) : m.llave.startsWith("~") ? `${m.llave.slice(1)} (sin NIT)` : m.llave,
        // Sin cruce por tercero disponible, la pestaña explica por qué; con cruce, solo si el tercero sigue en él.
        destino: cruceTercero.aplica && (fila || !cruceTercero.resumen) ? { etiqueta: "Cruce por tercero", ir: () => irATab("cruceTercero") } : null,
      };
    }
    const fila = filasCuentaMarcadas.get(m.llave);
    return {
      ...m,
      etiqueta: fila ? etiquetaFilaCruce(fila) : m.llave === CLAVE_SIN_CUENTA ? NOMBRE_SIN_CUENTA : m.llave.split("+").map((c) => `R - ${c}`).join(" + "),
      destino: fila || !cruceContable.resumen ? { etiqueta: "Cruce contable", ir: () => irATab("cruce") } : null,
    };
  });

  return (
    <div className="flex flex-col gap-4">
      {avisoSoloLectura && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-navy-300 bg-navy-50 px-3 py-2.5 text-[12.5px] text-ink-800">
          <Icon name="shield" size={15} className="mt-0.5 shrink-0 text-navy-700" />
          <p>{avisoSoloLectura}</p>
        </div>
      )}
      {/* Por debajo de xl las pestañas no caben junto al total y la exportación: estos suben a su
          propio renglón y las pestañas se desplazan en horizontal en vez de montarse. */}
      <div className="flex flex-col-reverse gap-2 border-b border-ink-300 xl:flex-row xl:items-end xl:gap-1">
        <div ref={barraTabsRef} role="tablist" aria-label="Vistas del cargue" className="relative -mb-px flex min-w-0 items-end gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              data-activa={tab === t || undefined}
              onClick={() => irATab(t)}
              className={clasePestana(tab === t)}
            >
              {etiquetaTab(t)}
              {/* El cruce por subcuenta no decide el cierre: se rotula para no confundirlo con el Cruce contable. */}
              {t === "subcuenta" && (
                <span title="Vista informativa: sus diferencias no impiden cerrar. La conciliación oficial es la del Cruce contable." className="ml-1.5 rounded-full bg-info-100 px-1.5 py-0.5 text-[10px] font-bold text-info-700">
                  Solo consulta
                </span>
              )}
              {t === "novedades" && alertas > 0 && <span className="ml-1.5 rounded-full bg-err-100 px-1.5 text-[10px] font-bold text-err-700">{alertas}</span>}
              {t === "novedades" && obligacionesSinComentario > 0 && (
                <span title="Terceros con obligaciones vencidas sin comentario (no impiden cerrar)" className="ml-1 rounded-full bg-info-100 px-1.5 text-[10px] font-bold text-info-700">
                  {obligacionesSinComentario.toLocaleString("es-CO")}
                </span>
              )}
              {t === "novedades" && soloSaldoSinMedir && (
                <span title="Obligaciones vencidas: hay saldo que no se pudo medir (no impide cerrar)" className="ml-1 rounded-full bg-info-100 px-1.5 text-[10px] font-bold text-info-700">1</span>
              )}
              {t === "versiones" && <span className="ml-1.5 rounded-full bg-ink-100 px-1.5 text-[10px] font-bold text-ink-600">{versiones.length}</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 xl:mb-1.5 xl:ml-auto xl:flex-nowrap xl:justify-end">
          <span className="text-[12px] text-ink-500">Total: <span className="font-semibold text-ink-800">{fmtContable(total)}</span></span>
          <a
            href={`/modulos/${moduloCodigo.toLowerCase()}/${encabezadoId}/export`}
            data-sin-aviso-salida
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-ok-200 bg-ok-100 px-2.5 py-1.5 text-[12px] font-semibold text-ok-700 hover:bg-ok-200 xl:mb-1 xl:ml-2"
            title="Exporta a Excel el detalle y el consolidado de este cargue"
          >
            <Icon name="download" size={13} /> Exportar a Excel
          </a>
        </div>
      </div>

      {tab === "consolidado" ? (
        // Al cambiar «Agrupar por» las claves de los renglones son otras: la pestaña se remonta para
        // que lo editado, lo guardado y la selección no arrastren claves de la agrupación anterior.
        <ConsolidadoTab key={`${moduloCodigo === "INV" ? encabezadoId : agruparPorNomina?.actual}:${versionConsolidado}`} comprobarSalidaRef={comprobarSalidaConsolidado} onGuardado={alGuardarConsolidado} onVolverAlCatalogo={alVolverAlCatalogo} moduloCodigo={moduloCodigo} clienteId={clienteId} clasificadorEtiqueta={agruparPorNomina?.etiqueta ?? clasificadorEtiqueta} clasificadorEtiquetaPlural={agruparPorNomina?.etiquetaPlural ?? clasificadorEtiquetaPlural} agruparPorNomina={agruparPorNomina} enFirme={cruceContable.conciliacion?.cierre?.enFirme === true} consolidado={consolidado} cuentas={cuentas} cuentasPeriodo={cuentasPeriodo} periodo={cruceContable.periodo} nivelCruce={nivelCruce} homologacionCliente={homologacionCliente} resolucionCliente={resolucionCliente} agrupadores={agrupadores} moduloLabel={moduloLabel} puedeEditar={puedeEditar} encabezadoId={encabezadoId} comentarios={comentarios} />
      ) : tab === "detalle" ? (
        <DetalleTab columnas={columnas} columnasVisibles={columnasVisiblesDetalle} totalFilas={totalFilasDetalle} clasificadorEtiqueta={clasificadorEtiqueta} negativosFilas={filasNovedad} encabezadoId={encabezadoId} comentarios={comentarios} />
      ) : tab === "cruce" ? (
        <CruceContableTab relacionesTerceros={cruceTercero.relaciones ?? []} onIrTerceros={() => irATab("cruceTercero")} onIrConsolidado={() => irATab("consolidado")} moduloCodigo={moduloCodigo} moduloLabel={moduloLabel} nivelCruce={nivelCruce} cruceContable={cruceContable} referenciasMarcas={referenciasMarcas} encabezadoId={encabezadoId} comentarios={comentarios} puedeEditar={puedeEditar} descripcionPorClasificador={descripcionPorClasificador} />
      ) : tab === "subcuenta" && cruceContable.nomina?.vistaSubcuenta ? (
        <VistaSubcuentaNominaCard vista={cruceContable.nomina.vistaSubcuenta} moduloLabel={moduloLabel} />
      ) : tab === "cruceTercero" ? (
        <div className="flex flex-col gap-4">
          {cruceContable.balanceEncontrado && (
            <ConciliacionEnFirmePanel conciliacion={cruceContable.conciliacion} encabezadoId={encabezadoId} moduloLabel={moduloLabel} />
          )}
          <CruceTerceroTab cruceTercero={cruceTercero} cuentasPeriodo={cruceContable.cuentasPeriodo ?? []} referenciasMarcas={referenciasMarcas} encabezadoId={encabezadoId} comentarios={comentarios} puedeEditar={puedeEditar} onIrConsolidado={() => irATab("consolidado")} />
        </div>
      ) : tab === "novedades" ? (
        <NovedadesTab novedades={novedades} titulo={tituloPanelNovedades} encabezadoId={encabezadoId} moduloCodigo={moduloCodigo} comentarios={comentarios} puedeEditar={puedeEditar} />
      ) : (
        <VersionesTab moduloCodigo={moduloCodigo} versiones={versiones} versionActualId={versionActualId} />
      )}
    </div>
  );
}

const claveSet = (arr: string[]) => [...new Set(arr)].sort().join(",");

// Etiqueta del clasificador en plural y minúscula, para los textos de la asignación
// masiva: «Tipo de inventario» → «tipos de inventario», «Concepto» → «conceptos».
function pluralClasificador(etiqueta: string): string {
  const [cabeza, ...resto] = etiqueta.toLowerCase().split(" ");
  if (!cabeza) return etiqueta.toLowerCase();
  const plural = /[aeiouáéíóú]$/.test(cabeza) ? `${cabeza}s` : `${cabeza}es`;
  return [plural, ...resto].join(" ");
}

// Conjunto INICIAL de cuentas por clasificador. Prefill: si no hay cuentas guardadas y el
// clasificador ES un código de cuenta (≥ los dígitos del nivel), se propone su prefijo del
// nivel de la cédula (queda «sin guardar»). Solo se propone una cuenta que el módulo ofrece: en
// una cédula mixta primero la de 6 (422005) y luego el subgrupo; la 1592 de Activos fijos no.
function cuentasInicialesConsolidado(consolidado: ConsolidadoVm[], nivel: NivelCruce, validas: ReadonlySet<string>): Record<string, string[]> {
  return Object.fromEntries(consolidado.map((c) => {
    const guardadas = c.cuentas4.map((x) => x.codigo);
    if (guardadas.length) return [c.clasificador, guardadas];
    // Nómina: la homologación sugerida (cuenta del archivo, memoria + clase) se propone cuando es
    // UNA cuenta de gasto; «multi» y control no se proponen. Lo asignado en los centros (un cargue
    // sin centro) se propone entero, con una o varias cuentas. La sugerida POR NOMBRE no se
    // pre-llena (1/Oct/2026): queda en el pie con «Usar». Pre-llenada, volvía cada vez que se
    // abría la pestaña aunque el auditor la hubiera quitado (MOTO ZONE, 1061 → 510506).
    if (c.sugerencia) {
      const s = c.sugerencia;
      if (s.destino === "gasto" && s.via === "memoria_centros") return [c.clasificador, [...s.cuentas]];
      const propone = s.destino === "gasto" && s.via !== "multi" && s.via !== "sugerido_nombre" && s.cuentas.length === 1;
      return [c.clasificador, propone ? [...s.cuentas] : []];
    }
    // Activos fijos: la cuenta que trae el archivo, ya homologada, manda sobre la deducción por
    // los dígitos del clasificador — que trunca, y el PUC del cliente no tiene por qué coincidir.
    const archivo = c.propuestaArchivo && "cuenta" in c.propuestaArchivo ? c.propuestaArchivo.cuenta : null;
    if (archivo) return [c.clasificador, validas.size === 0 || validas.has(archivo) ? [archivo] : []];
    const digitos = c.clasificador.replace(/\D/g, "");
    const candidatas = [digitos.length >= 6 ? digitos.slice(0, 6) : "", digitos.length >= nivel ? digitos.slice(0, nivel) : ""]
      .filter((cuenta) => cuenta.length === nivel || (cuenta.length === 6 && validas.has(cuenta)));
    const propuesta = validas.size > 0 ? candidatas.find((cuenta) => validas.has(cuenta)) : candidatas.find((cuenta) => cuenta.length === nivel);
    return [c.clasificador, propuesta ? [propuesta] : []];
  }));
}

const ETIQUETA_VIA: Record<SugerenciaConsolidado["via"], string> = {
  archivo: "cuenta del archivo",
  memoria_exacta: "memoria del cliente",
  memoria_clase: "memoria + clase del centro",
  memoria_centros: "lo asignado en los centros",
  multi: "varias cuentas",
  sugerido_nombre: "sugerida por el nombre",
  sin_cuenta: "sin cuenta",
};

/**
 * Activos fijos: pie del renglón con la cuenta que el archivo trae pegada al grupo, ya homologada
 * como se homologó el balance. Dice POR DÓNDE se resolvió —la homologación del cliente o la
 * estructura del PUC— porque no es lo mismo de fiar, y cuando no se pudo, por qué.
 */
function PropuestaDelArchivo({
  propuesta,
  asignadas,
  onUsar,
}: {
  propuesta: NonNullable<ConsolidadoVm["propuestaArchivo"]>;
  asignadas: string[];
  onUsar: ((cuenta: string) => void) | null;
}) {
  if (!("cuenta" in propuesta)) {
    return (
      <div className="text-[10.5px] leading-snug text-warn-700">
        <span className="rounded border border-warn-200 bg-warn-100 px-1 py-0.5 font-semibold">Sin cuenta del archivo</span>{" "}
        {propuesta.motivo}
      </div>
    );
  }
  const yaEsta = asignadas.includes(propuesta.cuenta);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug text-ink-500">
      <span className="rounded border border-ink-200 bg-ink-50 px-1 py-0.5 font-semibold text-ink-600">Cuenta del archivo</span>
      <span>
        <span className="tabular-nums text-ink-700">{propuesta.cuentaCliente}</span>
        {propuesta.nombreCliente ? ` ${propuesta.nombreCliente}` : ""} →{" "}
        <span className="tabular-nums text-ink-700">{propuesta.cuenta}</span>
        {propuesta.via === "homologacion" ? " · homologada en el balance" : " · deducida por la estructura del PUC"}
      </span>
      {!yaEsta && onUsar && (
        <button
          type="button"
          onClick={() => onUsar(propuesta.cuenta)}
          className="rounded-md border border-ink-200 bg-white px-1.5 py-0.5 font-semibold text-ink-600 transition hover:border-navy-700 hover:text-navy-700"
        >
          Usar
        </button>
      )}
    </div>
  );
}

/** Nómina: pie de cada renglón con la sugerencia de homologación y su origen. */
function SugerenciaConcepto({ s, asignadas, onUsar }: { s: SugerenciaConsolidado; asignadas: string[]; onUsar: ((cuentas: string[]) => void) | null }) {
  const grupo = s.grupo ? grupoConcepto(s.grupo)?.etiqueta ?? s.grupo : null;
  const meta = [grupo ? `Grupo: ${grupo}` : null, s.subcuentaPuc ? `Subcuenta PUC ${s.subcuentaPuc}` : null, s.cuentaCliente ? `Cuenta del cliente ${s.cuentaCliente}` : null].filter(Boolean).join(" · ");
  if (s.destino === "control" || s.destino === "fuera") {
    return (
      <div className="text-[10.5px] leading-snug text-ink-500">
        <span className="rounded border border-ink-200 bg-ink-50 px-1 py-0.5 font-semibold text-ink-600">{s.destino === "control" ? "Control de deducciones" : "Fuera del módulo"}</span>{" "}
        {s.motivo}{meta ? ` · ${meta}` : ""}
      </div>
    );
  }
  const distinta = s.cuentas.length > 0 && [...s.cuentas].sort().join(",") !== [...asignadas].sort().join(",");
  return (
    <div className="text-[10.5px] leading-snug text-ink-500">
      <span className={`font-semibold ${s.via === "sin_cuenta" ? "text-warn-700" : "text-ink-600"}`}>{ETIQUETA_VIA[s.via]}</span>
      {s.cuentas.length > 0 && (
        <>
          {": "}
          {s.cuentas.map((c) => <span key={c} className="mr-1 rounded border border-ink-200 bg-white px-1 tabular-nums text-ink-700">{c}</span>)}
        </>
      )}
      {s.via === "multi" && <span className="text-ink-500"> — en el cruce van juntas, en un renglón agrupado contra la suma de las cuentas; para verlo cuenta por cuenta, asígnale una sola cuenta.</span>}
      {s.via === "archivo" && s.origenCuentaArchivo === "estructura" && (
        <span className="ml-1 rounded border border-warn-500 bg-warn-100 px-1 font-semibold text-warn-700" title="La cuenta del cliente no está homologada en el balance: la cuenta Russell salió de su estructura PUC. Homológala en el balance para confirmarla.">
          sin homologar en el balance
        </span>
      )}
      {" "}<span title={s.motivo}>{s.motivo}</span>
      {meta && <span className="text-ink-400"> · {meta}</span>}
      {s.memoriaDistinta && s.memoriaDistinta.length > 0 && (
        <span className="block text-ink-600">
          La memoria del cliente dice {s.memoriaDistinta.join(", ")}: no rige mientras el archivo traiga la cuenta. Para cambiarla en este período, asígnala solo para el período.
        </span>
      )}
      {s.cuentaArchivoReemplazada && (
        <span className="block text-ink-600">
          Reemplaza la cuenta {s.cuentaArchivoReemplazada} del archivo solo para este período (aplica a todas las cuentas del archivo de este concepto y centro).
        </span>
      )}
      {onUsar && distinta && s.via !== "multi" && (
        <button type="button" onClick={() => onUsar(s.cuentas)} className="ml-1 font-semibold text-blue-700 hover:underline">Usar</button>
      )}
    </div>
  );
}

/** Nómina: clase contable de cada centro de costo / clase del archivo (GYA → 51, MOD → 72). */
function PanelClasesAgrupador({ agrupadores, clienteId, moduloCodigo, encabezadoId, puedeEditar }: { agrupadores: AgrupadorVm[]; clienteId: number; moduloCodigo: string; encabezadoId: number; puedeEditar: boolean }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(agrupadores.some((a) => a.clase == null));
  const [guardando, setGuardando] = useState<string | null>(null);
  const [, start] = useTransition();
  const sinClase = agrupadores.filter((a) => a.clase == null).length;
  const cambiar = (agrupador: string, clase: string) => {
    setGuardando(agrupador);
    start(async () => {
      const r = await guardarClaseAgrupador({ clienteId, moduloCodigo, agrupador, clase: clase || null, encabezadoId });
      setGuardando(null);
      if (r.ok) { notifySuccess(r.message ?? "Clase guardada."); router.refresh(); } else notifyError(r.message ?? "No se pudo guardar la clase.");
    });
  };
  return (
    <div className="border-b border-ink-100 bg-ink-50/40">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11.5px]">
        <span className="min-w-0">
          <span className="font-semibold text-ink-700">Clases por centro de costo</span>{" "}
          <span className="text-ink-500">· {agrupadores.length} centro{agrupadores.length === 1 ? "" : "s"} en el archivo</span>
          {sinClase > 0 && <span className="ml-2 rounded-full border border-warn-500 bg-warn-100 px-2 py-0.5 text-[10.5px] font-semibold text-warn-700">{sinClase} sin clase</span>}
        </span>
        <Icon name={abierto ? "chev-d" : "chev-r"} size={12} className="shrink-0 text-ink-400" />
      </button>
      {abierto && (
        <div className="px-3 pb-3">
          <p className="mb-2 text-[11px] text-ink-500">
            El centro decide la CLASE del gasto (51 administración, 52 ventas, 72 mano de obra directa, 73 indirecta) y el concepto pone la subcuenta:
            con la clase, la memoria de cada concepto se lleva al centro sin volver a homologar. Sin clase, un concepto con cuentas de varias clases cruza en un renglón agrupado contra la suma de ellas.
          </p>
          <div className="overflow-x-auto">
          <table className="w-full text-[11.5px]">
            <thead className="text-left text-ink-500">
              <tr><th className="py-1 pr-3 font-semibold">Centro / clase del archivo</th><th className="py-1 pr-3 text-right font-semibold">Filas</th><th className="py-1 pr-3 text-right font-semibold">Total</th><th className="py-1 font-semibold">Clase contable</th></tr>
            </thead>
            <tbody>
              {agrupadores.map((a) => (
                <tr key={a.agrupador} className="border-t border-ink-100">
                  <td className="py-1 pr-3 font-medium text-ink-800">{a.agrupador}</td>
                  <td className="whitespace-nowrap py-1 pr-3 text-right tabular-nums text-ink-500">{a.filas}</td>
                  <td className="whitespace-nowrap py-1 pr-3 text-right tabular-nums text-ink-700">{fmtContable(a.total)}</td>
                  <td className="py-1">
                    {puedeEditar ? (
                      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                        <select
                          value={a.clase ?? ""}
                          disabled={guardando === a.agrupador}
                          onChange={(e) => cambiar(a.agrupador, e.target.value)}
                          className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11.5px] text-ink-700"
                          aria-label={`Clase contable de ${a.agrupador}`}
                        >
                          <option value="">— sin clase —</option>
                          {CLASES_NOMINA.map((c) => <option key={c} value={c}>{c} · {c === "51" ? "Administración" : c === "52" ? "Ventas" : c === "72" ? "Mano de obra directa" : "Mano de obra indirecta"}</option>)}
                        </select>
                        {a.clase == null && a.sugerida && (
                          <button type="button" onClick={() => cambiar(a.agrupador, a.sugerida!)} className="text-[11px] font-semibold text-blue-700 hover:underline">Sugerida: {a.sugerida}</button>
                        )}
                      </span>
                    ) : (
                      <span className="text-ink-700">{a.clase ?? <span className="text-warn-700">sin clase</span>}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ConsolidadoTab({
  comprobarSalidaRef,
  onGuardado,
  onVolverAlCatalogo,
  moduloCodigo,
  clienteId,
  clasificadorEtiqueta,
  clasificadorEtiquetaPlural,
  consolidado,
  cuentas,
  cuentasPeriodo,
  periodo,
  nivelCruce,
  homologacionCliente,
  resolucionCliente,
  agrupadores,
  agruparPorNomina = null,
  enFirme = false,
  moduloLabel,
  puedeEditar,
  encabezadoId,
  comentarios,
}: {
  comprobarSalidaRef: RefObject<((continuar: () => void) => void) | null>;
  /** Se grabó algo: la página se recarga al salir del Consolidado para que los cruces lo usen. */
  onGuardado?: () => void;
  /** Nómina: se volvió al catálogo de conceptos; la página se recarga y la pestaña se remonta. */
  onVolverAlCatalogo?: () => void;
  moduloCodigo: string;
  clienteId: number;
  clasificadorEtiqueta: string;
  /** Plural declarado por el descriptor; sin él se deduce de la etiqueta. */
  clasificadorEtiquetaPlural?: string | null;
  consolidado: ConsolidadoVm[];
  /** Cuentas de la cédula: lo que el selector ofrece. */
  cuentas: CuentaOpt[];
  /** Cuentas del plan Russell fuera de la cédula ya asignadas solo para este período. */
  cuentasPeriodo: CuentaOpt[];
  /** Período del cargue: el único en que valen las cuentas de fuera de la cédula. */
  periodo: string;
  nivelCruce: NivelCruce;
  homologacionCliente: HomologacionCliente;
  resolucionCliente: ResolucionCliente;
  agrupadores: AgrupadorVm[];
  /** Nómina: por qué se agrupan los renglones y a qué se puede cambiar («Agrupar por»). */
  agruparPorNomina?: AgruparPorNominaVm | null;
  /** La conciliación del período está en firme: la agrupación no se cambia. */
  enFirme?: boolean;
  moduloLabel: string;
  puedeEditar: boolean;
  encabezadoId: number;
  comentarios: Record<string, number>;
}) {
  const router = useRouter();
  // Lo que el usuario EDITA se autoguarda en todos los módulos (pausa corta + LOTE). Las
  // PROPUESTAS del sistema al abrir nunca se graban solas: se confirman con «Guardar» y, si
  // quedan, se recuerdan al salir. El filtro «Mostrar» separa los renglones por tipo.
  const esInventarios = moduloCodigo === "INV";
  const [buscando, setBuscando] = useState<string | null>(null); // clasificador cuyo selector de cuenta está abierto
  // Cuentas del plan Russell fuera de la cédula que valen solo para este período: las ya
  // guardadas (servidor) y las que el usuario agrega aquí antes de guardarlas.
  const [extrasNuevas, setExtrasNuevas] = useState<CuentaOpt[]>([]);
  const cuentasExtra = useMemo(() => {
    const porCodigo = new Map(cuentasPeriodo.map((c) => [c.codigo, c]));
    for (const c of extrasNuevas) if (!porCodigo.has(c.codigo)) porCodigo.set(c.codigo, c);
    return [...porCodigo.values()];
  }, [cuentasPeriodo, extrasNuevas]);
  const codigosExtra = useMemo(() => new Set(cuentasExtra.map((c) => c.codigo)), [cuentasExtra]);
  const codigosConocidos = useMemo(() => new Set([...cuentas, ...cuentasPeriodo].map((c) => c.codigo)), [cuentas, cuentasPeriodo]);
  const [consultando, setConsultando] = useState<string | null>(null); // clasificador cuya cuenta se busca en el plan
  // Entorno para resolver lo que el usuario escribe: las cuentas válidas del módulo (cédula +
  // las del período) y la homologación del cliente (sin filtrar, para avisar cuando cae fuera).
  const entornoResolucion = useMemo(() => ({
    nivel: nivelCruce,
    subgruposModulo: new Set([...cuentas, ...cuentasExtra].map((c) => c.codigo)),
    homologacionCliente: new Map(Object.entries(resolucionCliente)),
  }), [cuentas, cuentasExtra, nivelCruce, resolucionCliente]);
  // Cédula MIXTA: un módulo a 4 que además concilia cuentas de 6 (Ingresos 422005).
  const cedulaMixta = nivelCruce === 4 && cuentas.some((c) => c.codigo.length === 6);
  const etiquetaNivel = cedulaMixta ? "4 o 6" : String(nivelCruce);
  // Cuentas del CLIENTE que el desplegable ofrece: solo las que resuelven DENTRO del
  // módulo (las de fuera se rechazan al aceptarlas, no tiene sentido sugerirlas). A 6
  // dígitos la clave es la cuenta completa: una homologación solo al subgrupo no se ofrece.
  const opcionesCliente = useMemo(
    () => Object.entries(resolucionCliente)
      .map(([codigo, d]) => ({
        codigo,
        nombre: d.nombre,
        clave: d.cuenta6 && entornoResolucion.subgruposModulo.has(d.cuenta6) ? d.cuenta6 : nivelCruce === 6 ? d.cuenta6 ?? null : d.cuenta4,
      }))
      .filter((d): d is { codigo: string; nombre: string; clave: string } => d.clave != null && entornoResolucion.subgruposModulo.has(d.clave))
      .map((d) => ({ codigo: d.codigo, etiqueta: `${d.codigo}${d.nombre ? ` · ${d.nombre}` : ""} → R-${d.clave}` }))
      .sort((a, b) => a.codigo.localeCompare(b.codigo)),
    [resolucionCliente, entornoResolucion, nivelCruce],
  );
  // Cuentas (1..N) por clasificador — conjunto EDITABLE y el último persistido (para «sucias»).
  const [valores, setValores] = useState<Record<string, string[]>>(() => cuentasInicialesConsolidado(consolidado, nivelCruce, new Set(cuentas.map((c) => c.codigo))));
  const [guardados, setGuardados] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(consolidado.map((c) => [c.clasificador, c.cuentas4.map((x) => x.codigo)])),
  );
  const [nuevos, setNuevos] = useState<Record<string, string>>({}); // input «agregar cuenta» por fila
  const [guardandoClave, setGuardandoClave] = useState<string | null>(null);
  const [guardandoTodo, setGuardandoTodo] = useState(false);
  // Selección de filas para la asignación MASIVA (una o varias cuentas a N clasificadores).
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [masivoAbierto, setMasivoAbierto] = useState(false);
  // Quitar cuentas en bloque a los seleccionados (todas o las que se elijan).
  const [quitarAbierto, setQuitarAbierto] = useState(false);
  const [, startGuardar] = useTransition();
  // Renglones que el usuario tocó: lo que difiere de lo grabado y NO se tocó es una propuesta.
  const [tocados, setTocados] = useState<Set<string>>(() => new Set());
  // Salida pendiente de confirmar en el modal (cambio de pestaña o enlace del menú).
  const [salidaPendiente, setSalidaPendiente] = useState<(() => void) | null>(null);
  const [guardandoSalida, setGuardandoSalida] = useState(false);
  const { pantallaCompleta, alternar: alternarPantallaCompleta } = usePantallaCompletaTabla();
  const tablaRef = useRef<HTMLDivElement>(null);
  const nombrePorCuenta = useMemo(() => new Map([...cuentas, ...cuentasExtra].map((c) => [c.codigo, c.nombre])), [cuentas, cuentasExtra]);
  // Lo último que se ve de las asignaciones, para lo que se agrega tras consultar el servidor.
  const valoresRef = useRef(valores);
  useEffect(() => { valoresRef.current = valores; }, [valores]);

  // Filtro de VISTA «Mostrar» (todos los módulos): el TIPO de cada renglón según lo que hace en el
  // cruce —cuentas del módulo, propuesta sin guardar, sin cuenta y, en Nómina, control de
  // deducciones o fuera del módulo— (`categoria-consolidado.ts`). Lo guardado sale de `guardados`,
  // no de la propuesta que trae `valores`: una cuenta propuesta y sin guardar todavía no cruza.
  const [categoria, setCategoria] = useState<CategoriaConsolidado | null>(null);
  // Filtros por columna de la tabla (clasificador y su nombre, filas, total, cuentas asignadas).
  const [filtros, setFiltros] = useState<FiltrosConsolidado>({});
  const hayFiltros = hayFiltrosConsolidado(filtros);
  // Orden por columna (clic en el encabezado): la tabla la tenemos entera, se ordena aquí.
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const ordenarPor = (columna: string) => setOrden((actual) => alternarOrden(actual, columna));
  // Nómina: renglones que ya cruzan por la cuenta contable del archivo. No son propuestas: se ven
  // resueltos y no piden «Guardar» (guardarlos en la memoria es opcional).
  const resueltosPorArchivo = useMemo(
    () => Object.fromEntries(
      consolidado
        .filter((c) => c.sugerencia?.via === "archivo" && c.sugerencia.destino === "gasto" && c.sugerencia.cuentas.length === 1)
        .map((c) => [c.clasificador, c.sugerencia!.cuentas]),
    ) as Record<string, string[]>,
    [consolidado],
  );
  const categoriaPorClave = useMemo(
    () => new Map(consolidado.map((c) => [c.clasificador, categoriaRenglon({
      guardadas: guardados[c.clasificador] ?? [],
      visibles: valores[c.clasificador] ?? [],
      resueltaPorArchivo: c.clasificador in resueltosPorArchivo,
      destino: c.sugerencia?.destino ?? null,
    })])),
    [consolidado, guardados, valores, resueltosPorArchivo],
  );
  const conteoCategorias = useMemo(() => contarCategorias(categoriaPorClave.values()), [categoriaPorClave]);
  const consolidadoVisible = useMemo(() => {
    const base = categoria ? consolidado.filter((c) => categoriaPorClave.get(c.clasificador) === categoria) : consolidado;
    // Las cuentas que se buscan (y por las que se ordena) son las que la fila MUESTRA: las
    // asignadas o, mientras no se guarden, las propuestas.
    const conCuentas = base.map((c) => ({
      ...c,
      cuentas: (valores[c.clasificador] ?? c.cuentas4.map((x) => x.codigo)).map((codigo) => ({ codigo, nombre: nombrePorCuenta.get(codigo) ?? null })),
    }));
    const filtradas = hayFiltrosConsolidado(filtros) ? filtrarConsolidado(conCuentas, filtros) : conCuentas;
    return ordenarFilas(filtradas, orden, valorColumnaConsolidado, (c) => c === "filas" || c === "total");
  }, [consolidado, categoria, categoriaPorClave, filtros, valores, nombrePorCuenta, orden]);

  const marcarGuardadas = (filas: { clasificador: string; cuentas4: string[] }[]) => {
    const aplicar = (prev: Record<string, string[]>) => {
      const next = { ...prev };
      for (const f of filas) next[f.clasificador] = [...f.cuentas4].sort();
      return next;
    };
    // Solo lo GRABADO: `valores` pudo cambiar mientras el lote viajaba y no se pisa.
    setGuardados(aplicar);
    onGuardado?.();
  };

  // Autoguardado (todos los módulos): cada edición explícita se «programa»; el controlador
  // decide cuándo y qué enviar (pausa corta + LOTE + una sola solicitud en vuelo). NUNCA se
  // programa nada al montar (las propuestas de `cuentasInicialesConsolidado` quedan «sin
  // guardar» hasta que el usuario las confirme o las toque). La salida la vigila el modal de
  // abajo, no el hook.
  const autosave = useAutoguardadoConsolidacion(
    async (filas) => {
      const r = await guardarConsolidacionModuloLote({ clienteId, moduloCodigo, filas, encabezadoId });
      if (r.ok) {
        marcarGuardadas(filas);
        // Una cuenta del período recién guardada entra al cruce y trae su homologación al recargar.
        if (filas.some((f) => f.cuentas4.some((c) => !codigosConocidos.has(c)))) router.refresh();
      } else notifyError(r.message ?? "No se pudieron guardar los cambios del Consolidado.");
      return { ok: r.ok === true, message: r.message };
    },
    puedeEditar,
    { interceptarSalida: false },
  );
  const anotarAutoguardado = (clasificador: string, cuentas4: string[]) => {
    setTocados((p) => (p.has(clasificador) ? p : new Set(p).add(clasificador)));
    autosave.programar(clasificador, cuentas4);
  };

  // Nómina: el archivo trae la cuenta contable del cliente (banner arriba de la tabla).
  const resumenArchivo = useMemo(() => resumenCuentaArchivo(consolidado), [consolidado]);
  // Lo que se ve y no está grabado: propuestas (sin tocar) y ediciones en camino o con error.
  const pendientes = useMemo(
    () => renglonesSinGuardar({ clasificadores: consolidado.map((c) => c.clasificador), valores, guardados, tocados, resueltos: resueltosPorArchivo }),
    [consolidado, valores, guardados, tocados, resueltosPorArchivo],
  );
  const propuestas = useMemo(() => pendientes.filter((p) => p.origen === "propuesta"), [pendientes]);
  // El modal hace falta cuando algo NO se va a grabar solo: una propuesta o un autoguardado que
  // falló. Una edición en camino se envía igual al salir (el desmontaje vacía la cola).
  const requiereAviso = puedeEditar && (propuestas.length > 0 || autosave.snapshot.estado === "error");
  useEffect(() => {
    comprobarSalidaRef.current = (continuar) => {
      if (!requiereAviso) { continuar(); return; }
      setSalidaPendiente(() => continuar);
    };
    return () => { comprobarSalidaRef.current = null; };
  }, [comprobarSalidaRef, requiereAviso]);
  // El menú lateral, las migas y «Volver a …» pasan por el mismo modal.
  const alSalirPorEnlace = useCallback((href: string) => setSalidaPendiente(() => () => router.push(href)), [router]);
  useInterceptarEnlaces(requiereAviso, alSalirPorEnlace);
  // Cerrar o recargar el navegador con algo sin grabar: el diálogo nativo.
  useAvisoCierreNavegador(puedeEditar && pendientes.length > 0);
  const ocupado = guardandoClave != null || guardandoTodo;

  // Un concepto que el archivo parte por cuenta (Nómina) se junta en un solo renglón: la vista
  // agrupa, el cruce sigue con el valor exacto de cada cuenta.
  const [conceptosAbiertos, setConceptosAbiertos] = useState<Set<string>>(() => new Set());
  const gruposConsolidado = useMemo(() => agruparConsolidadoPorConcepto(consolidadoVisible), [consolidadoVisible]);
  // Las filas que se ven (con «Mostrar» y los filtros) y las del cargue entero.
  const clasificadores = useMemo(() => consolidadoVisible.map((c) => c.clasificador), [consolidadoVisible]);
  const todosClasificadores = useMemo(() => consolidado.map((c) => c.clasificador), [consolidado]);
  // Lo marcado vale aunque el filtro lo esconda (se filtra para buscar una más y sumarla); la
  // intersección es con el cargue entero: tras un refresh pudo desaparecer un renglón.
  const seleccionados = useMemo(() => seleccionVigente(seleccion, todosClasificadores), [seleccion, todosClasificadores]);
  const nSel = seleccionados.length;
  const seleccionVisible = useMemo(() => estadoSeleccionVisible(seleccion, clasificadores, nSel), [seleccion, clasificadores, nSel]);
  // El descriptor puede declarar el plural: deducirlo de «Cuenta contable o grupo de activo»
  // daría «cuentas contable o grupo de activo».
  const etiquetaPlural = useMemo(
    () => clasificadorEtiquetaPlural?.trim() || pluralClasificador(clasificadorEtiqueta),
    [clasificadorEtiqueta, clasificadorEtiquetaPlural],
  );

  const alternarSeleccion = (clasificador: string) =>
    setSeleccion((p) => {
      const s = new Set(p);
      if (s.has(clasificador)) s.delete(clasificador);
      else s.add(clasificador);
      return s;
    });
  // Marcar en grupo SUMA las visibles a lo ya marcado; solo «Limpiar» suelta lo que no se ve.
  const marcarVisibles = () => setSeleccion((p) => conClaves(p, clasificadores, true));
  const limpiarSeleccion = () => setSeleccion(new Set());
  // «Sin cuenta»: suma los visibles que no tienen ninguna (no los de control ni los de fuera del
  // módulo, que no se asignan a mano).
  const seleccionarSinCuenta = () => setSeleccion((p) => conClaves(p, clasificadores.filter((k) => categoriaPorClave.get(k) === "sin_cuenta"), true));

  // Las cuentas que tienen hoy los seleccionados (lo que se puede quitar en bloque).
  const cuentasSeleccion = useMemo(() => cuentasDeSeleccion(valores, seleccionados), [valores, seleccionados]);
  // Quitar en bloque es la misma edición explícita que la «×» de cada cuenta: el autoguardado la
  // persiste sola, y solo de los renglones que cambiaron.
  const quitarMasivo = (cuentas4: string[] | null) => {
    const { valores: siguiente, cambiados } = quitarCuentasMasivo(valores, seleccionados, cuentas4);
    setQuitarAbierto(false);
    if (cambiados.length === 0) {
      notifyInfo("Los seleccionados no tenían esas cuentas.");
      return;
    }
    setValores(siguiente);
    for (const clasificador of cambiados) anotarAutoguardado(clasificador, siguiente[clasificador] ?? []);
    notifyInfo(
      `Cuentas quitadas de ${cambiados.length} ${cambiados.length === 1 ? clasificadorEtiqueta.toLocaleLowerCase("es") : etiquetaPlural}. Se guardan solas en un momento.`,
    );
  };

  // Nómina: la asignación en bloque no toca los renglones que ya resuelve la cuenta del archivo.
  const separacionMasiva = useMemo(() => separarResueltosPorArchivo(seleccionados, resueltosPorArchivo), [seleccionados, resueltosPorArchivo]);
  const avisoOmitidosPorArchivo = (n: number) =>
    `${n} ${n === 1 ? "renglón no se tocó" : "renglones no se tocaron"}: su cuenta la resuelve la cuenta contable que trae el archivo. Si hace falta, edítalos uno por uno.`;
  const abrirMasivo = () => {
    if (separacionMasiva.asignables.length === 0) {
      notifyInfo("Ninguno de los seleccionados se asigna en bloque: su cuenta la resuelve la cuenta contable que trae el archivo. Si hace falta, edítalos uno por uno.");
      return;
    }
    setMasivoAbierto(true);
  };

  // La asignación masiva es una edición explícita: el autoguardado la persiste sola.
  const aplicarMasivo = (cuentas4: string[], modo: ModoAsignacionMasiva) => {
    const { asignables, porArchivo } = separacionMasiva;
    const siguiente = aplicarAsignacionMasiva(valores, asignables, cuentas4, modo);
    setValores(siguiente);
    for (const clasificador of asignables) anotarAutoguardado(clasificador, siguiente[clasificador] ?? []);
    setMasivoAbierto(false);
    notifyInfo(
      `${cuentas4.length} cuenta${cuentas4.length === 1 ? "" : "s"} ${modo === "reemplazar" ? "reemplazan las de" : "aplicadas a"} ${asignables.length} ${etiquetaPlural}. Se guardan solas en un momento.` +
        (porArchivo.length > 0 ? ` ${avisoOmitidosPorArchivo(porArchivo.length)}` : ""),
    );
  };

  // Nómina, capas de la memoria: «Usar el catálogo» borra lo asignado a mano del concepto para que
  // vuelva a regir su catálogo cargado. No en un renglón con cambios sin guardar (el autoguardado lo
  // volvería a escribir) ni con la conciliación en firme.
  const renglonPorClave = useMemo(() => new Map(consolidado.map((c) => [c.clasificador, c])), [consolidado]);
  const [volviendoAlCatalogo, iniciarVolverAlCatalogo] = useTransition();
  const puedeVolverAlCatalogo = (clave: string): boolean => {
    const c = renglonPorClave.get(clave);
    return (
      puedeEditar && !enFirme && c?.capaMemoria === "manual" && c.catalogoDebajo === true &&
      claveSet(valores[clave] ?? []) === claveSet(guardados[clave] ?? [])
    );
  };
  const usarCatalogo = (claves: string[]) => {
    const validas = claves.filter(puedeVolverAlCatalogo);
    if (validas.length === 0) {
      notifyInfo("Ninguno de esos renglones tiene un catálogo cargado debajo, o tienen cambios sin guardar.");
      return;
    }
    iniciarVolverAlCatalogo(async () => {
      const r = await usarCatalogoConsolidado({ clienteId, moduloCodigo, clasificadores: validas, encabezadoId });
      if (!r.ok) {
        notifyError(r.message ?? "No se pudo volver al catálogo.");
        return;
      }
      notifySuccess(r.message ?? "Listo: rige el catálogo.");
      onVolverAlCatalogo?.();
    });
  };
  const seleccionVolvible = seleccionados.filter(puedeVolverAlCatalogo);

  // El campo acepta la cuenta Russell (1435) o la del cliente (143505), que se resuelve
  // por su homologación — NUNCA truncando, que es lo que hacía antes y daba otra cuenta
  // en el 25,9% de las homologadas de inventario.
  //
  // Un código Russell que no es de la cédula ya no se rechaza aquí: se busca en el plan estándar
  // y, si existe, se asigna solo para el período de este cargue (la cédula no cambia).
  const sumarCuenta = (clasificador: string, cuenta: string) => {
    const nuevasCuentas = [...new Set([...(valoresRef.current[clasificador] ?? []), cuenta])].sort();
    setValores((p) => ({ ...p, [clasificador]: nuevasCuentas }));
    anotarAutoguardado(clasificador, nuevasCuentas);
  };
  const registrarCuentaDelPlan = (cuenta: CuentaPlan) => {
    if (cuenta.deCedula) return;
    setExtrasNuevas((p) => (p.some((c) => c.codigo === cuenta.codigo) ? p : [...p, { codigo: cuenta.codigo, nombre: cuenta.nombre }]));
  };
  const avisoSoloPeriodo = (cuenta: CuentaOpt) =>
    notifyInfo(
      `${etiquetaRussell(cuenta.codigo, cuenta.nombre)} no es de la cédula de ${moduloLabel}: vale solo para ${periodo}.`,
    );
  const agregarCuenta = (clasificador: string) => {
    const r = resolverCuenta4(nuevos[clasificador] ?? "", entornoResolucion);
    if (r.ok) {
      sumarCuenta(clasificador, r.cuenta4);
      setNuevos((p) => ({ ...p, [clasificador]: "" }));
      if (r.via === "cliente") notifyInfo(`${r.cuentaCliente}${r.nombreCliente ? ` ${r.nombreCliente}` : ""} → R-${r.cuenta4}`);
      return;
    }
    const codigo = codigoDelPlanPorConsultar(r, nivelCruce);
    if (!codigo) {
      const pista = r.motivo !== "vacia" && r.entrada.length === nivelCruce
        ? ` Si es la cuenta Russell ${r.entrada}, elígela en «Buscar…» › «Otras cuentas del plan Russell».`
        : "";
      notifyError(mensajeResolucion(r, moduloLabel, nivelCruce) + pista);
      return;
    }
    setConsultando(clasificador);
    void consultarCuentasRussell({ encabezadoId, texto: codigo }).then((res) => {
      setConsultando(null);
      if (!res.ok) { notifyError(res.message); return; }
      const hallada = res.cuentas.find((c) => c.codigo === codigo);
      if (!hallada) {
        notifyError(`La cuenta ${codigo} no está en el plan estándar Russell o no se puede asignar en ${moduloLabel}.`);
        return;
      }
      registrarCuentaDelPlan(hallada);
      sumarCuenta(clasificador, hallada.codigo);
      setNuevos((p) => ({ ...p, [clasificador]: "" }));
      if (!hallada.deCedula) avisoSoloPeriodo(hallada);
    }, () => {
      setConsultando(null);
      notifyError("No se pudo consultar el plan estándar Russell. Intenta de nuevo.");
    });
  };
  const quitarCuenta = (clasificador: string, cod: string) => {
    const nuevasCuentas = (valores[clasificador] ?? []).filter((x) => x !== cod);
    setValores((p) => ({ ...p, [clasificador]: nuevasCuentas }));
    anotarAutoguardado(clasificador, nuevasCuentas);
  };

  const guardar = (clasificador: string) => {
    const cuentas4 = valores[clasificador] ?? [];
    setGuardandoClave(clasificador);
    startGuardar(async () => {
      const r = await guardarConsolidacionModulo({ clienteId, moduloCodigo, clasificador, cuentas4, encabezadoId });
      setGuardandoClave(null);
      if (r.ok) {
        marcarGuardadas([{ clasificador, cuentas4 }]);
        notifySuccess(r.message ?? "Consolidación guardada.");
      } else notifyError(r.message ?? "No se pudo guardar.");
    });
  };

  // Confirma de una vez las cuentas que el sistema propuso al abrir.
  const guardarPropuestas = () => {
    if (propuestas.length === 0) return;
    const filas = propuestas.map((p) => ({ clasificador: p.clasificador, cuentas4: p.cuentas }));
    setGuardandoTodo(true);
    startGuardar(async () => {
      const r = await guardarConsolidacionModuloLote({ clienteId, moduloCodigo, filas, encabezadoId });
      setGuardandoTodo(false);
      if (r.ok) {
        marcarGuardadas(filas);
        notifySuccess(r.message ?? "Propuestas guardadas.");
      } else notifyError(r.message ?? "No se pudieron guardar las propuestas.");
    });
  };

  // Modal de salida: graba TODO lo pendiente en un lote y sigue a donde iba; si falla, se queda.
  const guardarYContinuar = () => {
    const continuar = salidaPendiente;
    if (!continuar || guardandoSalida) return;
    const filas = pendientes.map((p) => ({ clasificador: p.clasificador, cuentas4: p.cuentas }));
    setGuardandoSalida(true);
    void guardarConsolidacionModuloLote({ clienteId, moduloCodigo, filas, encabezadoId }).then(
      (r) => {
        setGuardandoSalida(false);
        if (!r.ok) { notifyError(r.message ?? "No se pudieron guardar las cuentas."); return; }
        marcarGuardadas(filas);
        notifySuccess(r.message ?? "Cuentas guardadas.");
        setSalidaPendiente(null);
        continuar();
      },
      () => {
        setGuardandoSalida(false);
        notifyError("No se pudieron guardar las cuentas. Intenta de nuevo.");
      },
    );
  };
  const salirSinGuardar = () => {
    const continuar = salidaPendiente;
    setSalidaPendiente(null);
    continuar?.();
  };

  // Nómina, «Agrupar por»: cambiarla reagrupa los renglones. Lo que quede sin grabar pasa primero
  // por el mismo modal de salida y después se confirma el cambio.
  const [agruparDestino, setAgruparDestino] = useState<AgruparPorNomina | null>(null);
  const [cambiandoAgrupar, startCambioAgrupar] = useTransition();
  const pedirCambioAgrupar = (destino: AgruparPorNomina) => {
    if (!agruparPorNomina || destino === agruparPorNomina.actual) return;
    const abrir = () => setAgruparDestino(destino);
    if (requiereAviso) setSalidaPendiente(() => abrir);
    else abrir();
  };
  const confirmarCambioAgrupar = () => {
    const destino = agruparDestino;
    if (!destino) return;
    startCambioAgrupar(async () => {
      const r = await cambiarAgruparPorConsolidado({ encabezadoId, agruparPor: destino });
      if (!r.ok) { notifyError(r.message ?? "No se pudo cambiar la agrupación."); return; }
      setAgruparDestino(null);
      notifySuccess(r.message ?? "Agrupación cambiada.");
      router.refresh();
    });
  };
  const motivoAgruparBloqueado = !puedeEditar
    ? "Solo quien puede editar el Consolidado cambia la agrupación."
    : enFirme
      ? "La conciliación del período está en firme: desbloquéala para cambiar la agrupación."
      : null;

  // Región propia (no `<Card>`): en pantalla completa pasa a ser el contenedor fijo en columna,
  // con las barras arriba y la tabla como lo único que scrollea.
  return (
    <div role="region" aria-label="Consolidado del cargue" {...propsRegionPantallaCompleta(pantallaCompleta, CLASE_TARJETA)}>
      {agruparPorNomina && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ink-100 bg-ink-50/40 px-3 py-2 text-[11.5px]">
          <span className="font-medium text-ink-600">Agrupar por:</span>
          <div role="radiogroup" aria-label="Agrupar los conceptos por" className="flex flex-wrap gap-1.5">
            {agruparPorNomina.opciones.map((o) => {
              const activa = o.id === agruparPorNomina.actual;
              const deshabilitada = !activa && (!o.disponible || motivoAgruparBloqueado != null || cambiandoAgrupar);
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  disabled={deshabilitada}
                  onClick={() => pedirCambioAgrupar(o.id)}
                  title={activa ? "Agrupación de este cargue" : !o.disponible ? o.motivo ?? undefined : motivoAgruparBloqueado ?? undefined}
                  className={`rounded-full border px-2.5 py-1 font-semibold ${activa ? "border-navy-700 bg-navy-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"} disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {o.etiqueta}
                </button>
              );
            })}
          </div>
          <span className="text-ink-400">Rige las cuentas asignadas, la memoria del cliente y el cruce de este cargue.</span>
        </div>
      )}
      {resumenArchivo && (
        <div className="shrink-0 border-b border-ink-100 bg-ok-100 px-3 py-2 text-[11.5px] leading-snug text-ink-700">
          <b className="text-ok-700">Este archivo trae la cuenta contable del cliente.</b>{" "}
          {resumenArchivo.porArchivo} {resumenArchivo.porArchivo === 1 ? "renglón cruza" : "renglones cruzan"} por ella y no {resumenArchivo.porArchivo === 1 ? "necesita" : "necesitan"} el catálogo de conceptos
          {resumenArchivo.control > 0 ? `; ${resumenArchivo.control} van al control de deducciones o quedan fuera del módulo por su cuenta` : ""}
          {resumenArchivo.reemplazadas > 0 ? `; ${resumenArchivo.reemplazadas} con una cuenta asignada solo para ${periodo}` : ""}
          {resumenArchivo.sinResolver > 0 ? `; ${resumenArchivo.sinResolver} con una cuenta que no se pudo homologar (revísalos abajo)` : ""}
          {resumenArchivo.sinCuenta > 0 ? `; ${resumenArchivo.sinCuenta} sin cuenta válida en el archivo siguen por la memoria del cliente` : ""}.
          {resumenArchivo.porEstructura > 0 && (
            <span className="text-warn-700"> {resumenArchivo.porEstructura} {resumenArchivo.porEstructura === 1 ? "cuenta no está homologada" : "cuentas no están homologadas"} en el balance (ver Novedades).</span>
          )}
        </div>
      )}
      {agrupadores.length > 0 && (
        // En la vista completa el panel de clases (Nómina) no puede comerse la tabla: se acota.
        <div className={pantallaCompleta ? "max-h-[35vh] shrink-0 overflow-y-auto" : undefined}>
          <PanelClasesAgrupador agrupadores={agrupadores} clienteId={clienteId} moduloCodigo={moduloCodigo} encabezadoId={encabezadoId} puedeEditar={puedeEditar} />
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ink-100 bg-ink-50/40 px-3 py-2 text-[11.5px]">
        <span className="font-medium text-ink-600">Mostrar:</span>
        <button
          type="button"
          aria-pressed={categoria === null}
          onClick={() => { setCategoria(null); tablaRef.current?.scrollTo({ top: 0 }); }}
          className={`rounded-full border px-2.5 py-1 font-semibold ${categoria === null ? "border-navy-700 bg-navy-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"}`}
        >
          Todos ({consolidado.length.toLocaleString("es-CO")})
        </button>
        {CATEGORIAS_CONSOLIDADO.filter((c) => conteoCategorias[c] > 0 || categoria === c).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={categoria === c}
            title={AYUDA_CATEGORIA[c]}
            onClick={() => { setCategoria((actual) => (actual === c ? null : c)); tablaRef.current?.scrollTo({ top: 0 }); }}
            className={`rounded-full border px-2.5 py-1 font-semibold ${
              categoria === c
                ? c === "sin_cuenta" || c === "propuesta" ? "border-warn-500 bg-warn-100 text-warn-700" : "border-navy-700 bg-navy-700 text-white"
                : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"
            }`}
          >
            {ETIQUETA_CATEGORIA[c]} ({conteoCategorias[c].toLocaleString("es-CO")})
          </button>
        ))}
      </div>
      {/* La barra va siempre (lleva «Pantalla completa»); selección y guardado, solo a quien edita. */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink-100 bg-ink-50/60 px-3 py-2">
        {puedeEditar ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-500">
            <span className={nSel > 0 ? "font-semibold text-navy-700" : ""}>Selección: {nSel} de {consolidado.length}</span>
            <SeleccionOculta ocultas={seleccionVisible.ocultas} />
            <span className="text-ink-300">·</span>
            <button
              type="button"
              onClick={marcarVisibles}
              title={clasificadores.length < consolidado.length ? "Suma a la selección las filas que se ven con los filtros" : undefined}
              className="font-medium text-blue-700 hover:underline"
            >
              Todas
            </button>
            <button type="button" onClick={seleccionarSinCuenta} className="font-medium text-blue-700 hover:underline">Sin cuenta</button>
            {nSel > 0 && (
              <button type="button" onClick={limpiarSeleccion} title="Desmarca todo, también lo que el filtro esconde" className="font-medium text-ink-500 hover:underline">Limpiar</button>
            )}
            {hayFiltros && (
              <>
                <span className="text-ink-300">·</span>
                <span>{consolidadoVisible.length.toLocaleString("es-CO")} de {consolidado.length.toLocaleString("es-CO")} con los filtros</span>
                <button type="button" onClick={() => setFiltros({})} className="font-medium text-blue-700 hover:underline">Limpiar filtros</button>
              </>
            )}
          </div>
        ) : (
          <span className="text-[11.5px] text-ink-500">
            <span className="font-semibold text-ink-700">{clasificadores.length.toLocaleString("es-CO")}</span>
            {hayFiltros ? ` de ${consolidado.length.toLocaleString("es-CO")}` : ""} {clasificadores.length === 1 ? clasificadorEtiqueta.toLocaleLowerCase("es") : etiquetaPlural}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {puedeEditar && (
            <>
              <EstadoGuardado estado={autosave.snapshot.estado} mensaje={autosave.snapshot.mensaje ?? undefined} onReintentar={autosave.reintentar} />
              {propuestas.length > 0 && (
                <p className="text-[11.5px] text-warn-700" title="Cuentas que el sistema propuso al abrir (por el código del renglón o, en Nómina, por la memoria o el nombre del concepto). Se graban cuando las confirmas.">
                  {propuestas.length === 1 ? "1 propuesta sin guardar" : `${propuestas.length} propuestas sin guardar`}
                </p>
              )}
              <button
                type="button"
                disabled={nSel === 0 || ocupado}
                onClick={abrirMasivo}
                className="rounded-md border border-blue-300 bg-white px-3 py-1.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60"
                title={nSel === 0 ? `Marca ${etiquetaPlural} en la tabla para asignarles cuentas en bloque` : undefined}
              >
                Asignar cuentas{nSel > 0 ? ` (${nSel})` : ""}…
              </button>
              <button
                type="button"
                disabled={nSel === 0 || cuentasSeleccion.length === 0 || ocupado}
                onClick={() => setQuitarAbierto(true)}
                className="rounded-md border border-err-500 bg-white px-3 py-1.5 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:cursor-not-allowed disabled:opacity-60"
                title={
                  nSel === 0
                    ? `Marca ${etiquetaPlural} en la tabla para quitarles cuentas en bloque`
                    : cuentasSeleccion.length === 0 ? "Los seleccionados no tienen cuentas asignadas" : undefined
                }
              >
                Quitar cuentas{nSel > 0 ? ` (${nSel})` : ""}…
              </button>
              {/* Nómina: entre los marcados hay conceptos asignados a mano que tapan un catálogo cargado. */}
              {seleccionVolvible.length > 0 && (
                <button
                  type="button"
                  disabled={ocupado || volviendoAlCatalogo}
                  onClick={() => usarCatalogo(seleccionVolvible)}
                  className="rounded-md border border-ok-300 bg-white px-3 py-1.5 text-[12px] font-semibold text-ok-700 hover:bg-ok-100 disabled:cursor-not-allowed disabled:opacity-60"
                  title="Borra lo asignado a mano en esos conceptos para que vuelva a regir su catálogo de conceptos cargado"
                >
                  {volviendoAlCatalogo ? "Volviendo…" : `Usar el catálogo (${seleccionVolvible.length})`}
                </button>
              )}
              {propuestas.length > 0 && (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={guardarPropuestas}
                  className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {guardandoTodo ? "Guardando…" : `Guardar propuestas (${propuestas.length})`}
                </button>
              )}
            </>
          )}
          <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternarPantallaCompleta} />
        </div>
      </div>
      <div ref={tablaRef} className={claseScrollTabla(pantallaCompleta, "max-h-[70vh]")}>
        <table className="tabla-encabezado-fijo w-full text-[12.5px]">
          <thead className="bg-ink-50 text-left text-ink-500">
            <tr>
              {puedeEditar && (
                <th className="w-9 px-3 py-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    aria-label={`Seleccionar las filas que se ven (${clasificadores.length})`}
                    checked={seleccionVisible.todas}
                    ref={(el) => { if (el) el.indeterminate = seleccionVisible.algunas; }}
                    onChange={() => setSeleccion((p) => alternarVisibles(p, clasificadores))}
                  />
                </th>
              )}
              <th className="px-3 py-2 font-semibold">
                <EncabezadoOrdenable etiqueta={clasificadorEtiqueta} columna="clasificador" orden={orden} onOrdenar={ordenarPor} />
              </th>
              <th className="px-3 py-2 text-right font-semibold">
                <EncabezadoOrdenable etiqueta="Filas" columna="filas" orden={orden} onOrdenar={ordenarPor} numerica />
              </th>
              <th className="min-w-[140px] whitespace-nowrap px-3 py-2 text-right font-semibold">
                <EncabezadoOrdenable etiqueta="Total" columna="total" orden={orden} onOrdenar={ordenarPor} numerica />
              </th>
              <th className="px-3 py-2 font-semibold">
                <EncabezadoOrdenable etiqueta={`Cuentas (${etiquetaNivel} díg) — una o varias`} columna="cuentas" orden={orden} onOrdenar={ordenarPor} />
              </th>
              <th className="px-3 py-2 text-center font-semibold"><Icon name="msg" size={13} className="mx-auto" /><span className="sr-only">Conversación</span></th>
            </tr>
            <tr className="bg-ink-50">
              {puedeEditar && <th className="px-3 pb-2" />}
              <th className="px-1.5 pb-2 font-normal">
                <FiltroConsolidado etiqueta={clasificadorEtiqueta} valor={filtros.clasificador} onChange={(v) => setFiltros((p) => ({ ...p, clasificador: v }))} />
              </th>
              <th className="px-1.5 pb-2 font-normal">
                <FiltroConsolidado etiqueta="Filas" numerico valor={filtros.filas} onChange={(v) => setFiltros((p) => ({ ...p, filas: v }))} />
              </th>
              <th className="px-1.5 pb-2 font-normal">
                <FiltroConsolidado etiqueta="Total" numerico valor={filtros.total} onChange={(v) => setFiltros((p) => ({ ...p, total: v }))} />
              </th>
              <th className="px-1.5 pb-2 font-normal">
                <FiltroConsolidado etiqueta="Cuentas" valor={filtros.cuentas} onChange={(v) => setFiltros((p) => ({ ...p, cuentas: v }))} />
              </th>
              <th className="px-3 pb-2" />
            </tr>
          </thead>
          <tbody>
            {consolidadoVisible.length === 0 && (categoria !== null || hayFiltros) && (
              <tr>
                <td colSpan={puedeEditar ? 6 : 5} className="px-3 py-6 text-center text-ink-400">
                  {categoria !== null
                    ? `No hay renglones de «${ETIQUETA_CATEGORIA[categoria]}»${hayFiltros ? " que coincidan con los filtros" : ""}.`
                    : `Ningún ${clasificadorEtiqueta.toLocaleLowerCase("es")} coincide con los filtros.`}
                </td>
              </tr>
            )}
            {/* Un concepto que el archivo parte en varias cuentas se muestra en UN renglón con sus
                cuentas al lado; al desplegarlo salen sus renglones por cuenta, que son los que se
                editan y los que cruzan con su valor exacto. */}
            {gruposConsolidado.flatMap((g) => {
              const agrupa = g.filas.length > 1;
              const abierto = conceptosAbiertos.has(g.clave);
              const cabecera = agrupa
                ? [(
                    <FilaConceptoAgrupado
                      key={`grupo:${g.clave}`}
                      grupo={g}
                      abierto={abierto}
                      columnas={puedeEditar ? 6 : 5}
                      onAlternar={() => setConceptosAbiertos((p) => { const s = new Set(p); if (s.has(g.clave)) s.delete(g.clave); else s.add(g.clave); return s; })}
                      seleccionadas={g.filas.filter((f) => seleccion.has(f.clasificador)).length}
                      onSeleccionar={puedeEditar ? (activar: boolean) => setSeleccion((p) => {
                        const s = new Set(p);
                        for (const f of g.filas) { if (activar) s.add(f.clasificador); else s.delete(f.clasificador); }
                        return s;
                      }) : undefined}
                      cuentasDe={(clave: string) => valores[clave] ?? []}
                      nombreDeCuenta={(cod: string) => nombrePorCuenta.get(cod) ?? null}
                    />
                  )]
                : [];
              const visibles = agrupa && !abierto ? [] : g.filas;
              return [...cabecera, ...visibles.map((c) => {
              const asignadas = valores[c.clasificador] ?? [];
              const sucia = claveSet(asignadas) !== claveSet(guardados[c.clasificador] ?? []);
              // Nómina: la cuenta ya viene resuelta por el archivo; guardarla en la memoria es opcional.
              const porArchivo = resueltosPorArchivo[c.clasificador];
              const resueltaPorArchivo = sucia && !!porArchivo && !tocados.has(c.clasificador) && claveSet(asignadas) === claveSet(porArchivo);
              const guardandoEsta = guardandoClave === c.clasificador;
              const marcada = seleccion.has(c.clasificador);
              const conCuentaDelPeriodo = asignadas.some((cod) => codigosExtra.has(cod));
              return (
                <tr key={c.clasificador} className={`border-t border-ink-100 align-top ${sucia ? "bg-warn-100" : marcada ? "bg-blue-100" : ""}`}>
                  {puedeEditar && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label={`Seleccionar ${c.clasificador}`}
                        checked={marcada}
                        onChange={() => alternarSeleccion(c.clasificador)}
                      />
                    </td>
                  )}
                  <td className="px-3 py-2 font-medium text-ink-800">
                    {agruparPorNomina?.actual === "cuenta" && c.codigo === SIN_CLASIFICAR_CONSOLIDADO
                      ? <span className="italic text-ink-500" title="Filas sin una cuenta contable válida en el archivo">(sin cuenta en el archivo)</span>
                      : c.codigo ?? c.clasificador}
                    {/* Nómina: centro de costo / clase del archivo al que pertenece el renglón. */}
                    {c.agrupador && (
                      <span className="ml-1.5 rounded border border-ink-200 bg-ink-50 px-1 py-0.5 text-[10.5px] font-semibold text-ink-600" title="Centro de costo / clase del archivo">{c.agrupador}</span>
                    )}
                    {/* Nómina: cuenta contable del cliente que trae el archivo (un renglón por cuenta).
                        Agrupando por cuenta ya es el renglón: no se repite. */}
                    {c.cuentaArchivo && agruparPorNomina?.actual !== "cuenta" && (
                      <span className="ml-1.5 rounded border border-ok-300 bg-ok-100 px-1 py-0.5 tabular-nums text-[10.5px] font-semibold text-ok-700" title="Cuenta contable del cliente que trae el archivo para este concepto">{c.cuentaArchivo}</span>
                    )}
                    {/* Nómina sin agrupar por código: el código del concepto más repetido del renglón. */}
                    {agruparPorNomina && agruparPorNomina.actual !== "codigo" && c.codigoArchivo && (
                      <span className="ml-1.5 rounded border border-ink-200 bg-white px-1 py-0.5 tabular-nums text-[10.5px] text-ink-500" title={agruparPorNomina.actual === "cuenta" ? "Código del concepto más repetido en las filas de esta cuenta" : "Código del concepto en el archivo"}>cód. {c.codigoArchivo}</span>
                    )}
                    {/* Nombre del concepto cuando el clasificador es un código (Nómina). */}
                    {c.descripcion && (
                      <div className="text-[11px] font-normal text-ink-500">{c.descripcion}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-500">{c.filas}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-ink-800">{fmtContable(c.total)}</td>
                  <td className="px-3 py-2">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Un concepto de control (deducción a pasivo/activo) o de fuera del módulo llega
                            sin cuenta Russell por diseño: no es un pendiente, y no se pinta como tal. Si el
                            auditor le asigna una a mano, se muestra la cuenta y este rótulo desaparece. */}
                        {asignadas.length === 0 && (c.sugerencia?.destino === "control" || c.sugerencia?.destino === "fuera")
                          ? <span className="text-[11.5px] font-medium text-ink-500" title={c.sugerencia.destino === "control" ? "La cuenta del cliente es de pasivo o activo: el concepto va al control de deducciones y no cruza contra el gasto" : "La cuenta del cliente es de una clase que Nómina no concilia"}>{c.sugerencia.destino === "control" ? "de control · no cruza contra el gasto" : "fuera del módulo · no cruza mientras no le asignes cuenta"}</span>
                          : asignadas.length === 0 && <span className="text-[11.5px] font-medium text-warn-700">sin cuenta</span>}
                        {asignadas.map((cod) => {
                          const ctas = homologacionCliente[cod] ?? [];
                          const delPeriodo = codigosExtra.has(cod);
                          return (
                            <span
                              key={cod}
                              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px] ${delPeriodo ? "border-warn-500 bg-warn-100 text-warn-700" : "border-blue-200 bg-blue-50 text-blue-800"}`}
                              title={`${etiquetaRussell(cod, nombrePorCuenta.get(cod))}${delPeriodo ? ` · solo ${periodo}` : ""}`}
                            >
                              <span className="font-semibold">R - {cod}</span>
                              {nombrePorCuenta.get(cod) && <span className={`max-w-[120px] truncate ${delPeriodo ? "" : "text-blue-600"}`}>{nombrePorCuenta.get(cod)}</span>}
                              {delPeriodo && <span className="text-[10px] font-semibold uppercase tracking-wide">solo {periodo}</span>}
                              {ctas.length === 0 && codigosConocidos.has(cod) && <span className="font-bold text-warn-700" title="El cliente no tiene cuentas homologadas a este subgrupo"><Icon name="warn" size={12} stroke={2.2} className="inline-block align-[-2px]" /></span>}
                              {puedeEditar && <button type="button" onClick={() => quitarCuenta(c.clasificador, cod)} className={`${delPeriodo ? "text-navy-500" : "text-blue-600"} hover:text-err-700`} title="Quitar">×</button>}
                            </span>
                          );
                        })}
                      </div>
                      {conCuentaDelPeriodo ? (
                        <div className="text-[10.5px] leading-snug text-warn-700">
                          Esta asignación vale solo para {periodo}; los demás meses siguen con la memoria del cliente.
                        </div>
                      ) : c.soloPeriodo ? (
                        <div className="text-[10.5px] leading-snug text-warn-700">
                          {sucia
                            ? "Sin cuentas de fuera de la cédula, al guardar esta asignación pasa a la memoria del cliente y vale para todos los meses."
                            : `Asignación guardada solo para ${periodo}.`}
                        </div>
                      ) : null}
                      {/* Nómina: de qué capa de la memoria salen las cuentas guardadas del concepto. */}
                      {!sucia && !c.soloPeriodo && c.capaMemoria === "catalogo" && (
                        <div className="text-[10.5px] leading-snug text-ok-700" title="Estas cuentas salen del catálogo de conceptos cargado (plantilla o catálogo del ERP)">
                          Del catálogo de conceptos
                        </div>
                      )}
                      {!sucia && !c.soloPeriodo && c.capaMemoria === "manual" && c.catalogoDebajo && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] leading-snug text-navy-700">
                          <span title="Lo asignado a mano en este concepto rige en vez de su catálogo de conceptos cargado">
                            Asignada a mano · reemplaza al catálogo
                          </span>
                          {puedeVolverAlCatalogo(c.clasificador) && (
                            <button
                              type="button"
                              disabled={ocupado || volviendoAlCatalogo}
                              onClick={() => usarCatalogo([c.clasificador])}
                              className="font-semibold text-ok-700 underline-offset-2 hover:underline disabled:opacity-60"
                              title="Borra lo asignado a mano en este concepto (en este centro, con todas sus cuentas) para que vuelva a regir el catálogo"
                            >
                              Usar el catálogo
                            </button>
                          )}
                        </div>
                      )}
                      {c.propuestaArchivo && (
                        <PropuestaDelArchivo
                          propuesta={c.propuestaArchivo}
                          asignadas={asignadas}
                          onUsar={puedeEditar ? (cuenta) => {
                            setValores((p) => ({ ...p, [c.clasificador]: [cuenta] }));
                            anotarAutoguardado(c.clasificador, [cuenta]);
                          } : null}
                        />
                      )}
                      {c.sugerencia && (
                        <SugerenciaConcepto
                          s={c.sugerencia}
                          asignadas={asignadas}
                          onUsar={puedeEditar ? (cuentasSug) => {
                            const nuevasCuentas = [...new Set(cuentasSug)].sort();
                            setValores((p) => ({ ...p, [c.clasificador]: nuevasCuentas }));
                            anotarAutoguardado(c.clasificador, nuevasCuentas);
                          } : null}
                        />
                      )}
                      {/* Detalle: cuentas del CLIENTE homologadas a cada cuenta Russell asignada. */}
                      {asignadas.map((cod) => {
                        const ctas = homologacionCliente[cod] ?? [];
                        return (
                          <div key={cod} className="text-[10.5px] leading-snug text-ink-500">
                            <span className="font-semibold text-ink-600">R-{cod} →</span>{" "}
                            {ctas.length
                              ? ctas.map((x) => `${x.codigo} ${x.nombre}`).join("  ·  ")
                              : codigosConocidos.has(cod)
                                ? <span className="font-medium text-warn-700">el cliente no tiene cuentas homologadas a esta cuenta Russell</span>
                                : <span className="italic">las cuentas del cliente se ven al guardar</span>}
                          </div>
                        );
                      })}
                      {puedeEditar && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            list="cuentas4-modulo"
                            value={nuevos[c.clasificador] ?? ""}
                            onChange={(e) => setNuevos((p) => ({ ...p, [c.clasificador]: e.target.value }))}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregarCuenta(c.clasificador); } }}
                            placeholder={nivelCruce === 6 ? `${cuentas[0]?.codigo ?? "510506"} o ${cuentas[0]?.codigo ?? "510506"}01` : cedulaMixta ? `${cuentas.find((x) => x.codigo.length === 4)?.codigo ?? "4135"} o ${cuentas.find((x) => x.codigo.length === 6)?.codigo ?? "422005"}` : "1435 o 143505"}
                            inputMode="numeric"
                            title={`Escribe la cuenta Russell de ${etiquetaNivel} dígitos o la cuenta del cliente: se resuelve por su homologación. Una cuenta Russell de fuera de la cédula vale solo para ${periodo}.`}
                            className="w-24 rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] tabular-nums text-ink-700 outline-none focus:border-blue-400"
                          />
                          <button type="button" disabled={consultando === c.clasificador} onClick={() => agregarCuenta(c.clasificador)} className="rounded-md border border-ink-300 bg-white px-2 py-1 text-[11px] font-semibold text-ink-600 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-wait disabled:opacity-60">
                            {consultando === c.clasificador ? "Buscando…" : "+ cuenta"}
                          </button>
                          <button type="button" onClick={() => setBuscando(c.clasificador)} className="rounded-md border border-blue-300 bg-white px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50">Buscar…</button>
                          {sucia && tocados.has(c.clasificador) ? (
                            // Edición del usuario: se autoguarda; el estado global (Guardando /
                            // Guardado / Error) vive en la barra superior.
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-400">pendiente…</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={ocupado || !sucia}
                                onClick={() => guardar(c.clasificador)}
                                title={resueltaPorArchivo ? "Opcional: deja esta cuenta en la memoria del cliente para los archivos que no traigan la cuenta contable." : undefined}
                                className="rounded-md border border-ok-500 bg-ok-100 px-2 py-1 text-[11px] font-semibold text-ok-700 hover:bg-ok-200 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {/* Gris sin cambios pendientes: si la fila tiene cuentas, dice que YA están
                                    guardadas (TKT-75: «Guardar» apagado se leía como «no se guardó»). */}
                                {guardandoEsta ? "…" : !sucia && asignadas.length > 0 ? <><IconoEnTexto name="check" />Guardado</> : resueltaPorArchivo ? "Guardar en memoria" : "Guardar"}
                              </button>
                              {resueltaPorArchivo ? (
                                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-ok-700" title="La cuenta sale de la cuenta contable que trae el archivo: ya cruza sin guardarla.">
                                  cuenta del archivo
                                </span>
                              ) : sucia && (
                                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-warn-700" title="La propuso el sistema al abrir (por el código del renglón o, en Nómina, por la memoria o el nombre del concepto). Se graba cuando la confirmas con «Guardar».">
                                  propuesta · sin guardar
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <ComentarioAncla tipo="modulos_datos" entityId={encabezadoId} anchor={`tipo:${c.clasificador}`} titulo={`${clasificadorEtiqueta}: ${c.clasificador}`} count={comentarios[`tipo:${c.clasificador}`] ?? 0} />
                  </td>
                </tr>
              );
              })];
            })}
          </tbody>
        </table>
      </div>
      {/* Ofrece las DOS entradas: la cuenta Russell y la del cliente, esta última con su
          destino a la vista para que se vea a dónde va antes de aceptarla. */}
      <datalist id="cuentas4-modulo">
        {cuentas.map((c) => <option key={`r-${c.codigo}`} value={c.codigo}>{etiquetaRussell(c.codigo, c.nombre)}</option>)}
        {opcionesCliente.map((o) => <option key={`c-${o.codigo}`} value={o.codigo}>{o.etiqueta}</option>)}
      </datalist>
      {buscando != null && (
        <ModalCuentas
          clasificador={buscando}
          // El atajo «Todas las cuentas» nació para el renglón «GLOBAL» (en Ingresos, «Facturas · GLOBAL»);
          // como ese agrupador se puede renombrar en el borrador, se ofrece en cualquier renglón de Inventarios.
          esGlobal={buscando === "GLOBAL" || buscando === "Facturas · GLOBAL" || esInventarios}
          autoguardado
          cuentas={cuentas}
          homologacionCliente={homologacionCliente}
          asignadas={new Set(valores[buscando] ?? [])}
          delPlan={{
            encabezadoId,
            periodo,
            cuentasExtra,
            onRegistrar: (cuenta) => {
              registrarCuentaDelPlan(cuenta);
              if (!cuenta.deCedula) avisoSoloPeriodo(cuenta);
            },
          }}
          onToggle={(cod) => {
            const set = new Set(valores[buscando] ?? []);
            const agrega = !set.has(cod);
            if (agrega) set.add(cod); else set.delete(cod);
            const nuevasCuentas = [...set].sort();
            setValores((p) => ({ ...p, [buscando]: nuevasCuentas }));
            anotarAutoguardado(buscando, nuevasCuentas);
            // Elegir una cuenta la asigna y cierra el buscador (TKT-56): lo común es una cuenta
            // por renglón. Otra cuenta se agrega volviendo a «Buscar…»; quitar una deja la
            // ventana abierta para seguir ajustando.
            if (agrega) setBuscando(null);
          }}
          onTodas={(on) => {
            const nuevasCuentas = on ? cuentas.map((cc) => cc.codigo).sort() : [];
            setValores((p) => ({ ...p, [buscando]: nuevasCuentas }));
            anotarAutoguardado(buscando, nuevasCuentas);
          }}
          onClose={() => setBuscando(null)}
        />
      )}
      {masivoAbierto && separacionMasiva.asignables.length > 0 && (
        <ModalAsignacionMasiva
          seleccionados={separacionMasiva.asignables}
          omitidosPorArchivo={separacionMasiva.porArchivo.length}
          etiquetaPlural={etiquetaPlural}
          conCuentas={contarConCuentas(valores, separacionMasiva.asignables)}
          cuentas={cuentas}
          homologacionCliente={homologacionCliente}
          onAplicar={aplicarMasivo}
          onClose={() => setMasivoAbierto(false)}
        />
      )}
      {quitarAbierto && nSel > 0 && cuentasSeleccion.length > 0 && (
        <ModalQuitarCuentas
          seleccionados={nSel}
          etiquetaSingular={clasificadorEtiqueta}
          etiquetaPlural={etiquetaPlural}
          cuentas={cuentasSeleccion}
          nombrePorCuenta={nombrePorCuenta}
          contarAfectados={(codigos) => seleccionados.filter((k) => (valores[k] ?? []).some((c) => codigos.has(c))).length}
          onQuitar={quitarMasivo}
          onClose={() => setQuitarAbierto(false)}
        />
      )}
      {salidaPendiente && (
        <ModalCuentasSinGuardar
          renglones={pendientes}
          clasificadorEtiqueta={clasificadorEtiqueta}
          guardando={guardandoSalida}
          onGuardarYContinuar={guardarYContinuar}
          onSalirSinGuardar={salirSinGuardar}
          onClose={() => setSalidaPendiente(null)}
        />
      )}
      {agruparPorNomina && agruparDestino && (
        <Modal
          open
          onClose={() => { if (!cambiandoAgrupar) setAgruparDestino(null); }}
          title={`Agrupar por ${agruparPorNomina.opciones.find((o) => o.id === agruparDestino)?.etiqueta.toLocaleLowerCase("es") ?? agruparDestino}`}
          footer={
            <button
              type="button"
              disabled={cambiandoAgrupar}
              onClick={confirmarCambioAgrupar}
              className="rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {cambiandoAgrupar ? "Cambiando…" : "Cambiar agrupación"}
            </button>
          }
        >
          <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
            <p>
              Los renglones del Consolidado de este cargue se reagrupan por <b>{agruparPorNomina.opciones.find((o) => o.id === agruparDestino)?.etiqueta.toLocaleLowerCase("es")}</b> en vez de por {agruparPorNomina.etiqueta.toLocaleLowerCase("es")}.
            </p>
            <p>
              Las cuentas asignadas y las marcas del cruce hechas con la agrupación actual dejan de aplicar mientras rija la nueva; no se borran y vuelven si regresas a {agruparPorNomina.etiqueta.toLocaleLowerCase("es")}.
            </p>
            {agruparDestino === "cuenta" && (
              <p className="text-ink-500">
                Agrupando por cuenta, cada renglón cruza por la homologación de esa cuenta en el balance. Una cuenta asignada a mano aquí vale como corrección de este cargue; para cambiarla siempre, corrige la homologación en Mapeo cuentas cliente.
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

// Buscador + lista de cuentas Russell del módulo con checkbox, mostrando bajo cada
// una las cuentas del CLIENTE homologadas. Lo comparten el selector por fila y el
// de asignación masiva; cada uno decide contra qué conjunto se marca.
function ListaCuentasRussell({
  cuentas,
  homologacionCliente,
  asignadas,
  onToggle,
}: {
  cuentas: CuentaOpt[];
  homologacionCliente: HomologacionCliente;
  asignadas: Set<string>;
  onToggle: (codigo: string) => void;
}) {
  const [q, setQ] = useState("");
  const norm = (s: string) => s.toLowerCase();
  const filtradas = cuentas.filter((c) => {
    if (!q.trim()) return true;
    const ctas = homologacionCliente[c.codigo] ?? [];
    return norm(`${c.codigo} ${c.nombre} ${ctas.map((x) => `${x.codigo} ${x.nombre}`).join(" ")}`).includes(norm(q));
  });
  return (
    <>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar cuenta Russell o cuenta del cliente…"
        className="rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400"
      />
      <div className="max-h-[60vh] overflow-y-auto rounded-md border border-ink-150">
        {filtradas.length === 0 ? (
          <div className="px-3 py-4 text-center text-[12px] text-ink-400">Sin coincidencias.</div>
        ) : (
          filtradas.map((c) => {
            const ctas = homologacionCliente[c.codigo] ?? [];
            const on = asignadas.has(c.codigo);
            return (
              <label key={c.codigo} className={`flex cursor-pointer items-start gap-2.5 border-b border-ink-50 px-3 py-2 last:border-0 ${on ? "bg-blue-50" : "hover:bg-ink-50"}`}>
                <input type="checkbox" checked={on} onChange={() => onToggle(c.codigo)} className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold text-ink-800">R - {c.codigo} · {c.nombre}</div>
                  <div className="text-[11px] leading-snug text-ink-500">
                    {ctas.length ? (
                      <><span className="font-medium text-ink-600">Cliente:</span> {ctas.map((x) => `${x.codigo} ${x.nombre}`).join("  ·  ")}</>
                    ) : (
                      <span className="font-medium text-warn-700">El cliente no tiene cuentas homologadas a este subgrupo.</span>
                    )}
                  </div>
                </div>
              </label>
            );
          })
        )}
      </div>
    </>
  );
}

// Casilla «Todas las cuentas 14xx» (marca/desmarca el conjunto completo del módulo).
function TodasLasCuentas({ cuentas, marcadas, onTodas }: { cuentas: CuentaOpt[]; marcadas: boolean; onTodas: (activar: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] text-blue-800">
      <input type="checkbox" checked={marcadas} onChange={(e) => onTodas(e.target.checked)} className="h-4 w-4" />
      <span><b>Todas las cuentas {cuentas[0]?.codigo?.slice(0, 2) ?? "14"}xx</b> ({cuentas.length}) — o marca solo las necesarias abajo.</span>
    </label>
  );
}

/**
 * Qué hace falta para ofrecer, además de la cédula, cualquier cuenta del plan estándar Russell
 * (solo para el período del cargue).
 */
type DelPlanRussell = {
  encabezadoId: number;
  periodo: string;
  /** Cuentas de fuera de la cédula ya en uso este período (guardadas o recién agregadas). */
  cuentasExtra: CuentaOpt[];
  /** Registra una cuenta hallada en el plan antes de marcarla. */
  onRegistrar: (cuenta: CuentaPlan) => void;
};

// Código que vale la pena buscar en el plan estándar Russell cuando el resolutor no lo halló en la
// cédula: solo lo que el usuario escribió como cuenta Russell del nivel del módulo. Una cuenta del
// cliente homologada a otra cuenta NO se convierte sola en cuenta del período (así se evita cruzar
// contra otra clase contable en silencio); esa se elige a mano en «Buscar…».
function codigoDelPlanPorConsultar(r: Extract<ResolucionCuenta4, { ok: false }>, nivel: NivelCruce): string | null {
  if (r.motivo === "no-encontrada") return r.entrada.length === nivel ? r.entrada : null;
  if (r.motivo === "fuera-del-modulo") return r.entrada.length === nivel && r.cuenta4Real === r.entrada ? r.entrada : null;
  return null;
}

// Búsqueda en el plan estándar Russell, fuera de la cédula: lo elegido vale solo para el período.
function OtrasCuentasPlan({
  delPlan,
  homologacionCliente,
  asignadas,
  onToggle,
}: {
  delPlan: DelPlanRussell;
  homologacionCliente: HomologacionCliente;
  asignadas: Set<string>;
  onToggle: (codigo: string) => void;
}) {
  const [q, setQ] = useState("");
  const [resultado, setResultado] = useState<{ texto: string; cuentas: CuentaPlan[] } | null>(null);
  const [buscando, startBuscar] = useTransition();
  const buscar = () => {
    const texto = q.trim();
    const soloDigitos = /^\d+$/.test(texto.replace(/\s/g, ""));
    if (soloDigitos ? texto.replace(/\D/g, "").length < 2 : texto.length < 3) {
      notifyError("Escribe al menos 2 dígitos del código o 3 letras del nombre.");
      return;
    }
    startBuscar(async () => {
      const r = await consultarCuentasRussell({ encabezadoId: delPlan.encabezadoId, texto });
      if (!r.ok) { notifyError(r.message); return; }
      setResultado({ texto, cuentas: r.cuentas });
    });
  };
  const codigosExtra = new Set(delPlan.cuentasExtra.map((c) => c.codigo));
  // Primero las de fuera de la cédula que ya usa este renglón; luego lo hallado (sin repetir).
  const enUso = delPlan.cuentasExtra.filter((c) => asignadas.has(c.codigo));
  const halladas = (resultado?.cuentas ?? []).filter((c) => !c.deCedula && !(asignadas.has(c.codigo) && codigosExtra.has(c.codigo)));
  const deCedula = (resultado?.cuentas ?? []).filter((c) => c.deCedula).length;
  const fila = (c: CuentaOpt, alMarcar: () => void) => {
    const on = asignadas.has(c.codigo);
    const ctas = homologacionCliente[c.codigo] ?? [];
    return (
      <label key={c.codigo} className={`flex cursor-pointer items-start gap-2.5 border-b border-ink-50 px-3 py-2 last:border-0 ${on ? "bg-warn-100" : "hover:bg-ink-50"}`}>
        <input type="checkbox" checked={on} onChange={alMarcar} className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-ink-800">
            R - {c.codigo}{c.nombre ? ` · ${c.nombre}` : ""}
            <ChipSoloPeriodo periodo={delPlan.periodo} />
          </div>
          {ctas.length > 0 && (
            <div className="text-[11px] leading-snug text-ink-500">
              <span className="font-medium text-ink-600">Cliente:</span> {ctas.map((x) => `${x.codigo} ${x.nombre}`).join("  ·  ")}
            </div>
          )}
        </div>
      </label>
    );
  };
  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-ink-100 pt-3">
      <div>
        <div className="text-[12.5px] font-semibold text-ink-800">Otras cuentas del plan Russell (solo {delPlan.periodo})</div>
        <p className="text-[11px] leading-snug text-ink-500">
          Una cuenta que no está en la cédula del módulo se asigna solo para este cliente y este período: entra al cruce
          contable y al cruce por tercero de {delPlan.periodo}. La cédula y los demás meses no cambian.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscar(); } }}
          placeholder="Código o nombre de la cuenta Russell…"
          className="min-w-0 flex-1 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400"
        />
        <button
          type="button"
          onClick={buscar}
          disabled={buscando}
          className="rounded-md border border-blue-300 bg-white px-3 py-1.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-60"
        >
          {buscando ? "Buscando…" : "Buscar en el plan"}
        </button>
      </div>
      {(enUso.length > 0 || resultado) && (
        <div className="max-h-[40vh] overflow-y-auto rounded-md border border-ink-150">
          {enUso.map((c) => fila(c, () => onToggle(c.codigo)))}
          {halladas.map((c) => fila(c, () => {
            if (!asignadas.has(c.codigo)) delPlan.onRegistrar(c);
            onToggle(c.codigo);
          }))}
          {resultado && halladas.length === 0 && (
            <div className="px-3 py-3 text-center text-[12px] text-ink-400">
              {deCedula > 0
                ? `Lo hallado para «${resultado.texto}» ya es de la cédula: márcalo en la lista de arriba.`
                : `Sin cuentas del plan Russell para «${resultado.texto}».`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Selector de cuenta Russell del módulo para UNA fila (edita el conjunto en vivo).
function ModalCuentas({
  clasificador,
  esGlobal,
  cuentas,
  homologacionCliente,
  asignadas,
  delPlan,
  onToggle,
  onTodas,
  onClose,
  autoguardado,
}: {
  clasificador: string;
  esGlobal: boolean;
  /** El Consolidado se guarda solo (todos los módulos): no hay que pulsar «Guardar» en la fila. */
  autoguardado: boolean;
  cuentas: CuentaOpt[];
  homologacionCliente: HomologacionCliente;
  asignadas: Set<string>;
  /** Búsqueda en el plan Russell fuera de la cédula (solo para el período). */
  delPlan: DelPlanRussell;
  onToggle: (codigo: string) => void;
  onTodas: (activar: boolean) => void;
  onClose: () => void;
}) {
  const todasMarcadas = cuentas.length > 0 && cuentas.every((c) => asignadas.has(c.codigo));
  return (
    <Modal open onClose={onClose} title={`Cuenta Russell · ${clasificador}`} size="lg">
      <div className="flex flex-col gap-2">
        {esGlobal && (
          // Inventario GLOBAL: puede cruzar contra TODAS las 14xx, o seleccionar/deseleccionar.
          <TodasLasCuentas cuentas={cuentas} marcadas={todasMarcadas} onTodas={onTodas} />
        )}
        <ListaCuentasRussell cuentas={cuentas} homologacionCliente={homologacionCliente} asignadas={asignadas} onToggle={onToggle} />
        <OtrasCuentasPlan delPlan={delPlan} homologacionCliente={homologacionCliente} asignadas={asignadas} onToggle={onToggle} />
        <p className="text-[11px] text-ink-400">
          Al elegir una cuenta queda asignada y esta ventana se cierra; para agregar otra, vuelve a pulsar «Buscar…».
          {autoguardado ? " Los cambios se guardan solos." : " Luego pulsa «Guardar» en la fila para conservar los cambios."}
        </p>
      </div>
    </Modal>
  );
}

// Asignación MASIVA: elige 1..N cuentas y las aplica a todos los clasificadores
// seleccionados. Dos pasos, para que el alcance (agregar vs reemplazar) sea una
// decisión explícita — mismo patrón que la homologación del balance.
const MAX_LISTADOS = 10;

/**
 * Quitar cuentas en bloque a los renglones seleccionados del Consolidado. Vienen marcadas todas las
 * cuentas que tienen; se desmarcan las que deben quedarse. Se graba solo, como la «×» de cada cuenta.
 */
function ModalQuitarCuentas({
  seleccionados,
  etiquetaSingular,
  etiquetaPlural,
  cuentas,
  nombrePorCuenta,
  contarAfectados,
  onQuitar,
  onClose,
}: {
  seleccionados: number;
  etiquetaSingular: string;
  etiquetaPlural: string;
  cuentas: { codigo: string; renglones: number }[];
  nombrePorCuenta: Map<string, string | null>;
  contarAfectados: (codigos: Set<string>) => number;
  onQuitar: (cuentas4: string[] | null) => void;
  onClose: () => void;
}) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(cuentas.map((c) => c.codigo)));
  const todas = cuentas.every((c) => marcadas.has(c.codigo));
  const afectados = contarAfectados(marcadas);
  const nombre = (seleccionados === 1 ? etiquetaSingular : etiquetaPlural).toLocaleLowerCase("es");
  const alternar = (codigo: string) =>
    setMarcadas((p) => {
      const s = new Set(p);
      if (s.has(codigo)) s.delete(codigo);
      else s.add(codigo);
      return s;
    });

  const footer = (
    <button
      type="button"
      disabled={marcadas.size === 0}
      onClick={() => onQuitar(todas ? null : [...marcadas])}
      className="rounded-md border border-err-500 bg-white px-3 py-1.5 text-[12px] font-semibold text-err-700 hover:bg-err-100 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {todas ? "Quitar todas las cuentas" : `Quitar ${marcadas.size} cuenta${marcadas.size === 1 ? "" : "s"}`}
      {afectados > 0 ? ` de ${afectados} ${afectados === 1 ? "renglón" : "renglones"}` : ""}
    </button>
  );

  return (
    <Modal open onClose={onClose} title={`Quitar cuentas · ${seleccionados} ${nombre}`} size="lg" footer={footer}>
      <div className="flex flex-col gap-2">
        <p className="text-[12px] text-ink-600">
          {seleccionados === 1
            ? <>Se quitan del {nombre} seleccionado las cuentas marcadas; desmarca las que deban quedarse. Si queda sin cuentas, pasa a «Sin cuenta».</>
            : <>Se quitan de los <b>{seleccionados}</b> {nombre} seleccionados las cuentas marcadas; desmarca las que deban quedarse. Los que queden sin cuentas pasan a «Sin cuenta».</>}
          {" "}Se guarda solo, igual que al quitar una cuenta con la «×» de la fila.
        </p>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-ink-700">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={todas}
            onChange={(e) => setMarcadas(e.target.checked ? new Set(cuentas.map((c) => c.codigo)) : new Set())}
          />
          Todas las cuentas ({cuentas.length})
        </label>
        <ul className="flex max-h-[50vh] flex-col divide-y divide-ink-100 overflow-y-auto rounded-md border border-ink-150">
          {cuentas.map((c) => (
            <li key={c.codigo}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[12.5px] text-ink-800 hover:bg-ink-50">
                <input type="checkbox" className="h-4 w-4" checked={marcadas.has(c.codigo)} onChange={() => alternar(c.codigo)} />
                <span className="min-w-0 flex-1">
                  <b>R - {c.codigo}</b>{nombrePorCuenta.get(c.codigo) ? ` · ${nombrePorCuenta.get(c.codigo)}` : ""}
                </span>
                <span className="shrink-0 text-[11.5px] text-ink-500">en {c.renglones} {c.renglones === 1 ? "renglón" : "renglones"}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/** Nómina: aviso de los seleccionados que la asignación en bloque deja como están. */
function AvisoOmitidosPorArchivo({ n }: { n: number }) {
  return (
    <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] leading-snug text-navy-700">
      <b>{n} {n === 1 ? "renglón seleccionado no se toca" : "renglones seleccionados no se tocan"}</b>: su cuenta la resuelve la
      cuenta contable del cliente que trae el archivo. Asignarles cuentas de otras clases uniría esa cuenta del cliente con
      todas. Si hace falta cambiar alguno, edítalo uno por uno.
    </p>
  );
}

function ModalAsignacionMasiva({
  seleccionados,
  omitidosPorArchivo = 0,
  etiquetaPlural,
  conCuentas,
  cuentas,
  homologacionCliente,
  onAplicar,
  onClose,
}: {
  seleccionados: string[];
  /** Nómina: seleccionados que no se tocan porque su cuenta la resuelve la cuenta del archivo. */
  omitidosPorArchivo?: number;
  etiquetaPlural: string;
  conCuentas: number;
  cuentas: CuentaOpt[];
  homologacionCliente: HomologacionCliente;
  onAplicar: (cuentas4: string[], modo: ModoAsignacionMasiva) => void;
  onClose: () => void;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [paso, setPaso] = useState<"elegir" | "confirmar">("elegir");
  const elegidas = useMemo(() => [...sel].sort(), [sel]);
  const nombrePorCuenta = useMemo(() => new Map(cuentas.map((c) => [c.codigo, c.nombre])), [cuentas]);
  const todasMarcadas = cuentas.length > 0 && cuentas.every((c) => sel.has(c.codigo));
  const alternar = (codigo: string) =>
    setSel((p) => {
      const s = new Set(p);
      if (s.has(codigo)) s.delete(codigo);
      else s.add(codigo);
      return s;
    });

  const footer =
    paso === "elegir" ? (
      <button
        type="button"
        disabled={elegidas.length === 0}
        onClick={() => setPaso("confirmar")}
        className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
      >
        Continuar{elegidas.length > 0 ? ` (${elegidas.length} cuenta${elegidas.length === 1 ? "" : "s"})` : ""}
      </button>
    ) : (
      <>
        <button
          type="button"
          onClick={() => onAplicar(elegidas, "reemplazar")}
          className="rounded-md border border-err-500 bg-white px-3 py-1.5 text-[12px] font-semibold text-err-700 hover:bg-err-100"
        >
          Reemplazar las existentes
        </button>
        <button
          type="button"
          onClick={() => onAplicar(elegidas, "agregar")}
          className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600"
        >
          Agregar a las existentes
        </button>
      </>
    );

  return (
    <Modal open onClose={onClose} title={`Asignar cuentas · ${seleccionados.length} ${etiquetaPlural}`} size="lg" footer={footer}>
      {paso === "elegir" ? (
        <div className="flex flex-col gap-2">
          <p className="text-[12px] text-ink-600">
            Las cuentas que marques se aplicarán a <b>{seleccionados.length}</b> {etiquetaPlural} seleccionados en la tabla.
          </p>
          {omitidosPorArchivo > 0 && <AvisoOmitidosPorArchivo n={omitidosPorArchivo} />}
          <TodasLasCuentas cuentas={cuentas} marcadas={todasMarcadas} onTodas={(on) => setSel(on ? new Set(cuentas.map((c) => c.codigo)) : new Set())} />
          <ListaCuentasRussell cuentas={cuentas} homologacionCliente={homologacionCliente} asignadas={sel} onToggle={alternar} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border border-ink-150 bg-ink-50/60 px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Se aplicarán</div>
            <ul className="mt-1 flex flex-col gap-0.5">
              {elegidas.map((cod) => (
                <li key={cod} className="text-[12.5px] text-ink-800"><b>R - {cod}</b>{nombrePorCuenta.get(cod) ? ` · ${nombrePorCuenta.get(cod)}` : ""}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-md border border-ink-150 px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">A estos {seleccionados.length} {etiquetaPlural}</div>
            <p className="mt-1 text-[12px] leading-snug text-ink-700">
              {seleccionados.slice(0, MAX_LISTADOS).join("  ·  ")}
              {seleccionados.length > MAX_LISTADOS && <span className="text-ink-500"> … y {seleccionados.length - MAX_LISTADOS} más</span>}
            </p>
            {conCuentas > 0 && (
              <p className="mt-1.5 text-[12px] font-medium text-warn-700">
                <IconoEnTexto name="warn" />{conCuentas} de ellos ya {conCuentas === 1 ? "tiene cuentas asignadas" : "tienen cuentas asignadas"}: «Agregar» las conserva, «Reemplazar» las descarta.
              </p>
            )}
          </div>
          {omitidosPorArchivo > 0 && <AvisoOmitidosPorArchivo n={omitidosPorArchivo} />}
          <p className="text-[11px] text-ink-400">
            Los cambios se guardan solos al aplicarlos, como cualquier cambio del Consolidado.
          </p>
          <button type="button" onClick={() => setPaso("elegir")} className="self-start text-[12px] font-medium text-blue-700 hover:underline">
            ← Cambiar cuentas
          </button>
        </div>
      )}
    </Modal>
  );
}

/**
 * Detalle del cargue, POR PÁGINAS. Las filas ya no viajan con la página: un cargue de nómina
 * son cientos de miles (INCODOL: 124.957 = 74 MB de JSON) y el navegador no las aguantaba. Se
 * piden de a 500 y los filtros por columna los resuelve el servidor con las mismas funciones.
 */
function DetalleTab({ columnas: columnasDelCargue, columnasVisibles, totalFilas, clasificadorEtiqueta, negativosFilas, encabezadoId, comentarios }: { columnas: Columna[]; columnasVisibles: Columna[]; totalFilas: number; clasificadorEtiqueta: string; negativosFilas: Set<number>; encabezadoId: number; comentarios: Record<string, number> }) {
  const esNum = (t: string) => t === "moneda" || t === "numero";
  // Saldo efectivo, rangos de vencimiento y fechas: ver `celda-detalle-modulo.ts`.
  const celda = (f: FilaDetalleVm, col: Columna) => textoCeldaDetalle(valorColumnaDetalle(f, col), col);
  const [verTodasColumnas, setVerTodasColumnas] = useState(false);
  const { pantallaCompleta, alternar: alternarPantallaCompleta } = usePantallaCompletaTabla();
  // Cartera y CxP: «Ocultar rangos» deja el documento, sus días vencidos y su saldo sin desplazarse.
  const [ocultarRangos, setOcultarRangos] = useState(false);
  const todasLasOcultas = useMemo(
    () => columnasDelCargue.filter((c) => !columnasVisibles.some((v) => v.nombre === c.nombre && v.familia?.etiqueta === c.familia?.etiqueta)),
    [columnasDelCargue, columnasVisibles],
  );
  const { columnas, ocultas, rangos } = vistaColumnasDetalle({ todas: columnasDelCargue, visibles: columnasVisibles, ocultas: todasLasOcultas, verTodas: verTodasColumnas, ocultarRangos });
  const idxValor = indiceColumnaValor(columnas);
  const [filtros, setFiltros] = useState<FiltrosDetalleModulo>({});
  const hayFiltros = hayFiltrosDetalleModulo(filtros);
  // El detalle llega por páginas: ordenar es cosa del SERVIDOR (ordenar aquí solo movería las
  // 500 filas traídas y mentiría sobre las demás).
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const ordenarPor = (columna: string) => setOrden((actual) => alternarOrden(actual, columna));
  const alternarRangos = () => {
    if (!ocultarRangos) {
      // Un filtro o un orden sobre un rango escondido se suelta: no seguiría recortando a ciegas.
      const soltar = soltarFiltrosYOrden(filtros, orden, new Set(columnasDelCargue.filter(esColumnaRangoVencimiento).map((c) => c.nombre)));
      setFiltros(soltar.filtros);
      setOrden(soltar.orden);
    }
    setOcultarRangos((v) => !v);
  };
  const [filas, setFilas] = useState<FilaDetalleVm[]>([]);
  const [total, setTotal] = useState(totalFilas);
  const [cargando, setCargando] = useState(true);
  const tablaRef = useRef<HTMLDivElement>(null);

  const traer = useCallback(async (desde: number, filtrosPedidos: FiltrosDetalleModulo, ordenPedido: OrdenTabla) => {
    setCargando(true);
    try {
      const r = await filasDetalleCargue({ encabezadoId, desde, filtros: hayFiltrosDetalleModulo(filtrosPedidos) ? filtrosPedidos : undefined, orden: ordenPedido });
      if (!r.ok) { notifyError(r.message ?? "No se pudo traer el detalle."); return; }
      setFilas((previas) => (desde > 0 ? [...previas, ...r.filas] : r.filas));
      setTotal(r.total);
    } finally {
      setCargando(false);
    }
  }, [encabezadoId]);

  // Primera página al abrir la pestaña y cada vez que cambian los filtros (con una pausa, para
  // no pedir una página por cada tecla).
  // La página nueva reemplaza a la anterior: la tabla vuelve arriba para leerla desde el principio.
  useEffect(() => {
    const id = setTimeout(() => {
      tablaRef.current?.scrollTo({ top: 0 });
      void traer(0, filtros, orden);
    }, hayFiltrosDetalleModulo(filtros) ? 400 : 0);
    return () => clearTimeout(id);
  }, [filtros, orden, traer]);

  const grupos = useMemo(() => {
    const orden: string[] = [];
    const m = new Map<string, { filas: FilaDetalleVm[]; subtotal: number }>();
    for (const f of filas) {
      const k = f.clasificador?.trim() || "(sin clasificar)";
      let g = m.get(k);
      if (!g) { g = { filas: [], subtotal: 0 }; m.set(k, g); orden.push(k); }
      g.filas.push(f);
      g.subtotal += f.valor;
    }
    return orden.map((k) => ({ clasificador: k, ...m.get(k)! }));
  }, [filas]);
  // Región propia (no `<Card>`) porque en pantalla completa deja de ser tarjeta y pasa a ser un
  // contenedor fijo en columna, igual que el detalle del balance; `CLASE_TARJETA` conserva el aspecto.
  return (
    <div role="region" aria-label="Detalle del cargue" {...propsRegionPantallaCompleta(pantallaCompleta, CLASE_TARJETA)}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink-100 bg-white px-3 py-2 text-[12px] text-ink-500">
        <span className="min-w-0">
          <span className="font-semibold text-ink-700">{filas.length.toLocaleString("es-CO")}</span> de {total.toLocaleString("es-CO")} filas
          {hayFiltros ? ` (de ${totalFilas.toLocaleString("es-CO")} del cargue)` : ""}
          {cargando ? " · trayendo…" : ""}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {rangos > 0 && (
            <button
              type="button"
              aria-pressed={ocultarRangos}
              onClick={alternarRangos}
              title={ocultarRangos ? "Vuelve a mostrar las columnas de rangos de vencimiento" : "Esconde las columnas de rangos de vencimiento: quedan a la vista el documento, sus días vencidos y su saldo"}
              className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
            >
              {ocultarRangos ? `Mostrar rangos (${rangos})` : "Ocultar rangos"}
            </button>
          )}
          {ocultas.length > 0 && (
            <button
              type="button"
              onClick={() => setVerTodasColumnas((v) => !v)}
              title={verTodasColumnas ? "Oculta las columnas sin datos y los rangos que no suman al saldo" : `Ocultas: ${ocultas.map((c) => c.etiqueta).join(", ")}`}
              className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
            >
              {verTodasColumnas ? "Ocultar columnas sin datos" : `Mostrar todas las columnas (${ocultas.length} ocultas)`}
            </button>
          )}
          {hayFiltros && (
            <button type="button" onClick={() => setFiltros({})} className="rounded-md border border-ink-200 px-2 py-1 font-medium text-ink-600 hover:bg-ink-50">
              Limpiar filtros
            </button>
          )}
          <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternarPantallaCompleta} />
        </div>
      </div>
      <div ref={tablaRef} className={claseScrollTabla(pantallaCompleta, "max-h-[70vh]")}>
        <table className="tabla-encabezado-fijo tabla-encabezado-doble w-full text-[12px]">
          <thead className="bg-ink-50 text-left text-ink-500">
            <tr>
              <th className="px-2.5 py-2 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th>
              {columnas.map((c) => (
                <th key={c.nombre} className={`px-2.5 py-2 font-semibold ${esNum(c.tipo) ? "text-right" : ""}`}>
                  <EncabezadoOrdenable etiqueta={c.etiqueta} columna={c.nombre} orden={orden} onOrdenar={ordenarPor} numerica={esNum(c.tipo)} />
                </th>
              ))}
              <th className="px-2.5 py-2 text-center font-semibold"><Icon name="msg" size={13} className="mx-auto" /><span className="sr-only">Conversación</span></th>
            </tr>
            <tr className="bg-ink-50">
              <th className="px-1.5 pb-2 font-normal">
                <input
                  type="text"
                  inputMode="numeric"
                  value={filtros[FILTRO_FILA] ?? ""}
                  onChange={(e) => setFiltros((prev) => ({ ...prev, [FILTRO_FILA]: e.target.value }))}
                  aria-label="Filtrar por la fila del archivo"
                  placeholder="Fila…"
                  title={AYUDA_FILTRO_FILA}
                  className="w-20 rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none"
                />
              </th>
              {columnas.map((c) => (
                <th key={c.nombre} className="px-1.5 pb-2 font-normal">
                  <input
                    type="text"
                    value={filtros[c.nombre] ?? ""}
                    onChange={(e) => setFiltros((prev) => ({ ...prev, [c.nombre]: e.target.value }))}
                    placeholder={esNum(c.tipo) ? "> < = …" : "Filtrar…"}
                    title={esNum(c.tipo) ? undefined : AYUDA_COMODIN}
                    className={`w-full min-w-[80px] rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none ${esNum(c.tipo) ? "text-right" : ""}`}
                  />
                </th>
              ))}
              <th className="px-2.5 pb-2" />
            </tr>
          </thead>
          <tbody>
            {grupos.length === 0 && (
              <tr>
                <td colSpan={columnas.length + 2} className="px-2.5 py-6 text-center text-ink-400">
                  {cargando ? "Trayendo el detalle…" : hayFiltros ? "Ninguna fila coincide con los filtros." : "Este cargue no tiene filas."}
                </td>
              </tr>
            )}
            {grupos.map((g) => (
              <Fragment key={g.clasificador}>
                <tr className="border-t-2 border-ink-200 bg-blue-50">
                  <td className="px-2.5 py-1.5" />
                  <td className="px-2.5 py-1.5 font-semibold text-navy-800" colSpan={Math.max(1, idxValor >= 1 ? idxValor : columnas.length - 1)}>
                    {clasificadorEtiqueta}: {g.clasificador}
                    <span className="ml-2 font-normal text-ink-500">· {g.filas.filter((f) => !esEncabezadoTercero(f)).length} ítems</span>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold tabular-nums text-navy-800">{fmtContable(g.subtotal)}</td>
                  <td className="px-2.5 py-1.5" colSpan={idxValor >= 1 ? columnas.length - idxValor : 1} />
                </tr>
                {g.filas.map((f) => (
                  <tr key={f.filaNum} title={esEncabezadoTercero(f) ? "Encabezado del tercero en el archivo: muestra el saldo que declara el reporte y no suma al total" : undefined} className={`border-t border-ink-100 ${negativosFilas.has(f.filaNum) ? "bg-err-100 text-err-700" : esEncabezadoTercero(f) ? "bg-ink-50 italic text-ink-500" : "text-ink-700"}`}>
                    <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-400">{f.filaNum}</td>
                    {columnas.map((c) => (
                      <td key={c.nombre} title={tituloCeldaDetalle(f, c)} className={`px-2.5 py-1.5 ${esNum(c.tipo) ? "whitespace-nowrap text-right tabular-nums" : ""}`}>{celda(f, c)}</td>
                    ))}
                    <td className="px-2.5 py-1.5 text-center">
                      <ComentarioAncla tipo="modulos_datos" entityId={encabezadoId} anchor={`fila:${f.filaNum}`} titulo={`Fila ${f.filaNum}${f.datos.referencia ? ` · ${f.datos.referencia}` : ""}`} count={comentarios[`fila:${f.filaNum}`] ?? 0} />
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {filas.length < total && (
              <tr className="border-t border-ink-100 bg-ink-50">
                <td colSpan={columnas.length + 2} className="px-2.5 py-2 text-center">
                  <button
                    type="button"
                    disabled={cargando}
                    onClick={() => void traer(filas.length, filtros, orden)}
                    className="rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60"
                  >
                    {cargando ? "Trayendo…" : `Ver más filas (${filas.length.toLocaleString("es-CO")} de ${total.toLocaleString("es-CO")})`}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Cruce contable: saldo del balance de comprobación vs. valor cargado en los archivos
// del módulo, cuenta Russell por cuenta Russell (subgrupo de 4 díg., o la cuenta completa de 6
// en Nómina). Estado vacío si no hay balance
// oficial para el período; avisos aparte para clasificadores ambiguos y saldos contables
// de inventario sin homologar.
//
// La cédula se lee como un papel de trabajo: la fila con diferencia lleva una MARCA
// numerada —①②③— y la explicación entera (detalle, anexo y soportes) vive al pie, en
// observaciones. La marca de la tabla es un enlace a su observación.
/**
 * El módulo es casi igual a la contabilidad con el signo contrario (19/Oct/2026): la diferencia que
 * se ve es casi el doble del saldo y una marca no la explica. Se dice qué quedaría con el signo
 * invertido y cómo se corrige (Ingresos: volver a cargar declarando las ventas en negativo).
 */
function AvisoSignoContrario({ resumen, moduloCodigo, moduloLabel }: { resumen: ResumenSignoContrario; moduloCodigo: string; moduloLabel: string }) {
  const etiqueta = (clave: string) => {
    const cuentas = cuentasDeClaveCruce(clave);
    return cuentas.length > 1 ? `R - ${cuentas[0]} y ${cuentas.length - 1} más` : `R - ${clave}`;
  };
  const una = resumen.filas.length === 1 ? resumen.filas[0] : null;
  return (
    <div role="alert" className="rounded-md border border-err-500 bg-err-100 px-3 py-2 text-[12px] leading-snug text-err-700">
      <span className="font-semibold">
        El archivo de {moduloLabel.toLocaleLowerCase("es")} parece venir con el signo contrario a la contabilidad
      </span>{" "}
      en {una ? "el renglón" : `${resumen.filas.length} renglones`} {unirConY(resumen.filas.map((f) => etiqueta(f.clave)))}
      {una && <>: el archivo suma <b className="tabular-nums">{fmtContable(una.modulo)}</b> y la contabilidad <b className="tabular-nums">{fmtContable(una.contable)}</b></>}.
      {" "}Con el signo invertido la diferencia sería <b className="tabular-nums">{fmtContable(resumen.diferenciaInvertida)}</b>, no <span className="tabular-nums">{fmtContable(resumen.diferencia)}</span>.
      {" "}
      {moduloCodigo === "ING"
        ? "Si el archivo trae el signo contable (ventas en negativo, devoluciones en positivo), vuelve a cargarlo eligiendo «En negativo» en «¿Con qué signo vienen las ventas?»: una marca no corrige el signo."
        : "Revisa el signo del archivo antes de marcar la diferencia: una marca no corrige el signo."}
    </div>
  );
}

/** El renglón con el módulo en el signo contrario, junto a su diferencia. */
function ChipSignoContrario({ fila }: { fila: SignoContrarioFila }) {
  return (
    <span title={`El módulo es casi igual a la contabilidad con el signo contrario: con el signo invertido la diferencia sería ${fmtContable(fila.diferenciaInvertida)}.`}>
      <Chip label="¿Signo contrario?" tone="err" />
    </span>
  );
}

function CruceContableTab({
  onIrConsolidado,
  moduloCodigo,
  moduloLabel,
  nivelCruce,
  cruceContable,
  referenciasMarcas,
  encabezadoId,
  comentarios,
  puedeEditar,
  descripcionPorClasificador = {},
  relacionesTerceros = [],
  onIrTerceros,
}: {
  /** Lleva a la pestaña Consolidado (para asignar cuenta al saldo sin cuenta). */
  onIrConsolidado?: () => void;
  /** Terceros del cruce por tercero relacionados con marcas de esta cédula (se citan en su observación). */
  relacionesTerceros?: RelacionMarcaTercerosVm[];
  /** Lleva a la pestaña «Cruce por tercero». */
  onIrTerceros?: () => void;
  moduloCodigo: string;
  moduloLabel: string;
  nivelCruce: NivelCruce;
  cruceContable: CruceContableVm;
  referenciasMarcas: ReferenciaMarcaVm[];
  encabezadoId: number;
  comentarios: Record<string, number>;
  puedeEditar: boolean;
  /** Nombre legible de cada clasificador (Nómina: el concepto detrás del código). */
  descripcionPorClasificador?: Record<string, string>;
}) {
  const router = useRouter();
  // Marca que se está escribiendo en el modal: la que se edita, o null para agregar una nueva al
  // renglón (null en `marcando` = modal cerrado).
  const [marcando, setMarcando] = useState<{ fila: FilaCruceMarcada; marca: MarcaCruce | null } | null>(null);
  // Marca sin renglón que se pasa a un renglón actual: el editor se abre sobre ese renglón con
  // lo que ya tenía la marca; si sus cuentas quedaron en varios renglones, primero se elige cuál.
  const [pasando, setPasando] = useState<{ origen: MarcaCruce; fila: FilaCruceMarcada } | null>(null);
  const [eligiendoDestino, setEligiendoDestino] = useState<{ origen: MarcaCruce; destinos: FilaCruceMarcada[] } | null>(null);
  // Filas con el desglose de cuentas del cliente desplegado.
  const [expandidas, setExpandidas] = useState<Set<string>>(() => new Set());
  const alternarFila = (cuenta4: string) =>
    setExpandidas((previas) => {
      const siguiente = new Set(previas);
      if (siguiente.has(cuenta4)) siguiente.delete(cuenta4);
      else siguiente.add(cuenta4);
      return siguiente;
    });
  // Grupos («Agrupada») con la lista de sus conceptos desplegada.
  const [gruposAbiertos, setGruposAbiertos] = useState<Set<string>>(() => new Set());
  // Marca compartida cuyo monto en otro renglón se está cambiando.
  const [editandoCompartida, setEditandoCompartida] = useState<{ numero: number; fila: FilaCruceMarcada; monto: number } | null>(null);
  const alternarGrupo = (cuenta4: string) =>
    setGruposAbiertos((previos) => {
      const siguiente = new Set(previos);
      if (siguiente.has(cuenta4)) siguiente.delete(cuenta4);
      else siguiente.add(cuenta4);
      return siguiente;
    });
  const [quitando, startQuitar] = useTransition();
  // Orden por columna elegido en el encabezado de la cédula (null = el del sistema).
  const [orden, setOrden] = useState<OrdenCruce<ColumnaCruceContable>>(null);
  // Filtros por columna de la cédula (van aquí, antes de los retornos tempranos: el orden de los
  // hooks no puede depender del estado del cruce).
  const [filtrosCedula, setFiltrosCedula] = useState<FiltrosCruce>({});
  const [ocultarCeros, setOcultarCeros] = useState(false);
  // Antes de los retornos tempranos: el orden de los hooks no puede depender del estado del cruce.
  const { pantallaCompleta, alternar: alternarPantallaCompleta } = usePantallaCompletaTabla();
  const moduloEnMinuscula = moduloLabel.toLocaleLowerCase("es");
  // El clasificador del cruce puede traer el centro («1050 ∥ GYA»): el nombre se busca por el
  // concepto, que es lo que el usuario reconoce.
  const descripcionDeClasificador = (clave: string): string | null =>
    descripcionPorClasificador[clave] ?? descripcionPorClasificador[clave.split(SEPARADOR_AGRUPADOR)[0]] ?? null;
  const etiquetaConceptoCruce = (clave: string): string => {
    const descripcion = descripcionDeClasificador(clave);
    return `«${clave}${descripcion ? ` ${descripcion}` : ""}»`;
  };
  // Cuentas fuera de la cédula que el Consolidado asignó solo para este período.
  const cuentasPeriodo = new Set(cruceContable.cuentasPeriodo ?? []);

  const panelFirme = cruceContable.conciliacion.cierre?.enFirme
    ? <ConciliacionEnFirmePanel conciliacion={cruceContable.conciliacion} encabezadoId={encabezadoId} moduloLabel={moduloLabel} />
    : null;
  // Varios balances cerrados del corte: la lista para escoger contra cuál se concilia.
  const selectorBalance = (
    <SelectorBalanceCruce
      eleccion={cruceContable.eleccionBalance}
      balanceEnUsoId={cruceContable.balanceFuente?.id ?? null}
      puedeEscoger={cruceContable.puedeEscogerBalance === true}
      escoger={(balanceId) => escogerBalanceCruceModulo({ encabezadoId, balanceId })}
    />
  );

  if (cruceContable.bloqueo) {
    return (
      <div className="flex flex-col gap-4">
      {panelFirme}
      {selectorBalance}
      <Card className="flex flex-col items-center gap-2 p-8 text-center">
        <div className="text-[13px] font-semibold text-ink-800">Cruce contable no habilitado</div>
        <p className="max-w-2xl text-[12.5px] text-warn-700">{cruceContable.bloqueo}</p>
        {cruceContable.avisoBalance && <p className="max-w-2xl text-[12px] text-ink-600">{cruceContable.avisoBalance}</p>}
        {cruceContable.balanceFuente && (
          <Link
            href={`/balance/${cruceContable.balanceFuente.id}`}
            className="mt-1 text-[12.5px] font-semibold text-blue-700 hover:underline"
          >
            Revisar balance {cruceContable.balanceFuente.descripcion} →
          </Link>
        )}
      </Card>
      </div>
    );
  }

  if (!cruceContable.balanceEncontrado || !cruceContable.resumen) {
    return (
      <div className="flex flex-col gap-4">
      {panelFirme}
      <Card className="flex flex-col items-center gap-2 p-8 text-center">
        <div className="text-[13px] font-semibold text-ink-800">No hay un balance cerrado para este período</div>
        <p className="max-w-md text-[12.5px] text-ink-500">
          {cruceContable.motivoSinBalance
            ?? <>No hay un balance de comprobación cerrado para <b className="text-ink-700">{cruceContable.nombreCliente}</b> en el período <b className="text-ink-700">{cruceContable.periodo}</b>. Carga el balance de ese período y ciérralo para ver el cruce.</>}
        </p>
        <p className="max-w-md text-[11.5px] text-ink-400">
          Los módulos concilian solo contra un balance cerrado: cerrarlo exige que todos los balances del mismo corte coincidan en saldos finales.
        </p>
        <Link href="/balance" className="mt-1 text-[12.5px] font-semibold text-blue-700 hover:underline">
          Ir a Balance de comprobación →
        </Link>
      </Card>
      </div>
    );
  }

  const { resumen, sinMapeoContable, sinReglaContableFilas, filasMarcadas, resumenMarcas, detalleContablePorCuenta, fueraDelModulo } = cruceContable;
  const observaciones = observacionesDeMarcas(filasMarcadas);
  const hijosDe = (cuenta4: string) => detalleContablePorCuenta[cuenta4] ?? [];
  // Renglón del saldo del módulo sin cuenta: sus hijos son clasificadores, no cuentas del cliente.
  const hijosSinCuenta = cruceContable.detalleSinCuenta ?? [];
  const excluidosSinCuenta = new Set(hijosSinCuenta.filter((h) => h.noModular).map((h) => h.clasificador));
  // «Editar cuentas no modulares» abre la marca que las guarda (o la primera); sin marcas, una nueva.
  const marcaDeExclusiones = (f: FilaCruceMarcada): MarcaCruce | null =>
    f.marcas.find((m) => m.noModulares.length > 0 || (m.clasificadoresNoModulares?.length ?? 0) > 0) ?? f.marcas[0] ?? null;
  // Las que exigen marca para cerrar y las que no cuadran pero quedan dentro de la tolerancia.
  const conDiferencia = filasMarcadas.filter((f) => f.requiereMarca).length;
  const dentroTolerancia = filasMarcadas.filter((f) => f.admiteMarca && !f.requiereMarca).length;
  // Renglones con el módulo casi igual a la contabilidad pero con el signo contrario: solo informa.
  const signoContrario = resumenSignoContrario(filasMarcadas, cruceContable.toleranciaCedula ?? 0);
  const signoContrarioDe = new Map((signoContrario?.filas ?? []).map((s) => [s.clave, s]));
  // Filtros por columna de la cédula: la cuenta por texto y las cifras con >, <, =.
  const columnasFiltroCedula = {
    cuenta: { texto: (f: FilaCruceMarcada) => `${f.cuenta4} ${f.nombre ?? ""}` },
    contable: { numero: (f: FilaCruceMarcada) => f.contable },
    modulo: { numero: (f: FilaCruceMarcada) => f.inventario },
    diferenciaBruta: { numero: (f: FilaCruceMarcada) => f.diferenciaBruta },
    noModular: { numero: (f: FilaCruceMarcada) => f.noModular - f.noModularModulo },
    diferencia: { numero: (f: FilaCruceMarcada) => f.diferencia },
    // Activos fijos: las dos columnas de cada lado. En los demás módulos no hay `columnas`.
    costoContable: { numero: (f: FilaCruceMarcada) => f.columnas?.costo.contable ?? 0 },
    depContable: { numero: (f: FilaCruceMarcada) => f.columnas?.depreciacion.contable ?? 0 },
    costoModulo: { numero: (f: FilaCruceMarcada) => f.columnas?.costo.inventario ?? 0 },
    depModulo: { numero: (f: FilaCruceMarcada) => f.columnas?.depreciacion.inventario ?? 0 },
  };
  const hayFiltrosCedula = hayFiltrosCruce(filtrosCedula);
  // Cuentas de la cédula que no movieron por ningún lado. Se muestran —el papel de trabajo tiene
  // que dejar constancia de que se miraron—, pero se pueden esconder. Una con marca nunca se
  // oculta: alguien la explicó y esa explicación no puede desaparecer de la vista.
  const sinMovimiento = (f: FilaCruceMarcada) => f.contable === 0 && f.inventario === 0 && f.marcas.length === 0;
  const enCero = filasMarcadas.filter(sinMovimiento).length;
  const filasOrdenadas = ordenarCruceContable(
    filtrarFilasCruce(filasMarcadas, columnasFiltroCedula, filtrosCedula).filter((f) => !ocultarCeros || !sinMovimiento(f)),
    orden,
  );
  const encabezado = (label: string, columna: ColumnaCruceContable, alineacion: "left" | "right", title: string) => (
    <HeaderOrdenable
      label={label}
      columna={columna}
      activa={orden?.columna ?? null}
      direccion={orden?.direccion ?? "desc"}
      onOrdenar={(c) => setOrden((actual) => siguienteOrdenCruce(actual, c, direccionInicialCruceContable(c)))}
      alineacion={alineacion}
      title={`${title} Tercer clic: vuelve al orden del sistema.`}
    />
  );

  const quitar = ({ marca }: ObservacionDeMarca<FilaCruceMarcada>) => {
    startQuitar(async () => {
      const r = await quitarMarcaCruce({ encabezadoId, numero: marca.numero });
      if (r.ok) notifySuccess(r.message ?? "Marca retirada.");
      else notifyError(r.message ?? "No se pudo retirar la marca.");
      router.refresh();
    });
  };

  // Una marca en varios renglones: cambiar lo que explica en otro renglón, o quitarla de él.
  const quitarCompartida = (numero: number, cuenta4: string) => {
    startQuitar(async () => {
      const r = await quitarMarcaDeRenglon({ encabezadoId, numero, cuenta4 });
      if (r.ok) notifySuccess(r.message ?? "Marca quitada del renglón.");
      else notifyError(r.message ?? "No se pudo quitar la marca del renglón.");
      router.refresh();
    });
  };
  const filaDeRenglon = (cuenta4: string) => filasMarcadas.find((f) => f.cuenta4 === cuenta4) ?? null;
  // Las marcas de la cédula que se pueden usar también en `fila`: las que no están ya en ella.
  const marcasCompartiblesPara = (fila: FilaCruceMarcada): MarcaCompartible[] =>
    fila.cuenta4 === CLAVE_SIN_CUENTA
      ? []
      : observaciones
          .filter((o) => o.marca.compartidaDe == null && o.fila.cuenta4 !== CLAVE_SIN_CUENTA && !fila.marcas.some((m) => m.numero === o.marca.numero))
          .map((o) => ({ numero: o.marca.numero, renglon: etiquetaFilaCruce(o.fila), nota: o.marca.nota, monto: montoDeMarca(o.marca) }));

  // Marca del período cuyo renglón ya no aparece (sus cuentas se agruparon, cambió el mapeo): se
  // edita pasándola al renglón que hoy contiene sus cuentas, o se retira.
  const marcasSinRenglon = cruceContable.marcasSinRenglon ?? [];
  const destinosDe = (llave: string) => destinosMarcaSinRenglon(llave, filasMarcadas);
  const puedePasar = (marca: ReferenciaMarcaVm) =>
    marca.dimension === "cuenta4" && marcasSinRenglon.some((m) => m.numero === marca.numero) && destinosDe(marca.llave).length > 0;
  const editarHuerfana = (marca: ReferenciaMarcaVm) => {
    const origen = marcasSinRenglon.find((m) => m.numero === marca.numero);
    if (!origen) return;
    // Un renglón con marcas también la recibe: cada marca explica su monto.
    const destinos = destinosDe(marca.llave);
    if (destinos.length === 1) setPasando({ origen, fila: destinos[0] });
    else setEligiendoDestino({ origen, destinos });
  };
  const quitarHuerfana = (marca: ReferenciaMarcaVm) => {
    startQuitar(async () => {
      const r = await quitarMarcaCruce({ encabezadoId, numero: marca.numero });
      if (r.ok) notifySuccess(r.message ?? "Marca retirada.");
      else notifyError(r.message ?? "No se pudo retirar la marca.");
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {selectorBalance}
      {cruceContable.balanceFuente && (
        <p className="text-[11.5px] text-ink-500">
          Fuente contable: {" "}
          <Link
            href={`/balance/${cruceContable.balanceFuente.id}`}
            className="font-semibold text-blue-600 hover:underline"
          >
            balance {cruceContable.balanceFuente.descripcion}
          </Link>
          {cruceContable.balanceFuente.estaCongelado ? " · cerrado" : " · abierto después de conciliar"}
          {cruceContable.bloqueo ? "" : " · prevalidador aprobado"}
          .
        </p>
      )}
      {cruceContable.avisoBalance && (
        <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[12px] leading-snug text-info-700">{cruceContable.avisoBalance}</div>
      )}
      {signoContrario && <AvisoSignoContrario resumen={signoContrario} moduloCodigo={moduloCodigo} moduloLabel={moduloLabel} />}
      {resumenMarcas && (resumenMarcas.conDiferencia > 0 || (resumenMarcas.bajoUmbral ?? 0) > 0) && (
        <ResumenMarcasBanner resumen={resumenMarcas} tolerancia={cruceContable.toleranciaCedula ?? null} />
      )}

      <ConciliacionEnFirmePanel conciliacion={cruceContable.conciliacion} encabezadoId={encabezadoId} moduloLabel={moduloLabel} />

      {/* La cédula en su región: en pantalla completa ocupa el viewport con el encabezado fijo. Las
          marcas llevan a su observación al pie; desde la vista completa, el enlace sale de ella. */}
      <div role="region" aria-label="Cédula del cruce contable" {...propsRegionPantallaCompleta(pantallaCompleta, CLASE_TARJETA)}>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-ink-100 bg-white px-3 py-2 text-[12px] text-ink-500">
          <span className="min-w-0">
            <span className="font-semibold text-ink-700">{filasMarcadas.length.toLocaleString("es-CO")}</span> {filasMarcadas.length === 1 ? "renglón" : "renglones"} en la cédula
            {filasMarcadas.length > 0 && (conDiferencia > 0
              ? <> · <span className="font-semibold text-err-700">{conDiferencia.toLocaleString("es-CO")} con diferencia</span></>
              : dentroTolerancia === 0 && <> · <span className="font-semibold text-ok-700">todo cuadra</span></>)}
            {dentroTolerancia > 0 && <> · <span className="font-semibold text-ink-700">{dentroTolerancia.toLocaleString("es-CO")}</span> dentro de la tolerancia</>}
            {hayFiltrosCedula && <> · <span className="font-semibold text-ink-700">{filasOrdenadas.length.toLocaleString("es-CO")}</span> con los filtros</>}
            {enCero > 0 && <> · <span className="font-semibold text-ink-700">{enCero.toLocaleString("es-CO")}</span> en cero</>}
          </span>
          {enCero > 0 && (
            <label
              className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-ink-600"
              title="La cédula muestra todas las cuentas que el módulo tiene parametrizadas, hayan movido o no. Ocúltalas si estorban: siguen conciliando igual."
            >
              <input type="checkbox" checked={ocultarCeros} onChange={() => setOcultarCeros((v) => !v)} className="size-3.5 accent-navy-700" />
              Ocultar las cuentas en cero
            </label>
          )}
          {hayFiltrosCedula && (
            <button type="button" onClick={() => setFiltrosCedula({})} className="rounded-md border border-ink-200 px-2 py-1 text-[11.5px] font-medium text-ink-600 hover:bg-ink-50">
              Limpiar filtros
            </button>
          )}
          <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternarPantallaCompleta} />
        </div>
        <div className={claseScrollTabla(pantallaCompleta, null)}>
          {cruceContable.cedulaActivos ? (
            <TablaCedulaActivos
              toleranciaDetalle={cruceContable.toleranciaDetalleActivos ?? null}
              filas={filasOrdenadas}
              encabezado={encabezado}
              filtros={filtrosCedula}
              onFiltro={(columna, v) => setFiltrosCedula((p) => ({ ...p, [columna]: v }))}
              moduloLabel={moduloLabel}
              periodo={cruceContable.periodo}
              cuentasPeriodo={cuentasPeriodo}
              expandidas={expandidas}
              onAlternarFila={alternarFila}
              hijosDe={hijosDe}
              descripcionDeClasificador={descripcionDeClasificador}
              puedeEditar={puedeEditar}
              comentarios={comentarios}
              encabezadoId={encabezadoId}
              onMarcar={(f) => setMarcando({ fila: f, marca: null })}
              onExclusiones={(f) => setMarcando({ fila: f, marca: marcaDeExclusiones(f) })}
              totales={resumen.totales}
            />
          ) : (
          <table className="tabla-encabezado-fijo w-full text-[12.5px]">
            <thead className="bg-ink-50 text-left text-ink-500">
              <tr>
                {/* Ancho fijo: la cuenta y sus distintivos parten línea en vez de ensanchar la tabla. */}
                <th className="w-[24rem] min-w-[16rem] px-3 py-2 font-semibold">{encabezado("Cuenta", "cuenta", "left", "Ordenar por cuenta.")}</th>
                <th className="px-3 py-2 text-right font-semibold">{encabezado("Contabilidad", "contable", "right", "Ordenar por el saldo contable.")}</th>
                <th className="px-3 py-2 text-right font-semibold">{encabezado(`${ladoModuloCruce(moduloLabel)} (archivos)`, "modulo", "right", "Ordenar por el saldo del módulo.")}</th>
                <th className="px-3 py-2 text-right font-semibold">
                  {encabezado("Diferencia", "diferenciaBruta", "right", "Diferencia sin descontar las cuentas no modulares. Ordena por su tamaño, sin importar el signo.")}
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  {encabezado("No modular", "noModular", "right", "Lo que no hace parte de la conciliación: cuentas del cliente no modulares (se restan de Contabilidad) y conceptos del archivo no contabilizados (se restan del módulo). Ordena por el tamaño de su efecto.")}
                </th>
                <th className="px-3 py-2 text-right font-semibold">
                  <span className="inline-flex items-center justify-end gap-1.5">{encabezado("Dif. ajustada", "diferencia", "right", "Diferencia después de restar las cuentas no modulares: es la que se concilia. Ordena por su tamaño, sin importar el signo.")}<RanuraDiferencia /></span>
                </th>
                <th className="w-px px-3 py-2 text-center font-semibold" title="Marca de auditoría: el detalle está al pie, en observaciones.">Marca</th>
              </tr>
              <tr className="bg-ink-50">
                {(["cuenta", "contable", "modulo", "diferenciaBruta", "noModular", "diferencia"] as const).map((columna) => (
                  <th key={columna} className="px-1.5 pb-2 font-normal">
                    <FiltroColumnaCruce
                      etiqueta={columna === "cuenta" ? "Cuenta" : columna}
                      valor={filtrosCedula[columna]}
                      numerico={columna !== "cuenta"}
                      onChange={(v) => setFiltrosCedula((p) => ({ ...p, [columna]: v }))}
                    />
                  </th>
                ))}
                <th className="px-1.5 pb-2" />
              </tr>
            </thead>
            <tbody>
              {filasMarcadas.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-ink-400">Sin cuentas para cruzar en este período.</td>
                </tr>
              )}
              {filasOrdenadas.map((f) => {
                const sinCuenta = f.cuenta4 === CLAVE_SIN_CUENTA;
                const hijos = sinCuenta ? [] : hijosDe(f.cuenta4);
                const tieneDetalle = sinCuenta ? hijosSinCuenta.length > 0 : hijos.length > 0;
                const abierta = expandidas.has(f.cuenta4);
                const excluidas = new Set(hijos.filter((h) => h.noModular).map((h) => h.cuenta8));
                return (
                  <Fragment key={f.cuenta4}>
                    {/* Una fila agrupada se pinta con un renglón por cuenta (su propio saldo contable y
                        no modular); archivos, diferencias y marca son del grupo y ocupan todos sus renglones. */}
                    {(f.desglose && f.desglose.length > 1
                      // La fila agrupada cierra con el TOTAL de sus cuentas: el saldo contra el que
                      // se compara el módulo no estaba a la vista, había que sumarlo a ojo.
                      ? [...f.desglose, { cuenta: CLAVE_TOTAL_AGRUPADA, nombre: null, contable: f.contable, noModular: f.noModular }]
                      : [{ cuenta: f.cuenta4, nombre: f.nombre, contable: f.contable, noModular: f.noModular }]
                    ).map((renglon, i, renglones) => {
                      const agrupada = renglones.length > 1;
                      const esTotalGrupo = renglon.cuenta === CLAVE_TOTAL_AGRUPADA;
                      const primero = i === 0;
                      const alto = renglones.length;
                      return (
                        <tr
                          key={renglon.cuenta}
                          className={primero ? "border-t border-ink-100" : undefined}
                        >
                          <td className={`px-3 py-2 font-medium text-ink-800 ${agrupada ? "border-l-2 border-l-blue-300" : ""}`}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {primero && tieneDetalle ? (
                                <button
                                  type="button"
                                  onClick={() => alternarFila(f.cuenta4)}
                                  aria-expanded={abierta}
                                  title={sinCuenta
                                    ? (abierta ? "Contraer los saldos sin cuenta" : "Ver qué saldos del módulo no tienen cuenta")
                                    : (abierta ? "Contraer las cuentas del cliente" : "Ver las cuentas del cliente de esta fila")}
                                  className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                                >
                                  <Icon name={chevronDivulgacion(abierta)} size={13} />
                                </button>
                              ) : (
                                <span className="inline-block w-[18px]" />
                              )}
                              {esTotalGrupo ? (
                                <>
                                  <span className="font-semibold text-ink-700">Total de las {f.cuentas?.length ?? 0} cuentas</span>
                                  {f.cuentasDispares && f.cuentasDispares.length > 0 && (
                                    <AvisoCuentasDispares dispares={f.cuentasDispares} etiqueta={etiquetaConceptoCruce} />
                                  )}
                                </>
                              ) : sinCuenta ? (
                                <span title="Lo del módulo que no tiene cuenta asignada en el Consolidado: suma en la columna del módulo contra un contable en cero.">
                                  {NOMBRE_SIN_CUENTA}
                                </span>
                              ) : etiquetaRussell(renglon.cuenta, renglon.nombre)}
                              {sinCuenta && <Chip label="Sin cuenta" tone="warn" />}
                              {cuentasPeriodo.has(renglon.cuenta) && <ChipSoloPeriodo periodo={cruceContable.periodo} />}
                              {/* «Agrupada» una sola vez, en la primera cuenta del grupo (el borde azul marca
                                  las demás): el conteo de conceptos y, al hacer clic, su lista. */}
                              {agrupada && primero && (
                                <ChipAgrupada
                                  clasificadores={f.clasificadores ?? []}
                                  abierta={gruposAbiertos.has(f.cuenta4)}
                                  onAlternar={() => alternarGrupo(f.cuenta4)}
                                />
                              )}
                            </div>
                          </td>
                          <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${esTotalGrupo ? "border-t border-ink-200 font-semibold text-ink-800" : "text-ink-700"}`}>
                            {fmtContable(renglon.contable)}
                          </td>
                          {primero && (
                            <td rowSpan={alto} className={`whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums text-ink-700 ${agrupada ? "border-x border-ink-100 font-semibold" : ""}`}>
                              {fmtContable(f.inventario)}
                            </td>
                          )}
                          {primero && <td rowSpan={alto} className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums text-ink-500">{fmtContable(f.diferenciaBruta)}</td>}
                          {/* Efecto en la diferencia: el contable excluido la baja; el módulo excluido la sube. */}
                          {(() => {
                            // En una fila agrupada el excluido del módulo es de la fila entera: va en su total.
                            const efecto = (esTotalGrupo || !agrupada ? f.noModularModulo : 0) - renglon.noModular;
                            return (
                              <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums text-warn-700 ${esTotalGrupo ? "border-t border-ink-200 font-semibold" : ""}`}>
                                {efecto === 0 ? <span className="text-ink-300">—</span> : fmtContable(efecto)}
                              </td>
                            );
                          })()}
                          {primero && (
                            <td rowSpan={alto} className="px-3 py-2 text-right align-middle">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {f.estado === "solo_contable" && <Chip label={`Sin ${moduloEnMinuscula}`} tone="warn" />}
                                {f.estado === "solo_inventario" && !sinCuenta && <Chip label="Sin contabilidad" tone="warn" />}
                                {signoContrarioDe.has(f.cuenta4) && <ChipSignoContrario fila={signoContrarioDe.get(f.cuenta4)!} />}
                                <span className={`whitespace-nowrap tabular-nums font-semibold ${f.cuadra ? "text-ok-700" : "text-err-700"}`}>{fmtContable(f.diferencia)}</span>
                                <RanuraDiferencia visible={f.estado === "descuadre"} exigeMarca={f.requiereMarca} />
                              </div>
                            </td>
                          )}
                          {primero && (
                            <td rowSpan={alto} className="whitespace-nowrap px-3 py-2 text-center align-middle">
                              <CeldaMarca
                                fila={f}
                                encabezadoId={encabezadoId}
                                comentarios={comentarios[anclaCruce(f.cuenta4)] ?? 0}
                                puedeEditar={puedeEditar}
                                onMarcar={() => setMarcando({ fila: f, marca: null })}
                              />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {abierta && sinCuenta && (
                      <tr className="border-t border-ink-100 bg-ink-50/60">
                        <td colSpan={7} className="px-3 py-2.5">
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11.5px] font-semibold text-ink-600">
                                Saldos del módulo sin cuenta asignada en el Consolidado
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                {onIrConsolidado && (
                                  <button type="button" onClick={onIrConsolidado} className="text-[11.5px] font-semibold text-blue-700 hover:underline">
                                    Asignar en Consolidado →
                                  </button>
                                )}
                                {puedeEditar && (
                                  <button
                                    type="button"
                                    onClick={() => setMarcando({ fila: f, marca: marcaDeExclusiones(f) })}
                                    className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11.5px] font-semibold text-ink-600 transition hover:border-navy-700 hover:text-navy-700"
                                  >
                                    <Icon name="edit" size={11} />
                                    {excluidosSinCuenta.size > 0 ? "Editar saldos no modulares" : "Marcar saldos no modulares"}
                                  </button>
                                )}
                              </div>
                            </div>
                            <ListaSinCuentaNoModulares hijos={hijosSinCuenta} seleccion={excluidosSinCuenta} descripcionDe={descripcionDeClasificador} />
                            <p className="text-[11px] text-ink-500">
                              Asígnales cuenta en el Consolidado para cruzarlos contra la contabilidad.
                              {excluidosSinCuenta.size > 0 && " Lo tachado no hace parte de la conciliación: se resta del lado del módulo para calcular la diferencia ajustada. El detalle está en la marca, al pie."}
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                    {abierta && !sinCuenta && (
                      <tr className="border-t border-ink-100 bg-ink-50/60">
                        <td colSpan={7} className="px-3 py-2.5">
                          <div className="flex flex-col gap-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11.5px] font-semibold text-ink-600">
                                Qué compone {etiquetaFilaCruce(f)}
                              </span>
                              {puedeEditar && (
                                <button
                                  type="button"
                                  onClick={() => setMarcando({ fila: f, marca: marcaDeExclusiones(f) })}
                                  className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11.5px] font-semibold text-ink-600 transition hover:border-navy-700 hover:text-navy-700"
                                >
                                  <Icon name="edit" size={11} />
                                  {excluidas.size > 0 ? "Editar cuentas no modulares" : "Marcar cuentas no modulares"}
                                </button>
                              )}
                            </div>
                            {/* Dos lados: de dónde sale «Contabilidad» (cuentas del cliente) y de
                                dónde sale la columna del módulo (los conceptos del archivo). */}
                            <div className="grid gap-3 lg:grid-cols-2">
                              <ListaNoModulares hijos={hijos} seleccion={excluidas} />
                              <DetalleModuloFila
                                detalle={f.detalleModulo ?? []}
                                etiqueta={`${ladoModuloCruce(moduloLabel)} (archivos)`}
                                descripcionDe={descripcionDeClasificador}
                                excluidos={new Set(f.marcas.flatMap((m) => (m.clasificadoresNoModulares ?? []).map((c) => c.clasificador)))}
                              />
                            </div>
                            {excluidas.size > 0 && (
                              <p className="text-[11px] text-ink-500">
                                Lo tachado no hace parte de la conciliación: se resta de «Contabilidad» para calcular la diferencia ajustada. El detalle está en la marca, al pie.
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            {filasMarcadas.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-ink-200 bg-ink-50 font-semibold text-ink-800">
                  <td className="px-3 py-2">Totales</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(resumen.totales.contable)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(resumen.totales.inventario)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-500">{fmtContable(resumen.totales.diferenciaBruta)}</td>
                  {(() => {
                    const efecto = -resumen.totales.noModular + (resumen.totales.noModularModulo ?? 0);
                    return (
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-warn-700">
                        {efecto === 0 ? <span className="text-ink-300">—</span> : fmtContable(efecto)}
                      </td>
                    );
                  })()}
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${Math.abs(resumen.totales.diferencia) <= 0.01 ? "text-ok-700" : "text-err-700"}`}><span className="inline-flex items-center justify-end gap-1.5">{fmtContable(resumen.totales.diferencia)}<RanuraDiferencia /></span></td>
                  <td className="px-3 py-2" />
                </tr>
              </tfoot>
            )}
          </table>
          )}
        </div>
        {cruceContable.avisoContenidoActivos && (
          <div className="border-t border-ink-100 px-3 py-2 text-[11.5px] text-blue-800">
            {cruceContable.avisoContenidoActivos}
          </div>
        )}
        {(cruceContable.sinEmparejarActivos?.length ?? 0) > 0 && (
          <div className="border-t border-ink-100 px-3 py-2 text-[11.5px] text-err-700">
            No se pudo juntar con su activo la depreciación de {cruceContable.sinEmparejarActivos!.join(", ")}: agrupa activos que hoy están en renglones distintos. <b>Impide cerrar la conciliación</b> y no se resuelve con una marca: ajusta las parejas en Filtros de cuentas › Activos fijos o las cuentas del Consolidado.
          </div>
        )}
        {(cruceContable.depreciacionSinActivo?.length ?? 0) > 0 && (
          <div className="border-t border-ink-100 px-3 py-2 text-[11.5px] text-err-700">
            La depreciación de {cruceContable.depreciacionSinActivo!.join(", ")} no tiene activo emparejado. <b>Impide cerrar la conciliación</b> y no se resuelve con una marca: agrégale su pareja en Filtros de cuentas › Activos fijos o revisa la homologación del balance.
          </div>
        )}
      </div>

      {cruceContable.soloVisibles && cruceContable.soloVisibles.filas.length > 0 && (
        <CuentasSoloVisiblesCard resumen={cruceContable.soloVisibles} detalle={cruceContable.detalleContablePorCuenta} moduloLabel={moduloLabel} />
      )}

      <ObservacionesMarcas
        observaciones={observaciones}
        referencias={referenciasMarcas}
        encabezadoId={encabezadoId}
        comentarios={comentarios}
        puedeEditar={puedeEditar}
        ocupado={quitando}
        dimensionPropia="cuenta4"
        onQuitarHuerfana={quitarHuerfana}
        onEditarHuerfana={editarHuerfana}
        puedeEditarHuerfana={puedePasar}
        onEditar={(observacion) => setMarcando(observacion)}
        onQuitar={quitar}
        relacionesTerceros={relacionesTerceros}
        onIrTerceros={onIrTerceros}
        renglonDe={filaDeRenglon}
        onEditarCompartida={(numero, fila, monto) => setEditandoCompartida({ numero, fila, monto })}
        onQuitarCompartida={quitarCompartida}
      />

      {cruceContable.nomina?.control && (cruceContable.controlMarcado?.length ?? 0) > 0 && (
        <ControlDeduccionesCard
          filas={cruceContable.controlMarcado ?? []}
          totales={cruceContable.nomina.control.totales}
          moduloLabel={moduloLabel}
          ladoModulo={ladoModuloCruce(moduloLabel)}
          encabezadoId={encabezadoId}
          comentarios={comentarios}
          puedeEditar={puedeEditar}
        />
      )}

      {((resumen.sinCuentaRelacionado?.length ?? 0) > 0 || sinMapeoContable || sinReglaContableFilas > 0 || fueraDelModulo) && (
        <div className="flex flex-col gap-2">
          {/* Lo sin cuenta del archivo es el renglón «Saldo del módulo sin cuenta»; aquí solo queda
              el valor relacionado (la depreciación del terreno), que no se suma con el costo. */}
          {(resumen.sinCuentaRelacionado?.length ?? 0) > 0 && (
            <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px] text-ink-700">
              <b>{resumen.sinCuentaRelacionado.length}</b> {resumen.sinCuentaRelacionado.length === 1 ? "valor relacionado" : "valores relacionados"} sin cuenta (no entran al cruce): {resumen.sinCuentaRelacionado.map((s) => `${s.clasificador} (${fmtContable(s.total)})`).join("  ·  ")}.
            </div>
          )}
          {sinMapeoContable && (
            <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] text-blue-800">
              El balance tiene <b>{fmtContable(sinMapeoContable.total)}</b> en {sinMapeoContable.filas} {sinMapeoContable.filas === 1 ? "cuenta" : "cuentas"} asociada{sinMapeoContable.filas === 1 ? "" : "s"} a {moduloEnMinuscula} sin homologar a una cuenta Russell — no está incluido en «Contabilidad». Homológalas en la memoria de mapeo del cliente para que entren al cruce.
            </div>
          )}
          {fueraDelModulo && (
            <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px] text-ink-700">
              «Contabilidad» incluye <b>{fmtContable(fueraDelModulo.total)}</b> de {fueraDelModulo.filas} {fueraDelModulo.filas === 1 ? "cuenta" : "cuentas"} que no hacen parte de {moduloEnMinuscula} ({Object.keys(fueraDelModulo.porCuenta).join(", ")}){nivelCruce === 6 ? ": no entran a esta cédula, que compara por cuenta Russell de 6 dígitos; se informan aquí." : ": esta cédula compara por cuenta de 4 dígitos, pero el cruce por tercero no las concilia."}
            </div>
          )}
          {sinReglaContableFilas > 0 && (
            <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[12px] text-info-700">
              Se omitieron <b>{sinReglaContableFilas}</b> {sinReglaContableFilas === 1 ? "fila contable" : "filas contables"} porque no tienen una regla activa del prevalidador para {moduloEnMinuscula}: sin ella no se sabe si la cuenta es del módulo.
            </div>
          )}
        </div>
      )}

      {marcando && (
        <ModalMarca
          moduloLabel={moduloLabel}
          fila={marcando.fila}
          marca={marcando.marca}
          hijos={hijosDe(marcando.fila.cuenta4)}
          hijosSinCuenta={marcando.fila.cuenta4 === CLAVE_SIN_CUENTA ? hijosSinCuenta : undefined}
          descripcionDeClasificador={descripcionDeClasificador}
          encabezadoId={encabezadoId}
          marcasCompartibles={marcando.marca ? [] : marcasCompartiblesPara(marcando.fila)}
          onClose={() => setMarcando(null)}
          onGuardado={() => {
            setMarcando(null);
            router.refresh();
          }}
        />
      )}
      {editandoCompartida && (
        <ModalMontoCompartido
          numero={editandoCompartida.numero}
          fila={editandoCompartida.fila}
          montoActual={editandoCompartida.monto}
          encabezadoId={encabezadoId}
          onClose={() => setEditandoCompartida(null)}
          onGuardado={() => {
            setEditandoCompartida(null);
            router.refresh();
          }}
        />
      )}
      {eligiendoDestino && (
        <ModalElegirRenglonMarca
          origen={eligiendoDestino.origen}
          destinos={eligiendoDestino.destinos}
          onClose={() => setEligiendoDestino(null)}
          onElegir={(fila) => {
            setPasando({ origen: eligiendoDestino.origen, fila });
            setEligiendoDestino(null);
          }}
        />
      )}
      {pasando && (
        <ModalMarca
          moduloLabel={moduloLabel}
          fila={pasando.fila}
          origen={pasando.origen}
          hijos={hijosDe(pasando.fila.cuenta4)}
          descripcionDeClasificador={descripcionDeClasificador}
          encabezadoId={encabezadoId}
          onClose={() => setPasando(null)}
          onGuardado={() => {
            setPasando(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

// ===== Nómina: vista por subcuenta PUC (D6) y control de deducciones (D1) =====

const ETIQUETA_ESTADO_SUB: Record<string, string> = { cuadra: "Cuadra", descuadre: "Diferencia", solo_contable: "Solo contabilidad", solo_modulo: "Solo nómina" };

/**
 * Cuentas SOLO VISIBLES de Nómina (1/Oct/2026): su saldo final contra lo que el archivo les asigna, al
 * final del cruce y cerradas al entrar. No suman a los totales de la cédula, no llevan marca y no
 * pesan en el cierre; la diferencia se muestra solo como referencia.
 */
function CuentasSoloVisiblesCard({ resumen, detalle, moduloLabel }: { resumen: ResumenCruceContable; detalle: Record<string, HijoContableCruce[]>; moduloLabel: string }) {
  const [abierto, setAbierto] = useState(false);
  const [expandidas, setExpandidas] = useState<Set<string>>(() => new Set());
  const alternar = (clave: string) => setExpandidas((p) => { const n = new Set(p); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });
  return (
    <Card className="p-0">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-ink-50/60"
      >
        <Icon name={chevronDivulgacion(abierto)} size={13} className="shrink-0 text-ink-400" />
        <span className="text-[12.5px] font-semibold text-ink-800">Cuentas solo visibles</span>
        <span className="text-[11.5px] text-ink-500">{resumen.filas.length} · no cuentan para la conciliación</span>
        <span className="ml-auto whitespace-nowrap text-[11.5px] tabular-nums text-ink-500">
          Contabilidad {fmtContable(resumen.totales.contable)} · {ladoModuloCruce(moduloLabel)} {fmtContable(resumen.totales.inventario)}
        </span>
      </button>
      {abierto && (
        <div className="border-t border-ink-100">
          <p className="px-3 py-2 text-[11px] text-ink-500">
            Se ven para consulta, con su saldo final y lo que el archivo les asigna. No suman a los totales de la cédula, no llevan
            marca y no pesan en el cierre. Se administran en Filtros de cuentas.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-ink-50 text-left text-ink-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Cuenta</th>
                  <th className="px-3 py-2 text-right font-semibold">Contabilidad</th>
                  <th className="px-3 py-2 text-right font-semibold">{ladoModuloCruce(moduloLabel)}</th>
                  <th className="px-3 py-2 text-right font-semibold">Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {resumen.filas.map((f) => {
                  const hijos = detalle[f.cuenta4] ?? [];
                  const expandida = expandidas.has(f.cuenta4);
                  return (
                    <Fragment key={f.cuenta4}>
                      <tr className="border-t border-ink-100">
                        <td className="px-3 py-2 text-ink-800">
                          <div className="flex items-center gap-1.5">
                            {hijos.length > 0 ? (
                              <button type="button" onClick={() => alternar(f.cuenta4)} aria-expanded={expandida} className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700" title="Ver las cuentas del cliente">
                                <Icon name={chevronDivulgacion(expandida)} size={13} />
                              </button>
                            ) : (
                              <span className="inline-block w-[17px]" />
                            )}
                            <span className="min-w-0 break-words">{etiquetaFilaCruce(f)}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{fmtContable(f.contable)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{fmtContable(f.inventario)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-500">{fmtContable(f.diferencia)}</td>
                      </tr>
                      {expandida && hijos.map((h) => (
                        <tr key={h.cuenta8} className="bg-paper text-[11.5px] text-ink-600">
                          <td className="py-1 pl-10 pr-3"><span className="tabular-nums">{h.cuenta8}</span> {h.nombre}</td>
                          <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{fmtContable(h.valor)}</td>
                          <td colSpan={2} />
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}

type FilaSubcuentaNominaVm = NonNullable<ResultadoCruceNomina["vistaSubcuenta"]>["filas"][number];

/** Vista por subcuenta PUC del gasto de personal sumando clases: el papel del auditor. */
function VistaSubcuentaNominaCard({ vista, moduloLabel }: { vista: NonNullable<ResultadoCruceNomina["vistaSubcuenta"]>; moduloLabel: string }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(() => new Set());
  // Filtros y orden por columna: la tabla está entera aquí, se resuelve en el navegador.
  const [filtros, setFiltros] = useState<FiltrosCruce>({});
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const ordenarPor = (columna: string) => setOrden((actual) => alternarOrden(actual, columna));
  const columnasFiltro = {
    subcuenta: { texto: (f: FilaSubcuentaNominaVm) => `${f.subcuenta} ${f.etiqueta}` },
    contable: { numero: (f: FilaSubcuentaNominaVm) => f.contable },
    modulo: { numero: (f: FilaSubcuentaNominaVm) => f.modulo },
    diferencia: { numero: (f: FilaSubcuentaNominaVm) => f.diferencia },
    estado: { texto: (f: FilaSubcuentaNominaVm) => ETIQUETA_ESTADO_SUB[f.estado] ?? f.estado },
  };
  const hayFiltros = hayFiltrosCruce(filtros);
  const valorColumna = (f: FilaSubcuentaNominaVm, columna: string) =>
    columna === "subcuenta" ? `${f.subcuenta} ${f.etiqueta}`
      : columna === "estado" ? ETIQUETA_ESTADO_SUB[f.estado] ?? f.estado
        : columna === "contable" ? f.contable
          : columna === "modulo" ? f.modulo
            : f.diferencia;
  const filasVista = ordenarFilas(
    filtrarFilasCruce(vista.filas, columnasFiltro, filtros),
    orden,
    valorColumna,
    (columna) => columna === "contable" || columna === "modulo" || columna === "diferencia",
  );
  const totalesVista = hayFiltros
    ? filasVista.reduce((acc, f) => ({ contable: acc.contable + f.contable, modulo: acc.modulo + f.modulo, diferencia: acc.diferencia + f.diferencia }), { contable: 0, modulo: 0, diferencia: 0 })
    : vista.totales;
  const alternar = (sub: string) => setAbiertas((p) => { const n = new Set(p); if (n.has(sub)) n.delete(sub); else n.add(sub); return n; });
  // Las subcuentas solo visibles van al final, cerradas al entrar y fuera de los totales.
  const [verVisibles, setVerVisibles] = useState(false);
  const filasVisibles = vista.filasVisibles ?? [];
  const renglones = (lista: readonly FilaSubcuentaNominaVm[], soloVisible: boolean) => lista.map((f) => {
    const abierta = abiertas.has(f.subcuenta);
    return (
      <Fragment key={f.subcuenta}>
        <tr className="border-t border-ink-100">
          <td className="px-3 py-2 font-medium text-ink-800">
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => alternar(f.subcuenta)} aria-expanded={abierta} className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700" title="Ver cuentas y conceptos">
                <Icon name={chevronDivulgacion(abierta)} size={13} />
              </button>
              <span className="tabular-nums">{f.subcuenta}</span> {f.etiqueta}
            </div>
          </td>
          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{fmtContable(f.contable)}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{fmtContable(f.modulo)}</td>
          <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${soloVisible ? "text-ink-500" : `font-semibold ${f.cuadra ? "text-ok-700" : "text-err-700"}`}`}>{fmtContable(f.diferencia)}</td>
          <td className="px-3 py-2">
            {/* Solo se señalan las diferencias: el «!» la diferencia de saldos; la subcuenta que cuadra no lleva etiqueta. */}
            {soloVisible
              ? <Chip label="Solo visible" tone="ink" />
              : f.estado === "descuadre"
                ? <IconoDiferencia titulo="Diferencia entre la contabilidad y la nómina en esta subcuenta" />
                : f.estado !== "cuadra" && <Chip label={ETIQUETA_ESTADO_SUB[f.estado] ?? f.estado} tone="warn" />}
          </td>
        </tr>
        {abierta && (
          <tr className="border-t border-ink-100 bg-ink-50/60">
            <td colSpan={5} className="px-3 py-2.5">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-ink-600">Cuentas del cliente</div>
                  {f.cuentas.length === 0 ? <div className="text-[11px] text-ink-400">Ninguna en el balance.</div> : f.cuentas.map((c) => (
                    <div key={c.cuenta8} className="flex justify-between gap-2 text-[11.5px] text-ink-700"><span className="min-w-0"><span className="tabular-nums">{c.cuenta8}</span> {c.nombre} <span className="text-ink-400">· clase {c.clase}</span></span><span className="shrink-0 whitespace-nowrap tabular-nums">{fmtContable(c.valor)}</span></div>
                  ))}
                </div>
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-ink-600">Conceptos del módulo</div>
                  {f.conceptos.length === 0 ? <div className="text-[11px] text-ink-400">Ningún concepto con esta subcuenta.</div> : f.conceptos.map((c) => (
                    <div key={c.clasificador} className="flex justify-between gap-2 text-[11.5px] text-ink-700"><span className="min-w-0"><span className="tabular-nums">{c.codigo}</span>{c.agrupador ? <span className="text-ink-400"> · {c.agrupador}</span> : null} {c.descripcion ?? ""}</span><span className="shrink-0 whitespace-nowrap tabular-nums">{fmtContable(c.total)}</span></div>
                  ))}
                </div>
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  });
  return (
    <Card className="p-0">
      <div className="border-b border-ink-100 px-3 py-2">
        <div className="text-[12.5px] font-semibold text-ink-800">
          Cruce por subcuenta · cuentas del CLIENTE (sin homologar) · balance vs {ladoModuloCruce(moduloLabel).toLocaleLowerCase("es")}
        </div>
        <div className="my-1.5 rounded-md border border-blue-100 bg-blue-50 px-2.5 py-1.5 text-[11.5px] text-blue-800">
          <b>Solo consulta:</b> las diferencias de esta vista son informativas, no impiden cerrar ni hay que resolverlas aquí. La conciliación oficial es la del Cruce contable. Aquí <b>no interviene el plan Russell</b>: se comparan los saldos del balance en las cuentas del cliente, tal como él las lleva, contra los conceptos del archivo que traen la cuenta del cliente.
        </div>
        <p className="text-[11px] text-ink-500">
          Los dos lados son cuentas del CLIENTE, agrupadas por los dígitos 5 y 6 de su código (06 sueldos, 15 horas extras, 27 auxilio de transporte…), sumando administración, ventas y producción: contabilidad = Σ de las cuentas del cliente del BALANCE con esa subcuenta; {ladoModuloCruce(moduloLabel).toLocaleLowerCase("es")} = Σ de los conceptos del MÓDULO cuya cuenta del cliente tiene esa subcuenta. Un concepto sin cuenta del cliente no entra: se lista al pie. No es el plan Russell, por eso aquí se ven subcuentas que él reúne en «95 otros». Cuadra sin regla de clase; no decide el cierre.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead className="bg-ink-50 text-left text-ink-500">
            <tr>
              <th className="px-3 py-2 font-semibold">
                <EncabezadoOrdenable etiqueta="Subcuenta" columna="subcuenta" orden={orden} onOrdenar={ordenarPor} />
              </th>
              <th className="px-3 py-2 text-right font-semibold">
                <EncabezadoOrdenable etiqueta="Contabilidad" columna="contable" orden={orden} onOrdenar={ordenarPor} numerica />
              </th>
              <th className="px-3 py-2 text-right font-semibold">
                <EncabezadoOrdenable etiqueta={ladoModuloCruce(moduloLabel)} columna="modulo" orden={orden} onOrdenar={ordenarPor} numerica />
              </th>
              <th className="px-3 py-2 text-right font-semibold">
                <EncabezadoOrdenable etiqueta="Diferencia" columna="diferencia" orden={orden} onOrdenar={ordenarPor} numerica />
              </th>
              <th className="px-3 py-2 font-semibold">
                <EncabezadoOrdenable etiqueta="Estado" columna="estado" orden={orden} onOrdenar={ordenarPor} />
              </th>
            </tr>
            <tr className="bg-ink-50">
              {(["subcuenta", "contable", "modulo", "diferencia", "estado"] as const).map((columna) => (
                <th key={columna} className="px-1.5 pb-2 font-normal">
                  <FiltroColumnaCruce
                    etiqueta={columna}
                    valor={filtros[columna]}
                    numerico={columna !== "subcuenta" && columna !== "estado"}
                    onChange={(v) => setFiltros((p) => ({ ...p, [columna]: v }))}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{renglones(filasVista, false)}</tbody>
          <tfoot>
            <tr className="border-t-2 border-ink-200 bg-ink-50 font-semibold text-ink-800">
              <td className="px-3 py-2">{hayFiltros ? `Totales · ${filasVista.length} de ${vista.filas.length}` : "Totales"}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(totalesVista.contable)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(totalesVista.modulo)}</td>
              <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${Math.abs(totalesVista.diferencia) <= 0.01 ? "text-ok-700" : "text-err-700"}`}>{fmtContable(totalesVista.diferencia)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {filasVisibles.length > 0 && (
        <div className="border-t border-ink-100">
          <button
            type="button"
            onClick={() => setVerVisibles((v) => !v)}
            aria-expanded={verVisibles}
            className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-ink-50/60"
          >
            <Icon name={chevronDivulgacion(verVisibles)} size={13} className="shrink-0 text-ink-400" />
            <span className="text-[12px] font-semibold text-ink-700">Subcuentas solo visibles</span>
            <span className="text-[11.5px] text-ink-500">{filasVisibles.length} · no cuentan en los totales</span>
            <span className="ml-auto whitespace-nowrap text-[11.5px] tabular-nums text-ink-500">
              Contabilidad {fmtContable(vista.totalesVisibles?.contable ?? 0)} · {ladoModuloCruce(moduloLabel)} {fmtContable(vista.totalesVisibles?.modulo ?? 0)}
            </span>
          </button>
          {verVisibles && (
            <div className="overflow-x-auto border-t border-ink-100">
              <table className="w-full text-[12.5px]">
                <tbody>{renglones(filasVisibles, true)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {vista.sinSubcuenta.length > 0 && (
        <div className="border-t border-ink-100 px-3 py-2 text-[11.5px] text-warn-700">
          Sin cuenta del cliente que diga su subcuenta (no entran a esta vista; sí cruzan en la cédula): {vista.sinSubcuenta.map((c) => `${c.codigo}${c.agrupador ? ` · ${c.agrupador}` : ""} (${fmtContable(c.total)})`).join("  ·  ")}.
        </div>
      )}
    </Card>
  );
}

/** Deducciones a pasivo/activo/ingreso: por cuenta del cliente contra el balance. Solo informa. */
/** Nómina · Novedades: validaciones propias del archivo y de la homologación. */
function NovedadesNominaPanel({ v }: { v: ValidacionesNomina }) {
  const ok = "rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12px] text-ok-700";
  return (
    <>
      <Card className="p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Homologación de conceptos</div>
        <div className="flex flex-col gap-2 text-[12px]">
          {v.sinCuenta.length === 0 ? <div className={ok}><IconoEnTexto name="check" />Todos los conceptos de gasto tienen cuenta Russell resuelta.</div> : (
            <div className="rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-warn-700">
              <b>{v.sinCuenta.length}</b> concepto(s) sin cuenta confirmada (suman en el renglón «Saldo del módulo sin cuenta» del cruce contable): {v.sinCuenta.slice(0, 12).map((c) => `${c.clasificador}${c.descripcion ? ` ${c.descripcion}` : ""} (${fmtContable(c.total)})`).join("  ·  ")}{v.sinCuenta.length > 12 ? " …" : ""}. Confírmalos en la pestaña Consolidado.
            </div>
          )}
          {v.multi.length > 0 && (
            <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-blue-800">
              <b>{v.multi.length}</b> concepto(s) cruzan contra varias cuentas: en el cruce contable van en un renglón agrupado contra la suma de ellas: {v.multi.slice(0, 12).map((c) => `${c.clasificador} → ${c.cuentas.join("/")}`).join("  ·  ")}{v.multi.length > 12 ? " …" : ""}.
            </div>
          )}
          {(v.cuentaArchivoPorEstructura ?? []).length > 0 && (
            <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-info-700">
              <b>{v.cuentaArchivoPorEstructura.length}</b> concepto(s) cruzan por una cuenta del archivo que el balance no tiene homologada: la cuenta Russell se derivó por su estructura PUC.{" "}
              {v.cuentaArchivoPorEstructura.slice(0, 12).map((c) => `${c.clasificador}${c.descripcion ? ` ${c.descripcion}` : ""}: ${c.cuentaCliente} → ${c.cuenta6} (${fmtContable(c.total)})`).join("  ·  ")}
              {v.cuentaArchivoPorEstructura.length > 12 ? " …" : ""}. Homológalas en el balance para que no dependan de la estructura.
            </div>
          )}
          {(v.memoriaDistinta ?? 0) > 0 && (
            <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-ink-700">
              <b>{v.memoriaDistinta}</b> concepto(s) tienen en la memoria del cliente otra cuenta que la del archivo: cruzan por la del archivo (el detalle está en cada renglón del Consolidado).
            </div>
          )}
          {v.control.conceptos > 0 && (
            <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-ink-700">
              <b>{v.control.conceptos}</b> concepto(s) de deducciones a pasivo/activo por <b>{fmtContable(v.control.total)}</b>: van al control de deducciones, no al gasto.
            </div>
          )}
          {v.meses.length > 0 && <div className="text-[11.5px] text-ink-500">Meses en el detalle: {v.meses.join(", ")}.</div>}
        </div>
      </Card>
      <Card className="p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Neto por fila (devengo − deducción)</div>
        {v.netos.length === 0 ? <div className={ok}><IconoEnTexto name="check" />En las filas que traen devengo, deducción y neto, el neto cuadra.</div> : (
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className="bg-ink-50 text-left text-ink-500"><tr><th className="px-2.5 py-1.5 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th><th className="px-2.5 py-1.5 font-semibold">Cédula</th><th className="px-2.5 py-1.5 text-right font-semibold">Devengo</th><th className="px-2.5 py-1.5 text-right font-semibold">Deducción</th><th className="px-2.5 py-1.5 text-right font-semibold">Neto</th><th className="px-2.5 py-1.5 text-right font-semibold">Esperado</th></tr></thead>
              <tbody>
                {v.netos.slice(0, 200).map((n) => (
                  <tr key={n.filaNum} className="border-t border-ink-100">
                    <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-500">{n.filaNum}</td>
                    <td className="px-2.5 py-1.5 text-ink-700">{n.cedula ?? "—"}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">{fmtContable(n.devengo)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">{fmtContable(n.deduccion)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums font-semibold text-err-700">{fmtContable(n.neto)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-600">{fmtContable(n.esperado)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card className="p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Cédulas con varios nombres</div>
        {v.cedulas.length === 0 ? <div className={ok}><IconoEnTexto name="check" />Cada cédula aparece con un solo nombre.</div> : (
          <div className="flex flex-col gap-1.5 rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-[12px] text-warn-700">
            <span className="font-semibold"><IconoEnTexto name="warn" />{v.cedulas.length} cédula(s) con más de un nombre de empleado: para cerrar la conciliación, explícalas en el comentario de la alerta «Cédula con varios nombres».</span>
            <ul className="ml-4 list-disc">
              {v.cedulas.slice(0, 50).map((c) => <li key={c.cedula}><b className="tabular-nums">{c.cedula}</b>: {c.nombres.join(" / ")} ({c.filas.toLocaleString("es-CO")} filas)</li>)}
            </ul>
            {v.cedulas.length > 50 && <span>… y {v.cedulas.length - 50} más.</span>}
          </div>
        )}
      </Card>
    </>
  );
}

/** Cuánto del descuadre está explicado por marcas y cuánto sigue pendiente. */
/**
 * Conciliación EN FIRME: botón «Cerrar conciliación» (senior/gerente asignado) cuando el
 * cruce cuadra o todas sus diferencias tienen marca; una vez cerrada, el banner con
 * quién y cuándo, y la acción «Desbloquear» con justificación obligatoria.
 */
function ConciliacionEnFirmePanel({
  conciliacion,
  encabezadoId,
  moduloLabel,
}: {
  conciliacion: CierreConciliacionVm;
  encabezadoId: number;
  moduloLabel: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmarCierre, setConfirmarCierre] = useState(false);
  const [desbloqueando, setDesbloqueando] = useState(false);
  const [justificacion, setJustificacion] = useState("");
  const { cierre, puedeCerrar, puedeDesbloquear, motivoNoCerrable } = conciliacion;
  const enFirme = cierre?.enFirme === true;

  const cerrar = () => {
    start(async () => {
      const r = await cerrarConciliacionModulo({ encabezadoId, balanceId: conciliacion.balanceId ?? undefined });
      if (r.ok) {
        notifySuccess(r.message ?? "Conciliación en firme.");
        setConfirmarCierre(false);
      } else notifyError(r.message ?? "No se pudo cerrar la conciliación.");
      router.refresh();
    });
  };
  const desbloquear = () => {
    if (!cierre) return;
    start(async () => {
      const r = await desbloquearConciliacion({ cierreId: cierre.id, justificacion });
      if (r.ok) {
        notifySuccess(r.message ?? "Conciliación desbloqueada.");
        setDesbloqueando(false);
        setJustificacion("");
      } else notifyError(r.message ?? "No se pudo desbloquear la conciliación.");
      router.refresh();
    });
  };

  if (enFirme && cierre) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-md border border-navy-300 bg-navy-50 px-3 py-2 text-[12px] text-ink-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-semibold text-navy-700"><Icon name="check" size={13} /> Conciliación en firme</span>
          <span>cerró <b>{cierre.cerradoPor}</b> · {cierre.cerradoEn}</span>
          <span className="text-ink-500">
            {cierre.cuentasBloqueadas} cuenta(s) del balance <b className="text-ink-700">{cierre.balancePeriodo}</b> bloqueada(s) · cargue #{cierre.moduloDatoEncabezadoId}
          </span>
          <Link href={`/balance/${cierre.balanceEncabezadoId}`} className="font-semibold text-blue-600 hover:underline">Ver balance →</Link>
          {cierre.insumos && <span className="basis-full text-[11.5px] text-ink-500">{cierre.insumos}</span>}
        </div>
        {puedeDesbloquear && (
          <button
            type="button"
            onClick={() => setDesbloqueando(true)}
            className="inline-flex items-center gap-1 rounded-md border border-warn-500 bg-white px-2.5 py-1 text-[12px] font-semibold text-warn-700 hover:bg-warn-100"
          >
            Desbloquear
          </button>
        )}
        <Modal
          open={desbloqueando}
          onClose={() => setDesbloqueando(false)}
          title={`Desbloquear conciliación · ${moduloLabel} · ${cierre.balancePeriodo}`}
          footer={
            <button
              type="button"
              onClick={desbloquear}
              disabled={pending || justificacion.trim().length < MIN_JUSTIFICACION_DESBLOQUEO}
              className="inline-flex items-center gap-1.5 rounded-md bg-warn-500 px-3 py-2 text-[12.5px] font-semibold text-navy-800 hover:bg-warn-400 disabled:opacity-60"
            >
              {pending ? "Desbloqueando…" : "Desbloquear conciliación"}
            </button>
          }
        >
          <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
            <p>
              Al desbloquear, las <b>{cierre.cuentasBloqueadas}</b> cuenta(s) del balance <b>{cierre.balancePeriodo}</b> vuelven a ser editables: se podrá cargar o cerrar un balance con la misma fecha fin que cambie su saldo final y cambiar su homologación. La justificación queda en la bitácora de auditoría.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-semibold text-ink-600">Justificación (obligatoria, mínimo {MIN_JUSTIFICACION_DESBLOQUEO} caracteres)</span>
              <textarea
                value={justificacion}
                onChange={(e) => setJustificacion(e.target.value.slice(0, MAX_JUSTIFICACION_DESBLOQUEO))}
                rows={4}
                autoFocus
                placeholder="Por qué se reabre la conciliación (p. ej. el cliente envió un balance corregido)…"
                className="w-full rounded-md border border-ink-200 px-2.5 py-2 text-[12.5px] outline-none focus:border-blue-400"
              />
              <span className="text-right text-[10.5px] text-ink-400">{justificacion.length}/{MAX_JUSTIFICACION_DESBLOQUEO}</span>
            </label>
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-md border border-ink-150 bg-white px-3 py-2 text-[12px] text-ink-700">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-ink-800">Conciliación abierta</span>
        {cierre && !cierre.enFirme && (
          <span className="text-ink-500" title={cierre.justificacionDesbloqueo ?? undefined}>
            desbloqueó <b>{cierre.desbloqueadoPor ?? "—"}</b> · {cierre.desbloqueadoEn ?? "—"} (antes cerró {cierre.cerradoPor} · {cierre.cerradoEn})
          </span>
        )}
        {motivoNoCerrable ? (
          <span className="text-warn-700">{motivoNoCerrable}</span>
        ) : (
          <span className="text-ink-500">El cruce está listo para cerrarse en firme.</span>
        )}
      </div>
      {puedeCerrar && (
        <button
          type="button"
          onClick={() => setConfirmarCierre(true)}
          disabled={!!motivoNoCerrable}
          title={motivoNoCerrable ?? "Cerrar la conciliación y bloquear las cuentas del módulo en el balance"}
          className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Icon name="check" size={13} /> Cerrar conciliación
        </button>
      )}
      <Modal
        open={confirmarCierre}
        onClose={() => setConfirmarCierre(false)}
        title={`Cerrar conciliación · ${moduloLabel}`}
        footer={
          <button
            type="button"
            onClick={cerrar}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
          >
            {pending ? "Cerrando…" : "Cerrar en firme"}
          </button>
        }
      >
        <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
          <p>
            Quedará <b>en firme</b> el <b>saldo final</b> de las cuentas del balance homologadas a las cuentas del prevalidador de <b>{moduloLabel}</b>, a las cuentas que concilia (también las solo visibles) y a las que se agregaron solo para este período: no se podrá cargar ni cerrar un balance con la misma fecha fin que cambie ese saldo, aunque sea de otro período, ni cambiar su homologación.
          </p>
          <p>
            Este cargue quedará de <b>solo lectura</b>: no se podrán cambiar sus cuentas del Consolidado, marcas ni emparejamientos, cargar otro archivo o versión del período, ni eliminarlo. Lo que se cambie desde otro mes en la memoria del cliente tampoco lo alterará: se guarda una copia de lo conciliado.
          </p>
          <p className="text-ink-500">Solo el senior o gerente asignado al cliente podrá desbloquearla, con una justificación que queda en la bitácora.</p>
        </div>
      </Modal>
    </div>
  );
}

/** El aviso de marcas de la cédula: el mismo de todos los cruces (módulos e impuestos). */
function ResumenMarcasBanner({ resumen, tolerancia }: { resumen: ResumenMarcas; tolerancia: number | null }) {
  return <AvisoMarcas resumen={avisoDesdeResumenMarcas(resumen)} desde={tolerancia} />;
}

/** La marca de una fila de la cédula: número (enlace a su observación) o botón para crearla. */
/**
 * CÉDULA DE ACTIVOS FIJOS: un renglón por grupo de activo con tres columnas por lado —costo,
 * depreciación acumulada y neto—, que es como se lee el papel de trabajo. La depreciación del
 * balance se pinta en negativo (es crédito) y la del módulo en positivo, igual que en la cédula
 * que trae el auditor; las dos vienen en magnitud y el NETO es el que concilia y lleva la marca.
 *
 * Va aparte de la tabla genérica porque allí cada fila agrupada abre un renglón por cuenta con su
 * saldo, y aquí la fila ya es el neto de dos cuentas: mezclar las dos lecturas confundiría.
 */
function TablaCedulaActivos({
  filas,
  encabezado,
  filtros,
  onFiltro,
  moduloLabel,
  periodo,
  cuentasPeriodo,
  expandidas,
  onAlternarFila,
  hijosDe,
  descripcionDeClasificador,
  puedeEditar,
  comentarios,
  encabezadoId,
  onMarcar,
  onExclusiones,
  totales,
  toleranciaDetalle,
}: {
  filas: readonly FilaCruceMarcada[];
  encabezado: (label: string, columna: ColumnaCruceContable, alineacion: "left" | "right", title: string) => ReactNode;
  filtros: FiltrosCruce;
  onFiltro: (columna: string, valor: string) => void;
  moduloLabel: string;
  periodo: string;
  cuentasPeriodo: ReadonlySet<string>;
  expandidas: ReadonlySet<string>;
  onAlternarFila: (clave: string) => void;
  hijosDe: (clave: string) => HijoContableCruce[];
  descripcionDeClasificador: (clasificador: string) => string | null;
  puedeEditar: boolean;
  comentarios: Record<string, number>;
  encabezadoId: number;
  /** Agregar una marca nueva al renglón. */
  onMarcar: (fila: FilaCruceMarcada) => void;
  /** Editar las cuentas no modulares del renglón (en la marca que las guarda). */
  onExclusiones: (fila: FilaCruceMarcada) => void;
  totales: ResumenCruceContable["totales"];
  /** Desde qué diferencia del costo o la depreciación (con el neto cuadrado) se exige marca. */
  toleranciaDetalle: number | null;
}) {
  const totalesColumnas = totalesColumnasActivos(filas);
  // Cada columna lleva su propia diferencia: se muestra bajo el lado del módulo cuando no cuadra.
  const difColumna = (cifras: ColumnaCifrasCruce | undefined) =>
    cifras && !cifras.cuadra ? (
      <div className="text-[10.5px] font-medium text-err-700" title="Diferencia de esta columna: el neto es el que concilia.">
        dif. {fmtContable(cifras.diferencia)}
      </div>
    ) : null;

  const COLUMNAS: { clave: string; etiqueta: string }[] = [
    { clave: "cuenta", etiqueta: "Cuenta" },
    { clave: "costoContable", etiqueta: "costo" },
    { clave: "depContable", etiqueta: "depreciación" },
    { clave: "contable", etiqueta: "neto" },
    { clave: "costoModulo", etiqueta: "costo" },
    { clave: "depModulo", etiqueta: "depreciación" },
    { clave: "modulo", etiqueta: "neto" },
    { clave: "diferencia", etiqueta: "diferencia" },
  ];

  return (
    <table className="tabla-encabezado-fijo w-full text-[12.5px]">
      <thead className="bg-ink-50 text-left text-ink-500">
        <tr>
          <th rowSpan={2} className="min-w-[14rem] px-3 py-2 align-bottom font-semibold">
            {encabezado("Cuenta", "cuenta", "left", "Ordenar por cuenta.")}
          </th>
          <th colSpan={3} className="border-x border-ink-200 px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-600">
            Saldo según contabilidad
          </th>
          <th colSpan={3} className="border-r border-ink-200 px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-600">
            Saldo según {ladoModuloCruce(moduloLabel).toLocaleLowerCase("es")}
          </th>
          <th rowSpan={2} className="px-3 py-2 text-right align-bottom font-semibold">
            <span className="inline-flex items-center justify-end gap-1.5">{encabezado("Diferencia", "diferencia", "right", "Diferencia del NETO después de restar lo no modular: es la que se concilia y la que exige marca. Ordena por su tamaño, sin importar el signo.")}<RanuraDiferencia /></span>
          </th>
          <th rowSpan={2} className="w-px px-3 py-2 text-center align-bottom font-semibold" title="Marca de auditoría: el detalle está al pie, en observaciones.">
            Marca
          </th>
        </tr>
        <tr>
          <th className="border-l border-ink-200 px-3 py-2 text-right font-semibold">{encabezado("Costo", "costoContable", "right", "Saldo de la cuenta 15## del balance.")}</th>
          <th className="px-3 py-2 text-right font-semibold">{encabezado("Depreciación", "depContable", "right", "Saldo de la 1592## relacionada con el activo. Es crédito: se muestra en negativo.")}</th>
          <th className="border-r border-ink-200 px-3 py-2 text-right font-semibold">{encabezado("Neto", "contable", "right", "Costo menos depreciación, según el balance.")}</th>
          <th className="px-3 py-2 text-right font-semibold">{encabezado("Costo", "costoModulo", "right", `Costo según los archivos del ${ladoModuloCruce(moduloLabel).toLocaleLowerCase("es")}.`)}</th>
          <th className="px-3 py-2 text-right font-semibold">{encabezado("Depreciación", "depModulo", "right", `Depreciación según los archivos del ${ladoModuloCruce(moduloLabel).toLocaleLowerCase("es")}.`)}</th>
          <th className="border-r border-ink-200 px-3 py-2 text-right font-semibold">{encabezado("Neto", "modulo", "right", "Costo menos depreciación, según el módulo.")}</th>
        </tr>
        <tr className="bg-ink-50">
          {COLUMNAS.map((c) => (
            <th key={c.clave} className="px-1.5 pb-2 font-normal">
              <FiltroColumnaCruce
                etiqueta={c.etiqueta}
                valor={filtros[c.clave]}
                numerico={c.clave !== "cuenta"}
                onChange={(v) => onFiltro(c.clave, v)}
              />
            </th>
          ))}
          <th className="px-1.5 pb-2" />
        </tr>
      </thead>
      <tbody>
        {filas.length === 0 && (
          <tr>
            <td colSpan={9} className="px-3 py-6 text-center text-ink-400">Sin cuentas para cruzar en este período.</td>
          </tr>
        )}
        {filas.map((f) => {
          const sinCuenta = f.cuenta4 === CLAVE_SIN_CUENTA;
          const hijos = sinCuenta ? [] : hijosDe(f.cuenta4);
          const abierta = expandidas.has(f.cuenta4);
          const excluidas = new Set(hijos.filter((h) => h.noModular).map((h) => h.cuenta8));
          const col = f.columnas;
          const cuentasDep = col?.depreciacion.cuentas ?? [];
          const reclasificacion = hayReclasificacionEntreColumnas(f);
          return (
            <Fragment key={f.cuenta4}>
              <tr className="border-t border-ink-100">
                <td className="px-3 py-2 font-medium text-ink-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hijos.length > 0 || (f.detalleModulo?.length ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => onAlternarFila(f.cuenta4)}
                        aria-expanded={abierta}
                        title={abierta ? "Contraer el detalle" : "Ver de qué se compone este renglón"}
                        className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                      >
                        <Icon name={chevronDivulgacion(abierta)} size={13} />
                      </button>
                    ) : (
                      <span className="inline-block w-[18px]" />
                    )}
                    {sinCuenta ? NOMBRE_SIN_CUENTA : etiquetaRussell(f.cuenta4.split("+").join(" + "), f.nombre)}
                    {sinCuenta && <Chip label="Sin cuenta" tone="warn" />}
                    {f.cuentas && f.cuentas.length > 1 && (
                      <span title={`Agrupada: ${f.clasificadores?.join(", ") ?? "el clasificador"} está asignado a varias cuentas y se concilia contra la suma de ellas.`}>
                        <Chip label="Agrupada" tone="blue" />
                      </span>
                    )}
                    {[...cuentasDeClaveCruce(f.cuenta4), ...cuentasDep].some((c) => cuentasPeriodo.has(c)) && <ChipSoloPeriodo periodo={periodo} />}
                  </div>
                  {cuentasDep.length > 0 && (
                    <div className="pl-[22px] text-[11px] text-ink-400" title="Cuenta de depreciación relacionada con este grupo de activo.">
                      depreciación: {cuentasDep.join(" + ")}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap border-l border-ink-100 px-3 py-2 text-right tabular-nums text-ink-700">{fmtContable(col?.costo.contable ?? 0)}</td>
                {/* La depreciación es crédito: se presenta en negativo, como en la cédula del auditor. */}
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">
                  {(col?.depreciacion.contable ?? 0) === 0 ? <span className="text-ink-300">—</span> : fmtContable(-(col?.depreciacion.contable ?? 0))}
                </td>
                <td className="whitespace-nowrap border-r border-ink-100 px-3 py-2 text-right font-semibold tabular-nums text-ink-800">{fmtContable(f.contable)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">
                  {fmtContable(col?.costo.inventario ?? 0)}
                  {difColumna(col?.costo)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">
                  {(col?.depreciacion.inventario ?? 0) === 0 ? <span className="text-ink-300">—</span> : fmtContable(col?.depreciacion.inventario ?? 0)}
                  {difColumna(col?.depreciacion)}
                </td>
                <td className="whitespace-nowrap border-r border-ink-100 px-3 py-2 text-right font-semibold tabular-nums text-ink-800">{fmtContable(f.inventario)}</td>
                <td className="px-3 py-2 text-right align-middle">
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {f.estado === "solo_contable" && <Chip label={`Sin ${moduloLabel.toLocaleLowerCase("es")}`} tone="warn" />}
                    {f.estado === "solo_inventario" && !sinCuenta && <Chip label="Sin contabilidad" tone="warn" />}
                    {reclasificacion && (
                      <span
                        title={`El neto cuadra, pero el costo y la depreciación no: suele ser una reclasificación entre las dos columnas. ${
                          toleranciaDetalle != null
                            ? `Desde ${fmtContable(toleranciaDetalle)} de diferencia en una columna exige marca para cerrar; por debajo es opcional.`
                            : "No exige marca."
                        }`}
                      >
                        <Chip label="Revisar columnas" tone={f.requiereMarca ? "warn" : "info"} />
                      </span>
                    )}
                    {(f.noModular !== 0 || f.noModularModulo !== 0) && (
                      <span title={`No modular: ${fmtContable(f.noModularModulo - f.noModular)} de efecto en la diferencia. La diferencia sin ajustar es ${fmtContable(f.diferenciaBruta)}.`}>
                        <Chip label="Ajustada" tone="ink" />
                      </span>
                    )}
                    <span className={`whitespace-nowrap tabular-nums font-semibold ${f.cuadra ? "text-ok-700" : "text-err-700"}`}>{fmtContable(f.diferencia)}</span>
                    <RanuraDiferencia visible={f.estado === "descuadre"} exigeMarca={f.requiereMarca} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-center align-middle">
                  <CeldaMarca
                    fila={f}
                    encabezadoId={encabezadoId}
                    comentarios={comentarios[anclaCruce(f.cuenta4)] ?? 0}
                    puedeEditar={puedeEditar}
                    onMarcar={() => onMarcar(f)}
                  />
                </td>
              </tr>
              {abierta && (
                <tr className="border-t border-ink-100 bg-ink-50/60">
                  <td colSpan={9} className="px-3 py-2.5">
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-ink-600">Qué compone {etiquetaFilaCruce(f)}</span>
                        {puedeEditar && !sinCuenta && (
                          <button
                            type="button"
                            onClick={() => onExclusiones(f)}
                            className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11.5px] font-semibold text-ink-600 transition hover:border-navy-700 hover:text-navy-700"
                          >
                            <Icon name="edit" size={11} />
                            {excluidas.size > 0 ? "Editar cuentas no modulares" : "Marcar cuentas no modulares"}
                          </button>
                        )}
                      </div>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <ListaNoModulares hijos={hijos} seleccion={excluidas} />
                        <DetalleModuloFila
                          detalle={f.detalleModulo ?? []}
                          etiqueta={`${ladoModuloCruce(moduloLabel)} (archivos)`}
                          descripcionDe={descripcionDeClasificador}
                          excluidos={new Set(f.marcas.flatMap((m) => (m.clasificadoresNoModulares ?? []).map((c) => c.clasificador)))}
                        />
                      </div>
                      <p className="text-[11px] text-ink-500">
                        Las cuentas de depreciación del cliente se listan en negativo: así suman con el costo el neto de la izquierda.
                        {excluidas.size > 0 && " Lo tachado no hace parte de la conciliación: se resta de «Contabilidad» para calcular la diferencia ajustada."}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
      {filas.length > 0 && (
        <tfoot>
          <tr className="border-t-2 border-ink-200 bg-ink-50 font-semibold text-ink-800">
            <td className="px-3 py-2">Totales</td>
            <td className="whitespace-nowrap border-l border-ink-200 px-3 py-2 text-right tabular-nums">{fmtContable(totalesColumnas.costo.contable)}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(-totalesColumnas.depreciacion.contable)}</td>
            <td className="whitespace-nowrap border-r border-ink-200 px-3 py-2 text-right tabular-nums">{fmtContable(totales.contable)}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(totalesColumnas.costo.inventario)}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(totalesColumnas.depreciacion.inventario)}</td>
            <td className="whitespace-nowrap border-r border-ink-200 px-3 py-2 text-right tabular-nums">{fmtContable(totales.inventario)}</td>
            <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${Math.abs(totales.diferencia) <= 0.01 ? "text-ok-700" : "text-err-700"}`}><span className="inline-flex items-center justify-end gap-1.5">{fmtContable(totales.diferencia)}<RanuraDiferencia /></span></td>
            <td className="px-3 py-2" />
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function CeldaMarca({
  fila,
  encabezadoId,
  comentarios,
  puedeEditar,
  onMarcar,
}: {
  fila: FilaCruceMarcada;
  encabezadoId: number;
  comentarios: number;
  puedeEditar: boolean;
  onMarcar: () => void;
}) {
  const hilo = (
    <ComentarioAncla
      tipo="modulos_datos"
      entityId={encabezadoId}
      anchor={anclaCruce(fila.cuenta4)}
      titulo={etiquetaFilaCruce(fila)}
      count={comentarios}
    />
  );

  // Cuenta que cuadra y nunca se marcó: nada que explicar.
  if (!fila.admiteMarca && fila.marcas.length === 0) {
    return <div className="flex items-center justify-center gap-1">{hilo}</div>;
  }

  // Un número por marca y «+» para agregar otra; dentro de la tolerancia la marca es opcional.
  return (
    <div className="flex items-center justify-center gap-1">
      <InsigniasMarcasRenglon
        renglon={fila}
        diferencia={fila.porExplicar + fila.explicado}
        requiereMarca={fila.requiereMarca}
        admiteMarca={fila.admiteMarca}
        puedeEditar={puedeEditar}
        onAgregar={onMarcar}
      />
      {hilo}
    </div>
  );
}

/**
 * La zona de observaciones: el detalle numerado de cada marca, como las notas al pie de
 * una cédula. Aquí —y no en la tabla— viven la explicación, la referencia al anexo del
 * papel de trabajo y los soportes adjuntos.
 */
function ObservacionesMarcas({
  observaciones,
  referencias,
  encabezadoId,
  comentarios,
  puedeEditar,
  ocupado,
  dimensionPropia,
  onQuitarHuerfana,
  onEditarHuerfana,
  puedeEditarHuerfana,
  onEditar,
  onQuitar,
  relacionesTerceros = [],
  onIrTerceros,
  renglonDe,
  onEditarCompartida,
  onQuitarCompartida,
}: {
  observaciones: ObservacionDeMarca<FilaCruceMarcada>[];
  /** Las demás marcas del período (cruce por tercero, o sin renglón), citadas en su lugar. */
  referencias: ReferenciaMarcaVm[];
  encabezadoId: number;
  comentarios: Record<string, number>;
  puedeEditar: boolean;
  ocupado: boolean;
  /**
   * Retirar una marca del período que ya no tiene renglón en ninguna pestaña. Se ofrece en la
   * pestaña de SU dimensión: si no, sus cuentas no modulares quedaban tachadas para siempre,
   * sin dónde editarlas (Aceros Mapa: la marca de 410505 al agruparse con 417505).
   */
  dimensionPropia?: "cuenta4" | "tercero";
  onQuitarHuerfana?: (marca: ReferenciaMarcaVm) => void;
  /** Pasar una marca sin renglón al renglón que hoy contiene sus cuentas (solo si se puede). */
  onEditarHuerfana?: (marca: ReferenciaMarcaVm) => void;
  puedeEditarHuerfana?: (marca: ReferenciaMarcaVm) => boolean;
  onEditar: (observacion: ObservacionDeMarca<FilaCruceMarcada>) => void;
  onQuitar: (observacion: ObservacionDeMarca<FilaCruceMarcada>) => void;
  relacionesTerceros?: RelacionMarcaTercerosVm[];
  onIrTerceros?: () => void;
  /** La fila del cruce de un renglón (para los renglones donde se comparte una marca). */
  renglonDe?: (cuenta4: string) => FilaCruceMarcada | null;
  onEditarCompartida?: (numero: number, fila: FilaCruceMarcada, monto: number) => void;
  onQuitarCompartida?: (numero: number, cuenta4: string) => void;
}) {
  const entradas = intercalarObservaciones(observaciones, (o) => o.marca.numero, referencias);
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-ink-100 px-3 py-2">
        <h3 className="min-w-0 text-[12.5px] font-semibold text-navy-800">Observaciones · marcas de auditoría</h3>
        {entradas.length > 0 && (
          <span className="text-[11px] text-ink-400">
            {entradas.length} {entradas.length === 1 ? "marca" : "marcas"} en este período
            {entradas.length > observaciones.length ? ` · ${observaciones.length} de este cruce` : ""}
          </span>
        )}
      </div>

      {entradas.length === 0 ? (
        <p className="px-3 py-5 text-center text-[12px] text-ink-400">
          Sin marcas todavía. Pon una marca a una diferencia de la tabla y su detalle aparecerá aquí.
        </p>
      ) : (
        <ol className="divide-y divide-ink-100">
          {entradas.map((entrada) => entrada.tipo === "referencia" ? (
            <ReferenciaMarca
              key={`ref-${entrada.numero}`}
              referencia={entrada.marca}
              ocupado={ocupado}
              onQuitar={
                puedeEditar && onQuitarHuerfana && !entrada.marca.destino && entrada.marca.dimension === dimensionPropia
                  ? () => onQuitarHuerfana(entrada.marca)
                  : undefined
              }
              onEditar={
                puedeEditar && onEditarHuerfana && !entrada.marca.destino && entrada.marca.dimension === dimensionPropia
                  && (puedeEditarHuerfana?.(entrada.marca) ?? false)
                  ? () => onEditarHuerfana(entrada.marca)
                  : undefined
              }
            />
          ) : (
            <ObservacionMarca
              key={`marca-${entrada.item.marca.numero}`}
              fila={entrada.item.fila}
              marca={entrada.item.marca}
              encabezadoId={encabezadoId}
              comentarios={comentarios[anclaCruce(entrada.item.fila.cuenta4)] ?? 0}
              puedeEditar={puedeEditar}
              ocupado={ocupado}
              onEditar={() => onEditar(entrada.item)}
              onQuitar={() => onQuitar(entrada.item)}
              relacion={relacionesTerceros.find((r) => r.numero === entrada.item.marca.numero) ?? null}
              onIrTerceros={onIrTerceros}
              compartidas={(entrada.item.marca.compartidaEn ?? []).map((c) => ({ ...c, fila: renglonDe?.(c.renglon) ?? null }))}
              onEditarCompartida={onEditarCompartida ? (renglon) => {
                const fila = renglonDe?.(renglon);
                const compartida = entrada.item.marca.compartidaEn?.find((c) => c.renglon === renglon);
                if (fila && compartida) onEditarCompartida(entrada.item.marca.numero, fila, compartida.monto);
              } : undefined}
              onQuitarCompartida={onQuitarCompartida ? (renglon) => onQuitarCompartida(entrada.item.marca.numero, renglon) : undefined}
            />
          ))}
        </ol>
      )}
    </Card>
  );
}

/** Una nota al pie: marca, cuenta, detalle, anexo, soportes y quién la escribió. */
function ObservacionMarca({
  fila,
  marca,
  encabezadoId,
  comentarios,
  puedeEditar,
  ocupado,
  onEditar,
  onQuitar,
  relacion = null,
  onIrTerceros,
  compartidas = [],
  onEditarCompartida,
  onQuitarCompartida,
}: {
  fila: FilaCruceMarcada;
  marca: MarcaCruce;
  encabezadoId: number;
  comentarios: number;
  puedeEditar: boolean;
  ocupado: boolean;
  onEditar: () => void;
  onQuitar: () => void;
  /** Terceros del cruce por tercero relacionados con esta marca. */
  relacion?: RelacionMarcaTercerosVm | null;
  onIrTerceros?: () => void;
  /** Los otros renglones de la cédula donde se usa esta marca, con su fila si sigue en el cruce. */
  compartidas?: { renglon: string; monto: number; diferencia: number; fila: FilaCruceMarcada | null }[];
  onEditarCompartida?: (renglon: string) => void;
  onQuitarCompartida?: (renglon: string) => void;
}) {
  const pendiente = fila.desactualizada || compartidas.some((c) => c.fila?.desactualizada);
  return (
    <li id={anclaObservacionMarca(marca.numero)} className="flex gap-3 px-3 py-3 scroll-mt-24">
      <div className="pt-0.5">
        <InsigniaMarca
          numero={marca.numero}
          tono={pendiente ? "warn" : "ok"}
          titulo={`Marca ${marca.numero}`}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-semibold text-ink-800">{etiquetaFilaCruce(fila)}</span>
          <span className="text-[12px] font-semibold tabular-nums text-ink-700" title="Lo que explica esta marca">
            Explica {fmtContable(montoDeMarca(marca))}
          </span>
          <span className={`text-[11.5px] tabular-nums ${fila.cuadra ? "text-ok-700" : "text-err-700"}`} title="Diferencia del renglón">
            de {fmtContable(fila.porExplicar + fila.explicado)}
          </span>
          {fila.desactualizada && (
            <span title={`Las marcas de este renglón explican ${fmtContable(fila.explicado)}: faltan ${fmtContable(fila.porExplicar)}.`}>
              <Chip label={`Por explicar ${fmtContable(fila.porExplicar)}`} tone="warn" />
            </span>
          )}
          {!fila.admiteMarca && <Chip label="Ya cuadra" tone="ok" />}
          {fila.admiteMarca && !fila.requiereMarca && <Chip label="Dentro de la tolerancia · marca opcional" tone="ink" />}
        </div>

        {marca.compartidaDe != null && (
          <p className="text-[11.5px] text-ink-500">
            La marca se escribió en R - {marca.compartidaDe}, que ya no aparece en el cruce; aquí se lee en el renglón donde se usa.
          </p>
        )}
        {compartidas.length > 0 && (
          <div className="rounded-md border border-blue-100 bg-blue-50/60 px-2.5 py-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-navy-700">También explica</div>
            <ul className="mt-0.5 flex flex-col gap-0.5">
              {compartidas.map((c) => (
                <li key={c.renglon} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                  <span className="font-semibold text-ink-800">{c.fila ? etiquetaFilaCruce(c.fila) : `R - ${c.renglon} (ya no aparece en el cruce)`}</span>
                  <span className="tabular-nums text-ink-700">Explica {fmtContable(c.monto)}</span>
                  {c.fila && (
                    <span className={`text-[11.5px] tabular-nums ${c.fila.cuadra ? "text-ok-700" : "text-err-700"}`}>de {fmtContable(c.fila.porExplicar + c.fila.explicado)}</span>
                  )}
                  {c.fila?.desactualizada && <Chip label={`Por explicar ${fmtContable(c.fila.porExplicar)}`} tone="warn" />}
                  {puedeEditar && (
                    <span className="inline-flex items-center gap-0.5">
                      {c.fila && onEditarCompartida && (
                        <button
                          type="button"
                          onClick={() => onEditarCompartida(c.renglon)}
                          title="Cambiar lo que explica la marca en este renglón"
                          aria-label={`Cambiar lo que explica la marca en R - ${c.renglon}`}
                          className="rounded p-0.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                        >
                          <Icon name="edit" size={12} />
                        </button>
                      )}
                      {onQuitarCompartida && (
                        <button
                          type="button"
                          onClick={() => onQuitarCompartida(c.renglon)}
                          disabled={ocupado}
                          title="Quitar la marca de este renglón (la marca y sus demás renglones siguen)"
                          aria-label={`Quitar la marca de R - ${c.renglon}`}
                          className="rounded p-0.5 text-err-500 transition hover:bg-err-50 hover:text-err-700 disabled:opacity-60"
                        >
                          <Icon name="trash" size={12} />
                        </button>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-1 text-[11px] text-ink-500">
              Σ de la marca en {compartidas.length + 1} renglones:{" "}
              <b className="tabular-nums text-ink-700">{fmtContable(compartidas.reduce((s, c) => s + c.monto, montoDeMarca(marca)))}</b>
            </div>
          </div>
        )}

        <p className="whitespace-pre-wrap break-words text-[12px] text-ink-700">{marca.nota}</p>

        <ResumenNoModulares cuentas={marca.noModulares} />
        {relacion && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-600">
            <Icon name="link" size={11} className="text-navy-700" />
            Relacionada con <b>{relacion.terceros.length === 1 ? "1 tercero" : `${relacion.terceros.length} terceros`}</b> del cruce por tercero (Σ{" "}
            <b className="tabular-nums">{fmtContable(relacion.suma)}</b>).
            {onIrTerceros && (
              <button type="button" onClick={onIrTerceros} className="font-semibold text-blue-700 hover:underline">
                Ver en Cruce por tercero →
              </button>
            )}
          </p>
        )}
        <ResumenClasificadoresNoModulares
          clasificadores={marca.clasificadoresNoModulares ?? []}
          sinCuenta={fila.cuenta4 === CLAVE_SIN_CUENTA}
        />

        {marca.referenciaAnexo && (
          <p className="text-[11.5px] text-ink-600">
            <span className="font-semibold text-ink-500">Anexo:</span> {marca.referenciaAnexo}
          </p>
        )}

        <ListaSoportesMarca adjuntos={marca.adjuntos} />

        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-ink-400">
          <span>
            {marca.marcadoPor ? `${marca.marcadoPor} · ` : ""}
            {marca.marcadoEn}
          </span>
          <ComentarioAncla
            tipo="modulos_datos"
            entityId={encabezadoId}
            anchor={anclaCruce(fila.cuenta4)}
            titulo={etiquetaFilaCruce(fila)}
            count={comentarios}
          />
        </div>
      </div>

      {puedeEditar && (
        <div className="flex shrink-0 items-start gap-1">
          <button
            type="button"
            onClick={onEditar}
            title="Editar la marca"
            aria-label="Editar la marca"
            className="rounded p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
          >
            <Icon name="edit" size={13} />
          </button>
          <button
            type="button"
            onClick={onQuitar}
            disabled={ocupado}
            title={compartidas.length > 0 ? `Retirar la marca de sus ${compartidas.length + 1} renglones (se lleva sus soportes)` : "Retirar la marca (se lleva sus soportes)"}
            aria-label="Retirar la marca"
            className="rounded p-1 text-err-500 transition hover:bg-err-50 hover:text-err-700 disabled:opacity-60"
          >
            <Icon name="trash" size={13} />
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * Las cuentas de una marca sin renglón quedaron repartidas en varios renglones: se elige a cuál
 * pasa. Un renglón que ya tiene marcas también la recibe (cada una explica su monto).
 */
function ModalElegirRenglonMarca({
  origen,
  destinos,
  onClose,
  onElegir,
}: {
  origen: MarcaCruce;
  destinos: FilaCruceMarcada[];
  onClose: () => void;
  onElegir: (fila: FilaCruceMarcada) => void;
}) {
  const propias = new Set(origen.cuenta4.split("+"));
  return (
    <Modal open onClose={onClose} title={`¿A qué renglón pasa la ${etiquetaMarca(origen.numero).toLowerCase()}?`} size="lg">
      <div className="flex flex-col gap-2.5 text-[12.5px]">
        <p className="text-ink-600">
          La marca era de <b>{origen.cuenta4.split("+").map((c) => `R - ${c}`).join(" + ")}</b>. Hoy sus cuentas están en estos renglones del cruce:
        </p>
        <ul className="flex flex-col gap-1.5">
          {destinos.map((f) => (
            <li key={f.cuenta4} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink-150 px-3 py-2">
              <div className="min-w-0">
                <div className="break-words font-semibold text-ink-800">{etiquetaFilaCruce(f)}</div>
                <div className="text-[11px] text-ink-500">
                  Comparte {(f.cuentas ?? [f.cuenta4]).filter((c) => propias.has(c)).join(", ")} · diferencia{" "}
                  <span className="tabular-nums">{fmtContable(f.diferencia)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {f.marcas.length > 0 && (
                  <span className="text-[11px] text-ink-500">
                    Ya tiene {f.marcas.length === 1 ? `la ${etiquetaMarca(f.marcas[0].numero).toLowerCase()}` : `${f.marcas.length} marcas`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onElegir(f)}
                  className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600"
                >
                  Pasar aquí
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/** Una marca de la cédula que se puede usar también en otro renglón. */
type MarcaCompartible = { numero: number; renglon: string; nota: string; monto: number };

/** «Nueva marca» o «Usar una marca que ya existe» al marcar un renglón de la cédula. */
function SelectorModoMarca({ modo, onCambiar, cantidad }: { modo: "nueva" | "existente"; onCambiar: (modo: "nueva" | "existente") => void; cantidad: number }) {
  const opcion = (valor: "nueva" | "existente", etiqueta: string) => (
    <button
      type="button"
      aria-pressed={modo === valor}
      onClick={() => onCambiar(valor)}
      className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${modo === valor ? "border-navy-700 bg-navy-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"}`}
    >
      {etiqueta}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {opcion("nueva", "Nueva marca")}
      {opcion("existente", `Usar una marca que ya existe (${cantidad})`)}
    </div>
  );
}

/** Cambia lo que explica una marca compartida en uno de sus renglones (la nota se edita en su observación). */
function ModalMontoCompartido({
  numero,
  fila,
  montoActual,
  encabezadoId,
  onClose,
  onGuardado,
}: {
  numero: number;
  fila: FilaCruceMarcada;
  montoActual: number;
  encabezadoId: number;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const redondear2 = (v: number) => Math.round(v * 100) / 100 + 0;
  const cifra = redondear2(fila.porExplicar + fila.explicado);
  const otras = redondear2(fila.explicado - montoActual);
  const [texto, setTexto] = useState(textoMontoMarca(montoActual));
  const monto = leerMontoMarca(texto);
  const [guardando, startGuardar] = useTransition();
  const guardar = () => {
    if (monto == null || guardando) return;
    startGuardar(async () => {
      const r = await usarMarcaEnRenglon({ encabezadoId, numero, cuenta4: fila.cuenta4, monto });
      if (r.ok) {
        notifySuccess(r.message ?? "Monto actualizado.");
        onGuardado();
      } else {
        notifyError(r.message ?? "No se pudo cambiar el monto.");
      }
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`${etiquetaMarca(numero)} · ${etiquetaFilaCruce(fila)}`}
      footer={
        <button
          type="button"
          onClick={guardar}
          disabled={monto == null || guardando}
          className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {guardando ? "Guardando…" : "Guardar monto"}
        </button>
      }
    >
      <div className="flex flex-col gap-2.5">
        <p className="text-[12px] text-ink-600">
          La marca {numero} se usa también en este renglón. Aquí solo cambia lo que explica en él; la nota, la referencia y los soportes se
          editan en su observación.
        </p>
        <CampoMontoMarca texto={texto} onCambiar={setTexto} faltante={redondear2(cifra - otras)} cifra={cifra} otras={otras} />
      </div>
    </Modal>
  );
}

/**
 * Modal para poner una marca a una diferencia (o reescribir una del renglón), con el monto que
 * explica, y adjuntarle soportes. Un renglón puede llevar varias marcas. Al agregar, ofrece usar
 * una marca que ya existe en otro renglón de la cédula (una marca, varias diferencias).
 */
function ModalMarca({
  moduloLabel,
  fila,
  marca = null,
  origen,
  hijos,
  hijosSinCuenta,
  descripcionDeClasificador,
  encabezadoId,
  marcasCompartibles = [],
  onClose,
  onGuardado,
}: {
  moduloLabel: string;
  fila: FilaCruceMarcada;
  /** Marcas de la cédula que se pueden usar también en este renglón (solo al agregar). */
  marcasCompartibles?: MarcaCompartible[];
  /** La marca del renglón que se edita; null (o ausente) para agregar una nueva. */
  marca?: MarcaCruce | null;
  /**
   * Marca cuyo renglón ya no aparece y que se PASA a `fila`: el editor arranca con lo que ya
   * tenía (nota, anexo, monto, soportes) y al guardar queda anclada a este renglón con su mismo número.
   */
  origen?: MarcaCruce;
  hijos: HijoContableCruce[];
  /** Solo el renglón del saldo sin cuenta: lo que se excluye son clasificadores del lado módulo. */
  hijosSinCuenta?: HijoModuloSinCuenta[];
  /** Nombre legible de un concepto del archivo, para la lista de no contabilizados. */
  descripcionDeClasificador: (clasificador: string) => string | null;
  encabezadoId: number;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const ladoModulo = hijosSinCuenta != null;
  // La marca que se edita: una del renglón, o la que se está pasando a él.
  const marcaBase = origen ?? marca;
  const [nota, setNota] = useState(marcaBase?.nota ?? "");
  const [anexo, setAnexo] = useState(marcaBase?.referenciaAnexo ?? "");
  const [nuevos, setNuevos] = useState<File[]>([]);
  // Lo que restan las DEMÁS marcas del renglón: cuenta para la diferencia, pero no se vuelve a
  // elegir aquí (una cuenta o un concepto lo resta una sola marca).
  const marcaQueResta = new Map<string, number>();
  for (const m of fila.marcas) {
    if (m.numero === marcaBase?.numero) continue;
    for (const n of m.noModulares) marcaQueResta.set(n.cuenta8, m.numero);
    for (const c of m.clasificadoresNoModulares ?? []) marcaQueResta.set(c.clasificador, m.numero);
  }
  const propiasIniciales = hijosSinCuenta
    ? (marcaBase?.clasificadoresNoModulares ?? []).map((c) => c.clasificador).filter((c) => hijosSinCuenta.some((h) => h.clasificador === c))
    : (marcaBase?.noModulares ?? []).map((n) => n.cuenta8).filter((c) => hijos.some((h) => h.cuenta8 === c));
  // Tachadas por otra marca (también una sin renglón): se listan aparte y siguen restando.
  const otrasCuentas = hijosSinCuenta ? [] : hijos.filter((h) => h.noModular && !propiasIniciales.includes(h.cuenta8));
  const otrosSinCuenta = hijosSinCuenta ? hijosSinCuenta.filter((h) => h.noModular && !propiasIniciales.includes(h.clasificador)) : [];
  const hijosElegibles = hijos.filter((h) => !otrasCuentas.includes(h));
  const sinCuentaElegibles = hijosSinCuenta?.filter((h) => !otrosSinCuenta.includes(h));
  // Cuentas marcadas como no modulares por ESTA marca: se parte de las suyas.
  const [noModulares, setNoModulares] = useState<Set<string>>(() => new Set(propiasIniciales));
  const alternarNoModular = (cuenta8: string) =>
    setNoModulares((previas) => {
      const siguiente = new Set(previas);
      if (siguiente.has(cuenta8)) siguiente.delete(cuenta8);
      else siguiente.add(cuenta8);
      return siguiente;
    });
  const seleccionarTodasNoModulares = (claves: readonly string[], marcar: boolean) =>
    setNoModulares((previas) => conSeleccionMasiva(previas, claves, marcar));
  // Conceptos del archivo que la contabilidad no registra en esta cuenta: bajan el lado del módulo.
  const conceptos = ladoModulo ? [] : fila.detalleModulo ?? [];
  const otrosConceptos = conceptos.filter((c) => marcaQueResta.has(c.clasificador));
  const conceptosElegibles = conceptos.filter((c) => !marcaQueResta.has(c.clasificador));
  const conceptosIniciales = (marcaBase?.clasificadoresNoModulares ?? []).map((c) => c.clasificador).filter((c) => conceptosElegibles.some((x) => x.clasificador === c));
  const [noContabilizados, setNoContabilizados] = useState<Set<string>>(() => new Set(conceptosIniciales));
  const alternarNoContabilizado = (clasificador: string) =>
    setNoContabilizados((previos) => {
      const siguiente = new Set(previos);
      if (siguiente.has(clasificador)) siguiente.delete(clasificador);
      else siguiente.add(clasificador);
      return siguiente;
    });
  const seleccionarTodosNoContabilizados = (claves: readonly string[], marcar: boolean) =>
    setNoContabilizados((previos) => conSeleccionMasiva(previos, claves, marcar));
  // Vista previa en vivo: lo que el servidor recalculará al guardar, con lo que restan esta marca
  // y las demás del renglón. Del lado módulo (saldo sin cuenta) lo excluido se resta del módulo:
  // la diferencia SUBE.
  const totalNoContabilizado = conceptos.reduce((suma, c) => (noContabilizados.has(c.clasificador) ? suma + c.total : suma), 0)
    + otrosConceptos.reduce((suma, c) => suma + c.total, 0);
  const totalNoModular = hijosSinCuenta
    ? hijosSinCuenta.reduce((suma, h) => (noModulares.has(h.clasificador) ? suma + h.total : suma), 0) + otrosSinCuenta.reduce((suma, h) => suma + h.total, 0)
    : hijos.reduce((suma, h) => (noModulares.has(h.cuenta8) ? suma + h.valor : suma), 0) + otrasCuentas.reduce((suma, h) => suma + h.valor, 0);
  const efectoNoModular = ladoModulo ? totalNoModular : totalNoContabilizado - totalNoModular;
  const difAjustada = ladoModulo
    ? fila.contable - fila.noModular - (fila.inventario - totalNoModular)
    : fila.contable - totalNoModular - (fila.inventario - totalNoContabilizado);
  // La cifra que explican las marcas: la de hoy mientras no se cambie lo que se resta (en Activos
  // fijos puede ser la diferencia del costo); con otra selección, la diferencia ajustada.
  const mismaSeleccion = (actual: Set<string>, inicial: readonly string[]) => actual.size === inicial.length && inicial.every((c) => actual.has(c));
  const sinCambiosEnExclusiones = mismaSeleccion(noModulares, propiasIniciales) && mismaSeleccion(noContabilizados, conceptosIniciales);
  const cifra = Math.round((sinCambiosEnExclusiones ? fila.porExplicar + fila.explicado : difAjustada) * 100) / 100 + 0;
  const otras = Math.round((fila.explicado - (marca ? montoDeMarca(marca) : 0)) * 100) / 100 + 0;
  const faltante = Math.round((cifra - otras) * 100) / 100 + 0;
  // Una marca nueva propone lo que falta (y lo sigue mientras no se toque); al editar, su monto.
  const montoInicial = marca ? montoDeMarca(marca) : origen?.monto;
  const [montoTexto, setMontoTexto] = useState(montoInicial != null ? textoMontoMarca(montoInicial) : "");
  const [montoTocado, setMontoTocado] = useState(montoInicial != null);
  const textoMonto = montoTocado ? montoTexto : textoMontoMarca(faltante);
  const monto = leerMontoMarca(textoMonto);
  const [guardando, startGuardar] = useTransition();
  // «Usar una marca que ya existe»: esa marca explica también este renglón, con su monto aquí.
  const puedeUsarExistente = !marca && !origen && marcasCompartibles.length > 0;
  const [modo, setModo] = useState<"nueva" | "existente">("nueva");
  const [elegida, setElegida] = useState<number | null>(marcasCompartibles.length === 1 ? marcasCompartibles[0].numero : null);
  const cifraRenglon = Math.round((fila.porExplicar + fila.explicado) * 100) / 100 + 0;
  const [montoUsoTexto, setMontoUsoTexto] = useState(textoMontoMarca(fila.porExplicar));
  const montoUso = leerMontoMarca(montoUsoTexto);
  const usarExistente = () => {
    if (elegida == null || montoUso == null || guardando) return;
    startGuardar(async () => {
      const r = await usarMarcaEnRenglon({ encabezadoId, numero: elegida, cuenta4: fila.cuenta4, monto: montoUso });
      if (r.ok) {
        notifySuccess(r.message ?? "Marca aplicada a este renglón.");
        onGuardado();
      } else {
        notifyError(r.message ?? "No se pudo usar la marca en este renglón.");
      }
    });
  };
  const guardar = () => {
    const texto = nota.trim();
    if (!texto || monto == null || guardando) return;
    startGuardar(async () => {
      const datos = new FormData();
      datos.set("encabezadoId", String(encabezadoId));
      datos.set("cuenta4", fila.cuenta4);
      if (origen) datos.set("cuenta4Origen", origen.cuenta4);
      if (marcaBase) datos.set("numero", String(marcaBase.numero));
      datos.set("monto", String(monto));
      datos.set("nota", texto);
      datos.set("referenciaAnexo", anexo.trim());
      // La diferencia la recalcula el servidor sobre el cruce vigente; esto solo declara
      // qué cuentas quedan fuera de la conciliación.
      datos.set("noModulares", JSON.stringify([...noModulares]));
      if (!ladoModulo) datos.set("noContabilizados", JSON.stringify([...noContabilizados]));
      for (const archivo of nuevos) datos.append("soportes", archivo);

      const r = await guardarMarcaCruce(datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Marca guardada.");
        onGuardado();
      } else {
        notifyError(r.message ?? "No se pudo guardar la marca.");
      }
    });
  };

  const titulo = origen
    ? `Pasar la ${etiquetaMarca(origen.numero).toLowerCase()} · ${etiquetaFilaCruce(fila)}`
    : marca
      ? `${etiquetaMarca(marca.numero)} · ${etiquetaFilaCruce(fila)}`
      : `${fila.marcas.length > 0 ? "Otra marca" : "Nueva marca"} · ${etiquetaFilaCruce(fila)}`;
  // Al pasar la marca, sus cuentas no modulares que no están en este renglón vuelven a contar.
  const noModularesQueSeLiberan = origen
    ? origen.noModulares.filter((n) => !hijos.some((h) => h.cuenta8 === n.cuenta8))
    : [];
  // Igual con los conceptos no contabilizados: los que este renglón no trae vuelven a sumar.
  const noContabilizadosQueSeLiberan = origen
    ? (origen.clasificadoresNoModulares ?? []).filter((c) => !conceptos.some((x) => x.clasificador === c.clasificador))
    : [];
  const selectorModo = puedeUsarExistente ? <SelectorModoMarca modo={modo} onCambiar={setModo} cantidad={marcasCompartibles.length} /> : null;

  if (puedeUsarExistente && modo === "existente") {
    return (
      <Modal
        open
        onClose={onClose}
        title={`Usar una marca · ${etiquetaFilaCruce(fila)}`}
        size="lg"
        footer={
          <button
            type="button"
            onClick={usarExistente}
            disabled={elegida == null || montoUso == null || guardando}
            className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {guardando ? "Guardando…" : elegida != null ? `Usar la marca ${elegida} en este renglón` : "Elige una marca"}
          </button>
        }
      >
        <div className="flex flex-col gap-3">
          {selectorModo}
          <p className="text-[12px] text-ink-600">
            La marca que elijas explicará también este renglón, con el monto que indiques aquí. Su nota, su referencia y sus soportes
            son los mismos, y en Observaciones se lee una sola vez, con todos sus renglones.
          </p>
          <ul className="flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto">
            {marcasCompartibles.map((m) => (
              <li key={m.numero}>
                <label
                  className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-[12px] ${elegida === m.numero ? "border-navy-700 bg-blue-50/60" : "border-ink-150 hover:bg-ink-50"}`}
                >
                  <input type="radio" name="marca-existente" className="mt-1" checked={elegida === m.numero} onChange={() => setElegida(m.numero)} />
                  <InsigniaMarca numero={m.numero} tono="ok" titulo={etiquetaMarca(m.numero)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink-800">
                      {m.renglon} <span className="font-normal tabular-nums text-ink-500">· explica {fmtContable(m.monto)}</span>
                    </span>
                    <span className="line-clamp-2 block text-ink-600">{m.nota}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <CampoMontoMarca texto={montoUsoTexto} onCambiar={setMontoUsoTexto} faltante={fila.porExplicar} cifra={cifraRenglon} otras={fila.explicado} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={titulo}
      size="lg"
      footer={
        <button
          type="button"
          onClick={guardar}
          disabled={!nota.trim() || monto == null || guardando}
          className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {guardando ? "Guardando…" : origen ? "Pasar la marca" : marca ? "Guardar cambios" : "Poner marca"}
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        {selectorModo}
        {origen && (
          <div className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-[12px] leading-relaxed text-blue-800">
            Esta marca era de <b>{origen.cuenta4.split("+").map((c) => `R - ${c}`).join(" + ")}</b> y ese renglón ya no aparece en el
            cruce (sus cuentas se agruparon de otra forma). Al guardar pasa a este renglón con su mismo número, su detalle,
            sus soportes y las cuentas no modulares que marques abajo.
            {noModularesQueSeLiberan.length > 0 && (
              <span className="mt-1 block font-medium text-warn-700">
                No están en este renglón y vuelven a contar: {noModularesQueSeLiberan.map((n) => `${n.cuenta8}${n.nombre ? ` ${n.nombre}` : ""}`).join(" · ")}.
              </span>
            )}
            {noContabilizadosQueSeLiberan.length > 0 && (
              <span className="mt-1 block font-medium text-warn-700">
                Conceptos que este renglón no trae y vuelven a sumar: {noContabilizadosQueSeLiberan.map((c) => c.clasificador).join(" · ")}.
              </span>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[12px] sm:grid-cols-4">
          <div>
            <div className="text-ink-500">Contabilidad</div>
            <div className="tabular-nums font-semibold text-ink-800">{fmtContable(fila.contable)}</div>
          </div>
          <div>
            <div className="text-ink-500">{ladoModuloCruce(moduloLabel)} (archivos)</div>
            <div className="tabular-nums font-semibold text-ink-800">{fmtContable(fila.inventario)}</div>
          </div>
          <div>
            <div className="text-ink-500">No modular</div>
            <div className="tabular-nums font-semibold text-warn-700">
              {efectoNoModular === 0 ? "—" : fmtContable(efectoNoModular)}
            </div>
          </div>
          <div>
            <div className="text-ink-500">Dif. ajustada</div>
            <div className={`tabular-nums font-semibold ${Math.abs(difAjustada) <= 0.01 ? "text-ok-700" : "text-err-700"}`}>
              {fmtContable(difAjustada)}
            </div>
          </div>
        </div>

        {hijosSinCuenta ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-ink-700">
              Saldos no modulares <span className="font-normal text-ink-400">(no hacen parte de la conciliación: se restan del lado del módulo)</span>
            </span>
            <ListaSinCuentaNoModulares
              hijos={sinCuentaElegibles ?? []}
              seleccion={noModulares}
              onAlternar={alternarNoModular}
              onSeleccionarTodas={seleccionarTodasNoModulares}
              descripcionDe={descripcionDeClasificador}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-ink-700">
                Cuentas no modulares <span className="font-normal text-ink-400">(están en la contabilidad y no hacen parte de la conciliación: su saldo se resta de Contabilidad)</span>
              </span>
              <ListaNoModulares hijos={hijosElegibles} seleccion={noModulares} onAlternar={alternarNoModular} onSeleccionarTodas={seleccionarTodasNoModulares} />
            </div>
            {conceptosElegibles.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] font-semibold text-ink-700">
                  Conceptos no contabilizados <span className="font-normal text-ink-400">(vienen en el archivo y la contabilidad no los registra en esta cuenta: su valor se resta del lado de {moduloLabel.toLocaleLowerCase("es")})</span>
                </span>
                <DetalleModuloFila
                  detalle={conceptosElegibles}
                  etiqueta={`${ladoModuloCruce(moduloLabel)} (archivos)`}
                  descripcionDe={descripcionDeClasificador}
                  excluidos={noContabilizados}
                  onAlternar={alternarNoContabilizado}
                  onSeleccionarTodos={seleccionarTodosNoContabilizados}
                />
              </div>
            )}
          </div>
        )}

        {(otrasCuentas.length > 0 || otrosSinCuenta.length > 0 || otrosConceptos.length > 0) && (
          <p className="text-[11.5px] text-ink-500">
            <span className="font-semibold text-ink-600">Ya las restan otras marcas:</span>{" "}
            {[
              ...otrasCuentas.map((h) => `${h.cuenta8}${h.nombre ? ` ${h.nombre}` : ""}${marcaQueResta.has(h.cuenta8) ? ` (marca ${marcaQueResta.get(h.cuenta8)})` : ""}`),
              ...otrosSinCuenta.map((h) => `${h.clasificador}${marcaQueResta.has(h.clasificador) ? ` (marca ${marcaQueResta.get(h.clasificador)})` : ""}`),
              ...otrosConceptos.map((c) => `${c.clasificador} (marca ${marcaQueResta.get(c.clasificador)})`),
            ].join(" · ")}. Siguen restando; para cambiarlas, edita esa marca.
          </p>
        )}

        <CampoMontoMarca
          texto={textoMonto}
          onCambiar={(texto) => {
            setMontoTocado(true);
            setMontoTexto(texto);
          }}
          faltante={faltante}
          cifra={cifra}
          otras={otras}
        />

        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-ink-700">Detalle de la marca</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value.slice(0, MAX_NOTA_MARCA))}
            rows={5}
            autoFocus
            placeholder="Explica a qué corresponde la diferencia y cómo se soporta al corte."
            className="resize-y rounded-md border border-ink-200 px-3 py-2 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-navy-600"
          />
          <span className="self-end text-[10.5px] text-ink-400">{nota.length}/{MAX_NOTA_MARCA}</span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-ink-700">
            Referencia al anexo <span className="font-normal text-ink-400">(opcional)</span>
          </span>
          <input
            type="text"
            value={anexo}
            onChange={(e) => setAnexo(e.target.value.slice(0, MAX_REFERENCIA_ANEXO))}
            placeholder="P. ej. Anexo A-3 · papel de trabajo 04"
            className="rounded-md border border-ink-200 px-3 py-2 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-navy-600"
          />
          <span className="text-[10.5px] text-ink-400">Dónde queda el soporte en el archivo del papel de trabajo.</span>
        </label>

        <EditorSoportesMarca encabezadoId={encabezadoId} yaGuardados={marcaBase?.adjuntos ?? []} nuevos={nuevos} onCambiarNuevos={setNuevos} />

        <p className="text-[11.5px] text-ink-500">
          Un renglón puede llevar varias marcas: cada una explica su monto y, para cerrar, entre todas tienen que cubrir la diferencia. Quedan numeradas en la cédula con su detalle en observaciones; la numeración es la misma del cruce por tercero y se conserva al cargar versiones nuevas de este período.
        </p>
      </div>
    </Modal>
  );
}

function NovedadesTab({
  novedades,
  titulo,
  encabezadoId,
  moduloCodigo,
  comentarios,
  puedeEditar,
}: {
  novedades: NovedadesVm;
  titulo?: string | null;
  encabezadoId: number;
  moduloCodigo: string;
  comentarios: Record<string, number>;
  /** Retirar las marcas que se pusieron cuando las obligaciones vencidas las exigían. */
  puedeEditar: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      {titulo && <h2 className="text-[15px] font-semibold text-navy-800">{titulo}</h2>}
      {novedades.activos && <ValidacionesActivosCard v={novedades.activos} />}
      {novedades.comentariosAlertas && novedades.comentariosAlertas.length > 0 && (
        <ComentariosAlertasCard
          alertas={novedades.comentariosAlertas}
          encabezadoId={encabezadoId}
          puedeComentar={novedades.puedeComentarAlertas === true}
          puedeAprobar={novedades.puedeAprobarAlertas === true}
        />
      )}
      {novedades.obligacionesAntiguas && (
        <ObligacionesAntiguasCard
          datos={novedades.obligacionesAntiguas}
          encabezadoId={encabezadoId}
          moduloCodigo={moduloCodigo}
          comentarios={comentarios}
          puedeEditar={puedeEditar}
          puedeComentar={novedades.puedeComentarAlertas === true}
          enFirme={novedades.obligacionesDelCierre === true}
        />
      )}
      {novedades.validacionArchivo && (
        <Card className="p-4">
          <ValidacionArchivo
            control={novedades.validacionArchivo.control}
            resumen={novedades.validacionArchivo.resumen}
            origen={novedades.validacionArchivo.origen}
            modo="cargado"
          />
        </Card>
      )}
      {novedades.nomina ? (
        <NovedadesNominaPanel v={novedades.nomina} />
      ) : novedades.tercero ? (
        <ValidacionesTerceroPanel validaciones={novedades.tercero} sinBalanceTerceros={novedades.sinBalanceTerceros} sinEdades={novedades.obligacionesAntiguas?.sinDatos.todo === true} />
      ) : (
        <>
      <Card className="p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Validación automática</div>
        {novedades.negativos.length === 0 ? (
          <div className="rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12px] text-ok-700"><IconoEnTexto name="check" />Sin existencias ni costos negativos.</div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="text-[12.5px] font-semibold text-err-700"><IconoEnTexto name="warn" />{novedades.negativos.length} {novedades.negativos.length === 1 ? "ítem" : "ítems"} con existencias o costos negativos</div>
            <div className="overflow-x-auto rounded-md border border-ink-150">
              <table className="w-full text-[12px]">
                <thead className="bg-ink-50 text-left text-ink-500"><tr><th className="px-2.5 py-1.5 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th><th className="px-2.5 py-1.5 font-semibold">Referencia</th><th className="px-2.5 py-1.5 font-semibold">Campo</th><th className="px-2.5 py-1.5 text-right font-semibold">Valor</th></tr></thead>
                <tbody>
                  {novedades.negativos.map((n, i) => (
                    <tr key={i} className="border-t border-ink-100">
                      <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-500">{n.filaNum}</td>
                      <td className="px-2.5 py-1.5 text-ink-700">{n.referencia ?? "—"}</td>
                      <td className="px-2.5 py-1.5 text-ink-700">{n.etiqueta}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums font-semibold text-err-700">{fmtContable(n.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Descuadre valor total vs cantidad × unitario</div>
        {novedades.descuadres.length === 0 ? (
          <div className="rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12px] text-ok-700"><IconoEnTexto name="check" />El valor total cuadra con cantidad × valor unitario.</div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className="bg-ink-50 text-left text-ink-500"><tr><th className="px-2.5 py-1.5 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th><th className="px-2.5 py-1.5 font-semibold">Referencia</th><th className="px-2.5 py-1.5 text-right font-semibold">Esperado</th><th className="px-2.5 py-1.5 text-right font-semibold">Declarado</th></tr></thead>
              <tbody>
                {novedades.descuadres.map((d, i) => (
                  <tr key={i} className="border-t border-ink-100">
                    <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-500">{d.filaNum}</td>
                    <td className="px-2.5 py-1.5 text-ink-700">{d.referencia ?? "—"}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-600">{fmtContable(d.esperado)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums font-semibold text-err-700">{fmtContable(d.declarado)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {novedades.alertasCosto && <AlertasCostoCard alertas={novedades.alertasCosto} />}
        </>
      )}

      {novedades.archivosCargue && novedades.archivosCargue.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Archivos del cargue</div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="bg-ink-50 text-left text-ink-500">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold">Archivo</th>
                  <th className="px-2.5 py-1.5 font-semibold">Qué trae</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Filas</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {novedades.archivosCargue.map((a, i) => (
                  <tr key={`${a.loteId ?? a.archivo}-${i}`} className="border-t border-ink-100">
                    <td className="max-w-[320px] break-words px-2.5 py-1.5 text-ink-700">{a.archivo}</td>
                    <td className="px-2.5 py-1.5 text-ink-600">{a.queTrae}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-600">{a.filas.toLocaleString("es-CO")}</td>
                    <td className={`whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums ${a.total < 0 ? "text-err-700" : "text-ink-700"}`}>{fmtContable(a.total)}</td>
                  </tr>
                ))}
              </tbody>
              {novedades.archivosCargue.length > 1 && (
                <tfoot>
                  <tr className="border-t border-ink-200 font-semibold">
                    <td className="px-2.5 py-1.5 text-ink-700" colSpan={2}>Total del cargue</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-700">
                      {novedades.archivosCargue.reduce((s, a) => s + a.filas, 0).toLocaleString("es-CO")}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-800">
                      {fmtContable(Math.round(novedades.archivosCargue.reduce((s, a) => s + a.total, 0) * 100) / 100)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}

      {/* Módulos sin verificaciones (Cartera, Nómina): la tarjeta solo aparece con observaciones. */}
      {(novedades.verificaciones.length > 0 || novedades.observaciones) && (
      <Card className="p-4">
        {novedades.verificaciones.length > 0 && (
        <>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Verificaciones</div>
        <div className="flex flex-col divide-y divide-ink-100">
          {novedades.verificaciones.map((v, i) => (
            <div key={i} className="flex flex-col gap-0.5 py-2 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[12.5px] text-ink-700">{v.texto}</span>
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${v.respuesta === "si" ? "bg-ok-100 text-ok-700" : v.respuesta === "no" ? "bg-err-100 text-err-700" : "bg-ink-100 text-ink-600"}`}>{etiquetaResp(v.respuesta)}</span>
              </div>
              {v.nota && <span className="text-[11.5px] text-ink-500">{v.nota}</span>}
            </div>
          ))}
        </div>
        </>
        )}
        {novedades.observaciones && (
          <div className={novedades.verificaciones.length > 0 ? "mt-3 border-t border-ink-100 pt-2.5" : ""}>
            <div className="text-[11px] font-medium text-ink-600">Observaciones generales</div>
            <p className="mt-1 whitespace-pre-wrap text-[12.5px] text-ink-700">{novedades.observaciones}</p>
          </div>
        )}
      </Card>
      )}
    </div>
  );
}

const origenVersion = (origen: string | null): string => {
  if (origen === "patron") return "Patrón de archivo";
  if (origen === "perfil") return "Perfil guardado";
  if (origen === "manual") return "Mapeo manual";
  if (origen === "ia") return "Sugerencia automática";
  return "No registrado";
};

function VersionesTab({
  moduloCodigo,
  versiones,
  versionActualId,
}: {
  moduloCodigo: string;
  versiones: VersionModuloVm[];
  versionActualId: number;
}) {
  return (
    <Card className="p-0">
      <div className="border-b border-ink-100 px-4 py-3">
        <div className="text-[13px] font-semibold text-ink-800">Historial del período</div>
        <p className="mt-0.5 text-[11.5px] text-ink-500">Cada carga es una fotografía independiente; puedes abrir cualquier versión sin alterar la vigente.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead className="bg-ink-50 text-left text-[11px] uppercase tracking-wider text-ink-500">
            <tr>
              <th className="px-4 py-2 font-semibold">Versión</th>
              <th className="px-4 py-2 font-semibold">Archivo</th>
              <th className="px-4 py-2 font-semibold">Mapeo</th>
              <th className="px-4 py-2 text-right font-semibold">Filas</th>
              <th className="px-4 py-2 text-right font-semibold">Total</th>
              <th className="px-4 py-2 font-semibold">Cargada</th>
              <th className="px-4 py-2 font-semibold">Usuario</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {versiones.map((version) => {
              const actual = version.id === versionActualId;
              return (
                <tr key={version.id} className={`border-t border-ink-100 ${actual ? "bg-blue-100" : "hover:bg-ink-50"}`}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <Chip label={`v${version.version}`} tone={version.esOficial ? "ok" : "ink"} />
                      {version.esOficial && <span className="text-[10.5px] font-medium text-ok-700">vigente</span>}
                    </div>
                  </td>
                  <td className="max-w-[240px] px-4 py-2.5">
                    <div className="truncate text-ink-700" title={version.archivoNombre ?? "Archivo histórico sin metadata"}>{version.archivoNombre ?? "—"}</div>
                    <div className="text-[10.5px] text-ink-400">{version.archivoTam ?? "Tamaño no registrado"}</div>
                  </td>
                  <td className="px-4 py-2.5 text-ink-600">{origenVersion(version.origenExtraccion)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-ink-600">{version.filas}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-ink-800">{fmtContable(version.total)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-ink-500">{version.ultimaCarga}</td>
                  <td className="px-4 py-2.5 text-ink-500">{version.cargadoPor ?? "—"}</td>
                  <td className="px-4 py-2.5 text-right">
                    {actual ? (
                      <span className="text-[11px] font-medium text-ink-400">Estás aquí</span>
                    ) : (
                      <Link href={`/modulos/${moduloCodigo.toLowerCase()}/${version.id}?tab=versiones`} className="text-[12px] font-semibold text-blue-600 hover:underline">
                        Abrir
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Tope de filas que pinta la tabla de alertas de costo; el resumen cuenta todas. */
const MAX_FILAS_ALERTAS_COSTO = 200;

/** Inventarios: costo cero con existencias, sin existencias y con costo, y costo unitario 1. */
function AlertasCostoCard({ alertas }: { alertas: NonNullable<NovedadesVm["alertasCosto"]> }) {
  const resumen = resumirAlertasCosto(alertas);
  const etiqueta = new Map(ALERTAS_COSTO.map((a) => [a.tipo, a.etiqueta]));
  const visibles = alertas.slice(0, MAX_FILAS_ALERTAS_COSTO);
  const cantidad = (v: number | null) => (v == null ? "—" : v.toLocaleString("es-CO", { maximumFractionDigits: 4 }));
  return (
    <Card className="p-4">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Alertas de costo por referencia</div>
      {alertas.length === 0 ? (
        <div className="rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12px] text-ok-700">
          <IconoEnTexto name="check" />Ninguna referencia con costo cero y existencias, sin existencias y con costo, ni con costo unitario 1.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {resumen.map((r) => (
              <div key={r.tipo} className={`rounded-md border px-3 py-1.5 text-[12px] ${r.referencias > 0 ? "border-warn-500 bg-warn-100 text-warn-700" : "border-ink-150 text-ink-500"}`}>
                <span className="font-semibold">{r.etiqueta}:</span> {r.referencias} {r.referencias === 1 ? "referencia" : "referencias"}
                {r.valorTotal !== 0 ? <> · {fmtContable(r.valorTotal)}</> : null}
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className="bg-ink-50 text-left text-ink-500">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th>
                  <th className="px-2.5 py-1.5 font-semibold">Referencia</th>
                  <th className="px-2.5 py-1.5 font-semibold">Alerta</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Cantidad</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Costo unitario</th>
                  <th className="px-2.5 py-1.5 text-right font-semibold">Valor total</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((a, i) => (
                  <tr key={i} className="border-t border-ink-100">
                    <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-500">{a.filaNum}</td>
                    <td className="px-2.5 py-1.5 text-ink-700">{a.referencia ?? "—"}</td>
                    <td className="px-2.5 py-1.5 text-warn-700">{etiqueta.get(a.tipo) ?? a.tipo}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-700">{cantidad(a.cantidad)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-700">{a.unitario == null ? "—" : fmtContable(a.unitario)}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-700">{a.total == null ? "—" : fmtContable(a.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {alertas.length > visibles.length && (
            <div className="text-[11.5px] text-ink-500">Se muestran las primeras {visibles.length} de {alertas.length} alertas; el conteo de arriba incluye todas.</div>
          )}
        </div>
      )}
    </Card>
  );
}
