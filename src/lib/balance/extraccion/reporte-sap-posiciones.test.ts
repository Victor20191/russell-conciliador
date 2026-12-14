import { describe, it, expect } from "vitest";
import { convertirReporteSapPosiciones, REGLA_REPORTE_SAP_POSICIONES, ubicarReporteSapPosiciones } from "./reporte-sap-posiciones";
import { ingerir, type CeldaCruda, type GridHoja } from "./ingesta";
import { transformarTabular, type ParamsExtraccion } from "./transformar";
import { construirVistaBorrador } from "../borrador-vm";
import type { NodoBorrador } from "../borrador";
import type { MappingSpec } from "./esquema";

// Forma del reporte SAP «Pos. balance/PyG» comparativo de IDOM (marzo 2026), con importes
// pequeños: subtotales al pie de cada posición, 1130 agrupada en la 112, resultado del
// ejercicio calculado dentro del patrimonio (3321) y cerrado contra el PyG (54), posición
// partida 51A y cuentas sin posición (CTASNOASIG) que suman cero.
const ENCABEZADO = ["Pos. balance/PyG", "Texto p.posición balance/PyG", "Total períodos de informe", "Total períodos de comparación", "Desviación absoluta", "Desviación relativa", "Sociedad"];
const f = (pos: string, texto: string, informe: number, comparacion: number): CeldaCruda[] =>
  [pos, texto, informe, comparacion, informe - comparacion, "", texto ? "1022" : ""];

const FILAS: CeldaCruda[][] = [
  ENCABEZADO,
  f("1111", "57000071 Caja Menor Medellín", 100, 100), // F2
  f("1111", "", 100, 100), // F3
  f("111", "", 100, 100), // F4
  f("1130", "47510072 Ret ICA Ventas", 50, 40), // F5
  f("1130", "", 50, 40), // F6
  f("1121", "43000000 Clientes", 1000, 1200), // F7
  f("1121", "", 1000, 1200), // F8
  f("112", "", 1050, 1240), // F9 — incluye la 1130, que por código no le pertenece
  f("11", "", 1150, 1340), // F10
  f("1", "", 1150, 1340), // F11
  f("CTASACTIVO", "", 1150, 1340), // F12
  f("2111", "40000000 Proveedores", -300, -400), // F13
  f("2111", "", -300, -400), // F14
  f("211", "", -300, -400), // F15
  f("21", "", -300, -400), // F16
  f("2", "", -300, -400), // F17
  f("311", "10000000 Capital Ordinario", -500, -500), // F18
  f("311", "", -500, -500), // F19
  f("31", "", -500, -500), // F20
  f("332", "RESULTADO EJERCICIO CALCULADO", 0, 0), // F21
  f("3321", "Pérdidas y ganancias", -350, -440), // F22
  f("3321", "--------------------", 0, 0), // F23
  f("332", "", -350, -440), // F24
  f("33", "", -350, -440), // F25
  f("3", "", -850, -940), // F26
  f("CTASPASIVO", "", -1150, -1340), // F27
  f("411", "70510000 Ventas Extranjero", -2000, -1500), // F28
  f("411", "", -2000, -1500), // F29
  f("41", "", -2000, -1500), // F30
  f("CTAS INGRE", "", -2000, -1500), // F31
  f("511", "64000000 Retribución Fija", 1000, 700), // F32
  f("511", "", 1000, 700), // F33
  f("516", "62500001 Seguro RC", 300, 200), // F34
  f("516", "", 300, 200), // F35
  f("51A", "68060000 Amort. Software", 350, 160), // F36
  f("51A", "", 350, 160), // F37
  f("51", "", 1650, 1060), // F38
  f("54", "", 350, 440), // F39 — cierre del PyG contra el resultado
  f("CTAS GASTO", "", 2000, 1500), // F40
  f("CTASNOASIG", "90000000 Conversión GL", -10, -10), // F41
  f("CTASNOASIG", "A6072100 Gastos por Subproyectos", 10, 10), // F42
  f("CTASNOASIG", "", 0, 0), // F43
];

const hojaSap = (filas: CeldaCruda[][] = FILAS): GridHoja => ({ nombre: "BALANCE MARZO", filas });

const PARAMS: ParamsExtraccion = { nit: null, periodoInicial: "2026-03-01", periodoFinal: "2026-03-31", estandar: "AUTO" };

const SPEC: MappingSpec = {
  hoja: "BALANCE MARZO",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { codigo: 1, codigoFragmentos: [], nombre: 2, saldoInicial: 3, debitos: 4, creditos: 5, saldoFinal: 6, saldoFinalDebito: 0, saldoFinalCredito: 0, tercero: 0 },
  signoCredito: "firmado",
  reglaDetalle: { tipo: "prefijo", columna: null, valor: null },
  agregarPorTercero: false,
  prefijoDocumentoTercero: null,
  subtotalesTercero: "auto",
  nit: { valor: null, fuente: "NINGUNO" },
  periodoInicial: { valor: null, fuente: "NINGUNO" },
  periodoFinal: { valor: null, fuente: "NINGUNO" },
  estandar: "AUTO",
  importable: true,
  motivoNoImportable: null,
  excepciones: [],
  confianza: 0.9,
  notas: null,
};

const nodos = (arbol: NodoBorrador[]): NodoBorrador[] => arbol.flatMap((n) => [n, ...nodos(n.hijos)]);

describe("reporte SAP de posiciones de balance (comparativo)", () => {
  it("reconoce el encabezado y deja intacta una hoja que no lo es", () => {
    expect(ubicarReporteSapPosiciones(hojaSap())).toEqual({ filaEncabezado: 0, columnas: { posicion: 0, texto: 1, informe: 2, comparacion: 3 } });
    const balance: GridHoja = { nombre: "Balance", filas: [["Cuenta", "Nombre", "Saldo inicial", "Débitos", "Créditos", "Saldo final"], ["110505", "Caja", 0, 1, 0, 1]] };
    expect(convertirReporteSapPosiciones(balance)).toBe(balance);
  });

  it("arma cada cuenta con posición + cuenta y saca débitos y créditos de la desviación", () => {
    const hoja = convertirReporteSapPosiciones(hojaSap());
    expect(hoja.filas).toHaveLength(FILAS.length); // fila por fila: «Fila N» es la del archivo
    expect(hoja.filas[0]).toEqual(["Cuenta", "Nombre de la cuenta", "Saldo inicial", "Débitos", "Créditos", "Saldo final"]);
    expect(hoja.filas[1]).toEqual(["111157000071", "Caja Menor Medellín", 100, 0, 0, 100]);
    expect(hoja.filas[4]).toEqual(["113047510072", "Ret ICA Ventas", 40, 10, 0, 50]);
    expect(hoja.filas[6]).toEqual(["112143000000", "Clientes", 1200, 0, 200, 1000]);
    expect(hoja.filas[12]).toEqual(["211140000000", "Proveedores", -400, 100, 0, -300]);
    expect(hoja.filas[27]).toEqual(["41170510000", "Ventas Extranjero", -1500, 0, 500, -2000]);
    // La letra de la posición partida se quita: 51A → 51.
    expect(hoja.filas[35]).toEqual(["5168060000", "Amort. Software", 160, 190, 0, 350]);
  });

  it("deja los subtotales al pie con la suma de lo que se carga y quita los que el código no contiene", () => {
    const hoja = convertirReporteSapPosiciones(hojaSap());
    const codigos = hoja.filas.map((fila) => fila[0] ?? "");
    expect(codigos.filter((c) => String(c).startsWith("TOTAL"))).toEqual([
      "TOTAL 1111", "TOTAL 111", "TOTAL 1130", "TOTAL 1121", "TOTAL 11", "TOTAL 1",
      "TOTAL 2111", "TOTAL 211", "TOTAL 21", "TOTAL 2",
      "TOTAL 311", "TOTAL 31", "TOTAL 3",
      "TOTAL 411", "TOTAL 41", "TOTAL 4",
      "TOTAL 511", "TOTAL 51", "TOTAL 5",
    ]);
    expect(hoja.filas[8]).toEqual([]); // 112 agrupa la 1130, que no empieza por 112
    expect(hoja.filas[34]).toEqual([]); // 516: «51» + 68060000 también empieza por 516
    expect(hoja.filas[25]).toEqual(["TOTAL 3", "Patrimonio", -500, 0, 0, -500]); // sin el resultado calculado
    expect(hoja.filas[30]).toEqual(["TOTAL 4", "Ingresos", -1500, 0, 500, -2000]); // en «CTAS INGRE»
    expect(hoja.filas[39]).toEqual(["TOTAL 5", "Gastos", 1060, 590, 0, 1650]); // en «CTAS GASTO», sin el 54
    for (const r of [20, 21, 22, 23, 24, 38, 40, 41, 42]) expect(hoja.filas[r]).toEqual([]);
  });

  it("carga un balance cuadrado: sin el resultado doble ni las cuentas sin posición", () => {
    const hoja = convertirReporteSapPosiciones(hojaSap());
    const r = transformarTabular(SPEC, [hoja], PARAMS);
    expect(r.importReady.map((c) => c.code)).toEqual([
      "111157000071", "113047510072", "112143000000", "211140000000", "31110000000",
      "41170510000", "51164000000", "51662500001", "5168060000",
    ]);
    expect(r.cuadre.partidaDobleCuadra).toBe(true);
    expect(r.cuadre.sumaDebitos).toBe(700);
    const vista = construirVistaBorrador(r.filasCrudas.map((fila) => ({ ...fila })));
    expect(vista.validacion.ecuacionCuadra).toBe(true);
    expect(vista.validacion.resultado).toBe(350);
    expect(nodos(vista.arbol).filter((n) => n.descuadre)).toEqual([]);
    expect(vista.arbol.map((n) => n.codigo)).toEqual(["1", "2", "3", "4", "5"]);

    const aviso = r.excepciones.find((e) => e.regla === REGLA_REPORTE_SAP_POSICIONES);
    expect(aviso?.accion).toContain("1111 + 57000071 → 111157000071");
    expect(aviso?.accion).toContain("3321 «Pérdidas y ganancias»");
    expect(aviso?.accion).toContain("54 «Posición 54 sin cuentas»");
    expect(aviso?.accion).toContain("las 2 cuentas sin posición asignada (CTASNOASIG), que suman cero");
  });

  it("avisa si las cuentas sin posición no suman cero", () => {
    const filas = FILAS.map((fila) => [...fila]);
    filas[41] = f("CTASNOASIG", "A6072100 Gastos por Subproyectos", 15, 10);
    const hoja = convertirReporteSapPosiciones(hojaSap(filas));
    expect(hoja.lecturaConvertida?.accion).toContain("NO suman cero: 5 al corte y 0 al mes anterior");
  });

  it("llega convertido desde la lectura del archivo", async () => {
    const csv = FILAS.map((fila) => fila.map((c) => String(c ?? "")).join(";")).join("\n");
    const ingesta = await ingerir(new TextEncoder().encode(csv).buffer as ArrayBuffer, "idom.csv");
    if (ingesta.modo !== "tabular") throw new Error("se esperaba una grilla");
    expect(ingesta.hojas[0].filas[1]).toEqual(["111157000071", "Caja Menor Medellín", 100, 0, 0, 100]);
    expect(ingesta.hojas[0].lecturaConvertida?.regla).toBe(REGLA_REPORTE_SAP_POSICIONES);
  });
});
