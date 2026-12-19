import { describe, expect, it } from "vitest";
import {
  agregarFilaAuxiliarIca,
  avisosAuxiliarIca,
  cerrarAgregadoIca,
  codigoCuentaIca,
  filaEncabezadoAuxiliarIca,
  filasSumadasIca,
  MapeoAuxiliarIcaSchema,
  mapeoRecordadoIca,
  mesDeCeldaIca,
  nuevoAgregadoIca,
  sugerirMapeoAuxiliarIca,
  textoUbicacionIca,
  titulosDelMapeoIca,
} from "./auxiliar-ingresos";
import { mesesSinAuxiliarIca, problemaMapeoAuxiliarIca, problemaRangoAuxiliarIca, textoRangoMesesIca, type MapeoAuxiliarIca } from "./auxiliar-mapeo";

// Los títulos son los de los dos formatos que entregan los clientes; las cifras son inventadas.
const RESUMEN_CON_CIUDAD = ["CONCATENAR", "Cod Centro", "Descrp Centro", "Codigo CB", "Descrip CB", "Ciudad", "Nit ciudad", "COD TERCERO", "CECO", "Cod cta mayor", "Desc cta mayor", "Neto", "Tarifa ICA"];
const MOVIMIENTOS_CON_CENTRO = ["Comprobante", "Nombre", "Documento", "Cuenta", "Nombre Cuenta", "Fecha", "Detalle", "NIT", "Nombre NIT", "Centro de Costos", "Valor Débito", "Valor Crédito", "Valor Base"];

/** Como entrega las filas `exceljs`: la columna 1 en la posición 1. */
const fila = (...celdas: unknown[]) => [undefined, ...celdas];

function leer(mapeo: MapeoAuxiliarIca, filas: unknown[][], anio = 2026) {
  const agregado = nuevoAgregadoIca(anio);
  filas.forEach((f, i) => agregarFilaAuxiliarIca(agregado, f, mapeo, i + 2));
  return { agregado, leido: cerrarAgregadoIca(agregado, mapeo.modo) };
}

const mapeo = (m: Partial<MapeoAuxiliarIca>): MapeoAuxiliarIca => ({
  hoja: "Hoja1", filaEncabezado: 1, cuenta: 1, nombreCuenta: 0, municipio: 0, centro: 2, nombreCentro: 0, fecha: 0, modo: "importe", debito: 0, credito: 0, importe: 3, ...m,
});

describe("sugerirMapeoAuxiliarIca", () => {
  it("reconoce el resumen con ciudad y valor neto", () => {
    const m = sugerirMapeoAuxiliarIca(RESUMEN_CON_CIUDAD, "Plantilla", 1);
    expect(m).toMatchObject({ cuenta: 10, nombreCuenta: 11, municipio: 6, centro: 2, nombreCentro: 3, fecha: 0, modo: "importe", importe: 12 });
    expect(problemaMapeoAuxiliarIca(m)).toBeNull();
  });

  it("reconoce los movimientos con centro, fecha, débito y crédito", () => {
    const m = sugerirMapeoAuxiliarIca(MOVIMIENTOS_CON_CENTRO, "Consolidado", 3);
    expect(m).toMatchObject({ cuenta: 4, nombreCuenta: 5, municipio: 0, centro: 10, fecha: 6, modo: "debito_credito", debito: 11, credito: 12, importe: 0 });
    expect(problemaMapeoAuxiliarIca(m)).toBeNull();
  });

  it("el NIT o el código de la ciudad no es la ciudad", () => {
    expect(sugerirMapeoAuxiliarIca(["Cuenta", "Nit ciudad", "Cod municipio", "Valor"], "H", 1).municipio).toBe(0);
  });
});

describe("problemaMapeoAuxiliarIca", () => {
  it("pide la cuenta, los valores y el municipio o el centro, sin repetir columna", () => {
    expect(problemaMapeoAuxiliarIca(mapeo({ cuenta: 0 }))).toContain("cuenta");
    expect(problemaMapeoAuxiliarIca(mapeo({ importe: 0 }))).toContain("valor neto");
    expect(problemaMapeoAuxiliarIca(mapeo({ modo: "debito_credito", debito: 4 }))).toContain("crédito");
    expect(problemaMapeoAuxiliarIca(mapeo({ centro: 0 }))).toContain("municipio");
    expect(problemaMapeoAuxiliarIca(mapeo({ centro: 1 }))).toContain("dos papeles");
    expect(MapeoAuxiliarIcaSchema.safeParse(mapeo({ centro: 0 })).success).toBe(false);
    expect(MapeoAuxiliarIcaSchema.safeParse(mapeo({})).success).toBe(true);
  });
});

describe("filaEncabezadoAuxiliarIca", () => {
  it("salta los títulos y los parámetros que el ERP escribe arriba", () => {
    expect(filaEncabezadoAuxiliarIca([["EMPRESA S.A.S."], [], ["Cuenta de mayor", "4*"], ["Centro", "Cuenta de mayor", "Saldo debe", "Saldo haber", "NETO"], ["1000", "41351501", "0", "5", "-5"]])).toBe(4);
    expect(filaEncabezadoAuxiliarIca([["a", "b"]])).toBe(1);
  });
});

describe("mapeoRecordadoIca", () => {
  const guardado = { modo: "importe" as const, titulos: titulosDelMapeoIca(sugerirMapeoAuxiliarIca(RESUMEN_CON_CIUDAD, "Plantilla", 1), RESUMEN_CON_CIUDAD) };

  it("ubica las columnas del último archivo por su título aunque cambien de lugar", () => {
    const movidas = ["Ciudad", "NETO", "Cod Cta Mayor", "Desc cta mayor", "Cod Centro", "Descrp Centro"];
    expect(mapeoRecordadoIca(movidas, "Nov", 2, guardado)).toMatchObject({ hoja: "Nov", filaEncabezado: 2, municipio: 1, importe: 2, cuenta: 3, nombreCuenta: 4, centro: 5, nombreCentro: 6 });
  });

  it("si falta una de las columnas, no es el mismo formato", () => {
    expect(mapeoRecordadoIca(["Ciudad", "Cod cta mayor"], "Nov", 1, guardado)).toBeNull();
    expect(mapeoRecordadoIca(RESUMEN_CON_CIUDAD, "Nov", 1, null)).toBeNull();
  });
});

describe("celdas", () => {
  it("la cuenta queda solo en dígitos, sin ceros a la izquierda", () => {
    expect(codigoCuentaIca("41-35-24-04")).toBe("41352404");
    expect(codigoCuentaIca("0041350501")).toBe("41350501");
    expect(codigoCuentaIca(41351501)).toBe("41351501");
    expect(codigoCuentaIca("41351501 VENTAS 19%")).toBe("41351501");
    expect(codigoCuentaIca("Total general")).toBe("");
  });

  it.each([
    [new Date(Date.UTC(2026, 0, 31)), 1, 2026],
    ["Ene/21/2026", 1, 2026],
    ["21/02/2026", 2, 2026],
    ["03/21/2026", 3, 2026],
    ["2026-04-05", 4, 2026],
    ["05.2026", 5, 2026],
    ["202606", 6, 2026],
    [20260715, 7, 2026],
    [46235, 8, 2026], // número de serie de Excel: 01/08/2026
    ["Septiembre", 9, null],
    ["10", 10, null],
    [{ formula: "A1", result: "noviembre 2026" }, 11, 2026],
  ])("%s → mes %i", (celda, mes, anio) => {
    expect(mesDeCeldaIca(celda)).toEqual({ mes, anio });
  });

  it("lo que no es un mes no se adivina", () => {
    for (const v of ["", null, "N/A", "13", 99, "31/31/2026"]) expect(mesDeCeldaIca(v)).toBeNull();
  });

  it("«Sin asignar» y vacío no son una ciudad; «0001» sí es un centro", () => {
    expect(textoUbicacionIca("Sin asignar")).toBeNull();
    expect(textoUbicacionIca("  ")).toBeNull();
    expect(textoUbicacionIca("0001")).toBe("0001");
    expect(textoUbicacionIca(" Santa   Marta ")).toBe("Santa Marta");
  });
});

describe("agregación", () => {
  it("suma crédito menos débito por cuenta, centro y mes, solo de la clase 4", () => {
    const m = mapeo({ modo: "debito_credito", importe: 0, fecha: 3, debito: 4, credito: 5 });
    const { agregado, leido } = leer(m, [
      fila("41-35-01", "0010", "Ene/10/2026", 0, 1_000.5),
      fila("41-35-01", "0010", "Ene/25/2026", 0, 500),
      fila("41-75-01", "0010", "Ene/25/2026", 200, 0),
      fila("41-35-01", "0010", "Feb/02/2026", 0, 300),
      fila("11-05-05", "0010", "Ene/10/2026", 1_000.5, 0),
      fila("41-35-01", "0010", "Dic/31/2025", 0, 999),
      fila("Total", "", "", 1, 1),
    ]);
    expect(agregado).toMatchObject({ filasLeidas: 6, filasUsadas: 4, filasOtraClase: 1, filasOtroAnio: 1 });
    expect(leido).toMatchObject({ total: "1600.50", mesDesde: 1, mesHasta: 2, signoInvertido: false, agrupadoras: [] });
    expect(leido.filas.map((f) => [f.cuenta, f.mes, f.valor])).toEqual([["413501", 1, "1500.50"], ["417501", 1, "-200.00"], ["413501", 2, "300.00"]]);
  });

  it("con un neto en negativo voltea el signo: la venta en positivo y la devolución en negativo", () => {
    const { leido } = leer(mapeo({}), [fila("41351501", "1100", -5_000), fila("41751501", "1100", 400), fila(null, null, -4_600)]);
    expect(leido).toMatchObject({ signoInvertido: true, total: "4600.00", mesDesde: null, mesHasta: null });
    expect(leido.filas.map((f) => f.valor)).toEqual(["5000.00", "-400.00"]);
  });

  it("no suma las cuentas que agrupan a otras del mismo archivo", () => {
    const { leido } = leer(mapeo({}), [fila("41", "1", 900), fila("4135", "1", 900), fila("413501", "1", 500), fila("413502", "1", 400)]);
    expect(leido).toMatchObject({ total: "900.00", agrupadoras: ["41", "4135"] });
  });

  it("cuenta como sumadas solo las filas que entran en el total", () => {
    const m = mapeo({ fecha: 4 });
    const { agregado, leido } = leer(m, [fila("413501", "1", -10, "Enero"), fila("413501", "1", -10, "Enero"), fila("4135", "1", -20, "Enero"), fila("413501", "1", -5, "Septiembre")]);
    expect(agregado.filasUsadas).toBe(4);
    expect(filasSumadasIca(agregado, leido.agrupadoras, 8)).toBe(2);
    expect(filasSumadasIca(agregado, leido.agrupadoras, 9)).toBe(3);
  });

  it("señala las filas con un valor o una fecha que no se puede leer", () => {
    const { agregado } = leer(mapeo({ fecha: 4 }), [fila("4135", "1", "abc", "Enero"), fila("4135", "1", 10, "sin fecha")]);
    expect(agregado).toMatchObject({ valoresIlegibles: [2], fechasIlegibles: [3], filasUsadas: 0 });
  });

  it("dice lo que no se sumó", () => {
    const { agregado, leido } = leer(mapeo({}), [fila("51", "1", 7), fila("41", "1", -900), fila("4135", "1", -900)]);
    const avisos = avisosAuxiliarIca(agregado, leido, { filas: 1, valor: "50.00" }, (v) => `$${v}`);
    expect(avisos).toHaveLength(4);
    expect(avisos.join(" ")).toContain("1 fila de cuentas que no empiezan por 4");
    expect(avisos.join(" ")).toContain("($50.00)");
    expect(avisos.join(" ")).toContain("41.");
  });
});

describe("meses de cada archivo", () => {
  const enero = { nombreArchivo: "enero.xlsx", mesDesde: 1, mesHasta: 1 };

  it("sin fecha, el archivo tiene que venir cortado al cargue; con fecha, lo posterior se aparta", () => {
    expect(problemaRangoAuxiliarIca({ mesDesde: 1, mesHasta: 11 }, 10, false, [])).toContain("pídelo cortado a octubre");
    expect(problemaRangoAuxiliarIca({ mesDesde: 1, mesHasta: 11 }, 10, true, [])).toBeNull();
    expect(problemaRangoAuxiliarIca({ mesDesde: 11, mesHasta: 11 }, 10, true, [])).toContain("empieza en noviembre");
  });

  it("dos archivos no pueden traer el mismo mes", () => {
    expect(problemaRangoAuxiliarIca({ mesDesde: 1, mesHasta: 3 }, 8, true, [enero])).toContain("«enero.xlsx» ya trae enero");
    expect(problemaRangoAuxiliarIca({ mesDesde: 2, mesHasta: 3 }, 8, true, [enero])).toBeNull();
  });

  it("dice qué meses faltan", () => {
    expect(mesesSinAuxiliarIca([enero, { mesDesde: 3, mesHasta: 4 }], 5)).toEqual([2, 5]);
    expect(textoRangoMesesIca({ mesDesde: 1, mesHasta: 8 })).toBe("enero a agosto");
    expect(textoRangoMesesIca(enero)).toBe("enero");
  });
});
