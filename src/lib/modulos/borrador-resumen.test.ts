import { describe, expect, it } from "vitest";
import { MODULOS_IMPORT } from "./descriptores";
import { COLUMNA_DIFERENCIA, columnasDetalleModulo, conColumnaDiferencia } from "./cartera/columnas-cartera";
import { claveColumna, GRUPO_SIN_CLASIFICAR, grupoDeFila, resumirBorrador, type FilaSlim, type InsumosResumen } from "./borrador-resumen";

const INV = MODULOS_IMPORT.INV;
const COLUMNAS_INV = columnasDetalleModulo(INV, []);

const fila = (filaNum: number, clasificador: string | null, valor: number, extra: Partial<FilaSlim> = {}): FilaSlim => ({
  filaNum,
  clasificador,
  valor,
  tipoFila: extra.tipoFila ?? "movimiento",
  omitida: extra.omitida ?? null,
  motivo: extra.motivo ?? null,
});

const resumir = (filas: FilaSlim[], extra: Partial<InsumosResumen> = {}) =>
  resumirBorrador({
    filas,
    descriptor: INV,
    columnas: COLUMNAS_INV,
    imputablesEnCero: new Set(),
    declaradoPorCuenta: new Map(),
    columnasConDatos: new Set(),
    negativos: [],
    descuadres: [],
    controlesFormato: null,
    ...extra,
  });

describe("control de subtotales del borrador de Nómina", () => {
  const filas = [
    fila(372, "1500", 117_399), fila(373, "1500", 10_379),
    fila(376, "TOTALES", 0, { tipoFila: "total", motivo: "subtotal:rotulo" }),
  ];

  it("el «Total» de un empleado no se compara con su último concepto ni queda como novedad", () => {
    const nom = resumir(filas, { descriptor: MODULOS_IMPORT.NOM, columnas: columnasDetalleModulo(MODULOS_IMPORT.NOM, []) });
    expect(nom.control.grupos).toEqual([]);
    expect(nom.novedades).not.toContain(376);
  });

  it("fuera de Nómina el control no cambia", () => {
    const inv = resumir(filas);
    expect(inv.control.grupos.map((g) => [g.filaSubtotal, g.estado])).toEqual([[376, "descuadre"]]);
    expect(inv.novedades).toContain(376);
  });
});

describe("«Agrupar por» en el borrador de Nómina", () => {
  it("grupoDeFila: el grupo calculado si la fila lo trae; si no, su clasificador", () => {
    expect(grupoDeFila({ clasificador: "1", grupo: "SUELDO BASICO" })).toBe("SUELDO BASICO");
    expect(grupoDeFila({ clasificador: "1", grupo: null })).toBe(GRUPO_SIN_CLASIFICAR);
    expect(grupoDeFila({ clasificador: " 1 " })).toBe("1");
    expect(grupoDeFila({ clasificador: null })).toBe(GRUPO_SIN_CLASIFICAR);
  });

  it("con `grupo` en las filas, los grupos y sus subtotales salen de él; los agrupadores siguen siendo los códigos", () => {
    const r = resumir([
      { ...fila(2, "1", 100), grupo: "51050601" },
      { ...fila(3, "2", 40), grupo: "51050601" },
      { ...fila(4, "15", 30), grupo: "51051501" },
      { ...fila(5, "15", 5), grupo: null },
    ], { descripcionPorGrupo: new Map([["51050601", "SUELDOS"]]) });
    expect(r.grupos.map((g) => [g.clasificador, g.descripcion, g.items, g.subtotal])).toEqual([
      ["51050601", "SUELDOS", 2, 140],
      ["51051501", null, 1, 30],
      [GRUPO_SIN_CLASIFICAR, null, 1, 5],
    ]);
    expect(r.total).toBe(175);
    // La barra «Agrupador» edita el CÓDIGO de la fila: sus opciones siguen siendo los códigos.
    expect(r.agrupadores).toEqual(["1", "15", "2"]);
  });
});

describe("resumirBorrador · lo que la pantalla ve sin recibir las filas", () => {
  it("agrupa por clasificador conservando el orden del archivo, con sus ítems y su subtotal", () => {
    const r = resumir([
      fila(2, "MERCANCÍA", 1000),
      fila(3, "MATERIA PRIMA", 400),
      fila(4, "MERCANCÍA", 600),
      fila(5, null, 50),
    ]);
    expect(r.grupos.map((g) => [g.clasificador, g.filas, g.items, g.subtotal])).toEqual([
      ["MERCANCÍA", 2, 2, 1600],
      ["MATERIA PRIMA", 1, 1, 400],
      [GRUPO_SIN_CLASIFICAR, 1, 1, 50],
    ]);
    expect([r.totalFilas, r.imputables, r.total]).toEqual([4, 4, 2050]);
    expect(r.agrupadores).toEqual(["MATERIA PRIMA", "MERCANCÍA"]);
  });

  it("no cuenta como ítem lo omitido, los totales del archivo ni los renglones en cero", () => {
    const filas = [
      fila(2, "MERCANCÍA", 1000),
      fila(3, "MERCANCÍA", 300, { omitida: true }),
      fila(4, "MERCANCÍA", 1300, { tipoFila: "total", motivo: "subtotal:rotulo" }),
      fila(5, "MERCANCÍA", 0),
    ];
    const r = resumir(filas);
    expect(r.grupos[0]).toMatchObject({ filas: 4, items: 1, subtotal: 1000 });
    expect([r.imputables, r.total]).toEqual([1, 1000]);
    // La fila 5 vale 0 en el total, pero imputa si alguna columna numérica no está en cero:
    // eso lo resuelve la consulta y llega como `imputablesEnCero`.
    const conEnCero = resumir(filas, { imputablesEnCero: new Set([5]) });
    expect(conEnCero.imputables).toBe(2);
    expect(conEnCero.grupos[0].items).toBe(2);
  });

  it("aparta los renglones de estructura y guarda el total que declara cada cuenta", () => {
    const r = resumir(
      [
        fila(2, "1435", 5000, { tipoFila: "agrupadora", motivo: "seccion_cuenta" }),
        fila(3, "1435", 3000),
        fila(4, "1435", 2000),
      ],
      { declaradoPorCuenta: new Map([["1435", 5000]]) },
    );
    expect(r.renglonesEstructura).toBe(1);
    expect(r.grupos[0]).toMatchObject({ clasificador: "1435", filas: 2, estructura: 1, items: 2, subtotal: 5000, declarado: 5000 });
  });

  it("junta las novedades del archivo: negativos, descuadres y la fila que parece el gran total", () => {
    const r = resumir(
      [fila(2, "MERCANCÍA", -30), fila(3, "MERCANCÍA", 200), fila(4, "MERCANCÍA", 300), fila(5, "MERCANCÍA", 470)],
      {
        negativos: [{ filaNum: 2, etiqueta: "Cantidad", valor: -3 }],
        descuadres: [{ filaNum: 4, etiqueta: "Valor total", declarado: 300, esperado: 20 }],
      },
    );
    // La fila 5 vale lo que suman las demás: es el gran total del archivo colado como ítem.
    expect(r.totalizadoras.map((t) => t.filaNum)).toEqual([5]);
    expect(r.novedades).toEqual([2, 4, 5]);
    expect(r.grupos[0].novedades).toBe(3);
    expect([r.negativosFilas, r.descuadresFilas]).toEqual([1, 1]);
  });

  it("el total impreso dos veces es novedad en sus dos filas", () => {
    const r = resumir([fila(2, "VENTAS", 100), fila(3, "VENTAS", 250), fila(4, "VENTAS", 50), fila(5, "VENTAS", 400), fila(6, "VENTAS", 400)]);
    expect(r.totalizadoras.map((t) => [t.filaNum, t.resto, t.repetidas])).toEqual([[5, 400, 2], [6, 400, 2]]);
    expect(r.novedades).toEqual([5, 6]);
  });

  it("un subtotal del archivo que no cuadra con su bloque también es novedad", () => {
    const r = resumir([
      fila(2, "MERCANCÍA", 100),
      fila(3, "MERCANCÍA", 200),
      fila(4, "MERCANCÍA", 999, { tipoFila: "total", motivo: "subtotal:rotulo" }),
    ]);
    expect(r.control.grupos[0]).toMatchObject({ estado: "descuadre" });
    expect(r.novedades).toContain(4);
  });

  it("oculta las columnas que el archivo no trae y nunca la del valor ni la del clasificador", () => {
    const conDatos = new Set(["referencia", "descripcion"]);
    const r = resumir([fila(2, "MERCANCÍA", 100)], { columnasConDatos: conDatos });
    const visibles = r.columnasVisibles.map(claveColumna);
    expect(visibles).toContain(INV.valor);
    expect(visibles).toContain(INV.clasificador);
    expect(visibles).toContain("referencia");
    expect(r.columnasOcultas.map(claveColumna)).toContain("cantidad");
  });

  it("la columna «Diferencia» se ve solo si algún ítem no cuadra con cantidad × valor unitario", () => {
    const columnas = conColumnaDiferencia(INV, COLUMNAS_INV);
    const sinDescuadres = resumir([fila(2, "MERCANCÍA", 100)], { columnas });
    expect(sinDescuadres.columnasVisibles.map((c) => c.nombre)).not.toContain(COLUMNA_DIFERENCIA);
    expect(sinDescuadres.columnasOcultas.map((c) => c.nombre)).toContain(COLUMNA_DIFERENCIA);
    const conDescuadres = resumir([fila(2, "MERCANCÍA", 100)], { columnas, descuadres: [{ filaNum: 2, etiqueta: "Valor total", declarado: 100, esperado: 90 }] });
    const visibles = conDescuadres.columnasVisibles.map((c) => c.nombre);
    expect(visibles[visibles.indexOf(INV.valor) + 1]).toBe(COLUMNA_DIFERENCIA);
  });
});

describe("grupos en cero: nombre del concepto y por qué no suman", () => {
  it("cada grupo lleva su nombre legible cuando el clasificador es un código", () => {
    const r = resumir(
      [fila(2, "9995", 0, { tipoFila: "agrupadora", motivo: "neto" }), fila(3, "1", 500)],
      { descripcionPorGrupo: new Map([["9995", "NETO NOMINA"], ["1", "SALARIO BASICO"]]) },
    );
    expect(r.grupos.map((g) => [g.clasificador, g.descripcion])).toEqual([
      ["9995", "NETO NOMINA"],
      ["1", "SALARIO BASICO"],
    ]);
  });

  it("un grupo sin ítems trae el motivo dominante; uno con ítems no trae ninguno", () => {
    const r = resumir([
      fila(2, "9995", 0, { tipoFila: "agrupadora", motivo: "neto" }),
      fila(3, "9995", 0, { tipoFila: "agrupadora", motivo: "neto" }),
      fila(4, "9995", 0, { tipoFila: "agrupadora", motivo: "pie_repetido" }),
      fila(5, "TOTALES", 0, { tipoFila: "total", motivo: "subtotal:rotulo" }),
      fila(6, "OMITIDO", 300, { omitida: true }),
      fila(7, "CERO", 0),
      fila(8, "MERCANCIA", 900),
      fila(9, "MERCANCIA", 0, { tipoFila: "agrupadora", motivo: "neto" }),
    ]);
    const motivos = Object.fromEntries(r.grupos.map((g) => [g.clasificador, g.motivoSinItems]));
    expect(motivos).toEqual({
      "9995": "neto",
      TOTALES: "subtotal:rotulo",
      OMITIDO: "omitidas",
      CERO: "en_cero",
      MERCANCIA: null,
    });
  });

  it("cada grupo cuenta sus filas omitidas a mano, para decirlo sin abrirlo", () => {
    const r = resumir([
      fila(2, "501", 151600, { omitida: true }),
      fila(3, "501", 86300, { omitida: true }),
      fila(4, "18", 797918),
      fila(5, "18", 1582167, { omitida: true }),
    ]);
    expect(r.grupos.map((g) => [g.clasificador, g.omitidas, g.filas])).toEqual([
      ["501", 2, 2],
      ["18", 1, 2],
    ]);
  });

  it("sin nombres ni filas que sobren, el resumen es el de siempre", () => {
    const r = resumir([fila(2, "MERCANCIA", 100)]);
    expect(r.grupos[0]).toMatchObject({ descripcion: null, motivoSinItems: null, items: 1 });
  });
});

describe("alertas de costo en el borrador de Inventarios", () => {
  it("se resumen por tipo y sus filas entran a las novedades", () => {
    const r = resumir([fila(2, "1435", 0), fila(3, "1435", 1500), fila(4, "1435", 8), fila(5, "1435", 200)], {
      imputablesEnCero: new Set([2]),
      alertasCosto: [
        { tipo: "costo_cero_con_existencias", filaNum: 2, total: 0 },
        { tipo: "sin_existencias_con_costo", filaNum: 3, total: 1500 },
        { tipo: "costo_uno", filaNum: 4, total: 8 },
      ],
    });
    expect(r.alertasCosto?.map((a) => [a.tipo, a.referencias, a.valorTotal])).toEqual([
      ["costo_cero_con_existencias", 1, 0],
      ["sin_existencias_con_costo", 1, 1500],
      ["costo_uno", 1, 8],
    ]);
    expect(r.novedades).toEqual(expect.arrayContaining([2, 3, 4]));
    expect(r.novedades).not.toContain(5);
  });

  it("sin el insumo (módulos que no las calculan) queda en null", () => {
    expect(resumir([fila(2, "1435", 10)]).alertasCosto).toBeNull();
  });
});

describe("sumas por grupo de los demás importes (Activos fijos)", () => {
  const AFI = MODULOS_IMPORT.AFI;
  const importes = new Map([
    [3, { depreciacion: 40, valorNeto: 60 }],
    [4, { depreciacion: 10.005, valorNeto: 89.995 }],
    [5, { depreciacion: 999, valorNeto: 999 }],
    [6, { depreciacion: 5, valorNeto: 15 }],
  ]);
  const filas = [
    fila(3, "15200505", 100), fila(4, "15200505", 100),
    fila(5, "15200505", 999, { omitida: true }),
    fila(6, "15240505", 20),
  ];

  it("cada grupo suma la depreciación y el neto de sus ítems, sin los omitidos", () => {
    const r = resumir(filas, { descriptor: AFI, columnas: columnasDetalleModulo(AFI, []), importesPorFila: importes });
    expect(r.grupos.map((g) => [g.clasificador, g.subtotal, g.sumas])).toEqual([
      ["15200505", 200, { depreciacion: 50.01, valorNeto: 150 }],
      ["15240505", 20, { depreciacion: 5, valorNeto: 15 }],
    ]);
  });

  it("sin el insumo los grupos no traen sumas", () => {
    expect(resumir(filas).grupos.every((g) => Object.keys(g.sumas).length === 0)).toBe(true);
  });
});
