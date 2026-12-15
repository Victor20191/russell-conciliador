import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { transformarModulo } from "../extraccion/transformar";
import { elegirFormatoManual, huellaFormatoManual, type FormatoManualGuardado } from "../formatos-manuales";
import { mapeoDeCarga, type RespuestasCarga } from "../mapeo-de-carga";
import { normalizarSpecModulo, normalizarSpecModuloArchivo } from "../perfil-modulo";
import { promoverStaging, type FilaStagingModulo } from "../promocion";
import { aplicarPatronASpec } from "./aplicar";
import { mejorVersion, type VersionCandidata } from "./mejor-version";
import { totalConFormato, totalConVersion } from "./total-por-version";
import { totalesAutomaticos } from "./total-version";

const ING = descriptorModulo("ING")!;
const CAR = descriptorModulo("CAR")!;
const hoja = (nombre: string, filas: (string | number | null)[][]): GridHoja => ({ nombre, filas });

// Las notas débito de HGI (NATURFAR): subtotales por mes, total al pie y un cuadro de firma.
const NOTAS_DEBITO = hoja("Sheet1", [
  ["Pre.", "Número", "Fecha", "Cliente", "Nombre", "Doc. Ref.", "Subtotal", "Dcto. Prods.", "Impuesto", "Retención", "Neto"],
  ["NDM", 49, "2026-01-28", "800149695-1", "DROGUERIAS Y FARMACIAS", 49, 3_993_192, 0, 0, 0, 3_993_192],
  ["NDM", 50, "2026-02-26", "860026123F", "COOPERATIVA NACIONAL", 50, 1_666_000, 0, 0, 0, 1_666_000],
  ["NDM", 53, "2026-08-31", "860026123-0", "COOPERATIVA NACIONAL", 53, 996_808, 0, 0, 0, 996_808],
  ["NDM", 54, "2026-08-31", "800106774-0", "MERCADO ZAPATOCA S.A", 54, 593_331, 0, 0, 14_833, 578_498],
  [null, null, null, null, "TOTAL GENERAL", 4, 7_249_331, 0, 0, 14_833, 7_234_498],
]);
const ENCABEZADO = NOTAS_DEBITO.filas[0] as string[];
const rolIng = (etiqueta: RegExp) => ING.columnas.find((rol) => etiqueta.test(rol.etiqueta))!.nombre;
const [documento, tercero, fecha] = [rolIng(/documento/i), rolIng(/tercero/i), rolIng(/fecha/i)];
const version = (id: number, spec: Partial<SpecModulo>, extra: Partial<VersionCandidata> = {}): VersionCandidata => ({
  id,
  version: id,
  estado: "aprobada",
  clienteOrigenId: null,
  hoja: "Sheet1",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  encabezado: ENCABEZADO,
  spec: normalizarSpecModulo(ING, {
    hoja: "Sheet1", filaEncabezado: 1, primeraFilaDatos: 2, clasificadorModo: "global",
    ...spec,
    columnas: { [documento]: 2, [tercero]: 4, [fecha]: 3, ...spec.columnas },
  }),
  ...extra,
});
const NETO = version(7, { columnas: { [ING.valor]: 11 } });
const SUBTOTAL = version(6, { columnas: {}, valorFormula: [{ columna: 7, signo: "+" }, { columna: 8, signo: "-" }] });

const DEBITO: RespuestasCarga = { total: { trae: false }, contenidoArchivo: "notas_debito", signoVentas: "positivo" };
const opciones = (respuestas: RespuestasCarga, extra: Partial<Parameters<typeof totalConVersion>[3]> = {}) =>
  ({ hoja: "Sheet1", respuestas, hojaRespuestas: "Sheet1", ...extra });

describe("totalConVersion", () => {
  it("cada versión con su total, sus filas y lo que dice el archivo", () => {
    expect(totalConVersion(ING, [NOTAS_DEBITO], NETO, opciones(DEBITO))).toEqual({
      id: 7, ok: true, total: 7_234_498, filas: 4, provisional: false,
      archivo: { filaNum: 6, total: 7_234_498, diferencia: 0, cuadra: true },
    });
    expect(totalConVersion(ING, [NOTAS_DEBITO], SUBTOTAL, opciones(DEBITO))).toEqual({
      id: 6, ok: true, total: 7_249_331, filas: 4, provisional: false,
      archivo: { filaNum: 6, total: 7_249_331, diferencia: 0, cuadra: true },
    });
  });

  it("es el total del borrador: la misma lectura que «Crear borrador», con las mismas respuestas", () => {
    for (const v of [NETO, SUBTOTAL]) {
      for (const respuestas of [DEBITO, { total: { trae: false }, contenidoArchivo: "devoluciones", signoNotasCredito: "positivo" }] as RespuestasCarga[]) {
        const ubicacion = mejorVersion(ING, [NOTAS_DEBITO], [v], { hojaElegida: "Sheet1" })!;
        const mapeo = mapeoDeCarga(ING, normalizarSpecModuloArchivo(ING, aplicarPatronASpec(ING, ubicacion, NOTAS_DEBITO).spec), NOTAS_DEBITO, respuestas, { conPatron: true });
        if (!mapeo.ok) throw new Error(mapeo.message);
        const numericas = ING.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
        const borrador = promoverStaging(transformarModulo(ING, mapeo.spec, NOTAS_DEBITO).filas.map((f): FilaStagingModulo => ({ ...f, omitida: f.omitida ?? null })), numericas);
        expect(totalConVersion(ING, [NOTAS_DEBITO], v, opciones(respuestas))).toMatchObject({ ok: true, total: borrador.total, filas: borrador.filas });
      }
    }
  });

  it("el signo sale de las respuestas: devoluciones en positivo restan", () => {
    const r = totalConVersion(ING, [NOTAS_DEBITO], SUBTOTAL, opciones({ total: { trae: false }, contenidoArchivo: "devoluciones", signoNotasCredito: "positivo" }));
    expect(r).toMatchObject({ ok: true, total: -7_249_331, provisional: false });
  });

  it("sin todas las respuestas el total es provisional", () => {
    expect(totalConVersion(ING, [NOTAS_DEBITO], SUBTOTAL, opciones({}))).toMatchObject({ ok: true, total: 7_249_331, provisional: true });
    expect(totalConVersion(ING, [NOTAS_DEBITO], SUBTOTAL, opciones({ ...DEBITO, signoVentas: null }))).toMatchObject({ ok: true, provisional: true });
  });

  it("una versión que no lee ningún ítem, o que no coincide, lo dice en vez de un total", () => {
    const ajena = version(9, { columnas: { [ING.valor]: 11 } }, { encabezado: ["Factura", "Bodega", "Vendedor", "Ciudad", "Zona", "Lote", "A", "B", "C", "D", "E"] });
    expect(totalConVersion(ING, [NOTAS_DEBITO], ajena, opciones(DEBITO))).toEqual({ id: 9, ok: false, motivo: "El archivo ya no coincide con esta versión." });
    const vacio = hoja("Sheet1", [ENCABEZADO, [null, null, null, null, "TOTAL GENERAL", null, null, null, null, null, null]]);
    expect(totalConVersion(ING, [vacio], NETO, opciones(DEBITO))).toEqual({ id: 7, ok: false, motivo: "Con esta versión no se lee ningún ítem." });
  });

  it("la celda del total solo vale en la hoja en que se ubicó", () => {
    const conCelda: RespuestasCarga = { ...DEBITO, total: { trae: true, columna: 11, fila: 6 } };
    expect(totalConVersion(ING, [NOTAS_DEBITO], NETO, opciones(conCelda))).toMatchObject({ ok: true, provisional: false, archivo: { filaNum: 6, cuadra: true } });
    const otra = { ...NOTAS_DEBITO, nombre: "Otra" };
    expect(totalConVersion(ING, [NOTAS_DEBITO, otra], NETO, opciones(conCelda, { hoja: "Otra" }))).toMatchObject({ ok: true, total: 7_234_498, provisional: true });
  });

  it("un total del archivo que no cuadra con lo leído trae la diferencia", () => {
    const corto = hoja("Sheet1", [...NOTAS_DEBITO.filas.slice(0, 5), [null, null, null, "TOTAL GENERAL", null, 4, 7_249_331, 0, 0, 14_833, 8_000_000]] as (string | number | null)[][]);
    expect(totalConVersion(ING, [corto], NETO, opciones(DEBITO))).toMatchObject({ ok: true, total: 7_234_498, archivo: { total: 8_000_000, diferencia: 765_502, cuadra: false } });
  });

  it("avisa lo que suma después del total del archivo, y deja de avisarlo con el pie ubicado", () => {
    const conPie = hoja("Sheet1", [
      ...NOTAS_DEBITO.filas,
      [null, "Generado por Contapyme 26/11/2026", null, null, null, null, null, null, null, null, "26/11/2026"],
    ] as (string | number | null)[][]);
    const conCelda: RespuestasCarga = { ...DEBITO, total: { trae: true, columna: 11, fila: 6 } };
    const sinMarcar = totalConVersion(ING, [conPie], NETO, opciones(conCelda));
    expect(sinMarcar).toMatchObject({ ok: true, trasElTotal: { filaTotal: 6, filas: [7], cantidad: 1 } });
    const marcado = totalConVersion(ING, [conPie], NETO, opciones({ ...conCelda, pie: { trae: true, columna: 2, fila: 7 } }));
    expect(marcado).toMatchObject({ ok: true, total: 7_234_498, archivo: { cuadra: true } });
    expect(marcado.ok && marcado.trasElTotal).toBeUndefined();
  });

  it("un total ENCIMA del encabezado (Sofsin, fila 1) cuadra y no toma el archivo por un pie", () => {
    const arriba = hoja("Sheet1", [
      [null, null, null, null, null, null, null, null, null, null, 7_234_498],
      ...NOTAS_DEBITO.filas.slice(0, 5),
    ] as (string | number | null)[][]);
    const v = version(8, { columnas: { [ING.valor]: 11 } }, { filaEncabezado: 2, primeraFilaDatos: 3 });
    const conSpec = { ...v, spec: { ...v.spec, filaEncabezado: 2, primeraFilaDatos: 3 } };
    const r = totalConVersion(ING, [arriba], conSpec, opciones({ ...DEBITO, total: { trae: true, columna: 11, fila: 1 } }));
    expect(r).toMatchObject({ ok: true, total: 7_234_498, archivo: { filaNum: 1, cuadra: true } });
    expect(r.ok && r.trasElTotal).toBeUndefined();
  });

  it("una hoja en divisa sin la TRM no muestra dólares como pesos", () => {
    const cartera = hoja("CxC USD", [["NIT", "Nombre", "Documento", "Saldo"], ["900123456", "ACME", "F-1", 100], ["900123457", "BETA", "F-2", 50]]);
    const columnasCar = Object.fromEntries(CAR.columnas.map((c) => [c.nombre, 0]));
    const usd: VersionCandidata = {
      id: 3, version: 3, estado: "aprobada", clienteOrigenId: null, hoja: "CxC USD", filaEncabezado: 1, primeraFilaDatos: 2,
      encabezado: cartera.filas[0] as string[],
      spec: normalizarSpecModulo(CAR, {
        hoja: "CxC USD", filaEncabezado: 1, primeraFilaDatos: 2, tipoFormato: "documento", monedaArchivo: "USD",
        columnas: { ...columnasCar, nit: 1, nombre: 2, documento: 3, total: 4 },
      }),
    };
    const base = { hoja: "CxC USD", hojaRespuestas: "CxC USD" };
    expect(totalConVersion(CAR, [cartera], usd, { ...base, respuestas: { total: { trae: false } } })).toMatchObject({ ok: false, motivo: expect.stringMatching(/TRM/) });
    expect(totalConVersion(CAR, [cartera], usd, { ...base, respuestas: { total: { trae: false }, trmCierre: 4_000, fechaCorte: "2026-09-30" } })).toMatchObject({ ok: true, total: 600_000, filas: 2 });
  });
});

describe("totalConFormato", () => {
  const formato = (id: number, spec: Partial<SpecModulo>, extra: Partial<FormatoManualGuardado> = {}): FormatoManualGuardado => ({
    id, huella: huellaFormatoManual(ING, ENCABEZADO)!, encabezado: ENCABEZADO, specJson: version(id, spec).spec,
    archivoEjemplo: null, vecesUsado: 1, ultimoUsoEn: null, guardadoEn: null, guardadoPor: null, creadoEn: new Date("2026-11-01T12:00:00Z"), creadoPor: null, ...extra,
  });
  const PROPIO_NETO = formato(21, { columnas: { [ING.valor]: 11 } });
  const PROPIO_SUBTOTAL = formato(22, { columnas: {}, valorFormula: [{ columna: 7, signo: "+" }, { columna: 8, signo: "-" }] });
  const CONTENIDO: RespuestasCarga = { contenidoArchivo: "notas_debito", signoVentas: "positivo" };

  it("cada formato con su total, sus filas y lo que dice el archivo", () => {
    expect(totalConFormato(ING, [NOTAS_DEBITO], PROPIO_NETO, opciones(CONTENIDO))).toEqual({
      id: 21, ok: true, total: 7_234_498, filas: 4, provisional: false,
      archivo: { filaNum: 6, total: 7_234_498, diferencia: 0, cuadra: true },
    });
    expect(totalConFormato(ING, [NOTAS_DEBITO], PROPIO_SUBTOTAL, opciones(CONTENIDO))).toMatchObject({ id: 22, ok: true, total: 7_249_331, filas: 4 });
  });

  it("es el total del borrador: la misma lectura que «Crear borrador» con formato propio", () => {
    for (const f of [PROPIO_NETO, PROPIO_SUBTOTAL]) {
      const elegido = elegirFormatoManual(ING, [NOTAS_DEBITO], [f])!;
      const mapeo = mapeoDeCarga(ING, normalizarSpecModuloArchivo(ING, elegido.spec), NOTAS_DEBITO, CONTENIDO, { conPatron: false });
      if (!mapeo.ok) throw new Error(mapeo.message);
      const numericas = ING.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
      const borrador = promoverStaging(transformarModulo(ING, mapeo.spec, NOTAS_DEBITO).filas.map((x): FilaStagingModulo => ({ ...x, omitida: x.omitida ?? null })), numericas);
      expect(totalConFormato(ING, [NOTAS_DEBITO], f, opciones(CONTENIDO))).toMatchObject({ ok: true, total: borrador.total, filas: borrador.filas });
    }
  });

  it("el que se está leyendo se suma con el mapeo de la pantalla, no con el guardado", () => {
    const enPantalla: SpecModulo = { ...elegirFormatoManual(ING, [NOTAS_DEBITO], [PROPIO_NETO])!.spec, columnas: { [documento]: 2, [tercero]: 4, [fecha]: 3, [ING.valor]: 7 } };
    expect(totalConFormato(ING, [NOTAS_DEBITO], PROPIO_NETO, { ...opciones(CONTENIDO), specEnPantalla: enPantalla })).toMatchObject({ ok: true, total: 7_249_331 });
  });

  it("sin todas las respuestas el total es provisional; un formato ajeno o incompleto lo dice", () => {
    expect(totalConFormato(ING, [NOTAS_DEBITO], PROPIO_NETO, opciones({}))).toMatchObject({ ok: true, provisional: true });
    const ajeno = formato(23, { columnas: { [ING.valor]: 11 } }, { encabezado: ["Factura", "Bodega", "Vendedor", "Ciudad", "Zona", "Lote", "A", "B", "C", "D", "E"] });
    expect(totalConFormato(ING, [NOTAS_DEBITO], ajeno, opciones(CONTENIDO))).toEqual({ id: 23, ok: false, motivo: "El archivo ya no coincide con este formato." });
    const sinValor: SpecModulo = { ...elegirFormatoManual(ING, [NOTAS_DEBITO], [PROPIO_NETO])!.spec, columnas: { [documento]: 2, [tercero]: 4, [fecha]: 3 } };
    expect(totalConFormato(ING, [NOTAS_DEBITO], PROPIO_NETO, { ...opciones(CONTENIDO), specEnPantalla: sinValor })).toMatchObject({ ok: false, motivo: expect.stringContaining("Falta la columna obligatoria") });
    const vacio = hoja("Sheet1", [ENCABEZADO, [null, null, null, null, "TOTAL GENERAL", null, null, null, null, null, null]]);
    expect(totalConFormato(ING, [vacio], PROPIO_NETO, opciones(CONTENIDO))).toEqual({ id: 21, ok: false, motivo: "Con este formato no se lee ningún ítem." });
  });

  it("a los demás formatos se les pone la TRM de este cargue; sin ella no se muestran dólares como pesos", () => {
    const cartera = hoja("CxC USD", [["NIT", "Nombre", "Documento", "Saldo"], ["900123456", "ACME", "F-1", 100], ["900123457", "BETA", "F-2", 50]]);
    const usd = formato(31, {}, {
      huella: huellaFormatoManual(CAR, cartera.filas[0])!, encabezado: cartera.filas[0] as string[],
      specJson: normalizarSpecModulo(CAR, {
        hoja: "CxC USD", filaEncabezado: 1, primeraFilaDatos: 2, tipoFormato: "documento", monedaArchivo: "USD",
        columnas: { nit: 1, nombre: 2, documento: 3, total: 4 },
      }),
    });
    const base = { hoja: "CxC USD", hojaRespuestas: "CxC USD" };
    expect(totalConFormato(CAR, [cartera], usd, { ...base, respuestas: {} })).toMatchObject({ ok: false, motivo: expect.stringMatching(/TRM/) });
    expect(totalConFormato(CAR, [cartera], usd, { ...base, respuestas: { trmCierre: 4_000, fechaCorte: "2026-09-30" } })).toMatchObject({ ok: true, total: 600_000, filas: 2 });
  });
});

describe("totalesAutomaticos", () => {
  it("solos en archivos chicos; con el botón si la lectura ocuparía el servidor", () => {
    expect(totalesAutomaticos(2_300, 3)).toBe(true);
    expect(totalesAutomaticos(7_500, 2)).toBe(true);
    expect(totalesAutomaticos(7_501, 2)).toBe(false);
    expect(totalesAutomaticos(undefined, 2)).toBe(false);
  });
});
