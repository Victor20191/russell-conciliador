// La lectura de una declaración de ICA con IA: el esquema de la salida y su normalización — puro.
//
// La IA transcribe y propone (PROMPT §6.1, con las adiciones del DISENO); el código convierte,
// decide y comprueba. Todo llega como texto, tal como está impreso. Aquí se convierte a filas de
// campos con su valor, su clasificación propuesta y su llave (D6), y a los datos de cabecera.

import { z } from "zod";
import { esFechaIso } from "../calendario";
import { normalizarFecha, separarNitDv } from "../retencion/lectura";
import { CLAVES_CLASIFICACION_ICA, campoPausadoIca, definicionCampoIca, esClasificacionIca, type ClasificacionIca } from "./campos";
import { mesDePalabra, normalizarTextoMunicipio } from "./municipios";
import { convertirImporte } from "./numeros";
import { llavesRotulosIca } from "./rotulos";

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

export const TIPOS_SANCION_ICA = ["extemporaneidad", "correccion", "inexactitud", "no_declarar", "otra"] as const;
export type TipoSancionIca = (typeof TIPOS_SANCION_ICA)[number];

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
  /** true si hay constancia de presentación; null si la IA no lo pudo decir. */
  presentada: boolean | null;
  constancia: string | null;
  borrador: boolean;
  senalesBorrador: string | null;
  tipoSancionMarcado: TipoSancionIca | null;
  /** Campo 12: el primer radicado o número leído (un «0» no cuenta). */
  numero: string | null;
  /** Campo 10. */
  fechaPresentacion: FechaLeidaIca | null;
  /** Referencia del campo 9 (manda el calendario de vencimientos del municipio). */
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

/** La clasificación que corresponde al tipo de sanción marcado en el formulario. */
export function campoDeSancionMarcada(tipo: TipoSancionIca): ClasificacionIca {
  if (tipo === "extemporaneidad") return "sancion_extemporaneidad";
  if (tipo === "correccion") return "sancion_correccion";
  return "otro_suma"; // inexactitud, no declarar u otra (PROMPT §3)
}

/** Primera fecha de un campo: la primera que se puede convertir o, si ninguna, la primera escrita. */
function fechaDeCampo(campos: CampoLeidoIca[], clave: ClasificacionIca): FechaLeidaIca | null {
  const escritas = campos.filter((c) => c.campo === clave && c.valorTexto !== "").map((c) => ({ texto: c.valorTexto, iso: convertirFechaIca(c.valorTexto) }));
  return escritas.find((f) => f.iso) ?? escritas[0] ?? null;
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

  // Una sola sanción con el tipo marcado en el formulario: se propone el campo del tipo (DISENO, hallazgo 7).
  const tipoSancionMarcado = d.tipoSancionMarcado === "" ? null : d.tipoSancionMarcado;
  const sanciones = campos.filter((c) => esRotuloSancion(c.rotulo) && (c.campo == null || c.campo === "sancion_extemporaneidad" || c.campo === "sancion_correccion"));
  if (tipoSancionMarcado && sanciones.length === 1) {
    sanciones[0]!.campo = campoDeSancionMarcada(tipoSancionMarcado);
    sanciones[0]!.origenCampo = "ia";
  }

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
    presentada: d.presentada === "" ? null : d.presentada === "si",
    constancia: texto(d.constanciaPresentacion),
    borrador: d.borrador === "si",
    senalesBorrador: texto(d.senalesBorrador),
    tipoSancionMarcado,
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
