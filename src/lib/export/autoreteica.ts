// Exportación a Excel de un cargue de AutoReteICA (puro, sin BD), con la marca de `escribirLibroMarca`:
//   · «Completitud»: el resumen y una fila por municipio activo con una columna por mes hasta el corte
//     (el bimestre ocupa sus dos meses), el estado de cada período en texto y su color; después, los
//     municipios retirados del cargue y las declaraciones que quedan fuera de los períodos esperados.
//   · «Declaraciones»: una fila por declaración confirmada o por confirmar del cliente y el año, con
//     los datos de la presentación (el vencimiento del calendario del municipio, la presentación, el
//     radicado y los días de la presentación frente al vencimiento), los campos de dinero (de las
//     sumas guardadas al confirmar) con la ReteICA a terceros, y si cuenta.
//   · «Conciliación», si el cargue tiene el auxiliar de ingresos: los totales y de qué se compone la
//     diferencia, las cuentas que no valen lo mismo en el balance, una fila por municipio con sus marcas, la explicación de cada marca, las cuentas
//     excluidas de la base y los ingresos que no caen en un municipio del cargue.

import ExcelJS from "exceljs";
import {
  COLUMNAS_VALORES_ICA,
  diasPresentacionIca,
  etiquetaPeriodoCompletitudIca,
  textoCeldaCompletitudIca,
  textoResumenCompletitudIca,
  type CompletitudIca,
  type DeclaracionCompletitudIca,
  type EstadoPeriodoIca,
  type VencimientoCompletitudIca,
} from "@/lib/impuestos/autoreteica/completitud";
import { numeroCampoIca } from "@/lib/impuestos/autoreteica/campos";
import type { NivelAlerta } from "@/lib/alertas/nivel";
import { fmtDateTime } from "@/lib/format";
import { textoRangoMesesIca } from "@/lib/impuestos/autoreteica/auxiliar-mapeo";
import { NIVEL_CUENTA_BALANCE_ICA, ROTULO_BALANCE_ICA, ROTULO_CUENTA_BALANCE_ICA } from "@/lib/impuestos/autoreteica/balance-ingresos";
import { NIVEL_ESTADO_CONCILIACION_ICA, notasMunicipioIca, partesDiferenciaIca, ROTULO_ESTADO_CONCILIACION_ICA } from "@/lib/impuestos/autoreteica/conciliacion";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { ETIQUETA_CLASE_ICA, type ConciliacionIcaVista } from "@/lib/impuestos/autoreteica/pantalla";
import { textoTipoSancionIca } from "@/lib/impuestos/autoreteica/sanciones";
import type { MarcaFila } from "@/lib/impuestos/retencion/marcas";
import { argb, COLOR } from "@/lib/marca/paleta";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "./marca-excel";

const PESOS_CENTAVOS = "#,##0.00";
const FECHA = "dd/mm/yyyy";

export type MetaCargueIcaExcel = {
  cliente: string;
  nit: string;
  anio: number;
  /** El corte en una frase, con su año: «Precierre con fecha de corte al 31 de agosto de 2026». */
  corte: string;
};

export type DatosCargueIcaExcel = {
  completitud: CompletitudIca;
  /** Las declaraciones no descartadas del cliente y el año. */
  declaraciones: readonly DeclaracionCompletitudIca[];
  vencimientos: readonly VencimientoCompletitudIca[];
  conciliacion: Pick<ConciliacionIcaVista, "archivos" | "mesesSinAuxiliar" | "resultado" | "balance" | "exclusiones">;
};

/** El color del estado: verde lo resuelto, ámbar lo que se confirma, magenta lo que falta. */
const RELLENO_ESTADO: Record<EstadoPeriodoIca, string> = {
  completo: argb(COLOR.exitoFondo),
  sin_declaracion: argb(COLOR.exitoFondo),
  por_confirmar: argb(COLOR.advertenciaFondo),
  falta: argb(COLOR.errorFondo),
};

const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

function encabezadoLibro(ws: ExcelJS.Worksheet, meta: MetaCargueIcaExcel, titulo: string): void {
  ws.addRow([`AutoReteICA · ${titulo}`]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
  ws.addRow([`${meta.cliente} · NIT ${meta.nit} · ${meta.corte}`]).font = { color: { argb: EXCEL.textoSecundario } };
  ws.addRow([]);
}

function filaSeccion(ws: ExcelJS.Worksheet, texto: string, columnas: number): void {
  const fila = ws.addRow([texto]);
  fila.font = { bold: true, color: { argb: EXCEL.titulo } };
  for (let c = 1; c <= columnas; c++) fila.getCell(c).fill = rellenoMarca(EXCEL.nivel2);
}

/** «AAAA-MM-DD» → fecha de Excel (sin hora ni zona: Excel la guarda como día). */
function fechaExcel(iso: string | null): Date | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

/** El valor guardado (texto exacto) como número de Excel; vacío si no trae valor. */
const numeroExcel = (v: string | null | undefined) => (v == null ? null : Number(v));

function hojaCompletitud(wb: ExcelJS.Workbook, meta: MetaCargueIcaExcel, completitud: CompletitudIca): void {
  const ws = wb.addWorksheet("Completitud");
  encabezadoLibro(ws, meta, "completitud");
  ws.addRow([textoResumenCompletitudIca(completitud.resumen)]).font = { bold: true };
  ws.addRow([]);

  const meses = Array.from({ length: completitud.mesCorte }, (_, i) => i + 1);
  const primerMes = 4;
  const despues = primerMes + meses.length;
  const columnas = despues + 2;
  const encabezado = ws.addRow(["Municipio", "Departamento", "Periodicidad", ...meses.map((m) => mayuscula(nombreMes(m))), "Completos", "Por confirmar", "Faltan"]);
  estiloEncabezado(encabezado);

  for (const f of completitud.filas) {
    const fila = ws.addRow([f.nombre, f.departamento, f.periodicidad, ...meses.map(() => "—"), `${f.completos} de ${f.esperados}`, f.porConfirmar, f.faltan]);
    for (const c of f.celdas) {
      const desde = primerMes + c.mesFinal - c.meses;
      const hasta = primerMes + c.mesFinal - 1;
      const celda = fila.getCell(desde);
      celda.value = textoCeldaCompletitudIca(c);
      celda.fill = rellenoMarca(RELLENO_ESTADO[c.estado]);
      celda.alignment = { wrapText: true, vertical: "top" };
      if (hasta > desde) ws.mergeCells(fila.number, desde, fila.number, hasta);
    }
    for (let c = primerMes; c < despues; c++) {
      const celda = fila.getCell(c);
      if (celda.value === "—") celda.font = { color: { argb: EXCEL.textoApagado } };
    }
  }
  if (completitud.filas.length === 0) ws.addRow(["El cargue no tiene municipios activos."]).font = { italic: true, color: { argb: EXCEL.textoSecundario } };

  if (completitud.retirados.length > 0) {
    ws.addRow([]);
    filaSeccion(ws, "Municipios retirados de este cargue (no entran en los totales)", columnas);
    estiloEncabezado(ws.addRow(["Municipio", "Departamento", "Periodicidad", "Motivo", "Retirado por", "Fecha", "Documentos del año"]), EXCEL.encabezadoSecundario);
    for (const r of completitud.retirados) {
      const fila = ws.addRow([r.nombre, r.departamento, r.periodicidad, r.motivo ?? "", r.retiradoPor ?? "", r.retiradoEn ? fechaExcel(r.retiradoEn.slice(0, 10)) : null, r.documentos]);
      fila.getCell(6).numFmt = FECHA;
    }
  }

  if (completitud.fuera.length > 0) {
    ws.addRow([]);
    filaSeccion(ws, "Fuera de los períodos esperados (no cuentan)", columnas);
    estiloEncabezado(ws.addRow(["Municipio", "Período", "Estado", "Tipo", "Número", "Motivo"]), EXCEL.encabezadoSecundario);
    for (const d of completitud.fuera) {
      ws.addRow([d.municipio, d.periodo ?? "Sin período", d.estado === "confirmado" ? "Confirmada" : "Por confirmar", d.tipo === "correccion" ? "Corrección" : "Inicial", d.numero ?? "", d.explicacion]);
    }
  }

  ws.getColumn(1).width = 24;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 13;
  for (let c = primerMes; c < despues; c++) ws.getColumn(c).width = 16;
  for (let c = despues; c <= columnas; c++) ws.getColumn(c).width = 13;
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: encabezado.number }];
}

/** Si la declaración cuenta en la completitud y, si no, por qué. */
function cuentaDeclaracion(d: DeclaracionCompletitudIca, completitud: CompletitudIca): string {
  const fuera = completitud.fuera.find((f) => f.id === d.id);
  if (fuera) return `No: ${fuera.explicacion}`;
  if (completitud.retirados.some((r) => r.municipioId === d.municipioId)) return "No: el municipio está retirado de este cargue.";
  if (d.estado !== "confirmado") return "No: está por confirmar.";
  const celda = completitud.filas.find((f) => f.municipioId === d.municipioId)?.celdas.find((c) => c.mesFinal === d.mesFinal);
  const enCelda = celda?.declaraciones.find((x) => x.id === d.id);
  if (!enCelda) return "No";
  if (enCelda.vigente) return celda!.establecimientos > 1 ? "Sí (se suma con los otros establecimientos)" : "Sí";
  return "No: la reemplaza una corrección.";
}

function hojaDeclaraciones(wb: ExcelJS.Workbook, meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): void {
  const ws = wb.addWorksheet("Declaraciones");
  encabezadoLibro(ws, meta, `declaraciones de ${meta.anio}`);
  const periodicidadDe = new Map(datos.completitud.filas.map((f) => [f.municipioId, f.periodicidad]));
  for (const r of datos.completitud.retirados) periodicidadDe.set(r.municipioId, r.periodicidad);
  const vencimientos = new Map(datos.vencimientos.map((v) => [`${v.municipioId}|${v.mesFinal}`, v.fecha]));

  // Como en «Revisar» y en la vista de valores: primero los datos de la presentación (1 a 3, con la
  // fecha límite leída y los días) y después los valores; los que no tienen número (los otros que
  // suman o restan) van en su lugar, antes del total.
  const dinero = COLUMNAS_VALORES_ICA;
  const encabezado = ws.addRow([
    "Municipio",
    "Departamento",
    "Período",
    "Clase",
    "Tipo",
    "Corrige el n.º",
    "Establecimiento",
    "Estado",
    `${numeroCampoIca("fecha_vencimiento")} Fecha de vencimiento (Excel)`,
    `${numeroCampoIca("fecha_presentacion")} Fecha de presentación`,
    `${numeroCampoIca("radicado")} Radicado`,
    "Fecha límite del formulario",
    "Días calendario (presentación menos vencimiento)",
    ...dinero.map((c) => (c.numero ? `${c.numero} ${c.nombre}` : c.nombre)),
    `Tipo de la sanción 1 (${numeroCampoIca("sancion_1")})`,
    `Tipo de la sanción 2 (${numeroCampoIca("sancion_2")})`,
    `Base gravable (${numeroCampoIca("base")}) calculada`,
    "Explicación de la diferencia en la suma",
    "Cuenta en la completitud",
    "Archivo",
  ]);
  estiloEncabezado(encabezado);
  const colVencimiento = 9;
  const colLimite = colVencimiento + 3;
  const colDinero = colLimite + 2;
  const colTipoSancion = colDinero + dinero.length;
  const colBaseCalculada = colTipoSancion + 2;
  const colExplicacion = colBaseCalculada + 1;
  const colCuenta = colExplicacion + 1;

  const orden = [...datos.declaraciones]
    .filter((d) => d.estado !== "descartado")
    .sort(
      (a, b) =>
        a.municipio.localeCompare(b.municipio, "es") ||
        (a.mesFinal ?? 99) - (b.mesFinal ?? 99) ||
        (a.estado === b.estado ? 0 : a.estado === "confirmado" ? -1 : 1) ||
        (a.confirmadoEn ?? a.creadoEn).localeCompare(b.confirmadoEn ?? b.creadoEn) ||
        a.id - b.id,
    );
  for (const d of orden) {
    const periodicidad = d.periodicidad ?? periodicidadDe.get(d.municipioId) ?? null;
    const vencimiento = d.mesFinal == null ? null : (vencimientos.get(`${d.municipioId}|${d.mesFinal}`) ?? null);
    const dias = diasPresentacionIca(d.fechaPresentacion, vencimiento);
    const fila = ws.addRow([
      d.municipio,
      d.departamento ?? "",
      d.mesFinal == null ? "Sin período" : etiquetaPeriodoCompletitudIca(periodicidad, d.mesFinal),
      d.clase ? (ETIQUETA_CLASE_ICA[d.clase] ?? d.clase) : "",
      d.tipo === "correccion" ? "Corrección" : "Inicial",
      d.tipo === "correccion" ? (d.numeroCorregido ?? "") : "",
      d.establecimiento ?? "",
      d.estado === "confirmado" ? "Confirmada" : "Por confirmar",
      fechaExcel(vencimiento),
      fechaExcel(d.fechaPresentacion),
      d.numero ?? "",
      fechaExcel(d.fechaLimiteLeida),
      dias,
      ...dinero.map((c) => numeroExcel(d.valores[c.columna])),
      d.tiposSancion.sancion_1 ? textoTipoSancionIca(d.tiposSancion.sancion_1) : "",
      d.tiposSancion.sancion_2 ? textoTipoSancionIca(d.tiposSancion.sancion_2) : "",
      d.baseCalculada ? "Sí: no viene en el formulario; valor ÷ tarifa" : "",
      d.explicacionSuma ?? "",
      cuentaDeclaracion(d, datos.completitud),
      d.nombreArchivo,
    ]);
    if (d.estado !== "confirmado") fila.getCell(8).fill = rellenoMarca(argb(COLOR.advertenciaFondo));
  }
  if (orden.length === 0) ws.addRow(["No hay declaraciones cargadas del cliente en el año."]).font = { italic: true, color: { argb: EXCEL.textoSecundario } };

  ws.getColumn(1).width = 22;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 28;
  ws.getColumn(4).width = 24;
  for (const c of [5, 6, 7, 8]) ws.getColumn(c).width = 15;
  for (const c of [colVencimiento, colVencimiento + 1, colLimite]) {
    ws.getColumn(c).width = 14;
    ws.getColumn(c).numFmt = FECHA;
  }
  ws.getColumn(colVencimiento + 2).width = 20;
  ws.getColumn(colLimite + 1).width = 14;
  for (let c = colDinero; c < colTipoSancion; c++) {
    ws.getColumn(c).width = 16;
    ws.getColumn(c).numFmt = PESOS_CENTAVOS;
  }
  for (const c of [colTipoSancion, colTipoSancion + 1]) ws.getColumn(c).width = 20;
  ws.getColumn(colBaseCalculada).width = 30;
  ws.getColumn(colExplicacion).width = 50;
  ws.getColumn(colExplicacion).alignment = { wrapText: true, vertical: "top" };
  ws.getColumn(colCuenta).width = 44;
  ws.getColumn(colCuenta + 1).width = 34;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: encabezado.number }];
}

const RELLENO_NIVEL: Record<NivelAlerta, string> = {
  informativa: argb(COLOR.infoFondo),
  accion: argb(COLOR.advertenciaFondo),
  bloquea: argb(COLOR.errorFondo),
  resuelta: argb(COLOR.exitoFondo),
};

const COLUMNAS_CONCILIACION = 12;

/** Escribe una fila y pone formato de pesos a las columnas de dinero. */
function filaConPesos(ws: ExcelJS.Worksheet, valores: (string | number | null)[], dinero: readonly number[]): ExcelJS.Row {
  const fila = ws.addRow(valores);
  for (const c of dinero) fila.getCell(c).numFmt = PESOS_CENTAVOS;
  return fila;
}

function ajustarTexto(fila: ExcelJS.Row, columnas: readonly number[]): void {
  fila.alignment = { vertical: "top" };
  for (const c of columnas) fila.getCell(c).alignment = { wrapText: true, vertical: "top" };
}

const textoSoportes = (soportes: readonly { nombreArchivo: string }[] | undefined) => (soportes ?? []).map((s) => s.nombreArchivo).join("\n");

function hojaConciliacion(wb: ExcelJS.Workbook, meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): void {
  const { archivos, mesesSinAuxiliar, resultado, balance, exclusiones } = datos.conciliacion;
  if (!resultado) return;
  const { mesCorte, retirados } = datos.completitud;
  const ws = wb.addWorksheet("Conciliación");
  encabezadoLibro(ws, meta, "conciliación de ingresos");
  const seccion = (titulo: string, encabezados: string[]) => {
    ws.addRow([]);
    filaSeccion(ws, titulo, COLUMNAS_CONCILIACION);
    if (encabezados.length > 0) estiloEncabezado(ws.addRow(encabezados), EXCEL.encabezadoSecundario);
  };
  const t = resultado.totales;
  const total = (texto: string, valor: string | null, nota = "") => {
    const fila = filaConPesos(ws, [texto, null, null, null, numeroExcel(valor), nota], [5]);
    return fila;
  };

  filaSeccion(ws, `Total de ingresos de la empresa · enero a ${nombreMes(mesCorte)}`, COLUMNAS_CONCILIACION);
  total("Base declarada (campo 4)", t.declarado, "Declaraciones confirmadas que cuentan");
  /** Lo que se resta por las cuentas excluidas y lo que queda; nada si no hay. */
  const sinExcluidas = (excluido: string, base: string) => {
    if (Number(excluido) === 0) return;
    total("  Menos cuentas excluidas", excluido);
    total("  Queda en la base", base);
  };
  total("Auxiliar de ingresos", t.auxiliar, archivos.map((a) => `${a.nombreArchivo} (${textoRangoMesesIca(a)})`).join("; "));
  sinExcluidas(t.excluido, t.base);
  total("Auxiliar menos declarado", t.diferencia).font = { bold: true };
  if (balance?.hay) {
    total("Balance cerrado (cuentas 4)", balance.total, balance.descripcion);
    sinExcluidas(balance.excluido, balance.base);
    const fila = total("Auxiliar menos balance", balance.diferencia, ROTULO_BALANCE_ICA[balance.estado]);
    fila.getCell(6).fill = rellenoMarca(RELLENO_NIVEL[balance.estado === "no_coincide" ? "bloquea" : "resuelta"]);
  } else if (balance) total("Balance cerrado (cuentas 4)", null, balance.mensaje);
  if (mesesSinAuxiliar.length > 0) total("Meses sin auxiliar", null, mesesSinAuxiliar.map(nombreMes).join(", ")).getCell(6).fill = rellenoMarca(RELLENO_NIVEL.bloquea);

  const partes = partesDiferenciaIca(t);
  if (partes.length > 0) {
    seccion("De qué se compone la diferencia entre el auxiliar y lo declarado", []);
    for (const p of partes) total(p.texto, p.valor);
  }

  if (balance?.hay && balance.filas.length > 0) {
    seccion("Auxiliar frente al balance, por cuenta", ["Cuenta", "", "", "", "Auxiliar", "Balance", "Diferencia", "Marcas", "Explicado", "Por explicar", "Estado", "Notas"]);
    for (const f of balance.filas) {
      const conMarcas = f.marcas.marcas.length > 0;
      const notas = [
        ...(f.excluida ? ["Excluida de la base"] : []),
        ...(f.sumadas > 0 ? [f.sumadas === 1 ? "Suma 1 cuenta más detallada" : `Suma ${f.sumadas} cuentas más detalladas`] : []),
      ];
      const fila = filaConPesos(
        ws,
        [
          f.nombre ? `${f.cuenta} · ${f.nombre}` : f.cuenta,
          "",
          "",
          "",
          numeroExcel(f.auxiliar),
          numeroExcel(f.balance),
          numeroExcel(f.diferencia),
          f.marcas.marcas.map((m) => m.numero).join(", "),
          conMarcas ? f.marcas.explicado : null,
          conMarcas ? f.marcas.porExplicar : null,
          ROTULO_CUENTA_BALANCE_ICA[f.estado],
          notas.join("\n"),
        ],
        [5, 6, 7, 9, 10],
      );
      ajustarTexto(fila, [1, 12]);
      fila.getCell(11).fill = rellenoMarca(RELLENO_NIVEL[NIVEL_CUENTA_BALANCE_ICA[f.estado]]);
    }
  }

  seccion("Por municipio", ["Municipio", "Departamento", "Periodicidad", "Hasta", "Base declarada (4)", "Ingresos del auxiliar", "Diferencia", "Marcas", "Explicado", "Por explicar", "Estado", "Notas"]);
  for (const f of resultado.filas) {
    const conMarcas = f.diferencia != null && f.marcas.marcas.length > 0;
    const fila = filaConPesos(
      ws,
      [
        f.nombre,
        f.departamento,
        f.periodicidad,
        f.mesHasta > 0 ? mayuscula(nombreMes(f.mesHasta)) : "",
        numeroExcel(f.declarado),
        numeroExcel(f.auxiliar),
        numeroExcel(f.diferencia),
        f.marcas.marcas.map((m) => m.numero).join(", "),
        conMarcas ? f.marcas.explicado : null,
        conMarcas ? f.marcas.porExplicar : null,
        ROTULO_ESTADO_CONCILIACION_ICA[f.estado],
        notasMunicipioIca(f, archivos, mesCorte).join("\n"),
      ],
      [5, 6, 7, 9, 10],
    );
    ajustarTexto(fila, [12]);
    fila.getCell(11).fill = rellenoMarca(RELLENO_NIVEL[NIVEL_ESTADO_CONCILIACION_ICA[f.estado]]);
  }
  if (resultado.filas.length === 0) ws.addRow(["El cargue no tiene municipios activos."]).font = { italic: true, color: { argb: EXCEL.textoSecundario } };

  const observaciones = (titulo: string, columna: string, marcas: { de: string; marca: MarcaFila }[]) => {
    if (marcas.length === 0) return;
    seccion(titulo, [columna, "Marca", "Referencia", "", "Explica", "Por", "Fecha", "Soportes", "", "", "", "Explicación"]);
    for (const { de, marca: m } of marcas.sort((a, b) => a.marca.numero - b.marca.numero || a.de.localeCompare(b.de, "es"))) {
      const fila = filaConPesos(ws, [de, m.numero, m.referenciaAnexo ?? "", "", m.monto, m.marcadoPor ?? "", fmtDateTime(m.marcadoEn), textoSoportes(m.soportes), "", "", "", m.nota], [5]);
      ajustarTexto(fila, [1, 7, 8, 12]);
    }
  };
  observaciones("Marcas de los municipios", "Municipio", [
    ...resultado.filas.flatMap((f) => f.marcas.marcas.map((marca) => ({ de: f.nombre, marca }))),
    ...resultado.marcasSinFila.flatMap(({ municipioId, marcas }) => {
      const de = `${retirados.find((r) => r.municipioId === municipioId)?.nombre ?? "Municipio"} (retirado del cargue)`;
      return marcas.map((marca) => ({ de, marca }));
    }),
  ]);
  observaciones("Marcas de las cuentas frente al balance", "Cuenta", [
    ...(balance?.hay ? balance.filas : []).flatMap((f) => f.marcas.marcas.map((marca) => ({ de: f.nombre ? `${f.cuenta} · ${f.nombre}` : f.cuenta, marca }))),
    ...(balance?.marcasSinFila ?? []).flatMap(({ cuenta, marcas }) => marcas.map((marca) => ({ de: `${cuenta} (${balance?.hay ? "ya no está en ninguno de los dos" : "sin balance con qué compararla"})`, marca }))),
  ]);

  if (exclusiones.length > 0) {
    seccion("Cuentas excluidas de la base", ["Cuenta", "Marca", "Referencia", "", "Ingresos", "Por", "Fecha", "Soportes", "", "", "", "Explicación"]);
    for (const e of exclusiones) {
      for (const c of e.cuentas) {
        const cuenta = c.nombre ? `${c.cuenta} · ${c.nombre}` : c.cuenta;
        const fila = filaConPesos(ws, [cuenta, e.numero, e.referenciaAnexo ?? "", "", numeroExcel(c.valor), e.marcadoPor ?? "", fmtDateTime(e.marcadoEn), textoSoportes(e.soportes), "", "", "", e.nota], [5]);
        ajustarTexto(fila, [1, 7, 8, 12]);
      }
    }
  }

  const detalle = (titulo: string, columna: string, renglones: readonly { texto: string; valor: string }[]) => {
    if (renglones.length === 0) return;
    seccion(titulo, [columna, "", "", "", "Ingresos"]);
    for (const r of renglones) total(r.texto, r.valor);
  };
  const conNombre = (r: { codigo: string; nombre: string | null; valor: string }) => ({ texto: r.nombre ? `${r.codigo} · ${r.nombre}` : r.codigo, valor: r.valor });
  detalle("Ingresos de municipios sin declaración en el cargue", "Municipio", resultado.sinDeclaracion.map((c) => ({ texto: c.nombre, valor: c.valor })));
  detalle("Ingresos de centros de costo sin municipio", "Centro de costo", resultado.sinUbicar.map(conNombre));
  detalle("Ingresos sin municipio ni centro de costo", "Cuenta", resultado.sinCentro.map(conNombre));

  [34, 18, 14, 13, 20, 24, 20, 18, 18, 18, 24, 70].forEach((ancho, i) => {
    ws.getColumn(i + 1).width = ancho;
  });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 2 }];
}

/** El libro sin la marca (para las pruebas): «Completitud», «Declaraciones» y, con auxiliar, «Conciliación». */
export function libroAutoreteica(meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  hojaCompletitud(wb, meta, datos.completitud);
  hojaDeclaraciones(wb, meta, datos);
  hojaConciliacion(wb, meta, datos);
  return wb;
}

export async function excelAutoreteica(meta: MetaCargueIcaExcel, datos: DatosCargueIcaExcel): Promise<Buffer> {
  return escribirLibroMarca(libroAutoreteica(meta, datos));
}
