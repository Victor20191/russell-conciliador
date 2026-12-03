import { describe, expect, it } from "vitest";
import { remapFilas } from "./fraccionamiento";
import type { ContenidoArchivoCargue } from "./ingresos/contenido-archivo";
import { contenidosSinArchivo, medirTramos, rangoDeFilas, totalesComprobados, tramosDelCargue, validacionSinArchivo } from "./reparto-archivos";

const fila = (filaNum: number, valor: number) => ({ filaNum, clasificador: null, valor, datos: {} });

/** Un cargue como lo arma la carga: el principal con sus números y los agregados corridos detrás. */
function cargue(principal: number[], ...anexos: number[][]) {
  const detalle = principal.map((v, i) => fila(2 + i * 3, v)); // los números del archivo, con huecos
  for (const valores of anexos) {
    const max = Math.max(...detalle.map((d) => d.filaNum));
    detalle.push(...remapFilas(valores.map((v, i) => fila(i + 2, v)), max).filas as typeof detalle);
  }
  const lineas = anexos.map((valores, i) => ({ items: valores.length, loteId: `l${i + 1}` }));
  return { detalle, anexos: lineas, filas: detalle.length, total: detalle.reduce((s, d) => s + d.valor, 0) };
}

const medir = (c: ReturnType<typeof cargue>) => {
  const tramos = tramosDelCargue(c.filas, "l0", c.anexos)!;
  const medidas = medirTramos(tramos, c.detalle);
  return { tramos, medidas, totales: totalesComprobados(tramos, medidas, c.total) };
};

describe("qué filas son de cada archivo", () => {
  it("el principal y sus agregados, cada uno con su total", () => {
    const { totales } = medir(cargue([100, 200, 300], [-50, -25], [10]));
    expect(totales).toEqual([
      { loteId: "l0", filas: 3, total: 600 },
      { loteId: "l1", filas: 2, total: -75 },
      { loteId: "l2", filas: 1, total: 10 },
    ]);
  });

  it("tras retirar un agregado los demás se siguen repartiendo igual", () => {
    const c = cargue([100, 200], [-50, -25], [10, 20]);
    const { medidas } = medir(c);
    const rango = rangoDeFilas(medidas, 1);
    const detalle = c.detalle.filter((d) => d.filaNum < rango.desde! || d.filaNum > rango.hasta!);
    const sin = { detalle, anexos: [c.anexos[1]], filas: detalle.length, total: detalle.reduce((s, d) => s + d.valor, 0) };
    expect(medir(sin).totales).toEqual([{ loteId: "l0", filas: 2, total: 300 }, { loteId: "l2", filas: 2, total: 30 }]);
  });

  it("tras retirar el principal, el primer agregado ocupa su lugar", () => {
    const c = cargue([100, 200], [-50, -25], [10]);
    const rango = rangoDeFilas(medir(c).medidas, 0);
    expect(rango.desde).toBeNull();
    const detalle = c.detalle.filter((d) => d.filaNum > rango.hasta!);
    const tramos = tramosDelCargue(detalle.length, "l1", [c.anexos[1]])!;
    expect(totalesComprobados(tramos, medirTramos(tramos, detalle), -65)).toEqual([
      { loteId: "l1", filas: 2, total: -75 },
      { loteId: "l2", filas: 1, total: 10 },
    ]);
  });

  it("el rango del archivo incluye lo que no imputa, numerado detrás de sus filas", () => {
    // Principal 2..5 (cabecera de tercero en la 6), agregado 7 y 8 (cabeceras en 9 y 10), agregado 11.
    const imputables = [fila(2, 1), fila(5, 1), fila(7, 1), fila(8, 1), fila(11, 1)];
    const tramos = tramosDelCargue(5, "l0", [{ items: 2, loteId: "l1" }, { items: 1, loteId: "l2" }])!;
    const medidas = medirTramos(tramos, imputables);
    expect(rangoDeFilas(medidas, 0)).toEqual({ desde: null, hasta: 6 });
    expect(rangoDeFilas(medidas, 1)).toEqual({ desde: 7, hasta: 10 });
    expect(rangoDeFilas(medidas, 2)).toEqual({ desde: 11, hasta: null });
  });

  it("si algo no cuadra no se afirma nada", () => {
    const c = cargue([100, 200], [-50, -25]);
    const { tramos, medidas } = medir(c);
    expect(totalesComprobados(tramos, medidas, c.total + 5)).toBeNull();
    expect(totalesComprobados(tramos, [medidas[0], undefined], c.total)).toBeNull();
    // Un agregado con huecos no salió de un solo archivo.
    expect(totalesComprobados(tramos, [medidas[0], { ...medidas[1]!, ultimaFila: medidas[1]!.ultimaFila + 1 }], c.total)).toBeNull();
    expect(tramosDelCargue(2, "l0", [{ items: 2, loteId: "l1" }])).toBeNull();
  });
});

describe("la validación del archivo tras retirar uno", () => {
  it("todos declararon total y cuadraba: se resta lo del retirado", () => {
    expect(validacionSinArchivo({ totalDeclarado: 300, archivosDelCargue: 3, archivosConTotal: 3, total: 300 }, 80))
      .toEqual({ totalDeclarado: 220, archivosDelCargue: 2, archivosConTotal: 2 });
  });
  it("ninguno declaró total: sigue sin total, con un archivo menos", () => {
    expect(validacionSinArchivo({ totalDeclarado: null, archivosDelCargue: 2, archivosConTotal: 0, total: 300 }, 80))
      .toEqual({ totalDeclarado: null, archivosDelCargue: 1, archivosConTotal: 0 });
  });
  it("cobertura parcial, descuadre o cargue anterior: no se puede saber", () => {
    const sinMedir = { totalDeclarado: null, archivosDelCargue: null, archivosConTotal: null };
    expect(validacionSinArchivo({ totalDeclarado: 200, archivosDelCargue: 3, archivosConTotal: 2, total: 300 }, 80)).toEqual(sinMedir);
    expect(validacionSinArchivo({ totalDeclarado: 290, archivosDelCargue: 2, archivosConTotal: 2, total: 300 }, 80)).toEqual(sinMedir);
    expect(validacionSinArchivo({ totalDeclarado: null, archivosDelCargue: null, archivosConTotal: null, total: 300 }, 80)).toEqual(sinMedir);
  });
});

describe("qué trae cada archivo, sin el retirado", () => {
  const entrada = (loteId: string, filas: number, total: number, previo = false): ContenidoArchivoCargue => ({
    loteId, archivo: `${loteId}.xlsx`, contenido: previo ? null : "facturas", signoInvertido: false, filas, total, ...(previo ? { previo: true } : {}),
  });
  it("sale su entrada", () => {
    expect(contenidosSinArchivo([entrada("a", 3, 30), entrada("b", 2, 20)], { loteId: "b", filas: 2, total: 20 })?.map((c) => c.loteId)).toEqual(["a"]);
    expect(contenidosSinArchivo([entrada("a", 3, 30)], { loteId: "a", filas: 3, total: 30 })).toBeNull();
    expect(contenidosSinArchivo(null, { loteId: "a", filas: 3, total: 30 })).toBeNull();
  });
  it("si estaba dentro de lo cargado antes, se le resta a esa entrada", () => {
    const lista = [entrada("a", 5, 50, true), entrada("c", 2, 20)];
    expect(contenidosSinArchivo(lista, { loteId: "b", filas: 2, total: 15 })?.[0]).toMatchObject({ previo: true, filas: 3, total: 35 });
    expect(contenidosSinArchivo(lista, { loteId: "a", filas: 5, total: 50 })?.map((c) => c.loteId)).toEqual(["c"]);
  });
});
