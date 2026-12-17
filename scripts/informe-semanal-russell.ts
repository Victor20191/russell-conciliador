import "dotenv/config";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import prisma from "../src/lib/prisma";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "../src/lib/export/marca-excel";
import { ESTADO_CERRADO, estadoBalance } from "../src/lib/balance/estado-balance";
import { fechaColombiaISO, fechaHoraColombiaISO } from "../src/lib/fecha-hora";
import { actorUnificado, aliasDeActores, esCuentaInterna, normalizarNombre } from "../src/lib/auditoria/reporte-ejecutivo/usuarios-reporte";
import { ORIGEN_AUTOMATICO } from "../src/lib/balance/mapeo-cliente-config";

/**
 * Informe semanal para la gerencia de Russell (se entrega los viernes). SOLO LECTURA: no escribe
 * nada en la base de datos.
 *
 *   npx tsx scripts/informe-semanal-russell.ts [archivo.xlsx]
 *
 * Sin archivo, lo deja en Descargas como «Informe semanal Russell <fecha>.xlsx».
 *
 * Hojas:
 * 1. «Balances cerrados»: TODOS los clientes con algún balance cerrado (homologado), una fila por
 *    cliente y período, con quién homologó las cuentas y quién lo cerró.
 * 2. «25 clientes»: los clientes seleccionados (`LOS_25`), por módulo: qué se cargó y qué
 *    conciliación se cerró, con quién y cuándo.
 * 3. «Criterios»: de dónde sale cada dato.
 */

/** Los 25 clientes seleccionados, en el orden de la hoja «Inventario» de la bitácora de entregas. */
const LOS_25 = [
  "ACEROS MAPA S.A.",
  "EL ZARZAL S.A.",
  "IGB MOTORCYCLE PARTS S.A.S.",
  "LABORATORIOS DELTA S.A.S",
  "MILAGROS ENTERPRISE GROUP S.A.S",
  "PERSONAL SOFT S. A.S",
  "PLASMAR S.A.S.",
  "MEDIPIEL S.A.S.",
  "VISDECOL S.A.S.",
  "ANTIOQUEÑA DE PORCINOS S.A.S.",
  "IDOM CONSULTING, ENGINEERING, ARCHITECTURE S.A.U.",
  "FÁBRICA DE CALZADO KONDOR S.A.S.",
  "FUNDACION LAS GOLONDRINAS",
  "FYCO CENTRO DE SERVICIOS COMPARTIDOS S.A.S",
  "E.S.E. HOSPITAL MANUEL URIBE ANGEL",
  "RECREFAM SOCIEDAD POR ACCIONES SIMPLIFICADAS",
  "CAMARA DE COMERCIO DE MEDELLIN PARA ANTIOQUIA",
  "M & M DIAGNOSTICS S.A.S.",
  "LAMINAIRE S.A.S.",
  "COMESTIBLES DAN S A",
  "GRUPO AFIN FARMACEUTICA S.A.S. BIC",
  "LABORATORIO MARIA SALOME S.A.S",
  "KAKARAKA S.A.S.",
  "CORPORACION PARQUE EXPLORA",
  "PLAZA MAYOR MEDELLIN CONVENCIONES Y EXPOSICIONES S.A.",
] as const;

/** Mismo orden que «Estado Clientes plataforma». */
const MODULOS = [
  { codigo: "INV", titulo: "Inventarios" },
  { codigo: "AFI", titulo: "Activos fijos" },
  { codigo: "CAR", titulo: "Cartera" },
  { codigo: "CXP", titulo: "Cuentas por pagar" },
  { codigo: "ING", titulo: "Ingresos" },
  { codigo: "NOM", titulo: "Nómina" },
] as const;

/**
 * Clientes donde un cierre de balance hecho por una cuenta de Xentria no se muestra en «Cerrado
 * por» (decisión del usuario, 14/Dic/2026, para «Estado Clientes plataforma»).
 */
const SIN_XENTRIA_EN_CIERRE = ["ACEROS MAPA S.A.", "MUMA S.A.S"];

const XENTRIA = "Xentria";
/** Cuentas cuya cuenta estándar propuso la plataforma sola al cargar (origen «automatico»). */
const AUTOMATICO = "Automático por el sistema";
const DIAS_RECIENTES = 7;
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const claveCliente = (nombre: string) =>
  nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const tituloNombre = (nombre: string) =>
  nombre.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, antes: string, letra: string) => antes + letra.toUpperCase());

/** «2025-12» → «Dic 2025»; con mes inicial distinto (Nómina acumulada) → «Ene–Dic 2025». */
function etiquetaPeriodo(periodo: string | null | undefined, desde?: string | null): string {
  const m = /^(\d{4})-(\d{2})/.exec(periodo ?? "");
  if (!m) return periodo || "sin período";
  const fin = `${MESES[Number(m[2]) - 1]} ${m[1]}`;
  const d = /^(\d{4})-(\d{2})/.exec(desde ?? "");
  if (!d || `${d[1]}-${d[2]}` === `${m[1]}-${m[2]}`) return fin;
  return d[1] === m[1] ? `${MESES[Number(d[2]) - 1]}–${fin}` : `${MESES[Number(d[2]) - 1]} ${d[1]}–${fin}`;
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function restarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias)).toISOString().slice(0, 10);
}

/** Fecha de calendario de Colombia como celda de fecha de Excel (mediodía UTC: no se corre de día). */
function celdaFecha(iso: string): Date {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12));
}

async function main() {
  const ahora = new Date();
  const hoy = fechaColombiaISO(ahora);
  const desdeReciente = restarDias(hoy, DIAS_RECIENTES - 1);
  const esReciente = (fecha: Date | null | undefined) => !!fecha && fechaColombiaISO(fecha) >= desdeReciente;
  const archivo = process.argv[2] || join(homedir(), "Downloads", `Informe semanal Russell ${hoy}.xlsx`);

  const [clientes, usuarios] = await Promise.all([
    prisma.client.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({ select: { name: true, email: true } }),
  ]);

  // ── Personas: las cuentas «Pruebas» de Camilo y Yuli se suman a su cuenta personal; las de
  // Xentria se muestran como «Xentria»; las genéricas de Russell se marcan como tales. Lo que
  // anota un proceso automático («Sistema», «Sistema · ajuste del plan espejo», «Backfill») no es de
  // nadie: no se muestra.
  const alias = aliasDeActores(usuarios);
  const internos = new Set(usuarios.filter((u) => esCuentaInterna(u.email)).map((u) => normalizarNombre(u.name)));
  const persona = (nombre: string | null | undefined): string | null => {
    if (!nombre?.trim()) return null;
    const unificado = actorUnificado(nombre, alias);
    const clave = normalizarNombre(unificado);
    if (/^(sistema|backfill)\b/.test(clave)) return null;
    if (internos.has(clave)) return XENTRIA;
    if (/^(russell( \d+)?|administrador russell)$/.test(clave)) return `${tituloNombre(unificado)} (cuenta genérica)`;
    return tituloNombre(unificado);
  };

  // ── Los 25: se ubican por nombre sin tildes, espacios ni puntuación.
  const porClave = new Map<string, { id: number; name: string }[]>();
  for (const c of clientes) porClave.set(claveCliente(c.name), [...(porClave.get(claveCliente(c.name)) ?? []), c]);
  const seleccionados = LOS_25.map((nombre, i) => {
    const encontrados = porClave.get(claveCliente(nombre)) ?? [];
    if (encontrados.length !== 1) throw new Error(`«${nombre}»: ${encontrados.length} clientes con ese nombre en la plataforma (se esperaba 1).`);
    return { numero: i + 1, id: encontrados[0].id, nombre: encontrados[0].name.trim().replace(/\s+/g, " ") };
  });
  const ids25 = new Set(seleccionados.map((s) => s.id));
  const nombreCliente = new Map(clientes.map((c) => [c.id, c.name.trim().replace(/\s+/g, " ")]));
  const sinXentriaEnCierre = new Set(SIN_XENTRIA_EN_CIERRE.map(claveCliente));

  const [cerrados, balances25, borradoresBalance25, cargues, borradoresModulo, cierres] = await Promise.all([
    prisma.balancePruebaEncabezado.findMany({
      where: { estaCongelado: true },
      select: { id: true, clienteId: true, periodo: true, periodoFin: true, version: true, congeladoPor: true, congeladoEn: true, creadoEn: true },
    }),
    prisma.balancePruebaEncabezado.findMany({
      where: { clienteId: { in: [...ids25] } },
      select: { clienteId: true, periodo: true, periodoFin: true, estaCongelado: true, estado: true, congeladoPor: true, congeladoEn: true, creadoEn: true },
      orderBy: [{ periodoFin: "desc" }, { creadoEn: "desc" }],
    }),
    prisma.balanceImportacionLote.groupBy({ by: ["clienteId"], where: { clienteId: { in: [...ids25] } }, _count: { _all: true } }),
    prisma.moduloDatoEncabezado.findMany({
      where: { clienteId: { in: [...ids25] } },
      select: { clienteId: true, moduloCodigo: true, periodo: true, periodoDesde: true, version: true, esOficial: true, cargadoPor: true, creadoEn: true },
    }),
    prisma.moduloImportacionLote.findMany({
      where: { clienteId: { in: [...ids25] } },
      select: { clienteId: true, moduloCodigo: true, periodoFinal: true, cargadoPor: true, creadoEn: true },
      orderBy: { creadoEn: "desc" },
    }),
    prisma.conciliacionModuloCierre.findMany({
      select: { clienteId: true, moduloCodigo: true, periodo: true, estado: true, cerradoPor: true, cerradoEn: true, desbloqueadoPor: true, desbloqueadoEn: true },
      orderBy: { cerradoEn: "desc" },
    }),
  ]);

  // ════════ Hoja 1: balances cerrados de todos los clientes ════════

  // Homologación de cada balance cerrado: por cada cuenta del balance, cómo quedó guardada su cuenta
  // estándar en la memoria del cliente (`cuentas_cliente`) hasta el cierre. Si la propuso la
  // plataforma al cargar (origen «automatico»), va a «Automático por el sistema» aunque el registro
  // quede a nombre de quien cargó el balance; si alguien la asignó o la corrigió a mano, va a su
  // nombre. Puede venir de un balance anterior del mismo cliente. Las cuentas que se volvieron a
  // guardar después del cierre no se cuentan: ya no se sabe cómo estaban al cerrar.
  const [detallesCerrados, memoria] = await Promise.all([
    prisma.balancePruebaDetalle.findMany({
      where: { encabezadoId: { in: cerrados.map((b) => b.id) } },
      select: { encabezadoId: true, cuenta8: true, cuenta6: true, cuenta4: true },
    }),
    prisma.clientAccount.findMany({
      where: { clienteId: { in: [...new Set(cerrados.map((b) => b.clienteId))] }, cuenta6Russell: { not: null } },
      select: { clienteId: true, code: true, actualizadoPor: true, actualizadoEn: true, origenMapeo: true },
    }),
  ]);
  // Solo para la consola: cuántas cuentas atribuidas salieron de cada origen.
  const porOrigen = { automatico: 0, manual: 0, sinOrigen: 0, xentriaManual: 0 };
  /** Solo para la consola: lo que una cuenta interna homologó a mano, por persona real y cliente. */
  const xentriaAMano = new Map<string, number>();
  const memoriaPorCliente = new Map<number, Map<string, (typeof memoria)[number]>>();
  for (const m of memoria) {
    if (m.clienteId == null) continue;
    const delCliente = memoriaPorCliente.get(m.clienteId) ?? new Map<string, (typeof memoria)[number]>();
    delCliente.set(m.code, m);
    memoriaPorCliente.set(m.clienteId, delCliente);
  }
  const cuentasPorBalance = new Map<number, typeof detallesCerrados>();
  for (const d of detallesCerrados) cuentasPorBalance.set(d.encabezadoId, [...(cuentasPorBalance.get(d.encabezadoId) ?? []), d]);
  const homologoDe = (b: (typeof cerrados)[number]): string => {
    const delCliente = memoriaPorCliente.get(b.clienteId);
    const porPersona = new Map<string, number>();
    for (const d of cuentasPorBalance.get(b.id) ?? []) {
      // La memoria de la cuenta manda sobre la de su grupo (6 y luego 4 dígitos).
      const m = delCliente?.get(d.cuenta8) ?? delCliente?.get(d.cuenta6) ?? delCliente?.get(d.cuenta4);
      if (!m?.actualizadoEn || !b.congeladoEn || m.actualizadoEn > b.congeladoEn) continue;
      const automatica = m.origenMapeo === ORIGEN_AUTOMATICO;
      const quien = automatica ? AUTOMATICO : persona(m.actualizadoPor);
      if (!quien) continue;
      porPersona.set(quien, (porPersona.get(quien) ?? 0) + 1);
      if (automatica) porOrigen.automatico++;
      else if (m.origenMapeo) porOrigen.manual++;
      else porOrigen.sinOrigen++;
      if (!automatica && quien === XENTRIA) {
        porOrigen.xentriaManual++;
        const k = `${m.actualizadoPor} · ${nombreCliente.get(b.clienteId) ?? b.clienteId} · ${m.origenMapeo ?? "sin origen"}`;
        xentriaAMano.set(k, (xentriaAMano.get(k) ?? 0) + 1);
      }
    }
    return [...porPersona]
      .sort((x, y) => y[1] - x[1])
      .map(([quien, n]) => `${quien} (${n.toLocaleString("es-CO")} ${n === 1 ? "cuenta" : "cuentas"})`)
      .join("\n") || "—";
  };

  type FilaCerrado = {
    clienteId: number;
    cliente: string;
    periodo: string;
    corte: string;
    versiones: string[];
    homologo: string;
    cerro: string;
    fechaCierre: string;
    reciente: boolean;
  };
  const grupos = new Map<string, typeof cerrados>();
  for (const b of cerrados) {
    const k = `${b.clienteId}|${b.periodo}`;
    grupos.set(k, [...(grupos.get(k) ?? []), b]);
  }
  const filasCerrados: FilaCerrado[] = [...grupos.values()].map((versiones) => {
    const ordenadas = [...versiones].sort((a, b) => (b.congeladoEn?.getTime() ?? 0) - (a.congeladoEn?.getTime() ?? 0));
    const ultima = ordenadas[0];
    const cliente = nombreCliente.get(ultima.clienteId) ?? String(ultima.clienteId);
    const quienesCerraron = [...new Set(ordenadas.map((v) => persona(v.congeladoPor)).filter((p): p is string => !!p))].filter(
      (p) => !(p === XENTRIA && sinXentriaEnCierre.has(claveCliente(cliente))),
    );
    return {
      clienteId: ultima.clienteId,
      cliente,
      periodo: ultima.periodo,
      corte: ultima.periodoFin.toISOString().slice(0, 10),
      versiones: versiones.map((v) => v.version).sort((a, b) => a.localeCompare(b, "es", { numeric: true })),
      // Las versiones cerradas de un mismo período tienen las mismas cuentas: se cuenta la última.
      homologo: homologoDe(ultima),
      cerro: quienesCerraron.join("\n") || "—",
      fechaCierre: ultima.congeladoEn ? fechaColombiaISO(ultima.congeladoEn) : "",
      reciente: esReciente(ultima.congeladoEn),
    };
  });
  filasCerrados.sort((a, b) => a.cliente.localeCompare(b.cliente, "es") || b.corte.localeCompare(a.corte) || a.periodo.localeCompare(b.periodo, "es"));
  const clientesConCierre = new Set(filasCerrados.map((f) => f.clienteId));

  const wb = new ExcelJS.Workbook();
  const generado = fechaHoraColombiaISO(ahora);
  const generadoTexto = `Datos de la plataforma al ${dmy(hoy)} a las ${generado.slice(11, 16)} (hora de Colombia).`;
  const ventanaTexto = `En verde, lo del ${dmy(desdeReciente)} al ${dmy(hoy)} (últimos ${DIAS_RECIENTES} días).`;
  const alinear: Partial<ExcelJS.Alignment> = { vertical: "top", wrapText: true };

  {
    const ws = wb.addWorksheet("Balances cerrados", { views: [{ state: "frozen", xSplit: 2, ySplit: 4 }] });
    ws.columns = [{ width: 6 }, { width: 44 }, { width: 14 }, { width: 30 }, { width: 12 }, { width: 12 }, { width: 48 }, { width: 34 }, { width: 12 }, { width: 12 }];
    ws.addRow(["Balances cerrados (homologados) — todos los clientes"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
    ws.addRow([
      `${generadoTexto} ${clientesConCierre.size} clientes con balance cerrado, ${filasCerrados.length} períodos. «Últimos 7 días»: cerrado del ${dmy(desdeReciente)} al ${dmy(hoy)}.`,
    ]).font = { color: { argb: EXCEL.textoSecundario } };
    ws.addRow([]);
    const enc = ws.addRow(["N.º", "Cliente", "De los 25", "Período cerrado", "Fecha de corte", "Versión", "Homologó las cuentas", "Cerrado (homologado) por", "Fecha de cierre", "Últimos 7 días"]);
    estiloEncabezado(enc);
    enc.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    enc.height = 32;
    let numero = 0;
    let anterior: number | null = null;
    for (const f of filasCerrados) {
      const nuevoCliente = f.clienteId !== anterior;
      if (nuevoCliente) numero++;
      anterior = f.clienteId;
      const fila = ws.addRow([
        nuevoCliente ? numero : null,
        f.cliente,
        ids25.has(f.clienteId) ? "Sí" : "",
        f.periodo,
        celdaFecha(f.corte),
        f.versiones.join(", "),
        f.homologo,
        f.cerro,
        f.fechaCierre ? celdaFecha(f.fechaCierre) : null,
        f.reciente ? "Sí" : "",
      ]);
      fila.alignment = alinear;
      for (const c of [1, 3, 5, 6, 9, 10]) fila.getCell(c).alignment = { ...alinear, horizontal: "center" };
      fila.getCell(5).numFmt = "dd/mm/yyyy";
      fila.getCell(9).numFmt = "dd/mm/yyyy";
      if (nuevoCliente) fila.getCell(1).font = { bold: true };
    }
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filasCerrados.length, column: 10 } };
  }

  // ════════ Hoja 2: los 25 clientes, módulo por módulo ════════

  type Celda = { texto: string; reciente: boolean; soloBorrador: boolean; vacia: boolean };
  const cargadoEn = (clienteId: number, modulo: string): Celda & { cargado: boolean } => {
    const propios = cargues.filter((c) => c.clienteId === clienteId && c.moduloCodigo === modulo);
    const porPeriodo = new Map<string, (typeof propios)[number]>();
    for (const c of propios) {
      const actual = porPeriodo.get(c.periodo);
      // La versión vigente del período (la oficial); si ninguna lo es, la última.
      if (!actual || (c.esOficial && !actual.esOficial) || (c.esOficial === actual.esOficial && c.version > actual.version)) porPeriodo.set(c.periodo, c);
    }
    const vigentes = [...porPeriodo.values()].sort((a, b) => b.periodo.localeCompare(a.periodo));
    const lineas = vigentes.map((c) => `${etiquetaPeriodo(c.periodo, c.periodoDesde)} · ${persona(c.cargadoPor) ?? "—"} · ${dmy(fechaColombiaISO(c.creadoEn))}`);
    // Borradores pendientes de un período que aún no tiene cargue (el más reciente de cada período).
    const periodosCargados = new Set(vigentes.map((c) => c.periodo));
    const borradores = new Map<string, (typeof borradoresModulo)[number]>();
    for (const l of borradoresModulo) {
      if (l.clienteId !== clienteId || l.moduloCodigo !== modulo) continue;
      const periodo = l.periodoFinal ? l.periodoFinal.toISOString().slice(0, 7) : "";
      if (periodosCargados.has(periodo) || borradores.has(periodo)) continue;
      borradores.set(periodo, l);
    }
    for (const [periodo, l] of borradores) lineas.push(`Borrador ${etiquetaPeriodo(periodo || null)} · ${persona(l.cargadoPor) ?? "—"} · ${dmy(fechaColombiaISO(l.creadoEn))}`);
    return {
      texto: lineas.join("\n"),
      reciente: vigentes.some((c) => esReciente(c.creadoEn)) || [...borradores.values()].some((l) => esReciente(l.creadoEn)),
      soloBorrador: vigentes.length === 0 && borradores.size > 0,
      vacia: lineas.length === 0,
      cargado: vigentes.length > 0,
    };
  };
  const conciliacionEn = (clienteId: number, modulo: string, cargado: boolean): Celda & { cerrada: boolean } => {
    const propios = cierres.filter((c) => c.clienteId === clienteId && c.moduloCodigo === modulo);
    const lineas = propios.map((c) =>
      c.estado === "firme"
        ? `${etiquetaPeriodo(c.periodo)} · ${persona(c.cerradoPor) ?? "—"} · ${dmy(fechaColombiaISO(c.cerradoEn))}`
        : `${etiquetaPeriodo(c.periodo)} · desbloqueada por ${persona(c.desbloqueadoPor) ?? "—"}${c.desbloqueadoEn ? ` · ${dmy(fechaColombiaISO(c.desbloqueadoEn))}` : ""}`,
    );
    const cerrada = propios.some((c) => c.estado === "firme");
    return {
      texto: lineas.join("\n") || (cargado ? "Sin cerrar" : ""),
      reciente: propios.some((c) => esReciente(c.estado === "firme" ? c.cerradoEn : c.desbloqueadoEn)),
      soloBorrador: false,
      vacia: lineas.length === 0,
      cerrada,
    };
  };

  /** El balance de corte más reciente: su estado y, si está cerrado, quién lo cerró y cuándo. */
  const balanceMasReciente = (clienteId: number): { texto: string; cerrado: boolean; cerradoPor: string; reciente: boolean } => {
    const propios = balances25.filter((b) => b.clienteId === clienteId);
    if (propios.length === 0) {
      const texto = borradoresBalance25.some((b) => b.clienteId === clienteId) ? "Solo borrador" : "Sin balance";
      return { texto, cerrado: false, cerradoPor: "", reciente: false };
    }
    const corte = propios[0].periodoFin.getTime();
    const delCorte = propios.filter((b) => b.periodoFin.getTime() === corte);
    const cerrado = delCorte.find((b) => b.estaCongelado);
    const b = cerrado ?? delCorte[0];
    const texto = `${b.periodo} · ${cerrado ? ESTADO_CERRADO : estadoBalance(b)}`;
    if (!cerrado) return { texto, cerrado: false, cerradoPor: "", reciente: false };
    const cliente = nombreCliente.get(clienteId) ?? "";
    const quien = persona(cerrado.congeladoPor);
    const visible = quien && !(quien === XENTRIA && sinXentriaEnCierre.has(claveCliente(cliente))) ? quien : "—";
    const fecha = cerrado.congeladoEn ? ` · ${dmy(fechaColombiaISO(cerrado.congeladoEn))}` : "";
    return { texto, cerrado: true, cerradoPor: `${visible}${fecha}`, reciente: esReciente(cerrado.congeladoEn) };
  };

  {
    const ws = wb.addWorksheet("25 clientes", { views: [{ state: "frozen", xSplit: 2, ySplit: 6 }] });
    // Columnas: N.º, Cliente, Balance más reciente, Balance cerrado por; luego dos por módulo y los totales.
    const COL_MODULOS = 5;
    const nCols = COL_MODULOS - 1 + MODULOS.length * 2 + 2;
    ws.columns = [{ width: 6 }, { width: 40 }, { width: 30 }, { width: 40 }, ...MODULOS.flatMap(() => [{ width: 30 }, { width: 24 }]), { width: 14 }, { width: 16 }];
    ws.addRow(["Los 25 clientes seleccionados — módulos cargados y conciliaciones cerradas"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
    ws.addRow([`${generadoTexto} Cada línea: período · quién · fecha. ${ventanaTexto} En naranja, módulos con borrador sin confirmar.`]).font = { color: { argb: EXCEL.textoSecundario } };
    ws.addRow([]);

    const grupo = ws.addRow(["", "", "", "", ...MODULOS.flatMap((m) => [m.titulo, m.titulo]), "Total", "Total"]);
    const titulos = ws.addRow([
      "N.º",
      "Cliente",
      "Balance más reciente",
      "Balance cerrado por",
      ...MODULOS.flatMap(() => ["Cargado", "Conciliación cerrada"]),
      "Módulos cargados",
      "Conciliaciones cerradas",
    ]);
    for (const r of [grupo, titulos]) {
      estiloEncabezado(r);
      r.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    }
    estiloEncabezado(titulos, EXCEL.encabezadoSecundario);
    titulos.height = 30;
    MODULOS.forEach((_, i) => ws.mergeCells(4, COL_MODULOS + i * 2, 4, COL_MODULOS + 1 + i * 2));
    ws.mergeCells(4, nCols - 1, 4, nCols);
    ws.mergeCells(4, 1, 4, COL_MODULOS - 1);

    const datos = seleccionados.map((s) => {
      const porModulo = MODULOS.map((m) => {
        const carga = cargadoEn(s.id, m.codigo);
        return { carga, conciliacion: conciliacionEn(s.id, m.codigo, carga.cargado) };
      });
      return { s, balance: balanceMasReciente(s.id), porModulo };
    });

    const totales = ws.addRow([
      "",
      "Clientes con…",
      `${datos.filter((d) => d.balance.cerrado).length} con el más reciente cerrado`,
      "",
      ...MODULOS.flatMap((_, i) => [datos.filter((d) => d.porModulo[i].carga.cargado).length, datos.filter((d) => d.porModulo[i].conciliacion.cerrada).length]),
      datos.reduce((n, d) => n + d.porModulo.filter((p) => p.carga.cargado).length, 0),
      datos.reduce((n, d) => n + d.porModulo.filter((p) => p.conciliacion.cerrada).length, 0),
    ]);
    totales.font = { bold: true };
    totales.fill = rellenoMarca(EXCEL.nivel2);
    totales.alignment = { horizontal: "center", vertical: "middle" };
    totales.getCell(2).alignment = { horizontal: "left" };

    for (const d of datos) {
      const fila = ws.addRow([
        d.s.numero,
        d.s.nombre,
        d.balance.texto,
        d.balance.cerradoPor,
        ...d.porModulo.flatMap((p) => [p.carga.texto, p.conciliacion.texto]),
        d.porModulo.filter((p) => p.carga.cargado).length,
        d.porModulo.filter((p) => p.conciliacion.cerrada).length,
      ]);
      fila.alignment = alinear;
      for (const c of [1, nCols - 1, nCols]) fila.getCell(c).alignment = { ...alinear, horizontal: "center" };
      if (d.balance.cerrado) fila.getCell(3).font = { bold: true };
      if (d.balance.reciente) fila.getCell(4).fill = rellenoMarca(EXCEL.exito);
      d.porModulo.forEach((p, i) => {
        const [cCarga, cConc] = [fila.getCell(COL_MODULOS + i * 2), fila.getCell(COL_MODULOS + 1 + i * 2)];
        if (p.carga.reciente) cCarga.fill = rellenoMarca(EXCEL.exito);
        else if (p.carga.soloBorrador) cCarga.fill = rellenoMarca(EXCEL.advertencia);
        if (p.conciliacion.reciente) cConc.fill = rellenoMarca(EXCEL.exito);
        if (p.conciliacion.vacia) cConc.font = { italic: true, color: { argb: EXCEL.textoApagado } };
      });
    }
    ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 6 + datos.length, column: nCols } };
  }

  // ════════ Hoja 3: criterios ════════
  {
    const ws = wb.addWorksheet("Criterios");
    ws.columns = [{ width: 30 }, { width: 120 }];
    ws.addRow(["Cómo se arma este informe"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
    ws.addRow([`${generadoTexto} Solo lectura de la base de datos de producción.`]).font = { color: { argb: EXCEL.textoSecundario } };
    ws.addRow([]);
    estiloEncabezado(ws.addRow(["Dato", "De dónde sale"]));
    const criterios: [string, string][] = [
      ["Balances cerrados", "Todos los clientes con al menos un balance en estado «Cerrado». Una fila por cliente y período; si el mismo período tiene varias versiones cerradas, van juntas en «Versión»."],
      ["Homologó las cuentas", "Cómo quedó homologada cada cuenta del balance, con cuántas cuentas, de mayor a menor. Sale de la memoria de homologación del cliente. «Automático por el sistema»: la cuenta estándar la propuso la plataforma sola al cargar un balance (este o uno anterior del mismo cliente) y nadie la cambió a mano. Con nombre: quien la asignó o la corrigió a mano. Solo cuenta lo guardado hasta el cierre: si una cuenta se volvió a homologar después, ya no se sabe cómo estaba al cerrar. «—»: no hay ese dato."],
      ["Cerrado (homologado) por", "Quien cerró el balance (el último cierre de cada versión). «—»: el cierre lo hizo el equipo de soporte de la plataforma."],
      ["De los 25", "«Sí» si el cliente está en la lista de los 25 seleccionados."],
      ["Últimos 7 días", `«Sí» si el balance se cerró del ${dmy(desdeReciente)} al ${dmy(hoy)}. Un balance que se abrió y se volvió a cerrar cuenta por su último cierre.`],
      ["Balance más reciente", "El balance con la fecha de corte más reciente del cliente y su estado (Cerrado, En proceso o En proceso con alertas). «Solo borrador»: tiene un balance leído sin confirmar."],
      ["Balance cerrado por", "Si el balance más reciente está cerrado: quién lo cerró y cuándo. «—»: el cierre lo hizo el equipo de soporte de la plataforma."],
      ["Cargado", "Cada período del módulo con un cargue confirmado: la versión vigente, quién la cargó y cuándo. «Borrador»: un archivo leído y sin confirmar, de un período que todavía no tiene cargue."],
      ["Conciliación cerrada", "La conciliación del módulo contra el balance, cerrada en firme: período, quién la cerró y cuándo. «Sin cerrar»: el módulo está cargado pero su conciliación no se ha cerrado. «Desbloqueada»: se cerró y luego se abrió de nuevo."],
      ["Verde (hoja «25 clientes»)", `Lo ocurrido del ${dmy(desdeReciente)} al ${dmy(hoy)} (últimos ${DIAS_RECIENTES} días).`],
      ["Nombres", "Las cuentas «Pruebas» de Camilo Pérez y Yuli Atehortúa se suman a su cuenta personal. «Xentria»: lo hizo el equipo que construye la plataforma durante el montaje. «(cuenta genérica)»: una cuenta compartida de Russell, sin persona asignada."],
    ];
    for (const [dato, texto] of criterios) {
      const fila = ws.addRow([dato, texto]);
      fila.alignment = { vertical: "top", wrapText: true };
      fila.getCell(1).font = { bold: true };
    }
  }

  writeFileSync(archivo, await escribirLibroMarca(wb));

  console.log(`Balances cerrados: ${clientesConCierre.size} clientes, ${filasCerrados.length} períodos (${filasCerrados.filter((f) => f.reciente).length} en los últimos ${DIAS_RECIENTES} días).`);
  console.log(`25 clientes: ${seleccionados.length} ubicados.`);
  console.log(`Homologación atribuida: ${porOrigen.automatico} automáticas, ${porOrigen.manual} a mano, ${porOrigen.sinOrigen} sin origen guardado (van a nombre de quien la guardó); de Xentria a mano o sin origen: ${porOrigen.xentriaManual}.`);
  for (const [k, n] of [...xentriaAMano].sort((x, y) => y[1] - x[1])) console.log(`  Xentria a mano: ${k} → ${n}`);
  console.log(`Excel: ${archivo}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
