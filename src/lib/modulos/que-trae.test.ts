import { describe, expect, it } from "vitest";
import { descriptorModulo } from "./descriptores";
import {
  declararQueTrae,
  descripcionQueTrae,
  guardaQueTrae,
  leerQueTrae,
  motivoNoDeclarable,
  opcionesDeclarables,
  opcionesQueTrae,
  queTraeDelCargue,
  type ArchivoMedido,
  type HechosArchivo,
} from "./que-trae";

const d = (codigo: string) => descriptorModulo(codigo)!;
const ING = d("ING"), AFI = d("AFI"), CAR = d("CAR");
const hechos = (h: Partial<HechosArchivo> = {}): HechosArchivo => ({ total: 100, lados: null, tipoFilas: null, ...h });
const viables = (codigo: string, h: HechosArchivo) => opcionesDeclarables(d(codigo), h).opciones.filter((o) => !o.motivo).map((o) => o.id);
const entrada = (loteId: string | null, contenido: string | null, extra: Record<string, unknown> = {}) =>
  ({ loteId, archivo: `${loteId}.xlsx`, contenido, signoInvertido: false, filas: 1, total: 10, ...extra });

describe("qué módulos lo dicen", () => {
  it("Ingresos, Activos fijos, Cartera y CxP; Inventarios y Nómina no preguntan qué trae el archivo", () => {
    expect(["ING", "AFI", "CAR", "CXP", "INV", "NOM"].map((c) => opcionesQueTrae(d(c)).length)).toEqual([5, 3, 4, 4, 0, 0]);
    expect(["ING", "AFI", "CAR", "CXP", "INV", "NOM"].map((c) => guardaQueTrae(d(c)))).toEqual([true, true, false, false, false, false]);
  });
});

describe("lo guardado por archivo", () => {
  it("cada módulo lee sus contenidos; uno de otro módulo queda sin declarar", () => {
    const json = [entrada("a", "costo"), entrada("b", "facturas")];
    expect(leerQueTrae(AFI, json)!.map((e) => e.contenido)).toEqual(["costo", null]);
    expect(leerQueTrae(ING, json)!.map((e) => e.contenido)).toEqual([null, "facturas"]);
    expect(leerQueTrae(AFI, null)).toBeNull();
  });

  it("dice qué trae y, en Ingresos, qué se hizo con el signo; lo declarado después no lo sabe", () => {
    expect(descripcionQueTrae(ING, { contenido: "notas_credito", signoInvertido: true })).toBe("Notas crédito · venían en positivo, se cambiaron a negativo");
    expect(descripcionQueTrae(AFI, { contenido: "ambos", signoInvertido: false })).toBe("Costo y depreciación");
    expect(descripcionQueTrae(ING, { contenido: "notas_credito", signoInvertido: false, posterior: { por: "Ana", en: "2026-12-03" } }))
      .toBe("Notas crédito · declarado después de cargarlo por Ana");
    expect(descripcionQueTrae(AFI, { contenido: null, signoInvertido: false })).toBeNull();
  });

  it("en ámbar lo que resta; lo que no se declaró no lleva rótulo", () => {
    const de = (codigo: string, contenidos: (string | null)[]) =>
      queTraeDelCargue(d(codigo), { contenidoArchivos: contenidos.map((c, i) => entrada(`l${i}`, c)), formatosCartera: null })
        .map((q) => q.rotulo && [q.rotulo.texto, q.rotulo.resta]);
    expect(de("AFI", ["ambos", "costo", "depreciacion", null])).toEqual([["Costo y depreciación", false], ["Solo costo", false], ["Solo depreciación", true], null]);
    expect(de("ING", ["facturas", "devoluciones"])).toEqual([["Facturas", false], ["Devoluciones", true]]);
  });

  it("Cartera y CxP muestran el tipo con que se leyó; lo declarado después solo cubre lo que falte", () => {
    const formato = { loteId: "a", archivo: "a.xlsx", tipo: "documento", declarado: false, conColumnaTotal: true };
    const q = queTraeDelCargue(CAR, {
      formatosCartera: [formato],
      contenidoArchivos: [entrada("a", "edades", { posterior: { por: null, en: "x" } }), entrada("b", "edades", { posterior: { por: "Ana", en: "x" } })],
    });
    expect(q.map((x) => [x.loteId, x.rotulo?.texto, x.rotulo?.posterior])).toEqual([["a", "Por documento", false], ["b", "Por edades", true]]);
    expect(q[0].rotulo?.detalle).toBe("Tipo de formato según las columnas con que se leyó: cada fila es un documento (factura, nota) del tercero.");
  });
});

describe("declararlo después de cargado", () => {
  it("Activos fijos: no puede chocar con los lados de sus filas", () => {
    const lados = (conCosto: boolean, conDepreciacion: boolean) => hechos({ lados: { conCosto, conDepreciacion } });
    expect(viables("AFI", lados(true, true))).toEqual(["ambos"]);
    expect(viables("AFI", lados(true, false))).toEqual(["ambos", "costo"]);
    expect(viables("AFI", lados(false, true))).toEqual(["depreciacion"]);
    expect([lados(true, true), lados(true, false), lados(false, true), lados(false, false)].map((h) => opcionesDeclarables(AFI, h).sugerida))
      .toEqual(["ambos", "costo", "depreciacion", null]);
    expect(motivoNoDeclarable(AFI, "depreciacion", lados(true, true))).toBe("Sus filas se cargaron como costo. Para que cuente así hay que volver a cargarlo con esa respuesta.");
  });

  it("Ingresos: lo que quedó sumando no se declara como notas crédito, ni al revés", () => {
    expect(viables("ING", hechos({ total: 100 }))).toEqual(["mixto", "facturas", "notas_debito"]);
    expect(viables("ING", hechos({ total: -100 }))).toEqual(["mixto", "facturas", "notas_credito", "devoluciones"]);
    expect(opcionesDeclarables(ING, hechos()).sugerida).toBeNull();
  });

  it("Cartera: el tipo tiene que ser el de sus filas; «por cuenta y NIT» solo si lo son", () => {
    const de = (tipoFilas: HechosArchivo["tipoFilas"]) => viables("CAR", hechos({ tipoFilas }));
    expect(de("documento")).toEqual(["documento"]);
    expect(de("documento_edades")).toEqual(["documento", "documento_edades"]);
    expect(de("edades")).toEqual(["edades"]);
    expect(de("cuenta_tercero")).toEqual(["cuenta_tercero"]);
    expect(opcionesDeclarables(CAR, hechos({ tipoFilas: "edades" })).opciones.map((o) => o.id)).toEqual(["documento", "edades", "documento_edades"]);
  });

  const medido = (loteId: string | null, esAnexo = false): ArchivoMedido => ({ loteId, archivo: `${loteId}.xlsx`, esAnexo, filas: 4, total: 40, hechos: hechos() });
  const posterior = { por: "Ana", en: "2026-12-03T10:00:00Z" };

  it("sin nada guardado queda una entrada por archivo, y solo una declarada", () => {
    const lista = declararQueTrae(null, [medido("a"), medido("b", true)], 0, "costo", posterior);
    expect(lista).toEqual([
      { loteId: "a", archivo: "a.xlsx", contenido: "costo", signoInvertido: false, filas: 4, total: 40, posterior },
      { loteId: "b", archivo: "b.xlsx", contenido: null, signoInvertido: false, filas: 4, total: 40 },
    ]);
    expect(leerQueTrae(AFI, lista)).toEqual(lista);
  });

  it("la entrada «previo» se reemplaza y lo registrado al cargar se conserva", () => {
    const actual = [entrada("a", null, { previo: true }), entrada("b", "depreciacion")];
    expect(declararQueTrae(actual, [medido("a"), medido("b", true)], 0, "costo", posterior)).toEqual([
      { loteId: "a", archivo: "a.xlsx", contenido: "costo", signoInvertido: false, filas: 4, total: 40, posterior },
      entrada("b", "depreciacion"),
    ]);
  });
});
