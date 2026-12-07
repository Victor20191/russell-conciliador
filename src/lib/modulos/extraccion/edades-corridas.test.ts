import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import { aplicarPatronASpec } from "../patrones/aplicar";
import { coincidenciaPatron } from "../patrones/coincidencia";
import type { UbicacionPatron, VersionCandidata } from "../patrones/mejor-version";
import type { SpecModulo } from "./esquema";
import { conEdadesDeLaMuestra, edadesAlineadasConSusCifras, sugerirSpec } from "./sugerir";
import { transformarModulo } from "./transformar";

const CAR = descriptorModulo("CAR")!;

// Cartera de DERMAPAU (dic/2026), en pequeño: cada rango va rotulado una o dos columnas a la
// derecha de sus cifras («Vigente» en F y sus importes en D, «1-30» en H e importes en G, «+360»
// en J e importes en I).
const ENCABEZADO: CeldaCruda[] = ["NIT", "Nombre", "Documento", null, null, "Vigente", null, "1-30", null, "+360"];
const filas = (cambios: (filas: CeldaCruda[][]) => void = () => {}): CeldaCruda[][] => {
  const datos: CeldaCruda[][] = [
    ENCABEZADO,
    ["800161633", "CONSTRUCTORA LAS GALIAS", "F-1", 100, null, null, 0, null, 0, null],
    ["800240559", "H2O CONTROL INGENIERIA", "F-2", 0, null, null, 200, null, 0, null],
    ["900333444", "CLIENTE DOS SAS", "F-3", 0, null, null, 0, null, 50, null],
  ];
  cambios(datos);
  return datos;
};
const hoja = (datos = filas()): GridHoja => ({ nombre: "Hoja1", filas: datos });
const columnasEdades = (spec: SpecModulo) => (spec.familias?.edades ?? []).map((r) => [r.etiqueta, r.columna]);

describe("rangos de vencimiento rotulados al lado de sus cifras", () => {
  it("al proponer el mapeo se leen en la columna de las cifras y cada documento vale lo suyo", () => {
    const spec = sugerirSpec(CAR, hoja());
    expect(columnasEdades(spec)).toEqual([["Vigente", 4], ["1-30", 7], ["+360", 9]]);
    const r = transformarModulo(CAR, spec, hoja());
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.valor)).toEqual([100, 200, 50]);
  });

  it("si una columna rotulada trae cifras, se queda; los rangos sin cifras van a la columna sin rótulo de al lado", () => {
    const datos = filas((d) => { d[1][5] = 7; });
    expect(edadesAlineadasConSusCifras(hoja(datos), sugerirSpecSinAlinear(datos))?.map((r) => [r.etiqueta, r.columna]))
      .toEqual([["Vigente", 6], ["1-30", 7], ["+360", 9]]);
  });

  it("un solo rango corrido (CxP de DERMAPAU: «Vigente» en AE y sus cifras en AC) se alinea sin tocar los demás", () => {
    // «Vigente» rotulado en E con sus cifras en C; «1-30» y «+360» en su columna.
    const encabezado: CeldaCruda[] = ["NIT", "Documento", null, null, "Vigente", "1-30", "+360"];
    const datos: CeldaCruda[][] = [
      encabezado,
      ["800161633", "F-1", -100, null, null, 0, 0],
      ["800240559", "F-2", 0, null, null, -200, 0],
    ];
    const spec = sugerirSpec(CAR, hoja(datos));
    expect(columnasEdades(spec)).toEqual([["Vigente", 3], ["1-30", 6], ["+360", 7]]);
    const r = transformarModulo(CAR, spec, hoja(datos));
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.familias?.edades)).toEqual([
      { "Vigente": -100, "1-30": 0, "+360": 0 },
      { "Vigente": 0, "1-30": -200, "+360": 0 },
    ]);
  });

  it("un rango sin cifras no toma una columna con cifras que tiene su propio rótulo", () => {
    const encabezado: CeldaCruda[] = ["NIT", "Documento", "Saldo", null, "Vigente", "1-30"];
    const datos: CeldaCruda[][] = [encabezado, ["800161633", "F-1", 100, null, null, 100], ["800240559", "F-2", 50, null, null, 50]];
    const spec = sugerirSpecSinAlinear(datos);
    expect(edadesAlineadasConSusCifras(hoja(datos), { ...spec, columnas: { ...spec.columnas, total: 0 } })).toBeNull();
  });

  it("si un rango no tiene cifras a su lado, no se mueve ninguno", () => {
    const datos = filas((d) => { for (const f of d.slice(1)) f[8] = null; });
    expect(columnasEdades(sugerirSpec(CAR, hoja(datos)))).toEqual([["Vigente", 6], ["1-30", 8], ["+360", 10]]);
  });

  it("no toma la columna de un rol ni la de otro rango", () => {
    const spec = sugerirSpecSinAlinear(filas());
    expect(edadesAlineadasConSusCifras(hoja(), { ...spec, columnas: { ...spec.columnas, total: 4 } })).toBeNull();
  });

  it("al abrir una versión sin «+360» y con los rangos en sus rótulos, el editor la muestra completa y alineada", () => {
    const base = sugerirSpecSinAlinear(filas());
    const version: SpecModulo = { ...base, familias: { edades: (base.familias?.edades ?? []).filter((r) => r.etiqueta !== "+360") } };
    expect(columnasEdades(conEdadesDeLaMuestra(CAR, hoja(), version))).toEqual([["Vigente", 4], ["1-30", 7], ["+360", 9]]);
    // Una versión que ya los lee donde están las cifras queda igual.
    const alineada = sugerirSpec(CAR, hoja());
    expect(conEdadesDeLaMuestra(CAR, hoja(), alineada)).toBe(alineada);
  });

  it("al cargar con el patrón, los rangos que se ubican por el rótulo se leen en la columna de las cifras", () => {
    const spec = sugerirSpecSinAlinear(filas());
    const version: VersionCandidata = {
      id: 1, version: 1, estado: "aprobada", clienteOrigenId: null, hoja: "Hoja1",
      filaEncabezado: 1, primeraFilaDatos: 2, encabezado: ENCABEZADO, spec,
    };
    const ubicacion: UbicacionPatron = {
      version,
      hoja: "Hoja1",
      filaEncabezado: 1,
      encabezadoArchivo: ENCABEZADO,
      coincidencia: coincidenciaPatron(CAR, { encabezado: ENCABEZADO, spec }, ENCABEZADO),
    };
    expect(columnasEdades(aplicarPatronASpec(CAR, ubicacion).spec)).toEqual([["Vigente", 6], ["1-30", 8], ["+360", 10]]);
    expect(columnasEdades(aplicarPatronASpec(CAR, ubicacion, hoja()).spec)).toEqual([["Vigente", 4], ["1-30", 7], ["+360", 9]]);
  });
});

/** El mapeo propuesto con los rangos en la columna de su rótulo, como lo guardaron las versiones. */
function sugerirSpecSinAlinear(datos: CeldaCruda[][]): SpecModulo {
  const spec = sugerirSpec(CAR, hoja(datos));
  const porRotulo = new Map(ENCABEZADO.map((c, i) => [String(c ?? ""), i + 1]));
  return { ...spec, familias: { edades: (spec.familias?.edades ?? []).map((r) => ({ ...r, columna: porRotulo.get(r.etiqueta) ?? r.columna })) } };
}
