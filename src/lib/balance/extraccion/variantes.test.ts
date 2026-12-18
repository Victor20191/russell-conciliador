import { describe, expect, it } from "vitest";
import { UMBRALES_ALERTAS_DEFECTO } from "@/lib/balance/umbrales-alertas";
import type { CorreccionCuenta } from "@/lib/balance/correcciones";
import type { SpecCarga } from "./esquema";
import type { GridHoja } from "./ingesta";
import type { ParamsExtraccion } from "./transformar";
import { probarVariantesLectura } from "./variantes";
import { vistaPruebaVariantes } from "./variantes-vista";

const PARAMS: ParamsExtraccion = { nit: null, periodoInicial: null, periodoFinal: null, estandar: "NIF" };

// Balance jerárquico cuadrado: las agrupadoras (1, 11, 1105…) traen la suma de
// sus hijas y solo las hojas de 6 dígitos son movimiento.
// Montos en millones: muy por encima del umbral de descuadre ($2.000).
const M = 1_000_000;
const HOJA: GridHoja = {
  nombre: "Balance",
  filas: [
    ["Código", "Nombre", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
    ["1", "ACTIVO", 0, 1000 * M, 0, 1000 * M],
    ["11", "EFECTIVO", 0, 1000 * M, 0, 1000 * M],
    ["1105", "CAJA", 0, 1000 * M, 0, 1000 * M],
    ["110505", "CAJA GENERAL", 0, 600 * M, 0, 600 * M],
    ["110510", "CAJA MENOR", 0, 400 * M, 0, 400 * M],
    ["2", "PASIVO", 0, 0, 400 * M, -400 * M],
    ["23", "CUENTAS POR PAGAR", 0, 0, 400 * M, -400 * M],
    ["2335", "COSTOS Y GASTOS POR PAGAR", 0, 0, 400 * M, -400 * M],
    ["233505", "PROVEEDORES", 0, 0, 400 * M, -400 * M],
    ["3", "PATRIMONIO", 0, 0, 600 * M, -600 * M],
    ["31", "CAPITAL SOCIAL", 0, 0, 600 * M, -600 * M],
    ["3105", "CAPITAL SUSCRITO Y PAGADO", 0, 0, 600 * M, -600 * M],
    ["310505", "CAPITAL AUTORIZADO", 0, 0, 600 * M, -600 * M],
  ],
};

// Balance cuadrado salvo por dos cosas del ERP: la columna G trae otra cifra
// (presupuesto) y la cuenta 120505 viene listada bajo 1105, antes de su padre real
// 1205, que por eso queda sin hijos (y como movimiento).
const fila = (codigo: string, nombre: string, si: number, d: number, c: number, presupuesto: number) =>
  [codigo, nombre, si * M, d * M, c * M, (si + d - c) * M, presupuesto];
const HOJA_AJENA: GridHoja = {
  nombre: "Balance",
  filas: [
    ["Código", "Nombre", "Saldo inicial", "Débitos", "Créditos", "Saldo final", "Presupuesto"],
    fila("1", "ACTIVO", 200, 800, 0, 7),
    fila("11", "EFECTIVO", 100, 600, 0, 3),
    fila("1105", "CAJA", 100, 600, 0, 9),
    fila("110505", "CAJA GENERAL", 100, 300, 0, 1),
    fila("110510", "CAJA MENOR", 0, 300, 0, 4),
    fila("120505", "ACCIONES", 100, 200, 0, 8),
    fila("12", "INVERSIONES", 100, 200, 0, 2),
    fila("1205", "ACCIONES", 100, 200, 0, 6),
    fila("2", "PASIVO", -150, 0, 250, 5),
    fila("23", "CUENTAS POR PAGAR", -150, 0, 250, 5),
    fila("2335", "COSTOS Y GASTOS POR PAGAR", -150, 0, 250, 5),
    fila("233505", "PROVEEDORES", -150, 0, 250, 5),
    fila("3", "PATRIMONIO", -50, 0, 550, 5),
    fila("31", "CAPITAL SOCIAL", -50, 0, 550, 5),
    fila("3105", "CAPITAL SUSCRITO Y PAGADO", -50, 0, 550, 5),
    fila("310505", "CAPITAL AUTORIZADO", -50, 0, 550, 5),
  ],
};

// El saldo inicial del archivo ya no cuadra: el activo arranca 80 millones por
// encima del pasivo más el patrimonio (p. ej. un resultado sin trasladar).
const HOJA_SALDO_INICIAL: GridHoja = {
  nombre: "Balance",
  filas: [
    ["Código", "Nombre", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
    fila("1", "ACTIVO", 280, 700, 0, 0).slice(0, 6),
    fila("11", "EFECTIVO", 280, 700, 0, 0).slice(0, 6),
    fila("1105", "CAJA", 280, 700, 0, 0).slice(0, 6),
    fila("110505", "CAJA GENERAL", 180, 400, 0, 0).slice(0, 6),
    fila("110510", "CAJA MENOR", 100, 300, 0, 0).slice(0, 6),
    fila("2", "PASIVO", -150, 0, 200, 0).slice(0, 6),
    fila("23", "CUENTAS POR PAGAR", -150, 0, 200, 0).slice(0, 6),
    fila("2335", "COSTOS Y GASTOS POR PAGAR", -150, 0, 200, 0).slice(0, 6),
    fila("233505", "PROVEEDORES", -150, 0, 200, 0).slice(0, 6),
    fila("3", "PATRIMONIO", -50, 0, 500, 0).slice(0, 6),
    fila("31", "CAPITAL SOCIAL", -50, 0, 500, 0).slice(0, 6),
    fila("3105", "CAPITAL SUSCRITO Y PAGADO", -50, 0, 500, 0).slice(0, 6),
    fila("310505", "CAPITAL AUTORIZADO", -50, 0, 500, 0).slice(0, 6),
  ],
};

function spec(over: Partial<SpecCarga> = {}): SpecCarga {
  return {
    hoja: "Balance",
    filaEncabezado: 1,
    primeraFilaDatos: 2,
    columnas: { codigo: 1, codigoFragmentos: [], nombre: 2, saldoInicial: 3, debitos: 4, creditos: 5, saldoFinal: 6, saldoFinalDebito: 0, saldoFinalCredito: 0, tercero: 0 },
    signoCredito: "firmado",
    reglaDetalle: { tipo: "prefijo", columna: null, valor: null },
    agregarPorTercero: false,
    prefijoDocumentoTercero: null,
    subtotalesTercero: "auto",
    ...over,
  };
}

const probar = (base: SpecCarga, extra: { correcciones?: CorreccionCuenta[]; imputarSoloHojas?: boolean; maxLecturas?: number } = {}) =>
  probarVariantesLectura({
    hojas: [HOJA],
    params: PARAMS,
    base,
    imputarSoloHojas: extra.imputarSoloHojas ?? false,
    correcciones: extra.correcciones ?? [],
    umbrales: UMBRALES_ALERTAS_DEFECTO,
    maxLecturas: extra.maxLecturas,
  });

describe("probarVariantesLectura", () => {
  it("con la estructura correcta, la lectura actual cuadra y encabeza la lista", async () => {
    const r = await probar(spec());
    expect(r.actual.veredicto.estado).toBe("cuadrado");
    expect(r.actual.cambios).toEqual([]);
    expect(r.variantes[0]).toBe(r.actual);
    expect(r.actual.cuentas).toBe(4);
  });

  it("si la regla de detalle está mal, propone la jerarquía de códigos y esa variante cuadra", async () => {
    const r = await probar(spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }));
    expect(r.actual.veredicto.estado).toBe("descuadrado");
    const mejor = r.variantes[0];
    expect(mejor.veredicto.estado).toBe("cuadrado");
    expect(mejor.cambios.map((c) => c.dimension)).toEqual(["detalle"]);
    expect(mejor.aplicableEnEditor).toBe(true);
    expect(mejor.config.spec.reglaDetalle.tipo).toBe("prefijo");
    // Las cuentas padre pasan a agrupadoras: no es «dejar cuentas por fuera».
    expect(mejor.advertencia).toBeNull();
  });

  it("detecta una corrección guardada que daña la lectura y la marca como opción del cliente", async () => {
    // Forzar la agrupadora 1105 como movimiento duplica la caja en el activo.
    const cajaComoMovimiento: CorreccionCuenta = { cuenta: "1105", nombre: null, tipoFilaForzado: "movimiento", desacoplada: null, omitida: null };
    const r = await probar(spec(), { correcciones: [cajaComoMovimiento] });
    expect(r.actual.veredicto.estado).toBe("descuadrado");
    const sinCorrecciones = r.variantes.find((v) => v.cambios.some((c) => c.dimension === "correcciones"));
    expect(sinCorrecciones?.veredicto.estado).toBe("cuadrado");
    expect(sinCorrecciones?.aplicableEnEditor).toBe(false);
    expect(r.variantes[0]).toBe(sinCorrecciones);
  });

  it("recuperar cuentas omitidas no cuenta como dejar cuentas por fuera", async () => {
    const omitirCajaMenor: CorreccionCuenta = { cuenta: "110510", nombre: null, tipoFilaForzado: null, desacoplada: null, omitida: true };
    const r = await probar(spec(), { correcciones: [omitirCajaMenor] });
    expect(r.actual.advertencia).toBeNull();
    const sinCorrecciones = r.variantes.find((v) => v.cambios.some((c) => c.dimension === "correcciones"));
    expect(sinCorrecciones?.cuentas).toBe(r.actual.cuentas + 1);
    expect(sinCorrecciones?.advertencia).toBeNull();
  });

  it("combina dos arreglos aunque uno de ellos no mejore nada por sí solo", async () => {
    const cajaComoMovimiento: CorreccionCuenta = { cuenta: "1105", nombre: null, tipoFilaForzado: "movimiento", desacoplada: null, omitida: null };
    const r = await probar(spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }), { correcciones: [cajaComoMovimiento] });
    const mejor = r.variantes[0];
    expect(mejor.veredicto.estado).toBe("cuadrado");
    expect(mejor.cambios.map((c) => c.dimension).sort()).toEqual(["correcciones", "detalle"]);
    expect(mejor.aplicableEnEditor).toBe(false);
  });

  it("marca sin efecto las opciones que no cambian nada en el archivo", async () => {
    const r = await probar(spec());
    const soloHojas = r.variantes.find((v) => v.cambios.some((c) => c.dimension === "soloHojas"));
    expect(soloHojas?.sinEfecto).toBe(true);
    expect(r.actual.sinEfecto).toBe(false);
  });

  it("no pasa del tope de lecturas", async () => {
    const r = await probar(spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }), { maxLecturas: 2 });
    expect(r.variantes.length).toBeLessThanOrEqual(2);
    expect(r.lecturas).toBeLessThanOrEqual(2);
  });

  it("la vista conserva la lectura actual, oculta las variantes sin efecto y explica los descuadres", async () => {
    const r = await probar(spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }));
    const vista = vistaPruebaVariantes(r, { segundos: 0.1, correccionesCliente: 0, imputarSoloHojasCliente: false, maxVariantes: 1 });
    expect(vista.variantes).toHaveLength(2);
    expect(vista.variantes[0].estado).toBe("cuadrado");
    const actual = vista.variantes.find((v) => v.esActual);
    expect(actual?.estado).toBe("descuadrado");
    expect(actual?.motivos.length).toBeGreaterThan(0);
    expect(vista.variantes.every((v) => !vista.sinEfecto.includes(v.cambios.join(" + ")) || v.esActual)).toBe(true);
  });

  it("encuentra las columnas de montos por el cuadre de cada fila aunque el saldo final apunte a otra columna", async () => {
    // La columna G («Presupuesto») trae cifras pequeñas: leída como saldo final,
    // el borrador "cuadra" con montos que no son los del balance.
    const r = await probarVariantesLectura({
      hojas: [HOJA_AJENA],
      params: PARAMS,
      base: spec({ columnas: { ...spec().columnas, saldoFinal: 7 } }),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.actual.cuadranFilas).toBe(0);
    const mejor = r.variantes[0];
    expect(mejor.cambios[0].dimension).toBe("columnas");
    expect(mejor.config.spec.columnas.saldoFinal).toBe(6);
    expect(mejor.cuadranFilas).toBe(1);
  });

  it("si ninguna variante cuadra, propone los arreglos por cuenta del borrador y prefiere mover a omitir", async () => {
    const r = await probarVariantesLectura({
      hojas: [HOJA_AJENA],
      params: PARAMS,
      base: spec(),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.variantes[0].veredicto.estado).toBe("descuadrado");
    expect(r.arreglos?.despues.veredicto.estado).toBe("cuadrado");
    expect(r.arreglos?.pasos.map((p) => p.texto)).toEqual([
      "Convertir en agrupadora la cuenta 1205",
      "Mover la cuenta 120505 bajo 1205",
    ]);
    expect(r.arreglos?.correcciones).toEqual([
      { cuenta: "1205", nombre: null, tipoFilaForzado: "agrupadora", desacoplada: null, omitida: null },
      { cuenta: "120505", nombre: null, tipoFilaForzado: null, desacoplada: null, omitida: null, padreCodigo: "1205" },
    ]);
    expect(r.diagnostico).toBeNull();
    const vista = vistaPruebaVariantes(r, { segundos: 1, correccionesCliente: 0, imputarSoloHojasCliente: false });
    expect(vista.arreglos?.estado).toBe("cuadrado");
    expect(vista.arreglos?.memorizables).toBe(2);
  });

  it("dice cuál de las correcciones guardadas es la que estorba", async () => {
    const cajaComoMovimiento: CorreccionCuenta = { cuenta: "1105", nombre: null, tipoFilaForzado: "movimiento", desacoplada: null, omitida: null };
    const inofensiva: CorreccionCuenta = { cuenta: "233505", nombre: null, tipoFilaForzado: null, desacoplada: true, omitida: null };
    const r = await probar(spec(), { correcciones: [inofensiva, cajaComoMovimiento] });
    const sinCaja = r.variantes.find((v) => v.config.sinCorreccionDe.join() === "1105");
    expect(sinCaja?.veredicto.estado).toBe("cuadrado");
    expect(sinCaja?.cambios[0].etiqueta).toBe("Sin la corrección guardada de 1105 (forzada a movimiento)");
    const sinProveedores = r.variantes.find((v) => v.config.sinCorreccionDe.join() === "233505");
    expect(sinProveedores?.veredicto.estado).toBe("descuadrado");
    const vista = vistaPruebaVariantes(r, { segundos: 1, correccionesCliente: 2, imputarSoloHojasCliente: false, maxVariantes: 20 });
    expect(vista.variantes.find((v) => v.id === sinCaja?.id)?.quitarCorreccionesDe).toEqual(["1105"]);
  });

  it("cuando el saldo inicial del archivo no cuadra, lo diagnostica como del archivo y no lo tapa omitiendo cuentas", async () => {
    const r = await probarVariantesLectura({
      hojas: [HOJA_SALDO_INICIAL],
      params: PARAMS,
      base: spec(),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.variantes[0].veredicto.estado).toBe("descuadrado");
    expect(r.arreglos?.despues.veredicto.estado ?? "descuadrado").toBe("descuadrado");
    expect(r.diagnostico?.causa).toBe("archivo");
    expect(r.diagnostico?.hallazgos.map((h) => h.clave)).toContain("saldo_inicial");
  });

  it("si el borrador reproduce los totales por clase del archivo y aun así la ecuación no cuadra, el archivo no cuadra por sí mismo", async () => {
    // Solo saldo final: el activo trae 1.000 y pasivo + patrimonio 900, y las filas
    // de clase (1, 2, 3) dicen lo mismo que el detalle.
    const soloSaldo: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Nombre", "Saldo final"],
        ["1", "ACTIVO", 1000 * M],
        ["1105", "CAJA", 1000 * M],
        ["110505", "CAJA GENERAL", 600 * M],
        ["110510", "CAJA MENOR", 400 * M],
        ["2", "PASIVO", -400 * M],
        ["2335", "COSTOS Y GASTOS POR PAGAR", -400 * M],
        ["233505", "PROVEEDORES", -400 * M],
        ["3", "PATRIMONIO", -500 * M],
        ["3105", "CAPITAL SUSCRITO Y PAGADO", -500 * M],
        ["310505", "CAPITAL AUTORIZADO", -500 * M],
      ],
    };
    const r = await probarVariantesLectura({
      hojas: [soloSaldo],
      params: PARAMS,
      base: spec({ columnas: { ...spec().columnas, saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 3 } }),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.variantes[0].veredicto.estado).toBe("descuadrado");
    expect(r.diagnostico?.causa).toBe("archivo");
    expect(r.diagnostico?.hallazgos.map((h) => h.clave)).toContain("totales_archivo");
  });

  it("incluye de nuevo una fila tachada como «Cuenta + NIT» cuando son dos registros con el mismo valor", async () => {
    // 110510 viene dos veces (dos centros de costo) con los mismos valores: la regla
    // «Cuenta + NIT» toma la segunda como detalle de la primera y la tacha.
    const dosCentros: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Nombre", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
        ["1", "ACTIVO", 0, 1000 * M, 0, 1000 * M],
        ["11", "EFECTIVO", 0, 1000 * M, 0, 1000 * M],
        ["1105", "CAJA", 0, 1000 * M, 0, 1000 * M],
        ["110505", "CAJA GENERAL", 0, 600 * M, 0, 600 * M],
        ["110510", "CAJA MENOR", 0, 200 * M, 0, 200 * M],
        ["110510", "CAJA MENOR", 0, 200 * M, 0, 200 * M],
        ["2", "PASIVO", 0, 0, 400 * M, -400 * M],
        ["23", "CUENTAS POR PAGAR", 0, 0, 400 * M, -400 * M],
        ["2335", "COSTOS Y GASTOS POR PAGAR", 0, 0, 400 * M, -400 * M],
        ["233505", "PROVEEDORES", 0, 0, 400 * M, -400 * M],
        ["3", "PATRIMONIO", 0, 0, 600 * M, -600 * M],
        ["31", "CAPITAL SOCIAL", 0, 0, 600 * M, -600 * M],
        ["3105", "CAPITAL SUSCRITO Y PAGADO", 0, 0, 600 * M, -600 * M],
        ["310505", "CAPITAL AUTORIZADO", 0, 0, 600 * M, -600 * M],
      ],
    };
    const r = await probarVariantesLectura({
      hojas: [dosCentros],
      params: PARAMS,
      base: spec(),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.variantes[0].veredicto.estado).toBe("descuadrado");
    expect(r.arreglos?.pasos.map((p) => p.texto)).toEqual(["Incluir de nuevo la cuenta 110510"]);
    expect(r.arreglos?.despues.veredicto.estado).toBe("cuadrado");
    expect(r.arreglos?.correcciones).toEqual([{ cuenta: "110510", nombre: null, tipoFilaForzado: null, desacoplada: null, omitida: false }]);
  });

  it("respeta el tiempo de la búsqueda y avisa que se cortó", async () => {
    let reloj = 0;
    const r = await probarVariantesLectura({
      hojas: [HOJA],
      params: PARAMS,
      base: spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
      limiteMs: 1000,
      // Cada consulta del reloj avanza medio segundo.
      ahora: () => (reloj += 500),
      ceder: async () => {},
    });
    expect(r.agotada).toBe(true);
    expect(r.evaluadas).toBeLessThan(4);
  });

  it("no propone otra hoja del libro si la elegida se deja leer (otra hoja puede ser otro mes)", async () => {
    const otroMes: GridHoja = { ...HOJA, nombre: "Junio" };
    const leer = (base: SpecCarga) =>
      probarVariantesLectura({ hojas: [HOJA_AJENA, otroMes], params: PARAMS, base, imputarSoloHojas: false, correcciones: [], umbrales: UMBRALES_ALERTAS_DEFECTO });
    const r = await leer(spec());
    expect(r.variantes.some((v) => v.cambios.some((c) => c.dimension === "hoja"))).toBe(false);
  });

  it("si la estructura no lee ninguna cuenta, sigue buscando: otra hoja u otra columna de código", async () => {
    const notas: GridHoja = { nombre: "Notas", filas: [["Notas a los estados financieros"], ["Ver anexo"]] };
    const r = await probarVariantesLectura({
      hojas: [notas, HOJA],
      params: PARAMS,
      base: spec({ hoja: "Notas" }),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(r.actual.cuentas).toBe(0);
    expect(r.variantes[0].veredicto.estado).toBe("cuadrado");
    expect(r.variantes[0].config.spec.hoja).toBe("Balance");

    const nombres = await probarVariantesLectura({
      hojas: [HOJA],
      params: PARAMS,
      base: spec({ columnas: { ...spec().columnas, codigo: 2, nombre: 1 } }),
      imputarSoloHojas: false,
      correcciones: [],
      umbrales: UMBRALES_ALERTAS_DEFECTO,
    });
    expect(nombres.variantes[0].veredicto.estado).toBe("cuadrado");
    expect(nombres.variantes[0].config.spec.columnas.codigo).toBe(1);
  });
});
