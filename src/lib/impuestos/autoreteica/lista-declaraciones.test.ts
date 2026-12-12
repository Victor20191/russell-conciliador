import { describe, expect, it } from "vitest";
import {
  FILTROS_LISTA_VACIOS,
  filtrarDeclaracionesIca,
  hayFiltrosIca,
  opcionesFiltrosIca,
  ordenarDeclaracionesIca,
  separarEscogidasIca,
  SIN_PERIODO,
  type FilaListaIca,
} from "./lista-declaraciones";

type Fila = FilaListaIca & { id: number };

const bloquea = { nivel: "bloquea" };
const aviso = { nivel: "informativa" };

const fila = (id: number, extra: Partial<Fila>): Fila => ({
  id,
  municipioId: 1,
  municipio: "Cúcuta",
  mesFinal: 2,
  periodo: "Bimestre 01 · Enero-Febrero",
  tipo: "Inicial",
  numero: null,
  nombreArchivo: `archivo-${id}.pdf`,
  clase: "Solo autorretención",
  controles: [],
  ...extra,
});

const FILAS: Fila[] = [
  fila(1, { mesFinal: 10, periodo: "Bimestre 05 · Septiembre-Octubre", numero: "043525", controles: [bloquea, aviso] }),
  fila(2, { mesFinal: 8, periodo: "Bimestre 04 · Julio-Agosto", tipo: "Corrección", numero: "042679", controles: [bloquea] }),
  fila(3, { municipioId: 2, municipio: "Apartadó", mesFinal: 4, periodo: "Bimestre 02 · Marzo-Abril", clase: "Retención y autorretención", controles: [aviso, aviso] }),
  fila(4, { municipioId: 2, municipio: "Apartadó", mesFinal: null, periodo: null, clase: "Retención y autorretención", nombreArchivo: "Apartado B1 Declaración.pdf" }),
];

const ids = (filas: Fila[]) => filas.map((f) => f.id);
const filtrar = (cambios: Partial<typeof FILTROS_LISTA_VACIOS>) => ids(filtrarDeclaracionesIca(FILAS, { ...FILTROS_LISTA_VACIOS, ...cambios }));

describe("filtrarDeclaracionesIca", () => {
  it("sin filtros deja todas, en su orden", () => {
    expect(filtrar({})).toEqual([1, 2, 3, 4]);
    expect(hayFiltrosIca(FILTROS_LISTA_VACIOS)).toBe(false);
    expect(hayFiltrosIca({ ...FILTROS_LISTA_VACIOS, texto: "x" })).toBe(true);
  });

  it("busca sin tildes ni mayúsculas en municipio, período, número y archivo", () => {
    expect(filtrar({ texto: "cucuta" })).toEqual([1, 2]);
    expect(filtrar({ texto: "APARTADO" })).toEqual([3, 4]);
    expect(filtrar({ texto: "0426" })).toEqual([2]);
    expect(filtrar({ texto: "julio" })).toEqual([2]);
    expect(filtrar({ texto: "declaracion" })).toEqual([4]);
  });

  it("cada palabra se busca por separado y todas deben estar", () => {
    expect(filtrar({ texto: "cucuta 0426" })).toEqual([2]);
    expect(filtrar({ texto: "  apartado   marzo " })).toEqual([3]);
    expect(filtrar({ texto: "cucuta marzo" })).toEqual([]);
  });

  it("filtra por municipio, período, tipo y clase", () => {
    expect(filtrar({ municipio: "2" })).toEqual([3, 4]);
    expect(filtrar({ periodo: "Bimestre 04 · Julio-Agosto" })).toEqual([2]);
    expect(filtrar({ periodo: SIN_PERIODO })).toEqual([4]);
    expect(filtrar({ tipo: "Corrección" })).toEqual([2]);
    expect(filtrar({ clase: "Retención y autorretención" })).toEqual([3, 4]);
  });

  it("filtra por controles: lo que impide confirmar, las listas, los avisos y las limpias", () => {
    expect(filtrar({ controles: "impiden" })).toEqual([1, 2]);
    expect(filtrar({ controles: "listas" })).toEqual([3, 4]);
    expect(filtrar({ controles: "con_avisos" })).toEqual([1, 3]);
    expect(filtrar({ controles: "sin_observaciones" })).toEqual([4]);
  });

  it("los filtros se suman", () => {
    expect(filtrar({ municipio: "1", controles: "con_avisos" })).toEqual([1]);
  });
});

describe("ordenarDeclaracionesIca", () => {
  it("el período se ordena por su mes final, con el que no tiene al final en las dos direcciones", () => {
    expect(ids(ordenarDeclaracionesIca(FILAS, { columna: "periodo", direccion: "asc" }))).toEqual([3, 2, 1, 4]);
    expect(ids(ordenarDeclaracionesIca(FILAS, { columna: "periodo", direccion: "desc" }))).toEqual([1, 2, 3, 4]);
  });

  it("el municipio, alfabético en español; los empates conservan su orden", () => {
    expect(ids(ordenarDeclaracionesIca(FILAS, { columna: "municipio", direccion: "asc" }))).toEqual([3, 4, 1, 2]);
  });

  it("los controles: primero lo que impide confirmar, luego los avisos", () => {
    expect(ids(ordenarDeclaracionesIca(FILAS, { columna: "controles", direccion: "desc" }))).toEqual([1, 2, 3, 4]);
  });

  it("el total a pagar, como número", () => {
    const confirmadas = [fila(1, { totalAPagar: "900.00" }), fila(2, { totalAPagar: "10000.00" }), fila(3, { totalAPagar: null })];
    expect(ids(ordenarDeclaracionesIca(confirmadas, { columna: "total", direccion: "desc" }))).toEqual([2, 1, 3]);
  });

  it("sin orden, las deja como llegaron", () => {
    expect(ids(ordenarDeclaracionesIca(FILAS, null))).toEqual([1, 2, 3, 4]);
  });
});

describe("separarEscogidasIca", () => {
  it("desde la lista solo se confirman las que no tienen nada; con un aviso ya van a «Revisar»", () => {
    const filas = [fila(1, {}), fila(2, { controles: [aviso] }), fila(3, { controles: [bloquea, aviso] }), fila(4, { controles: [] })];
    const { confirmables, aRevisar } = separarEscogidasIca(filas);
    expect(confirmables.map((f) => f.id)).toEqual([1, 4]);
    expect(aRevisar.map((f) => f.id)).toEqual([2, 3]);
  });
});

describe("opcionesFiltrosIca", () => {
  it("solo trae lo que hay: períodos por mes final y «Sin período» al final", () => {
    const o = opcionesFiltrosIca(FILAS);
    expect(o.municipios).toEqual([{ value: "2", label: "Apartadó" }, { value: "1", label: "Cúcuta" }]);
    expect(o.periodos.map((p) => p.label)).toEqual(["Bimestre 02 · Marzo-Abril", "Bimestre 04 · Julio-Agosto", "Bimestre 05 · Septiembre-Octubre", "Sin período"]);
    expect(o.tipos.map((t) => t.value)).toEqual(["Corrección", "Inicial"]);
    expect(o.clases.map((c) => c.value)).toEqual(["Retención y autorretención", "Solo autorretención"]);
  });
});
