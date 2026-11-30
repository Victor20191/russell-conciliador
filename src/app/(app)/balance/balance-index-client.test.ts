import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import BalanceIndexClient, { filtrarClientesPorCorte, filtrarClientesPorDatos, opcionesFiltroDatos, SIN_FILTRO_DATOS, type ClientGroup, type CorteGroup, type CorteRow } from "./balance-index-client";
// El modal de carga arrastra Server Actions y el lector de archivos: no es parte de lo
// que se prueba acá y se renderiza solo con permiso de carga (`canUpload: false`).
vi.mock("./cargar-balance-modal", () => ({ CargarBalanceButton: () => null }));
// El runner sin plugin React transforma JSX con el runtime clásico.
vi.stubGlobal("React", React);

const fila = (over: Partial<CorteRow> & Pick<CorteRow, "key" | "id" | "period">): CorteRow => ({
  desde: "1 Septiembre 2026", hasta: "30 Septiembre 2026", versions: 1, status: "En proceso con alertas", complete: 100, lastUpload: "05/Sep/2026 12:31 p. m.", uploadedBy: null,
  mapped: 178, unmapped: 0, total: 178, apertura: "cuenta", inconsistente: false, enFirme: [], ...over,
});

// Caso real: KAKARAKA tiene «Diciembre 2025» por terceros y «Enero 2025 – Diciembre 2025» por
// terceros, que terminan el mismo día y se comparan por saldo final.
const CORTE_DIC: CorteGroup = {
  key: "9::2025-12-31", fechaCorte: "31/12/2025", estado: "inconsistente", cuentasDiferentes: 76,
  rows: [
    fila({ key: "dic", id: 316, period: "Diciembre 2025", desde: "1 Diciembre 2025", hasta: "31 Diciembre 2025", apertura: "tercero", status: "Cerrado", inconsistente: true }),
    fila({ key: "anual", id: 274, period: "Enero 2025 – Diciembre 2025", desde: "1 Enero 2025", hasta: "31 Diciembre 2025", apertura: "tercero", versions: 2, inconsistente: true }),
  ],
};
const CORTE_MAR: CorteGroup = {
  key: "9::2026-03-31", fechaCorte: "31/03/2026", estado: "unico",
  rows: [fila({ key: "mar", id: 120, period: "Marzo 2026", desde: "1 Marzo 2026", hasta: "31 Marzo 2026", mapped: 399, total: 400, unmapped: 1 })],
};
const CLIENTE: ClientGroup = { clientId: 9, clientName: "KAKARAKA S.A.S.", clientNit: "800070771", cortes: [CORTE_DIC, CORTE_MAR] };

const render = (clients: ClientGroup[], puedeVerAuditoria = false) =>
  renderToStaticMarkup(React.createElement(BalanceIndexClient, {
    clients, puedeVerAuditoria, auditRows: [], auditClients: [], uploadClients: [], canUpload: false, configuracionIA: null,
  }));

describe("listado de balances · pestaña «Audit log»", () => {
  it("solo aparece con el permiso de auditoría (administradores)", () => {
    expect(render([CLIENTE])).not.toContain("Audit log");
    expect(render([CLIENTE], true)).toContain("Audit log");
  });
});

describe("listado de balances · agrupado por fecha de corte", () => {
  it("el período va en una sola celda con las dos fechas, y el corte dice cuántos balances son y su estado", () => {
    const html = render([CLIENTE]);
    expect(html).not.toContain("rowSpan");
    expect(html).toContain(">Período</span></th>");
    expect(html).not.toContain(">Corte<");
    // La fecha final va en su propia subcolumna, igual en los dos balances del corte.
    expect(html.match(/<span class="font-bold">31 Diciembre 2025<\/span>/g) ?? []).toHaveLength(2);
    expect(html).toContain('<span class="text-right">1 Enero 2025</span>');
    expect(html.match(/2 balances con corte al 31\/12\/2025/g) ?? []).toHaveLength(1);
    expect(html).toContain(">Difieren · 76 cuenta(s)<");
    expect(html).toContain("/balance/316");
    expect(html).toContain("/balance/274");
    // Ya no hay fila de rótulo ni el «└» de antes.
    expect(html).not.toContain("└");
  });

  it("todas las tarjetas comparten la misma rejilla de columnas", () => {
    const html = render([CLIENTE, { ...CLIENTE, clientId: 10, clientName: "OTRO S.A.S." }]);
    expect(html.match(/<colgroup>/g) ?? []).toHaveLength(2);
    expect(html).toContain("table-fixed");
    expect(html).toContain(">Conciliación en firme<");
  });

  it("marca cada balance que difiere con «Inconsistente» y el corte con franja roja", () => {
    const html = render([CLIENTE]);
    expect(html.match(/>Inconsistente</g) ?? []).toHaveLength(2);
    expect(html).toContain("/balance/316#corte");
    expect(html).toContain("border-l-err-500");
  });

  it.each([
    ["consistente", "Coinciden", "border-l-ok-500"],
    ["sin_comparar", "Sin comparar", "border-l-warn-500"],
  ] as const)("muestra el estado %s del corte", (estado, etiqueta, franja) => {
    const html = render([{ ...CLIENTE, cortes: [{ ...CORTE_DIC, estado, cuentasDiferentes: null, rows: CORTE_DIC.rows.map((r) => ({ ...r, inconsistente: false })) }] }]);
    expect(html).toContain(`>${etiqueta}<`);
    expect(html).toContain(franja);
    expect(html).not.toContain(">Inconsistente<");
  });

  it("un corte con un solo balance trae solo su período, sin conteo ni estado", () => {
    const html = render([{ ...CLIENTE, cortes: [CORTE_MAR] }]);
    expect(html).toContain('<span class="text-right">1 Marzo 2026</span>');
    expect(html).toContain('<span class="font-bold">31 Marzo 2026</span>');
    expect(html).not.toContain("balances con corte");
    expect(html).not.toContain("border-l-");
    expect(html).toContain("1 sin mapeo");
  });

  it("el encabezado del cliente cuenta cortes y balances y avisa los cortes con diferencias", () => {
    const html = render([CLIENTE]);
    expect(html).toContain("2 cortes · 3 balances");
    expect(html).toContain(">1 corte con diferencias<");
  });

  it("el conteo de versiones abre la bitácora de la línea", () => {
    expect(render([CLIENTE])).toContain("/balance/274?tab=versiones");
  });

  it("bajo la fecha de la última carga dice quién la hizo, si quedó registrado", () => {
    const html = render([{ ...CLIENTE, cortes: [{ ...CORTE_MAR, rows: [{ ...CORTE_MAR.rows[0], uploadedBy: "Luisa Martinez" }] }] }]);
    expect(html).toContain(">por Luisa Martinez<");
    expect(html).toContain('title="Cargado por Luisa Martinez"');
    expect(render([CLIENTE])).not.toContain(">por ");
  });

  it("la conciliación en firme va en su propia columna", () => {
    const html = render([{ ...CLIENTE, cortes: [{ ...CORTE_MAR, rows: [{ ...CORTE_MAR.rows[0], enFirme: ["Inventarios"] }] }] }]);
    expect(html).toContain(">Inventarios<");
    expect(html).not.toContain("En firme ·");
  });

  it("los botones del filtro dicen cuántos clientes tiene cada uno", () => {
    const html = render([CLIENTE, { ...CLIENTE, clientId: 10, cortes: [CORTE_MAR] }]);
    expect(html).toMatch(/Todos<span[^>]*>2</);
    expect(html).toMatch(/Con diferencias<span[^>]*>1</);
    expect(html).toMatch(/Sin comparar<span[^>]*>0</);
    expect(html).toMatch(/Por mapear<span[^>]*>2</);
  });
});

describe("filtrarClientesPorCorte", () => {
  const sinComparar: CorteGroup = { ...CORTE_DIC, key: "x", estado: "sin_comparar", cuentasDiferentes: null };
  const otro: ClientGroup = { ...CLIENTE, clientId: 10, cortes: [CORTE_MAR, sinComparar] };

  it("«todos» no filtra", () => {
    expect(filtrarClientesPorCorte([CLIENTE, otro], "todos")).toEqual([CLIENTE, otro]);
  });

  it("«diferencias» deja solo los clientes y los cortes que difieren", () => {
    expect(filtrarClientesPorCorte([CLIENTE, otro], "diferencias")).toEqual([{ ...CLIENTE, cortes: [CORTE_DIC] }]);
  });

  it("«sin_comparar» deja solo los cortes que falta comparar", () => {
    expect(filtrarClientesPorCorte([CLIENTE, otro], "sin_comparar")).toEqual([{ ...otro, cortes: [sinComparar] }]);
  });

  it("«por_mapear» deja los cortes con algún balance que tiene cuentas sin mapear, con todos sus balances", () => {
    const anualPendiente: CorteGroup = {
      ...CORTE_DIC,
      rows: [CORTE_DIC.rows[0], { ...CORTE_DIC.rows[1], mapped: 539, unmapped: 1, total: 540 }],
    };
    const completo: ClientGroup = { ...CLIENTE, clientId: 11, cortes: [CORTE_DIC] };
    const conPendiente: ClientGroup = { ...CLIENTE, clientId: 12, cortes: [anualPendiente, CORTE_MAR] };
    expect(filtrarClientesPorCorte([CLIENTE, completo, conPendiente], "por_mapear")).toEqual([
      { ...CLIENTE, cortes: [CORTE_MAR] },
      conPendiente,
    ]);
  });
});

describe("listado de balances · balance partido en varios archivos", () => {
  const partido = (archivos: string[] | undefined): ClientGroup => ({
    clientId: 7, clientName: "EL ZARZAL S.A.", clientNit: "890920001",
    cortes: [{ key: "7::2025-12-31", fechaCorte: "31/12/2025", estado: "unico", rows: [fila({ key: "z", id: 900, period: "Enero 2025 – Diciembre 2025", archivos })] }],
  });

  it("indica cuántos archivos formaron la versión y cuáles son", () => {
    const html = render([partido(["Balance por tercero ESF.xls", "Balance por tercero ER.xls"])]);
    expect(html).toContain(">2 archivos<");
    expect(html).toContain("Balance por tercero ESF.xls + Balance por tercero ER.xls");
  });

  it("un balance de un solo archivo no muestra el indicador", () => {
    expect(render([partido(undefined)])).not.toContain("archivos<");
    expect(render([partido(["uno.xlsx"])])).not.toContain("archivos<");
  });
});

describe("filtros por tipo, año y corte", () => {
  // CLIENTE: corte 31/12/2025 con dos balances por terceros y corte 31/03/2026 con uno por cuenta.
  it("sin filtros devuelve el listado tal cual", () => {
    expect(filtrarClientesPorDatos([CLIENTE], SIN_FILTRO_DATOS)).toEqual([CLIENTE]);
  });

  it("por tipo deja solo los balances de ese tipo y quita los cortes que quedan vacíos", () => {
    expect(filtrarClientesPorDatos([CLIENTE], { ...SIN_FILTRO_DATOS, tipo: "cuenta" })).toEqual([{ ...CLIENTE, cortes: [CORTE_MAR] }]);
    expect(filtrarClientesPorDatos([CLIENTE], { ...SIN_FILTRO_DATOS, tipo: "tercero" })).toEqual([{ ...CLIENTE, cortes: [CORTE_DIC] }]);
  });

  it("por año y por fecha de corte", () => {
    expect(filtrarClientesPorDatos([CLIENTE], { ...SIN_FILTRO_DATOS, anio: "2026" })).toEqual([{ ...CLIENTE, cortes: [CORTE_MAR] }]);
    expect(filtrarClientesPorDatos([CLIENTE], { ...SIN_FILTRO_DATOS, corte: "31/12/2025" })).toEqual([{ ...CLIENTE, cortes: [CORTE_DIC] }]);
    expect(filtrarClientesPorDatos([CLIENTE], { tipo: "cuenta", anio: "2025", corte: null })).toEqual([]);
  });

  it("ofrece los años y cortes que existen, del más reciente al más antiguo", () => {
    expect(opcionesFiltroDatos([CLIENTE], null)).toEqual({
      anios: ["2026", "2025"],
      cortes: [{ valor: "31/03/2026", etiqueta: "31 Marzo 2026" }, { valor: "31/12/2025", etiqueta: "31 Diciembre 2025" }],
    });
    expect(opcionesFiltroDatos([CLIENTE], "2025").cortes).toEqual([{ valor: "31/12/2025", etiqueta: "31 Diciembre 2025" }]);
  });

  it("los tres selectores aparecen en el listado", () => {
    const html = render([CLIENTE]);
    expect(html).toContain(">Tipo: todos<");
    expect(html).toContain(">Año: todos<");
    expect(html).toContain(">Corte: todos<");
  });
});
