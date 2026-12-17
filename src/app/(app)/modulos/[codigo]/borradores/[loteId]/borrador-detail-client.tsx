"use client";

import { hayReporteConErrores, motivoReporteConErrores, type ReporteConErrores } from "@/lib/modulos/cartera/reporte-con-errores";
import { LeyendaAlertas } from "@/components/leyenda-alertas";
import type { CedulaConVariosNombres } from "@/lib/modulos/nomina/validaciones-nomina";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, Chip } from "@/components/ui";
import { Icon, IconoEnTexto } from "@/components/icons";
import { fmtContable } from "@/lib/format";
import type { FormatoManualBorrador } from "@/lib/modulos/formatos-manuales";
import { CasillaFormatoPropio } from "./casilla-formato-propio";
import { motivosNovedadFila, type ContextoNovedad, type ReglasNovedad } from "@/lib/modulos/motivos-novedad";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { useAvisoSalidaSinGuardar } from "@/lib/usar-aviso-salida";
import ComentarioAncla from "@/components/comentario-ancla";
import { BotonPantallaCompleta, CLASE_TARJETA, claseScrollTabla, propsRegionPantallaCompleta, usePantallaCompletaTabla } from "@/components/tabla-pantalla-completa";
import { esImputable } from "@/lib/modulos/promocion";
import { AYUDA_FILTRO_FILA, coincideGrupoDetalle, FILTRO_FILA, hayFiltrosDetalleModulo, type FiltrosDetalleModulo } from "@/lib/modulos/filtros-detalle-modulo";
import { alternarOrden, ordenarFilas, type OrdenTabla } from "@/lib/modulos/orden-tabla";
import { AYUDA_COMODIN } from "@/lib/filtro-comodin";
import { EncabezadoOrdenable } from "@/components/encabezado-ordenable";
import { esColumnaRangoVencimiento, soltarFiltrosYOrden, textoCeldaDetalle, tituloCeldaDetalle, valorColumnaDetalle, vistaColumnasDetalle } from "@/lib/modulos/celda-detalle-modulo";
import { controlSeccion, etiquetaRenglonNoSuma, etiquetaSinItems, explicacionSinItems, indiceColumnaValor, valorAlIncluir } from "@/lib/modulos/renglones-archivo";
import { grupoDeFila, type ResumenBorrador } from "@/lib/modulos/borrador-resumen";
import { ordenarGruposPorNombre } from "@/lib/modulos/orden-grupos";
import { rolDeAgruparPor, type AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";
import type { ReconciliacionModulo } from "@/lib/modulos/extraccion/transformar";
import { aplicarCambiosBorradorModulo, cambiarAgruparPorBorrador, cargarBorradorModulo, descartarBorradorModulo, filasBorradorModulo, filasGrupoCompletoBorrador } from "@/app/actions/modulos-datos";
import { NotasCargaModulo } from "../../notas-carga-modulo";
import { inflacionPorTotales } from "@/lib/modulos/fila-totalizadora";
import type { TotalReconocido } from "@/lib/modulos/total-reconocido";
import { ValidacionArchivo } from "../../validacion-archivo";
import type { EnfoqueFilas } from "@/lib/modulos/enfoque-filas";
import { EfectoCarga } from "@/components/efecto-carga";
import { SeleccionOculta } from "@/components/seleccion-oculta";
import type { GrupoNombrable, OpcionNombreClasificador } from "@/lib/modulos/nombre-clasificador";
import { NombreAgrupador } from "./nombre-agrupador";
import { avisosContenido, INFO_CONTENIDO_ARCHIVO, nombreLoQueResta, nombreLoQueSuma, type ContenidoConPrefijo, type SignoContenido } from "@/lib/modulos/ingresos/contenido-archivo";
import type { ContenidoActivos } from "@/lib/modulos/activos/contenido-archivo";
import { CorregirLecturaInventario } from "../../corregir-lectura-inventario";
import { CorregirLecturaButton } from "../../cargar-modulo-modal";
import type { RolModulo } from "../../editor-mapeo-modulo";
import type { EstadoAsistenciaInventario } from "@/lib/modulos/asistencia-inventario-estado";
import { mesActualColombia, motivoPeriodoFuturo, nombrePeriodo, rangoDelPeriodo } from "@/lib/fecha-cargue";
import { ConfirmacionFecha } from "@/components/confirmacion-fecha";
import { CampoMes } from "@/components/campo-mes";

export type FilaBorradorModulo = {
  filaNum: number;
  clasificador: string | null;
  valor: number;
  datos: Record<string, string | number | null>;
  tipoFila: string;
  omitida: boolean | null;
  /** Por qué el motor marcó la fila como subtotal (`total`), si aplica. */
  motivo?: string | null;
  /** Nómina agrupada por nombre o por cuenta: el grupo de la fila (no cambia al editar el código). */
  grupo?: string | null;
};
type Columna = { nombre: string; etiqueta: string; tipo: string; esValor?: boolean; familia?: { clave: string; etiqueta: string }; calculada?: { resultado: string; producto: [string, string] } };

const TITULO_DIFERENCIA = "Valor total menos cantidad × valor unitario, solo en los ítems que no cuadran («—» = cuadra). Ordena y filtra por el tamaño de la diferencia, sin importar el signo: «> 1000» deja las mayores de $1.000.";

/** Nómina: «Agrupar por» del borrador (código, nombre o cuenta del cliente). */
export type AgruparPorBorradorVm = {
  actual: AgruparPorNomina;
  etiqueta: string;
  /** Un anexo se agrupa como el cargue al que se suma: el selector no se cambia. */
  fija: boolean;
  opciones: { id: AgruparPorNomina; etiqueta: string; disponible: boolean; motivo: string | null }[];
};

/** `numero`: N.º del borrador (id de su lote), el que muestra el encabezado. */
type VersionHermanaBorradorModulo = { loteId: string; numero: number; version: number; archivoNombre: string; fecha: string };
/** Clave del bloque único de la lista plana (con «Ver solo novedades» o un filtro activo). */
const CLAVE_PLANO = "__plano__";
/** Tope de filas para «Expandir todo»: más que esto, la tabla (sin virtualizar) se vuelve lenta. */
const LIMITE_FILAS_EXPANDIR_TODO = 5_000;
/** Cuántos grupos se piden al servidor al mismo tiempo al expandir todo. */
const GRUPOS_A_LA_VEZ = 4;

function MenuVersionesBorradorModulo({
  moduloCodigo,
  loteId,
  hermanos,
}: {
  moduloCodigo: string;
  loteId: string;
  hermanos: VersionHermanaBorradorModulo[];
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAbierto((valor) => !valor)}
        aria-expanded={abierto}
        title="Versiones en borrador de este cliente y período"
        className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
      >
        <Icon name="log" size={12} />
        Versiones
        <span className="rounded-full bg-ink-100 px-1.5 text-[10px] font-semibold text-ink-600">{hermanos.length}</span>
        <Icon name="chev-d" size={11} />
      </button>
      {abierto && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setAbierto(false)} />
          <div className="absolute right-0 z-40 mt-1 w-[24rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border border-ink-200 bg-white shadow-lg">
            <div className="border-b border-ink-100 bg-ink-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              Borradores de este cliente y período
            </div>
            <div className="max-h-72 overflow-y-auto">
              {hermanos.map((hermano) => {
                const actual = hermano.loteId === loteId;
                return (
                  <div key={hermano.loteId} className={`flex items-center gap-2 border-b border-ink-50 px-3 py-2 last:border-0 ${actual ? "bg-blue-100" : "hover:bg-ink-50"}`}>
                    <span className="w-12 shrink-0">
                      {actual ? (
                        <Chip label={`v${hermano.version}`} tone="blue" />
                      ) : (
                        <Link href={`/modulos/${moduloCodigo.toLowerCase()}/borradores/${hermano.loteId}`} className="text-[12px] font-semibold text-blue-600 hover:underline">
                          v{hermano.version}
                        </Link>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] text-ink-700" title={hermano.archivoNombre}>{hermano.archivoNombre}</span>
                      <span className="block text-[10.5px] text-ink-400">N.º {hermano.numero} · {hermano.fecha}{actual ? " · estás aquí" : ""}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/** Las alertas de Inventarios y de Activos fijos no bloquean la carga, pero el comentario se exige al cerrar. */
const AVISO_COMENTARIO_CIERRE = "Al cerrar la conciliación se pedirá un comentario sobre esta alerta (en Novedades del cargue).";

export default function BorradorModuloClient({
  moduloCodigo,
  loteId,
  loteRowId,
  comentarios,
  cliente,
  periodoSugerido,
  columnas: columnasDelCargue,
  clasificadorRol,
  descripcionRol = null,
  noNegativos,
  reglasNovedad,
  productos,
  verificaciones,
  alertasConComentario = [],
  reporteConErrores = null,
  cedulasVariosNombres = [],
  resumen,
  agruparPor = null,
  reconciliacion,
  anexo,
  contenidoActivos,
  contenido = null,
  totalReconocido = null,
  sinNombre = [],
  prefijoAgrupador = null,
  opcionesNombre = [],
  version,
  hermanos,
  notasCliente = null,
  rolesAsistenciaInventario,
  asistenciaInventario,
  formatoManual = null,
  puedeGuardarFormatoPropio = false,
  correccionLectura = null,
}: {
  moduloCodigo: string;
  loteId: string;
  loteRowId: number;
  comentarios: Record<string, number>;
  cliente: string;
  periodoSugerido: string;
  columnas: Columna[];
  clasificadorRol: string;
  /** Columna con el NOMBRE del grupo cuando el clasificador es un código (Nómina). */
  descripcionRol?: string | null;
  noNegativos: string[];
  /** Reglas con que el servidor cuenta las novedades: con ellas cada fila dice cuál es la suya. */
  reglasNovedad: ReglasNovedad;
  productos: { resultado: string; cantidad: string; unitario: string }[];
  verificaciones: { id: string; texto: string }[];
  /** Alertas que, ya cargado, exigirán un comentario por tipo para cerrar la conciliación (Inventarios). */
  alertasConComentario?: string[];
  /** Cartera y CxP: documento repetido entre terceros o vencimiento imposible; bloquean aprobar. */
  reporteConErrores?: ReporteConErrores | null;
  /** Nómina: cédulas con más de un nombre de empleado; bloquean aprobar. */
  cedulasVariosNombres?: CedulaConVariosNombres[];
  /** Agregados del archivo COMPLETO, calculados en el servidor: las filas se piden por grupo. */
  resumen: ResumenBorrador;
  /**
   * Nómina: por qué se agrupan las filas («Agrupar por»: código, nombre o cuenta del cliente), las
   * opciones que el archivo trae y si se puede cambiar (un anexo se agrupa como su cargue).
   */
  agruparPor?: AgruparPorBorradorVm | null;
  reconciliacion: ReconciliacionModulo | null;
  /** Anexo declarado con «Agregar archivo»: a qué cargue se suma, su total y qué ítems repite. */
  anexo: { version: number; periodo: string; repetidos: string[]; vigente: boolean; totalActual: number } | null;
  /** Activos fijos: qué declaró el analista que trae este archivo (costo, depreciación o ambos). */
  contenidoActivos?: ContenidoActivos | null;
  /** Ingresos: qué declaró el analista que trae el archivo y qué se hizo con el signo. */
  contenido?: SignoContenido | null;
  /** En la carga se respondió «No trae total» y la lectura reconoció la fila que sí lo es. */
  totalReconocido?: TotalReconocido | null;
  /** Agrupadores a los que se les puede poner nombre: los que nombró el sistema y el único para todo el archivo. */
  sinNombre?: GrupoNombrable[];
  /** Ingresos con un solo tipo de documento: el nombre conserva su prefijo. */
  prefijoAgrupador?: ContenidoConPrefijo | null;
  /** Nombres que se ofrecen: los del cargue destino del anexo y los de la memoria del cliente. */
  opcionesNombre?: OpcionNombreClasificador[];
  version: number | null;
  hermanos: VersionHermanaBorradorModulo[];
  /** Notas de carga del cliente para este módulo (Administración › Perfiles de carga). */
  notasCliente?: string | null;
  /** Sólo se ofrece para un original INV de aplicativo; «Formato propio» conserva su flujo. */
  rolesAsistenciaInventario?: RolModulo[];
  asistenciaInventario?: { revision: number; estado: EstadoAsistenciaInventario };
  /** «Formato propio»: qué pasa con el formato propio del cliente al confirmar. `null` = no aplica. */
  formatoManual?: FormatoManualBorrador | null;
  /** Administrador: al confirmar puede guardar el formato propio nuevo o reemplazar su mapeo. */
  puedeGuardarFormatoPropio?: boolean;
  /** «Corregir lectura» (todos menos Inventarios): lo que la carga del módulo necesita. */
  correccionLectura?: Omit<ComponentProps<typeof CorregirLecturaButton>, "loteId" | "bloqueado"> | null;
}) {
  const router = useRouter();
  // «Guardar como formato propio de {cliente}», marcada por defecto (21/Oct/2026).
  const [guardarFormatoManual, setGuardarFormatoManual] = useState(true);
  const clasificadorEtiqueta = columnasDelCargue.find((c) => c.nombre === clasificadorRol)?.etiqueta ?? "Tipo";
  // Nómina, «Agrupar por»: los grupos se nombran por la dimensión elegida. Por nombre o por cuenta,
  // la columna que identifica al grupo es la de esa dimensión (y no la del código).
  const etiquetaGrupo = agruparPor?.etiqueta ?? clasificadorEtiqueta;
  const otraDimension = agruparPor != null && agruparPor.actual !== "codigo";
  const rolesGrupo = useMemo(
    () => (otraDimension && agruparPor
      ? { clasificador: rolDeAgruparPor(agruparPor.actual), descripcion: null }
      : { clasificador: clasificadorRol, descripcion: descripcionRol }),
    [agruparPor, clasificadorRol, descripcionRol, otraDimension],
  );
  const [cambiandoAgrupar, startCambioAgrupar] = useTransition();
  const columnasNumericas = columnasDelCargue.filter((c) => !c.familia && !c.calculada && (c.tipo === "numero" || c.tipo === "moneda")).map((c) => c.nombre);
  const rolValor = columnasDelCargue.find((c) => c.esValor)?.nombre;
  // Columnas vacías en todo el cargue y rangos que no suman: ocultas hasta que se pidan (las
  // decide el servidor, que es quien ve el archivo entero).
  const [verTodasColumnas, setVerTodasColumnas] = useState(false);
  // Cartera y CxP: «Ocultar rangos» deja el documento, sus días vencidos y su saldo sin desplazarse.
  const [ocultarRangos, setOcultarRangos] = useState(false);
  const { columnas, ocultas: columnasOcultas, rangos } = vistaColumnasDetalle({ todas: columnasDelCargue, visibles: resumen.columnasVisibles, ocultas: resumen.columnasOcultas, verTodas: verTodasColumnas, ocultarRangos });
  const idxValor = indiceColumnaValor(columnas);
  // Columnas con suma en el renglón de cada grupo y en el total general: el valor y los demás
  // importes del módulo (`sumasPorGrupo`: depreciación, rangos de vencimiento, devengos…).
  const columnasSumadas = useMemo(() => new Set(resumen.grupos.flatMap((g) => Object.keys(g.sumas))), [resumen.grupos]);
  // Desde dónde empiezan las cifras de la fila de grupo y del total: lo anterior es su rótulo.
  const idxCifras = idxValor < 1 ? idxValor : Math.min(idxValor, Math.max(1, columnas.findIndex((c) => c.esValor === true || columnasSumadas.has(c.nombre))));
  const [overrideOmit, setOverrideOmit] = useState<Record<number, boolean>>({});
  // Subtotal del archivo ↔ movimiento: rescatar un falso positivo («Incluir» en una fila
  // `total`) o marcar a mano uno que el motor no detectó («Marcar subtotal»).
  const [overrideTipo, setOverrideTipo] = useState<Record<number, "movimiento" | "total">>({});
  const [overrideClasif, setOverrideClasif] = useState<Record<number, string>>({});
  const [agrupadorManual, setAgrupadorManual] = useState("");
  const [periodo, setPeriodo] = useState(periodoSugerido);
  // Un período distinto del que se eligió al cargar se confirma antes de guardarlo (se guarda
  // QUÉ valor se confirmó: cambiarlo otra vez vuelve a preguntar) y nunca puede ser futuro.
  const [periodoConfirmado, setPeriodoConfirmado] = useState<string | null>(null);
  const [respuestas, setRespuestas] = useState<Record<string, { respuesta: "si" | "no" | "na"; nota?: string }>>({});
  const [observaciones, setObservaciones] = useState("");
  const [filtro, setFiltro] = useState<string | null>(null); // null = todos los grupos · o un clasificador
  // «Ver solo novedades» se enciende en el encabezado del detalle y se suma al grupo elegido en los chips.
  const [soloNovedades, setSoloNovedades] = useState(false);
  // «Fila N» tocada en una alerta: la tabla muestra solo esas filas del archivo, en su orden, hasta
  // que se vuelve a la tabla completa o se elige otro filtro.
  const [enfoque, setEnfoque] = useState<EnfoqueFilas | null>(null);
  const [filtrosColumnas, setFiltrosColumnas] = useState<FiltrosDetalleModulo>({});
  // Orden por columna: ordena los GRUPOS por su clasificador o su nombre (aquí, que la lista ya
  // está) y las filas de cada grupo (en el servidor: la página es una porción del grupo).
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const [guardando, startGuardar] = useTransition();
  const [cargando, startCargar] = useTransition();
  const [descartando, startDescartar] = useTransition();
  // Descartar el BORRADOR lo borra entero: se confirma en el mismo lugar, como en el de balance.
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  const { pantallaCompleta, alternar: alternarPantallaCompleta } = usePantallaCompletaTabla();
  const tablaRef = useRef<HTMLDivElement>(null);
  const regionTablaRef = useRef<HTMLDivElement>(null);
  // DETALLE BAJO DEMANDA: el archivo puede traer cientos de miles de filas, así que la tabla
  // abre agrupada y solo pide al servidor las filas del grupo que el usuario despliega.
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [filasPorGrupo, setFilasPorGrupo] = useState<Record<string, FilaBorradorModulo[]>>({});
  const [totalPorGrupo, setTotalPorGrupo] = useState<Record<string, number>>({});
  const [cargandoGrupos, setCargandoGrupos] = useState<Set<string>>(new Set());
  // Toda fila que llegó del servidor, aunque un filtro, el orden o el chip de un grupo hayan soltado
  // después su grupo. Los cambios sin guardar se calculan sobre ellas: si se tomaran solo de las
  // filas cargadas, el total de un grupo cerrado (y el general) volvería a la cifra guardada y no
  // descontaría lo que el usuario omitió (IGB, Activos fijos: 15240505 mostraba 646 M cerrado y
  // 217,9 M abierto). Se vacía al guardar o al descartar.
  const [filasVistas, setFilasVistas] = useState<Record<number, FilaBorradorModulo>>({});

  const filas = useMemo(() => Object.values(filasPorGrupo).flat(), [filasPorGrupo]);

  /** La fila con los cambios sin guardar aplicados. */
  const efectivaDe = useCallback(
    (f: FilaBorradorModulo) => {
      const clasificador = f.filaNum in overrideClasif ? (overrideClasif[f.filaNum] || null) : f.clasificador;
      const tipoFila = f.filaNum in overrideTipo ? overrideTipo[f.filaNum] : f.tipoFila;
      return {
        ...f,
        tipoFila,
        // La fila apartada que se incluye entra con su importe, igual que al guardar.
        valor: overrideTipo[f.filaNum] === "movimiento" ? valorAlIncluir(f, rolValor) : f.valor,
        // Un total nunca está «omitido»: al cambiar de tipo el tri-estado se limpia.
        omitida: f.filaNum in overrideTipo ? null : f.filaNum in overrideOmit ? overrideOmit[f.filaNum] : f.omitida,
        clasificador,
      };
    },
    [overrideOmit, overrideClasif, overrideTipo, rolValor],
  );
  const efectivas = useMemo(() => filas.map(efectivaDe), [filas, efectivaDe]);

  // Tipo/omisión ORIGINAL por fila: al aplicar en bloque, si el destino coincide con
  // el original se borra el override (no marca «cambios sin guardar» falsos).
  const vistas = useMemo(() => Object.values(filasVistas), [filasVistas]);
  const omitOriginal = useMemo(() => new Map(vistas.map((f) => [f.filaNum, f.omitida === true])), [vistas]);
  const tipoOriginal = useMemo(() => new Map(vistas.map((f) => [f.filaNum, f.tipoFila])), [vistas]);
  const clasifOriginal = useMemo(() => new Map(vistas.map((f) => [f.filaNum, f.clasificador ?? ""])), [vistas]);
  // Agrupadores ya presentes en el archivo (para el datalist de entrada manual).
  const agrupadoresExistentes = resumen.agrupadores;

  // Los controles del tipo de formato (Cartera y CxP) y el de subtotales se calculan en el
  // servidor sobre el archivo completo; con cambios sin guardar la pantalla avisa que se
  // recalculan al guardar, en vez de calcularlos sobre las pocas filas cargadas.
  const controlesFormato = resumen.controlesFormato;
  const control = resumen.control;

  const hayCambiosFilas = Object.keys(overrideOmit).length + Object.keys(overrideClasif).length + Object.keys(overrideTipo).length > 0;
  const periodoCambiado = periodo !== periodoSugerido;
  const periodoValido = /^\d{4}-\d{2}$/.test(periodo);
  const errorPeriodo = periodoValido && anexo?.vigente !== true ? motivoPeriodoFuturo(periodo) : null;
  const periodoSinConfirmar = periodoCambiado && periodoValido && !errorPeriodo && periodoConfirmado !== periodo;
  const hayCambios = hayCambiosFilas || periodoCambiado;
  const asistenciaSinResolver = asistenciaInventario != null && asistenciaInventario.estado !== "borrador_preparado";
  useAvisoSalidaSinGuardar(hayCambios, "Tienes cambios sin guardar en el borrador: pulsa «Guardar cambios» o «Descartar cambios» antes de salir.");
  // MISMA regla que la promoción, llamando a la misma función: lo que el usuario aprueba
  // aquí tiene que ser exactamente lo que se carga. Duplicar el criterio ya se pagó una vez
  // —una fila cuyo importe vive en un balde de vencimiento cuenta para la carga pero no
  // contaba aquí, así que el borrador mostraba un total y se promovía otro.
  const esImputableFila = useCallback(
    (f: FilaBorradorModulo) => esImputable({ tipoFila: f.tipoFila, omitida: f.omitida ?? null, valor: f.valor, datos: f.datos } as Parameters<typeof esImputable>[0], columnasNumericas),
    [columnasNumericas],
  );
  const enCero = (f: FilaBorradorModulo) => f.tipoFila === "movimiento" && f.omitida !== true && !esImputableFila(f);

  // Los totales salen del resumen del servidor (todo el archivo) y se corrigen con el EFECTO de
  // lo que el usuario cambió y aún no guardó, esté o no cargado hoy el grupo de la fila.
  const delta = useMemo(() => {
    const porGrupo = new Map<string, { items: number; subtotal: number }>();
    // Omitidas sin guardar por grupo (+ las que se omiten, − las que se vuelven a incluir).
    const omitidasPorGrupo = new Map<string, number>();
    let items = 0;
    let subtotal = 0;
    const cambiadas = new Set([...Object.keys(overrideOmit), ...Object.keys(overrideClasif), ...Object.keys(overrideTipo)].map(Number));
    for (const filaNum of cambiadas) {
      const f = filasVistas[filaNum];
      if (!f) continue;
      const efectiva = efectivaDe(f);
      const antes = esImputableFila(f);
      const ahora = esImputableFila(efectiva);
      // Agrupando por nombre o por cuenta («Agrupar por»), cambiar el código no mueve la fila de grupo.
      const grupoAntes = grupoDeFila(f);
      const grupoAhora = grupoDeFila(efectiva);
      if (f.omitida === true) omitidasPorGrupo.set(grupoAntes, (omitidasPorGrupo.get(grupoAntes) ?? 0) - 1);
      if (efectiva.omitida === true) omitidasPorGrupo.set(grupoAhora, (omitidasPorGrupo.get(grupoAhora) ?? 0) + 1);
      if (antes === ahora && grupoAntes === grupoAhora) continue;
      const ajustar = (g: string, di: number, ds: number) => {
        const previo = porGrupo.get(g) ?? { items: 0, subtotal: 0 };
        porGrupo.set(g, { items: previo.items + di, subtotal: previo.subtotal + ds });
      };
      if (antes) { items -= 1; subtotal -= f.valor; ajustar(grupoAntes, -1, -f.valor); }
      if (ahora) { items += 1; subtotal += efectiva.valor; ajustar(grupoAhora, 1, efectiva.valor); }
    }
    return { items, subtotal, porGrupo, omitidasPorGrupo };
  }, [efectivaDe, esImputableFila, filasVistas, overrideClasif, overrideOmit, overrideTipo]);

  const totalItems = resumen.imputables + delta.items;
  const total = Math.round((resumen.total + delta.subtotal) * 100) / 100;
  // Por nombre: códigos de menor a mayor, textos en orden alfabético.
  const consolidado = ordenarGruposPorNombre(resumen.grupos
    .map((g) => {
      const d = delta.porGrupo.get(g.clasificador) ?? { items: 0, subtotal: 0 };
      return { clasificador: g.clasificador, total: Math.round((g.subtotal + d.subtotal) * 100) / 100, filas: g.items + d.items };
    })
    .filter((g) => g.filas > 0));

  const toggleOmit = (f: (typeof efectivas)[number]) => setOverrideOmit((p) => ({ ...p, [f.filaNum]: f.omitida !== true }));
  const setTipo = (filaNum: number, tipo: "movimiento" | "total") =>
    setOverrideTipo((p) => {
      const next = { ...p };
      if ((tipoOriginal.get(filaNum) ?? "movimiento") === tipo) delete next[filaNum]; else next[filaNum] = tipo;
      return next;
    });

  // Selección múltiple + acciones EN BLOQUE (asignar agrupador u omitir/incluir varias filas
  // a la vez). Escribe los mismos overrides que las acciones por fila.
  const toggleSel = (filaNum: number) =>
    setSeleccion((prev) => {
      const n = new Set(prev);
      if (n.has(filaNum)) n.delete(filaNum); else n.add(filaNum);
      return n;
    });
  const limpiarSeleccion = () => setSeleccion(new Set());
  // Asigna a mano un agrupador (clasificador) a todas las filas seleccionadas.
  const asignarAgrupadorSeleccion = () => {
    const valor = agrupadorManual.trim();
    if (!valor || seleccion.size === 0) return;
    setOverrideClasif((p) => {
      const next = { ...p };
      for (const fn of seleccion) { if ((clasifOriginal.get(fn) ?? "") === valor) delete next[fn]; else next[fn] = valor; }
      return next;
    });
    setAgrupadorManual("");
    limpiarSeleccion();
  };
  const omitirSeleccion = (omitida: boolean) =>
    setOverrideOmit((p) => {
      const next = { ...p };
      for (const fn of seleccion) { if ((omitOriginal.get(fn) ?? false) === omitida) delete next[fn]; else next[fn] = omitida; }
      return next;
    });
  // Marca como SUBTOTAL del archivo (control) las filas seleccionadas que sean movimiento.
  const marcarSubtotalSeleccion = () => {
    for (const fn of seleccion) if ((tipoOriginal.get(fn) ?? "movimiento") !== "agrupadora") setTipo(fn, "total");
    limpiarSeleccion();
  };

  // Novedades del archivo COMPLETO (negativos, descuadres de cantidad × unitario, alertas de
  // costo, filas que parecen el gran total y subtotales que no cuadran): las calcula el servidor
  // al abrir. `alertasCosto` es null en los módulos que no las calculan.
  const { negativos, descuadres, totalizadoras } = resumen;
  const totalesRepetidos = Math.max(0, ...totalizadoras.map((t) => t.repetidas));
  const alertasCosto = (resumen.alertasCosto ?? []).filter((a) => a.referencias > 0);
  const resumenValidacion = { items: totalItems, sumaMovimientos: total };
  // Los negativos piden comentario al cerrar: «Valores negativos» en Inventarios, «Activos con costo o
  // neto negativo» en Activos fijos (un costo negativo del borrador lo dispara en el cargue).
  const negativosPidenComentario = alertasConComentario.includes("valores_negativos") || alertasConComentario.includes("activos_negativos");
  const filasConNovedad = useMemo(() => new Set(resumen.novedades), [resumen.novedades]);
  // Las que deja ver el botón «Ver solo novedades»: las del grupo elegido en los chips, o todas.
  const novedadesDelFiltro = filtro === null ? filasConNovedad.size : resumen.grupos.find((g) => g.clasificador === filtro)?.novedades ?? 0;
  // Cada fila con novedad dice cuál es y en qué campo: en la columna «Novedad» mientras se ven las
  // novedades o las filas buscadas desde una alerta, y siempre en el resaltado de la celda y al
  // pasar el cursor por la fila.
  const verMotivos = soloNovedades || enfoque != null;
  const anchoFila = columnas.length + 3 + (verMotivos ? 1 : 0);
  const contextoNovedad = useMemo<ContextoNovedad>(() => {
    const etiquetas = new Map(columnasDelCargue.map((c) => [c.nombre, c.etiqueta]));
    return {
      reglas: reglasNovedad,
      etiqueta: (rol) => etiquetas.get(rol) ?? rol,
      rolValor: rolValor ?? null,
      totalizadoras: new Map(resumen.totalizadoras.map((t) => [t.filaNum, { resto: t.resto }])),
      control: resumen.control,
    };
  }, [columnasDelCargue, reglasNovedad, rolValor, resumen.totalizadoras, resumen.control]);
  const verifCompletas = verificaciones.every((v) => respuestas[v.id]);
  const setResp = (id: string, respuesta: "si" | "no" | "na") => setRespuestas((p) => ({ ...p, [id]: { ...p[id], respuesta } }));
  const setNota = (id: string, nota: string) => setRespuestas((p) => ({ ...p, [id]: { respuesta: p[id]?.respuesta ?? "na", nota } }));

  const guardar = () => {
    if (periodoCambiado && errorPeriodo) { notifyError(errorPeriodo); return; }
    if (periodoSinConfirmar) { notifyError("Confirma el período antes de guardar."); return; }
    startGuardar(async () => {
      const m = new Map<number, { filaNum: number; omitida?: boolean; clasificador?: string; tipoFila?: string }>();
      for (const [fn, o] of Object.entries(overrideOmit)) m.set(+fn, { ...(m.get(+fn) ?? { filaNum: +fn }), filaNum: +fn, omitida: o });
      for (const [fn, c] of Object.entries(overrideClasif)) m.set(+fn, { ...(m.get(+fn) ?? { filaNum: +fn }), filaNum: +fn, clasificador: c });
      for (const [fn, t] of Object.entries(overrideTipo)) m.set(+fn, { ...(m.get(+fn) ?? { filaNum: +fn }), filaNum: +fn, tipoFila: t });
      const r = await aplicarCambiosBorradorModulo(loteId, [...m.values()], periodo);
      if (r.ok) {
        notifySuccess(r.message ?? "Cambios guardados.");
        setOverrideOmit({});
        setOverrideClasif({});
        setOverrideTipo({});
        // Las filas cargadas traen el estado de ANTES de guardar: se sueltan y los grupos abiertos se
        // vuelven a pedir. Si no, una fila omitida y guardada se veía otra vez incluida y omitirla de
        // nuevo la descontaba dos veces del total.
        setFilasVistas({});
        // Sin `filasVistas` no hay original para las marcadas que no se vuelvan a pedir.
        setSeleccion(new Set());
        setFilasPorGrupo({});
        setTotalPorGrupo({});
        for (const g of abiertos) void cargarGrupo(g);
        router.refresh();
      } else notifyError(r.message ?? "No se pudieron guardar los cambios.");
    });
  };

  // Nómina: cambiar «Agrupar por» reagrupa el borrador y es lo que tendrá el cargue al confirmarse.
  // Con cambios sin guardar no se cambia: la página se vuelve a armar y se perderían.
  const cambiarAgrupacion = (destino: AgruparPorNomina) => {
    if (!agruparPor || destino === agruparPor.actual) return;
    if (hayCambios) { notifyError("Guarda o descarta los cambios antes de cambiar la agrupación."); return; }
    startCambioAgrupar(async () => {
      const r = await cambiarAgruparPorBorrador({ loteId, agruparPor: destino });
      if (!r.ok) { notifyError(r.message ?? "No se pudo cambiar la agrupación."); return; }
      notifySuccess(r.message ?? "Agrupación cambiada.");
      setFiltro(null);
      router.refresh();
    });
  };

  // Reporte con errores (Cartera y CxP): no se aprueba; se corrige el archivo y se vuelve a cargar.
  const motivoReporte = motivoReporteConErrores(reporteConErrores);
  const confirmar = () => {
    if (asistenciaSinResolver) { notifyError("Hay una lectura pendiente de resolver. Abre «Corregir lectura», revisa su resultado y aplica la propuesta antes de confirmar."); return; }
    if (hayCambios) { notifyError("Guarda o descarta los cambios antes de confirmar."); return; }
    if (!periodoValido) { notifyError("Indica el período (AAAA-MM)."); return; }
    if (errorPeriodo) { notifyError(errorPeriodo); return; }
    if (!verifCompletas) { notifyError("Responde todas las verificaciones antes de cargar."); return; }
    if (motivoReporte) { notifyError(motivoReporte); return; }
    startCargar(async () => {
      const fd = new FormData();
      fd.set("loteId", loteId);
      fd.set("periodo", periodo);
      fd.set("observaciones", observaciones);
      fd.set("verificaciones", JSON.stringify(respuestas));
      if (moduloCodigo === "INV" && asistenciaInventario && asistenciaInventario.revision > 0) fd.set("revisionAsistenciaEsperada", String(asistenciaInventario.revision));
      if (puedeGuardarFormatoPropio && formatoManual && (formatoManual.estado === "nuevo" || formatoManual.estado === "reemplaza")) {
        fd.set("guardarFormatoManual", guardarFormatoManual ? "1" : "0");
      }
      const r = await cargarBorradorModulo(undefined, fd);
      if (r.ok) { notifySuccess(r.message ?? "Cargado."); router.push(`/modulos/${moduloCodigo.toLowerCase()}`); }
      else notifyError(r.message ?? "No se pudo cargar.");
    });
  };

  const descartar = () =>
    startDescartar(async () => {
      const r = await descartarBorradorModulo(loteId);
      if (r.ok) { notifySuccess("Borrador descartado."); router.push(`/modulos/${moduloCodigo.toLowerCase()}/borradores`); }
      else notifyError(r.message ?? "No se pudo descartar.");
    });
  // Deshace lo que no se ha guardado (filas y período), sin tocar el borrador.
  const descartarCambios = () => {
    setOverrideOmit({});
    setOverrideTipo({});
    setOverrideClasif({});
    setPeriodo(periodoSugerido);
    setPeriodoConfirmado(null);
  };

  // Saldo efectivo, rangos de vencimiento y fechas: ver `celda-detalle-modulo.ts`.
  const celda = (f: FilaBorradorModulo, col: Columna) => textoCeldaDetalle(valorColumnaDetalle(f, col), col);
  const esNum = (t: string) => t === "moneda" || t === "numero";
  const hayFiltrosColumnas = hayFiltrosDetalleModulo(filtrosColumnas);
  const [verEstructura, setVerEstructura] = useState(false);
  const renglonesEstructura = resumen.renglonesEstructura;
  // Con «Ver solo novedades», un filtro o una fila buscada desde una alerta, la tabla deja de agrupar:
  // muestra de una vez SOLO lo que coincide, de todos los grupos (o del elegido en los chips), y el
  // orden por columna se aplica a todo junto. Sin ellos, sigue agrupada.
  const modoPlano = soloNovedades || hayFiltrosColumnas || enfoque != null;
  // Cada filtro u orden nuevo invalida lo que estaba en camino: una respuesta vieja no pisa la nueva.
  const generacion = useRef(0);

  // Filtrar es cosa del servidor: al cambiar un filtro se suelta lo cargado y los grupos se
  // vuelven a abrir a demanda, ya filtrados. Cualquier filtro nuevo deja atrás la fila buscada;
  // reordenar no (`conservarEnfoque`). La selección NO se suelta: se filtra para encontrar una fila
  // más y sumarla, y las acciones en bloque toman el original de `filasVistas`, que la conserva.
  const reiniciarDetalle = (conservarEnfoque = false) => {
    generacion.current += 1;
    setFilasPorGrupo({});
    setTotalPorGrupo({});
    setAbiertos(new Set());
    if (!conservarEnfoque) setEnfoque(null);
    tablaRef.current?.scrollTo({ top: 0 });
  };

  // «Fila N» en una alerta: la tabla pasa a mostrar solo esas filas, sin el grupo de los chips, los
  // filtros ni las novedades (podrían esconderla), y se lleva a la vista.
  const verFilas = (destino: EnfoqueFilas) => {
    setSoloNovedades(false);
    setFiltrosColumnas({});
    setFiltro(null);
    reiniciarDetalle();
    setEnfoque(destino);
    regionTablaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /** Trae del servidor una página de filas del grupo (la primera al abrirlo), o de la lista plana. */
  const cargarGrupo = useCallback(
    async (clasificador: string, desde = 0) => {
      const solicitud = generacion.current;
      setCargandoGrupos((prev) => new Set(prev).add(clasificador));
      try {
        const plano = clasificador === CLAVE_PLANO;
        // Las filas buscadas desde una alerta mandan sobre el grupo, los filtros y las novedades.
        const buscadas = plano ? enfoque : null;
        const r = await filasBorradorModulo({
          loteId,
          // La lista plana respeta el grupo elegido en los chips de arriba, si hay uno.
          clasificador: plano ? (buscadas ? null : filtro) : clasificador,
          todos: plano,
          desde,
          verEstructura,
          filtros: !buscadas && hayFiltrosDetalleModulo(filtrosColumnas) ? filtrosColumnas : undefined,
          soloNovedades: !buscadas && soloNovedades ? resumen.novedades : undefined,
          enfoque: buscadas ? { filas: buscadas.filas, desde: buscadas.desde, hasta: buscadas.hasta } : undefined,
          orden,
        });
        if (solicitud !== generacion.current) return;
        if (!r.ok) { notifyError(r.message ?? "No se pudo traer el detalle."); return; }
        setFilasPorGrupo((prev) => ({ ...prev, [clasificador]: desde > 0 ? [...(prev[clasificador] ?? []), ...r.filas] : r.filas }));
        setTotalPorGrupo((prev) => ({ ...prev, [clasificador]: r.total }));
        setFilasVistas((prev) => {
          const n = { ...prev };
          for (const f of r.filas) n[f.filaNum] = f;
          return n;
        });
      } finally {
        setCargandoGrupos((prev) => { const n = new Set(prev); n.delete(clasificador); return n; });
      }
    },
    [enfoque, filtro, filtrosColumnas, loteId, orden, resumen.novedades, soloNovedades, verEstructura],
  );

  // La lista plana se pide sola al entrar en ella y cada vez que cambia el filtro o el orden; la
  // espera corta deja terminar de escribir en un filtro antes de recorrer el archivo.
  const planoCargado = filasPorGrupo[CLAVE_PLANO] != null;
  const planoEnCamino = cargandoGrupos.has(CLAVE_PLANO);
  useEffect(() => {
    if (!modoPlano || planoCargado || planoEnCamino) return;
    const espera = setTimeout(() => void cargarGrupo(CLAVE_PLANO), 300);
    return () => clearTimeout(espera);
  }, [modoPlano, planoCargado, planoEnCamino, cargarGrupo]);

  // La fila buscada desde una alerta se trae a la vista UNA vez, cuando llega: «Ver más filas» o
  // reordenar no vuelven a mover la tabla.
  const filasPlano = filasPorGrupo[CLAVE_PLANO];
  const enfoqueMostrado = useRef<EnfoqueFilas | null>(null);
  useEffect(() => {
    if (enfoque?.destacada == null || !filasPlano || enfoqueMostrado.current === enfoque) return;
    enfoqueMostrado.current = enfoque;
    tablaRef.current?.querySelector(`tr[data-fila="${enfoque.destacada}"]`)?.scrollIntoView({ block: "center" });
  }, [enfoque, filasPlano]);

  /** Un clic en el encabezado reordena: las filas ya traídas se piden de nuevo, ya ordenadas. */
  // La diferencia se mira de mayor a menor: su primer clic ya ordena así.
  const primeraDireccion = (columna: string) => (columnasDelCargue.some((c) => c.nombre === columna && c.calculada) ? "desc" as const : "asc" as const);
  const ordenarPor = (columna: string) => {
    setOrden((actual) => alternarOrden(actual, columna, primeraDireccion(columna)));
    reiniciarDetalle(true);
  };
  const alternarRangos = () => {
    if (!ocultarRangos) {
      // Un filtro o un orden sobre un rango escondido se suelta: no seguiría recortando a ciegas.
      const soltar = soltarFiltrosYOrden(filtrosColumnas, orden, new Set(columnasDelCargue.filter(esColumnaRangoVencimiento).map((c) => c.nombre)));
      if (soltar.filtros !== filtrosColumnas || soltar.orden !== orden) {
        setFiltrosColumnas(soltar.filtros);
        setOrden(soltar.orden);
        reiniciarDetalle(soltar.filtros === filtrosColumnas);
      }
    }
    setOcultarRangos((v) => !v);
  };

  const alternarGrupo = (clasificador: string) => {
    setAbiertos((prev) => {
      const n = new Set(prev);
      if (n.has(clasificador)) n.delete(clasificador);
      else {
        n.add(clasificador);
        if (!filasPorGrupo[clasificador]) void cargarGrupo(clasificador);
      }
      return n;
    });
  };

  // La tabla muestra SIEMPRE los grupos; las filas de cada uno llegan al abrirlo.
  const gruposVista = useMemo(() => {
    // Lista plana: un solo bloque, siempre abierto y sin renglón de grupo.
    if (modoPlano) {
      return [{
        clasificador: CLAVE_PLANO,
        descripcion: null,
        motivoSinItems: null,
        items: 0,
        omitidas: 0,
        omitidasSinGuardar: 0,
        subtotal: 0,
        sumas: {} as Record<string, number>,
        declarado: null,
        filasDelArchivo: totalPorGrupo[CLAVE_PLANO] ?? 0,
        novedades: 0,
        cargadas: filasPorGrupo[CLAVE_PLANO] ?? null,
        totalFiltrado: totalPorGrupo[CLAVE_PLANO] ?? null,
        abierto: true,
        cargando: cargandoGrupos.has(CLAVE_PLANO),
      }];
    }
    const base = resumen.grupos
      .filter((g) => filtro === null || g.clasificador === filtro)
      .filter((g) => (verEstructura ? g.filas + g.estructura : g.filas) > 0)
      // Los filtros del clasificador y de su nombre recortan la LISTA de grupos; los de las demás
      // columnas solo recortan las filas de cada grupo, que llegan al abrirlo.
      .filter((g) => coincideGrupoDetalle(g, rolesGrupo, filtrosColumnas));
    // La LISTA de grupos se ordena por las dos columnas que la identifican: el clasificador y su
    // nombre. Por las demás columnas se ordenan las filas dentro de cada grupo, no los grupos.
    const ordenados = ordenarFilas(
      base,
      orden && (orden.columna === rolesGrupo.clasificador || orden.columna === rolesGrupo.descripcion) ? orden : null,
      (g, columna) => (columna === rolesGrupo.descripcion ? g.descripcion ?? g.clasificador : g.clasificador),
      () => false,
    );
    return ordenados.map((g) => {
      const d = delta.porGrupo.get(g.clasificador) ?? { items: 0, subtotal: 0 };
      return {
        clasificador: g.clasificador,
        descripcion: g.descripcion,
        // Con ítems rescatados a mano el grupo deja de estar en cero: el aviso desaparece solo.
        motivoSinItems: g.items + d.items === 0 ? g.motivoSinItems : null,
        items: g.items + d.items,
        omitidas: g.omitidas + (delta.omitidasPorGrupo.get(g.clasificador) ?? 0),
        omitidasSinGuardar: delta.omitidasPorGrupo.get(g.clasificador) ?? 0,
        subtotal: Math.round((g.subtotal + d.subtotal) * 100) / 100,
        sumas: g.sumas,
        declarado: g.declarado,
        filasDelArchivo: verEstructura ? g.filas + g.estructura : g.filas,
        novedades: g.novedades,
        cargadas: filasPorGrupo[g.clasificador] ?? null,
        totalFiltrado: totalPorGrupo[g.clasificador] ?? null,
        abierto: abiertos.has(g.clasificador),
        cargando: cargandoGrupos.has(g.clasificador),
      };
    });
  }, [abiertos, cargandoGrupos, rolesGrupo, delta.porGrupo, delta.omitidasPorGrupo, filasPorGrupo, filtro, filtrosColumnas, modoPlano, orden, resumen.grupos, totalPorGrupo, verEstructura]);

  // Solo las de los grupos abiertos: un grupo cerrado conserva sus filas traídas, pero no se ven.
  const filasVisibles = gruposVista.reduce((n, g) => n + (g.abierto ? g.cargadas?.length ?? 0 : 0), 0);
  const filasDelArchivoVisibles = gruposVista.reduce((n, g) => n + (g.totalFiltrado ?? g.filasDelArchivo), 0);

  // «Expandir todo» abre los grupos a la vista y pide sus filas al servidor, de a pocos a la vez.
  // Con más filas que el tope no se ofrece: pintarlas todas congelaría la pestaña (una nómina trae
  // decenas de miles); ahí se abren los grupos que hagan falta, o se filtra.
  const puedeExpandirTodo = !modoPlano && filasDelArchivoVisibles <= LIMITE_FILAS_EXPANDIR_TODO;
  const algunGrupoCerrado = !modoPlano && gruposVista.some((g) => !g.abierto);
  const algunGrupoAbierto = !modoPlano && gruposVista.some((g) => g.abierto);
  const expandirTodo = async () => {
    if (!puedeExpandirTodo) return;
    const claves = gruposVista.map((g) => g.clasificador);
    setAbiertos(new Set(claves));
    const pendientes = claves.filter((k) => !filasPorGrupo[k] && !cargandoGrupos.has(k));
    // Un filtro o un orden nuevo a mitad de camino deja de pedir los grupos que faltaban.
    const solicitud = generacion.current;
    let siguiente = 0;
    const trabajador = async () => {
      while (siguiente < pendientes.length && solicitud === generacion.current) await cargarGrupo(pendientes[siguiente++]);
    };
    await Promise.all(Array.from({ length: Math.min(GRUPOS_A_LA_VEZ, pendientes.length) }, trabajador));
  };
  // Las filas ya traídas se conservan: volver a abrir un grupo no las pide de nuevo.
  const contraerTodo = () => setAbiertos(new Set());

  // Seleccionables = filas CARGADAS de los grupos ABIERTOS que NO están «en cero» (esas no se pueden
  // reclasificar): «Seleccionar todo lo visible» no toca filas de grupos cerrados.
  const idsSeleccionablesVista = gruposVista
    .flatMap((g) => (g.abierto ? g.cargadas ?? [] : []).map((f) => efectivas.find((e) => e.filaNum === f.filaNum) ?? f))
    .filter((f) => !(f.tipoFila !== "agrupadora" && enCero(f)))
    .map((f) => f.filaNum);
  const todasVistaSeleccionadas = idsSeleccionablesVista.length > 0 && idsSeleccionablesVista.every((id) => seleccion.has(id));
  const alternarTodasVista = () =>
    setSeleccion((prev) => {
      const n = new Set(prev);
      if (todasVistaSeleccionadas) for (const id of idsSeleccionablesVista) n.delete(id);
      else for (const id of idsSeleccionablesVista) n.add(id);
      return n;
    });

  // La casilla del renglón de un grupo lo marca ENTERO, abierto o cerrado y aunque tenga más filas
  // que una página: trae del servidor todas sus filas una vez (quedan en `filasVistas`, para
  // descontarlas del total al omitirlas). Lo traído vale para el resumen con que se pidió: al
  // guardar o al cambiar «Agrupar por» llega otro y se vuelve a pedir.
  const [gruposCompletos, setGruposCompletos] = useState<{ fuente: ResumenBorrador; ids: Record<string, number[]> }>({ fuente: resumen, ids: {} });
  const idsDeGrupo = gruposCompletos.fuente === resumen ? gruposCompletos.ids : {};
  const [marcandoGrupos, setMarcandoGrupos] = useState<Set<string>>(new Set());
  const seleccionablesDe = (lista: readonly FilaBorradorModulo[]) =>
    lista.map(efectivaDe).filter((f) => !(f.tipoFila !== "agrupadora" && enCero(f))).map((f) => f.filaNum);
  const estadoCasillaGrupo = (clasificador: string): "todo" | "parte" | "nada" => {
    const ids = idsDeGrupo[clasificador];
    if (!ids || ids.length === 0) return "nada";
    const marcadas = ids.filter((id) => seleccion.has(id)).length;
    return marcadas === 0 ? "nada" : marcadas === ids.length ? "todo" : "parte";
  };
  const alternarSeleccionGrupo = async (clasificador: string) => {
    const conocidos = idsDeGrupo[clasificador];
    if (conocidos && estadoCasillaGrupo(clasificador) === "todo") {
      setSeleccion((prev) => { const n = new Set(prev); for (const id of conocidos) n.delete(id); return n; });
      return;
    }
    let ids = conocidos;
    if (!ids) {
      setMarcandoGrupos((prev) => new Set(prev).add(clasificador));
      try {
        const r = await filasGrupoCompletoBorrador({ loteId, clasificador, verEstructura });
        if (!r.ok) { notifyError(r.message ?? "No se pudo traer el grupo."); return; }
        setFilasVistas((prev) => {
          const n = { ...prev };
          // Lo ya visto se conserva: puede traer el estado que la pantalla está mostrando.
          for (const f of r.filas) if (!n[f.filaNum]) n[f.filaNum] = f;
          return n;
        });
        ids = seleccionablesDe(r.filas);
        const guardados = ids;
        setGruposCompletos((prev) => ({ fuente: resumen, ids: { ...(prev.fuente === resumen ? prev.ids : {}), [clasificador]: guardados } }));
      } finally {
        setMarcandoGrupos((prev) => { const n = new Set(prev); n.delete(clasificador); return n; });
      }
    }
    if (ids.length === 0) { notifyError("Este grupo no tiene filas que se puedan marcar: todas vienen en cero."); return; }
    const marcar = ids;
    setSeleccion((prev) => { const n = new Set(prev); for (const id of marcar) n.add(id); return n; });
  };

  // Acciones en bloque sobre las filas seleccionadas. Se arma una vez y se pinta arriba de la
  // tabla o, en pantalla completa, dentro de la vista (si no, quedaría detrás de ella).
  // Marcadas que el último filtro dejó fuera de lo traído: siguen en la selección.
  const seleccionOculta = seleccion.size === 0 ? 0 : Math.max(0, seleccion.size - new Set(filas.filter((f) => seleccion.has(f.filaNum)).map((f) => f.filaNum)).size);
  const barraSeleccion = seleccion.size > 0 ? (
    <div className={`flex flex-wrap items-center gap-2 bg-navy-700 px-3 py-2 text-[12px] text-white ${pantallaCompleta ? "shrink-0 border-b border-navy-600" : "rounded-md border border-navy-600 shadow-lg"}`}>
      <span className="font-semibold">{seleccion.size} seleccionada{seleccion.size === 1 ? "" : "s"}</span>
      <SeleccionOculta ocultas={seleccionOculta} className="text-navy-100" />
      <span className="text-navy-500">·</span>
      <span className="text-navy-100">Agrupador:</span>
      <input
        list="agrupadores-borrador"
        value={agrupadorManual}
        onChange={(e) => setAgrupadorManual(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") asignarAgrupadorSeleccion(); }}
        placeholder={`Escribe el ${clasificadorEtiqueta.toLowerCase()}…`}
        className="w-full min-w-0 rounded border border-navy-500 sm:w-auto sm:min-w-[12rem] bg-white px-2 py-1 text-[12px] text-ink-800 placeholder:text-ink-400 outline-none"
      />
      <datalist id="agrupadores-borrador">
        {agrupadoresExistentes.map((a) => <option key={a} value={a} />)}
      </datalist>
      <button type="button" disabled={!agrupadorManual.trim()} onClick={asignarAgrupadorSeleccion} className="rounded border border-navy-500 bg-navy-600 px-2 py-1 font-semibold hover:bg-navy-500 disabled:opacity-60">Asignar</button>
      <span className="ml-1 text-navy-500">·</span>
      <button type="button" onClick={() => omitirSeleccion(true)} className="rounded border border-navy-500 bg-navy-600 px-2 py-1 font-semibold hover:bg-navy-500">Omitir</button>
      <button type="button" onClick={() => omitirSeleccion(false)} className="rounded border border-navy-500 bg-navy-600 px-2 py-1 font-semibold hover:bg-navy-500">Incluir</button>
      <button type="button" onClick={marcarSubtotalSeleccion} title="Tratar las filas seleccionadas como totales del archivo: no se cargan y se usan como control" className="rounded border border-navy-500 bg-navy-600 px-2 py-1 font-semibold hover:bg-navy-500">Marcar total</button>
      <button type="button" onClick={limpiarSeleccion} className="ml-auto rounded border border-navy-500 px-2 py-1 font-medium hover:bg-navy-600">Limpiar selección</button>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
        <span className="min-w-0 break-words text-ink-600">Cliente: <span className="font-semibold text-ink-800">{cliente}</span> · {totalItems.toLocaleString("es-CO")} filas imputables de {resumen.totalFilas.toLocaleString("es-CO")} · total <span className="font-semibold">{fmtContable(total)}</span></span>
        <span className="flex flex-wrap items-center gap-2">
          {hayCambios && <span className="text-[11.5px] font-medium text-warn-700">Tienes cambios sin guardar.</span>}
          {rolesAsistenciaInventario && <CorregirLecturaInventario loteId={loteId} periodo={periodo} roles={rolesAsistenciaInventario} bloqueado={hayCambios || cargando || guardando || descartando} />}
          {correccionLectura && <CorregirLecturaButton {...correccionLectura} loteId={loteId} bloqueado={hayCambios || cargando || guardando || descartando} />}
          {version && <Chip label={`Borrador v${version}`} tone="blue" />}
          {hermanos.length > 1 && <MenuVersionesBorradorModulo moduloCodigo={moduloCodigo} loteId={loteId} hermanos={hermanos} />}
        </span>
      </div>

      <LeyendaAlertas />
      {notasCliente && <NotasCargaModulo notas={notasCliente} />}
      {asistenciaSinResolver && <p role="status" className="rounded-md border border-err-300 bg-err-100 px-3 py-2.5 text-[12px] leading-relaxed text-err-700"><EfectoCarga efecto="bloquea" />Hay una lectura pendiente de resolver. El borrador actual se conserva; abre «Corregir lectura» para revisar y aplicar la propuesta antes de confirmar la carga.</p>}

      {/* Novedades: validación automática + checklist de verificación (arriba para que se vea siempre) */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Novedades de la carga</div>

        {reconciliacion && reconciliacion.filasOmitidasArriba > 0 && (
          <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[12px] text-info-700">
            <EfectoCarga efecto="informativa" />
            <span className="font-semibold"><IconoEnTexto name="info" />{reconciliacion.filasOmitidasArriba} fila(s) con valor se excluyeron al leer (posible fila de datos por encima del inicio detectado).</span>
            {reconciliacion.muestra.length > 0 && (
              <span className="ml-1">{reconciliacion.filasOmitidasArriba === 1 ? "Fila" : "Filas"} del Excel: {reconciliacion.muestra.map((f) => `${f.filaNum} (${fmtContable(f.valor)})`).join(", ")}{reconciliacion.filasOmitidasArriba > reconciliacion.muestra.length ? "…" : ""}.</span>
            )}
            <span className="ml-1">Revisa el archivo o el perfil de carga en Administración › Perfiles de carga.</span>
          </div>
        )}

        {anexo && (
          <div className={`rounded-md border px-3 py-2 text-[12px] ${anexo.repetidos.length > 0 ? "border-info-500 bg-info-100 text-info-700" : "border-navy-600 bg-blue-50 text-navy-800"}`}>
            <span className="font-semibold">
              {anexo.vigente
                ? `→ Este archivo se AGREGARÁ a la v${anexo.version} de ${anexo.periodo}.`
                : `→ El cargue al que ibas a agregarlo (v${anexo.version} de ${anexo.periodo}) ya no es el vigente.`}
            </span>
            {!anexo.vigente ? (
              <span className="ml-1">Al confirmar se creará una versión nueva en vez de agregarse.</span>
            ) : anexo.repetidos.length > 0 && (contenidoActivos === "costo" || contenidoActivos === "depreciacion") ? (
              /* Activos fijos: el reporte de depreciación lista los MISMOS bienes que el de activos.
                 Repetir las placas es lo esperado, no una re-subida: no se pinta como duplicado. */
              <span className="ml-1">
                {anexo.repetidos.length} ítem(s) ya están en esa versión, que es lo esperado: el reporte de
                {contenidoActivos === "depreciacion" ? " depreciación " : " activos "}
                lista los mismos bienes. Se suma como el otro lado del cargue.
              </span>
            ) : anexo.repetidos.length > 0 ? (
              <span className="ml-1">
                <EfectoCarga efecto="informativa" />
                <IconoEnTexto name="info" />{anexo.repetidos.length} ítem(s) del archivo YA están en esa versión y quedarían duplicados:{" "}
                {anexo.repetidos.slice(0, 6).map((k) => k.trim() || "(sin referencia)").join(", ")}
                {anexo.repetidos.length > 6 ? "…" : ""}. Si el archivo es una re-subida y no una adición, descarta este
                borrador y cárgalo con «Cargar {moduloCodigo === "INV" ? "inventarios" : "el módulo"}», que crea una versión nueva.
              </span>
            ) : (
              <span className="ml-1">No repite ningún ítem ya cargado: se suma limpio a lo que existe.</span>
            )}
            {anexo.vigente && (
              <span className="mt-1 block tabular-nums">
                Total del cargue al confirmar: v{anexo.version} {fmtContable(anexo.totalActual)} + este archivo {fmtContable(total)} ={" "}
                <span className="font-semibold">{fmtContable(Math.round((anexo.totalActual + total) * 100) / 100)}</span>
              </span>
            )}
          </div>
        )}
        {contenido && (
          <div className="flex flex-col gap-1 rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-[12px] text-blue-800">
            <span>
              <span className="font-semibold">Contenido declarado:</span> {INFO_CONTENIDO_ARCHIVO[contenido.contenido].rotulo}
              {contenido.ventas ? ` · ${nombreLoQueSuma(contenido.contenido)} en ${contenido.ventas}` : ""}
              {contenido.declarado ? ` · ${nombreLoQueResta(contenido.contenido)} en ${contenido.declarado}` : ""}.
            </span>
            {avisosContenido(contenido).map((a) => (
              <span key={a.texto} className={a.tono === "aviso" ? "font-medium text-info-700" : undefined}>
                {a.tono === "aviso" && <EfectoCarga efecto="informativa" />}
                {a.texto}
              </span>
            ))}
          </div>
        )}
        {totalizadoras.length > 0 && (
          <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[12px] text-info-700">
            <EfectoCarga efecto="informativa" />
            <span className="font-semibold">
              <IconoEnTexto name="info" />{totalizadoras.length === 1 ? "Hay 1 fila que parece el TOTAL del archivo" : `Hay ${totalizadoras.length} filas que parecen el TOTAL del archivo`}, no un ítem.
            </span>
            <span className="ml-1">
              {totalizadoras.length === 1 ? "Fila del Excel: " : "Filas del Excel: "}
              {totalizadoras.slice(0, 4).map((t) => `${t.filaNum} (${fmtContable(t.valor)} ≈ suma de las demás, ${fmtContable(t.resto)})`).join(", ")}
              {totalizadoras.length > 4 ? "…" : ""}.
            </span>
            <span className="ml-1">
              {totalesRepetidos > 1
                ? `El mismo total viene ${totalesRepetidos} veces y se está sumando: si es el gran total del ERP, omite todas con «Omitir» o el módulo quedará ${inflacionPorTotales(totalesRepetidos)}.`
                : `Se está sumando al total: si es el gran total del ERP, omítela con «Omitir» o el módulo quedará ${inflacionPorTotales(1)}.`}
            </span>
          </div>
        )}
        <ValidacionArchivo control={control} resumen={resumenValidacion} controlesFormato={controlesFormato} totalReconocido={totalReconocido} onVerFilas={verFilas} />
        {hayCambiosFilas && (
          <div className="rounded-md border border-warn-500 bg-warn-100 px-3 py-1.5 text-[11.5px] text-warn-700">
            Los controles del archivo y las novedades se calcularon sobre lo guardado: guarda los cambios para recalcularlos.
          </div>
        )}
        {negativos.length > 0 && (
          <div className={`rounded-md border px-3 py-2 text-[12px] ${negativosPidenComentario ? "border-warn-500 bg-warn-100 text-warn-700" : "border-info-500 bg-info-100 text-info-700"}`}>
            <EfectoCarga efecto={negativosPidenComentario ? "cierre" : "informativa"} />
            <span className="font-semibold"><IconoEnTexto name="warn" />{resumen.negativosFilas} ítem(s) con existencias o costos negativos.</span>
            <span className="ml-1">{resumen.negativosFilas === 1 ? "Fila" : "Filas"} del Excel: {[...new Set(negativos.slice(0, 8).map((n) => `${n.filaNum} (${n.etiqueta})`))].join(", ")}{resumen.negativosFilas > 8 ? "…" : ""}.</span>
            {negativosPidenComentario && <span className="ml-1">{AVISO_COMENTARIO_CIERRE}</span>}
          </div>
        )}
        {/* Solo el aviso: los ítems se ven, se ordenan y se filtran en el detalle (columna Diferencia). */}
        {descuadres.length > 0 && (
          <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[12px] text-info-700">
            <EfectoCarga efecto="informativa" />
            <span className="font-semibold"><IconoEnTexto name="info" />{resumen.descuadresFilas} ítem(s) donde el valor total no cuadra con cantidad × valor unitario.</span>
            <span className="ml-1">Se ven en el detalle con «Ver solo novedades»; la columna Diferencia los ordena.</span>
          </div>
        )}
        {alertasCosto.map((a) => (
          <div key={a.tipo} className={`rounded-md border px-3 py-2 text-[12px] ${alertasConComentario.includes(a.tipo) ? "border-warn-500 bg-warn-100 text-warn-700" : "border-info-500 bg-info-100 text-info-700"}`}>
            <EfectoCarga efecto={alertasConComentario.includes(a.tipo) ? "cierre" : "informativa"} />
            <span className="font-semibold">
              <IconoEnTexto name="warn" />{a.referencias} {a.referencias === 1 ? "referencia" : "referencias"} · {a.etiqueta.toLowerCase()}
              {a.valorTotal !== 0 ? ` (valor total ${fmtContable(a.valorTotal)})` : ""}.
            </span>
            <span className="ml-1">{a.referencias === 1 && a.filas.length === 1 ? "Fila" : "Filas"} del Excel: {a.filas.join(", ")}{a.referencias > a.filas.length ? "…" : ""}.</span>
            {alertasConComentario.includes(a.tipo) && <span className="ml-1">{AVISO_COMENTARIO_CIERRE}</span>}
          </div>
        ))}
        {negativos.length === 0 && descuadres.length === 0 && alertasCosto.length === 0 && totalizadoras.length === 0 && (noNegativos.length > 0 || productos.length > 0) && (
          <div className="rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12px] text-ok-700">
            <IconoEnTexto name="check" />{resumen.alertasCosto ? "Sin negativos, descuadres de valor ni alertas de costo en los movimientos." : "Sin negativos ni descuadres de valor en los movimientos."}
          </div>
        )}

        {reporteConErrores && hayReporteConErrores(reporteConErrores) && <ReporteConErroresAviso reporte={reporteConErrores} />}
        {reporteConErrores && reporteConErrores.vencimientosImposibles.cantidad > 0 && (
          <VencimientosImposiblesAviso v={reporteConErrores.vencimientosImposibles} />
        )}
        {cedulasVariosNombres.length > 0 && <CedulasVariosNombresAviso cedulas={cedulasVariosNombres} />}

        {verificaciones.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-600">
              Verificaciones obligatorias
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${verifCompletas ? "border-ok-500 bg-ok-100 text-ok-700" : "border-warn-500 bg-warn-100 text-warn-700"}`}>
              {verificaciones.filter((v) => respuestas[v.id]).length}/{verificaciones.length} respondidas
            </span>
          </div>
        )}
        {verificaciones.map((v) => {
          const r = respuestas[v.id]?.respuesta;
          const pendiente = !r;
          return (
            <div
              key={v.id}
              className={`flex flex-col gap-1.5 rounded-md border px-3 py-2.5 ${pendiente ? "border-warn-500 bg-warn-100" : "border-ok-300 bg-ok-100"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[12.5px] ${pendiente ? "font-medium text-ink-800" : "text-ink-700"}`}>{v.texto}</span>
                {pendiente ? (
                  <span className="rounded-full border border-warn-500 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warn-700">
                    Pendiente · requerido
                  </span>
                ) : (
                  <span className="rounded-full border border-ok-500 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ok-700">
                    <IconoEnTexto name="check" />Respondida
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(["si", "no", "na"] as const).map((op) => (
                  <button key={op} type="button" onClick={() => setResp(v.id, op)}
                    className={`rounded-md border px-2.5 py-1 text-[11.5px] font-semibold ${
                      r === op
                        ? "border-navy-600 bg-navy-700 text-white"
                        : pendiente
                          ? "border-warn-500 bg-white text-warn-800 hover:bg-warn-100"
                          : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"
                    }`}>
                    {op === "si" ? "Sí" : op === "no" ? "No" : "No aplica"}
                  </button>
                ))}
                <input value={respuestas[v.id]?.nota ?? ""} onChange={(e) => setNota(v.id, e.target.value)} placeholder="Observación (opcional)"
                  className="min-w-[10rem] flex-1 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] text-ink-700 outline-none focus:border-blue-400" />
              </div>
            </div>
          );
        })}

        <label className="flex flex-col gap-1 border-t border-ink-100 pt-2.5">
          <span className="text-[11px] font-medium text-ink-600">Observaciones generales (opcional)</span>
          <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2}
            className="rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400" />
        </label>
        {!verifCompletas && verificaciones.length > 0 && (
          <div className="flex flex-wrap items-start gap-2 rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-[11.5px] font-medium text-warn-700 sm:items-center">
            <EfectoCarga efecto="responder" />
            <span className="shrink-0"><Icon name="warn" size={14} /></span>
            Responde todas las verificaciones (Sí / No / No aplica) para poder confirmar la carga.
          </div>
        )}
      </Card>

      {/* Consolidado por clasificador (previsualización) — también filtra la tabla */}
      <Card className="p-4">
        {agruparPor && (
          <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-ink-100 pb-3 text-[11.5px]">
            <span className="font-medium text-ink-600">Agrupar por:</span>
            <div role="radiogroup" aria-label="Agrupar los conceptos del borrador por" className="flex flex-wrap gap-1.5">
              {agruparPor.opciones.map((o) => {
                const activa = o.id === agruparPor.actual;
                const bloqueo = agruparPor.fija
                  ? "Este archivo se suma a un cargue existente: se agrupa como ese cargue."
                  : !o.disponible ? o.motivo : null;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={activa}
                    disabled={!activa && (bloqueo != null || cambiandoAgrupar)}
                    onClick={() => cambiarAgrupacion(o.id)}
                    title={activa ? "Agrupación de este borrador" : bloqueo ?? undefined}
                    className={`rounded-full border px-2.5 py-1 font-semibold ${activa ? "border-navy-700 bg-navy-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"} disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    {o.etiqueta}
                  </button>
                );
              })}
            </div>
            <span className="text-ink-400">
              {cambiandoAgrupar ? "Reagrupando…" : "Así quedará el Consolidado al confirmar la carga; después también se puede cambiar."}
            </span>
          </div>
        )}
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
          {agruparPor ? `Consolidado por ${etiquetaGrupo.toLocaleLowerCase("es")}` : "Consolidado por clasificador"} · toca para filtrar
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setFiltro(null); reiniciarDetalle(); }}
            className={`rounded-md border px-3 py-1.5 text-[12px] ${filtro === null ? "border-navy-600 bg-blue-50 font-semibold text-navy-800" : "border-ink-150 bg-ink-50 text-ink-700 hover:bg-ink-100"}`}>
            Todos <span className="text-ink-400">({totalItems.toLocaleString("es-CO")})</span>
          </button>
          {consolidado.map((c) => {
            const activo = filtro === c.clasificador;
            return (
              <button key={c.clasificador} type="button" onClick={() => { setFiltro((f) => (f === c.clasificador ? null : c.clasificador)); reiniciarDetalle(); }}
                className={`max-w-full break-words rounded-md border px-3 py-1.5 text-left text-[12px] ${activo ? "border-navy-600 bg-blue-50 font-semibold" : "border-ink-150 bg-ink-50 hover:bg-ink-100"}`}>
                <span className="font-medium text-ink-700">{c.clasificador}</span>{" "}
                <span className="font-semibold text-ink-900">{fmtContable(c.total)}</span>{" "}
                <span className="text-ink-400">({c.filas})</span>
              </button>
            );
          })}
        </div>
        <NombreAgrupador
          loteId={loteId}
          grupos={sinNombre}
          opciones={opcionesNombre}
          prefijo={prefijoAgrupador}
          clasificadorEtiqueta={clasificadorEtiqueta}
          anexo={anexo}
          bloqueado={hayCambios}
        />
      </Card>

      {/* Barra de acciones EN BLOQUE (visible al seleccionar filas); en pantalla completa va dentro de la vista. */}
      {!pantallaCompleta && barraSeleccion}

      {/* Tabla del borrador: región propia (no `<Card>`) para poder ocupar el viewport en pantalla completa. */}
      <div ref={regionTablaRef} role="region" aria-label="Detalle en borrador" {...propsRegionPantallaCompleta(pantallaCompleta, `${CLASE_TARJETA} scroll-mt-4`)}>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink-100 bg-ink-50 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-500">
            <span className="font-semibold uppercase tracking-wider">Detalle en borrador (crudo del archivo)</span>
            <span>
              <span className="font-semibold text-ink-700">{filasVisibles.toLocaleString("es-CO")}</span>
              {` de ${filasDelArchivoVisibles.toLocaleString("es-CO")} filas`}
              {enfoque
                ? " · en el orden del archivo, sin agrupar"
                : modoPlano
                  ? " que coinciden · todas juntas, sin agrupar"
                  : algunGrupoCerrado ? " · abre un grupo para ver su detalle" : ""}
            </span>
            {!modoPlano && gruposVista.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void expandirTodo()}
                  disabled={!puedeExpandirTodo || !algunGrupoCerrado}
                  title={puedeExpandirTodo
                    ? "Abre todos los grupos a la vista con sus filas"
                    : `Son ${filasDelArchivoVisibles.toLocaleString("es-CO")} filas: abrirlas todas a la vez volvería lenta la tabla (hasta ${LIMITE_FILAS_EXPANDIR_TODO.toLocaleString("es-CO")}). Abre los grupos que necesites, elige uno en los chips o usa un filtro.`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium normal-case tracking-normal text-ink-600 hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Icon name="chev-d" size={12} />Expandir todo
                </button>
                <button
                  type="button"
                  onClick={contraerTodo}
                  disabled={!algunGrupoAbierto}
                  title="Cierra todos los grupos"
                  className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium normal-case tracking-normal text-ink-600 hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Icon name="chev-r" size={12} />Contraer todo
                </button>
              </span>
            )}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {/* Filtro de la tabla, aparte de los chips de grupo: se suma al grupo elegido. */}
            {filasConNovedad.size > 0 && (
              <button
                type="button"
                aria-pressed={soloNovedades}
                onClick={() => { setSoloNovedades((v) => !v); reiniciarDetalle(); }}
                title={soloNovedades
                  ? "Vuelve a la tabla completa"
                  : `Muestra solo las filas con novedad${filtro !== null ? ` de ${filtro}` : ", de todos los grupos juntos"}, con su motivo`}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1.5 text-[12px] font-semibold ${soloNovedades ? "border-err-700 bg-err-700 text-white" : "border-err-500 bg-err-100 text-err-700 hover:bg-err-200"}`}
              >
                <IconoEnTexto name="warn" />
                {soloNovedades ? "Viendo solo novedades" : "Ver solo novedades"} ({novedadesDelFiltro.toLocaleString("es-CO")})
                {soloNovedades && <span aria-hidden className="ml-0.5">×</span>}
              </button>
            )}
            {hayFiltrosColumnas && (
              <button
                type="button"
                onClick={() => { setFiltrosColumnas({}); reiniciarDetalle(); }}
                className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
              >
                Limpiar filtros
              </button>
            )}
            {renglonesEstructura > 0 && (
              <button
                type="button"
                onClick={() => { setVerEstructura((v) => !v); reiniciarDetalle(); }}
                title="Renglones de cuenta, filas de porcentajes y pies del reporte: no suman al total"
                className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
              >
                {verEstructura ? "Ocultar renglones de cuenta" : `Mostrar renglones de cuenta del archivo (${renglonesEstructura})`}
              </button>
            )}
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
            {columnasOcultas.length > 0 && (
              <button
                type="button"
                onClick={() => setVerTodasColumnas((v) => !v)}
                title={verTodasColumnas ? "Oculta las columnas sin datos y los rangos que no suman al saldo" : `Ocultas: ${columnasOcultas.map((c) => c.etiqueta).join(", ")}`}
                className="rounded-md border border-ink-200 bg-white px-2 py-1 text-[11px] font-medium text-ink-600 hover:bg-ink-50"
              >
                {verTodasColumnas ? "Ocultar columnas sin datos" : `Mostrar todas las columnas (${columnasOcultas.length} ocultas)`}
              </button>
            )}
            {hayCambios && <span className="text-[11px] font-medium text-warn-700">Guarda para incluir tus cambios</span>}
            <a
              href={`/modulos/${moduloCodigo.toLowerCase()}/borradores/${loteId}/export`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-ok-200 bg-ok-100 px-2.5 py-1.5 text-[12px] font-semibold text-ok-700 hover:bg-ok-200"
              title={hayCambios ? "El Excel exporta lo GUARDADO. Guarda tus cambios para que salgan reflejados." : "Exporta a Excel el detalle y el consolidado del borrador"}
            >
              <Icon name="download" size={13} /> Exportar a Excel
            </a>
            <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternarPantallaCompleta} />
          </div>
        </div>
        {/* Filas buscadas desde una alerta: qué se está viendo y cómo volver a la tabla completa. */}
        {enfoque && (
          <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-navy-600 bg-blue-50 px-3 py-2 text-[12px] text-navy-800">
            <span>
              Viendo: <span className="font-semibold">{enfoque.etiqueta}</span>
              {enfoque.destacada != null && <span className="text-navy-700"> · la fila {enfoque.destacada} va resaltada en la columna «Fila Excel»</span>}.
            </span>
            <button
              type="button"
              onClick={() => reiniciarDetalle()}
              className="ml-auto rounded-md border border-navy-600 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-navy-800 hover:bg-blue-100"
            >
              Volver a la tabla completa
            </button>
          </div>
        )}
        {/* En pantalla completa los chips de «Consolidado por clasificador» quedan detrás: aquí se ve
            el grupo filtrado, para no leer una tabla recortada sin saberlo. */}
        {pantallaCompleta && filtro !== null && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-ink-100 bg-white px-3 py-2 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-md border border-navy-700 bg-blue-50 px-2 py-1 font-semibold text-navy-800">
              {etiquetaGrupo}: {filtro}
              <button type="button" onClick={() => { setFiltro(null); reiniciarDetalle(); }} aria-label="Quitar el filtro por grupo" title="Quitar el filtro por grupo" className="text-navy-500 hover:text-err-700">×</button>
            </span>
          </div>
        )}
        {pantallaCompleta && barraSeleccion}
        <div ref={tablaRef} className={claseScrollTabla(pantallaCompleta, "max-h-[70vh]")}>
          <table className="tabla-encabezado-fijo tabla-encabezado-doble w-full text-[12px]">
            <thead className="bg-ink-50 text-left text-ink-500">
              <tr>
                <th className="w-8 px-2.5 py-2 text-center">
                  <input type="checkbox" checked={todasVistaSeleccionadas} onChange={alternarTodasVista} title="Seleccionar todo lo visible" className="cursor-pointer align-middle" />
                </th>
                <th className="px-2.5 py-2 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th>
                {verMotivos && <th className="px-2.5 py-2 font-semibold">Novedad</th>}
                {columnas.map((c) => (
                  <th key={c.nombre} title={c.calculada ? TITULO_DIFERENCIA : undefined} className={`px-2.5 py-2 font-semibold ${esNum(c.tipo) ? "text-right" : ""}`}>
                    <EncabezadoOrdenable etiqueta={c.etiqueta} columna={c.nombre} orden={orden} onOrdenar={ordenarPor} numerica={esNum(c.tipo)} primera={primeraDireccion(c.nombre)} />
                  </th>
                ))}
                <th className="px-2.5 py-2 text-center font-semibold">Acciones</th>
              </tr>
              <tr className="bg-ink-50">
                <th className="px-2.5 pb-2" />
                <th className="px-1.5 pb-2 font-normal">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={filtrosColumnas[FILTRO_FILA] ?? ""}
                    onChange={(e) => { setFiltrosColumnas((actuales) => ({ ...actuales, [FILTRO_FILA]: e.target.value })); reiniciarDetalle(); }}
                    aria-label="Filtrar por la fila del archivo"
                    placeholder="Fila…"
                    title={AYUDA_FILTRO_FILA}
                    className="w-20 rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none"
                  />
                </th>
                {verMotivos && <th className="px-2.5 pb-2" />}
                {columnas.map((c) => (
                  <th key={c.nombre} className="px-1.5 pb-2 font-normal">
                    <input
                      type="text"
                      value={filtrosColumnas[c.nombre] ?? ""}
                      onChange={(e) => { setFiltrosColumnas((actuales) => ({ ...actuales, [c.nombre]: e.target.value })); reiniciarDetalle(); }}
                      aria-label={`Filtrar la columna ${c.etiqueta}`}
                      placeholder={esNum(c.tipo) ? "> < = …" : "Filtrar…"}
                      title={c.calculada ? TITULO_DIFERENCIA : esNum(c.tipo) ? undefined : AYUDA_COMODIN}
                      className={`w-full min-w-[80px] rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-700 placeholder:text-ink-300 focus:border-blue-400 focus:outline-none ${esNum(c.tipo) ? "text-right" : ""}`}
                    />
                  </th>
                ))}
                <th className="px-2.5 pb-2" />
              </tr>
            </thead>
            <tbody>
              {gruposVista.length === 0 && (
                <tr>
                  <td colSpan={anchoFila} className="px-2.5 py-6 text-center text-ink-400">
                    Ninguna fila coincide con los filtros activos.
                  </td>
                </tr>
              )}
              {gruposVista.map((g) => (
                <Fragment key={g.clasificador}>
                  {g.clasificador !== CLAVE_PLANO && (<tr className="border-t-2 border-ink-200 bg-blue-100">
                    <td className="px-2.5 py-1.5">
                      <CasillaGrupo
                        estado={estadoCasillaGrupo(g.clasificador)}
                        ocupada={marcandoGrupos.has(g.clasificador)}
                        titulo={`Marcar las ${g.filasDelArchivo.toLocaleString("es-CO")} filas de ${etiquetaGrupo.toLocaleLowerCase("es")} ${g.clasificador}, abierto o cerrado`}
                        alCambiar={() => void alternarSeleccionGrupo(g.clasificador)}
                      />
                    </td>
                    <td className="px-2.5 py-1.5" />
                    <td className="px-2.5 py-1.5 font-semibold text-navy-800" colSpan={Math.max(1, idxValor >= 1 ? idxCifras + (verMotivos ? 1 : 0) : columnas.length - 1)}>
                      <button
                        type="button"
                        onClick={() => alternarGrupo(g.clasificador)}
                        aria-expanded={g.abierto}
                        title={g.abierto ? "Ocultar el detalle de este grupo" : "Ver las filas de este grupo"}
                        className="inline-flex items-center gap-1.5 font-semibold text-navy-800 hover:underline"
                      >
                        <Icon name={g.abierto ? "chev-d" : "chev-r"} size={12} />
                        {etiquetaGrupo}: {g.clasificador}
                        {g.descripcion && <span className="ml-1.5 font-normal text-navy-700">· {g.descripcion}</span>}
                      </button>
                      <span className="ml-2 font-normal text-ink-500">· {g.items.toLocaleString("es-CO")} ítems · {(g.totalFiltrado ?? g.filasDelArchivo).toLocaleString("es-CO")} filas</span>
                      {g.motivoSinItems && (
                        <span
                          className="ml-2 rounded border border-warn-300 bg-warn-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-warn-700"
                          title={`Ninguna fila de este grupo suma al total. ${explicacionSinItems(g.motivoSinItems)} Ábrelo y usa «Incluir» en una fila si debe contar.`}
                        >
                          {etiquetaSinItems(g.motivoSinItems)}
                        </span>
                      )}
                      {g.novedades > 0 && <span className="ml-2 font-semibold text-err-700">· {g.novedades.toLocaleString("es-CO")} con novedad</span>}
                      {g.cargando && <span className="ml-2 font-normal text-ink-400">· trayendo el detalle…</span>}
                      {(() => {
                        const declarado = g.declarado;
                        // Un grupo sin ítems (el pie del reporte con su «cuenta» 1) no tiene qué comparar.
                        if (declarado == null || g.items === 0) return null;
                        const ctl = controlSeccion(declarado, g.subtotal);
                        // Solo con la cuenta completa a la vista tiene sentido decir si cuadra.
                        const completa = !hayFiltrosColumnas && !soloNovedades;
                        return (
                          <span className="ml-2 font-normal text-ink-500" title="Total que el archivo imprime en el renglón de la cuenta">
                            · el archivo declara {fmtContable(declarado)}
                            {completa && (ctl.cuadra
                              ? <span className="ml-1 font-semibold text-ok-700">· cuadra</span>
                              : <span className="ml-1 font-semibold text-err-700">· difiere {fmtContable(ctl.diferencia)}</span>)}
                          </span>
                        );
                      })()}
                    </td>
                    {/* El valor y los demás importes que se suman por grupo (depreciación, rangos, devengos…), bajo su columna. */}
                    {idxValor < 1
                      ? <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold tabular-nums text-navy-800">{fmtContable(g.subtotal)}</td>
                      : columnas.slice(idxCifras).map((c) => (
                        <td key={c.nombre} className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold tabular-nums text-navy-800">
                          {c.esValor === true ? fmtContable(g.subtotal) : g.sumas[c.nombre] != null ? fmtContable(g.sumas[c.nombre]) : null}
                        </td>
                      ))}
                    <td className="px-2.5 py-1.5 text-right">
                      <RotuloOmitidas omitidas={g.omitidas} filas={g.filasDelArchivo} items={g.items} sinGuardar={g.omitidasSinGuardar} />
                    </td>
                  </tr>)}
                  {g.abierto && (g.cargadas ?? []).map((cargada) => {
                    const f = efectivas.find((e) => e.filaNum === cargada.filaNum) ?? cargada;
                    const esAgr = f.tipoFila === "agrupadora";
                    const esTot = f.tipoFila === "total";
                    const omit = f.omitida === true;
                    const cero = !esAgr && !esTot && enCero(f);
                    // Resto del cuadro de cierre del archivo (cifras de referencia del cliente
                    // y sus diferencias): fuera del cálculo y sin validar, porque no son
                    // subtotales del detalle. Se muestran para que quede claro que se vieron.
                    const esCierre = esAgr && (f.motivo ?? "").startsWith("cola_control");
                    const neg = filasConNovedad.has(f.filaNum);
                    // Sobre la fila guardada: las novedades también se calcularon sobre lo guardado.
                    const motivos = neg ? motivosNovedadFila(cargada, contextoNovedad) : [];
                    const motivosDe = (columna: string) => motivos.filter((m) => m.campos.includes(columna)).map((m) => m.texto).join(" · ");
                    const tituloFila = cero
                      ? "Renglón en cero: no se carga al definitivo"
                      : esTot
                        ? `${(f.motivo ?? "").startsWith("subtotal") ? "Subtotal" : "Total del archivo"} — excluido, usado como control${f.motivo ? ` (${f.motivo})` : ""}`
                        : esCierre
                          ? "Cifra del cuadro de cierre del archivo — excluida del consolidado"
                          : esAgr
                            ? "Renglón del archivo que no es un ítem: no suma al total"
                            : motivos.length ? `Novedad: ${motivos.map((m) => m.texto).join(" · ")}` : undefined;
                    const buscada = enfoque?.destacada === f.filaNum;
                    return (
                      <tr key={f.filaNum} data-fila={f.filaNum} aria-current={buscada ? "true" : undefined} title={tituloFila} className={`border-t border-ink-100 ${seleccion.has(f.filaNum) ? "bg-blue-100" : neg && !omit ? "bg-err-100" : esTot ? "bg-blue-100 font-semibold" : esAgr ? "bg-ink-50 italic" : ""} ${omit || cero ? "text-ink-300" : neg ? "text-err-700" : esTot || esAgr ? "text-ink-500" : "text-ink-700"} ${omit ? "line-through" : ""}`}>
                        <td className="px-2.5 py-1.5 text-center">
                          {!cero && <input type="checkbox" checked={seleccion.has(f.filaNum)} onChange={() => toggleSel(f.filaNum)} className="cursor-pointer align-middle" />}
                        </td>
                        <td className={`whitespace-nowrap px-2.5 py-1.5 tabular-nums ${buscada ? "bg-navy-700 font-bold text-white" : "text-ink-400"}`}>{f.filaNum}</td>
                        {verMotivos && (
                          <td className="min-w-[220px] px-2.5 py-1.5 text-[11.5px] leading-snug">
                            {motivos.length ? motivos.map((m) => <span key={m.texto} className="block">{m.texto}</span>) : "—"}
                          </td>
                        )}
                        {columnas.map((c) => (
                          <td key={c.nombre} title={motivosDe(c.nombre) || (c.nombre === clasificadorRol ? undefined : tituloCeldaDetalle(f, c))} className={`px-2.5 py-1.5 ${esNum(c.tipo) ? "whitespace-nowrap text-right tabular-nums" : ""} ${!omit && motivosDe(c.nombre) ? "bg-err-200 font-semibold" : ""}`}>
                            {c.nombre === clasificadorRol ? (f.clasificador ?? "—") : celda(f, c)}
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-center">
                          <ComentarioAncla tipo="modulos_borrador" entityId={loteRowId} anchor={`fila:${f.filaNum}`} titulo={`Fila ${f.filaNum}${f.datos.referencia ? ` · ${f.datos.referencia}` : ""}`} count={comentarios[`fila:${f.filaNum}`] ?? 0} />
                          {cero ? (
                            <span className="ml-1 text-[10.5px] italic text-ink-400">en cero · no se carga</span>
                          ) : esCierre ? (
                            <>
                              <span className="ml-1 text-[10.5px] italic text-ink-500">cierre del archivo · no se carga</span>
                              <button type="button" onClick={() => setTipo(f.filaNum, "movimiento")} className="ml-1 rounded border border-ink-300 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-600 hover:bg-ok-100 hover:text-ok-700" title="No es parte del cierre: incluirla como ítem">
                                Incluir
                              </button>
                            </>
                          ) : esTot ? (
                            <>
                              <span className="ml-1 text-[10.5px] italic text-ink-500">{(f.motivo ?? "").startsWith("subtotal") ? "subtotal · control" : "total del archivo · control"}</span>
                              <button type="button" onClick={() => setTipo(f.filaNum, "movimiento")} className="ml-1 rounded border border-ink-300 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-600 hover:bg-ok-100 hover:text-ok-700" title="No es un subtotal ni el total del archivo: incluirla como ítem">
                                Incluir
                              </button>
                            </>
                          ) : esAgr ? (
                            <>
                              <span className="ml-1 text-[10.5px] italic text-ink-500">{etiquetaRenglonNoSuma(f.motivo)}</span>
                              <button type="button" onClick={() => setTipo(f.filaNum, "movimiento")} className="ml-1 rounded border border-ink-300 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-600 hover:bg-ok-100 hover:text-ok-700" title="Es un ítem: incluirlo en el total">
                                Incluir
                              </button>
                            </>
                          ) : (
                            <button type="button" onClick={() => toggleOmit(f)} className="ml-1 rounded border border-ink-300 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-600 hover:bg-err-100 hover:text-err-700" title="Omitir / incluir esta fila">
                              {omit ? "Incluir" : "Omitir"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {g.abierto && g.cargadas != null && g.totalFiltrado != null && g.cargadas.length < g.totalFiltrado && (
                    <tr className="border-t border-ink-100 bg-ink-50">
                      <td colSpan={anchoFila} className="px-2.5 py-2 text-center">
                        <button
                          type="button"
                          disabled={g.cargando}
                          onClick={() => void cargarGrupo(g.clasificador, g.cargadas!.length)}
                          className="rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60"
                        >
                          {g.cargando ? "Trayendo…" : `Ver más filas (${g.cargadas.length.toLocaleString("es-CO")} de ${g.totalFiltrado.toLocaleString("es-CO")})`}
                        </button>
                      </td>
                    </tr>
                  )}
                  {g.clasificador === CLAVE_PLANO && g.cargadas == null && (
                    <tr className="border-t border-ink-100">
                      <td colSpan={anchoFila} className="px-2.5 py-3 text-center text-[12px] text-ink-400" role="status">
                        Buscando en todo el archivo…
                      </td>
                    </tr>
                  )}
                  {g.abierto && g.cargadas != null && g.cargadas.length === 0 && !g.cargando && (
                    <tr className="border-t border-ink-100">
                      <td colSpan={anchoFila} className="px-2.5 py-3 text-center text-[12px] text-ink-400">
                        {g.clasificador !== CLAVE_PLANO
                          ? "Ninguna fila de este grupo coincide con los filtros activos."
                          : enfoque
                            ? "No se encontraron esas filas en el borrador."
                            : "Ninguna fila coincide con los filtros activos."}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
            {/* Total general: el valor y cada importe que el módulo suma, para compararlos sin exportar. */}
            {!modoPlano && idxValor >= 1 && gruposVista.length > 0 && (() => {
              const items = gruposVista.reduce((n, g) => n + g.items, 0);
              const valor = Math.round(gruposVista.reduce((n, g) => n + g.subtotal, 0) * 100) / 100;
              const suma = (rol: string) => Math.round(gruposVista.reduce((n, g) => n + (g.sumas[rol] ?? 0), 0) * 100) / 100;
              const todos = filtro === null && gruposVista.length === resumen.grupos.filter((g) => (verEstructura ? g.filas + g.estructura : g.filas) > 0).length;
              return (
                <tfoot>
                  <tr className="border-t-2 border-navy-300 bg-navy-50">
                    <td className="px-2.5 py-2" />
                    <td className="px-2.5 py-2 font-semibold text-navy-900" colSpan={1 + idxCifras + (verMotivos ? 1 : 0)}>
                      {todos ? "Total general" : `Total de los ${gruposVista.length.toLocaleString("es-CO")} grupos a la vista`}
                      <span className="ml-2 font-normal text-ink-500">· {items.toLocaleString("es-CO")} ítems</span>
                    </td>
                    {columnas.slice(idxCifras).map((c) => (
                      <td key={c.nombre} className="whitespace-nowrap px-2.5 py-2 text-right font-bold tabular-nums text-navy-900">
                        {c.esValor === true ? fmtContable(valor) : columnasSumadas.has(c.nombre) ? fmtContable(suma(c.nombre)) : null}
                      </td>
                    ))}
                    <td className="px-2.5 py-2" />
                  </tr>
                </tfoot>
              );
            })()}
          </table>
        </div>
      </div>

      {/* Barra de acciones */}
      <Card className="flex flex-col gap-3 p-4">
      {formatoManual && <CasillaFormatoPropio formato={formatoManual} marcada={guardarFormatoManual} onCambiar={setGuardarFormatoManual} puedeGuardar={puedeGuardarFormatoPropio} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <button type="button" disabled={!hayCambios || guardando || (periodoCambiado && (!!errorPeriodo || periodoSinConfirmar))} onClick={guardar} title={periodoSinConfirmar ? "Confirma el período nuevo antes de guardar" : undefined} className="rounded-md border border-ok-500 bg-ok-100 px-3 py-1.5 text-[12.5px] font-semibold text-ok-700 hover:bg-ok-200 disabled:opacity-60">
            {guardando ? "Guardando…" : "Guardar cambios"}
          </button>
          {hayCambios && (
            <button type="button" onClick={descartarCambios} disabled={guardando} className="rounded-md border border-ink-200 px-3 py-1.5 text-[12.5px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60">
              Descartar cambios
            </button>
          )}
          {descartando ? (
            <span className="text-[12px] text-err-700">Descartando…</span>
          ) : confirmarDescarte ? (
            <span className="inline-flex items-center gap-2">
              <span className="text-[12px] text-err-700">Se elimina el borrador completo.</span>
              <button type="button" onClick={descartar} className="rounded-md bg-err-100 px-3 py-1.5 text-[12.5px] font-semibold text-err-700 hover:bg-err-200">Confirmar descarte</button>
              <button type="button" onClick={() => setConfirmarDescarte(false)} className="rounded-md border border-ink-200 px-3 py-1.5 text-[12.5px] text-ink-600 hover:bg-ink-50">Cancelar</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmarDescarte(true)} className="rounded-md border border-ink-200 px-3 py-1.5 text-[12.5px] font-semibold text-ink-600 hover:bg-err-100 hover:text-err-700">Descartar borrador</button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-ink-600">Período (mes)</span>
            {/* En un anexo el período es el del cargue destino: cambiarlo aquí haría que la
                confirmación dejara de encontrarlo y se convirtiera en versión nueva sin avisar. */}
            <CampoMes
              required
              value={periodo}
              max={mesActualColombia()}
              onChange={setPeriodo}
              disabled={anexo?.vigente === true}
              title={anexo?.vigente ? `Fijo: este archivo se agrega al cargue de ${anexo.periodo}` : undefined}
              className="rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400 disabled:bg-ink-50 disabled:font-semibold"
            />
          </label>
          {periodoValido && (errorPeriodo || periodoCambiado) && (
            <div className="w-full max-w-xs sm:w-auto">
              <ConfirmacionFecha
                error={errorPeriodo}
                pregunta={<>Cambiaste el período a <b>{nombrePeriodo(periodo)}</b> ({rangoDelPeriodo(periodo)}).</>}
                confirmada={periodoConfirmado === periodo}
                confirmadaTexto={<>Período confirmado: {nombrePeriodo(periodo)}. Pulsa «Guardar cambios».</>}
                onConfirmar={() => setPeriodoConfirmado(periodo)}
              />
            </div>
          )}
          <button type="button" disabled={cargando || hayCambios || !verifCompletas || asistenciaSinResolver || !!errorPeriodo || !!motivoReporte} onClick={confirmar} title={motivoReporte ? "El reporte tiene errores: corrige el archivo y vuelve a cargarlo" : asistenciaSinResolver ? "Resuelve la lectura pendiente desde «Corregir lectura»" : hayCambios ? "Guarda o descarta los cambios antes de confirmar" : !verifCompletas ? "Responde las verificaciones" : undefined} className="rounded-md bg-navy-700 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60">
            {cargando ? "Cargando…" : "Confirmar carga"}
          </button>
        </div>
      </div>
      </Card>
    </div>
  );
}

/**
 * Nómina: cédulas con más de un nombre de empleado. No impiden aprobar el borrador; para cerrar la
 * conciliación, la alerta «Cédula con varios nombres» exige un comentario en Novedades.
 */
function CedulasVariosNombresAviso({ cedulas }: { cedulas: CedulaConVariosNombres[] }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-[12px] text-warn-700">
      <EfectoCarga efecto="cierre" />
      <span className="font-semibold"><IconoEnTexto name="warn" />{cedulas.length} cédula(s) con más de un nombre de empleado. Puedes aprobar el borrador; para cerrar la conciliación habrá que explicarlas con un comentario en Novedades.</span>
      <ul className="ml-4 list-disc">
        {cedulas.slice(0, 8).map((c) => (
          <li key={c.cedula}><b className="tabular-nums">{c.cedula}</b>: {c.nombres.join(" / ")} ({c.filas.toLocaleString("es-CO")} filas)</li>
        ))}
      </ul>
      {cedulas.length > 8 && <span>… y {cedulas.length - 8} más.</span>}
      <span className="text-[11.5px]">No cuentan las diferencias de tildes, puntuación u orden de palabras.</span>
    </div>
  );
}

/** Cartera y CxP: el reporte del ERP salió con documentos repetidos entre terceros; el borrador no se puede aprobar. */
function ReporteConErroresAviso({ reporte }: { reporte: ReporteConErrores }) {
  const d = reporte.documentosRepetidos;
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-err-500 bg-err-100 px-3 py-2 text-[12px] text-err-700">
      <EfectoCarga efecto="bloquea" />
      <span className="font-semibold"><IconoEnTexto name="warn" />El reporte tiene errores: este borrador no se puede aprobar. Corrige el archivo en el ERP y vuelve a cargarlo.</span>
      {d.cantidad > 0 && (
        <div>
          <span className="font-semibold">{d.cantidad} documento(s) repetido(s) entre terceros</span> (el mismo documento por el mismo valor):
          <ul className="ml-4 mt-0.5 list-disc">
            {d.grupos.slice(0, 5).map((g) => (
              <li key={`${g.documento}|${g.valor}`}>
                {g.documento} · {fmtContable(g.valor)} en {g.terceros.map((t) => `${t.nombre ?? t.clave} (${t.filas.length === 1 ? "fila" : "filas"} del Excel ${t.filas.join(", ")})`).join("; ")}
              </li>
            ))}
          </ul>
          {d.cantidad > 5 && <span>… y {d.cantidad - 5} más.</span>}
        </div>
      )}
      <span className="text-[11.5px]">Omitir las filas no quita el bloqueo: el reporte tiene que salir bien del ERP.</span>
    </div>
  );
}

/**
 * Cartera y CxP: documentos con un vencimiento imposible (antes de 1990 o más de 30 años después del
 * corte). No impide aprobar el borrador: para cerrar la conciliación, un senior o gerente asignado al
 * cliente lo aprueba con su comentario en Novedades.
 */
function VencimientosImposiblesAviso({ v }: { v: ReporteConErrores["vencimientosImposibles"] }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-[12px] text-warn-700">
      <EfectoCarga efecto="cierre" />
      <span className="font-semibold">
        <IconoEnTexto name="warn" />
        {v.cantidad.toLocaleString("es-CO")} {v.cantidad === 1 ? "documento tiene" : "documentos tienen"} un vencimiento imposible (antes de 1990 o más de 30 años después del corte)
      </span>
      <span>
        {v.cantidad === 1 ? "Fila del Excel: " : "Filas del Excel: "}
        {v.filas.slice(0, 8).map((f) => `${f.filaNum} (${f.vencimiento})`).join(", ")}{v.cantidad > 8 ? "…" : ""}.
      </span>
      <span className="text-[11.5px]">
        No impide aprobar el borrador. Para cerrar la conciliación, el senior o gerente asignado al cliente tiene que aprobarlo con un comentario en Novedades.
      </span>
    </div>
  );
}

/** Casilla del renglón de un grupo: marcado entero, en parte (raya) o nada; mientras trae sus filas, en espera. */
function CasillaGrupo({ estado, ocupada, titulo, alCambiar }: { estado: "todo" | "parte" | "nada"; ocupada: boolean; titulo: string; alCambiar: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = estado === "parte";
  }, [estado]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={estado === "todo"}
      disabled={ocupada}
      onChange={alCambiar}
      title={ocupada ? "Trayendo las filas del grupo…" : titulo}
      aria-label={titulo}
      className="cursor-pointer align-middle disabled:cursor-wait disabled:opacity-50"
    />
  );
}

/**
 * Al final del renglón de un grupo: cuántas de sus filas quedaron omitidas a mano, para no tener
 * que abrirlo. Siempre con el número; «· todo el grupo» si ya no carga ninguna (las que no se
 * omitieron vienen en cero: ZARZAL 627 trae 2 de 3.293). «sin guardar» mientras falte guardar.
 */
function RotuloOmitidas({ omitidas, filas, items, sinGuardar }: { omitidas: number; filas: number; items: number; sinGuardar: number }) {
  if (omitidas <= 0) return null;
  const n = (v: number) => v.toLocaleString("es-CO");
  const resto = Math.max(0, filas - omitidas);
  const todoElGrupo = filas > 0 && (resto === 0 || items === 0);
  const texto = `${n(omitidas)} omitida${omitidas === 1 ? "" : "s"}${todoElGrupo ? " · todo el grupo" : ""}`;
  const titulo = resto === 0
    ? `Las ${n(filas)} filas del grupo están omitidas: no se cargan.`
    : todoElGrupo
      ? `${n(omitidas)} filas omitidas y ${n(resto)} que no suman (en cero o apartadas por el motor): el grupo no carga nada.`
      : `${n(omitidas)} de ${n(filas)} filas del grupo están omitidas: no se cargan.`;
  return (
    <span
      title={sinGuardar !== 0 ? `${titulo} Falta «Guardar cambios».` : titulo}
      className="whitespace-nowrap rounded border border-ink-300 bg-ink-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-700"
    >
      {texto}{sinGuardar !== 0 ? " · sin guardar" : ""}
    </span>
  );
}
