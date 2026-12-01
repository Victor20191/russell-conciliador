import { describe, expect, it } from "vitest";
import { capasPorConcepto, conceptosConCapasMezcladas, llaveConceptoCapa, memoriaEfectiva } from "./memoria-capas";

it("conceptosConCapasMezcladas: solo los conceptos con filas de carga masiva y manuales en el mismo centro", () => {
  const f = (clasificador: string, origen: string, cuenta6: string, agrupador = "") => ({
    clienteId: 7, agruparPor: "codigo", clasificador, agrupador, origen, cuenta4: cuenta6.slice(0, 4), cuenta6, cuentaCliente: "",
  });
  const r = conceptosConCapasMezcladas([
    f("1", "carga_masiva", "510506"),
    f("1", "archivo", "720506"), // mezclado: cambia de 510506+720506 a solo 720506
    f("2", "carga_masiva", "510527"),
    f("3", "manual", "510536"),
    f("4", "carga_masiva", "510506"),
    f("4", "manual", "510506", "MOD"), // otro centro: no se mezcla
  ]);
  expect(r.map((x) => ({ c: x.clasificador, antes: x.antes, despues: x.despues }))).toEqual([{ c: "1", antes: ["510506", "720506"], despues: ["720506"] }]);
});

const fila = (clasificador: string, capa: string | undefined, cuenta6: string, extra: { agrupador?: string; agruparPor?: string } = {}) => ({
  clasificador,
  agrupador: extra.agrupador ?? "",
  agruparPor: extra.agruparPor ?? "codigo",
  capa,
  cuenta6,
});

describe("memoriaEfectiva", () => {
  it("sin capa manual rige el catálogo; con ella, solo la manual", () => {
    const filas = [
      fila("1", "catalogo", "510506"),
      fila("1", "catalogo", "520506"),
      fila("1", "manual", "720506"), // corregido a mano: tapa al catálogo
      fila("2", "catalogo", "510527"), // solo catálogo
      fila("3", "manual", "510536"), // solo manual
    ];
    const { filas: rigen, catalogoDebajo } = memoriaEfectiva(filas);
    expect(rigen.map((f) => `${f.clasificador}:${f.cuenta6}`)).toEqual(["1:720506", "2:510527", "3:510536"]);
    expect([...catalogoDebajo]).toEqual([llaveConceptoCapa({ clasificador: "1", agrupador: "", agruparPor: "codigo" })]);
  });

  it("el concepto es código + centro + dimensión: otro centro u otra dimensión no se tapan", () => {
    const filas = [
      fila("1", "catalogo", "510506"),
      fila("1", "manual", "720506", { agrupador: "MOD" }),
      fila("1", "catalogo", "520506", { agruparPor: "concepto" }),
    ];
    expect(memoriaEfectiva(filas).filas).toHaveLength(3);
    expect(memoriaEfectiva(filas).catalogoDebajo.size).toBe(0);
  });

  it("quitar la capa manual devuelve el catálogo; los demás módulos (sin capa) no cambian", () => {
    const soloCatalogo = [fila("1", "catalogo", "510506")];
    expect(memoriaEfectiva(soloCatalogo).filas).toEqual(soloCatalogo);
    const otroModulo = [fila("MERCANCIA", undefined, ""), fila("MERCANCIA", null as unknown as undefined, "")];
    expect(memoriaEfectiva(otroModulo).filas).toEqual(otroModulo);
  });
});

it("capasPorConcepto: qué capas tiene cada concepto", () => {
  const m = capasPorConcepto([fila("1", "catalogo", "510506"), fila("1", "manual", "720506"), fila("2", "catalogo", "510527")]);
  expect(m.get(llaveConceptoCapa({ clasificador: "1", agrupador: "", agruparPor: "codigo" }))).toEqual({ catalogo: true, manual: true });
  expect(m.get(llaveConceptoCapa({ clasificador: "2", agrupador: "", agruparPor: "codigo" }))).toEqual({ catalogo: true, manual: false });
});
