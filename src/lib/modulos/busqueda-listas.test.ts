import { describe, expect, it } from "vitest";
import { coincidenPalabras, filtrarFormatosPropios, filtrarPatrones, palabrasBusqueda } from "./busqueda-listas";
import type { PatronAplicativoVm, VersionPatronVm } from "./patrones/servidor";
import type { ClienteFormatosManualesVm, FormatoManualVm } from "./formatos-manuales-servidor";

function version(v: number, extra: Partial<VersionPatronVm> = {}): VersionPatronVm {
  return {
    id: v, version: v, estado: "aprobada", hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2, rotulos: [], resumen: [],
    resumenColumnas: "NIT A · saldo F", totales: "", contenido: null, formato: null, muestra: null, vecesUsado: 0, ultimoUsoEn: null,
    clienteOrigenId: null, clienteOrigenNombre: null, nota: null, creadoPor: null, creadoEn: "", aprobadoPor: null, aprobadoEn: null,
    actualizadoEn: "", evidencia: null, diferencias: [], versionBase: null, ...extra,
  };
}

function formato(id: number, extra: Partial<FormatoManualVm> = {}): FormatoManualVm {
  return { id, titulos: [], anterior: false, hojaEjemplo: null, resumenColumnas: "", archivoEjemplo: null, guardadoEn: "", guardadoPor: null, vecesUsado: 0, ultimoUsoEn: null, ...extra };
}

describe("buscadores de patrones y formatos propios", () => {
  it("cada palabra debe aparecer, sin tildes ni mayúsculas; el NIT con o sin puntos", () => {
    expect(palabrasBusqueda("  Fábrica   KONDOR ")).toEqual(["fabrica", "kondor"]);
    expect(coincidenPalabras(["fabrica", "kondor"], ["FÁBRICA DE CALZADO KONDOR"])).toBe(true);
    expect(coincidenPalabras(["fabrica", "plasmar"], ["FÁBRICA DE CALZADO KONDOR"])).toBe(false);
    expect(coincidenPalabras(palabrasBusqueda("890.924.742"), ["890924742"])).toBe(true);
    expect(coincidenPalabras(palabrasBusqueda("890924742"), ["890.924.742-1"])).toBe(true);
  });

  it("patrones: por aplicativo quedan todas sus versiones; por versión u hoja, solo las que coinciden", () => {
    const patrones: PatronAplicativoVm[] = [
      { erp: { id: 1, nombre: "OFIMÁTICA", activo: true }, clientes: 3, versiones: [version(1), version(2, { hoja: "CXP" })] },
      { erp: { id: 2, nombre: "SIIGO", activo: true }, clientes: 1, versiones: [version(1, { muestra: { nombre: "cartera plasmar.xlsx", tamanoBytes: 1, recorte: false, cliente: "PLASMAR S.A.S." } })] },
    ];
    expect(filtrarPatrones(patrones, "ofimatica").map((p) => p.versiones.length)).toEqual([2]);
    expect(filtrarPatrones(patrones, "ofimatica v2")[0].versiones.map((v) => v.version)).toEqual([2]);
    expect(filtrarPatrones(patrones, "cxp")[0].versiones.map((v) => v.version)).toEqual([2]);
    expect(filtrarPatrones(patrones, "plasmar").map((p) => p.erp.nombre)).toEqual(["SIIGO"]);
    expect(filtrarPatrones(patrones, "")).toHaveLength(2);
    expect(filtrarPatrones(patrones, "zzz")).toHaveLength(0);
  });

  it("formatos propios: por cliente, NIT, archivo, hoja o título", () => {
    const clientes: ClienteFormatosManualesVm[] = [
      { clienteId: 1, cliente: "ABA TECH S.A.S.", nit: "901803550", formatos: [formato(1, { archivoEjemplo: "INVENTARIO.xlsx", titulos: ["REFERENCIA", "CANTIDAD"] })] },
      { clienteId: 2, cliente: "ACEROS MAPA S.A.", nit: "890904459", formatos: [formato(2, { hojaEjemplo: "Sheet1" }), formato(3, { hojaEjemplo: "MÓDULO DIC" })] },
    ];
    expect(filtrarFormatosPropios(clientes, "aceros").map((g) => g.formatos.length)).toEqual([2]);
    expect(filtrarFormatosPropios(clientes, "modulo dic")[0].formatos.map((f) => f.id)).toEqual([3]);
    expect(filtrarFormatosPropios(clientes, "901803550").map((g) => g.cliente)).toEqual(["ABA TECH S.A.S."]);
    expect(filtrarFormatosPropios(clientes, "referencia").map((g) => g.cliente)).toEqual(["ABA TECH S.A.S."]);
    expect(filtrarFormatosPropios(clientes, "nada")).toHaveLength(0);
  });
});
