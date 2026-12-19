// Fixtures de lecturas de declaraciones de ICA (AutoReteICA · Fase 2), ANONIMIZADOS.
//
// Las cifras, los rótulos y los números de renglón son los de la sección 8 del PROMPT
// (`docs/impuestos/autoreteica/PROMPT-autoreteica.md`), comprobados contra los archivos reales; el
// contribuyente es ficticio (NIT y razón social inventados). Simulan lo que devuelve la IA: todo como
// texto, tal como está impreso, con la clasificación que la IA propondría.

import { dvNit } from "@/lib/nit";
import type { ClasificacionIca } from "../campos";
import type { DeclaracionCrudaIca, LecturaCrudaIca } from "../lectura";

/** NIT ficticio (el mismo de los fixtures de Retención). */
export const NIT_FICTICIO_ICA = "900123456";
export const DV_FICTICIO_ICA = String(dvNit(NIT_FICTICIO_ICA));
export const RAZON_SOCIAL_FICTICIA_ICA = "COMERCIALIZADORA EJEMPLO S.A.S.";

type CampoCrudo = DeclaracionCrudaIca["campos"][number];

/** Un renglón leído: renglón, rótulo, valor impreso y la clasificación que propone la IA. */
export function f(
  renglon: string,
  rotulo: string,
  valor: string,
  campo: ClasificacionIca | "" = "",
  extra: { columna?: string; seccion?: string } = {},
): CampoCrudo {
  return { renglon, rotulo, columna: extra.columna ?? "", seccion: extra.seccion ?? "", valor, campoPropuesto: campo };
}

/** Una declaración leída, del contribuyente ficticio, presentada, inicial y de 2026. */
export function declaracion(entidad: string, departamento: string, campos: CampoCrudo[], extra: Partial<DeclaracionCrudaIca> = {}): DeclaracionCrudaIca {
  return {
    entidad,
    departamento,
    municipioDireccion: "",
    tituloFormulario: "Declaración de retención y autorretención del impuesto de industria y comercio",
    codigoFormato: "",
    clase: "rete_auto",
    nit: NIT_FICTICIO_ICA,
    dv: DV_FICTICIO_ICA,
    razonSocial: RAZON_SOCIAL_FICTICIA_ICA,
    establecimiento: "",
    anio: "2026",
    periodoImpreso: "",
    periodoNumero: "",
    periodicidad: "",
    opcionUso: "inicial",
    tipo: "inicial",
    numeroCorregido: "",
    presentada: "si",
    constanciaPresentacion: "Sello RECIBIDO con fecha",
    borrador: "no",
    senalesBorrador: "",
    tipoSancionMarcado: "",
    campos,
    ...extra,
  };
}

export function lecturaDe(...declaraciones: DeclaracionCrudaIca[]): LecturaCrudaIca {
  return { tipoDocumento: "declaracion", descripcionDocumento: "", declaraciones };
}

/** Cambia la clasificación propuesta de los renglones indicados (como lo haría el usuario). */
export function reclasificar(d: DeclaracionCrudaIca, cambios: Record<string, ClasificacionIca | "">): DeclaracionCrudaIca {
  return { ...d, campos: d.campos.map((c) => (c.renglon in cambios ? { ...c, campoPropuesto: cambios[c.renglon]! } : c)) };
}

// ---------------------------------------------------------------------------------------------
// Casos de la sección 8
// ---------------------------------------------------------------------------------------------

/** Neiva, enero: la IA propone el 22 «TOTAL A PAGAR» (0); el total está en el 19 (848.000). */
export const NEIVA_ENERO = declaracion(
  "ALCALDÍA DE NEIVA",
  "Huila",
  [
    f("15", "BASE GRAVABLE AUTORRETENCIÓN", "208.179.000", "base", { columna: "BASE" }),
    f("16", "RETENCIONES PRACTICADAS A TERCEROS", "15.000", "reteica_terceros"),
    f("17", "AUTORRETENCIÓN ICA", "833.000", "autorretencion_ica"),
    f("18", "SANCIONES", "0", "sancion_1"),
    f("19", "TOTAL SALDO A CARGO", "848.000", "no_se_usa"),
    f("20", "SALDO A FAVOR", "0", "saldo_a_favor"),
    f("21", "INTERESES DE MORA", "0", "intereses"),
    f("22", "TOTAL A PAGAR", "0", "total_a_pagar"),
    f("", "No.", "260100012345", "radicado"),
    f("", "FECHA MÁXIMA PRESENT.", "2026-02-20", "fecha_vencimiento"),
  ],
  { periodoImpreso: "PERIODO: ENERO", periodicidad: "Mensual" },
);

/** Barranquilla, BM1: tres copias; 21 = 17 + 19 + 20; el total en 26, 27 y 29; el 24 negativo. */
const BARRANQUILLA_BM1_UNA = declaracion(
  "DISTRITO ESPECIAL, INDUSTRIAL Y PORTUARIO DE BARRANQUILLA",
  "Atlántico",
  [
    f("16", "BASE GRAVABLE", "3.842.500.000", "base"),
    f("17", "AUTORRETENCIÓN DE INDUSTRIA Y COMERCIO", "23.055.000", "autorretencion_ica"),
    f("19", "AUTORRETENCIÓN AVISOS Y TABLEROS", "3.458.000", "avisos_tableros"),
    f("20", "AUTORRETENCIÓN SOBRETASA BOMBERIL", "692.000", "bomberil"),
    f("21", "TOTAL AUTORRETENCIONES (17+19+20)", "27.205.000", "no_se_usa"),
    f("22", "RETENCIONES PRACTICADAS A TERCEROS", "278.000", "reteica_terceros"),
    f("23", "MENOS RETENCIONES QUE LE PRACTICARON", "3.867.000", "retenciones_a_favor"),
    f("24", "SALDO A FAVOR", "-3.589.000", "no_se_usa"),
    f("25", "SANCIÓN", "0", "sancion_1"),
    f("26", "TOTAL SALDO A CARGO", "23.616.000", "no_se_usa"),
    f("27", "VALOR A PAGAR", "23.616.000", "no_se_usa"),
    f("28", "INTERESES", "0", "intereses"),
    f("29", "TOTAL A PAGAR", "23.616.000", "total_a_pagar"),
    f("", "No. de formulario", "0801202600456", "radicado"),
  ],
  { periodoImpreso: "Bimestre: 1", periodicidad: "Bimestral" },
);
export const BARRANQUILLA_BM1 = lecturaDe(BARRANQUILLA_BM1_UNA, BARRANQUILLA_BM1_UNA, BARRANQUILLA_BM1_UNA);
export const BARRANQUILLA_BM1_DECLARACION = BARRANQUILLA_BM1_UNA;

/** Cartagena, BM4: la base es el 11, no el 12; la dirección del contribuyente dice «Medellín». */
export const CARTAGENA_BM4 = declaracion(
  "DISTRITO TURÍSTICO Y CULTURAL DE CARTAGENA DE INDIAS",
  "Bolívar",
  [
    f("11", "AB TOTAL BASE AUTORRETENCIÓN", "724.665.000", "base"),
    f("12", "BASE RETENCIONES A TERCEROS", "52.500.000", "no_se_usa"),
    f("13", "RS RETENCIONES A TERCEROS POR COMPRAS", "10.000", "reteica_terceros"),
    f("14", "RS RETENCIONES A TERCEROS POR SERVICIOS", "6.000", "reteica_terceros"),
    f("15", "RS OTRAS RETENCIONES", "5.000", "reteica_terceros"),
    f("16", "RA AUTORRETENCIÓN", "5.428.000", "autorretencion_ica"),
    f("18", "BI RETENCIONES QUE LE PRACTICARON", "2.183.000", "retenciones_a_favor"),
    f("22", "SANCIÓN", "0", "sancion_1"),
    f("23", "INTERESES", "0", "intereses"),
    f("25", "TP TOTAL A PAGAR", "3.266.000", "total_a_pagar"),
  ],
  { municipioDireccion: "MEDELLÍN", periodoImpreso: "BIMESTRE 4", periodicidad: "Bimestral" },
);

/** Cúcuta, BM1: miles con coma; el 17 repite el valor del 20. */
export const CUCUTA_BM1 = declaracion(
  "ALCALDÍA DE SAN JOSÉ DE CÚCUTA",
  "Norte de Santander",
  [
    f("16", "BASE GRAVABLE", "509,833,000", "base"),
    f("17", "VALOR AUTORRETENCIÓN", "3,059,000", "no_se_usa"),
    f("20", "AUTORRETENCIÓN ICA", "3,059,000", "autorretencion_ica"),
    f("21", "AVISOS Y TABLEROS", "459,000", "avisos_tableros"),
    f("22", "SOBRETASA BOMBERIL", "153,000", "bomberil"),
    f("23", "SANCIÓN", "0", "sancion_1"),
    f("25", "INTERESES", "0", "intereses"),
    f("26", "TOTAL A PAGAR", "3,671,000", "total_a_pagar"),
  ],
  { periodoImpreso: "PERIODO: 01 MESES: ENERO - FEBRERO", periodicidad: "Bimestral" },
);

/** Cúcuta, BM4: corrección de la 042408. */
export const CUCUTA_BM4_CORRECCION = declaracion(
  "ALCALDÍA DE SAN JOSÉ DE CÚCUTA",
  "Norte de Santander",
  [
    f("20", "AUTORRETENCIÓN ICA", "3,389,000", "autorretencion_ica"),
    f("21", "AVISOS Y TABLEROS", "509,000", "avisos_tableros"),
    f("22", "SOBRETASA BOMBERIL", "169,000", "bomberil"),
    f("26", "TOTAL A PAGAR", "4,067,000", "total_a_pagar"),
  ],
  { periodoImpreso: "PERIODO: 04 MESES: JULIO - AGOSTO", periodicidad: "Bimestral", opcionUso: "correccion", numeroCorregido: "042408" },
);

/** Armenia, BM1: «Dv 0»; descuento por devolución que resta; sanciones en dos renglones. */
export const ARMENIA_BM1 = declaracion(
  "MUNICIPIO DE ARMENIA",
  "Quindío",
  [
    f("7", "BASE AUTORRETENCIÓN", "297.166.000", "base"),
    f("9", "AUTORRETENCIÓN ICA", "1.783.000", "autorretencion_ica"),
    f("11", "DESCUENTO POR DEVOLUCIÓN", "70.000", "otro_resta"),
    f("12", "TOTAL LIQUIDACIÓN", "1.713.000", "no_se_usa"),
    f("13", "SANCIÓN POR EXTEMPORANEIDAD", "0", "sancion_1"),
    f("14", "SANCIÓN POR CORRECCIÓN", "0", "sancion_2"),
    f("15", "INTERESES", "0", "intereses"),
    f("20", "TOTAL A PAGAR", "1.713.000", "total_a_pagar"),
  ],
  { dv: "0", periodoImpreso: "Bimestre: 1", periodicidad: "Bimestral" },
);

/** Pereira, BM1: códigos en vez de números; C3 sin redondear va a «No se usa». */
export const PEREIRA_BM1 = declaracion(
  "MUNICIPIO DE PEREIRA",
  "Risaralda",
  [
    f("B5", "TOTAL BASE AUTORRETENCIÓN", "62,767,000", "base"),
    f("C3", "AUTORRETENCIÓN SIN REDONDEAR", "376,603", "no_se_usa"),
    f("C4", "AUTORRETENCIÓN", "377,000", "autorretencion_ica"),
    f("C5", "AVISOS Y TABLEROS", "57,000", "avisos_tableros"),
    f("C6", "SOBRETASA BOMBERIL", "21,000", "bomberil"),
    f("E5", "TOTAL A PAGAR", "455,000", "total_a_pagar"),
  ],
  { periodoImpreso: "Periodo / Lapso declarado: 2026/02", periodicidad: "Bimestral" },
);

/** Soacha, BM5: 214,000 + 32,000 + 3,000 − 146,000 = 103,000. */
export const SOACHA_BM5 = declaracion(
  "MUNICIPIO DE SOACHA",
  "Cundinamarca",
  [
    f("17", "AUTORRETENCIÓN", "214,000", "autorretencion_ica"),
    f("18", "AVISOS Y TABLEROS", "32,000", "avisos_tableros"),
    f("19", "SOBRETASA BOMBERIL", "3,000", "bomberil"),
    f("20", "RETENCIONES QUE LE PRACTICARON", "146,000", "retenciones_a_favor"),
    f("27", "TOTAL A PAGAR", "103,000", "total_a_pagar"),
  ],
  { periodoImpreso: "BM5", periodicidad: "Bimestral" },
);

/** Magangué, BM2: del 28 al 31 se repiten en «Liquidación» y en «Pagos». */
export const MAGANGUE_BM2 = declaracion(
  "ALCALDÍA MUNICIPAL DE MAGANGUÉ",
  "Bolívar",
  [
    f("20", "AUTORRETENCIÓN", "1.356.000", "autorretencion_ica"),
    f("21", "AVISOS Y TABLEROS", "203.000", "avisos_tableros"),
    f("23", "SOBRETASA BOMBERIL", "81.000", "bomberil"),
    f("28", "VALOR A PAGAR", "1.640.000", "no_se_usa", { seccion: "Liquidación" }),
    f("29", "INTERESES DE MORA", "0", "no_se_usa", { seccion: "Liquidación" }),
    f("31", "TOTAL A PAGAR", "1.640.000", "no_se_usa", { seccion: "Liquidación" }),
    f("28", "VALOR A PAGAR", "1.640.000", "no_se_usa", { seccion: "Pagos" }),
    f("29", "INTERESES DE MORA", "0", "intereses", { seccion: "Pagos" }),
    f("31", "TOTAL A PAGAR", "1.640.000", "total_a_pagar", { seccion: "Pagos" }),
  ],
  { periodoImpreso: "MARZO - ABRIL", periodicidad: "Bimestral" },
);

/** Girardot, abril: autorretención en 0, solo ReteICA; «SANCIÓN» en el 11 y en el 14. */
export const GIRARDOT_ABRIL = declaracion(
  "ALCALDÍA DE GIRARDOT",
  "Cundinamarca",
  [
    f("5", "AUTORRETENCIÓN", "0", "autorretencion_ica"),
    f("9", "RETENCIONES PRACTICADAS", "47.000", "reteica_terceros"),
    f("11", "SANCIÓN", "0", "sancion_1"),
    f("14", "SANCIÓN", "0", "sancion_2"),
    f("15", "INTERESES", "0", "intereses"),
    f("16", "TOTAL A PAGAR", "47.000", "total_a_pagar"),
  ],
  { periodoImpreso: "PERIODO ABRIL", periodicidad: "Mensual" },
);

/** Apartadó, B4: el 23 suma retención y autorretención; sin radicado («No.: 0»). */
export const APARTADO_B4 = declaracion(
  "MUNICIPIO DE APARTADÓ",
  "Antioquia",
  [
    f("18", "AUTORRETENCIÓN", "609.833.000", "base", { columna: "BASE" }),
    f("18", "AUTORRETENCIÓN", "3.659.000", "autorretencion_ica", { columna: "VALOR" }),
    f("19", "RETENCIÓN COMPRAS", "0", "reteica_terceros"),
    f("21", "RETENCIÓN SERVICIOS", "255.000", "reteica_terceros"),
    f("23", "TOTAL RETENCIONES Y AUTORRETENCIONES", "3.914.000", "no_se_usa"),
    f("29", "INTERESES", "0", "intereses", { seccion: "Pago" }),
    f("30", "TOTAL A PAGAR", "3.914.000", "total_a_pagar", { seccion: "Pago" }),
    f("", "No.", "0", "radicado"),
  ],
  { periodoImpreso: "B4", periodicidad: "Bimestral" },
);

/** Piedecuesta, agosto: mensual; la columna E trae el valor sin redondear. */
export const PIEDECUESTA_AGOSTO = declaracion(
  "MUNICIPIO DE PIEDECUESTA",
  "Santander",
  [
    f("11", "AUTORRETENCIÓN", "283,575", "no_se_usa", { columna: "E" }),
    f("11", "AUTORRETENCIÓN", "284,000", "autorretencion_ica", { columna: "VALOR" }),
    f("17", "TOTAL A PAGAR", "284,000", "total_a_pagar"),
  ],
  { periodoImpreso: "AGOSTO", periodicidad: "Mensual", codigoFormato: "F-GFP-054" },
);

/** Bogotá, BIM 4 (declaración de ICA): total en el 25; el 27 sale en 0 («presentada sin pago»). */
export const BOGOTA_BIM4 = declaracion(
  "SECRETARÍA DISTRITAL DE HACIENDA DE BOGOTÁ, D. C.",
  "Bogotá, D. C.",
  [
    f("16", "TOTAL INGRESOS NETOS GRAVABLES", "640,288,000", "base"),
    f("17", "IMPUESTO DE INDUSTRIA Y COMERCIO", "4,442,000", "autorretencion_ica"),
    f("21", "MENOS RETENCIONES QUE LE PRACTICARON", "1,551,000", "retenciones_a_favor"),
    f("25", "SALDO A CARGO", "2,891,000", "no_se_usa"),
    f("27", "TOTAL A PAGAR", "0", "total_a_pagar"),
  ],
  { clase: "ica", tituloFormulario: "Declaración del impuesto de industria y comercio", periodoImpreso: "BIMESTRE 4", periodicidad: "Bimestral" },
);

/** Palmira, agosto: campo 5 = 20 + 22; ReteICA = 16 + 18; el 24 suma retención y autorretención. */
export const PALMIRA_AGOSTO = declaracion(
  "ALCALDÍA DE PALMIRA",
  "Valle del Cauca",
  [
    f("16", "RETENCIÓN POR COMPRAS", "$50,000.00", "reteica_terceros"),
    f("18", "RETENCIÓN POR SERVICIOS", "$11,000.00", "reteica_terceros"),
    f("20", "AUTORRETENCIÓN ACTIVIDAD PRINCIPAL", "$300,000.00", "autorretencion_ica"),
    f("22", "AUTORRETENCIÓN OTRAS ACTIVIDADES", "$37,000.00", "autorretencion_ica"),
    f("24", "TOTAL RETENCIÓN Y AUTORRETENCIÓN", "$398,000.00", "no_se_usa"),
    f("32", "TOTAL A PAGAR", "$398,000.00", "total_a_pagar"),
  ],
  { periodoImpreso: "PERIODO A DECLARAR 8", periodicidad: "Mensual" },
);

/** Valledupar, BIM 4: el total en 30, 32, 33, 35 y 36; la fecha de firma «23/09/026». */
export const VALLEDUPAR_BIM4 = declaracion(
  "ALCALDÍA DE VALLEDUPAR",
  "Cesar",
  [
    f("22", "BASE AUTORRETENCIÓN", "333.167.000", "base"),
    f("23", "AUTORRETENCIÓN", "1.999.000", "autorretencion_ica"),
    f("24", "AVISOS Y TABLEROS", "300.000", "avisos_tableros"),
    f("26", "RETENCIONES QUE LE PRACTICARON", "497.000", "retenciones_a_favor"),
    f("28", "SALDO A FAVOR PERÍODO ANTERIOR", "0", "saldo_favor_anterior"),
    f("30", "TOTAL SALDO A CARGO", "1.802.000", "total_a_pagar"),
    f("32", "VALOR A PAGAR", "1.802.000", "total_a_pagar"),
    f("33", "TOTAL A PAGAR", "1.802.000", "no_se_usa"),
    f("35", "TOTAL A PAGAR", "1.802.000", "total_a_pagar"),
    f("36", "TOTAL PAGADO", "1.802.000", "no_se_usa"),
    f("", "FIRMADO ELECTRÓNICAMENTE", "23/09/026", "fecha_presentacion"),
  ],
  { periodoImpreso: "Julio-Agosto", periodicidad: "Bimestral" },
);

/** Neiva, septiembre: «18 MAS SANCIONES 262.000», sanción única con valor. */
export const NEIVA_SEPTIEMBRE = declaracion(
  "ALCALDÍA DE NEIVA",
  "Huila",
  [
    f("17", "AUTORRETENCIÓN ICA", "365.000", "autorretencion_ica"),
    f("18", "MAS SANCIONES", "262.000", ""),
    f("19", "TOTAL SALDO A CARGO", "627.000", "total_a_pagar"),
  ],
  { periodoImpreso: "SEPTIEMBRE", periodicidad: "Mensual" },
);

/** Sincelejo y Dosquebradas, BIM 3: un PDF con dos municipios. */
export const SINCELEJO_BIM3 = declaracion(
  "ALCALDÍA DE SINCELEJO",
  "Sucre",
  [
    f("20", "AUTORRETENCIÓN", "2.047.000", "autorretencion_ica"),
    f("21", "AVISOS Y TABLEROS", "307.000", "avisos_tableros"),
    f("23", "SOBRETASA BOMBERIL", "102.000", "bomberil"),
    f("24", "SOBRETASA DE SEGURIDAD", "0", "seguridad"),
    f("38", "TOTAL A PAGAR", "2.456.000", "total_a_pagar"),
  ],
  { clase: "ica", periodoImpreso: "BIMESTRE 3", periodicidad: "Bimestral" },
);
export const DOSQUEBRADAS_BIM3 = declaracion(
  "MUNICIPIO DE DOSQUEBRADAS",
  "Risaralda",
  [
    f("10", "AUTORRETENCIÓN", "812.000", "autorretencion_ica"),
    f("11", "AVISOS Y TABLEROS", "122.000", "avisos_tableros"),
    f("20", "TOTAL A PAGAR", "934.000", "total_a_pagar"),
  ],
  { periodoImpreso: "BIMESTRE 3", periodicidad: "Bimestral" },
);
export const SINCELEJO_Y_DOSQUEBRADAS = lecturaDe(SINCELEJO_BIM3, DOSQUEBRADAS_BIM3);

/** «Borrador BIM 4» de Dosquebradas. */
export const DOSQUEBRADAS_BORRADOR = declaracion("MUNICIPIO DE DOSQUEBRADAS", "Risaralda", DOSQUEBRADAS_BIM3.campos, {
  periodoImpreso: "BIMESTRE 4",
  periodicidad: "Bimestral",
  borrador: "si",
  presentada: "no",
  constanciaPresentacion: "",
  senalesBorrador: "marca de agua BORRADOR",
});

// ---------------------------------------------------------------------------------------------
// Fase 3: homologación (mismo formato en otro municipio, el mes siguiente, otra numeración)
// ---------------------------------------------------------------------------------------------

/**
 * Neiva, febrero: el mismo formato que enero (cifras inventadas). La IA vuelve a proponer el 22; con
 * la homologación de enero, el total llega en el 19.
 */
export const NEIVA_FEBRERO = declaracion(
  "ALCALDÍA DE NEIVA",
  "Huila",
  [
    f("15", "BASE GRAVABLE AUTORRETENCIÓN", "210.000.000", "base", { columna: "BASE" }),
    f("16", "RETENCIONES PRACTICADAS A TERCEROS", "10.000", "reteica_terceros"),
    f("17", "AUTORRETENCIÓN ICA", "840.000", "autorretencion_ica"),
    f("18", "SANCIONES", "0", "sancion_1"),
    f("19", "TOTAL SALDO A CARGO", "850.000", "no_se_usa"),
    f("20", "SALDO A FAVOR", "0", "saldo_a_favor"),
    f("21", "INTERESES DE MORA", "0", "intereses"),
    f("22", "TOTAL A PAGAR", "0", "total_a_pagar"),
    f("", "No.", "260200012399", "radicado"),
    f("", "FECHA MÁXIMA PRESENT.", "2026-03-20", "fecha_vencimiento"),
  ],
  { periodoImpreso: "PERIODO: FEBRERO", periodicidad: "Mensual" },
);

/**
 * Villavicencio, BIM 3: el mismo formato que Neiva (otro renglón para el total): se propone «como en
 * Neiva». Base 927.235.000; autorretención y total 5.563.000 en el renglón 20; el 23 en 0.
 */
export const VILLAVICENCIO_BIM3 = declaracion(
  "ALCALDÍA DE VILLAVICENCIO",
  "Meta",
  [
    f("15", "BASE GRAVABLE AUTORRETENCIÓN", "927.235.000", "base", { columna: "BASE" }),
    f("16", "RETENCIONES PRACTICADAS A TERCEROS", "0", "reteica_terceros"),
    f("17", "AUTORRETENCIÓN ICA", "5.563.000", "autorretencion_ica"),
    f("18", "SANCIONES", "0", "sancion_1"),
    f("20", "TOTAL SALDO A CARGO", "5.563.000", "no_se_usa"),
    f("21", "SALDO A FAVOR", "0", "saldo_a_favor"),
    f("22", "INTERESES DE MORA", "0", "intereses"),
    f("23", "TOTAL A PAGAR", "0", "total_a_pagar"),
  ],
  { periodoImpreso: "BIMESTRE 3", periodicidad: "Bimestral" },
);

/**
 * Valledupar, BIM 1: otra numeración que el BIM 4 (cifras inventadas). La homologación de este
 * bimestre sirve en el BIM 4 porque la llave no lleva el número de renglón.
 */
export const VALLEDUPAR_BIM1 = declaracion(
  "ALCALDÍA DE VALLEDUPAR",
  "Cesar",
  [
    f("20", "BASE AUTORRETENCIÓN", "250.000.000", "base"),
    f("21", "AUTORRETENCIÓN", "1.500.000", "autorretencion_ica"),
    f("22", "AVISOS Y TABLEROS", "225.000", "avisos_tableros"),
    f("24", "RETENCIONES QUE LE PRACTICARON", "300.000", "retenciones_a_favor"),
    f("26", "SALDO A FAVOR PERÍODO ANTERIOR", "0", "saldo_favor_anterior"),
    f("28", "TOTAL SALDO A CARGO", "1.425.000", "total_a_pagar"),
    f("30", "VALOR A PAGAR", "1.425.000", "total_a_pagar"),
    f("31", "TOTAL A PAGAR", "1.425.000", "no_se_usa"),
    f("33", "TOTAL A PAGAR", "1.425.000", "total_a_pagar"),
    f("34", "TOTAL PAGADO", "1.425.000", "no_se_usa"),
    f("", "FIRMADO ELECTRÓNICAMENTE", "20/03/2026", "fecha_presentacion"),
  ],
  { periodoImpreso: "Enero-Febrero", periodicidad: "Bimestral" },
);

/**
 * Bucaramanga, mensual: matriz de cuatro columnas; la fila «5+6+7» alimenta los campos 5 (IND Y
 * CIO), 6.2 (S. BOMB) y 6.1 (AVISOS Y TABL). Sin base, intereses ni radicado; valores sin redondear
 * y total redondeado a miles (cifras inventadas).
 */
export const BUCARAMANGA_JULIO = declaracion(
  "ALCALDÍA DE BUCARAMANGA",
  "Santander",
  [
    f("4", "RETENCIONES PRACTICADAS A TERCEROS", "120.450", "reteica_terceros", { columna: "IND Y CIO" }),
    f("5+6+7", "TOTAL AUTORRETENCIÓN", "1.234.567", "autorretencion_ica", { columna: "IND Y CIO" }),
    f("5+6+7", "TOTAL AUTORRETENCIÓN", "185.185", "avisos_tableros", { columna: "AVISOS Y TABL" }),
    f("5+6+7", "TOTAL AUTORRETENCIÓN", "37.037", "bomberil", { columna: "S. BOMB" }),
    f("5+6+7", "TOTAL AUTORRETENCIÓN", "1.456.789", "no_se_usa", { columna: "TOTAL" }),
    f("8", "MENOS RETENCIONES QUE LE PRACTICARON", "0", "retenciones_a_favor", { columna: "TOTAL" }),
    f("11", "SANCIÓN POR CORRECCIÓN", "0", "sancion_1", { columna: "TOTAL" }),
    f("14", "SANCIÓN POR EXTEMPORANEIDAD", "0", "sancion_2", { columna: "TOTAL" }),
    f("15", "TOTAL A PAGAR", "1.577.000", "total_a_pagar", { columna: "TOTAL" }),
  ],
  { periodoImpreso: "PERIODO JULIO", periodicidad: "Mensual" },
);

/**
 * Bucaramanga con la autorretención por tipo (renglones 5, 6 y 7) y sin base gravable: la base se
 * calcula con la tarifa de cada tipo (cifras inventadas).
 */
export const bucaramangaPorTipo = (bienes: string, servicios: string, otras: string, total: string, periodo: string, rotuloBienes = "AUTORETENCIÓN POR VENTA DE BIENES"): DeclaracionCrudaIca =>
  declaracion(
    "ALCALDÍA DE BUCARAMANGA",
    "Santander",
    [
      f("4", "RETENCIONES PRACTICADAS A TERCEROS", "0", "reteica_terceros", { columna: "IND Y CIO" }),
      f("5", rotuloBienes, bienes, "no_se_usa", { columna: "IND Y CIO" }),
      f("6", "AUTORETENCIÓN POR VENTA DE SERVICIOS", servicios, "no_se_usa", { columna: "IND Y CIO" }),
      f("7", "OTRAS AUTORETENCIONES", otras, "no_se_usa", { columna: "IND Y CIO" }),
      f("5+6+7", "TOTAL AUTORRETENCIÓN", total, "autorretencion_ica", { columna: "IND Y CIO" }),
      f("15", "TOTAL A PAGAR", total, "total_a_pagar", { columna: "TOTAL" }),
    ],
    { periodoImpreso: periodo, periodicidad: "Mensual" },
  );
/** Julio: solo venta de bienes. 2.100.000 ÷ 4,2 por mil = 500.000.000. */
export const BUCARAMANGA_TIPOS_JULIO = bucaramangaPorTipo("2.100.000", "0", "0", "2.100.000", "PERIODO JULIO");
/** Agosto: bienes y servicios. 1.000.000 ÷ 4,2 por mil + 630.000 ÷ 7 por mil = 328.095.238. */
export const BUCARAMANGA_TIPOS_AGOSTO = bucaramangaPorTipo("1.000.000", "630.000", "0", "1.630.000", "PERIODO AGOSTO");

export const SOPORTE_DE_PAGO: LecturaCrudaIca ={ tipoDocumento: "soporte_pago", descripcionDocumento: "recibo de pago bancario", declaraciones: [] };
export const OTRO_DOCUMENTO: LecturaCrudaIca = { tipoDocumento: "otro", descripcionDocumento: "un certificado de retención de ICA.", declaraciones: [] };
