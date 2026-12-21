// Tipos de AutoReteICA que comparten las páginas, los componentes del navegador y las Server
// Actions: /config/municipios-ica (Fase 1), los cargues de /impuestos/autoreteica (Fase 2), «Revisar» y
// /config/homologacion-ica (Fase 3) y la completitud del cargue (Fase 4). Viven aquí porque un
// archivo "use server" no puede re-exportar tipos.

import type { ComparacionBalanceIca } from "./balance-ingresos";
import type { CentroIngresoIca, ConciliacionIca, MunicipioIcaRef } from "./conciliacion";
import type { CompletitudIca, VistaValoresIca } from "./completitud";
import type { ExclusionIca } from "./marcas-conciliacion";
import type { ConflictoHomologacionIca } from "./homologacion";
import type { TipoParecido } from "./municipios";
import type { CabeceraRevisionIca, ContextoRevisionIca, CorreccionesIca, EstadoRevisionIca, PropuestaRenglonIca, ValoresConfirmadosIca } from "./revision";

/** Un cliente de la cartera de quien consulta. */
export type ClienteOpcionIca = { id: number; name: string; nit: string };

/** Un municipio del catálogo, con cuántos clientes y vencimientos lo usan. */
export type FilaCatalogoMunicipioIca = {
  id: number;
  nombre: string;
  departamento: string;
  codigoDane: string | null;
  /** auto | rete_auto; null = sin definir. */
  clase: string | null;
  llave: string;
  activo: boolean;
  creadoPor: string | null;
  clientes: number;
  vencimientos: number;
};

/** Un municipio de un cliente. */
export type FilaMunicipioClienteIca = {
  id: number;
  clienteId: number;
  cliente: string;
  nit: string;
  municipioId: number;
  municipio: string;
  departamento: string;
  /** false = el municipio está inactivo en el catálogo. */
  municipioActivo: boolean;
  periodicidad: string;
  activo: boolean;
  /** cargue | carga_masiva | manual */
  origen: string;
  nota: string | null;
  actualizadoPor: string | null;
  /** ISO. */
  actualizadoEn: string;
};

/** Un período del calendario de vencimientos de un municipio, con la fecha de cada dígito del NIT. */
export type FilaCalendarioIcaPantalla = {
  municipioId: number;
  municipio: string;
  departamento: string;
  /** Mensual | Bimestral. */
  periodicidad: string;
  anio: number;
  mesFinal: number;
  /** «Bimestre 04 · Julio-Agosto» o «Mes 08 · Agosto». */
  periodo: string;
  /** Dígito (0 a 9) → AAAA-MM-DD. */
  fechas: Record<number, string>;
  cargadoPor: string | null;
  /** ISO: la última vez que se cargó. */
  cargadoEn: string;
};

/** Respuesta de guardar un municipio: los parecidos vuelven para mostrarlos si hay que confirmar. */
export type GuardarMunicipioIcaState = {
  ok?: boolean;
  message?: string;
  parecidos?: { tipo: TipoParecido; mensaje: string }[];
};

/** Cómo se muestra el origen de un municipio del cliente. */
export const ETIQUETA_ORIGEN_MUNICIPIO_CLIENTE: Record<string, string> = {
  manual: "A mano",
  carga_masiva: "Carga masiva",
  cargue: "Desde un cargue",
};

// ---------------------------------------------------------------------------------------------
// Fase 2: cargues (/impuestos/autoreteica y /impuestos/autoreteica/[id])
// ---------------------------------------------------------------------------------------------

/** Un cargue en el listado. Las declaraciones son del cliente y del año, no del cargue. */
export type CargueIcaResumen = {
  id: number;
  clienteId: number;
  nombreCliente: string;
  nitCliente: string;
  anio: number;
  mesCorte: number;
  estado: string;
  /** Municipios activos del cargue. */
  municipios: number;
  /** Declaraciones del cliente y el año que no están descartadas. */
  documentos: number;
  porConfirmar: number;
  /** Completitud (Fase 4): períodos esperados de los municipios activos hasta el corte. */
  esperados: number;
  /** Completos más sin declaración. */
  completos: number;
  /** Períodos que solo tienen declaraciones por confirmar. */
  periodosPorConfirmar: number;
  creadoPor: string | null;
  /** ISO. */
  creadoEn: string;
};

/** Un municipio del cargue, con lo que tiene cargado en el año. */
export type MunicipioCargueIcaVista = {
  municipioId: number;
  nombre: string;
  departamento: string;
  periodicidad: string;
  /** activo | retirado */
  estado: string;
  motivoRetiro: string | null;
  retiradoPor: string | null;
  /** ISO. */
  retiradoEn: string | null;
  documentos: number;
  porConfirmar: number;
};

/** Un municipio configurado para el cliente que todavía no está en el cargue. */
export type MunicipioSinIncluirIca = { municipioId: number; nombre: string; departamento: string; periodicidad: string };

/** Un control guardado de la lectura, como se muestra. */
export type ControlIcaVista = { clave: string; nivel: "bloquea" | "informativa"; mensaje: string };

/** Una declaración «por confirmar» del cliente y el año. */
export type DeclaracionPorConfirmarIca = {
  id: number;
  municipioId: number;
  municipio: string;
  /** Mes en que termina el período (para ordenar), o null si no se sabe. */
  mesFinal: number | null;
  /** «Bimestre 04 · Julio-Agosto», «Agosto» o null si no se sabe. */
  periodo: string | null;
  /** «Solo autorretención», «Retención y autorretención», «Declaración de ICA» o null. */
  clase: string | null;
  tipo: string;
  numero: string | null;
  nombreArchivo: string;
  tieneOriginal: boolean;
  controles: ControlIcaVista[];
  /** Estuvo confirmada y se reabrió para corregirla. */
  reabierta: boolean;
  cargadoPor: string | null;
  /** ISO. */
  creadoEn: string;
};

/** Una declaración confirmada del cliente y el año. */
export type DeclaracionConfirmadaIca = {
  id: number;
  municipioId: number;
  municipio: string;
  /** Mes en que termina el período (para ordenar), o null si no se sabe. */
  mesFinal: number | null;
  periodo: string | null;
  tipo: string;
  numero: string | null;
  establecimiento: string | null;
  /** Campo 8, con dos decimales; null si se declaró «No viene». */
  totalAPagar: string | null;
  nombreArchivo: string;
  confirmadoPor: string | null;
  /** ISO. */
  confirmadoEn: string | null;
};

export type CargueIcaVista = {
  id: number;
  clienteId: number;
  nombreCliente: string;
  nitCliente: string;
  anio: number;
  mesCorte: number;
  municipios: MunicipioCargueIcaVista[];
  sinIncluir: MunicipioSinIncluirIca[];
  porConfirmar: DeclaracionPorConfirmarIca[];
  confirmadas: DeclaracionConfirmadaIca[];
  /** Fase 4: la completitud a la fecha de corte y los valores de las confirmadas que cuentan. */
  completitud: CompletitudIca;
  valores: VistaValoresIca;
  conciliacion: ConciliacionIcaVista;
};

/** Un archivo de ingresos adjunto al cargue. */
export type ArchivoAuxiliarIcaVista = {
  id: number;
  nombreArchivo: string;
  hoja: string;
  conFecha: boolean;
  mesDesde: number;
  mesHasta: number;
  filas: number;
  total: string;
  avisos: string[];
  cargadoPor: string | null;
  /** ISO. */
  cargadoEn: string;
};

/** La clase 4 del balance cerrado a la fecha de corte frente al auxiliar, o por qué no se puede comparar. */
export type BalanceConciliacionIcaVista =
  | ({ hay: true; id: number; descripcion: string } & ComparacionBalanceIca)
  | { hay: false; mensaje: string; marcasSinFila: ComparacionBalanceIca["marcasSinFila"] };

/** Pestaña «Conciliación»: los ingresos del auxiliar frente a la base declarada. */
export type ConciliacionIcaVista = {
  archivos: ArchivoAuxiliarIcaVista[];
  /** Meses de enero a la fecha de corte que ningún archivo trae. */
  mesesSinAuxiliar: number[];
  umbral: number;
  /** null mientras no haya un archivo. */
  resultado: ConciliacionIca | null;
  balance: BalanceConciliacionIcaVista | null;
  /** Las cuentas que no entran en la base, con su explicación. */
  exclusiones: ExclusionIca[];
  /** Cuentas que se excluyeron en el último corte anterior del cliente y que en este todavía entran. */
  exclusionesAnteriores: { corte: string; cuentas: string[] } | null;
  centros: CentroIngresoIca[];
  /** Municipios activos del catálogo, para asignarlos a un centro o a una ciudad. */
  municipios: MunicipioIcaRef[];
};

/** Un municipio del catálogo para la lista de «Agregar documentos». */
export type MunicipioOpcionIca = {
  id: number;
  nombre: string;
  departamento: string;
  activo: boolean;
  /** auto | rete_auto; null = sin definir en Municipios ICA. */
  clase: string | null;
};

/** Respuesta de crear un cargue: el id del creado o del que ya existía. */
export type ResultadoCargueIca = { ok?: boolean; message?: string; id?: number };

/** Respuesta de preparar el municipio antes del primer archivo. */
export type ResultadoMunicipioDocumentosIca = {
  ok?: boolean;
  message?: string;
  municipioId?: number;
  /** Municipios del catálogo con un nombre parecido al nuevo: hay que confirmarlo. */
  parecidos?: { tipo: TipoParecido; mensaje: string }[];
};

/** Respuesta de leer UN archivo. */
export type ResultadoImportacionIca = { ok?: boolean; message?: string; declaracionId?: number; pendientes?: number };

export const ETIQUETA_CLASE_ICA: Record<string, string> = {
  auto: "Solo autorretención",
  rete_auto: "Retención y autorretención",
  ica: "Declaración de ICA",
};

/** Las clases que se eligen para un municipio (`CLASES_MUNICIPIO_ICA` de la lectura), para las listas de la pantalla. */
export const OPCIONES_CLASE_MUNICIPIO_ICA: readonly { valor: "auto" | "rete_auto"; etiqueta: string }[] = [
  { valor: "auto", etiqueta: "Solo autorretención" },
  { valor: "rete_auto", etiqueta: "Retención y autorretención" },
];

// ---------------------------------------------------------------------------------------------
// Fase 3: «Revisar» (/impuestos/autoreteica/[id]/declaraciones/[declaracionId])
// ---------------------------------------------------------------------------------------------

/** Un municipio del catálogo al que se puede pasar la declaración. */
export type MunicipioParaPasarIca = { id: number; nombre: string; departamento: string; sugerido: boolean };

export type RevisionIcaVista = {
  id: number;
  /** Cambia cuando cambia lo guardado: la pantalla vuelve a empezar desde ahí. */
  version: string;
  cargueId: number;
  clienteId: number;
  nombreCliente: string;
  anioCargue: number;
  municipioId: number;
  municipio: string;
  departamento: string;
  /** por_confirmar | confirmado | descartado */
  estadoDeclaracion: string;
  nombreArchivo: string;
  /** pdf | imagen */
  tipoArchivo: string;
  tieneOriginal: boolean;
  modeloLectura: string;
  cargadoPor: string | null;
  /** ISO. */
  creadoEn: string;
  confirmadoPor: string | null;
  confirmadoEn: string | null;
  descartadoPor: string | null;
  descartadoEn: string | null;
  /** La última vez que se reabrió (volvió de confirmada a «Por confirmar»): quién, cuándo y por qué. */
  reabiertaPor: string | null;
  reabiertaEn: string | null;
  motivoReapertura: string | null;
  estado: EstadoRevisionIca;
  /** Por confirmar: la propuesta de cada renglón leído, para «Volver a lo propuesto» (también después de guardar). */
  propuestas: PropuestaRenglonIca[];
  /** La cabecera como se leyó: marca lo corregido a mano. */
  cabeceraLeida: CabeceraRevisionIca;
  contexto: ContextoRevisionIca;
  /** Lo materializado al confirmar (D7); null si está por confirmar. */
  valores: ValoresConfirmadosIca | null;
  corregidoAMano: CorreccionesIca | null;
  municipiosParaPasar: MunicipioParaPasarIca[];
};

/** Respuesta de confirmar una declaración: si falta una decisión del usuario, la pide. */
export type ResultadoConfirmacionIca = {
  ok?: boolean;
  message?: string;
  /** Rótulos homologados a otro campo: «Actualizar la homologación» o «Solo este documento». */
  conflictos?: ConflictoHomologacionIca[];
  /** Ya hay una confirmada del mismo municipio y período: ¿corrección u otro establecimiento? */
  pideRelacion?: { numero: string | null; establecimiento: string | null }[];
};

/** Resumen de la confirmación en bloque. */
export type ResultadoConfirmacionBloqueIca = {
  ok?: boolean;
  message?: string;
  confirmadas?: number;
  noConfirmadas?: { municipio: string; periodo: string | null; nombreArchivo: string; motivo: string }[];
};

// ---------------------------------------------------------------------------------------------
// Fase 3: «Homologación de campos ICA» (/config/homologacion-ica)
// ---------------------------------------------------------------------------------------------

export type FilaHomologacionIca = {
  id: number;
  municipioId: number;
  municipio: string;
  departamento: string;
  rotulo: string;
  llave: string;
  columna: string | null;
  aparicion: number;
  renglonVisto: string | null;
  campo: string;
  /** confirmacion | manual */
  origen: string;
  usos: number;
  /** ISO. */
  ultimoUsoEn: string | null;
  actualizadoPor: string | null;
  /** ISO. */
  actualizadoEn: string;
};
