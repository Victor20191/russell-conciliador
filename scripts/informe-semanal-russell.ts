import "dotenv/config";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import prisma from "../src/lib/prisma";
import { EXCEL, escribirLibroMarca, estiloEncabezado, rellenoMarca } from "../src/lib/export/marca-excel";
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
 * 2. «25 clientes»: los clientes seleccionados (`LOS_25`), por módulo: quién subió archivos desde
 *    `SUBIDOS_DESDE` (aunque no los confirmara), qué se cargó y qué conciliación se cerró.
 * 3. «Historial de archivos»: todos los clientes con algún archivo de módulo, desde siempre, y quién
 *    lo subió.
 * 4. «Criterios»: de dónde sale cada dato.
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
 * por» (decisión del usuario: Aceros y MUMA el 14/Dic/2026, para «Estado Clientes plataforma»;
 * Montacargas el 18/Dic/2026).
 */
const SIN_XENTRIA_EN_CIERRE = ["ACEROS MAPA S.A.", "MUMA S.A.S", "MONTACARGAS MASTER S.A.S"];

/**
 * Cargues confirmados que no cuentan como «Cargado» (decisión del usuario, 18/Dic/2026): Cartera y
 * Cuentas por pagar de Aceros Mapa de Dic 2025 solo traen el saldo por tercero, sin documentos ni
 * edades. Van por identificador del cargue: un archivo nuevo del mismo período o de otro sí cuenta.
 */
const CARGUES_SIN_CONTAR = new Set([48, 52, 66]);

const XENTRIA = "Xentria";
/** Cuentas cuya cuenta estándar propuso la plataforma sola al cargar (origen «automatico»). */
const AUTOMATICO = "Automático por el sistema";
const DIAS_RECIENTES = 7;
/** Desde qué día la hoja «25 clientes» dice quién subió archivos (pedido del usuario, 18/Dic/2026). */
const SUBIDOS_DESDE = "2026-12-14";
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

  const [cerrados, cargues, borradoresModulo, cierres, originales] = await Promise.all([
    prisma.balancePruebaEncabezado.findMany({
      where: { estaCongelado: true },
      select: { id: true, clienteId: true, periodo: true, periodoFin: true, version: true, congeladoPor: true, congeladoEn: true, creadoEn: true },
    }),
    prisma.moduloDatoEncabezado.findMany({
      select: { id: true, loteId: true, clienteId: true, moduloCodigo: true, periodo: true, periodoDesde: true, version: true, esOficial: true, cargadoPor: true, creadoEn: true },
    }),
    prisma.moduloImportacionLote.findMany({
      select: { loteId: true, clienteId: true, moduloCodigo: true, periodoFinal: true, cargadoPor: true, creadoEn: true },
      orderBy: { creadoEn: "desc" },
    }),
    prisma.conciliacionModuloCierre.findMany({
      select: { clienteId: true, moduloCodigo: true, periodo: true, estado: true, cerradoPor: true, cerradoEn: true, desbloqueadoPor: true, desbloqueadoEn: true },
      orderBy: { cerradoEn: "desc" },
    }),
    prisma.archivoOriginalModulo.findMany({
      select: { loteId: true, encabezadoId: true, clienteId: true, moduloCodigo: true, estado: true, cargadoPor: true, creadoEn: true },
      orderBy: { creadoEn: "asc" },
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
      // Con varias versiones cerradas del mismo período, se cuentan las cuentas de la última.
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

  type Celda = { texto: string; vacia: boolean };
  const cargadoEn = (clienteId: number, modulo: string): Celda & { cargado: boolean } => {
    const propios = cargues.filter((c) => c.clienteId === clienteId && c.moduloCodigo === modulo && !CARGUES_SIN_CONTAR.has(c.id));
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
    return { texto: lineas.join("\n"), vacia: lineas.length === 0, cargado: vigentes.length > 0 };
  };
  const conciliacionEn = (clienteId: number, modulo: string, cargado: boolean): Celda & { cerrada: boolean } => {
    const propios = cierres.filter((c) => c.clienteId === clienteId && c.moduloCodigo === modulo);
    const lineas = propios.map((c) =>
      c.estado === "firme"
        ? `${etiquetaPeriodo(c.periodo)} · ${persona(c.cerradoPor) ?? "—"} · ${dmy(fechaColombiaISO(c.cerradoEn))}`
        : `${etiquetaPeriodo(c.periodo)} · desbloqueada por ${persona(c.desbloqueadoPor) ?? "—"}${c.desbloqueadoEn ? ` · ${dmy(fechaColombiaISO(c.desbloqueadoEn))}` : ""}`,
    );
    const cerrada = propios.some((c) => c.estado === "firme");
    return { texto: lineas.join("\n") || (cargado ? "Sin cerrar" : ""), vacia: lineas.length === 0, cerrada };
  };

  // Archivos subidos a los módulos, se hayan confirmado o no. Los guarda `archivos_originales_modulo`,
  // que conserva la fila aunque el borrador se descarte o el cargue se elimine. Lo que no está ahí se
  // completa con los cargues y borradores sin original y, antes de que existiera esa tabla, con las
  // lecturas que anotó la bitácora.
  type Subida = { clienteId: number; modulo: string; quien: string; fecha: string; estado: "cargado" | "sinContar" | "eliminado" | "pendiente" };
  const subidas: Subida[] = [];
  const agregarSubida = (clienteId: number | null | undefined, modulo: string, quien: string | null, fecha: Date, estado: Subida["estado"]) => {
    if (clienteId == null || !nombreCliente.has(clienteId) || !MODULOS.some((m) => m.codigo === modulo)) return;
    subidas.push({ clienteId, modulo, quien: persona(quien) ?? "—", fecha: fechaColombiaISO(fecha), estado });
  };
  for (const o of originales) {
    const sinContar = o.encabezadoId != null && CARGUES_SIN_CONTAR.has(o.encabezadoId);
    agregarSubida(o.clienteId, o.moduloCodigo, o.cargadoPor, o.creadoEn, sinContar ? "sinContar" : o.estado === "cargado" ? "cargado" : o.estado === "cargue_eliminado" ? "eliminado" : "pendiente");
  }
  const lotesConOriginal = new Set(originales.map((o) => o.loteId).filter(Boolean));
  const encabezadosConOriginal = new Set(originales.map((o) => o.encabezadoId).filter(Boolean));
  for (const c of cargues) {
    if (encabezadosConOriginal.has(c.id) || (c.loteId && lotesConOriginal.has(c.loteId))) continue;
    agregarSubida(c.clienteId, c.moduloCodigo, c.cargadoPor, c.creadoEn, CARGUES_SIN_CONTAR.has(c.id) ? "sinContar" : "cargado");
  }
  for (const l of borradoresModulo) if (!lotesConOriginal.has(l.loteId)) agregarSubida(l.clienteId, l.moduloCodigo, l.cargadoPor, l.creadoEn, "pendiente");
  const LEYO = "LEYÓ archivo de ";
  const lecturas = await prisma.auditEntry.findMany({
    where: { action: { startsWith: LEYO }, ...(originales.length ? { createdAt: { lt: originales[0].creadoEn } } : {}) },
    select: { user: true, action: true, entity: true, clientId: true, createdAt: true },
  });
  for (const e of lecturas) {
    const modulo = MODULOS.find((m) => claveCliente(m.titulo) === claveCliente(e.action.slice(LEYO.length)));
    const porNombre = porClave.get(claveCliente(e.entity)) ?? [];
    if (modulo) agregarSubida(e.clientId ?? (porNombre.length === 1 ? porNombre[0].id : null), modulo.codigo, e.user, e.createdAt, "pendiente");
  }

  /** Quién subió archivos del módulo: una línea por persona, con la fecha del último. */
  const subidoEn = (clienteId: number, modulo: string, desde = ""): { texto: string; hay: boolean } => {
    const porPersona = new Map<string, { ultima: string; estados: Set<Subida["estado"]> }>();
    for (const x of subidas) {
      if (x.clienteId !== clienteId || x.modulo !== modulo || x.fecha < desde) continue;
      const p = porPersona.get(x.quien) ?? { ultima: "", estados: new Set<Subida["estado"]>() };
      if (x.fecha > p.ultima) p.ultima = x.fecha;
      p.estados.add(x.estado);
      porPersona.set(x.quien, p);
    }
    const lineas = [...porPersona]
      .sort((a, b) => b[1].ultima.localeCompare(a[1].ultima) || a[0].localeCompare(b[0], "es"))
      .map(([quien, p]) => `${quien} · ${dmy(p.ultima)}${p.estados.has("cargado") ? "" : p.estados.has("sinContar") ? " (sin documentos ni edades)" : p.estados.has("eliminado") ? " (cargue eliminado)" : " (sin confirmar)"}`);
    return { texto: lineas.join("\n"), hay: lineas.length > 0 };
  };

  // Separación entre módulos: línea gruesa antes de cada grupo (blanca sobre los títulos, que ya son
  // azules; azul en el resto) y una fina gris entre las columnas de un mismo módulo.
  const separar = (ws: ExcelJS.Worksheet, desdeFila: number, filasDeTitulo: number, inicios: number[], internas: number[]) => {
    const gruesa = (argb: string): Partial<ExcelJS.Border> => ({ style: "medium", color: { argb } });
    const fina: Partial<ExcelJS.Border> = { style: "thin", color: { argb: EXCEL.borde } };
    for (let r = desdeFila; r <= ws.rowCount; r++) {
      const enTitulos = r < desdeFila + filasDeTitulo;
      for (const c of inicios) ws.getCell(r, c).border = { left: gruesa(enTitulos ? EXCEL.textoEncabezado : EXCEL.titulo) };
      if (!enTitulos) for (const c of internas) ws.getCell(r, c).border = { left: fina };
    }
  };

  {
    const ws = wb.addWorksheet("25 clientes", { views: [{ state: "frozen", xSplit: 2, ySplit: 6 }] });
    // Columnas: N.º, Cliente; luego tres por módulo (archivo subido, Cargado, Conciliación cerrada) y los totales.
    const COL_MODULOS = 3;
    const POR_MODULO = 3;
    const COL_TOTALES = COL_MODULOS + MODULOS.length * POR_MODULO;
    const nCols = COL_TOTALES + 2;
    const tituloSubido = `Subió archivo desde el ${dmy(SUBIDOS_DESDE)}`;
    ws.columns = [{ width: 6 }, { width: 40 }, ...MODULOS.flatMap(() => [{ width: 34 }, { width: 30 }, { width: 24 }]), { width: 20 }, { width: 14 }, { width: 16 }];
    ws.addRow(["Los 25 clientes seleccionados — archivos subidos, módulos cargados y conciliaciones cerradas"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
    ws.addRow([
      `${generadoTexto} «Subió archivo»: quién y cuándo, aunque no lo haya confirmado. «Cargado» y «Conciliación cerrada»: período · quién · fecha. «Borrador»: archivo leído y sin confirmar.`,
    ]).font = { color: { argb: EXCEL.textoSecundario } };
    ws.addRow([]);

    const grupo = ws.addRow(["", "", ...MODULOS.flatMap((m) => [m.titulo, m.titulo, m.titulo]), "Total", "Total", "Total"]);
    const titulos = ws.addRow([
      "N.º",
      "Cliente",
      ...MODULOS.flatMap(() => [tituloSubido, "Cargado", "Conciliación cerrada"]),
      `Módulos con archivo desde el ${dmy(SUBIDOS_DESDE)}`,
      "Módulos cargados",
      "Conciliaciones cerradas",
    ]);
    for (const r of [grupo, titulos]) {
      estiloEncabezado(r);
      r.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    }
    estiloEncabezado(titulos, EXCEL.encabezadoSecundario);
    titulos.height = 44;
    MODULOS.forEach((_, i) => ws.mergeCells(4, COL_MODULOS + i * POR_MODULO, 4, COL_MODULOS + (i + 1) * POR_MODULO - 1));
    ws.mergeCells(4, COL_TOTALES, 4, nCols);
    ws.mergeCells(4, 1, 4, COL_MODULOS - 1);

    const datos = seleccionados.map((s) => {
      const porModulo = MODULOS.map((m) => {
        const carga = cargadoEn(s.id, m.codigo);
        return { subido: subidoEn(s.id, m.codigo, SUBIDOS_DESDE), carga, conciliacion: conciliacionEn(s.id, m.codigo, carga.cargado) };
      });
      return {
        s,
        porModulo,
        subidos: porModulo.filter((p) => p.subido.hay).length,
        cargados: porModulo.filter((p) => p.carga.cargado).length,
        cerradas: porModulo.filter((p) => p.conciliacion.cerrada).length,
      };
    });

    const totales = ws.addRow([
      "",
      "Clientes con…",
      ...MODULOS.flatMap((_, i) => [
        datos.filter((d) => d.porModulo[i].subido.hay).length,
        datos.filter((d) => d.porModulo[i].carga.cargado).length,
        datos.filter((d) => d.porModulo[i].conciliacion.cerrada).length,
      ]),
      datos.reduce((n, d) => n + d.subidos, 0),
      datos.reduce((n, d) => n + d.cargados, 0),
      datos.reduce((n, d) => n + d.cerradas, 0),
    ]);
    totales.font = { bold: true };
    totales.fill = rellenoMarca(EXCEL.nivel2);
    totales.alignment = { horizontal: "center", vertical: "middle" };
    totales.getCell(2).alignment = { horizontal: "left" };

    for (const d of datos) {
      const fila = ws.addRow([
        d.s.numero,
        d.s.nombre,
        ...d.porModulo.flatMap((p) => [p.subido.texto, p.carga.texto, p.conciliacion.texto]),
        d.subidos,
        d.cargados,
        d.cerradas,
      ]);
      fila.alignment = alinear;
      for (const c of [1, COL_TOTALES, COL_TOTALES + 1, nCols]) fila.getCell(c).alignment = { ...alinear, horizontal: "center" };
      d.porModulo.forEach((p, i) => {
        if (p.conciliacion.vacia) fila.getCell(COL_MODULOS + i * POR_MODULO + 2).font = { italic: true };
      });
    }
    ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 6 + datos.length, column: nCols } };
    separar(
      ws,
      4,
      2,
      [...MODULOS.map((_, i) => COL_MODULOS + i * POR_MODULO), COL_TOTALES],
      MODULOS.flatMap((_, i) => [COL_MODULOS + i * POR_MODULO + 1, COL_MODULOS + i * POR_MODULO + 2]),
    );
  }

  // ════════ Hoja 3: historial de archivos subidos, todos los clientes ════════

  const conArchivo = new Set(subidas.map((x) => x.clienteId));
  {
    const ws = wb.addWorksheet("Historial de archivos", { views: [{ state: "frozen", xSplit: 2, ySplit: 5 }] });
    const COL_MODULOS = 4;
    const COL_TOTAL = COL_MODULOS + MODULOS.length;
    ws.columns = [{ width: 6 }, { width: 44 }, { width: 12 }, ...MODULOS.map(() => ({ width: 46 })), { width: 16 }];
    const filas = [...new Set([...conArchivo, ...ids25])]
      .map((id) => ({ id, nombre: nombreCliente.get(id) ?? String(id), celdas: MODULOS.map((m) => subidoEn(id, m.codigo)) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    ws.addRow(["Historial de archivos subidos por módulo — desde siempre"]).font = { bold: true, size: 13, color: { argb: EXCEL.titulo } };
    ws.addRow([
      `${generadoTexto} ${conArchivo.size} clientes con al menos un archivo; los de los 25 que no tienen ninguno también salen. Cada línea: quién · fecha del último archivo que subió.`,
    ]).font = { color: { argb: EXCEL.textoSecundario } };
    ws.addRow([]);
    const enc = ws.addRow(["N.º", "Cliente", "De los 25", ...MODULOS.map((m) => m.titulo), "Módulos con archivo"]);
    estiloEncabezado(enc);
    enc.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    enc.height = 32;
    const totales = ws.addRow(["", "Clientes con archivo", "", ...MODULOS.map((_, i) => filas.filter((f) => f.celdas[i].hay).length), filas.reduce((n, f) => n + f.celdas.filter((c) => c.hay).length, 0)]);
    totales.font = { bold: true };
    totales.fill = rellenoMarca(EXCEL.nivel2);
    totales.alignment = { horizontal: "center", vertical: "middle" };
    totales.getCell(2).alignment = { horizontal: "left" };
    filas.forEach((f, i) => {
      const fila = ws.addRow([i + 1, f.nombre, ids25.has(f.id) ? "Sí" : "", ...f.celdas.map((c) => c.texto), f.celdas.filter((c) => c.hay).length]);
      fila.alignment = alinear;
      for (const c of [1, 3, COL_TOTAL]) fila.getCell(c).alignment = { ...alinear, horizontal: "center" };
    });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 5 + filas.length, column: COL_TOTAL } };
    separar(ws, 4, 1, [...MODULOS.map((_, i) => COL_MODULOS + i), COL_TOTAL], []);
  }

  // ════════ Hoja 4: criterios ════════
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
      ["Subió archivo", `Quién subió al menos un archivo del módulo desde el ${dmy(SUBIDOS_DESDE)} y la fecha del último, se haya confirmado o no. «(sin confirmar)»: ninguno de sus archivos quedó cargado (está en borrador, se descartó o no se terminó de leer). «(cargue eliminado)»: se cargó y después se eliminó. «(sin documentos ni edades)»: se cargó, pero el archivo solo trae el saldo por tercero y no cuenta como cargado.`],
      ["Historial de archivos", "Lo mismo, desde que existe la plataforma y para todos los clientes: sirve para ver a cuáles ya se les subió al menos un archivo en cada módulo. Desde el 8/Ago/2026 la plataforma conserva cada archivo recibido; lo anterior sale de los cargues y de la bitácora."],
      ["Cargado", "Cada período del módulo con un cargue confirmado: la versión vigente, quién confirmó el cargue y cuándo (a veces no es la misma persona que subió el archivo). «Borrador»: un archivo leído y sin confirmar, de un período que todavía no tiene cargue. No cuentan Cartera ni Cuentas por pagar de Aceros Mapa de Dic 2025, porque esos archivos no traen documentos ni edades."],
      ["Conciliación cerrada", "La conciliación del módulo contra el balance, cerrada en firme: período, quién la cerró y cuándo. «Sin cerrar»: el módulo está cargado pero su conciliación no se ha cerrado. «Desbloqueada»: se cerró y luego se abrió de nuevo."],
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
  console.log(`Archivos subidos: ${subidas.length} registros (${originales.length} originales), ${conArchivo.size} clientes; desde el ${dmy(SUBIDOS_DESDE)}: ${subidas.filter((x) => x.fecha >= SUBIDOS_DESDE).length}.`);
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
