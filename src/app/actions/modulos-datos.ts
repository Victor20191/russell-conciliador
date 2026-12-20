"use server";

// Server Actions del MOTOR genérico de importación de módulos (Inventarios piloto).
// Flujo: leer archivo → staging editable (borrador) → promover a oficial (detalle) →
// purga. Todo dirigido por el descriptor del módulo. Sin PUC ni partida doble.
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { randomUUID } from "crypto";
import * as z from "zod";
import prisma from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { documentoAuditoria, documentoConciliacion } from "@/lib/auditoria/documento-auditoria";
import { authorizePermiso } from "@/lib/rbac";
import { mensajeErrorBD, registrarError } from "@/lib/errores";
import type { ActionState } from "@/lib/definitions";
import { ingerir, leerCeldaFisicaArchivo, type GridHoja } from "@/lib/balance/extraccion/ingesta";
import { calcularHuella, huellasCandidatas } from "@/lib/balance/extraccion/huella";
import {
  bloqueoAnexoPorVerificacionesCriticasModulo,
  bloqueoVerificacionesCriticasModulo,
  descriptorModulo,
  type DescriptorModulo,
} from "@/lib/modulos/descriptores";
import { cargarCandidatosBalanceCruce, guardarEleccionBalanceCruce } from "@/lib/modulos/balance-cruce-servidor";
import { balancesQueSirvenCruce, describirBalanceCruce } from "@/lib/modulos/compuerta-cruce";
import {
  alcancesEliminacionModuloPermitidos,
  MENSAJE_HISTORIAL_MODULO_SOLO_ADMIN,
  motivoEliminacionPorCierre,
  parseAlcanceEliminacionModulo,
  resolverAlcanceEliminacionModulo,
  type AlcanceEliminacionModulo,
} from "@/lib/modulos/alcance-eliminacion";
import {
  cedulaModulo,
  cuentaAsignableCedula,
  longitudesCedula,
  prefijosCuentaModulo,
  type CedulaModulo,
} from "@/lib/modulos/cuentas-modulo";
import {
  cedulaDelCargue,
  llaveAsignacion,
  separarCuentasCedula,
} from "@/lib/modulos/asignacion-periodo";
import { SpecModuloSchema, type SpecModulo } from "@/lib/modulos/extraccion/esquema";
import { sugerirSpec } from "@/lib/modulos/extraccion/sugerir";
import { confirmarAsistenciaInventario } from "@/lib/modulos/asistencia-inventario-confirmacion";
import { leerPropuestaPatronDeLote } from "@/lib/modulos/patrones/propuesta-lote";
import { avisoDelArchivo, avisoSinNomina, impedimentoArchivo, type AvisoArchivo } from "@/lib/modulos/extraccion/archivo-apto";
import { mensajeSinPatron, rechazoFormatoPropio } from "@/lib/modulos/patrones/sin-patron";
import { leerDestinoAjuste, MENSAJE_AJUSTE_SOLO_ADMIN, motivoNoModificable } from "@/lib/modulos/patrones/ajuste-correccion";
import { motivoNoVersionable, notaVersionDeCorreccion } from "@/lib/modulos/patrones/ajuste-correccion-mapeo";
import { ErrorAjustePatron, guardarAjusteEnPatron, type AjusteGuardado, type AjusteParaPatron } from "@/lib/modulos/patrones/ajuste-correccion-servidor";
import { guardarMuestraRecortada } from "@/lib/modulos/patrones/muestra-recortada-servidor";
import { filaExcelDe } from "@/lib/modulos/filas-excel";
import { agrupadorDeDescriptor, faltaAgrupador } from "@/lib/modulos/etiqueta-agrupador";
import { procesoErpDeModulo } from "@/lib/erp-procesos";
import { leerAsistenciaInventario } from "@/lib/modulos/asistencia-inventario-estado";
import { confirmacionValor, detalleAuditoriaValor } from "@/lib/modulos/extraccion/valor-sin-impuestos";
import { textoValorFormula, tieneValorFormula } from "@/lib/modulos/extraccion/valor-formula";
import { letraColumnaModulo, modoClasificadorDe, normalizarSpecModulo, normalizarSpecModuloArchivo, validarSpecModulo } from "@/lib/modulos/perfil-modulo";
import { transformarModulo, resultadoAReconciliacion } from "@/lib/modulos/extraccion/transformar";
import { esNombrable, lecturaAgrupadorDeLote, nombreFinalAgrupador, normalizarNombreClasificador, prefijoDeLectura } from "@/lib/modulos/nombre-clasificador";
import { aCeldaMuestra, textoCeldaMuestra, vistaAnalisisHoja, type CeldaMuestra } from "@/lib/modulos/extraccion/vista-analisis";
import type { PieReconocido } from "@/lib/modulos/extraccion/pie-reporte";
import type { FilaRotuloGranTotal } from "@/lib/modulos/extraccion/rotulo-gran-total";
import { avisarPieSinReconocer } from "@/lib/modulos/aviso-pie-servidor";
import { aplicarPatronASpec } from "@/lib/modulos/patrones/aplicar";
import { mapeoDeCarga, respuestasCargaDeFormulario, type RespuestasCarga } from "@/lib/modulos/mapeo-de-carga";
import { datosCorreccionDeLote, lecturaParaCorregir } from "@/lib/modulos/correccion-lectura";
import { esContenidoActivos, INFO_CONTENIDO_ACTIVOS, leerContenidoActivosDeLote } from "@/lib/modulos/activos/contenido-archivo";
import { guardaQueTrae, leerQueTrae } from "@/lib/modulos/que-trae";
import {
  agregarContenidoArchivo,
  detalleAuditoriaContenido,
  esContenidoArchivo,
  esSignoNotasCredito,
  esSignoVentas,
  exigeSignoNotasCredito,
  exigeSignoVentas,
  INFO_CONTENIDO_ARCHIVO,
  leerContenidoArchivos,
  leerContenidoDeLote,
  MENSAJE_CONTENIDO_ARCHIVO,
  mensajeSignoNotasCredito,
  mensajeSignoVentas,
  type ContenidoArchivoCargue,
  type VigentePeriodoModulo,
} from "@/lib/modulos/ingresos/contenido-archivo";
import { coincidenciasPorVersion, mejorVersion } from "@/lib/modulos/patrones/mejor-version";
import { totalConFormato, totalConVersion } from "@/lib/modulos/patrones/total-por-version";
import type { TotalVersion } from "@/lib/modulos/patrones/total-version";
import { detalleAuditoriaContenidoDistinto } from "@/lib/modulos/patrones/contenido-version";
import { contenidoCargadoDe } from "@/lib/modulos/patrones/contenido-version-servidor";
import { descripcionVersion, versionesCoincidentes, type DescripcionVersion, type VersionCoincidente } from "@/lib/modulos/patrones/versiones-coincidentes";
import { probarMapeo } from "@/lib/modulos/patrones/prueba-mapeo";
import { MENSAJE_TIPO_FORMATO } from "@/lib/modulos/patrones/revision-mapeo";
import type { ResultadoPruebaMapeo } from "@/lib/modulos/extraccion/vista-prueba-mapeo";
import { encabezadoParaGuardar } from "@/lib/modulos/patrones/rotulos";
import {
  elegirFormatoManual,
  formatosManualesCoincidentes,
  leerPropuestaFormatoManualDeLote,
  mismoFormatoManual,
  perfilAnteriorExacto,
  vistaFormatoManual,
  type FormatoCoincidente,
  type FormatoManualAnalisis,
  type PropuestaFormatoManual,
} from "@/lib/modulos/formatos-manuales";
import { formatosManualesDelCliente, guardarFormatoManualConfirmado } from "@/lib/modulos/formatos-manuales-servidor";
import { aplicativoConfirmadoDeCarga, versionesPatronCandidatas } from "@/lib/modulos/patrones/servidor";
import type { ResumenPeriodo } from "@/lib/modulos/nomina/periodo";
import { claveConsolidado, partirClaveConsolidado } from "@/lib/modulos/nomina/clave-consolidado";
import { CAPA_CATALOGO, CAPA_MANUAL } from "@/lib/modulos/nomina/memoria-capas";
import { CLASES_NOMINA, cuentaArchivoValida } from "@/lib/modulos/nomina/homologacion";
import {
  AGRUPAR_POR_DEFECTO,
  agruparPorDeEncabezado,
  agruparPorDeLote,
  agruparPorMapeadas,
  detalleAuditoriaAgruparPor,
  etiquetaAgruparPor,
  OPCIONES_AGRUPAR_POR,
  type AgruparPorNomina,
} from "@/lib/modulos/nomina/agrupar-por";
import { estadoCatalogoDelArchivo } from "@/lib/modulos/nomina/catalogo-conceptos-servidor";
import { motivoCierreCatalogo } from "@/lib/modulos/nomina/estado-catalogo";
import { esImputable, promoverStaging, SIN_CLASIFICAR, type FilaStagingModulo } from "@/lib/modulos/promocion";
import { CLAVE_MONEDA, CLAVE_TRM, datosConExtrasCartera, filaCarteraDesdeDetalle, rotulosDeEdades } from "@/lib/modulos/cartera/detalle-cartera";
import { columnasDetalleModulo, conColumnaDiferencia, type ColumnaDetalle } from "@/lib/modulos/cartera/columnas-cartera";
import { filtrarFilasDetalleModulo, hayFiltrosDetalleModulo } from "@/lib/modulos/filtros-detalle-modulo";
import { normalizarOrden, ordenarFilas } from "@/lib/modulos/orden-tabla";
import { valorOrdenFiltroDetalle } from "@/lib/modulos/celda-detalle-modulo";
import { conservaSaldoDeclarado, esRenglonEstructura, valorAlIncluir } from "@/lib/modulos/renglones-archivo";
import { enTandas, planCambiosBorrador } from "@/lib/modulos/cambios-borrador-escritura";
import { grupoDeFila, type FilaBorrador, type PaginaFilasBorrador } from "@/lib/modulos/borrador-resumen";
import { agruparPorDisponiblesLote, conteoDelGrupo, filasDelGrupo, filasDelLote, filasDelLotePorNumero } from "@/lib/modulos/borrador-servidor";
import { normalizarEnfoque } from "@/lib/modulos/enfoque-filas";
import { agruparPorDisponibles, ladosDelCargueActivos, nombresConceptoDelCargue, nombresCuentasCliente, paginaDetalleCargue, type FilaDetalleCargue } from "@/lib/modulos/cargue-servidor";
import { planEscrituraConsolidacion } from "@/lib/modulos/consolidacion-escritura";
import { esTipoFormatoCartera, esTipoFormatoDeclarable, formatoArchivoCartera, leerFormatosCartera, MENSAJE_FORMATO_NO_CONCILIABLE, nivelCarteraDeSpec, tipoFormatoCartera } from "@/lib/modulos/cartera/tipo-formato";
import { validarTrm } from "@/lib/modulos/cartera/moneda";
import { fechaISO as fechaDeCelda } from "@/lib/modulos/cartera/fecha-corte";
import { fechaCorteSugeridaDe, motivoFechaFutura, motivoPeriodoFuturo } from "@/lib/fecha-cargue";
import { resolverOrigenCartera } from "@/lib/modulos/cartera/origen-cartera";
import { fechaCalendarioISO, fechaCalendarioPrisma } from "@/lib/fecha-hora";
import { getTRM } from "@/lib/ia/trm";
import { materializarSaldosTercero, type NivelCartera } from "@/lib/modulos/cartera/saldos-tercero";
import { normalizarTerceroCartera } from "@/lib/modulos/cartera/tercero-cartera";
import { hojaSugerida, seleccionarHojaModulo } from "@/lib/modulos/extraccion/seleccion-hoja";
import { hojaPorNombre } from "@/lib/modulos/extraccion/hoja-por-nombre";
import type { TotalesRecomendados } from "@/lib/modulos/extraccion/respuesta-totales";
import { controlSubtotales } from "@/lib/modulos/subtotales";
import {
  diferenciaAjustada,
  marcaPorDetalle,
  diferenciaAjustadaModulo,
  MAX_NOTA_MARCA,
  normalizarClaveTercero,
  siguienteNumeroMarca,
  type DimensionMarca,
  motivoNoPasarMarca,
  validarNoModulares,
  totalNoContabilizado,
  validarClasificadoresNoModulares,
  validarNotaMarca,
  validarReferenciaAnexo,
  leerDimensionMarca,
} from "@/lib/modulos/marcas-cruce";
import { persistirSoportesMarca, prepararSoportesMarca, soportesDelFormulario } from "@/lib/modulos/marcas-adjuntos-servidor";
import { almacenamientoDisponible, eliminarObjeto, obtenerObjeto, subirObjeto } from "@/lib/storage/objetos";
import { rolesLlaveItemDe, clavesDeDetalle, decidirCarga, remapFilas } from "@/lib/modulos/fraccionamiento";
import { observacionesSinAnexo, parsearAnexosConLote } from "@/lib/modulos/archivos-carga";
import { contenidosSinArchivo, medirTramos, rangoDeFilas, totalesComprobados, tramosDelCargue, validacionSinArchivo } from "@/lib/modulos/reparto-archivos";
import {
  carpetaArchivoOriginalModulo,
  claveArchivoOriginalModulo,
  datosArchivoOriginalConservado,
  datosArchivoOriginalConCargueEliminado,
  datosArchivoOriginalDescartado,
  datosArchivoOriginalNoProcesable,
  datosArchivoOriginalPromovido,
  datosArchivoOriginalRecibido,
  huellaSha256Archivo,
  tipoContenidoArchivo,
} from "@/lib/modulos/archivo-original";
import { getCatalogoPrevalidador } from "@/lib/parametros/prevalidador";
import { resolverDescriptorVigente, type ContextoCuentasConciliacion } from "@/lib/parametros/cuentas-conciliacion";
import { cuentasConciliacionDe, paresDepreciacionDe, subgruposConciliacionDe } from "@/lib/modulos/cuentas-conciliacion";
import { tomarCandadoTransaccion, transaccionSerializable, type TransactionClient } from "@/lib/concurrency";
import { cargarInsumosCruceModulo, construirCruceContableModulo } from "@/lib/modulos/cruce-contable-servidor";
import { CLAVE_SIN_CUENTA, normalizarClaveCruce } from "@/lib/modulos/cruce-contable";
import { cargarContextoPrevalidadorBalance } from "@/lib/balance/prevalidador/servidor";
import { cruceTerceroDeCargue } from "@/lib/modulos/cruce-tercero-servidor";
import { validarEmparejamientoContable, validarEmparejamientoTercero } from "@/lib/modulos/cartera/cruce-tercero-cartera";
import { ETIQUETA_SENAL, notaDeSugerencia, type SugerenciaEmparejamiento } from "@/lib/modulos/cartera/coherencia-tercero";
import { evidenciaCruceTercero } from "@/lib/conciliacion/evidencia-cruce-tercero";
import {
  alcanceDelCierre,
  cuentasBloqueoDelModulo,
  cuentasRussellDelCruce,
  ESTADO_CIERRE_DESBLOQUEADO,
  ESTADO_CIERRE_FIRME,
  evaluarCierreConciliacion,
  validarJustificacionDesbloqueo,
} from "@/lib/conciliacion/cuentas-bloqueo";
import {
  autorizarCierreConciliacion,
  exigirPeriodoAbierto,
  exigirPeriodoAbiertoDeCargue,
  respuestaPeriodoEnFirme,
} from "@/lib/conciliacion/verificar-bloqueo";
import { construirCopiaCierre } from "@/lib/conciliacion/copia-cierre";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import { UMBRAL_CEDULA_MODULOS } from "@/lib/balance/umbrales-alertas";
import { alertasConComentarioDelCargue, cargarValidacionesTercero } from "@/lib/modulos/comentarios-alertas-servidor";
import { motivoReporteConErrores } from "@/lib/modulos/cartera/reporte-con-errores";
import { fechaCorteDelBorrador, reporteConErroresDelLote } from "@/lib/modulos/cartera/reporte-con-errores-servidor";

const rutaModulo = (codigo: string) => `/modulos/${codigo.toLowerCase()}`;
/** Las dos pantallas que listan lotes: datos cargados (aviso de pendientes) e índice de borradores. */
function revalidarListadosModulo(codigo: string) {
  revalidatePath(rutaModulo(codigo));
  revalidatePath(`${rutaModulo(codigo)}/borradores`);
}
// Marca de idempotencia de un anexo (modo "agregar"): se guarda al final de las
// observaciones del encabezado vigente para poder detectar un reintento del mismo
// `loteId` (el anexo NO crea un encabezado propio, así que no puede reutilizar la
// idempotencia por `ModuloDatoEncabezado.loteId` que sí tiene el modo "version").
const marcaAnexoModulo = (loteId: string) => `[lote:${loteId}]`;
const LOTE_STAGING_MODULO = 2_000;

/**
 * Rechazo DELIBERADO de la confirmación de un borrador (regla de negocio, no fallo de BD): su
 * mensaje ya le dice al usuario qué corregir y se muestra tal cual. Se lanza dentro de la
 * transacción para revertirla; sin esta clase el `catch` lo traducía con `mensajeErrorBD` y el
 * usuario solo veía «Ocurrió un error al procesar la operación en la base de datos» (TKT-77: un
 * borrador de CxP sin filas imputables).
 */
class ErrorCargueModulo extends Error {}

/**
 * Un cargue de cartera solo se promueve si TODO su saldo quedó atribuido a algún tercero.
 *
 * La conciliación de este módulo es por NIT: un cargue cuyo total cuadra pero cuyo detalle
 * no se puede repartir entre terceros produciría una pantalla de terceros incompleta y un
 * cruce que parece tener diferencias donde solo hay lectura a medias. Es preferible
 * rechazarlo con el monto a la vista —el usuario corrige el mapeo y vuelve a cargar— que
 * dejar pasar un dato que nadie va a poder explicar.
 */
function exigirCarteraAtribuida(sinAtribuir: { filas: number; monto: number }) {
  if (sinAtribuir.monto === 0) return;
  const monto = sinAtribuir.monto.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  throw new ErrorCargueModulo(
    `No se pudo identificar el tercero de ${sinAtribuir.filas} fila(s) por $ ${monto}. `
    + "La conciliación de cartera es por NIT, así que el cargue se revirtió: revisa el mapeo "
    + "de la columna del NIT en el borrador y vuelve a cargarlo.",
  );
}

/**
 * Reconstruye `cartera_saldo_tercero` de un cargue ENTERO a partir de su detalle.
 *
 * Se rehace completo, no de forma incremental, por dos razones: es idempotente (un anexo
 * que se reintenta no duplica nada) y deja explícito que la tabla es un DERIVADO —si
 * alguna vez discrepa del detalle, el detalle manda y esto lo repara.
 *
 * Devuelve lo que no se pudo atribuir a ningún tercero. El llamador decide qué hacer con
 * ello: nunca se descarta en silencio, que es justo el defecto que esta tabla evita.
 */
async function materializarCarteraEnTransaccion(
  tx: TransactionClient,
  encabezadoId: number,
  loteId: string,
  nivelImputable: NivelCartera,
): Promise<{ filas: number; monto: number }> {
  const detalle = await tx.moduloDatoDetalle.findMany({
    where: { encabezadoId },
    select: {
      filaNum: true, valor: true, datos: true,
      nivel: true, imputable: true, cuentaCliente: true, origenCartera: true,
    },
    orderBy: { filaNum: "asc" },
  });

  const { saldos, sinAtribuir } = materializarSaldosTercero(
    detalle.map((d) => filaCarteraDesdeDetalle(
      {
        filaNum: d.filaNum,
        valor: Number(d.valor),
        datos: (d.datos ?? {}) as Record<string, unknown>,
        nivel: d.nivel,
        imputable: d.imputable,
        cuentaCliente: d.cuentaCliente,
        origenCartera: d.origenCartera,
      },
      nivelImputable,
    )),
    { loteId, nivelImputable },
  );

  await tx.saldoTerceroModulo.deleteMany({ where: { encabezadoId } });
  for (let i = 0; i < saldos.length; i += LOTE_STAGING_MODULO) {
    await tx.saldoTerceroModulo.createMany({
      data: saldos.slice(i, i + LOTE_STAGING_MODULO).map((s) => ({
        encabezadoId,
        loteId: s.loteId,
        nivel: s.nivel,
        origen: s.origen,
        cuentaCliente: s.cuentaCliente,
        origenCartera: s.origenCartera,
        claveTercero: s.claveTercero,
        nitOriginal: s.nitOriginal,
        dv: s.dv,
        sucursal: s.sucursal,
        nombre: s.nombre,
        saldo: s.saldo,
        saldoReportado: s.saldoReportado,
        sumaEdades: s.sumaEdades,
        edades: (s.edades ?? undefined) as Prisma.InputJsonValue | undefined,
        documentos: s.documentos,
        diasMax: s.diasMax,
      })),
    });
  }
  return sinAtribuir;
}
const TIMEOUT_TRANSACCION_MODULO_MS = 15 * 60 * 1000;
const tamArchivo = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};
const fechaISO = (v: FormDataEntryValue | null): Date | null => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const fecha = new Date(`${s}T00:00:00`);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
};

const DocumentacionArchivoModuloSchema = z.object({
  softwareOrigen: z.string().trim().max(160, "El software de origen es demasiado largo.").transform((v) => v || null),
  ubicacionOrigen: z.string().trim().max(500, "La ubicación de origen es demasiado larga.").transform((v) => v || null),
  reflejoContableEsperado: z.string().trim().max(4000, "El reflejo contable esperado es demasiado largo.").transform((v) => v || null),
});

function documentacionDesdeFormulario(formData: FormData) {
  return DocumentacionArchivoModuloSchema.safeParse({
    softwareOrigen: String(formData.get("softwareOrigen") ?? ""),
    ubicacionOrigen: String(formData.get("ubicacionOrigen") ?? ""),
    reflejoContableEsperado: String(formData.get("reflejoContableEsperado") ?? ""),
  });
}

type DocumentacionArchivoModuloValidada = z.infer<typeof DocumentacionArchivoModuloSchema>;

/** En una recepción existente, omitir un campo significa «conservar lo documentado»,
 * no «borrarlo». El vaciado explícito sigue disponible desde el editor de Bitácora. */
function cambiosDocumentacionPresentes(
  formData: FormData,
  documentacion: DocumentacionArchivoModuloValidada,
): Partial<DocumentacionArchivoModuloValidada> {
  const cambios: Partial<DocumentacionArchivoModuloValidada> = {};
  if (formData.has("softwareOrigen")) cambios.softwareOrigen = documentacion.softwareOrigen;
  if (formData.has("ubicacionOrigen")) cambios.ubicacionOrigen = documentacion.ubicacionOrigen;
  if (formData.has("reflejoContableEsperado")) cambios.reflejoContableEsperado = documentacion.reflejoContableEsperado;
  return cambios;
}

function mensajeErrorLecturaArchivoModulo(contexto: string, e: unknown): string {
  registrarError(contexto, e);
  const mensaje = e instanceof Error ? e.message.trim() : "";
  if (/^(No se pudo leer|El formato|Formato de archivo)/i.test(mensaje)) return mensaje;
  return "No se pudo leer el archivo. Si es un Excel, ábrelo, guárdalo nuevamente como .xlsx e intenta otra vez.";
}

// Datos para el editor de mapeo (`vistaAnalisisHoja`): encabezado + filas de muestra alineadas por
// columna, de la MISMA grilla del servidor. `CeldaMuestra` se importa desde
// `@/lib/modulos/extraccion/vista-analisis`: un archivo "use server" NO debe re-exportar tipos
// (`export type { X }`), porque el build con Turbopack lo trata como export en runtime y el módulo
// revienta al cargar («CeldaMuestra is not defined»), tumbando TODAS las acciones de la página.

export type AnalisisModulo = {
  ok: boolean;
  message?: string;
  /** Identifica el original ya conservado; se reutiliza al crear el borrador. */
  recepcionLoteId?: string;
  hoja?: string;
  hojas?: string[];
  totalFilas?: number;
  ancho?: number;
  /**
   * Columnas vacías con que empieza la hoja (`GridHoja.columnaInicial`). Las columnas del spec son
   * relativas a la grilla; el asistente suma este desplazamiento para mostrar la letra de Excel.
   */
  columnaInicial?: number;
  /**
   * Fila de Excel de las primeras filas de la grilla (la lectura se salta las vacías): el editor
   * muestra y recibe las filas como se ven en Excel (`src/lib/modulos/filas-excel.ts`).
   */
  filasExcel?: number[];
  encabezado?: CeldaMuestra[];
  muestraFilas?: CeldaMuestra[][];
  /**
   * ÚLTIMAS filas con contenido de la hoja, con su número de fila real. Los archivos
   * declaran su total AL PIE (a veces en un cuadro de cierre sin rótulos), fuera del
   * alcance de `muestraFilas`, que solo trae las primeras. Sin esto, el selector manual de
   * la fila de total no puede ofrecer la celda que hay que señalar.
   */
  muestraCola?: { filaNum: number; celdas: CeldaMuestra[] }[];
  /** Patrón nuevo: qué responder en «¿El archivo trae subtotales o un total al pie?» y por qué. */
  totalesRecomendados?: TotalesRecomendados;
  /** Pies de página que se reconocen solos en la hoja: la carga los da como respuesta propuesta. */
  piesReconocidos?: PieReconocido[];
  /** Filas rotuladas «Total general»: con «No trae totales» se sumarían como renglones. */
  rotulosGranTotal?: FilaRotuloGranTotal[];
  spec?: SpecModulo;
  // «patron»: el mapeo sale de la versión del patrón del aplicativo que coincidió con el archivo.
  // «perfil» / «ia»: archivo manual, con el perfil del cliente o la heurística.
  origen?: "perfil" | "ia" | "patron";
  /**
   * Camino de la carga: «patron» (el archivo coincide con un patrón del aplicativo y se lee sin
   * mapear), «sin_patron» (no coincide: la carga se detiene hasta que un administrador cree el
   * patrón en «Patrones») o «manual» (aplicativo
   * «Formato propio», código MANUAL: se mapea a mano y se memoriza por cliente).
   */
  modo?: "patron" | "sin_patron" | "manual";
  aplicativo?: { id: number; nombre: string; manual: boolean };
  /** La versión con que se lee y lo que dice de sí misma (qué trae y qué lee, en palabras). */
  coincidencia?: DescripcionVersion & {
    versionId: number;
    version: number;
    porcentaje: number;
    estado: "aprobada" | "pendiente" | "validada_cliente";
    advertencias: string[];
  };
  /**
   * El archivo coincide con más de una versión del patrón: todas, la propuesta primero, y por qué
   * se propone. La carga deja escoger otra (se vuelve a analizar con `patronVersionId`).
   */
  versionesCoincidentes?: { versiones: VersionCoincidente[]; motivo: string | null };
  sinPatron?: {
    totalVersiones: number;
    mejor: { version: number; porcentaje: number; hoja: string; faltantes: string[]; faltantesRequeridos: string[] } | null;
  };
  /**
   * «Formato propio»: el formato del cliente que coincidió con el archivo (21/Oct/2026), con
   * su % —o sin él, si es un perfil anterior reconocido por su huella exacta—. Ausente = el mapeo
   * es la sugerencia automática.
   */
  formatoManual?: FormatoManualAnalisis;
  /** Coinciden varios formatos propios del cliente: todos, el propuesto primero, y por qué se propone. */
  formatosCoincidentes?: { formatos: FormatoCoincidente[]; motivo: string | null };
  /** Cartera y CxP: el archivo no trae documento ni edades, así que no sirve para conciliar. */
  advertenciaFormato?: string;
  /**
   * El archivo no sirve para el módulo, o hay que saber algo antes de usarlo (`archivo-apto.ts`). No
   * llega si un patrón o un formato propio coincide: ese formato ya se aprobó. También acompaña al
   * rechazo de un balance o de un libro sin nómina, con el texto para pedir el archivo correcto.
   */
  avisoArchivo?: AvisoArchivo;
  /**
   * El libro trae otra hoja con exactamente el mismo formato que la elegida. No se bloquea
   * —a veces es legítimo—, pero se avisa: si es el mismo reporte exportado en otro momento,
   * los totales de cada hoja cuadran por sí solos y ningún control detectaría la equivocada.
   * En Cartera y CxP explica además qué hojas del libro no se tomaron (balances, hojas de
   * trabajo) y cuáles otras también parecen un auxiliar.
   */
  advertenciaHojas?: string;
  /**
   * Nómina: meses (o rangos, en un acumulado) que trae el archivo con el mapeo propuesto,
   * con filas y valor de cada uno. Muestra qué entra al corte que declara el usuario.
   */
  periodosDetectados?: ResumenPeriodo[];
  /**
   * Ingresos: el cargue vigente del período elegido, si existe. Con él el modal ofrece agregar un
   * archivo de notas crédito, devoluciones o notas débito a ese cargue en vez de crear una versión nueva que lo reemplace.
   */
  vigentePeriodo?: VigentePeriodoModulo | null;
  /**
   * Nómina («Agrupar por»): la última agrupación que usó el cliente con ESE patrón (o, sin patrón,
   * en su último cargue del módulo). Con ella la pregunta del cargue llega pre-marcada; el usuario
   * la confirma o la cambia. null = sin historial.
   */
  agruparPorUltimo?: { agruparPor: AgruparPorNomina; origen: "patron" | "cliente" } | null;
};

/**
 * Nómina: con qué agrupación llega pre-marcada la pregunta «¿Cómo agrupar los conceptos?». Con
 * patrón, la del último cargue del cliente leído con esa versión; sin patrón, la de su último cargue
 * del módulo. Un cargue anterior a la pregunta (null) agrupaba por código. Nunca bloquea el análisis.
 */
async function ultimoAgruparPor(
  descriptor: DescriptorModulo,
  clienteId: number,
  patronVersionId: number | null,
): Promise<AnalisisModulo["agruparPorUltimo"]> {
  if (!descriptor.consolidado) return null;
  try {
    const ultimo = await prisma.moduloDatoEncabezado.findFirst({
      where: { clienteId, moduloCodigo: descriptor.codigo, ...(patronVersionId != null ? { patronVersionId } : {}) },
      orderBy: [{ ultimaCarga: "desc" }, { id: "desc" }],
      select: { agruparPor: true },
    });
    return ultimo ? { agruparPor: agruparPorDeEncabezado(ultimo.agruparPor), origen: patronVersionId != null ? "patron" : "cliente" } : null;
  } catch (e) {
    registrarError("analizarArchivoModulo.ultimoAgruparPor", e);
    return null;
  }
}

/**
 * El cargue vigente (oficial) de un período, para la oferta de agregar al cargar (Ingresos, Activos
 * fijos, Cartera, CxP y Nómina). Misma llave que la promoción: cliente, módulo, período y oficial.
 */
async function vigenteDelPeriodo(
  descriptor: NonNullable<ReturnType<typeof descriptorModulo>>,
  clienteId: number,
  periodo: string,
): Promise<VigentePeriodoModulo | null> {
  const conOferta = descriptor.confirmarContenidoEnCarga || descriptor.confirmarContenidoActivosEnCarga || descriptor.preguntaDestinoEnCarga;
  if (!conOferta || !/^\d{4}-\d{2}$/.test(periodo)) return null;
  const [vigente, cierre] = await Promise.all([
    prisma.moduloDatoEncabezado.findFirst({
      where: { clienteId, moduloCodigo: descriptor.codigo, periodo, esOficial: true },
      select: { id: true, version: true, periodo: true, total: true, filas: true, estaCongelado: true, contenidoArchivos: true },
    }),
    prisma.conciliacionModuloCierre.findFirst({
      where: { clienteId, moduloCodigo: descriptor.codigo, periodo, estado: ESTADO_CIERRE_FIRME },
      select: { id: true },
    }),
  ]);
  if (!vigente) return null;
  // Activos fijos: qué lados trae el cargue vigente (costo, depreciación o los dos), para ofrecer
  // agregarle el archivo que le falta en vez de reemplazarlo con una versión nueva.
  const rolDepreciacion = descriptor.cedula?.valorRelacionado?.rol;
  const lados = descriptor.confirmarContenidoActivosEnCarga && rolDepreciacion
    ? await ladosDelCargueActivos(vigente.id, rolDepreciacion)
    : null;
  return {
    encabezadoId: vigente.id,
    version: vigente.version,
    periodo: vigente.periodo,
    total: Number(vigente.total),
    filas: vigente.filas,
    congelado: vigente.estaCongelado,
    enFirme: cierre != null,
    contenidos: leerContenidoArchivos(vigente.contenidoArchivos)?.map((c) => c.contenido) ?? null,
    lados,
  };
}

const mismoSpecModulo = (a: SpecModulo, b: SpecModulo): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Hoja a importar: la elegida explícitamente por el usuario; si no eligió ninguna,
 * la HOJA PREFERIDA del cliente para este módulo (Configuración › Perfiles de carga)
 * cuando existe en el libro; y si no, la primera. Mismo criterio que la carga de
 * balance con `ajustes_carga_balance.hojaPreferida`.
 */
async function resolverHojaModulo(
  hojas: { nombre: string; oculta?: boolean }[],
  hojaElegida: string,
  clienteId: number,
  moduloCodigo: string,
  /** Hoja propuesta por contenido (`seleccionarHojaModulo`); sin ella, la primera VISIBLE del libro. */
  propuesta: string | null = null,
): Promise<string | null> {
  const elegida = hojaPorNombre(hojas, hojaElegida);
  if (elegida) return elegida.nombre;
  if (!hojaElegida) {
    const ajustes = await prisma.ajustesCargaModulo.findUnique({
      where: { clienteId_moduloCodigo: { clienteId, moduloCodigo } },
      select: { hojaPreferida: true },
    });
    const preferida = hojaPorNombre(hojas, ajustes?.hojaPreferida?.trim());
    if (preferida) return preferida.nombre;
  }
  // Una hoja oculta (resto de la plantilla del auditor) solo se toma si el usuario la nombra.
  return propuesta ?? hojas.find((h) => !h.oculta)?.nombre ?? hojas[0]?.nombre ?? null;
}

export type PreferenciasCargaModulo = {
  ok: boolean;
  message?: string;
  hojaPreferida: string | null;
  observaciones: string | null;
};

/**
 * Preferencias de carga del cliente en un módulo (`ajustes_carga_modulo`), para que el
 * modal de carga preseleccione la hoja preferida y muestre las notas del equipo al
 * elegir el cliente. Se editan en Configuración › Perfiles de carga (admin-only); aquí
 * solo se LEEN con el permiso operativo del módulo y alcance de lectura sobre el cliente.
 */
export async function preferenciasCargaModulo(clienteId: number, moduloCodigo: string): Promise<PreferenciasCargaModulo> {
  const vacio: PreferenciasCargaModulo = { ok: false, hojaPreferida: null, observaciones: null };
  const codigo = String(moduloCodigo ?? "").trim().toUpperCase();
  if (!descriptorModulo(codigo)) return { ...vacio, message: "Módulo no soportado." };
  const cid = Number(clienteId);
  if (!Number.isInteger(cid) || cid <= 0) return { ...vacio, message: "Cliente inválido." };
  const authz = await authorizePermiso("modulos_datos:crear", { clientId: cid, modo: "lectura" });
  if (!authz.ok) return { ...vacio, message: authz.message };
  try {
    const ajustes = await prisma.ajustesCargaModulo.findUnique({
      where: { clienteId_moduloCodigo: { clienteId: cid, moduloCodigo: codigo } },
      select: { hojaPreferida: true, observaciones: true },
    });
    return {
      ok: true,
      hojaPreferida: ajustes?.hojaPreferida?.trim() || null,
      observaciones: ajustes?.observaciones?.trim() || null,
    };
  } catch (e) {
    return { ...vacio, message: mensajeErrorBD("preferenciasCargaModulo", e) };
  }
}

// ============================================================
// ANALIZAR: primero conserva el original y después devuelve la grilla del servidor +
// spec sugerido. El token de recepción permite que LEER reutilice la misma bitácora
// y el mismo objeto, sin duplicarlos al crear el borrador.
// ============================================================
/** Lo que el rechazo dice que no se puede hacer con la conciliación del período en firme. */
const OPERACION_CARGA = "cargar otro archivo ni otra versión de ese período";

/**
 * Con la conciliación del período EN FIRME no entra otro archivo («Agregar archivo») ni una versión
 * nueva: el cargue conciliado es el papel de trabajo. El período sale del cargue destino si es un
 * anexo, o del que declaró el formulario. Audita el intento y devuelve el mensaje; null = se puede.
 */
async function bloqueoCargaPorCierre(p: {
  clienteId: number;
  moduloCodigo: string;
  periodo?: string | null;
  anexoEncabezadoId?: number | null;
}): Promise<string | null> {
  let periodo = p.periodo && /^\d{4}-\d{2}$/.test(p.periodo) ? p.periodo : null;
  if (p.anexoEncabezadoId && Number.isSafeInteger(p.anexoEncabezadoId) && p.anexoEncabezadoId > 0) {
    const destino = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: p.anexoEncabezadoId },
      select: { clienteId: true, moduloCodigo: true, periodo: true },
    });
    if (destino && destino.clienteId === p.clienteId && destino.moduloCodigo === p.moduloCodigo) periodo = destino.periodo;
  }
  if (!periodo) return null;
  try {
    await exigirPeriodoAbierto(prisma, { clienteId: p.clienteId, moduloCodigo: p.moduloCodigo, periodo }, { operacion: OPERACION_CARGA });
    return null;
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme.message;
    throw e;
  }
}

export async function analizarArchivoModulo(formData: FormData): Promise<AnalisisModulo> {
  const moduloCodigo = String(formData.get("moduloCodigo") ?? "").trim().toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const clienteId = Number(formData.get("clienteId"));
  if (!Number.isInteger(clienteId) || clienteId <= 0) return { ok: false, message: "Selecciona el cliente." };
  const scope = await authorizePermiso("modulos_datos:crear", { clientId: clienteId });
  if (!scope.ok) return { ok: false, message: scope.message };
  const archivoCrudo = formData.get("archivo");
  const archivo = archivoCrudo instanceof File && archivoCrudo.size > 0 ? archivoCrudo : null;
  // «Corregir lectura» de un borrador: se analiza el original que ese borrador ya conservó, sin
  // registrar otra recepción. La nueva nace al leer de nuevo (`leerDatosModulo` con `reemplazaLoteId`).
  const corrigeLoteId = archivo ? "" : String(formData.get("corrigeLoteId") ?? "").trim();
  if (!archivo && !corrigeLoteId) return { ok: false, message: "Adjunta el archivo del módulo." };
  const documentacion = documentacionDesdeFormulario(formData);
  if (!documentacion.success) {
    return { ok: false, message: documentacion.error.issues[0]?.message ?? "La documentación del archivo no es válida." };
  }
  if (!almacenamientoDisponible()) {
    return {
      ok: false,
      message: "No se puede conservar el archivo original porque el almacenamiento de objetos no está configurado. Avisa al administrador antes de continuar.",
    };
  }
  // Un período con la conciliación en firme no recibe otro archivo ni otra versión: se rechaza antes
  // de leer o registrar nada.
  const cargaCerrada = await bloqueoCargaPorCierre({
    clienteId,
    moduloCodigo,
    periodo: String(formData.get("periodo") ?? "").trim(),
    anexoEncabezadoId: Number(formData.get("anexoEncabezadoId")),
  });
  if (cargaCerrada) return { ok: false, message: cargaCerrada };

  let recepcionLoteId: string | null = null;
  let recepcionOriginalDisponible = false;
  try {
    const [cliente, user] = await Promise.all([
      prisma.client.findUnique({ where: { id: clienteId }, select: { name: true, nit: true } }),
      getCurrentUser(),
    ]);
    if (!cliente) return { ok: false, message: "El cliente seleccionado ya no existe." };
    // El aplicativo que confirmó el analista decide el camino; debe estar en la ficha del cliente.
    const aplicativoValidado = await aplicativoConfirmadoDeCarga(clienteId, moduloCodigo, formData.get("erpId"));
    if (!aplicativoValidado.ok) return { ok: false, message: aplicativoValidado.message };
    const aplicativo = aplicativoValidado.aplicativo;

    let contenidoOriginal: Uint8Array;
    let nombreArchivo: string;
    let loteId: string;
    if (!archivo) {
      // Corregir lectura: el original del borrador, ya conservado y verificado. No se registra nada.
      const delBorrador = await originalDeBorrador({ loteId: corrigeLoteId, clienteId, moduloCodigo, contexto: "analizarArchivoModulo" });
      if (!delBorrador.ok) return { ok: false, message: delBorrador.message };
      contenidoOriginal = delBorrador.bytes;
      nombreArchivo = delBorrador.nombreArchivo;
      loteId = corrigeLoteId;
    } else {
      try {
        contenidoOriginal = new Uint8Array(await archivo.arrayBuffer()).slice();
      } catch (e) {
        return { ok: false, message: mensajeErrorLecturaArchivoModulo("analizarArchivoModulo.leerBytes", e) };
      }
      nombreArchivo = archivo.name;
      const huellaOriginal = huellaSha256Archivo(contenidoOriginal);
      const recepcionPedida = String(formData.get("recepcionLoteId") ?? "").trim();
      const existente = recepcionPedida
        ? await prisma.archivoOriginalModulo.findUnique({
            where: { loteId: recepcionPedida },
            select: {
              loteId: true,
              clienteId: true,
              moduloCodigo: true,
              nombreArchivo: true,
              tamanoBytes: true,
              huellaSha256: true,
              claveObjeto: true,
              disponible: true,
              estado: true,
            },
          })
        : null;

      if (recepcionPedida && (
        !existente
        || existente.clienteId !== clienteId
        || existente.moduloCodigo !== moduloCodigo
        || existente.nombreArchivo !== archivo.name
        || existente.tamanoBytes !== contenidoOriginal.byteLength
        || existente.huellaSha256 !== huellaOriginal
        || !existente.claveObjeto
        || !["recibido", "no_procesable"].includes(existente.estado)
      )) {
        return { ok: false, message: "La recepción previa no corresponde a este archivo, cliente o módulo. Selecciona nuevamente el archivo." };
      }

      loteId = existente?.loteId ?? randomUUID();
      const claveObjeto = existente?.claveObjeto ?? claveArchivoOriginalModulo({
        moduloCodigo,
        clienteId,
        loteId,
        nombreArchivo: archivo.name,
      });
      const tipoContenido = tipoContenidoArchivo(archivo.name, archivo.type);
      recepcionLoteId = loteId;
      recepcionOriginalDisponible = existente?.disponible === true;
      if (existente) {
        const recepcionActualizada = await prisma.archivoOriginalModulo.updateMany({
          where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
          data: {
            estado: "recibido",
            ...cambiosDocumentacionPresentes(formData, documentacion.data),
            // El software de origen es el aplicativo que el analista confirmó.
            softwareOrigen: aplicativo.name,
          },
        });
        if (recepcionActualizada.count !== 1) {
          return {
            ok: false,
            message: "La recepción ya fue convertida en borrador o cambió mientras se analizaba. Selecciona nuevamente el archivo.",
          };
        }
      } else {
        await prisma.archivoOriginalModulo.create({
          data: {
            loteId,
            clienteId,
            nombreCliente: cliente.name,
            nitCliente: cliente.nit,
            moduloCodigo,
            periodo: null,
            nombreArchivo: archivo.name,
            tipoContenido,
            tamanoBytes: contenidoOriginal.byteLength,
            huellaSha256: huellaOriginal,
            claveObjeto,
            ubicacionCarpeta: carpetaArchivoOriginalModulo({
              moduloLabel: descriptor.label,
              clienteId,
              nitCliente: cliente.nit,
            }),
            softwareOrigen: aplicativo.name,
            ubicacionOrigen: documentacion.data.ubicacionOrigen,
            reflejoContableEsperado: documentacion.data.reflejoContableEsperado,
            ...datosArchivoOriginalRecibido(),
            esAnexo: false,
            cargadoPor: user?.name ?? null,
            cargadoPorId: user?.id ?? null,
          },
        });
      }
      if (!existente?.disponible) {
        let objetoConservado = false;
        try {
          await subirObjeto({ key: claveObjeto, cuerpo: contenidoOriginal, contentType: tipoContenido });
          objetoConservado = true;
          recepcionOriginalDisponible = true;
          const disponibleActualizado = await prisma.archivoOriginalModulo.updateMany({
            where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
            data: datosArchivoOriginalConservado(),
          });
          if (disponibleActualizado.count !== 1) {
            return {
              ok: false,
              recepcionLoteId: loteId,
              message: "La recepción cambió mientras se conservaba el original. Selecciona nuevamente el archivo.",
            };
          }
        } catch (e) {
          registrarError("analizarArchivoModulo.conservarOriginal", e);
          await prisma.archivoOriginalModulo.updateMany({
            where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
            data: datosArchivoOriginalNoProcesable(objetoConservado),
          }).catch((errorEstado) => registrarError("analizarArchivoModulo.marcarNoProcesable", errorEstado));
          return {
            ok: false,
            recepcionLoteId: loteId,
            message: "No se pudo conservar el archivo original. No se analizará hasta que el almacenamiento esté disponible.",
          };
        }
      }
    }
    const noProcesable = async (message: string, avisoArchivo: AvisoArchivo | null = null): Promise<AnalisisModulo> => {
      // Corregir lectura: el original es del borrador, que sigue intacto; no se marca nada.
      if (!archivo) return { ok: false, recepcionLoteId: loteId, message, ...(avisoArchivo ? { avisoArchivo } : {}) };
      await prisma.archivoOriginalModulo.updateMany({
        where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
        data: datosArchivoOriginalNoProcesable(recepcionOriginalDisponible),
      }).catch((errorEstado) => registrarError("analizarArchivoModulo.marcarNoProcesable", errorEstado));
      revalidarListadosModulo(moduloCodigo);
      return {
        ok: false,
        recepcionLoteId: loteId,
        message: `${message} El original quedó conservado y registrado como no procesable en la Bitácora.`,
        ...(avisoArchivo ? { avisoArchivo } : {}),
      };
    };

    let ingesta: Awaited<ReturnType<typeof ingerir>>;
    try {
      ingesta = await ingerir(contenidoOriginal.slice().buffer as ArrayBuffer, nombreArchivo);
    } catch (e) {
      return noProcesable(mensajeErrorLecturaArchivoModulo("analizarArchivoModulo.ingerir", e));
    }
    if (ingesta.modo !== "tabular") return noProcesable("Por ahora solo se admiten archivos tabulares (Excel/CSV).");
    // Los libros de conciliación traen el auxiliar junto al balance y a las hojas de trabajo del
    // auditor, que suelen ir primero: la hoja se propone por su contenido en todos los módulos. En
    // Cartera, CxP y Nómina, además, un archivo que solo trae balances no se procesa como auxiliar.
    const seleccionHoja = seleccionarHojaModulo(descriptor, ingesta.hojas);
    // Período que eligió el analista («YYYY-MM»): ubica el cargue vigente al que se podría agregar este
    // archivo y pone la fecha al texto con que se pide otro. La promoción lo vuelve a validar.
    const periodoAnalisis = String(formData.get("periodo") ?? "").trim();
    const contextoAviso = { seleccion: seleccionHoja, corte: periodoAnalisis || null, nombreArchivo };
    if ((descriptor.crucePorTercero.detalleTercero === true || descriptor.nomina != null) && seleccionHoja.soloBalances) {
      const balance = ingesta.hojas.find((h) => h.nombre === seleccionHoja.propuesta);
      return noProcesable(
        "Este archivo es un balance (saldo inicial, débitos, créditos y saldo final), no un auxiliar del módulo: cárgalo en Balance.",
        balance ? avisoDelArchivo(descriptor, ingesta.hojas, balance, contextoAviso) : null,
      );
    }
    // Nómina (D5): de un libro se lee solo la hoja del módulo; un archivo sin ninguna (un libro
    // auxiliar de todas las cuentas, un catálogo de conceptos, una lista de empleados) no es el
    // módulo y no se carga como tal.
    if (descriptor.nomina && seleccionHoja.sinAuxiliar) {
      return noProcesable(
        "Este archivo no trae una hoja de nómina (detalle por concepto con su valor, devengo o deducción). "
        + "Si es la relación de conceptos, cárgala en Configuración › Conceptos de nómina; si es un balance, en Balance.",
        avisoSinNomina(descriptor, contextoAviso),
      );
    }
    const hojaPedida = String(formData.get("hoja") ?? "").trim();
    const hojaElegida = hojaPorNombre(ingesta.hojas, hojaPedida)?.nombre ?? hojaPedida;
    // La hoja que escogió el usuario («Hoja del archivo» o el selector del mapeo) acota la búsqueda;
    // si no llegó con datos, se dice en vez de leer otra en silencio.
    if (hojaElegida && !ingesta.hojas.some((h) => h.nombre === hojaElegida)) {
      return {
        ok: false,
        recepcionLoteId: loteId,
        message: `La hoja «${hojaElegida}» no trae datos que se puedan leer. Escoge otra en «Hoja del archivo» o deja que el sistema la busque.`,
      };
    }
    const nombreHoja = await resolverHojaModulo(ingesta.hojas, hojaElegida, clienteId, moduloCodigo, seleccionHoja.propuesta);
    const hoja = ingesta.hojas.find((h) => h.nombre === nombreHoja);
    if (!hoja) return noProcesable("El archivo no tiene hojas legibles.");

    const aplicativoVm = { id: aplicativo.id, nombre: aplicativo.name, manual: aplicativo.manual };

    // ARCHIVO MANUAL: el analista mapea las columnas. Los FORMATOS PROPIOS del cliente (21/Oct/2026)
    // se reconocen por % de coincidencia de sus títulos, sin mirar la hoja; los perfiles anteriores
    // (sin títulos guardados), por su huella exacta. Es el único camino que usa la memoria por cliente.
    if (aplicativo.manual) {
      // «No usar este formato»: el modal vuelve a analizar con la sugerencia automática.
      const sinFormato = String(formData.get("formatoManual") ?? "") === "ninguno";
      const formatos = sinFormato ? [] : await formatosManualesDelCliente(clienteId, descriptor.codigo);
      // El patrón se aplica tal cual: si su valor es una columna de «total», la confirmación del IVA
      // viaja en el propio mapeo (`valorSinImpuestosConfirmado`) y, si no la trae, el editor la pide.
      // Si coinciden varios formatos del cliente, la carga los muestra y deja escoger otro: llega
      // como `formatoManualId` y se usa si coincide.
      const opcionesFormato = { hojaElegida: hojaElegida || null, hojaPropuesta: hoja.nombre };
      const elegido = elegirFormatoManual(descriptor, ingesta.hojas, formatos, { ...opcionesFormato, preferidoId: Number(formData.get("formatoManualId")) || null });
      const formatosCoincidentes = formatosManualesCoincidentes(descriptor, ingesta.hojas, formatos, opcionesFormato);
      const anterior = elegido ? null : perfilAnteriorExacto(descriptor, formatos, huellasCandidatas([hoja]).map((c) => c.huella));
      // Un patrón puede reconocerse en otra hoja del libro: la vista y el mapeo son de esa hoja.
      const hojaLectura = (elegido && ingesta.hojas.find((h) => h.nombre === elegido.ubicacion.hoja)) || hoja;
      const spec = elegido?.spec ?? anterior?.spec ?? sugerirSpec(descriptor, hoja);
      const origen: "perfil" | "ia" = elegido || anterior ? "perfil" : "ia";
      const avisoArchivo = elegido || anterior ? null : avisoDelArchivo(descriptor, ingesta.hojas, hojaLectura, contextoAviso);
      const formatoManual = elegido
        ? vistaFormatoManual(elegido.formato, elegido.porcentaje, elegido.advertencias)
        : anterior ? vistaFormatoManual(anterior.formato, null) : undefined;
      const [vigentePeriodo, agruparPorUltimo] = await Promise.all([
        vigenteDelPeriodo(descriptor, clienteId, periodoAnalisis),
        ultimoAgruparPor(descriptor, clienteId, null),
      ]);
      revalidarListadosModulo(moduloCodigo);
      return {
        ok: true,
        recepcionLoteId: loteId,
        modo: "manual",
        aplicativo: aplicativoVm,
        ...vistaAnalisisHoja(descriptor, ingesta.hojas, hojaLectura, spec, seleccionHoja),
        spec,
        origen,
        ...(avisoArchivo ? { avisoArchivo } : {}),
        ...(formatoManual ? { formatoManual } : {}),
        ...(formatosCoincidentes.formatos.length > 1 ? { formatosCoincidentes } : {}),
        ...(vigentePeriodo ? { vigentePeriodo } : {}),
        ...(agruparPorUltimo ? { agruparPorUltimo } : {}),
      };
    }

    // PATRÓN DEL APLICATIVO: la versión que mejor coincide con el archivo. Con 80 % o más (y sin
    // columnas obligatorias faltantes) el archivo se lee sin mapear; si no, la carga se detiene
    // hasta que un administrador cree el patrón.
    const { versiones, total } = await versionesPatronCandidatas(descriptor, aplicativo.id, clienteId);
    // Todas las versiones contra el archivo, de la que se propone a la última. Si coinciden varias,
    // la carga las muestra y deja escoger otra: llega como `patronVersionId` y se usa si coincide.
    const coincidencias = coincidenciasPorVersion(descriptor, ingesta.hojas, versiones, {
      hojaElegida: hojaElegida || null,
      hojaPropuesta: hoja.nombre,
    });
    const elegidaPorUsuario = Number(formData.get("patronVersionId"));
    const ubicacion = coincidencias.find((u) => u.version.id === elegidaPorUsuario && u.coincidencia.elegible)
      ?? coincidencias[0]
      ?? null;
    const hojaPatron = ubicacion ? ingesta.hojas.find((h) => h.nombre === ubicacion.hoja) : undefined;
    if (ubicacion && hojaPatron && ubicacion.coincidencia.elegible) {
      // Lo ya cargado con las versiones que no declaran qué traen (Ingresos y Activos fijos).
      const cargado = await contenidoCargadoDe(descriptor, coincidencias.flatMap(({ version: v, coincidencia }) =>
        coincidencia.elegible && !v.contenidoDeclarado && v.creadoEn ? [{ id: v.id, erpNombre: aplicativo.name, version: v.version, creadoEn: v.creadoEn }] : []));
      const alternativas = versionesCoincidentes(descriptor, coincidencias, cargado);
      // Un valor de «total» ya no saca al archivo de su patrón: el administrador confirmó al
      // crearlo que excluye el IVA (la firma viaja en el spec) y la carga solo lo informa.
      const aplicado = aplicarPatronASpec(descriptor, ubicacion, hojaPatron);
      const [vigentePeriodo, agruparPorUltimo] = await Promise.all([
        vigenteDelPeriodo(descriptor, clienteId, periodoAnalisis),
        ultimoAgruparPor(descriptor, clienteId, ubicacion.version.id),
      ]);
      revalidarListadosModulo(moduloCodigo);
      return {
        ok: true,
        recepcionLoteId: loteId,
        modo: "patron",
        origen: "patron",
        aplicativo: aplicativoVm,
        ...vistaAnalisisHoja(descriptor, ingesta.hojas, hojaPatron, aplicado.spec, seleccionHoja),
        spec: aplicado.spec,
        ...(vigentePeriodo ? { vigentePeriodo } : {}),
        ...(agruparPorUltimo ? { agruparPorUltimo } : {}),
        coincidencia: {
          ...descripcionVersion(descriptor, ubicacion.version, cargado),
          versionId: ubicacion.version.id,
          version: ubicacion.version.version,
          porcentaje: ubicacion.coincidencia.porcentaje,
          estado: ubicacion.version.estado,
          advertencias: aplicado.advertencias,
        },
        ...(alternativas.versiones.length > 1 ? { versionesCoincidentes: alternativas } : {}),
      };
    }

    // SIN PATRÓN: la carga se detiene en todos los módulos hasta que un administrador cree el patrón
    // en «Patrones» (`mensajeSinPatron`). La vista de la hoja y la sugerencia heurística viajan solo
    // para mostrar el archivo; nunca el perfil del cliente, que es la memoria de «Formato propio».
    const specSugerido = sugerirSpec(descriptor, hoja);
    const avisoArchivo = avisoDelArchivo(descriptor, ingesta.hojas, hoja, contextoAviso);
    const [vigentePeriodo, agruparPorUltimo] = await Promise.all([
      vigenteDelPeriodo(descriptor, clienteId, periodoAnalisis),
      ultimoAgruparPor(descriptor, clienteId, null),
    ]);
    revalidarListadosModulo(moduloCodigo);
    return {
      ok: true,
      recepcionLoteId: loteId,
      modo: "sin_patron",
      aplicativo: aplicativoVm,
      ...vistaAnalisisHoja(descriptor, ingesta.hojas, hoja, specSugerido, seleccionHoja),
      spec: specSugerido,
      origen: "ia",
      ...(vigentePeriodo ? { vigentePeriodo } : {}),
      ...(agruparPorUltimo ? { agruparPorUltimo } : {}),
      hoja: hoja.nombre,
      hojas: ingesta.hojas.map((h) => h.nombre),
      ...(avisoArchivo ? { avisoArchivo } : {}),
      ...(descriptor.crucePorTercero.detalleTercero && !avisoArchivo
        && !esTipoFormatoDeclarable(tipoFormatoCartera(specSugerido).tipo)
        ? { advertenciaFormato: MENSAJE_FORMATO_NO_CONCILIABLE }
        : {}),
      sinPatron: {
        totalVersiones: total,
        mejor: ubicacion
          ? {
              version: ubicacion.version.version,
              porcentaje: ubicacion.coincidencia.porcentaje,
              hoja: ubicacion.hoja,
              faltantes: ubicacion.coincidencia.faltantes.map((f) => f.rotulo).filter(Boolean).slice(0, 8),
              faltantesRequeridos: ubicacion.coincidencia.faltantesRequeridos,
            }
          : null,
      },
    };
  } catch (e) {
    if (recepcionLoteId) {
      await prisma.archivoOriginalModulo.updateMany({
        where: {
          loteId: recepcionLoteId,
          estado: { in: ["recibido", "no_procesable"] },
        },
        data: datosArchivoOriginalNoProcesable(recepcionOriginalDisponible),
      }).catch((errorEstado) => registrarError("analizarArchivoModulo.marcarNoProcesableInesperado", errorEstado));
      revalidarListadosModulo(moduloCodigo);
    }
    const message = mensajeErrorBD("analizarArchivoModulo", e);
    return {
      ok: false,
      ...(recepcionLoteId ? { recepcionLoteId } : {}),
      message: recepcionLoteId
        ? recepcionOriginalDisponible
          ? `${message} El original quedó conservado y registrado como no procesable en la Bitácora.`
          : `${message} La recepción quedó registrada como no procesable, pero el original no está disponible en el almacenamiento.`
        : message,
    };
  }
}

const UbicarCeldaArchivoModuloSchema = z.object({
  moduloCodigo: z.string().trim().min(1).max(20).transform((valor) => valor.toUpperCase()),
  clienteId: z.number().int().positive(),
  recepcionLoteId: z.string().uuid(),
  hoja: z.string().trim().min(1).max(200),
  /** Columna de la GRILLA (la del spec); con `columnaInicial` se vuelve la columna física. */
  columna: z.number().int().min(1).max(16_384),
  columnaInicial: z.number().int().min(0).max(16_383).default(0),
  fila: z.number().int().min(1).max(1_048_576),
});

export type ResultadoUbicarCeldaArchivoModulo = {
  ok: boolean;
  message?: string;
  valor?: CeldaMuestra;
  direccion?: string;
};

/**
 * El original conservado durante el análisis, con su integridad comprobada (tamaño y SHA-256
 * contra la bitácora). Solo para el cliente y módulo de la carga y en los estados pedidos.
 * Quien llama ya verificó el permiso y el alcance sobre el cliente.
 */
async function originalRecibidoVerificado(entrada: {
  recepcionLoteId: string;
  clienteId: number;
  moduloCodigo: string;
  estados: string[];
  contexto: string;
  /** «ubicar la celda», «probar el mapeo»: completa el mensaje de no disponible. */
  para: string;
}): Promise<{ ok: true; bytes: Uint8Array; nombreArchivo: string; tipoContenido: string | null } | { ok: false; message: string }> {
  const noDisponible = { ok: false as const, message: `El archivo original ya no está disponible para ${entrada.para}.` };
  const original = await prisma.archivoOriginalModulo.findUnique({
    where: { loteId: entrada.recepcionLoteId },
    select: {
      clienteId: true,
      moduloCodigo: true,
      nombreArchivo: true,
      tipoContenido: true,
      tamanoBytes: true,
      huellaSha256: true,
      claveObjeto: true,
      disponible: true,
      estado: true,
    },
  });
  if (
    !original
    || original.clienteId !== entrada.clienteId
    || original.moduloCodigo !== entrada.moduloCodigo
    || !entrada.estados.includes(original.estado)
    || !original.disponible
    || !original.claveObjeto?.trim()
    || typeof original.tamanoBytes !== "number"
    || !Number.isSafeInteger(original.tamanoBytes)
    || original.tamanoBytes <= 0
    || typeof original.huellaSha256 !== "string"
    || !/^[0-9a-f]{64}$/.test(original.huellaSha256)
  ) {
    return noDisponible;
  }
  const objeto = await obtenerObjeto(original.claveObjeto);
  if (!objeto) return noDisponible;
  if (objeto.cuerpo.byteLength !== original.tamanoBytes || huellaSha256Archivo(objeto.cuerpo) !== original.huellaSha256) {
    registrarError(
      `${entrada.contexto}.integridad`,
      new Error(`El objeto ${entrada.recepcionLoteId} no coincide con su metadata durable.`),
    );
    return { ok: false, message: "El archivo original no supera la verificación de integridad." };
  }
  return { ok: true, bytes: objeto.cuerpo, nombreArchivo: original.nombreArchivo, tipoContenido: original.tipoContenido };
}

/**
 * «Corregir lectura»: el original que conservó un borrador de este cliente y módulo, para volver a
 * leerlo sin subirlo otra vez. El borrador debe seguir existiendo (ni confirmado ni descartado).
 * Quien llama ya verificó el permiso y el alcance sobre el cliente.
 */
async function originalDeBorrador(entrada: {
  loteId: string;
  clienteId: number;
  moduloCodigo: string;
  contexto: string;
}): Promise<
  | { ok: true; bytes: Uint8Array; nombreArchivo: string; tipoContenido: string | null; loteDbId: number }
  | { ok: false; message: string }
> {
  const lote = await prisma.moduloImportacionLote.findUnique({
    where: { loteId: entrada.loteId },
    select: { id: true, clienteId: true, moduloCodigo: true },
  });
  if (!lote || lote.clienteId !== entrada.clienteId || lote.moduloCodigo !== entrada.moduloCodigo) {
    return { ok: false, message: "El borrador que ibas a corregir ya no existe: se confirmó o se descartó." };
  }
  const original = await originalRecibidoVerificado({
    recepcionLoteId: entrada.loteId,
    clienteId: entrada.clienteId,
    moduloCodigo: entrada.moduloCodigo,
    estados: ["borrador"],
    contexto: `${entrada.contexto}.correccion`,
    para: "corregir la lectura",
  });
  if (!original.ok) return original;
  return { ...original, loteDbId: lote.id };
}

/**
 * PROBAR EL MAPEO en la carga (columnas del patrón ajustadas al corregir la lectura, o «Formato
 * propio»): la misma
 * lectura que «Probar el mapeo» de la pantalla de patrones (`probarMapeo`, con el mismo tope de
 * filas y los mismos controles), pero sobre el original que se está cargando y con el permiso de cargar. Es de
 * solo lectura: no toca el original, el borrador ni el mapeo del modal.
 */
export async function probarMapeoCarga(formData: FormData): Promise<ResultadoPruebaMapeo> {
  const permiso = await authorizePermiso("modulos_datos:crear");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const descriptor = descriptorModulo(String(formData.get("moduloCodigo") ?? "").trim().toUpperCase());
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const clienteId = Number(formData.get("clienteId"));
  if (!Number.isInteger(clienteId) || clienteId <= 0) return { ok: false, message: "Selecciona el cliente." };
  const alcance = await authorizePermiso("modulos_datos:crear", { clientId: clienteId });
  if (!alcance.ok) return { ok: false, message: alcance.message };
  const recepcionLoteId = String(formData.get("recepcionLoteId") ?? "").trim();
  if (!recepcionLoteId) return { ok: false, message: "Vuelve a analizar el archivo para probar el mapeo." };
  let specEntrada: SpecModulo;
  try {
    const parsed = SpecModuloSchema.safeParse(JSON.parse(String(formData.get("specJson") ?? "")));
    if (!parsed.success) return { ok: false, message: "El mapeo de columnas no es válido." };
    specEntrada = parsed.data;
  } catch {
    return { ok: false, message: "El mapeo de columnas no es válido." };
  }
  try {
    const original = await originalRecibidoVerificado({
      recepcionLoteId, clienteId, moduloCodigo: descriptor.codigo,
      // «borrador»: en «Corregir lectura» se prueba sobre el original del borrador que se corrige.
      estados: ["recibido", "no_procesable", "borrador"], contexto: "probarMapeoCarga", para: "probar el mapeo",
    });
    if (!original.ok) return { ok: false, message: original.message };
    let ingesta: Awaited<ReturnType<typeof ingerir>>;
    try {
      ingesta = await ingerir(original.bytes.slice().buffer as ArrayBuffer, original.nombreArchivo);
    } catch (e) {
      return { ok: false, message: mensajeErrorLecturaArchivoModulo("probarMapeoCarga.ingerir", e) };
    }
    if (ingesta.modo !== "tabular") return { ok: false, message: "Por ahora solo se admiten archivos tabulares (Excel/CSV) para módulos." };
    return {
      ok: true,
      origen: { tipo: "muestra", nombre: original.nombreArchivo },
      ...probarMapeo(descriptor, ingesta.hojas, specEntrada, {
        // Las que ya tiene el modal, por la misma puerta que «Leer y crear borrador» (`mapeoDeCarga`):
        // la prueba no puede leer distinto de lo que leerá la carga.
        carga: { respuestas: respuestasCargaDeFormulario(formData), conPatron: false },
        archivoCompleto: formData.get("archivoCompleto") === "1",
        nombreArchivo: original.nombreArchivo,
      }),
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("probarMapeoCarga", e) };
  }
}

const OpcionesTotalSchema = z.array(z.object({
  id: z.number().int().positive(),
  hoja: z.string().trim().min(1).max(200),
})).min(1).max(30);

const VUELVE_A_ANALIZAR = "Vuelve a analizar el archivo para calcular los totales.";

type ResultadoTotales = { ok: true; totales: TotalVersion[] } | { ok: false; message: string };

/**
 * Lo común a los totales que se muestran al escoger la versión del patrón o el formato propio: el
 * permiso y el alcance, el original verificado y leído, y lo respondido hasta ahora en la carga.
 */
async function prepararTotalesCarga(formData: FormData, contexto: string): Promise<
  | {
      ok: true;
      descriptor: DescriptorModulo;
      clienteId: number;
      hojas: GridHoja[];
      pedidas: z.infer<typeof OpcionesTotalSchema>;
      opciones: { respuestas: RespuestasCarga; hojaRespuestas: string | null; anexoAgruparPor: AgruparPorNomina | null };
    }
  | { ok: false; message: string }
> {
  const permiso = await authorizePermiso("modulos_datos:crear");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const descriptor = descriptorModulo(String(formData.get("moduloCodigo") ?? "").trim().toUpperCase());
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const clienteId = Number(formData.get("clienteId"));
  if (!Number.isInteger(clienteId) || clienteId <= 0) return { ok: false, message: "Selecciona el cliente." };
  const alcance = await authorizePermiso("modulos_datos:crear", { clientId: clienteId });
  if (!alcance.ok) return { ok: false, message: alcance.message };
  const recepcionLoteId = String(formData.get("recepcionLoteId") ?? "").trim();
  if (!recepcionLoteId) return { ok: false, message: VUELVE_A_ANALIZAR };
  let pedidas: z.infer<typeof OpcionesTotalSchema>;
  try {
    const parsed = OpcionesTotalSchema.safeParse(JSON.parse(String(formData.get("opciones") ?? "")));
    if (!parsed.success) return { ok: false, message: VUELVE_A_ANALIZAR };
    pedidas = parsed.data;
  } catch {
    return { ok: false, message: VUELVE_A_ANALIZAR };
  }
  try {
    const original = await originalRecibidoVerificado({
      recepcionLoteId, clienteId, moduloCodigo: descriptor.codigo,
      // «borrador»: en «Corregir lectura» se calcula sobre el original del borrador que se corrige.
      estados: ["recibido", "no_procesable", "borrador"], contexto, para: "calcular los totales",
    });
    if (!original.ok) return { ok: false, message: original.message };
    let ingesta: Awaited<ReturnType<typeof ingerir>>;
    try {
      ingesta = await ingerir(original.bytes.slice().buffer as ArrayBuffer, original.nombreArchivo);
    } catch (e) {
      return { ok: false, message: mensajeErrorLecturaArchivoModulo(`${contexto}.ingerir`, e) };
    }
    if (ingesta.modo !== "tabular") return { ok: false, message: "Por ahora solo se admiten archivos tabulares (Excel/CSV) para módulos." };
    // Nómina: un anexo se agrupa como el cargue al que se suma (no se pregunta).
    const anexoId = Number(formData.get("anexoEncabezadoId"));
    const destino = descriptor.consolidado && Number.isInteger(anexoId) && anexoId > 0
      ? await prisma.moduloDatoEncabezado.findFirst({ where: { id: anexoId, clienteId, moduloCodigo: descriptor.codigo }, select: { agruparPor: true } })
      : null;
    return {
      ok: true, descriptor, clienteId, hojas: ingesta.hojas, pedidas,
      opciones: {
        respuestas: respuestasCargaDeFormulario(formData),
        hojaRespuestas: String(formData.get("hoja") ?? "").trim() || null,
        anexoAgruparPor: destino ? agruparPorDeEncabezado(destino.agruparPor) : null,
      },
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD(contexto, e) };
  }
}

/** Cada lectura es sincrónica: entre una y otra el servidor atiende lo demás. */
async function totalDe(id: number, contexto: string, motivoError: string, leerTotal: () => TotalVersion): Promise<TotalVersion> {
  await new Promise<void>((seguir) => setImmediate(seguir));
  try {
    return leerTotal();
  } catch (e) {
    // Una opción que no se puede leer no deja sin total a las demás.
    registrarError(`${contexto}.leer`, e);
    return { id, ok: false, motivo: motivoError };
  }
}

/**
 * El total que daría el archivo que se está cargando con cada versión del patrón que coincide, con lo
 * respondido hasta ahora en la carga: la misma lectura de «Crear borrador» (`totalConVersion`), para
 * escoger la versión viendo el resultado. Es de solo lectura: no toca el original ni crea borradores.
 */
export async function totalesPorVersionCarga(formData: FormData): Promise<ResultadoTotales> {
  const contexto = "totalesPorVersionCarga";
  const erpId = Number(formData.get("erpId"));
  if (!Number.isInteger(erpId) || erpId <= 0) return { ok: false, message: VUELVE_A_ANALIZAR };
  const carga = await prepararTotalesCarga(formData, contexto);
  if (!carga.ok) return carga;
  try {
    // Solo las versiones que ese cliente puede usar (aprobadas, o las suyas pendientes).
    const { versiones } = await versionesPatronCandidatas(carga.descriptor, erpId, carga.clienteId);
    const totales: TotalVersion[] = [];
    for (const { id, hoja } of carga.pedidas) {
      const version = versiones.find((v) => v.id === id);
      totales.push(version
        ? await totalDe(id, contexto, "No se pudo leer el archivo con esta versión.", () =>
            totalConVersion(carga.descriptor, carga.hojas, version, { ...carga.opciones, hoja }))
        : { id, ok: false, motivo: "Esta versión ya no está disponible." });
    }
    return { ok: true, totales };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD(contexto, e) };
  }
}

/**
 * Lo mismo con cada formato propio del cliente que coincide (`totalConFormato`). El que se está
 * leyendo se suma con el mapeo que está en la pantalla (`specJson` de `formatoManualId`). Solo lectura.
 */
export async function totalesPorFormatoCarga(formData: FormData): Promise<ResultadoTotales> {
  const contexto = "totalesPorFormatoCarga";
  const carga = await prepararTotalesCarga(formData, contexto);
  if (!carga.ok) return carga;
  const elegidoId = Number(formData.get("formatoManualId"));
  let specEnPantalla: SpecModulo;
  try {
    const parsed = SpecModuloSchema.safeParse(JSON.parse(String(formData.get("specJson") ?? "")));
    if (!parsed.success) return { ok: false, message: "El mapeo de columnas no es válido." };
    specEnPantalla = parsed.data;
  } catch {
    return { ok: false, message: "El mapeo de columnas no es válido." };
  }
  try {
    const formatos = await formatosManualesDelCliente(carga.clienteId, carga.descriptor.codigo);
    const totales: TotalVersion[] = [];
    for (const { id, hoja } of carga.pedidas) {
      const formato = formatos.find((f) => f.id === id);
      totales.push(formato
        ? await totalDe(id, contexto, "No se pudo leer el archivo con este formato.", () =>
            totalConFormato(carga.descriptor, carga.hojas, formato, {
              ...carga.opciones, hoja, specEnPantalla: id === elegidoId ? specEnPantalla : null,
            }))
        : { id, ok: false, motivo: "Este formato propio ya no existe." });
    }
    return { ok: true, totales };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD(contexto, e) };
  }
}

/**
 * Resuelve una coordenada exacta del original ya conservado durante el análisis.
 * Devuelve solo esa celda: la fila es una ayuda efímera del modal y nunca se guarda en
 * el perfil, porque cambia entre archivos aunque el formato sea el mismo.
 */
export async function ubicarCeldaArchivoModulo(
  entrada: z.input<typeof UbicarCeldaArchivoModuloSchema>,
): Promise<ResultadoUbicarCeldaArchivoModulo> {
  const permiso = await authorizePermiso("modulos_datos:crear");
  if (!permiso.ok) return { ok: false, message: permiso.message };

  const validacion = UbicarCeldaArchivoModuloSchema.safeParse(entrada);
  if (!validacion.success) {
    return { ok: false, message: "Indica una columna y un número de fila válidos." };
  }
  const datos = validacion.data;
  if (!descriptorModulo(datos.moduloCodigo)) return { ok: false, message: "Módulo no soportado." };

  const alcance = await authorizePermiso("modulos_datos:crear", { clientId: datos.clienteId });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    const original = await originalRecibidoVerificado({
      recepcionLoteId: datos.recepcionLoteId, clienteId: datos.clienteId, moduloCodigo: datos.moduloCodigo,
      // «borrador»: en «Corregir lectura» la celda se ubica en el original del borrador que se corrige.
      estados: ["recibido", "borrador"], contexto: "ubicarCeldaArchivoModulo", para: "ubicar la celda",
    });
    if (!original.ok) return { ok: false, message: original.message };

    // La grilla de SheetJS empieza en la primera columna usada: la O del asistente es la Q de
    // Excel si la hoja trae A y B vacías. Aquí se lee y se rotula la celda real.
    const columnaFisica = datos.columna + datos.columnaInicial;
    if (columnaFisica > 16_384) return { ok: false, message: "Indica una columna y un número de fila válidos." };
    let celdaFisica: Awaited<ReturnType<typeof leerCeldaFisicaArchivo>>;
    try {
      const bytes = original.bytes.slice();
      celdaFisica = await leerCeldaFisicaArchivo(
        bytes.buffer as ArrayBuffer,
        original.nombreArchivo,
        datos.hoja,
        datos.fila,
        columnaFisica,
      );
    } catch (error) {
      return { ok: false, message: mensajeErrorLecturaArchivoModulo("ubicarCeldaArchivoModulo.leerCeldaFisica", error) };
    }
    if (!celdaFisica.hojaExiste) return { ok: false, message: "La hoja seleccionada ya no existe en el archivo." };

    const direccion = `${letraColumnaModulo(columnaFisica)}${datos.fila}`;
    if (!celdaFisica.filaExiste) {
      return { ok: false, message: `La fila ${datos.fila} no existe en la hoja «${datos.hoja}».` };
    }
    const valor = aCeldaMuestra(celdaFisica.valor);
    const texto = textoCeldaMuestra(valor);
    if (!texto) return { ok: false, message: `La celda ${direccion} está vacía. Elige una celda que contenga el dato marcador.` };
    if (texto.length > 80) {
      return { ok: false, message: `La celda ${direccion} contiene más de 80 caracteres y no puede usarse como marcador.` };
    }
    return { ok: true, valor, direccion };
  } catch (error) {
    return { ok: false, message: mensajeErrorBD("ubicarCeldaArchivoModulo", error) };
  }
}

// ============================================================
// LEER: archivo → staging (borrador). Cliente OBLIGATORIO (los módulos no detectan NIT).
// ============================================================
export async function leerDatosModulo(_prev: ActionState | undefined, formData: FormData): Promise<ActionState & { loteId?: string; patronGuardado?: string }> {
  const moduloCodigo = String(formData.get("moduloCodigo") ?? "").trim().toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };

  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const clienteId = Number(formData.get("clienteId"));
  if (!Number.isInteger(clienteId) || clienteId <= 0) return { ok: false, message: "Selecciona el cliente." };
  const scope = await authorizePermiso("modulos_datos:crear", { clientId: clienteId });
  if (!scope.ok) return { ok: false, message: scope.message };

  const archivoCrudo = formData.get("archivo");
  const archivo = archivoCrudo instanceof File && archivoCrudo.size > 0 ? archivoCrudo : null;
  // «Corregir lectura»: se vuelve a leer el original de un borrador, sin subirlo otra vez, y el
  // borrador nuevo reemplaza a ese en la misma transacción que lo crea.
  const reemplazaLoteId = archivo ? "" : String(formData.get("reemplazaLoteId") ?? "").trim();
  if (!archivo && !reemplazaLoteId) return { ok: false, message: "Adjunta el archivo del módulo." };
  const documentacion = documentacionDesdeFormulario(formData);
  if (!documentacion.success) {
    return { ok: false, message: documentacion.error.issues[0]?.message ?? "La documentación del archivo no es válida." };
  }
  if (!almacenamientoDisponible()) {
    return {
      ok: false,
      message: "No se puede conservar el archivo original porque el almacenamiento de objetos no está configurado. Avisa al administrador antes de continuar.",
    };
  }

  // ANEXO declarado («Agregar archivo» desde una fila ya cargada). El destino se valida
  // aquí, contra la BD, y NO se vuelve a confiar en lo que mande el navegador: el borrador
  // queda sellado con el encabezado al que se sumará.
  const anexoCrudo = formData.get("anexoEncabezadoId");
  const anexoPedido = typeof anexoCrudo === "string" && anexoCrudo.trim() ? Number(anexoCrudo) : null;
  if (anexoPedido != null && (!Number.isInteger(anexoPedido) || anexoPedido <= 0)) {
    return { ok: false, message: "El cargue al que se quiere agregar el archivo no es válido." };
  }
  // Ingresos: qué trae el archivo se declara en cada carga. Se valida antes de registrar nada: es
  // una respuesta que falta en el modal, no un problema del archivo.
  const contenidoRespuesta = String(formData.get("contenidoArchivo") ?? "").trim();
  if (descriptor.confirmarContenidoEnCarga && !esContenidoArchivo(contenidoRespuesta)) {
    return { ok: false, message: MENSAJE_CONTENIDO_ARCHIVO };
  }
  // Con facturas o notas débito en el archivo, con qué signo vienen (19/Oct/2026): se declara siempre.
  const signoVentasRespuesta = String(formData.get("signoVentas") ?? "").trim();
  if (
    descriptor.confirmarContenidoEnCarga
    && esContenidoArchivo(contenidoRespuesta)
    && exigeSignoVentas(contenidoRespuesta)
    && !esSignoVentas(signoVentasRespuesta)
  ) {
    return { ok: false, message: mensajeSignoVentas(contenidoRespuesta) };
  }
  // Con notas crédito o devoluciones en el archivo, con qué signo vienen (17/Oct/2026): se declara siempre.
  const signoNotasCreditoRespuesta = String(formData.get("signoNotasCredito") ?? "").trim();
  if (
    descriptor.confirmarContenidoEnCarga
    && esContenidoArchivo(contenidoRespuesta)
    && exigeSignoNotasCredito(contenidoRespuesta)
    && !esSignoNotasCredito(signoNotasCreditoRespuesta)
  ) {
    return { ok: false, message: mensajeSignoNotasCredito(contenidoRespuesta) };
  }
  // Activos fijos: lo mismo con el costo y la depreciación, que pueden venir en dos archivos.
  const contenidoActivosRespuesta = String(formData.get("contenidoActivos") ?? "").trim();
  if (descriptor.confirmarContenidoActivosEnCarga && !esContenidoActivos(contenidoActivosRespuesta)) {
    return { ok: false, message: "Indica qué trae este archivo: costo y depreciación, solo el costo o solo la depreciación." };
  }

  let loteOriginalRecibido: string | null = null;
  try {
    const cliente = await prisma.client.findUnique({
      where: { id: clienteId },
      select: { name: true, nit: true },
    });
    if (!cliente) return { ok: false, message: "El cliente seleccionado ya no existe." };
    const aplicativoValidado = await aplicativoConfirmadoDeCarga(clienteId, moduloCodigo, formData.get("erpId"));
    if (!aplicativoValidado.ok) return { ok: false, message: aplicativoValidado.message };
    const aplicativo = aplicativoValidado.aplicativo;

    let anexoEncabezadoId: number | null = null;
    // Nómina: un anexo se agrupa como el cargue al que se suma (no se vuelve a preguntar).
    let anexoAgruparPor: AgruparPorNomina | null = null;
    if (anexoPedido != null) {
      const destino = await prisma.moduloDatoEncabezado.findUnique({
        where: { id: anexoPedido },
        select: {
          id: true,
          clienteId: true,
          moduloCodigo: true,
          esOficial: true,
          estaCongelado: true,
          verificaciones: true,
          agruparPor: true,
        },
      });
      if (!destino) return { ok: false, message: "El cargue al que ibas a agregar el archivo ya no existe." };
      if (destino.clienteId !== clienteId || destino.moduloCodigo !== moduloCodigo) {
        return { ok: false, message: "Ese cargue pertenece a otro cliente o módulo." };
      }
      if (!destino.esOficial) return { ok: false, message: "Solo se puede agregar un archivo a la versión vigente." };
      if (destino.estaCongelado) return { ok: false, message: "Ese cargue está congelado: no admite archivos adicionales." };
      const bloqueoAnexo = bloqueoAnexoPorVerificacionesCriticasModulo(
        descriptor,
        (destino.verificaciones ?? {}) as Record<string, { respuesta: "si" | "no" | "na" } | undefined>,
      );
      if (bloqueoAnexo) return { ok: false, message: bloqueoAnexo };
      anexoEncabezadoId = destino.id;
      if (descriptor.consolidado) anexoAgruparPor = agruparPorDeEncabezado(destino.agruparPor);
    }

    let contenidoOriginal: Uint8Array;
    let nombreArchivo: string;
    let tipoArchivo: string;
    // El borrador que se corrige: se retira en la misma transacción que crea el nuevo.
    let reemplazo: { loteId: string; loteDbId: number } | null = null;
    if (!archivo) {
      const delBorrador = await originalDeBorrador({ loteId: reemplazaLoteId, clienteId, moduloCodigo, contexto: "leerDatosModulo" });
      if (!delBorrador.ok) return { ok: false, message: delBorrador.message };
      // Copia independiente: el borrador nuevo conserva su propio original.
      contenidoOriginal = delBorrador.bytes.slice();
      nombreArchivo = delBorrador.nombreArchivo;
      tipoArchivo = delBorrador.tipoContenido ?? "";
      reemplazo = { loteId: reemplazaLoteId, loteDbId: delBorrador.loteDbId };
    } else {
      try {
        // Copia independiente y huella ANTES del parser. El analizador recibe otra
        // copia, por lo que nunca puede mutar la evidencia que se conserva.
        contenidoOriginal = new Uint8Array(await archivo.arrayBuffer()).slice();
      } catch (e) {
        return { ok: false, message: mensajeErrorLecturaArchivoModulo("leerDatosModulo.leerBytes", e) };
      }
      nombreArchivo = archivo.name;
      tipoArchivo = archivo.type;
    }

    const user = await getCurrentUser();
    const periodoInicial = fechaISO(formData.get("periodoInicio"));
    const periodoFinal = fechaISO(formData.get("periodoFin"));
    const periodoArchivo = periodoFinal?.toISOString().slice(0, 7)
      ?? periodoInicial?.toISOString().slice(0, 7)
      ?? null;
    // Ningún período del cargue puede ser futuro (el modal ya no deja elegirlo). Se rechaza antes
    // de registrar el original: es un dato del formulario, no un problema del archivo.
    const periodoFuturo = periodoArchivo ? motivoPeriodoFuturo(periodoArchivo) : null;
    if (periodoFuturo) return { ok: false, message: periodoFuturo };
    // Con la conciliación del período en firme no entra otro archivo ni otra versión: también antes
    // de registrar el original y sin marcarlo no procesable.
    const cargaCerrada = await bloqueoCargaPorCierre({ clienteId, moduloCodigo, periodo: periodoArchivo, anexoEncabezadoId });
    if (cargaCerrada) return { ok: false, message: cargaCerrada };
    const huellaOriginal = huellaSha256Archivo(contenidoOriginal);
    // Al corregir una lectura nace siempre una recepción nueva: la del borrador que se reemplaza
    // queda como «descartado» con su propio objeto.
    const recepcionPedida = reemplazo ? "" : String(formData.get("recepcionLoteId") ?? "").trim();
    const originalRecibido = recepcionPedida
      ? await prisma.archivoOriginalModulo.findUnique({
          where: { loteId: recepcionPedida },
          select: {
            loteId: true,
            clienteId: true,
            moduloCodigo: true,
            nombreArchivo: true,
            tamanoBytes: true,
            huellaSha256: true,
            claveObjeto: true,
            disponible: true,
            estado: true,
          },
        })
      : null;
    if (recepcionPedida && (
      !originalRecibido
      || originalRecibido.clienteId !== clienteId
      || originalRecibido.moduloCodigo !== moduloCodigo
      || originalRecibido.nombreArchivo !== nombreArchivo
      || originalRecibido.tamanoBytes !== contenidoOriginal.byteLength
      || originalRecibido.huellaSha256 !== huellaOriginal
      || !originalRecibido.claveObjeto
      || !["recibido", "no_procesable"].includes(originalRecibido.estado)
    )) {
      return {
        ok: false,
        message: "La recepción previa no corresponde a este archivo, cliente o módulo. Selecciona nuevamente el archivo.",
      };
    }
    const loteId = originalRecibido?.loteId ?? randomUUID();
    const ubicacionCarpeta = carpetaArchivoOriginalModulo({
      moduloLabel: descriptor.label,
      clienteId,
      nitCliente: cliente.nit,
    });
    const claveObjeto = originalRecibido?.claveObjeto ?? claveArchivoOriginalModulo({
      moduloCodigo,
      clienteId,
      loteId,
      nombreArchivo,
    });
    const tipoContenido = tipoContenidoArchivo(nombreArchivo, tipoArchivo);

    // La fila durable nace ANTES de tocar S3 o interpretar el archivo. De ese modo,
    // cualquier objeto que alcance el proveedor siempre tiene una clave y una huella
    // rastreables en PostgreSQL, incluso si luego el parser rechaza su contenido.
    if (originalRecibido) {
      const recepcionActualizada = await prisma.archivoOriginalModulo.updateMany({
        where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
        data: {
          periodo: periodoArchivo,
          estado: "recibido",
          esAnexo: anexoEncabezadoId != null,
          ...cambiosDocumentacionPresentes(formData, documentacion.data),
          // El software de origen es el aplicativo que el analista confirmó.
          softwareOrigen: aplicativo.name,
        },
      });
      if (recepcionActualizada.count !== 1) {
        return {
          ok: false,
          message: "La recepción ya fue procesada o cambió mientras se creaba el borrador. Selecciona nuevamente el archivo.",
        };
      }
    } else {
      await prisma.archivoOriginalModulo.create({
        data: {
          loteId,
          clienteId,
          nombreCliente: cliente.name,
          nitCliente: cliente.nit,
          moduloCodigo,
          periodo: periodoArchivo,
          nombreArchivo,
          tipoContenido,
          tamanoBytes: contenidoOriginal.byteLength,
          huellaSha256: huellaOriginal,
          claveObjeto,
          ubicacionCarpeta,
          softwareOrigen: aplicativo.name,
          ubicacionOrigen: documentacion.data.ubicacionOrigen,
          reflejoContableEsperado: documentacion.data.reflejoContableEsperado,
          ...datosArchivoOriginalRecibido(),
          esAnexo: anexoEncabezadoId != null,
          cargadoPor: user?.name ?? null,
          cargadoPorId: user?.id ?? null,
        },
      });
    }
    loteOriginalRecibido = loteId;

    let objetoConservado = originalRecibido?.disponible === true;
    const marcarNoProcesable = async (
      message: string,
      contexto?: string,
      error?: unknown,
    ): Promise<ActionState & { loteId?: string }> => {
      if (contexto && error !== undefined) registrarError(contexto, error);
      try {
        await prisma.archivoOriginalModulo.updateMany({
          where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
          data: datosArchivoOriginalNoProcesable(objetoConservado),
        });
      } catch (errorEstado) {
        registrarError("leerDatosModulo.marcarNoProcesable", errorEstado);
      }
      revalidarListadosModulo(moduloCodigo);
      return { ok: false, message };
    };

    if (!objetoConservado) {
      try {
        await subirObjeto({ key: claveObjeto, cuerpo: contenidoOriginal, contentType: tipoContenido });
        objetoConservado = true;
        const disponibleActualizado = await prisma.archivoOriginalModulo.updateMany({
          where: { loteId, estado: { in: ["recibido", "no_procesable"] } },
          data: datosArchivoOriginalConservado(),
        });
        if (disponibleActualizado.count !== 1) {
          return {
            ok: false,
            message: "La recepción cambió mientras se conservaba el original. Selecciona nuevamente el archivo.",
          };
        }
      } catch (e) {
        return marcarNoProcesable(
          "No se pudo conservar el archivo original. No se creó el borrador; verifica el almacenamiento e intenta nuevamente.",
          "leerDatosModulo.conservarOriginal",
          e,
        );
      }
    }

    let ingesta: Awaited<ReturnType<typeof ingerir>>;
    try {
      ingesta = await ingerir(contenidoOriginal.slice().buffer as ArrayBuffer, nombreArchivo);
    } catch (e) {
      return marcarNoProcesable(
        mensajeErrorLecturaArchivoModulo("leerDatosModulo.ingerir", e),
      );
    }
    if (ingesta.modo !== "tabular") {
      return marcarNoProcesable("Por ahora solo se admiten archivos tabulares (Excel/CSV) para módulos.");
    }
    const hojaPedida = String(formData.get("hoja") ?? "").trim();
    const hojaElegida = hojaPorNombre(ingesta.hojas, hojaPedida)?.nombre ?? hojaPedida;
    type Lectura = {
      hoja: GridHoja;
      spec: SpecModulo;
      origen: "manual" | "perfil" | "ia" | "patron";
      patron: { versionId: number; version: number; porcentaje: number; versionPropuesta?: number | null; contenidoDeclarado?: string | null } | null;
      /** «Corregir lectura» de un administrador: el ajuste de columnas también se guarda en el patrón. */
      ajuste?: AjusteParaPatron;
      /** Archivo manual: el formato propio del cliente con que coincide el archivo (o el perfil anterior). */
      formatoManual?: Pick<PropuestaFormatoManual, "formatoUsadoId" | "perfilLegadoId" | "porcentaje">;
    };
    // Un mapeo que no sirve es un error del formulario, no del archivo: se responde sin marcar el
    // original como no procesable (como la confirmación del IVA). Un texto suelto sí lo marca.
    type Rechazo = { rechazo: string };

    // ARCHIVO MANUAL: (1) editado a mano → manual · (2) perfil por huella → perfil · (3) heurístico → ia.
    // Solo un administrador (`perfiles_carga:administrar`) arma o cambia el mapeo; los demás leen con
    // el formato propio guardado que coincide y del navegador solo valen los datos de ESTE cargue.
    const specDelFormulario = (validarMapeo = true): SpecModulo | Rechazo | null => {
      const crudo = formData.get("specJson");
      if (typeof crudo !== "string" || !crudo.trim()) return null;
      let specEditado: unknown;
      try {
        specEditado = JSON.parse(crudo);
      } catch {
        return { rechazo: "El mapeo de columnas no es válido." };
      }
      const parsed = SpecModuloSchema.safeParse(specEditado);
      if (!parsed.success) return { rechazo: "El mapeo de columnas no es válido." };
      const spec = normalizarSpecModuloArchivo(descriptor, parsed.data);
      if (!validarMapeo) return spec;
      // El navegador ya exige las columnas obligatorias, el agrupador y el tipo de formato; el
      // servidor no le cree. El agrupador se exige solo aquí, al armar el mapeo en la carga: los
      // patrones y formatos guardados se siguen aplicando como están.
      const errorMapeo = faltaAgrupador(agrupadorDeDescriptor(descriptor), spec) ?? validarSpecModulo(descriptor, spec);
      return errorMapeo ? { rechazo: errorMapeo } : spec;
    };

    const lecturaManual = async (): Promise<Lectura | Rechazo | string> => {
      // La misma hoja que propuso el análisis: si no llega elegida, no se lee otra en silencio.
      const nombreHoja = await resolverHojaModulo(ingesta.hojas, hojaElegida, clienteId, moduloCodigo, hojaSugerida(descriptor, ingesta.hojas));
      const hoja = ingesta.hojas.find((h) => h.nombre === nombreHoja);
      if (!hoja) return "El archivo no tiene hojas legibles.";
      const administraFormatos = (await authorizePermiso("perfiles_carga:administrar")).ok;
      // Con qué formato propio del cliente coincide la hoja que se lee (salvo «No usar este formato»).
      // El navegador no lo dice: se vuelve a calcular aquí, sobre la misma hoja.
      const sinFormato = String(formData.get("formatoManual") ?? "") === "ninguno";
      const editado = specDelFormulario(administraFormatos);
      if (editado && "rechazo" in editado) return editado;
      const formatos = sinFormato ? [] : await formatosManualesDelCliente(clienteId, descriptor.codigo);
      // El formato que se escogió en la carga: así, al confirmar, se cuenta el uso de ESE formato y
      // no se reescribe el que se proponía con su mapeo.
      const elegido = elegirFormatoManual(descriptor, ingesta.hojas, formatos, { hojaElegida: hoja.nombre, preferidoId: Number(formData.get("formatoManualId")) || null });
      const anterior = elegido ? null : perfilAnteriorExacto(descriptor, formatos, huellasCandidatas([hoja]).map((c) => c.huella));
      const delFormato = elegido ? normalizarSpecModulo(descriptor, elegido.spec) : anterior?.spec ?? null;
      const formatoManual = elegido
        ? { formatoUsadoId: elegido.formato.id, porcentaje: elegido.porcentaje }
        : anterior ? { perfilLegadoId: anterior.formato.id } : undefined;
      // Quien no administra: sin formato guardado que coincida no se lee; con él, el mapeo es el del
      // formato (el agrupador no se exige: los formatos guardados se aplican como están).
      const rechazo = rechazoFormatoPropio({
        administra: administraFormatos, sinFormato, hayFormato: delFormato != null,
        mapeoCambiado: editado != null && delFormato != null && !mismoFormatoManual(normalizarSpecModulo(descriptor, editado), delFormato),
      });
      if (rechazo) return { rechazo };
      if (!administraFormatos) {
        const errorFormato = validarSpecModulo(descriptor, editado ?? normalizarSpecModuloArchivo(descriptor, elegido?.spec ?? anterior!.spec));
        if (errorFormato) return { rechazo: `${errorFormato} Un administrador debe corregir el formato propio del cliente.` };
      }
      if (editado) {
        // Sin un formato guardado, el archivo se juzga como en el análisis: un balance no se lee y el
        // asiento contable de la nómina solo con la confirmación.
        const noSirve = delFormato ? null : impedimentoArchivo(descriptor, ingesta.hojas, hoja, editado);
        if (noSirve) return { rechazo: noSirve };
        // El origen es metadata de auditoría: se recompone contra fuentes del
        // servidor y nunca se acepta una etiqueta arbitraria enviada por el navegador.
        const spec = editado;
        const specReutilizable = normalizarSpecModulo(descriptor, spec);
        const origen = delFormato && mismoFormatoManual(specReutilizable, delFormato)
          ? "perfil"
          : mismoSpecModulo(specReutilizable, normalizarSpecModulo(descriptor, sugerirSpec(descriptor, hoja))) ? "ia" : "manual";
        return { hoja, spec, origen, patron: null, formatoManual };
      }
      const specSinEditar = elegido?.spec ?? anterior?.spec ?? sugerirSpec(descriptor, hoja);
      // Un perfil viejo (p. ej. «por cuenta y NIT», retirado) o una sugerencia incompleta tampoco pasan.
      const errorSinEditar = validarSpecModulo(descriptor, normalizarSpecModuloArchivo(descriptor, specSinEditar));
      if (errorSinEditar) return { rechazo: `${errorSinEditar} Revisa el mapeo de columnas.` };
      return { hoja, spec: specSinEditar, origen: delFormato ? "perfil" : "ia", patron: null, formatoManual };
    };

    // COLUMNAS DEL PATRÓN AJUSTADAS EN «CORREGIR LECTURA» (Cartera, CxP, Ingresos, Activos fijos,
    // Nómina): el archivo coincide con un patrón, pero quien corrige dice que sus columnas están
    // mal para ESTE archivo. El mapeo vale solo para este cargue: no cambia el patrón, no se guarda
    // como patrón y no toca la memoria por cliente («Formato propio»). Un archivo SIN patrón no
    // se lee: los patrones se crean solo en «Patrones» (`mensajeSinPatron`).
    const lecturaConfigurada = async (): Promise<Lectura | Rechazo | string> => {
      if (descriptor.codigo === "INV") return { rechazo: mensajeSinPatron(aplicativo.name) };
      const ajustaPatron = reemplazo != null && formData.get("ajustarColumnasPatron") === "1";
      if (!ajustaPatron) return { rechazo: mensajeSinPatron(aplicativo.name) };
      const editado = specDelFormulario();
      if (!editado) return { rechazo: "Indica qué es cada columna antes de leer el archivo." };
      if ("rechazo" in editado) return editado;
      const hoja = hojaPorNombre(ingesta.hojas, hojaElegida || editado.hoja);
      if (!hoja) return { rechazo: `El archivo no tiene la hoja «${hojaElegida || editado.hoja}».` };
      const { versiones } = await versionesPatronCandidatas(descriptor, aplicativo.id, clienteId);
      const ubicacion = mejorVersion(descriptor, ingesta.hojas, versiones, { hojaElegida: hoja.nombre });
      if (!ubicacion?.coincidencia.elegible) return { rechazo: mensajeSinPatron(aplicativo.name) };
      // Cartera y CxP: el tipo de formato decide los controles de ESTE cargue; sin él no se lee.
      if (descriptor.crucePorTercero.detalleTercero && !editado.tipoFormato) return { rechazo: MENSAJE_TIPO_FORMATO };
      // Qué se hace con el ajuste: solo esta lectura (cualquiera) o guardarlo en el patrón —versión
      // nueva o la pendiente modificada—, que es de administradores (`ajuste-correccion.ts`).
      const destino = leerDestinoAjuste(formData.get("destinoAjuste"));
      if (destino === "lectura") return { hoja, spec: editado, origen: "manual", patron: null };
      if (!(await authorizePermiso("perfiles_carga:administrar")).ok) return { rechazo: MENSAJE_AJUSTE_SOLO_ADMIN };
      const base = versiones.find((v) => v.id === Number(formData.get("patronAjustadoId"))) ?? ubicacion.version;
      if (destino === "modificar_version") {
        const motivo = motivoNoModificable(base);
        if (motivo) return { rechazo: motivo };
      }
      const specVersion = normalizarSpecModulo(descriptor, editado);
      const encabezado = encabezadoParaGuardar(hoja.filas[editado.filaEncabezado - 1] ?? []);
      const motivo = motivoNoVersionable(descriptor, specVersion, encabezado);
      if (motivo) return { rechazo: motivo };
      return {
        hoja, spec: editado, origen: "manual", patron: null,
        ajuste: {
          destino, base: { id: base.id, version: base.version },
          desactivarAnterior: destino === "version_nueva" && formData.get("desactivarAnterior") === "1",
          spec: specVersion, encabezado, columnaInicial: hoja.columnaInicial ?? 0,
          filaEncabezadoExcel: filaExcelDe(hoja.filasFisicas, editado.filaEncabezado),
          primeraFilaDatosExcel: filaExcelDe(hoja.filasFisicas, editado.primeraFilaDatos),
        },
      };
    };
    const configurarEnCarga = !aplicativo.manual && formData.get("configurarEnCarga") === "1";

    // PATRÓN DEL APLICATIVO: el navegador solo dice qué versión confirmó; el servidor vuelve a
    // comprobar que el archivo coincide y arma el mapeo. Del navegador solo llegan los datos de
    // ESTE cargue (fecha de corte, TRM, fila del total), nunca columnas.
    const lecturaPorPatron = async (): Promise<Lectura | Rechazo | string> => {
      const versionId = Number(formData.get("patronVersionId"));
      if (!Number.isInteger(versionId) || versionId <= 0) return "Vuelve a analizar el archivo: falta el patrón con que se leerá.";
      const { versiones } = await versionesPatronCandidatas(descriptor, aplicativo.id, clienteId, versionId);
      const ubicacion = mejorVersion(descriptor, ingesta.hojas, versiones, { hojaElegida: hojaElegida || null });
      if (!ubicacion || !ubicacion.coincidencia.elegible) {
        return "El archivo ya no coincide con el patrón del aplicativo. Vuelve a analizarlo.";
      }
      const hoja = ingesta.hojas.find((h) => h.nombre === ubicacion.hoja);
      if (!hoja) return "El archivo no tiene hojas legibles.";
      // Si en la carga se escogió otra versión que la propuesta, la auditoría lo dice.
      const { versiones: todas } = await versionesPatronCandidatas(descriptor, aplicativo.id, clienteId);
      const propuesta = coincidenciasPorVersion(descriptor, ingesta.hojas, todas, { hojaElegida: hojaElegida || null })
        .find((u) => u.coincidencia.elegible);
      // Las respuestas de ESTE cargue (fecha de corte, TRM, clasificador, total…) se aplican abajo,
      // en `mapeoDeCarga`, igual para las tres lecturas y para las pruebas del mapeo.
      return {
        hoja,
        spec: normalizarSpecModuloArchivo(descriptor, aplicarPatronASpec(descriptor, ubicacion, hoja).spec),
        origen: "patron",
        patron: {
          versionId: ubicacion.version.id,
          version: ubicacion.version.version,
          porcentaje: ubicacion.coincidencia.porcentaje,
          versionPropuesta: propuesta && propuesta.version.id !== ubicacion.version.id ? propuesta.version.version : null,
          contenidoDeclarado: ubicacion.version.contenidoDeclarado,
        },
      };
    };

    const lectura = aplicativo.manual
      ? await lecturaManual()
      : configurarEnCarga ? await lecturaConfigurada() : await lecturaPorPatron();
    if (typeof lectura === "string") return marcarNoProcesable(lectura);
    if ("rechazo" in lectura) return { ok: false, message: lectura.rechazo };
    const { hoja, origen, patron: patronLeido } = lectura;
    let spec = lectura.spec;
    // Las reglas que combinan celdas/filas necesitan la confirmación vinculada a
    // su interpretación. El camino genérico no debe omitir esa compuerta.
    if (spec.lecturaEstructurada) return { ok: false, message: "Este formato necesita la asistencia de lectura de Inventarios para revisar y confirmar su interpretación." };
    // Archivo manual: el formato propio que se podrá guardar al CONFIRMAR (21/Oct/2026). Se toma de la
    // lectura ANTES de los ajustes de este cargue —centro de costo, agrupación, contenido, signos,
    // período, TRM, fila del total, rangos que no suman—: lo que se guarda es el formato, no el cargue.
    const propuestaFormatoManual: PropuestaFormatoManual | null = aplicativo.manual
      ? {
          version: 1,
          encabezado: encabezadoParaGuardar(hoja.filas[spec.filaEncabezado - 1] ?? []),
          spec: normalizarSpecModulo(descriptor, normalizarSpecModuloArchivo(descriptor, spec)),
          ...(lectura.formatoManual ?? {}),
        }
      : null;

    // Las respuestas de ESTE cargue —fecha de corte, TRM, clasificador y total con patrón; centro de
    // costo, agrupación, contenido, signos, mes de corte y la celda del total en las tres lecturas—
    // se aplican en UN solo lugar, el mismo que usan las pruebas del mapeo (`mapeo-de-carga.ts`).
    // Lo que falte o no sirva en el formulario no marca el original como no procesable; lo que no
    // sirve del archivo (TRM de una hoja en divisa, la celda del total) sí.
    const mapeo = mapeoDeCarga(
      descriptor,
      normalizarSpecModuloArchivo(descriptor, spec),
      hoja,
      { ...respuestasCargaDeFormulario(formData), periodo: periodoArchivo },
      { conPatron: origen === "patron", anexoAgruparPor },
    );
    if (!mapeo.ok) return mapeo.noProcesable ? marcarNoProcesable(mapeo.message) : { ok: false, message: mapeo.message };
    spec = mapeo.spec;
    const { sinCentro } = mapeo;
    const patron = patronLeido
      ? { ...patronLeido, clasificadorCambiado: mapeo.clasificadorCambiado, totalDelCargue: mapeo.totalDelCargue }
      : null;
    if (descriptor.confirmarAgrupadorEnCarga && anexoEncabezadoId != null) {
      // Un anexo se separa igual que el cargue al que se suma: mezclar deja el mismo concepto
      // en dos renglones del Consolidado («8 ∥ GYA» y «8»).
      const [{ separado: destinoSeparado }] = await prisma.$queryRaw<{ separado: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM modulo_dato_detalle
          WHERE encabezado_id = ${anexoEncabezadoId} AND COALESCE(btrim(datos->>'agrupador'), '') <> ''
        ) AS separado`;
      const esteSeparado = (spec.columnas.agrupador ?? 0) >= 1;
      if (destinoSeparado !== esteSeparado) {
        return {
          ok: false,
          message: destinoSeparado
            ? "El cargue al que agregas este archivo está separado por centro de costo y este no: los conceptos no coincidirían en el Consolidado. Léelo separado por centro de costo."
            : "El cargue al que agregas este archivo no está separado por centro de costo: responde «No» a «¿Separar por centro de costo?» para que los conceptos coincidan en el Consolidado.",
        };
      }
    }
    const encabezadoLectura = hoja.filas[spec.filaEncabezado - 1] ?? [];
    const confirmacion = confirmacionValor(descriptor, spec, encabezadoLectura);
    const letraLectura = (columna: number) => letraColumnaModulo(columna + (hoja.columnaInicial ?? 0));
    const detalleValor = (tieneValorFormula(spec) ? ` · valor = ${textoValorFormula(spec.valorFormula, letraLectura, encabezadoLectura)}` : "")
      + detalleAuditoriaValor(confirmacion.rotulo, confirmacion.confirmado);

    const resultado = transformarModulo(descriptor, spec, hoja);
    if (resultado.erroresLectura?.length) return marcarNoProcesable(resultado.erroresLectura.join(" "));
    // Celdas con su divisa escrita y sin TRM de cierre: no se leen como pesos ni se dejan fuera en
    // silencio. Igual que una hoja en divisa, la carga no sigue hasta que se indique la TRM.
    // Ingresos, archivo mixto con las notas crédito declaradas con el mismo signo de las ventas: si
    // ninguna fila las nombra (concepto o documento), no hay a cuáles cambiar el signo.
    if (resultado.sinNotasCreditoReconocidas) {
      const declarado = resultado.contenido?.declarado ?? "positivo";
      const igualQueVentas = resultado.contenido?.ventas === "negativo" ? ", igual que las ventas," : "";
      return marcarNoProcesable(
        `Declaraste que las notas crédito vienen en ${declarado}${igualQueVentas} pero ninguna fila del archivo se reconoce como nota crédito por su concepto o su documento («Nota crédito», «NC…»). `
        + "Carga las notas crédito en un archivo aparte eligiendo «Solo notas crédito», o revisa la declaración.",
      );
    }
    const sinTrm = resultado.importesSinTrm ?? [];
    if (sinTrm.length > 0) {
      const ejemplo = sinTrm[0];
      return marcarNoProcesable(
        `El archivo trae ${sinTrm.length} importe(s) en moneda extranjera (p. ej. fila ${ejemplo.filaNum}, «${ejemplo.columna}»: ${ejemplo.texto}). `
        + "Indica la TRM de cierre para convertirlos a pesos y vuelve a cargarlo.",
      );
    }
    // Un saldo a favor que el archivo imprime como desglose de otro balde no suma, y uno que imprime
    // en positivo y resta del total se lee en negativo: el lote lo guarda así para que el borrador y
    // cualquier reproceso lean lo mismo que esta lectura.
    const edadesNoSumadas = resultado.edadesNoSumadas ?? [];
    const edadesQueRestan = resultado.edadesQueRestan ?? [];
    if ((edadesNoSumadas.length > 0 || edadesQueRestan.length > 0) && spec.familias?.edades) {
      spec = {
        ...spec,
        familias: {
          ...spec.familias,
          edades: spec.familias.edades.map((c) => ({
            ...c,
            ...(edadesNoSumadas.includes(c.etiqueta) ? { clase: "excluir" as const } : {}),
            ...(edadesQueRestan.includes(c.etiqueta) ? { resta: true } : {}),
          })),
        },
      };
    }
    if (resultado.filas.length === 0) {
      return marcarNoProcesable("No se leyeron filas con el mapeo actual. Ajusta las columnas.");
    }
    // Un patrón puede coincidir en los rótulos y aun así no leer ningún ítem: el mismo reporte
    // exportado con las columnas corridas (TKT-76/77, SIESA «por edades» con el tercero y el
    // documento en columnas distintas a las de la muestra) dejaba TODAS las filas como
    // agrupadoras y un borrador que no se podía confirmar. Se detiene aquí, al leer.
    if (patron && !resultado.filas.some((fila) => fila.tipoFila === "movimiento")) {
      return marcarNoProcesable(
        `El archivo coincide en los títulos con el patrón ${aplicativo.name} v${patron.version} (${patron.porcentaje} %), `
        + `pero con él no se leyó ningún ítem: todas las filas quedaron como encabezados o totales. `
        + "Las columnas de este reporte están ubicadas distinto a las de la muestra del patrón; "
        + "pide a un administrador que cree una versión nueva del patrón con este archivo.",
      );
    }
    if (
      (spec.subtotales === "manual" || spec.subtotalesFila != null)
      && !resultado.filas.some((fila) => (
        fila.filaNum === spec.subtotalesFila
        && fila.tipoFila === "total"
        && fila.motivo?.startsWith("gran_total:marca_manual")
      ))
    ) {
      return marcarNoProcesable("La fila exacta indicada no pudo convertirse en el total del archivo con el mapeo actual.");
    }

    const huella = calcularHuella(hoja.nombre, hoja.filas[spec.filaEncabezado - 1] ?? []);
    // Reconciliación (red de seguridad de integridad): si quedaron filas con valor real por
    // encima del inicio efectivo, se guarda junto al spec del LOTE (JSON libre, sin migración)
    // para que el borrador pueda avisarlo. El perfil reutilizable (`perfilCargaModulo`) NO
    // lleva esta marca: es información de ESTE archivo, no del layout que se memoriza.
    const reconciliacion = resultadoAReconciliacion(resultado);
    // Ingresos: lo que declaró el analista y lo que la lectura hizo con el signo. El borrador lo
    // cuenta y la promoción lo congela por archivo en el cargue.
    const signoContenido = resultado.contenido ?? null;
    const specConReconciliacion = {
      ...spec,
      ...(reconciliacion ? { reconciliacion } : {}),
      ...(detalleValor ? { detalleValor } : {}),
      ...(signoContenido ? { signoContenido } : {}),
      // Archivo manual: el formato propio que se guarda (o cuyo uso se cuenta) al confirmar.
      ...(propuestaFormatoManual ? { propuestaFormatoManual } : {}),
      // «Corregir lectura»: con qué se leyó, para abrir la carga como quedó (`correccion-lectura.ts`).
      correccion: lecturaParaCorregir({
        erpId: aplicativo.id,
        hoja: hoja.nombre,
        configurada: configurarEnCarga,
        sinFormatoManual: String(formData.get("formatoManual") ?? "") === "ninguno",
        // El mapeo del modal (columnas del patrón ajustadas o formato propio), antes de las respuestas de la carga.
        spec: origen === "patron" ? null : lectura.spec,
        respuestas: respuestasCargaDeFormulario(formData),
      }),
    };
    const detalleFormatoManual = propuestaFormatoManual?.formatoUsadoId != null
      ? ` · formato propio del cliente (${propuestaFormatoManual.porcentaje ?? 100} %)${origen === "perfil" ? "" : ", con el mapeo ajustado"}`
      : propuestaFormatoManual?.perfilLegadoId != null
        ? ` · formato propio anterior del cliente${origen === "perfil" ? "" : ", con el mapeo ajustado"}`
        : "";
    const clasificadorDelCargue = patron?.clasificadorCambiado
      ? ` · ${descriptor.columnas.find((c) => c.nombre === descriptor.clasificador)?.etiqueta ?? "Clasificador"} solo para este cargue: ${
          modoClasificadorDe(spec) === "global"
            ? "único para todo el archivo"
            : `columna ${letraColumnaModulo((spec.columnas[descriptor.clasificador] ?? 0) + (hoja.columnaInicial ?? 0))}`
        }`
      : "";
    const detalleCentro = sinCentro ? " · sin separar por centro de costo (solo este cargue)" : "";
    const detallePatron = (patron
      ? ` · patrón ${aplicativo.name} v${patron.version} (${patron.porcentaje} %)${patron.versionPropuesta != null ? `, escogida en la carga (se proponía la v${patron.versionPropuesta})` : ""}${clasificadorDelCargue}${patron.totalDelCargue ? ` · ${patron.totalDelCargue}` : ""}`
      : configurarEnCarga
        ? lectura.ajuste
          ? ` · ${aplicativo.name} · columnas de la v${lectura.ajuste.base.version} ajustadas al corregir la lectura y guardadas en el patrón`
          : ` · ${aplicativo.name} · columnas del patrón ajustadas al corregir la lectura (solo este cargue)`
        : ` · ${aplicativo.name}${detalleFormatoManual}`) + detalleCentro + detalleAuditoriaAgruparPor(mapeo.agruparPor);

    let ajusteGuardado: AjusteGuardado | null = null;
    try {
      await prisma.$transaction(async (tx) => {
        for (let i = 0; i < resultado.filas.length; i += LOTE_STAGING_MODULO) {
          await tx.moduloImportacionStaging.createMany({
            data: resultado.filas.slice(i, i + LOTE_STAGING_MODULO).map((f) => ({
              loteId, moduloCodigo, clienteId, hoja: hoja.nombre, filaNum: f.filaNum,
              clasificador: f.clasificador, valor: f.valor, tipoFila: f.tipoFila,
              // Lo que el transform calcula aparte de los roles (baldes de vencimiento, su
              // suma, el saldo que declaraba la columna de total, el que declara una
              // cabecera de tercero) viaja DENTRO de `datos`: es el único campo que el
              // motor lleva del staging al detalle. Sin esto se perdería en esta frontera.
              // Para los módulos sin familias devuelve el mismo objeto, sin copiarlo.
              datos: datosConExtrasCartera(f.datos, f) as Prisma.InputJsonValue,
              omitida: f.omitida ?? null,
              motivoTipoFila: f.motivo ?? null,
            })),
          });
        }
        // «Corregir lectura» de un administrador: el ajuste se guarda en el patrón junto con el borrador.
        if (lectura.ajuste) {
          ajusteGuardado = await guardarAjusteEnPatron(tx, {
            moduloCodigo, erpId: aplicativo.id, clienteId, clienteNombre: cliente.name, loteId, ajuste: lectura.ajuste,
            nota: notaVersionDeCorreccion({ archivo: nombreArchivo, cliente: cliente.name, periodo: periodoArchivo, versionBase: lectura.ajuste.base.version }),
            usuario: { id: user?.id ?? null, nombre: user?.name ?? null },
          });
        }
        await tx.moduloImportacionLote.create({
          data: {
            moduloCodigo, loteId, clienteId, archivoNombre: nombreArchivo, archivoTam: tamArchivo(contenidoOriginal.byteLength),
            periodoInicial, periodoFinal,
            anexoEncabezadoId,
            filasLeidas: resultado.filasLeidas, filasExcluidas: resultado.filasExcluidas,
            huella, origenExtraccion: origen, specJson: specConReconciliacion,
            patronVersionId: patron?.versionId ?? ajusteGuardado?.id ?? null, patronCoincidencia: patron?.porcentaje ?? null,
            cargadoPor: user?.name ?? null, cargadoPorId: user?.id ?? null,
          },
        });
        const originalActualizado = await tx.archivoOriginalModulo.updateMany({
          where: { loteId, estado: "recibido", disponible: true },
          data: { estado: "borrador" },
        });
        if (originalActualizado.count !== 1) {
          throw new Error("La bitácora durable del original no está disponible; no se creó el borrador.");
        }
        // Con patrón se cuenta el uso de la versión; la memoria por cliente es solo del archivo manual.
        // `updateMany`: si la borraron en este instante, el cargue sigue (ya se leyó con ella).
        if (patron) {
          await tx.versionPatronArchivoModulo.updateMany({
            where: { id: patron.versionId },
            data: { vecesUsado: { increment: 1 }, ultimoUsoEn: new Date() },
          });
        }
        // El formato propio del cliente ya NO se guarda al leer (21/Oct/2026): un borrador que se
        // descarta no debe tocar la memoria. Queda en el spec del lote y se guarda al confirmar.
        // «Corregir lectura»: el borrador corregido se retira aquí, o no se crea el nuevo.
        if (reemplazo) await retirarBorradorEnTx(tx, reemplazo.loteId, reemplazo.loteDbId);
      }, {
        maxWait: 5_000,
        timeout: TIMEOUT_TRANSACCION_MODULO_MS,
      });
    } catch (e) {
      return marcarNoProcesable(
        e instanceof BorradorYaRetirado || e instanceof ErrorAjustePatron ? e.message : mensajeErrorBD("leerDatosModulo.crearBorrador", e),
      );
    }
    loteOriginalRecibido = null;
    // El ajuste guardado en el patrón: su auditoría y su muestra —copia de este original con las
    // personas ficticias—, que se genera después de responder (leer el original entero puede tardar).
    let textoAjuste = "";
    if (ajusteGuardado) {
      const guardado: AjusteGuardado = ajusteGuardado;
      const baseAjuste = lectura.ajuste?.base.version;
      const rutaPatrones = `/modulos/${moduloCodigo.toLowerCase()}/patrones`;
      await logAudit({
        user: user?.name ?? "Sistema",
        action: guardado.accion === "creó" ? "CREÓ PATRÓN DE ARCHIVO" : "EDITÓ PATRÓN DE ARCHIVO",
        entity: `${descriptor.label} · ${aplicativo.name} v${guardado.version}`,
        detail: guardado.accion === "creó"
          ? `Desde «Corregir lectura» de ${nombreArchivo} (${cliente.name}): columnas de la v${baseAjuste} ajustadas · pendiente: sirve solo a ${cliente.name} hasta aprobarla`
          : `Desde «Corregir lectura» de ${nombreArchivo} (${cliente.name}): mapeo ajustado; la muestra pasa a ser copia de este archivo`,
        clientId: clienteId,
      });
      if (guardado.desactivada) {
        await logAudit({
          user: user?.name ?? "Sistema",
          action: "DESACTIVÓ PATRÓN DE ARCHIVO",
          entity: `${descriptor.label} · ${aplicativo.name} v${guardado.desactivada.version}`,
          detail: `${guardado.desactivada.estado} → inactiva · la reemplaza la v${guardado.version}, creada desde «Corregir lectura»`,
          clientId: clienteId,
        });
      }
      after(async () => {
        const muestra = await guardarMuestraRecortada(guardado.id, { reemplazar: true, reemplazarSubida: true });
        if (muestra.ok && muestra.yaTenia) return;
        await logAudit({
          user: user?.name ?? "Sistema",
          action: muestra.ok ? "GENERÓ MUESTRA DE PATRÓN" : "SIN MUESTRA AUTOMÁTICA DE PATRÓN",
          entity: `${descriptor.label} · ${aplicativo.name} v${guardado.version}`,
          detail: muestra.ok
            ? `${muestra.nombre} · copia de ${muestra.filasDatos} filas del original de ${cliente.name} con su formato y las personas ficticias`
            : `${muestra.motivo} Sube una muestra antes de aprobarla.`,
          clientId: clienteId,
        });
        revalidatePath(rutaPatrones);
      });
      revalidatePath(rutaPatrones);
      textoAjuste = guardado.accion === "creó"
        ? ` Se creó la v${guardado.version} de ${aplicativo.name}, pendiente: sirve solo a ${cliente.name} hasta que la apruebes en «Patrones»${guardado.desactivada ? `; la v${guardado.desactivada.version} quedó inactiva` : ""}.`
        : ` Se modificó la v${guardado.version} de ${aplicativo.name}; su muestra pasa a ser una copia de este archivo.`;
    }
    if (reemplazo) {
      await logAudit({
        user: user?.name ?? "Sistema",
        action: `CORRIGIÓ la lectura de ${descriptor.label}`,
        entity: cliente.name,
        detail: `${nombreArchivo} · el borrador ${reemplazo.loteId} se reemplazó por ${loteId}${detallePatron}`,
        clientId: clienteId,
      });
    }

    await logAudit({
      user: user?.name ?? "Sistema",
      action: `LEYÓ archivo de ${descriptor.label}`,
      entity: cliente.name,
      detail: `${resultado.filas.length} filas · ${nombreArchivo}${detallePatron}${detalleAuditoriaContenido(signoContenido)}${mapeo.contenidoActivos ? ` · contenido: ${INFO_CONTENIDO_ACTIVOS[mapeo.contenidoActivos].rotulo}` : ""}${detalleAuditoriaContenidoDistinto(descriptor, patron?.contenidoDeclarado ?? null, mapeo.contenido ?? mapeo.contenidoActivos)}${detalleValor}${edadesNoSumadas.length > 0 ? ` · sin sumar (repiten otro rango): ${edadesNoSumadas.join(", ")}` : ""}${edadesQueRestan.length > 0 ? ` · restan (saldo a favor en positivo): ${edadesQueRestan.join(", ")}` : ""} · original conservado · SHA-256 ${huellaOriginal.slice(0, 12)}…`,
      clientId: clienteId,
    });
    // Un pie de página que la plataforma no reconoce sola y el analista marcó: queda en la auditoría
    // y se avisa a quienes administran los patrones, para agregarlo al reconocimiento automático.
    if (mapeo.pieMarcado) {
      const pie = mapeo.pieMarcado;
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "MARCÓ PIE DE PÁGINA SIN RECONOCER",
        entity: `${descriptor.label} · ${aplicativo.name}`,
        detail: `«${pie.texto}» en ${pie.celda} · ${pie.filas} ${pie.filas === 1 ? "fila no suma" : "filas no suman"} · ${nombreArchivo} de ${cliente.name} · borrador ${loteId}`,
        clientId: clienteId,
      });
      await avisarPieSinReconocer({
        clienteId,
        cliente: cliente.name,
        modulo: descriptor.label,
        aplicativo: aplicativo.name,
        texto: pie.texto,
        celda: pie.celda,
        actorId: user?.id ?? null,
        actor: user?.name ?? "Sistema",
      });
    }
    revalidarListadosModulo(moduloCodigo);
    return { ok: true, loteId, message: `Archivo leído.${textoAjuste} Revisa el borrador.`, ...(textoAjuste ? { patronGuardado: textoAjuste.trim() } : {}) };
  } catch (e) {
    if (loteOriginalRecibido) {
      await prisma.archivoOriginalModulo.updateMany({
        where: {
          loteId: loteOriginalRecibido,
          estado: { in: ["recibido", "no_procesable"] },
        },
        data: datosArchivoOriginalNoProcesable(false),
      }).catch((errorEstado) => registrarError("leerDatosModulo.marcarNoProcesableInesperado", errorEstado));
      revalidarListadosModulo(moduloCodigo);
    }
    return { ok: false, message: mensajeErrorBD("leerDatosModulo", e) };
  }
}

/**
 * Reasigna el agrupador (clasificador) de filas del staging en la COLUMNA y en `datos[rol]`, en
 * una sola sentencia. Las dos copias tienen que ir juntas: en Cartera y CxP la cuenta del archivo
 * que usa el cruce por tercero sale de `datos.cuenta` (la promoción la copia a `cuentaCliente`),
 * no de la columna; cambiar solo la columna dejaría la fila «sin clasificar» en ese cruce.
 */
function asignarAgrupadorStaging(loteId: string, rol: string, valor: string | null, filtro: Prisma.Sql) {
  return prisma.$executeRaw`
    UPDATE "modulo_importacion_staging"
    SET "clasificador" = ${valor},
        "datos" = jsonb_set(COALESCE("datos", '{}'::jsonb), ARRAY[${rol}]::text[], COALESCE(to_jsonb(${valor}::text), 'null'::jsonb), true)
    WHERE "lote_id" = ${loteId} AND ${filtro}`;
}

// ============================================================
// EDITAR el borrador: marcar agrupador / subtotal / omitir por fila (se guarda en el staging).
// ============================================================
/** Tope por petición: una página de detalle que el navegador pinta sin ahogarse. */
const FILAS_POR_PAGINA_BORRADOR = 500;

/**
 * Detalle de un grupo del borrador. La pantalla ya no recibe las filas del archivo completo
 * (INCODOL: 125.043 filas = 73,5 MB), así que las pide grupo por grupo y de a páginas; los
 * filtros por columna y los renglones de estructura se resuelven aquí, con las mismas
 * funciones puras que usaba el navegador.
 */
export async function filasBorradorModulo(entrada: {
  loteId: string;
  /** El grupo que se abre. Con `todos`, opcional: restringe la lista plana a ese grupo. */
  clasificador?: string | null;
  /**
   * Lista PLANA: las filas de todos los grupos juntas, para ver y ordenar de una vez lo que
   * coincide con «Novedades» o con un filtro, sin abrir los grupos uno por uno.
   */
  todos?: boolean;
  desde?: number;
  verEstructura?: boolean;
  soloNovedades?: number[];
  filtros?: Record<string, string>;
  /** Orden por columna de las filas del grupo; se valida contra las columnas del cargue. */
  orden?: { columna: string; direccion: string } | null;
  /**
   * «Fila N» tocada en una alerta: SOLO esas filas del archivo (una lista o un tramo), en su
   * orden. Manda sobre el grupo, los filtros, las novedades y los renglones de cuenta ocultos:
   * se va a buscar una fila concreta y tiene que aparecer.
   */
  enfoque?: { filas?: number[]; desde?: number; hasta?: number } | null;
}): Promise<PaginaFilasBorrador> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message, filas: [], total: 0 };
  const id = String(entrada.loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido.", filas: [], total: 0 };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId: id }, select: { clienteId: true, moduloCodigo: true, specJson: true } });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente.", filas: [], total: 0 };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message, filas: [], total: 0 };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo desconocido.", filas: [], total: 0 };
    // Nómina: el grupo es del «Agrupar por» del lote (código, nombre o cuenta del cliente).
    const agruparPor = descriptor.consolidado ? agruparPorDeLote(lote.specJson) : null;

    const grupo = String(entrada.clasificador ?? "").trim();
    const todos = entrada.todos === true;
    const enfoque = normalizarEnfoque(entrada.enfoque);
    if (!todos && !grupo && !enfoque) return { ok: false, message: "Indica el grupo del detalle.", filas: [], total: 0 };
    const novedades = Array.isArray(entrada.soloNovedades) ? new Set(entrada.soloNovedades.filter(Number.isInteger)) : null;
    const filtros = entrada.filtros && hayFiltrosDetalleModulo(entrada.filtros) ? entrada.filtros : null;
    const desde = Number.isInteger(entrada.desde) && entrada.desde! > 0 ? entrada.desde! : 0;
    // Ordenar, como filtrar, exige ver el grupo entero: la página es una porción del total.
    const ordenPedido = entrada.orden ?? null;
    const recorta = enfoque != null || todos || entrada.verEstructura !== true || novedades != null || filtros != null || ordenPedido != null;

    // Sin nada que recortar, la página se pide directamente a la base: un grupo de 23.000 filas
    // no viaja entero para mostrar 500. Con filtros hay que verlo completo, pero es UN grupo.
    if (!recorta) {
      const [filas, total] = await Promise.all([
        filasDelGrupo(id, grupo, { limite: FILAS_POR_PAGINA_BORRADOR, desde, agruparPor }),
        conteoDelGrupo(id, grupo, agruparPor),
      ]);
      return { ok: true, filas, total };
    }

    const familias = ((lote.specJson ?? {}) as { familias?: Record<string, { etiqueta: string }[]> }).familias;
    const columnas = conColumnaDiferencia(descriptor, columnasDetalleModulo(descriptor, (familias?.edades ?? []).map((e) => e.etiqueta)));
    // Con un enfoque, solo esas filas tal como están en el archivo. Si no, la lista plana recorre el
    // lote entero (la página del borrador ya lo lee al abrir) y, si se eligió un grupo, se queda con el suyo.
    let visibles: FilaBorrador[];
    if (enfoque) visibles = await filasDelLotePorNumero(id, enfoque, agruparPor);
    else {
      visibles = todos ? await filasDelLote(id, { agruparPor }) : await filasDelGrupo(id, grupo, { agruparPor });
      if (todos && grupo) visibles = visibles.filter((f) => grupoDeFila(f) === grupo);
      if (entrada.verEstructura !== true) visibles = visibles.filter((f) => !esRenglonEstructura(f));
      if (novedades) visibles = visibles.filter((f) => novedades.has(f.filaNum));
    }
    // La diferencia se ordena y se filtra por su tamaño, sin importar el signo.
    const valorDe = (fila: FilaBorrador, columna: Pick<ColumnaDetalle, "nombre" | "tipo" | "familia" | "calculada">) =>
      columna.nombre === descriptor.clasificador ? fila.clasificador : valorOrdenFiltroDetalle(fila, columna);
    if (filtros && !enfoque) visibles = filtrarFilasDetalleModulo(visibles, columnas, filtros, valorDe);
    const orden = normalizarOrden(ordenPedido, columnas.map((c) => c.nombre));
    if (orden) {
      const porColumna = new Map(columnas.map((c) => [c.nombre, c]));
      visibles = ordenarFilas(
        visibles,
        orden,
        (fila, columna) => { const c = porColumna.get(columna); return c ? valorDe(fila, c) : null; },
        (columna) => { const t = porColumna.get(columna)?.tipo; return t === "moneda" || t === "numero"; },
      );
    }
    return { ok: true, filas: visibles.slice(desde, desde + FILAS_POR_PAGINA_BORRADOR), total: visibles.length };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("filasBorradorModulo", e), filas: [], total: 0 };
  }
}

/** Tope de filas de un grupo que se marca entero: más que eso no cabe con holgura en el navegador. */
const FILAS_MAX_GRUPO_COMPLETO = 30_000;

/**
 * TODAS las filas de un grupo del borrador, sin filtros ni páginas: la casilla del renglón del
 * grupo marca el grupo entero (por ejemplo, para omitir un concepto de nómina que no entra) y la
 * pantalla necesita cada fila para descontarla del total antes de guardar. Sin los renglones de
 * estructura, salvo que la tabla los esté mostrando.
 */
export async function filasGrupoCompletoBorrador(entrada: {
  loteId: string;
  clasificador: string;
  verEstructura?: boolean;
}): Promise<PaginaFilasBorrador> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message, filas: [], total: 0 };
  const id = String(entrada.loteId ?? "").trim();
  const grupo = String(entrada.clasificador ?? "").trim();
  if (!id || !grupo) return { ok: false, message: "Indica el borrador y el grupo.", filas: [], total: 0 };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId: id }, select: { clienteId: true, moduloCodigo: true, specJson: true } });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente.", filas: [], total: 0 };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message, filas: [], total: 0 };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo desconocido.", filas: [], total: 0 };
    const agruparPor = descriptor.consolidado ? agruparPorDeLote(lote.specJson) : null;
    const total = await conteoDelGrupo(id, grupo, agruparPor);
    if (total > FILAS_MAX_GRUPO_COMPLETO) {
      return {
        ok: false,
        message: `El grupo ${grupo} tiene ${total.toLocaleString("es-CO")} filas: se marca entero hasta ${FILAS_MAX_GRUPO_COMPLETO.toLocaleString("es-CO")}. Ábrelo y márcalas por partes.`,
        filas: [],
        total,
      };
    }
    let filas = await filasDelGrupo(id, grupo, { agruparPor });
    if (entrada.verEstructura !== true) filas = filas.filter((f) => !esRenglonEstructura(f));
    return { ok: true, filas, total: filas.length };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("filasGrupoCompletoBorrador", e), filas: [], total: 0 };
  }
}

/**
 * Una página del detalle de un cargue. La pantalla ya no recibe las filas con la página (un
 * cargue de nómina son cientos de miles), así que las pide de a 500; con filtros de columna el
 * servidor recorre el cargue y filtra con las mismas funciones puras que usaba el navegador.
 */
export async function filasDetalleCargue(entrada: {
  encabezadoId: number;
  desde?: number;
  filtros?: Record<string, string>;
  /** Orden por columna pedido desde la tabla; se valida contra las columnas del cargue. */
  orden?: { columna: string; direccion: string } | null;
}): Promise<{ ok: boolean; message?: string; filas: FilaDetalleCargue[]; total: number }> {
  const authz = await authorizePermiso("modulos_datos:ver");
  if (!authz.ok) return { ok: false, message: authz.message, filas: [], total: 0 };
  const encabezadoId = Number(entrada.encabezadoId);
  if (!Number.isInteger(encabezadoId)) return { ok: false, message: "Cargue inválido.", filas: [], total: 0 };
  try {
    const encabezado = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId },
      select: { clienteId: true, moduloCodigo: true, rangosEdades: true },
    });
    if (!encabezado) return { ok: false, message: "El cargue ya no existe.", filas: [], total: 0 };
    const scope = await authorizePermiso("modulos_datos:ver", { clientId: encabezado.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message, filas: [], total: 0 };
    const descriptor = descriptorModulo(encabezado.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo desconocido.", filas: [], total: 0 };
    const columnas = columnasDetalleModulo(descriptor, encabezado.rangosEdades);
    const pagina = await paginaDetalleCargue({
      encabezadoId,
      descriptor,
      columnas,
      desde: entrada.desde,
      limite: FILAS_POR_PAGINA_BORRADOR,
      filtros: entrada.filtros && hayFiltrosDetalleModulo(entrada.filtros) ? entrada.filtros : null,
      orden: normalizarOrden(entrada.orden, columnas.map((c) => c.nombre)),
    });
    return { ok: true, ...pagina };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("filasDetalleCargue", e), filas: [], total: 0 };
  }
}

export async function aplicarCambiosBorradorModulo(
  loteId: string,
  cambios: { filaNum: number; tipoFila?: string; omitida?: boolean | null; clasificador?: string | null }[],
  periodo?: string,
): Promise<ActionState> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId: id }, select: { clienteId: true, moduloCodigo: true } });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente." };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const periodoNormalizado = periodo?.trim() ?? "";
    if (periodo !== undefined && !/^\d{4}-\d{2}$/.test(periodoNormalizado)) {
      return { ok: false, message: "Indica el período en formato AAAA-MM." };
    }
    const periodoFuturo = periodo !== undefined ? motivoPeriodoFuturo(periodoNormalizado) : null;
    if (periodoFuturo) return { ok: false, message: periodoFuturo };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    const validos = cambios.filter((c) => Number.isInteger(c.filaNum));
    // Agrupador manual: reasigna el clasificador de las filas (vacío → sin clasificar), agrupado
    // por valor para escribirlo en una sola sentencia por agrupador.
    const porAgrupador = new Map<string | null, number[]>();
    for (const c of validos) {
      if (c.clasificador === undefined) continue;
      const valor = c.clasificador?.trim() ? c.clasificador.trim() : null;
      porAgrupador.set(valor, [...(porAgrupador.get(valor) ?? []), c.filaNum]);
    }
    // «Incluir» una fila apartada: el lector la dejó en 0 y su importe vive en `datos`.
    const aIncluir = validos.filter((c) => c.tipoFila === "movimiento").map((c) => c.filaNum);
    const enCeroPorIncluir = aIncluir.length > 0
      ? await prisma.moduloImportacionStaging.findMany({
          where: { loteId: id, filaNum: { in: aIncluir }, valor: 0 },
          select: { filaNum: true, datos: true },
        })
      : [];
    const valorRecuperado = new Map(enCeroPorIncluir.map((f) => [
      f.filaNum,
      valorAlIncluir({ valor: 0, datos: (f.datos ?? {}) as Record<string, unknown> }, descriptor?.valor),
    ]));
    // Las filas que reciben lo mismo van en una sola sentencia por tanda: omitir grupos enteros son
    // miles de filas y, fila por fila, la transacción se pasaba del tiempo (P2028).
    await prisma.$transaction([
      ...planCambiosBorrador(validos, (filaNum) => valorRecuperado.get(filaNum)).map(({ data, filas }) =>
        prisma.moduloImportacionStaging.updateMany({ where: { loteId: id, filaNum: filas.length === 1 ? filas[0] : { in: filas } }, data }),
      ),
      ...[...porAgrupador].flatMap(([valor, todas]) =>
        enTandas(todas).map((filas) =>
          descriptor && !descriptor.nomina
            ? asignarAgrupadorStaging(id, descriptor.clasificador, valor, Prisma.sql`"fila_num" IN (${Prisma.join(filas)})`)
            : prisma.moduloImportacionStaging.updateMany({ where: { loteId: id, filaNum: { in: filas } }, data: { clasificador: valor } }),
        ),
      ),
      ...(periodo !== undefined
        ? [
            prisma.moduloImportacionLote.update({
              where: { loteId: id },
              data: {
                periodoInicial: new Date(`${periodoNormalizado}-01T00:00:00`),
                periodoFinal: new Date(`${periodoNormalizado}-01T00:00:00`),
              },
            }),
            prisma.archivoOriginalModulo.updateMany({
              where: { loteId: id },
              data: { periodo: periodoNormalizado },
            }),
          ]
        : []),
    ], { maxWait: 10_000, timeout: 60_000 });
    // Editar el borrador es trabajo: queda en la bitácora (el reporte para gerencia lo
    // cuenta una vez por borrador y día, como los cambios del borrador de balance).
    const user = await getCurrentUser();
    const omitidas = validos.filter((c) => c.omitida === true).length;
    const incluidas = validos.filter((c) => c.omitida === false || c.tipoFila === "movimiento").length;
    const reclasificadas = validos.filter((c) => c.tipoFila === "agrupadora" || c.tipoFila === "total").length;
    const agrupadas = [...porAgrupador.values()].reduce((s, filas) => s + filas.length, 0);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "GUARDÓ cambios en borrador de módulo",
      entity: lote.moduloCodigo,
      detail: `${validos.length} fila(s): ${omitidas} omitida(s), ${incluidas} incluida(s), ${reclasificadas} reclasificada(s), ${agrupadas} con agrupador cambiado${periodo !== undefined ? ` · período ${periodoNormalizado}` : ""}`,
      clientId: lote.clienteId,
      documento: documentoAuditoria("lote", id),
    });
    revalidatePath(`${rutaModulo(lote.moduloCodigo)}/borradores/${id}`);
    revalidarListadosModulo(lote.moduloCodigo);
    return { ok: true, message: "Cambios guardados." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("aplicarCambiosBorradorModulo", e) };
  }
}

/** ¿El cliente ya usa ese agrupador: en el cargue al que se suma, en sus cuentas guardadas o en el borrador? */
async function nombreEnUso(e: { loteId: string; clienteId: number; moduloCodigo: string; anexoEncabezadoId: number | null; nombre: string }): Promise<boolean> {
  const encontrados = await Promise.all([
    prisma.consolidacionModuloCliente.findFirst({ where: { clienteId: e.clienteId, moduloCodigo: e.moduloCodigo, clasificador: e.nombre }, select: { id: true } }),
    prisma.moduloImportacionStaging.findFirst({ where: { loteId: e.loteId, clasificador: e.nombre }, select: { id: true } }),
    e.anexoEncabezadoId != null
      ? prisma.moduloDatoDetalle.findFirst({ where: { encabezadoId: e.anexoEncabezadoId, clasificador: e.nombre, encabezado: { esOficial: true } }, select: { id: true } })
      : Promise.resolve(null),
  ]);
  return encontrados.some((x) => x != null);
}

/**
 * Le pone NOMBRE a un agrupador del borrador que nombra el sistema y no el archivo: las filas «(sin
 * clasificar)» (el archivo no trae la columna del clasificador) o el agrupador único para todo el
 * archivo («GLOBAL», «Facturas · GLOBAL»…), que se puede cambiar siempre. En un archivo de Ingresos de
 * un solo tipo el nombre conserva su prefijo. Con un nombre propio se concilian como un renglón más
 * del Consolidado; en un anexo, un nombre que ya usa el cargue destino junta las filas en ese renglón.
 * Nómina no aplica: su clasificador es el código del concepto y de él depende la homologación.
 */
export async function nombrarAgrupadorBorrador(input: { loteId: string; actual: string | null; nombre: string }): Promise<ActionState> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(input?.loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  if (input?.actual !== null && typeof input?.actual !== "string") return { ok: false, message: "Agrupador inválido." };
  const actual = input.actual?.trim() || null;
  const escrito = normalizarNombreClasificador(input?.nombre);
  if (!escrito.ok) return escrito;
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({
      where: { loteId: id },
      select: { clienteId: true, moduloCodigo: true, anexoEncabezadoId: true, specJson: true },
    });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente." };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo no soportado." };
    if (descriptor.nomina) return { ok: false, message: "En Nómina el agrupador es el código del concepto: no se renombra." };

    const lectura = lecturaAgrupadorDeLote(lote.specJson);
    if (!esNombrable(actual, lectura)) return { ok: false, message: `«${actual}» lo trae el archivo: no se renombra aquí.` };
    const prefijo = prefijoDeLectura(lectura);
    // Solo las facturas toman tal cual un nombre que el cliente ya usa (el mismo criterio de la pantalla).
    const yaSeUsa = prefijo === "facturas" && await nombreEnUso({
      loteId: id, clienteId: lote.clienteId, moduloCodigo: lote.moduloCodigo, anexoEncabezadoId: lote.anexoEncabezadoId, nombre: escrito.nombre,
    });
    const nombre = normalizarNombreClasificador(nombreFinalAgrupador(escrito.nombre, prefijo, yaSeUsa ? [escrito.nombre] : []));
    if (!nombre.ok) return nombre;
    const etiqueta = actual ?? SIN_CLASIFICAR;
    if (nombre.nombre === actual) return { ok: false, message: `Ya se llama «${etiqueta}».` };
    const filtro = actual != null
      ? Prisma.sql`"clasificador" = ${actual}`
      : Prisma.sql`("clasificador" IS NULL OR btrim("clasificador") = '')`;
    const filas = await asignarAgrupadorStaging(id, descriptor.clasificador, nombre.nombre, filtro);
    if (filas === 0) return { ok: false, message: `No hay filas «${etiqueta}» en este borrador.` };

    const [user, cliente, destino] = await Promise.all([
      getCurrentUser(),
      prisma.client.findUnique({ where: { id: lote.clienteId }, select: { name: true } }),
      lote.anexoEncabezadoId != null
        ? prisma.moduloDatoEncabezado.findUnique({ where: { id: lote.anexoEncabezadoId }, select: { version: true, periodo: true } })
        : Promise.resolve(null),
    ]);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "NOMBRÓ agrupador del borrador",
      documento: documentoAuditoria("lote", id),
      entity: cliente?.name ?? `Cliente ${lote.clienteId}`,
      detail: `${lote.moduloCodigo} · ${filas} fila(s) «${etiqueta}» → «${nombre.nombre}»`
        + (destino ? ` · anexo a la v${destino.version} de ${destino.periodo}` : ""),
      clientId: lote.clienteId,
    });
    revalidatePath(`${rutaModulo(lote.moduloCodigo)}/borradores/${id}`);
    return { ok: true, message: `${filas === 1 ? "La fila quedó" : `Las ${filas} filas quedaron`} como «${nombre.nombre}».` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("nombrarAgrupadorBorrador", e) };
  }
}

// ============================================================
// PROMOVER el borrador a oficial (staging → detalle) + purga.
// ============================================================
export async function cargarBorradorModulo(_prev: ActionState | undefined, formData: FormData): Promise<ActionState & { encabezadoId?: number; modo?: "agregar" | "version" }> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const loteId = String(formData.get("loteId") ?? "").trim();
  if (!loteId) return { ok: false, message: "Borrador inválido." };
  const periodo = String(formData.get("periodo") ?? "").trim();
  if (!/^\d{4}-\d{2}$/.test(periodo)) return { ok: false, message: "Indica el período (p. ej. 2026-03)." };
  const periodoFuturo = motivoPeriodoFuturo(periodo);
  if (periodoFuturo) return { ok: false, message: periodoFuturo };
  const observaciones = String(formData.get("observaciones") ?? "").trim().slice(0, 4000) || null;
  try {
    // Reintento idempotente: si el navegador perdió la respuesta después del
    // commit, el lote ya no existe pero su encabezado conserva el mismo UUID.
    const yaPromovido = await prisma.moduloDatoEncabezado.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true, version: true },
    });
    if (yaPromovido) {
      const scope = await authorizePermiso("modulos_datos:crear", { clientId: yaPromovido.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
      return { ok: true, encabezadoId: yaPromovido.id, message: `La versión v${yaPromovido.version} ya había sido cargada.` };
    }
    // Mismo reintento, pero para un anexo (modo "agregar"): el detalle ya se sumó al
    // vigente en un intento previo, aunque este loteId no bautizó ningún encabezado.
    const yaFusionado = await prisma.moduloDatoEncabezado.findFirst({
      where: { observaciones: { contains: marcaAnexoModulo(loteId) } },
      select: { id: true, clienteId: true, version: true, periodo: true },
    });
    if (yaFusionado) {
      const scope = await authorizePermiso("modulos_datos:crear", { clientId: yaFusionado.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
      return { ok: true, encabezadoId: yaFusionado.id, message: `Ese archivo ya se había agregado a la v${yaFusionado.version} del período ${yaFusionado.periodo}.` };
    }

    const lote = await prisma.moduloImportacionLote.findUnique({
      where: { loteId },
      select: { clienteId: true, moduloCodigo: true, anexoEncabezadoId: true, specJson: true, archivoNombre: true },
    });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente." };
    // Rastro del valor que dejó la lectura (fórmula y confirmación del IVA): el lote se purga al
    // promover y la hoja ya no está, así que se toma el texto que se guardó al leer.
    const detalleValorLote = (() => {
      const crudo = (lote.specJson as Record<string, unknown> | null)?.detalleValor;
      return typeof crudo === "string" ? crudo.slice(0, 600) : "";
    })();
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo no soportado." };
    // Ingresos: qué traía el archivo y si su signo se invirtió (lo dejó la lectura en el lote).
    const signoContenidoLote = descriptor.confirmarContenidoEnCarga ? leerContenidoDeLote(lote.specJson) : null;
    // Activos fijos: si el archivo traía costo, depreciación o las dos cosas.
    const contenidoActivosLote = descriptor.confirmarContenidoActivosEnCarga ? leerContenidoActivosDeLote(lote.specJson) : null;
    // Nómina: cómo se agrupan los conceptos del Consolidado (lo respondió el analista al leer). Un
    // lote anterior a la pregunta toma la de por defecto entre lo que su mapeo trae.
    const agruparPorLote: AgruparPorNomina | null = descriptor.consolidado ? agruparPorDeLote(lote.specJson) : null;

    // Checklist de verificación (novedades): TODAS las preguntas del descriptor deben venir
    // respondidas (si | no | na). Se guarda id → { respuesta, nota }.
    const verifSchema = z.record(z.string(), z.object({ respuesta: z.enum(["si", "no", "na"]), nota: z.string().max(1000).optional() }));
    let verificaciones: Record<string, { respuesta: "si" | "no" | "na"; nota?: string }> = {};
    const verifRaw = formData.get("verificaciones");
    if (typeof verifRaw === "string" && verifRaw.trim()) {
      const parsed = verifSchema.safeParse(JSON.parse(verifRaw));
      if (!parsed.success) return { ok: false, message: "Respuestas de verificación inválidas." };
      verificaciones = parsed.data;
    }
    const faltan = (descriptor.verificaciones ?? []).filter((v) => !verificaciones[v.id]);
    if (faltan.length) return { ok: false, message: "Responde todas las verificaciones antes de cargar." };
    const bloqueoCritico = bloqueoVerificacionesCriticasModulo(descriptor, verificaciones);
    if (bloqueoCritico) return { ok: false, message: bloqueoCritico };

    // Cartera y CxP: un documento repetido entre terceros o un vencimiento imposible dicen que el
    // reporte del ERP salió mal. Bloquea sin excepción: se corrige el archivo y se vuelve a cargar.
    if (descriptor.crucePorTercero.detalleTercero) {
      const motivoReporte = motivoReporteConErrores(await reporteConErroresDelLote(loteId, fechaCorteDelBorrador(lote.specJson, periodo)));
      if (motivoReporte) return { ok: false, message: motivoReporte };
    }
    // Nómina: una cédula con más de un nombre de empleado NO impide aprobar (9/Nov/2026): el borrador
    // la resalta y, para cerrar la conciliación, la alerta «Cédula con varios nombres» exige comentario.

    const cliente = await prisma.client.findUnique({ where: { id: lote.clienteId }, select: { name: true } });
    if (!cliente) return { ok: false, message: "El cliente ya no existe." };
    // Con la conciliación del período en firme el borrador no se carga (ni como anexo ni como
    // versión nueva); se vuelve a verificar dentro de la transacción, bajo el candado del cierre.
    const cargaCerrada = await bloqueoCargaPorCierre({ clienteId: lote.clienteId, moduloCodigo: lote.moduloCodigo, periodo });
    if (cargaCerrada) return { ok: false, message: cargaCerrada };
    const user = await getCurrentUser();

    const resultado = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `modulo-promocion:${loteId}`);

      const existente = await tx.moduloDatoEncabezado.findUnique({
        where: { loteId },
        select: { id: true, version: true, filas: true, total: true },
      });
      if (existente) return { encabezadoId: existente.id, version: existente.version, filas: existente.filas, total: Number(existente.total), aportados: existente.filas, reutilizado: true, modo: "version" as const };

      await tomarCandadoTransaccion(tx, `modulo-borrador:${loteId}`);
      const loteActual = await tx.moduloImportacionLote.findUnique({
        where: { loteId },
        select: {
          id: true,
          clienteId: true,
          moduloCodigo: true,
          archivoNombre: true,
          archivoTam: true,
          origenExtraccion: true,
          // La versión de patrón con que se leyó queda en el cargue: «Quién la usa» en Patrones y
          // la agrupación que el cliente usó la última vez con ese patrón la leen de ahí.
          patronVersionId: true,
          patronCoincidencia: true,
          // El spec dice qué representa una fila de ESTE archivo (por tercero o por
          // documento) y de dónde viene la cartera; ambos se persisten en el cargue.
          specJson: true,
        },
      });
      if (!loteActual || loteActual.clienteId == null || loteActual.clienteId !== lote.clienteId || loteActual.moduloCodigo !== lote.moduloCodigo) {
        throw new ErrorCargueModulo("El borrador cambió durante la carga o ya no existe; no se creó ninguna versión.");
      }
      // Con qué se leyó ESTE archivo: queda en su bitácora, sea el principal o uno agregado (el
      // encabezado solo guarda el del principal).
      const lecturaArchivo = {
        origenExtraccion: loteActual.origenExtraccion,
        patronVersionId: loteActual.patronVersionId,
        patronCoincidencia: loteActual.patronCoincidencia,
      };
      // Confirmar un cargue nunca guarda su formato como patrón: los patrones se crean solo en
      // «Patrones». Inventarios cierra aquí su asistencia y enlaza el patrón con que se leyó. Se
      // llama después de marcar el original como cargado.
      const cerrarAsistenciaDelCargue = async (tx2: typeof tx, encabezadoId: number) => {
        if (loteActual.moduloCodigo === "INV") await confirmarAsistenciaInventario(tx2, { loteId, encabezadoId });
      };

      if (loteActual.moduloCodigo === "INV") {
        const original = await tx.archivoOriginalModulo.findUnique({
          where: { loteId },
          select: { clienteId: true, moduloCodigo: true, estado: true, asistenciaJson: true, revisionAsistencia: true },
        });
        const revisionLote = (loteActual.specJson as Record<string, unknown> | null)?.asistenciaRevision;
        // El contrato de revisión se exige sólo al flujo asistido. Los lotes históricos y
        // archivos manuales sin asistencia mantienen su confirmación existente.
        const conAsistencia = original?.asistenciaJson != null || (original?.revisionAsistencia ?? 0) > 0 || revisionLote != null;
        if (conAsistencia) {
          const asistencia = leerAsistenciaInventario(original?.asistenciaJson);
          if (!original || original.clienteId !== loteActual.clienteId || original.moduloCodigo !== "INV" || original.estado !== "borrador"
            || asistencia?.estado !== "borrador_preparado" || !asistencia.aplicado) {
            throw new ErrorCargueModulo("Hay una lectura pendiente de resolver. Revisa o descarta la propuesta antes de confirmar la carga.");
          }
          const revisionRecibida = String(formData.get("revisionAsistenciaEsperada") ?? "").trim();
          const revisionEsperada = /^[1-9]\d*$/.test(revisionRecibida) ? Number(revisionRecibida) : NaN;
          if (!Number.isSafeInteger(revisionEsperada) || revisionEsperada !== original.revisionAsistencia
            || revisionEsperada !== revisionLote || revisionEsperada !== asistencia.aplicado.revision) {
            throw new ErrorCargueModulo("La lectura cambió desde que abriste el borrador. Actualiza la página y revisa los datos antes de confirmar.");
          }
        }
      }

      const filasBD = await tx.moduloImportacionStaging.findMany({ where: { loteId }, orderBy: { filaNum: "asc" } });
      if (filasBD.length === 0) throw new ErrorCargueModulo("El borrador no tiene filas.");
      const filas: FilaStagingModulo[] = filasBD.map((f) => ({
        filaNum: f.filaNum,
        clasificador: f.clasificador,
        valor: Number(f.valor),
        datos: (f.datos ?? {}) as Record<string, unknown>,
        tipoFila: f.tipoFila,
        omitida: f.omitida,
        motivo: f.motivoTipoFila,
      }));
      const columnasNumericas = descriptor.columnas
        .filter((c) => c.tipo === "numero" || c.tipo === "moneda")
        .map((c) => c.nombre);
      // Todas las filas del lote comparten hoja (una sola por archivo importado).
      const hojaLote = filasBD.find((f) => f.hoja)?.hoja ?? null;
      const promocion = promoverStaging(filas, columnasNumericas);
      // VALIDACIÓN DEL ARCHIVO: mismo cálculo que muestra el borrador, para que el cargue
      // conserve EL MISMO veredicto. Hay que hacerlo aquí: la fila del total no es imputable
      // y el staging se purga en esta misma transacción, así que después ya no se puede
      // reconstruir desde el detalle.
      const granTotalArchivo = controlSubtotales(
        filas,
        (f) => esImputable({ tipoFila: f.tipoFila, omitida: f.omitida ?? null, datos: f.datos } as FilaStagingModulo, columnasNumericas),
      ).granTotal;
      if (promocion.filas === 0) {
        throw new ErrorCargueModulo("No hay filas imputables para cargar (todas omitidas, agrupadoras o en cero).");
      }

      // ===== CARTERA: nivel de la fila, identidad del tercero y saldo materializado =====
      // Todo lo que sigue es inerte para los módulos sin detalle por tercero
      // (crucePorTercero.detalleTercero: Cartera y, cuando exista, CxP).
      const cartera = descriptor.crucePorTercero.detalleTercero ? (() => {
        const specLote = (loteActual.specJson ?? {}) as Record<string, unknown>;
        const columnasSpec = (specLote.columnas ?? {}) as Record<string, number>;
        // El tipo de formato declarado; si no, el nivel declarado; y, sin nada, una columna de
        // documento mapeada dice que cada fila es un documento.
        const specFormato = {
          tipoFormato: esTipoFormatoCartera(specLote.tipoFormato) ? specLote.tipoFormato : undefined,
          nivel: SpecModuloSchema.shape.nivel.safeParse(specLote.nivel).data,
          columnas: columnasSpec,
          familias: SpecModuloSchema.shape.familias.safeParse(specLote.familias).data,
          edadesModo: SpecModuloSchema.shape.edadesModo.safeParse(specLote.edadesModo).data,
        };
        const nivel: NivelCartera = nivelCarteraDeSpec(specFormato);
        // Qué controles se podían validar con este archivo (se congela en el encabezado).
        const formato = formatoArchivoCartera(specFormato, {
          loteId,
          archivo: loteActual.archivoNombre,
          rolTotal: descriptor.valor,
        });
        const origenDeclarado = specLote.origenCartera === "nacional" || specLote.origenCartera === "exterior"
          ? specLote.origenCartera
          : null;
        // Las CABECERAS de tercero no imputan —sumarían dos veces lo mismo— pero se guardan
        // en el detalle: su saldo declarado es la contraparte del control que certifica que
        // el archivo se leyó bien. Conservarlas aquí, y no solo en el agregado, es lo que
        // permite reconstruir ese agregado desde el detalle.
        // Igual el «Total <cliente>» debajo de sus documentos: el transform le dejó el saldo
        // declarado (`totalesPorTercero`); los demás totales no lo traen.
        const cabeceras = filas.filter(conservaSaldoDeclarado);
        return {
          nivel,
          formato,
          origenDeclarado,
          cabeceras,
          fechaCorte: fechaDeCelda(specLote.fechaCorte),
          trmCierre: validarTrm(specLote.trmCierre),
          monedaArchivo: typeof specLote.monedaArchivo === "string" ? specLote.monedaArchivo : null,
        };
      })() : null;
      // Fecha de corte del cargue: la que declaró quien cargó o, por defecto, el fin del período
      // (hoy, si el período es el mes en curso: la fecha de corte nunca es futura).
      const fechaCorteCargue = cartera ? cartera.fechaCorte ?? fechaCorteSugeridaDe(periodo) : null;

      /** Columnas propias de cartera para una fila del detalle. */
      const columnasCartera = (f: { datos: Record<string, unknown> }, imputable: boolean) => {
        if (!cartera) return {};
        const t = normalizarTerceroCartera({
          nit: f.datos.nit, dv: f.datos.dv, nombre: f.datos.nombre, sucursal: f.datos.sucursal,
        });
        return {
          nivel: cartera.nivel,
          imputable,
          nitCanonico: t.claveCanonica,
          cuentaCliente: typeof f.datos.cuenta === "string" ? f.datos.cuenta : null,
          // Sin la cuenta del archivo: en el cruce por tercero manda la cuenta asignada en el
          // Consolidado (`origenPorAsignacion`); esto es el respaldo cuando la asignación no decide.
          origenCartera: resolverOrigenCartera({
            declarado: cartera.origenDeclarado as "nacional" | "exterior" | null,
            moneda: typeof f.datos[CLAVE_MONEDA] === "string" ? (f.datos[CLAVE_MONEDA] as string) : cartera.monedaArchivo,
            sugerido: t.origenSugerido,
          }),
        };
      };

      // Serializa el consecutivo y el cambio de versión vigente para este grupo (también
      // serializa dos anexos concurrentes al mismo vigente: el segundo espera al primero).
      await tomarCandadoTransaccion(tx, `modulo-cargue:${loteActual.clienteId}:${loteActual.moduloCodigo}:${periodo}`);
      await exigirPeriodoAbierto(tx, { clienteId: loteActual.clienteId, moduloCodigo: loteActual.moduloCodigo, periodo }, { operacion: OPERACION_CARGA, enTransaccion: true });
      const ahora = new Date();

      // Fraccionamiento: el vigente del período (si lo hay) decide si el archivo se
      // AGREGA (ítems nuevos → misma versión, se acumula) o si crea una VERSIÓN nueva
      // completa (re-subida de algún ítem ya cargado, o el vigente está congelado).
      const vigente = await tx.moduloDatoEncabezado.findFirst({
        where: { clienteId: loteActual.clienteId, moduloCodigo: loteActual.moduloCodigo, periodo, esOficial: true },
        select: {
          id: true,
          version: true,
          filas: true,
          total: true,
          observaciones: true,
          estaCongelado: true,
          verificaciones: true,
          totalDeclarado: true,
          archivosDelCargue: true,
          archivosConTotal: true,
          trmCierre: true,
          fechaCorte: true,
          formatosCartera: true,
          contenidoArchivos: true,
          archivoNombre: true,
          loteId: true,
        },
      });
      // El anexo solo procede sobre el MISMO encabezado que el usuario eligió. Si entre la
      // subida y la confirmación ese cargue dejó de ser el vigente (otra versión, o se
      // eliminó), no se anexa a ciegas: la carga sigue como versión nueva.
      const anexoSolicitado = lote.anexoEncabezadoId != null && vigente?.id === lote.anexoEncabezadoId;
      if (lote.anexoEncabezadoId != null && descriptor.verificacionesCriticasSi?.length) {
        if (!anexoSolicitado || !vigente) {
          throw new ErrorCargueModulo(
            `El cargue elegido de ${descriptor.label} dejó de ser la versión vigente. El archivo no se anexó: se requiere una recarga completa como nueva versión.`,
          );
        }
        const bloqueoAnexo = bloqueoAnexoPorVerificacionesCriticasModulo(
          descriptor,
          (vigente.verificaciones ?? {}) as Record<string, { respuesta: "si" | "no" | "na" } | undefined>,
        );
        if (bloqueoAnexo) throw new ErrorCargueModulo(bloqueoAnexo);
      }
      const rolesLlave = rolesLlaveItemDe(descriptor);
      const clavesNuevas = clavesDeDetalle(promocion.detalle, rolesLlave);
      let clavesExistentes = new Set<string>();
      let maxFilaExistente = 0;
      if (vigente) {
        const detalleVigente = await tx.moduloDatoDetalle.findMany({
          where: { encabezadoId: vigente.id },
          select: { filaNum: true, clasificador: true, datos: true },
        });
        clavesExistentes = clavesDeDetalle(
          detalleVigente.map((d) => ({ clasificador: d.clasificador, datos: (d.datos ?? {}) as Record<string, unknown> })),
          rolesLlave,
        );
        maxFilaExistente = detalleVigente.reduce((m, d) => Math.max(m, d.filaNum), 0);
      }
      const decision = decidirCarga({
        hayVigente: !!vigente,
        vigenteCongelado: vigente?.estaCongelado ?? false,
        anexoSolicitado,
        clavesNuevas,
        clavesExistentes,
      });
      // Ingresos y Activos fijos: qué trae ESTE archivo, para la lista por archivo del cargue.
      const entradaContenido: ContenidoArchivoCargue<string> | null = guardaQueTrae(descriptor)
        ? {
            loteId,
            archivo: loteActual.archivoNombre,
            contenido: signoContenidoLote?.contenido ?? contenidoActivosLote,
            signoInvertido: signoContenidoLote?.invertido === true,
            filas: promocion.filas,
            total: promocion.total,
          }
        : null;

      if (decision.modo === "agregar" && vigente) {
        // Todo el período se convierte con UNA TRM de cierre: un anexo con otra tasa dejaría pesos
        // de dos tasas distintas en el mismo cargue.
        if (cartera?.trmCierre != null && vigente.trmCierre != null && Math.abs(Number(vigente.trmCierre) - cartera.trmCierre) > 0.00005) {
          throw new ErrorCargueModulo(`El cargue de ${periodo} ya usa una TRM de cierre de ${Number(vigente.trmCierre)} y este archivo trae ${cartera.trmCierre}. Usa la misma TRM para que todo el período quede en la misma tasa.`);
        }
        const { filas: detalleRemapeado, remap } = remapFilas(promocion.detalle, maxFilaExistente);
        await tx.moduloDatoDetalle.createMany({
          data: detalleRemapeado.map((d) => ({
            encabezadoId: vigente.id,
            filaNum: d.filaNum,
            clasificador: d.clasificador,
            valor: d.valor,
            datos: d.datos as Prisma.InputJsonValue,
            ...columnasCartera(d, true),
          })),
        });
        if (cartera && cartera.cabeceras.length > 0) {
          const { filas: cabecerasRemapeadas } = remapFilas(
            cartera.cabeceras.map((f) => ({ filaNum: f.filaNum, clasificador: f.clasificador, valor: 0, datos: f.datos })),
            maxFilaExistente + detalleRemapeado.length,
          );
          await tx.moduloDatoDetalle.createMany({
            data: cabecerasRemapeadas.map((d) => ({
              encabezadoId: vigente.id,
              filaNum: d.filaNum,
              clasificador: d.clasificador,
              valor: 0,
              datos: d.datos as Prisma.InputJsonValue,
              ...columnasCartera(d, false),
            })),
          });
        }

        // No toca `hoja` del encabezado (es la del archivo principal); la del anexo
        // queda en la propia línea de observaciones, junto al resto de la evidencia.
        const hojaTxt = hojaLote ? ` · hoja: ${hojaLote}` : "";
        // El contenido va DESPUÉS de «(+N ítems)», que es el ancla con que se leen estas líneas.
        const rotuloContenido = signoContenidoLote
          ? INFO_CONTENIDO_ARCHIVO[signoContenidoLote.contenido].rotulo
          : contenidoActivosLote ? INFO_CONTENIDO_ACTIVOS[contenidoActivosLote].rotulo : null;
        const contenidoTxt = rotuloContenido ? ` · ${rotuloContenido}` : "";
        const linea = `Anexo: ${loteActual.archivoNombre}${hojaTxt} (+${promocion.filas} ítems)${contenidoTxt} · ${ahora.toISOString().slice(0, 10)}${observaciones ? ` — ${observaciones}` : ""} ${marcaAnexoModulo(loteId)}`;
        const observacionesFinal = vigente.observaciones ? `${vigente.observaciones}\n${linea}` : linea;

        // El declarado se ACUMULA archivo a archivo (no se puede usar `increment`: sobre una
        // columna null daría null). `filaTotalDeclarado` se pierde a propósito — con dos
        // archivos ya no señala una fila concreta —, y la cobertura queda registrada para no
        // presentar como descuadre lo que solo es un anexo sin total al pie.
        const archivosConTotal = (vigente.archivosConTotal ?? 0) + (granTotalArchivo ? 1 : 0);
        const declaradoAcumulado = archivosConTotal === 0
          ? null
          : Number(vigente.totalDeclarado ?? 0) + (granTotalArchivo?.subtotalArchivo ?? 0);

        await tx.moduloDatoEncabezado.update({
          where: { id: vigente.id },
          data: {
            filas: { increment: promocion.filas },
            total: { increment: promocion.total },
            totalDeclarado: declaradoAcumulado,
            filaTotalDeclarado: null,
            ...(cartera?.trmCierre != null && vigente.trmCierre == null ? { trmCierre: new Prisma.Decimal(cartera.trmCierre.toFixed(4)) } : {}),
            ...(cartera && fechaCorteCargue && vigente.fechaCorte == null ? { fechaCorte: fechaCalendarioPrisma(fechaCorteCargue) } : {}),
            archivosDelCargue: (vigente.archivosDelCargue ?? 1) + 1,
            archivosConTotal,
            ultimaCarga: ahora,
            cargadoPor: user?.name ?? null,
            cargadoPorId: user?.id ?? null,
            observaciones: observacionesFinal,
            verificaciones: verificaciones as Prisma.InputJsonValue,
            ...(cartera
              ? { rangosEdades: rotulosDeEdades([...promocion.detalle]) as Prisma.InputJsonValue }
              : {}),
            // Un cargue anterior (sin formatos) sigue sin ellos: su primer archivo es desconocido.
            ...(cartera && leerFormatosCartera(vigente.formatosCartera)
              ? { formatosCartera: [...leerFormatosCartera(vigente.formatosCartera)!, cartera.formato] as Prisma.InputJsonValue }
              : {}),
            ...(entradaContenido
              ? {
                  contenidoArchivos: agregarContenidoArchivo(
                    leerQueTrae(descriptor, vigente.contenidoArchivos),
                    { loteId: vigente.loteId, archivo: vigente.archivoNombre, filas: vigente.filas, total: Number(vigente.total) },
                    entradaContenido,
                  ) as unknown as Prisma.InputJsonValue,
                }
              : {}),
          },
        });

        // El agregado por tercero se rehace con el detalle COMPLETO del cargue, no solo con
        // lo que trajo este anexo: el saldo de un tercero puede venir repartido entre los
        // archivos del período.
        if (cartera) {
          const sinAtribuir = await materializarCarteraEnTransaccion(tx, vigente.id, loteId, cartera.nivel);
          exigirCarteraAtribuida(sinAtribuir);
        }

        // Reancla SOLO los comentarios `fila:<n>` cuyo renglón se promovió (está en el
        // remap); los de otras anclas, o de filas que no llegaron al oficial, migran tal cual.
        const comentarios = await tx.comment.findMany({ where: { entityType: "modulos_borrador", entityId: loteActual.id } });
        for (const c of comentarios) {
          const m = /^fila:(\d+)$/.exec(c.anchor ?? "");
          const nuevaFila = m ? remap.get(Number(m[1])) : undefined;
          await tx.comment.update({
            where: { id: c.id },
            data: { entityType: "modulos_datos", entityId: vigente.id, ...(nuevaFila != null ? { anchor: `fila:${nuevaFila}` } : {}) },
          });
        }

        const originalActualizado = await tx.archivoOriginalModulo.updateMany({
          where: { loteId },
          data: datosArchivoOriginalPromovido({ encabezadoId: vigente.id, periodo, esAnexo: true, lectura: lecturaArchivo }),
        });
        if (originalActualizado.count !== 1) {
          throw new Error("No se encontró la bitácora del archivo original; la promoción fue revertida.");
        }

        await cerrarAsistenciaDelCargue(tx, vigente.id);

        const stagingEliminado = await tx.moduloImportacionStaging.deleteMany({ where: { loteId } });
        if (stagingEliminado.count === 0) throw new Error("No se pudo consumir el detalle del borrador; la promoción fue revertida.");
        const loteEliminado = await tx.moduloImportacionLote.deleteMany({ where: { loteId } });
        if (loteEliminado.count !== 1) throw new Error("No se pudo consumir el encabezado del borrador; la promoción fue revertida.");

        return {
          encabezadoId: vigente.id,
          version: vigente.version,
          filas: vigente.filas + promocion.filas,
          total: Number(vigente.total) + promocion.total,
          aportados: promocion.filas,
          reutilizado: false,
          modo: "agregar" as const,
        };
      }

      // VERSIÓN nueva completa (sin vigente, vigente congelado, o re-subida de un ítem):
      // cada confirmación en este modo es una fotografía independiente. Ningún detalle se
      // anexa a una versión anterior: las anteriores quedan como historial.
      const previa = await tx.moduloDatoEncabezado.findFirst({
        where: { clienteId: loteActual.clienteId, moduloCodigo: loteActual.moduloCodigo, periodo },
        orderBy: [{ version: "desc" }, { id: "desc" }],
        select: { version: true },
      });
      const version = (previa?.version ?? 0) + 1;

      await tx.moduloDatoEncabezado.updateMany({
        where: { clienteId: loteActual.clienteId, moduloCodigo: loteActual.moduloCodigo, periodo, esOficial: true },
        data: { esOficial: false },
      });
      const enc = await tx.moduloDatoEncabezado.create({
        data: {
          moduloCodigo: loteActual.moduloCodigo,
          loteId,
          clienteId: loteActual.clienteId,
          nombreCliente: cliente.name,
          periodo,
          version,
          esOficial: true,
          filas: promocion.filas,
          total: promocion.total,
          totalDeclarado: granTotalArchivo?.subtotalArchivo ?? null,
          filaTotalDeclarado: granTotalArchivo?.filaNum ?? null,
          archivosDelCargue: 1,
          archivosConTotal: granTotalArchivo ? 1 : 0,
          archivoNombre: loteActual.archivoNombre,
          archivoTam: loteActual.archivoTam,
          hoja: hojaLote,
          origenExtraccion: loteActual.origenExtraccion,
          patronVersionId: loteActual.patronVersionId,
          patronCoincidencia: loteActual.patronCoincidencia,
          observaciones,
          verificaciones: verificaciones as Prisma.InputJsonValue,
          ...(cartera
            ? {
              nivelSaldo: cartera.nivel,
              fechaCorte: fechaCorteCargue ? fechaCalendarioPrisma(fechaCorteCargue) : null,
              ...(cartera.trmCierre != null ? { trmCierre: new Prisma.Decimal(cartera.trmCierre.toFixed(4)) } : {}),
              // Los rótulos de los baldes se congelan aquí para que la pantalla sepa qué
              // columnas pintar sin abrir el JSON de cada una de las filas.
              rangosEdades: rotulosDeEdades(promocion.detalle) as Prisma.InputJsonValue,
              formatosCartera: [cartera.formato] as Prisma.InputJsonValue,
            }
            : {}),
          ...(entradaContenido ? { contenidoArchivos: [entradaContenido] as unknown as Prisma.InputJsonValue } : {}),
          ...(agruparPorLote ? { agruparPor: agruparPorLote } : {}),
          cargadoPor: user?.name ?? null,
          cargadoPorId: user?.id ?? null,
          ultimaCarga: ahora,
          detalles: {
            create: [
              ...promocion.detalle.map((d) => ({
                filaNum: d.filaNum,
                clasificador: d.clasificador,
                valor: d.valor,
                datos: d.datos as Prisma.InputJsonValue,
                ...columnasCartera(d, true),
              })),
              // Cabeceras de tercero: no imputan, pero sostienen el control.
              ...(cartera?.cabeceras ?? []).map((f) => ({
                filaNum: f.filaNum,
                clasificador: f.clasificador,
                valor: 0,
                datos: f.datos as Prisma.InputJsonValue,
                ...columnasCartera(f, false),
              })),
            ],
          },
        },
        select: { id: true },
      });

      if (cartera) {
        const sinAtribuir = await materializarCarteraEnTransaccion(tx, enc.id, loteId, cartera.nivel);
        exigirCarteraAtribuida(sinAtribuir);
      }

      await tx.comment.updateMany({
        where: { entityType: "modulos_borrador", entityId: loteActual.id },
        data: { entityType: "modulos_datos", entityId: enc.id },
      });
      const originalActualizado = await tx.archivoOriginalModulo.updateMany({
        where: { loteId },
        data: datosArchivoOriginalPromovido({ encabezadoId: enc.id, periodo, esAnexo: false, lectura: lecturaArchivo }),
      });
      if (originalActualizado.count !== 1) {
        throw new Error("No se encontró la bitácora del archivo original; la promoción fue revertida.");
      }
      await cerrarAsistenciaDelCargue(tx, enc.id);
      const stagingEliminado = await tx.moduloImportacionStaging.deleteMany({ where: { loteId } });
      if (stagingEliminado.count === 0) throw new Error("No se pudo consumir el detalle del borrador; la promoción fue revertida.");
      const loteEliminado = await tx.moduloImportacionLote.deleteMany({ where: { loteId } });
      if (loteEliminado.count !== 1) throw new Error("No se pudo consumir el encabezado del borrador; la promoción fue revertida.");

      return { encabezadoId: enc.id, version, filas: promocion.filas, total: promocion.total, aportados: promocion.filas, reutilizado: false, modo: "version" as const };
    }, { timeoutMs: TIMEOUT_TRANSACCION_MODULO_MS });

    // «Formato propio»: el formato del cliente se guarda (o se cuenta su uso) al CONFIRMAR, después
    // de la promoción y al mejor esfuerzo: si falla, el cargue ya quedó y solo se avisa.
    const propuestaFormato = resultado.reutilizado ? null : leerPropuestaFormatoManualDeLote(lote.specJson);
    let textoFormato = "";
    let detalleFormatoCargue = "";
    if (propuestaFormato) {
      try {
        const guardado = await guardarFormatoManualConfirmado({
          descriptor,
          clienteId: lote.clienteId,
          propuesta: propuestaFormato,
          archivoEjemplo: lote.archivoNombre,
          // Guardar un formato nuevo o reemplazar su mapeo: solo un administrador (un uso se cuenta siempre).
          casilla: (await authorizePermiso("perfiles_carga:administrar")).ok ? formData.get("guardarFormatoManual") : null,
          usuario: user ? { id: user.id, name: user.name } : null,
        });
        if (guardado.hecho === "creó") textoFormato = ` Se guardó como formato propio de ${cliente.name}.`;
        else if (guardado.hecho === "reemplazó") textoFormato = ` Se actualizó el formato propio de ${cliente.name} con este mapeo.`;
        if (guardado.hecho) detalleFormatoCargue = ` · formato propio: ${guardado.hecho}`;
        // El cargue anota a qué formato se le contó el uso: «Formatos propios» lista dónde se usó.
        // Un archivo agregado a un cargue existente no cambia el formato con que se leyó ese cargue:
        // el suyo queda en la bitácora del archivo.
        if (guardado.formatoId != null) {
          await prisma.archivoOriginalModulo.updateMany({ where: { loteId }, data: { formatoManualId: guardado.formatoId } });
        }
        if (guardado.formatoId != null && resultado.modo !== "agregar") {
          await prisma.moduloDatoEncabezado.updateMany({ where: { id: resultado.encabezadoId }, data: { formatoManualId: guardado.formatoId } });
        }
      } catch (e) {
        registrarError("cargarBorradorModulo.formatoPropio", e);
        textoFormato = " No se pudo guardar el formato propio del cliente; el cargue sí quedó.";
      }
    }
    const mensaje = (resultado.modo === "agregar"
      ? `Agregado a ${descriptor.label} del período ${periodo} (${resultado.aportados} ítems nuevos, total ${resultado.filas}).`
      : `Nueva versión v${resultado.version} cargada (${resultado.filas} filas).`) + textoFormato;
    if (!resultado.reutilizado) {
      const detalleContenido = contenidoActivosLote
        ? ` · contenido: ${INFO_CONTENIDO_ACTIVOS[contenidoActivosLote].rotulo}`
        : detalleAuditoriaContenido(signoContenidoLote);
      await logAudit({
        user: user?.name ?? "Sistema",
        action: resultado.modo === "agregar" ? `AGREGÓ ítems a ${descriptor.label}` : `CARGÓ ${descriptor.label}`,
        entity: cliente.name,
        detail: resultado.modo === "agregar"
          ? `${periodo} · v${resultado.version} · +${resultado.aportados} filas (total ${resultado.filas}) · total $ ${resultado.total}${detalleContenido}${detalleValorLote}${detalleFormatoCargue}`
          : `${periodo} · v${resultado.version} · ${resultado.filas} filas · total ${resultado.total}${detalleContenido}${detalleValorLote}${detalleAuditoriaAgruparPor(agruparPorLote)}${detalleFormatoCargue}`,
        clientId: lote.clienteId,
      });
    }
    revalidarListadosModulo(lote.moduloCodigo);
    return { ok: true, encabezadoId: resultado.encabezadoId, modo: resultado.modo, message: mensaje };
  } catch (e) {
    if (e instanceof ErrorCargueModulo) return { ok: false, message: e.message };
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("cargarBorradorModulo", e) };
  }
}

// ============================================================
// DESCARTAR el borrador (staging + lote).
// ============================================================
export async function descartarBorradorModulo(loteId: string): Promise<ActionState> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = String(loteId ?? "").trim();
  if (!id) return { ok: false, message: "Borrador inválido." };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId: id }, select: { id: true, clienteId: true, moduloCodigo: true } });
    if (!lote) return { ok: true, message: "El borrador ya no existía." };
    if (lote.clienteId) {
      const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
      if (!scope.ok) return { ok: false, message: scope.message };
    }
    await prisma.$transaction((tx) => retirarBorradorEnTx(tx, id, lote.id));
    revalidarListadosModulo(lote.moduloCodigo);
    return { ok: true, message: "Borrador descartado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("descartarBorradorModulo", e) };
  }
}

/** Lo que la carga necesita para abrirse como quedó un borrador, en «Corregir lectura». */
export type CorreccionLecturaModulo = {
  loteId: string;
  clienteId: number;
  clienteNombre: string;
  clienteNit: string;
  /** «AAAA-MM». */
  periodo: string;
  erpId: number;
  nombreArchivo: string;
  hoja: string | null;
  /** El borrador se agrega a un cargue existente: la corrección también. */
  anexo: { encabezadoId: number; periodo: string } | null;
  /** Lectura configurada en la carga (sin patrón, o con las columnas del patrón ajustadas). */
  configurada: boolean;
  sinFormatoManual: boolean;
  /** Se leyó con una versión de patrón. */
  conPatron: boolean;
  /** La versión con que se leyó: al corregir se vuelve a usar si el archivo coincide con ella. */
  patronVersionId: number | null;
  /** Igual con el formato propio del cliente con que se leyó. */
  formatoManualId: number | null;
  /** El mapeo con que se leyó, si no fue con patrón. */
  spec: SpecModulo | null;
  respuestas: RespuestasCarga;
  /** Borrador anterior a «Corregir lectura»: algunas respuestas hay que darlas otra vez. */
  parcial: boolean;
  /** Cambios hechos a mano en el borrador y comentarios: se pierden al leer de nuevo. */
  ajustesManuales: number;
  comentarios: number;
};

/**
 * «Corregir lectura» (Cartera, CxP, Ingresos, Activos fijos, Nómina): todo lo que hace falta para
 * abrir la carga como quedó el borrador, sin volver a subir el archivo. Solo lee; el borrador se
 * reemplaza cuando se lee de nuevo (`leerDatosModulo` con `reemplazaLoteId`). Inventarios tiene su
 * propia corrección, con la asistencia de lectura.
 */
export async function prepararCorreccionLecturaModulo(
  loteIdCrudo: string,
): Promise<{ ok: true; correccion: CorreccionLecturaModulo } | { ok: false; message: string }> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const loteId = String(loteIdCrudo ?? "").trim();
  if (!loteId) return { ok: false, message: "Borrador inválido." };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({
      where: { loteId },
      select: {
        id: true, clienteId: true, moduloCodigo: true, periodoInicial: true, periodoFinal: true,
        anexoEncabezadoId: true, specJson: true, patronVersionId: true, correccionesAplicadas: true,
      },
    });
    if (!lote || lote.clienteId == null) return { ok: false, message: "El borrador ya no existe: se confirmó o se descartó." };
    const clienteId = lote.clienteId;
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo no soportado." };
    if (descriptor.codigo === "INV") return { ok: false, message: "En Inventarios la lectura se corrige con la asistencia de lectura del borrador." };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };

    const fechaPeriodo = lote.periodoFinal ?? lote.periodoInicial;
    const periodo = fechaPeriodo ? fechaPeriodo.toISOString().slice(0, 7) : "";
    const cargaCerrada = await bloqueoCargaPorCierre({ clienteId, moduloCodigo: descriptor.codigo, periodo, anexoEncabezadoId: lote.anexoEncabezadoId });
    if (cargaCerrada) return { ok: false, message: cargaCerrada };

    const [original, cliente, anexo, comentarios] = await Promise.all([
      prisma.archivoOriginalModulo.findUnique({
        where: { loteId },
        select: { disponible: true, estado: true, nombreArchivo: true, softwareOrigen: true },
      }),
      prisma.client.findUnique({ where: { id: clienteId }, select: { name: true, nit: true } }),
      lote.anexoEncabezadoId != null
        ? prisma.moduloDatoEncabezado.findUnique({ where: { id: lote.anexoEncabezadoId }, select: { id: true, periodo: true } })
        : Promise.resolve(null),
      prisma.comment.count({ where: { entityType: "modulos_borrador", entityId: lote.id } }),
    ]);
    if (!cliente) return { ok: false, message: "El cliente del borrador ya no existe." };
    if (!original || !original.disponible || original.estado !== "borrador") {
      return { ok: false, message: "El archivo original de este borrador ya no está disponible: descártalo y cárgalo de nuevo." };
    }
    if (lote.anexoEncabezadoId != null && !anexo) {
      return { ok: false, message: "El cargue al que se agregaba este archivo ya no existe: descarta el borrador y cárgalo de nuevo." };
    }

    const datos = datosCorreccionDeLote(lote.specJson, lote.patronVersionId != null);
    // El aplicativo: el que guardó la lectura o, en un borrador anterior, el de su versión de
    // patrón, el de su propuesta o el que tiene el nombre que quedó en la bitácora del original.
    let erpId = datos.erpId;
    if (erpId == null && lote.patronVersionId != null) {
      erpId = (await prisma.versionPatronArchivoModulo.findUnique({ where: { id: lote.patronVersionId }, select: { erpId: true } }))?.erpId ?? null;
    }
    erpId ??= leerPropuestaPatronDeLote(lote.specJson)?.erpId ?? null;
    if (erpId == null && original.softwareOrigen) {
      const proceso = procesoErpDeModulo(descriptor.codigo);
      const asignacion = proceso
        ? await prisma.clientErpProcess.findFirst({
            where: { clientId: clienteId, process: { code: proceso }, erp: { name: original.softwareOrigen } },
            select: { erpId: true },
          })
        : null;
      erpId = asignacion?.erpId ?? null;
    }
    const aplicativo = erpId != null ? await aplicativoConfirmadoDeCarga(clienteId, descriptor.codigo, erpId) : null;
    if (!aplicativo?.ok) {
      return { ok: false, message: "El aplicativo con que se leyó este archivo ya no está registrado para el cliente: descarta el borrador y cárgalo de nuevo." };
    }

    return {
      ok: true,
      correccion: {
        loteId,
        clienteId,
        clienteNombre: cliente.name,
        clienteNit: cliente.nit,
        periodo: anexo?.periodo ?? periodo,
        erpId: aplicativo.aplicativo.id,
        nombreArchivo: original.nombreArchivo,
        hoja: datos.hoja,
        anexo: anexo ? { encabezadoId: anexo.id, periodo: anexo.periodo } : null,
        configurada: datos.configurada,
        sinFormatoManual: datos.sinFormatoManual,
        conPatron: lote.patronVersionId != null,
        patronVersionId: lote.patronVersionId,
        formatoManualId: leerPropuestaFormatoManualDeLote(lote.specJson)?.formatoUsadoId ?? null,
        spec: datos.spec,
        respuestas: datos.respuestas,
        parcial: datos.parcial,
        ajustesManuales: lote.correccionesAplicadas,
        comentarios,
      },
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("prepararCorreccionLecturaModulo", e) };
  }
}

/** El borrador ya no estaba: otro usuario lo confirmó o lo descartó mientras se corregía. */
class BorradorYaRetirado extends Error {}

/**
 * Retira un borrador dentro de una transacción: su original pasa a «descartado» y se borran sus
 * comentarios, sus filas y el lote. Lo usan «Descartar borrador» y «Corregir lectura», que lo
 * reemplaza por el nuevo en la misma transacción. Si algo falta, lanza y todo revierte.
 */
async function retirarBorradorEnTx(tx: Prisma.TransactionClient, loteId: string, loteDbId: number): Promise<void> {
  // Primero se exige la bitácora durable. Si falta, toda la transacción revierte
  // y el borrador permanece intacto para no perder su única referencia al original.
  const originalActualizado = await tx.archivoOriginalModulo.updateMany({
    where: { loteId },
    data: datosArchivoOriginalDescartado(),
  });
  if (originalActualizado.count !== 1) {
    throw new BorradorYaRetirado("El borrador ya no está disponible: se confirmó o se descartó. No se hizo ningún cambio.");
  }

  await tx.comment.deleteMany({ where: { entityType: "modulos_borrador", entityId: loteDbId } });
  await tx.moduloImportacionStaging.deleteMany({ where: { loteId } });
  const loteEliminado = await tx.moduloImportacionLote.deleteMany({ where: { loteId } });
  if (loteEliminado.count !== 1) {
    throw new BorradorYaRetirado("El borrador ya no está disponible: se confirmó o se descartó. No se hizo ningún cambio.");
  }
}

// ============================================================
// DOCUMENTACIÓN PROGRESIVA de la bitácora de originales.
// ============================================================
export async function actualizarDocumentacionArchivoModulo(input: {
  archivoId: number;
  softwareOrigen: string;
  ubicacionOrigen: string;
  reflejoContableEsperado: string;
}): Promise<ActionState> {
  const permiso = await authorizePermiso("modulos_datos:editar");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const archivoId = Number(input.archivoId);
  if (!Number.isSafeInteger(archivoId) || archivoId <= 0) {
    return { ok: false, message: "Archivo inválido." };
  }

  try {
    const archivo = await prisma.archivoOriginalModulo.findUnique({
      where: { id: archivoId },
      select: {
        id: true,
        clienteId: true,
        moduloCodigo: true,
        nombreArchivo: true,
        nombreCliente: true,
      },
    });
    if (!archivo) return { ok: false, message: "El archivo ya no existe en la bitácora." };
    const alcance = await authorizePermiso("modulos_datos:editar", { clientId: archivo.clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };

    const parsed = DocumentacionArchivoModuloSchema.safeParse({
      softwareOrigen: input.softwareOrigen,
      ubicacionOrigen: input.ubicacionOrigen,
      reflejoContableEsperado: input.reflejoContableEsperado,
    });
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "La documentación no es válida." };
    }

    await prisma.archivoOriginalModulo.update({
      where: { id: archivo.id },
      data: parsed.data,
    });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "DOCUMENTÓ archivo original de módulo",
      entity: archivo.nombreCliente,
      detail: `${archivo.moduloCodigo} · ${archivo.nombreArchivo}`,
      clientId: archivo.clienteId,
    });
    return { ok: true, message: "Documentación del archivo actualizada." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("actualizarDocumentacionArchivoModulo", e) };
  }
}

// ============================================================
// CONSOLIDACIÓN por cliente: clasificador → cuenta Russell (upsert / borrar).
// La cuenta es el subgrupo de 4 díg., o la cuenta completa de 6 en los módulos que
// cruzan a ese nivel (Nómina, `nivelCruce: 6`): ahí `cuenta_4` conserva el prefijo y
// `cuenta_6` la cuenta entera.
// ============================================================
/** Clave de una fila del cruce contable: una cuenta de 4/6 díg., una fila agrupada («130505+280505») o el saldo sin cuenta. */
function cuentaMarcable(v: string): string {
  return normalizarClaveCruce(v);
}

// Cédula contable del módulo (nivel, prefijos del prevalidador, cuentas de /config/prevalidador y
// ampliaciones del descriptor). Con el cliente y período del cargue, un período conciliado en firme
// usa las cuentas que guardó su cierre.
async function cedulaDelModulo(moduloCodigo: string, descriptor: DescriptorModulo, contexto?: ContextoCuentasConciliacion | null): Promise<CedulaModulo> {
  const [vigente, catalogo] = await Promise.all([resolverDescriptorVigente(descriptor, contexto), getCatalogoPrevalidador()]);
  return cedulaModulo(vigente, prefijosCuentaModulo(moduloCodigo, catalogo));
}

// Valida que TODAS las cuentas del conjunto sean asignables en la cédula del módulo (una vez).
// Las de 6 dígitos tienen que existir además en el plan estándar.
async function validarCuentasModulo(moduloCodigo: string, cuentas: string[], cedula: CedulaModulo, entradas: number): Promise<ActionState | null> {
  const longitudes = [...longitudesCedula(cedula)].sort().join(" o ");
  if (cuentas.length !== entradas) return { ok: false, message: `Cada cuenta debe ser Russell de ${longitudes} dígitos.` };
  const fuera = cuentas.find((c) => !cuentaAsignableCedula(cedula, c));
  if (fuera) {
    const adicionales = [...cedula.adicionales.keys()];
    // Con lista (6 dígitos, o los subgrupos de 4 sin los abiertos) se ofrecen esas cuentas; sin ella, los prefijos.
    const lista = cedula.nivel === 6 ? cedula.lista6 : cedula.lista4 && [...cedula.lista4].filter((s) => !cedula.abiertos.has(s));
    const listado = lista
      ? [...new Set([...lista, ...adicionales])].sort().join(", ")
      : [...new Set([...cedula.prefijos, ...adicionales])].join(", ") || "—";
    const abierto = cedula.abiertos.has(fuera.slice(0, 4))
      ? ` Las cuentas de ${fuera.slice(0, 4)} no se asignan: salen de la relación con el activo.`
      : "";
    return { ok: false, message: `La cuenta ${fuera} no pertenece al módulo ${moduloCodigo}. Usa una cuenta de ${lista ? "estas" : "estos prefijos o cuentas"}: ${listado}.${abierto}` };
  }
  const seis = cuentas.filter((c) => c.length === 6);
  if (seis.length > 0) {
    const existentes = await prisma.standardAccount.findMany({ where: { code: { in: seis } }, select: { code: true } });
    const conocidas = new Set(existentes.map((e) => e.code));
    const inexistente = seis.find((c) => !conocidas.has(c));
    if (inexistente) return { ok: false, message: `La cuenta ${inexistente} no existe en el plan estándar Russell.` };
  }
  return null;
}

// Reemplaza el CONJUNTO de cuentas de un clasificador dentro de una transacción (tx):
// borra las que ya tenía y crea las nuevas. Conjunto vacío = deja el clasificador sin cuenta.
// `descripcion` es el nombre legible del clasificador (Nómina: el concepto detrás del
// código, cargado en /config/conceptos-nomina): se RE-ESCRIBE al recrear las filas para
// que editar las cuentas a mano no borre el nombre.
// En Nómina la fila lleva además el AGRUPADOR (centro de costo / clase del archivo, '' = a
// todos) y conserva lo que la carga masiva supo del concepto (grupo RF-NOM-02, subcuenta PUC,
// cuenta del cliente): editar la cuenta Russell a mano no borra esa memoria.
type MemoriaConcepto = { descripcion: string | null; grupo: string | null; subcuentaPuc: string | null; cuentaCliente: string };
// Lo ya guardado de cada clasificador (nombre, grupo, subcuenta, cuenta del cliente), para no
// perderlo al reemplazar sus cuentas. Llave: la clave del consolidado («1» o «1 ∥ GYA»); las
// filas con agrupador heredan el nombre y el grupo de la memoria base del concepto. Una clave con
// cuenta del archivo («1 ∥ GYA # 51050601») toma primero las filas de ESA cuenta del cliente, luego
// las del par sin cuenta del cliente y luego la base del concepto; su cuenta del cliente es la del
// archivo (la escribe el plan de escritura).
async function memoriaGuardada(
  clienteId: number,
  moduloCodigo: string,
  claves: string[],
  agruparPor: AgruparPorNomina = AGRUPAR_POR_DEFECTO,
): Promise<Map<string, MemoriaConcepto>> {
  const clasificadores = [...new Set(claves.map((k) => partirClaveConsolidado(k).clasificador))];
  const filas = await prisma.consolidacionModuloCliente.findMany({
    where: { clienteId, moduloCodigo, agruparPor, clasificador: { in: clasificadores } },
    select: { clasificador: true, agrupador: true, descripcion: true, grupo: true, subcuentaPuc: true, cuentaCliente: true },
  });
  const mapa = new Map<string, MemoriaConcepto>();
  const fundir = (clave: string, f: typeof filas[number]) => {
    const previa = mapa.get(clave) ?? { descripcion: null, grupo: null, subcuentaPuc: null, cuentaCliente: "" };
    mapa.set(clave, {
      descripcion: previa.descripcion ?? f.descripcion,
      grupo: previa.grupo ?? f.grupo,
      subcuentaPuc: previa.subcuentaPuc ?? f.subcuentaPuc,
      cuentaCliente: previa.cuentaCliente || f.cuentaCliente,
    });
  };
  // Claves con cuenta del archivo: sus filas, luego las del par sin cuenta del cliente. De las demás
  // filas del concepto solo sirve el nombre: el grupo y la subcuenta de OTRA cuenta del cliente no
  // aplican (el plan de escritura los deriva de la cuenta del archivo).
  for (const clave of claves) {
    const { clasificador, agrupador, cuentaArchivo } = partirClaveConsolidado(clave);
    if (!cuentaArchivo) continue;
    const delPar = filas.filter((f) => f.clasificador === clasificador && f.agrupador === agrupador);
    for (const f of delPar) if (f.cuentaCliente.replace(/\D/g, "") === cuentaArchivo) fundir(clave, f);
    for (const f of delPar) if (!f.cuentaCliente) fundir(clave, f);
    const nombre = filas.find((f) => f.clasificador === clasificador && f.descripcion)?.descripcion ?? null;
    const actual = mapa.get(clave) ?? { descripcion: null, grupo: null, subcuentaPuc: null, cuentaCliente: "" };
    if (nombre && !actual.descripcion) mapa.set(clave, { ...actual, descripcion: nombre });
  }
  // Primero la fila exacta, luego la base del concepto (sin agrupador) como respaldo.
  for (const f of filas) fundir(claveConsolidado(f.clasificador, f.agrupador), f);
  for (const clave of claves) {
    const { clasificador, agrupador, cuentaArchivo } = partirClaveConsolidado(clave);
    if (!agrupador || cuentaArchivo) continue;
    for (const f of filas) if (f.clasificador === clasificador && !f.agrupador) fundir(clave, { ...f, cuentaCliente: "" });
  }
  return mapa;
}

// Bitácora de la consolidación: una sola pulsación puede reescribir decenas de
// clasificadores (asignación masiva), así que queda registrado el alcance. Las cuentas que
// quedan solo para el período se nombran con su período.
async function auditarConsolidacion(
  clienteId: number,
  moduloCodigo: string,
  filas: { cuentas4: string[] }[],
  delPeriodo: { periodo: string; cuentas: string[] } | null = null,
) {
  const [user, cliente] = await Promise.all([
    getCurrentUser(),
    prisma.client.findUnique({ where: { id: clienteId }, select: { name: true } }),
  ]);
  const cuentas = filas.reduce((n, f) => n + f.cuentas4.length, 0);
  await logAudit({
    user: user?.name ?? "Sistema",
    action: "ACTUALIZÓ consolidación de módulo",
    entity: cliente?.name ?? `Cliente ${clienteId}`,
    detail: `${moduloCodigo} · ${filas.length} clasificador(es) · ${cuentas} cuenta(s)`
      + (delPeriodo && delPeriodo.cuentas.length ? ` · solo ${delPeriodo.periodo}: ${delPeriodo.cuentas.join(", ")}` : ""),
    clientId: clienteId,
    documento: documentoAuditoria("consolidado", `${clienteId}-${moduloCodigo}`),
  });
}

/**
 * Período del cargue desde el que se guarda el Consolidado, y con qué dimensión agrupa sus
 * conceptos (Nómina, «Agrupar por»). Sale del encabezado, nunca del navegador; `periodo: null`
 * cuando no se indica cargue (entonces no se admiten cuentas del período).
 */
async function periodoDelCargue(
  encabezadoId: number | null | undefined,
  clienteId: number,
  moduloCodigo: string,
): Promise<{ ok: true; periodo: string | null; agruparPor: AgruparPorNomina } | { ok: false; message: string }> {
  if (encabezadoId == null) return { ok: true, periodo: null, agruparPor: AGRUPAR_POR_DEFECTO };
  if (!Number.isInteger(encabezadoId) || encabezadoId <= 0) return { ok: false, message: "Cargue inválido." };
  const encabezado = await prisma.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { clienteId: true, moduloCodigo: true, periodo: true, agruparPor: true },
  });
  if (!encabezado || encabezado.clienteId !== clienteId || encabezado.moduloCodigo !== moduloCodigo) {
    return { ok: false, message: "El cargue no corresponde a este cliente y módulo. Recarga la página." };
  }
  return { ok: true, periodo: encabezado.periodo, agruparPor: agruparPorDeEncabezado(encabezado.agruparPor) };
}

/**
 * Parte la clave de un renglón del Consolidado. En Nómina trae el centro y la cuenta del archivo
 * («1 ∥ GYA # 51050601»); agrupando por cuenta, la cuenta del archivo ES el clasificador. En los
 * demás módulos el clasificador es la clave entera.
 */
function partirClaveRenglon(descriptor: DescriptorModulo, clave: string, agruparPor: AgruparPorNomina) {
  if (!descriptor.nomina) return { clasificador: clave, agrupador: "", cuentaArchivo: null as string | null };
  const partes = partirClaveConsolidado(clave);
  return agruparPor === "cuenta" ? { ...partes, cuentaArchivo: cuentaArchivoValida(partes.clasificador) } : partes;
}

type FilaConsolidacionGuardar = {
  clave: string;
  clasificador: string;
  agrupador: string;
  /** Nómina: cuenta contable del cliente que trae el archivo para el renglón («… # 51050601»). */
  cuentaArchivo?: string | null;
  cuentas: string[];
};

/**
 * Guarda las cuentas de varios renglones del Consolidado. Por renglón:
 *  - solo cuentas de la cédula → memoria del cliente (todos los períodos), como siempre, y se
 *    retira la asignación del período que tuviera (vuelve a regir la memoria);
 *  - alguna cuenta del plan Russell fuera de la cédula → asignación SOLO del período del cargue
 *    (`asignacion_periodo_modulo`) con todas sus cuentas; la memoria del cliente no se toca.
 * Con la conciliación del período en firme no se crean, cambian ni quitan asignaciones del período.
 */
/** Lo que el rechazo dice que no se puede hacer con la conciliación del período en firme. */
const OPERACION_CONSOLIDADO = "cambiar las cuentas del Consolidado";

async function guardarConsolidacion(args: {
  clienteId: number;
  moduloCodigo: string;
  descriptor: DescriptorModulo;
  periodo: string | null;
  /** El cargue desde el que se guarda: de ahí sale el nombre del concepto que la memoria aún no tiene. */
  encabezadoId?: number | null;
  /** Nómina: dimensión con que agrupa el cargue; la memoria y el período se guardan con ella. */
  agruparPor?: AgruparPorNomina;
  filas: FilaConsolidacionGuardar[];
  contexto: string;
}): Promise<ActionState> {
  const { clienteId, moduloCodigo, descriptor, periodo, filas } = args;
  const agruparPor = args.agruparPor ?? AGRUPAR_POR_DEFECTO;
  const cedula = await cedulaDelModulo(moduloCodigo, descriptor, periodo ? { clienteId, periodo } : null);
  const longitudes = [...longitudesCedula(cedula)].sort().join(" o ");
  const separadas = filas.map((f) => ({ ...f, ...separarCuentasCedula(cedula, f.cuentas) }));

  const invalida = separadas.flatMap((f) => f.invalidas)[0];
  if (invalida) {
    return {
      ok: false,
      message: cedula.abiertos.has(invalida.slice(0, 4))
        ? `Las cuentas de ${invalida.slice(0, 4)} no se asignan: salen de la relación con el activo.`
        : `La cuenta ${invalida} no sirve: usa una cuenta Russell de ${longitudes} dígitos.`,
    };
  }
  const extras = [...new Set(separadas.flatMap((f) => f.extras))].sort();
  if (extras.length > 0 && !periodo) {
    return { ok: false, message: `La cuenta ${extras[0]} no es de la cédula de ${descriptor.label}: asígnala desde el cargue del período, donde vale solo para ese período.` };
  }
  const deCedula = [...new Set(separadas.flatMap((f) => f.deCedula))];
  const invalidaCedula = await validarCuentasModulo(moduloCodigo, deCedula, cedula, deCedula.length);
  if (invalidaCedula) return invalidaCedula;
  if (extras.length > 0) {
    const seis = extras.filter((c) => c.length === 6);
    const cuatro = extras.filter((c) => c.length === 4);
    const [plan, subgrupos] = await Promise.all([
      seis.length ? prisma.standardAccount.findMany({ where: { code: { in: seis } }, select: { code: true } }) : Promise.resolve([]),
      cuatro.length ? prisma.subgrupoEstandar.findMany({ where: { codigo: { in: cuatro } }, select: { codigo: true } }) : Promise.resolve([]),
    ]);
    const conocidas = new Set([...plan.map((p) => p.code), ...subgrupos.map((s) => s.codigo)]);
    const inexistente = extras.find((c) => !conocidas.has(c));
    if (inexistente) return { ok: false, message: `La cuenta ${inexistente} no existe en el plan estándar Russell.` };
  }

  try {
    const user = await getCurrentUser();
    const actor = user?.name ?? null;
    // Renglones que tocan la asignación del período: los que la crean o cambian, y los que la tenían.
    const conPeriodoPrevio = periodo
      ? await prisma.asignacionPeriodoModulo.findMany({
          where: { clienteId, moduloCodigo, periodo, agruparPor, OR: filas.map((f) => ({ clasificador: f.clasificador, agrupador: f.agrupador })) },
          select: { clasificador: true, agrupador: true },
        })
      : [];
    const previos = new Set(conPeriodoPrevio.map((p) => llaveAsignacion(p.clasificador, p.agrupador)));
    // Desde el cargue de un período con la conciliación EN FIRME no se cambia nada, tampoco la
    // memoria del cliente: el Consolidado de ese cargue es lo conciliado. (Desde otro mes la memoria
    // sí se edita: el período cerrado lee su copia congelada.)
    if (periodo) await exigirPeriodoAbierto(prisma, { clienteId, moduloCodigo, periodo }, { operacion: OPERACION_CONSOLIDADO });

    const memoria = await memoriaGuardada(clienteId, moduloCodigo, filas.map((f) => f.clave), agruparPor);
    // Nómina con la cuenta en el archivo: el cliente puede no tener catálogo de conceptos, así que
    // la memoria no sabe el nombre del concepto. Se toma del propio cargue; agrupando por cuenta, el
    // renglón se nombra por la cuenta del cliente y, si no la tiene, por el concepto más repetido.
    if (descriptor.nomina && args.encabezadoId) {
      const sinNombre = filas.filter((f) => f.cuentaArchivo && !memoria.get(f.clave)?.descripcion).map((f) => f.clasificador);
      if (sinNombre.length > 0) {
        const nombresCuenta = agruparPor === "cuenta" ? await nombresCuentasCliente(clienteId, sinNombre) : new Map<string, string>();
        const delCargue = await nombresConceptoDelCargue(args.encabezadoId, sinNombre.filter((c) => !nombresCuenta.has(c)), agruparPor);
        const nombres = new Map([...delCargue, ...nombresCuenta]);
        for (const f of filas) {
          const nombre = f.cuentaArchivo ? nombres.get(f.clasificador) : undefined;
          if (!nombre) continue;
          const previa = memoria.get(f.clave) ?? { descripcion: null, grupo: null, subcuentaPuc: null, cuentaCliente: "" };
          if (!previa.descripcion) memoria.set(f.clave, { ...previa, descripcion: nombre.slice(0, 200) });
        }
      }
    }
    // CUATRO sentencias, vengan 1 o 300 renglones: con dos por renglón, «Guardar propuestas» de
    // un cargue de nómina (33 renglones) agotaba el tiempo de la transacción contra la base
    // remota (P2028). El criterio de qué va a memoria y qué al período no cambia.
    const plan = planEscrituraConsolidacion(
      separadas.map((f) => ({
        clasificador: f.clasificador,
        agrupador: f.agrupador,
        deCedula: f.deCedula,
        extras: f.extras,
        memoria: memoria.get(f.clave) ?? null,
        teniaPeriodo: previos.has(llaveAsignacion(f.clasificador, f.agrupador)),
        cuentaArchivo: f.cuentaArchivo ?? null,
      })),
    );
    await prisma.$transaction(
      async (tx) => {
        if (periodo) await exigirPeriodoAbierto(tx, { clienteId, moduloCodigo, periodo }, { operacion: OPERACION_CONSOLIDADO, enTransaccion: true });
        // Capa MANUAL: lo guardado aquí no borra el catálogo cargado del concepto; lo tapa
        // (`docs/nomina/catalogo-y-memoria-manual.md`). Los demás módulos solo tienen esta capa.
        if (plan.memoriaBorrar.length > 0) {
          await tx.consolidacionModuloCliente.deleteMany({ where: { clienteId, moduloCodigo, agruparPor, capa: CAPA_MANUAL, OR: plan.memoriaBorrar } });
        }
        if (plan.memoriaCrear.length > 0) {
          await tx.consolidacionModuloCliente.createMany({
            data: plan.memoriaCrear.map((fila) => ({ ...fila, clienteId, moduloCodigo, agruparPor, capa: CAPA_MANUAL, actualizadoPor: actor, origen: fila.origen ?? "manual" })),
          });
        }
        if (periodo && plan.periodoBorrar.length > 0) {
          await tx.asignacionPeriodoModulo.deleteMany({ where: { clienteId, moduloCodigo, periodo, agruparPor, OR: plan.periodoBorrar } });
        }
        if (periodo && plan.periodoCrear.length > 0) {
          await tx.asignacionPeriodoModulo.createMany({
            data: plan.periodoCrear.map((fila) => ({ ...fila, clienteId, moduloCodigo, periodo, agruparPor, creadoPor: actor, creadoPorId: user?.id ?? null })),
          });
        }
      },
      { timeout: 60_000 },
    );
    await auditarConsolidacion(
      clienteId,
      moduloCodigo,
      separadas.map((f) => ({ cuentas4: [...f.deCedula, ...f.extras] })),
      periodo ? { periodo, cuentas: extras } : null,
    );
    revalidatePath(rutaModulo(moduloCodigo));
    const base = filas.length === 1 ? "Consolidación guardada." : `${filas.length} consolidaciones guardadas.`;
    const aviso = extras.length === 0
      ? ""
      : ` ${extras.length === 1 ? `La cuenta ${extras[0]} vale` : `Las cuentas ${extras.join(", ")} valen`} solo para ${periodo}.`;
    return { ok: true, message: base + aviso };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD(args.contexto, e) };
  }
}

const digitosCuentas = (cuentas: readonly unknown[] | null | undefined): string[] =>
  [...new Set((cuentas ?? []).map((c) => String(c ?? "").replace(/\D/g, "")).filter(Boolean))];

/**
 * Guarda el conjunto de cuentas (1..N) de UN clasificador (reemplaza lo anterior). Con
 * `encabezadoId`, una cuenta del plan Russell fuera de la cédula vale solo para su período.
 */
export async function guardarConsolidacionModulo(input: { clienteId: number; moduloCodigo: string; clasificador: string; cuentas4: string[]; encabezadoId?: number | null }): Promise<ActionState> {
  const moduloCodigo = String(input.moduloCodigo ?? "").trim().toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: input.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const clave = String(input.clasificador ?? "").trim();
  const periodo = await periodoDelCargue(input.encabezadoId, input.clienteId, moduloCodigo);
  if (!periodo.ok) return periodo;
  // En Nómina la clave del renglón puede traer el agrupador («1 ∥ GYA»); en los demás módulos
  // el agrupador queda vacío y el clasificador es la clave entera.
  const { clasificador, agrupador, cuentaArchivo } = partirClaveRenglon(descriptor, clave, periodo.agruparPor);
  if (!clasificador) return { ok: false, message: "Indica el clasificador." };
  return guardarConsolidacion({
    clienteId: input.clienteId,
    moduloCodigo,
    descriptor,
    periodo: periodo.periodo,
    encabezadoId: input.encabezadoId ?? null,
    agruparPor: periodo.agruparPor,
    filas: [{ clave, clasificador, agrupador, cuentaArchivo, cuentas: digitosCuentas(input.cuentas4) }],
    contexto: "guardarConsolidacionModulo",
  });
}

/** Guarda de una vez el conjunto de cuentas de varios clasificadores (reemplaza cada uno). */
export async function guardarConsolidacionModuloLote(input: {
  clienteId: number;
  moduloCodigo: string;
  filas: { clasificador: string; cuentas4: string[] }[];
  encabezadoId?: number | null;
}): Promise<ActionState> {
  const moduloCodigo = String(input.moduloCodigo ?? "").trim().toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: input.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };

  const periodo = await periodoDelCargue(input.encabezadoId, input.clienteId, moduloCodigo);
  if (!periodo.ok) return periodo;
  const filas = (input.filas ?? [])
    .map((f) => {
      const clave = String(f.clasificador ?? "").trim();
      return { clave, ...partirClaveRenglon(descriptor, clave, periodo.agruparPor), cuentas: digitosCuentas(f.cuentas4) };
    })
    .filter((f) => f.clave && f.clasificador);
  if (filas.length === 0) return { ok: false, message: "No hay cambios para guardar." };
  return guardarConsolidacion({
    clienteId: input.clienteId,
    moduloCodigo,
    descriptor,
    periodo: periodo.periodo,
    encabezadoId: input.encabezadoId ?? null,
    agruparPor: periodo.agruparPor,
    filas,
    contexto: "guardarConsolidacionModuloLote",
  });
}

/**
 * Nómina, «Usar el catálogo»: borra la capa MANUAL de los conceptos de esos renglones para que vuelva
 * a regir su catálogo cargado (`docs/nomina/catalogo-y-memoria-manual.md`). Actúa sobre el concepto en
 * su centro, con todas sus cuentas, y solo donde hay catálogo debajo: sin él, el renglón quedaría sin
 * cuenta. No con la conciliación del período en firme.
 */
export async function usarCatalogoConsolidado(input: {
  clienteId: number;
  moduloCodigo: string;
  clasificadores: string[];
  encabezadoId: number;
}): Promise<ActionState> {
  const moduloCodigo = String(input.moduloCodigo ?? "").trim().toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor?.nomina) return { ok: false, message: "Solo Nómina tiene catálogo de conceptos." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: input.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const periodo = await periodoDelCargue(input.encabezadoId, input.clienteId, moduloCodigo);
  if (!periodo.ok) return periodo;
  const { agruparPor } = periodo;
  const conceptos = [
    ...new Map(
      (input.clasificadores ?? [])
        .map((c) => partirClaveRenglon(descriptor, String(c ?? "").trim(), agruparPor))
        .filter((p) => p.clasificador)
        .map((p) => [`${p.clasificador}|${p.agrupador}`, { clasificador: p.clasificador, agrupador: p.agrupador }]),
    ).values(),
  ];
  if (conceptos.length === 0) return { ok: false, message: "No hay conceptos seleccionados." };

  try {
    if (periodo.periodo) await exigirPeriodoAbierto(prisma, { clienteId: input.clienteId, moduloCodigo, periodo: periodo.periodo }, { operacion: OPERACION_CONSOLIDADO });
    const base = { clienteId: input.clienteId, moduloCodigo, agruparPor };
    // Solo los conceptos que tienen catálogo debajo.
    const conCatalogo = await prisma.consolidacionModuloCliente.findMany({
      where: { ...base, capa: CAPA_CATALOGO, OR: conceptos },
      select: { clasificador: true, agrupador: true },
      distinct: ["clasificador", "agrupador"],
    });
    if (conCatalogo.length === 0) return { ok: false, message: "Esos conceptos no tienen catálogo cargado: no hay a qué volver." };
    const { count } = await prisma.$transaction(async (tx) => {
      if (periodo.periodo) await exigirPeriodoAbierto(tx, { clienteId: input.clienteId, moduloCodigo, periodo: periodo.periodo }, { operacion: OPERACION_CONSOLIDADO, enTransaccion: true });
      return tx.consolidacionModuloCliente.deleteMany({ where: { ...base, capa: CAPA_MANUAL, OR: conCatalogo } });
    });

    const [user, cliente] = await Promise.all([
      getCurrentUser(),
      prisma.client.findUnique({ where: { id: input.clienteId }, select: { name: true } }),
    ]);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ACTUALIZÓ consolidación de módulo",
      entity: cliente?.name ?? `Cliente ${input.clienteId}`,
      detail: `${moduloCodigo} · volvió al catálogo: ${conCatalogo.length} concepto(s) · ${count} cuenta(s) manuales retiradas · ${conCatalogo.slice(0, 15).map((c) => `${c.clasificador}${c.agrupador ? ` (${c.agrupador})` : ""}`).join(", ")}`,
      clientId: input.clienteId,
      documento: documentoAuditoria("consolidado", `${input.clienteId}-${moduloCodigo}`),
    });
    revalidatePath(rutaModulo(moduloCodigo));
    const omitidos = conceptos.length - conCatalogo.length;
    return {
      ok: true,
      message:
        `${conCatalogo.length} concepto(s) vuelven a su catálogo.` +
        (omitidos > 0 ? ` ${omitidos} no tienen catálogo cargado y quedan como estaban.` : ""),
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("usarCatalogoConsolidado", e) };
  }
}

/**
 * Busca en el plan estándar Russell (por código o nombre) las cuentas que se pueden asignar en el
 * Consolidado de un cargue: las de la longitud de su cédula. Marca las que ya son de la cédula;
 * las demás valdrían solo para el período del cargue.
 */
export async function consultarCuentasRussell(input: { encabezadoId: number; texto: string }): Promise<
  { ok: true; cuentas: { codigo: string; nombre: string; deCedula: boolean }[] } | { ok: false; message: string }
> {
  const encabezadoId = Number(input?.encabezadoId);
  if (!Number.isInteger(encabezadoId) || encabezadoId <= 0) return { ok: false, message: "Cargue inválido." };
  const encabezado = await prisma.moduloDatoEncabezado.findUnique({ where: { id: encabezadoId }, select: { clienteId: true, moduloCodigo: true, periodo: true } });
  if (!encabezado) return { ok: false, message: "El cargue ya no existe." };
  const authz = await authorizePermiso("modulos_datos:ver", { clientId: encabezado.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const descriptor = descriptorModulo(encabezado.moduloCodigo);
  if (!descriptor) return { ok: false, message: "Módulo no soportado." };
  const texto = String(input?.texto ?? "").trim().slice(0, 60);
  const digitos = texto.replace(/\D/g, "");
  const porCodigo = digitos.length >= 2 && digitos.length === texto.replace(/\s/g, "").length;
  if (!porCodigo && texto.length < 3) return { ok: true, cuentas: [] };
  try {
    const cedula = await cedulaDelModulo(encabezado.moduloCodigo, descriptor, { clienteId: encabezado.clienteId, periodo: encabezado.periodo });
    const LIMITE = 30;
    const filas = cedula.nivel === 6
      ? (await prisma.standardAccount.findMany({
          where: porCodigo ? { code: { startsWith: digitos } } : { name: { contains: texto, mode: "insensitive" } },
          select: { code: true, name: true },
          orderBy: { code: "asc" },
          take: LIMITE * 2,
        })).map((c) => ({ codigo: c.code.replace(/\D/g, ""), nombre: c.name }))
      : (await prisma.subgrupoEstandar.findMany({
          where: porCodigo ? { codigo: { startsWith: digitos } } : { nombre: { contains: texto, mode: "insensitive" } },
          select: { codigo: true, nombre: true },
          orderBy: { codigo: "asc" },
          take: LIMITE * 2,
        }));
    const cuentas = filas
      .filter((c) => c.codigo.length === cedula.nivel)
      .map((c) => {
        const { deCedula, extras } = separarCuentasCedula(cedula, [c.codigo]);
        return { ...c, deCedula: deCedula.length > 0, asignable: deCedula.length > 0 || extras.length > 0 };
      })
      .filter((c) => c.asignable)
      .slice(0, LIMITE)
      .map(({ codigo, nombre, deCedula }) => ({ codigo, nombre, deCedula }));
    return { ok: true, cuentas };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("consultarCuentasRussell", e) };
  }
}

// ============================================================
// «AGRUPAR POR» del Consolidado (Nómina, 11/Oct/2026): código del concepto, nombre del concepto o
// cuenta contable del cliente. Rige la asignación de cuentas, la memoria, el cruce y el Excel del
// cargue. Cambiarla no borra nada: lo asignado con otra agrupación deja de aplicar mientras esta
// rija y vuelve si se regresa.
// ============================================================
const CambiarAgruparPorSchema = z.object({
  encabezadoId: z.number().int().positive(),
  agruparPor: z.enum(OPCIONES_AGRUPAR_POR),
});

const CambiarAgruparPorBorradorSchema = z.object({
  loteId: z.string().trim().min(1),
  agruparPor: z.enum(OPCIONES_AGRUPAR_POR),
});

/**
 * «Agrupar por» desde el BORRADOR (Nómina): cambia la respuesta que se dio al leer el archivo. Es
 * lo que el cargue tendrá al confirmarse, así que queda en el spec del lote (`agruparPor`), igual
 * que si se hubiera respondido así en la carga. Un anexo no cambia: se agrupa como su cargue.
 */
export async function cambiarAgruparPorBorrador(input: { loteId: string; agruparPor: AgruparPorNomina }): Promise<ActionState> {
  const parsed = CambiarAgruparPorBorradorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Elige cómo agrupar los conceptos." };
  const { loteId, agruparPor } = parsed.data;
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  try {
    const lote = await prisma.moduloImportacionLote.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true, moduloCodigo: true, anexoEncabezadoId: true, specJson: true, archivoNombre: true },
    });
    if (!lote?.clienteId) return { ok: false, message: "El borrador ya no existe o no tiene cliente." };
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: lote.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const descriptor = descriptorModulo(lote.moduloCodigo);
    if (!descriptor?.consolidado) return { ok: false, message: `${descriptor?.label ?? "Este módulo"} no permite cambiar la agrupación.` };
    if (lote.anexoEncabezadoId != null) {
      return { ok: false, message: "Este archivo se suma a un cargue existente: sus conceptos se agrupan como en ese cargue." };
    }
    const actual = agruparPorDeLote(lote.specJson);
    const etiqueta = etiquetaAgruparPor(agruparPor).toLocaleLowerCase("es");
    if (actual === agruparPor) return { ok: true, message: `El borrador ya se agrupa por ${etiqueta}.` };
    const columnas = (lote.specJson as { columnas?: Record<string, number> } | null)?.columnas;
    if (!agruparPorMapeadas(columnas)[agruparPor]) {
      return { ok: false, message: `Para agrupar por ${etiqueta} el archivo debe traer esa columna mapeada.` };
    }
    const disponibles = await agruparPorDisponiblesLote(loteId);
    if (!disponibles[agruparPor]) return { ok: false, message: `Este archivo no trae ${etiqueta} en sus filas: no se puede agrupar así.` };
    await prisma.moduloImportacionLote.update({
      where: { id: lote.id },
      data: { specJson: { ...((lote.specJson ?? {}) as Record<string, unknown>), agruparPor } as Prisma.InputJsonValue },
    });
    const [user, cliente] = await Promise.all([
      getCurrentUser(),
      prisma.client.findUnique({ where: { id: lote.clienteId }, select: { name: true } }),
    ]);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CAMBIÓ LA AGRUPACIÓN DEL BORRADOR",
      documento: documentoAuditoria("lote", loteId),
      entity: cliente?.name ?? `Cliente ${lote.clienteId}`,
      detail: `${lote.moduloCodigo} · ${lote.archivoNombre} · de ${etiquetaAgruparPor(actual)} a ${etiquetaAgruparPor(agruparPor)}`,
      clientId: lote.clienteId,
    });
    revalidatePath(`${rutaModulo(lote.moduloCodigo)}/borradores/${loteId}`);
    return { ok: true, message: `El borrador ahora se agrupa por ${etiqueta}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarAgruparPorBorrador", e) };
  }
}

export async function cambiarAgruparPorConsolidado(input: { encabezadoId: number; agruparPor: AgruparPorNomina }): Promise<ActionState> {
  const parsed = CambiarAgruparPorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Elige cómo agrupar los conceptos." };
  const { encabezadoId, agruparPor } = parsed.data;
  const encabezado = await prisma.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { clienteId: true, moduloCodigo: true, periodo: true, version: true, nombreCliente: true, agruparPor: true },
  });
  if (!encabezado) return { ok: false, message: "El cargue ya no existe. Recarga la página." };
  const descriptor = descriptorModulo(encabezado.moduloCodigo);
  if (!descriptor?.consolidado) return { ok: false, message: `${descriptor?.label ?? "Este módulo"} no permite cambiar la agrupación del Consolidado.` };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: encabezado.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const actual = agruparPorDeEncabezado(encabezado.agruparPor);
  if (actual === agruparPor) return { ok: true, message: `El Consolidado ya se agrupa por ${etiquetaAgruparPor(agruparPor).toLocaleLowerCase("es")}.` };
  const clavePeriodo = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo };
  const operacion = "cambiar la agrupación del Consolidado";
  try {
    await exigirPeriodoAbierto(prisma, clavePeriodo, { operacion });
    const disponibles = await agruparPorDisponibles(encabezadoId);
    if (!disponibles[agruparPor]) {
      return { ok: false, message: `Este cargue no trae ${etiquetaAgruparPor(agruparPor).toLocaleLowerCase("es")} en sus filas: no se puede agrupar así.` };
    }
    // Condicionado a lo que se vio: dos pestañas abiertas no se pisan en silencio.
    const { count } = await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, clavePeriodo, { operacion, enTransaccion: true });
      return tx.moduloDatoEncabezado.updateMany({
        where: { id: encabezadoId, agruparPor: encabezado.agruparPor },
        data: { agruparPor },
      });
    });
    if (count === 0) return { ok: false, message: "La agrupación de este cargue cambió mientras tanto. Recarga la página." };
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CAMBIÓ LA AGRUPACIÓN DEL CONSOLIDADO",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} ${encabezado.periodo} v${encabezado.version} · de ${etiquetaAgruparPor(actual)} a ${etiquetaAgruparPor(agruparPor)}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(rutaModulo(encabezado.moduloCodigo));
    return { ok: true, message: `El Consolidado ahora se agrupa por ${etiquetaAgruparPor(agruparPor).toLocaleLowerCase("es")}.` };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("cambiarAgruparPorConsolidado", e) };
  }
}

// ============================================================
// CLASE contable por AGRUPADOR (Nómina): «GYA → 51», «MOD → 72». Memoria del cliente que
// decide, con el concepto homologado, la cuenta Russell por centro de costo (RF-NOM-12).
// ============================================================
const ClaseAgrupadorSchema = z.object({
  clienteId: z.number().int().positive(),
  moduloCodigo: z.string().trim().toUpperCase(),
  agrupador: z.string().trim().min(1, "Indica el agrupador.").max(120),
  clase: z.enum(CLASES_NOMINA).nullable(),
  /** El cargue desde el que se fija: con la conciliación de su período en firme no se cambia. */
  encabezadoId: z.number().int().positive().nullish(),
});

/**
 * Guarda (o quita, con `clase: null`) la clase contable de un agrupador del archivo. Es memoria del
 * cliente: desde un cargue con la conciliación del período en firme no se cambia (ese período lee
 * la clase de su copia congelada, así que cambiarla desde otro mes no lo altera).
 */
export async function guardarClaseAgrupador(input: { clienteId: number; moduloCodigo: string; agrupador: string; clase: string | null; encabezadoId?: number | null }): Promise<ActionState> {
  const parsed = ClaseAgrupadorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { clienteId, moduloCodigo, agrupador, clase, encabezadoId } = parsed.data;
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor?.nomina) return { ok: false, message: "Las clases por agrupador solo aplican a Nómina." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const operacion = "cambiar las clases por centro de costo";
  try {
    const delCargue = encabezadoId ? await exigirPeriodoAbiertoDeCargue(prisma, encabezadoId, { operacion }) : null;
    if (encabezadoId && (!delCargue || delCargue.clienteId !== clienteId || delCargue.moduloCodigo !== moduloCodigo)) {
      return { ok: false, message: "El cargue no corresponde a este cliente y módulo. Recarga la página." };
    }
    const user = await getCurrentUser();
    const actor = user?.name ?? null;
    await prisma.$transaction(async (tx) => {
      if (delCargue) await exigirPeriodoAbierto(tx, delCargue, { operacion, enTransaccion: true });
      if (clase == null) {
        await tx.claseAgrupadorModulo.deleteMany({ where: { clienteId, moduloCodigo, agrupador } });
      } else {
        await tx.claseAgrupadorModulo.upsert({
          where: { clienteId_moduloCodigo_agrupador: { clienteId, moduloCodigo, agrupador } },
          create: { clienteId, moduloCodigo, agrupador, clase, actualizadoPor: actor },
          update: { clase, actualizadoPor: actor },
        });
      }
    });
    const cliente = await prisma.client.findUnique({ where: { id: clienteId }, select: { name: true } });
    await logAudit({
      user: actor ?? "Sistema",
      action: clase == null ? "QUITÓ clase de agrupador" : "FIJÓ clase de agrupador",
      entity: cliente?.name ?? `Cliente ${clienteId}`,
      detail: `${moduloCodigo} · «${agrupador}»${clase ? ` → ${clase}` : ""}`,
      clientId: clienteId,
    });
    revalidatePath(rutaModulo(moduloCodigo));
    return { ok: true, message: clase == null ? "Clase retirada." : `«${agrupador}» → clase ${clase}.` };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("guardarClaseAgrupador", e) };
  }
}

// ============================================================
// MARCAS DE AUDITORÍA sobre las diferencias del CRUCE CONTABLE.
//
// Sustituyen a la antigua «justificación» escrita dentro de la celda: la cédula solo lleva
// la marca numerada y el detalle vive al pie, en observaciones, con referencia al anexo y
// soportes adjuntos.
//
// La marca vive por (cliente, módulo, período, cuenta Russell de 4 díg.) y no por cargue,
// así que sobrevive a las versiones nuevas del período. Exige la misma autorización que
// editar la consolidación (`modulos_datos:editar` + alcance de escritura sobre el cliente)
// y deja además el detalle en el hilo de comentarios de la cuenta (`cruce:XXXX`), para que
// quede a la vista de quien revisa. El comentario es un rastro: si se borra, la marca sigue
// (FK suave). Los soportes sí son FK dura: retirar la marca se lleva sus anexos.
// ============================================================

/** Encabezado + período al que pertenece una marca, con el permiso ya verificado. */
/**
 * Cargue, permiso de editar y —con la conciliación del período en firme— el rechazo de `operacion`
 * (auditado): marcas, soportes, fecha de corte y emparejamientos son del período y quedan inmutables.
 */
async function contextoMarcaCruce(encabezadoId: number, operacion: string) {
  if (!Number.isSafeInteger(encabezadoId)) return { ok: false as const, message: "Cargue inválido." };
  const encabezado = await prisma.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { id: true, clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true },
  });
  if (!encabezado) return { ok: false as const, message: "El cargue ya no existe." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: encabezado.clienteId });
  if (!authz.ok) return { ok: false as const, message: authz.message };
  try {
    await exigirPeriodoAbierto(prisma, encabezado, { operacion });
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return { ok: false as const, message: enFirme.message };
    throw e;
  }
  return { ok: true as const, encabezado, userId: authz.userId };
}

/** Lo que el rechazo dice que no se puede hacer con la conciliación del período en firme. */
const OPERACION_MARCA = "cambiar las marcas del cruce (no modulares, no contabilizados ni soportes)";
const OPERACION_EMPAREJAMIENTO = "cambiar los emparejamientos de terceros";

async function auditarMarcaCruce(
  encabezado: { clienteId: number; moduloCodigo: string; periodo: string; nombreCliente: string },
  accion: string,
  /** Qué explica la marca: «cuenta 1435» o «tercero 900123456». */
  objetivo: string,
  detalleExtra: string,
) {
  const user = await getCurrentUser();
  await logAudit({
    user: user?.name ?? "Sistema",
    action: accion,
    entity: encabezado.nombreCliente,
    detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · ${objetivo}${detalleExtra}`,
    clientId: encabezado.clienteId,
    documento: documentoConciliacion(encabezado),
  });
}

/**
 * Guarda una MARCA de una cuenta del cruce contable —o de un tercero del cruce por tercero
 * (`dimension=tercero` + `clave`), o de una cuenta del control de deducciones— y sube sus soportes.
 *
 * Un renglón puede llevar varias marcas (9/Nov/2026): sin `numero` se crea una nueva; con
 * `numero` se reescribe esa. Cada una dice el `monto` que explica, y el renglón queda explicado
 * cuando la suma cubre su diferencia. `diferencia` congela la del renglón al guardar. El número se
 * asigna una sola vez, al crear: reescribir el detalle no renumera la marca ni mueve su lugar en
 * las observaciones.
 *
 * Con `cuenta4Origen` (y el `numero` de la marca), PASA una marca cuyo renglón ya no aparece en
 * el cruce (sus cuentas se agruparon de otra forma) al renglón `cuenta4`, que tiene que contener
 * alguna de sus cuentas. Conserva número y soportes; nota, monto y no modulares se guardan como siempre.
 */
export async function guardarMarcaCruce(formData: FormData): Promise<ActionState> {
  const encabezadoId = Number(formData.get("encabezadoId"));
  const ctx = await contextoMarcaCruce(encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const dimension: DimensionMarca = leerDimensionMarca(formData.get("dimension"));
  const cuenta4 = dimension === "cuenta4" ? cuentaMarcable(String(formData.get("cuenta4") ?? "")) : null;
  const clave = dimension !== "cuenta4" ? normalizarClaveTercero(formData.get("clave")) : null;
  if (dimension === "cuenta4" && !cuenta4) return { ok: false, message: "Cuenta inválida." };
  // Las obligaciones vencidas no llevan marca: se comentan por tercero en Novedades.
  if (dimension === "antiguedad") return { ok: false, message: "Las obligaciones vencidas no llevan marca: se comentan en la pestaña Novedades. Recarga la pantalla." };
  if (dimension === "tercero" && !clave) return { ok: false, message: "Tercero inválido." };
  if (dimension === "control" && !clave) return { ok: false, message: "Cuenta del control inválida." };
  // Pasar una marca sin renglón a este renglón (solo en la cédula contable).
  const origenCrudo = dimension === "cuenta4" ? String(formData.get("cuenta4Origen") ?? "").trim() : "";
  const cuenta4Origen = origenCrudo ? cuentaMarcable(origenCrudo) : null;
  if (origenCrudo && !cuenta4Origen) return { ok: false, message: "La marca que se quiere pasar no es válida." };
  const pasarDesde = cuenta4Origen && cuenta4Origen !== cuenta4 ? cuenta4Origen : null;
  const nota = validarNotaMarca(String(formData.get("nota") ?? ""));
  if (!nota.ok) return { ok: false, message: nota.message };
  const anexo = validarReferenciaAnexo(String(formData.get("referenciaAnexo") ?? ""));
  if (!anexo.ok) return { ok: false, message: anexo.message };
  // Cuánto de la diferencia explica esta marca (con su signo). El formulario lo manda ya como número.
  const montoCrudo = String(formData.get("monto") ?? "").trim();
  const montoLeido = Number(montoCrudo);
  if (!montoCrudo || !Number.isFinite(montoLeido) || Math.abs(montoLeido) >= 1e13) {
    return { ok: false, message: "Indica el monto que explica esta marca." };
  }
  const monto = Math.round(montoLeido * 100) / 100 + 0;
  // La marca que se reescribe (o se pasa); sin número se crea una nueva en el renglón.
  const numeroCrudo = String(formData.get("numero") ?? "").trim();
  const numeroEditado = numeroCrudo ? Number(numeroCrudo) : null;
  if (numeroEditado != null && (!Number.isSafeInteger(numeroEditado) || numeroEditado <= 0)) return { ok: false, message: "Marca inválida." };
  if (pasarDesde && numeroEditado == null) return { ok: false, message: "Indica qué marca se quiere pasar." };

  const { encabezado } = ctx;
  const periodoMarca = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo };
  const llaveMarca = cuenta4
    ? { dimension: "cuenta4" as const, cuenta4, clave: null }
    : { dimension: dimension as Exclude<DimensionMarca, "cuenta4">, cuenta4: null, clave: clave as string };
  // Las marcas que ya tiene el renglón y la que se edita: sus exclusiones cuentan para la
  // diferencia, pero una cuenta (o un concepto) no la puede restar más de una marca.
  const [delRenglon, existente] = await Promise.all([
    prisma.marcaCruceModulo.findMany({
      where: { ...periodoMarca, dimension: llaveMarca.dimension, ...(llaveMarca.dimension === "cuenta4" ? { cuenta4: llaveMarca.cuenta4 } : { clave: llaveMarca.clave }) },
      select: {
        id: true,
        numero: true,
        noModulares: { select: { cuenta8: true } },
        clasificadoresNoModulares: { select: { clasificador: true } },
      },
    }),
    numeroEditado != null
      ? prisma.marcaCruceModulo.findFirst({
          where: { ...periodoMarca, numero: numeroEditado },
          select: { id: true, numero: true, dimension: true, cuenta4: true, clave: true, _count: { select: { adjuntos: true } } },
        })
      : Promise.resolve(null),
  ]);
  if (numeroEditado != null) {
    // La marca tiene que ser de este renglón o, al pasarla, del renglón que se perdió.
    const llaveEsperada = llaveMarca.dimension === "cuenta4" ? pasarDesde ?? llaveMarca.cuenta4 : llaveMarca.clave;
    const llaveExistente = existente ? (existente.dimension === "cuenta4" ? existente.cuenta4 : existente.clave) : null;
    if (!existente || existente.dimension !== llaveMarca.dimension || llaveExistente !== llaveEsperada) {
      return { ok: false, message: "Esa marca ya no existe en este renglón. Recarga la pantalla." };
    }
  }
  const otras = delRenglon.filter((m) => m.id !== existente?.id);
  const restadaPor = new Map<string, number>();
  for (const m of otras) for (const n of m.noModulares) restadaPor.set(n.cuenta8, m.numero);
  const conceptoDe = new Map<string, number>();
  for (const m of otras) for (const c of m.clasificadoresNoModulares) conceptoDe.set(c.clasificador, m.numero);

  // Las cuentas no modulares solo existen en la cédula contable.
  let seleccionNoModular: string[] = [];
  if (cuenta4) {
    try {
      const crudo = String(formData.get("noModulares") ?? "").trim();
      if (crudo) {
        const parseado: unknown = JSON.parse(crudo);
        if (!Array.isArray(parseado)) return { ok: false, message: "Selección de cuentas no modulares inválida." };
        seleccionNoModular = parseado.map((c) => String(c));
      }
    } catch {
      return { ok: false, message: "Selección de cuentas no modulares inválida." };
    }
  }
  // Conceptos NO CONTABILIZADOS: lo que el archivo del módulo trae y la contabilidad no registra
  // en esa cuenta. Es el espejo de las cuentas no modulares y baja el lado del módulo.
  let seleccionNoContabilizado: string[] = [];
  if (cuenta4 && cuenta4 !== CLAVE_SIN_CUENTA) {
    try {
      const crudo = String(formData.get("noContabilizados") ?? "").trim();
      if (crudo) {
        const parseado: unknown = JSON.parse(crudo);
        if (!Array.isArray(parseado)) return { ok: false, message: "Selección de conceptos no contabilizados inválida." };
        seleccionNoContabilizado = parseado.map((c) => String(c));
      }
    } catch {
      return { ok: false, message: "Selección de conceptos no contabilizados inválida." };
    }
  }

  // La diferencia (y en la cédula, las cuentas no modulares) NO se toma del formulario: se
  // recalcula sobre el cruce vigente, la misma función que pinta la pestaña. Entre abrir el
  // modal y guardar pudo recargarse el módulo, cambiar la homologación o emparejarse un tercero.
  const insumosMarca = await cargarInsumosCruceModulo(encabezadoId);
  if (!insumosMarca) return { ok: false, message: "El cargue ya no existe." };
  const cruceVigente = await construirCruceContableModulo(insumosMarca);
  let diferencia: number;
  let excluidas: { cuenta8: string; nombre: string; valor: number }[] = [];
  // Saldo sin cuenta: lo que se excluye son clasificadores del lado del MÓDULO, no cuentas del cliente.
  let clasificadoresExcluidos: { clasificador: string; total: number }[] = [];
  if (cuenta4) {
    if (!cruceVigente.cruceContable) {
      return { ok: false, message: cruceVigente.bloqueo ?? "El cruce contable no está disponible en este momento." };
    }
    const filaVigente = cruceVigente.cruceContable.filas.find((f) => f.cuenta4 === cuenta4);
    if (!filaVigente) {
      return { ok: false, message: cuenta4 === CLAVE_SIN_CUENTA ? "Ya no hay saldo sin cuenta en el cruce. Recarga la pantalla." : "Esa cuenta ya no aparece en el cruce. Recarga la pantalla." };
    }
    if (pasarDesde) {
      const motivo = motivoNoPasarMarca(pasarDesde, cuenta4, new Set(cruceVigente.cruceContable.filas.map((f) => f.cuenta4)));
      if (motivo) return { ok: false, message: motivo };
    }
    if (cuenta4 === CLAVE_SIN_CUENTA) {
      const hijos = cruceVigente.detalleSinCuenta;
      const noModulares = validarClasificadoresNoModulares(seleccionNoModular, hijos);
      if (!noModulares.ok) return { ok: false, message: noModulares.message };
      const repetido = noModulares.clasificadores.find((c) => conceptoDe.has(c));
      if (repetido) return { ok: false, message: `«${repetido}» ya lo resta la marca ${conceptoDe.get(repetido)}.` };
      clasificadoresExcluidos = hijos.filter((h) => noModulares.clasificadores.includes(h.clasificador));
      // La diferencia del renglón con lo que restan todas sus marcas.
      diferencia = diferenciaAjustadaModulo(filaVigente, hijos, [...conceptoDe.keys(), ...noModulares.clasificadores]);
    } else {
      const hijos = cruceVigente.detalleContablePorCuenta[cuenta4] ?? [];
      const noModulares = validarNoModulares(seleccionNoModular, hijos);
      if (!noModulares.ok) return { ok: false, message: noModulares.message };
      const repetida = noModulares.cuentas8.find((c) => restadaPor.has(c));
      if (repetida) return { ok: false, message: `La cuenta ${repetida} ya la resta la marca ${restadaPor.get(repetida)}.` };
      excluidas = hijos.filter((h) => noModulares.cuentas8.includes(h.cuenta8));
      // Los conceptos del archivo que alimentan el renglón: lo que se declare no contabilizado
      // tiene que seguir siendo uno de ellos.
      const conceptos = filaVigente.detalleModulo ?? [];
      const noContabilizados = validarClasificadoresNoModulares(seleccionNoContabilizado, conceptos);
      if (!noContabilizados.ok) return { ok: false, message: noContabilizados.message };
      const repetido = noContabilizados.clasificadores.find((c) => conceptoDe.has(c));
      if (repetido) return { ok: false, message: `«${repetido}» ya lo resta la marca ${conceptoDe.get(repetido)}.` };
      clasificadoresExcluidos = conceptos.filter((c) => noContabilizados.clasificadores.includes(c.clasificador));
      // La diferencia del renglón con lo que restan todas sus marcas.
      diferencia = diferenciaAjustada(
        filaVigente,
        hijos,
        [...restadaPor.keys(), ...noModulares.cuentas8],
        totalNoContabilizado(conceptos, [...conceptoDe.keys(), ...noContabilizados.clasificadores]),
      );
      // Activos fijos con el neto dentro de la tolerancia: las marcas explican el DETALLE y la
      // cifra es la diferencia del costo (la misma regla con que la cédula las compara).
      const sinExclusiones = restadaPor.size === 0 && conceptoDe.size === 0 && excluidas.length === 0 && clasificadoresExcluidos.length === 0;
      if (marcaPorDetalle({ ...filaVigente, diferencia }, cruceVigente.toleranciaCedula ?? UMBRAL_CEDULA_MODULOS, sinExclusiones)) {
        diferencia = filaVigente.columnas!.costo.diferencia;
      }
    }
  } else if (dimension === "control") {
    // Nómina: el renglón del control de deducciones (solo consulta: la marca es opcional).
    const filaControl = cruceVigente.controlMarcado.find((f) => f.cuentaCliente === clave);
    if (!filaControl) return { ok: false, message: "Esa cuenta ya no aparece en el control de deducciones. Recarga la pantalla." };
    diferencia = filaControl.diferenciaEfectiva;
  } else {
    const tercero = await cruceTerceroDeCargue(insumosMarca, cruceVigente);
    if (!tercero?.resumen) {
      return { ok: false, message: tercero?.mensaje ?? "El cruce por tercero no está disponible en este momento." };
    }
    const filaTercero = tercero.resumen.filas.find((f) => f.clave === clave);
    if (!filaTercero) return { ok: false, message: "Ese tercero ya no aparece en el cruce. Recarga la pantalla." };
    diferencia = filaTercero.diferencia;
  }

  const objetivo = cuenta4 === CLAVE_SIN_CUENTA
    ? "saldo sin cuenta"
    : cuenta4 ? `cuenta ${cuenta4}` : dimension === "control" ? `cuenta del cliente ${clave}` : `tercero ${clave}`;
  const cruceDeLaMarca = cuenta4 ? "cruce contable" : dimension === "control" ? "control de deducciones" : "cruce por tercero";
  const accionAuditada = existente ? `EDITÓ la marca del ${cruceDeLaMarca}` : `MARCÓ una diferencia del ${cruceDeLaMarca}`;

  try {
    const preparados = await prepararSoportesMarca(soportesDelFormulario(formData), existente?._count.adjuntos ?? 0);
    if (!preparados.ok) return { ok: false, message: preparados.message };

    const user = await getCurrentUser();
    // La marca NO publica un comentario en la conversación del renglón (decisión 17/Sep/2026):
    // su texto, su anexo, sus soportes y las cuentas no modulares viven en Observaciones, y la
    // conversación queda para lo que se escribe a mano. Las marcas anteriores conservan el suyo.
    const datosComunes = {
      nota: nota.nota,
      referenciaAnexo: anexo.referencia,
      diferencia: new Prisma.Decimal(diferencia.toFixed(2)),
      monto: new Prisma.Decimal(monto.toFixed(2)),
      marcadoPor: user?.name ?? null,
      marcadoPorId: ctx.userId,
      marcadoEn: new Date(),
    };

    // El número se asigna dentro de una transacción serializable con candado del período:
    // dos personas marcando a la vez no pueden quedarse con el mismo número (el índice único lo
    // impediría, pero aquí ni siquiera llegan a chocar). Cuentas y terceros comparten la
    // numeración del período. Las cuentas no modulares se reemplazan en el MISMO commit que la
    // marca: nunca queda una exclusión a medias ni una marca cuyo texto no corresponda a lo restado.
    const filasNoModulares = excluidas.map((h) => ({
      cuenta8: h.cuenta8,
      nombreCuenta: h.nombre,
      valorAlMarcar: new Prisma.Decimal(h.valor.toFixed(2)),
    }));
    const marca = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `marca-cruce:${encabezado.clienteId}:${encabezado.moduloCodigo}:${encabezado.periodo}`);
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      const guardada = existente
        ? await tx.marcaCruceModulo.update({
            where: { id: existente.id },
            // Pasar la marca = cambiar la clave de su renglón; número y soportes se conservan.
            data: { ...datosComunes, ...(pasarDesde && cuenta4 ? { cuenta4 } : {}) },
            select: { id: true, numero: true },
          })
        : await (async () => {
            const usados = await tx.marcaCruceModulo.findMany({
              where: {
                clienteId: encabezado.clienteId,
                moduloCodigo: encabezado.moduloCodigo,
                periodo: encabezado.periodo,
              },
              select: { numero: true },
            });
            return tx.marcaCruceModulo.create({
              data: {
                clienteId: encabezado.clienteId,
                moduloCodigo: encabezado.moduloCodigo,
                periodo: encabezado.periodo,
                ...llaveMarca,
                ...datosComunes,
                numero: siguienteNumeroMarca(usados.map((u) => u.numero)),
              },
              select: { id: true, numero: true },
            });
          })();
      // Pasar la marca a un renglón donde ya se compartía: ahí vuelve a ser la marca propia.
      if (pasarDesde && cuenta4) {
        await tx.renglonMarcaCruce.deleteMany({ where: { marcaId: guardada.id, dimension: "cuenta4", renglon: cuenta4 } });
      }
      await tx.cuentaNoModularCruce.deleteMany({ where: { marcaId: guardada.id } });
      if (filasNoModulares.length > 0) {
        await tx.cuentaNoModularCruce.createMany({
          data: filasNoModulares.map((f) => ({ ...f, marcaId: guardada.id })),
        });
      }
      await tx.clasificadorNoModularCruce.deleteMany({ where: { marcaId: guardada.id } });
      if (clasificadoresExcluidos.length > 0) {
        await tx.clasificadorNoModularCruce.createMany({
          data: clasificadoresExcluidos.map((c) => ({
            marcaId: guardada.id,
            clasificador: c.clasificador,
            totalAlMarcar: new Prisma.Decimal(c.total.toFixed(2)),
          })),
        });
      }
      return guardada;
    });

    const subidos = await persistirSoportesMarca(marca.id, ctx.userId, preparados.soportes);

    await auditarMarcaCruce(
      encabezado,
      pasarDesde
        ? "PASÓ a otro renglón la marca del cruce contable"
        : accionAuditada,
      objetivo,
      `${pasarDesde ? ` · antes en ${pasarDesde}` : ""} · marca ${marca.numero} · explica ${monto.toFixed(2)} de ${diferencia.toFixed(2)}${subidos ? ` · ${subidos} soporte(s)` : ""}${excluidas.length ? ` · ${excluidas.length} cuenta(s) no modular(es)` : ""}${clasificadoresExcluidos.length ? (cuenta4 === CLAVE_SIN_CUENTA ? ` · ${clasificadoresExcluidos.length} saldo(s) sin cuenta no modular(es)` : ` · ${clasificadoresExcluidos.length} concepto(s) no contabilizado(s)`) : ""}`,
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return {
      ok: true,
      message: pasarDesde
        ? `Marca ${marca.numero} pasada al renglón actual.`
        : existente ? `Marca ${marca.numero} actualizada.` : `Marca ${marca.numero} registrada.`,
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: ctx.encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("guardarMarcaCruce", e) };
  }
}

/**
 * Retira UNA marca (por su número) y sus soportes. Las demás marcas del renglón y sus comentarios
 * no se tocan.
 */
export async function quitarMarcaCruce(input: { encabezadoId: number; numero: number }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (!Number.isSafeInteger(input.numero) || input.numero <= 0) return { ok: false, message: "Marca inválida." };

  const { encabezado } = ctx;
  try {
    const marca = await prisma.marcaCruceModulo.findFirst({
      where: {
        clienteId: encabezado.clienteId,
        moduloCodigo: encabezado.moduloCodigo,
        periodo: encabezado.periodo,
        numero: input.numero,
      },
      select: {
        id: true, numero: true, dimension: true, cuenta4: true, clave: true,
        adjuntos: { select: { claveObjeto: true } }, _count: { select: { noModulares: true, clasificadoresNoModulares: true, renglonesCompartidos: true } },
      },
    });
    if (!marca) return { ok: false, message: "Esa marca ya no existe." };
    const clave = marca.dimension === "cuenta4" ? null : marca.clave;
    const cuenta4 = marca.dimension === "cuenta4" ? marca.cuenta4 : null;
    const esControl = marca.dimension === "control";
    const esAntiguedad = marca.dimension === "antiguedad";

    // La BD manda: primero se borra la fila (cascada a los adjuntos) y después los
    // objetos. Al revés, un fallo dejaría registros apuntando a soportes inexistentes.
    await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      await tx.marcaCruceModulo.delete({ where: { id: marca.id } });
    });
    await Promise.allSettled(marca.adjuntos.map((a) => eliminarObjeto(a.claveObjeto)));

    // La cascada de la FK se lleva las cuentas no modulares: la fila vuelve a su
    // diferencia bruta en el siguiente render.
    await auditarMarcaCruce(
      encabezado,
      clave
        ? esControl ? "RETIRÓ la marca del control de deducciones"
          : esAntiguedad ? "RETIRÓ la marca de obligaciones vencidas" : "RETIRÓ la marca del cruce por tercero"
        : "RETIRÓ la marca del cruce contable",
      clave
        ? esControl ? `cuenta del cliente ${clave}` : `tercero ${clave}`
        : cuenta4 === CLAVE_SIN_CUENTA ? "saldo sin cuenta" : `cuenta ${cuenta4}`,
      ` · marca ${marca.numero}${marca._count.noModulares ? ` · liberó ${marca._count.noModulares} cuenta(s) no modular(es)` : ""}`
        + (marca._count.clasificadoresNoModulares
          ? cuenta4 === CLAVE_SIN_CUENTA
            ? ` · liberó ${marca._count.clasificadoresNoModulares} saldo(s) sin cuenta no modular(es)`
            : ` · liberó ${marca._count.clasificadoresNoModulares} concepto(s) no contabilizado(s)`
          : "")
        + (marca._count.renglonesCompartidos ? ` · también de ${marca._count.renglonesCompartidos} renglón(es) donde se compartía` : ""),
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return {
      ok: true,
      message: marca._count.renglonesCompartidos
        ? `Marca ${marca.numero} retirada, también de ${marca._count.renglonesCompartidos === 1 ? "1 renglón" : `${marca._count.renglonesCompartidos} renglones`} donde se compartía.`
        : `Marca ${marca.numero} retirada.`,
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("quitarMarcaCruce", e) };
  }
}

// ===== Una marca en varios renglones de la cédula (23/Nov/2026) =====
// En vez de crear la marca ② para otra diferencia, la marca ① se usa también en ese renglón con el
// monto que explica allí. La marca sigue en su renglón; los otros van en `renglon_marca_cruce`.

/**
 * Usa una marca de la cédula contable del período en OTRO renglón de la cédula, con el monto que
 * explica allí; si ya estaba en ese renglón, cambia su monto. La cifra del renglón se congela del
 * cruce vigente. No aplica al renglón del saldo sin cuenta ni a marcas de otras pestañas.
 */
export async function usarMarcaEnRenglon(input: { encabezadoId: number; numero: number; cuenta4: string; monto: number }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (!Number.isSafeInteger(input.numero) || input.numero <= 0) return { ok: false, message: "Marca inválida." };
  const cuenta4 = cuentaMarcable(String(input.cuenta4 ?? ""));
  if (!cuenta4) return { ok: false, message: "Cuenta inválida." };
  if (cuenta4 === CLAVE_SIN_CUENTA) return { ok: false, message: "El saldo sin cuenta lleva sus propias marcas." };
  if (typeof input.monto !== "number" || !Number.isFinite(input.monto) || Math.abs(input.monto) >= 1e13) {
    return { ok: false, message: "Indica el monto que explica la marca en este renglón." };
  }
  const monto = Math.round(input.monto * 100) / 100 + 0;

  const { encabezado } = ctx;
  const periodoMarca = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo };
  try {
    const marca = await prisma.marcaCruceModulo.findFirst({
      where: { ...periodoMarca, numero: input.numero },
      select: { id: true, numero: true, dimension: true, cuenta4: true, renglonesCompartidos: { where: { dimension: "cuenta4", renglon: cuenta4 }, select: { id: true } } },
    });
    if (!marca) return { ok: false, message: "Esa marca ya no existe. Recarga la pantalla." };
    if (marca.dimension !== "cuenta4") return { ok: false, message: "Solo una marca de la cédula contable se puede usar en otro renglón de la cédula." };
    if (marca.cuenta4 === CLAVE_SIN_CUENTA) return { ok: false, message: "La marca del saldo sin cuenta no se usa en otros renglones." };
    if (marca.cuenta4 === cuenta4) return { ok: false, message: `La marca ${marca.numero} ya es de este renglón: edítala en su observación.` };
    const yaEstaba = marca.renglonesCompartidos.length > 0;

    // La cifra del renglón se toma del cruce VIGENTE, no del formulario.
    const insumos = await cargarInsumosCruceModulo(encabezado.id);
    if (!insumos) return { ok: false, message: "El cargue ya no existe." };
    const cruceVigente = await construirCruceContableModulo(insumos);
    if (!cruceVigente.cruceContable) return { ok: false, message: cruceVigente.bloqueo ?? "El cruce contable no está disponible en este momento." };
    const fila = cruceVigente.filasMarcadas.find((f) => f.cuenta4 === cuenta4);
    if (!fila) return { ok: false, message: "Esa cuenta ya no aparece en el cruce. Recarga la pantalla." };
    if (!fila.admiteMarca && !yaEstaba) return { ok: false, message: "Ese renglón ya no tiene diferencia que explicar." };
    const diferencia = Math.round((fila.porExplicar + fila.explicado) * 100) / 100 + 0;

    const user = await getCurrentUser();
    await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `marca-cruce:${encabezado.clienteId}:${encabezado.moduloCodigo}:${encabezado.periodo}`);
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      const datos = {
        monto: new Prisma.Decimal(monto.toFixed(2)),
        diferencia: new Prisma.Decimal(diferencia.toFixed(2)),
        agregadoPor: user?.name ?? null,
        agregadoPorId: ctx.userId,
        agregadoEn: new Date(),
      };
      await tx.renglonMarcaCruce.upsert({
        where: { marcaId_dimension_renglon: { marcaId: marca.id, dimension: "cuenta4", renglon: cuenta4 } },
        create: { marcaId: marca.id, ...periodoMarca, dimension: "cuenta4", renglon: cuenta4, ...datos },
        update: datos,
      });
    });

    await auditarMarcaCruce(
      encabezado,
      yaEstaba ? "CAMBIÓ lo que explica una marca compartida del cruce contable" : "USÓ en otro renglón una marca del cruce contable",
      `cuenta ${cuenta4}`,
      ` · marca ${marca.numero} (de ${marca.cuenta4}) · explica ${monto.toFixed(2)} de ${diferencia.toFixed(2)}`,
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return {
      ok: true,
      message: yaEstaba
        ? `Monto de la marca ${marca.numero} en este renglón actualizado.`
        : `La marca ${marca.numero} ahora explica también este renglón.`,
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: ctx.encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("usarMarcaEnRenglon", e) };
  }
}

/** Quita una marca compartida de UN renglón; la marca y sus demás renglones no se tocan. */
export async function quitarMarcaDeRenglon(input: { encabezadoId: number; numero: number; cuenta4: string }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (!Number.isSafeInteger(input.numero) || input.numero <= 0) return { ok: false, message: "Marca inválida." };
  const cuenta4 = cuentaMarcable(String(input.cuenta4 ?? ""));
  if (!cuenta4) return { ok: false, message: "Cuenta inválida." };

  const { encabezado } = ctx;
  try {
    const borrados = await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      return tx.renglonMarcaCruce.deleteMany({
        where: {
          dimension: "cuenta4",
          renglon: cuenta4,
          marca: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo, numero: input.numero },
        },
      });
    });
    if (borrados.count === 0) return { ok: false, message: "Esa marca ya no estaba en este renglón." };

    await auditarMarcaCruce(encabezado, "QUITÓ de un renglón una marca compartida del cruce contable", `cuenta ${cuenta4}`, ` · marca ${input.numero}`);
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `La marca ${input.numero} ya no explica este renglón.` };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("quitarMarcaDeRenglon", e) };
  }
}

// ===== Terceros relacionados con una marca existente (9/Nov/2026) =====
// La marca ② de la cédula puede explicar la suma de las diferencias de varios NIT del cruce por
// tercero. En vez de marcar cada uno, se seleccionan y se relacionan con ella: cada tercero queda
// explicado por la diferencia que tenía al relacionarlo, y la relación lleva un comentario sobre ellos.

const pesos = (v: number) => v.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Relaciona terceros del cruce por tercero con una marca existente del período (de cualquier
 * pestaña). Una relación por marca: relacionar más terceros la amplía, y relacionar de nuevo uno que
 * ya estaba renueva la diferencia que explica. Cada tercero tiene que tener diferencia, no tener
 * marcas propias ni estar relacionado con otra marca.
 */
export async function relacionarTercerosConMarca(input: {
  encabezadoId: number;
  numero: number;
  claves: string[];
  /** Comentario sobre los terceros seleccionados; vacío lo deja sin comentario. */
  comentario?: string;
}): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (!Number.isSafeInteger(input.numero) || input.numero <= 0) return { ok: false, message: "Marca inválida." };
  if (!Array.isArray(input.claves) || input.claves.length === 0) return { ok: false, message: "Selecciona al menos un tercero." };
  if (input.claves.length > 5_000) return { ok: false, message: "Son demasiados terceros para una sola relación." };
  const claves: string[] = [];
  for (const cruda of input.claves) {
    const clave = normalizarClaveTercero(cruda);
    if (!clave) return { ok: false, message: "Tercero inválido." };
    if (!claves.includes(clave)) claves.push(clave);
  }
  const comentario = String(input.comentario ?? "").trim();
  if (comentario.length > MAX_NOTA_MARCA) return { ok: false, message: `El comentario no puede superar ${MAX_NOTA_MARCA} caracteres.` };

  const { encabezado } = ctx;
  const periodoMarca = { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo };
  try {
    const marca = await prisma.marcaCruceModulo.findFirst({
      where: { ...periodoMarca, numero: input.numero },
      select: { id: true, numero: true },
    });
    if (!marca) return { ok: false, message: "Esa marca ya no existe. Recarga la pantalla." };

    // Las diferencias se toman del cruce VIGENTE, no del formulario: entre seleccionar y guardar pudo
    // recargarse el módulo o emparejarse un tercero.
    const insumos = await cargarInsumosCruceModulo(encabezado.id);
    if (!insumos) return { ok: false, message: "El cargue ya no existe." };
    const tercero = await cruceTerceroDeCargue(insumos, await construirCruceContableModulo(insumos));
    if (!tercero?.resumen) return { ok: false, message: tercero?.mensaje ?? "El cruce por tercero no está disponible en este momento." };
    const porClave = new Map(tercero.resumen.filas.map((f) => [f.clave, f]));
    const seleccion: { clave: string; nombre: string | null; diferencia: number }[] = [];
    for (const clave of claves) {
      const fila = porClave.get(clave);
      if (!fila) return { ok: false, message: `El tercero ${clave} ya no aparece en el cruce. Recarga la pantalla.` };
      if (!fila.admiteMarca) return { ok: false, message: `El tercero ${clave} ya no tiene diferencia.` };
      if (fila.marcas.length > 0) {
        return { ok: false, message: `El tercero ${clave} tiene su propia marca ${fila.marcas.map((m) => m.numero).join(", ")}: no se relaciona con otra.` };
      }
      if (fila.relacion && fila.relacion.numero !== marca.numero) {
        return { ok: false, message: `El tercero ${clave} ya está relacionado con la marca ${fila.relacion.numero}.` };
      }
      seleccion.push({ clave, nombre: fila.nombre ?? null, diferencia: fila.diferencia });
    }

    const user = await getCurrentUser();
    const resultado = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `marca-cruce:${encabezado.clienteId}:${encabezado.moduloCodigo}:${encabezado.periodo}`);
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      const relacion = await tx.relacionMarcaTercero.upsert({
        where: { marcaId: marca.id },
        create: { marcaId: marca.id, comentario: comentario || null, creadoPor: user?.name ?? null, creadoPorId: ctx.userId },
        update: { comentario: comentario || null },
        select: { id: true },
      });
      // Relacionar de nuevo un tercero renueva la diferencia que explica.
      await tx.terceroRelacionMarca.deleteMany({ where: { relacionId: relacion.id, clave: { in: claves } } });
      await tx.terceroRelacionMarca.createMany({
        data: seleccion.map((s) => ({
          relacionId: relacion.id,
          ...periodoMarca,
          clave: s.clave,
          nombre: s.nombre,
          diferencia: new Prisma.Decimal(s.diferencia.toFixed(2)),
        })),
      });
      return tx.terceroRelacionMarca.count({ where: { relacionId: relacion.id } });
    });

    const suma = Math.round(seleccion.reduce((s, t) => s + t.diferencia, 0) * 100) / 100 + 0;
    await auditarMarcaCruce(
      encabezado,
      "RELACIONÓ terceros con una marca del cruce",
      `marca ${marca.numero}`,
      ` · ${seleccion.length} tercero(s) · Σ ${suma.toFixed(2)} · la relación tiene ${resultado} · ${seleccion.slice(0, 20).map((s) => s.clave).join(", ")}${seleccion.length > 20 ? "…" : ""}`,
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return {
      ok: true,
      message: `${seleccion.length === 1 ? "1 tercero relacionado" : `${seleccion.length} terceros relacionados`} con la marca ${marca.numero} (Σ $ ${pesos(suma)}).`,
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: ctx.encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("relacionarTercerosConMarca", e) };
  }
}

/**
 * Quita UN tercero de la relación de una marca, o la relación completa (sin `clave`). La marca y sus
 * demás terceros no se tocan; el tercero vuelve a pedir su propia explicación.
 */
export async function quitarRelacionTerceros(input: { encabezadoId: number; numero: number; clave?: string }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (!Number.isSafeInteger(input.numero) || input.numero <= 0) return { ok: false, message: "Marca inválida." };
  const clave = input.clave != null ? normalizarClaveTercero(input.clave) : null;
  if (input.clave != null && !clave) return { ok: false, message: "Tercero inválido." };

  const { encabezado } = ctx;
  try {
    const relacion = await prisma.relacionMarcaTercero.findFirst({
      where: { marca: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo, numero: input.numero } },
      select: { id: true, _count: { select: { terceros: true } } },
    });
    if (!relacion) return { ok: false, message: "Esa marca ya no tiene terceros relacionados." };

    const quedan = await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      if (clave) {
        const borrados = await tx.terceroRelacionMarca.deleteMany({ where: { relacionId: relacion.id, clave } });
        if (borrados.count === 0) return null;
        const restantes = await tx.terceroRelacionMarca.count({ where: { relacionId: relacion.id } });
        // Sin terceros, la relación no tiene qué explicar.
        if (restantes === 0) await tx.relacionMarcaTercero.delete({ where: { id: relacion.id } });
        return restantes;
      }
      await tx.relacionMarcaTercero.delete({ where: { id: relacion.id } });
      return 0;
    });
    if (quedan == null) return { ok: false, message: "Ese tercero ya no estaba relacionado con la marca." };

    await auditarMarcaCruce(
      encabezado,
      clave ? "QUITÓ un tercero de la relación con una marca del cruce" : "DESHIZO la relación de terceros con una marca del cruce",
      `marca ${input.numero}`,
      clave ? ` · tercero ${clave} · quedan ${quedan}` : ` · ${relacion._count.terceros} tercero(s)`,
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return {
      ok: true,
      message: clave
        ? `Tercero ${clave} quitado de la relación con la marca ${input.numero}.`
        : `Relación de la marca ${input.numero} deshecha.`,
    };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("quitarRelacionTerceros", e) };
  }
}

/** Elimina UN soporte de una marca, sin tocar la observación. */
export async function eliminarSoporteMarca(input: {
  encabezadoId: number;
  soporteId: number;
}): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(input.encabezadoId, OPERACION_MARCA);
  if (!ctx.ok) return { ok: false, message: ctx.message };

  const soporteId = Number(input.soporteId);
  if (!Number.isSafeInteger(soporteId)) return { ok: false, message: "Soporte inválido." };

  const { encabezado } = ctx;
  try {
    const soporte = await prisma.adjuntoMarcaCruce.findUnique({
      where: { id: soporteId },
      select: {
        claveObjeto: true,
        nombreArchivo: true,
        marca: { select: { clienteId: true, moduloCodigo: true, periodo: true, dimension: true, cuenta4: true, clave: true, numero: true } },
      },
    });
    if (!soporte) return { ok: false, message: "Ese soporte ya no existe." };
    // El permiso se verificó sobre ESTE cargue: el soporte tiene que ser del mismo
    // cliente, módulo y período, o el id sería una puerta a los papeles de otro cliente.
    const m = soporte.marca;
    if (m.clienteId !== encabezado.clienteId || m.moduloCodigo !== encabezado.moduloCodigo || m.periodo !== encabezado.periodo) {
      return { ok: false, message: "Ese soporte no pertenece a este período." };
    }

    await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_MARCA, enTransaccion: true });
      await tx.adjuntoMarcaCruce.delete({ where: { id: soporteId } });
    });
    await eliminarObjeto(soporte.claveObjeto).catch(() => {});

    const deTercero = m.dimension === "tercero";
    const deControl = m.dimension === "control";
    const deAntiguedad = m.dimension === "antiguedad";
    await auditarMarcaCruce(
      encabezado,
      deControl ? "ELIMINÓ un soporte de la marca del control de deducciones"
        : deAntiguedad ? "ELIMINÓ un soporte de la marca de obligaciones vencidas"
        : `ELIMINÓ un soporte de la marca del cruce ${deTercero ? "por tercero" : "contable"}`,
      deControl ? `cuenta del cliente ${m.clave}` : deTercero || deAntiguedad ? `tercero ${m.clave}` : `cuenta ${m.cuenta4}`,
      ` · marca ${m.numero} · ${soporte.nombreArchivo}`,
    );
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: "Soporte eliminado." };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("eliminarSoporteMarca", e) };
  }
}

// ============================================================
// FECHA DE CORTE y TRM de cierre de un cargue (Cartera, CxP).
// ============================================================

/** TRM oficial de una fecha, para sugerirla como TRM de cierre al cargar. */
export async function sugerirTrmCierre(input: { fecha: string }): Promise<ActionState & { trm?: number }> {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return { ok: false, message: authz.message };
  const fecha = fechaDeCelda(input?.fecha);
  if (!fecha) return { ok: false, message: "Fecha inválida." };
  try {
    return { ok: true, trm: await getTRM(new Date(`${fecha}T12:00:00-05:00`)) };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("sugerirTrmCierre", e) };
  }
}

/**
 * Cambia la fecha de corte de un cargue. No toca importes: es la fecha contra la que se miden los
 * días vencidos y las edades, que se recalculan al leer. No se cambia con la conciliación en firme.
 */
export async function actualizarFechaCorteModulo(input: { encabezadoId: number; fechaCorte: string }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(Number(input?.encabezadoId), "cambiar la fecha de corte");
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const fechaCorte = fechaDeCelda(input?.fechaCorte);
  if (!fechaCorte) return { ok: false, message: "Fecha de corte inválida." };
  const corteFuturo = motivoFechaFutura(fechaCorte, "La fecha de corte");
  if (corteFuturo) return { ok: false, message: corteFuturo };
  const { encabezado } = ctx;
  if (!descriptorModulo(encabezado.moduloCodigo)?.crucePorTercero.detalleTercero) {
    return { ok: false, message: "Este módulo no maneja fecha de corte." };
  }
  try {
    const anterior = await prisma.moduloDatoEncabezado.findUnique({ where: { id: encabezado.id }, select: { fechaCorte: true } });
    await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: "cambiar la fecha de corte", enTransaccion: true });
      await tx.moduloDatoEncabezado.update({ where: { id: encabezado.id }, data: { fechaCorte: fechaCalendarioPrisma(fechaCorte) } });
    });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CAMBIÓ la fecha de corte del cargue",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · cargue #${encabezado.id} · ${anterior?.fechaCorte ? fechaCalendarioISO(anterior.fechaCorte) : "fin del período"} → ${fechaCorte}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `Fecha de corte del cargue: ${fechaCorte.split("-").reverse().join("/")}.` };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("actualizarFechaCorteModulo", e) };
  }
}

// ============================================================
// EMPAREJAMIENTO de terceros del cruce por tercero (RF-CXC-12; D4 de CxP).
//
// «El tercero X del auxiliar es el Y del balance». Es memoria del cliente: por defecto vale
// para todos sus períodos y se puede acotar al del cargue. Se valida contra el cruce vigente y
// no se toca donde la conciliación del módulo está en firme: cambiaría lo que se cerró.
//
// Tres caminos a la misma tabla: el emparejamiento de UN tercero (modal «Emparejar…», con o sin
// sugerencia precargada), la APLICACIÓN EN LOTE de las propuestas de la validación de coherencia
// (el servidor recalcula el cruce y solo acepta pares que él mismo propone: la evidencia no se
// confía al navegador) y la SEPARACIÓN de un par que el cruce unió solo por DV o por núcleo
// (`tipo = separacion`: no se vuelve a unir ni a proponer, hasta que el auditor la retire).
//
// Y el espejo, desde un renglón «solo en contabilidad»: «el tercero X de la contabilidad es el Y
// del auxiliar» (`tipo = union_contable`, `claveModulo` = X). Cuando Y solo está en el auxiliar,
// se guarda como la unión de siempre (Y del auxiliar → X del balance), que es la forma canónica.
// ============================================================

const OrigenEmparejamiento = z.enum(["manual", "sugerido_nombre", "sugerido_coherencia"]);

const EmparejarTerceroSchema = z.object({
  encabezadoId: z.coerce.number().int().positive(),
  claveModulo: z.string(),
  claveBalance: z.string(),
  alcance: z.enum(["todos", "periodo"]),
  origen: OrigenEmparejamiento,
  nota: z.string().optional(),
});

const EmparejarContableSchema = z.object({
  encabezadoId: z.coerce.number().int().positive(),
  claveContable: z.string(),
  claveDestino: z.string(),
  alcance: z.enum(["todos", "periodo"]),
  origen: OrigenEmparejamiento,
  nota: z.string().optional(),
});

/** Cuántas propuestas se aplican de una vez, como mucho (una pantalla de propuestas, no un volcado). */
const MAX_PARES_LOTE = 500;

const AplicarSugeridosSchema = z.object({
  encabezadoId: z.coerce.number().int().positive(),
  pares: z.array(z.object({ claveModulo: z.string(), claveBalance: z.string() })).min(1).max(MAX_PARES_LOTE),
  alcance: z.enum(["todos", "periodo"]),
});

const SepararTerceroSchema = z.object({
  encabezadoId: z.coerce.number().int().positive(),
  claveModulo: z.string(),
  claveBalance: z.string(),
  alcance: z.enum(["todos", "periodo"]),
});

/** Períodos en firme que el emparejamiento alteraría: el mensaje para quien empareja, o null. */
async function cierreQueImpideEmparejar(
  encabezado: { clienteId: number; moduloCodigo: string },
  periodo: string,
): Promise<string | null> {
  const cierres = await prisma.conciliacionModuloCierre.findMany({
    where: {
      clienteId: encabezado.clienteId,
      moduloCodigo: encabezado.moduloCodigo,
      estado: ESTADO_CIERRE_FIRME,
      ...(periodo ? { periodo } : {}),
    },
    select: { periodo: true },
    orderBy: { periodo: "asc" },
  });
  if (cierres.length === 0) return null;
  const lista = cierres.map((c) => c.periodo).join(", ");
  return periodo
    ? `La conciliación de ${lista} está en firme: desbloquéala para cambiar sus emparejamientos.`
    : `La conciliación de ${lista} está en firme y un emparejamiento para todos los períodos también la cambiaría: acótalo a este período o desbloquea esos períodos.`;
}

/** El cruce por tercero vigente del cargue, recalculado (lo que ve la pantalla en este momento). */
async function cruceTerceroVigente(encabezadoId: number) {
  const insumos = await cargarInsumosCruceModulo(encabezadoId);
  if (!insumos) return { ok: false as const, message: "El cargue ya no existe." };
  const tercero = await cruceTerceroDeCargue(insumos, await construirCruceContableModulo(insumos));
  if (!tercero?.resumen) {
    return { ok: false as const, message: tercero?.mensaje ?? "El cruce por tercero no está disponible en este momento." };
  }
  return { ok: true as const, resumen: tercero.resumen };
}

type DatosEmparejamiento = {
  claveBalance: string;
  nombreModulo: string | null;
  nombreBalance: string | null;
  tipo: "union" | "separacion" | "union_contable";
  origen: string;
  nota: string | null;
  creadoPor: string | null;
  creadoPorId: number | null;
  creadoEn: Date;
};

/** Crea o reemplaza la fila de una clave del auxiliar (unión o separación) en su alcance. */
function upsertEmparejamiento(
  tx: Prisma.TransactionClient | typeof prisma,
  encabezado: { clienteId: number; moduloCodigo: string },
  periodo: string,
  claveModulo: string,
  datos: DatosEmparejamiento,
) {
  return tx.emparejamientoTerceroModulo.upsert({
    where: {
      clienteId_moduloCodigo_periodo_claveModulo: {
        clienteId: encabezado.clienteId,
        moduloCodigo: encabezado.moduloCodigo,
        periodo,
        claveModulo,
      },
    },
    create: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo, claveModulo, ...datos },
    update: datos,
  });
}

const describirTercero = (clave: string, nombre: string | null) => `${clave}${nombre ? ` (${nombre})` : ""}`;

/**
 * La llave única es (cliente, módulo, período, `claveModulo`) sin importar el lado: en una
 * `union_contable` esa columna lleva un NIT de la contabilidad. Si el mismo NIT ya se usa en el
 * alcance del OTRO lado, el upsert lo pisaría en silencio; aquí se detecta para rechazarlo.
 */
async function choqueEntreLados(
  encabezado: { clienteId: number; moduloCodigo: string },
  periodo: string,
  claveModulo: string,
  contable: boolean,
): Promise<string | null> {
  const previo = await prisma.emparejamientoTerceroModulo.findUnique({
    where: {
      clienteId_moduloCodigo_periodo_claveModulo: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo, claveModulo },
    },
    select: { tipo: true, claveBalance: true },
  });
  if (!previo || (previo.tipo === "union_contable") === contable) return null;
  return previo.tipo === "union_contable"
    ? `${claveModulo} ya está sumado desde la contabilidad a ${previo.claveBalance}: deshaz esa inclusión primero.`
    : `${claveModulo} ya tiene un emparejamiento del auxiliar con ${previo.claveBalance}: deshazlo primero.`;
}

/** Empareja un tercero que solo está en el auxiliar con uno del balance (N:1). */
export async function emparejarTerceroCruce(input: z.input<typeof EmparejarTerceroSchema>): Promise<ActionState> {
  const parsed = EmparejarTerceroSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const ctx = await contextoMarcaCruce(parsed.data.encabezadoId, OPERACION_EMPAREJAMIENTO);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const claveModulo = normalizarClaveTercero(parsed.data.claveModulo);
  const claveBalance = normalizarClaveTercero(parsed.data.claveBalance);
  if (!claveModulo || !claveBalance) return { ok: false, message: "Tercero inválido." };
  const nota = (parsed.data.nota ?? "").trim();
  if (nota.length > MAX_NOTA_MARCA) return { ok: false, message: `La nota no puede superar ${MAX_NOTA_MARCA} caracteres.` };

  const { encabezado } = ctx;
  const periodo = parsed.data.alcance === "todos" ? "" : encabezado.periodo;
  try {
    const bloqueo = await cierreQueImpideEmparejar(encabezado, periodo);
    if (bloqueo) return { ok: false, message: bloqueo };

    const vigente = await cruceTerceroVigente(encabezado.id);
    if (!vigente.ok) return { ok: false, message: vigente.message };
    const valido = validarEmparejamientoTercero(vigente.resumen, claveModulo, claveBalance);
    if (!valido.ok) return { ok: false, message: valido.message };
    const choque = await choqueEntreLados(encabezado, periodo, claveModulo, false);
    if (choque) return { ok: false, message: choque };
    const nombreModulo = vigente.resumen.filas.find((f) => f.clave === claveModulo)?.nombre ?? null;
    const nombreBalance = vigente.resumen.filas.find((f) => f.clave === claveBalance)?.nombre ?? null;

    const user = await getCurrentUser();
    await upsertEmparejamiento(prisma, encabezado, periodo, claveModulo, {
      claveBalance,
      nombreModulo,
      nombreBalance,
      tipo: "union",
      origen: parsed.data.origen,
      nota: nota || null,
      creadoPor: user?.name ?? null,
      creadoPorId: ctx.userId,
      creadoEn: new Date(),
    });

    const porQue = parsed.data.origen === "sugerido_nombre" ? " · sugerido por nombre" : parsed.data.origen === "sugerido_coherencia" ? " · propuesto por la validación de coherencia" : "";
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "EMPAREJÓ un tercero del cruce por tercero",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${periodo || "todos los períodos"} · ${describirTercero(claveModulo, nombreModulo)} → ${describirTercero(claveBalance, nombreBalance)}${porQue}${nota ? ` · ${nota}` : ""}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `Emparejado con ${nombreBalance ?? claveBalance}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("emparejarTerceroCruce", e) };
  }
}

/**
 * Empareja un tercero que solo está en la CONTABILIDAD con un renglón que el auxiliar sí trae: el
 * mismo tercero con otro NIT en el balance. Si el destino solo está en el auxiliar, se guarda como
 * la unión de siempre (su clave del auxiliar se lee como la del balance); si no, se suma el NIT de
 * la contabilidad al renglón (`union_contable`, N:1).
 */
export async function emparejarTerceroContable(input: z.input<typeof EmparejarContableSchema>): Promise<ActionState> {
  const parsed = EmparejarContableSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const ctx = await contextoMarcaCruce(parsed.data.encabezadoId, OPERACION_EMPAREJAMIENTO);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const claveContable = normalizarClaveTercero(parsed.data.claveContable);
  const claveDestino = normalizarClaveTercero(parsed.data.claveDestino);
  if (!claveContable || !claveDestino) return { ok: false, message: "Tercero inválido." };
  const nota = (parsed.data.nota ?? "").trim();
  if (nota.length > MAX_NOTA_MARCA) return { ok: false, message: `La nota no puede superar ${MAX_NOTA_MARCA} caracteres.` };

  const { encabezado } = ctx;
  const periodo = parsed.data.alcance === "todos" ? "" : encabezado.periodo;
  try {
    const bloqueo = await cierreQueImpideEmparejar(encabezado, periodo);
    if (bloqueo) return { ok: false, message: bloqueo };

    const vigente = await cruceTerceroVigente(encabezado.id);
    if (!vigente.ok) return { ok: false, message: vigente.message };
    const valido = validarEmparejamientoContable(vigente.resumen, claveContable, claveDestino);
    if (!valido.ok) return { ok: false, message: valido.message };
    const nombreContable = vigente.resumen.filas.find((f) => f.clave === claveContable)?.nombre ?? null;
    const nombreDestino = vigente.resumen.filas.find((f) => f.clave === claveDestino)?.nombre ?? null;

    // Destino solo en el auxiliar: la forma canónica es la unión del auxiliar (Y → X del balance).
    const delAuxiliar = valido.destinoSoloModulo;
    const claveModulo = delAuxiliar ? claveDestino : claveContable;
    const choque = await choqueEntreLados(encabezado, periodo, claveModulo, !delAuxiliar);
    if (choque) return { ok: false, message: choque };

    const user = await getCurrentUser();
    await upsertEmparejamiento(prisma, encabezado, periodo, claveModulo, delAuxiliar
      ? {
          claveBalance: claveContable,
          nombreModulo: nombreDestino,
          nombreBalance: nombreContable,
          tipo: "union",
          origen: parsed.data.origen,
          nota: nota || null,
          creadoPor: user?.name ?? null,
          creadoPorId: ctx.userId,
          creadoEn: new Date(),
        }
      : {
          claveBalance: claveDestino,
          nombreModulo: nombreContable,
          nombreBalance: nombreDestino,
          tipo: "union_contable",
          origen: parsed.data.origen,
          nota: nota || null,
          creadoPor: user?.name ?? null,
          creadoPorId: ctx.userId,
          creadoEn: new Date(),
        });

    await logAudit({
      user: user?.name ?? "Sistema",
      action: delAuxiliar ? "EMPAREJÓ un tercero del cruce por tercero" : "SUMÓ un tercero de la contabilidad a otro en el cruce por tercero",
      entity: encabezado.nombreCliente,
      detail: delAuxiliar
        ? `${encabezado.moduloCodigo} · ${periodo || "todos los períodos"} · ${describirTercero(claveDestino, nombreDestino)} → ${describirTercero(claveContable, nombreContable)} (desde la contabilidad)${nota ? ` · ${nota}` : ""}`
        : `${encabezado.moduloCodigo} · ${periodo || "todos los períodos"} · ${describirTercero(claveContable, nombreContable)} de la contabilidad → ${describirTercero(claveDestino, nombreDestino)}${nota ? ` · ${nota}` : ""}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `Emparejado con ${nombreDestino ?? claveDestino}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("emparejarTerceroContable", e) };
  }
}

/**
 * Aplica en lote las propuestas de la validación de coherencia que el auditor marcó. Cada par
 * tiene que seguir siendo una propuesta del cruce VIGENTE (recalculado aquí) y pasar la misma
 * validación que un emparejamiento a mano; los que no, se informan y no se escriben. Todo o
 * nada por transacción: o quedan todos los válidos o ninguno.
 */
export async function aplicarEmparejamientosSugeridos(input: z.input<typeof AplicarSugeridosSchema>): Promise<ActionState> {
  const parsed = AplicarSugeridosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const ctx = await contextoMarcaCruce(parsed.data.encabezadoId, OPERACION_EMPAREJAMIENTO);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const { encabezado } = ctx;
  const periodo = parsed.data.alcance === "todos" ? "" : encabezado.periodo;
  try {
    const bloqueo = await cierreQueImpideEmparejar(encabezado, periodo);
    if (bloqueo) return { ok: false, message: bloqueo };

    const vigente = await cruceTerceroVigente(encabezado.id);
    if (!vigente.ok) return { ok: false, message: vigente.message };
    const propuestas = new Map(vigente.resumen.sugerencias.map((s) => [`${s.claveModulo}\u0000${s.claveBalance}`, s]));

    const aceptados: SugerenciaEmparejamiento[] = [];
    const rechazados: string[] = [];
    const vistos = new Set<string>();
    for (const par of parsed.data.pares) {
      const claveModulo = normalizarClaveTercero(par.claveModulo);
      const claveBalance = normalizarClaveTercero(par.claveBalance);
      if (!claveModulo || !claveBalance || vistos.has(claveModulo)) continue;
      vistos.add(claveModulo);
      const propuesta = propuestas.get(`${claveModulo}\u0000${claveBalance}`);
      if (!propuesta) {
        rechazados.push(`${claveModulo}: ya no es una propuesta del cruce`);
        continue;
      }
      const valido = validarEmparejamientoTercero(vigente.resumen, claveModulo, claveBalance);
      if (!valido.ok) {
        rechazados.push(`${claveModulo}: ${valido.message}`);
        continue;
      }
      const choque = await choqueEntreLados(encabezado, periodo, claveModulo, false);
      if (choque) {
        rechazados.push(`${claveModulo}: ${choque}`);
        continue;
      }
      aceptados.push(propuesta);
    }
    if (aceptados.length === 0) {
      return { ok: false, message: rechazados.length > 0 ? `No se aplicó ninguno. ${rechazados.join(" · ")}` : "No hay propuestas que aplicar." };
    }

    const user = await getCurrentUser();
    const creadoEn = new Date();
    await prisma.$transaction(async (tx) => {
      for (const s of aceptados) {
        await upsertEmparejamiento(tx, encabezado, periodo, s.claveModulo, {
          claveBalance: s.claveBalance,
          nombreModulo: s.nombreModulo,
          nombreBalance: s.nombreBalance,
          tipo: "union",
          origen: "sugerido_coherencia",
          nota: notaDeSugerencia(s),
          creadoPor: user?.name ?? null,
          creadoPorId: ctx.userId,
          creadoEn,
        });
      }
    });

    await logAudit({
      user: user?.name ?? "Sistema",
      action: `EMPAREJÓ ${aceptados.length} ${aceptados.length === 1 ? "tercero" : "terceros"} por validación de coherencia`,
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${periodo || "todos los períodos"} · ${aceptados
        .map((s) => `${describirTercero(s.claveModulo, s.nombreModulo)} → ${describirTercero(s.claveBalance, s.nombreBalance)} [${s.senales.map((x) => ETIQUETA_SENAL[x]).join(", ")}]`)
        .join("; ")}${rechazados.length > 0 ? ` · no aplicados: ${rechazados.join("; ")}` : ""}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    const resumen = `${aceptados.length === 1 ? "Se emparejó 1 tercero" : `Se emparejaron ${aceptados.length} terceros`}.`;
    return {
      ok: true,
      message: rechazados.length > 0 ? `${resumen} No se aplicaron ${rechazados.length}: ${rechazados.join(" · ")}` : resumen,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("aplicarEmparejamientosSugeridos", e) };
  }
}

/**
 * Separa un par que el cruce unió solo (por DV o por núcleo): «no son el mismo tercero». Queda
 * como memoria del cliente (`tipo = separacion`) y el cruce los vuelve a mostrar por separado sin
 * proponerlos; se retira con `quitarEmparejamientoTercero`.
 */
export async function separarTerceroAutomatico(input: z.input<typeof SepararTerceroSchema>): Promise<ActionState> {
  const parsed = SepararTerceroSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const ctx = await contextoMarcaCruce(parsed.data.encabezadoId, OPERACION_EMPAREJAMIENTO);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const claveModulo = normalizarClaveTercero(parsed.data.claveModulo);
  const claveBalance = normalizarClaveTercero(parsed.data.claveBalance);
  if (!claveModulo || !claveBalance) return { ok: false, message: "Tercero inválido." };

  const { encabezado } = ctx;
  const periodo = parsed.data.alcance === "todos" ? "" : encabezado.periodo;
  try {
    const bloqueo = await cierreQueImpideEmparejar(encabezado, periodo);
    if (bloqueo) return { ok: false, message: bloqueo };

    const vigente = await cruceTerceroVigente(encabezado.id);
    if (!vigente.ok) return { ok: false, message: vigente.message };
    const fila = vigente.resumen.filas.find((f) => f.clave === claveBalance);
    const como = fila?.claveModuloPorDv === claveModulo ? "DV" : fila?.claveModuloPorNucleo === claveModulo ? "núcleo" : null;
    if (!como) return { ok: false, message: "Ese par ya no está unido automáticamente. Recarga la pantalla." };
    const choque = await choqueEntreLados(encabezado, periodo, claveModulo, false);
    if (choque) return { ok: false, message: choque };

    const user = await getCurrentUser();
    await upsertEmparejamiento(prisma, encabezado, periodo, claveModulo, {
      claveBalance,
      nombreModulo: fila?.nombre ?? null,
      nombreBalance: fila?.nombre ?? null,
      tipo: "separacion",
      origen: "manual",
      nota: null,
      creadoPor: user?.name ?? null,
      creadoPorId: ctx.userId,
      creadoEn: new Date(),
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "SEPARÓ un tercero unido automáticamente en el cruce por tercero",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${periodo || "todos los períodos"} · ${claveModulo} ≠ ${describirTercero(claveBalance, fila?.nombre ?? null)} · estaban unidos por ${como}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `Separados: ${claveModulo} ya no se une con ${claveBalance}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("separarTerceroAutomatico", e) };
  }
}

/** Deshace un emparejamiento (o retira una separación): los dos terceros vuelven a verse como antes. */
export async function quitarEmparejamientoTercero(input: { encabezadoId: number; emparejamientoId: number }): Promise<ActionState> {
  const ctx = await contextoMarcaCruce(Number(input?.encabezadoId), OPERACION_EMPAREJAMIENTO);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const emparejamientoId = Number(input?.emparejamientoId);
  if (!Number.isSafeInteger(emparejamientoId) || emparejamientoId <= 0) return { ok: false, message: "Emparejamiento inválido." };

  const { encabezado } = ctx;
  try {
    const emparejamiento = await prisma.emparejamientoTerceroModulo.findUnique({ where: { id: emparejamientoId } });
    // El permiso se verificó sobre ESTE cargue: el emparejamiento tiene que ser de su cliente y
    // su módulo, y valer para su período; si no, el id sería una puerta a otro cliente.
    if (
      !emparejamiento
      || emparejamiento.clienteId !== encabezado.clienteId
      || emparejamiento.moduloCodigo !== encabezado.moduloCodigo
      || (emparejamiento.periodo !== "" && emparejamiento.periodo !== encabezado.periodo)
    ) {
      return { ok: false, message: "Ese emparejamiento ya no existe." };
    }
    const bloqueo = await cierreQueImpideEmparejar(encabezado, emparejamiento.periodo);
    if (bloqueo) return { ok: false, message: bloqueo };

    await prisma.emparejamientoTerceroModulo.delete({ where: { id: emparejamientoId } });
    const esSeparacion = emparejamiento.tipo === "separacion";
    const esContable = emparejamiento.tipo === "union_contable";
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: esSeparacion ? "RETIRÓ la separación de un tercero (vuelven a unirse solos)" : "DESHIZO el emparejamiento de un tercero",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${emparejamiento.periodo || "todos los períodos"} · ${emparejamiento.claveModulo}${esContable ? " de la contabilidad" : ""} ${esSeparacion ? "≠" : "→"} ${emparejamiento.claveBalance}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: esSeparacion ? "Separación retirada: vuelven a unirse." : "Emparejamiento deshecho." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarEmparejamientoTercero", e) };
  }
}

// ============================================================
// ELIMINAR datos CARGADOS del módulo (no borradores: eso es `descartarBorradorModulo`).
//
// Alcance explícito —una versión, todo el período o todo el historial del cliente
// junto con sus perfiles de formato—, resuelto en `alcance-eliminacion.ts` (puro).
// El permiso `modulos_datos:eliminar` es independiente de cargar/editar y se
// vuelve a comprobar con alcance sobre el cliente del cargue. Lo tienen los
// administradores y, desde el 19/Oct/2026, el senior asignado (una versión o un
// período); el historial con perfiles exige además `perfiles_carga:administrar`.
//
// NO se tocan: el cliente, sus borradores, sus preferencias de carga, sus
// correcciones por fila ni la consolidación clasificador→cuenta (configuración,
// no archivo). Sí caen con el período/cliente las marcas de auditoría del cruce
// —quedarían apuntando a una cédula sin datos— y sus soportes.
// ============================================================
export type EliminarDatosModuloState = ActionState & {
  cargasEliminadas?: number;
  marcasEliminadas?: number;
  perfilesEliminados?: number;
};

export async function eliminarDatosModulo(input: {
  encabezadoId: number;
  alcance: AlcanceEliminacionModulo;
}): Promise<EliminarDatosModuloState> {
  // Primer gate antes de validar o consultar nada enviado por el cliente.
  const authz = await authorizePermiso("modulos_datos:eliminar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const encabezadoId = Number(input?.encabezadoId);
  const alcance = parseAlcanceEliminacionModulo(input?.alcance);
  if (!Number.isInteger(encabezadoId) || encabezadoId <= 0 || !alcance) {
    return { ok: false, message: "Selecciona de nuevo qué información deseas eliminar." };
  }
  const administraPerfiles = (await authorizePermiso("perfiles_carga:administrar")).ok;
  if (!alcancesEliminacionModuloPermitidos(administraPerfiles).includes(alcance)) {
    return { ok: false, message: MENSAJE_HISTORIAL_MODULO_SOLO_ADMIN };
  }

  try {
    const referencia = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId },
      select: {
        id: true,
        clienteId: true,
        moduloCodigo: true,
        nombreCliente: true,
        periodo: true,
        version: true,
        archivoNombre: true,
      },
    });
    if (!referencia) return { ok: false, message: "Ese cargue ya no existe." };

    const scope = await authorizePermiso("modulos_datos:eliminar", { clientId: referencia.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };

    const plan = resolverAlcanceEliminacionModulo(alcance, referencia);

    const resultado = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `modulo-eliminar:${referencia.moduloCodigo}:${referencia.clienteId}`);

      // Se revalida dentro de la transacción: otra sesión pudo eliminarlo
      // mientras el modal estaba abierto.
      const vigente = await tx.moduloDatoEncabezado.findUnique({
        where: { id: encabezadoId },
        select: { id: true, clienteId: true, moduloCodigo: true, periodo: true },
      });
      if (!vigente || vigente.clienteId !== referencia.clienteId || vigente.moduloCodigo !== referencia.moduloCodigo) {
        return { ok: false as const, message: "Ese cargue ya no existe." };
      }

      const objetivos = await tx.moduloDatoEncabezado.findMany({
        where: plan.filtroEncabezado,
        select: { id: true, periodo: true },
      });
      const ids = objetivos.map((e) => e.id);
      if (ids.length === 0) return { ok: false as const, message: "No se encontraron cargues para eliminar." };

      // Con la conciliación de alguno de esos períodos en firme no se elimina nada: el cierre se
      // quedaría sin su cargue y sin pantalla desde la que desbloquearlo.
      const cierresQueImpiden = await tx.conciliacionModuloCierre.findMany({
        where: {
          clienteId: referencia.clienteId,
          moduloCodigo: referencia.moduloCodigo,
          periodo: { in: [...new Set(objetivos.map((o) => o.periodo))] },
          estado: ESTADO_CIERRE_FIRME,
        },
        select: { moduloCodigo: true, periodo: true, cerradoPor: true, moduloDatoEncabezadoId: true },
      });
      const motivoCierre = motivoEliminacionPorCierre(alcance, cierresQueImpiden);
      if (motivoCierre) return { ok: false as const, message: motivoCierre, cierresQueImpiden };

      // Marcas del cruce que quedan sin cédula, con sus soportes (los binarios se
      // borran DESPUÉS del commit: la BD manda).
      const marcas = plan.filtroMarcas
        ? await tx.marcaCruceModulo.findMany({
            where: plan.filtroMarcas,
            select: { id: true, adjuntos: { select: { claveObjeto: true } } },
          })
        : [];

      // El hilo de conversación del cargue es una referencia polimórfica suave:
      // se limpia explícitamente. El detalle sí cae por ON DELETE CASCADE.
      await tx.comment.deleteMany({ where: { entityType: "modulos_datos", entityId: { in: ids } } });
      if (marcas.length) {
        await tx.marcaCruceModulo.deleteMany({ where: { id: { in: marcas.map((m) => m.id) } } });
      }
      // El procesamiento se retira, pero los originales y su SHA-256 permanecen.
      const originalesConservados = await tx.archivoOriginalModulo.updateMany({
        where: { encabezadoId: { in: ids } },
        data: datosArchivoOriginalConCargueEliminado(),
      });
      const cargas = await tx.moduloDatoEncabezado.deleteMany({ where: { id: { in: ids } } });
      const perfiles = plan.eliminaPerfiles
        ? await tx.perfilCargaModulo.deleteMany({
            where: { clienteId: referencia.clienteId, moduloCodigo: referencia.moduloCodigo },
          })
        : { count: 0 };

      // Al borrar la versión vigente de un período que conserva otras, el período
      // se quedaría sin ninguna marcada como oficial (y el cruce contable no
      // tendría de dónde leer): asciende la versión más alta que sobrevive.
      let ascendida: number | null = null;
      if (alcance === "version") {
        const restantes = await tx.moduloDatoEncabezado.findMany({
          where: {
            clienteId: referencia.clienteId,
            moduloCodigo: referencia.moduloCodigo,
            periodo: referencia.periodo,
          },
          select: { id: true, version: true, esOficial: true },
          orderBy: { version: "desc" },
        });
        if (restantes.length > 0 && !restantes.some((r) => r.esOficial)) {
          await tx.moduloDatoEncabezado.update({ where: { id: restantes[0].id }, data: { esOficial: true } });
          ascendida = restantes[0].version;
        }
      }

      return {
        ok: true as const,
        cargasEliminadas: cargas.count,
        perfilesEliminados: perfiles.count,
        marcasEliminadas: marcas.length,
        originalesConservados: originalesConservados.count,
        claves: marcas.flatMap((m) => m.adjuntos.map((a) => a.claveObjeto)),
        ascendida,
      };
    }, { timeoutMs: TIMEOUT_TRANSACCION_MODULO_MS });

    if (!resultado.ok) {
      if ("cierresQueImpiden" in resultado && resultado.cierresQueImpiden) {
        await logAudit({
          user: (await getCurrentUser())?.name ?? "Sistema",
          action: "CONCILIACIÓN EN FIRME · INTENTO BLOQUEADO",
          entity: referencia.nombreCliente,
          detail: `eliminar datos del módulo (${alcance}) · ${resultado.cierresQueImpiden.map((c) => `${c.moduloCodigo} ${c.periodo} (cargue #${c.moduloDatoEncabezadoId})`).join(", ")}`,
          clientId: referencia.clienteId,
        });
      }
      return { ok: false, message: resultado.message };
    }

    // Soportes de las marcas retiradas: best-effort, ya no hay fila que los use.
    if (resultado.claves.length) {
      await Promise.allSettled(resultado.claves.map((clave) => eliminarObjeto(clave)));
    }

    const user = await getCurrentUser();
    const descripcionAlcance =
      alcance === "version"
        ? `versión ${referencia.version} de ${referencia.periodo}`
        : alcance === "periodo"
          ? `todas las versiones de ${referencia.periodo}`
          : "todo el historial del módulo y sus perfiles de carga";
    await logAudit({
      user: user?.name ?? "Sistema",
      action:
        alcance === "cliente_perfiles"
          ? "ELIMINÓ DATOS Y PERFILES DE CARGA DE MÓDULO"
          : "ELIMINÓ DATOS DE MÓDULO",
      entity: referencia.nombreCliente,
      detail: `${referencia.moduloCodigo} · ${descripcionAlcance} · ${resultado.cargasEliminadas} cargue(s) · ${resultado.marcasEliminadas} marca(s) · ${resultado.perfilesEliminados} perfil(es) · ${resultado.originalesConservados} original(es) conservado(s)`,
      clientId: referencia.clienteId,
    });

    revalidarListadosModulo(referencia.moduloCodigo);
    revalidatePath("/dashboard");
    if (plan.eliminaPerfiles) revalidatePath(`/config/perfiles-carga/${referencia.moduloCodigo.toLowerCase()}`);

    const extras = [
      resultado.marcasEliminadas > 0 ? `${resultado.marcasEliminadas} marca(s) del cruce` : null,
      resultado.perfilesEliminados > 0 ? `${resultado.perfilesEliminados} perfil(es)` : null,
      resultado.ascendida != null ? `v${resultado.ascendida} quedó como vigente` : null,
    ].filter(Boolean);
    return {
      ok: true,
      message: `${resultado.cargasEliminadas} cargue(s) eliminado(s)${extras.length ? ` · ${extras.join(" · ")}` : ""}.`,
      cargasEliminadas: resultado.cargasEliminadas,
      marcasEliminadas: resultado.marcasEliminadas,
      perfilesEliminados: resultado.perfilesEliminados,
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarDatosModulo", e) };
  }
}

// ============================================================
// RETIRAR UN ARCHIVO de un cargue armado con varios: sus filas salen del cargue vigente y lo demás
// queda como si ese archivo nunca se hubiera agregado. No crea versión nueva (agregarlo tampoco).
//
// El original y su SHA-256 permanecen en la bitácora. Si el retirado es el principal, el primero de
// los agregados pasa a serlo. Las marcas, los emparejamientos, los comentarios de alertas y las cuentas
// asignadas son del período o del cliente: se conservan y la pantalla los vuelve a medir. Mismo permiso
// que eliminar el cargue, y nunca con la conciliación del período en firme.
// ============================================================
const OPERACION_RETIRO = "retirar un archivo del cargue de ese período";

const RetirarArchivoSchema = z.object({
  encabezadoId: z.number().int().positive(),
  /** El lote del archivo; null = el principal de un cargue que no guardó el suyo. */
  loteId: z.string().min(1).max(200).nullable(),
  /** Lo que mostraba la pantalla: si el cargue cambió mientras tanto, no se retira nada. */
  filas: z.number().int().positive(),
  archivos: z.number().int().min(2),
});

export async function retirarArchivoCargueModulo(input: z.input<typeof RetirarArchivoSchema>): Promise<ActionState> {
  const authz = await authorizePermiso("modulos_datos:eliminar");
  if (!authz.ok) return { ok: false, message: authz.message };
  const parsed = RetirarArchivoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Selecciona de nuevo el archivo que quieres retirar." };
  const { encabezadoId, loteId, filas, archivos } = parsed.data;

  try {
    const referencia = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId },
      select: { clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true },
    });
    if (!referencia) return { ok: false, message: "Ese cargue ya no existe." };
    const scope = await authorizePermiso("modulos_datos:eliminar", { clientId: referencia.clienteId });
    if (!scope.ok) return { ok: false, message: scope.message };
    const descriptor = descriptorModulo(referencia.moduloCodigo);
    if (!descriptor) return { ok: false, message: "Módulo no soportado." };

    const resultado = await transaccionSerializable(async (tx) => {
      // El mismo candado con que se agrega un archivo: los dos cambian el detalle del vigente.
      await tomarCandadoTransaccion(tx, `modulo-eliminar:${referencia.moduloCodigo}:${referencia.clienteId}`);
      await tomarCandadoTransaccion(tx, `modulo-cargue:${referencia.clienteId}:${referencia.moduloCodigo}:${referencia.periodo}`);
      await exigirPeriodoAbierto(tx, referencia, { operacion: OPERACION_RETIRO, enTransaccion: true });

      const cargue = await tx.moduloDatoEncabezado.findUnique({ where: { id: encabezadoId } });
      if (!cargue || cargue.clienteId !== referencia.clienteId || cargue.periodo !== referencia.periodo) {
        throw new ErrorCargueModulo("Ese cargue ya no existe.");
      }
      if (!cargue.esOficial || cargue.estaCongelado) {
        throw new ErrorCargueModulo("Solo se retiran archivos de la versión vigente del período.");
      }
      const anexos = parsearAnexosConLote(cargue.observaciones);
      const tramos = tramosDelCargue(cargue.filas, cargue.loteId, anexos);
      const indice = tramos?.findIndex((t) => t.loteId === loteId && (loteId != null || !t.esAnexo)) ?? -1;
      if (!tramos || anexos.length === 0 || indice < 0 || tramos.length !== archivos || tramos[indice].filas !== filas) {
        throw new ErrorCargueModulo("El cargue cambió desde que abriste la pantalla. Actualízala y vuelve a intentarlo; no se retiró nada.");
      }

      const imputables = await tx.moduloDatoDetalle.findMany({
        where: { encabezadoId, imputable: true },
        select: { filaNum: true, valor: true, nivel: true },
        orderBy: [{ filaNum: "asc" }, { id: "asc" }],
      });
      const medidas = medirTramos(tramos, imputables.map((d) => ({ filaNum: d.filaNum, valor: Number(d.valor) })));
      const totales = imputables.length === cargue.filas ? totalesComprobados(tramos, medidas, Number(cargue.total)) : null;
      if (!totales) {
        throw new ErrorCargueModulo("No se pudo establecer con certeza qué filas son de ese archivo, así que no se retiró nada. Si necesitas quitarlo, elimina la versión y vuelve a cargar los demás.");
      }
      const retirado = {
        loteId,
        archivo: tramos[indice].esAnexo ? anexos[indice - 1].archivo : cargue.archivoNombre ?? "archivo principal",
        filas: totales[indice].filas,
        total: totales[indice].total,
      };

      const rango = rangoDeFilas(medidas, indice);
      const filaNum = { ...(rango.desde != null ? { gte: rango.desde } : {}), ...(rango.hasta != null ? { lte: rango.hasta } : {}) };
      const eliminadas = await tx.moduloDatoDetalle.deleteMany({ where: { encabezadoId, imputable: true, filaNum } });
      if (eliminadas.count !== retirado.filas) throw new Error("Las filas del archivo no coinciden con su rango; el retiro fue revertido.");
      await tx.moduloDatoDetalle.deleteMany({ where: { encabezadoId, imputable: false, filaNum } });

      // Comentarios de sus filas: pasan a la conversación general del cargue. Un archivo que se agregue
      // después puede recibir esos mismos números de fila.
      const anclados = await tx.comment.findMany({
        where: { entityType: "modulos_datos", entityId: encabezadoId, anchor: { startsWith: "fila:" } },
        select: { id: true, anchor: true },
      });
      const desanclar = anclados.filter((c) => {
        const n = Number(/^fila:(\d+)$/.exec(c.anchor ?? "")?.[1] ?? NaN);
        return Number.isInteger(n) && (rango.desde == null || n >= rango.desde) && (rango.hasta == null || n <= rango.hasta);
      });
      if (desanclar.length > 0) {
        await tx.comment.updateMany({ where: { id: { in: desanclar.map((c) => c.id) } }, data: { anchor: null } });
      }

      // El original se conserva; solo deja de ser parte del cargue.
      await tx.archivoOriginalModulo.updateMany({
        where: { encabezadoId, ...(loteId != null ? { loteId } : { esAnexo: false }) },
        data: datosArchivoOriginalConCargueEliminado(),
      });

      const quedan = tramos.filter((_, i) => i !== indice);
      const filasQuedan = imputables.filter((_, i) => i + 1 < tramos[indice].desde || i + 1 > tramos[indice].hasta);
      const totalQueda = Math.round(filasQuedan.reduce((s, d) => s + Number(d.valor), 0) * 100) / 100;

      // Sin el principal, el primero de los agregados toma su lugar en el encabezado.
      const nuevoPrincipal = tramos[indice].esAnexo ? null : anexos[0];
      let datosPrincipal: Prisma.ModuloDatoEncabezadoUpdateInput = {};
      let observaciones = tramos[indice].esAnexo && loteId != null ? observacionesSinAnexo(cargue.observaciones, loteId) : cargue.observaciones;
      if (nuevoPrincipal) {
        if (nuevoPrincipal.loteId == null) {
          throw new ErrorCargueModulo("El archivo que quedaría de principal es de un cargue antiguo y no se puede identificar; no se retiró nada. Si necesitas quitarlo, elimina la versión y vuelve a cargar los demás.");
        }
        const original = await tx.archivoOriginalModulo.findUnique({
          where: { loteId: nuevoPrincipal.loteId },
          select: { tamanoBytes: true, origenExtraccion: true, patronVersionId: true, patronCoincidencia: true, formatoManualId: true },
        });
        await tx.archivoOriginalModulo.updateMany({ where: { loteId: nuevoPrincipal.loteId, encabezadoId }, data: { esAnexo: false } });
        observaciones = observacionesSinAnexo(observaciones, nuevoPrincipal.loteId);
        datosPrincipal = {
          loteId: nuevoPrincipal.loteId,
          archivoNombre: nuevoPrincipal.archivo,
          hoja: nuevoPrincipal.hoja,
          archivoTam: original?.tamanoBytes != null ? tamArchivo(original.tamanoBytes) : null,
          origenExtraccion: original?.origenExtraccion ?? null,
          patronVersionId: original?.patronVersionId ?? null,
          patronCoincidencia: original?.patronCoincidencia ?? null,
          formatoManualId: original?.formatoManualId ?? null,
        };
      }

      const conTercero = descriptor.crucePorTercero.detalleTercero === true;
      const datosQuedan = conTercero
        ? (await tx.moduloDatoDetalle.findMany({ where: { encabezadoId }, select: { datos: true }, orderBy: { filaNum: "asc" } }))
            .map((d) => ({ datos: (d.datos ?? {}) as Record<string, unknown> }))
        : [];
      const formatos = leerFormatosCartera(cargue.formatosCartera)?.filter((f) => f.loteId !== loteId) ?? null;
      const contenidos = contenidosSinArchivo(leerQueTrae(descriptor, cargue.contenidoArchivos), retirado);

      await tx.moduloDatoEncabezado.update({
        where: { id: encabezadoId },
        data: {
          ...datosPrincipal,
          filas: filasQuedan.length,
          total: totalQueda,
          observaciones,
          ...validacionSinArchivo(
            {
              totalDeclarado: cargue.totalDeclarado == null ? null : Number(cargue.totalDeclarado),
              archivosDelCargue: cargue.archivosDelCargue,
              archivosConTotal: cargue.archivosConTotal,
              total: Number(cargue.total),
            },
            retirado.total,
          ),
          // La fila del total de un cargue con varios archivos nunca se conoció.
          filaTotalDeclarado: null,
          ...(conTercero
            ? {
                rangosEdades: rotulosDeEdades(datosQuedan) as Prisma.InputJsonValue,
                // Sin importes en divisa la TRM ya no es de nadie: así se puede recargar con otra.
                ...(datosQuedan.some((d) => d.datos[CLAVE_TRM] != null) ? {} : { trmCierre: null }),
              }
            : {}),
          ...(formatos ? { formatosCartera: formatos.length > 0 ? (formatos as Prisma.InputJsonValue) : Prisma.DbNull } : {}),
          ...(cargue.contenidoArchivos != null
            ? { contenidoArchivos: contenidos ? (contenidos as unknown as Prisma.InputJsonValue) : Prisma.DbNull }
            : {}),
        },
      });

      if (conTercero) {
        // El nivel que imputa es el del último archivo que se sumó, como al agregarlo.
        const nivel = filasQuedan[filasQuedan.length - 1]?.nivel ?? cargue.nivelSaldo;
        const lote = quedan[quedan.length - 1].loteId ?? cargue.loteId ?? `cargue-${encabezadoId}`;
        exigirCarteraAtribuida(await materializarCarteraEnTransaccion(tx, encabezadoId, lote, nivel === "documento" ? "documento" : "tercero"));
      }

      return {
        ...retirado,
        version: cargue.version,
        totalAnterior: Number(cargue.total),
        totalQueda,
        archivosQuedan: quedan.length,
        nuevoPrincipal: nuevoPrincipal?.archivo ?? null,
        comentarios: desanclar.length,
      };
    }, { timeoutMs: TIMEOUT_TRANSACCION_MODULO_MS });

    const dinero = (n: number) => n.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "RETIRÓ ARCHIVO DE UN CARGUE DE MÓDULO",
      entity: referencia.nombreCliente,
      detail: `${referencia.moduloCodigo} · ${referencia.periodo} · v${resultado.version} · «${resultado.archivo}» · −${resultado.filas} filas · $ ${dinero(resultado.total)} · total del cargue: $ ${dinero(resultado.totalAnterior)} → $ ${dinero(resultado.totalQueda)}${resultado.nuevoPrincipal ? ` · «${resultado.nuevoPrincipal}» quedó como principal` : ""}${resultado.comentarios ? ` · ${resultado.comentarios} comentario(s) de sus filas pasaron a la conversación general` : ""} · original conservado`,
      clientId: referencia.clienteId,
    });
    revalidarListadosModulo(referencia.moduloCodigo);
    revalidatePath(`${rutaModulo(referencia.moduloCodigo)}/${encabezadoId}`);
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: `Se retiró «${resultado.archivo}». El cargue queda con ${resultado.archivosQuedan === 1 ? "1 archivo" : `${resultado.archivosQuedan} archivos`} y un total de $ ${dinero(resultado.totalQueda)}.`,
    };
  } catch (e) {
    if (e instanceof ErrorCargueModulo) return { ok: false, message: e.message };
    const enFirme = await respuestaPeriodoEnFirme(e);
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("retirarArchivoCargueModulo", e) };
  }
}

const OPERACION_BALANCE_CRUCE = "cambiar el balance contra el que se concilia";

/**
 * «Conciliar contra este» (7/Nov/2026): cuando varios balances cerrados del corte sirven para el cruce,
 * el usuario escoge uno. Se guarda por cliente, módulo y período (como las marcas y el cierre), así
 * que vale para todas las versiones del cargue de ese período. Quien edita el cargue
 * (`modulos_datos:editar`), con el período abierto.
 */
export async function escogerBalanceCruceModulo(input: { encabezadoId: number; balanceId: number }): Promise<ActionState> {
  const balanceId = Number(input?.balanceId);
  if (!Number.isSafeInteger(balanceId) || balanceId <= 0) return { ok: false, message: "Balance inválido." };
  const ctx = await contextoMarcaCruce(Number(input?.encabezadoId), OPERACION_BALANCE_CRUCE);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  const { encabezado } = ctx;

  try {
    const cargue = await prisma.moduloDatoEncabezado.findUnique({ where: { id: encabezado.id }, select: { fechaCorte: true } });
    const base = descriptorModulo(encabezado.moduloCodigo);
    if (!base || !cargue) return { ok: false, message: "El cargue ya no existe." };
    const descriptor = await resolverDescriptorVigente(base, { clienteId: encabezado.clienteId, periodo: encabezado.periodo });
    const exigirDetalleTercero = descriptor.crucePorTercero.habilitado && descriptor.crucePorTercero.exigirBalanceConTerceros === true;
    const { candidatos, vigentes } = await cargarCandidatosBalanceCruce(encabezado.clienteId, exigirDetalleTercero);
    const sirven = balancesQueSirvenCruce(candidatos, encabezado.periodo, { exigirDetalleTercero, vigentes, fechaCorte: cargue.fechaCorte ?? null });
    const balance = sirven.find((b) => b.id === balanceId);
    if (!balance) return { ok: false, message: "Ese balance ya no sirve para este cruce (se abrió, otra versión lo reemplazó o no termina en la fecha de corte). Recarga la página." };

    const user = await getCurrentUser();
    await prisma.$transaction(async (tx) => {
      await exigirPeriodoAbierto(tx, encabezado, { operacion: OPERACION_BALANCE_CRUCE, enTransaccion: true });
      await guardarEleccionBalanceCruce(tx, {
        clienteId: encabezado.clienteId,
        moduloCodigo: encabezado.moduloCodigo,
        periodo: encabezado.periodo,
        balanceId,
        usuario: user ? { id: user.id, name: user.name } : null,
      });
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ESCOGIÓ EL BALANCE DEL CRUCE",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · balance #${balance.id} ${describirBalanceCruce(balance)} (${sirven.length} balances servían)`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    return { ok: true, message: `El cruce se concilia contra el balance ${describirBalanceCruce(balance)}.` };
  } catch (e) {
    const enFirme = await respuestaPeriodoEnFirme(e, { entidad: encabezado.nombreCliente });
    if (enFirme) return enFirme;
    return { ok: false, message: mensajeErrorBD("escogerBalanceCruceModulo", e) };
  }
}

// ============================================================
// CONCILIACIÓN EN FIRME: cerrar el cruce contable de un módulo bloquea, para ese
// período, las cuentas del balance que pertenecen al módulo (ver
// `src/lib/conciliacion/`). Cerrar y desbloquear lo hacen el senior o gerente
// ASIGNADO al cliente (permisos `conciliaciones:cerrar` / `conciliaciones:desbloquear`
// + asignación vigente; el Superadministrador pasa por alcance global). El estado
// vive en `conciliacion_modulo_cierre` + `cuenta_bloqueada_conciliacion`; los
// eventos, en `registros_auditoria`.
// ============================================================

/** Cierra la conciliación del módulo: crea (o reactiva) el cierre y bloquea las cuentas. */
export async function cerrarConciliacionModulo(input: {
  encabezadoId: number;
  /** Balance contra el que el usuario vio el cruce: si entretanto alguien escogió otro, no se cierra. */
  balanceId?: number;
}): Promise<ActionState> {
  const encabezadoId = Number(input?.encabezadoId);
  if (!Number.isSafeInteger(encabezadoId) || encabezadoId <= 0) return { ok: false, message: "Cargue inválido." };
  const balanceVisto = input?.balanceId == null ? null : Number(input.balanceId);

  try {
    // Cómo estaba el cargue al evaluarlo: el cierre lo vuelve a leer bajo candado y no cierra si una
    // carga o un borrado lo cambió entretanto (lo que se congela es lo que se evaluó).
    const firmaCargue = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId },
      select: { esOficial: true, filas: true, total: true, ultimaCarga: true },
    });
    const insumos = await cargarInsumosCruceModulo(encabezadoId);
    if (!insumos || !firmaCargue) return { ok: false, message: "El cargue ya no existe." };
    const { encabezado } = insumos;

    const authz = await autorizarCierreConciliacion("conciliaciones:cerrar", encabezado.clienteId);
    if (!authz.ok) return { ok: false, message: authz.message };

    const cruce = await construirCruceContableModulo(insumos);
    if (cruce.bloqueo) return { ok: false, message: `No se puede cerrar: ${cruce.bloqueo}` };
    if (!cruce.balanceEmparejado || !cruce.cruceContable) {
      return { ok: false, message: "No hay balance de comprobación confirmado para este período: no hay nada que cerrar." };
    }
    if (balanceVisto != null && balanceVisto !== cruce.balanceEmparejado.id) {
      return { ok: false, message: `El balance del cruce cambió: ahora es el ${cruce.balanceEmparejado.descripcion}. Recarga la página y revisa el cruce antes de cerrar.` };
    }
    // Donde el módulo lo exige (Cartera, CxP), el cruce por tercero también tiene que estar
    // conciliado: disponible y con marca en toda diferencia desde «Diferencia por tercero».
    // Las cuentas con que se calculó el cruce (las vigentes: un período en firme no se vuelve a cerrar).
    const descriptor = insumos.descriptor;
    const exigeTercero = descriptor?.crucePorTercero.habilitado === true && descriptor.crucePorTercero.exigidoParaCierre === true;
    const tercero = exigeTercero ? await cruceTerceroDeCargue(insumos, cruce) : null;
    // Alertas del archivo que exigen comentario (Inventarios; Cartera y CxP, sobre el auxiliar por
    // tercero y su cruce): las mismas que muestra Novedades.
    const validacionesTercero = descriptor?.crucePorTercero.detalleTercero
      ? await cargarValidacionesTercero(descriptor, encabezado.id, tercero?.resumen ?? null)
      : null;
    const alertasComentario = descriptor ? await alertasConComentarioDelCargue(descriptor, encabezado, { validacionesTercero }) : [];
    // Nómina: sin catálogo de conceptos suficiente ni declaración aprobada vigente no se cierra.
    const motivoCatalogo = descriptor?.nomina && insumos.encabezado.gruposNomina
      ? motivoCierreCatalogo(await estadoCatalogoDelArchivo({
          clienteId: encabezado.clienteId,
          agruparPor: insumos.encabezado.agruparPorNomina ?? AGRUPAR_POR_DEFECTO,
          conceptos: insumos.encabezado.gruposNomina.map((g) => g.codigo),
        }))
      : null;
    const evaluacion = evaluarCierreConciliacion(
      cruce.cruceContable,
      cruce.resumenMarcas,
      exigeTercero
        ? { exigido: true, estado: tercero?.estado ?? "sin_balance", mensaje: tercero?.mensaje ?? null, resumenMarcas: tercero?.resumenMarcas ?? null }
        : null,
      alertasComentario,
      motivoCatalogo ? [...cruce.bloqueosCierre, motivoCatalogo] : cruce.bloqueosCierre,
    );
    if (!evaluacion.ok) return { ok: false, message: `No se puede cerrar: ${evaluacion.motivo}` };

    const cuentasRussell = cuentasRussellDelCruce(cruce.cruceContable);
    // Alcance del cierre, igual en los seis módulos: lo que el módulo tiene configurado AHORA como
    // cuentas del prevalidador + sus cuentas propias (la cédula) + las que se agregaron solo para
    // esta conciliación (la cédula DEL PERÍODO). De esas cuentas queda en firme el saldo final.
    const cuentasRussell6 = descriptor
      ? alcanceDelCierre(cedulaDelCargue(descriptor, encabezado.moduloCodigo, insumos.catalogoPrevalidador, insumos.asignacionesPeriodo).cedula, cruce.cruceContable)
      : null;
    const evidenciaTercero = tercero?.resumen ? evidenciaCruceTercero(tercero.resumen, tercero.resumenMarcas) : null;
    // Copia de las cuentas (6 dígitos) o de los subgrupos (4) que concilia el módulo: mientras el
    // cierre esté en firme el cruce se sigue calculando con ellos aunque cambien en /config/prevalidador.
    const cuentasConciliacion = cuentasConciliacionDe(descriptor);
    const subgruposConciliacion = subgruposConciliacionDe(descriptor);
    // Activos fijos: con qué parejas activo → depreciación se presentó la cédula que se cierra.
    const paresDepreciacion = paresDepreciacionDe(descriptor);
    const balance = cruce.balanceEmparejado;
    const user = await getCurrentUser();
    const actor = user?.name ?? "Sistema";
    // COPIA CONGELADA: los insumos que se comparten entre meses o se leen en vivo, tal como el cruce
    // los EVALUÓ. Mientras el cierre esté en firme el cruce, el Consolidado y el Excel del período la
    // leen a ella, así que lo que se cambie desde otro mes ya no altera esta conciliación.
    const umbralDescuadre = descriptor?.crucePorTercero.habilitado
      ? tercero?.umbralDescuadre ?? (await getUmbralesAlertas()).tercero_diferencia
      : null;
    const copiaCongelada = construirCopiaCierre({
      origen: "cierre",
      tomadaEn: new Date(),
      encabezadoId: encabezado.id,
      moduloCodigo: encabezado.moduloCodigo,
      agruparPor: encabezado.agruparPorNomina ?? "codigo",
      consolidacion: {
        filas: insumos.consolidacionRows.map((r) => ({
          clasificador: r.clasificador,
          cuenta4: r.cuenta4,
          cuenta6: r.cuenta6 ?? "",
          agrupador: r.agrupador ?? "",
          descripcion: r.descripcion ?? null,
          grupo: r.grupo ?? null,
          subcuentaPuc: r.subcuentaPuc ?? null,
          cuentaCliente: r.cuentaCliente ?? "",
          soloPeriodo: r.soloPeriodo ?? false,
        })),
        filasPeriodo: insumos.asignacionesPeriodo,
      },
      catalogo: insumos.catalogoPrevalidador,
      nomina: descriptor?.nomina && insumos.nomina ? insumos.nomina : null,
      agrupadorasExcluidas: cruce.agrupadorasExcluidas ?? [],
      umbralDescuadre,
      // La tolerancia con que se decidió qué diferencias exigían marca (`cruce.cruceContable` existe).
      toleranciaCedula: cruce.toleranciaCedula ?? undefined,
      // Activos fijos: desde qué diferencia del detalle (con el neto cuadrado) se exigía marca.
      toleranciaDetalleActivos: cruce.toleranciaDetalleActivos ?? undefined,
      // Cartera y CxP: con cuántos días de vencimiento se midieron las obligaciones de Novedades.
      diasAlertaVencimiento: validacionesTercero?.obligacionesAntiguas?.dias,
    });

    const resultado = await transaccionSerializable(async (tx) => {
      // Mismo candado que congelar/homologar el balance del período: el detalle que
      // se congela aquí no puede cambiar mientras se calcula el snapshot.
      await tomarCandadoTransaccion(tx, `balance-oficial:${encabezado.clienteId}:${balance.periodo}`);
      await tomarCandadoTransaccion(tx, `conciliacion-cierre:${encabezado.clienteId}:${encabezado.moduloCodigo}:${encabezado.periodo}`);

      const existente = await tx.conciliacionModuloCierre.findUnique({
        where: { clienteId_moduloCodigo_periodo: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo } },
        select: { id: true, estado: true, cerradoPor: true, cerradoEn: true },
      });
      if (existente && existente.estado === ESTADO_CIERRE_FIRME) {
        return { ok: true as const, idempotente: true, cierreId: existente.id, cuentas: 0, cerradoPor: existente.cerradoPor };
      }

      // Detalle del balance conciliado (la fuente del cruce) + su detalle por tercero
      // ligado (mismas cuentas): el snapshot cubre ambos almacenes.
      const [detalle, terceroLigado] = await Promise.all([
        tx.balancePruebaDetalle.findMany({
          where: { encabezadoId: balance.id },
          select: { cuenta8: true, cuenta6Russell: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
        }),
        tx.balancePruebaEncabezado.findUnique({ where: { id: balance.id }, select: { loteId: true, estaCongelado: true } }),
      ]);
      if (!terceroLigado) {
        return { ok: false as const, message: "El balance del período ya no existe. Vuelve a abrir el cruce." };
      }
      // Desde el 18/Oct/2026 solo se concilia contra un balance CERRADO: si alguien lo abrió entre
      // el cruce que vio el usuario y este commit, no se cierra (bajo el candado `balance-oficial`,
      // el mismo que toman cerrar y abrir el balance).
      if (!terceroLigado.estaCongelado) {
        return { ok: false as const, message: "El balance del período se abrió mientras se cerraba la conciliación: ciérralo de nuevo en /balance y vuelve a abrir el cruce." };
      }
      // Además se releen bajo el candado el prevalidador y su huella (detalle, homologación,
      // catálogo y overrides) y se exige que sean los mismos que vio el usuario, con la
      // aprobación todavía vigente.
      const contextoActual = await cargarContextoPrevalidadorBalance(balance.id, tx);
      if (cruce.huellaBalance == null || contextoActual.huella !== cruce.huellaBalance || !contextoActual.revision.vigente) {
        return { ok: false as const, message: "El balance del período cambió mientras se cerraba la conciliación. Vuelve a abrir el cruce." };
      }
      // El cargue evaluado tampoco puede haber cambiado (otro archivo, otra versión o un borrado).
      const cargueActual = await tx.moduloDatoEncabezado.findUnique({
        where: { id: encabezado.id },
        select: { esOficial: true, filas: true, total: true, ultimaCarga: true },
      });
      if (
        !cargueActual
        || cargueActual.esOficial !== firmaCargue.esOficial
        || cargueActual.filas !== firmaCargue.filas
        || !cargueActual.total.equals(firmaCargue.total)
        || cargueActual.ultimaCarga.getTime() !== firmaCargue.ultimaCarga.getTime()
      ) {
        return { ok: false as const, message: "El cargue cambió mientras se cerraba la conciliación. Vuelve a abrir el cruce." };
      }
      const filasTercero = terceroLigado.loteId
        ? await tx.balanceTerceroDetalle.findMany({
            where: { encabezado: { loteId: terceroLigado.loteId } },
            select: { cuenta8: true, cuenta6Russell: true, saldoInicial: true, debitos: true, creditos: true, saldoFinal: true },
          })
        : [];
      const aFila = (f: { cuenta8: string; cuenta6Russell: string | null; saldoInicial: Prisma.Decimal; debitos: Prisma.Decimal; creditos: Prisma.Decimal; saldoFinal: Prisma.Decimal }) => ({
        cuenta8: f.cuenta8,
        cuenta6Russell: f.cuenta6Russell,
        saldoInicial: Number(f.saldoInicial),
        debitos: Number(f.debitos),
        creditos: Number(f.creditos),
        saldoFinal: Number(f.saldoFinal),
      });
      // El detalle principal manda (importes oficiales); el tercero solo aporta
      // cuentas que no estén ya en el principal.
      const bloqueadas = cuentasBloqueoDelModulo([...detalle.map(aFila), ...filasTercero.map(aFila)], cuentasRussell, cuentasRussell6);
      if (bloqueadas.length === 0) {
        return { ok: false as const, message: "Ninguna cuenta del balance está homologada a las cuentas del módulo: no hay nada que bloquear." };
      }

      const datosCierre = {
        balancePeriodo: balance.periodo,
        moduloDatoEncabezadoId: encabezado.id,
        balanceEncabezadoId: balance.id,
        cuentasRussell,
        cuentasRussell6: cuentasRussell6 ?? Prisma.DbNull,
        resumenCruceTercero: evidenciaTercero ? (evidenciaTercero as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        cuentasConciliacion: cuentasConciliacion ? (cuentasConciliacion as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        subgruposConciliacion: subgruposConciliacion ?? Prisma.DbNull,
        paresDepreciacion: paresDepreciacion ? (paresDepreciacion as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        copiaCongelada: copiaCongelada as unknown as Prisma.InputJsonValue,
        estado: ESTADO_CIERRE_FIRME,
        cerradoPorId: authz.userId,
        cerradoPor: actor,
        cerradoEn: new Date(),
        desbloqueadoPorId: null,
        desbloqueadoPor: null,
        desbloqueadoEn: null,
        justificacionDesbloqueo: null,
      };
      const cierre = existente
        ? await tx.conciliacionModuloCierre.update({ where: { id: existente.id }, data: datosCierre, select: { id: true } })
        : await tx.conciliacionModuloCierre.create({
            data: { clienteId: encabezado.clienteId, moduloCodigo: encabezado.moduloCodigo, periodo: encabezado.periodo, ...datosCierre },
            select: { id: true },
          });
      await tx.cuentaBloqueadaConciliacion.deleteMany({ where: { cierreId: cierre.id } });
      await tx.cuentaBloqueadaConciliacion.createMany({
        data: bloqueadas.map((b) => ({
          cierreId: cierre.id,
          clienteId: encabezado.clienteId,
          periodo: balance.periodo,
          cuenta: b.cuenta8,
          cuenta6Russell: b.cuenta6Russell,
          saldoInicial: new Prisma.Decimal(b.saldoInicial.toFixed(2)),
          debitos: new Prisma.Decimal(b.debitos.toFixed(2)),
          creditos: new Prisma.Decimal(b.creditos.toFixed(2)),
          saldoFinal: new Prisma.Decimal(b.saldoFinal.toFixed(2)),
          moduloCodigo: encabezado.moduloCodigo,
          moduloDatoEncabezadoId: encabezado.id,
        })),
      });
      return { ok: true as const, idempotente: false, cierreId: cierre.id, cuentas: bloqueadas.length, cerradoPor: actor };
    });
    if (!resultado.ok) return resultado;
    if (resultado.idempotente) {
      return { ok: true, message: `La conciliación ya estaba en firme (cerró ${resultado.cerradoPor}).` };
    }

    await logAudit({
      user: actor,
      action: "CERRÓ CONCILIACIÓN (EN FIRME)",
      entity: encabezado.nombreCliente,
      detail: `${encabezado.moduloCodigo} · ${encabezado.periodo} · cargue #${encabezado.id} · balance #${balance.id} ${balance.version} (${balance.periodo}) · ${resultado.cuentas} cuenta(s) bloqueada(s) · cuentas Russell ${(cuentasRussell6 ?? cuentasRussell).join(", ")}${evidenciaTercero ? ` · cruce por tercero: ${evidenciaTercero.terceros} tercero(s), ${evidenciaTercero.marcas.marcadas} marca(s), huella ${evidenciaTercero.huella.slice(0, 12)}` : ""} · copia congelada ${copiaCongelada.huella.slice(0, 12)}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    revalidatePath(`${rutaModulo(encabezado.moduloCodigo)}/${encabezado.id}`);
    revalidatePath(`/balance/${balance.id}`);
    revalidatePath("/balance");
    return { ok: true, message: `Conciliación en firme: quedó bloqueado el saldo final de ${resultado.cuentas} cuenta(s) del balance ${balance.periodo}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cerrarConciliacionModulo", e) };
  }
}

const DesbloquearSchema = z.object({
  cierreId: z.coerce.number().int().positive(),
  justificacion: z.string(),
});

/** Desbloquea una conciliación en firme (senior/gerente asignado), con justificación obligatoria. */
export async function desbloquearConciliacion(input: { cierreId: number; justificacion: string }): Promise<ActionState> {
  const parsed = DesbloquearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const validacion = validarJustificacionDesbloqueo(parsed.data.justificacion);
  if (!validacion.ok) return { ok: false, message: validacion.message };
  const { cierreId } = parsed.data;

  try {
    const cierre = await prisma.conciliacionModuloCierre.findUnique({
      where: { id: cierreId },
      select: { id: true, clienteId: true, moduloCodigo: true, periodo: true, balancePeriodo: true, balanceEncabezadoId: true, moduloDatoEncabezadoId: true, estado: true, cerradoPor: true },
    });
    if (!cierre) return { ok: false, message: "El cierre ya no existe." };

    const authz = await autorizarCierreConciliacion("conciliaciones:desbloquear", cierre.clienteId);
    if (!authz.ok) return { ok: false, message: authz.message };

    const user = await getCurrentUser();
    const actor = user?.name ?? "Sistema";
    const resultado = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `conciliacion-cierre:${cierre.clienteId}:${cierre.moduloCodigo}:${cierre.periodo}`);
      const actual = await tx.conciliacionModuloCierre.findUnique({ where: { id: cierreId }, select: { estado: true } });
      if (!actual) return { ok: false as const, message: "El cierre ya no existe." };
      if (actual.estado !== ESTADO_CIERRE_FIRME) return { ok: false as const, message: "La conciliación ya estaba desbloqueada." };
      const { count } = await tx.cuentaBloqueadaConciliacion.deleteMany({ where: { cierreId } });
      await tx.conciliacionModuloCierre.update({
        where: { id: cierreId },
        data: {
          estado: ESTADO_CIERRE_DESBLOQUEADO,
          desbloqueadoPorId: authz.userId,
          desbloqueadoPor: actor,
          desbloqueadoEn: new Date(),
          justificacionDesbloqueo: validacion.justificacion,
        },
      });
      return { ok: true as const, cuentas: count };
    });
    if (!resultado.ok) return resultado;

    const cliente = await prisma.client.findUnique({ where: { id: cierre.clienteId }, select: { name: true } });
    await logAudit({
      user: actor,
      action: "DESBLOQUEÓ CONCILIACIÓN",
      entity: cliente?.name ?? String(cierre.clienteId),
      detail: `${cierre.moduloCodigo} · ${cierre.periodo} · cargue #${cierre.moduloDatoEncabezadoId} · balance #${cierre.balanceEncabezadoId} (${cierre.balancePeriodo}) · ${resultado.cuentas} cuenta(s) liberada(s) · cerró ${cierre.cerradoPor} · Justificación: ${validacion.justificacion}`,
      clientId: cierre.clienteId,
    });
    revalidatePath(`${rutaModulo(cierre.moduloCodigo)}/${cierre.moduloDatoEncabezadoId}`);
    revalidatePath(`/balance/${cierre.balanceEncabezadoId}`);
    revalidatePath("/balance");
    return { ok: true, message: `Conciliación desbloqueada: ${resultado.cuentas} cuenta(s) liberada(s). La justificación quedó en la bitácora.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("desbloquearConciliacion", e) };
  }
}
