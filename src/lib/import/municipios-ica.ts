// Carga masiva de los MUNICIPIOS DE ICA DE CADA CLIENTE (AutoReteICA · Fase 1):
// `Plantilla_Municipios_ICA_por_cliente.xlsx`, hoja «Municipios» (encabezados en la fila 1, datos
// desde la fila 2). Columnas: cliente, municipio, departamento, periodicidad y nota.
//
//   cliente       la opción de la lista («NOMBRE · NIT»), el NIT, el código o el nombre exacto
//   municipio     el nombre como se escribe («Itagüí»); si no está en el catálogo, la carga lo crea
//   departamento  uno de los 32 departamentos o Bogotá, D. C. (se aceptan «Valle», «Bogota DC»…)
//   periodicidad  Mensual o Bimestral
//   nota          opcional; vacía conserva la nota que ya tuviera
//
// Todo es PURO (sin BD): la plantilla, el lector y el plan de la carga (qué municipios se crean en
// el catálogo, qué filas se crean, cuáles se actualizan y los errores por fila). La Server Action
// (`src/app/actions/autoreteica-configuracion.ts`) consulta la BD, arma el plan con esto y escribe.

import ExcelJS from "exceljs";
import { EXCEL, escribirLibroMarca } from "@/lib/export/marca-excel";
import { claveNit } from "@/lib/nit";
import {
  DEPARTAMENTOS,
  departamentoCanonico,
  limpiarNombreMunicipio,
  llaveMunicipio,
  MAX_NOTA_MUNICIPIO_CLIENTE,
  mensajeParecido,
  municipiosParecidos,
  nombreCompletoMunicipio,
  normalizarPeriodicidadIca,
  PERIODICIDADES_ICA,
  type MunicipioCatalogo,
  type PeriodicidadIca,
  type TipoParecido,
} from "@/lib/impuestos/autoreteica/municipios";
import { celdaTexto, cargarWorkbook, normalizar } from "./xlsx";
import type { ErrorImport } from "./maestros";
import { opcionClientePlantilla, valorClientePlantilla } from "./conceptos-nomina";

export const HOJA_MUNICIPIOS_CLIENTE = "Municipios";
export const NOMBRE_PLANTILLA_MUNICIPIOS_CLIENTE = "Plantilla_Municipios_ICA_por_cliente.xlsx";
export const HEADERS_PLANTILLA_MUNICIPIOS_CLIENTE = ["Cliente (nombre · NIT) *", "Municipio *", "Departamento *", "Periodicidad *", "Nota"] as const;

const HOJA_REFERENCIAS = "Referencias";
const HOJA_INSTRUCCIONES = "Instrucciones";
const FILAS_EDICION = 500;

// ---------------------------------------------------------------------------------------------
// Estilo de las plantillas de AutoReteICA (también la usa la de vencimientos)
// ---------------------------------------------------------------------------------------------

export const BORDE_PLANTILLA_ICA = {
  top: { style: "thin" as const, color: { argb: EXCEL.borde } },
  left: { style: "thin" as const, color: { argb: EXCEL.borde } },
  bottom: { style: "thin" as const, color: { argb: EXCEL.borde } },
  right: { style: "thin" as const, color: { argb: EXCEL.borde } },
};

/** Fila de encabezados con el azul de la marca. */
export function encabezadoPlantillaIca(ws: ExcelJS.Worksheet, headers: readonly string[]): void {
  ws.addRow([...headers]);
  const fila = ws.getRow(1);
  fila.height = 28;
  for (let col = 1; col <= headers.length; col++) {
    const cell = fila.getCell(col);
    cell.font = { color: { argb: EXCEL.textoEncabezado }, bold: true, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL.encabezado } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = BORDE_PLANTILLA_ICA;
  }
}

/** Hoja «Instrucciones»: la primera columna en azul y negrita. */
export function instruccionesPlantillaIca(wb: ExcelJS.Workbook, filas: (string | number)[][]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(HOJA_INSTRUCCIONES);
  ws.columns = [{ width: 30 }, { width: 110 }];
  ws.addRows(filas);
  ws.eachRow((row) => {
    row.eachCell((cell, col) => {
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = BORDE_PLANTILLA_ICA;
      if (col === 1) {
        cell.font = { bold: true, color: { argb: EXCEL.textoEncabezado } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL.encabezado } };
      }
    });
  });
  return ws;
}

function validacionLista(ws: ExcelJS.Worksheet, columna: number, formula: string, titulo: string, ayuda: string, estricta: boolean) {
  for (let fila = 2; fila <= FILAS_EDICION; fila++) {
    ws.getCell(fila, columna).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [formula],
      showInputMessage: true,
      promptTitle: titulo,
      prompt: ayuda,
      // Sin mensaje de error, Excel deja escribir un valor que no está en la lista.
      showErrorMessage: estricta,
    };
  }
}

function rangoReferencia(columna: string, total: number): string | null {
  return total > 0 ? `${HOJA_REFERENCIAS}!$${columna}$2:$${columna}$${total + 1}` : null;
}

// ---------------------------------------------------------------------------------------------
// Plantilla
// ---------------------------------------------------------------------------------------------

export type CatalogoPlantillaMunicipiosCliente = {
  /** Clientes que el usuario puede configurar. */
  clientes: { code: string; name: string; nit: string }[];
  /** Municipios activos del catálogo, para copiarlos sin errores de escritura. */
  municipios: { nombre: string; departamento: string }[];
};

export async function crearPlantillaMunicipiosCliente(catalogo: CatalogoPlantillaMunicipiosCliente): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  wb.created = new Date();

  const ws = wb.addWorksheet(HOJA_MUNICIPIOS_CLIENTE, { views: [{ state: "frozen", ySplit: 1 }] });
  const clientes = [...catalogo.clientes].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const municipios = [...catalogo.municipios].sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));

  // Referencias: la A alimenta la lista de clientes; B la de departamentos; C la de periodicidades.
  const ref = wb.addWorksheet(HOJA_REFERENCIAS);
  ref.addRow(["Cliente para elegir (nombre · NIT)", "Departamento", "Periodicidad", "Municipio del catálogo", "Su departamento"]);
  const total = Math.max(clientes.length, DEPARTAMENTOS.length, PERIODICIDADES_ICA.length, municipios.length, 1);
  for (let i = 0; i < total; i++) {
    ref.addRow([
      clientes[i] ? opcionClientePlantilla(clientes[i]) : "",
      DEPARTAMENTOS[i]?.nombre ?? "",
      PERIODICIDADES_ICA[i] ?? "",
      municipios[i]?.nombre ?? "",
      municipios[i]?.departamento ?? "",
    ]);
  }
  ref.getRow(1).font = { bold: true, color: { argb: EXCEL.textoEncabezado } };
  ref.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL.encabezado } };
  [48, 40, 16, 32, 40].forEach((w, i) => {
    ref.getColumn(i + 1).width = w;
  });

  instruccionesPlantillaIca(wb, [
    ["Uso", "Diligencia la hoja Municipios: una fila por cada municipio donde declara ICA cada cliente. Borra o reemplaza las filas de EJEMPLO."],
    ["Campos obligatorios", "Cliente, municipio, departamento y periodicidad. La nota es opcional."],
    ["Cliente", "Elígelo de la lista: cada opción dice «NOMBRE · NIT». En Excel de Microsoft 365, escribe parte del nombre o del NIT en la celda y la lista muestra solo los que coinciden. También vale el NIT, el código o el nombre exacto. Solo aparecen los clientes que puedes configurar."],
    ["Municipio", "El nombre del municipio o distrito, con sus tildes (Itagüí, Bogotá). Si ya está en el catálogo, escríbelo igual (lista en Referencias): las tildes, las mayúsculas y la puntuación no cuentan. Si no está, la carga lo crea en el catálogo y lo muestra antes de aplicar."],
    ["Departamento", "Uno de los 32 departamentos o Bogotá, D. C. (lista). Distingue los municipios que se llaman igual (Armenia, Rionegro, Barbosa). Se aceptan formas cortas como Valle, Guajira o Bogota DC."],
    ["Periodicidad", "Mensual o Bimestral: con qué frecuencia declara el cliente en ese municipio."],
    ["Nota", "Opcional, hasta 500 caracteres. Vacía, el municipio del cliente conserva la nota que ya tuviera."],
    ["Qué hace la carga", "Primero se revisa: la pantalla muestra los municipios nuevos que se crearán en el catálogo, las filas que se crean, las que se actualizan y los errores por fila. Luego se aplica. Los municipios del cliente que no vienen en el archivo se quedan como están; un municipio del cliente desactivado que viene en el archivo se vuelve a activar."],
    ["Validación", "No se aplica nada si alguna fila tiene errores: cliente que no existe o que no puedes configurar, departamento desconocido, periodicidad distinta de Mensual o Bimestral, municipio inactivo en el catálogo o el mismo municipio del mismo cliente en dos filas con datos distintos."],
  ]);

  encabezadoPlantillaIca(ws, HEADERS_PLANTILLA_MUNICIPIOS_CLIENTE);
  const clienteEjemplo = clientes[0] ? opcionClientePlantilla(clientes[0]) : "CLIENTE DE EJEMPLO S.A.S. · 900451227";
  ws.addRow([clienteEjemplo, "Medellín", "Antioquia", "Bimestral", "EJEMPLO - borra esta fila"]);
  ws.addRow([clienteEjemplo, "Bogotá", "Bogotá, D. C.", "Mensual", "EJEMPLO - borra esta fila"]);
  ws.autoFilter = { from: "A1", to: "E1" };
  [48, 30, 34, 16, 50].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  for (let fila = 2; fila <= FILAS_EDICION; fila++) {
    const row = ws.getRow(fila);
    const fondo = fila <= 3 ? EXCEL.advertencia : EXCEL.cebra;
    for (let col = 1; col <= HEADERS_PLANTILLA_MUNICIPIOS_CLIENTE.length; col++) {
      const cell = row.getCell(col);
      cell.alignment = { vertical: "middle", wrapText: true };
      cell.border = BORDE_PLANTILLA_ICA;
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fondo } };
    }
  }

  const rangoClientes = rangoReferencia("A", clientes.length);
  if (rangoClientes) validacionLista(ws, 1, rangoClientes, "Cliente", "Escribe parte del nombre o del NIT para buscarlo, o elígelo con la flecha. También vale el NIT o el código.", false);
  validacionLista(ws, 3, rangoReferencia("B", DEPARTAMENTOS.length)!, "Departamento", "Elige el departamento del municipio.", false);
  validacionLista(ws, 4, rangoReferencia("C", PERIODICIDADES_ICA.length)!, "Periodicidad", "Mensual o Bimestral.", true);

  return escribirLibroMarca(wb);
}

// ---------------------------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------------------------

export type FilaMunicipioCliente = {
  fila: number;
  /** Lo que identifica al cliente: el NIT o el código de la opción, o lo escrito a mano. */
  cliente: string;
  /** El nombre del municipio como se escribió, sin espacios sobrantes. */
  municipio: string;
  /** Nombre oficial del departamento. */
  departamento: string;
  periodicidad: PeriodicidadIca;
  /** null = sin nota (conserva la que ya tuviera). */
  nota: string | null;
};

export type ParseMunicipiosCliente = { filas: FilaMunicipioCliente[]; errores: ErrorImport[] };

type Columna = "cliente" | "municipio" | "departamento" | "periodicidad" | "nota";
const ETIQUETA_COLUMNA: Record<Columna, string> = {
  cliente: "Cliente",
  municipio: "Municipio",
  departamento: "Departamento",
  periodicidad: "Periodicidad",
  nota: "Nota",
};

function ubicarColumnas(ws: ExcelJS.Worksheet): Partial<Record<Columna, number>> {
  const cols: Partial<Record<Columna, number>> = {};
  ws.getRow(1).eachCell((cell, c) => {
    const h = normalizar(celdaTexto(cell.value));
    if (!h) return;
    // «Su departamento» y «Departamento» antes que «municipio»: ninguno contiene al otro.
    if (!cols.cliente && (h.includes("cliente") || h === "nit")) cols.cliente = c;
    else if (!cols.departamento && (h.includes("departamento") || h === "depto")) cols.departamento = c;
    else if (!cols.municipio && (h.includes("municipio") || h.includes("ciudad") || h.includes("distrito"))) cols.municipio = c;
    else if (!cols.periodicidad && h.startsWith("periodicidad")) cols.periodicidad = c;
    else if (!cols.nota && (h.startsWith("nota") || h.startsWith("observacion"))) cols.nota = c;
  });
  return cols;
}

const ARCHIVO_ILEGIBLE: ErrorImport = {
  hoja: "Archivo",
  fila: 0,
  mensaje: "No se pudo leer el archivo. Asegúrate de subir un .xlsx válido (vuelve a guardarlo desde Excel si es necesario).",
};

export async function parseMunicipiosClienteWorkbook(data: ArrayBuffer | Buffer): Promise<ParseMunicipiosCliente> {
  const wb = await cargarWorkbook(data);
  if (!wb) return { filas: [], errores: [ARCHIVO_ILEGIBLE] };
  const ws = wb.getWorksheet(HOJA_MUNICIPIOS_CLIENTE);
  if (!ws) return { filas: [], errores: [{ hoja: HOJA_MUNICIPIOS_CLIENTE, fila: 0, mensaje: `No se encontró la hoja «${HOJA_MUNICIPIOS_CLIENTE}». Usa la plantilla descargada.` }] };

  const cols = ubicarColumnas(ws);
  const faltan = (["cliente", "municipio", "departamento", "periodicidad"] as const).filter((k) => !cols[k]);
  if (faltan.length > 0) {
    return { filas: [], errores: [{ hoja: HOJA_MUNICIPIOS_CLIENTE, fila: 1, mensaje: `Encabezados incompletos: faltan columnas (${faltan.map((k) => ETIQUETA_COLUMNA[k]).join(", ")}).` }] };
  }

  const val = (row: ExcelJS.Row, c?: number) => (c ? celdaTexto(row.getCell(c).value) : "");
  const filas: FilaMunicipioCliente[] = [];
  const errores: ErrorImport[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const textoFila = ((row.values as ExcelJS.CellValue[]) ?? []).map((v) => celdaTexto(v)).join(" ");
    if (/EJEMPLO/i.test(textoFila)) continue;

    const cliente = valorClientePlantilla(val(row, cols.cliente));
    const municipio = limpiarNombreMunicipio(val(row, cols.municipio));
    const deptoTexto = val(row, cols.departamento).trim();
    const periodicidadTexto = val(row, cols.periodicidad).trim();
    const nota = val(row, cols.nota).trim();
    if (!cliente && !municipio && !deptoTexto && !periodicidadTexto && !nota) continue; // fila vacía

    const errs: string[] = [];
    if (!cliente) errs.push("Falta el cliente.");
    if (!municipio) errs.push("Falta el municipio.");
    const departamento = departamentoCanonico(deptoTexto);
    if (!deptoTexto) errs.push("Falta el departamento.");
    else if (!departamento) errs.push(`«${deptoTexto}» no es un departamento de Colombia: elígelo de la lista.`);
    const periodicidad = normalizarPeriodicidadIca(periodicidadTexto);
    if (!periodicidadTexto) errs.push("Falta la periodicidad (Mensual o Bimestral).");
    else if (!periodicidad) errs.push(`«${periodicidadTexto}» no es una periodicidad: escribe Mensual o Bimestral.`);
    if (nota.length > MAX_NOTA_MUNICIPIO_CLIENTE) errs.push(`La nota pasa de ${MAX_NOTA_MUNICIPIO_CLIENTE} caracteres.`);

    if (errs.length > 0 || !departamento || !periodicidad) {
      errores.push({ hoja: HOJA_MUNICIPIOS_CLIENTE, fila: r, mensaje: errs.join(" ") });
      continue;
    }
    filas.push({ fila: r, cliente, municipio, departamento: departamento.nombre, periodicidad, nota: nota || null });
  }
  return { filas, errores };
}

// ---------------------------------------------------------------------------------------------
// Cliente de cada fila
// ---------------------------------------------------------------------------------------------

export type ClienteParaResolver = { id: number; code: string; name: string; nit: string };
export type ClienteResuelto = { id: number; name: string };

/**
 * Resuelve el cliente escrito en la plantilla por NIT, código o, si es único, nombre exacto (como
 * la carga de conceptos de nómina). Devuelve el cliente o el mensaje del error.
 */
export function resolvedorClientes(clientes: readonly ClienteParaResolver[]): (texto: string) => ClienteResuelto | { error: string } {
  const porNit = new Map<string, ClienteResuelto>();
  const porCodigo = new Map<string, ClienteResuelto>();
  const porNombre = new Map<string, ClienteResuelto | null>();
  for (const c of clientes) {
    const cliente = { id: c.id, name: c.name };
    const nit = claveNit(c.nit);
    if (nit) porNit.set(nit, cliente);
    porCodigo.set(normalizar(c.code), cliente);
    const nombre = normalizar(c.name);
    porNombre.set(nombre, porNombre.has(nombre) ? null : cliente);
  }
  return (texto: string) => {
    const digitos = claveNit(texto);
    const clave = normalizar(texto);
    const cliente = (digitos ? porNit.get(digitos) : undefined) ?? porCodigo.get(clave) ?? porNombre.get(clave);
    if (cliente) return cliente;
    return {
      error: porNombre.get(clave) === null
        ? `Hay varios clientes llamados «${texto}»: elígelo de la lista o escribe su NIT.`
        : `No existe un cliente con NIT, código o nombre «${texto}».`,
    };
  };
}

// ---------------------------------------------------------------------------------------------
// Plan de la carga
// ---------------------------------------------------------------------------------------------

export type ClienteMunicipioExistente = {
  id: number;
  clienteId: number;
  municipioId: number;
  periodicidad: string;
  activo: boolean;
  nota: string | null;
};

export type MunicipioNuevoPlan = {
  llave: string;
  nombre: string;
  departamento: string;
  /** Filas del archivo que lo nombran. */
  filas: number[];
  /** Parecidos del catálogo (homónimos y nombres casi iguales), para revisarlos antes de aplicar. */
  avisos: AvisoParecido[];
};

export type AvisoParecido = { tipo: TipoParecido; mensaje: string };

export type FilaPlanMunicipioCliente = {
  fila: number;
  clienteId: number;
  cliente: string;
  llave: string;
  /** null = municipio nuevo: se crea en el catálogo al aplicar. */
  municipioId: number | null;
  /** «Itagüí · Antioquia». */
  municipio: string;
  periodicidad: PeriodicidadIca;
  /** null = sin nota en el archivo (se conserva la que ya tuviera). */
  nota: string | null;
  /** La fila del cliente que ya existe y se actualiza. */
  existenteId: number | null;
  cambios: string[];
};

export type PlanCargaMunicipiosCliente = {
  municipiosNuevos: MunicipioNuevoPlan[];
  crear: FilaPlanMunicipioCliente[];
  actualizar: FilaPlanMunicipioCliente[];
  sinCambios: FilaPlanMunicipioCliente[];
  errores: ErrorImport[];
  avisos: string[];
};

const recortar = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * Qué hará la carga, sin escribir nada:
 * - cada fila debe nombrar un cliente que existe y que el usuario puede configurar (`enAlcance`);
 * - el municipio se busca por su llave; si no existe se crea en el catálogo (una vez, aunque varias
 *   filas lo nombren) y se avisan sus parecidos; si está inactivo en el catálogo es error;
 * - el mismo municipio del mismo cliente en dos filas: igual, se toma una vez; distinto, es error;
 * - si el cliente ya tiene el municipio se actualiza la periodicidad, la nota (vacía la conserva)
 *   y se reactiva; si no cambia nada queda sin cambios. Si no lo tiene, se crea.
 */
export function planCargaMunicipiosCliente(entrada: {
  filas: readonly FilaMunicipioCliente[];
  clientes: readonly ClienteParaResolver[];
  /** null = todos los clientes. */
  enAlcance: ReadonlySet<number> | null;
  catalogo: readonly MunicipioCatalogo[];
  existentes: readonly ClienteMunicipioExistente[];
}): PlanCargaMunicipiosCliente {
  const resolver = resolvedorClientes(entrada.clientes);
  const porLlave = new Map(entrada.catalogo.map((m) => [m.llave, m]));
  const existentes = new Map(entrada.existentes.map((e) => [`${e.clienteId}|${e.municipioId}`, e]));
  const nuevos = new Map<string, MunicipioNuevoPlan>();
  const vistas = new Map<string, FilaPlanMunicipioCliente>();
  const plan: PlanCargaMunicipiosCliente = { municipiosNuevos: [], crear: [], actualizar: [], sinCambios: [], errores: [], avisos: [] };
  const error = (fila: number, mensaje: string) => plan.errores.push({ hoja: HOJA_MUNICIPIOS_CLIENTE, fila, mensaje });

  for (const f of entrada.filas) {
    const cliente = resolver(f.cliente);
    if ("error" in cliente) {
      error(f.fila, cliente.error);
      continue;
    }
    if (entrada.enAlcance && !entrada.enAlcance.has(cliente.id)) {
      error(f.fila, `No puedes configurar el cliente «${cliente.name}»: no está en tu cartera.`);
      continue;
    }

    const llave = llaveMunicipio(f.municipio, f.departamento);
    const delCatalogo = porLlave.get(llave);
    if (delCatalogo && !delCatalogo.activo) {
      error(f.fila, `El municipio «${nombreCompletoMunicipio(delCatalogo)}» está inactivo en el catálogo: reactívalo primero en la pestaña Municipios.`);
      continue;
    }
    if (!delCatalogo) {
      const nuevo = nuevos.get(llave);
      if (nuevo) nuevo.filas.push(f.fila);
      else {
        const parecidos = municipiosParecidos({ nombre: f.municipio, departamento: f.departamento }, entrada.catalogo);
        nuevos.set(llave, { llave, nombre: f.municipio, departamento: f.departamento, filas: [f.fila], avisos: parecidos.map((p) => ({ tipo: p.tipo, mensaje: mensajeParecido(p) })) });
      }
    }
    const nombreMunicipio = delCatalogo ? nombreCompletoMunicipio(delCatalogo) : nombreCompletoMunicipio({ nombre: nuevos.get(llave)!.nombre, departamento: f.departamento });

    const clave = `${cliente.id}|${llave}`;
    const previa = vistas.get(clave);
    if (previa) {
      if (previa.periodicidad === f.periodicidad && (previa.nota ?? "") === (f.nota ?? "")) {
        plan.avisos.push(`La fila ${f.fila} repite la fila ${previa.fila} (${cliente.name} · ${nombreMunicipio}): se toma una vez.`);
      } else {
        error(f.fila, `El municipio «${nombreMunicipio}» del cliente «${cliente.name}» ya viene en la fila ${previa.fila} con otra periodicidad o nota.`);
      }
      continue;
    }

    const base: FilaPlanMunicipioCliente = {
      fila: f.fila,
      clienteId: cliente.id,
      cliente: cliente.name,
      llave,
      municipioId: delCatalogo?.id ?? null,
      municipio: nombreMunicipio,
      periodicidad: f.periodicidad,
      nota: f.nota,
      existenteId: null,
      cambios: [],
    };
    vistas.set(clave, base);

    const existente = delCatalogo ? existentes.get(`${cliente.id}|${delCatalogo.id}`) : undefined;
    if (!existente) {
      plan.crear.push(base);
      continue;
    }
    const cambios: string[] = [];
    if (existente.periodicidad !== f.periodicidad) cambios.push(`Periodicidad: ${existente.periodicidad} → ${f.periodicidad}`);
    if (!existente.activo) cambios.push("Se vuelve a activar");
    if (f.nota != null && f.nota !== (existente.nota ?? "")) cambios.push(existente.nota ? `Nota: «${recortar(existente.nota)}» → «${recortar(f.nota)}»` : `Nota nueva: «${recortar(f.nota)}»`);
    const fila = { ...base, existenteId: existente.id, cambios };
    vistas.set(clave, fila);
    (cambios.length > 0 ? plan.actualizar : plan.sinCambios).push(fila);
  }

  plan.municipiosNuevos = [...nuevos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Lo que ve el usuario antes de aplicar
// ---------------------------------------------------------------------------------------------

export type VistaCargaMunicipiosCliente = {
  municipiosNuevos: { nombre: string; departamento: string; filas: number[]; avisos: AvisoParecido[] }[];
  crear: { fila: number; cliente: string; municipio: string; periodicidad: string; nota: string | null }[];
  actualizar: { fila: number; cliente: string; municipio: string; cambios: string[] }[];
  sinCambios: number;
  clientes: number;
};

export function vistaCargaMunicipiosCliente(plan: PlanCargaMunicipiosCliente): VistaCargaMunicipiosCliente {
  const clientes = new Set([...plan.crear, ...plan.actualizar, ...plan.sinCambios].map((f) => f.clienteId));
  return {
    municipiosNuevos: plan.municipiosNuevos.map(({ nombre, departamento, filas, avisos }) => ({ nombre, departamento, filas, avisos })),
    crear: plan.crear.map(({ fila, cliente, municipio, periodicidad, nota }) => ({ fila, cliente, municipio, periodicidad, nota })),
    actualizar: plan.actualizar.map(({ fila, cliente, municipio, cambios }) => ({ fila, cliente, municipio, cambios })),
    sinCambios: plan.sinCambios.length,
    clientes: clientes.size,
  };
}

/**
 * Huella del plan que vio el usuario: al aplicar se recalcula y, si cambió (otro archivo, o alguien
 * tocó el catálogo o los municipios del cliente en el intermedio), se vuelve a mostrar la revisión.
 */
export function firmaCargaMunicipiosCliente(plan: PlanCargaMunicipiosCliente): string {
  const partes = [
    ...plan.municipiosNuevos.map((m) => `N:${m.llave}`),
    ...plan.crear.map((f) => `C:${f.clienteId}|${f.llave}|${f.periodicidad}|${f.nota ?? ""}`),
    ...plan.actualizar.map((f) => `A:${f.existenteId}|${f.periodicidad}|${f.nota ?? ""}|${f.cambios.join(";")}`),
    `S:${plan.sinCambios.length}`,
  ];
  // FNV-1a de 32 bits: basta para notar que algo cambió (no es una firma de seguridad).
  let h = 0x811c9dc5;
  for (const ch of partes.join("\n")) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${partes.length}-${h.toString(16).padStart(8, "0")}`;
}

/** Estado de la Server Action de la carga masiva (revisar y aplicar). */
export type CargaMunicipiosClienteState = {
  ok?: boolean;
  message?: string;
  errores?: ErrorImport[];
  avisos?: string[];
  /** La revisión: qué hará la carga. */
  vista?: VistaCargaMunicipiosCliente;
  /** Huella de la revisión; se devuelve al aplicar. */
  firma?: string;
  /** Lo que se escribió al aplicar. */
  aplicado?: { municipiosCreados: number; creados: number; actualizados: number; sinCambios: number };
};
