import { describe, expect, test } from "vitest";
import {
  DE_CONTROL,
  FILTROS_VACIOS,
  SIN_CENTRO,
  SIN_GRUPO,
  SIN_RUSSELL,
  filtrarConceptos,
  hayFiltros,
  opcionesFiltros,
  ordenarConceptos,
  siguienteOrden,
  type FilaTablaConcepto,
} from "./tabla-conceptos";

const fila = (codigo: string, extra: Partial<FilaTablaConcepto> = {}): FilaTablaConcepto => ({
  clienteNombre: "KAKARAKA S.A.S.",
  codigo,
  agruparPor: "codigo",
  agrupador: "",
  concepto: "SALARIO BASICO",
  grupo: "Sueldos",
  origen: "manual",
  actualizadoEn: 1,
  cuentas: [{ codigo: "510506", cuentaCliente: "0005060000" }],
  ...extra,
});

const filas = [
  fila("1"),
  fila("1", { agrupador: "10" }),
  fila("10", { concepto: null, grupo: null, origen: "carga_masiva", actualizadoEn: 3 }),
  fila("2", { agrupador: "5", cuentas: [{ codigo: "", cuentaCliente: "0005270000" }] }),
  fila("4", { grupo: "Otros", cuentas: [{ codigo: "", cuentaCliente: "2370050000" }], actualizadoEn: 2 }),
  fila("SALARIO", { agruparPor: "concepto" }),
];

describe("filtrarConceptos", () => {
  test("sin filtros devuelve todo", () => {
    expect(filtrarConceptos(filas, FILTROS_VACIOS)).toHaveLength(filas.length);
    expect(hayFiltros(FILTROS_VACIOS)).toBe(false);
  });

  test("por grupo, sin grupo, centro y «todos los centros»", () => {
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, grupo: "Otros" }).map((f) => f.codigo)).toEqual(["4"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, grupo: SIN_GRUPO }).map((f) => f.codigo)).toEqual(["10"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, centro: "10" })).toHaveLength(1);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, centro: SIN_CENTRO }).map((f) => f.codigo)).toEqual(["1", "10", "4", "SALARIO"]);
  });

  test("por código y por concepto: texto que se busca dentro, sin tildes ni mayúsculas", () => {
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, codigo: "1" }).map((f) => f.codigo)).toEqual(["1", "1", "10"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, codigo: " 10 " }).map((f) => f.codigo)).toEqual(["10"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, concepto: "salario básico" }).map((f) => f.codigo)).toEqual(["1", "1", "2", "4", "SALARIO"]);
    // Sin nombre guardado no coincide; guardado POR NOMBRE, su llave es el nombre.
    const porNombre = [fila("DESCANSO DOMINICAL", { agruparPor: "concepto", concepto: null }), fila("7", { concepto: null })];
    expect(filtrarConceptos(porNombre, { ...FILTROS_VACIOS, concepto: "dominical" }).map((f) => f.codigo)).toEqual(["DESCANSO DOMINICAL"]);
    expect(hayFiltros({ ...FILTROS_VACIOS, concepto: "   " })).toBe(false);
  });

  test("por cuenta Russell, sin Russell y de control; por origen y llave; se combinan", () => {
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, russell: "510506" })).toHaveLength(4);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, russell: SIN_RUSSELL }).map((f) => f.codigo)).toEqual(["2"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, russell: DE_CONTROL }).map((f) => f.codigo)).toEqual(["4"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, origen: "carga_masiva" }).map((f) => f.codigo)).toEqual(["10"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, llave: "concepto" }).map((f) => f.codigo)).toEqual(["SALARIO"]);
    expect(filtrarConceptos(filas, { ...FILTROS_VACIOS, russell: "510506", centro: SIN_CENTRO, grupo: "Sueldos" }).map((f) => f.codigo)).toEqual(["1", "SALARIO"]);
  });
});

test("opcionesFiltros: lo que hay en las filas, ordenado, y si hay vacíos", () => {
  const o = opcionesFiltros(filas);
  expect(o.codigos).toEqual(["1", "2", "4", "10", "SALARIO"]);
  expect(o.conceptos).toEqual(["SALARIO BASICO"]);
  expect(o.grupos).toEqual(["Otros", "Sueldos"]);
  expect(o.centros).toEqual(["5", "10"]); // orden numérico
  expect(o.russell).toEqual(["510506"]);
  expect(o).toMatchObject({ sinGrupo: true, sinCentro: true, sinRussell: true, control: true });
  expect(o.origenes).toEqual(["carga_masiva", "manual"]);
  expect(o.llaves).toEqual(["codigo", "concepto"]);
});

describe("ordenarConceptos", () => {
  test("código en orden numérico, ascendente y descendente", () => {
    const soloCodigo = filas.filter((f) => f.agruparPor === "codigo" && !f.agrupador);
    expect(ordenarConceptos(soloCodigo, { columna: "codigo", dir: "asc" }).map((f) => f.codigo)).toEqual(["1", "4", "10"]);
    expect(ordenarConceptos(soloCodigo, { columna: "codigo", dir: "desc" }).map((f) => f.codigo)).toEqual(["10", "4", "1"]);
  });

  test("los vacíos van al final en los dos sentidos y los empates conservan el orden", () => {
    const asc = ordenarConceptos(filas, { columna: "grupo", dir: "asc" }).map((f) => f.codigo);
    const desc = ordenarConceptos(filas, { columna: "grupo", dir: "desc" }).map((f) => f.codigo);
    expect(asc).toEqual(["4", "1", "1", "2", "SALARIO", "10"]);
    expect(desc).toEqual(["1", "1", "2", "SALARIO", "4", "10"]);
  });

  test("cuenta del cliente y cuenta Russell se ordenan por separado; sin la cuenta, al final", () => {
    const cuentas = [
      fila("A", { cuentas: [{ codigo: "720506", cuentaCliente: "" }] }), // asignada directo a Russell
      fila("B", { cuentas: [{ codigo: "", cuentaCliente: "0005270000" }] }), // sin Russell
      fila("C", { cuentas: [{ codigo: "510506", cuentaCliente: "51050601" }] }),
    ];
    expect(ordenarConceptos(cuentas, { columna: "cuentaCliente", dir: "asc" }).map((f) => f.codigo)).toEqual(["B", "C", "A"]);
    expect(ordenarConceptos(cuentas, { columna: "russell", dir: "asc" }).map((f) => f.codigo)).toEqual(["C", "A", "B"]);
    expect(ordenarConceptos(cuentas, { columna: "russell", dir: "desc" }).map((f) => f.codigo)).toEqual(["A", "C", "B"]);
  });

  test("por fecha y por origen con su etiqueta; sin orden devuelve la misma lista", () => {
    expect(ordenarConceptos(filas, { columna: "actualizado", dir: "desc" })[0].codigo).toBe("10");
    const etiqueta = (o: string) => (o === "manual" ? "Manual" : "Carga masiva");
    expect(ordenarConceptos(filas, { columna: "origen", dir: "asc" }, etiqueta)[0].codigo).toBe("10");
    expect(ordenarConceptos(filas, null)).toBe(filas);
  });
});

test("siguienteOrden: ascendente, descendente y vuelta al orden original", () => {
  const a = siguienteOrden(null, "codigo");
  expect(a).toEqual({ columna: "codigo", dir: "asc" });
  const b = siguienteOrden(a, "codigo");
  expect(b).toEqual({ columna: "codigo", dir: "desc" });
  expect(siguienteOrden(b, "codigo")).toBeNull();
  expect(siguienteOrden(b, "grupo")).toEqual({ columna: "grupo", dir: "asc" });
});
