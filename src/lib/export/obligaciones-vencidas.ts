// Excel de las OBLIGACIONES VENCIDAS de Cartera y CxP: los terceros que alerta Novedades, con más
// días de vencidos que los de la ficha del cliente. Dos hojas: «Terceros», lo mismo que lista la
// tarjeta con sus comentarios, y «Obligaciones», TODAS las de cada tercero (la pantalla muestra
// hasta 50). Función PURA: recibe lo ya calculado y devuelve el Buffer del .xlsx.
import ExcelJS from "exceljs";
import { fmtContable } from "@/lib/format";
import { haySaldoSinMedir, type ObligacionesAntiguasComentadas, type TerceroObligacionesComentado } from "@/lib/modulos/cartera/comentarios-obligaciones";
import { textoMasDeDias } from "@/lib/modulos/cartera/dias-alerta-vencimiento";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "./marca-excel";

export type MetaExcelObligaciones = {
  modulo: string;
  cliente: string;
  periodo: string;
  version: number;
  archivo: string | null;
  /** Fecha de corte contra la que se midieron los días (AAAA-MM-DD). */
  fechaCorte: string | null;
  /** Con la conciliación en firme, los días son los que regían al cerrarla. */
  enFirme: boolean;
  /** Fecha y hora ya formateada. */
  generadoEn: string;
};

const PESOS = "#,##0.00;[Red]-#,##0.00";
const ENTERO = "#,##0";
const FECHA = "dd/mm/yyyy";
/** Fila del encabezado de cada tabla; encima van el título y las notas. */
const FILA_ENCABEZADO = 7;

const contar = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-CO")} ${n === 1 ? uno : varios}`;
const fechaLegible = (iso: string) => iso.split("-").reverse().join("/");

/** NIT y nombre en columnas aparte. Sin NIT, la clave es el nombre («~…») o la fila («fila:…»). */
function identificacion(t: Pick<TerceroObligacionesComentado, "clave" | "nombre">): { nit: string; nombre: string } {
  if (t.clave.startsWith("~")) return { nit: "Sin NIT", nombre: t.nombre ?? t.clave.slice(1) };
  if (t.clave.startsWith("fila:")) return { nit: "Sin NIT", nombre: t.nombre ?? "Sin tercero" };
  return { nit: t.clave, nombre: t.nombre ?? "" };
}

/** Lo escrito sobre el tercero: su comentario y las marcas de cuando la alerta las exigía. */
function anotacion(t: TerceroObligacionesComentado): { texto: string | null; por: string | null; en: string | null } {
  const partes = [...(t.comentario ? [t.comentario.comentario] : []), ...t.marcas.map((m) => `Marca ${m.numero}: ${m.nota}`)];
  const marca = t.marcas[0];
  return {
    texto: partes.length > 0 ? partes.join("\n") : null,
    por: t.comentario ? t.comentario.comentadoPor : marca?.marcadoPor ?? null,
    en: t.comentario ? t.comentario.comentadoEn : marca?.marcadoEn ?? null,
  };
}

/** Lo que la alerta no pudo medir, para que la lista no se lea como si fuera todo. */
function notaSinMedir(o: ObligacionesAntiguasComentadas): string | null {
  if (!haySaldoSinMedir(o)) return null;
  const partes = [
    ...(o.sinDatos.cantidad > 0
      ? [`${contar(o.sinDatos.cantidad, "fila", "filas")} de ${contar(o.sinDatos.terceros, "tercero", "terceros")} (${fmtContable(o.sinDatos.saldo)}) sin vencimiento, días vencidos ni rangos de edad`]
      : []),
    ...(o.sinMedir.cantidad > 0
      ? [`${contar(o.sinMedir.cantidad, "fila", "filas")} (${fmtContable(o.sinMedir.saldo)}) en rangos que mezclan días de un lado y del otro del límite: ${o.sinMedir.rangos.join(", ")}`]
      : []),
  ];
  return `No se pudo medir, y no está en esta lista: ${partes.join("; ")}.`;
}

type Columna = { titulo: string; ancho: number; formato?: string; numero?: boolean; ajustar?: boolean };

/** Números a la derecha; lo demás a la izquierda, con sangría para no pegarse a la columna anterior. */
const alineacion = (c: Columna, i: number): Partial<ExcelJS.Alignment> =>
  c.numero ? { horizontal: "right" } : { horizontal: "left", ...(i > 0 ? { indent: 1 } : {}) };

/** Una tabla con título, notas, filtros y totales que siguen al filtro. */
function hojaTabla(
  wb: ExcelJS.Workbook,
  nombre: string,
  notas: readonly (string | null)[],
  columnas: readonly Columna[],
  filas: readonly ExcelJS.CellValue[][],
  /** Columna (1-based) → total de todas las filas. */
  totales: ReadonlyMap<number, number>,
) {
  const hoja = wb.addWorksheet(nombre);
  columnas.forEach((c, i) => { hoja.getColumn(i + 1).width = c.ancho; });
  notas.forEach((nota, i) => {
    const celda = hoja.getCell(i + 1, 1);
    celda.value = nota;
    celda.font = i === 0 ? { bold: true, size: 13, color: { argb: EXCEL.titulo } } : { italic: i >= 3, color: { argb: EXCEL.textoSecundario } };
  });

  const encabezado = hoja.getRow(FILA_ENCABEZADO);
  columnas.forEach((c, i) => {
    const celda = encabezado.getCell(i + 1);
    celda.value = c.titulo;
    estiloEncabezado(celda);
    // La sangría de la derecha deja libre la flecha del filtro.
    celda.alignment = { ...alineacion(c, i), ...(c.numero ? { indent: 2 } : {}), vertical: "middle" };
  });

  filas.forEach((valores, i) => {
    const fila = hoja.getRow(FILA_ENCABEZADO + 1 + i);
    columnas.forEach((c, j) => {
      const celda = fila.getCell(j + 1);
      celda.value = valores[j];
      if (c.formato) celda.numFmt = c.formato;
      celda.alignment = { ...alineacion(c, j), vertical: "top", ...(c.ajustar ? { wrapText: true } : {}) };
      if (i % 2 === 1) celda.fill = rellenoMarca(EXCEL.cebra);
    });
  });

  const primera = FILA_ENCABEZADO + 1;
  const ultima = FILA_ENCABEZADO + filas.length;
  const total = hoja.getRow(ultima + 1);
  columnas.forEach((c, i) => {
    const celda = total.getCell(i + 1);
    const suma = totales.get(i + 1);
    const letra = hoja.getColumn(i + 1).letter;
    // SUBTOTAL suma solo lo visible: al filtrar la tabla, el total es el de lo filtrado.
    if (suma != null) celda.value = { formula: `SUBTOTAL(9,${letra}${primera}:${letra}${ultima})`, result: suma };
    else if (i === 0) celda.value = "Totales";
    if (c.formato) celda.numFmt = c.formato;
    celda.font = { bold: true };
    celda.fill = rellenoMarca(EXCEL.nivel2);
  });

  hoja.autoFilter = { from: { row: FILA_ENCABEZADO, column: 1 }, to: { row: ultima, column: columnas.length } };
  hoja.views = [{ state: "frozen", ySplit: FILA_ENCABEZADO }];
  hoja.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export async function crearExcelObligacionesVencidas(o: ObligacionesAntiguasComentadas, meta: MetaExcelObligaciones): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Russell Conciliador";
  const textoDias = textoMasDeDias(o.dias);
  const notas = [
    `Obligaciones con ${textoDias} de vencidas · ${meta.modulo}`,
    `${meta.cliente} · período ${meta.periodo} · v${meta.version}${meta.fechaCorte ? ` · corte ${fechaLegible(meta.fechaCorte)}` : ""}`,
    `${meta.archivo ? `Archivo: ${meta.archivo} · ` : ""}Generado ${meta.generadoEn}`,
    `Días vencidos a la fecha de corte. ${meta.enFirme ? "El límite es el que regía cuando se cerró la conciliación." : "El límite es el de la ficha del cliente."} Los saldos a favor del tercero no cuentan.`,
    notaSinMedir(o),
  ];

  hojaTabla(
    wb,
    "Terceros",
    notas,
    [
      { titulo: "NIT", ancho: 16 },
      { titulo: "Tercero", ancho: 46 },
      { titulo: "Obligaciones", ancho: 20, formato: ENTERO, numero: true },
      { titulo: "Días (máx.)", ancho: 17, formato: ENTERO, numero: true },
      { titulo: `Saldo con ${textoDias}`, ancho: 32, formato: PESOS, numero: true },
      { titulo: "Comentario", ancho: 60, ajustar: true },
      { titulo: "Comentado por", ancho: 28 },
      { titulo: "Fecha del comentario", ancho: 24 },
    ],
    o.terceros.map((t) => {
      const { nit, nombre } = identificacion(t);
      const nota = anotacion(t);
      return [nit, nombre, t.cantidad, t.diasMaximo, t.saldo, nota.texto, nota.por, nota.en];
    }),
    new Map([[3, o.cantidad], [5, o.saldo]]),
  );

  // El rango de edad solo se muestra si alguna obligación se midió por él.
  const conRango = o.terceros.some((t) => t.obligaciones.some((x) => x.rango));
  const obligaciones = o.terceros.flatMap((t) => {
    const { nit, nombre } = identificacion(t);
    return t.obligaciones.map((x): ExcelJS.CellValue[] => [
      nit, nombre, x.documento, x.vencimiento ? new Date(`${x.vencimiento}T00:00:00Z`) : null, x.dias, ...(conRango ? [x.rango] : []), x.valor, x.filaNum,
    ]);
  });
  hojaTabla(
    wb,
    "Obligaciones",
    notas,
    [
      { titulo: "NIT", ancho: 16 },
      { titulo: "Tercero", ancho: 46 },
      { titulo: "Documento", ancho: 24 },
      { titulo: "Vencimiento", ancho: 18, formato: FECHA },
      { titulo: "Días al corte", ancho: 18, formato: ENTERO, numero: true },
      ...(conRango ? [{ titulo: "Rango de edad", ancho: 24 }] : []),
      { titulo: "Saldo", ancho: 22, formato: PESOS, numero: true },
      { titulo: "Fila Excel", ancho: 15, numero: true },
    ],
    obligaciones,
    new Map([[conRango ? 7 : 6, o.saldo]]),
  );

  return escribirLibroMarca(wb);
}
