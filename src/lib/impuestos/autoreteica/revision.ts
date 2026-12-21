// «Revisar» una declaración de ICA y confirmarla (AutoReteICA · Fase 3) — puro, sin BD.
//
// El estado de la revisión es la lectura con lo que el usuario cambió: la clasificación de cada
// renglón, los valores corregidos, los que escribió para un campo que no se leyó, los campos
// declarados «No viene en el formulario», la base gravable que se calcula con la tarifa cuando el
// formulario no la trae y la cabecera (año, período, clase, tipo, número, establecimiento y fechas).
// Con él se recalculan los controles en cada cambio (en el navegador y
// en el servidor), se registra qué cambió frente a lo leído (`corregido_a_mano`) y, al confirmar,
// se materializan las sumas de cada campo (D7).

import {
  CAMPO_RETEICA_ICA,
  CAMPOS_DINERO_ICA,
  CAMPOS_DINERO_PEDIDOS_ICA,
  CLAVES_CAMPOS_REVISION_ICA,
  CLAVES_RESUMEN_ICA,
  CAMPOS_QUE_RESTAN_ICA,
  definicionCampoIca,
  esClasificacionIca,
  etiquetaCortaCampoIca,
  numeroCampoIca,
  pideReteicaIca,
  type ClasificacionIca,
  type ClaveCampoRevisionIca,
  type ClaveResumenIca,
} from "./campos";
import {
  baseCalculadaDeGuardadaIca,
  calcularBaseIca,
  mismaBaseCalculadaIca,
  pendientesBaseCalculadaIca,
  proponerBaseCalculadaIca,
  validarBaseCalculadaIca,
  type BaseCalculadaGuardadaIca,
  type BaseCalculadaIca,
  type CalculoBaseIca,
  type MemoriaBaseCalculadaIca,
} from "./base-calculada";
import { controlesDeclaracionIca, type ContextoControlesIca, type ControlIca, type SumaIca } from "./controles";
import { aplicarPrecedenciaIca, type HomologacionIca } from "./homologacion";
import {
  convertirFechaIca,
  type CampoLeidoIca,
  type ClaseDeclaracionIca,
  type DeclaracionLeidaIca,
  type FechaLeidaIca,
  type OrigenCampoIca,
} from "./lectura";
import { esMesFinalValido, etiquetaMesFinal, nombreMes, normalizarTextoMunicipio, type PeriodicidadIca } from "./municipios";
import { convertirImporte, formatoPesosIca } from "./numeros";
import type { NivelAlerta } from "@/lib/alertas/nivel";
import type { OrigenPeriodoIca, PeriodoIca } from "./periodo";
import { normalizarTiposSancionIca, type TiposSancionIca } from "./sanciones";

// ---------------------------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------------------------

export type RenglonRevisionIca = CampoLeidoIca & {
  /** Un valor que escribió el usuario para un campo que no se leyó. */
  digitado: boolean;
  /** El usuario cambió el valor leído. */
  corregido: boolean;
  /** El valor como se leyó (null en los digitados). */
  valorLeido: string | null;
  /** Lo que propuso la IA para el renglón. */
  campoIa: ClasificacionIca | null;
  /** «Como en Neiva»: de dónde sale una propuesta de otros municipios. */
  comoEn: string[];
};

export type CabeceraRevisionIca = {
  entidad: string | null;
  departamento: string | null;
  municipioDireccion: string | null;
  tituloFormulario: string | null;
  codigoFormato: string | null;
  nit: string | null;
  dv: string | null;
  razonSocial: string | null;
  clase: ClaseDeclaracionIca | null;
  tipo: "inicial" | "correccion";
  numero: string | null;
  numeroCorregido: string | null;
  establecimiento: string | null;
  anio: number | null;
  mesFinal: number | null;
  periodicidad: PeriodicidadIca | null;
  origenPeriodo: OrigenPeriodoIca | null;
  periodoImpreso: string | null;
  presentada: boolean | null;
  constancia: string | null;
  borrador: boolean;
  senalesBorrador: string | null;
  opcionUso: DeclaracionLeidaIca["opcionUso"];
  /** El tipo de sanción que marca el formulario: solo una pista junto a las sanciones. */
  tipoSancionMarcado: DeclaracionLeidaIca["tipoSancionMarcado"];
  /** El tipo de cada sanción con valor (10 y 11): lo elige quien revisa. */
  tiposSancion: TiposSancionIca;
  /** Campo 10. */
  fechaPresentacion: FechaLeidaIca | null;
  /** Referencia del campo 1 (manda el calendario de vencimientos del municipio). */
  fechaLimite: FechaLeidaIca | null;
  /** La fecha de pago (en pausa): la escribe el usuario (AAAA-MM-DD). */
  fechaPago: string | null;
};

export type EstadoRevisionIca = {
  cabecera: CabeceraRevisionIca;
  renglones: RenglonRevisionIca[];
  /** Campos declarados «No viene en el formulario». */
  ausentes: ClaveCampoRevisionIca[];
  /** De esos, los que se proponen por la última declaración confirmada del municipio (sin decidir). */
  ausentesPropuestos: ClaveCampoRevisionIca[];
  /** La base gravable (4) no viene y se calcula con la tarifa: de qué renglones. Solo cuenta con la base en `ausentes`. */
  baseCalculada: BaseCalculadaIca | null;
  /** Ese cálculo es el que se propone por lo recordado del municipio y del cliente (sin decidir). */
  baseCalculadaPropuesta: boolean;
  /** Por qué la suma de los campos no da el total a pagar: sin ella, esa diferencia impide confirmar. */
  explicacionSuma: string | null;
};

/**
 * Los campos que se pueden declarar «No viene en el formulario»: los de dinero que se piden, la ReteICA
 * a terceros (7), la presentación (2) y el radicado (3).
 */
export const CAMPOS_AUSENTABLES_ICA: readonly ClaveCampoRevisionIca[] = [...CAMPOS_DINERO_PEDIDOS_ICA, CAMPO_RETEICA_ICA, "fecha_presentacion", "radicado"];
const AUSENTABLES: ReadonlySet<string> = new Set(CAMPOS_AUSENTABLES_ICA);

/** La autorretención (5), el total a pagar (13) y la ReteICA a terceros (7) no se marcan en bloque: se buscan o se marcan uno por uno. */
const NO_SE_MARCAN_EN_BLOQUE: ReadonlySet<string> = new Set(["autorretencion_ica", "total_a_pagar", CAMPO_RETEICA_ICA]);

const ordenCampo = (k: string) => (CLAVES_CAMPOS_REVISION_ICA as readonly string[]).indexOf(k);
const ordenarCampos = (ks: Iterable<ClaveCampoRevisionIca>) => [...new Set(ks)].sort((a, b) => ordenCampo(a) - ordenCampo(b));

/** Un renglón de la revisión, como lo ve la lectura. */
export function campoLeidoDeRenglon(r: RenglonRevisionIca): CampoLeidoIca {
  return { orden: r.orden, renglon: r.renglon, rotulo: r.rotulo, columna: r.columna, seccion: r.seccion, valorTexto: r.valorTexto, valor: r.valor, campo: r.campo, origenCampo: r.origenCampo, llave: r.llave };
}

/** El estado de una lectura recién hecha (sin cambios del usuario). */
export function estadoDesdeLecturaIca(d: DeclaracionLeidaIca, periodo: PeriodoIca): EstadoRevisionIca {
  return {
    cabecera: {
      entidad: d.entidad,
      departamento: d.departamento,
      municipioDireccion: d.municipioDireccion,
      tituloFormulario: d.tituloFormulario,
      codigoFormato: d.codigoFormato,
      nit: d.nit,
      dv: d.dv,
      razonSocial: d.razonSocial,
      clase: d.clase,
      tipo: d.tipo,
      numero: d.numero,
      numeroCorregido: d.numeroCorregido,
      establecimiento: d.establecimiento,
      anio: d.anio,
      mesFinal: periodo.mesFinal,
      periodicidad: periodo.periodicidad,
      origenPeriodo: periodo.origen,
      periodoImpreso: d.periodoImpreso,
      presentada: d.presentada,
      constancia: d.constancia,
      borrador: d.borrador,
      senalesBorrador: d.senalesBorrador,
      opcionUso: d.opcionUso,
      tipoSancionMarcado: d.tipoSancionMarcado,
      tiposSancion: d.tiposSancion,
      fechaPresentacion: d.fechaPresentacion,
      fechaLimite: d.fechaLimite,
      fechaPago: null,
    },
    renglones: d.campos.map((c) => ({ ...c, digitado: false, corregido: false, valorLeido: c.valorTexto, campoIa: c.campo, comoEn: [] })),
    ausentes: [],
    ausentesPropuestos: [],
    baseCalculada: null,
    baseCalculadaPropuesta: false,
    explicacionSuma: null,
  };
}

/** Un renglón guardado en `campo_declaracion_ica`. */
export type RenglonGuardadoIca = {
  orden: number;
  renglon: string | null;
  rotulo: string;
  columna: string | null;
  seccion: string | null;
  valorTexto: string;
  valor: number | null;
  campo: string | null;
  origenCampo: string | null;
  llave: string;
  digitado: boolean;
  corregido: boolean;
};

/**
 * La cabecera guardada en `declaracion_ica_cargada` (lo que pudo cambiar el usuario). El año no está:
 * la columna `anio` es el del cargue donde se subió; el año leído sale de la lectura y, si el
 * usuario lo corrigió, de `corregido_a_mano`.
 */
export type CabeceraGuardadaIca = {
  mesFinal: number | null;
  periodicidad: string | null;
  clase: string | null;
  tipo: string;
  numero: string | null;
  numeroCorregido: string | null;
  establecimiento: string | null;
  /** AAAA-MM-DD. */
  fechaPresentacion: string | null;
  fechaPago: string | null;
  tiposSancion: TiposSancionIca;
};

const ORIGENES_CAMPO: ReadonlySet<string> = new Set<OrigenCampoIca>(["homologado", "otro_municipio", "parecido", "ia", "usuario"]);
const esPeriodicidad = (p: string | null): p is PeriodicidadIca => p === "Mensual" || p === "Bimestral";

/** Las claves válidas de un `campos_ausentes` guardado; null si nunca se revisó. */
export function leerAusentesGuardados(json: unknown): ClaveCampoRevisionIca[] | null {
  if (!Array.isArray(json)) return null;
  return ordenarCampos(json.filter((k): k is ClaveCampoRevisionIca => typeof k === "string" && AUSENTABLES.has(k)));
}

/**
 * El estado de una declaración guardada: la lectura (para lo leído y la propuesta de la IA), los
 * renglones y la cabecera tal como quedaron. Los «No viene» de la última confirmada del municipio
 * (`ausentesAnterior`) se proponen en los campos que aquí siguen sin valor y sin «No viene», también
 * cuando la declaración ya se guardó (`ausentesGuardados` no null: se revisó antes de confirmar esa
 * otra); si entre ellos está la base gravable, con el cálculo recordado (`memoriaBase`).
 */
export function estadoDesdeGuardadoIca(args: {
  leida: DeclaracionLeidaIca;
  periodoLeido: PeriodoIca;
  cabecera: CabeceraGuardadaIca;
  renglones: readonly RenglonGuardadoIca[];
  ausentesGuardados: ClaveCampoRevisionIca[] | null;
  ausentesAnterior?: readonly string[] | null;
  /** El año que escribió el usuario (de `corregido_a_mano`). */
  anioCorregido?: number | null;
  /** El cálculo de la base gravable guardado (de `base_calculada`). */
  baseGuardada?: BaseCalculadaGuardadaIca | null;
  /** Lo recordado para proponer ese cálculo en una declaración sin revisar. */
  memoriaBase?: MemoriaBaseCalculadaIca | null;
  /** La explicación de la diferencia en la suma (de `explicacion_suma`). */
  explicacionSuma?: string | null;
}): EstadoRevisionIca {
  const base = estadoDesdeLecturaIca(args.leida, args.periodoLeido);
  const leidos = new Map(base.renglones.map((r) => [r.orden, r]));
  const renglones: RenglonRevisionIca[] = [...args.renglones]
    .sort((a, b) => a.orden - b.orden)
    .map((g) => {
      const leido = g.digitado ? null : leidos.get(g.orden);
      const mismo = leido && leido.llave === g.llave ? leido : null;
      return {
        orden: g.orden,
        renglon: g.renglon,
        rotulo: g.rotulo,
        columna: g.columna,
        seccion: g.seccion,
        valorTexto: g.valorTexto,
        valor: g.valor,
        campo: esClasificacionIca(g.campo) ? g.campo : null,
        origenCampo: g.origenCampo && ORIGENES_CAMPO.has(g.origenCampo) ? (g.origenCampo as OrigenCampoIca) : null,
        llave: g.llave,
        digitado: g.digitado,
        corregido: g.corregido,
        valorLeido: g.digitado ? null : (mismo?.valorLeido ?? g.valorTexto),
        campoIa: mismo?.campoIa ?? null,
        comoEn: [],
      };
    });
  const c = args.cabecera;
  const leidaPresentacion = base.cabecera.fechaPresentacion;
  const cabecera: CabeceraRevisionIca = {
    ...base.cabecera,
    anio: args.anioCorregido ?? base.cabecera.anio,
    mesFinal: c.mesFinal,
    periodicidad: esPeriodicidad(c.periodicidad) ? c.periodicidad : base.cabecera.periodicidad,
    origenPeriodo: c.mesFinal === base.cabecera.mesFinal ? base.cabecera.origenPeriodo : "usuario",
    clase: c.clase === "auto" || c.clase === "rete_auto" || c.clase === "ica" ? c.clase : null,
    tipo: c.tipo === "correccion" ? "correccion" : "inicial",
    numero: c.numero,
    numeroCorregido: c.numeroCorregido,
    establecimiento: c.establecimiento,
    // La fecha guardada manda. Si no hay, la leída: convertida, llega puesta (también en una leída
    // antes de que se supiera convertir su forma); sin convertir, sigue avisando.
    fechaPresentacion: c.fechaPresentacion ? { texto: c.fechaPresentacion, iso: c.fechaPresentacion } : leidaPresentacion,
    fechaPago: c.fechaPago,
    tiposSancion: c.tiposSancion,
  };
  const estado: EstadoRevisionIca = {
    cabecera,
    renglones,
    ausentes: [],
    ausentesPropuestos: [],
    baseCalculada: null,
    baseCalculadaPropuesta: false,
    explicacionSuma: limpiarExplicacionSumaIca(args.explicacionSuma),
  };
  if (args.ausentesGuardados) {
    const guardados = normalizarAusentes(estado, args.ausentesGuardados);
    const recordados = proponerAusentesIca(estado, args.ausentesAnterior ?? []).filter((k) => !guardados.includes(k));
    const baseGuardada = guardados.includes("base") ? baseCalculadaDeGuardadaIca(renglones, args.baseGuardada ?? null) : null;
    const basePropuesta = recordados.includes("base") ? proponerBaseCalculadaIca(renglones, args.memoriaBase) : null;
    return {
      ...estado,
      ausentes: ordenarCampos([...guardados, ...recordados]),
      ausentesPropuestos: recordados,
      baseCalculada: baseGuardada ?? basePropuesta,
      baseCalculadaPropuesta: baseGuardada == null && basePropuesta != null,
    };
  }
  const propuestos = proponerAusentesIca(estado, args.ausentesAnterior ?? []);
  const baseCalculada = propuestos.includes("base") ? proponerBaseCalculadaIca(renglones, args.memoriaBase) : null;
  return { ...estado, ausentes: propuestos, ausentesPropuestos: propuestos, baseCalculada, baseCalculadaPropuesta: baseCalculada != null };
}

// ---------------------------------------------------------------------------------------------
// Campos que faltan y «No viene en el formulario»
// ---------------------------------------------------------------------------------------------

/** ¿El campo tiene algún renglón (leído o escrito)? Para la presentación y el radicado, también la cabecera. */
export function campoPresenteIca(estado: EstadoRevisionIca, campo: ClaveCampoRevisionIca): boolean {
  if (campo === "fecha_presentacion") return estado.cabecera.fechaPresentacion?.iso != null;
  if (campo === "radicado") return !!estado.cabecera.numero;
  return estado.renglones.some((r) => r.campo === campo);
}

/** Quita de los ausentes los que ya tienen valor y los que no se pueden declarar ausentes. */
function normalizarAusentes(estado: EstadoRevisionIca, ausentes: readonly string[]): ClaveCampoRevisionIca[] {
  return ordenarCampos(ausentes.filter((k): k is ClaveCampoRevisionIca => AUSENTABLES.has(k) && !campoPresenteIca(estado, k as ClaveCampoRevisionIca)));
}

/** Los campos de dinero que se piden: del 4 al 13 sin el 7 ni el 9 y, en retención y autorretención, la ReteICA a terceros (7). */
export function camposDineroPedidosIca(clase: string | null | undefined): ClaveCampoRevisionIca[] {
  return pideReteicaIca(clase) ? ordenarCampos([...CAMPOS_DINERO_PEDIDOS_ICA, CAMPO_RETEICA_ICA]) : [...CAMPOS_DINERO_PEDIDOS_ICA];
}

/** Los campos de dinero que se piden, sin renglón y sin declarar «No viene en el formulario». */
export function camposFaltantesIca(estado: EstadoRevisionIca): ClaveCampoRevisionIca[] {
  const ausentes = new Set<string>(estado.ausentes);
  return camposDineroPedidosIca(estado.cabecera.clase).filter((k) => !ausentes.has(k) && !campoPresenteIca(estado, k));
}

/**
 * «Marcar los que faltan como No viene»: todos los campos de dinero que faltan, salvo la autorretención
 * (5), el total a pagar (13) y la ReteICA a terceros (7), que se buscan en la lectura o se marcan uno por uno.
 */
export function marcarFaltantesComoAusentesIca(estado: EstadoRevisionIca): EstadoRevisionIca {
  const nuevos = camposFaltantesIca(estado).filter((k) => !NO_SE_MARCAN_EN_BLOQUE.has(k));
  return { ...estado, ausentes: ordenarCampos([...estado.ausentes, ...nuevos]) };
}

/**
 * Ausencias recordadas: lo que se declaró «No viene» en la última declaración confirmada del
 * municipio se propone aquí, si también falta.
 */
export function proponerAusentesIca(estado: EstadoRevisionIca, ausentesAnterior: readonly string[]): ClaveCampoRevisionIca[] {
  return normalizarAusentes(estado, ausentesAnterior);
}

// ---------------------------------------------------------------------------------------------
// Precedencia
// ---------------------------------------------------------------------------------------------

/**
 * Aplica la precedencia de la homologación a los renglones que no tocó el usuario. Las sanciones van
 * por su posición en el formulario (10 y 11), así que la homologación las resuelve como a los demás
 * campos; su tipo no sale de aquí: lo elige quien revisa.
 */
export function prepararEstadoIca(estado: EstadoRevisionIca, municipioId: number, homologaciones: readonly HomologacionIca[]): EstadoRevisionIca {
  return { ...estado, renglones: aplicarPrecedenciaIca(estado.renglones, municipioId, homologaciones) };
}

/** Lo que se propone para un renglón leído sin contar lo que eligió el usuario («Volver a lo propuesto»). */
export type PropuestaRenglonIca = { orden: number; campo: ClasificacionIca | null; origenCampo: OrigenCampoIca | null; comoEn: string[] };

/**
 * La propuesta de cada renglón leído (homologación, parecido, otro municipio o IA), también de los que el usuario ya clasificó y guardó: así «Volver a lo propuesto» sirve
 * después de guardar.
 */
export function propuestasRenglonesIca(estado: EstadoRevisionIca, municipioId: number, homologaciones: readonly HomologacionIca[]): PropuestaRenglonIca[] {
  const sinUsuario = { ...estado, renglones: estado.renglones.map((r) => (!r.digitado && r.origenCampo === "usuario" ? { ...r, origenCampo: null } : r)) };
  return prepararEstadoIca(sinUsuario, municipioId, homologaciones)
    .renglones.filter((r) => !r.digitado)
    .map((r) => ({ orden: r.orden, campo: r.campo, origenCampo: r.origenCampo, comoEn: r.comoEn }));
}

// ---------------------------------------------------------------------------------------------
// Controles
// ---------------------------------------------------------------------------------------------

/** Otra declaración (no descartada) del cliente, el municipio y el año. */
export type OtraDeclaracionIca = {
  id: number;
  mesFinal: number | null;
  numero: string | null;
  establecimiento: string | null;
  tipo: string;
  estado: string;
};

/** El contexto de los controles en «Revisar»: lo que depende del período se resuelve con el estado. */
export type ContextoRevisionIca = Omit<ContextoControlesIca, "ausentes" | "vencimientoCalendario" | "otrasDelPeriodo"> & {
  /** Vencimientos del calendario del municipio en el año, con la periodicidad elegida y el último dígito del NIT del cliente: mes final → AAAA-MM-DD. */
  vencimientos: Record<number, string>;
  /** Las demás declaraciones no descartadas del cliente, el municipio y el año. */
  otras: readonly OtraDeclaracionIca[];
};

/** La declaración como la ven los controles. */
export function declaracionDeEstadoIca(estado: EstadoRevisionIca): DeclaracionLeidaIca {
  const c = estado.cabecera;
  return {
    entidad: c.entidad,
    departamento: c.departamento,
    municipioDireccion: c.municipioDireccion,
    tituloFormulario: c.tituloFormulario,
    codigoFormato: c.codigoFormato,
    clase: c.clase,
    nit: c.nit,
    dv: c.dv,
    razonSocial: c.razonSocial,
    establecimiento: c.establecimiento,
    anio: c.anio,
    periodoImpreso: c.periodoImpreso,
    periodoNumero: null,
    periodicidadLeida: c.periodicidad,
    opcionUso: c.opcionUso,
    tipo: c.tipo,
    numeroCorregido: c.numeroCorregido,
    presentada: c.presentada,
    constancia: c.constancia,
    borrador: c.borrador,
    senalesBorrador: c.senalesBorrador,
    tipoSancionMarcado: c.tipoSancionMarcado,
    tiposSancion: c.tiposSancion,
    numero: c.numero,
    fechaPresentacion: c.fechaPresentacion,
    fechaLimite: c.fechaLimite,
    campos: estado.renglones,
  };
}

/** Las demás declaraciones del mismo período. */
export function otrasDelPeriodoIca(estado: EstadoRevisionIca, otras: readonly OtraDeclaracionIca[]): OtraDeclaracionIca[] {
  const mes = estado.cabecera.mesFinal;
  return mes == null ? [] : otras.filter((o) => o.mesFinal === mes);
}

/** Los controles y la suma del estado (en cada cambio). */
export function controlesRevisionIca(estado: EstadoRevisionIca, ctx: ContextoRevisionIca): { controles: ControlIca[]; suma: SumaIca | null } {
  const c = estado.cabecera;
  const periodo: PeriodoIca = { mesFinal: c.mesFinal, periodicidad: c.periodicidad, origen: c.origenPeriodo };
  const { vencimientos, otras, ...base } = ctx;
  const delPeriodo = otrasDelPeriodoIca(estado, otras);
  const r = controlesDeclaracionIca(declaracionDeEstadoIca(estado), periodo, {
    ...base,
    ausentes: estado.ausentes,
    vencimientoCalendario: c.mesFinal == null ? undefined : (vencimientos[c.mesFinal] ?? null),
    otrasDelPeriodo: delPeriodo,
  });
  // Ya confirmada otra del mismo período: al confirmar se pregunta si es corrección u otro establecimiento.
  const confirmadas = delPeriodo.filter((o) => o.estado === "confirmado");
  const controles = r.controles.map((k) =>
    k.clave === "periodo_repetido" && confirmadas.length > 0 && relacionConConfirmadasIca(c, confirmadas) === "preguntar"
      ? { ...k, mensaje: `${k.mensaje} Ya hay ${confirmadas.length === 1 ? "una confirmada" : `${confirmadas.length} confirmadas`}: al confirmar se pregunta.` }
      : k,
  );
  return { controles: [...explicarSumaIca(controles, estado.explicacionSuma), ...controlesBaseCalculadaIca(estado)], suma: r.suma };
}

/** Lo que se agrega al aviso de la suma mientras falta la explicación. */
const PIDE_EXPLICACION_SUMA = " Explica la diferencia para confirmar.";

/** La explicación, corta, dentro del mensaje del control (la completa va en su recuadro). */
const citaExplicacionIca = (texto: string) => (texto.length > 160 ? `${texto.slice(0, 159).trimEnd()}…` : texto);

/**
 * La diferencia en la suma siempre pide una explicación: sin ella impide confirmar (se resuelve
 * escribiéndola aquí, en ámbar); con ella, queda resuelta (`suma_explicada`, en verde).
 */
export function explicarSumaIca(controles: readonly ControlIca[], explicacion: string | null): ControlIca[] {
  return controles.map((k) => {
    if (k.clave !== "suma") return k;
    if (explicacion) return { clave: "suma_explicada", nivel: "informativa", mensaje: `${k.mensaje} Explicada: «${citaExplicacionIca(explicacion)}».` };
    return { ...k, nivel: "bloquea", mensaje: `${k.mensaje}${PIDE_EXPLICACION_SUMA}` };
  });
}

const listaEntreComillas = (nombres: readonly string[]) => nombres.map((n) => `«${n}»`).join(", ");

/**
 * Los controles de la base gravable calculada: un renglón con valor y sin tarifa impide confirmar (se
 * resuelve escribiéndola), y también un cálculo en 0 cuando la autorretención (5) tiene valor (se
 * resuelve eligiendo el renglón que lo trae); un renglón recordado que no está en esta lectura avisa,
 * porque la base puede quedar corta.
 */
export function controlesBaseCalculadaIca(estado: EstadoRevisionIca): ControlIca[] {
  if (!estado.baseCalculada || !estado.ausentes.includes("base")) return [];
  const p = pendientesBaseCalculadaIca(estado.renglones, estado.baseCalculada);
  const campo = etiquetaCortaCampoIca("base");
  const controles: ControlIca[] = [];
  if (p.sinTarifa.length > 0) {
    controles.push({
      clave: "base_tarifa",
      nivel: "bloquea",
      mensaje:
        p.sinTarifa.length === 1
          ? `Falta la tarifa de ${listaEntreComillas(p.sinTarifa)} para calcular la base gravable (${campo}): escríbela en «Cambiar el cálculo».`
          : `Faltan las tarifas de ${listaEntreComillas(p.sinTarifa)} para calcular la base gravable (${campo}): escríbelas en «Cambiar el cálculo».`,
    });
  }
  if (baseCalculadaEnCeroIca(estado)) {
    controles.push({
      clave: "base_en_cero",
      nivel: "bloquea",
      mensaje: `Los renglones con que se calcula la base gravable (${campo}) no traen valor y la autorretención (${etiquetaCortaCampoIca("autorretencion_ica")}) sí: elige en «Cambiar el cálculo» el renglón que lo trae, o quita el cálculo.`,
    });
  }
  if (p.sinEncontrar.length > 0) {
    controles.push({
      clave: "base_renglon",
      nivel: "informativa",
      mensaje: `La base gravable (${campo}) de este municipio se calcula con ${listaEntreComillas(p.sinEncontrar)}, que no ${p.sinEncontrar.length === 1 ? "está" : "están"} en esta lectura${
        p.sinRenglones ? ": la base queda sin calcular" : ": la base puede quedar corta"
      }. Revisa el cálculo en el campo ${campo}.`,
    });
  }
  return controles;
}

/** El cálculo de la base da 0 (ninguno de sus renglones trae valor) y la autorretención (5) tiene valor: no puede ser. */
function baseCalculadaEnCeroIca(estado: EstadoRevisionIca): boolean {
  if (!estado.baseCalculada || calcularBaseIca(estado.renglones, estado.baseCalculada).total !== 0) return false;
  return Number(materializarCamposIca(estado).autorretencionIca ?? 0) !== 0;
}

/**
 * Los controles de una declaración ya confirmada. Al confirmarla no faltaba ningún campo, así que un
 * campo de dinero sin renglón ni «No viene» es uno que se empezó a pedir después (los saldos a favor,
 * 9 y 14): el aviso de campos que faltan no se muestra; en la tabla, ese campo dice «No se pedía al
 * confirmar».
 */
export const controlesDeConfirmadaIca = (controles: readonly ControlIca[]): ControlIca[] =>
  controles
    .filter((k) => k.clave !== "campos_faltantes")
    // Confirmada antes de que se pidiera la explicación de la suma: solo avisa.
    .map((k) => (k.clave === "suma" ? { ...k, nivel: "informativa" as const, mensaje: k.mensaje.replace(PIDE_EXPLICACION_SUMA, " Se confirmó sin explicación.") } : k));

/** ¿Algo impide confirmar? */
export const impidenConfirmarIca = (controles: readonly ControlIca[]) => controles.filter((k) => k.nivel === "bloquea");

/** Los que impiden confirmar y se resuelven aquí mismo eligiendo: clasificar un renglón, «No viene», el tipo de cada sanción. */
const SE_RESUELVEN_ELIGIENDO: ReadonlySet<string> = new Set(["campo_2", "campo_8", "campo_8_varios", "campos_faltantes", "sin_clasificar", "sancion_tipo", "base_tarifa", "base_en_cero", "suma"]);

/**
 * El color de un control en «Revisar» (docs/alertas-niveles.md): los avisos, azul claro; lo que
 * impide confirmar y se contesta eligiendo, ámbar; lo que exige corregir un dato (municipio, año,
 * período, un valor ilegible), magenta.
 */
export function nivelAlertaControlIca(c: Pick<ControlIca, "clave" | "nivel">): NivelAlerta {
  if (c.clave === "suma_explicada") return "resuelta";
  if (c.nivel !== "bloquea") return "informativa";
  return SE_RESUELVEN_ELIGIENDO.has(c.clave) ? "accion" : "bloquea";
}

// ---------------------------------------------------------------------------------------------
// Cambios del usuario
// ---------------------------------------------------------------------------------------------

/** Lo que manda la pantalla al guardar o confirmar. */
export type CambiosRevisionIca = {
  cabecera: {
    anio: number | null;
    mesFinal: number | null;
    periodicidad: PeriodicidadIca | null;
    clase: ClaseDeclaracionIca | null;
    tipo: "inicial" | "correccion";
    numero: string | null;
    numeroCorregido: string | null;
    establecimiento: string | null;
    fechaPresentacion: string | null;
    fechaPago: string | null;
    /** El tipo de cada sanción (10 y 11). */
    tiposSancion: TiposSancionIca;
  };
  /** Cada renglón leído: su campo, si lo eligió el usuario y su valor. */
  renglones: { orden: number; campo: ClasificacionIca | null; aMano: boolean; valorTexto: string }[];
  /** Valores escritos para campos de dinero que no se leyeron. */
  digitados: { campo: ClaveCampoRevisionIca; valorTexto: string }[];
  ausentes: ClaveCampoRevisionIca[];
  /** El cálculo de la base gravable; null = no se calcula. Sin el dato (una pantalla abierta desde antes), no se toca. */
  baseCalculada?: BaseCalculadaIca | null;
  /** La explicación de la diferencia en la suma, tal como se escribe. Sin el dato, no se toca. */
  explicacionSuma?: string | null;
};

/** Los cambios que representa un estado (para mandarlos al servidor). */
export function cambiosDeEstadoIca(estado: EstadoRevisionIca): CambiosRevisionIca {
  const c = estado.cabecera;
  return {
    cabecera: {
      anio: c.anio,
      mesFinal: c.mesFinal,
      periodicidad: c.periodicidad,
      clase: c.clase,
      tipo: c.tipo,
      numero: c.numero,
      numeroCorregido: c.numeroCorregido,
      establecimiento: c.establecimiento,
      fechaPresentacion: c.fechaPresentacion?.iso ?? null,
      fechaPago: c.fechaPago,
      tiposSancion: c.tiposSancion,
    },
    renglones: estado.renglones.filter((r) => !r.digitado).map((r) => ({ orden: r.orden, campo: r.campo, aMano: r.origenCampo === "usuario", valorTexto: r.valorTexto })),
    digitados: estado.renglones.filter((r) => r.digitado && r.campo != null).map((r) => ({ campo: r.campo as ClaveCampoRevisionIca, valorTexto: r.valorTexto })),
    ausentes: estado.ausentes,
    baseCalculada: estado.baseCalculada,
    explicacionSuma: estado.explicacionSuma,
  };
}

/** Lo más largo que se guarda de la explicación de la diferencia en la suma. */
export const LARGO_EXPLICACION_SUMA_ICA = 1000;

/** La explicación sin espacios de sobra y recortada; null si queda vacía. */
export function limpiarExplicacionSumaIca(texto: string | null | undefined): string | null {
  const t = (texto ?? "").trim().slice(0, LARGO_EXPLICACION_SUMA_ICA);
  return t === "" ? null : t;
}

/** El valor de un renglón de dinero; null en fechas y textos, o si no es un importe. */
function valorDeTexto(campo: ClasificacionIca | null, valorTexto: string): number | null {
  if (campo != null && definicionCampoIca(campo).tipo !== "dinero") return null;
  return convertirImporte(valorTexto);
}

/** Llave de un valor escrito por el usuario: no es un rótulo del formulario y no se homologa. */
export const llaveDigitadoIca = (campo: ClaveCampoRevisionIca) => `DIGITADO|${campo}|1`;

const limpio = (s: string | null | undefined, max: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return t === "" ? null : t;
};

/**
 * Aplica los cambios de la pantalla al estado (el del servidor: manda en lo que el usuario no tocó).
 * Un renglón que se devuelve a lo propuesto («aMano» en falso) y estaba guardado como del usuario
 * toma su propuesta. Devuelve el estado nuevo o el motivo por el que no se pueden aplicar.
 */
export function aplicarCambiosRevisionIca(
  estado: EstadoRevisionIca,
  cambios: CambiosRevisionIca,
  propuestas: readonly PropuestaRenglonIca[] = [],
): { ok: true; estado: EstadoRevisionIca } | { ok: false; message: string } {
  const porOrden = new Map(cambios.renglones.map((r) => [r.orden, r]));
  const propuestaDe = new Map(propuestas.map((p) => [p.orden, p]));
  const leidos = estado.renglones.filter((r) => !r.digitado);
  for (const orden of porOrden.keys()) {
    if (!leidos.some((r) => r.orden === orden)) return { ok: false, message: "La declaración cambió mientras la revisabas. Recarga la página." };
  }
  const renglones: RenglonRevisionIca[] = leidos.map((r) => {
    const c = porOrden.get(r.orden);
    if (!c) return r;
    const p = !c.aMano && r.origenCampo === "usuario" ? propuestaDe.get(r.orden) : undefined;
    const campo = c.aMano ? c.campo : p ? p.campo : r.campo;
    const origenCampo: OrigenCampoIca | null = c.aMano ? "usuario" : p ? p.origenCampo : r.origenCampo;
    const valorTexto = c.valorTexto.trim() === (r.valorTexto ?? "").trim() ? r.valorTexto : c.valorTexto.trim().slice(0, 60);
    return {
      ...r,
      campo,
      origenCampo,
      comoEn: c.aMano ? [] : p ? p.comoEn : r.comoEn,
      valorTexto,
      valor: valorDeTexto(campo, valorTexto),
      corregido: r.valorLeido != null && valorTexto.trim() !== r.valorLeido.trim(),
    };
  });

  // Valores escritos: uno por campo, solo de dinero y solo si ningún renglón leído lo alimenta.
  const vistos = new Set<string>();
  let siguiente = Math.max(0, ...estado.renglones.map((r) => r.orden)) + 1;
  for (const d of cambios.digitados) {
    if (!(CAMPOS_DINERO_ICA as readonly string[]).includes(d.campo)) {
      return { ok: false, message: `Solo se escriben a mano los campos de dinero (${numeroCampoIca("base")} a ${numeroCampoIca("saldo_a_favor")}).` };
    }
    if (vistos.has(d.campo)) return { ok: false, message: `El campo ${etiquetaCortaCampoIca(d.campo)} viene dos veces.` };
    vistos.add(d.campo);
    const def = definicionCampoIca(d.campo);
    const etiqueta = etiquetaCortaCampoIca(d.campo);
    if (renglones.some((r) => r.campo === d.campo)) {
      return { ok: false, message: `El campo ${etiqueta} ya tiene un renglón leído: corrige su valor en «Campos leídos».` };
    }
    const valorTexto = d.valorTexto.trim().slice(0, 60);
    const valor = convertirImporte(valorTexto);
    if (valor == null) return { ok: false, message: `El valor del campo ${etiqueta} («${valorTexto}») no es un importe.` };
    renglones.push({
      orden: siguiente++,
      renglon: null,
      rotulo: def.nombre,
      columna: null,
      seccion: null,
      valorTexto,
      valor,
      campo: d.campo,
      origenCampo: "usuario",
      llave: llaveDigitadoIca(d.campo),
      digitado: true,
      corregido: false,
      valorLeido: null,
      campoIa: null,
      comoEn: [],
    });
  }

  const k = cambios.cabecera;
  if (k.anio != null && (!Number.isInteger(k.anio) || k.anio < 2000 || k.anio > 2100)) return { ok: false, message: "Año inválido." };
  if (k.mesFinal != null && (!Number.isInteger(k.mesFinal) || k.mesFinal < 1 || k.mesFinal > 12)) return { ok: false, message: "Período inválido." };
  if (k.mesFinal != null && k.periodicidad && !esMesFinalValido(k.periodicidad, k.mesFinal)) {
    return { ok: false, message: `${nombreMes(k.mesFinal).replace(/^./, (x) => x.toUpperCase())} no cierra un período ${k.periodicidad.toLowerCase()}.` };
  }
  for (const [nombre, f] of [["presentación", k.fechaPresentacion], ["pago", k.fechaPago]] as const) {
    if (f != null && convertirFechaIca(f) !== f) return { ok: false, message: `La fecha de ${nombre} no es válida.` };
  }
  const antes = estado.cabecera;
  const fechaPresentacion: FechaLeidaIca | null = k.fechaPresentacion
    ? { texto: k.fechaPresentacion, iso: k.fechaPresentacion }
    : antes.fechaPresentacion && !antes.fechaPresentacion.iso
      ? antes.fechaPresentacion
      : null;
  const periodoCambio = k.mesFinal !== antes.mesFinal || k.periodicidad !== antes.periodicidad;
  const cabecera: CabeceraRevisionIca = {
    ...antes,
    anio: k.anio,
    mesFinal: k.mesFinal,
    periodicidad: k.periodicidad,
    origenPeriodo: periodoCambio ? "usuario" : antes.origenPeriodo,
    clase: k.clase,
    tipo: k.tipo,
    numero: limpio(k.numero, 60),
    numeroCorregido: k.tipo === "correccion" ? limpio(k.numeroCorregido, 60) : null,
    establecimiento: limpio(k.establecimiento, 120),
    fechaPresentacion,
    fechaPago: k.fechaPago,
    tiposSancion: normalizarTiposSancionIca(k.tiposSancion),
  };
  const nuevo: EstadoRevisionIca = {
    cabecera,
    renglones,
    ausentes: [],
    ausentesPropuestos: [],
    baseCalculada: null,
    baseCalculadaPropuesta: false,
    explicacionSuma: cambios.explicacionSuma === undefined ? estado.explicacionSuma : limpiarExplicacionSumaIca(cambios.explicacionSuma),
  };
  const ausentes = normalizarAusentes(nuevo, cambios.ausentes);
  const propuestos = new Set<string>(estado.ausentesPropuestos);
  // La base se calcula solo mientras esté «No viene»: si ya tiene un renglón o «Sí viene», el cálculo se suelta.
  const pedida = cambios.baseCalculada === undefined ? estado.baseCalculada : cambios.baseCalculada;
  let baseCalculada: BaseCalculadaIca | null = null;
  if (pedida && ausentes.includes("base")) {
    const validada = validarBaseCalculadaIca(renglones, pedida);
    if (!validada.ok) return validada;
    baseCalculada = validada.base;
  }
  const baseCalculadaPropuesta = estado.baseCalculadaPropuesta && baseCalculada != null && mismaBaseCalculadaIca(baseCalculada, estado.baseCalculada);
  return { ok: true, estado: { ...nuevo, ausentes, ausentesPropuestos: ausentes.filter((a) => propuestos.has(a)), baseCalculada, baseCalculadaPropuesta } };
}

// ---------------------------------------------------------------------------------------------
// Lo corregido a mano
// ---------------------------------------------------------------------------------------------

export type DatoCabeceraIca = "anio" | "periodo" | "clase" | "tipo" | "numero" | "numeroCorregido" | "establecimiento" | "fechaPresentacion" | "fechaPago";
export type CambioCabeceraIca = { clave: DatoCabeceraIca; dato: string; leido: string | null; nuevo: string | null };
export type CambioValorIca = { orden: number; renglon: string | null; rotulo: string; leido: string; nuevo: string };

/** Lo que se guarda en `corregido_a_mano`: qué cambió el usuario frente a lo leído. */
export type CorreccionesIca = {
  cabecera: CambioCabeceraIca[];
  valores: CambioValorIca[];
  digitados: { campo: ClaveCampoRevisionIca; valor: string }[];
  ausentes: ClaveCampoRevisionIca[];
};

const textoPeriodo = (mesFinal: number | null, periodicidad: PeriodicidadIca | null) =>
  mesFinal == null ? null : periodicidad ? etiquetaMesFinal(periodicidad, mesFinal) : nombreMes(mesFinal);

/** Los datos de cabecera que se comparan, como texto. */
function datosCabecera(c: CabeceraRevisionIca): [DatoCabeceraIca, string, string | null][] {
  return [
    ["anio", "Año", c.anio == null ? null : String(c.anio)],
    ["periodo", "Período", textoPeriodo(c.mesFinal, c.periodicidad)],
    ["clase", "Clase", c.clase],
    ["tipo", "Tipo", c.tipo],
    ["numero", "Número", c.numero],
    ["numeroCorregido", "Número corregido", c.numeroCorregido],
    ["establecimiento", "Establecimiento", c.establecimiento],
    ["fechaPresentacion", "Fecha de presentación", c.fechaPresentacion?.iso ?? null],
    ["fechaPago", "Fecha de pago", c.fechaPago],
  ];
}

const igualTexto = (a: string | null, b: string | null) => normalizarTextoMunicipio(a) === normalizarTextoMunicipio(b);

/** Qué cambió el usuario frente a la lectura (`leida`: el estado de la lectura, sin cambios). */
export function correccionesAManoIca(leida: EstadoRevisionIca, estado: EstadoRevisionIca): CorreccionesIca {
  const antes = new Map(datosCabecera(leida.cabecera).map(([clave, , valor]) => [clave, valor]));
  const cabecera = datosCabecera(estado.cabecera)
    .filter(([clave, , nuevo]) => !igualTexto(antes.get(clave) ?? null, nuevo))
    .map(([clave, dato, nuevo]) => ({ clave, dato, leido: antes.get(clave) ?? null, nuevo }));
  const valores = estado.renglones
    .filter((r) => !r.digitado && r.valorLeido != null && r.valorTexto.trim() !== r.valorLeido.trim())
    .map((r) => ({ orden: r.orden, renglon: r.renglon, rotulo: r.rotulo, leido: r.valorLeido!, nuevo: r.valorTexto }));
  const digitados = estado.renglones.filter((r) => r.digitado && r.campo != null).map((r) => ({ campo: r.campo as ClaveCampoRevisionIca, valor: r.valorTexto }));
  return { cabecera, valores, digitados, ausentes: [...estado.ausentes] };
}

/** El año corregido a mano, leído de `corregido_a_mano` (null si no se corrigió). */
export function anioCorregidoIca(json: unknown): number | null {
  const cabecera = json && typeof json === "object" ? (json as { cabecera?: unknown }).cabecera : null;
  if (!Array.isArray(cabecera)) return null;
  const anio = cabecera.find((c) => c && typeof c === "object" && (c as { clave?: unknown }).clave === "anio") as { nuevo?: unknown } | undefined;
  const n = Number(anio?.nuevo);
  return anio && Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
}

/** Lo corregido a mano guardado, para mostrarlo; null si no hay o no se entiende. */
export function leerCorreccionesIca(json: unknown): CorreccionesIca | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Partial<Record<keyof CorreccionesIca, unknown>>;
  const lista = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  const c: CorreccionesIca = {
    cabecera: lista<CambioCabeceraIca>(j.cabecera).filter((x) => x && typeof x.dato === "string"),
    valores: lista<CambioValorIca>(j.valores).filter((x) => x && typeof x.rotulo === "string"),
    digitados: lista<{ campo: ClaveCampoRevisionIca; valor: string }>(j.digitados).filter((x) => x && typeof x.campo === "string" && esClasificacionIca(x.campo)),
    ausentes: lista<ClaveCampoRevisionIca>(j.ausentes).filter((x) => typeof x === "string" && esClasificacionIca(x)),
  };
  return hayCorreccionesIca(c) ? c : null;
}

/** ¿Hay algo que registrar? */
export const hayCorreccionesIca =(c: CorreccionesIca) => c.cabecera.length + c.valores.length + c.digitados.length + c.ausentes.length > 0;

/**
 * Los cambios de esta acción que exigen `impuestos:editar` (como en Retención): un valor leído que
 * cambia, un valor escrito a mano, el cálculo de la base gravable (sus renglones o sus tarifas) y el
 * año o el período. Se compara con lo guardado, no con la lectura: lo que corrigió otra persona antes
 * no se le cobra a quien confirma. Quitar el cálculo no lo exige: la base vuelve a «No viene».
 */
export function cambiosQueExigenEditarIca(antes: EstadoRevisionIca, despues: EstadoRevisionIca): string[] {
  const motivos: string[] = [];
  const previos = new Map(antes.renglones.filter((r) => !r.digitado).map((r) => [r.orden, r]));
  for (const r of despues.renglones) {
    if (r.digitado) continue;
    const p = previos.get(r.orden);
    if (p && p.valorTexto.trim() !== r.valorTexto.trim()) motivos.push(`el valor del ${r.renglon ? `renglón ${r.renglon}` : `«${r.rotulo}»`}`);
  }
  const digitados = (e: EstadoRevisionIca) => new Map(e.renglones.filter((r) => r.digitado).map((r) => [r.campo, r.valorTexto.trim()]));
  const da = digitados(antes);
  for (const [campo, valor] of digitados(despues)) {
    if (da.get(campo) !== valor && campo) motivos.push(`el valor escrito del campo ${definicionCampoIca(campo).numero}`);
  }
  if (despues.baseCalculada && !mismaBaseCalculadaIca({ ...despues.baseCalculada, sinEncontrar: [] }, antes.baseCalculada && { ...antes.baseCalculada, sinEncontrar: [] })) {
    motivos.push("el cálculo de la base gravable");
  }
  if (antes.cabecera.anio !== despues.cabecera.anio) motivos.push("el año");
  if (antes.cabecera.mesFinal !== despues.cabecera.mesFinal || antes.cabecera.periodicidad !== despues.cabecera.periodicidad) motivos.push("el período");
  return motivos;
}

// ---------------------------------------------------------------------------------------------
// Al confirmar
// ---------------------------------------------------------------------------------------------

/** Las columnas de dinero de `declaracion_ica_cargada` (D7), por campo. */
export const COLUMNA_DE_CAMPO_ICA = {
  base: "base",
  autorretencion_ica: "autorretencionIca",
  sancion_1: "sancion1",
  sancion_2: "sancion2",
  intereses: "intereses",
  bomberil: "bomberil",
  avisos_tableros: "avisosTableros",
  seguridad: "seguridad",
  retenciones_a_favor: "retencionesAFavor",
  total_a_pagar: "totalAPagar",
  reteica_terceros: "reteicaTerceros",
  saldo_favor_anterior: "saldoFavorAnterior",
  saldo_a_favor: "saldoAFavor",
  otro_suma: "otroSuma",
  otro_resta: "otroResta",
} as const satisfies Partial<Record<ClasificacionIca, string>>;

export type ColumnaValorIca = (typeof COLUMNA_DE_CAMPO_ICA)[keyof typeof COLUMNA_DE_CAMPO_ICA];
/** Las sumas de cada campo con dos decimales («337000.00»); null = sin renglones o «No viene». */
export type ValoresConfirmadosIca = Record<ColumnaValorIca, string | null>;

/** Se guardan en valor absoluto: lo que resta y el saldo a favor (14). */
const EN_VALOR_ABSOLUTO: ReadonlySet<string> = new Set([...CAMPOS_QUE_RESTAN_ICA, "saldo_a_favor"]);

/**
 * D7: la suma de los renglones de cada campo, en centavos para no arrastrar el error binario. Lo que
 * resta (8, 9 y «Otro valor que resta») y el saldo a favor (14) se guardan en valor absoluto, como se
 * suman en el control del total. La base gravable (4) que no viene y se calcula con la tarifa se
 * guarda con el resultado de ese cálculo (null si a algún renglón con valor le falta la tarifa).
 */
export function materializarCamposIca(estado: EstadoRevisionIca): ValoresConfirmadosIca {
  const ausentes = new Set<string>(estado.ausentes);
  const salida = {} as ValoresConfirmadosIca;
  for (const [campo, columna] of Object.entries(COLUMNA_DE_CAMPO_ICA) as [ClasificacionIca, ColumnaValorIca][]) {
    const filas = estado.renglones.filter((r) => r.campo === campo);
    if (campo === "base" && filas.length === 0 && ausentes.has(campo) && estado.baseCalculada) {
      const total = calcularBaseIca(estado.renglones, estado.baseCalculada).total;
      salida[columna] = total == null ? null : total.toFixed(2);
      continue;
    }
    if (filas.length === 0 || ausentes.has(campo)) {
      salida[columna] = null;
      continue;
    }
    const centavos = filas.reduce((s, r) => s + Math.round((EN_VALOR_ABSOLUTO.has(campo) ? Math.abs(r.valor ?? 0) : (r.valor ?? 0)) * 100), 0);
    salida[columna] = (centavos / 100).toFixed(2);
  }
  return salida;
}

/** Ya hay una confirmada del mismo municipio y período: ¿qué es esta frente a ella? */
export type RelacionPeriodoIca = "ninguna" | "correccion" | "establecimiento" | "preguntar";

/**
 * Sin otra confirmada del período, «ninguna». Si esta es una corrección, «correccion». Si las dos
 * traen establecimiento y es otro, «establecimiento». Si no, se le pregunta al usuario.
 */
export function relacionConConfirmadasIca(c: Pick<CabeceraRevisionIca, "tipo" | "establecimiento">, confirmadas: readonly Pick<OtraDeclaracionIca, "establecimiento">[]): RelacionPeriodoIca {
  if (confirmadas.length === 0) return "ninguna";
  if (c.tipo === "correccion") return "correccion";
  const propio = normalizarTextoMunicipio(c.establecimiento);
  if (propio && confirmadas.every((o) => normalizarTextoMunicipio(o.establecimiento) !== "" && normalizarTextoMunicipio(o.establecimiento) !== propio)) return "establecimiento";
  return "preguntar";
}

/**
 * La respuesta del usuario a «¿corrección u otro establecimiento?»: una corrección toma el número de
 * la confirmada (si hay una sola y no se escribió); otro establecimiento exige su nombre.
 */
export function aplicarRelacionIca(
  estado: EstadoRevisionIca,
  relacion: "correccion" | "establecimiento",
  confirmadas: readonly Pick<OtraDeclaracionIca, "numero">[],
  establecimiento?: string | null,
): { ok: true; estado: EstadoRevisionIca } | { ok: false; message: string } {
  const c = estado.cabecera;
  if (relacion === "correccion") {
    const numeroCorregido = c.numeroCorregido ?? (confirmadas.length === 1 ? confirmadas[0]!.numero : null);
    return { ok: true, estado: { ...estado, cabecera: { ...c, tipo: "correccion", numeroCorregido } } };
  }
  const nombre = limpio(establecimiento ?? c.establecimiento, 120);
  if (!nombre) return { ok: false, message: "Escribe el establecimiento (nombre, placa o matrícula) para distinguirla de la otra." };
  return { ok: true, estado: { ...estado, cabecera: { ...c, establecimiento: nombre } } };
}

// ---------------------------------------------------------------------------------------------
// Los campos, como se muestran
// ---------------------------------------------------------------------------------------------

/**
 * «no_se_pide»: sin renglón y no hace falta: la ReteICA a terceros (7) cuando la clase no es de
 * retención y autorretención. «no_se_pedia»: en una declaración ya confirmada, un campo de dinero que
 * se empezó a pedir después de confirmarla (ver `controlesDeConfirmadaIca`). «calculado»: la base
 * gravable (4) que no viene y se calcula con la tarifa (`calculo` trae el detalle).
 */
export type EstadoCampoIca = "encontrado" | "falta" | "no_viene" | "propuesto_no_viene" | "calculado" | "no_se_pide" | "no_se_pedia" | "informativo";

export type CampoResumenIca = {
  clave: ClaveResumenIca;
  numero: string;
  nombre: string;
  estado: EstadoCampoIca;
  /** Suma de los renglones (dinero) o el dato (fechas y número). */
  valor: string | null;
  /** «15, 16» o «escrito a mano». */
  renglones: string[];
  /** Cada renglón con su rótulo y su columna, como está en el formulario (para «De dónde sale»). */
  fuentes: FuenteCampoIca[];
  origenes: (OrigenCampoIca | null)[];
  /** Solo en «calculado»: renglón por renglón, si se propone por lo recordado y los recordados que no están. */
  calculo?: CalculoBaseIca & { propuesto: boolean; sinEncontrar: string[]; enCero: boolean };
};

export type FuenteCampoIca = { renglon: string | null; rotulo: string; columna: string | null; escrito: boolean };

/**
 * Los campos con su valor y su estado: encontrado, falta, «No viene en el formulario» o no se pide.
 * El vencimiento (1) sale del calendario de vencimientos del municipio: es informativo. La ReteICA a
 * terceros (7) se pide solo en retención y autorretención. En una declaración ya confirmada, el campo de
 * dinero que faltaría es uno que no se pedía al confirmarla. Los otros que suman o restan van antes del
 * total, solo si algún renglón los alimenta.
 */
export function resumenCamposIca(
  estado: EstadoRevisionIca,
  vencimientoCalendario: string | null | undefined,
  opciones: { confirmada?: boolean } = {},
): CampoResumenIca[] {
  const ausentes = new Set<string>(estado.ausentes);
  const propuestos = new Set<string>(estado.ausentesPropuestos);
  const valores = materializarCamposIca({ ...estado, ausentes: [] });
  const pideReteica = pideReteicaIca(estado.cabecera.clase);
  const alimentado = (k: string) => estado.renglones.some((r) => r.campo === k);
  const claves = CLAVES_RESUMEN_ICA.filter((k) => (k === "otro_suma" || k === "otro_resta" ? alimentado(k) : true));
  const noSePide = (k: string) => k === CAMPO_RETEICA_ICA && !pideReteica;
  return claves.map((clave) => {
    const def = definicionCampoIca(clave);
    const filas = estado.renglones.filter((r) => r.campo === clave);
    const comun = {
      clave,
      numero: def.numero,
      nombre: def.nombre,
      renglones: filas.map((r) => (r.digitado ? "escrito a mano" : (r.renglon ?? r.rotulo))),
      fuentes: filas.map((r) => ({ renglon: r.renglon?.trim() || null, rotulo: r.rotulo.trim(), columna: r.columna?.trim() || null, escrito: r.digitado })),
      origenes: filas.map((r) => r.origenCampo),
    };
    if (clave === "fecha_vencimiento") return { ...comun, estado: "informativo" as const, valor: vencimientoCalendario ?? null };
    if (clave === "fecha_pago") return { ...comun, estado: "informativo" as const, valor: estado.cabecera.fechaPago };
    if (clave === "fecha_presentacion" || clave === "radicado") {
      const valor = clave === "radicado" ? estado.cabecera.numero : (estado.cabecera.fechaPresentacion?.iso ?? null);
      const est: EstadoCampoIca = valor ? "encontrado" : ausentes.has(clave) ? (propuestos.has(clave) ? "propuesto_no_viene" : "no_viene") : "falta";
      return { ...comun, estado: est, valor };
    }
    const columna = COLUMNA_DE_CAMPO_ICA[clave as keyof typeof COLUMNA_DE_CAMPO_ICA];
    if (filas.length > 0) return { ...comun, estado: "encontrado" as const, valor: columna ? valores[columna] : null };
    if (clave === "base" && ausentes.has(clave) && estado.baseCalculada) {
      const calculo = calcularBaseIca(estado.renglones, estado.baseCalculada);
      return {
        ...comun,
        estado: "calculado" as const,
        valor: calculo.total == null ? null : calculo.total.toFixed(2),
        calculo: { ...calculo, propuesto: estado.baseCalculadaPropuesta, sinEncontrar: [...estado.baseCalculada.sinEncontrar], enCero: baseCalculadaEnCeroIca(estado) },
      };
    }
    if (ausentes.has(clave)) return { ...comun, estado: propuestos.has(clave) ? ("propuesto_no_viene" as const) : ("no_viene" as const), valor: null };
    if (noSePide(clave)) return { ...comun, estado: "no_se_pide" as const, valor: null };
    if (opciones.confirmada) return { ...comun, estado: "no_se_pedia" as const, valor: null };
    return { ...comun, estado: "falta" as const, valor: null };
  });
}

/** «400.000 + 100.000 = 500.000»: la suma que cuadra, para mostrarla. */
export function textoSumaIca(suma: SumaIca | null): string | null {
  if (!suma) return null;
  return suma.cuadra
    ? `La suma cuadra: esperado ${formatoPesosIca(suma.esperado)}; total ${formatoPesosIca(suma.total)}.`
    : `La suma no cuadra: esperado ${formatoPesosIca(suma.esperado)}; total ${formatoPesosIca(suma.total)} (diferencia ${formatoPesosIca(suma.diferencia)}).`;
}

// ---------------------------------------------------------------------------------------------
// Lo guardado en `controles_json` y la lectura homologada al importar
// ---------------------------------------------------------------------------------------------

const PERIODO_VACIO: PeriodoIca = { mesFinal: null, periodicidad: null, origen: null };

function leerPeriodo(v: unknown): PeriodoIca | null {
  if (!v || typeof v !== "object") return null;
  const { mesFinal, periodicidad, origen } = v as Record<string, unknown>;
  return {
    mesFinal: typeof mesFinal === "number" && Number.isInteger(mesFinal) && mesFinal >= 1 && mesFinal <= 12 ? mesFinal : null,
    periodicidad: periodicidad === "Mensual" || periodicidad === "Bimestral" ? periodicidad : null,
    origen: origen === "texto" || origen === "ia" || origen === "archivo" || origen === "usuario" ? origen : null,
  };
}

/**
 * Qué declaración del archivo se cargó y el período que se leyó. `periodoLeido` se guarda aparte desde
 * la primera revisión; antes, el período guardado es el leído.
 */
export function leerControlesJsonIca(json: unknown): { indice: number; periodoLeido: PeriodoIca } {
  const o = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const indice = typeof o.indice === "number" && Number.isInteger(o.indice) && o.indice >= 0 ? o.indice : 0;
  return { indice, periodoLeido: leerPeriodo(o.periodoLeido) ?? leerPeriodo(o.periodo) ?? PERIODO_VACIO };
}

/** Lo que se guarda en `controles_json` tras revisar: la lectura elegida, el período leído y el actual, la suma y los controles. */
export function controlesJsonRevisionIca(indice: number, periodoLeido: PeriodoIca, estado: EstadoRevisionIca, r: { controles: ControlIca[]; suma: SumaIca | null }) {
  const c = estado.cabecera;
  return { indice, periodoLeido, periodo: { mesFinal: c.mesFinal, periodicidad: c.periodicidad, origen: c.origenPeriodo }, suma: r.suma, controles: r.controles };
}

/**
 * Al importar: la homologación se aplica a la declaración del municipio elegido dentro del archivo (un
 * PDF puede traer dos municipios; la otra no se toca). La propuesta de la IA es el campo que trae la
 * lectura recién normalizada.
 */
export function homologarLecturaIca(
  lectura: { declaraciones: DeclaracionLeidaIca[] },
  indice: number | null,
  municipioId: number,
  homologaciones: readonly HomologacionIca[],
): DeclaracionLeidaIca[] {
  return lectura.declaraciones.map((d, i) => {
    if (i !== indice) return d;
    const estado = prepararEstadoIca(estadoDesdeLecturaIca(d, PERIODO_VACIO), municipioId, homologaciones);
    return { ...d, campos: estado.renglones.map(campoLeidoDeRenglon) };
  });
}
