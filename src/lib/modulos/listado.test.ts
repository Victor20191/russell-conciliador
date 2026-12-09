import { describe, expect, it } from "vitest";
import {
  coincideBusquedaModulo,
  contarPeriodosPorEstado,
  direccionInicialColumnaModulo,
  ESTADOS_PERIODO_MODULO,
  estadoPeriodoModulo,
  filtrarGruposCargaModulo,
  filtrarGruposPorEstado,
  ordenarFilasModulo,
  type FilaListadoModulo,
} from "./listado";

const fila = (parcial: Partial<FilaListadoModulo> = {}): FilaListadoModulo => ({
  archivoNombre: "Inventario MARZO.xlsx",
  clienteNombre: "GRUPO LA CONGREGACIÓN S.A.S.",
  clienteNit: "900368731-2",
  periodo: "2026-03",
  version: 1,
  filas: 120,
  total: 5_000_000,
  ordenFecha: "2026-03-15T10:00:00.000Z",
  ...parcial,
});

describe("coincideBusquedaModulo", () => {
  it("sin término devuelve todas", () => {
    expect(coincideBusquedaModulo(fila(), "")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "   ")).toBe(true);
  });

  it("busca por razón social sin acentos ni mayúsculas", () => {
    expect(coincideBusquedaModulo(fila(), "congregacion")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "GRUPO LA")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "inexistente")).toBe(false);
  });

  it("busca por archivo y por período", () => {
    expect(coincideBusquedaModulo(fila(), "marzo")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "2026-03")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "2026-04")).toBe(false);
  });

  it("busca por NIT con o sin dígito de verificación y con puntos", () => {
    expect(coincideBusquedaModulo(fila(), "900368731")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "900.368.731-2")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "811911909")).toBe(false);
  });

  it("tolera fila sin archivo, sin NIT y sin período", () => {
    const sinDatos = fila({ archivoNombre: null, clienteNit: null, periodo: null });
    expect(coincideBusquedaModulo(sinDatos, "")).toBe(true);
    expect(coincideBusquedaModulo(sinDatos, "marzo")).toBe(false);
    expect(coincideBusquedaModulo(sinDatos, "congregacion")).toBe(true);
  });

  it("busca por el N.º del borrador, con o sin «#» o «N.º»", () => {
    const borrador = fila({ numero: 303 });
    for (const termino of ["303", "#303", "N.º 303", "nº303", "No. 303", "n° 303"]) {
      expect(coincideBusquedaModulo(borrador, termino)).toBe(true);
    }
    expect(coincideBusquedaModulo(fila({ numero: 302 }), "303")).toBe(false);
    expect(coincideBusquedaModulo(fila({ numero: 3030 }), "N.º 303")).toBe(false);
  });

  it("un número que no es el N.º sigue buscando en NIT, archivo y período", () => {
    expect(coincideBusquedaModulo(fila({ numero: 12 }), "900368731")).toBe(true);
    expect(coincideBusquedaModulo(fila({ numero: 12 }), "2026")).toBe(true);
    expect(coincideBusquedaModulo(fila(), "303")).toBe(false);
  });
});

describe("ordenarFilasModulo", () => {
  const a = fila({ archivoNombre: "A.xlsx", clienteNombre: "Alfa", total: 10, filas: 3, version: 1, periodo: "2026-01", ordenFecha: "2026-01-10T00:00:00.000Z" });
  const b = fila({ archivoNombre: "B.xlsx", clienteNombre: "Beta", total: 30, filas: 1, version: 3, periodo: "2026-03", ordenFecha: "2026-03-10T00:00:00.000Z" });
  const c = fila({ archivoNombre: "C.xlsx", clienteNombre: "Cetro", total: 20, filas: 2, version: 2, periodo: "2026-02", ordenFecha: "2026-02-10T00:00:00.000Z" });
  const rows = [b, a, c];

  it("ordena por texto ascendente y descendente", () => {
    expect(ordenarFilasModulo(rows, "archivo", "asc").map((r) => r.archivoNombre)).toEqual(["A.xlsx", "B.xlsx", "C.xlsx"]);
    expect(ordenarFilasModulo(rows, "cliente", "desc").map((r) => r.clienteNombre)).toEqual(["Cetro", "Beta", "Alfa"]);
    expect(ordenarFilasModulo(rows, "periodo", "asc").map((r) => r.periodo)).toEqual(["2026-01", "2026-02", "2026-03"]);
  });

  it("ordena numéricamente por filas, total y versión", () => {
    expect(ordenarFilasModulo(rows, "total", "desc").map((r) => r.total)).toEqual([30, 20, 10]);
    expect(ordenarFilasModulo(rows, "filas", "asc").map((r) => r.filas)).toEqual([1, 2, 3]);
    expect(ordenarFilasModulo(rows, "version", "desc").map((r) => r.version)).toEqual([3, 2, 1]);
  });

  it("ordena por N.º del borrador", () => {
    const conNumero = [fila({ archivoNombre: "X", numero: 303 }), fila({ archivoNombre: "Y", numero: 97 }), fila({ archivoNombre: "Z", numero: 302 })];
    expect(ordenarFilasModulo(conNumero, "numero", "desc").map((r) => r.numero)).toEqual([303, 302, 97]);
    expect(ordenarFilasModulo(conNumero, "numero", "asc").map((r) => r.numero)).toEqual([97, 302, 303]);
    expect(direccionInicialColumnaModulo("numero")).toBe("desc");
  });

  it("ordena por fecha y deja al final las filas sin fecha al ordenar descendente", () => {
    const sinFecha = fila({ archivoNombre: "D.xlsx", ordenFecha: null });
    expect(ordenarFilasModulo([...rows, sinFecha], "fecha", "desc").map((r) => r.archivoNombre)).toEqual([
      "B.xlsx",
      "C.xlsx",
      "A.xlsx",
      "D.xlsx",
    ]);
  });

  it("no muta el arreglo original", () => {
    const original = [...rows];
    ordenarFilasModulo(rows, "total", "asc");
    expect(rows).toEqual(original);
  });

  it("desempata por fecha reciente y luego por archivo", () => {
    const uno = fila({ archivoNombre: "Z.xlsx", total: 5, ordenFecha: "2026-05-01T00:00:00.000Z" });
    const dos = fila({ archivoNombre: "Y.xlsx", total: 5, ordenFecha: "2026-06-01T00:00:00.000Z" });
    expect(ordenarFilasModulo([uno, dos], "total", "asc").map((r) => r.archivoNombre)).toEqual(["Y.xlsx", "Z.xlsx"]);
  });
});

describe("direccionInicialColumnaModulo", () => {
  it("texto arranca A→Z y números/fechas de mayor a menor", () => {
    expect(direccionInicialColumnaModulo("archivo")).toBe("asc");
    expect(direccionInicialColumnaModulo("cliente")).toBe("asc");
    expect(direccionInicialColumnaModulo("periodo")).toBe("asc");
    expect(direccionInicialColumnaModulo("filas")).toBe("desc");
    expect(direccionInicialColumnaModulo("total")).toBe("desc");
    expect(direccionInicialColumnaModulo("version")).toBe("desc");
    expect(direccionInicialColumnaModulo("fecha")).toBe("desc");
  });
});

describe("filtrarGruposCargaModulo", () => {
  const grupos = [
    {
      clienteNombre: "GRUPO LA CONGREGACIÓN S.A.S.",
      clienteNit: "900368731-2",
      periodos: [
        { periodo: "2026-03", archivoNombre: "Inventario MARZO.xlsx" },
        { periodo: "2026-04", archivoNombre: "Inventario ABRIL.xlsx" },
      ],
    },
    {
      clienteNombre: "QUIFARMA S.A.S.",
      clienteNit: "890938300",
      periodos: [{ periodo: "2026-03", archivoNombre: "Existencias.xlsx" }],
    },
  ];

  it("sin término devuelve todos los grupos intactos", () => {
    expect(filtrarGruposCargaModulo(grupos, "  ")).toEqual(grupos);
  });

  it("conserva la tarjeta completa cuando el término identifica al cliente", () => {
    const r = filtrarGruposCargaModulo(grupos, "congregacion");
    expect(r).toHaveLength(1);
    expect(r[0].periodos).toHaveLength(2);
  });

  it("encuentra al cliente por NIT con o sin dígito de verificación", () => {
    expect(filtrarGruposCargaModulo(grupos, "900368731").map((g) => g.clienteNit)).toEqual(["900368731-2"]);
    expect(filtrarGruposCargaModulo(grupos, "900368731-2").map((g) => g.clienteNit)).toEqual(["900368731-2"]);
  });

  it("deja solo los períodos que coinciden y descarta la tarjeta sin coincidencias", () => {
    const r = filtrarGruposCargaModulo(grupos, "ABRIL");
    expect(r).toHaveLength(1);
    expect(r[0].periodos.map((p) => p.periodo)).toEqual(["2026-04"]);
  });

  it("filtra por período en todos los clientes que lo tengan", () => {
    const r = filtrarGruposCargaModulo(grupos, "2026-03");
    expect(r).toHaveLength(2);
    expect(r.flatMap((g) => g.periodos.map((p) => p.periodo))).toEqual(["2026-03", "2026-03"]);
  });

  it("no muta el grupo original al recortar sus períodos", () => {
    filtrarGruposCargaModulo(grupos, "ABRIL");
    expect(grupos[0].periodos).toHaveLength(2);
  });
});

describe("estado del período en el listado de cargados", () => {
  const cierre = { cerradoPor: "Ana" };
  const periodo = (p: string, estado: { conciliacionCerrada?: object | null; estaCongelado?: boolean; esOficial?: boolean }) => ({
    periodo: p,
    conciliacionCerrada: estado.conciliacionCerrada ?? null,
    estaCongelado: estado.estaCongelado ?? false,
    esOficial: estado.esOficial ?? false,
  });
  const grupos = [
    { clienteNombre: "A", periodos: [periodo("2026-01", { esOficial: true }), periodo("2026-02", { conciliacionCerrada: cierre, esOficial: true })] },
    { clienteNombre: "B", periodos: [periodo("2026-01", { estaCongelado: true, esOficial: true })] },
    { clienteNombre: "C", periodos: [periodo("2026-01", {})] },
  ];

  it("solo hay dos estados: cerrado si la conciliación está en firme y, si no, vigente", () => {
    expect(ESTADOS_PERIODO_MODULO.map((e) => e.etiqueta)).toEqual(["Vigente", "Cerrado"]);
    expect(estadoPeriodoModulo(periodo("x", { conciliacionCerrada: cierre, estaCongelado: true, esOficial: true }))).toBe("cerrado");
    expect(estadoPeriodoModulo(periodo("x", { esOficial: true }))).toBe("vigente");
    // Ni el congelado (ningún cargue de módulo se congela) ni una versión no oficial son otro estado.
    expect(estadoPeriodoModulo(periodo("x", { estaCongelado: true, esOficial: true }))).toBe("vigente");
    expect(estadoPeriodoModulo(periodo("x", {}))).toBe("vigente");
  });

  it("cuenta los períodos de cada estado", () => {
    expect(contarPeriodosPorEstado(grupos)).toEqual({ vigente: 3, cerrado: 1 });
  });

  it("sin estado devuelve todo; con estado deja solo esos períodos y descarta la tarjeta vacía", () => {
    expect(filtrarGruposPorEstado(grupos, null)).toEqual(grupos);
    const cerrados = filtrarGruposPorEstado(grupos, "cerrado");
    expect(cerrados.map((g) => g.clienteNombre)).toEqual(["A"]);
    expect(cerrados[0].periodos.map((p) => p.periodo)).toEqual(["2026-02"]);
    expect(grupos[0].periodos).toHaveLength(2);
  });
});

describe("filtros por año y corte del listado de cargues", async () => {
  const { etiquetaCortePeriodoModulo, filtrarGruposPorPeriodo, opcionesPeriodoModulo, SIN_FILTRO_PERIODO_MODULO } = await import("./listado");
  const grupos = [
    { cliente: "A", periodos: [{ periodo: "2026-09" }, { periodo: "2026-02" }, { periodo: "2025-12" }] },
    { cliente: "B", periodos: [{ periodo: "2026-09" }] },
    { cliente: "C", periodos: [{ periodo: "2025-12" }] },
  ];

  it("el corte de un período es el último día de su mes", () => {
    expect(etiquetaCortePeriodoModulo("2026-09")).toBe("30 Septiembre 2026");
    expect(etiquetaCortePeriodoModulo("2026-02")).toBe("28 Febrero 2026");
    expect(etiquetaCortePeriodoModulo("2024-02")).toBe("29 Febrero 2024");
    expect(etiquetaCortePeriodoModulo("otro")).toBe("otro");
  });

  it("sin filtros no quita nada", () => {
    expect(filtrarGruposPorPeriodo(grupos, SIN_FILTRO_PERIODO_MODULO)).toEqual(grupos);
  });

  it("por año deja los períodos de ese año y quita los clientes sin ninguno", () => {
    expect(filtrarGruposPorPeriodo(grupos, { anio: "2025", periodo: null })).toEqual([
      { cliente: "A", periodos: [{ periodo: "2025-12" }] },
      { cliente: "C", periodos: [{ periodo: "2025-12" }] },
    ]);
  });

  it("por corte deja solo ese período", () => {
    expect(filtrarGruposPorPeriodo(grupos, { anio: null, periodo: "2026-09" }).map((g) => g.cliente)).toEqual(["A", "B"]);
  });

  it("ofrece años y cortes del más reciente al más antiguo, y los cortes del año elegido", () => {
    expect(opcionesPeriodoModulo(grupos, null)).toEqual({
      anios: ["2026", "2025"],
      cortes: [
        { valor: "2026-09", etiqueta: "30 Septiembre 2026" },
        { valor: "2026-02", etiqueta: "28 Febrero 2026" },
        { valor: "2025-12", etiqueta: "31 Diciembre 2025" },
      ],
    });
    expect(opcionesPeriodoModulo(grupos, "2025").cortes).toEqual([{ valor: "2025-12", etiqueta: "31 Diciembre 2025" }]);
  });
});
