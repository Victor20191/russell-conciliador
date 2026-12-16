"use server";

import { procedenciaBalance } from "@/lib/balance/procedencia-mapeo";
import { referenciaCierre } from "@/lib/conciliacion/referencia-cierre";
import { auditarInconsistenciasCorte, recalcularComparacionesDelCorteSeguro } from "@/lib/balance/comparacion-corte-servidor";
import { ErrorVersionSobreCerrada, etiquetaCorte, lineasDelCorte, motivoVersionSobreCerrada, nombreLinea, vigenteCerradaDeLaLinea } from "@/lib/balance/corte";
import { encabezadosDelCorte, insumosCierreBalanceEn, recalcularComparacionesDelCorteEn, saldosFinalesDe, SELECT_ENCABEZADO_CORTE } from "@/lib/balance/comparacion-corte-datos";
import { compararSaldosFinales, resumenDiferenciasCorte, type DiferenciaCorte } from "@/lib/balance/comparacion-corte";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { documentoAuditoria } from "@/lib/auditoria/documento-auditoria";
import { authorizePermiso } from "@/lib/rbac";
import { clienteDeBalance } from "@/lib/rbac/contexto";
import { parseId } from "@/lib/ids";
import { nivelesDisponibles, parseAlcanceHomologacion, parseNivelGrupo, resolverAlcanceHomologacion } from "@/lib/balance/alcance-homologacion";
import {
  alcancesEliminacionPermitidos,
  MENSAJE_HISTORIAL_SOLO_ADMIN,
  motivoEliminacionCerrados,
  parseAlcanceEliminacionBalance,
  resolverAlcanceEliminacionBalance,
  type AlcanceEliminacionBalance,
} from "@/lib/balance/alcance-eliminacion";
import {
  tomarCandadoTransaccion,
  transaccionSerializable,
  type TransactionClient,
} from "@/lib/concurrency";
import { createProcessNotification } from "@/lib/notifications";
import { esErrorDisponibilidadIA, mensajeErrorBD, mensajeErrorIA } from "@/lib/errores";
import { fmt } from "@/lib/format";
import { etiquetaPeriodo } from "@/lib/balance/periodo";
import { siguienteVersionCargue } from "@/lib/balance/version-cargue";
import { fechaCalendarioISO, fechaCalendarioPrisma } from "@/lib/fecha-hora";
import { ConfirmarBalanceSchema, SpecCargaBalanceSchema, ContextoTercerosCargaSchema, type ActionState, type PayloadCargaBalance, type ContextoTercerosCarga } from "@/lib/definitions";
import { nucleoNit } from "@/lib/nit";
import { parseBalanceWorkbook, type ImportBalanceState } from "@/lib/import/balance";
import {
  calcularBalance,
  construirValidacionContable,
  reconstruirBalance,
  aFilasDetalle,
  aplanarBreakdown,
  compararBalances,
  tokenizarPlan,
  mapearCuenta,
  limpiarCodigo,
  conForzarHoja,
  type CuentaCruda,
  type CuentaEstandar,
  type ResultadoBalance,
  type ValidacionContable,
} from "@/lib/balance/calcular";
import { getCuentasEstandar } from "@/lib/balance/cuentas-estandar";
import { TIPO_BALANCE_CARGA } from "@/lib/balance/tipo-balance";
import { extraerBalance } from "@/lib/balance/extraccion/extraer";
import { ingerir, type Ingesta } from "@/lib/balance/extraccion/ingesta";
import { huellasCandidatasBalance, detectarNit, calcularHuella } from "@/lib/balance/extraccion/huella";
import { aplanarSpec, normalizarCodigoFragmentos, specDesdePerfil, specCargaDesdePerfil, type PerfilPlano } from "@/lib/balance/extraccion/perfil";
import { esParteAceptable, esTransformacionAceptable } from "@/lib/balance/extraccion/validacion";
import { mapearPorIA } from "@/lib/balance/mapeo-ia";
import { construirVistaBorrador } from "@/lib/balance/borrador-vm";
import {
  constanciaDescuadre,
  evaluarCuadreBorrador,
  filasBorradorDeStaging,
  resumirCuadreBorrador,
  reubicacionesAprobadasDeStaging,
  resumenCuadreDeFilas,
  SELECT_STAGING_CUADRE,
  type DescuadreAlCargar,
  type MotivoDescuadre,
} from "@/lib/balance/cuadre-borrador";
import {
  leerComentariosDescuadre,
  motivosConComentario,
  textoPlanoComentarios,
  tiposComentarioRequeridos,
  validarComentariosDescuadre,
  type ComentariosDescuadre,
} from "@/lib/balance/comentarios-descuadre";
import { porcentajeCompletitud } from "@/lib/balance/completitud";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import {
  bloqueoHomologacionBalance,
  cierresFirmes,
  cierresFirmesDeBalance,
  cuentasBloqueadas,
  ErrorConciliacionEnFirme,
  exigirCambioHomologacionCompatible,
  exigirCargueCompatibleConCierres,
  filasTerceroEnFirmeDeBalance,
  registrarIntentoBloqueado,
} from "@/lib/conciliacion/verificar-bloqueo";
import { mensajeConciliacionEnFirme, validarJustificacionDesbloqueo, type CambioHomologacion } from "@/lib/conciliacion/cuentas-bloqueo";
import { evaluarCierreBalance, mensajeCierreBloqueado, mensajePrevalidadorParaCerrar } from "@/lib/balance/cierre-balance";
import { descripcionReemplazo, evaluarReemplazoBalance } from "@/lib/balance/reemplazo-balance";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { ESTADO_CERRADO, estadoEnProceso } from "@/lib/balance/estado-balance";
import { okHeredables, resumenAlertasBalance, TIPO_VALIDACION_NATURALEZA } from "@/lib/balance/alertas-naturaleza";
import { recalcularEstadoBalance, resumenAlertasDeBalance, type ContextoAlertas } from "@/lib/balance/alertas-balance-datos";
import type { UmbralesAlertas } from "@/lib/balance/umbrales-alertas";
import type { FilaDetalle } from "@/lib/balance/calcular";
import { detectarManipulacionesRiesgosas, reclasificarHuerfanas, reclasificarSoloHojas, corregirCodigosPlaceholder, marcarNoContables, validarReubicacionesBorrador, type FilaBorrador } from "@/lib/balance/borrador";
import { esBalancePorTercero, colapsarTerceros, esBalancePorTerceroSufijo, consolidarTercerosPorSufijo, marcarCuentaNit } from "@/lib/balance/terceros";
import { leerIdentidadTercero, diagnosticarIdentidadTerceros, type DiagnosticoIdentidadTerceros } from "@/lib/balance/identidad-tercero";
import { claveTerceroDeCaptura, derivarStagingTercero, evaluarCoberturaTercero, prepararCapturaTercero, PREFIJOS_TERCERO_OBLIGATORIO, type CoberturaTercero } from "@/lib/balance/staging-tercero";
import { detectoDetallePorTercero, etiquetaApertura, parsearApertura, type AperturaBalance } from "@/lib/balance/apertura-balance";
import { invalidarStagingBorrador, type RevisionReubicacionStaging } from "@/lib/balance/staging-borrador";
import {
  desplazarFilas,
  leerPartesArchivo,
  MAX_PARTES_BALANCE,
  nombreArchivosCargue,
  pareceArchivoRepetido,
  partesDelLote,
  tamanoArchivosCargue,
  validarCoherenciaParte,
  type ParteArchivoBalance,
} from "@/lib/balance/partes-archivo";
import { marcarRelistadoGuiones } from "@/lib/balance/relistado";
import { mensajeTamanoBalanceNoPermitido } from "@/lib/balance/limites-archivo";
import { consumirArchivoBalanceTemporal } from "@/lib/balance/archivo-temporal-servidor";
import {
  esDescuadreDelArchivoFuente,
  validarComentarioPromocion,
} from "@/lib/balance/advertencia-archivo-fuente";
import {
  calcularExplicacionesClaseReubicacion,
  filtrarHallazgosClaseResueltos,
} from "@/lib/balance/conciliacion-reubicaciones";
import { claveCuenta, construirCorrecciones, planAplicarCorrecciones, type CorreccionCuenta, type FilaStagingCorreccion } from "@/lib/balance/correcciones";
import { registrarDiagnosticoInicial, cerrarDiagnostico, acumularIntervencionManual } from "@/lib/balance/diagnostico-lectura-registro";
import { iaBalanceDisponible, proveedorIABalance, type ProveedorIABalance } from "@/lib/ia/proveedor-balance";
import { proveedorIABalanceSesion } from "@/lib/ia/proveedor-balance-sesion";
import { registrarConsumoIA, type UsoIA } from "@/lib/ia/uso";
import { aplicarPreferenciasCarga } from "@/lib/balance/preferencias-carga";
import { construirConfigMapeoCliente, esCodigoCuentaCliente, esPendiente, esPendienteCodigo, esProtegidoDeAutomatico, nivelPorCodigo, ORIGEN_MANUAL_CUENTA, ORIGEN_MANUAL_GRUPO, ORIGEN_MANUAL_NIVEL, ORIGEN_PENDIENTE, resolverMapeoCliente } from "@/lib/balance/mapeo-cliente-config";
import { cruzaClaseContable } from "@/lib/balance/clase-contable";
import {
  contextoAccesoBorradorActual,
  puedeVerBorrador,
} from "@/lib/balance/autorizacion-borrador";
import {
  evaluarRevisionesReubicacionStaging,
  type RevisionReubicacionBalance,
} from "@/lib/balance/revisiones-reubicacion-balance";
import { cargarContextoPrevalidadorBalance } from "@/lib/balance/prevalidador/servidor";
import { construirCuadre, marcarSubtotalesDuplicados, reclasificarRepetidos, reclasificarNoImputables, transformarTabular } from "@/lib/balance/extraccion/transformar";
import type { FilaCruda, ParamsExtraccion, ResultadoTransform, TipoFila } from "@/lib/balance/extraccion/transformar";
import { CUADRE_NO_APLICA, normalizarSubtotalesTercero } from "@/lib/balance/extraccion/esquema";
import { causaSinCuentas, type RechazoLectura } from "@/lib/balance/extraccion/causa-sin-cuentas";
import type { CuadreTotales, Excepcion, MappingSpec, Origen, ResumenAuditoria, SpecCarga } from "@/lib/balance/extraccion/esquema";
import { z } from "zod";

const TIMEOUT_TRANSACCION_PROMOCION_MS = 5 * 60 * 1000;
// ~17 parámetros por fila: 2.000 mantiene cada INSERT masivo por debajo del límite
// de 65.535 parámetros de PostgreSQL y reduce los viajes de archivos grandes.
const LOTE_STAGING = 2_000;
const TIMEOUT_TRANSACCION_BORRADOR_MS = 15 * 60 * 1000;
// Filas por sentencia al capturar el balance por tercero (un solo parámetro jsonb).
const LOTE_CAPTURA_TERCERO = 20_000;
const MAX_CUENTAS_REVISION_MODAL = 200;
// Homologar las cuentas de un balance cargado, re-homologarlo con la memoria del cliente,
// congelarlo y descongelarlo son funciones del Senior ASIGNADO al cliente (17/Oct/2026),
// igual que aprobar el prevalidador. La acción `revisar` exige alcance de LECTURA, que el
// Senior solo tiene sobre los clientes donde es el responsable; Administrador y
// Superadministrador pasan por su alcance global. El Staff carga el balance (`balance:crear`)
// pero ya no lo homologa ni lo congela.
const PERMISO_REVISION_BALANCE = "balance:revisar";
const LoteIdSolicitudSchema = z.string().uuid();
const ContinuarBalanceTransitorioSchema = z.object({
  clienteId: z.coerce.number().int().positive(),
  loteIdSolicitud: LoteIdSolicitudSchema,
  spec: SpecCargaBalanceSchema,
});
const RevisionesReubicacionSchema = z.record(
  z.string().regex(/^\d+$/),
  z.object({
    justificacion: z.string().trim().min(10).max(600),
    memorizar: z.boolean(),
  }),
);
const MemorizacionPadresSchema = z.record(z.string().regex(/^\d+$/), z.boolean());
// Cómo se obtuvo la estructura del archivo en la lectura:
//   perfil    → perfil guardado del cliente aplicado por huella (0 llamadas IA)
//   ia        → cascada de detección de estructura / extracción directa
//   plantilla → parser determinista de la plantilla limpia (sin API key)
//   manual    → spec ajustado a mano en el editor de estructura
export type OrigenExtraccion = "perfil" | "ia" | "plantilla" | "manual";

// Sugerencia que devuelve la LECTURA del archivo (paso 1). `payload` es lo ÚNICO
// que vuelve al servidor al confirmar (firmado); `render` es solo para pintar la
// revisión en el modal (tabla del borrador, cuadre, editor de estructura) y NO
// viaja de regreso ni se firma.
export type SugerenciaBalance = {
  /** `false` identifica una revisión transitoria que todavía no tiene lote/staging. */
  persistida: boolean;
  payload: PayloadCargaBalance;
  render: {
    cuadre: CuadreTotales; // cuadre de las hojas contra la fila TOTALES del archivo
    validacion: ValidacionContable; // borrador: A/P/Patrimonio (archivo vs calculado) + ecuación
    importReady: CuentaCruda[];
    totalCuentas: number;
    spec: SpecCarga | null; // valores iniciales del editor de estructura (null en PDF/plantilla)
    encabezados: string[]; // celdas de la fila de encabezado usada (labels del editor)
    hojas: string[]; // nombres de hojas de la ingesta (selector del editor)
    clienteDetectadoId: number | null; // resuelto por NIT determinista en el servidor
    proveedorIA: ProveedorIABalance | null; // visible para comprobar el proveedor de la lectura
    // ¿La lectura detectó detalle por tercero? SOLO alimenta la sugerencia del
    // selector «Tipo de balance» de la revisión: la apertura la DECLARA el analista.
    porTercero: boolean;
    // Diagnóstico de identidad de terceros (panel «Reconocer terceros»): cuántos
    // quedaron sin documento/nombre y ejemplos crudos sin reconocer. null cuando
    // la lectura no capturó detalle por tercero.
    diagnosticoTerceros: DiagnosticoIdentidadTerceros | null;
    // Indicaciones para la IA sobre terceros memorizadas del cliente (precarga
    // del panel). null sin cliente resuelto o sin indicaciones guardadas.
    indicacionesTercero: string | null;
  };
};

export type LeerBalanceState = {
  ok?: boolean;
  message?: string;
  // Estado transitorio de una lectura que reconoció el archivo pero todavía no
  // puede asociarlo a un cliente autorizado. No existe lote ni staging mientras
  // este indicador sea true; la UI conserva el File y solicita el cliente.
  requiereCliente?: boolean;
  nitDetectado?: string | null;
  // true cuando el fallo fue de disponibilidad del proveedor de IA (429/529/5xx/
  // timeout): la UI aclara que es un problema del servicio externo, no del aplicativo.
  errorProveedorIA?: boolean;
  errores?: NonNullable<ImportBalanceState["errores"]>;
  excepciones?: Excepcion[];
  sugerencia?: SugerenciaBalance;
  // Presente solo cuando el modelo marcó el archivo como no importable: la UI
  // muestra el panel de rechazo con la causa en vez de la tabla de excepciones.
  // El tipo vive en `src/lib` (un archivo "use server" no puede re-exportar tipos).
  rechazoLectura?: RechazoLectura;
};

/**
 * Estado de una lectura que terminó con 0 cuentas. `message` dice la causa por sí
 * solo (hay superficies que únicamente pintan el mensaje); el rechazo estructurado
 * viaja aparte para que el modal lo destaque.
 */
function estadoSinCuentas(extr: ResultadoTransform, spec: MappingSpec | null): LeerBalanceState {
  const causa = causaSinCuentas(extr, spec);
  return {
    ok: false,
    message: causa.mensaje,
    excepciones: extr.excepciones,
    ...(causa.rechazo ? { rechazoLectura: causa.rechazo } : {}),
  };
}

function estadoClientePendiente(
  nitDetectado: string | null,
  excepciones?: Excepcion[],
  sugerencia?: SugerenciaBalance,
): LeerBalanceState {
  return {
    ok: false,
    requiereCliente: true,
    nitDetectado,
    message: nitDetectado
      ? `Reconocimos el NIT ${nitDetectado}, pero no corresponde a un cliente disponible para tu usuario. Selecciona el cliente correcto para continuar con el mismo archivo.`
      : "No pudimos reconocer el NIT del archivo. Selecciona el cliente para continuar con el mismo archivo.",
    ...(excepciones && excepciones.length > 0 ? { excepciones } : {}),
    ...(sugerencia ? { sugerencia } : {}),
  };
}

type MetaEtl = {
  estandar: string;
  convencionCredito: string;
  filasLeidas: number;
  filasExcluidas: number;
  filasDescuadre: number;
};

type DestinoLoteSolicitud = {
  tipo: "borrador" | "balance";
  id: string | number;
  clienteId: number;
};

type ArchivoBalanceEntrada = {
  name: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

/**
 * Acepta el File directo (compatibilidad con pruebas/VPS) o reconstruye la carga
 * fragmentada que usa la UI. El temporal se consume una sola vez y sus partes se
 * eliminan por cascada antes de iniciar el procesamiento pesado.
 */
async function archivoBalanceDesdeFormulario(
  formData: FormData,
  loteIdSolicitud: string,
): Promise<
  | { ok: true; archivo: ArchivoBalanceEntrada }
  | { ok: false; message: string }
> {
  const directo = formData.get("archivo");
  if (directo instanceof File && directo.size > 0) {
    const errorTamano = mensajeTamanoBalanceNoPermitido(directo.name, directo.size);
    return errorTamano
      ? { ok: false, message: errorTamano }
      : { ok: true, archivo: directo };
  }

  const usuario = await getCurrentUser();
  if (!usuario) return { ok: false, message: "La sesión ya no es válida. Ingresa nuevamente." };
  let temporal: Awaited<ReturnType<typeof consumirArchivoBalanceTemporal>>;
  try {
    temporal = await consumirArchivoBalanceTemporal({
      loteId: loteIdSolicitud,
      usuarioId: usuario.id,
    });
  } catch (e) {
    // Si falla la BD, el temporal no se borra: el usuario puede reintentar.
    return { ok: false, message: mensajeErrorBD("leerBalance", e) };
  }
  if (!temporal.ok) return temporal;
  const errorTamano = mensajeTamanoBalanceNoPermitido(
    temporal.archivo.nombre,
    temporal.archivo.tamano,
  );
  if (errorTamano) return { ok: false, message: errorTamano };
  return {
    ok: true,
    archivo: {
      name: temporal.archivo.nombre,
      size: temporal.archivo.tamano,
      arrayBuffer: async () => temporal.archivo.contenido,
    },
  };
}

/** UUID estable generado por el navegador y reutilizado tras fallos de red. */
function loteIdSolicitudDesde(formData: FormData): string | null {
  const parsed = LoteIdSolicitudSchema.safeParse(
    String(formData.get("loteIdSolicitud") ?? "").trim(),
  );
  return parsed.success ? parsed.data : null;
}

/** Período que quien carga declara en el asistente ANTES de leer el archivo. */
type PeriodoDeclarado = { inicio: string; fin: string };

const MENSAJE_PERIODO_OBLIGATORIO =
  "Indica el período del balance (desde y hasta) antes de leer el archivo: el borrador se crea con su período.";

/**
 * Lee el período declarado del formulario. Ningún borrador nace sin período: solo
 * puede faltar cuando la lectura REEMPLAZA un borrador (`permitirHeredar`), que
 * entonces conserva el período del borrador anterior.
 */
function periodoDeclaradoDesde(
  formData: FormData,
  permitirHeredar: boolean,
): { ok: true; periodo: PeriodoDeclarado | null } | { ok: false; message: string } {
  const inicio = String(formData.get("periodoInicio") ?? "").trim();
  const fin = String(formData.get("periodoFin") ?? "").trim();
  if (!inicio && !fin) {
    return permitirHeredar ? { ok: true, periodo: null } : { ok: false, message: MENSAJE_PERIODO_OBLIGATORIO };
  }
  const parsed = ConfirmarBalanceSchema.safeParse({ clientId: 1, periodoInicio: inicio, periodoFin: fin });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Período inválido." };
  }
  return { ok: true, periodo: { inicio: parsed.data.periodoInicio, fin: parsed.data.periodoFin } };
}

/** Resuelve una solicitud ya terminada sin repetir extracción ni persistencia. */
async function destinoLoteSolicitud(loteId: string): Promise<DestinoLoteSolicitud | null> {
  const [balance, borrador] = await Promise.all([
    prisma.balancePruebaEncabezado.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true },
    }),
    prisma.balanceImportacionLote.findUnique({
      where: { loteId },
      select: { loteId: true, clienteId: true },
    }),
  ]);
  if (balance) return { tipo: "balance", id: balance.id, clienteId: balance.clienteId };
  if (borrador?.clienteId != null) {
    return { tipo: "borrador", id: borrador.loteId, clienteId: borrador.clienteId };
  }
  return null;
}

/** Tamaño de archivo legible (KB/MB) en es-CO. */
function tamArchivo(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Etiqueta legible del rol que carga (para la bitácora de versiones). */
function etiquetaRol(code: string): string {
  const map: Record<string, string> = {
    staff: "Staff",
    senior: "Auditor senior",
    gerente: "Gerente",
    socio: "Socio",
    admin: "Administrador",
    superadmin: "Superadministrador",
  };
  return map[code] ?? code;
}

/** Mensaje de bloqueo cuando las hojas (movimiento) no cuadran contra TOTALES. */
function mensajeCuadre(c: CuadreTotales): string {
  const partes: string[] = [];
  if (Math.abs(c.diferenciaDebitos) > c.toleranciaDebitos) {
    partes.push(`débitos: hojas ${fmt(c.sumaDebitos)} vs TOTALES ${fmt(c.totalDebitos)} (Δ ${fmt(c.diferenciaDebitos)})`);
  }
  if (Math.abs(c.diferenciaCreditos) > c.toleranciaCreditos) {
    partes.push(`créditos: hojas ${fmt(c.sumaCreditos)} vs TOTALES ${fmt(c.totalCreditos)} (Δ ${fmt(c.diferenciaCreditos)})`);
  }
  return `El balance no cuadra contra la fila TOTALES del archivo — ${partes.join("; ")}. Revisa la jerarquía de cuentas (padres/auxiliares) y vuelve a leer el archivo.`;
}

/** Resuelve el cliente por NIT (núcleo de 9 dígitos, mismo criterio del selector del modal). */
async function clientePorNit(nit: string | null): Promise<number | null> {
  const core = nucleoNit(nit ?? "");
  if (core.length < 5) return null;
  const clientes = await prisma.client.findMany({ select: { id: true, nit: true } });
  return clientes.find((c) => nucleoNit(c.nit) === core)?.id ?? null;
}

type AjustesCarga = { hojaPreferida: string | null; convencionCredito: string | null; estandar: string | null; agregarPorTercero: boolean | null; imputarSoloHojas: boolean | null; observaciones: string | null; indicacionesIaTercero: string | null };

/** Preferencias de carga guardadas del cliente (null si todavía no tiene perfil base). */
async function ajustesCargaDeCliente(clienteId: number | null): Promise<AjustesCarga | null> {
  if (clienteId == null) return null;
  return prisma.ajustesCargaBalance.findUnique({
    where: { clienteId },
    select: { hojaPreferida: true, convencionCredito: true, estandar: true, agregarPorTercero: true, imputarSoloHojas: true, observaciones: true, indicacionesIaTercero: true },
  });
}

/**
 * Perfil base obligatorio del cliente. Incluso PDF/plantilla —que no tienen un
 * mapa de columnas— quedan asociados a una fila de preferencias desde su primera
 * carga. El estándar se crea en NIF porque es una regla fija del producto.
 */
async function asegurarPerfilBaseCliente(clienteId: number, actualizadoPor: string | null): Promise<void> {
  await prisma.ajustesCargaBalance.upsert({
    where: { clienteId },
    create: {
      clienteId,
      estandar: TIPO_BALANCE_CARGA,
      actualizadoPor,
    },
    update: {},
  });
}

/** Acepta el cliente detectado solo si la sesión puede cargar balances para él. */
async function clienteAutorizado(clienteId: number | null): Promise<number | null> {
  if (clienteId == null) return null;
  const scope = await authorizePermiso("balance:crear", { clientId: clienteId });
  return scope.ok ? clienteId : null;
}

/** Fila de perfil de carga → PerfilPlano del pipeline (normaliza los enums de BD). */
type FilaPerfilCarga = {
  hoja: string; filaEncabezado: number; primeraFilaDatos: number;
  colCodigo: number; colCodigoFragmentos: unknown; colNombre: number; colSaldoInicial: number; colDebitos: number; colCreditos: number;
  colSaldoFinal: number; colSaldoFinalDebito: number; colSaldoFinalCredito: number; colTercero: number; colNombreTercero?: number; colTipoDocumentoTercero?: number; colDvTercero?: number;
  signoCredito: string; reglaDetalleTipo: string; reglaDetalleColumna: number | null; reglaDetalleValor: string | null;
  agregarPorTercero: boolean;
  prefijoDocumentoTercero?: string | null; subtotalesTercero?: string;
};
function perfilPlanoDesdeFila(p: FilaPerfilCarga): PerfilPlano {
  return {
    hoja: p.hoja, filaEncabezado: p.filaEncabezado, primeraFilaDatos: p.primeraFilaDatos,
    colCodigo: p.colCodigo, colCodigoFragmentos: normalizarCodigoFragmentos(p.colCodigoFragmentos),
    colNombre: p.colNombre, colSaldoInicial: p.colSaldoInicial,
    colDebitos: p.colDebitos, colCreditos: p.colCreditos, colSaldoFinal: p.colSaldoFinal,
    colSaldoFinalDebito: p.colSaldoFinalDebito, colSaldoFinalCredito: p.colSaldoFinalCredito, colTercero: p.colTercero,
    colNombreTercero: p.colNombreTercero, colTipoDocumentoTercero: p.colTipoDocumentoTercero, colDvTercero: p.colDvTercero,
    signoCredito: p.signoCredito === "magnitud" ? "magnitud" : "firmado",
    reglaDetalleTipo:
      p.reglaDetalleTipo === "columna"
        ? "columna"
        : p.reglaDetalleTipo === "movimiento"
          ? "movimiento"
          : "prefijo",
    reglaDetalleColumna: p.reglaDetalleColumna, reglaDetalleValor: p.reglaDetalleValor,
    agregarPorTercero: p.agregarPorTercero,
    prefijoDocumentoTercero: p.prefijoDocumentoTercero ?? null,
    subtotalesTercero: normalizarSubtotalesTercero(p.subtotalesTercero),
  };
}

// Paso 2 — «análisis por cuentas»: agrega las filas de MOVIMIENTO del staging por
// código de cuenta (suma terceros/auxiliares del mismo código) → `CuentaCruda[]`
// listo para `persistirCargue`. Los Decimal de Prisma se convierten a number.
type FilaStaging = { codigo: string; nombre: string; saldoInicial: unknown; debitos: unknown; creditos: unknown; saldoFinal: unknown };
function agregarStagingPorCuenta(filas: FilaStaging[]): CuentaCruda[] {
  const m = new Map<string, CuentaCruda>();
  for (const f of filas) {
    const si = Number(f.saldoInicial), db = Number(f.debitos), cr = Number(f.creditos), sf = Number(f.saldoFinal);
    const prev = m.get(f.codigo);
    if (!prev) m.set(f.codigo, { code: f.codigo, name: f.nombre, prevBalance: si, balance: sf, debitos: db, creditos: cr });
    else {
      prev.prevBalance += si;
      prev.balance += sf;
      prev.debitos = (prev.debitos ?? 0) + db;
      prev.creditos = (prev.creditos ?? 0) + cr;
    }
  }
  return [...m.values()];
}

/**
 * Análisis por cuentas del STAGING de un lote: relee TODAS las filas (no solo
 * `movimiento`, para poder reclasificar), colapsa terceros, reclasifica
 * repetidos/no imputables/huérfanas, excluye omitidas y subtotales duplicados, y
 * agrega por código. Es EXACTAMENTE lo que se promoverá a oficial — lo comparten
 * la promoción (`promoverStagingAOficial`) y la auditoría pre-carga
 * (`auditarCargaBalance`), para que ambas vean lo mismo. `[]` si el lote no existe.
 */
function cuentasDesdeFilasStaging(filasStaging: FilaBorrador[]): CuentaCruda[] {
  // Todas las pasadas siguientes mutan las filas. Trabajar sobre clones permite
  // reutilizar esta misma función durante la creación atómica del borrador sin
  // alterar los datos exactos que se insertarán en staging.
  const filasClonadas = filasStaging.map((fila) => ({ ...fila }));
  // Balance ABIERTO POR TERCERO → colapsar el detalle y cargar por CUENTA (lógica
  // separada; los demás informes no se tocan). Las cuentas quedan como imputables.
  let rows = esBalancePorTercero(filasClonadas)
    ? colapsarTerceros(filasClonadas)
    : filasClonadas;
  // Tercero con NIT pegado al sufijo del código: consolida por cuenta antes de
  // aplicar las demás reglas del borrador.
  if (esBalancePorTerceroSufijo(rows)) rows = consolidarTercerosPorSufijo(rows);
  // Normaliza rollups SIIGO y evita cargar como cuentas las filas de detalle NIT.
  corregirCodigosPlaceholder(rows);
  marcarCuentaNit(rows);
  // RE-LISTADO CON GUIONES: marca como omitidas las filas «1105-05-04»/«*SIN NOMBRE*»
  // redundantes (que duplican una fila plana existente); NO se cargan (el filtro
  // `!f.omitida` de abajo las excluye), conservando el código plano que cuadra.
  marcarRelistadoGuiones(rows);
  reclasificarRepetidos(rows); // código repetido → movimiento
  reclasificarNoImputables(rows); // pie/total sin código («Total general», marca ERP) → total
  // Omite pies/notas, cuentas de orden 8/9 y totales de sucursal; respeta los
  // rescates manuales del tri-estado `omitida`.
  marcarNoContables(rows);
  // Agrupadora huérfana (sin hijos, con saldo) → movimiento: el ERP la exportó sin
  // desglose; si no, su saldo se pierde al cargar. También recupera lotes viejos.
  // PRESERVA las agrupadoras FORZADAS por el auditor (movimiento→agrupadora del
  // borrador): sin la opción, una conversión manual cuyas hijas se asignaron por
  // `padreManual` (hermanas de igual longitud que NUNCA anidan solas) se revertía
  // aquí y su saldo se cargaba DOBLE (la cuenta + sus hijas). Mismo criterio que
  // la vista del borrador, que es lo que el auditor aprobó en pantalla.
  reclasificarHuerfanas(rows, { preservarAgrupadorasForzadas: true });
  // Filas OMITIDAS: se conservan en el crudo pero NO se vuelcan al balance oficial.
  const mov = rows.filter((f) => f.tipoFila === "movimiento" && !f.omitida);
  // Excluye subtotales DUPLICADOS (6 díg con detalle 8 díg idéntico) para no doblar.
  const dup = marcarSubtotalesDuplicados(mov);
  const movNetas = mov.filter((f) => !dup.has(f));
  if (movNetas.length === 0) return [];
  // Respeta como hojas los imputables de nivel alto (código repetido/desacople) que
  // el filtro por prefijo de `calcularBalance`/`persistirCargue` descartaría.
  return conForzarHoja(agregarStagingPorCuenta(movNetas));
}

async function cuentasDesdeStaging(loteId: string): Promise<CuentaCruda[]> {
  const staged = await prisma.balanceImportacionStaging.findMany({
    where: { loteId },
    orderBy: { filaNum: "asc" },
    select: { filaNum: true, codigo: true, codigoCrudo: true, nombre: true, nivel: true, tipoFila: true, tipoFilaForzado: true, desacoplada: true, omitida: true, padreManual: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
  });
  const filasStaging: FilaBorrador[] = staged.map((f) => ({
    // TRI-ESTADO durable: null (BD) = «sin tocar» → undefined (elegible para el marcado
    // del re-listado con guiones); false = RESCATADA a mano → cuenta y SÍ se carga
    // (el override manual gana); true = omitida → no se carga.
    filaNum: f.filaNum, codigo: f.codigo, codigoCrudo: f.codigoCrudo, nombre: f.nombre, nivel: f.nivel, tipoFila: f.tipoFila as TipoFila,
    tipoFilaForzado: f.tipoFilaForzado === "agrupadora" || f.tipoFilaForzado === "movimiento" ? f.tipoFilaForzado : null,
    // Ediciones manuales GUARDADAS del borrador: sin `padreManual` el árbol de la
    // promoción NO cuelga las hijas asignadas a mano y una agrupadora convertida
    // quedaría "huérfana" (→ se revertiría a movimiento y contaría doble).
    desacoplada: f.desacoplada,
    omitida: f.omitida ?? undefined,
    padreManual: f.padreManual,
    saldoInicial: Number(f.saldoInicial), debitos: Number(f.debitos), creditos: Number(f.creditos), saldoFinal: Number(f.saldoFinal),
  }));
  return cuentasDesdeFilasStaging(filasStaging);
}

/**
 * Conserva el rótulo real de las cuentas agrupadoras de seis dígitos tal como
 * venía en el archivo del cliente. El cálculo oficial solo recibe movimientos,
 * por lo que sin esta lectura se perdería el nombre de la fila agrupadora y
 * podría terminar guardándose el nombre del estándar Russell.
 */
async function nombresGrupoDesdeStaging(loteId: string): Promise<Map<string, string>> {
  const filas = await prisma.balanceImportacionStaging.findMany({
    where: { loteId },
    orderBy: { filaNum: "asc" },
    select: { codigo: true, nombre: true, tipoFila: true, tipoFilaForzado: true },
  });
  const nombres = new Map<string, string>();
  const candidatas = filas.filter((fila) => limpiarCodigo(fila.codigo).length === 6 && fila.nombre.trim().length > 0);
  // La agrupadora explícita es la fuente más fiel. Las filas de movimiento de
  // seis dígitos quedan como respaldo para PUC planos que no exportan rollups.
  for (const fila of [...candidatas.filter((f) => f.tipoFilaForzado === "agrupadora" || f.tipoFila === "agrupadora"), ...candidatas]) {
    const codigo = limpiarCodigo(fila.codigo);
    if (!nombres.has(codigo)) nombres.set(codigo, fila.nombre.trim());
  }
  return nombres;
}

/**
 * Mantiene actualizado el snapshot ligero que consume la LISTA de borradores.
 * El cálculo completo se paga una sola vez al guardar cambios del borrador, no
 * cada vez que cualquier usuario abre `/balance/borradores`.
 *
 * Llamar DESPUÉS de incrementar `revision_contenido`: el resumen del cuadre guarda
 * la revisión con que se calculó y la lista lo descarta si no coincide.
 */
type ClienteResumenBorrador = Pick<
  TransactionClient,
  "balanceImportacionStaging" | "balanceImportacionLote"
>;

async function actualizarResumenLoteBorrador(
  loteId: string,
  db: ClienteResumenBorrador = prisma,
) {
  const [staged, lote] = await Promise.all([
    db.balanceImportacionStaging.findMany({
      where: { loteId },
      orderBy: { filaNum: "asc" },
      select: SELECT_STAGING_CUADRE,
    }),
    db.balanceImportacionLote.findUnique({ where: { loteId }, select: { revisionContenido: true } }),
  ]);
  if (staged.length === 0 || !lote) return;

  const filas = filasBorradorDeStaging(staged);
  // Antes del diagnóstico, que MUTA `filas`.
  const resumenCuadre = resumenCuadreDeFilas(filas, reubicacionesAprobadasDeStaging(staged), lote.revisionContenido);
  // Mismo criterio que la vista de detalle: una agrupadora forzada a mano no se
  // revierte aunque quede sin hijas, así los contadores de la lista coinciden.
  const diagnostico = construirVistaBorrador(filas, { preservarAgrupadorasForzadas: true }).diagnostico;

  await db.balanceImportacionLote.updateMany({
    where: { loteId },
    data: {
      cuentasMovimiento: diagnostico.movimientos,
      filasLeidas: diagnostico.filas,
      partidaDobleDiff: diagnostico.partidaDobleDiff,
      ecuacionDiff: diagnostico.ecuacionDiff,
      cuadrado: diagnostico.cuadrado,
      resumenCuadre,
    },
  });
}

/** Filas del staging de un lote en el formato PURO de correcciones (Decimal→number). */
async function filasStagingCorreccion(
  loteId: string,
  db: Pick<TransactionClient, "balanceImportacionStaging"> = prisma,
): Promise<FilaStagingCorreccion[]> {
  const rows = await db.balanceImportacionStaging.findMany({
    where: { loteId },
    orderBy: { filaNum: "asc" },
    select: {
      filaNum: true, codigo: true, codigoCrudo: true, nombre: true, tipoFila: true, tipoFilaForzado: true,
      saldoInicial: true, debitos: true, creditos: true, saldoFinal: true,
      desacoplada: true, omitida: true, padreManual: true,
      justificacionReubicacion: true, reubicacionRevisadaPor: true,
      reubicacionRevisadaPorId: true, reubicacionRevisadaEn: true,
    },
  });
  return rows.map((f) => ({
    filaNum: f.filaNum, codigo: f.codigo, codigoCrudo: f.codigoCrudo, nombre: f.nombre, tipoFila: f.tipoFila,
    tipoFilaForzado: f.tipoFilaForzado === "agrupadora" || f.tipoFilaForzado === "movimiento" ? f.tipoFilaForzado : null,
    saldoInicial: Number(f.saldoInicial), debitos: Number(f.debitos), creditos: Number(f.creditos), saldoFinal: Number(f.saldoFinal),
    desacoplada: f.desacoplada, omitida: f.omitida, padreManual: f.padreManual,
    justificacionReubicacion: f.justificacionReubicacion,
    reubicacionRevisadaPor: f.reubicacionRevisadaPor,
    reubicacionRevisadaPorId: f.reubicacionRevisadaPorId,
    reubicacionRevisadaEn: f.reubicacionRevisadaEn,
  }));
}

type FilaPersistenciaBorrador = FilaCruda & {
  tipoFilaForzado: "agrupadora" | "movimiento" | null;
  desacoplada: boolean;
  omitida: boolean | null;
  padreManual: number | null;
};

function filaPersistenciaAStagingCorreccion(
  fila: FilaPersistenciaBorrador,
): FilaStagingCorreccion {
  return {
    filaNum: fila.filaNum,
    codigo: fila.codigo,
    codigoCrudo: fila.codigoCrudo,
    nombre: fila.nombre,
    tipoFila: fila.tipoFila,
    tipoFilaForzado: fila.tipoFilaForzado,
    saldoInicial: fila.saldoInicial,
    debitos: fila.debitos,
    creditos: fila.creditos,
    saldoFinal: fila.saldoFinal,
    desacoplada: fila.desacoplada,
    omitida: fila.omitida,
    padreManual: fila.padreManual,
  };
}

function filaPersistenciaABorrador(
  fila: FilaPersistenciaBorrador,
): FilaBorrador {
  return {
    filaNum: fila.filaNum,
    codigo: fila.codigo,
    codigoCrudo: fila.codigoCrudo,
    nombre: fila.nombre,
    nivel: fila.nivel,
    tipoFila: fila.tipoFila,
    tipoFilaForzado: fila.tipoFilaForzado,
    desacoplada: fila.desacoplada,
    omitida: fila.omitida ?? undefined,
    padreManual: fila.padreManual,
    saldoInicial: fila.saldoInicial,
    debitos: fila.debitos,
    creditos: fila.creditos,
    saldoFinal: fila.saldoFinal,
  };
}

function prepararFilasConCorreccionesGuardadas(
  filasCrudas: FilaCruda[],
  correcciones: CorreccionCuenta[],
): {
  filas: FilaPersistenciaBorrador[];
  cuentasAplicadas: string[];
  cantidad: number;
} {
  const filas: FilaPersistenciaBorrador[] = filasCrudas.map((fila) => ({
    ...fila,
    tipoFilaForzado: null,
    desacoplada: false,
    omitida: null,
    padreManual: null,
  }));
  if (correcciones.length === 0) {
    return { filas, cuentasAplicadas: [], cantidad: 0 };
  }

  const plan = planAplicarCorrecciones(
    filas.map(filaPersistenciaAStagingCorreccion),
    correcciones,
  );
  const porFila = new Map(filas.map((fila) => [fila.filaNum, fila]));
  for (const cambio of plan.cambios) {
    const fila = porFila.get(cambio.filaNum);
    if (!fila) continue;
    if (cambio.tipoFila !== undefined) fila.tipoFila = cambio.tipoFila;
    if (cambio.tipoFilaForzado !== undefined) {
      fila.tipoFilaForzado = cambio.tipoFilaForzado;
    }
    if (cambio.desacoplada !== undefined) fila.desacoplada = cambio.desacoplada;
    if (cambio.omitida !== undefined) fila.omitida = cambio.omitida;
    if (cambio.padreManual !== undefined) fila.padreManual = cambio.padreManual;
  }
  return {
    filas,
    cuentasAplicadas: plan.cuentasAplicadas,
    cantidad: plan.cambios.length,
  };
}

/**
 * MEMORIZA en el perfil del cliente las correcciones por cuenta (upsert por
 * clienteId+cuenta; solo pisa los campos que la corrección trae). LANZA si la BD
 * falla — el llamador decide si es best-effort. Devuelve cuántas cuentas quedaron.
 */
async function memorizarCorreccionesCliente(
  clienteId: number,
  correcciones: CorreccionCuenta[],
  usuario: string | null,
  db: Pick<TransactionClient, "$executeRaw"> = prisma,
): Promise<number> {
  if (correcciones.length === 0) return 0;
  const ahora = new Date();
  const correccionesJson = JSON.stringify(
    correcciones.map((correccion) => ({
      cuenta: correccion.cuenta,
      nombre: correccion.nombre,
      actualizar_nombre: !!correccion.nombre,
      tipo_fila_forzado: correccion.tipoFilaForzado,
      actualizar_tipo_fila_forzado: correccion.tipoFilaForzado != null,
      desacoplada: correccion.desacoplada,
      actualizar_desacoplada: correccion.desacoplada != null,
      omitida: correccion.omitida,
      actualizar_omitida: correccion.omitida != null,
      padre_codigo: correccion.padreCodigo ?? null,
      actualizar_padre_codigo: correccion.padreCodigo !== undefined,
    })),
  );
  // Una sentencia y un commit: evita cientos de viajes y que solo una parte del
  // perfil quede memorizada si la conexión falla entre lotes.
  await db.$executeRaw(Prisma.sql`
    WITH datos AS (
      SELECT *
      FROM jsonb_to_recordset(${correccionesJson}::jsonb) AS entrada(
        cuenta text,
        nombre text,
        actualizar_nombre boolean,
        tipo_fila_forzado text,
        actualizar_tipo_fila_forzado boolean,
        desacoplada boolean,
        actualizar_desacoplada boolean,
        omitida boolean,
        actualizar_omitida boolean,
        padre_codigo text,
        actualizar_padre_codigo boolean
      )
    )
    INSERT INTO "correcciones_carga_balance" (
      "cliente_id",
      "cuenta",
      "nombre",
      "tipo_fila_forzado",
      "desacoplada",
      "omitida",
      "padre_codigo",
      "actualizado_por",
      "creado_en",
      "actualizado_en"
    )
    SELECT
      ${clienteId},
      dato.cuenta,
      dato.nombre,
      dato.tipo_fila_forzado,
      dato.desacoplada,
      dato.omitida,
      dato.padre_codigo,
      ${usuario},
      ${ahora},
      ${ahora}
    FROM datos AS dato
    ON CONFLICT ("cliente_id", "cuenta") DO UPDATE
    SET
      "nombre" = CASE
        WHEN (
          SELECT actual.actualizar_nombre
          FROM datos AS actual
          WHERE actual.cuenta = EXCLUDED."cuenta"
        ) THEN EXCLUDED."nombre"
        ELSE "correcciones_carga_balance"."nombre"
      END,
      "tipo_fila_forzado" = CASE
        WHEN (
          SELECT actual.actualizar_tipo_fila_forzado
          FROM datos AS actual
          WHERE actual.cuenta = EXCLUDED."cuenta"
        ) THEN EXCLUDED."tipo_fila_forzado"
        ELSE "correcciones_carga_balance"."tipo_fila_forzado"
      END,
      "desacoplada" = CASE
        WHEN (
          SELECT actual.actualizar_desacoplada
          FROM datos AS actual
          WHERE actual.cuenta = EXCLUDED."cuenta"
        ) THEN EXCLUDED."desacoplada"
        ELSE "correcciones_carga_balance"."desacoplada"
      END,
      "omitida" = CASE
        WHEN (
          SELECT actual.actualizar_omitida
          FROM datos AS actual
          WHERE actual.cuenta = EXCLUDED."cuenta"
        ) THEN EXCLUDED."omitida"
        ELSE "correcciones_carga_balance"."omitida"
      END,
      "padre_codigo" = CASE
        WHEN (
          SELECT actual.actualizar_padre_codigo
          FROM datos AS actual
          WHERE actual.cuenta = EXCLUDED."cuenta"
        ) THEN EXCLUDED."padre_codigo"
        ELSE "correcciones_carga_balance"."padre_codigo"
      END,
      "actualizado_por" = EXCLUDED."actualizado_por",
      "actualizado_en" = EXCLUDED."actualizado_en"
  `);
  return correcciones.length;
}

/**
 * RE-APLICA al staging de un lote las correcciones memorizadas del cliente, con
 * las mismas salvaguardas del guardado manual (ver `planAplicarCorrecciones`).
 * Actualiza el contador del lote (banner del borrador), el uso de cada corrección
 * y el resumen del encabezado EN EL MISMO COMMIT. Devuelve cuántas filas cambió.
 * LANZA si la BD falla: nunca deja filas corregidas con contador/snapshot viejos.
 */
async function aplicarCorreccionesGuardadasEnTransaccion(
  tx: TransactionClient,
  loteId: string,
  clienteId: number,
): Promise<number> {
  const lote = await tx.balanceImportacionLote.findUnique({
      where: { loteId },
      select: { clienteId: true },
    });
    if (!lote || lote.clienteId !== clienteId) {
      throw new Error("El borrador cambió de cliente o ya no existe.");
    }

    const guardadas = await tx.correccionCargaBalance.findMany({
      where: { clienteId },
    });
    if (guardadas.length === 0) return 0;
    const filas = await filasStagingCorreccion(loteId, tx);
    if (filas.length === 0) {
      throw new Error("El borrador no tiene filas para aplicar las correcciones.");
    }
    const correcciones: CorreccionCuenta[] = guardadas.map((g) => ({
      cuenta: g.cuenta,
      nombre: g.nombre,
      tipoFilaForzado:
        g.tipoFilaForzado === "agrupadora" || g.tipoFilaForzado === "movimiento"
          ? g.tipoFilaForzado
          : null,
      desacoplada: g.desacoplada,
      omitida: g.omitida,
      // En un lote NUEVO `padreManual` nace null: el `padreCodigo` null
      // memorizado (quitar override) queda inerte, como debe.
      padreCodigo: g.padreCodigo,
    }));
    const plan = planAplicarCorrecciones(filas, correcciones);
    if (plan.cambios.length === 0) return 0;

    const cambiosJson = JSON.stringify(
      plan.cambios.map((cambio) => ({
        fila_num: cambio.filaNum,
        aplicar_tipo_fila: cambio.tipoFila !== undefined,
        tipo_fila: cambio.tipoFila ?? null,
        aplicar_tipo_fila_forzado: cambio.tipoFilaForzado !== undefined,
        tipo_fila_forzado: cambio.tipoFilaForzado ?? null,
        aplicar_desacoplada: cambio.desacoplada !== undefined,
        desacoplada: cambio.desacoplada ?? null,
        aplicar_omitida: cambio.omitida !== undefined,
        omitida: cambio.omitida ?? null,
        aplicar_padre_manual: cambio.padreManual !== undefined,
        padre_manual: cambio.padreManual ?? null,
      })),
    );
    const filasActualizadas = await tx.$executeRaw(Prisma.sql`
      UPDATE "balance_importacion_staging" AS staging
      SET
        "tipo_fila" = CASE
          WHEN dato.aplicar_tipo_fila THEN dato.tipo_fila
          ELSE staging."tipo_fila"
        END,
        "tipo_fila_forzado" = CASE
          WHEN dato.aplicar_tipo_fila_forzado THEN dato.tipo_fila_forzado
          ELSE staging."tipo_fila_forzado"
        END,
        "desacoplada" = CASE
          WHEN dato.aplicar_desacoplada THEN dato.desacoplada
          ELSE staging."desacoplada"
        END,
        "omitida" = CASE
          WHEN dato.aplicar_omitida THEN dato.omitida
          ELSE staging."omitida"
        END,
        "padre_manual" = CASE
          WHEN dato.aplicar_padre_manual THEN dato.padre_manual
          ELSE staging."padre_manual"
        END
      FROM jsonb_to_recordset(${cambiosJson}::jsonb) AS dato(
        fila_num integer,
        aplicar_tipo_fila boolean,
        tipo_fila text,
        aplicar_tipo_fila_forzado boolean,
        tipo_fila_forzado text,
        aplicar_desacoplada boolean,
        desacoplada boolean,
        aplicar_omitida boolean,
        omitida boolean,
        aplicar_padre_manual boolean,
        padre_manual integer
      )
      WHERE staging."lote_id" = ${loteId}
        AND staging."fila_num" = dato.fila_num
    `);
    if (filasActualizadas !== plan.cambios.length) {
      throw new Error("No se pudieron aplicar todas las correcciones del borrador.");
    }

    const loteActualizado = await tx.balanceImportacionLote.updateMany({
      where: { loteId, clienteId },
      data: {
        correccionesAplicadas: { increment: plan.cambios.length },
        revisionContenido: { increment: 1 },
      },
    });
    if (loteActualizado.count !== 1) {
      throw new Error("No se pudo actualizar el resumen de correcciones del borrador.");
    }
    await tx.correccionCargaBalance.updateMany({
      where: { clienteId, cuenta: { in: plan.cuentasAplicadas } },
      data: { vecesAplicada: { increment: 1 }, ultimoUsoEn: new Date() },
    });
    await actualizarResumenLoteBorrador(loteId, tx);
  return plan.cambios.length;
}

// Promueve un LOTE de staging a balance OFICIAL desde la página del borrador
// (`cargarBorrador`, con el encabezado persistido). Relee el staging,
// hace el análisis por cuentas, persiste y PURGA el lote (staging + encabezado).
type MetaPromocion = {
  loteId: string;
  clientId: number;
  periodoInicio: string;
  periodoFin: string;
  rolLabel: string;
  archivoNombre: string;
  archivoTam: string;
  nitDetectado: string | null;
  nitFuente: ResumenAuditoria["nit"]["fuente"];
  convencionCredito: string;
  filasLeidas: number;
  filasExcluidas: number;
  filasDescuadre: number;
  cuentasMovimiento: number;
  cuentas: number;
  cuentasAgrupadoras: number;
  revisionContenido: number;
  /** Apertura DECLARADA en el borrador (obligatoria): viaja al encabezado oficial. */
  aperturaBalance: AperturaBalance;
  cuadreArchivo: { totalDebitos: number; totalCreditos: number } | null; // solo el modal lo trae
  proveedorIA?: ProveedorIABalance;
  /** Nota aclaratoria opcional: solo cuenta cuando el borrador cuadra. */
  comentarioPromocion?: string | null;
  /** Un comentario por condición que falla (descuadre o diferencia del archivo fuente). */
  comentariosDescuadre?: ComentariosDescuadre;
  /** Archivos del balance cuando llegó partido en varias partes ([] = uno solo). */
  archivosCargue?: ParteArchivoBalance[];
};
async function promoverStagingAOficial(p: MetaPromocion, contexto: string): Promise<ImportBalanceState> {
  // Análisis por cuentas sobre el staging del lote (MOVIMIENTO agregado por código).
  // El staging es la ÚNICA fuente: sin él no hay nada que promover (ya no existe el
  // respaldo `importReady` del payload — dejó de viajar al cliente).
  let importReadyFinal: CuentaCruda[];
  let nombresGrupoCliente: Map<string, string>;
  let filasControlFinal: FilaStagingCorreccion[];
  try {
    [importReadyFinal, nombresGrupoCliente, filasControlFinal] = await Promise.all([
      cuentasDesdeStaging(p.loteId),
      nombresGrupoDesdeStaging(p.loteId),
      filasStagingCorreccion(p.loteId),
    ]);
  } catch (e) {
    return { ok: false, message: mensajeErrorBD(contexto, e) };
  }
  if (importReadyFinal.length === 0) return { ok: false, message: "El borrador ya no existe o no tiene cuentas para cargar. Vuelve a leer el archivo." };
  const revisionesFinales = evaluarRevisionesReubicacionStaging(filasControlFinal);
  if (revisionesFinales.riesgosPendientes.length > 0) {
    const ejemplo = revisionesFinales.riesgosPendientes[0];
    return {
      ok: false,
      message: `Hay ${revisionesFinales.riesgosPendientes.length} reubicación(es) entre clases contables sin revisar. Revisa ${ejemplo.codigoCrudo || ejemplo.codigo} (${ejemplo.nombre}) antes de cargar el balance.`,
    };
  }
  const intervencionManual = {
    omitidas: filasControlFinal.filter((fila) => fila.omitida === true).length,
    reparentadas: filasControlFinal.filter((fila) => fila.padreManual != null).length,
    desacopladas: filasControlFinal.filter((fila) => fila.desacoplada).length,
  };

  // Cuadre contra la fila TOTALES del archivo (solo el flujo del modal lo trae). Σ
  // firmada: las reversas restan del lado correcto. No bloquea; marca descuadre.
  let cuadreTotales: CuadreTotales | null = null;
  if (p.cuadreArchivo) {
    const sumaDebitos = importReadyFinal.reduce((s, r) => s + (r.debitos ?? 0), 0);
    const sumaCreditos = importReadyFinal.reduce((s, r) => s + (r.creditos ?? 0), 0);
    cuadreTotales = construirCuadre({ detectado: true, debitos: p.cuadreArchivo.totalDebitos, creditos: p.cuadreArchivo.totalCreditos }, sumaDebitos, sumaCreditos);
  }

  try {
    const cliente = await prisma.client.findUnique({ where: { id: p.clientId }, select: { name: true, nit: true, erpId: true } });
    if (!cliente) return { ok: false, message: "El cliente seleccionado ya no existe." };
    if (cliente.erpId == null) {
      return { ok: false, message: "El cliente no tiene un ERP asignado. Asígnalo en Configuración › Clientes antes de cargar el balance." };
    }

    const period = etiquetaPeriodo(p.periodoInicio, p.periodoFin);
    const periodos = { inicial: p.periodoInicio, final: p.periodoFin };
    const [cuentasEstandar, user, umbrales] = await Promise.all([
      getCuentasEstandar(),
      getCurrentUser(),
      getUmbralesAlertas(),
    ]);

    // Recalcula la advertencia desde el staging que se va a consumir. El hidden
    // del formulario solo mejora la UX: no decide qué constancia se persiste ni
    // permite omitir la justificación obligatoria. Esta pasada reproduce las
    // mismas reubicaciones aprobadas y el mismo modo de vista del borrador.
    const filasBorrador: FilaBorrador[] = filasControlFinal.map((fila) => ({
      ...fila,
      nivel: /^\d+$/.test(fila.codigo) ? fila.codigo.length : null,
      tipoFila: fila.tipoFila as FilaBorrador["tipoFila"],
      omitida: fila.omitida ?? undefined,
    }));
    const vistaFuente = construirVistaBorrador(
      filasBorrador.map((fila) => ({ ...fila })),
      {
        preservarAgrupadorasForzadas: true,
        consolidarAuxiliares: true,
        umbrales,
      },
    );
    const riesgosFuente = detectarManipulacionesRiesgosas(filasBorrador);
    const filasAprobadas = new Set(
      revisionesFinales.revisionesAprobadas.map((revision) => revision.filaNum),
    );
    const explicacionesFuente = calcularExplicacionesClaseReubicacion(
      riesgosFuente,
      filasAprobadas,
      new Set(vistaFuente.filasContabilizadas),
      {
        "1": vistaFuente.validacion.activoDiff,
        "2": vistaFuente.validacion.pasivoDiff,
        "3": vistaFuente.validacion.patrimonioDiff,
        "4": vistaFuente.validacion.ingresosDiff,
        "5": vistaFuente.validacion.gastosDiff,
        "6": vistaFuente.validacion.costosDiff,
      },
    );
    const hallazgosFuente = filtrarHallazgosClaseResueltos(
      vistaFuente.hallazgos,
      explicacionesFuente,
    );
    const advertenciaArchivoFuente = esDescuadreDelArchivoFuente(
      vistaFuente.validacion,
      vistaFuente.partidaDoble,
      hallazgosFuente,
    );
    // Las 4 condiciones (ecuación, partida doble, clases y agrupadoras) con el umbral vigente. Cada
    // una que falla pide SU comentario, y la diferencia del archivo fuente es la ecuación: se
    // exigen sobre este veredicto recalculado en el servidor, nunca sobre lo que dijo el navegador.
    const veredictoFuente = evaluarCuadreBorrador(
      resumirCuadreBorrador(vistaFuente, filasBorrador, filasAprobadas, 0),
      umbrales,
    );
    const motivosFuente: MotivoDescuadre[] = veredictoFuente.estado === "descuadrado" ? [...veredictoFuente.motivos] : [];
    // La constancia del archivo fuente siempre lleva la ecuación, aunque el veredicto no la traiga.
    if (advertenciaArchivoFuente && !motivosFuente.some((m) => m.tipo === "ecuacion")) {
      motivosFuente.unshift({ tipo: "ecuacion", monto: vistaFuente.validacion.ecuacionDiff });
    }
    const tiposRequeridos = tiposComentarioRequeridos(motivosFuente, advertenciaArchivoFuente);
    let comentarioPromocion: string | null;
    let descuadreBorrador: DescuadreAlCargar | null = null;
    if (tiposRequeridos.length > 0) {
      const comentarios = validarComentariosDescuadre(p.comentariosDescuadre ?? {}, tiposRequeridos, advertenciaArchivoFuente);
      if (!comentarios.ok) return { ok: false, message: comentarios.message };
      descuadreBorrador = constanciaDescuadre(
        motivosConComentario(motivosFuente, comentarios.comentarios),
        umbrales,
        advertenciaArchivoFuente ? "archivo_fuente" : "borrador",
      );
      // En texto plano para la auditoría y el historial de versiones (la constancia es la fuente).
      comentarioPromocion = textoPlanoComentarios(descuadreBorrador);
    } else {
      const nota = validarComentarioPromocion(p.comentarioPromocion, false);
      if (!nota.ok) return { ok: false, message: nota.message };
      comentarioPromocion = nota.comentario;
    }
    const diferenciaArchivoFuente = advertenciaArchivoFuente
      ? vistaFuente.validacion.ecuacionDiff
      : null;

    const { id, version, calc, reutilizado } = await persistirCargue({
      loteId: p.loteId, clientId: p.clientId, clienteName: cliente.name, clienteNit: cliente.nit,
      revisionContenido: p.revisionContenido,
      period, periodos, importReady: importReadyFinal, cuentasEstandar,
      archivoNombre: p.archivoNombre, archivoTam: p.archivoTam,
      uploadedBy: user?.name ?? "—", uploadedById: user?.id ?? null, rolLabel: p.rolLabel,
      cuadreTotales, umbrales,
      proveedorIA: p.proveedorIA,
      comentarioPromocion,
      advertenciaArchivoFuente,
      diferenciaArchivoFuente,
      descuadreBorrador,
      revisionesReubicacion: revisionesFinales.revisionesAprobadas,
      nombresGrupoCliente,
      aperturaBalance: p.aperturaBalance,
      archivosCargue: p.archivosCargue,
      meta: {
        estandar: TIPO_BALANCE_CARGA, convencionCredito: p.convencionCredito,
        filasLeidas: p.filasLeidas, filasExcluidas: p.filasExcluidas, filasDescuadre: p.filasDescuadre,
      },
    });

    // La promoción NUEVA ya consumió staging + encabezado dentro de la misma
    // transacción que creó el balance. El diagnóstico sobrevive a esa purga y
    // sigue siendo best-effort; un reintento idempotente no duplica el cierre.
    if (!reutilizado) {
      try {
        await cerrarDiagnostico({
          loteId: p.loteId, resultado: "cargado",
          cuadradoFinal: calc.balanced && calc.movimientosCuadran,
          manual: intervencionManual,
        });
      } catch {
        /* best-effort */
      }
    }
    invalidarStagingBorrador(p.loteId);

    const auditoria: ResumenAuditoria = {
      filasLeidas: p.filasLeidas, filasExcluidas: p.filasExcluidas, filasImportables: p.cuentas, filasDescuadre: p.filasDescuadre,
      cuentasMovimiento: p.cuentasMovimiento, cuentasAgrupadoras: p.cuentasAgrupadoras,
      nit: { valor: p.nitDetectado, fuente: p.nitFuente },
      periodoInicial: { valor: p.periodoInicio, fuente: "FUENTE" },
      periodoFinal: { valor: p.periodoFin, fuente: "FUENTE" },
      estandar: TIPO_BALANCE_CARGA,
      convencionCredito: p.convencionCredito === "magnitud" ? "magnitud" : "firmado",
    };

    return {
      ok: true,
      resumen: {
        id, cliente: cliente.name, period, version,
        cuentas: calc.totalRows, mapped: calc.mapped, unmapped: calc.unmapped, balanced: calc.balanced,
        auditoria,
      },
    };
  } catch (e) {
    // El bloqueo por conciliación en firme y la versión nueva sobre una vigente cerrada son
    // rechazos de negocio, no fallos de BD: el usuario debe ver qué lo impide.
    if (e instanceof ErrorConciliacionEnFirme || e instanceof ErrorVersionSobreCerrada) return { ok: false, message: e.message };
    return { ok: false, message: mensajeErrorBD(contexto, e) };
  }
}

/**
 * «Cerrar balance» (18/Oct/2026): deja el balance inmutable y habilita a los módulos a conciliar
 * contra él. Ya no hay «versión oficial» ni traslado del cierre de una conciliación: un balance se
 * cierra cuando es la versión vigente de su línea, todos los vigentes de su corte coinciden con él en
 * saldos finales y el prevalidador está aprobado (`evaluarCierreBalance`). Todo se decide dentro de
 * la transacción: primero se recalculan las comparaciones del corte, así un par «sin comparar» se
 * resuelve aquí mismo y una diferencia nueva no se escapa.
 */
export async function freezeBalance(formData: FormData): Promise<ActionState> {
  // Primer gate: sesión + permiso de rol (antes de tocar la BD).
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = parseId(formData.get("id"));
  if (!id) return { ok: false, message: "Balance inexistente." };
  // Segundo gate: ser el senior asignado al cliente del balance (o administrador).
  const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: await clienteDeBalance(id) });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    const [user, ctxAlertas] = await Promise.all([getCurrentUser(), contextoAlertas()]);
    const umbralCorte = ctxAlertas.umbrales.corte_saldo_final;
    const resultado = await transaccionSerializable(async (tx) => {
      const referencia = await tx.balancePruebaEncabezado.findUnique({ where: { id } });
      if (!referencia) return { ok: false as const, message: "Balance inexistente." };

      // Orden global: prevalidador-catalogo → balance-oficial → conciliacion-cierre → balance-corte.
      await tomarCandadoTransaccion(tx, "prevalidador-catalogo");
      await tomarCandadoTransaccion(tx, `balance-oficial:${referencia.clienteId}:${referencia.periodo}`);

      const balance = await tx.balancePruebaEncabezado.findUnique({ where: { id } });
      if (!balance) return { ok: false as const, message: "Balance inexistente." };
      if (balance.estaCongelado) {
        return { ok: true as const, message: "El balance ya estaba cerrado.", balance, congelado: false };
      }

      // Defensa en firme: una conciliación del mismo mes de corte cerrada contra OTRO balance (otro
      // día del mes, o la versión anterior de esta línea) no puede quedar contradicha por este. Es el
      // mismo predicado que admite o rechaza cargar la versión (`evaluarCambiosBloqueados`).
      const cierresAjenos = (await cierresFirmes(balance.clienteId, balance, tx)).filter((c) => c.balanceEncabezadoId !== id);
      if (cierresAjenos.length > 0) {
        // Mismo candado que toma el desbloqueo: no cruzarse con uno concurrente.
        const candados = [...new Set(cierresAjenos.map((c) => `conciliacion-cierre:${balance.clienteId}:${c.moduloCodigo}:${c.periodo}`))].sort();
        for (const clave of candados) await tomarCandadoTransaccion(tx, clave);
        const filas = await tx.balancePruebaDetalle.findMany({
          where: { encabezadoId: id },
          select: { cuenta8: true, cuenta6Russell: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
        });
        try {
          await exigirCargueCompatibleConCierres(balance.clienteId, balance, filas.map((f) => ({
            cuenta8: f.cuenta8, cuenta6Russell: f.cuenta6Russell,
            saldoInicial: Number(f.saldoInicial), debitos: Number(f.debitos), creditos: Number(f.creditos), saldoFinal: Number(f.saldoFinal),
          })), tx);
        } catch (e) {
          if (e instanceof ErrorConciliacionEnFirme) return { ok: false as const, message: e.message, bloqueadoPor: e.cierres, balance };
          throw e;
        }
      }

      // Comparaciones del corte al día (toma el candado `balance-corte`, el último del orden).
      const recalculo = await recalcularComparacionesDelCorteEn(tx, balance.clienteId, balance.periodoFin, umbralCorte);
      const insumos = await insumosCierreBalanceEn(tx, balance, umbralCorte);
      // El prevalidador se recalcula en la MISMA transacción y se contrasta su huella con la última
      // revisión: no se confía en lo que mostró la pantalla.
      const contextoPrevalidador = await cargarContextoPrevalidadorBalance(id, tx);
      // Cada saldo contrario a la naturaleza sobre el umbral necesita su «Dar OK» (20/Oct/2026).
      const alertasCierre = await resumenAlertasDeBalance(tx, id, ctxAlertas);
      const evaluacion = evaluarCierreBalance({
        balanceId: id,
        ...insumos,
        mensajePrevalidador: mensajePrevalidadorParaCerrar(contextoPrevalidador),
        saldosContrariosPendientes: alertasCierre.naturaleza.pendientes,
      });
      if (!evaluacion.ok) {
        // Lo recalculado se guarda igual (la transacción no se revierte): la pantalla ya lo verá.
        return { ok: false as const, message: mensajeCierreBloqueado(evaluacion.bloqueo), balance, nuevasInconsistencias: recalculo.nuevasInconsistencias };
      }

      await tx.balancePruebaEncabezado.update({
        where: { id },
        data: {
          estaCongelado: true,
          estado: ESTADO_CERRADO,
          congeladoPor: user?.name ?? "Sistema",
          congeladoEn: new Date(),
          // Si se había abierto para corregirlo, el aviso desaparece (la historia queda en la auditoría).
          descongeladoPor: null,
          descongeladoPorId: null,
          descongeladoEn: null,
          motivoDescongelado: null,
        },
      });
      return {
        ok: true as const,
        message: "Balance cerrado: los módulos ya pueden conciliar contra él.",
        balance,
        congelado: true,
        nuevasInconsistencias: recalculo.nuevasInconsistencias,
      };
    });

    if ("nuevasInconsistencias" in resultado && resultado.nuevasInconsistencias && resultado.balance) {
      await auditarInconsistenciasCorte(resultado.balance.clienteId, resultado.balance.periodoFin, resultado.nuevasInconsistencias, user?.name ?? "Sistema");
    }
    if (!resultado.ok) {
      if ("bloqueadoPor" in resultado && resultado.bloqueadoPor) {
        await registrarIntentoBloqueado({
          clienteId: resultado.balance.clienteId,
          entidad: `${resultado.balance.nombreCliente} · ${resultado.balance.periodo}`,
          operacion: `Cerrar la versión ${resultado.balance.version} del balance`,
          cierres: resultado.bloqueadoPor,
        });
      }
      if ("balance" in resultado && resultado.balance) revalidatePath(`/balance/${id}`);
      return { ok: false, message: resultado.message };
    }
    if (!resultado.congelado) return { ok: true, message: resultado.message };

    const { balance } = resultado;
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CERRÓ BALANCE",
      entity: `${balance.nombreCliente} · ${balance.periodo}`,
      detail: `Versión ${balance.version} · corte ${fechaCalendarioISO(balance.periodoFin)}`,
      clientId: balance.clienteId,
    });
    await createProcessNotification({
      clientId: balance.clienteId, actorId: user?.id,
      actor: user?.name,
      text: "cerró el balance de",
      target: `${balance.nombreCliente} · ${balance.periodo} · ${balance.version}`,
    });
    revalidatePath("/", "layout");
    revalidatePath("/balance");
    revalidatePath(`/balance/${id}`);
    revalidatePath("/modulos/[codigo]/[id]", "page");
    return { ok: true, message: resultado.message };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("freezeBalance", e) };
  }
}

/**
 * «Abrir balance» (antes «Descongelar», 4/Oct/2026; renombrado el 17/Oct/2026): abre un balance
 * cerrado para corregirlo. Lo puede hacer quien puede cerrarlo (`balance:revisar`: el senior asignado
 * o un administrador) y exige una justificación. Solo baja la bandera y lo devuelve a «En proceso»
 * (con alertas si su validación las tiene): la versión conserva su detalle y su aprobación del
 * prevalidador (la huella no incluye el cerrado), y los módulos dejan de cruzar contra ella hasta que
 * se vuelva a cerrar; los cierres de conciliación no se tocan y sus cuentas en firme siguen
 * protegidas por su propio guard. Cuando termine de corregirla,
 * el usuario la vuelve a cerrar (`freezeBalance`, que exige otra vez el prevalidador vigente y limpia
 * la marca de abierto).
 */
export async function descongelarBalance(input: { id: number; justificacion: string }): Promise<ActionState> {
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = parseId(input?.id);
  if (!id) return { ok: false, message: "Balance inexistente." };
  const validacion = validarJustificacionDesbloqueo(String(input?.justificacion ?? ""));
  if (!validacion.ok) return { ok: false, message: validacion.message };
  const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: await clienteDeBalance(id) });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    const user = await getCurrentUser();
    // Vuelve a «En proceso», con alertas si tiene saldos contrarios sin OK o cuentas sin mapeo
    // (`alertas-balance-datos.ts`). El detalle de un balance cerrado no cambia: se calcula antes.
    const alertas = (await resumenAlertasDeBalance(prisma, id, await contextoAlertas())).pendientes;

    const resultado = await transaccionSerializable(async (tx) => {
      const referencia = await tx.balancePruebaEncabezado.findUnique({ where: { id } });
      if (!referencia) return { ok: false as const, message: "Balance inexistente." };

      // Los mismos candados, en el mismo orden, que cerrar: no se cruza con un cierre, una
      // edición del balance ni un cambio del catálogo del prevalidador concurrentes.
      await tomarCandadoTransaccion(tx, "prevalidador-catalogo");
      await tomarCandadoTransaccion(tx, `balance-oficial:${referencia.clienteId}:${referencia.periodo}`);

      const balance = await tx.balancePruebaEncabezado.findUnique({ where: { id } });
      if (!balance) return { ok: false as const, message: "Balance inexistente." };
      if (!balance.estaCongelado) return { ok: true as const, message: "El balance ya estaba abierto.", balance, descongelado: false };

      // Solo para informar: las cuentas que estos cierres dejaron en firme siguen bloqueadas.
      const cierres = await cierresFirmes(balance.clienteId, balance, tx);
      await tx.balancePruebaEncabezado.update({
        where: { id },
        data: {
          estaCongelado: false,
          estado: estadoEnProceso(alertas),
          descongeladoPor: user?.name ?? "Sistema",
          descongeladoPorId: user?.id ?? null,
          descongeladoEn: new Date(),
          motivoDescongelado: validacion.justificacion,
        },
      });
      return { ok: true as const, message: "Balance abierto: queda en proceso. Cuando termines de corregirlo, vuelve a cerrarlo.", balance, descongelado: true, cierres };
    });

    if (!resultado.ok) return { ok: false, message: resultado.message };
    if (!resultado.descongelado) return { ok: true, message: resultado.message };

    const { balance } = resultado;
    const cierres = "cierres" in resultado ? resultado.cierres ?? [] : [];
    const enFirme = cierres.length > 0
      ? ` · conciliaciones en firme del corte (sus cuentas siguen bloqueadas): ${cierres.map((c) => `${referenciaCierre(c).modulo} ${referenciaCierre(c).etiqueta}`).join(", ")}`
      : "";
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ABRIÓ BALANCE",
      entity: `${balance.nombreCliente} · ${balance.periodo}`,
      detail: `Versión ${balance.version} · corte ${fechaCalendarioISO(balance.periodoFin)}${enFirme} · Justificación: ${validacion.justificacion}`,
      clientId: balance.clienteId,
    });
    await createProcessNotification({
      clientId: balance.clienteId, actorId: user?.id,
      actor: user?.name,
      text: "abrió el balance de",
      target: `${balance.nombreCliente} · ${balance.periodo} · ${balance.version}`,
    });
    revalidatePath("/", "layout");
    revalidatePath("/balance");
    revalidatePath(`/balance/${id}`);
    // Los módulos dejan de cruzar contra un balance abierto.
    revalidatePath("/modulos/[codigo]/[id]", "page");
    return { ok: true, message: resultado.message };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("descongelarBalance", e) };
  }
}

/**
 * Asigna manualmente una cuenta del cliente (fila de `balance_prueba_detalle`) a
 * una cuenta del plan estándar Russell. El estándar es de nivel 6 (máxima
 * profundidad del plan), así que `cuenta_6_russell` siempre apunta a ese nivel.
 * Coincidencia = 100 (asignación manual). Recalcula los contadores de mapeo del
 * encabezado.
 *
 * La corrección SIEMPRE se memoriza en `cuentas_cliente` para que la próxima
 * carga del cliente la respete; el alcance solo decide la granularidad (excepción
 * de esa sola cuenta, regla del grupo de 6 díg. o regla de nivel de 4 o 2 díg.:
 * «Todas las cuentas que empiezan por 74»).
 */
export async function asignarCuentaEstandar(formData: FormData): Promise<ActionState> {
  // Homologar una línea del balance cargado al plan estándar lo hace el senior
  // asignado al cliente (o un administrador): `balance:revisar`, scoped por cliente.
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };

  const detalleId = parseId(formData.get("detalleId"));
  const codigo = String(formData.get("codigo") ?? "").trim();
  const alcanceMapeo = parseAlcanceHomologacion(formData.get("alcance"));
  // Largo del prefijo de «Todas las cuentas que empiezan por…»; sin él, el grupo de 6.
  const nivelGrupo = parseNivelGrupo(formData.get("nivel"));
  if (!detalleId) return { ok: false, message: "Cuenta del balance inexistente." };
  if (!codigo) return { ok: false, message: "Selecciona una cuenta estándar." };
  if (!alcanceMapeo) {
    return { ok: false, message: "Confirma si deseas homologar solo esta cuenta o todo el grupo." };
  }
  if (!nivelGrupo) return { ok: false, message: "Elige el nivel de las cuentas que reciben el cambio." };

  try {
    const fila = await prisma.balancePruebaDetalle.findUnique({
      where: { id: detalleId },
      select: {
        cuenta6: true,
        cuenta8: true,
        nombreCuenta: true,
        encabezado: {
          select: {
            id: true,
            clienteId: true,
            nombreCliente: true,
            nit: true,
            periodo: true,
            estaCongelado: true,
          },
        },
      },
    });
    if (!fila) return { ok: false, message: "La cuenta del balance ya no existe." };

    // Senior asignado al cliente del balance (o administrador).
    const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: fila.encabezado.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
    if (fila.encabezado.estaCongelado) {
      return { ok: false, message: "No se puede homologar una cuenta de un balance cerrado." };
    }

    // La cuenta estándar debe existir (es de 6 dígitos = nivel 6 del plan).
    const std = await prisma.standardAccount.findUnique({ where: { code: codigo }, select: { code: true, name: true } });
    if (!std) return { ok: false, message: "La cuenta estándar seleccionada no existe." };

    const [user, ctxAlertas] = await Promise.all([getCurrentUser(), contextoAlertas()]);
    const resultado = await transaccionSerializable(async (tx) => {
      // Usa el mismo candado que `freezeBalance`: si congelar y homologar llegan
      // simultáneamente, una operación termina antes y la otra vuelve a leer el
      // estado definitivo dentro de la transacción.
      await tomarCandadoTransaccion(
        tx,
        `balance-oficial:${fila.encabezado.clienteId}:${fila.encabezado.periodo}`,
      );

      const filaActual = await tx.balancePruebaDetalle.findUnique({
        where: { id: detalleId },
        select: {
          cuenta6: true,
          cuenta8: true,
          nombreCuenta: true,
          encabezado: {
            select: {
              id: true,
              clienteId: true,
              nombreCliente: true,
              nit: true,
              periodo: true,
              periodoFin: true,
              estaCongelado: true,
            },
          },
        },
      });
      if (!filaActual) {
        return { ok: false as const, message: "La cuenta del balance ya no existe." };
      }
      if (
        filaActual.encabezado.clienteId !== fila.encabezado.clienteId ||
        filaActual.encabezado.periodo !== fila.encabezado.periodo
      ) {
        return {
          ok: false as const,
          message: "El balance cambió mientras se preparaba la homologación. Vuelve a intentarlo.",
        };
      }
      if (filaActual.encabezado.estaCongelado) {
        return { ok: false as const, message: "No se puede homologar una cuenta de un balance cerrado." };
      }
      // Un prefijo de 2 o 4 tiene que ser más corto que la cuenta: «7405*» desde 7405 no es un nivel.
      if (alcanceMapeo === "grupo" && nivelGrupo !== 6 && !nivelesDisponibles(filaActual.cuenta8).includes(nivelGrupo)) {
        return { ok: false as const, message: `La cuenta ${filaActual.cuenta8} no tiene un nivel de ${nivelGrupo} dígitos por encima.` };
      }

      const encId = filaActual.encabezado.id;
      const planAlcance = resolverAlcanceHomologacion(alcanceMapeo, {
        detalleId,
        encabezadoId: encId,
        cuenta6: filaActual.cuenta6,
        cuenta8: filaActual.cuenta8,
      }, nivelGrupo);
      const memoria = planAlcance.memoriaCliente;
      const aplicarAlGrupo = memoria.propagaGrupo;
      const reglaNivel = memoria.origen === ORIGEN_MANUAL_NIVEL;

      // Conciliación EN FIRME: ni tocar una cuenta conciliada ni homologar una cuenta
      // nueva hacia las cuentas Russell de un módulo cerrado en este período.
      const bloqueoFirme = await bloqueoHomologacionBalance({
        clienteId: filaActual.encabezado.clienteId,
        balance: { periodo: filaActual.encabezado.periodo, periodoFin: filaActual.encabezado.periodoFin },
        cuenta8: filaActual.cuenta8,
        cuenta6: filaActual.cuenta6,
        alcanceGrupo: alcanceMapeo === "grupo",
        prefijo: planAlcance.prefijo,
        codigoDestino: std.code,
      }, tx);
      if (bloqueoFirme) {
        await registrarIntentoBloqueado({ clienteId: filaActual.encabezado.clienteId, entidad: `${filaActual.encabezado.nombreCliente} · ${filaActual.encabezado.periodo}`, operacion: `Homologar ${reglaNivel ? `${memoria.codigo}*` : filaActual.cuenta8} → ${std.code}`, cierres: bloqueoFirme.cierres });
        return { ok: false as const, message: bloqueoFirme.message };
      }

      // El usuario decide el alcance antes de homologar: una sola línea imputable,
      // todas las del mismo grupo de 6 o todas las que empiezan por el prefijo elegido.
      const afectadas = await tx.balancePruebaDetalle.updateMany({
        where: planAlcance.filtroDetalle,
        data: { cuenta6Russell: std.code, coincidencia: 100 },
      });
      // Sincroniza el cargue por tercero LIGADO (mismo lote): mismas cuentas,
      // misma homologación — así el cruce por tercero de los módulos no descuadra.
      const terceroId = await encabezadoTerceroLigado(tx, encId);
      if (terceroId !== null) {
        await tx.balanceTerceroDetalle.updateMany({
          where: { encabezadoId: terceroId, ...planAlcance.filtroTercero },
          data: { cuenta6Russell: std.code, coincidencia: 100 },
        });
      }

      // La memoria de `cuentas_cliente` se escribe en TODOS los alcances: un ajuste
      // hecho a mano no se puede perder en la siguiente carga. Con alcance grupal
      // es la regla del grupo de 6 díg (`manual`) o del prefijo de 4 o 2
      // (`manual_nivel`), y se propaga a sus cuentas; con alcance individual es una
      // EXCEPCIÓN de esa cuenta (`manual_cuenta`), que no toca al resto del grupo.
      const ahora = new Date();
      const clienteId = filaActual.encabezado.clienteId;
      // Reglas puestas a mano dentro del alcance con otro destino: la regla nueva las
      // reemplaza (se informa en el mensaje). Se cuentan antes de pisarlas.
      const reglasReemplazadas = aplicarAlGrupo
        ? await tx.clientAccount.count({
            where: {
              clienteId,
              code: { startsWith: memoria.codigo },
              origenMapeo: { in: [ORIGEN_MANUAL_GRUPO, ORIGEN_MANUAL_CUENTA, ORIGEN_MANUAL_NIVEL] },
              NOT: [{ code: memoria.codigo }, { cuenta6Russell: std.code }],
            },
          })
        : 0;
      await tx.clientAccount.upsert({
        where: { clienteId_code: { clienteId, code: memoria.codigo } },
        create: { clientName: filaActual.encabezado.nombreCliente, clienteId, nit: filaActual.encabezado.nit, code: memoria.codigo, level: nivelPorCodigo(memoria.codigo), name: aplicarAlGrupo ? memoria.codigo : filaActual.nombreCuenta || memoria.codigo, cuenta6Russell: std.code, coincidencia: 100, origenMapeo: memoria.origen, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
        update: { nit: filaActual.encabezado.nit, cuenta6Russell: std.code, coincidencia: 100, origenMapeo: memoria.origen, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
      });
      if (aplicarAlGrupo) {
        // Propaga el estándar a las cuentas que cubre la regla (display
        // consistente) y, de paso, deja sin efecto las reglas manuales de debajo:
        // una decisión explícita sobre todo el prefijo manda sobre los ajustes más
        // finos. Quedan como `manual` de su grupo: una regla de nivel de debajo
        // («7410*» bajo «74*») deja de serlo.
        await tx.clientAccount.updateMany({
          where: { clienteId, code: { startsWith: memoria.codigo }, NOT: { code: memoria.codigo } },
          data: { cuenta6Russell: std.code, coincidencia: 100, origenMapeo: ORIGEN_MANUAL_GRUPO, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
        });
      }

      // Recalcula contadores de mapeo del encabezado dentro del mismo commit.
      const [total, mapeadas] = await Promise.all([
        tx.balancePruebaDetalle.count({ where: { encabezadoId: encId } }),
        tx.balancePruebaDetalle.count({ where: { encabezadoId: encId, cuenta6Russell: { not: null } } }),
      ]);
      await tx.balancePruebaEncabezado.update({
        where: { id: encId },
        data: { mapeadas, sinMapear: total - mapeadas, completitud: porcentajeCompletitud(mapeadas, total - mapeadas) },
      });
      // Cambian las cuentas sin mapeo y la naturaleza esperada: el estado se recalcula aquí mismo.
      await recalcularEstadoBalance(tx, encId, ctxAlertas);

      return {
        ok: true as const,
        encId,
        clienteId,
        cuenta6: filaActual.cuenta6,
        cuenta8: filaActual.cuenta8,
        nombreCuenta: filaActual.nombreCuenta,
        aplicarAlGrupo,
        reglaNivel,
        prefijo: memoria.codigo,
        afectadas: afectadas.count,
        reglasReemplazadas,
      };
    });
    if (!resultado.ok) return resultado;

    const reemplazo = resultado.reglasReemplazadas > 0
      ? ` Reemplazó ${resultado.reglasReemplazadas} regla(s) manual(es) que había dentro de ${resultado.prefijo}*.`
      : "";
    const detalleAlcance = resultado.reglaNivel
      ? `${resultado.prefijo}* (${resultado.afectadas} cuenta(s) del balance) → ${std.code} · regla de nivel${resultado.reglasReemplazadas > 0 ? ` · ${resultado.reglasReemplazadas} regla(s) manual(es) reemplazada(s)` : ""}`
      : resultado.aplicarAlGrupo
        ? `${resultado.cuenta6} (${resultado.afectadas} cuenta(s) del grupo) → ${std.code} · memoria del grupo`
        : `${resultado.cuenta6} (solo ${resultado.nombreCuenta}) → ${std.code} · memoria de la cuenta ${resultado.cuenta8}`;
    await logAudit({ user: user?.name ?? "Sistema", action: "ASIGNÓ CUENTA ESTÁNDAR", entity: resultado.reglaNivel ? `${resultado.prefijo}*` : resultado.cuenta6, detail: detalleAlcance, clientId: resultado.clienteId, documento: documentoAuditoria("balance", resultado.encId) });
    revalidatePath(`/balance/${resultado.encId}`);
    revalidatePath("/config/mapeo-cliente");
    return {
      ok: true,
      message: resultado.reglaNivel
        ? `${resultado.afectadas} cuenta(s) ${resultado.prefijo}* homologada(s) a ${std.code}. Se recordará para todas las cuentas ${resultado.prefijo}* en las próximas cargas.${reemplazo}`
        : resultado.aplicarAlGrupo
          ? `${resultado.afectadas} cuenta(s) ${resultado.cuenta6}* homologada(s) a ${std.code}. Se recordará para el grupo en las próximas cargas.${reemplazo}`
          : `${resultado.nombreCuenta} homologada a ${std.code} sin modificar las demás cuentas del grupo. Se recordará para la cuenta ${resultado.cuenta8} en las próximas cargas.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("asignarCuentaEstandar", e) };
  }
}

/**
 * Marca una cuenta del cliente (fila de `balance_prueba_detalle`) como
 * «Pendiente por Asignar»: en vez de forzar una homologación, la deja
 * explícitamente SIN estándar (`cuenta_6_russell = null`) hasta que alguien la
 * asigne o quite el marcador.
 *
 * Es un MARCADOR que SIGUE BLOQUEANDO: el prevalidador la sigue contando como
 * sin homologar (bloquea congelar/aprobar/conciliar) exactamente igual que una
 * cuenta nunca tocada — no cambia ese gate. La única diferencia es que
 * distingue «pendiente a propósito» de «sin mirar» en la UI y evita que la
 * cascada la auto-mapee en la siguiente carga: `persistirCargue` y
 * `auditarCargaBalance` le pasan a `calcularBalance` los códigos marcados
 * (`origen_mapeo = "pendiente"`) para que los salte por completo.
 *
 * Mismo mecanismo y alcance que `asignarCuentaEstandar`: «solo esta cuenta»
 * memoriza la excepción por código exacto; «todas las cuentas del grupo»
 * memoriza la regla del grupo de 6 dígitos y la propaga a sus imputables
 * (reemplaza cualquier homologación previa, manual o automática, del grupo).
 * Asignar una cuenta real después (`asignarCuentaEstandar`) ya la saca de
 * pendiente: sobrescribe `origen_mapeo` a `manual`/`manual_cuenta`.
 */
export async function marcarCuentaPendiente(formData: FormData): Promise<ActionState> {
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };

  const detalleId = parseId(formData.get("detalleId"));
  const alcanceMapeo = parseAlcanceHomologacion(formData.get("alcance"));
  if (!detalleId) return { ok: false, message: "Cuenta del balance inexistente." };
  if (!alcanceMapeo) {
    return { ok: false, message: "Confirma si deseas dejar pendiente solo esta cuenta o todo el grupo." };
  }

  try {
    const fila = await prisma.balancePruebaDetalle.findUnique({
      where: { id: detalleId },
      select: {
        cuenta6: true,
        cuenta8: true,
        nombreCuenta: true,
        encabezado: {
          select: { id: true, clienteId: true, nombreCliente: true, nit: true, periodo: true, estaCongelado: true },
        },
      },
    });
    if (!fila) return { ok: false, message: "La cuenta del balance ya no existe." };

    const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: fila.encabezado.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
    if (fila.encabezado.estaCongelado) {
      return { ok: false, message: "No se puede modificar el mapeo de un balance cerrado." };
    }

    const [user, ctxAlertas] = await Promise.all([getCurrentUser(), contextoAlertas()]);
    const resultado = await transaccionSerializable(async (tx) => {
      // Mismo candado que `freezeBalance`/`asignarCuentaEstandar`.
      await tomarCandadoTransaccion(
        tx,
        `balance-oficial:${fila.encabezado.clienteId}:${fila.encabezado.periodo}`,
      );

      const filaActual = await tx.balancePruebaDetalle.findUnique({
        where: { id: detalleId },
        select: {
          cuenta6: true,
          cuenta8: true,
          nombreCuenta: true,
          encabezado: {
            select: { id: true, clienteId: true, nombreCliente: true, nit: true, periodo: true, periodoFin: true, estaCongelado: true },
          },
        },
      });
      if (!filaActual) {
        return { ok: false as const, message: "La cuenta del balance ya no existe." };
      }
      if (
        filaActual.encabezado.clienteId !== fila.encabezado.clienteId ||
        filaActual.encabezado.periodo !== fila.encabezado.periodo
      ) {
        return {
          ok: false as const,
          message: "El balance cambió mientras se preparaba la operación. Vuelve a intentarlo.",
        };
      }
      if (filaActual.encabezado.estaCongelado) {
        return { ok: false as const, message: "No se puede modificar el mapeo de un balance cerrado." };
      }
      // Conciliación EN FIRME: dejar pendiente retira la homologación de la cuenta.
      const bloqueoFirme = await bloqueoHomologacionBalance({
        clienteId: filaActual.encabezado.clienteId,
        balance: { periodo: filaActual.encabezado.periodo, periodoFin: filaActual.encabezado.periodoFin },
        cuenta8: filaActual.cuenta8,
        cuenta6: filaActual.cuenta6,
        alcanceGrupo: alcanceMapeo === "grupo",
        codigoDestino: null,
      }, tx);
      if (bloqueoFirme) {
        await registrarIntentoBloqueado({ clienteId: filaActual.encabezado.clienteId, entidad: `${filaActual.encabezado.nombreCliente} · ${filaActual.encabezado.periodo}`, operacion: `Dejar pendiente ${filaActual.cuenta8}`, cierres: bloqueoFirme.cierres });
        return { ok: false as const, message: bloqueoFirme.message };
      }

      const encId = filaActual.encabezado.id;
      const planAlcance = resolverAlcanceHomologacion(alcanceMapeo, {
        detalleId,
        encabezadoId: encId,
        cuenta6: filaActual.cuenta6,
        cuenta8: filaActual.cuenta8,
      });
      const memoria = planAlcance.memoriaCliente;
      const aplicarAlGrupo = memoria.propagaGrupo;

      const afectadas = await tx.balancePruebaDetalle.updateMany({
        where: planAlcance.filtroDetalle,
        data: { cuenta6Russell: null, coincidencia: null },
      });
      // El marcador «pendiente» también retira la homologación del cargue por
      // tercero ligado (misma regla que `asignarCuentaEstandar`).
      const terceroId = await encabezadoTerceroLigado(tx, encId);
      if (terceroId !== null) {
        await tx.balanceTerceroDetalle.updateMany({
          where: { encabezadoId: terceroId, ...(aplicarAlGrupo ? { cuenta6: filaActual.cuenta6 } : { cuenta8: filaActual.cuenta8 }) },
          data: { cuenta6Russell: null, coincidencia: null },
        });
      }

      const ahora = new Date();
      await tx.clientAccount.upsert({
        where: { clienteId_code: { clienteId: filaActual.encabezado.clienteId, code: memoria.codigo } },
        create: { clientName: filaActual.encabezado.nombreCliente, clienteId: filaActual.encabezado.clienteId, nit: filaActual.encabezado.nit, code: memoria.codigo, level: nivelPorCodigo(memoria.codigo), name: aplicarAlGrupo ? memoria.codigo : filaActual.nombreCuenta || memoria.codigo, cuenta6Russell: null, coincidencia: null, origenMapeo: ORIGEN_PENDIENTE, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
        update: { nit: filaActual.encabezado.nit, cuenta6Russell: null, coincidencia: null, origenMapeo: ORIGEN_PENDIENTE, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
      });
      if (aplicarAlGrupo) {
        // Propaga el marcador a las cuentas IMPUTABLES del mismo grupo, igual
        // que `asignarCuentaEstandar`: una decisión de grupo manda sobre los
        // ajustes cuenta a cuenta y deja sin efecto excepciones previas.
        await tx.clientAccount.updateMany({
          where: { clienteId: filaActual.encabezado.clienteId, code: { startsWith: filaActual.cuenta6 }, NOT: { code: filaActual.cuenta6 } },
          data: { cuenta6Russell: null, coincidencia: null, origenMapeo: ORIGEN_PENDIENTE, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(filaActual.encabezado), actualizadoEn: ahora },
        });
      }

      // Recalcula contadores de mapeo del encabezado: una cuenta pendiente
      // cuenta como sin mapear, igual que una nunca homologada.
      const [total, mapeadas] = await Promise.all([
        tx.balancePruebaDetalle.count({ where: { encabezadoId: encId } }),
        tx.balancePruebaDetalle.count({ where: { encabezadoId: encId, cuenta6Russell: { not: null } } }),
      ]);
      await tx.balancePruebaEncabezado.update({
        where: { id: encId },
        data: { mapeadas, sinMapear: total - mapeadas, completitud: porcentajeCompletitud(mapeadas, total - mapeadas) },
      });
      // Cambian las cuentas sin mapeo y la naturaleza esperada: el estado se recalcula aquí mismo.
      await recalcularEstadoBalance(tx, encId, ctxAlertas);

      return {
        ok: true as const,
        encId,
        clienteId: filaActual.encabezado.clienteId,
        cuenta6: filaActual.cuenta6,
        cuenta8: filaActual.cuenta8,
        nombreCuenta: filaActual.nombreCuenta,
        aplicarAlGrupo,
        afectadas: afectadas.count,
      };
    });
    if (!resultado.ok) return resultado;

    const detalleAlcance = resultado.aplicarAlGrupo
      ? `${resultado.cuenta6} (${resultado.afectadas} cuenta(s) del grupo) → pendiente por asignar`
      : `${resultado.cuenta6} (solo ${resultado.nombreCuenta}) → pendiente por asignar`;
    await logAudit({ user: user?.name ?? "Sistema", action: "MARCÓ CUENTA PENDIENTE POR ASIGNAR", entity: resultado.cuenta6, detail: detalleAlcance, clientId: resultado.clienteId, documento: documentoAuditoria("balance", resultado.encId) });
    revalidatePath(`/balance/${resultado.encId}`);
    revalidatePath("/config/mapeo-cliente");
    return {
      ok: true,
      message: resultado.aplicarAlGrupo
        ? `${resultado.afectadas} cuenta(s) ${resultado.cuenta6}* quedaron pendientes por asignar. Se recordará para el grupo en las próximas cargas.`
        : `${resultado.nombreCuenta} quedó pendiente por asignar, sin modificar las demás cuentas del grupo. Se recordará para la cuenta ${resultado.cuenta8} en las próximas cargas.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("marcarCuentaPendiente", e) };
  }
}

/**
 * Quita el marcador «Pendiente por Asignar» de una cuenta del cliente,
 * dejándola como «sin mapeo» normal: vuelve a estar disponible para que la
 * cascada la homologue en la siguiente carga (o para asignarla a mano). NO
 * toca `balance_prueba_detalle` —ya está en null desde que se marcó
 * pendiente—, solo reescribe la memoria en `cuentas_cliente`; por eso no
 * necesita el candado de `balance-oficial` ni bloquear por congelado (no hay
 * nada que reescribir en el balance ya cargado).
 *
 * Mismo alcance que al marcar: «solo esta cuenta» limpia únicamente su propia
 * fila; «todas las cuentas del grupo» limpia la regla del grupo (nivel 6) y
 * todas las filas que había propagado.
 */
export async function quitarPendiente(formData: FormData): Promise<ActionState> {
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };

  const detalleId = parseId(formData.get("detalleId"));
  const alcanceMapeo = parseAlcanceHomologacion(formData.get("alcance"));
  if (!detalleId) return { ok: false, message: "Cuenta del balance inexistente." };
  if (!alcanceMapeo) {
    return { ok: false, message: "Confirma si deseas quitar el pendiente solo de esta cuenta o de todo el grupo." };
  }

  try {
    const fila = await prisma.balancePruebaDetalle.findUnique({
      where: { id: detalleId },
      select: { cuenta6: true, cuenta8: true, encabezado: { select: { id: true, clienteId: true, periodo: true } } },
    });
    if (!fila) return { ok: false, message: "La cuenta del balance ya no existe." };

    const scope = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: fila.encabezado.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };

    const user = await getCurrentUser();
    const ahora = new Date();
    const where = alcanceMapeo === "grupo"
      ? {
          clienteId: fila.encabezado.clienteId,
          origenMapeo: ORIGEN_PENDIENTE,
          OR: [{ code: fila.cuenta6 }, { code: { startsWith: fila.cuenta6 } }],
        }
      : { clienteId: fila.encabezado.clienteId, code: fila.cuenta8, origenMapeo: ORIGEN_PENDIENTE };
    const { count: afectadas } = await prisma.clientAccount.updateMany({
      where,
      data: { origenMapeo: null, actualizadoPor: user?.name ?? null, procedenciaMapeo: procedenciaBalance(fila.encabezado), actualizadoEn: ahora },
    });
    if (afectadas === 0) {
      return { ok: false, message: "Esta cuenta no estaba marcada como pendiente por asignar." };
    }

    await logAudit({
      user: user?.name ?? "Sistema",
      action: "QUITÓ PENDIENTE POR ASIGNAR",
      entity: fila.cuenta6,
      detail: alcanceMapeo === "grupo" ? `${fila.cuenta6} (${afectadas} cuenta(s) del grupo)` : fila.cuenta8,
      clientId: fila.encabezado.clienteId,
      documento: documentoAuditoria("balance", fila.encabezado.id),
    });
    revalidatePath(`/balance/${fila.encabezado.id}`);
    revalidatePath("/config/mapeo-cliente");
    return {
      ok: true,
      message: alcanceMapeo === "grupo"
        ? `Se quitó el marcador de pendiente a ${afectadas} cuenta(s) del grupo ${fila.cuenta6}*.`
        : `Se quitó el marcador de pendiente de la cuenta ${fila.cuenta8}.`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarPendiente", e) };
  }
}

/** Plan estándar tokenizado una sola vez por operación: lo comparten todos los balances re-homologados. */
type PlanEstandarCargado = Awaited<ReturnType<typeof getCuentasEstandar>>;
type ContextoRehomologacion = {
  cuentasEstandar: PlanEstandarCargado;
  stdByCode: Map<string, PlanEstandarCargado[number]>;
  umbrales: UmbralesAlertas;
  hayDescripcion: boolean;
  planTok: ReturnType<typeof tokenizarPlan>;
};

/** Plan estándar y umbrales vigentes: lo que necesita el recálculo de alertas y estado del balance. */
async function contextoAlertas(): Promise<ContextoAlertas> {
  const [cuentasEstandar, umbrales] = await Promise.all([getCuentasEstandar(), getUmbralesAlertas()]);
  return { cuentasEstandar, umbrales };
}

async function contextoRehomologacion(): Promise<ContextoRehomologacion> {
  const [cuentasEstandar, umbrales] = await Promise.all([getCuentasEstandar(), getUmbralesAlertas()]);
  return {
    cuentasEstandar,
    umbrales,
    stdByCode: new Map(cuentasEstandar.map((s) => [s.code, s])),
    hayDescripcion: cuentasEstandar.some((s) => s.possibleAccounts || s.name),
    planTok: tokenizarPlan(cuentasEstandar),
  };
}

type ResultadoRehomologacion =
  | { ok: false; message: string }
  | { ok: true; clienteId: number; rehomologadas: number; retiradas: number; sinMapear: number };

/**
 * Re-homologa el detalle de UN balance dentro de su propia transacción serializable,
 * con el mismo candado por período que congelar y homologar. Lo comparten
 * `reaplicarMapeoBalance` (un balance) y `reaplicarMapeoBalancesCliente` (todos los
 * del cliente); la autorización la hace cada action antes de llegar aquí.
 *
 * Tres desenlaces por cuenta, en orden:
 *  1. la memoria del cliente manda (incluye lo confirmado a mano en /config/mapeo);
 *  2. si no hay memoria, decide la cascada determinista, que respeta la clase;
 *  3. si tampoco resuelve, se CONSERVA el mapeo actual salvo que cruce de clase
 *     contable, en cuyo caso se retira: una cuenta visiblemente sin homologar es
 *     preferible a una homologada en silencio a otro estado financiero.
 * Nunca inventa un mapeo nuevo con IA ni escribe memoria: solo la consume.
 */
async function rehomologarBalance(id: number, ctx: ContextoRehomologacion): Promise<ResultadoRehomologacion> {
  const { cuentasEstandar, stdByCode, hayDescripcion, planTok, umbrales } = ctx;
  return transaccionSerializable(async (tx) => {
    const referencia = await tx.balancePruebaEncabezado.findUnique({
      where: { id },
      select: { clienteId: true, periodo: true },
    });
    if (!referencia) return { ok: false as const, message: "Balance inexistente." };
    // Mismo candado que congelar y homologar: el detalle no puede cambiar de
    // manos mientras se reescribe.
    await tomarCandadoTransaccion(tx, `balance-oficial:${referencia.clienteId}:${referencia.periodo}`);

    const encabezado = await tx.balancePruebaEncabezado.findUnique({
      where: { id },
      select: { clienteId: true, periodo: true, periodoFin: true, estaCongelado: true },
    });
    if (!encabezado) return { ok: false as const, message: "Balance inexistente." };
    if (encabezado.clienteId !== referencia.clienteId || encabezado.periodo !== referencia.periodo) {
      return { ok: false as const, message: "El balance cambió mientras se preparaba la operación. Vuelve a intentarlo." };
    }
    if (encabezado.estaCongelado) {
      return { ok: false as const, message: "No se puede re-homologar un balance cerrado." };
    }

    const [configRows, detalles] = await Promise.all([
      tx.clientAccount.findMany({
        where: { clienteId: encabezado.clienteId, cuenta6Russell: { not: null } },
        select: { id: true, code: true, cuenta6Russell: true, coincidencia: true, origenMapeo: true, actualizadoEn: true },
      }),
      tx.balancePruebaDetalle.findMany({
        where: { encabezadoId: id },
        select: { id: true, cuenta8: true, nombreCuenta: true, cuenta6Russell: true, saldoFinal: true },
      }),
    ]);
    const configCliente = construirConfigMapeoCliente(configRows);

    // Las filas que cambian se agrupan por destino: un balance grande cabe en
    // unos pocos `updateMany` en vez de una sentencia por cuenta.
    const porDestino = new Map<string, { std: string | null; coincidencia: number | null; ids: number[]; cuentas: string[] }>();
    // Lo que cambia, con su saldo: lo juzga la conciliación en firme (regla 3).
    const cambios: CambioHomologacion[] = [];
    let rehomologadas = 0;
    let retiradas = 0;
    for (const d of detalles) {
      const cfg = resolverMapeoCliente(configCliente, d.cuenta8);
      let std: string | null;
      let coincidencia: number | null;
      if (cfg?.std) {
        std = cfg.std;
        coincidencia = cfg.coincidencia ?? 100;
      } else {
        const mp = mapearCuenta(d.cuenta8, d.nombreCuenta, stdByCode, cuentasEstandar, hayDescripcion, planTok);
        if (mp.mapped) {
          std = mp.std;
          coincidencia = mp.coincidencia;
        } else if (cruzaClaseContable(d.cuenta8, d.cuenta6Russell)) {
          std = null; // se retira el mapeo cruzado que dejó un barrido anterior
          coincidencia = null;
        } else {
          continue; // sin memoria ni cascada: se conserva el mapeo vigente
        }
      }
      if (std === d.cuenta6Russell) continue;
      if (std == null) retiradas++;
      else rehomologadas++;
      cambios.push({ cuenta8: d.cuenta8, cuenta6Anterior: d.cuenta6Russell, cuenta6Nueva: std, saldoFinal: Number(d.saldoFinal) });
      const clave = `${std ?? ""}|${coincidencia ?? ""}`;
      const grupo = porDestino.get(clave);
      if (grupo) {
        grupo.ids.push(d.id);
        grupo.cuentas.push(d.cuenta8);
      } else porDestino.set(clave, { std, coincidencia, ids: [d.id], cuentas: [d.cuenta8] });
    }

    // Conciliación EN FIRME: la re-homologación no puede tocar cuentas conciliadas ni meter con saldo
    // una cuenta nueva al alcance de un módulo cerrado del corte (regla 3).
    try {
      await exigirCambioHomologacionCompatible({ clienteId: encabezado.clienteId, balance: encabezado, cambios }, tx);
    } catch (e) {
      if (!(e instanceof ErrorConciliacionEnFirme)) throw e;
      await registrarIntentoBloqueado({ clienteId: encabezado.clienteId, entidad: String(id), operacion: "Re-homologar balance", cierres: e.cierres, detalle: e.violaciones.slice(0, 5).map((v) => v.cuenta8).join(", ") });
      return { ok: false as const, message: e.message };
    }

    for (const { std, coincidencia, ids } of porDestino.values()) {
      await tx.balancePruebaDetalle.updateMany({
        where: { id: { in: ids } },
        data: { cuenta6Russell: std, coincidencia },
      });
    }
    // Propaga la re-homologación (solo lo que cambió) al cargue por tercero ligado.
    const terceroId = await encabezadoTerceroLigado(tx, id);
    if (terceroId !== null) {
      for (const { std, coincidencia, cuentas } of porDestino.values()) {
        await tx.balanceTerceroDetalle.updateMany({
          where: { encabezadoId: terceroId, cuenta8: { in: cuentas } },
          data: { cuenta6Russell: std, coincidencia },
        });
      }
    }

    // Contadores del encabezado, dentro del mismo commit (igual que al homologar).
    const [total, mapeadas] = await Promise.all([
      tx.balancePruebaDetalle.count({ where: { encabezadoId: id } }),
      tx.balancePruebaDetalle.count({ where: { encabezadoId: id, cuenta6Russell: { not: null } } }),
    ]);
    await tx.balancePruebaEncabezado.update({
      where: { id },
      data: { mapeadas, sinMapear: total - mapeadas, completitud: porcentajeCompletitud(mapeadas, total - mapeadas) },
    });
    await recalcularEstadoBalance(tx, id, { cuentasEstandar, umbrales });

    return { ok: true as const, clienteId: encabezado.clienteId, rehomologadas, retiradas, sinMapear: total - mapeadas };
  });
}

/**
 * Vuelve a homologar el detalle de un balance YA cargado con la cascada
 * determinista vigente (memoria del cliente → exacto → descripción), sin IA y
 * sin volver a leer el archivo.
 *
 * Existe porque `cuenta_6_russell` se persiste POR FILA al promover el borrador y
 * las pantallas lo leen tal cual (`reconstruirBalance`): corregir el mapeo en
 * `/config/mapeo` alimenta la memoria para las cargas siguientes, pero no toca
 * los balances ya cargados. Sin esta acción, el único camino para arreglar un
 * balance mal homologado era volver a cargar el archivo. Reglas en `rehomologarBalance`.
 */
export async function reaplicarMapeoBalance(formData: FormData): Promise<ActionState> {
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = parseId(formData.get("id"));
  if (!id) return { ok: false, message: "Balance inexistente." };
  const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: await clienteDeBalance(id) });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    const [user, ctx] = await Promise.all([getCurrentUser(), contextoRehomologacion()]);
    const resultado = await rehomologarBalance(id, ctx);
    if (!resultado.ok) return resultado;

    const cambios = resultado.rehomologadas + resultado.retiradas;
    if (cambios === 0) {
      return { ok: true, message: "El mapeo de este balance ya coincide con la homologación vigente del cliente." };
    }
    const detalle = [
      `${resultado.rehomologadas} re-homologada(s)`,
      `${resultado.retiradas} mapeo(s) fuera de clase retirado(s)`,
    ].join(" · ");
    await logAudit({ user: user?.name ?? "Sistema", action: "RE-HOMOLOGÓ BALANCE", entity: String(id), detail: detalle, clientId: resultado.clienteId, documento: documentoAuditoria("balance", id) });
    revalidatePath(`/balance/${id}`);
    return {
      ok: true,
      message: `${cambios} cuenta(s) actualizada(s): ${detalle}.${resultado.sinMapear > 0 ? ` Quedan ${resultado.sinMapear} sin mapeo por homologar.` : ""}`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("reaplicarMapeoBalance", e) };
  }
}

/**
 * Re-homologa TODOS los balances cargados de un cliente (los no congelados) con su
 * memoria vigente. Cierra el ciclo de `/config/mapeo`: corregir la memoria allí no
 * toca lo ya cargado y, sin esto, había que abrir cada balance y re-homologarlo uno
 * por uno. Un balance por transacción —mismo candado por período— para no retener
 * un candado de todo el cliente durante el recorrido; los congelados se omiten y se
 * informan, nunca se tocan.
 */
export async function reaplicarMapeoBalancesCliente(formData: FormData): Promise<ActionState> {
  const authz = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!authz.ok) return { ok: false, message: authz.message };
  const clienteId = parseId(formData.get("clienteId"));
  if (!clienteId) return { ok: false, message: "Cliente inexistente." };
  const alcance = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: clienteId });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    const [user, ctx, encabezados] = await Promise.all([
      getCurrentUser(),
      contextoRehomologacion(),
      prisma.balancePruebaEncabezado.findMany({
        where: { clienteId },
        select: { id: true, estaCongelado: true },
        orderBy: { id: "asc" },
      }),
    ]);
    const congelados = encabezados.filter((e) => e.estaCongelado).length;
    const objetivo = encabezados.filter((e) => !e.estaCongelado);
    const notaCongelados = congelados > 0 ? ` ${congelados} balance(s) cerrado(s) no se modifican.` : "";
    if (objetivo.length === 0) {
      return {
        ok: true,
        message: encabezados.length === 0 ? "Este cliente no tiene balances cargados." : `No hay balances por re-homologar.${notaCongelados}`,
      };
    }

    let rehomologadas = 0;
    let retiradas = 0;
    let conCambios = 0;
    const fallidos: string[] = [];
    for (const e of objetivo) {
      // Cada balance es su propia transacción: un fallo (conflicto de serialización
      // agotado, caída de conexión…) se anota y se sigue con el resto, en vez de
      // abortar el lote y perder el rastro de auditoría de lo ya confirmado.
      let r: ResultadoRehomologacion;
      try {
        r = await rehomologarBalance(e.id, ctx);
      } catch (err) {
        fallidos.push(`#${e.id}: ${mensajeErrorBD("reaplicarMapeoBalancesCliente", err)}`);
        continue;
      }
      if (!r.ok) {
        fallidos.push(`#${e.id}: ${r.message}`);
        continue;
      }
      if (r.rehomologadas + r.retiradas > 0) {
        conCambios++;
        revalidatePath(`/balance/${e.id}`);
      }
      rehomologadas += r.rehomologadas;
      retiradas += r.retiradas;
    }
    const cambios = rehomologadas + retiradas;
    if (cambios > 0 || fallidos.length > 0) {
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "RE-HOMOLOGÓ BALANCES DEL CLIENTE",
        entity: String(clienteId),
        detail: `${objetivo.length} balance(s) revisado(s) · ${conCambios} con cambios · ${rehomologadas} re-homologada(s) · ${retiradas} mapeo(s) fuera de clase retirado(s)${congelados > 0 ? ` · ${congelados} cerrado(s) omitido(s)` : ""}${fallidos.length > 0 ? ` · ${fallidos.length} con error` : ""}`,
        clientId: clienteId,
      });
    }
    revalidatePath("/balance");
    revalidatePath("/config/mapeo-cliente");
    if (fallidos.length > 0) {
      return {
        ok: false,
        message: `Se re-homologaron ${objetivo.length - fallidos.length} de ${objetivo.length} balance(s); fallaron ${fallidos.length}: ${fallidos.join("; ")}`,
      };
    }
    if (cambios === 0) {
      return { ok: true, message: `Los ${objetivo.length} balance(s) cargados ya coinciden con la memoria vigente del cliente.${notaCongelados}` };
    }
    return {
      ok: true,
      message: `${objetivo.length} balance(s) revisado(s): ${rehomologadas} cuenta(s) re-homologada(s) y ${retiradas} mapeo(s) fuera de clase retirado(s) en ${conCambios} balance(s).${notaCongelados}`,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("reaplicarMapeoBalancesCliente", e) };
  }
}

/**
 * Escribe un cargue (encabezado + detalle) a partir de las cuentas ya extraídas
 * (`importReady`). Maneja versionado correlativo por (cliente, período), cálculo
 * de agregados, comparativo de cambios y bitácora. Única ruta de persistencia,
 * invocada solo al promover un borrador. No congela: eso lo hace `freezeBalance`.
 */
type ResultadoCapturaTercero = { filas: number; terceros: number; cuentasConDetalle: number; version: string; cobertura: CoberturaTercero };

/**
 * id del cargue por tercero LIGADO a un balance oficial (mismo `loteId`).
 * null = sin ligadura (cargue legado o apertura por cuenta): las sincronizaciones
 * que lo usan se vuelven no-op.
 */
async function encabezadoTerceroLigado(tx: TransactionClient, encabezadoOficialId: number): Promise<number | null> {
  const oficial = await tx.balancePruebaEncabezado.findUnique({
    where: { id: encabezadoOficialId },
    select: { loteId: true },
  });
  if (!oficial?.loteId) return null;
  const tercero = await tx.balanceTerceroEncabezado.findUnique({
    where: { loteId: oficial.loteId },
    select: { id: true },
  });
  return tercero?.id ?? null;
}

/**
 * Si un (cliente, período) quedó sin cargue por tercero OFICIAL, asciende el más
 * reciente restante: el cruce por tercero de los módulos conserva un vigente.
 */
async function ascenderTerceroVigenteEnTransaccion(tx: TransactionClient, clienteId: number, periodo: string): Promise<void> {
  await tomarCandadoTransaccion(tx, `balance-tercero-cargue:${clienteId}:${periodo}`);
  const oficiales = await tx.balanceTerceroEncabezado.count({ where: { clienteId, periodo, esOficial: true } });
  if (oficiales > 0) return;
  const restante = await tx.balanceTerceroEncabezado.findFirst({
    where: { clienteId, periodo },
    orderBy: [{ ultimaCarga: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (restante) {
    await tx.balanceTerceroEncabezado.update({ where: { id: restante.id }, data: { esOficial: true } });
  }
}

/**
 * CAPTURA el balance por tercero al promover un borrador cuya apertura declarada
 * es «por terceros». Corre DENTRO de la transacción de la promoción (falla ⇒ se
 * revierte todo, incluido el balance) y lee el staging paralelo ANTES de la purga.
 * Hereda los ajustes del borrador vía `prepararCapturaTercero`: una cuenta omitida
 * o reclasificada excluye a sus terceros y cada fila copia la homologación final.
 * Devuelve null — sin crear encabezado — si no hay detalle por tercero utilizable
 * (p. ej. SIIGO «Cuenta+NIT» sin la columna Rompimiento mapeada como Tercero).
 */
async function capturarBalanceTerceroEnTransaccion(tx: TransactionClient, p: {
  loteId: string;
  clienteId: number;
  nombreCliente: string;
  nitCliente: string;
  periodo: string;
  periodoInicio: string;
  periodoFinal: string;
  archivoNombre: string;
  archivoTam: string;
  cargadoPor: string;
  filasDet: FilaDetalle[];
  /** Factor de signo por cuenta8 que aplicó `calcularBalance`; firma los saldos de cada tercero igual que su cuenta. */
  signoPorCuenta?: ReadonlyMap<string, 1 | -1>;
}): Promise<ResultadoCapturaTercero | null> {
  // Idempotencia doble con la rama `reutilizado` de la promoción: un reintento
  // que ya creó el cargue por tercero no lo duplica (loteId es @unique).
  const existente = await tx.balanceTerceroEncabezado.findUnique({
    where: { loteId: p.loteId },
    select: { id: true },
  });
  if (existente) return null;

  const [paralelo, omitidas] = await Promise.all([
    // Solo las columnas que usa la captura: un balance por tercero grande
    // (IGB: 306 mil filas) se lee entero dentro de la transacción.
    tx.balanceImportacionStagingTercero.findMany({
      where: { loteId: p.loteId },
      orderBy: { filaNum: "asc" },
      select: {
        filaNum: true, codigo: true, codigoCrudo: true, nombreCuenta: true,
        nitTercero: true, nombreTercero: true, identidadTercero: true,
        saldoInicial: true, debitos: true, creditos: true, saldoFinal: true,
      },
    }),
    tx.balanceImportacionStaging.findMany({
      where: { loteId: p.loteId, omitida: true },
      select: { filaNum: true },
    }),
  ]);
  if (paralelo.length === 0) return null;

  const captura = prepararCapturaTercero(
    paralelo.map((t) => ({
      filaNum: t.filaNum, codigo: t.codigo, codigoCrudo: t.codigoCrudo, nombreCuenta: t.nombreCuenta,
      nitTercero: t.nitTercero, nombreTercero: t.nombreTercero,
      identidadTercero: leerIdentidadTercero(t.identidadTercero),
      saldoInicial: Number(t.saldoInicial), debitos: Number(t.debitos), creditos: Number(t.creditos), saldoFinal: Number(t.saldoFinal),
    })),
    p.filasDet,
    new Set(omitidas.map((f) => f.filaNum)),
    p.signoPorCuenta,
  );
  // Solo filas «propias» = ningún tercero sobrevivió a los ajustes: no hay captura.
  if (!captura.filas.some((f) => f.nitTercero !== null || f.nombreTercero !== null)) return null;

  await tomarCandadoTransaccion(tx, `balance-tercero-cargue:${p.clienteId}:${p.periodo}`);
  const previas = await tx.balanceTerceroEncabezado.findMany({
    where: { clienteId: p.clienteId, periodo: p.periodo },
    select: { version: true },
  });
  // max+1, no conteo+1 (los números de versión no se reciclan).
  const version = siguienteVersionCargue(previas.map((v) => v.version));
  if (previas.length > 0) {
    await tx.balanceTerceroEncabezado.updateMany({
      where: { clienteId: p.clienteId, periodo: p.periodo },
      data: { esOficial: false },
    });
  }
  const encabezado = await tx.balanceTerceroEncabezado.create({
    data: {
      loteId: p.loteId,
      clienteId: p.clienteId,
      nombreCliente: p.nombreCliente,
      nit: p.nitCliente,
      periodo: p.periodo,
      periodoInicio: fechaCalendarioPrisma(p.periodoInicio),
      periodoFin: fechaCalendarioPrisma(p.periodoFinal),
      version,
      esOficial: true,
      archivo: p.archivoNombre,
      tamanoArchivo: p.archivoTam,
      origenExtraccion: "captura-borrador",
      cargadoPor: p.cargadoPor,
      filasTotales: captura.filas.length,
      ultimaCarga: new Date(),
    },
    select: { id: true },
  });
  // Inserción masiva con `jsonb_to_recordset` (un parámetro por tanda), no
  // `createMany`: un balance por tercero puede traer 300k+ filas y con tandas de
  // 2.000 eran ~150 viajes parametrizados que agotaban el tiempo de la
  // transacción de promoción (P2028, IGB 09/2026).
  for (let i = 0; i < captura.filas.length; i += LOTE_CAPTURA_TERCERO) {
    const tanda = JSON.stringify(captura.filas.slice(i, i + LOTE_CAPTURA_TERCERO).map((f) => ({
      cuenta_2: f.cuenta2, cuenta_4: f.cuenta4, cuenta_6: f.cuenta6, cuenta_8: f.cuenta8,
      nombre_cuenta: f.nombreCuenta, cuenta_6_russell: f.cuenta6Russell, porcentaje_coincidencia: f.coincidencia,
      nit_tercero: f.nitTercero, nombre_tercero: f.nombreTercero,
      identidad_tercero: f.identidadTercero ?? null,
      clave_tercero: claveTerceroDeCaptura(f),
      saldo_inicial: f.saldoInicial, debitos: f.debitos, creditos: f.creditos, saldo_final: f.saldoFinal,
    })));
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "balance_tercero_detalle" (
        "encabezado_id", "cuenta_2", "cuenta_4", "cuenta_6", "cuenta_8", "nombre_cuenta",
        "cuenta_6_russell", "porcentaje_coincidencia", "nit_tercero", "nombre_tercero",
        "identidad_tercero", "clave_tercero", "saldo_inicial", "debitos", "creditos", "saldo_final"
      )
      SELECT
        ${encabezado.id}, d.cuenta_2, d.cuenta_4, d.cuenta_6, d.cuenta_8, d.nombre_cuenta,
        d.cuenta_6_russell, d.porcentaje_coincidencia, d.nit_tercero, d.nombre_tercero,
        d.identidad_tercero, d.clave_tercero, d.saldo_inicial, d.debitos, d.creditos, d.saldo_final
      FROM jsonb_to_recordset(${tanda}::jsonb) AS d(
        cuenta_2 text, cuenta_4 text, cuenta_6 text, cuenta_8 text, nombre_cuenta text,
        cuenta_6_russell text, porcentaje_coincidencia numeric, nit_tercero text, nombre_tercero text,
        identidad_tercero jsonb, clave_tercero text,
        saldo_inicial numeric, debitos numeric, creditos numeric, saldo_final numeric
      )
    `);
  }
  return { filas: captura.filas.length, terceros: captura.terceros, cuentasConDetalle: captura.cuentasConDetalle, version, cobertura: evaluarCoberturaTercero(captura.filas) };
}

async function persistirCargue(p: {
  loteId: string;
  revisionContenido: number;
  clientId: number;
  clienteName: string;
  clienteNit: string;
  period: string;
  periodos: { inicial: string; final: string };
  importReady: CuentaCruda[];
  cuentasEstandar: CuentaEstandar[];
  archivoNombre: string;
  archivoTam: string;
  uploadedBy: string;
  uploadedById?: number | null;
  rolLabel: string;
  meta: MetaEtl;
  // Cuadre contra el gran total del archivo (TOTALES). Si no cuadra NO bloquea el
  // cargue: se sube igual y queda marcado como descuadrado (novedad/alerta).
  cuadreTotales?: CuadreTotales | null;
  /** Proveedor de esta carga, YA autorizado por la frontera (sesión: dev o dominio). */
  proveedorIA?: ProveedorIABalance;
  /** Justificación registrada al promover un archivo cuya ecuación no cuadra. */
  comentarioPromocion?: string | null;
  /** Diagnóstico durable recalculado desde staging antes de purgar el borrador. */
  advertenciaArchivoFuente: boolean;
  diferenciaArchivoFuente: number | null;
  /** Borrador cargado «Descuadrado» o con la diferencia del archivo fuente: sus condiciones y comentarios. */
  descuadreBorrador?: DescuadreAlCargar | null;
  /** Reubicaciones entre clases aprobadas que deben sobrevivir a la purga del borrador. */
  revisionesReubicacion?: RevisionReubicacionBalance[];
  /** Nombres reales de las agrupadoras de seis dígitos leídos del archivo. */
  nombresGrupoCliente?: Map<string, string>;
  /** Apertura declarada del informe (`cuenta` | `tercero`): se copia del borrador. */
  aperturaBalance: AperturaBalance;
  /** Partes del balance cuando llegó en varios archivos (se guardan solo si son 2+). */
  archivosCargue?: ParteArchivoBalance[];
  /** Umbrales de alerta vigentes (/config/parametros): definen cuántas validaciones
   *  quedan en «warn» y, con ello, el estado y la nota del encabezado. */
  umbrales: UmbralesAlertas;
}): Promise<{ id: number; version: string; calc: ResultadoBalance; reutilizado: boolean }> {
  // Plan pre-tokenizado una vez y compartido entre la pasada determinista y la
  // pasada con override de IA (evita re-tokenizar el plan dos veces por cargue).
  const planTok = tokenizarPlan(p.cuentasEstandar);

  // PUC + configuración de mapeo GUARDADOS del cliente en UNA sola lectura: las
  // filas con mapeo alimentan la config (memoria entre períodos, con PRIORIDAD
  // sobre la cascada; lo `manual` no se recalcula) y TODAS las filas sirven de
  // base de comparación para escribir después SOLO lo que cambió.
  const pucRows = await prisma.clientAccount.findMany({
    where: { clienteId: p.clientId },
    select: { id: true, code: true, name: true, level: true, nit: true, clientName: true, cuenta6Russell: true, coincidencia: true, origenMapeo: true, actualizadoEn: true },
  });
  const configRows = pucRows.filter((r) => r.cuenta6Russell != null);
  // El mapeo es por cuenta de 6 díg: derivamos el mapa cuenta_6 → estándar desde
  // CUALQUIER fila del cliente (grupo o imputable; todas comparten el estándar),
  // dando prioridad a las filas `manual`. `manualCodes` son los códigos exactos
  // marcados a mano (no se recalculan).
  const configCliente = construirConfigMapeoCliente(configRows);
  // `manualCodes` sale de TODO `pucRows` (no solo `configRows`, filtrado por
  // `cuenta6Russell != null`): una cuenta «Pendiente por Asignar» tiene el
  // estándar en null a propósito, así que quedaría fuera de `configRows` pero
  // igual debe protegerse del volcado automático (`esProtegidoDeAutomatico`).
  const manualCodes = new Set(
    pucRows.filter((r) => esProtegidoDeAutomatico(r.origenMapeo)).map((r) => r.code),
  );
  // Códigos (grupo o cuenta exacta) marcados «Pendiente por Asignar»: fuerzan
  // `std = null` en la cascada para que el marcador sea STICKY entre cargas
  // (no se auto-mapean, tampoco por IA — ver el barrido 3 más abajo).
  const codigosPendientes = new Set(pucRows.filter((r) => esPendiente(r.origenMapeo)).map((r) => r.code));
  const pucExistente = new Map(pucRows.map((r) => [r.code, r]));

  // Barrido 0 (config guardada) + 1 (exacto) + 2 (descripción), deterministas.
  let calc = calcularBalance(p.importReady, p.cuentasEstandar, undefined, planTok, configCliente, p.umbrales, codigosPendientes);

  // Barrido 3 (IA): las cuentas que quedaron sin mapeo se homologan con el
  // proveedor que la frontera ya autorizó (sin él, la compuerta de entorno).
  // Best-effort: si la IA falla o no está configurada, se queda con lo determinista.
  const proveedorIA = p.proveedorIA ?? proveedorIABalance();
  if (await iaBalanceDisponible(proveedorIA)) {
    // Las marcadas «Pendiente por Asignar» NO se ofrecen a la IA: el marcador
    // bloquea toda la cascada, no solo la determinista.
    const pendientes = calc.breakdown.flatMap((g) => g.items)
      .filter((it) => !it.mapped && !esPendienteCodigo(codigosPendientes, it.code))
      .map((it) => ({ code: it.code, name: it.name }));
    if (pendientes.length > 0) {
      const usos: UsoIA[] = [];
      try {
        const plan = p.cuentasEstandar.map((s) => ({ code: s.code, name: s.name ?? "", russell: s.russellAccount ?? "", posibles: s.possibleAccounts ?? "" }));
        const override = await mapearPorIA(pendientes, plan, usos, proveedorIA);
        if (override.size > 0) calc = calcularBalance(p.importReady, p.cuentasEstandar, override, planTok, configCliente, p.umbrales, codigosPendientes);
      } catch {
        /* la IA es opcional: si falla, no rompe el cargue */
      }
      // Registra el consumo de tokens del mapeo (best-effort, no rompe el cargue).
      await registrarConsumoIA(usos, {
        clienteId: p.clientId,
        usuarioId: p.uploadedById ?? null,
        usuarioNombre: p.uploadedBy,
        archivoNombre: p.archivoNombre,
      });
    }
  }

  // Registra/actualiza el PUC del cliente en cuentas_cliente: una fila por cuenta
  // IMPUTABLE (cuenta 8, con su NOMBRE real) + una por grupo de 6 díg, cada una con
  // su mapeo al plan estándar. Es la memoria entre períodos y el PUC real del
  // cliente. NO pisa filas marcadas como `manual`. Es parte del contrato de la
  // carga: si la memoria no se puede persistir, la promoción no continúa.
  const filasDet = aFilasDetalle(calc.breakdown);
  type FilaPucAutomatica = {
    codigo: string;
    nivel: number;
    nombre: string;
    cuenta_6_russell: string | null;
    porcentaje_coincidencia: number | null;
  };
  let filasPucAEscribir: FilaPucAutomatica[] = [];
  const actualizadoEnPuc = new Date();
  {
    const configCalculada = construirConfigMapeoCliente(
      filasDet.map((f, id) => ({
        id,
        code: f.cuenta8,
        cuenta6Russell: f.cuenta6Russell,
        coincidencia: f.coincidencia,
        origenMapeo: "automatico",
      })),
    );
    // Una sola decisión canónica por grupo: la memoria existente gana; en grupos
    // nuevos se elige de forma determinista entre los resultados del cálculo. Las
    // excepciones por cuenta de `configCliente` (claves de más de 6 díg) NO entran
    // aquí: son de una sola cuenta y su fila ya está protegida por `manualCodes`.
    const mapeoGrupo = new Map(configCalculada);
    for (const [clave, config] of configCliente) {
      if (clave.length === 6) mapeoGrupo.set(clave, config);
    }

    // Una fila por código: imputables con su nombre real y grupos de seis con el
    // rótulo REAL del PUC si ya existe; nunca el nombre del estándar Russell.
    const rows = new Map<string, { code: string; level: number; name: string; std: string | null; coincidencia: number | null }>();
    for (const f of filasDet) {
      // Un pie de archivo sin código («Total general», «Procesado en: …») no es una
      // cuenta del PUC: no se memoriza aunque hubiera llegado al detalle.
      if (!esCodigoCuentaCliente(f.cuenta8)) continue;
      const grupo = mapeoGrupo.get(f.cuenta6);
      const std = grupo?.std ?? f.cuenta6Russell;
      const coincidencia = grupo?.coincidencia ?? (f.coincidencia != null ? Number(f.coincidencia) : null);
      rows.set(f.cuenta8, {
        code: f.cuenta8,
        level: nivelPorCodigo(f.cuenta8),
        name: f.nombreCuenta || f.cuenta8,
        std,
        coincidencia,
      });
      if (f.cuenta6 !== f.cuenta8 && !rows.has(f.cuenta6)) {
        const nombreGrupo =
          p.nombresGrupoCliente?.get(f.cuenta6) ??
          pucExistente.get(f.cuenta6)?.name ??
          p.importReady.find((cuenta) => cuenta.code === f.cuenta6)?.name ??
          f.cuenta6;
        rows.set(f.cuenta6, {
          code: f.cuenta6,
          level: 6,
          name: nombreGrupo,
          std,
          coincidencia,
        });
      }
    }
    // La memoria no alimenta el resultado de esta misma carga, pero sí es
    // obligatoria para que el próximo período sea reproducible.
    // Solo se escribe lo que CAMBIÓ respecto a lo ya guardado (comparado contra la
    // lectura única de arriba): en un cliente recurrente con catálogo estable el
    // volcado pasa de ~750 filas a ~0 escrituras por cargue.
    const sinCambios = (r: { code: string; level: number; name: string; std: string | null; coincidencia: number | null }): boolean => {
      const e = pucExistente.get(r.code);
      if (!e) return false;
      const coincE = e.coincidencia != null ? Math.round(Number(e.coincidencia)) : null;
      const coincR = r.coincidencia != null ? Math.round(r.coincidencia) : null;
      return (
        e.origenMapeo === "automatico" &&
        e.level === r.level &&
        e.name === r.name &&
        (e.cuenta6Russell ?? null) === r.std &&
        coincE === coincR &&
        e.nit === p.clienteNit &&
        e.clientName === p.clienteName
      );
    };
    filasPucAEscribir = [...rows.values()]
      .filter((r) => !manualCodes.has(r.code) && !sinCambios(r))
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((r) => ({
        codigo: r.code,
        nivel: r.level,
        nombre: r.name,
        cuenta_6_russell: r.std,
        porcentaje_coincidencia: r.coincidencia,
      }));
  }

  // Novedad de DESCUADRE contra el gran total del archivo (TOTALES): NO bloquea
  // el cargue —se sube todo igual— pero queda como alerta y el balance no-cuadrado.
  const descuadreTotales = !!p.cuadreTotales?.detectado && !p.cuadreTotales.cuadra;
  if (descuadreTotales) {
    calc.validations.push({ id: "cuadre-totales", rule: "Cuadre contra TOTALES del archivo", status: "warn", detail: mensajeCuadre(p.cuadreTotales!), count: 1 });
  }

  const alertas = calc.validations.filter((v) => v.status === "warn").length;
  const complete = porcentajeCompletitud(calc.mapped, calc.totalRows - calc.mapped);
  const ahora = new Date();
  // La nota es SIEMPRE del sistema. El comentario del revisor va en su propia
  // columna: si lo escribiera aquí, el conteo de alertas se perdería justo en los
  // cargues que lo exigen (los que traen advertencia del archivo fuente).
  const nota = alertas > 0 ? `${alertas} validación(es) con alerta` : "Sin alertas";
  const comentarioAprobacion = p.comentarioPromocion?.trim() || null;
  const advertenciaArchivoFuente = p.advertenciaArchivoFuente;
  const diferenciaArchivoFuente = advertenciaArchivoFuente
    ? p.diferenciaArchivoFuente
    : null;
  // Las reubicaciones aprobadas se guardan ESTRUCTURADAS (no resumidas a texto):
  // el balance oficial debe poder mostrar la misma ficha que mostró el borrador y
  // el staging —única otra fuente— se purga al confirmar el cargue.
  const revisionesReubicacion = p.revisionesReubicacion ?? [];

  const creado = await transaccionSerializable(async (tx) => {
    // Candado por lote: dos confirmaciones del mismo borrador se serializan. La
    // restricción única en `balance_prueba_encabezado.lote_id` es la defensa física.
    await tomarCandadoTransaccion(tx, `balance-promocion:${p.loteId}`);
    // Comparte candado con edición, asignación y descarte: el staging que se
    // analiza no puede cambiar mientras se crea el balance y se consume el lote.
    await tomarCandadoTransaccion(tx, `balance-borrador:${p.loteId}`);
    const existente = await tx.balancePruebaEncabezado.findUnique({
      where: { loteId: p.loteId },
      select: { id: true, version: true },
    });
    if (existente) {
      return { ...existente, reutilizado: true, capturaTercero: null as ResultadoCapturaTercero | null };
    }

    // Revalida la fuente dentro de la transacción que la consumirá. Si desaparece
    // o cambia de dueño, no se crea ningún balance.
    const [lote, filasStaging, filasDelCliente] = await Promise.all([
      tx.balanceImportacionLote.findUnique({
        where: { loteId: p.loteId },
        select: { clienteId: true, revisionContenido: true },
      }),
      tx.balanceImportacionStaging.count({
        where: { loteId: p.loteId },
      }),
      tx.balanceImportacionStaging.count({
        where: { loteId: p.loteId, clienteId: p.clientId },
      }),
    ]);
    if (
      !lote ||
      lote.clienteId !== p.clientId ||
      lote.revisionContenido !== p.revisionContenido ||
      filasStaging === 0 ||
      filasDelCliente !== filasStaging
    ) {
      throw new Error("El borrador cambió durante la carga o ya no existe; no se creó ningún balance. Revísalo y vuelve a cargar.");
    }

    // PUC, balance oficial, detalle y consumo del borrador forman UN SOLO COMMIT.
    // `jsonb_to_recordset` reemplaza cientos de upserts/viajes por una sentencia
    // masiva. Si falla, PostgreSQL revierte también el balance y conserva el
    // borrador. El WHERE protege un mapeo manual creado concurrentemente después
    // de la lectura inicial.
    if (filasPucAEscribir.length > 0) {
      await tomarCandadoTransaccion(tx, `balance-puc:${p.clientId}`);
      const filasPucJson = JSON.stringify(filasPucAEscribir);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "cuentas_cliente" (
          "nombre_cliente",
          "cliente_id",
          "nit",
          "codigo",
          "nivel",
          "nombre",
          "cuenta_6_russell",
          "porcentaje_coincidencia",
          "origen_mapeo",
          "actualizado_por",
          "actualizado_en",
          "procedencia_mapeo"
        )
        SELECT
          ${p.clienteName},
          ${p.clientId},
          ${p.clienteNit},
          dato.codigo,
          dato.nivel,
          dato.nombre,
          dato.cuenta_6_russell,
          dato.porcentaje_coincidencia,
          'automatico',
          ${p.uploadedBy},
          ${actualizadoEnPuc},
          ${JSON.stringify({ fuente: "carga", lote_id: p.loteId, periodo: p.period })}::jsonb
        FROM jsonb_to_recordset(${filasPucJson}::jsonb) AS dato(
          codigo text,
          nivel integer,
          nombre text,
          cuenta_6_russell text,
          porcentaje_coincidencia numeric
        )
        ON CONFLICT ("cliente_id", "codigo") DO UPDATE
        SET
          "nombre_cliente" = EXCLUDED."nombre_cliente",
          "nit" = EXCLUDED."nit",
          "nivel" = EXCLUDED."nivel",
          "nombre" = EXCLUDED."nombre",
          "cuenta_6_russell" = EXCLUDED."cuenta_6_russell",
          "porcentaje_coincidencia" = EXCLUDED."porcentaje_coincidencia",
          "origen_mapeo" = EXCLUDED."origen_mapeo",
          "actualizado_por" = EXCLUDED."actualizado_por",
          "actualizado_en" = EXCLUDED."actualizado_en",
          "procedencia_mapeo" = EXCLUDED."procedencia_mapeo"
        WHERE "cuentas_cliente"."origen_mapeo" IS DISTINCT FROM 'manual'
          AND "cuentas_cliente"."origen_mapeo" IS DISTINCT FROM 'manual_cuenta'
          AND "cuentas_cliente"."origen_mapeo" IS DISTINCT FROM 'pendiente'
      `);
    }

    await tomarCandadoTransaccion(tx, `balance-cargue:${p.clientId}:${p.period}`);

    // Conciliación EN FIRME: si un módulo cerró su cruce contra un balance que termina en la
    // MISMA FECHA (no tiene que ser el mismo período: enero a diciembre protege a diciembre), el
    // balance nuevo no puede alterar las cuentas conciliadas (saldo final, homologación, ausencia
    // con saldo) ni meter cuentas nuevas con saldo al módulo. Lanza y revierte todo el commit.
    await exigirCargueCompatibleConCierres(
      p.clientId,
      { periodo: p.period, periodoFin: fechaCalendarioPrisma(p.periodos.final) },
      filasDet,
      tx,
    );

    // Una versión nueva de una línea (mismo período y apertura) solo entra si la vigente de esa
    // línea está ABIERTA: así nunca quedan versiones viejas cerradas (18/Oct/2026).
    const periodoFinCargue = fechaCalendarioPrisma(p.periodos.final);
    const delCorte = await tx.balancePruebaEncabezado.findMany({
      where: { clienteId: p.clientId, periodoFin: periodoFinCargue },
      select: SELECT_ENCABEZADO_CORTE,
    });
    const vigenteCerrada = vigenteCerradaDeLaLinea(delCorte, {
      clienteId: p.clientId, periodo: p.period, periodoFin: periodoFinCargue, aperturaBalance: p.aperturaBalance,
    });
    if (vigenteCerrada) throw new ErrorVersionSobreCerrada(motivoVersionSobreCerrada(vigenteCerrada));

    // Versionado correlativo por (cliente, período). El candado evita que dos
    // cargues simultáneos calculen la misma versión antes de insertar.
    const previas = await tx.balancePruebaEncabezado.findMany({
      where: { clienteId: p.clientId, periodo: p.period },
      orderBy: { creadoEn: "asc" },
      select: { id: true, version: true },
    });
    const version = siguienteVersionCargue(previas.map((v) => v.version));
    // Las cuentas tal como las leerá el detalle (las mismas filas que se guardan): deciden el estado.
    const cuentasCargue = reconstruirBalance(filasDet, p.cuentasEstandar, p.umbrales).breakdown.flatMap((g) => g.items);

    // Comparativo contra la versión previa (solo el conteo de cambios; el diff
    // completo se recalcula al abrir la pantalla de diff).
    let cambios = calc.totalRows;
    const previa = previas[previas.length - 1];
    const previaId = previa?.id;
    // OK heredados (20/Oct/2026): los «Dar OK» de la versión previa cuya cuenta llega con el MISMO
    // saldo final y sigue con saldo contrario pasan a esta versión (`okHeredables`).
    let heredados: Array<{ anchor: string; validadoPor: string | null; validadoPorId: number | null; validadoEn: Date; comment: { body: string; authorId: number } }> = [];
    if (previaId) {
      const [filasPrev, validacionesPrevias] = await Promise.all([
        tx.balancePruebaDetalle.findMany({
          where: { encabezadoId: previaId },
          select: { cuenta8: true, nombreCuenta: true, cuenta6Russell: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
        }),
        tx.validacionAlerta.findMany({
          where: { balanceId: previaId, tipoAlerta: TIPO_VALIDACION_NATURALEZA },
          select: { anchor: true, validadoPor: true, validadoPorId: true, validadoEn: true, comment: { select: { body: true, authorId: true } } },
        }),
      ]);
      heredados = okHeredables(validacionesPrevias, new Map(filasPrev.map((f) => [f.cuenta8, Number(f.saldoFinal)])), cuentasCargue, p.umbrales);
      const calcPrev = reconstruirBalance(
        filasPrev.map((f) => ({
          cuenta8: f.cuenta8, nombreCuenta: f.nombreCuenta, cuenta6Russell: f.cuenta6Russell,
          saldoInicial: Number(f.saldoInicial), debitos: Number(f.debitos), creditos: Number(f.creditos), saldoFinal: Number(f.saldoFinal),
        })),
        p.cuentasEstandar,
        p.umbrales,
      );
      const diff = compararBalances(aplanarBreakdown(calcPrev.breakdown), aplanarBreakdown(calc.breakdown));
      cambios = diff.summary.added + diff.summary.changed + diff.summary.removed;
    }
    // Recién confirmado queda «En proceso», o «con alertas» si tiene saldos contrarios sin OK (los
    // heredados cuentan como dados) o cuentas sin mapeo, hasta que lo cierren.
    const status = estadoEnProceso(resumenAlertasBalance(cuentasCargue, new Set(heredados.map((h) => h.anchor)), p.umbrales).pendientes);

    const catalogoFuente = await tx.balanceImportacionStaging.findMany({
      where: { loteId: p.loteId, OR: [{ omitida: false }, { omitida: null }] },
      select: { codigo: true, nombre: true, tipoFila: true },
      orderBy: { filaNum: "asc" },
    });
    const pucCliente = [...new Map(catalogoFuente
      .filter((f) => /^\d{4,30}$/.test(f.codigo ?? "") && (f.tipoFila === "movimiento" || f.tipoFila === "agrupadora"))
      .map((f) => [f.codigo, { codigo: f.codigo!, nombre: f.nombre ?? f.codigo!, tipo_fila: f.tipoFila }])).values()];

    const balance = await tx.balancePruebaEncabezado.create({
      data: {
        loteId: p.loteId, clienteId: p.clientId, nombreCliente: p.clienteName, nit: p.clienteNit,
        periodo: p.period, periodoInicio: fechaCalendarioPrisma(p.periodos.inicial), periodoFin: fechaCalendarioPrisma(p.periodos.final),
        version, esOficial: false, estaCongelado: false, estado: status, completitud: complete,
        archivo: p.archivoNombre, tamanoArchivo: p.archivoTam,
        cargadoPor: p.uploadedBy, rolCarga: p.rolLabel, cuadrado: calc.balanced && calc.movimientosCuadran && !descuadreTotales, nota, comentarioAprobacion,
        advertenciaArchivoFuente, diferenciaArchivoFuente,
        descuadreBorrador: p.descuadreBorrador ?? undefined,
        reubicacionesAprobadas: revisionesReubicacion.length > 0 ? revisionesReubicacion : undefined,
        sumaActivo: calc.sums.activo, filasTotales: calc.totalRows,
        mapeadas: calc.mapped, sinMapear: calc.unmapped, criticas: calc.critical, cambios,
        estandar: p.meta.estandar, convencionCredito: p.meta.convencionCredito,
        aperturaBalance: p.aperturaBalance,
        pucCliente,
        ...(p.archivosCargue && p.archivosCargue.length > 1
          ? { archivosCargue: p.archivosCargue as unknown as Prisma.InputJsonValue }
          : {}),
        filasLeidas: p.meta.filasLeidas, filasExcluidas: p.meta.filasExcluidas, filasDescuadre: p.meta.filasDescuadre,
        ultimaCarga: ahora,
        detalles: {
          create: filasDet.map((f) => ({
            cuenta2: f.cuenta2, cuenta4: f.cuenta4, cuenta6: f.cuenta6, cuenta8: f.cuenta8,
            nombreCuenta: f.nombreCuenta, cuenta6Russell: f.cuenta6Russell, coincidencia: f.coincidencia,
            saldoInicial: f.saldoInicial, debitos: f.debitos, creditos: f.creditos, saldoFinal: f.saldoFinal,
          })),
        },
      },
      select: { id: true },
    });

    // Cada OK heredado conserva quién y cuándo lo dio; su comentario se copia a la conversación de
    // la cuenta en esta versión (la de la versión previa sigue allá).
    for (const h of heredados) {
      const comentario = await tx.comment.create({
        data: { entityType: "balance", entityId: balance.id, anchor: h.anchor, authorId: h.comment.authorId, body: `OK heredado de la ${previa?.version ?? "versión anterior"} (mismo saldo final): ${h.comment.body}` },
      });
      await tx.validacionAlerta.create({
        data: {
          balanceId: balance.id, anchor: h.anchor, tipoAlerta: TIPO_VALIDACION_NATURALEZA, commentId: comentario.id,
          validadoPor: h.validadoPor, validadoPorId: h.validadoPorId, validadoEn: h.validadoEn, heredadaDeBalanceId: previaId ?? null,
        },
      });
    }

    // Completa la procedencia solo de las filas escritas por este cargue. Las
    // decisiones manuales concurrentes no llevan este lote y quedan intactas.
    if (filasPucAEscribir.length > 0) {
      await tx.clientAccount.updateMany({
        where: { clienteId: p.clientId, procedenciaMapeo: { path: ["lote_id"], equals: p.loteId }, origenMapeo: "automatico" },
        data: { procedenciaMapeo: { fuente: "carga", balance_id: balance.id, lote_id: p.loteId, periodo: p.period, version } },
      });
    }

    // Captura del balance por tercero (solo con apertura declarada «tercero»):
    // mismo commit que el balance (falla ⇒ revierte todo) y ANTES de la purga,
    // que es la única fuente del detalle.
    const capturaTercero = p.aperturaBalance === "tercero"
      ? await capturarBalanceTerceroEnTransaccion(tx, {
          loteId: p.loteId, clienteId: p.clientId, nombreCliente: p.clienteName, nitCliente: p.clienteNit,
          periodo: p.period, periodoInicio: p.periodos.inicial, periodoFinal: p.periodos.final,
          archivoNombre: p.archivoNombre, archivoTam: p.archivoTam, cargadoPor: p.uploadedBy,
          filasDet,
          signoPorCuenta: calc.signoAplicado,
        })
      : null;

    // Consumir el borrador NO es una limpieza secundaria: forma parte del mismo
    // commit que crea encabezado + detalle. Cualquier fallo revierte todo.
    const stagingEliminado = await tx.balanceImportacionStaging.deleteMany({
      where: { loteId: p.loteId },
    });
    if (stagingEliminado.count === 0) {
      throw new Error("No se pudo consumir el detalle del borrador; la promoción fue revertida.");
    }
    // El staging paralelo por tercero puede estar legítimamente vacío: sin validación.
    await tx.balanceImportacionStagingTercero.deleteMany({ where: { loteId: p.loteId } });
    const loteEliminado = await tx.balanceImportacionLote.deleteMany({
      where: { loteId: p.loteId },
    });
    if (loteEliminado.count !== 1) {
      throw new Error("No se pudo consumir el encabezado del borrador; la promoción fue revertida.");
    }

    return { id: balance.id, version, reutilizado: false, capturaTercero };
  }, {
    // La captura por tercero mueve cientos de miles de filas en el mismo commit:
    // usa el margen del borrador en vez del de la promoción por cuenta.
    timeoutMs: p.aperturaBalance === "tercero" ? TIMEOUT_TRANSACCION_BORRADOR_MS : TIMEOUT_TRANSACCION_PROMOCION_MS,
  }).catch(async (e: unknown) => {
    if (e instanceof ErrorConciliacionEnFirme) {
      await registrarIntentoBloqueado({
        clienteId: p.clientId,
        entidad: `${p.clienteName} · ${p.period}`,
        operacion: "Cargar nueva versión del balance",
        cierres: e.cierres,
        detalle: e.violaciones.slice(0, 5).map((v) => v.detalle).join("; "),
        usuario: p.uploadedBy,
      });
    }
    throw e;
  });

  // Control posterior al commit: compara los saldos finales de los balances vigentes del corte.
  // Una diferencia o un fallo de este control no cambia la promoción ni el procesamiento del borrador.
  await recalcularComparacionesDelCorteSeguro(p.clientId, fechaCalendarioPrisma(p.periodos.final), p.uploadedBy);

  if (!creado.reutilizado) {
    await logAudit({
      user: p.uploadedBy,
      action: "CARGÓ BALANCE",
      entity: `${p.clienteName} · ${p.period}`,
      detail: `${creado.version} · ${calc.totalRows} cuentas · ${calc.mapped} mapeadas · ${calc.balanced && calc.movimientosCuadran && !descuadreTotales ? "cuadrado" : "descuadra"}${p.comentarioPromocion ? ` · Comentario: ${p.comentarioPromocion.replace(/\s+/g, " ")}` : ""}${p.revisionesReubicacion?.length ? ` · ${p.revisionesReubicacion.length} reubicación(es) aprobada(s)` : ""}`,
      clientId: p.clientId,
    });
    // Trazabilidad de la convención de signo relativa a la clase: deja constancia de
    // que las correctoras del activo se conservaron con el signo del archivo en vez
    // de invertirse. Solo observabilidad; no cambia datos ni flujo.
    if (calc.convencionSigno === "relativo_clase") {
      await logAudit({
        user: p.uploadedBy,
        action: "CONVENCIÓN RELATIVA A LA CLASE",
        entity: `${p.clienteName} · ${p.period}`,
        detail: `${creado.version} · ${calc.correctorasConservadas ?? 0} correctora(s) conservada(s) con su signo del archivo`,
        clientId: p.clientId,
      });
    }
    await createProcessNotification({
      clientId: p.clientId, actorId: p.uploadedById,
      actor: p.uploadedBy,
      text: "cargó el balance de",
      target: `${p.clienteName} · ${p.period} · ${creado.version}`,
    });
    if (p.aperturaBalance === "tercero") {
      if (creado.capturaTercero) {
        await logAudit({
          user: p.uploadedBy,
          action: "CAPTURÓ BALANCE POR TERCERO",
          entity: `${p.clienteName} · ${p.period}`,
          detail: `${creado.capturaTercero.version} · ${creado.capturaTercero.filas} fila(s) · ${creado.capturaTercero.terceros} tercero(s) · ${creado.capturaTercero.cuentasConDetalle} cuenta(s) con detalle`,
          clientId: p.clientId,
        });
        await createProcessNotification({
          clientId: p.clientId, actorId: p.uploadedById,
          actor: p.uploadedBy,
          text: "capturó el balance por tercero de",
          target: `${p.clienteName} · ${p.period} · ${creado.capturaTercero.version}`,
        });
        // Control de cobertura: un detalle PARCIAL (Σ terceros ≠ total de la cuenta) o una
        // cuenta de detalle obligatorio sin terceros no bloquea, pero nunca pasa en silencio.
        const { incompletas, clavesSinDetalle } = creado.capturaTercero.cobertura;
        if (incompletas.length > 0 || clavesSinDetalle.length > 0) {
          const listar = (cuentas: { cuenta8: string }[]) => `${cuentas.slice(0, 8).map((c) => c.cuenta8).join(", ")}${cuentas.length > 8 ? "…" : ""}`;
          const partes = [
            incompletas.length > 0 ? `${incompletas.length} cuenta(s) con terceros que no suman su total (${listar(incompletas)})` : "",
            clavesSinDetalle.length > 0 ? `${clavesSinDetalle.length} cuenta(s) de ${PREFIJOS_TERCERO_OBLIGATORIO.join("/")} sin terceros (${listar(clavesSinDetalle)})` : "",
          ].filter(Boolean).join(" · ");
          await logAudit({
            user: p.uploadedBy,
            action: "DETALLE POR TERCERO INCOMPLETO",
            entity: `${p.clienteName} · ${p.period}`,
            detail: `${creado.capturaTercero.version} · ${partes}`,
            clientId: p.clientId,
          });
          await createProcessNotification({
            clientId: p.clientId, actorId: p.uploadedById,
            actor: "Sistema",
            text: "encontró detalle por tercero incompleto en el balance de",
            target: `${p.clienteName} · ${p.period} · ${creado.capturaTercero.version} — ${partes}. Revísalo en «Ver por terceros»`,
          });
        }
      } else {
        // Apertura declarada «tercero» pero sin detalle utilizable (p. ej. SIIGO
        // «Cuenta+NIT» sin la columna Rompimiento mapeada): el balance se promueve
        // igual y se deja constancia accionable.
        await logAudit({
          user: p.uploadedBy,
          action: "SIN DETALLE POR TERCERO",
          entity: `${p.clienteName} · ${p.period}`,
          detail: "Apertura declarada por terceros, pero el archivo no trae detalle por tercero reconocible. Si el ERP lo trae en una columna (p. ej. Rompimiento), hay que mapearla como Tercero / NIT en el editor de estructura y reprocesar.",
          clientId: p.clientId,
        });
        await createProcessNotification({
          clientId: p.clientId, actorId: p.uploadedById,
          actor: "Sistema",
          text: "no encontró detalle por tercero en el balance de",
          target: `${p.clienteName} · ${p.period} — mapea la columna del tercero (p. ej. Rompimiento) como «Tercero / NIT» y reprocesa si el archivo la trae`,
        });
      }
    }
  }
  revalidatePath("/", "layout");
  revalidatePath("/balance");
  revalidatePath("/balance/terceros");

  return { id: creado.id, version: creado.version, calc, reutilizado: creado.reutilizado };
}

/**
 * Revisión serializable sin persistencia. Permite mostrar cuentas y solicitar el
 * cliente en la fase de revisión, pero su UUID aún no representa un lote real.
 */
function construirSugerenciaTransitoria(p: {
  extr: ResultadoTransform;
  spec: MappingSpec | null;
  ingesta: Ingesta | null;
  nitDeterminista: string | null;
  archivoNombre: string;
  archivoTamBytes: number;
  loteIdSolicitud: string;
  origenExtraccion: OrigenExtraccion;
  proveedorIA: ProveedorIABalance;
  ajustesCliente?: AjustesCarga | null;
}): SugerenciaBalance {
  const { extr } = p;
  const nitFinal: Origen = p.nitDeterminista
    ? { valor: p.nitDeterminista, fuente: "FUENTE" }
    : extr.cabecera.nit;
  const calc = calcularBalance(extr.importReady, []);
  const totalFilaArchivo = (clase: string) => {
    const filas = extr.filasCrudas.filter((fila) => fila.codigo === clase);
    return filas.length > 0
      ? filas.reduce((suma, fila) => suma + fila.saldoFinal, 0)
      : null;
  };
  const validacion = construirValidacionContable(calc, {
    activo: totalFilaArchivo("1"),
    pasivo: totalFilaArchivo("2"),
    patrimonio: totalFilaArchivo("3"),
  });

  const specCarga = p.spec
    ? specCargaDesdePerfil(aplanarSpec(p.spec))
    : null;
  let huella: string | null = null;
  let encabezados: string[] = [];
  if (p.spec && p.ingesta?.modo === "tabular") {
    const hoja =
      p.ingesta.hojas.find((candidata) => candidata.nombre === p.spec?.hoja)
      ?? p.ingesta.hojas[0];
    const filaEncabezado = hoja?.filas[p.spec.filaEncabezado - 1];
    if (hoja && filaEncabezado) {
      huella = calcularHuella(hoja.nombre, filaEncabezado);
      encabezados = filaEncabezado.map((celda) =>
        celda == null ? "" : String(celda)
      );
    }
  }

  return {
    persistida: false,
    payload: {
      v: 2,
      loteId: p.loteIdSolicitud,
      archivoNombre: p.archivoNombre,
      archivoTam: tamArchivo(p.archivoTamBytes),
      nitDetectado: nitFinal.valor,
      nitFuente: nitFinal.fuente,
      periodoInicial: extr.cabecera.periodoInicial.valor,
      periodoFinal: extr.cabecera.periodoFinal.valor,
      estandar: extr.cabecera.estandar,
      convencionCredito: extr.resumen.convencionCredito,
      filasLeidas: extr.resumen.filasLeidas,
      filasExcluidas: extr.resumen.filasExcluidas,
      filasDescuadre: extr.resumen.filasDescuadre,
      cuentasMovimiento: extr.resumen.cuentasMovimiento,
      cuentasAgrupadoras: extr.resumen.cuentasAgrupadoras,
      cuentas: extr.importReady.length,
      cuadreArchivo: extr.cuadre.detectado
        ? {
            totalDebitos: extr.cuadre.totalDebitos,
            totalCreditos: extr.cuadre.totalCreditos,
          }
        : null,
      origenExtraccion: p.origenExtraccion,
      proveedorIA: p.proveedorIA,
      huella,
    },
    render: {
      cuadre: extr.cuadre,
      validacion,
      importReady: extr.importReady.slice(0, MAX_CUENTAS_REVISION_MODAL),
      totalCuentas: extr.importReady.length,
      spec: specCarga,
      encabezados,
      hojas:
        p.ingesta?.modo === "tabular"
          ? p.ingesta.hojas.map((hoja) => hoja.nombre)
          : [],
      clienteDetectadoId: null,
      proveedorIA: p.origenExtraccion === "ia" ? p.proveedorIA : null,
      // La revisión transitoria no tiene diagnóstico persistido: la detección se
      // resuelve sobre las filas crudas, que es lo mismo que mide `diagFinal`, más
      // el detalle que la lectura apartó cuando el tercero venía en una columna.
      porTercero: detectoDetallePorTercero(
        esBalancePorTercero(extr.filasCrudas),
        extr.filasTercero?.length ?? 0,
      ),
      diagnosticoTerceros: extr.filasTercero && extr.filasTercero.length > 0
        ? diagnosticarIdentidadTerceros(extr.filasTercero)
        : null,
      indicacionesTercero: p.ajustesCliente?.indicacionesIaTercero ?? null,
    },
  };
}

/**
 * LECTURA (paso 1). Primero inspecciona el archivo y trata de resolver el cliente
 * por su NIT. Si no puede hacerlo, devuelve un estado transitorio sin escribir
 * lote ni staging; la UI conserva una copia local y pide selección manual. Solo
 * después de reconocer o recibir un cliente autorizado persiste el borrador.
 *
 * Orden de resolución de la ESTRUCTURA (tabular):
 *   1. PERFIL guardado por huella del layout → determinista, 0 llamadas IA.
 *   2. Cascada de IA (Sonnet→Opus) si hay API key.
 *   3. Parser de plantilla limpia si no hay API key ni perfil aplicable.
 * Además detecta el NIT de forma determinista para preseleccionar el cliente y
 * aplicar sus preferencias de carga (hoja preferida, signo, tercero). El estándar
 * contable siempre es NIF por regla de negocio.
 */
export async function leerBalance(
  _prev: LeerBalanceState,
  formData: FormData,
): Promise<LeerBalanceState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  const clienteIdTexto = String(formData.get("clienteId") ?? "").trim();
  const loteIdSolicitud = loteIdSolicitudDesde(formData);
  if (!loteIdSolicitud) {
    return { ok: false, message: "La solicitud de lectura no tiene un identificador válido. Vuelve a seleccionar el archivo." };
  }
  const loteIdAnterior = String(formData.get("loteIdAnterior") ?? "").trim() || null;
  if (loteIdAnterior === loteIdSolicitud) {
    return { ok: false, message: "La nueva lectura debe usar un identificador distinto al borrador que reemplaza." };
  }
  const periodoLeido = periodoDeclaradoDesde(formData, loteIdAnterior != null);
  if (!periodoLeido.ok) return { ok: false, message: periodoLeido.message };
  const periodoDeclarado = periodoLeido.periodo;

  const clienteExplicitoId = clienteIdTexto ? Number(clienteIdTexto) : null;
  if (
    clienteExplicitoId != null
    && (!Number.isInteger(clienteExplicitoId) || clienteExplicitoId <= 0)
  ) {
    return { ok: false, message: "El cliente seleccionado no es válido." };
  }

  // Preflight idempotente FUERA del try principal: `redirect()` es control de
  // flujo de Next y no debe ser capturado como si fuera un error de extracción.
  let destinoExistente: DestinoLoteSolicitud | null;
  try {
    destinoExistente = await destinoLoteSolicitud(loteIdSolicitud);
    if (destinoExistente) {
      if (
        clienteExplicitoId != null
        && destinoExistente.clienteId !== clienteExplicitoId
      ) {
        return { ok: false, message: "El identificador de esta lectura ya pertenece a otro cliente." };
      }
      const scopeDestino = await authorizePermiso("balance:crear", {
        clientId: destinoExistente.clienteId,
      });
      if (!scopeDestino.ok) return { ok: false, message: scopeDestino.message };
    } else if (clienteExplicitoId != null) {
      const [scope, existe] = await Promise.all([
        authorizePermiso("balance:crear", { clientId: clienteExplicitoId }),
        prisma.client.findUnique({
          where: { id: clienteExplicitoId },
          select: { id: true },
        }),
      ]);
      if (!scope.ok) return { ok: false, message: scope.message };
      if (!existe) return { ok: false, message: "El cliente seleccionado ya no existe." };
    }
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("leerBalance", e) };
  }
  if (destinoExistente) {
    redirect(
      destinoExistente.tipo === "balance"
        ? `/balance/${destinoExistente.id}?cargado=1`
        : `/balance/borradores/${destinoExistente.id}`,
    );
  }

  const archivoResuelto = await archivoBalanceDesdeFormulario(formData, loteIdSolicitud);
  if (!archivoResuelto.ok) return archivoResuelto;
  const archivo = archivoResuelto.archivo;

  try {
    if (loteIdAnterior) {
      const [referenciaAnterior, contexto] = await Promise.all([
        prisma.balanceImportacionLote.findUnique({
          where: { loteId: loteIdAnterior },
          select: { clienteId: true, cargadoPorId: true, nitDetectado: true },
        }),
        contextoAccesoBorradorActual(),
      ]);
      if (!referenciaAnterior) {
        return { ok: false, message: "El borrador que se iba a reprocesar ya no existe." };
      }
      if (!puedeVerBorrador(referenciaAnterior, contexto)) {
        return { ok: false, message: "No tienes permiso para reprocesar ese borrador." };
      }
      if (
        referenciaAnterior.clienteId != null
        && clienteExplicitoId != null
        && referenciaAnterior.clienteId !== clienteExplicitoId
        && referenciaAnterior.nitDetectado != null
      ) {
        return { ok: false, message: "El cliente elegido no corresponde al borrador que se va a reprocesar." };
      }
    }
    const proveedorIA = await proveedorIABalanceSesion(formData.get("modeloIA"));
    const iaDisponible = await iaBalanceDisponible(proveedorIA);
    // El período lo declara quien carga y manda sobre lo que diga el archivo; el
    // cliente se detecta del archivo. El tipo de balance es regla fija de negocio.
    const params: ParamsExtraccion = { nit: null, periodoInicial: periodoDeclarado?.inicio ?? null, periodoFinal: periodoDeclarado?.fin ?? null, estandar: TIPO_BALANCE_CARGA };
    // Hoja elegida por el usuario en Excel multi-hoja (la IA no la asume). Vacío
    // → null: archivos de una sola hoja / CSV / PDF siguen el flujo normal.
    let hoja = String(formData.get("hoja") ?? "").trim() || null;
    const datosArchivo = await archivo.arrayBuffer();
    const usos: UsoIA[] = [];

    // Panel «Reconocer terceros» («Releer con IA usando este contexto»): columnas
    // de identidad, prefijo, subtotales e indicaciones libres declaradas a mano.
    // `ignorarPerfil` es explícito porque releer con contexto nuevo debe usar la
    // IA, no el perfil guardado (que fue el que no reconoció bien los terceros).
    const ignorarPerfil = String(formData.get("ignorarPerfil") ?? "") === "1";
    let contextoTerceros: ContextoTercerosCarga | null = null;
    const contextoTercerosTexto = String(formData.get("contextoTerceros") ?? "").trim();
    if (contextoTercerosTexto) {
      try {
        const parsedCtx = ContextoTercerosCargaSchema.safeParse(JSON.parse(contextoTercerosTexto));
        if (parsedCtx.success) contextoTerceros = parsedCtx.data;
      } catch {
        // Contexto ilegible: se ignora silenciosamente (no bloquea la lectura;
        // el panel siempre manda JSON válido, esto solo cubre una respuesta corrupta).
      }
    }

    // Ingesta ÚNICA (el orquestador la reutiliza). Si el formato es ilegible se
    // deja null: la ruta con IA re-lanza el error legible al re-ingerir; la de
    // plantilla sigue con su propio manejo de errores.
    let ingesta: Ingesta | null = null;
    try {
      ingesta = await ingerir(datosArchivo, archivo.name);
    } catch {
      ingesta = null;
    }

    // Un documento (PDF/TXT no tabular) solo puede transformarse mediante
    // extracción directa: no produce un spec reutilizable. Si todavía no hay
    // cliente, se solicita ANTES de llamar al proveedor para que la continuación
    // ejecute una única extracción y nunca duplique consumo de IA.
    if (ingesta?.modo === "documento" && clienteExplicitoId == null) {
      return estadoClientePendiente(null);
    }

    // ---- Contexto determinista ANTES de llamar a la IA ----
    // NIT → cliente (preselección + preferencias); huella del layout → perfil.
    let clienteDetectadoId: number | null = clienteExplicitoId;
    let nitDeterminista: string | null = null;
    let specGuardado: MappingSpec | null = null;
    let ajustesCliente: AjustesCarga | null = await ajustesCargaDeCliente(clienteDetectadoId);
    if (ingesta?.modo === "tabular") {
      nitDeterminista = detectarNit(ingesta.hojas);
      if (clienteDetectadoId == null) {
        clienteDetectadoId = await clienteAutorizado(await clientePorNit(nitDeterminista));
        ajustesCliente = await ajustesCargaDeCliente(clienteDetectadoId);
      }
      // Hoja preferida del cliente (si el usuario no eligió una y existe).
      const hojaPreferida = ajustesCliente?.hojaPreferida;
      if (!hoja && hojaPreferida && ingesta.hojas.some((h) => h.nombre === hojaPreferida)) {
        hoja = hojaPreferida;
      }

      // PERFIL guardado por HUELLA del layout (0 llamadas IA si aplica): prioridad
      // estricta al cliente detectado. Nunca se reutiliza el perfil de otra empresa:
      // dos archivos con el mismo encabezado pueden tener convenciones distintas.
      const hojasLookup = hoja ? ingesta.hojas.filter((h) => h.nombre === hoja) : ingesta.hojas;
      const candidatas = huellasCandidatasBalance(hojasLookup.length > 0 ? hojasLookup : ingesta.hojas);
      if (clienteDetectadoId != null && candidatas.length > 0 && !ignorarPerfil) {
        const perfil = await prisma.perfilCargaBalance.findFirst({
          where: {
            clienteId: clienteDetectadoId,
            huella: { in: candidatas.map((c) => c.huella) },
          },
          orderBy: [{ ultimoUsoEn: { sort: "desc", nulls: "last" } }, { actualizadoEn: "desc" }],
        });
        if (perfil) {
          specGuardado = aplicarPreferenciasCarga(
            specDesdePerfil(perfilPlanoDesdeFila(perfil)),
            ajustesCliente,
          );
        }
      }
    }

    // Indicaciones libres del panel: si el usuario no escribió nada esta vez pero
    // el cliente ya tiene indicaciones memorizadas, se inyectan solas (solo
    // importa cuando de verdad se va a llamar a la IA con este contexto).
    const contextoUsuarioIA = contextoTerceros
      ? { ...contextoTerceros, indicaciones: contextoTerceros.indicaciones ?? ajustesCliente?.indicacionesIaTercero ?? null }
      : undefined;

    let extr: ResultadoTransform | null = null;
    let spec: MappingSpec | null = null;
    let origenExtraccion: OrigenExtraccion = "plantilla";
    if (iaDisponible) {
      const r = await extraerBalance(datosArchivo, archivo.name, params, {
        hojaElegida: hoja,
        usosOut: usos,
        ingesta: ingesta ?? undefined,
        specGuardado,
        proveedorIA,
        agregarPorTercero: ajustesCliente?.agregarPorTercero,
        contextoUsuario: contextoUsuarioIA,
      });
      extr = r.resultado;
      spec = r.spec;
      origenExtraccion = r.origenExtraccion;
    } else {
      // SIN API key: un perfil guardado habilita igual la carga completa
      // determinista (antes solo funcionaba la plantilla limpia).
      if (specGuardado && ingesta?.modo === "tabular") {
        const specConHoja = hoja ? { ...specGuardado, hoja } : specGuardado;
        const res = transformarTabular(specConHoja, ingesta.hojas, params);
        if (esTransformacionAceptable(res)) {
          extr = res;
          spec = specConHoja;
          origenExtraccion = "perfil";
        }
      }
      if (!extr) {
        const { filas, errores } = await parseBalanceWorkbook(datosArchivo, {
          archivoNombre: archivo.name,
          hoja,
        });
        if (errores.length > 0) {
          return { ok: false, message: `${errores.length} problema(s) en el archivo. Nada se leyó.`, errores };
        }
        const importReady: CuentaCruda[] = filas.map((f) => ({ code: f.code, name: f.name, prevBalance: f.prevBalance, balance: f.balance }));
        const filasCrudas: FilaCruda[] = filas.map((f, i) => ({
          hoja: null, filaNum: i + 1, codigoCrudo: f.code, codigo: /^\d+$/.test(f.code) ? f.code : "",
          nombre: f.name, nivel: /^\d+$/.test(f.code) ? f.code.length : null, tipoFila: "movimiento",
          saldoInicial: f.prevBalance, debitos: 0, creditos: 0, saldoFinal: f.balance,
        }));
        extr = {
          importReady,
          filasCrudas,
          excepciones: [],
          cabecera: {
            nit: { valor: null, fuente: "NINGUNO" }, periodoInicial: { valor: null, fuente: "NINGUNO" },
            periodoFinal: { valor: null, fuente: "NINGUNO" }, estandar: TIPO_BALANCE_CARGA,
          },
          resumen: {
            filasLeidas: importReady.length, filasExcluidas: 0, filasImportables: importReady.length, filasDescuadre: 0,
            cuentasMovimiento: importReady.length, cuentasAgrupadoras: 0,
            nit: { valor: null, fuente: "NINGUNO" }, periodoInicial: { valor: null, fuente: "NINGUNO" },
            periodoFinal: { valor: null, fuente: "NINGUNO" },
            estandar: TIPO_BALANCE_CARGA, convencionCredito: "firmado",
          },
          // El parser de plantilla limpia no expone una fila TOTALES: sin cuadre.
          cuadre: CUADRE_NO_APLICA,
          // Para la huella diagnóstica: lectura SIN IA, por plantilla estándar.
          modo: "plantilla",
        };
        origenExtraccion = "plantilla";
      }
    }

    // PDF/documento puede revelar el NIT solo después de extraer. Se asocia desde
    // esta misma lectura si la sesión tiene alcance; de lo contrario la UI exige
    // elegir el cliente antes de permitir ir al borrador.
    const nitExtraido = nitDeterminista ?? extr.cabecera.nit.valor;
    if (clienteDetectadoId == null) {
      clienteDetectadoId = await clienteAutorizado(await clientePorNit(nitExtraido));
      ajustesCliente = await ajustesCargaDeCliente(clienteDetectadoId);
    }

    const usuario = await getCurrentUser();

    // El consumo externo sí debe quedar medido aunque la lectura termine
    // esperando selección manual. Este registro no crea lote ni staging.
    if (usos.length > 0) {
      await registrarConsumoIA(usos, {
        clienteId: clienteDetectadoId,
        usuarioId: usuario?.id ?? null,
        usuarioNombre: usuario?.name ?? null,
        archivoNombre: archivo.name,
        nitDetectado: nitExtraido,
      });
    }
    // Memoriza las indicaciones libres del panel «Reconocer terceros» para el
    // cliente (si ya se resolvió uno): best-effort, nunca bloquea la lectura.
    if (clienteDetectadoId != null && contextoTerceros?.indicaciones !== undefined) {
      try {
        await prisma.ajustesCargaBalance.upsert({
          where: { clienteId: clienteDetectadoId },
          create: {
            clienteId: clienteDetectadoId,
            estandar: TIPO_BALANCE_CARGA,
            indicacionesIaTercero: contextoTerceros.indicaciones,
            actualizadoPor: usuario?.name ?? null,
          },
          update: {
            indicacionesIaTercero: contextoTerceros.indicaciones,
            actualizadoPor: usuario?.name ?? null,
          },
        });
        await logAudit({
          user: usuario?.name ?? "Sistema",
          action: "GUARDÓ INDICACIONES IA de terceros (carga de balance)",
          entity: `cliente ${clienteDetectadoId}`,
          detail: contextoTerceros.indicaciones ? "con texto" : "vaciadas",
          clientId: clienteDetectadoId,
        });
      } catch {
        // No se bloquea la lectura por un fallo al memorizar la indicación.
      }
    }
    if (clienteDetectadoId == null) {
      if (extr.importReady.length === 0) return estadoSinCuentas(extr, spec);
      // La revisión viaja al navegador, pero persistirLoteYSugerencia no se
      // invoca: todavía no existe borrador, staging ni lote.
      const sugerencia = construirSugerenciaTransitoria({
        extr,
        spec,
        ingesta,
        nitDeterminista,
        archivoNombre: archivo.name,
        archivoTamBytes: archivo.size,
        loteIdSolicitud,
        origenExtraccion,
        proveedorIA,
        ajustesCliente,
      });
      return estadoClientePendiente(
        nitExtraido,
        extr.excepciones,
        sugerencia,
      );
    }

    // Las preferencias del cliente pisan también el mapa recién detectado por IA
    // o ajustado a mano, no solo un perfil previamente guardado.
    if (spec && ingesta?.modo === "tabular") {
      const specPreferido = aplicarPreferenciasCarga(spec, ajustesCliente);
      if (specPreferido !== spec) {
        spec = specPreferido;
        extr = transformarTabular(spec, ingesta.hojas, params);
      }
    }

    const resultado = await persistirLoteYSugerencia({
      extr,
      archivoNombre: archivo.name,
      archivoTamBytes: archivo.size,
      usuario: usuario ? { id: usuario.id, name: usuario.name, role: usuario.role } : null,
      origenExtraccion,
      spec,
      ingesta,
      nitDeterminista,
      clienteDetectadoId,
      ajustesCliente,
      proveedorIA,
      loteIdSolicitud,
      loteIdAnterior,
      periodoDeclarado,
    });
    return resultado;
  } catch (e) {
    return { ok: false, message: mensajeErrorIA("leerBalance", e), errorProveedorIA: esErrorDisponibilidadIA(e) };
  }
}

/**
 * CONTINUACIÓN determinista de una sugerencia TRANSITORIA tabular. Reingresa el
 * archivo original en el servidor, valida el spec detectado y lo transforma sin
 * IA con las preferencias del cliente. `persistirLoteYSugerencia` aplica después
 * sus correcciones memorizadas y crea lote + staging con el MISMO UUID.
 *
 * La acción no acepta filas normalizadas del navegador: `render.importReady`
 * sigue siendo exclusivamente visual y el servidor reconstruye todas las cuentas
 * desde la carga temporal. El spec transitorio proviene de IA; conservar ese
 * origen evita blindarlo incorrectamente como un ajuste manual.
 */
export async function continuarBalanceTransitorioConSpec(
  _prev: LeerBalanceState,
  formData: FormData,
): Promise<LeerBalanceState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  let specBruto: unknown;
  try {
    specBruto = JSON.parse(String(formData.get("spec") ?? ""));
  } catch {
    return { ok: false, message: "La estructura detectada del archivo no es válida. Vuelve a leerlo." };
  }
  const parsed = ContinuarBalanceTransitorioSchema.safeParse({
    clienteId: formData.get("clienteId"),
    loteIdSolicitud: formData.get("loteIdSolicitud"),
    spec: specBruto,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message
        ?? "No se pudo validar la continuación de esta lectura.",
    };
  }
  const { clienteId, loteIdSolicitud } = parsed.data;
  const periodoLeido = periodoDeclaradoDesde(formData, false);
  if (!periodoLeido.ok) return { ok: false, message: periodoLeido.message };
  const periodoDeclarado = periodoLeido.periodo;

  let destinoExistente: DestinoLoteSolicitud | null;
  try {
    destinoExistente = await destinoLoteSolicitud(loteIdSolicitud);
    if (destinoExistente) {
      if (destinoExistente.clienteId !== clienteId) {
        return {
          ok: false,
          message: "El identificador de esta lectura ya pertenece a otro cliente.",
        };
      }
      const scopeDestino = await authorizePermiso("balance:crear", {
        clientId: destinoExistente.clienteId,
      });
      if (!scopeDestino.ok) return { ok: false, message: scopeDestino.message };
    } else {
      const [scope, cliente] = await Promise.all([
        authorizePermiso("balance:crear", { clientId: clienteId }),
        prisma.client.findUnique({
          where: { id: clienteId },
          select: { id: true },
        }),
      ]);
      if (!scope.ok) return { ok: false, message: scope.message };
      if (!cliente) {
        return { ok: false, message: "El cliente seleccionado ya no existe." };
      }
    }
  } catch (e) {
    return {
      ok: false,
      message: mensajeErrorBD("continuarBalanceTransitorioConSpec", e),
    };
  }
  if (destinoExistente) {
    redirect(
      destinoExistente.tipo === "balance"
        ? `/balance/${destinoExistente.id}?cargado=1`
        : `/balance/borradores/${destinoExistente.id}`,
    );
  }

  const archivoResuelto = await archivoBalanceDesdeFormulario(formData, loteIdSolicitud);
  if (!archivoResuelto.ok) return archivoResuelto;
  const archivo = archivoResuelto.archivo;

  try {
    const proveedorIA = await proveedorIABalanceSesion(formData.get("modeloIA"));
    const datosArchivo = await archivo.arrayBuffer();
    const ingesta = await ingerir(datosArchivo, archivo.name);
    if (ingesta.modo !== "tabular") {
      return {
        ok: false,
        message:
          "La continuación sin IA solo aplica a archivos tabulares. Vuelve a leer el archivo.",
      };
    }

    const [ajustesCliente, usuario] = await Promise.all([
      ajustesCargaDeCliente(clienteId),
      getCurrentUser(),
    ]);
    const specBase = specDesdePerfil(aplanarSpec(parsed.data.spec));
    const spec = aplicarPreferenciasCarga(specBase, ajustesCliente);
    const params: ParamsExtraccion = {
      nit: null,
      periodoInicial: periodoDeclarado?.inicio ?? null,
      periodoFinal: periodoDeclarado?.fin ?? null,
      estandar: TIPO_BALANCE_CARGA,
    };
    const extr = transformarTabular(spec, ingesta.hojas, params);
    const nitDeterminista = detectarNit(ingesta.hojas);

    return await persistirLoteYSugerencia({
      extr,
      archivoNombre: archivo.name,
      archivoTamBytes: archivo.size,
      usuario: usuario
        ? { id: usuario.id, name: usuario.name, role: usuario.role }
        : null,
      origenExtraccion: "ia",
      spec,
      ingesta,
      nitDeterminista,
      clienteDetectadoId: clienteId,
      ajustesCliente,
      proveedorIA,
      loteIdSolicitud,
      loteIdAnterior: null,
      periodoDeclarado,
    });
  } catch (e) {
    return {
      ok: false,
      message: mensajeErrorIA("continuarBalanceTransitorioConSpec", e),
      errorProveedorIA: false,
    };
  }
}

type ParamsLoteSugerencia = {
  loteIdSolicitud: string;
  loteIdAnterior: string | null;
  extr: ResultadoTransform;
  archivoNombre: string;
  archivoTamBytes: number;
  usuario: { id: number; name: string; role: string } | null;
  origenExtraccion: OrigenExtraccion;
  spec: MappingSpec | null;
  ingesta: Ingesta | null;
  nitDeterminista: string | null;
  clienteDetectadoId: number | null;
  ajustesCliente: AjustesCarga | null;
  proveedorIA: ProveedorIABalance;
  /** Período declarado en el asistente; null solo al reemplazar un borrador (lo hereda). */
  periodoDeclarado: PeriodoDeclarado | null;
};

type LoteAnteriorAutorizado = {
  clienteId: number | null;
  cargadoPorId: number | null;
  nitDetectado: string | null;
  partesArchivo: Prisma.JsonValue | null;
  periodoInicial: Date | null;
  periodoFinal: Date | null;
};

const MENSAJE_REPROCESO_CON_PARTES =
  "Este borrador está formado por varios archivos: no se puede reprocesar solo uno. Descártalo y vuelve a cargar el balance con todas sus partes.";

/**
 * Autoriza el borrador que se reemplazará antes de cualquier escritura. La
 * transacción vuelve a comprobar estos datos para cerrar la ventana TOCTOU.
 */
async function autorizarLoteAnterior(
  loteIdAnterior: string | null,
): Promise<LoteAnteriorAutorizado | null> {
  if (!loteIdAnterior) return null;
  const [anterior, contexto] = await Promise.all([
    prisma.balanceImportacionLote.findUnique({
      where: { loteId: loteIdAnterior },
      select: { clienteId: true, cargadoPorId: true, nitDetectado: true, partesArchivo: true, periodoInicial: true, periodoFinal: true },
    }),
    contextoAccesoBorradorActual(),
  ]);
  if (!anterior) return null;
  if (!puedeVerBorrador(anterior, contexto)) {
    throw new Error("No tienes permiso para reemplazar ese borrador.");
  }
  return anterior;
}

/**
 * Filas de una LECTURA listas para el staging: reclasificaciones deterministas,
 * correcciones memorizadas del cliente y detalle paralelo por tercero. La comparten
 * la creación del borrador y la incorporación de una parte adicional, para que cada
 * archivo del mismo balance pase exactamente por el mismo pipeline.
 * MUTA `extr.filasCrudas` y `extr.importReady`.
 */
async function prepararFilasLectura(
  extr: ResultadoTransform,
  clienteId: number,
  ajustesCliente: AjustesCarga | null,
) {
  // Pie/total sin código («Total general», «Totales», marca del ERP) mal marcado
  // como movimiento → «total»: si no, se cuelga de la última agrupadora inflando su
  // Δ y se cuenta al cargar. MUTA `filasCrudas` (staging las guarda ya como total).
  reclasificarNoImputables(extr.filasCrudas);
  // Export TOTALMENTE JERÁRQUICO (opción del cliente `imputarSoloHojas`): imputar SOLO
  // las hojas — los subtotales (subcuenta + auxiliares listados como filas) se marcan
  // agrupadora para no contar doble. ANTES de reclasificarHuerfanas (para que el árbol
  // anide el detalle por orden) y de calcBorrador (para que el snapshot del encabezado
  // no cuente doble). `importReady` se sincroniza quitando los códigos promovidos.
  const correccionesGuardadas = await prisma.correccionCargaBalance.findMany({
    where: { clienteId },
  });
  if (ajustesCliente?.imputarSoloHojas) {
    const promovidas = reclasificarSoloHojas(extr.filasCrudas);
    if (promovidas.length > 0) {
      const codigosProm = new Set(promovidas.map((f) => f.codigo));
      extr.importReady = extr.importReady.filter((c) => !codigosProm.has(c.code));
    }
  }
  // Agrupadoras HUÉRFANAS (sin hijos, con saldo) → movimiento: hojas imputables
  // que el ERP exportó sin desglose. MUTA `filasCrudas` (staging las guarda ya
  // como movimiento) y las suma al detalle para que el snapshot del encabezado
  // (chip Cuadrado/Descuadrado) refleje lo mismo que verá la vista del borrador.
  const huerfanas = reclasificarHuerfanas(extr.filasCrudas);
  for (const f of huerfanas) {
    extr.importReady.push({ code: f.codigo, name: f.nombre, prevBalance: f.saldoInicial, balance: f.saldoFinal, debitos: f.debitos, creditos: f.creditos });
  }
  const correcciones: CorreccionCuenta[] = correccionesGuardadas.map((correccion) => ({
    cuenta: correccion.cuenta,
    nombre: correccion.nombre,
    tipoFilaForzado:
      correccion.tipoFilaForzado === "agrupadora" ||
      correccion.tipoFilaForzado === "movimiento"
        ? correccion.tipoFilaForzado
        : null,
    desacoplada: correccion.desacoplada,
    omitida: correccion.omitida,
    padreCodigo: correccion.padreCodigo,
  }));
  const preparacionCorrecciones = prepararFilasConCorreccionesGuardadas(
    extr.filasCrudas,
    correcciones,
  );
  const filasPersistencia = preparacionCorrecciones.filas;
  const filasBorrador = filasPersistencia.map(filaPersistenciaABorrador);
  // Staging PARALELO del detalle por tercero: el spec manda (columna Tercero
  // mapeada/negrita); sin él se derivan los formatos con la fila NIT embebida.
  // Un informe normal produce [] y no inserta nada.
  const stagingTercero = derivarStagingTercero(filasBorrador, extr.filasTercero ?? []);
  const importReadyBorrador = cuentasDesdeFilasStaging(filasBorrador);
  return { preparacionCorrecciones, filasPersistencia, filasBorrador, stagingTercero, importReadyBorrador };
}

/**
 * Cola COMPARTIDA del paso 1 (lectura, continuación transitoria y reproceso):
 * valida el borrador, persiste el staging crudo + el encabezado de lote (con la
 * huella del layout, el origen de la extracción y el spec usado), garantiza el
 * perfil cuando ya hay cliente y arma la sugerencia compacta para la interfaz.
 */
async function persistirLoteYSugerencia(p: ParamsLoteSugerencia): Promise<LeerBalanceState> {
  const { extr } = p;
  if (p.loteIdAnterior === p.loteIdSolicitud) {
    return { ok: false, message: "La nueva lectura debe usar un identificador distinto al borrador que reemplaza." };
  }
  // FAIL-CLOSED: sin cliente no se persiste NADA. Un borrador huérfano no puede
  // crear el perfil de carga del layout ni re-aplicar correcciones memorizadas,
  // así que se corta antes de escribir staging/lote.
  if (p.clienteDetectadoId == null) {
    return { ok: false, message: "No se puede crear el borrador sin cliente: selecciona la empresa (NIT) y vuelve a leer el archivo." };
  }
  if (extr.importReady.length === 0) return estadoSinCuentas(extr, p.spec);
  const loteAnteriorAutorizado = await autorizarLoteAnterior(p.loteIdAnterior);
  // Reprocesar reemplaza el borrador por UNA lectura: con varias partes se perderían
  // las demás. Se exige volver a cargar el balance completo.
  if (loteAnteriorAutorizado && leerPartesArchivo(loteAnteriorAutorizado.partesArchivo).length > 1) {
    return { ok: false, message: MENSAJE_REPROCESO_CON_PARTES };
  }
  if (
    loteAnteriorAutorizado?.clienteId != null
    && loteAnteriorAutorizado.clienteId !== p.clienteDetectadoId
    && loteAnteriorAutorizado.nitDetectado != null
  ) {
    return {
      ok: false,
      message: "El cliente reconocido o seleccionado no corresponde al borrador que se va a reprocesar.",
    };
  }
  // NINGÚN borrador nace sin período: manda el declarado en el asistente; una
  // relectura que no lo trae conserva el del borrador que reemplaza.
  const periodoLote: PeriodoDeclarado | null =
    p.periodoDeclarado
    ?? (loteAnteriorAutorizado?.periodoInicial && loteAnteriorAutorizado.periodoFinal
      ? {
          inicio: fechaCalendarioISO(loteAnteriorAutorizado.periodoInicial),
          fin: fechaCalendarioISO(loteAnteriorAutorizado.periodoFinal),
        }
      : null);
  if (!periodoLote) return { ok: false, message: MENSAJE_PERIODO_OBLIGATORIO };

  // HUELLA DIAGNÓSTICA inicial (MEDICIÓN, no afecta la lectura). Se calcula sobre un
  // CLON de las filas crudas ANTES de las reclasificaciones de abajo, para que las
  // pasadas cuenten frescas. `construirVistaBorrador` MUTA su entrada → se clona.
  const diagInicial = construirVistaBorrador(extr.filasCrudas.map((f) => ({ ...f }))).diagnostico;

  // Validación contable del BORRADOR: totales A/P/Patrimonio CALCULADOS del
  // detalle (calcularBalance no necesita el plan estándar para las sumas: son por
  // clase) contra los que TRAE el archivo (filas clase 1/2/3), + la ecuación
  // A = P + Patrimonio + Resultado. Todo con margen ±$1000.
  const {
    preparacionCorrecciones,
    filasPersistencia,
    filasBorrador,
    stagingTercero,
    importReadyBorrador,
  } = await prepararFilasLectura(extr, p.clienteDetectadoId, p.ajustesCliente);
  if (importReadyBorrador.length === 0) {
    return {
      ok: false,
      message:
        "Las reglas guardadas del cliente excluyen todas las cuentas del archivo. Revisa sus correcciones antes de volver a leerlo.",
      excepciones: extr.excepciones,
    };
  }
  const calcBorrador = calcularBalance(importReadyBorrador, []);
  // Snapshot FINAL para la lista: reproduce el mismo pipeline que verá el detalle,
  // ya con las preferencias y reclasificaciones aplicadas al staging definitivo.
  const diagFinal = construirVistaBorrador(
    filasBorrador.map((fila) => ({ ...fila })),
    // Respeta el `tipoFilaForzado` que llega de las correcciones memorizadas del
    // cliente — igual que la vista de detalle y el resumen del lote.
    { preservarAgrupadorasForzadas: true },
  ).diagnostico;
  // Resumen del veredicto «Cuadrado / Descuadrado» de la lista (revisión 0: el lote
  // nace aquí y todavía no tiene reubicaciones aprobadas).
  const resumenCuadre = resumenCuadreDeFilas(filasBorrador, new Set(), 0);
  // Total del archivo por clase = SUMA de todas las filas totalizadoras de esa
  // clase (código "1"/"2"/"3"). En balances MULTI-SUCURSAL el ERP repite el total
  // de ACTIVO/PASIVO/PATRIMONIO por sucursal; sumarlas da el consolidado, que es
  // lo que el detalle (agregado por código entre sucursales) debe reflejar.
  const totalFilaArchivo = (clase: string) => {
    const filas = filasPersistencia.filter(
      (fila) => fila.codigo === clase && fila.omitida !== true,
    );
    return filas.length > 0 ? filas.reduce((s, f) => s + f.saldoFinal, 0) : null;
  };
  const validacion = construirValidacionContable(calcBorrador, {
    activo: totalFilaArchivo("1"),
    pasivo: totalFilaArchivo("2"),
    patrimonio: totalFilaArchivo("3"),
  });

  // NIT final: el detectado DETERMINISTA manda (fuente FUENTE); si no, el de la
  // extracción (IA/plantilla).
  const nitFinal: Origen = p.nitDeterminista ? { valor: p.nitDeterminista, fuente: "FUENTE" } : extr.cabecera.nit;

  // Huella + encabezados de la fila de encabezado REAL del spec usado (más precisa
  // que las candidatas del lookup: aquí ya se conoce la fila exacta).
  const specUsado = p.spec;
  let huellaFinal: string | null = null;
  let encabezados: string[] = [];
  if (specUsado && p.ingesta?.modo === "tabular") {
    const hojaSpec = p.ingesta.hojas.find((h) => h.nombre === specUsado.hoja) ?? p.ingesta.hojas[0];
    const filaEnc = hojaSpec?.filas[specUsado.filaEncabezado - 1];
    if (hojaSpec && filaEnc) {
      huellaFinal = calcularHuella(hojaSpec.nombre, filaEnc);
      encabezados = filaEnc.map((c) => (c == null ? "" : String(c)));
    }
  }
  const specCarga: SpecCarga | null = specUsado ? specCargaDesdePerfil(aplanarSpec(specUsado)) : null;

  // PERFIL OBLIGATORIO: todo lote que ya tenga cliente crea primero su perfil
  // base de preferencias. Si además es tabular, guarda automáticamente el mapa
  // estructural de este layout. Un fallo aquí bloquea el borrador: no se permite
  // continuar con una carga asociada pero sin memoria del cliente.
  if (p.clienteDetectadoId != null) {
    await asegurarPerfilBaseCliente(p.clienteDetectadoId, p.usuario?.name ?? null);
    if (huellaFinal && specCarga) {
      const perfilGuardado = await upsertPerfilCarga({
        clientId: p.clienteDetectadoId,
        huella: huellaFinal,
        specJson: specCarga,
        origenExtraccion: p.origenExtraccion,
        archivoNombre: p.archivoNombre,
      });
      if (!perfilGuardado) {
        throw new Error("No se pudo crear el perfil estructural del cliente para este archivo.");
      }
    }
  }

  // PASO 1 — BORRADOR persistente. El UUID viene del navegador y se conserva en
  // los reintentos: es la clave idempotente de toda la lectura.
  const loteId = p.loteIdSolicitud;
  const persistencia = await prisma.$transaction(async (tx) => {
    await tomarCandadoTransaccion(tx, `balance-lectura:${loteId}`);
    await tomarCandadoTransaccion(tx, `balance-borrador:${loteId}`);
    if (p.loteIdAnterior) {
      // Serializa todos los reprocesos del mismo borrador, aunque cada intento
      // tenga un UUID nuevo distinto.
      await tomarCandadoTransaccion(tx, `balance-reemplazo:${p.loteIdAnterior}`);
      await tomarCandadoTransaccion(tx, `balance-borrador:${p.loteIdAnterior}`);
    }

    // Una respuesta pudo perderse después del commit. En ese caso se reutiliza
    // el borrador completo y jamás se insertan otra vez sus filas.
    const [balanceExistente, loteExistente] = await Promise.all([
      tx.balancePruebaEncabezado.findUnique({
        where: { loteId },
        select: { id: true, clienteId: true },
      }),
      tx.balanceImportacionLote.findUnique({
        where: { loteId },
        select: { clienteId: true },
      }),
    ]);
    if (balanceExistente) {
      if (balanceExistente.clienteId !== p.clienteDetectadoId) {
        throw new Error("El identificador de esta lectura ya pertenece a otro cliente.");
      }
      return { estado: "promovido" as const, balanceId: balanceExistente.id };
    }
    if (loteExistente) {
      if (loteExistente.clienteId !== p.clienteDetectadoId) {
        throw new Error("El identificador de esta lectura ya pertenece a otro cliente.");
      }
      const filasExistentes = await tx.balanceImportacionStaging.count({
        where: { loteId, clienteId: p.clienteDetectadoId },
      });
      if (filasExistentes === 0) {
        throw new Error("El borrador existente no tiene filas y no puede recuperarse.");
      }
      return { estado: "existente" as const };
    }

    if (p.loteIdAnterior) {
      const anterior = await tx.balanceImportacionLote.findUnique({
        where: { loteId: p.loteIdAnterior },
        select: { clienteId: true, cargadoPorId: true, nitDetectado: true, partesArchivo: true },
      });
      if (!anterior) {
        throw new Error("El borrador que se iba a reemplazar ya no está disponible. Actualiza la página antes de reprocesar.");
      }
      if (
        !loteAnteriorAutorizado ||
        anterior.clienteId !== loteAnteriorAutorizado.clienteId ||
        anterior.cargadoPorId !== loteAnteriorAutorizado.cargadoPorId ||
        anterior.nitDetectado !== loteAnteriorAutorizado.nitDetectado
      ) {
        throw new Error("El borrador que se iba a reemplazar cambió durante el reproceso.");
      }
      if (leerPartesArchivo(anterior.partesArchivo).length > 1) {
        throw new Error(MENSAJE_REPROCESO_CON_PARTES);
      }
    }

    // Encabezado y TODAS las filas se confirman en un único commit. Si el proceso
    // se corta entre lotes, PostgreSQL revierte la transacción completa y el UUID
    // estable permite reintentar sin dejar staging huérfano.
    for (let i = 0; i < filasPersistencia.length; i += LOTE_STAGING) {
      await tx.balanceImportacionStaging.createMany({
        data: filasPersistencia.slice(i, i + LOTE_STAGING).map((f) => ({
          loteId, clienteId: p.clienteDetectadoId, hoja: f.hoja, filaNum: f.filaNum, codigoCrudo: f.codigoCrudo,
          codigo: f.codigo, nombre: f.nombre, nivel: f.nivel, tipoFila: f.tipoFila,
          tipoFilaForzado: f.tipoFilaForzado,
          desacoplada: f.desacoplada,
          omitida: f.omitida,
          padreManual: f.padreManual,
          saldoInicial: f.saldoInicial, debitos: f.debitos, creditos: f.creditos, saldoFinal: f.saldoFinal,
        })),
      });
    }
    for (let i = 0; i < stagingTercero.length; i += LOTE_STAGING) {
      await tx.balanceImportacionStagingTercero.createMany({
        data: stagingTercero.slice(i, i + LOTE_STAGING).map((t) => ({
          loteId, filaNum: t.filaNum, codigo: t.codigo, codigoCrudo: t.codigoCrudo,
          nombreCuenta: t.nombreCuenta, nitTercero: t.nitTercero, nombreTercero: t.nombreTercero,
          identidadTercero: t.identidadTercero,
          saldoInicial: t.saldoInicial, debitos: t.debitos, creditos: t.creditos, saldoFinal: t.saldoFinal,
        })),
      });
    }
    await tx.balanceImportacionLote.create({
      data: {
        loteId, clienteId: p.clienteDetectadoId,
        archivoNombre: p.archivoNombre, archivoTam: tamArchivo(p.archivoTamBytes),
        nitDetectado: nitFinal.valor,
        periodoInicial: fechaCalendarioPrisma(periodoLote.inicio),
        periodoFinal: fechaCalendarioPrisma(periodoLote.fin),
        estandar: extr.cabecera.estandar, convencionCredito: extr.resumen.convencionCredito,
        cuentasMovimiento: diagFinal.movimientos, filasLeidas: diagFinal.filas, filasExcluidas: extr.resumen.filasExcluidas,
        partidaDobleDiff: diagFinal.partidaDobleDiff, ecuacionDiff: diagFinal.ecuacionDiff,
        cuadrado: diagFinal.cuadrado,
        resumenCuadre,
        correccionesAplicadas: preparacionCorrecciones.cantidad,
        revisionContenido: 0,
        cargadoPor: p.usuario?.name ?? null, cargadoPorId: p.usuario?.id ?? null,
        huella: huellaFinal, origenExtraccion: p.origenExtraccion,
        ...(specCarga ? { specJson: specCarga } : {}),
      },
    });
    if (preparacionCorrecciones.cuentasAplicadas.length > 0) {
      await tx.correccionCargaBalance.updateMany({
        where: {
          clienteId: p.clienteDetectadoId!,
          cuenta: { in: preparacionCorrecciones.cuentasAplicadas },
        },
        data: {
          vecesAplicada: { increment: 1 },
          ultimoUsoEn: new Date(),
        },
      });
    }

    if (p.loteIdAnterior) {
      // La creación del nuevo borrador y el consumo del anterior son una única
      // transición: cualquier fallo en esta purga revierte también encabezado y
      // todos los bloques de staging recién insertados.
      await tx.balanceImportacionStaging.deleteMany({
        where: { loteId: p.loteIdAnterior },
      });
      await tx.balanceImportacionStagingTercero.deleteMany({
        where: { loteId: p.loteIdAnterior },
      });
      const loteEliminado = await tx.balanceImportacionLote.deleteMany({
        where: { loteId: p.loteIdAnterior },
      });
      if (loteEliminado.count !== 1) {
        throw new Error("No se pudo reemplazar el borrador anterior de forma completa.");
      }
      await tx.balanceLecturaDiagnostico.updateMany({
        where: { loteId: p.loteIdAnterior },
        data: { resultado: "reemplazado" },
      });
    }
    return { estado: "creado" as const };
  }, {
    maxWait: 5_000,
    timeout: TIMEOUT_TRANSACCION_BORRADOR_MS,
  });

  if (persistencia.estado === "promovido") {
    return {
      ok: false,
      message: `Esta lectura ya fue promovida al balance ${persistencia.balanceId}.`,
    };
  }

  invalidarStagingBorrador(loteId);
  if (persistencia.estado === "creado" && p.loteIdAnterior) {
    invalidarStagingBorrador(p.loteIdAnterior);
  }
  if (persistencia.estado === "creado") {
    // Registra la huella diagnóstica del cargue (best-effort; sobrevive a la purga del
    // lote al confirmar/descartar porque vive en su propia tabla).
    await registrarDiagnosticoInicial({
      loteId, clienteId: p.clienteDetectadoId, archivoNombre: p.archivoNombre,
      modo: extr.modo ?? null,
      formato: (p.archivoNombre.split(".").pop() ?? "").toLowerCase() || null,
      confianza: extr.confianza ?? null,
      diag: diagInicial,
    });
    // Para el reporte para gerencia (metodología 7), cada borrador cargado es una
    // operación; volver a leer el MISMO borrador para corregir la lectura no es un
    // borrador nuevo: se anota aparte y cuenta como cualquier corrección del día.
    const autor = await getCurrentUser();
    await logAudit({
      user: autor?.name ?? "Sistema",
      action: p.loteIdAnterior ? "RELEYÓ BORRADOR de balance" : "CREÓ BORRADOR de balance",
      entity: loteId,
      detail: `${p.archivoNombre} · ${extr.importReady.length} cuentas${p.loteIdAnterior ? ` · reemplaza la lectura del borrador ${p.loteIdAnterior}` : ""}`,
      clientId: p.clienteDetectadoId,
    });
  }

  const payload: PayloadCargaBalance = {
    v: 2,
    loteId,
    archivoNombre: p.archivoNombre,
    archivoTam: tamArchivo(p.archivoTamBytes),
    nitDetectado: nitFinal.valor,
    nitFuente: nitFinal.fuente,
    periodoInicial: periodoLote.inicio,
    periodoFinal: periodoLote.fin,
    estandar: extr.cabecera.estandar,
    convencionCredito: extr.resumen.convencionCredito,
    filasLeidas: diagFinal.filas,
    filasExcluidas: extr.resumen.filasExcluidas,
    filasDescuadre: extr.resumen.filasDescuadre,
    cuentasMovimiento: diagFinal.movimientos,
    cuentasAgrupadoras: diagFinal.agrupadoras,
    cuentas: importReadyBorrador.length,
    cuadreArchivo: extr.cuadre.detectado ? { totalDebitos: extr.cuadre.totalDebitos, totalCreditos: extr.cuadre.totalCreditos } : null,
    origenExtraccion: p.origenExtraccion,
    proveedorIA: p.proveedorIA,
    huella: huellaFinal,
  };

  return {
    ok: true,
    excepciones: extr.excepciones,
    sugerencia: {
      persistida: true,
      payload,
      render: {
        cuadre: extr.cuadre,
        validacion,
        importReady: importReadyBorrador.slice(0, MAX_CUENTAS_REVISION_MODAL),
        totalCuentas: importReadyBorrador.length,
        spec: specCarga,
        encabezados,
        hojas: p.ingesta?.modo === "tabular" ? p.ingesta.hojas.map((h) => h.nombre) : [],
        clienteDetectadoId: p.clienteDetectadoId,
        proveedorIA: p.origenExtraccion === "ia" ? p.proveedorIA : null,
        porTercero: detectoDetallePorTercero(diagFinal.porTercero, extr.filasTercero?.length ?? 0),
        diagnosticoTerceros: extr.filasTercero && extr.filasTercero.length > 0
          ? diagnosticarIdentidadTerceros(extr.filasTercero)
          : null,
        indicacionesTercero: p.ajustesCliente?.indicacionesIaTercero ?? null,
      },
    },
  };
}

/**
 * REPROCESO determinista con el spec AJUSTADO A MANO en el editor de estructura
 * (fase revisar del modal): recibe otra vez la copia local del archivo, aplica
 * `transformarTabular` con el spec editado — SIN llamadas a IA —
 * y reemplaza el lote de staging anterior. Devuelve una sugerencia nueva.
 */
export async function reprocesarBalanceConSpec(
  _prev: LeerBalanceState,
  formData: FormData,
): Promise<LeerBalanceState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  let specBruto: unknown;
  try {
    specBruto = JSON.parse(String(formData.get("spec") ?? ""));
  } catch {
    return { ok: false, message: "Los ajustes de estructura no son válidos. Vuelve a intentarlo." };
  }
  const parsed = SpecCargaBalanceSchema.safeParse(specBruto);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Los ajustes de estructura no son válidos." };
  }
  const loteIdAnterior = String(formData.get("loteIdAnterior") ?? "").trim();
  const clienteIdBruto = Number(formData.get("clienteId"));
  const clienteIdExplicito = Number.isInteger(clienteIdBruto) && clienteIdBruto > 0 ? clienteIdBruto : null;
  const loteIdSolicitud = loteIdSolicitudDesde(formData);
  if (!loteIdSolicitud) {
    return { ok: false, message: "La solicitud de reproceso no tiene un identificador válido. Vuelve a intentarlo." };
  }
  if (loteIdAnterior === loteIdSolicitud) {
    return { ok: false, message: "El reproceso debe usar un identificador distinto al borrador que reemplaza." };
  }
  const periodoLeido = periodoDeclaradoDesde(formData, loteIdAnterior !== "");
  if (!periodoLeido.ok) return { ok: false, message: periodoLeido.message };
  const periodoDeclarado = periodoLeido.periodo;

  // Recuperación rápida para el caso normal (el cliente viene explícito). Se
  // ejecuta fuera del try que traduce errores para no capturar `redirect()`.
  if (clienteIdExplicito != null) {
    let destinoExistente: DestinoLoteSolicitud | null;
    try {
      destinoExistente = await destinoLoteSolicitud(loteIdSolicitud);
    } catch (e) {
      return { ok: false, message: mensajeErrorBD("reprocesarBalanceConSpec", e) };
    }
    if (destinoExistente) {
      const scope = await authorizePermiso("balance:crear", {
        clientId: destinoExistente.clienteId,
      });
      if (!scope.ok) return { ok: false, message: scope.message };
      if (destinoExistente.clienteId !== clienteIdExplicito) {
        return { ok: false, message: "El identificador de este reproceso ya pertenece a otro cliente." };
      }
      redirect(
        destinoExistente.tipo === "balance"
          ? `/balance/${destinoExistente.id}?cargado=1`
          : `/balance/borradores/${destinoExistente.id}`,
      );
    }
  }

  const archivoResuelto = await archivoBalanceDesdeFormulario(formData, loteIdSolicitud);
  if (!archivoResuelto.ok) return archivoResuelto;
  const archivo = archivoResuelto.archivo;

  try {
    if (loteIdAnterior) {
      const [referenciaAnterior, contexto] = await Promise.all([
        prisma.balanceImportacionLote.findUnique({
          where: { loteId: loteIdAnterior },
          select: { clienteId: true, cargadoPorId: true, nitDetectado: true },
        }),
        contextoAccesoBorradorActual(),
      ]);
      if (!referenciaAnterior) {
        return { ok: false, message: "El borrador que se iba a reprocesar ya no existe." };
      }
      if (!puedeVerBorrador(referenciaAnterior, contexto)) {
        return { ok: false, message: "No tienes permiso para reprocesar ese borrador." };
      }
      if (
        referenciaAnterior.clienteId != null
        && clienteIdExplicito != null
        && referenciaAnterior.clienteId !== clienteIdExplicito
        && referenciaAnterior.nitDetectado != null
      ) {
        return { ok: false, message: "El cliente elegido no corresponde al borrador que se va a reprocesar." };
      }
    }
    const proveedorIA = await proveedorIABalanceSesion(formData.get("modeloIA"));
    const datosArchivo = await archivo.arrayBuffer();
    const ingesta = await ingerir(datosArchivo, archivo.name);
    if (ingesta.modo !== "tabular") {
      return { ok: false, message: "El editor de estructura solo aplica a archivos tabulares (Excel/CSV/TXT delimitado/JSON)." };
    }
    const params: ParamsExtraccion = { nit: null, periodoInicial: periodoDeclarado?.inicio ?? null, periodoFinal: periodoDeclarado?.fin ?? null, estandar: TIPO_BALANCE_CARGA };
    const nitDeterminista = detectarNit(ingesta.hojas);
    const loteAnterior = loteIdAnterior
      ? await prisma.balanceImportacionLote.findUnique({
          where: { loteId: loteIdAnterior },
          select: { clienteId: true },
        })
      : null;
    const candidatoCliente =
      clienteIdExplicito ??
      loteAnterior?.clienteId ??
      (await clientePorNit(nitDeterminista));
    const clienteDetectadoId = await clienteAutorizado(candidatoCliente);
    if (candidatoCliente != null && clienteDetectadoId == null) {
      return { ok: false, message: "No tienes alcance para cargar balances de ese cliente." };
    }
    // Mismo principio que en la lectura: el reproceso también crea un borrador,
    // así que no se permite sin cliente asociado.
    if (clienteDetectadoId == null) {
      return { ok: false, message: "Selecciona el cliente (NIT) antes de reprocesar: el borrador y su perfil de carga se crean a su nombre." };
    }
    const ajustesCliente = await ajustesCargaDeCliente(clienteDetectadoId);
    const spec = aplicarPreferenciasCarga(
      specDesdePerfil(aplanarSpec(parsed.data)),
      ajustesCliente,
    );
    const extr = transformarTabular(spec, ingesta.hojas, params);
    const usuario = await getCurrentUser();

    const res = await persistirLoteYSugerencia({
      extr,
      archivoNombre: archivo.name,
      archivoTamBytes: archivo.size,
      usuario: usuario ? { id: usuario.id, name: usuario.name, role: usuario.role } : null,
      origenExtraccion: "manual",
      spec,
      ingesta,
      nitDeterminista,
      clienteDetectadoId,
      ajustesCliente,
      proveedorIA,
      loteIdSolicitud,
      loteIdAnterior: loteIdAnterior || null,
      periodoDeclarado,
    });
    return res;
  } catch (e) {
    return { ok: false, message: mensajeErrorIA("reprocesarBalanceConSpec", e), errorProveedorIA: esErrorDisponibilidadIA(e) };
  }
}

/** Un balance del mismo corte comparado contra el borrador, antes de cargarlo. */
export type BalanceCorteBorradorVm = {
  id: number;
  version: string;
  nombre: string;
  estaCongelado: boolean;
  /** Es la vigente de la MISMA línea (período + apertura): la versión nueva la reemplaza. */
  mismaLinea: boolean;
  /** Ninguna cuenta difiere desde el umbral `corte_saldo_final` (las menores no impiden cerrar). */
  coincide: boolean;
  cuentasComparadas: number;
  /** Todas las cuentas con diferencia a centavos. */
  totalDiferencias: number;
  /** De ellas, las que no alcanzan el umbral. */
  menores: number;
  /** Saldo del archivo (A) contra el del balance cargado (B); a lo sumo 500. */
  diferencias: DiferenciaCorte[];
};

export type ComparacionBorradorCorte =
  | {
      ok: true;
      etiqueta: string;
      /** Umbral `corte_saldo_final` con que se juzgaron las diferencias. */
      tolerancia: number;
      balances: BalanceCorteBorradorVm[];
      /** Si la vigente de la misma línea está cerrada, la carga se rechaza: hay que abrirla primero. */
      bloqueo: { balanceId: number; mensaje: string } | null;
    }
  | { ok: false; message: string };

const TOPE_DIFERENCIAS_BORRADOR = 500;
const ComparacionBorradorSchema = z.object({
  loteId: z.string().trim().min(1),
  clienteId: z.coerce.number().int().positive(),
  periodoInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodoFin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  aperturaBalance: z.string().nullable(),
});

/**
 * COMPARACIÓN PREVIA del borrador con los balances del mismo corte (18/Oct/2026): saldo final
 * por cuenta del staging (con la homologación determinista que se usaría al cargar, sin IA)
 * contra cada balance vigente del cliente con la misma fecha fin. Solo informa —se puede cargar
 * igual y el balance queda inconsistente— salvo cuando la vigente de la misma línea está cerrada:
 * esa carga se rechaza y la pantalla lo anticipa. La comparación definitiva se calcula al cargar.
 */
export async function compararBorradorConCorte(input: {
  loteId: string; clienteId: number; periodoInicio: string; periodoFin: string; aperturaBalance: string | null;
}): Promise<ComparacionBorradorCorte> {
  // Solo lee: la usa quien carga y también el senior asignado que abre el borrador para revisarlo.
  const [carga, revisa] = await Promise.all([
    authorizePermiso("balance:crear"),
    authorizePermiso(PERMISO_REVISION_BALANCE),
  ]);
  if (!carga.ok && !revisa.ok) return { ok: false, message: carga.message };
  const permiso = carga.ok ? "balance:crear" : PERMISO_REVISION_BALANCE;
  const parsed = ComparacionBorradorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos para comparar el borrador." };
  const { loteId, clienteId, periodoInicio, periodoFin, aperturaBalance } = parsed.data;
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({ where: { loteId }, select: { clienteId: true, cargadoPorId: true } }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) return { ok: false, message: "El borrador ya no existe." };
    if (!puedeVerBorrador(lote, contexto)) return { ok: false, message: "No tienes permiso para revisar ese borrador." };
    if (lote.clienteId != null && lote.clienteId !== clienteId) return { ok: false, message: "El cliente elegido no corresponde al borrador." };
    const scope = await authorizePermiso(permiso, { clientId: clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };

    const cuentas = await cuentasDesdeStaging(loteId);
    if (cuentas.length === 0) return { ok: false, message: "El borrador no tiene cuentas para comparar." };
    const [cuentasEstandar, configRows, pendienteRows, umbrales] = await Promise.all([
      getCuentasEstandar(),
      prisma.clientAccount.findMany({
        where: { clienteId, cuenta6Russell: { not: null } },
        select: { id: true, code: true, cuenta6Russell: true, coincidencia: true, origenMapeo: true, actualizadoEn: true },
      }),
      prisma.clientAccount.findMany({ where: { clienteId, origenMapeo: ORIGEN_PENDIENTE }, select: { code: true } }),
      getUmbralesAlertas(),
    ]);
    const tolerancia = umbrales.corte_saldo_final;
    const calc = calcularBalance(cuentas, cuentasEstandar, undefined, undefined, construirConfigMapeoCliente(configRows), undefined, new Set(pendienteRows.map((r) => r.code)));
    const filasArchivo = aFilasDetalle(calc.breakdown).map((f) => ({ cuenta8: f.cuenta8, nombreCuenta: f.nombreCuenta, saldoFinal: f.saldoFinal }));

    const fechaFin = fechaCalendarioPrisma(periodoFin);
    const encabezados = await prisma.balancePruebaEncabezado.findMany({
      where: { clienteId, periodoFin: fechaFin },
      select: SELECT_ENCABEZADO_CORTE,
    });
    const nuevo = { clienteId, periodo: etiquetaPeriodo(periodoInicio, periodoFin), periodoFin: fechaFin, aperturaBalance: parsearApertura(aperturaBalance) };
    const lineas = lineasDelCorte(encabezados);
    const cerrada = vigenteCerradaDeLaLinea(encabezados, nuevo);
    // La vigente de la misma línea del cargue: la que la versión nueva va a reemplazar.
    const mismaLinea = lineasDelCorte([...encabezados, { ...nuevo, id: -1, creadoEn: new Date(8.64e15), estaCongelado: false, version: "" }])
      .find((l) => l.versiones.some((v) => v.id === -1))?.versiones.find((v) => v.id !== -1)?.id ?? null;
    const vigentes = lineas.map((l) => ({ vigente: l.vigente, apertura: l.apertura }));
    const saldos = await saldosFinalesDe(prisma, vigentes.map((v) => v.vigente.id));

    const balances: BalanceCorteBorradorVm[] = vigentes.map(({ vigente, apertura }) => {
      const r = compararSaldosFinales(filasArchivo, saldos.get(vigente.id) ?? []);
      const resumen = resumenDiferenciasCorte(r.diferencias, tolerancia);
      return {
        id: vigente.id,
        version: vigente.version,
        nombre: nombreLinea({ periodo: vigente.periodo, apertura }),
        estaCongelado: vigente.estaCongelado,
        mismaLinea: vigente.id === mismaLinea,
        coincide: !resumen.inconsistente,
        cuentasComparadas: r.cuentasComparadas,
        totalDiferencias: r.diferencias.length,
        menores: resumen.menores,
        diferencias: r.diferencias.slice(0, TOPE_DIFERENCIAS_BORRADOR),
      };
    });
    return {
      ok: true,
      etiqueta: etiquetaCorte(fechaFin),
      tolerancia,
      balances,
      bloqueo: cerrada ? { balanceId: cerrada.id, mensaje: motivoVersionSobreCerrada(cerrada) } : null,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("compararBorradorConCorte", e) };
  }
}

/**
 * AUDITORÍA RÁPIDA pre-carga (determinista, sin IA): dado el cliente elegido y las
 * cuentas leídas, evidencia (a) **posibles omisiones** —cuentas imputables del
 * ÚLTIMO balance del cliente que NO vienen en este archivo— y (b) cuentas que se
 * **cargarán sin mapeo** al estándar. No escribe nada ni bloquea; es para que la
 * persona revise antes de confirmar.
 */
export type AuditoriaCarga = {
  ok: boolean;
  message?: string;
  hayPrevio: boolean;
  omisiones: { code: string; name: string }[];
  sinMapeo: { code: string; name: string }[];
  // Preferencias de carga guardadas del cliente elegido (null si no tiene), para
  // avisar en el modal si difieren de lo aplicado en la lectura.
  ajustes?: AjustesCarga | null;
};

export async function auditarCargaBalance(clienteId: number, loteId: string): Promise<AuditoriaCarga> {
  const vacio: AuditoriaCarga = { ok: false, hayPrevio: false, omisiones: [], sinMapeo: [] };
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ...vacio, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ...vacio, message: "Borrador inválido. Vuelve a leer el archivo." };
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) {
      return { ...vacio, message: "El borrador ya no existe. Vuelve a leer el archivo." };
    }
    if (!puedeVerBorrador(lote, contexto)) {
      return { ...vacio, message: "No tienes permiso para revisar ese borrador." };
    }
    if (lote.clienteId != null && lote.clienteId !== clienteId) {
      return { ...vacio, message: "El cliente elegido no corresponde al borrador." };
    }
    const scope = await authorizePermiso("balance:crear", { clientId: clienteId });
    if (!scope.ok) return { ...vacio, message: scope.message };

    // Las cuentas salen del STAGING del lote (misma vista que se promoverá al
    // confirmar) — ya no viajan de ida y vuelta por el navegador.
    const cuentas = await cuentasDesdeStaging(id);
    if (cuentas.length === 0) return { ...vacio, message: "El borrador ya no existe. Vuelve a leer el archivo." };
    // Mismo criterio de normalización que la carga (quita sufijos INAC/A/AS), para
    // que la comparación sea consistente: `236550INAC` ≡ `236550`.
    const enArchivo = new Set(cuentas.map((c) => limpiarCodigo(c.code)));

    // (a) Omisiones: imputables del último balance del cliente ausentes en el archivo.
    const previo = await prisma.balancePruebaEncabezado.findFirst({
      where: { clienteId }, orderBy: { creadoEn: "desc" }, select: { id: true },
    });
    let omisiones: { code: string; name: string }[] = [];
    if (previo) {
      const det = await prisma.balancePruebaDetalle.findMany({ where: { encabezadoId: previo.id }, select: { cuenta8: true, nombreCuenta: true } });
      omisiones = det.filter((d) => !enArchivo.has(limpiarCodigo(d.cuenta8))).map((d) => ({ code: d.cuenta8, name: d.nombreCuenta }));
    }

    // (b) Sin mapeo: cascada determinista (config guardada + exacto + descripción), SIN IA.
    const cuentasEstandar = await getCuentasEstandar();
    const [configRows, pendienteRows] = await Promise.all([
      prisma.clientAccount.findMany({
        where: { clienteId, cuenta6Russell: { not: null } },
        select: { id: true, code: true, cuenta6Russell: true, coincidencia: true, origenMapeo: true, actualizadoEn: true },
      }),
      // Marcadas «Pendiente por Asignar» (std null a propósito): quedan fuera de
      // `configRows` porque no tienen estándar, pero igual deben forzar `std =
      // null` en la cascada de esta vista previa del borrador.
      prisma.clientAccount.findMany({
        where: { clienteId, origenMapeo: ORIGEN_PENDIENTE },
        select: { code: true },
      }),
    ]);
    const configCliente = construirConfigMapeoCliente(configRows);
    const codigosPendientes = new Set(pendienteRows.map((r) => r.code));
    const calc = calcularBalance(cuentas, cuentasEstandar, undefined, undefined, configCliente, undefined, codigosPendientes);
    const sinMapeo = calc.breakdown.flatMap((g) => g.items).filter((it) => !it.mapped).map((it) => ({ code: it.code, name: it.name }));

    const ajustes = await ajustesCargaDeCliente(clienteId);

    return { ok: true, hayPrevio: !!previo, omisiones, sinMapeo, ajustes };
  } catch (e) {
    return { ...vacio, message: mensajeErrorBD("auditarCargaBalance", e) };
  }
}

/** Datos necesarios para crear o registrar el uso de un perfil estructural. */
type ParamsPerfilCarga = {
  clientId: number;
  huella: string | null;
  specJson: unknown;
  origenExtraccion: PayloadCargaBalance["origenExtraccion"];
  archivoNombre: string;
};

/**
 * Núcleo del upsert del PERFIL de carga (clave clienteId+huella). LANZA si la BD falla
 * (para que el llamador reporte); devuelve false si faltan datos (sin huella o spec
 * inválido). Lo usan el guardado automático de cada lectura y el botón «Guardar»
 * del editor.
 */
async function upsertPerfilCarga(p: ParamsPerfilCarga): Promise<boolean> {
  if (!p.huella) return false;
  const parsed = SpecCargaBalanceSchema.safeParse(p.specJson);
  if (!parsed.success) return false;
  const plano = aplanarSpec(parsed.data);
  // Un spec ajustado a mano queda (y se mantiene) como `manual`; el resto es
  // `ia` (automático). `manual` NUNCA se degrada por una carga automática.
  const esManual = p.origenExtraccion === "manual";
  const ahora = new Date();
  const existente = await prisma.perfilCargaBalance.findUnique({
    where: { clienteId_huella: { clienteId: p.clientId, huella: p.huella } },
    select: { id: true, origen: true },
  });
  const usuario = await getCurrentUser();
  if (!existente) {
    await prisma.perfilCargaBalance.upsert({
      where: { clienteId_huella: { clienteId: p.clientId, huella: p.huella } },
      create: {
        clienteId: p.clientId,
        huella: p.huella,
        ...plano,
        origen: esManual ? "manual" : "ia",
        vecesUsado: 1,
        ultimoUsoEn: ahora,
        archivoEjemplo: p.archivoNombre,
        creadoPor: usuario?.name ?? null,
        creadoPorId: usuario?.id ?? null,
      },
      // Carrera de dos primeras lecturas: la segunda solo registra el uso. Si
      // fue un guardado manual sí fija su mapa; una lectura automática jamás
      // pisa un manual que haya ganado la carrera.
      update: {
        ...(esManual ? { ...plano, origen: "manual" } : {}),
        vecesUsado: { increment: 1 },
        ultimoUsoEn: ahora,
        archivoEjemplo: p.archivoNombre,
      },
    });
  } else {
    // Una lectura automática solo registra el uso de un perfil manual; nunca
    // vuelve a escribir su mapa de columnas. Un guardado manual sí reemplaza el
    // mapa completo y blinda el origen.
    const conservarMapaManual = existente.origen === "manual" && !esManual;
    await prisma.perfilCargaBalance.update({
      where: { id: existente.id },
      data: {
        ...(!conservarMapaManual ? plano : {}),
        vecesUsado: { increment: 1 },
        ultimoUsoEn: ahora,
        archivoEjemplo: p.archivoNombre,
        ...(esManual ? { origen: "manual" } : {}),
      },
    });
  }
  // La primera hoja efectiva del cliente se convierte en su preferida. Una
  // preferencia ya definida en Configuración nunca se sobreescribe por detección
  // automática; un ajuste manual del editor sí expresa una nueva elección.
  await prisma.ajustesCargaBalance.updateMany({
    where: esManual
      ? { clienteId: p.clientId }
      : { clienteId: p.clientId, hojaPreferida: null },
    data: { hojaPreferida: parsed.data.hoja },
  });
  if (!existente) {
    await logAudit({
      user: usuario?.name ?? "Sistema",
      action: "GUARDÓ PERFIL de carga de balance",
      entity: `cliente ${p.clientId}`,
      detail: `huella ${p.huella} · ${esManual ? "ajustado a mano" : "detectado"} · ${p.archivoNombre}`,
      clientId: p.clientId,
    });
  }
  return true;
}

/**
 * GUARDA el spec ajustado en el editor de estructura como PERFIL del cliente, SIN
 * reprocesar el archivo. Usa la huella y el cliente (por NIT) del lote actual — para
 * dejar el ajuste memorizado para futuras cargas cuando reprocesar no hace falta.
 */
export async function guardarPerfilDesdeEditor(loteId: string, specJson: unknown, clientIdExplicito?: number): Promise<ActionState & { needsClient?: boolean }> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  const parsed = SpecCargaBalanceSchema.safeParse(specJson);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Los ajustes de estructura no son válidos." };
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: {
          huella: true,
          clienteId: true,
          cargadoPorId: true,
          nitDetectado: true,
          archivoNombre: true,
        },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) return { ok: false, message: "El borrador ya no existe." };
    if (!puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para modificar ese borrador." };
    }
    if (!lote.huella) return { ok: false, message: "No hay huella del layout para guardar el perfil. Reprocesa una vez (sin IA) para generarla y vuelve a guardar." };
    // Cliente EXPLÍCITO (elegido en el prompt) manda; si no, el del lote o el detectado por NIT.
    const cidExpl = typeof clientIdExplicito === "number" && Number.isInteger(clientIdExplicito) && clientIdExplicito > 0 ? clientIdExplicito : null;
    if (lote.clienteId != null && cidExpl != null && cidExpl !== lote.clienteId) {
      return { ok: false, message: "El cliente elegido no corresponde al borrador." };
    }
    const clientId = cidExpl ?? lote.clienteId ?? (await clientePorNit(lote.nitDetectado));
    // Sin cliente → se pide al usuario que lo elija para concluir el guardado (needsClient).
    if (clientId == null) return { ok: false, needsClient: true, message: "Elige el cliente para guardar el perfil del formato." };
    const scope = await authorizePermiso("balance:crear", { clientId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const usuario = await getCurrentUser();
    await asegurarPerfilBaseCliente(clientId, usuario?.name ?? null);
    const ok = await upsertPerfilCarga({ clientId, huella: lote.huella, specJson: parsed.data, origenExtraccion: "manual", archivoNombre: lote.archivoNombre });
    if (!ok) return { ok: false, message: "No se pudo guardar el perfil (faltan datos del layout)." };
    revalidatePath("/config/perfiles-carga");
    return { ok: true, message: "Perfil de formato guardado para este cliente. Las próximas cargas del mismo layout lo aplicarán solas, sin IA." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarPerfilDesdeEditor", e) };
  }
}

/**
 * Guarda las NOTAS / observaciones de carga del cliente desde el editor de
 * estructura (per-cliente, texto libre). Resuelve el cliente igual que el perfil:
 * explícito → del lote → por NIT; si no hay, pide elegirlo (needsClient).
 */
export async function guardarNotasDesdeEditor(loteId: string, observaciones: string, clientIdExplicito?: number): Promise<ActionState & { needsClient?: boolean }> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  const texto = String(observaciones ?? "").trim();
  if (texto.length > 2000) return { ok: false, message: "Las notas son demasiado largas (máx. 2000 caracteres)." };
  const notas = texto || null;
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true, nitDetectado: true },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) return { ok: false, message: "El borrador ya no existe." };
    if (!puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para modificar ese borrador." };
    }
    const cidExpl = typeof clientIdExplicito === "number" && Number.isInteger(clientIdExplicito) && clientIdExplicito > 0 ? clientIdExplicito : null;
    if (lote.clienteId != null && cidExpl != null && cidExpl !== lote.clienteId) {
      return { ok: false, message: "El cliente elegido no corresponde al borrador." };
    }
    const clientId = cidExpl ?? lote.clienteId ?? (await clientePorNit(lote.nitDetectado));
    if (clientId == null) return { ok: false, needsClient: true, message: "Elige el cliente para guardar las notas." };
    const scope = await authorizePermiso("balance:crear", { clientId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const cliente = await prisma.client.findUnique({ where: { id: clientId }, select: { name: true } });
    if (!cliente) return { ok: false, message: "El cliente seleccionado ya no existe." };
    const user = await getCurrentUser();
    await prisma.ajustesCargaBalance.upsert({
      where: { clienteId: clientId },
      create: { clienteId: clientId, estandar: TIPO_BALANCE_CARGA, observaciones: notas, actualizadoPor: user?.name ?? null },
      update: { observaciones: notas, actualizadoPor: user?.name ?? null },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "GUARDÓ NOTAS de carga de balance",
      entity: cliente.name,
      detail: notas ? `${notas.length} caracteres` : "notas vacías",
      clientId,
    });
    revalidatePath("/config/perfiles-carga");
    return { ok: true, message: notas ? "Notas de carga guardadas." : "Notas de carga borradas." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarNotasDesdeEditor", e) };
  }
}

/**
 * Carga (promueve a oficial) un BORRADOR persistido desde su página, eligiendo
 * cliente y período. Relee el staging del lote por `loteId` (fuente de verdad) y
 * utiliza el único núcleo de promoción. El `loteId` viene del encabezado
 * persistido y la autorización protege la escritura.
 */
export async function cargarBorrador(_prev: ImportBalanceState, formData: FormData): Promise<ImportBalanceState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  const parsed = ConfirmarBalanceSchema.safeParse({
    clientId: formData.get("clientId"),
    periodoInicio: formData.get("periodoInicio"),
    periodoFin: formData.get("periodoFin"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { clientId, periodoInicio, periodoFin } = parsed.data;
  const loteId = String(formData.get("loteId") ?? "").trim();
  if (!loteId) return { ok: false, message: "Borrador inválido. Vuelve a la lista de borradores." };
  const comentarioValidado = validarComentarioPromocion(
    formData.get("comentarioPromocion"),
    // Aquí solo normaliza y limita longitud. La obligatoriedad se decide más
    // adelante al reconstruir el staging, nunca con una bandera del navegador.
    false,
  );
  if (!comentarioValidado.ok) {
    return { ok: false, message: comentarioValidado.message };
  }
  // Un comentario por condición que falla: solo los cuatro campos conocidos. Cuáles hacen falta lo
  // decide la promoción con el veredicto que recalcula.
  const comentariosDescuadre = leerComentariosDescuadre((campo) => formData.get(campo));

  // Reintento posterior a una respuesta perdida: el borrador ya fue consumido,
  // pero `lote_id` permite resolver inequívocamente el balance que se alcanzó a
  // confirmar. Reautoriza por el cliente REAL antes de redirigir.
  const promovido = await prisma.balancePruebaEncabezado.findUnique({
    where: { loteId },
    select: { id: true, clienteId: true, periodoFin: true },
  });
  if (promovido) {
    const scopePromovido = await authorizePermiso("balance:crear", {
      clientId: promovido.clienteId,
    });
    if (!scopePromovido.ok) return { ok: false, message: scopePromovido.message };
    if (promovido.clienteId !== clientId) {
      return { ok: false, message: "El borrador ya fue cargado para otro cliente." };
    }
    await recalcularComparacionesDelCorteSeguro(promovido.clienteId, promovido.periodoFin);
    redirect(`/balance/${promovido.id}?cargado=1`);
  }

  // Autoriza el lote físico antes de reconstruir su staging pesado. La selección
  // de cliente enviada por el navegador no concede acceso por sí sola.
  const [lote, contexto] = await Promise.all([
    prisma.balanceImportacionLote.findUnique({ where: { loteId } }),
    contextoAccesoBorradorActual(),
  ]);
  if (!lote) {
    // Cierra la carrera entre la primera comprobación y otra promoción que haya
    // confirmado mientras se consultaba staging/lote.
    const promovidoMientrasSeConsultaba = await prisma.balancePruebaEncabezado.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true },
    });
    if (promovidoMientrasSeConsultaba?.clienteId === clientId) {
      redirect(`/balance/${promovidoMientrasSeConsultaba.id}?cargado=1`);
    }
    return { ok: false, message: "El borrador ya no existe (fue cargado o descartado)." };
  }
  if (!puedeVerBorrador(lote, contexto)) {
    return { ok: false, message: "No tienes permiso para cargar ese borrador." };
  }
  if (lote.clienteId !== clientId) {
    return {
      ok: false,
      message: "Antes de cargar debes vincular el cliente al borrador. Así se crea su perfil y se aplican sus preferencias.",
    };
  }
  const scope = await authorizePermiso("balance:crear", { clientId });
  if (!scope.ok) return { ok: false, message: scope.message };

  // Apertura del informe (por cuenta / por terceros): la declara el analista en el
  // borrador y es OBLIGATORIA para promover. El formulario la envía y el lote la
  // conserva; se acepta cualquiera de las dos fuentes, pero nunca se deduce sola
  // (la detección de terceros solo sugiere el valor inicial del selector).
  const aperturaBalance =
    parsearApertura(formData.get("aperturaBalance")) ?? parsearApertura(lote.aperturaBalance);
  if (!aperturaBalance) {
    return {
      ok: false,
      message: "Indica si el balance es por cuenta o por terceros antes de cargarlo.",
    };
  }

  // Compuerta defensiva del servidor: todas las filas deben conservar la misma
  // identidad que el encabezado.
  const [filasCliente, filasControl] = await Promise.all([
    prisma.balanceImportacionStaging.count({ where: { loteId, clienteId: clientId } }),
    filasStagingCorreccion(loteId),
  ]);
  const filasStaging = filasControl.length;
  const movEnStaging = filasControl.filter((fila) => fila.tipoFila === "movimiento").length;
  if (filasStaging === 0) {
    const promovidoMientrasSeConsultaba = await prisma.balancePruebaEncabezado.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true },
    });
    if (promovidoMientrasSeConsultaba?.clienteId === clientId) {
      redirect(`/balance/${promovidoMientrasSeConsultaba.id}?cargado=1`);
    }
    return { ok: false, message: "El borrador ya no existe (fue cargado o descartado)." };
  }
  if (filasCliente !== filasStaging) {
    return {
      ok: false,
      message: "El borrador contiene filas de otro cliente y no se puede cargar.",
    };
  }
  const { riesgosPendientes } = evaluarRevisionesReubicacionStaging(filasControl);
  if (riesgosPendientes.length > 0) {
    const ejemplo = riesgosPendientes[0];
    return {
      ok: false,
      message: `Hay ${riesgosPendientes.length} reubicación(es) entre clases contables sin revisar. Revisa ${ejemplo.codigoCrudo || ejemplo.codigo} (${ejemplo.nombre}) antes de cargar el balance.`,
    };
  }

  const user = await getCurrentUser();
  await asegurarPerfilBaseCliente(clientId, user?.name ?? null);
  if (lote.huella && lote.specJson) {
    const perfil = await prisma.perfilCargaBalance.findUnique({
      where: { clienteId_huella: { clienteId: clientId, huella: lote.huella } },
      select: { id: true },
    });
    if (!perfil) {
      const origen =
        lote.origenExtraccion === "manual" ||
        lote.origenExtraccion === "perfil" ||
        lote.origenExtraccion === "plantilla"
          ? lote.origenExtraccion
          : "ia";
      const creado = await upsertPerfilCarga({
        clientId,
        huella: lote.huella,
        specJson: lote.specJson,
        origenExtraccion: origen,
        archivoNombre: lote.archivoNombre,
      });
      if (!creado) {
        return { ok: false, message: "No se pudo garantizar el perfil estructural del cliente. Revisa el mapa del archivo." };
      }
    }
  }

  // Las fechas editadas dejan de ser estado efímero del formulario: se guardan
  // antes de promover, de modo que también sobreviven si la carga oficial falla.
  // La apertura declarada viaja por el mismo camino y con el mismo motivo.
  await prisma.balanceImportacionLote.update({
    where: { loteId },
    data: {
      periodoInicial: fechaCalendarioPrisma(periodoInicio),
      periodoFinal: fechaCalendarioPrisma(periodoFin),
      aperturaBalance,
    },
  });

  const res = await promoverStagingAOficial(
    {
      loteId, clientId, periodoInicio, periodoFin, rolLabel: etiquetaRol(authz.role),
      archivoNombre: lote?.archivoNombre ?? "—", archivoTam: lote?.archivoTam ?? "—",
      nitDetectado: lote?.nitDetectado ?? null, nitFuente: lote?.nitDetectado ? "FUENTE" : "NINGUNO",
      convencionCredito: lote?.convencionCredito ?? "firmado",
      filasLeidas: lote?.filasLeidas ?? 0, filasExcluidas: lote?.filasExcluidas ?? 0, filasDescuadre: 0,
      cuentasMovimiento: lote?.cuentasMovimiento ?? movEnStaging, cuentas: lote?.cuentasMovimiento ?? movEnStaging, cuentasAgrupadoras: 0,
      revisionContenido: lote.revisionContenido,
      aperturaBalance,
      archivosCargue: leerPartesArchivo(lote.partesArchivo),
      cuadreArchivo: null,
      comentarioPromocion: comentarioValidado.comentario,
      comentariosDescuadre,
    },
    "cargarBorrador",
  );
  // Éxito: redirige EN EL SERVIDOR al balance oficial. El borrador ya se purgó, así
  // que re-renderizar su página daría 404; el redirect del servidor evita esa carrera
  // (la confirmación se muestra con FlashToast en el destino). `redirect()` lanza una
  // excepción especial: va FUERA de cualquier try/catch.
  if (res.ok && res.resumen?.id) redirect(`/balance/${res.resumen.id}?cargado=1`);
  return res; // solo el caso de error llega aquí
}

/** Guarda el período editado del borrador sin esperar a su promoción oficial. */
export async function actualizarPeriodoBorrador(
  loteId: string,
  periodoInicio: string,
  periodoFin: string,
): Promise<ActionState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  const parsed = ConfirmarBalanceSchema.safeParse({
    clientId: 1,
    periodoInicio,
    periodoFin,
  });
  if (!id) return { ok: false, message: "Borrador inválido." };
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Período inválido." };
  }
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) return { ok: false, message: "El borrador ya no existe." };
    if (!puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para modificar ese borrador." };
    }
    if (lote.clienteId != null) {
      const scope = await authorizePermiso("balance:crear", { clientId: lote.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
    }
    await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${id}`);
      const loteActual = await tx.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      });
      if (!loteActual || !puedeVerBorrador(loteActual, contexto)) {
        throw new Error("El borrador cambió o ya no tienes permiso para modificarlo.");
      }
      await tx.balanceImportacionLote.update({
        where: { loteId: id },
        data: {
          periodoInicial: fechaCalendarioPrisma(parsed.data.periodoInicio),
          periodoFinal: fechaCalendarioPrisma(parsed.data.periodoFin),
        },
      });
    });
    revalidatePath(`/balance/borradores/${id}`);
    revalidatePath("/balance/borradores");
    return { ok: true, message: "Período guardado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("actualizarPeriodoBorrador", e) };
  }
}

/**
 * Guarda la APERTURA declarada del borrador (`cuenta` | `tercero`) sin esperar a
 * su promoción: así el dato sobrevive a recargas de la página y ya viaja en el
 * listado de borradores. No toca el staging ni los cálculos.
 */
export async function actualizarAperturaBorrador(
  loteId: string,
  apertura: string,
): Promise<ActionState> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  const valor = parsearApertura(apertura);
  if (!valor) return { ok: false, message: "Indica si el balance es por cuenta o por terceros." };
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote) return { ok: false, message: "El borrador ya no existe." };
    if (!puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para modificar ese borrador." };
    }
    if (lote.clienteId != null) {
      const scope = await authorizePermiso("balance:crear", { clientId: lote.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
    }
    await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${id}`);
      const loteActual = await tx.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      });
      if (!loteActual || !puedeVerBorrador(loteActual, contexto)) {
        throw new Error("El borrador cambió o ya no tienes permiso para modificarlo.");
      }
      await tx.balanceImportacionLote.update({
        where: { loteId: id },
        data: { aperturaBalance: valor },
      });
    });
    revalidatePath(`/balance/borradores/${id}`);
    revalidatePath("/balance/borradores");
    return { ok: true, message: `Tipo de balance guardado: ${etiquetaApertura(valor)}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("actualizarAperturaBorrador", e) };
  }
}

/**
 * Descarta (elimina) un borrador: borra su staging + encabezado. Lo hace quien carga
 * (`balance:crear`) y, desde el 18/Oct/2026, el senior asignado al cliente del borrador
 * (`balance:revisar`).
 */
export async function descartarBorrador(loteId: string): Promise<ActionState> {
  const [carga, revisa] = await Promise.all([
    authorizePermiso("balance:crear"),
    authorizePermiso(PERMISO_REVISION_BALANCE),
  ]);
  if (!carga.ok && !revisa.ok) return { ok: false, message: carga.message };
  const permiso = carga.ok ? "balance:crear" : PERMISO_REVISION_BALANCE;
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  try {
    const [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      }),
      contextoAccesoBorradorActual(),
    ]);
    if (!lote && !contexto.alcance.todos) {
      return { ok: false, message: "El borrador ya no existe o no tienes permiso para descartarlo." };
    }
    if (lote && !puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para descartar ese borrador." };
    }
    if (lote?.clienteId != null) {
      const scope = await authorizePermiso(permiso, { clientId: lote.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
    }
    // Captura la intervención antes de purgar; el diagnóstico se cierra después
    // del commit para no registrar "descartado" si la eliminación se revierte.
    let manualDescartado = { omitidas: 0, reparentadas: 0, desacopladas: 0 };
    try {
      const [nOmi, nPad, nDes] = await Promise.all([
        prisma.balanceImportacionStaging.count({ where: { loteId: id, omitida: true } }),
        prisma.balanceImportacionStaging.count({ where: { loteId: id, padreManual: { not: null } } }),
        prisma.balanceImportacionStaging.count({ where: { loteId: id, desacoplada: true } }),
      ]);
      manualDescartado = {
        omitidas: nOmi,
        reparentadas: nPad,
        desacopladas: nDes,
      };
    } catch {
      /* best-effort */
    }
    await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${id}`);
      const loteActual = await tx.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      });
      if (loteActual && !puedeVerBorrador(loteActual, contexto)) {
        throw new Error("No tienes permiso para descartar ese borrador.");
      }
      if (!loteActual && !contexto.alcance.todos) {
        throw new Error("El borrador ya no existe o no tienes permiso para descartarlo.");
      }
      const stagingEliminado = await tx.balanceImportacionStaging.deleteMany({
        where: { loteId: id },
      });
      await tx.balanceImportacionStagingTercero.deleteMany({ where: { loteId: id } });
      const loteEliminado = await tx.balanceImportacionLote.deleteMany({
        where: { loteId: id },
      });
      if (loteActual && loteEliminado.count !== 1) {
        throw new Error("No se pudo descartar el encabezado del borrador.");
      }
      if (!loteActual && stagingEliminado.count === 0) {
        throw new Error("El borrador ya no existe.");
      }
    }, { timeoutMs: TIMEOUT_TRANSACCION_PROMOCION_MS });
    try {
      await cerrarDiagnostico({
        loteId: id,
        resultado: "descartado",
        manual: manualDescartado,
      });
    } catch {
      /* best-effort */
    }
    invalidarStagingBorrador(id);
    const user = await getCurrentUser();
    await logAudit({ user: user?.name ?? "—", action: "DESCARTÓ BORRADOR de balance", entity: id, detail: "", clientId: lote?.clienteId ?? null });
    revalidatePath("/balance/borradores");
    return { ok: true, message: "Borrador descartado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("descartarBorrador", e) };
  }
}

/** Rechazo de negocio dentro de la transacción de «Agregar otra parte». */
class ErrorParteBorrador extends Error {}

/**
 * AGREGA OTRA PARTE del mismo balance a un borrador: el ERP no siempre alcanza a
 * generar el balance de un período en un solo archivo y lo entrega partido. La parte
 * se lee con la MISMA estructura del borrador (su spec o, si el layout cambió, el
 * perfil guardado del cliente para esa huella) y sin IA; pasa por el mismo pipeline
 * de la lectura y sus filas entran al MISMO staging a continuación de las existentes
 * (`filaNum` desplazado). Así el cuadre, la jerarquía y las validaciones se calculan
 * sobre el balance completo y la confirmación genera UNA sola versión.
 *
 * Rechaza la parte si es de otro NIT o período, si parece un archivo ya agregado o si
 * no se puede leer con esa estructura. Idempotente por `loteIdSolicitud`.
 */
export async function agregarParteBorrador(formData: FormData): Promise<ActionState & { parte?: number }> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const loteId = String(formData.get("loteId") ?? "").trim();
  if (!loteId) return { ok: false, message: "Borrador inválido." };
  const solicitudId = loteIdSolicitudDesde(formData);
  if (!solicitudId || solicitudId === loteId) {
    return { ok: false, message: "La solicitud no tiene un identificador válido. Vuelve a seleccionar el archivo." };
  }

  let lote;
  let contexto;
  try {
    [lote, contexto] = await Promise.all([
      prisma.balanceImportacionLote.findUnique({
        where: { loteId },
        select: {
          clienteId: true, cargadoPorId: true, nitDetectado: true, periodoInicial: true, periodoFinal: true,
          specJson: true, huella: true, partesArchivo: true,
        },
      }),
      contextoAccesoBorradorActual(),
    ]);
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("agregarParteBorrador", e) };
  }
  if (!lote) return { ok: false, message: "El borrador ya no existe (fue cargado o descartado)." };
  if (!puedeVerBorrador(lote, contexto)) return { ok: false, message: "No tienes permiso para modificar ese borrador." };
  if (lote.clienteId == null) {
    return { ok: false, message: "Vincula el cliente al borrador antes de agregar otra parte." };
  }
  const clienteId = lote.clienteId;
  const scope = await authorizePermiso("balance:crear", { clientId: clienteId });
  if (!scope.ok) return { ok: false, message: scope.message };

  // Reintento tras perder la respuesta: la parte ya entró y su archivo temporal ya se
  // consumió. Se resuelve ANTES de buscar el archivo.
  const registroPrevio = leerPartesArchivo(lote.partesArchivo);
  const yaAgregada = registroPrevio.find((parte) => parte.solicitudId === solicitudId);
  if (yaAgregada) {
    return { ok: true, parte: yaAgregada.numero, message: `La parte ${yaAgregada.numero} ya estaba agregada.` };
  }
  if (registroPrevio.length >= MAX_PARTES_BALANCE) {
    return { ok: false, message: `Un borrador admite como máximo ${MAX_PARTES_BALANCE} archivos.` };
  }
  const specLote = SpecCargaBalanceSchema.safeParse(lote.specJson);
  if (!specLote.success) {
    return {
      ok: false,
      message: "Este borrador se leyó sin un mapa de columnas (PDF o plantilla), así que no admite partes adicionales. Descártalo y vuelve a cargar el balance.",
    };
  }

  const archivoResuelto = await archivoBalanceDesdeFormulario(formData, solicitudId);
  if (!archivoResuelto.ok) return archivoResuelto;
  const archivo = archivoResuelto.archivo;

  try {
    let ingesta: Ingesta;
    try {
      ingesta = await ingerir(await archivo.arrayBuffer(), archivo.name);
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : "No se pudo leer el archivo." };
    }
    if (ingesta.modo !== "tabular") {
      return { ok: false, message: "Las partes adicionales deben ser archivos tabulares (Excel, CSV o TXT) con la misma estructura que la primera." };
    }
    const hojas = ingesta.hojas;
    const ajustesCliente = await ajustesCargaDeCliente(clienteId);
    const params: ParamsExtraccion = { nit: null, periodoInicial: null, periodoFinal: null, estandar: TIPO_BALANCE_CARGA };
    // La hoja del spec puede llamarse distinto en la otra parte; con una sola hoja o
    // con la hoja preferida del cliente no hay ambigüedad.
    const conHoja = (spec: MappingSpec): MappingSpec | null => {
      if (hojas.some((h) => h.nombre === spec.hoja)) return spec;
      const preferida = ajustesCliente?.hojaPreferida;
      if (preferida && hojas.some((h) => h.nombre === preferida)) return { ...spec, hoja: preferida };
      return hojas.length === 1 ? { ...spec, hoja: hojas[0].nombre } : null;
    };
    const intentar = (spec: MappingSpec | null): ResultadoTransform | null => {
      if (!spec) return null;
      const res = transformarTabular(spec, hojas, params);
      return esParteAceptable(res) ? res : null;
    };

    let extr = intentar(conHoja(aplicarPreferenciasCarga(specDesdePerfil(aplanarSpec(specLote.data)), ajustesCliente)));
    if (!extr) {
      const candidatas = huellasCandidatasBalance(hojas).map((c) => c.huella).filter((h) => h !== lote.huella);
      if (candidatas.length > 0) {
        const perfil = await prisma.perfilCargaBalance.findFirst({
          where: { clienteId, huella: { in: candidatas } },
          orderBy: [{ ultimoUsoEn: { sort: "desc", nulls: "last" } }, { actualizadoEn: "desc" }],
        });
        if (perfil) {
          extr = intentar(conHoja(aplicarPreferenciasCarga(specDesdePerfil(perfilPlanoDesdeFila(perfil)), ajustesCliente)));
        }
      }
    }
    if (!extr) {
      return {
        ok: false,
        message: `No se pudo leer «${archivo.name}» con la estructura del borrador. Verifica que sea el mismo reporte del ERP (mismas columnas) que la primera parte.`,
      };
    }

    const incoherencia = validarCoherenciaParte(
      {
        nit: lote.nitDetectado,
        periodoInicial: lote.periodoInicial ? fechaCalendarioISO(lote.periodoInicial) : null,
        periodoFinal: lote.periodoFinal ? fechaCalendarioISO(lote.periodoFinal) : null,
      },
      {
        nit: detectarNit(hojas) ?? extr.cabecera.nit.valor,
        periodoInicial: extr.cabecera.periodoInicial.valor,
        periodoFinal: extr.cabecera.periodoFinal.valor,
      },
    );
    if (incoherencia) return { ok: false, message: incoherencia };

    const { preparacionCorrecciones, filasPersistencia, stagingTercero, importReadyBorrador } =
      await prepararFilasLectura(extr, clienteId, ajustesCliente);
    if (importReadyBorrador.length === 0) {
      return { ok: false, message: "Las reglas guardadas del cliente excluyen todas las cuentas de esta parte." };
    }
    const filasExcluidasParte = extr.resumen.filasExcluidas;
    const usuario = await getCurrentUser();

    const resultado = await prisma.$transaction(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${loteId}`);
      const actual = await tx.balanceImportacionLote.findUnique({
        where: { loteId },
        select: {
          clienteId: true, cargadoPorId: true, cargadoPor: true, archivoNombre: true, archivoTam: true,
          creadoEn: true, partesArchivo: true,
        },
      });
      if (!actual || actual.clienteId !== clienteId || !puedeVerBorrador(actual, contexto)) {
        throw new ErrorParteBorrador("El borrador cambió o ya no existe. Actualiza la página e inténtalo de nuevo.");
      }
      const registro = leerPartesArchivo(actual.partesArchivo);
      const previa = registro.find((parte) => parte.solicitudId === solicitudId);
      if (previa) return { numero: previa.numero, filas: previa.filas, nueva: false };
      if (registro.length >= MAX_PARTES_BALANCE) {
        throw new ErrorParteBorrador(`Un borrador admite como máximo ${MAX_PARTES_BALANCE} archivos.`);
      }

      const principal = await tx.balanceImportacionStaging.aggregate({
        where: { loteId },
        _max: { filaNum: true },
        _count: { _all: true },
      });
      if (principal._count._all === 0) {
        throw new ErrorParteBorrador("El borrador ya no tiene filas (fue cargado o descartado).");
      }
      const tercero = await tx.balanceImportacionStagingTercero.aggregate({
        where: { loteId },
        _max: { filaNum: true },
      });
      // Las filas por tercero también numeran con la fila del archivo: la parte nueva
      // arranca después del mayor de los dos staging y de lo ya registrado.
      const desplazamiento = Math.max(
        principal._max.filaNum ?? 0,
        tercero._max.filaNum ?? 0,
        ...registro.map((parte) => parte.filaHasta),
      );
      const partesPrevias = registro.length > 0
        ? registro
        : partesDelLote(null, actual, { maxFilaNum: desplazamiento, filas: principal._count._all });

      const movimientosExistentes = await tx.balanceImportacionStaging.findMany({
        where: { loteId, tipoFila: "movimiento", OR: [{ omitida: null }, { omitida: false }] },
        select: { codigo: true, debitos: true, creditos: true, saldoFinal: true },
      });
      const repetida = pareceArchivoRepetido(
        movimientosExistentes.map((m) => ({
          codigo: m.codigo, debitos: Number(m.debitos), creditos: Number(m.creditos), saldoFinal: Number(m.saldoFinal),
        })),
        filasPersistencia.filter((f) => f.tipoFila === "movimiento" && f.omitida !== true),
      );
      if (repetida) {
        throw new ErrorParteBorrador(`«${archivo.name}» tiene las mismas cuentas e importes que el borrador: parece un archivo que ya está agregado.`);
      }

      const filasNuevas = desplazarFilas(filasPersistencia, desplazamiento);
      const terceroNuevo = desplazarFilas(stagingTercero, desplazamiento);
      for (let i = 0; i < filasNuevas.length; i += LOTE_STAGING) {
        await tx.balanceImportacionStaging.createMany({
          data: filasNuevas.slice(i, i + LOTE_STAGING).map((f) => ({
            loteId, clienteId, hoja: f.hoja, filaNum: f.filaNum, codigoCrudo: f.codigoCrudo,
            codigo: f.codigo, nombre: f.nombre, nivel: f.nivel, tipoFila: f.tipoFila,
            tipoFilaForzado: f.tipoFilaForzado,
            desacoplada: f.desacoplada,
            omitida: f.omitida,
            padreManual: f.padreManual,
            saldoInicial: f.saldoInicial, debitos: f.debitos, creditos: f.creditos, saldoFinal: f.saldoFinal,
          })),
        });
      }
      for (let i = 0; i < terceroNuevo.length; i += LOTE_STAGING) {
        await tx.balanceImportacionStagingTercero.createMany({
          data: terceroNuevo.slice(i, i + LOTE_STAGING).map((t) => ({
            loteId, filaNum: t.filaNum, codigo: t.codigo, codigoCrudo: t.codigoCrudo,
            nombreCuenta: t.nombreCuenta, nitTercero: t.nitTercero, nombreTercero: t.nombreTercero,
            identidadTercero: t.identidadTercero,
            saldoInicial: t.saldoInicial, debitos: t.debitos, creditos: t.creditos, saldoFinal: t.saldoFinal,
          })),
        });
      }

      let filaHasta = desplazamiento;
      for (const f of filasNuevas) if (f.filaNum > filaHasta) filaHasta = f.filaNum;
      for (const t of terceroNuevo) if (t.filaNum > filaHasta) filaHasta = t.filaNum;
      const numero = partesPrevias.length + 1;
      const partes: ParteArchivoBalance[] = [
        ...partesPrevias,
        {
          numero,
          solicitudId,
          archivoNombre: archivo.name,
          archivoTam: tamArchivo(archivo.size),
          filaDesde: desplazamiento + 1,
          filaHasta,
          filas: filasNuevas.length,
          agregadoPor: usuario?.name ?? null,
          agregadoEn: new Date().toISOString(),
        },
      ];
      await tx.balanceImportacionLote.update({
        where: { loteId },
        data: {
          partesArchivo: partes as unknown as Prisma.InputJsonValue,
          archivoNombre: nombreArchivosCargue(partes),
          archivoTam: tamanoArchivosCargue(partes) ?? actual.archivoTam,
          filasExcluidas: { increment: filasExcluidasParte },
          correccionesAplicadas: { increment: preparacionCorrecciones.cantidad },
          // La promoción revalida este contador: una parte agregada mientras se
          // confirma el borrador invalida esa confirmación en vez de perderse.
          revisionContenido: { increment: 1 },
        },
      });
      if (preparacionCorrecciones.cuentasAplicadas.length > 0) {
        await tx.correccionCargaBalance.updateMany({
          where: { clienteId, cuenta: { in: preparacionCorrecciones.cuentasAplicadas } },
          data: { vecesAplicada: { increment: 1 }, ultimoUsoEn: new Date() },
        });
      }
      await actualizarResumenLoteBorrador(loteId, tx);
      return { numero, filas: filasNuevas.length, nueva: true };
    }, {
      maxWait: 5_000,
      timeout: TIMEOUT_TRANSACCION_BORRADOR_MS,
    });

    invalidarStagingBorrador(loteId);
    if (resultado.nueva) {
      await logAudit({
        user: usuario?.name ?? "—",
        action: "AGREGÓ PARTE A BORRADOR de balance",
        entity: loteId,
        detail: `Parte ${resultado.numero} · ${archivo.name} · ${resultado.filas} filas`,
        clientId: clienteId,
        documento: documentoAuditoria("lote", loteId),
      });
    }
    revalidatePath(`/balance/borradores/${loteId}`);
    revalidatePath("/balance/borradores");
    return {
      ok: true,
      parte: resultado.numero,
      message: `Parte ${resultado.numero} agregada: ${resultado.filas} filas de «${archivo.name}».`,
    };
  } catch (e) {
    if (e instanceof ErrorParteBorrador) return { ok: false, message: e.message };
    return { ok: false, message: mensajeErrorBD("agregarParteBorrador", e) };
  }
}

/**
 * GUARDA en el staging los cambios que el usuario hizo en el borrador (hasta ahora
 * TEMPORALES en el navegador): reclasificaciones AGRUPADORA↔MOVIMIENTO, desacople,
 * omitir y re-parentado. Se aplica en lote:
 *  - `override`: código → tipo nuevo. Flip de las filas del lote con ese código que
 *    hoy tienen el tipo OPUESTO (no toca una fila del mismo código pero del otro
 *    tipo — p. ej. un encabezado repetido).
 *  - `desacopladas`: código → on/off del flag `desacoplada` (anidar por prefijo, no por
 *    orden). No afecta el balance cargado (la carga agrega por código, no por árbol);
 *    solo corrige DÓNDE se muestra el descuadre en la revisión del borrador.
 *  - `omitidas`: filaNum → on/off del flag `omitida`. La fila se conserva en el crudo
 *    (comparativo línea a línea) pero se excluye de los cálculos y NO se vuelca al
 *    balance al cargar. Se aplica por FILA (no por código) para precisión.
 *  - `padres`: filaNum → `padreManual` (filaNum de la agrupadora destino, o null para
 *    quitar el override). Re-parentado manual (tabulador: indentar/desindentar).
 *
 * Además de escribir el staging, MEMORIZA las correcciones por cuenta en el perfil
 * del cliente (`correcciones_carga_balance`) para re-aplicarlas solas en las
 * próximas cargas. El lote debe tener el cliente asociado: no se permiten
 * cambios sin perfil ni memorias guardadas bajo un cliente distinto.
 */
export async function aplicarCambiosBorrador(
  loteId: string,
  override: Record<string, "agrupadora" | "movimiento">,
  desacopladas: Record<string, boolean> = {},
  omitidas: Record<string, boolean> = {},
  padres: Record<string, number | null> = {},
  clienteId: number | null = null,
  revisionesReubicacion: Record<string, { justificacion: string; memorizar: boolean }> = {},
  memorizarPadres: Record<string, boolean> = {},
): Promise<ActionState & { revisionesReubicacion?: RevisionReubicacionStaging[] }> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  const reclas = Object.entries(override ?? {}).filter(([c, t]) => /^\d+$/.test(c) && (t === "agrupadora" || t === "movimiento"));
  const desac = Object.entries(desacopladas ?? {}).filter(([c]) => /^\d+$/.test(c));
  const omit = Object.entries(omitidas ?? {}).filter(([f]) => /^\d+$/.test(f));
  const pads = Object.entries(padres ?? {}).filter(([f]) => /^\d+$/.test(f));
  const revisionesParsed = RevisionesReubicacionSchema.safeParse(revisionesReubicacion ?? {});
  const memorizarParsed = MemorizacionPadresSchema.safeParse(memorizarPadres ?? {});
  if (!revisionesParsed.success || !memorizarParsed.success) {
    return { ok: false, message: "La revisión de la reubicación no es válida. Verifica la justificación e inténtalo de nuevo." };
  }
  if (reclas.length === 0 && desac.length === 0 && omit.length === 0 && pads.length === 0) return { ok: false, message: "No hay cambios para guardar." };
  try {
    const loteCliente = await prisma.balanceImportacionLote.findUnique({
      where: { loteId: id },
      select: { clienteId: true, cargadoPorId: true },
    });
    if (!loteCliente) return { ok: false, message: "El borrador ya no existe." };
    const contexto = await contextoAccesoBorradorActual();
    if (!puedeVerBorrador(loteCliente, contexto)) {
      return { ok: false, message: "No tienes permiso para modificar ese borrador." };
    }
    if (loteCliente.clienteId == null) {
      return { ok: false, message: "Vincula el cliente antes de guardar cambios para poder memorizarlos en su perfil." };
    }
    if (clienteId != null && clienteId !== loteCliente.clienteId) {
      return { ok: false, message: "El cliente seleccionado no coincide con el cliente asociado al borrador." };
    }
    const cid = loteCliente.clienteId;
    const scope = await authorizePermiso("balance:crear", { clientId: cid });
    if (!scope.ok) return { ok: false, message: scope.message };

    // La UI filtra los destinos, pero una Server Action también es invocable por POST:
    // reconstruye y valida el estado FINAL antes de escribir. El mismo recorrido detecta
    // cruces de clase, sin consultas por cuenta ni llamadas de IA.
    const stagingAntes = await filasStagingCorreccion(id);
    const tiposForzados = new Map(reclas);
    const omitidasFinales = new Map(omit.map(([fila, on]) => [Number(fila), on]));
    const padresFinales = new Map(pads.map(([fila, destino]) => [Number(fila), destino]));
    const filasValidacion: FilaBorrador[] = stagingAntes.map((f) => ({
      ...f,
      nivel: /^\d+$/.test(f.codigo) ? f.codigo.length : null,
      tipoFila: tiposForzados.get(f.codigo) ?? (f.tipoFila as FilaBorrador["tipoFila"]),
      omitida: omitidasFinales.has(f.filaNum) ? omitidasFinales.get(f.filaNum) : (f.omitida ?? undefined),
      padreManual: padresFinales.has(f.filaNum) ? padresFinales.get(f.filaNum) : f.padreManual,
    }));
    if (pads.length > 0) {
      const stagingPorFila = new Map(stagingAntes.map((fila) => [fila.filaNum, fila]));
      // Repetir exactamente un padre MANUAL ya guardado no cambia el grafo: se
      // admite únicamente para registrar/editar su revisión. Los cambios reales
      // siguen pasando por la validación completa de destinos y ciclos.
      const padsParaValidar = pads.filter(([fila, destino]) =>
        stagingPorFila.get(Number(fila))?.padreManual !== destino || !revisionesParsed.data[fila]);
      const validacionReubicacion = validarReubicacionesBorrador(
        stagingAntes.map((f) => ({
          ...f,
          nivel: /^\d+$/.test(f.codigo) ? f.codigo.length : null,
          tipoFila: tiposForzados.get(f.codigo) ?? (f.tipoFila as FilaBorrador["tipoFila"]),
          omitida: omitidasFinales.has(f.filaNum) ? omitidasFinales.get(f.filaNum) : (f.omitida ?? undefined),
        })),
        Object.fromEntries(padsParaValidar),
      );
      if (!validacionReubicacion.ok) return { ok: false, message: validacionReubicacion.message };
    }
    const riesgosFinales = detectarManipulacionesRiesgosas(filasValidacion);
    const riesgosPorFila = new Map(riesgosFinales.map((riesgo) => [riesgo.filaNum, riesgo]));
    for (const [fila] of pads) {
      const riesgo = riesgosPorFila.get(Number(fila));
      if (riesgo && !revisionesParsed.data[fila]) {
        return {
          ok: false,
          message: `La reubicación de ${riesgo.codigoCrudo || riesgo.codigo} cruza de la clase ${riesgo.claseOrigen} a la ${riesgo.claseDestino}. Escribe una justificación para guardarla.`,
        };
      }
    }
    const user = await getCurrentUser();
    await asegurarPerfilBaseCliente(cid, user?.name ?? null);

    // `stagingAntes` ya contiene todas las claves de cuenta y destinos necesarios
    // para construir la memoria; reutilizarlo evita otra lectura completa.
    const correcciones = construirCorrecciones(stagingAntes, {
      override: Object.fromEntries(reclas),
      desacopladas: Object.fromEntries(desac),
      omitidas: Object.fromEntries(omit),
      padres: Object.fromEntries(pads),
    });
    const filasPorNumero = new Map(
      stagingAntes.map((fila) => [fila.filaNum, fila]),
    );
    const cuentasNoMemorizadas = new Set<string>();
    for (const [fila] of pads) {
      const memorizar =
        memorizarParsed.data[fila]
        ?? revisionesParsed.data[fila]?.memorizar
        ?? true;
      const filaStaging = filasPorNumero.get(Number(fila));
      const cuenta = filaStaging ? claveCuenta(filaStaging) : "";
      if (!memorizar && cuenta) cuentasNoMemorizadas.add(cuenta);
    }
    // "No repetir" conserva la ubicación en ESTE borrador, pero limpia únicamente
    // el padre memorizado para que no vuelva a aplicarse en otra carga.
    for (const correccion of correcciones) {
      if (
        cuentasNoMemorizadas.has(correccion.cuenta)
        && correccion.padreCodigo !== undefined
      ) {
        correccion.padreCodigo = null;
      }
    }

    const {
      nRe,
      nDes,
      nOmi,
      nPad,
      nMemorizadas,
      revisionesGuardadas,
    } = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${id}`);
      const loteActual = await tx.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true },
      });
      if (!loteActual || loteActual.clienteId !== cid) {
        throw new Error("El borrador cambió de cliente o ya no existe.");
      }

      let nRe = 0;
      let nDes = 0;
      let nOmi = 0;
      let nPad = 0;
      const revisionesGuardadas: RevisionReubicacionStaging[] = [];
    // Reclasificación en LOTE por destino (una consulta por dirección, no por código):
    // «Evitar doble conteo de subtotales» produce muchos códigos → agrupadora, así que un bucle
    // por código sería lento. Solo se voltea la fila si su tipo actual es el opuesto.
    const codsAgrup = reclas.filter(([, t]) => t === "agrupadora").map(([c]) => c);
    const codsMov = reclas.filter(([, t]) => t === "movimiento").map(([c]) => c);
    if (codsAgrup.length > 0) {
      const r = await tx.balanceImportacionStaging.updateMany({
        where: { loteId: id, codigo: { in: codsAgrup }, tipoFila: { in: ["movimiento", "descuadre", "agrupadora"] } },
        data: { tipoFila: "agrupadora", tipoFilaForzado: "agrupadora" },
      });
      nRe += r.count;
    }
    if (codsMov.length > 0) {
      const r = await tx.balanceImportacionStaging.updateMany({
        where: { loteId: id, codigo: { in: codsMov }, tipoFila: { in: ["movimiento", "descuadre", "agrupadora"] } },
        data: { tipoFila: "movimiento", tipoFilaForzado: "movimiento" },
      });
      nRe += r.count;
    }
    for (const [cod, on] of desac) {
      const r = await tx.balanceImportacionStaging.updateMany({ where: { loteId: id, codigo: cod }, data: { desacoplada: on } });
      nDes += r.count;
    }
    for (const [fila, on] of omit) {
      const r = await tx.balanceImportacionStaging.updateMany({ where: { loteId: id, filaNum: Number(fila) }, data: { omitida: on } });
      nOmi += r.count;
    }
    for (const [fila, destino] of pads) {
      const filaNum = Number(fila);
      const padreManual = typeof destino === "number" && Number.isInteger(destino) ? destino : null;
      const riesgo = riesgosPorFila.get(filaNum);
      const revision = revisionesParsed.data[fila];
      const revisadaEn = riesgo && revision ? new Date() : null;
      const r = await tx.balanceImportacionStaging.updateMany({
        where: { loteId: id, filaNum },
        data: riesgo && revision
          ? {
              padreManual,
              justificacionReubicacion: revision.justificacion,
              reubicacionRevisadaPor: user?.name ?? "—",
              reubicacionRevisadaPorId: user?.id ?? null,
              reubicacionRevisadaEn: revisadaEn,
            }
          : {
              padreManual,
              justificacionReubicacion: null,
              reubicacionRevisadaPor: null,
              reubicacionRevisadaPorId: null,
              reubicacionRevisadaEn: null,
            },
      });
      nPad += r.count;
      if (r.count > 0 && revision && revisadaEn) {
        revisionesGuardadas.push({
          filaNum,
          justificacion: revision.justificacion,
          revisadaPor: user?.name ?? "—",
          revisadaPorId: user?.id ?? null,
          revisadaEn: revisadaEn.toISOString(),
        });
      }
      }
      const revisionActualizada = await tx.balanceImportacionLote.updateMany({
        where: { loteId: id, clienteId: cid },
        data: { revisionContenido: { increment: 1 } },
      });
      if (revisionActualizada.count !== 1) {
        throw new Error("No se pudo versionar el contenido corregido del borrador.");
      }
      await actualizarResumenLoteBorrador(id, tx);
      const nMemorizadas = await memorizarCorreccionesCliente(
        cid,
        correcciones,
        user?.name ?? null,
        tx,
      );
      return {
        nRe,
        nDes,
        nOmi,
        nPad,
        nMemorizadas,
        revisionesGuardadas,
      };
    }, { timeoutMs: TIMEOUT_TRANSACCION_PROMOCION_MS });
    if (nMemorizadas > 0) revalidatePath("/config/perfiles-carga");

    const detalleRiesgos = pads.flatMap(([fila]) => {
      const riesgo = riesgosPorFila.get(Number(fila));
      const revision = revisionesParsed.data[fila];
      return riesgo && revision
        ? [`${riesgo.codigo}: clase ${riesgo.claseOrigen}→${riesgo.claseDestino}; ${revision.justificacion.replace(/\s+/g, " ")}`]
        : [];
    }).slice(0, 5).join(" | ");
    await logAudit({
      user: user?.name ?? "—",
      action: "GUARDÓ cambios en balance borrador",
      documento: documentoAuditoria("lote", id),
      entity: id,
      detail: `${nRe} reclasificada(s), ${nDes} desacople(s), ${nOmi} omitida(s), ${nPad} re-parentada(s)${nMemorizadas > 0 ? ` · ${nMemorizadas} corrección(es) actualizadas en el perfil` : ""}${cuentasNoMemorizadas.size > 0 ? ` · ${cuentasNoMemorizadas.size} reubicación(es) marcadas para no repetir` : ""}${detalleRiesgos ? ` · Revisiones: ${detalleRiesgos}` : ""}`,
      clientId: cid,
    });
    // Huella diagnóstica: reclasificar muta el staging sin marca durable, así que se
    // acumula aquí (best-effort; los otros contadores se toman al cerrar).
    await acumularIntervencionManual(id, { reclasificadas: nRe });
    invalidarStagingBorrador(id);
    revalidatePath(`/balance/borradores/${id}`);
    revalidatePath("/balance/borradores");
    const nTotal = nRe + nDes + nOmi + nPad;
    return {
      ok: true,
      message: `Cambios guardados (${nTotal} fila${nTotal === 1 ? "" : "s"}).${nMemorizadas > 0 ? ` Se actualizaron ${nMemorizadas} corrección(es) del perfil.` : ""}${cuentasNoMemorizadas.size > 0 ? ` ${cuentasNoMemorizadas.size} reubicación(es) no se repetirán en próximas cargas.` : ""}`,
      revisionesReubicacion: revisionesGuardadas,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("aplicarCambiosBorrador", e) };
  }
}

/**
 * ASIGNA a un borrador el cliente elegido A MANO (cuando el NIT del archivo no se
 * detectó o no coincide con ningún cliente): crea primero su PERFIL BASE y, si el
 * lote tiene huella/spec, su PERFIL ESTRUCTURAL; luego persiste el `clienteId` en
 * lote, staging y diagnóstico, y aplica sus correcciones memorizadas. Por contrato
 * no puede existir un borrador asociado a cliente sin su perfil.
 */
export async function asignarClienteBorrador(loteId: string, clienteId: number): Promise<ActionState & { aplicadas?: number }> {
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  const cid = Number(clienteId);
  if (!id || !Number.isInteger(cid) || cid <= 0) return { ok: false, message: "Borrador o cliente inválido." };
  const scope = await authorizePermiso("balance:crear", { clientId: cid });
  if (!scope.ok) return { ok: false, message: scope.message };
  try {
    const [cliente, lote, user, contexto] = await Promise.all([
      prisma.client.findUnique({ where: { id: cid }, select: { id: true, name: true } }),
      prisma.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: {
          clienteId: true,
          cargadoPorId: true,
          huella: true,
          specJson: true,
          origenExtraccion: true,
          archivoNombre: true,
        },
      }),
      getCurrentUser(),
      contextoAccesoBorradorActual(),
    ]);
    if (!cliente) return { ok: false, message: "El cliente elegido ya no existe." };
    if (!lote) return { ok: false, message: "El borrador ya no existe o perdió su encabezado." };
    if (!puedeVerBorrador(lote, contexto)) {
      return { ok: false, message: "No tienes permiso para vincular este borrador." };
    }
    if (lote.clienteId != null && lote.clienteId !== cid) {
      return {
        ok: false,
        message: "Este borrador ya está asociado a otro cliente. Reprocésalo con el archivo original para cambiarlo sin mezclar preferencias ni correcciones.",
      };
    }

    await asegurarPerfilBaseCliente(cid, user?.name ?? null);
    if (lote?.huella && lote.specJson) {
      const origen =
        lote.origenExtraccion === "manual" ||
        lote.origenExtraccion === "perfil" ||
        lote.origenExtraccion === "plantilla"
          ? lote.origenExtraccion
          : "ia";
      const perfilGuardado = await upsertPerfilCarga({
        clientId: cid,
        huella: lote.huella,
        specJson: lote.specJson,
        origenExtraccion: origen,
        archivoNombre: lote.archivoNombre,
      });
      if (!perfilGuardado) {
        return { ok: false, message: "No se pudo crear el perfil estructural del cliente. Revisa el mapa del archivo y vuelve a intentarlo." };
      }
    }

    const aplicadas = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `balance-borrador:${id}`);
      const loteActual = await tx.balanceImportacionLote.findUnique({
        where: { loteId: id },
        select: { clienteId: true, cargadoPorId: true },
      });
      if (
        !loteActual
        || !puedeVerBorrador(loteActual, contexto)
        || (loteActual.clienteId != null && loteActual.clienteId !== cid)
      ) {
        throw new Error("El borrador cambió o ya no tienes permiso para vincularlo.");
      }
      const filasAntes = await tx.balanceImportacionStaging.count({
        where: { loteId: id },
      });
      if (filasAntes === 0) {
        throw new Error("El borrador no tiene filas para vincular.");
      }
      const loteActualizado = await tx.balanceImportacionLote.updateMany({
        where: { loteId: id, clienteId: loteActual.clienteId },
        data: { clienteId: cid },
      });
      const filasActualizadas = await tx.balanceImportacionStaging.updateMany({
        where: { loteId: id },
        data: { clienteId: cid },
      });
      if (loteActualizado.count !== 1 || filasActualizadas.count !== filasAntes) {
        throw new Error("No se pudo asociar todo el borrador al cliente.");
      }
      await tx.balanceLecturaDiagnostico.updateMany({
        where: { loteId: id },
        data: { clienteId: cid },
      });
      return aplicarCorreccionesGuardadasEnTransaccion(tx, id, cid);
    }, { timeoutMs: TIMEOUT_TRANSACCION_PROMOCION_MS });
    invalidarStagingBorrador(id);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ASOCIÓ CLIENTE y perfil a borrador de balance",
      documento: documentoAuditoria("lote", id),
      entity: cliente.name,
      detail: `${id} · perfil base${lote?.huella && lote.specJson ? " + perfil estructural" : ""} · ${aplicadas} corrección(es) aplicadas`,
      clientId: cid,
    });
    revalidatePath(`/balance/borradores/${id}`);
    revalidatePath("/balance/borradores");
    revalidatePath("/config/perfiles-carga");
    return {
      ok: true,
      aplicadas,
      message: aplicadas > 0
        ? `Cliente y perfil asociados. Se aplicaron ${aplicadas} corrección(es) memorizadas.`
        : "Cliente y perfil asociados al borrador.",
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("asignarClienteBorrador", e) };
  }
}

/**
 * «Dar OK» a la naturaleza contraria de una cuenta DEL CLIENTE (20/Oct/2026: las agrupadoras ya no
 * tienen alerta propia). Exige un COMENTARIO justificativo, que se publica en la conversación de la
 * cuenta (anclado por su código) y queda ligado a la validación; la alerta se retira de la vista
 * (reversible) y el estado del balance se recalcula en el mismo commit. Autoriza como operar el
 * balance: `balance:crear` + alcance de escritura sobre el cliente.
 */
export async function validarAlerta(input: { balanceId: number; anchor: string; comentario: string }): Promise<ActionState> {
  const balanceId = Number(input?.balanceId);
  const anchor = String(input?.anchor ?? "").trim();
  const comentario = String(input?.comentario ?? "").trim();
  if (!Number.isInteger(balanceId) || balanceId <= 0 || !anchor) return { ok: false, message: "Alerta inválida." };
  if (comentario.length < 3) return { ok: false, message: "El comentario es obligatorio para validar la alerta." };
  const bal = await prisma.balancePruebaEncabezado.findUnique({ where: { id: balanceId }, select: { clienteId: true } });
  if (!bal) return { ok: false, message: "Balance no encontrado." };
  const authz = await authorizePermiso("balance:crear", { clientId: bal.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Sesión no válida." };
  try {
    const ctxAlertas = await contextoAlertas();
    // Comentario + validación + estado de forma ATÓMICA. La validación es única por
    // (balance, cuenta): re-validar reemplaza el comentario ligado.
    const resultado = await prisma.$transaction(async (tx) => {
      const cuenta = await tx.balancePruebaDetalle.findFirst({ where: { encabezadoId: balanceId, cuenta8: anchor }, select: { id: true } });
      if (!cuenta) return { ok: false as const, message: "Solo se da OK a la naturaleza contraria de una cuenta del cliente de este balance." };
      const c = await tx.comment.create({ data: { entityType: "balance", entityId: balanceId, anchor, authorId: user.id, body: comentario } });
      await tx.validacionAlerta.upsert({
        where: { balanceId_anchor: { balanceId, anchor } },
        update: { tipoAlerta: TIPO_VALIDACION_NATURALEZA, commentId: c.id, validadoPor: user.name, validadoPorId: user.id, validadoEn: new Date(), heredadaDeBalanceId: null },
        create: { balanceId, anchor, tipoAlerta: TIPO_VALIDACION_NATURALEZA, commentId: c.id, validadoPor: user.name, validadoPorId: user.id },
      });
      await recalcularEstadoBalance(tx, balanceId, ctxAlertas);
      return { ok: true as const };
    });
    if (!resultado.ok) return resultado;
    await logAudit({ user: user.name, action: "VALIDÓ alerta de balance", entity: `${balanceId}:${anchor}`, detail: TIPO_VALIDACION_NATURALEZA, clientId: bal.clienteId, documento: documentoAuditoria("balance", balanceId) });
    revalidatePath(`/balance/${balanceId}`);
    return { ok: true, message: "Alerta validada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("validarAlerta", e) };
  }
}

/**
 * REVIERTE la validación de una alerta: reaparece la alerta. El comentario
 * justificativo se CONSERVA como historial en la conversación de la cuenta.
 */
export async function revertirValidacionAlerta(input: { balanceId: number; anchor: string }): Promise<ActionState> {
  const balanceId = Number(input?.balanceId);
  const anchor = String(input?.anchor ?? "").trim();
  if (!Number.isInteger(balanceId) || balanceId <= 0 || !anchor) return { ok: false, message: "Alerta inválida." };
  const bal = await prisma.balancePruebaEncabezado.findUnique({ where: { id: balanceId }, select: { clienteId: true } });
  if (!bal) return { ok: false, message: "Balance no encontrado." };
  const authz = await authorizePermiso("balance:crear", { clientId: bal.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  try {
    const ctxAlertas = await contextoAlertas();
    const del = await prisma.$transaction(async (tx) => {
      const borradas = await tx.validacionAlerta.deleteMany({ where: { balanceId, anchor } });
      await recalcularEstadoBalance(tx, balanceId, ctxAlertas);
      return borradas;
    });
    const user = await getCurrentUser();
    await logAudit({ user: user?.name ?? "—", action: "REVIRTIÓ validación de alerta", entity: `${balanceId}:${anchor}`, detail: `${del.count} validación(es)`, clientId: bal.clienteId, documento: documentoAuditoria("balance", balanceId) });
    revalidatePath(`/balance/${balanceId}`);
    return { ok: true, message: "Validación revertida." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("revertirValidacionAlerta", e) };
  }
}

/**
 * ELIMINA una línea del detalle de un balance oficial — p. ej. una fila-total basura
 * («Totales Prueba», gran total) que se coló como cuenta. Recalcula el resumen del
 * encabezado (sumas, mapeo, críticas) desde el detalle restante, igual que al cargar.
 * BLOQUEADO si el balance está CONGELADO. Autoriza como operar el balance:
 * `balance:crear` + alcance de escritura sobre el cliente.
 */
export async function eliminarDetalleBalance(detalleId: number): Promise<ActionState> {
  const id = Number(detalleId);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Cuenta del balance inexistente." };
  const authz = await authorizePermiso("balance:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  try {
    const fila = await prisma.balancePruebaDetalle.findUnique({
      where: { id },
      select: {
        cuenta8: true,
        nombreCuenta: true,
        encabezado: { select: { id: true, clienteId: true, periodo: true, estaCongelado: true } },
      },
    });
    if (!fila) return { ok: false, message: "La cuenta del balance ya no existe." };
    const alcance = await authorizePermiso("balance:crear", { clientId: fila.encabezado.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
    if (fila.encabezado.estaCongelado) return { ok: false, message: "El balance está cerrado: no se pueden eliminar cuentas." };

    const user = await getCurrentUser();
    await asegurarPerfilBaseCliente(fila.encabezado.clienteId, user?.name ?? null);
    const ctxAlertas = await contextoAlertas();
    const { cuentasEstandar } = ctxAlertas;
    const resultado = await transaccionSerializable(async (tx) => {
      // Comparte la barrera de homologación/override/aprobación/congelación. El
      // primer chequeo evita trabajo innecesario; esta relectura DESPUÉS del
      // candado es la que impide borrar una cuenta de una versión que acaba de
      // quedar congelada en una petición concurrente.
      await tomarCandadoTransaccion(tx, "prevalidador-catalogo");
      await tomarCandadoTransaccion(
        tx,
        `balance-oficial:${fila.encabezado.clienteId}:${fila.encabezado.periodo}`,
      );
      const filaActual = await tx.balancePruebaDetalle.findUnique({
        where: { id },
        select: {
          cuenta8: true,
          nombreCuenta: true,
          encabezado: {
            select: { id: true, clienteId: true, periodo: true, periodoFin: true, estaCongelado: true },
          },
        },
      });
      if (!filaActual) {
        return { ok: false as const, message: "La cuenta del balance ya no existe." };
      }
      if (
        filaActual.encabezado.clienteId !== fila.encabezado.clienteId ||
        filaActual.encabezado.periodo !== fila.encabezado.periodo
      ) {
        return {
          ok: false as const,
          message: "El balance cambió mientras se preparaba la eliminación. Vuelve a intentarlo.",
        };
      }
      if (filaActual.encabezado.estaCongelado) {
        return { ok: false as const, message: "El balance está cerrado: no se pueden eliminar cuentas." };
      }
      // Conciliación EN FIRME: una cuenta conciliada no se elimina de ninguna versión del período.
      const bloqueoFirme = await bloqueoHomologacionBalance({
        clienteId: filaActual.encabezado.clienteId,
        balance: { periodo: filaActual.encabezado.periodo, periodoFin: filaActual.encabezado.periodoFin },
        cuenta8: filaActual.cuenta8,
        cuenta6: filaActual.cuenta8.slice(0, 6),
        alcanceGrupo: false,
        codigoDestino: null,
      }, tx);
      if (bloqueoFirme) {
        await registrarIntentoBloqueado({ clienteId: filaActual.encabezado.clienteId, entidad: `${fila.encabezado.periodo}`, operacion: `Eliminar la cuenta ${filaActual.cuenta8} del balance`, cierres: bloqueoFirme.cierres });
        return { ok: false as const, message: bloqueoFirme.message };
      }

      const encIdActual = filaActual.encabezado.id;
      const overrides = await tx.prevalidadorCuentaBalance.findMany({
        where: { balanceId: encIdActual },
        select: { cuentaCliente: true },
      });
      for (const override of overrides) {
        if (!filaActual.cuenta8.startsWith(override.cuentaCliente)) continue;
        const restantesDelPrefijo = await tx.balancePruebaDetalle.count({
          where: {
            encabezadoId: encIdActual,
            id: { not: id },
            cuenta8: { startsWith: override.cuentaCliente },
          },
        });
        if (restantesDelPrefijo === 0) {
          return {
            ok: false as const,
            message: `No se puede eliminar la cuenta: es la última que respalda la cuenta cliente ${override.cuentaCliente} del prevalidador. Restablece primero esa comparación.`,
          };
        }
      }

      await tx.balancePruebaDetalle.delete({ where: { id } });
      // El cargue por tercero ligado pierde también las filas de esa cuenta.
      const terceroId = await encabezadoTerceroLigado(tx, encIdActual);
      if (terceroId !== null) {
        await tx.balanceTerceroDetalle.deleteMany({
          where: { encabezadoId: terceroId, cuenta8: filaActual.cuenta8 },
        });
        const filasTercero = await tx.balanceTerceroDetalle.count({ where: { encabezadoId: terceroId } });
        await tx.balanceTerceroEncabezado.update({ where: { id: terceroId }, data: { filasTotales: filasTercero } });
      }
      // Eliminar una fila basura deja de ser una excepción de este período: se
      // memoriza como omisión del cliente y no reaparecerá en futuras cargas.
      await tx.correccionCargaBalance.upsert({
        where: {
          clienteId_cuenta: {
            clienteId: filaActual.encabezado.clienteId,
            cuenta: filaActual.cuenta8,
          },
        },
        create: {
          clienteId: filaActual.encabezado.clienteId,
          cuenta: filaActual.cuenta8,
          nombre: filaActual.nombreCuenta,
          omitida: true,
          actualizadoPor: user?.name ?? null,
        },
        update: {
          nombre: filaActual.nombreCuenta,
          omitida: true,
          actualizadoPor: user?.name ?? null,
        },
      });

      // Recalcula el resumen desde el detalle restante dentro de la misma
      // transacción: eliminación, memoria y contadores quedan atómicos.
      const restantes = await tx.balancePruebaDetalle.findMany({
        where: { encabezadoId: encIdActual },
        select: {
          cuenta8: true,
          nombreCuenta: true,
          cuenta6Russell: true,
          saldoInicial: true,
          debitos: true,
          creditos: true,
          saldoFinal: true,
        },
      });
      const calc = reconstruirBalance(
        restantes.map((f) => ({
          cuenta8: f.cuenta8,
          nombreCuenta: f.nombreCuenta,
          cuenta6Russell: f.cuenta6Russell,
          saldoInicial: Number(f.saldoInicial),
          debitos: Number(f.debitos),
          creditos: Number(f.creditos),
          saldoFinal: Number(f.saldoFinal),
        })),
        cuentasEstandar,
      );
      await tx.balancePruebaEncabezado.update({
        where: { id: encIdActual },
        data: {
          sumaActivo: calc.sums?.activo ?? 0,
          filasTotales: calc.totalRows,
          mapeadas: calc.mapped,
          sinMapear: calc.unmapped,
          criticas: calc.critical,
          completitud: porcentajeCompletitud(calc.mapped, calc.totalRows - calc.mapped),
        },
      });
      await recalcularEstadoBalance(tx, encIdActual, ctxAlertas);
      return {
        ok: true as const,
        encId: encIdActual,
        cuenta8: filaActual.cuenta8,
        nombreCuenta: filaActual.nombreCuenta,
        clienteId: filaActual.encabezado.clienteId,
        periodoFin: filaActual.encabezado.periodoFin,
      };
    });

    if (!resultado.ok) return resultado;

    // Cambió un saldo final del balance: se vuelve a comparar con los demás del corte.
    await recalcularComparacionesDelCorteSeguro(resultado.clienteId, resultado.periodoFin, user?.name ?? "Sistema");
    await logAudit({ user: user?.name ?? "Sistema", action: "ELIMINÓ cuenta del balance", entity: resultado.cuenta8, detail: `${resultado.cuenta8} — ${resultado.nombreCuenta}`, clientId: resultado.clienteId });
    revalidatePath(`/balance/${resultado.encId}`);
    revalidatePath("/config/perfiles-carga");
    return { ok: true, message: `Cuenta ${resultado.cuenta8} eliminada y memorizada como omisión para este cliente.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarDetalleBalance", e) };
  }
}

/**
 * Borra balances (ya validados por el llamador: sin cierres en firme, abiertos y sin conciliaciones
 * formales). `balance_id` y la conversación polimórfica son referencias suaves: se limpian
 * explícitamente; el detalle cae por ON DELETE CASCADE. Los cargues por tercero LIGADOS mueren con
 * su balance (no tienen acción de borrado propia desde el retiro de /balance/terceros); tras
 * borrarlos se asciende la versión restante de cada período para que el cruce por tercero de los
 * módulos conserve un vigente. Cargues legados sin loteId no se tocan.
 */
async function eliminarBalancesEnTransaccion(
  tx: TransactionClient,
  objetivos: readonly { id: number; loteId: string | null }[],
): Promise<{ count: number }> {
  const ids = objetivos.map((o) => o.id);
  await tx.validacionAlerta.deleteMany({ where: { balanceId: { in: ids } } });
  await tx.comment.deleteMany({ where: { entityType: "balance", entityId: { in: ids } } });
  const balances = await tx.balancePruebaEncabezado.deleteMany({ where: { id: { in: ids } } });
  const loteIds = objetivos.flatMap((b) => (b.loteId ? [b.loteId] : []));
  if (loteIds.length > 0) {
    const terceros = await tx.balanceTerceroEncabezado.findMany({
      where: { loteId: { in: loteIds } },
      select: { id: true, clienteId: true, periodo: true },
    });
    if (terceros.length > 0) {
      await tx.balanceTerceroEncabezado.deleteMany({ where: { id: { in: terceros.map((t) => t.id) } } });
      const periodosAfectados = [...new Set(terceros.map((t) => `${t.clienteId}|${t.periodo}`))];
      for (const clave of periodosAfectados) {
        const sep = clave.indexOf("|");
        await ascenderTerceroVigenteEnTransaccion(tx, Number(clave.slice(0, sep)), clave.slice(sep + 1));
      }
    }
  }
  return balances;
}

export type EliminarBalanceState = ActionState & {
  balancesEliminados?: number;
  perfilesEliminados?: number;
};

/**
 * Elimina balances con un alcance elegido explícitamente:
 * una versión, todas las versiones del período o todo el historial del cliente
 * junto con sus perfiles de estructura. Los comentarios/validaciones son FKs
 * suaves al encabezado y se purgan de forma explícita antes del balance.
 *
 * No elimina el cliente, borradores, preferencias generales, correcciones por
 * cuenta ni memoria de homologación. Eliminan los administradores
 * (`balance:eliminar`, cualquier alcance) y, desde el 18/Oct/2026, el senior
 * asignado al cliente (`balance:revisar`) una versión o un período; el permiso
 * se vuelve a comprobar con alcance al cliente. Para los dos rige lo mismo: un
 * balance cerrado se abre antes y uno con conciliación de módulo en firme no se
 * elimina.
 */
export async function eliminarBalance(input: {
  balanceId: number;
  alcance: AlcanceEliminacionBalance;
}): Promise<EliminarBalanceState> {
  // Primer gate antes de validar o consultar datos enviados por el cliente.
  const [administra, revisa] = await Promise.all([
    authorizePermiso("balance:eliminar"),
    authorizePermiso(PERMISO_REVISION_BALANCE),
  ]);
  if (!administra.ok && !revisa.ok) return { ok: false, message: administra.message };
  const permiso = administra.ok ? "balance:eliminar" : PERMISO_REVISION_BALANCE;

  const balanceId = Number(input?.balanceId);
  const alcance = parseAlcanceEliminacionBalance(input?.alcance);
  if (!Number.isInteger(balanceId) || balanceId <= 0 || !alcance) {
    return {
      ok: false,
      message: "Selecciona de nuevo qué información deseas eliminar.",
    };
  }
  if (!alcancesEliminacionPermitidos(administra.ok).includes(alcance)) {
    return { ok: false, message: MENSAJE_HISTORIAL_SOLO_ADMIN };
  }

  try {
    const referencia = await prisma.balancePruebaEncabezado.findUnique({
      where: { id: balanceId },
      select: {
        id: true,
        clienteId: true,
        nombreCliente: true,
        periodo: true,
        version: true,
      },
    });
    if (!referencia) {
      return { ok: false, message: "El balance ya no existe." };
    }

    const scope = await authorizePermiso(permiso, {
      clientId: referencia.clienteId,
    });
    if (!scope.ok) return { ok: false, message: scope.message };

    const umbralCorte = (await getUmbralesAlertas()).corte_saldo_final;
    const resultado = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(
        tx,
        `balance-eliminar:${referencia.clienteId}`,
      );

      // Revalida la referencia dentro de la transacción: otra sesión pudo
      // eliminarla mientras se abría el modal.
      const vigente = await tx.balancePruebaEncabezado.findUnique({
        where: { id: balanceId },
        select: { id: true, clienteId: true, periodo: true },
      });
      if (!vigente || vigente.clienteId !== referencia.clienteId) {
        return {
          ok: false as const,
          message: "El balance ya no existe.",
          balancesEliminados: 0,
          perfilesEliminados: 0,
        };
      }

      const plan = resolverAlcanceEliminacionBalance(alcance, vigente);
      const objetivos = await tx.balancePruebaEncabezado.findMany({
        where: plan.filtroBalance,
        select: { id: true, loteId: true, periodoFin: true, periodo: true, version: true, estaCongelado: true },
      });
      const ids = objetivos.map((balance) => balance.id);
      if (ids.length === 0) {
        return {
          ok: false as const,
          message: "No se encontraron balances para eliminar.",
          balancesEliminados: 0,
          perfilesEliminados: 0,
        };
      }

      // Conciliación EN FIRME: el balance conciliado por un módulo no se elimina.
      const cierresEnFirme = await cierresFirmesDeBalance(ids, tx);
      if (cierresEnFirme.length > 0) {
        await registrarIntentoBloqueado({ clienteId: referencia.clienteId, entidad: `${referencia.nombreCliente} · ${referencia.periodo}`, operacion: "Eliminar balance", cierres: cierresEnFirme });
        return {
          ok: false as const,
          message: mensajeConciliacionEnFirme(cierresEnFirme),
          balancesEliminados: 0,
          perfilesEliminados: 0,
        };
      }

      // Un balance cerrado se ABRE antes de eliminarlo (18/Oct/2026): nunca desaparece sin rastro un
      // balance contra el que los módulos estaban conciliando.
      const motivoCerrados = motivoEliminacionCerrados(
        alcance === "version" ? "esta versión" : alcance === "periodo" ? "este período" : "el historial del cliente",
        objetivos.filter((o) => o.estaCongelado),
      );
      if (motivoCerrados) {
        return { ok: false as const, message: motivoCerrados, balancesEliminados: 0, perfilesEliminados: 0 };
      }

      const conciliacionesVinculadas = await tx.reconciliation.count({
        where: { balancePrevalidadoId: { in: ids } },
      });
      if (conciliacionesVinculadas > 0) {
        return {
          ok: false as const,
          message: `No se puede eliminar: ${conciliacionesVinculadas} conciliación(es) conserva(n) este balance como evidencia prevalidada.`,
          balancesEliminados: 0,
          perfilesEliminados: 0,
        };
      }

      const balances = await eliminarBalancesEnTransaccion(tx, objetivos);
      const perfiles = plan.eliminaPerfiles
        ? await tx.perfilCargaBalance.deleteMany({
            where: { clienteId: referencia.clienteId },
          })
        : { count: 0 };

      // Al eliminar una versión, la anterior de su línea vuelve a ser la vigente del corte: se
      // recalculan las comparaciones de cada corte tocado, en la misma transacción.
      const cortes = [...new Map(objetivos.map((o) => [o.periodoFin.getTime(), o.periodoFin])).values()];
      const inconsistencias: { periodoFin: Date; nuevas: Awaited<ReturnType<typeof recalcularComparacionesDelCorteEn>>["nuevasInconsistencias"] }[] = [];
      for (const periodoFin of cortes) {
        const recalculo = await recalcularComparacionesDelCorteEn(tx, referencia.clienteId, periodoFin, umbralCorte);
        if (recalculo.nuevasInconsistencias.length > 0) inconsistencias.push({ periodoFin, nuevas: recalculo.nuevasInconsistencias });
      }

      return {
        ok: true as const,
        balancesEliminados: balances.count,
        perfilesEliminados: perfiles.count,
        inconsistencias,
      };
    }, { timeoutMs: 60_000 });

    if (!resultado.ok) return resultado;

    const user = await getCurrentUser();
    for (const corte of resultado.inconsistencias) {
      await auditarInconsistenciasCorte(referencia.clienteId, corte.periodoFin, corte.nuevas, user?.name ?? "Sistema");
    }
    const descripcionAlcance =
      alcance === "version"
        ? `versión ${referencia.version} de ${referencia.periodo}`
        : alcance === "periodo"
          ? `todas las versiones de ${referencia.periodo}`
          : "todo el historial del cliente y sus perfiles de carga";
    await logAudit({
      user: user?.name ?? "Sistema",
      action:
        alcance === "cliente_perfiles"
          ? "ELIMINÓ BALANCES Y PERFILES DE CARGA"
          : "ELIMINÓ BALANCE",
      entity: referencia.nombreCliente,
      detail: `${descripcionAlcance} · ${resultado.balancesEliminados} balance(s) · ${resultado.perfilesEliminados} perfil(es)`,
      clientId: referencia.clienteId,
    });

    revalidatePath("/balance");
    // La versión anterior vuelve a ser la vigente y los paneles del corte cambian.
    revalidatePath("/balance/[id]", "page");
    revalidatePath("/dashboard");
    if (alcance === "cliente_perfiles") revalidatePath("/config/perfiles-carga");

    return {
      ok: true,
      message:
        resultado.perfilesEliminados > 0
          ? `${resultado.balancesEliminados} balance(s) y ${resultado.perfilesEliminados} perfil(es) eliminados.`
          : `${resultado.balancesEliminados} balance(s) eliminado(s).`,
      balancesEliminados: resultado.balancesEliminados,
      perfilesEliminados: resultado.perfilesEliminados,
    };
  } catch (e) {
    return {
      ok: false,
      message: mensajeErrorBD("eliminarBalance", e),
    };
  }
}

/** Rechazo de negocio dentro de la transacción del reemplazo: revierte todo y se muestra tal cual. */
class ErrorReemplazoBalance extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErrorReemplazoBalance";
  }
}

/**
 * «Reemplazar el balance conciliado» (18/Oct/2026). Un balance con una conciliación de módulo en
 * firme no se elimina; si en su mismo corte hay otro que debe quedar en su lugar, se REEMPLAZA en
 * un solo acto: la conciliación pasa al nuevo, el viejo se elimina y el nuevo queda cerrado. Solo si
 * el nuevo es la versión vigente de su línea, tiene el prevalidador aprobado y sus cuentas en firme
 * son idénticas en saldo final y homologación (también su detalle por tercero en Cartera y CxP:
 * `evaluarReemplazoBalance`), y si, sin el viejo, todos los vigentes del corte coinciden con él
 * (`evaluarCierreBalance`, con las comparaciones del corte recalculadas en la misma transacción).
 * Lo hace quien puede cerrar balances del cliente (`balance:revisar`): el senior asignado y los
 * administradores (18/Oct/2026; antes exigía además `balance:eliminar`, solo de administradores).
 */
export async function reemplazarBalanceConciliado(input: { balanceNuevoId: number; balanceViejoId: number }): Promise<ActionState> {
  const revisar = await authorizePermiso(PERMISO_REVISION_BALANCE);
  if (!revisar.ok) return { ok: false, message: revisar.message };
  const nuevoId = parseId(input?.balanceNuevoId);
  const viejoId = parseId(input?.balanceViejoId);
  if (!nuevoId || !viejoId) return { ok: false, message: "Balance inexistente." };
  if (nuevoId === viejoId) return { ok: false, message: "Elige otro balance para reemplazar." };

  const referencias = await prisma.balancePruebaEncabezado.findMany({
    where: { id: { in: [nuevoId, viejoId] } },
    select: { id: true, clienteId: true, periodo: true },
  });
  const refNuevo = referencias.find((r) => r.id === nuevoId);
  const refViejo = referencias.find((r) => r.id === viejoId);
  if (!refNuevo || !refViejo) return { ok: false, message: "Alguno de los dos balances ya no existe." };
  if (refNuevo.clienteId !== refViejo.clienteId) return { ok: false, message: "Los dos balances deben ser del mismo cliente." };
  const clienteId = refNuevo.clienteId;
  const alcanceRevisar = await authorizePermiso(PERMISO_REVISION_BALANCE, { clientId: clienteId });
  if (!alcanceRevisar.ok) return { ok: false, message: alcanceRevisar.message };

  try {
    const [user, ctxAlertas] = await Promise.all([getCurrentUser(), contextoAlertas()]);
    const actor = user?.name ?? "Sistema";
    const umbralCorte = ctxAlertas.umbrales.corte_saldo_final;
    const resultado = await transaccionSerializable(async (tx) => {
      // Orden global: prevalidador-catalogo → balance-eliminar → balance-oficial (ordenados) →
      // conciliacion-cierre (ordenados) → balance-corte.
      await tomarCandadoTransaccion(tx, "prevalidador-catalogo");
      await tomarCandadoTransaccion(tx, `balance-eliminar:${clienteId}`);
      for (const texto of [...new Set([refNuevo.periodo, refViejo.periodo])].sort()) {
        await tomarCandadoTransaccion(tx, `balance-oficial:${clienteId}:${texto}`);
      }

      const [nuevo, viejo] = await Promise.all([
        tx.balancePruebaEncabezado.findUnique({ where: { id: nuevoId } }),
        tx.balancePruebaEncabezado.findUnique({ where: { id: viejoId } }),
      ]);
      if (!nuevo || !viejo || nuevo.clienteId !== clienteId || viejo.clienteId !== clienteId) {
        throw new ErrorReemplazoBalance("Alguno de los dos balances ya no existe.");
      }

      const cierresDelViejo = await cierresFirmesDeBalance([viejo.id], tx);
      for (const clave of [...new Set(cierresDelViejo.map((c) => `conciliacion-cierre:${clienteId}:${c.moduloCodigo}:${c.periodo}`))].sort()) {
        await tomarCandadoTransaccion(tx, clave);
      }
      // Relectura bajo candado: un desbloqueo concurrente pudo retirar alguno.
      const cierres = await cierresFirmesDeBalance([viejo.id], tx);
      const idsCierres = new Set(cierres.map((c) => c.id));

      const lineaDelNuevo = lineasDelCorte(await encabezadosDelCorte(tx, clienteId, nuevo.periodoFin))
        .find((l) => l.versiones.some((v) => v.id === nuevo.id));
      const conTercero = cierres.filter((c) => descriptorModulo(c.moduloCodigo)?.crucePorTercero.habilitado === true);
      const [bloqueadas, filasNuevas, contextoPrevalidador, conciliacionesFormales, terceroViejo, terceroNuevo] = await Promise.all([
        cuentasBloqueadas(clienteId, viejo, undefined, tx),
        tx.balancePruebaDetalle.findMany({
          where: { encabezadoId: nuevo.id },
          select: { cuenta8: true, cuenta6Russell: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
        }),
        cargarContextoPrevalidadorBalance(nuevo.id, tx),
        tx.reconciliation.count({ where: { balancePrevalidadoId: viejo.id } }),
        conTercero.length > 0 ? filasTerceroEnFirmeDeBalance(tx, viejo.id) : Promise.resolve(null),
        conTercero.length > 0 ? filasTerceroEnFirmeDeBalance(tx, nuevo.id) : Promise.resolve(null),
      ]);
      const filas = filasNuevas.map((f) => ({
        cuenta8: f.cuenta8, cuenta6Russell: f.cuenta6Russell,
        saldoInicial: Number(f.saldoInicial), debitos: Number(f.debitos), creditos: Number(f.creditos), saldoFinal: Number(f.saldoFinal),
      }));
      const mensajePrevalidador = mensajePrevalidadorParaCerrar(contextoPrevalidador);
      const evaluacion = evaluarReemplazoBalance({
        viejo,
        nuevo: { id: nuevo.id, clienteId: nuevo.clienteId, periodoFin: nuevo.periodoFin, esVigente: lineaDelNuevo?.vigente.id === nuevo.id },
        cierresDelViejo: cierres,
        bloqueadas: bloqueadas.filter((b) => idsCierres.has(b.cierre.id)).map((b) => ({ ...b, cierreId: b.cierre.id })),
        filasNuevas: filas,
        tercero: conTercero.map((cierre) => ({ cierre, conciliado: terceroViejo, nuevo: terceroNuevo })),
        mensajePrevalidador,
        conciliacionesFormales,
      });
      if (!evaluacion.ok) throw new ErrorReemplazoBalance(evaluacion.mensaje);

      // Las demás conciliaciones del mes de corte (contra otros balances) tampoco pueden quedar
      // contradichas por el nuevo.
      try {
        await exigirCargueCompatibleConCierres(clienteId, nuevo, filas, tx);
      } catch (e) {
        if (e instanceof ErrorConciliacionEnFirme) throw new ErrorReemplazoBalance(e.message);
        throw e;
      }

      // 1. La conciliación pasa al nuevo (su foto por cuenta no cambia: es idéntica).
      const cierreIds = [...idsCierres];
      await tx.conciliacionModuloCierre.updateMany({
        where: { id: { in: cierreIds } },
        data: { balanceEncabezadoId: nuevo.id, balancePeriodo: nuevo.periodo },
      });
      await tx.cuentaBloqueadaConciliacion.updateMany({
        where: { cierreId: { in: cierreIds } },
        data: { periodo: nuevo.periodo },
      });
      // 2. El viejo se abre (si estaba cerrado, su detalle es inmutable) y se elimina.
      if (viejo.estaCongelado) {
        await tx.balancePruebaEncabezado.update({ where: { id: viejo.id }, data: { estaCongelado: false } });
      }
      await eliminarBalancesEnTransaccion(tx, [viejo]);
      // 3. Sin el viejo, el nuevo tiene que poder cerrarse: comparaciones del corte al día.
      const recalculo = await recalcularComparacionesDelCorteEn(tx, clienteId, nuevo.periodoFin, umbralCorte);
      const cierre = evaluarCierreBalance({
        balanceId: nuevo.id,
        ...(await insumosCierreBalanceEn(tx, nuevo, umbralCorte)),
        mensajePrevalidador,
        saldosContrariosPendientes: (await resumenAlertasDeBalance(tx, nuevo.id, ctxAlertas)).naturaleza.pendientes,
      });
      if (!cierre.ok) throw new ErrorReemplazoBalance(`No se reemplazó: ${mensajeCierreBloqueado(cierre.bloqueo)}`);
      // 4. El nuevo queda cerrado.
      if (!nuevo.estaCongelado) {
        await tx.balancePruebaEncabezado.update({
          where: { id: nuevo.id },
          data: {
            estaCongelado: true,
            estado: ESTADO_CERRADO,
            congeladoPor: actor,
            congeladoEn: new Date(),
            descongeladoPor: null,
            descongeladoPorId: null,
            descongeladoEn: null,
            motivoDescongelado: null,
          },
        });
      }

      const nombreDe = (b: { periodo: string; aperturaBalance: string | null }) => nombreLinea(b);
      return {
        nuevo,
        viejo,
        cierres,
        nuevasInconsistencias: recalculo.nuevasInconsistencias,
        descripcion: descripcionReemplazo({
          viejo: { id: viejo.id, version: viejo.version, nombre: nombreDe(viejo) },
          nuevo: { id: nuevo.id, version: nuevo.version, nombre: nombreDe(nuevo) },
          cierres,
          cuentasEnFirme: evaluacion.cuentasEnFirme,
        }),
      };
    }, { timeoutMs: 60_000 });

    const { nuevo, viejo } = resultado;
    await auditarInconsistenciasCorte(clienteId, nuevo.periodoFin, resultado.nuevasInconsistencias, actor);
    await logAudit({
      user: actor,
      action: "REEMPLAZÓ BALANCE CONCILIADO",
      entity: `${nuevo.nombreCliente} · ${nuevo.periodo}`,
      detail: resultado.descripcion,
      clientId: clienteId,
    });
    await logAudit({
      user: actor,
      action: "ELIMINÓ BALANCE",
      entity: nuevo.nombreCliente,
      detail: `versión ${viejo.version} de ${viejo.periodo} · reemplazada por la ${nuevo.version} de ${nuevo.periodo} (#${nuevo.id})`,
      clientId: clienteId,
    });
    if (!nuevo.estaCongelado) {
      await logAudit({
        user: actor,
        action: "CERRÓ BALANCE",
        entity: `${nuevo.nombreCliente} · ${nuevo.periodo}`,
        detail: `Versión ${nuevo.version} · corte ${fechaCalendarioISO(nuevo.periodoFin)} · al reemplazar el balance conciliado #${viejo.id}`,
        clientId: clienteId,
      });
    }
    await createProcessNotification({
      clientId: clienteId, actorId: user?.id,
      actor: user?.name,
      text: "reemplazó el balance conciliado de",
      target: `${nuevo.nombreCliente} · ${viejo.periodo} ${viejo.version} → ${nuevo.periodo} ${nuevo.version}`,
    });
    revalidatePath("/", "layout");
    revalidatePath("/balance");
    revalidatePath(`/balance/${nuevo.id}`);
    revalidatePath(`/balance/${viejo.id}`);
    revalidatePath("/modulos/[codigo]/[id]", "page");
    const modulos = [...new Set(resultado.cierres.map((c) => c.moduloCodigo))].join(", ");
    return { ok: true, message: `Balance reemplazado: la conciliación de ${modulos} pasó a la ${nuevo.version}, la ${viejo.version} se eliminó y la ${nuevo.version} quedó cerrada.` };
  } catch (e) {
    if (e instanceof ErrorReemplazoBalance) return { ok: false, message: e.message };
    return { ok: false, message: mensajeErrorBD("reemplazarBalanceConciliado", e) };
  }
}
