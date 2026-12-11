// VENCIMIENTOS DE ICA por cliente, municipio y período (AutoReteICA · Fase 1, campo 9 del diseño).
// La plantilla sale LLENA para el cliente y el año elegidos: una fila por cada municipio activo del
// cliente y cada período del año según su periodicidad (mensual 12, bimestral 6), con la fecha que
// ya estuviera cargada. El usuario completa o corrige la columna de la fecha y la vuelve a subir.
//
// Columnas: municipio, departamento, año, período (nombre), mes final (D5: el bimestre 4 es el 8)
// y fecha de vencimiento (DD/MM/AAAA). La hoja «Instrucciones» trae el cliente y el año de la
// plantilla, para no cargar la de otro cliente por error.
//
// Puro (sin BD): la Server Action pasa el cliente, el año y sus municipios, y hace el upsert por
// (cliente, municipio, año, mes final).

import ExcelJS from "exceljs";
import { EXCEL, escribirLibroMarca } from "@/lib/export/marca-excel";
import { claveNit } from "@/lib/nit";
import {
  departamentoCanonico,
  esMesFinalValido,
  limpiarNombreMunicipio,
  llaveMunicipio,
  mesesFinalesEnPalabras,
  mesFinalDesdeTexto,
  nombreCompletoMunicipio,
  normalizarTextoMunicipio,
  periodosDelAnio,
  type PeriodicidadIca,
} from "@/lib/impuestos/autoreteica/municipios";
import { celdaTexto, cargarWorkbook, normalizar } from "./xlsx";
import type { ErrorImport } from "./maestros";
import { opcionClientePlantilla, valorClientePlantilla } from "./conceptos-nomina";
import { BORDE_PLANTILLA_ICA, encabezadoPlantillaIca, instruccionesPlantillaIca } from "./municipios-ica";

export const HOJA_VENCIMIENTOS_ICA = "Vencimientos";
const HOJA_INSTRUCCIONES = "Instrucciones";
export const HEADERS_PLANTILLA_VENCIMIENTOS_ICA = ["Municipio *", "Departamento *", "Año *", "Período", "Mes final *", "Fecha de vencimiento (DD/MM/AAAA)"] as const;
/** Un vencimiento va después del cierre del período y, a lo sumo, un año después. */
const DIAS_MAXIMOS_DESPUES_DEL_CIERRE = 366;

export type ClientePlantillaIca = { name: string; nit: string; code: string };

/** Un municipio del cliente, con su periodicidad vigente. */
export type MunicipioDelClienteIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  llave: string;
  periodicidad: PeriodicidadIca;
  /** false = el cliente lo tiene desactivado. */
  activo: boolean;
};

export function nombrePlantillaVencimientosIca(cliente: ClientePlantillaIca, anio: number): string {
  const codigo = (cliente.code || cliente.nit).replace(/[^A-Za-z0-9-]+/g, "_");
  return `Vencimientos_ICA_${codigo}_${anio}.xlsx`;
}

// ---------------------------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------------------------

/** «2026-09-15» → «15/09/2026». */
export function fechaIsoATexto(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function isoValido(anio: number, mes: number, dia: number): string | null {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (anio < 1900 || anio > 2200 || mes < 1 || mes > 12 || dia < 1) return null;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null; // 31/02
  return `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function isoDeFecha(d: Date): string | null {
  return Number.isNaN(d.getTime()) ? null : isoValido(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * La fecha de una celda, venga como fecha de Excel (exceljs la entrega como Date en UTC), como
 * número de serie o como texto DD/MM/AAAA, D/M/AAAA o AAAA-MM-DD.
 */
export function fechaDeCelda(v: ExcelJS.CellValue): { iso: string } | { vacia: true } | { invalida: string } {
  const valor = v != null && typeof v === "object" && !(v instanceof Date) && "result" in v ? (v as { result?: unknown }).result : v;
  if (valor == null || valor === "") return { vacia: true };
  if (valor instanceof Date) {
    const iso = isoDeFecha(valor);
    return iso ? { iso } : { invalida: String(valor) };
  }
  if (typeof valor === "number") {
    // Número de serie de Excel: días desde el 30/12/1899.
    const iso = Number.isFinite(valor) && valor > 0 ? isoDeFecha(new Date(Date.UTC(1899, 11, 30) + Math.round(valor) * 86_400_000)) : null;
    return iso ? { iso } : { invalida: String(valor) };
  }
  const texto = celdaTexto(valor as ExcelJS.CellValue);
  if (texto === "") return { vacia: true };
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(texto);
  if (m) {
    const iso = isoValido(Number(m[3]), Number(m[2]), Number(m[1]));
    return iso ? { iso } : { invalida: texto };
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(texto);
  if (m) {
    const iso = isoValido(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? { iso } : { invalida: texto };
  }
  return { invalida: texto };
}

/** Último día del mes final del período, en ISO. */
export function cierrePeriodoIso(anio: number, mesFinal: number): string {
  const dia = new Date(Date.UTC(anio, mesFinal, 0)).getUTCDate();
  return isoValido(anio, mesFinal, dia)!;
}

function sumarDiasIso(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return isoDeFecha(new Date(Date.UTC(a!, m! - 1, d! + dias)))!;
}

/** Problema de una fecha de vencimiento para el período, o null si sirve. */
export function problemaFechaVencimiento(fechaIso: string, anio: number, mesFinal: number): string | null {
  const cierre = cierrePeriodoIso(anio, mesFinal);
  if (fechaIso <= cierre) return `La fecha ${fechaIsoATexto(fechaIso)} no es posterior al cierre del período (${fechaIsoATexto(cierre)}): el vencimiento va después.`;
  if (fechaIso > sumarDiasIso(cierre, DIAS_MAXIMOS_DESPUES_DEL_CIERRE)) return `La fecha ${fechaIsoATexto(fechaIso)} está a más de un año del cierre del período (${fechaIsoATexto(cierre)}): revisa el año.`;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Plantilla
// ---------------------------------------------------------------------------------------------

export type DatosPlantillaVencimientosIca = {
  cliente: ClientePlantillaIca;
  anio: number;
  /** Municipios del cliente; la plantilla lleva solo los activos. */
  municipios: readonly MunicipioDelClienteIca[];
  /** Vencimientos ya cargados del año (fecha en ISO). */
  existentes: readonly { municipioId: number; mesFinal: number; fecha: string }[];
};

export async function crearPlantillaVencimientosIca(datos: DatosPlantillaVencimientosIca): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  wb.created = new Date();

  const ws = wb.addWorksheet(HOJA_VENCIMIENTOS_ICA, { views: [{ state: "frozen", ySplit: 1 }] });
  instruccionesPlantillaIca(wb, [
    ["Cliente", opcionClientePlantilla(datos.cliente)],
    ["Año", datos.anio],
    ["Uso", "Escribe la fecha de vencimiento de cada municipio y período en la última columna (DD/MM/AAAA) y sube el archivo en «Cargar vencimientos» con el mismo cliente y año elegidos."],
    ["Filas", "Una por cada municipio activo del cliente y cada período del año según su periodicidad: mensual, 12 meses; bimestral, 6 bimestres. Las fechas ya cargadas vienen escritas."],
    ["Mes final", "El período se identifica por su último mes: el bimestre 04 (julio-agosto) es el mes 8. Bimestral: 2, 4, 6, 8, 10 y 12. Mensual: del 1 al 12."],
    ["Fecha", "Posterior al cierre del período y a no más de un año. Una fila sin fecha se omite: no borra la que ya estuviera cargada."],
    ["Validación", "No se carga nada si alguna fila tiene errores: municipio que no es del cliente o que está desactivado, año distinto del elegido, mes final que no corresponde a la periodicidad o fecha inválida."],
    ["Cliente y año", "Las dos primeras filas de esta hoja dicen de qué cliente y año es la plantilla: si se sube con otro cliente elegido, la carga se rechaza."],
  ]);

  encabezadoPlantillaIca(ws, HEADERS_PLANTILLA_VENCIMIENTOS_ICA);
  const fechas = new Map(datos.existentes.map((e) => [`${e.municipioId}|${e.mesFinal}`, e.fecha]));
  const municipios = datos.municipios
    .filter((m) => m.activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
  let par = false;
  for (const m of municipios) {
    par = !par;
    for (const p of periodosDelAnio(m.periodicidad)) {
      const iso = fechas.get(`${m.municipioId}|${p.mesFinal}`);
      const row = ws.addRow([m.nombre, m.departamento, datos.anio, p.etiqueta, p.mesFinal, iso ? new Date(`${iso}T00:00:00.000Z`) : null]);
      for (let col = 1; col <= HEADERS_PLANTILLA_VENCIMIENTOS_ICA.length; col++) {
        const cell = row.getCell(col);
        cell.border = BORDE_PLANTILLA_ICA;
        cell.alignment = { vertical: "middle" };
        // Cebra por municipio; la fecha, la columna que se diligencia, en blanco.
        if (col < HEADERS_PLANTILLA_VENCIMIENTOS_ICA.length) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: par ? EXCEL.cebra : EXCEL.fondo } };
      }
      row.getCell(6).numFmt = "dd/mm/yyyy";
    }
  }
  ws.autoFilter = { from: "A1", to: "F1" };
  [30, 34, 8, 34, 11, 22].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  return escribirLibroMarca(wb);
}

// ---------------------------------------------------------------------------------------------
// Lectura y validación
// ---------------------------------------------------------------------------------------------

export type FilaVencimientoIca = {
  fila: number;
  municipioId: number;
  /** «Itagüí · Antioquia». */
  municipio: string;
  mesFinal: number;
  /** AAAA-MM-DD. */
  fecha: string;
};

export type ParseVencimientosIca = {
  filas: FilaVencimientoIca[];
  errores: ErrorImport[];
  avisos: string[];
  /** Filas sin fecha: se omiten. */
  sinFecha: number;
};

type Columna = "municipio" | "departamento" | "anio" | "periodo" | "mes" | "fecha";
const ETIQUETA_COLUMNA: Record<Columna, string> = {
  municipio: "Municipio",
  departamento: "Departamento",
  anio: "Año",
  periodo: "Período",
  mes: "Mes final",
  fecha: "Fecha de vencimiento",
};

function ubicarColumnas(ws: ExcelJS.Worksheet): Partial<Record<Columna, number>> {
  const cols: Partial<Record<Columna, number>> = {};
  ws.getRow(1).eachCell((cell, c) => {
    const h = normalizar(celdaTexto(cell.value));
    if (!h) return;
    if (!cols.fecha && (h.includes("fecha") || h.includes("vencimiento"))) cols.fecha = c;
    else if (!cols.departamento && h.includes("departamento")) cols.departamento = c;
    else if (!cols.municipio && (h.includes("municipio") || h.includes("ciudad") || h.includes("distrito"))) cols.municipio = c;
    else if (!cols.anio && (h === "ano" || h === "anio" || h.startsWith("ano ") || h.startsWith("anio "))) cols.anio = c;
    else if (!cols.mes && h.startsWith("mes")) cols.mes = c;
    else if (!cols.periodo && h.startsWith("periodo")) cols.periodo = c;
  });
  return cols;
}

/** ¿La celda «Cliente» de la plantilla nombra al cliente elegido? (sin la celda no se puede saber: sí). */
function plantillaEsDelCliente(texto: string, cliente: ClientePlantillaIca): boolean {
  const valor = valorClientePlantilla(texto);
  if (!valor) return true;
  const nit = claveNit(valor);
  if (nit && nit === claveNit(cliente.nit)) return true;
  const clave = normalizar(valor);
  return clave === normalizar(cliente.code) || clave === normalizar(cliente.name);
}

function leerInstrucciones(wb: ExcelJS.Workbook): { cliente: string | null; anio: number | null } {
  const ws = wb.getWorksheet(HOJA_INSTRUCCIONES);
  let cliente: string | null = null;
  let anio: number | null = null;
  ws?.eachRow((row) => {
    const rotulo = normalizar(celdaTexto(row.getCell(1).value));
    const valor = celdaTexto(row.getCell(2).value);
    if (rotulo === "cliente" && cliente == null) cliente = valor;
    if ((rotulo === "ano" || rotulo === "anio") && anio == null && /^\d{4}$/.test(valor)) anio = Number(valor);
  });
  return { cliente, anio };
}

const ARCHIVO_ILEGIBLE: ErrorImport = {
  hoja: "Archivo",
  fila: 0,
  mensaje: "No se pudo leer el archivo. Asegúrate de subir un .xlsx válido (vuelve a guardarlo desde Excel si es necesario).",
};

/**
 * Lee la plantilla y valida cada fila contra el cliente y el año elegidos: el municipio debe ser un
 * municipio activo del cliente, el año el elegido, el mes final uno de su periodicidad y la fecha
 * válida y posterior al cierre del período. Las filas sin fecha se omiten.
 */
export async function parseVencimientosIcaWorkbook(
  data: ArrayBuffer | Buffer,
  contexto: { anio: number; cliente: ClientePlantillaIca; municipios: readonly MunicipioDelClienteIca[] },
): Promise<ParseVencimientosIca> {
  const vacio = (error: ErrorImport): ParseVencimientosIca => ({ filas: [], errores: [error], avisos: [], sinFecha: 0 });
  const wb = await cargarWorkbook(data);
  if (!wb) return vacio(ARCHIVO_ILEGIBLE);
  const ws = wb.getWorksheet(HOJA_VENCIMIENTOS_ICA);
  if (!ws) return vacio({ hoja: HOJA_VENCIMIENTOS_ICA, fila: 0, mensaje: `No se encontró la hoja «${HOJA_VENCIMIENTOS_ICA}». Usa la plantilla descargada.` });

  const instrucciones = leerInstrucciones(wb);
  if (instrucciones.cliente && !plantillaEsDelCliente(instrucciones.cliente, contexto.cliente)) {
    return vacio({
      hoja: HOJA_INSTRUCCIONES,
      fila: 1,
      mensaje: `La plantilla es de «${instrucciones.cliente}», no de «${opcionClientePlantilla(contexto.cliente)}», el cliente elegido. Descarga la plantilla del cliente elegido o elige el otro cliente.`,
    });
  }

  const cols = ubicarColumnas(ws);
  const faltan: Columna[] = [];
  if (!cols.municipio) faltan.push("municipio");
  if (!cols.mes && !cols.periodo) faltan.push("mes");
  if (!cols.fecha) faltan.push("fecha");
  if (faltan.length > 0) {
    return vacio({ hoja: HOJA_VENCIMIENTOS_ICA, fila: 1, mensaje: `Encabezados incompletos: faltan columnas (${faltan.map((k) => ETIQUETA_COLUMNA[k]).join(", ")}).` });
  }

  const porLlave = new Map(contexto.municipios.map((m) => [m.llave, m]));
  const porNombre = new Map<string, MunicipioDelClienteIca[]>();
  for (const m of contexto.municipios) {
    const clave = normalizarTextoMunicipio(m.nombre);
    porNombre.set(clave, [...(porNombre.get(clave) ?? []), m]);
  }

  const val = (row: ExcelJS.Row, c?: number) => (c ? celdaTexto(row.getCell(c).value) : "");
  const salida: ParseVencimientosIca = { filas: [], errores: [], avisos: [], sinFecha: 0 };
  const vistas = new Map<string, FilaVencimientoIca>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const municipioTexto = limpiarNombreMunicipio(val(row, cols.municipio));
    const deptoTexto = val(row, cols.departamento).trim();
    const anioTexto = val(row, cols.anio).trim();
    const periodoTexto = val(row, cols.periodo).trim();
    const mesTexto = val(row, cols.mes).trim();
    const fecha = fechaDeCelda(row.getCell(cols.fecha!).value);
    if (!municipioTexto && !deptoTexto && !anioTexto && !periodoTexto && !mesTexto && "vacia" in fecha) continue; // fila vacía
    if ("vacia" in fecha) {
      salida.sinFecha++;
      continue;
    }

    const errs: string[] = [];
    // El municipio: por nombre y departamento; sin departamento, por el nombre si el cliente tiene uno solo así.
    let municipio: MunicipioDelClienteIca | undefined;
    if (!municipioTexto) errs.push("Falta el municipio.");
    else if (deptoTexto) {
      const depto = departamentoCanonico(deptoTexto);
      if (!depto) errs.push(`«${deptoTexto}» no es un departamento de Colombia.`);
      else {
        municipio = porLlave.get(llaveMunicipio(municipioTexto, depto.nombre));
        if (!municipio) errs.push(`«${municipioTexto} · ${depto.nombre}» no está entre los municipios del cliente: agrégalo en la pestaña Por cliente.`);
      }
    } else {
      const candidatos = porNombre.get(normalizarTextoMunicipio(municipioTexto)) ?? [];
      if (candidatos.length === 1) municipio = candidatos[0];
      else if (candidatos.length > 1) errs.push(`El cliente tiene varios municipios llamados «${municipioTexto}»: escribe el departamento.`);
      else errs.push(`«${municipioTexto}» no está entre los municipios del cliente: agrégalo en la pestaña Por cliente.`);
    }
    if (municipio && !municipio.activo) {
      errs.push(`«${nombreCompletoMunicipio({ nombre: municipio.nombre, departamento: municipio.departamento })}» está desactivado para este cliente: actívalo en la pestaña Por cliente.`);
    }

    // Vacío vale por el año elegido. Con otro año, la fecha no se compara contra el período.
    const esAnio = /^\d{4}(\.0+)?$/.test(anioTexto);
    const anioOk = !anioTexto || (esAnio && Number(anioTexto) === contexto.anio);
    if (anioTexto && !esAnio) errs.push(`«${anioTexto}» no es un año.`);
    else if (!anioOk) errs.push(`El año ${Number(anioTexto)} no es el elegido (${contexto.anio}): carga cada año por separado.`);

    const mesFinal = mesTexto ? mesFinalDesdeTexto(mesTexto) : mesFinalDesdeTexto(periodoTexto);
    if (!mesTexto && !periodoTexto) errs.push("Falta el mes final del período.");
    else if (mesFinal == null) errs.push(`«${mesTexto || periodoTexto}» no es un mes final válido (del 1 al 12).`);
    else if (municipio && !esMesFinalValido(municipio.periodicidad, mesFinal)) {
      errs.push(`${municipio.nombre} declara ${municipio.periodicidad.toLowerCase()}: el mes final es ${mesesFinalesEnPalabras(municipio.periodicidad)}, no el ${mesFinal}.`);
    }

    if ("invalida" in fecha) errs.push(`«${fecha.invalida}» no es una fecha válida (DD/MM/AAAA).`);
    else if (mesFinal != null && anioOk) {
      const problema = problemaFechaVencimiento(fecha.iso, contexto.anio, mesFinal);
      if (problema) errs.push(problema);
    }

    if (errs.length > 0 || !municipio || mesFinal == null || !("iso" in fecha)) {
      salida.errores.push({ hoja: HOJA_VENCIMIENTOS_ICA, fila: r, mensaje: errs.join(" ") });
      continue;
    }

    const clave = `${municipio.municipioId}|${mesFinal}`;
    const previa = vistas.get(clave);
    if (previa) {
      if (previa.fecha === fecha.iso) salida.avisos.push(`La fila ${r} repite la fila ${previa.fila} (${previa.municipio}, mes ${mesFinal}): se toma una vez.`);
      else salida.errores.push({ hoja: HOJA_VENCIMIENTOS_ICA, fila: r, mensaje: `${previa.municipio}, mes final ${mesFinal}, ya viene en la fila ${previa.fila} con otra fecha (${fechaIsoATexto(previa.fecha)}).` });
      continue;
    }
    const fila: FilaVencimientoIca = { fila: r, municipioId: municipio.municipioId, municipio: nombreCompletoMunicipio(municipio), mesFinal, fecha: fecha.iso };
    vistas.set(clave, fila);
    salida.filas.push(fila);
  }
  return salida;
}

/** Estado de la Server Action de la carga de vencimientos. */
export type ImportVencimientosIcaState = {
  ok?: boolean;
  message?: string;
  errores?: ErrorImport[];
  avisos?: string[];
  resumen?: { creados: number; actualizados: number; sinCambios: number; sinFecha: number };
};
