import { describe, expect, it } from "vitest";
import { CLAVE_EDADES, CLAVE_SALDO_REPORTADO, CLAVE_SUMA_EDADES } from "./detalle-cartera";
import { construirCruceTerceroCartera } from "./cruce-tercero-cartera";
import { naturalezaDeCuenta, obligacionesConMasDe, validarAuxiliarTercero, type FilaValidacionTercero } from "./validaciones-tercero";

let seq = 0;
const fila = (p: Partial<FilaValidacionTercero> & { datos?: Record<string, unknown> }): FilaValidacionTercero => ({
  filaNum: p.filaNum ?? ++seq,
  valor: p.valor ?? 0,
  imputable: p.imputable ?? true,
  nitCanonico: p.nitCanonico ?? null,
  datos: p.datos ?? {},
});
const validar = (filas: FilaValidacionTercero[]) => validarAuxiliarTercero({ filas, cruce: null, umbralNaturaleza: 50_000 });

describe("validarAuxiliarTercero · edades vs total", () => {
  it("alerta cuando el archivo trae total y edades y no coinciden", () => {
    const r = validar([
      fila({ filaNum: 10, valor: 1_000, nitCanonico: "900123456", datos: { nombre: "PROVEEDOR UNO", documento: "FV-1", [CLAVE_SALDO_REPORTADO]: 1_000, [CLAVE_SUMA_EDADES]: 900 } }),
      fila({ valor: 1_000, datos: { [CLAVE_SALDO_REPORTADO]: 1_000, [CLAVE_SUMA_EDADES]: 999.5 } }), // dentro de la tolerancia
      fila({ valor: 5_000, datos: { [CLAVE_SALDO_REPORTADO]: 5_000, [CLAVE_SUMA_EDADES]: 0 } }), // por vencer, sin balde
      fila({ valor: 1_000, imputable: false, datos: { [CLAVE_SALDO_REPORTADO]: 1_000, [CLAVE_SUMA_EDADES]: 10 } }),
    ]);
    expect(r.edadesVsTotal).toEqual({
      cantidad: 1,
      filas: [{ filaNum: 10, tercero: "PROVEEDOR UNO", documento: "FV-1", total: 1_000, sumaEdades: 900, diferencia: 100 }],
      suma: 100,
    });
    expect(r.total).toBe(1);
  });

  it("con el saldo del cliente en su primera fila no acusa a los clientes de varios documentos", () => {
    // SIIGO (Kakaraka 2025-12): 630.000 en la primera factura, 0 en la segunda; el «Total» del cliente cierra el bloque.
    const datos = (total: number, suma: number) => ({ nombre: "SEMINARIO", [CLAVE_SALDO_REPORTADO]: total, [CLAVE_SUMA_EDADES]: suma, [CLAVE_EDADES]: { "0 ==>": suma } });
    const r = validar([
      fila({ filaNum: 20, valor: 450_000, nitCanonico: "800088662", datos: { ...datos(630_000, 450_000), documento: "F-21268" } }),
      fila({ filaNum: 21, valor: 180_000, nitCanonico: "800088662", datos: { ...datos(0, 180_000), documento: "F-21422" } }),
      fila({ filaNum: 22, imputable: false, nitCanonico: "800088662", datos: datos(630_000, 630_000) }),
    ]);
    expect(r.edadesVsTotal).toEqual({ cantidad: 0, filas: [], suma: 0 });
    expect(r.formato.edadesVsTotal).toMatchObject({ estado: "cuadra", comparadas: 1, saldoEnPrimeraFila: true });
  });
});

describe("validarAuxiliarTercero · documento repetido entre terceros", () => {
  it("agrupa el mismo documento por el mismo valor bajo terceros distintos", () => {
    const r = validar([
      fila({ filaNum: 1, valor: 296_310_000, nitCanonico: "900000001", datos: { documento: "FE-61", nombre: "PROVEEDOR A" } }),
      fila({ filaNum: 2, valor: 296_310_000, nitCanonico: "900000002", datos: { documento: "FE-61", nombre: "PROVEEDOR B" } }),
      // La factura 25 de dos proveedores, por valores distintos, no es una alerta.
      fila({ valor: 100, nitCanonico: "900000001", datos: { documento: "FV-25" } }),
      fila({ valor: 200, nitCanonico: "900000002", datos: { documento: "FV-25" } }),
      // El mismo tercero dos veces tampoco, ni un número demasiado corto.
      fila({ valor: 50, nitCanonico: "900000003", datos: { documento: "NC-9" } }),
      fila({ valor: 50, nitCanonico: "900000003", datos: { documento: "NC-9" } }),
      fila({ valor: 70, nitCanonico: "900000004", datos: { documento: "1" } }),
      fila({ valor: 70, nitCanonico: "900000005", datos: { documento: "1" } }),
      // Un rótulo del ERP sin dígitos no es un número de documento.
      fila({ valor: 50_000_000, nitCanonico: "52353927", datos: { documento: "IMPSALDO" } }),
      fila({ valor: 50_000_000, nitCanonico: "52452586", datos: { documento: "IMPSALDO" } }),
    ]);
    expect(r.documentosRepetidos).toEqual({
      cantidad: 1,
      grupos: [{
        documento: "FE-61",
        valor: 296_310_000,
        terceros: [
          { clave: "900000001", nombre: "PROVEEDOR A", filas: [1] },
          { clave: "900000002", nombre: "PROVEEDOR B", filas: [2] },
        ],
      }],
    });
  });
});

describe("validarAuxiliarTercero · posible colisión de clave", () => {
  it("avisa cuando dos identificaciones distintas caen en la misma clave con otro nombre", () => {
    // Una cédula de 10 cuyo último dígito es el DV válido de un NIT de 9 colapsa en su clave.
    const r = validar([
      fila({ valor: 10, nitCanonico: "890903938", datos: { nit: "8909039388", nombre: "PERSONA NATURAL" } }),
      fila({ valor: 10, nitCanonico: "890903938", datos: { nit: "890903938", nombre: "FACTORING S.A." } }),
      // El mismo NIT con y sin DV, con el mismo nombre, es el mismo tercero.
      fila({ valor: 10, nitCanonico: "800111222", datos: { nit: "800111222-3", nombre: "Distribuidora Uno S.A." } }),
      fila({ valor: 10, nitCanonico: "800111222", datos: { nit: "800111222", nombre: "DISTRIBUIDORA UNO SA" } }),
    ]);
    expect(r.posiblesColisiones).toEqual([{
      clave: "890903938",
      identificaciones: [
        { documento: "8909039388", nombre: "PERSONA NATURAL" },
        { documento: "890903938", nombre: "FACTORING S.A." },
      ],
    }]);
  });

  it("avisa cuando una cédula de 10 dígitos y su núcleo de 9 son terceros con otro nombre", () => {
    const r = validar([
      fila({ valor: 10, nitCanonico: "1128385972", datos: { nit: "1128385972", nombre: "PERSONA UNO" } }),
      fila({ valor: 10, nitCanonico: "112838597", datos: { nit: "112838597", nombre: "EMPRESA DOS SAS" } }),
    ]);
    expect(r.posiblesColisiones).toEqual([{
      clave: "112838597",
      identificaciones: [
        { documento: "1128385972", nombre: "PERSONA UNO" },
        { documento: "112838597", nombre: "EMPRESA DOS SAS" },
      ],
    }]);
  });
});

describe("validarAuxiliarTercero · saldo contrario a la naturaleza", () => {
  it("en CxP: proveedor con saldo débito en 2205 y anticipo con saldo crédito en 1330, sobre el umbral", () => {
    const cruce = construirCruceTerceroCartera({
      contable: [
        { clave: "900000001", cuenta6: "220505", valor: -60_000, nombre: "DEUDA AL REVÉS" },
        { clave: "900000002", cuenta6: "133005", valor: -70_000, nombre: "ANTICIPO NORMAL" },
        { clave: "900000003", cuenta6: "133005", valor: 80_000, nombre: "ANTICIPO AL REVÉS" },
        { clave: "900000004", cuenta6: "220505", valor: -10_000, nombre: "BAJO EL UMBRAL" },
      ],
      modulo: [],
      cuentasModulo: ["220505", "133005"],
    });
    const r = validarAuxiliarTercero({ filas: [], cruce, naturaleza: "C", umbralNaturaleza: 50_000 });
    expect(r.saldosContrarios).toEqual({
      cantidad: 2,
      filas: [
        { clave: "900000003", nombre: "ANTICIPO AL REVÉS", cuenta: "133005", valor: 80_000 },
        { clave: "900000001", nombre: "DEUDA AL REVÉS", cuenta: "220505", valor: -60_000 },
      ],
      suma: 20_000,
    });
  });

  it("sin naturaleza declarada no evalúa saldos contrarios", () => {
    const cruce = construirCruceTerceroCartera({
      contable: [{ clave: "900000001", cuenta6: "413595", valor: 900_000, nombre: null }],
      modulo: [],
      cuentasModulo: null,
    });
    expect(validarAuxiliarTercero({ filas: [], cruce, umbralNaturaleza: 50_000 }).saldosContrarios.cantidad).toBe(0);
  });

  it("naturaleza por clase PUC", () => {
    expect(["130505", "220505", "280505", "413595", "513505", "000000"].map(naturalezaDeCuenta)).toEqual(["D", "C", "C", "C", "D", null]);
  });
});

describe("validarAuxiliarTercero · fecha de corte y días", () => {
  const conCorte = (filas: FilaValidacionTercero[]) =>
    validarAuxiliarTercero({ filas, cruce: null, umbralNaturaleza: 50_000, fechaCorte: "2025-12-31" });
  const documento = (filaNum: number, datos: Record<string, unknown>) => fila({ filaNum, valor: 100, nitCanonico: "900000001", datos });

  it("deduce que los días se calcularon a otra fecha y lista los documentos que no cuadran con el corte", () => {
    const r = conCorte([
      documento(1, { vencimiento: "2025-12-19", diasVencidos: 25 }),
      documento(2, { vencimiento: "2025-12-30", diasVencidos: 14 }),
      documento(3, { vencimiento: "2026-01-11", diasVencidos: 2 }),
      documento(4, { vencimiento: "2025-12-01", diasVencidos: 30 }), // cuadra al 31/12
    ]);
    expect(r.corte).toEqual({ fecha: "2025-12-31", deducido: { fecha: "2026-01-13", coincidencias: 3, filasConDias: 4 } });
    expect(r.diasVsCorte.filas.map((f) => [f.filaNum, f.diasArchivo, f.diasAlCorte])).toEqual([[1, 25, 12], [2, 14, 1], [3, 2, -11]]);
    expect(r.total).toBe(4);
  });

  it("lo que aún no vence con 0 días cuadra; un vencimiento imposible se aparta", () => {
    const r = conCorte([
      documento(1, { vencimiento: "2026-01-29", diasVencidos: 0 }),
      documento(2, { vencimiento: "2202-06-09" }),
      documento(3, { vencimiento: "31/12/2025", diasVencidos: 0 }),
    ]);
    expect(r.diasVsCorte.cantidad).toBe(0);
    expect(r.vencimientosAtipicos.filas.map((f) => f.filaNum)).toEqual([2]);
    expect(r.corte.deducido).toBeNull();
  });

  it("el balde de edad tiene que corresponder a los días al corte", () => {
    const edades = (e: Record<string, number>) => ({ [CLAVE_EDADES]: e });
    const r = conCorte([
      documento(1, { vencimiento: "2025-12-01", ...edades({ "1 a 30": 100, "31 a 60": 0 }) }), // 30 días: bien
      documento(2, { vencimiento: "2026-01-15", ...edades({ "1 a 30": 100 }) }), // aún no vence
      documento(3, { vencimiento: "2025-09-01", ...edades({ "Sin vencer": 100 }) }), // 121 días como corriente
      documento(4, { vencimiento: "2026-01-15", ...edades({ "0 - 30": 100 }) }), // «0 - 30» admite lo por vencer
    ]);
    expect(r.edadVsCorte.filas.map((f) => [f.filaNum, f.rango, f.diasAlCorte])).toEqual([[2, "1 a 30", -15], [3, "Sin vencer", 121]]);
  });

  it("un saldo a favor (nota crédito, anticipo) no envejece: no se le exigen días ni rango", () => {
    // SIESA de Zarzal: la nota crédito vencida hace 97 días sigue en corriente con 0 días.
    const r = conCorte([
      fila({ filaNum: 1, valor: -25_160, nitCanonico: "1000414786", datos: { vencimiento: "2025-09-25", diasVencidos: 0, [CLAVE_EDADES]: { Corriente: -25_160 } } }),
      fila({ filaNum: 2, valor: 398_500, nitCanonico: "1000414786", datos: { vencimiento: "2025-12-22", diasVencidos: 9, [CLAVE_EDADES]: { "De 1 a 30": 398_500 } } }),
      fila({ filaNum: 3, valor: -100, nitCanonico: "900000001", datos: { vencimiento: "2202-06-09" } }),
    ]);
    expect([r.diasVsCorte.cantidad, r.edadVsCorte.cantidad]).toEqual([0, 0]);
    expect(r.vencimientosAtipicos.filas.map((f) => f.filaNum)).toEqual([3]);
  });

  it("sin fecha de corte no evalúa los días", () => {
    const r = validarAuxiliarTercero({ filas: [documento(1, { vencimiento: "2025-12-19", diasVencidos: 99 })], cruce: null, umbralNaturaleza: 50_000 });
    expect([r.corte, r.diasVsCorte.cantidad]).toEqual([{ fecha: null, deducido: null }, 0]);
  });
});

describe("obligacionesConMasDe", () => {
  const CORTE = "2025-12-31";
  const doc = (filaNum: number, valor: number, nit: string, datos: Record<string, unknown>) =>
    fila({ filaNum, valor, nitCanonico: nit, datos: { nombre: `TERCERO ${nit}`, documento: `F-${filaNum}`, ...datos } });

  it("mide los días vencidos al corte desde el vencimiento: con 360, más de 360 cuenta y 360 no", () => {
    const r = obligacionesConMasDe([
      doc(1, 500, "900000001", { vencimiento: "2024-12-30" }), // 366 días
      doc(2, 300, "900000001", { vencimiento: "2025-01-05" }), // 360 días: no pasa
      doc(3, 200, "900000002", { vencimiento: "2023-06-30" }), // 915 días
    ], CORTE, 360);
    expect(r.cantidad).toBe(2);
    expect(r.saldo).toBe(700);
    expect(r.dias).toBe(360);
    expect(r.terceros.map((t) => [t.clave, t.cantidad, t.saldo, t.diasMaximo])).toEqual([["900000001", 1, 500, 366], ["900000002", 1, 200, 915]]);
    expect(r.terceros[0].obligaciones).toEqual([{ filaNum: 1, documento: "F-1", vencimiento: "2024-12-30", dias: 366, rango: null, valor: 500 }]);
  });

  it("un saldo a favor no envejece y el vencimiento imposible tiene su propia alerta", () => {
    const r = obligacionesConMasDe([
      doc(1, -800, "900000001", { vencimiento: "2023-01-01" }),
      doc(2, 400, "900000001", { vencimiento: "1985-01-01" }),
    ], CORTE, 360);
    expect(r.cantidad).toBe(0);
  });

  it("sin vencimiento usa los días del archivo y, sin días, los rangos de edad de más de 360", () => {
    const r = obligacionesConMasDe([
      doc(1, 100, "900000001", { diasVencidos: 400 }),
      doc(2, 100, "900000001", { diasVencidos: 200 }),
      // Formato por edades: solo el saldo del rango de más de 360 días es obligación antigua.
      fila({ filaNum: 3, valor: 1_000, nitCanonico: "900000003", datos: { nombre: "CLIENTE EDADES", [CLAVE_EDADES]: { "181 a 360": 600, "Más de 360": 400 } } }),
      fila({ filaNum: 4, valor: 50, nitCanonico: "900000004", datos: { [CLAVE_EDADES]: { "361 - 720": 30, "721+": 20 } } }),
    ], CORTE, 360);
    expect(r.terceros.map((t) => [t.clave, t.saldo])).toEqual([["900000003", 400], ["900000001", 100], ["900000004", 50]]);
    expect(r.terceros[0].obligaciones[0]).toMatchObject({ dias: null, rango: "Más de 360", valor: 400 });
    expect(r.terceros[2].obligaciones[0].rango).toBe("361 - 720, 721+");
  });

  it("un rango que empieza antes del límite y sigue después no se puede medir: se informa aparte", () => {
    const r = obligacionesConMasDe([
      fila({ filaNum: 1, valor: 900, nitCanonico: "900000001", datos: { [CLAVE_EDADES]: { "1 a 90": 100, "Más de 90": 800 } } }),
    ], CORTE, 360);
    expect(r.cantidad).toBe(0);
    expect(r.sinMedir).toEqual({ cantidad: 1, saldo: 800, rangos: ["Más de 90"] });
  });

  it("lista hasta 50 obligaciones por tercero, o todas si se piden (el Excel), sin cambiar los totales", () => {
    const filas = Array.from({ length: 60 }, (_, i) => doc(i + 1, 10, "900000001", { diasVencidos: 100 + i }));
    const pantalla = obligacionesConMasDe(filas, CORTE, 90);
    const excel = obligacionesConMasDe(filas, CORTE, 90, Infinity);
    expect(pantalla.terceros[0].obligaciones).toHaveLength(50);
    expect(excel.terceros[0].obligaciones).toHaveLength(60);
    expect(excel.terceros[0].obligaciones[0].dias).toBe(159);
    expect([excel.cantidad, excel.saldo]).toEqual([pantalla.cantidad, pantalla.saldo]);
  });

  it("mide con los días de cada cliente: lo mismo alerta o no según su ficha", () => {
    const filas = [
      doc(1, 100, "900000001", { vencimiento: "2025-10-02" }), // 90 días
      doc(2, 200, "900000001", { vencimiento: "2025-10-01" }), // 91 días
      doc(3, 300, "900000002", { vencimiento: "2025-11-11" }), // 50 días
    ];
    const con = (dias: number) => { const r = obligacionesConMasDe(filas, CORTE, dias); return [r.cantidad, r.saldo]; };
    expect(con(90)).toEqual([1, 200]);
    expect(con(45)).toEqual([3, 600]);
    expect(con(120)).toEqual([0, 0]);
  });

  it("los rangos de edad también siguen los días del cliente; un rango cerrado que los cruza no se puede medir", () => {
    const filas = [fila({ filaNum: 1, valor: 1_000, nitCanonico: "900000001", datos: { [CLAVE_EDADES]: { "1 - 30": 100, "31 - 60": 200, "61 - 90": 300, "91 y más": 400 } } })];
    expect(obligacionesConMasDe(filas, CORTE, 90)).toMatchObject({ saldo: 400, sinMedir: { cantidad: 0, saldo: 0 } });
    expect(obligacionesConMasDe(filas, CORTE, 60)).toMatchObject({ saldo: 700, sinMedir: { cantidad: 0, saldo: 0 } });
    expect(obligacionesConMasDe(filas, CORTE, 45)).toMatchObject({ saldo: 700, sinMedir: { cantidad: 1, saldo: 200, rangos: ["31 - 60"] } });
  });

  it("lo que no trae vencimiento, días ni edades se informa como no medido; si no se midió nada, lo dice", () => {
    const sin = (filaNum: number, valor: number, nit: string, edades?: Record<string, number>) =>
      fila({ filaNum, valor, nitCanonico: nit, datos: edades ? { [CLAVE_EDADES]: edades } : {} });
    const nada = obligacionesConMasDe([sin(1, 500, "900000001"), sin(2, 300, "900000001", { "1 - 30": 0 }), sin(3, 200, "900000002", { "Deuda dudosa": 200 }), sin(4, -900, "900000003")], CORTE, 90);
    expect(nada).toMatchObject({ cantidad: 0, sinDatos: { cantidad: 3, terceros: 2, saldo: 1_000, todo: true } });
    const parte = obligacionesConMasDe([sin(1, 500, "900000001"), doc(2, 100, "900000002", { vencimiento: "2025-12-20" }), sin(3, 40, "900000003", { "Por vencer": 40 }), doc(4, 60, "900000004", { diasVencidos: 0 })], CORTE, 90);
    expect(parte.sinDatos).toEqual({ cantidad: 1, terceros: 1, saldo: 500, todo: false });
    // Lo medido, vencido o no, y los saldos a favor no cuentan como «no medido».
    expect(obligacionesConMasDe([doc(1, 100, "900000001", { vencimiento: "2025-12-20" }), sin(2, -50, "900000002")], CORTE, 90).sinDatos).toEqual({ cantidad: 0, terceros: 0, saldo: 0, todo: false });
    expect(obligacionesConMasDe([], CORTE, 90).sinDatos.todo).toBe(false);
  });

  it("lista las obligaciones más vencidas de cada tercero, hasta 50", () => {
    const filas = Array.from({ length: 60 }, (_, i) => doc(i + 1, 10, "900000001", { diasVencidos: 100 + i }));
    const [t] = obligacionesConMasDe(filas, CORTE, 90).terceros;
    expect([t.cantidad, t.saldo, t.diasMaximo, t.obligaciones.length]).toEqual([60, 600, 159, 50]);
    expect([t.obligaciones[0].dias, t.obligaciones[49].dias]).toEqual([159, 110]);
  });

  it("validarAuxiliarTercero las incluye, solo de las filas imputables, con los días de la alerta y sin sumar al contador", () => {
    const r = validarAuxiliarTercero({
      filas: [
        doc(1, 500, "900000001", { vencimiento: "2024-06-30" }),
        fila({ filaNum: 2, valor: 500, imputable: false, nitCanonico: "900000001", datos: { vencimiento: "2024-06-30" } }),
      ],
      cruce: null,
      umbralNaturaleza: 50_000,
      fechaCorte: CORTE,
    });
    // Sin días del cliente rigen los de por defecto; es una alerta informativa y se cuenta aparte.
    expect(r.obligacionesAntiguas).toMatchObject({ dias: 90, cantidad: 1 });
    expect(r.total).toBe(0);
  });
});
