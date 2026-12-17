import { describe, expect, it } from "vitest";
import type { FilaBorrador, NodoBorrador } from "./borrador";
import { construirVistaBorrador } from "./borrador-vm";
import { esAlertaNodo, estadoValidacionBorrador } from "./alerta-borrador";
import { UMBRALES_ALERTAS_DEFECTO } from "./umbrales-alertas";
import {
  controlPorCuentaDelMapeo,
  controlPorCuentaDesdeFilas,
  diferenciaControl,
} from "./control-cuenta";
import { ACCION_CONTROL_POR_CUENTA } from "./extraccion/transformar";

let n = 0;
function fila(
  codigo: string,
  tipoFila: FilaBorrador["tipoFila"],
  [si, db, cr, sf]: [number, number, number, number],
  extra: Partial<FilaBorrador> = {},
): FilaBorrador {
  return {
    filaNum: ++n, codigo, codigoCrudo: codigo, nombre: `Cuenta ${codigo}`, nivel: null, tipoFila,
    saldoInicial: si, debitos: db, creditos: cr, saldoFinal: sf, ...extra,
  };
}

function balance(): FilaBorrador[] {
  n = 0;
  return [
    fila("1", "agrupadora", [105_001_000, 2_000_500, 1_000_200, 156_001_800]),
    fila("11", "agrupadora", [105_001_000, 2_000_500, 1_000_200, 156_001_800]),
    fila("1105", "agrupadora", [105_001_000, 2_000_500, 1_000_200, 156_001_800]),
    fila("110505", "movimiento", [1_000, 500, 200, 1_300]), // cuadra
    fila("110510", "descuadre", [5_000_000, 2_000_000, 1_000_000, 50_000_000]), // Δ 44.000.000
    fila("110515", "movimiento", [100_000_000, 0, 0, 100_000_500]), // Δ 500
    fila("2", "agrupadora", [-1_000, 200, 500, -1_300]),
    fila("23", "agrupadora", [-1_000, 200, 500, -1_300]),
    fila("2335", "agrupadora", [-1_000, 200, 500, -1_300]),
    fila("233505", "movimiento", [-1_000, 200, 500, -1_300]), // cuadra (naturaleza crédito firmada)
  ];
}

const aplanar = (arbol: NodoBorrador[]): NodoBorrador[] => arbol.flatMap((x) => [x, ...aplanar(x.hijos)]);
const nodo = (arbol: NodoBorrador[], codigo: string) => aplanar(arbol).find((x) => x.codigo === codigo)!;

describe("diferenciaControl", () => {
  it("toma la naturaleza que más se acerca", () => {
    expect(diferenciaControl(1_000, 500, 200, 1_300)).toBe(0);
    // Crédito en magnitud: 1.000 − 200 + 500 = 1.300.
    expect(diferenciaControl(1_000, 200, 500, 1_300)).toBe(0);
    expect(diferenciaControl(5_000_000, 2_000_000, 1_000_000, 50_000_000)).toBe(44_000_000);
  });
});

describe("controlPorCuentaDelMapeo", () => {
  it("aplica con saldo inicial y alguna columna de movimientos", () => {
    expect(controlPorCuentaDelMapeo({ columnas: { saldoInicial: 3, debitos: 4, creditos: 5 } })).toBe(true);
    expect(controlPorCuentaDelMapeo({ columnas: { saldoInicial: 3, debitos: 0, creditos: 5 } })).toBe(true);
  });
  it("no aplica sin saldo inicial o sin movimientos", () => {
    expect(controlPorCuentaDelMapeo({ columnas: { saldoInicial: 0, debitos: 4, creditos: 5 } })).toBe(false);
    expect(controlPorCuentaDelMapeo({ columnas: { saldoInicial: 3, debitos: 0, creditos: 0 } })).toBe(false);
  });
  it("sin mapeo por columnas no decide", () => {
    expect(controlPorCuentaDelMapeo(null)).toBeNull();
    expect(controlPorCuentaDelMapeo({ origen: "pdf" })).toBeNull();
  });
});

describe("controlPorCuentaDesdeFilas", () => {
  it("pide saldo inicial y movimientos en alguna cuenta", () => {
    expect(controlPorCuentaDesdeFilas(balance())).toBe(true);
    const sinInicial = balance().map((f) => ({ ...f, saldoInicial: 0 }));
    expect(controlPorCuentaDesdeFilas(sinInicial)).toBe(false);
    const sinMovimientos = balance().map((f) => ({ ...f, debitos: 0, creditos: 0 }));
    expect(controlPorCuentaDesdeFilas(sinMovimientos)).toBe(false);
  });
});

describe("construirVistaBorrador con controlPorCuenta", () => {
  it("marca las cuentas que no cuadran y las deja sumar en el balance", () => {
    const vista = construirVistaBorrador(balance(), { controlPorCuenta: true });
    expect(vista.cuentasSinControl).toBe(2);
    expect(nodo(vista.arbol, "110510").controlNoCuadra).toBe(44_000_000);
    expect(nodo(vista.arbol, "110515").controlNoCuadra).toBe(500);
    expect(nodo(vista.arbol, "110505").controlNoCuadra).toBeUndefined();
    expect(nodo(vista.arbol, "233505").controlNoCuadra).toBeUndefined();
    // Se cargan: cuentan en las filas que suma el balance.
    const contabilizadas = new Set(vista.filasContabilizadas);
    expect(contabilizadas.has(nodo(vista.arbol, "110510").filaNum)).toBe(true);
    expect(contabilizadas.has(nodo(vista.arbol, "110515").filaNum)).toBe(true);
  });

  it("solo señala: las cifras del balance no cambian", () => {
    const sin = construirVistaBorrador(balance());
    const con = construirVistaBorrador(balance(), { controlPorCuenta: true });
    expect(sin.cuentasSinControl).toBe(0);
    expect(con.validacion).toEqual(sin.validacion);
    expect(con.partidaDoble).toEqual(sin.partidaDoble);
    expect(con.filasContabilizadas).toEqual(sin.filasContabilizadas);
  });

  it("no marca las omitidas", () => {
    const filas = balance().map((f) => (f.codigo === "110510" ? { ...f, omitida: true } : f));
    const vista = construirVistaBorrador(filas, { controlPorCuenta: true });
    expect(nodo(vista.arbol, "110510").controlNoCuadra).toBeUndefined();
    expect(vista.cuentasSinControl).toBe(1);
  });
});

describe("validación de la fila que no cuadra su control", () => {
  const vista = construirVistaBorrador(balance(), { controlPorCuenta: true });
  const sinRiesgos = new Set<number>();
  it("desde el umbral es «Alerta»; por debajo, «Informativo»", () => {
    expect(esAlertaNodo(nodo(vista.arbol, "110510"), UMBRALES_ALERTAS_DEFECTO)).toBe(true);
    expect(estadoValidacionBorrador(nodo(vista.arbol, "110510"), UMBRALES_ALERTAS_DEFECTO, sinRiesgos)).toBe("alerta");
    expect(esAlertaNodo(nodo(vista.arbol, "110515"), UMBRALES_ALERTAS_DEFECTO)).toBe(false);
    expect(estadoValidacionBorrador(nodo(vista.arbol, "110515"), UMBRALES_ALERTAS_DEFECTO, sinRiesgos)).toBe("informativa");
    expect(estadoValidacionBorrador(nodo(vista.arbol, "110505"), UMBRALES_ALERTAS_DEFECTO, sinRiesgos)).toBe("ok");
  });
});

describe("excepción de la lectura", () => {
  it("dice que la cuenta se carga", () => {
    expect(ACCION_CONTROL_POR_CUENTA).toMatch(/Se carga con el saldo final del archivo/);
    expect(ACCION_CONTROL_POR_CUENTA).not.toMatch(/no se importa/);
  });
});
