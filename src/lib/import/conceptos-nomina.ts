// Parser del Excel de carga masiva de CONCEPTOS DE NÓMINA (RF-NOM-08):
// `Plantilla_Conceptos_Nomina.xlsx`, hoja «Conceptos» (encabezados en la fila 1, datos desde
// la fila 2). Devuelve las filas crudas + errores de ESTRUCTURA.
//
// Columnas de la plantilla (las del documento de requisitos, en ese orden):
//   cliente    → `cliente_id`: la opción de la lista («NOMBRE · NIT»), el NIT, el código o   *
//                el nombre exacto (se resuelve en la Server Action)
//   grupo      → `grupo` (grupo de cuenta contable RF-NOM-02: sueldos, prima, cesantías…)
//   código     → `clasificador` (la llave: en Nómina el clasificador ES el código)        (*)
//   concepto   → `descripcion` (el nombre legible). Opcional desde el 5/Oct/2026: vacío, se
//                conserva el que ya tuviera el concepto y, sin ninguno, el Consolidado muestra
//                el nombre que trae el archivo de nómina.
//   (*) Sin código, el NOMBRE es la llave (11/Oct/2026, «Agrupar por»): la fila se guarda con
//       `agrupar_por = concepto` y aplica a los cargues cuyo Consolidado se agrupa por nombre del
//       concepto. Sin código ni nombre, la fila es un error.
//   cuenta     → cuenta contable DEL CLIENTE (6-10 dígitos: 51050601, 0005060000) o la     *
//                Russell de 6 (510506). Una o varias separadas con «;», o en filas repetidas del
//                mismo concepto y centro (se unen). La Server Action la
//                lleva a Russell por la homologación del balance (RF-NOM-10) o por su
//                estructura PUC; aquí solo se exige que tenga al menos 6 dígitos.
//   agrupador  → centro de costo / clase del archivo (opcional): permite que un mismo
//                concepto vaya a 510506 en administración y a 720506 en producción.
//
// Como todos los importadores, el parser es PURO: no consulta la BD. La existencia del
// cliente y la resolución de la cuenta se hacen en la Server Action (`importarConceptosNomina`).

import type ExcelJS from "exceljs";
import { celdaTexto, normalizar, cargarWorkbook } from "./xlsx";
import type { ErrorImport } from "./maestros";
import { normalizarGrupoConcepto } from "@/lib/modulos/nomina/grupos-concepto";
import { clasificadorCanonico, codigoConceptoCanonico, digitosCuenta } from "@/lib/modulos/nomina/homologacion";
import { CAPA_CATALOGO } from "@/lib/modulos/nomina/memoria-capas";

export const HOJA_CONCEPTOS = "Conceptos";

/** Módulo al que pertenecen los conceptos cargados (código de `Module.code`). */
export const MODULO_CONCEPTOS_NOMINA = "NOM";

/** Dígitos de la cuenta Russell de Nómina: el módulo cruza a 6 (`nivelCruce` del descriptor). */
export const DIGITOS_CUENTA_NOMINA = 6;

/** Mínimo de dígitos de una cuenta aceptable (Russell de 6 o cuenta del cliente de 6+). */
export const MIN_DIGITOS_CUENTA = 6;

/** Columnas que el encabezado tiene que traer; además, la del código o la del nombre del concepto. */
export const COLUMNAS_REQUERIDAS = ["cliente", "cuenta"] as const;
export type ColumnaConcepto = (typeof COLUMNAS_REQUERIDAS)[number] | "codigo" | "concepto" | "grupo" | "agrupador";

/** Dimensión de la llave de un concepto cargado: su código o, sin código, su nombre. */
export type AgruparPorConcepto = "codigo" | "concepto";

const ETIQUETA_COLUMNA: Record<ColumnaConcepto, string> = {
  cliente: "Cliente (NIT o código)",
  grupo: "Grupo de cuenta contable",
  codigo: "Código del concepto",
  concepto: "Nombre del concepto",
  cuenta: "Cuenta contable del cliente",
  agrupador: "Centro de costo / clase",
};

/**
 * Una entrada del catálogo de conceptos, venga de la plantilla o del catálogo nativo del ERP.
 * Es lo que la Server Action resuelve y escribe.
 */
export type ConceptoCatalogoEntrada = {
  fila: number;
  /**
   * Llave del concepto: su código canónico (sin ceros a la izquierda) o, en una fila de la
   * plantilla sin código, su nombre canónico (`agruparPor: "concepto"`).
   */
  codigo: string;
  /** Qué es la llave. Ausente = el código (los catálogos del ERP siempre lo traen). */
  agruparPor?: AgruparPorConcepto;
  /** Nombre legible del concepto ('' = el archivo no lo trae: es opcional). */
  concepto: string;
  /** Id del grupo RF-NOM-02, o null para sugerirlo (por nombre o subcuenta). */
  grupo: string | null;
  /** Centro de costo / clase del archivo ('' = a todos). */
  agrupador: string;
  /** Cuentas (solo dígitos, ≥ 6): del cliente o Russell de 6, sin repetir. */
  cuentas: string[];
  /** Tipo del concepto tal como lo imprime el ERP (Ingreso / Deducción), informativo. */
  tipo?: string | null;
};

export type FilaConceptoNomina = ConceptoCatalogoEntrada & {
  /** NIT o código del cliente, tal como vino en el archivo. */
  cliente: string;
};

export type ParseConceptosNomina = {
  filas: FilaConceptoNomina[];
  errores: ErrorImport[];
  /** Avisos que no impiden la carga (conceptos que venían en varias filas y se unieron). */
  avisos?: string[];
};

/** Estado que devuelve la Server Action `importarConceptosNomina`. */
export type ImportConceptosNominaState = {
  ok?: boolean;
  message?: string;
  errores?: ErrorImport[];
  /** Avisos que no impiden la carga (cuentas derivadas por estructura, grupos sugeridos…). */
  avisos?: string[];
  resumen?: {
    clientes: number;
    conceptos: number;
    cuentas: number;
    /** Conceptos que ya existían y quedaron con otras cuentas o distinto nombre. */
    actualizados: number;
    /**
     * Con «Reemplazar el catálogo completo»: conceptos que el cliente tenía y el archivo no trae,
     * borrados por el reemplazo. Ausente = la carga no reemplazó el catálogo.
     */
    eliminados?: number;
    /** Cuentas que no llegaron a Russell (clase «00» o de control): quedan con subcuenta. */
    sinRussell: number;
  };
};

/**
 * Solo dígitos, sin truncar: la validación del largo es aparte, para poder decir «5105 es
 * el subgrupo, escribe la cuenta de 6» en vez de convertir en silencio una cuenta en otra.
 */
export function normalizarCuentaConcepto(v: string): string {
  return digitosCuenta(v);
}

/** Código del concepto canónico (sin espacios sobrantes ni ceros a la izquierda). */
export function normalizarCodigoConcepto(v: string): string {
  return codigoConceptoCanonico(v);
}

/**
 * Opción de la lista de clientes de la plantilla: «NOMBRE · NIT» (o el código, sin NIT). El nombre
 * va primero para que, en Excel, escribir parte del nombre filtre la lista desplegable.
 */
export function opcionClientePlantilla(c: { name: string; nit: string; code: string }): string {
  return `${c.name.trim()} · ${c.nit.trim() || c.code.trim()}`;
}

/**
 * Lo que identifica al cliente en la celda de la plantilla: de una opción de la lista
 * («KAKARAKA S.A.S. · 800070771») queda lo que va después del último «·» (el NIT o el código);
 * un NIT, un código o un nombre escritos a mano quedan como vienen.
 */
export function valorClientePlantilla(texto: string): string {
  const t = String(texto ?? "").trim();
  const i = t.lastIndexOf("·");
  return i >= 0 ? t.slice(i + 1).trim() : t;
}

/** Separa «510530 ; 720510» en cuentas normalizadas, sin repetir. Devuelve errores por parte. */
export function partirCuentas(cuentaRaw: string): { cuentas: string[]; errores: string[] } {
  const partes = String(cuentaRaw ?? "").split(/[;|]/).map((c) => c.trim()).filter(Boolean);
  const cuentas: string[] = [];
  const errores: string[] = [];
  for (const parte of partes) {
    const cuenta = normalizarCuentaConcepto(parte);
    if (cuenta.length < MIN_DIGITOS_CUENTA) {
      errores.push(
        cuenta.length === 4
          ? `Cuenta inválida: «${parte}» es el subgrupo; escribe la cuenta contable del cliente (51050601) o la Russell de ${DIGITOS_CUENTA_NOMINA} dígitos (${cuenta}06).`
          : `Cuenta inválida: «${parte}» (debe ser la cuenta contable del cliente o la Russell de ${DIGITOS_CUENTA_NOMINA} dígitos).`,
      );
      continue;
    }
    if (!cuentas.includes(cuenta)) cuentas.push(cuenta);
  }
  return { cuentas, errores };
}

/** Localiza cada columna en la fila de encabezados. */
function ubicarColumnas(ws: ExcelJS.Worksheet): Partial<Record<ColumnaConcepto, number>> {
  const cols: Partial<Record<ColumnaConcepto, number>> = {};
  ws.getRow(1).eachCell((cell, c) => {
    const h = normalizar(celdaTexto(cell.value));
    if (!h) return;
    // El orden importa: «grupo de cuenta contable» contiene «cuenta»; «código del concepto»
    // contiene «concepto»; «centro de costo / clase» no debe caer en ninguna otra.
    if (!cols.cliente && (h.includes("cliente") || h.includes("nit"))) cols.cliente = c;
    else if (!cols.agrupador && (h.includes("centro") || h.includes("agrupador") || h.startsWith("clase") || h.includes("area"))) cols.agrupador = c;
    else if (!cols.grupo && h.startsWith("grupo")) cols.grupo = c;
    else if (!cols.codigo && (h.startsWith("codigo") || h.startsWith("cod "))) cols.codigo = c;
    else if (!cols.concepto && (h.includes("concepto") || h.includes("descripcion") || h.startsWith("nombre"))) cols.concepto = c;
    else if (!cols.cuenta && h.includes("cuenta")) cols.cuenta = c;
  });
  return cols;
}

export async function parseConceptosNominaWorkbook(
  data: ArrayBuffer | Buffer,
): Promise<ParseConceptosNomina> {
  const wb = await cargarWorkbook(data);
  if (!wb) {
    return {
      filas: [],
      errores: [
        {
          hoja: "Archivo",
          fila: 0,
          mensaje:
            "No se pudo leer el archivo. Asegúrate de subir un .xlsx válido (vuelve a guardarlo desde Excel si es necesario).",
        },
      ],
    };
  }

  const ws = wb.getWorksheet(HOJA_CONCEPTOS);
  if (!ws) {
    return {
      filas: [],
      errores: [{ hoja: HOJA_CONCEPTOS, fila: 0, mensaje: `No se encontró la hoja «${HOJA_CONCEPTOS}».` }],
    };
  }

  const cols = ubicarColumnas(ws);
  const faltan: ColumnaConcepto[] = COLUMNAS_REQUERIDAS.filter((k) => !cols[k]);
  // La llave del concepto es el código o, sin él, el nombre: basta una de las dos columnas.
  if (!cols.codigo && !cols.concepto) faltan.push("codigo");
  if (faltan.length > 0) {
    return {
      filas: [],
      errores: [
        {
          hoja: HOJA_CONCEPTOS,
          fila: 1,
          mensaje: `Encabezados incompletos: faltan columnas (${faltan
            .map((k) => ETIQUETA_COLUMNA[k])
            .join(", ")}).`,
        },
      ],
    };
  }

  const errores: ErrorImport[] = [];
  const filas: FilaConceptoNomina[] = [];
  const val = (row: ExcelJS.Row, c?: number) => (c ? celdaTexto(row.getCell(c).value) : "");
  // (cliente normalizado + código + agrupador) ya visto → su fila en `filas`. Una fila repetida del
  // mismo concepto y centro SUMA sus cuentas a la primera: es como exportan el catálogo muchos ERP
  // (una fila por cuenta: FAM, centro 314 → 51050601 y 72050601), y equivale a separarlas con «;».
  const vistos = new Map<string, number>();
  const unidos = new Set<string>();
  let porNombre = 0;

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const textoFila = ((row.values as ExcelJS.CellValue[]) ?? []).map((v) => celdaTexto(v)).join(" ");
    if (/EJEMPLO/i.test(textoFila)) continue;

    // Elegido de la lista viene «NOMBRE · NIT»: se toma el NIT (o el código).
    const cliente = valorClientePlantilla(val(row, cols.cliente));
    const codigo = normalizarCodigoConcepto(val(row, cols.codigo));
    const concepto = val(row, cols.concepto).trim();
    const cuentaRaw = val(row, cols.cuenta).trim();
    const grupoRaw = val(row, cols.grupo).trim();
    const agrupador = val(row, cols.agrupador).trim();

    if (!cliente && !codigo && !concepto && !cuentaRaw && !grupoRaw && !agrupador) continue; // fila vacía

    const errs: string[] = [];
    if (!cliente) errs.push("Falta el cliente (NIT o código).");
    // La llave es el código; sin él, el NOMBRE (para los cargues agrupados por nombre del concepto).
    // Con código, el nombre es opcional: ya viene en el archivo de nómina.
    const nombreLlave = clasificadorCanonico("concepto", concepto);
    if (!codigo && !nombreLlave) errs.push("Falta el código del concepto (o su nombre, para agrupar por nombre).");
    const agruparPor: AgruparPorConcepto = codigo ? "codigo" : "concepto";
    const llave = codigo || nombreLlave;

    const { cuentas, errores: errCuentas } = partirCuentas(cuentaRaw);
    if (!cuentaRaw) errs.push("Falta la cuenta contable.");
    errs.push(...errCuentas);

    let grupo: string | null = null;
    if (grupoRaw) {
      grupo = normalizarGrupoConcepto(grupoRaw);
      if (!grupo) errs.push(`Grupo de cuenta contable no reconocido: «${grupoRaw}». Usa uno de la hoja Referencias (Sueldos, Horas extras, Cesantías, Prima de servicios…) o déjalo vacío para que se sugiera.`);
    }

    if (errs.length > 0) {
      for (const m of errs) errores.push({ hoja: HOJA_CONCEPTOS, fila: r, mensaje: m });
      continue;
    }

    // El mismo concepto y centro en otra fila: sus cuentas se suman a la primera (el nombre y el
    // grupo, los primeros que vengan). Un concepto por código y otro por nombre no se mezclan.
    const clave = `${normalizar(cliente)}|${agruparPor}|${normalizar(llave)}|${normalizar(agrupador)}`;
    const previa = vistos.get(clave);
    if (previa != null) {
      const primera = filas[previa];
      primera.cuentas = [...new Set([...primera.cuentas, ...cuentas])];
      if (!primera.concepto && concepto) primera.concepto = concepto;
      if (!primera.grupo && grupo) primera.grupo = grupo;
      unidos.add(clave);
      continue;
    }
    vistos.set(clave, filas.length);
    if (agruparPor === "concepto") porNombre++;
    filas.push({ fila: r, cliente, codigo: llave, agruparPor, concepto, grupo, agrupador, cuentas });
  }

  const avisos = [
    ...(unidos.size > 0
      ? [`${unidos.size} concepto(s) venían en varias filas para el mismo cliente y centro: sus cuentas se unieron, como si vinieran en una fila separadas con «;».`]
      : []),
    ...(porNombre > 0
      ? [`${porNombre} concepto(s) sin código se guardaron por su NOMBRE: aplican a los cargues cuyo Consolidado se agrupa por nombre del concepto.`]
      : []),
  ];
  return { filas, errores, avisos };
}

/** Una fila lista para `consolidacion_modulo_cliente` (ya resuelta la cuenta Russell). */
export type FilaConceptoAEscribir = {
  clienteId: number;
  clasificador: string;
  /** Qué es el clasificador: el código del concepto o, sin código, su nombre. */
  agruparPor: AgruparPorConcepto;
  /** null = sin nombre en el archivo: la escritura conserva el que ya tuviera el concepto. */
  descripcion: string | null;
  agrupador: string;
  grupo: string | null;
  subcuentaPuc: string | null;
  cuentaCliente: string;
  cuenta4: string;
  cuenta6: string;
};

/**
 * El nombre del concepto es opcional. Una fila sin él toma el nombre del mismo código (el nombre
 * es del concepto, no del centro): primero el que traiga otra fila del mismo archivo y, si no, el
 * que ya tenía en la memoria del cliente —la carga reemplaza las filas y si no se perdería—.
 * Sin ninguno queda null y el Consolidado muestra el nombre que trae el archivo de nómina.
 */
export function completarNombresConceptos<T extends { clienteId: number; clasificador: string; descripcion: string | null; agruparPor?: string }>(
  filas: readonly T[],
  previas: readonly { clienteId: number; clasificador: string; descripcion: string | null; agruparPor?: string }[],
): T[] {
  // El nombre es del concepto en SU dimensión: el código «1» y un concepto llamado «1» no se cruzan.
  const llave = (f: { clienteId: number; clasificador: string; agruparPor?: string }) => `${f.clienteId}|${f.agruparPor ?? "codigo"}|${f.clasificador}`;
  const nombres = new Map<string, string>();
  for (const f of [...filas, ...previas]) {
    const clave = llave(f);
    if (f.descripcion?.trim() && !nombres.has(clave)) nombres.set(clave, f.descripcion);
  }
  return filas.map((f) => (f.descripcion?.trim() ? f : { ...f, descripcion: nombres.get(llave(f)) ?? null }));
}

type LlaveConcepto = { clienteId: number; agruparPor: string; clasificador: string; agrupador: string };
const textoLlave = (c: LlaveConcepto) => `${c.clienteId}|${c.agruparPor}|${c.clasificador}|${c.agrupador}`;

/**
 * Reemplazo del catálogo completo: cuántos conceptos (cliente, llave, centro) que hay hoy en la
 * memoria NO vienen en el archivo, es decir, cuántos desaparecen. Las filas actuales llegan una por
 * cuenta; un concepto con varias cuentas cuenta una vez.
 */
export function conceptosFueraDelArchivo(actuales: readonly LlaveConcepto[], delArchivo: readonly LlaveConcepto[]): number {
  const nuevas = new Set(delArchivo.map(textoLlave));
  return new Set(actuales.map(textoLlave).filter((k) => !nuevas.has(k))).size;
}

/** Origen con que la carga masiva deja sus filas en la memoria del cliente. */
export const ORIGEN_CARGA_MASIVA = "carga_masiva";

/**
 * Qué escribe la carga masiva, en DOS sentencias y no dos por concepto: las claves
 * (cliente, concepto, centro) cuyas cuentas se reemplazan —lo que el archivo no menciona queda
 * intacto— y todas las filas nuevas. Dentro de cada clave una misma cuenta no se repite.
 */
export function planEscrituraConceptos(
  filas: readonly FilaConceptoAEscribir[],
  actor: string | null,
): {
  claves: { clienteId: number; agruparPor: AgruparPorConcepto; clasificador: string; agrupador: string }[];
  data: (Omit<FilaConceptoAEscribir, "clienteId"> & { clienteId: number; moduloCodigo: string; origen: string; capa: string; actualizadoPor: string | null })[];
} {
  const claves = new Map<string, { clienteId: number; agruparPor: AgruparPorConcepto; clasificador: string; agrupador: string }>();
  const vistas = new Set<string>();
  const data: ReturnType<typeof planEscrituraConceptos>["data"] = [];
  for (const f of filas) {
    const clave = `${f.clienteId}|${f.agruparPor}|${f.clasificador}|${f.agrupador}`;
    if (!claves.has(clave)) claves.set(clave, { clienteId: f.clienteId, agruparPor: f.agruparPor, clasificador: f.clasificador, agrupador: f.agrupador });
    const cuenta = `${clave}|${f.cuenta6}|${f.cuentaCliente}`;
    if (vistas.has(cuenta)) continue;
    vistas.add(cuenta);
    // La carga masiva escribe en la capa del CATÁLOGO: no toca lo asignado a mano en el Consolidado.
    data.push({ ...f, moduloCodigo: MODULO_CONCEPTOS_NOMINA, origen: ORIGEN_CARGA_MASIVA, capa: CAPA_CATALOGO, actualizadoPor: actor });
  }
  return { claves: [...claves.values()], data };
}
