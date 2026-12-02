import { describe, expect, it } from "vitest";
import { declaradoDeBorrador } from "./declarado-borrador";
import { descriptorModulo } from "./descriptores";

const declarado = (codigo: string, spec: unknown) =>
  declaradoDeBorrador(descriptorModulo(codigo)!, spec).map((d) => [d.texto, d.tono]);
const spec = (columnas: Record<string, number>, extra: Record<string, unknown> = {}) =>
  ({ hoja: "H", filaEncabezado: 1, primeraFilaDatos: 2, columnas, ...extra });
const signo = (contenido: string, extra: Record<string, unknown> = {}) =>
  spec({ concepto: 1, valor: 2 }, { signoContenido: { contenido, invertido: false, positivos: 3, negativos: 0, ...extra } });

describe("Ingresos: qué trae el archivo", () => {
  it("cada respuesta con su color: lo que resta se distingue de lo que suma", () => {
    expect(declarado("ING", signo("facturas"))).toEqual([["Solo facturas", "blue"]]);
    expect(declarado("ING", signo("notas_debito"))).toEqual([["Solo notas débito", "blue"]]);
    expect(declarado("ING", signo("notas_credito"))).toEqual([["Solo notas crédito", "warn"]]);
    expect(declarado("ING", signo("devoluciones"))).toEqual([["Solo devoluciones", "warn"]]);
    expect(declarado("ING", signo("mixto"))).toEqual([["Facturas y notas crédito", "ok"]]);
  });
  it("al pasar el puntero dice qué se hizo con el signo", () => {
    expect(declaradoDeBorrador(descriptorModulo("ING")!, signo("notas_credito", { invertido: true }))[0].detalle)
      .toBe("Declarado al cargarlo: Notas crédito · venían en positivo, se cambiaron a negativo.");
  });
  it("un borrador que no lo registró no muestra nada", () => {
    expect(declarado("ING", spec({ concepto: 1, valor: 2 }))).toEqual([]);
    expect(declarado("ING", null)).toEqual([]);
  });
});

it("Activos fijos: costo, depreciación o las dos", () => {
  const de = (contenidoActivos?: string) => declarado("AFI", spec({ grupo: 1, costo: 2 }, contenidoActivos ? { contenidoActivos } : {}));
  expect(de("ambos")).toEqual([["Costo y depreciación", "ok"]]);
  expect(de("costo")).toEqual([["Solo costo", "blue"]]);
  expect(de("depreciacion")).toEqual([["Solo depreciación", "warn"]]);
  expect(de()).toEqual([]);
});

it("Cartera y CxP: el tipo de formato y la moneda si no es pesos", () => {
  const edades = { familias: { edades: [{ columna: 3, etiqueta: "0-30" }, { columna: 4, etiqueta: "31-60" }] } };
  expect(declarado("CAR", spec({ nit: 1, saldo: 2 }, { tipoFormato: "documento" }))).toEqual([["Por documento", "blue"]]);
  expect(declarado("CXP", spec({ nit: 1, saldo: 2 }, { tipoFormato: "edades", ...edades }))).toEqual([["Por edades", "ok"]]);
  // Sin tipo declarado se deduce del mapeo, como en el detalle.
  expect(declarado("CAR", spec({ nit: 1, documento: 2, saldo: 5 }, edades))).toEqual([["Por documento y edades", "ok"]]);
  expect(declarado("CAR", spec({ nit: 1, saldo: 2 }, { tipoFormato: "documento", monedaArchivo: "USD" })))
    .toEqual([["Por documento", "blue"], ["USD", "warn"]]);
  expect(declarado("CAR", null)).toEqual([]);
});

describe("Nómina", () => {
  it("cómo se agrupa y si se separa por centro de costo", () => {
    expect(declarado("NOM", spec({ codigo: 1, valor: 2 }, { agruparPor: "codigo" }))).toEqual([["Por código del concepto", "blue"]]);
    expect(declarado("NOM", spec({ concepto: 1, valor: 2, agrupador: 3 }, { agruparPor: "concepto" })))
      .toEqual([["Por nombre del concepto", "ok"], ["Por centro de costo", "ok"]]);
  });
  it("dice que se respondió «No» a separar por centro", () => {
    const correccion = { erpId: 3, hoja: "H", configurada: false, sinFormatoManual: false, spec: null, respuestas: { separarAgrupador: false } };
    expect(declarado("NOM", spec({ codigo: 1, cuenta: 4, valor: 2 }, { agruparPor: "cuenta", correccion })))
      .toEqual([["Por cuenta contable del cliente", "warn"], ["Sin separar por centro", "ink"]]);
  });
});

it("Inventarios: cómo viene el tipo de inventario", () => {
  expect(declarado("INV", spec({ tipo: 1, valorTotal: 2 }))).toEqual([["Tipo en cada fila", "blue"]]);
  expect(declarado("INV", spec({ tipo: 1, valorTotal: 2 }, { clasificadorModo: "seccion" }))).toEqual([["Tipo en renglón de título", "blue"]]);
  expect(declarado("INV", spec({ tipo: 1, valorTotal: 2 }, { arrastrarClasificador: true }))).toEqual([["Tipo una vez por bloque", "blue"]]);
  expect(declarado("INV", spec({ tipo: 0, valorTotal: 2 }, { clasificadorModo: "global" }))).toEqual([["Un único tipo", "ok"]]);
});
