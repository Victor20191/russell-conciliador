// La lectura de una declaración de ICA con IA: el esquema de la salida y su normalización — puro.
//
// La IA transcribe y propone (PROMPT §6.1, con las adiciones del DISENO); el código convierte,
// decide y comprueba. Todo llega como texto, tal como está impreso. Aquí se convierte a filas de
// campos con su valor, su clasificación propuesta y su llave (D6), y a los datos de cabecera.

import { z } from "zod";
import { esFechaIso } from "../calendario";
import { normalizarFecha, separarNitDv } from "../retencion/lectura";
import {
  CAMPOS_SANCION_ICA,
  CLAVES_CLASIFICACION_ICA,
  CLAVES_SANCION_ANTERIORES_ICA,
  campoPausadoIca,
  definicionCampoIca,
  esCampoSancionIca,
  esClasificacionIca,
  type ClasificacionIca,
} from "./campos";
import { mesDePalabra, normalizarTextoMunicipio } from "./municipios";
import { convertirImporte } from "./numeros";
import { llavesRotulosIca } from "./rotulos";
import { TIPOS_SANCION_ICA, type TipoSancionIca, type TiposSancionIca } from "./sanciones";

export { TIPOS_SANCION_ICA, type TipoSancionIca } from "./sanciones";

// ---------------------------------------------------------------------------------------------
// Esquema de la salida de la IA (salida estructurada: todo obligatorio, vacío = «»)
// ---------------------------------------------------------------------------------------------

export const CLASES_DECLARACION_ICA = ["auto", "rete_auto", "ica"] as const;
export type ClaseDeclaracionIca = (typeof CLASES_DECLARACION_ICA)[number];

/**
 * La clase que se elige para un municipio en Municipios ICA (y se confirma al agregar sus documentos):
 * si sus declaraciones son solo de autorretención o de retención y autorretención.
 */
export const CLASES_MUNICIPIO_ICA = ["auto", "rete_auto"] as const satisfies readonly ClaseDeclaracionIca[];
export type ClaseMunicipioIca = (typeof CLASES_MUNICIPIO_ICA)[number];
export const esClaseMunicipioIca = (v: unknown): v is ClaseMunicipioIca => v === "auto" || v === "rete_auto";

export const OPCIONES_USO_ICA = ["inicial", "correccion", "solo_pago"] as const;
export type OpcionUsoIca = (typeof OPCIONES_USO_ICA)[number];

const CampoLeidoSchema = z.object({
  renglon: z.string(),
  rotulo: z.string(),
  columna: z.string(),
  seccion: z.string(),
  valor: z.string(),
  campoPropuesto: z.enum(["", ...CLAVES_CLASIFICACION_ICA] as ["", ...ClasificacionIca[]]),
});

const DeclaracionLeidaSchema = z.object({
  /** El municipio o distrito que recibe la declaración: encabezado, logo, título o entidad recaudadora. */
  entidad: z.string(),
  departamento: z.string(),
  /** El municipio de la dirección del declarante. Nunca se compara. */
  municipioDireccion: z.string(),
  tituloFormulario: z.string(),
  codigoFormato: z.string(),
  clase: z.enum(["", ...CLASES_DECLARACION_ICA]),
  nit: z.string(),
  dv: z.string(),
  razonSocial: z.string(),
  establecimiento: z.string(),
  anio: z.string(),
  periodoImpreso: z.string(),
  periodoNumero: z.string(),
  periodicidad: z.string(),
  opcionUso: z.enum(["", ...OPCIONES_USO_ICA]),
  tipo: z.enum(["", "inicial", "correccion"]),
  numeroCorregido: z.string(),
  presentada: z.enum(["", "si", "no"]),
  constanciaPresentacion: z.string(),
  borrador: z.enum(["", "si", "no"]),
  senalesBorrador: z.string(),
  tipoSancionMarcado: z.enum(["", ...TIPOS_SANCION_ICA]),
  campos: z.array(CampoLeidoSchema),
});

export const LecturaDeclaracionIcaSchema = z.object({
  tipoDocumento: z.enum(["declaracion", "soporte_pago", "otro"]),
  /** Qué es el documento, en pocas palabras, cuando no es una declaración. */
  descripcionDocumento: z.string(),
  declaraciones: z.array(DeclaracionLeidaSchema),
});

export type LecturaCrudaIca = z.infer<typeof LecturaDeclaracionIcaSchema>;

/**
 * Una lectura guardada en `lectura_json`. Las de antes traen las sanciones por tipo
 * («sancion_extemporaneidad», «sancion_correccion»): se leen con la clave de su posición y la
 * normalización las vuelve a ordenar por el formulario.
 */
export function parsearLecturaGuardadaIca(json: unknown) {
  const declaraciones = json && typeof json === "object" ? (json as { declaraciones?: unknown }).declaraciones : null;
  if (!Array.isArray(declaraciones)) return LecturaDeclaracionIcaSchema.safeParse(json);
  const conClavesVigentes = declaraciones.map((d) => {
    const campos = d && typeof d === "object" ? (d as { campos?: unknown }).campos : null;
    if (!Array.isArray(campos)) return d;
    return {
      ...(d as object),
      campos: campos.map((c) => {
        const propuesto = c && typeof c === "object" ? (c as { campoPropuesto?: unknown }).campoPropuesto : null;
        return typeof propuesto === "string" && CLAVES_SANCION_ANTERIORES_ICA[propuesto] ? { ...(c as object), campoPropuesto: CLAVES_SANCION_ANTERIORES_ICA[propuesto] } : c;
      }),
    };
  });
  return LecturaDeclaracionIcaSchema.safeParse({ ...(json as object), declaraciones: conClavesVigentes });
}
export type DeclaracionCrudaIca = z.infer<typeof DeclaracionLeidaSchema>;

// ---------------------------------------------------------------------------------------------
// Lectura normalizada
// ---------------------------------------------------------------------------------------------

/**
 * De dónde salió el campo de un renglón (PROMPT §6.3): la homologación del municipio, la de otros
 * municipios que coinciden, una homologación casi igual del municipio (rótulo con ruido de escaneo:
 * se propone, no se aplica), la propuesta de la IA o el usuario.
 */
export type OrigenCampoIca = "homologado" | "otro_municipio" | "parecido" | "ia" | "usuario";

export type CampoLeidoIca = {
  /** Posición en la lectura, desde 1. */
  orden: number;
  renglon: string | null;
  rotulo: string;
  columna: string | null;
  seccion: string | null;
  /** Tal como se leyó. */
  valorTexto: string;
  /** Convertido, con signo; null en fechas, radicados y textos que no son importe. */
  valor: number | null;
  campo: ClasificacionIca | null;
  origenCampo: OrigenCampoIca | null;
  llave: string;
};

export type FechaLeidaIca = { texto: string; iso: string | null };

export type DeclaracionLeidaIca = {
  entidad: string | null;
  departamento: string | null;
  municipioDireccion: string | null;
  tituloFormulario: string | null;
  codigoFormato: string | null;
  clase: ClaseDeclaracionIca | null;
  nit: string | null;
  dv: string | null;
  razonSocial: string | null;
  establecimiento: string | null;
  anio: number | null;
  periodoImpreso: string | null;
  periodoNumero: string | null;
  periodicidadLeida: string | null;
  opcionUso: OpcionUsoIca | null;
  tipo: "inicial" | "correccion";
  numeroCorregido: string | null;
  /** true si hay constancia de presentación; null si la IA no lo dijo y tampoco se leyó un radicado con número. */
  presentada: boolean | null;
  constancia: string | null;
  borrador: boolean;
  senalesBorrador: string | null;
  /** El tipo de sanción que marca el formulario (una casilla, la palabra «tipo»): solo es una pista. */
  tipoSancionMarcado: TipoSancionIca | null;
  /** El tipo de cada sanción (10 y 11): lo elige quien revisa; la lectura no trae ninguno. */
  tiposSancion: TiposSancionIca;
  /** Campo 12: el primer radicado o número leído (un «0» no cuenta). */
  numero: string | null;
  /** Campo 10. */
  fechaPresentacion: FechaLeidaIca | null;
  /** Referencia del campo 1 (manda el calendario de vencimientos del municipio). */
  fechaLimite: FechaLeidaIca | null;
  campos: CampoLeidoIca[];
};

export type TipoDocumentoIca = LecturaCrudaIca["tipoDocumento"];

export type LecturaIca = {
  tipoDocumento: TipoDocumentoIca;
  descripcionDocumento: string | null;
  declaraciones: DeclaracionLeidaIca[];
};

const texto = (s: string | null | undefined): string | null => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

/**
 * Una fecha escrita de cualquiera de las formas que se vieron: «2026-09-30», «20260930» (código de
 * barras), «30/09/2026», «5/9/2026», «11/05/26 4:04:31 p. m.» (día, mes y año de dos cifras, con la
 * hora), «15 de septiembre de 2026». null si está incompleta o mal escrita («23/09/026»): se deja
 * vacía con aviso para que la escriba el usuario.
 */
export function convertirFechaIca(valor: string | null | undefined): string | null {
  const t = String(valor ?? "").trim();
  if (t === "") return null;
  // Día, mes y año de 2 o 4 cifras, con la hora o sin ella. Se lee con los espacios: sin ellos, la
  // hora se pega al año («11/05/26 10:15» → «11/05/2610:15» sería el año 2610).
  const dma = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})(?!\d)/.exec(t.replace(/\s+/g, " "));
  if (dma) {
    const anio = dma[3]!.length === 2 ? `20${dma[3]}` : dma[3]!;
    const iso = `${anio}-${dma[2]!.padStart(2, "0")}-${dma[1]!.padStart(2, "0")}`;
    return esFechaIso(iso) ? iso : null;
  }
  const directa = normalizarFecha(t);
  if (directa) return directa;
  const corta = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/.exec(t.replace(/\s+/g, ""));
  if (corta) {
    const iso = `${corta[3]}-${corta[2]!.padStart(2, "0")}-${corta[1]!.padStart(2, "0")}`;
    return esFechaIso(iso) ? iso : null;
  }
  // En letras: «15 de septiembre de 2026», «septiembre 15 de 2026».
  const palabras = normalizarTextoMunicipio(t).split(" ");
  const meses = palabras.map(mesDePalabra).filter((m): m is number => m != null);
  const anios = palabras.filter((p) => /^\d{4}$/.test(p));
  const dias = palabras.filter((p) => /^\d{1,2}$/.test(p));
  if (meses.length === 1 && anios.length === 1 && dias.length === 1) {
    const iso = `${anios[0]}-${String(meses[0]).padStart(2, "0")}-${dias[0]!.padStart(2, "0")}`;
    return esFechaIso(iso) ? iso : null;
  }
  return null;
}

/** ¿El rótulo es de una sanción? («MAS SANCIONES», «SANCIÓN», «Sanción de extemporaneidad»). */
export function esRotuloSancion(rotulo: string): boolean {
  return /\bSANCION(ES)?\b/.test(normalizarTextoMunicipio(rotulo)) && !/\bTIPO\b/.test(normalizarTextoMunicipio(rotulo));
}

/**
 * Las sanciones por su orden en el formulario: la primera es la 1 (10), la segunda la 2 (11) y una
 * tercera, «Otro valor que suma». Cuentan los renglones que la IA propuso como sanción y los de rótulo
 * de sanción que dejó sin campo y traen un importe (un título de sección sin valor no corre las
 * posiciones). Los renglones de una misma sanción (el mismo número en la misma sección) van juntos.
 */
export function ordenarSancionesIca(campos: CampoLeidoIca[]): void {
  const grupos: string[] = [];
  for (const c of campos) {
    const sinCampo = c.campo == null && esRotuloSancion(c.rotulo) && c.valor != null;
    if (!esCampoSancionIca(c.campo) && !sinCampo) continue;
    const grupo = `${c.seccion ?? ""}|${c.renglon ?? normalizarTextoMunicipio(c.rotulo)}`;
    if (!grupos.includes(grupo)) grupos.push(grupo);
    const posicion = grupos.indexOf(grupo);
    c.campo = CAMPOS_SANCION_ICA[posicion] ?? "otro_suma";
    c.origenCampo = "ia";
  }
}

/** Primera fecha de un campo: la primera que se puede convertir o, si ninguna, la primera escrita. */
function fechaDeCampo(campos: CampoLeidoIca[], clave: ClasificacionIca): FechaLeidaIca | null {
  const escritas = campos.filter((c) => c.campo === clave && c.valorTexto !== "").map((c) => ({ texto: c.valorTexto, iso: convertirFechaIca(c.valorTexto) }));
  return escritas.find((f) => f.iso) ?? escritas[0] ?? null;
}

/**
 * El radicado impreso, si lo hay: un renglón cuyo rótulo lo dice, con número («N/A» y «0» no cuentan).
 * No cuenta el radicado de otra declaración (la que se corrige, la anterior, la inicial), una fecha de
 * radicación ni un número de formulario, aunque la IA lo proponga para el campo 3: ese viene preimpreso.
 */
export function radicadoImpresoIca(campos: readonly Pick<CampoLeidoIca, "rotulo" | "valorTexto">[]): string | null {
  const c = campos.find((x) => {
    const rotulo = normalizarTextoMunicipio(x.rotulo);
    return /\bRADICA(DO|DA|CION)\b/.test(rotulo) && !/\bFECHA\b|\bCORR[EI]|\bANTERIOR\b|\bINICIAL\b/.test(rotulo) && /[1-9]/.test(x.valorTexto);
  });
  return c ? c.valorTexto : null;
}

/**
 * La constancia de presentación: manda lo que dijo la IA. Si no respondió (ni sí ni no) y no hay señales
 * de borrador, cuenta el radicado impreso, que es una de las constancias que se le piden.
 */
function constanciaDeLectura(d: DeclaracionCrudaIca, campos: readonly CampoLeidoIca[]): Pick<DeclaracionLeidaIca, "presentada" | "constancia"> {
  const constancia = texto(d.constanciaPresentacion);
  if (d.presentada !== "") return { presentada: d.presentada === "si", constancia };
  const radicado = d.borrador === "si" ? null : radicadoImpresoIca(campos);
  return radicado ? { presentada: true, constancia: constancia ?? `Radicado ${radicado}` } : { presentada: null, constancia };
}

/** Normaliza una declaración leída: filas con valor, clasificación y llave, y la cabecera. */
export function normalizarDeclaracionIca(d: DeclaracionCrudaIca): DeclaracionLeidaIca {
  const llaves = llavesRotulosIca(d.campos.map((c) => ({ rotulo: c.rotulo, columna: c.columna, renglon: c.renglon })));
  const campos: CampoLeidoIca[] = d.campos.map((c, i) => {
    // Un campo en pausa (la fecha de pago) no se propone: el renglón queda sin campo.
    const campo = esClasificacionIca(c.campoPropuesto) && !campoPausadoIca(c.campoPropuesto) ? c.campoPropuesto : null;
    const valorTexto = String(c.valor ?? "").trim();
    const esDinero = campo == null || definicionCampoIca(campo).tipo === "dinero";
    return {
      orden: i + 1,
      renglon: texto(c.renglon),
      rotulo: texto(c.rotulo) ?? "",
      columna: texto(c.columna),
      seccion: texto(c.seccion),
      valorTexto,
      valor: esDinero ? convertirImporte(valorTexto) : null,
      campo,
      origenCampo: campo ? "ia" : null,
      llave: llaves[i]!,
    };
  });

  // Las sanciones van por su orden en el formulario (10 y 11); el tipo lo elige quien revisa.
  ordenarSancionesIca(campos);
  const tipoSancionMarcado = d.tipoSancionMarcado === "" ? null : d.tipoSancionMarcado;

  const { nit, dv } = separarNitDv(d.nit, d.dv);
  const anio = /^\d{4}$/.test(d.anio.trim()) ? Number(d.anio.trim()) : null;
  const radicado = campos.find((c) => c.campo === "radicado" && c.valorTexto !== "" && !/^[0\s.\-]+$/.test(c.valorTexto));
  const opcionUso = d.opcionUso === "" ? null : d.opcionUso;

  return {
    entidad: texto(d.entidad),
    departamento: texto(d.departamento),
    municipioDireccion: texto(d.municipioDireccion),
    tituloFormulario: texto(d.tituloFormulario),
    codigoFormato: texto(d.codigoFormato),
    clase: d.clase === "" ? null : d.clase,
    nit,
    dv,
    razonSocial: texto(d.razonSocial),
    establecimiento: texto(d.establecimiento),
    anio: anio != null && anio >= 2000 && anio <= 2100 ? anio : null,
    periodoImpreso: texto(d.periodoImpreso),
    periodoNumero: texto(d.periodoNumero),
    periodicidadLeida: texto(d.periodicidad),
    opcionUso,
    tipo: d.tipo === "correccion" || opcionUso === "correccion" ? "correccion" : "inicial",
    numeroCorregido: texto(d.numeroCorregido),
    ...constanciaDeLectura(d, campos),
    borrador: d.borrador === "si",
    senalesBorrador: texto(d.senalesBorrador),
    tipoSancionMarcado,
    tiposSancion: {},
    numero: radicado ? radicado.valorTexto : null,
    fechaPresentacion: fechaDeCampo(campos, "fecha_presentacion"),
    fechaLimite: fechaDeCampo(campos, "fecha_vencimiento"),
    campos,
  };
}

/** Normaliza la lectura completa: un archivo puede traer dos declaraciones (dos municipios). */
export function normalizarLecturaIca(cruda: LecturaCrudaIca): LecturaIca {
  return {
    tipoDocumento: cruda.tipoDocumento,
    descripcionDocumento: texto(cruda.descripcionDocumento),
    declaraciones: cruda.tipoDocumento === "declaracion" ? cruda.declaraciones.map(normalizarDeclaracionIca) : [],
  };
}
