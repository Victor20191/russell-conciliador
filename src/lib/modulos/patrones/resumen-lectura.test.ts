import { describe, expect, it } from "vitest";
import { descriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { resumenLecturaVersion } from "./resumen-lectura";

const spec = (columnas: Record<string, number>, extra: Partial<SpecModulo> = {}): SpecModulo =>
  ({ hoja: "H", filaEncabezado: 1, primeraFilaDatos: 2, columnas, ...extra });
const resumen = (codigo: string, s: SpecModulo, encabezado: readonly unknown[], columnaInicial = 0) =>
  resumenLecturaVersion(descriptorModulo(codigo)!, s, encabezado, columnaInicial);

describe("Ingresos", () => {
  // HGI: el ingreso neto no viene en una columna.
  const HGI = ["Concepto", "Documento", "Subtotal", "Dcto. Prods.", "Dcto.  Cial."];
  it("dice la fórmula con los rótulos del archivo, no con letras", () => {
    const s = spec({ concepto: 1, valor: 0 }, { valorFormula: [{ columna: 3, signo: "+" }, { columna: 4, signo: "-" }, { columna: 5, signo: "-" }] });
    expect(resumen("ING", s, HGI)).toEqual([
      "Ingreso neto sin impuestos = Subtotal − Dcto. Prods. − Dcto. Cial.",
      "Concepto en «Concepto»",
    ]);
  });

  it("con una sola columna también, y con un único concepto", () => {
    expect(resumen("ING", spec({ concepto: 0, valor: 3 }, { clasificadorModo: "global" }), HGI)).toEqual([
      "Ingreso neto sin impuestos = Subtotal",
      "Un único concepto para todo el archivo",
    ]);
  });

  it("una columna sin rótulo se nombra por su letra en el archivo", () => {
    const s = spec({ concepto: 1, valor: 0 }, { valorFormula: [{ columna: 3, signo: "+" }, { columna: 4, signo: "-" }] });
    expect(resumen("ING", s, ["", "", "", "Descuento"], 1)).toEqual([
      "Ingreso neto sin impuestos = columna D − Descuento",
      "Concepto en la columna B",
    ]);
  });

  it("una cifra donde va el rótulo no se muestra: la columna se nombra por su letra", () => {
    expect(resumen("ING", spec({ concepto: 1, valor: 2 }), ["Concepto", 5443095.099807539])).toEqual([
      "Ingreso neto sin impuestos = columna B",
      "Concepto en «Concepto»",
    ]);
  });

  it("recorta un rótulo larguísimo", () => {
    const [frase] = resumen("ING", spec({ concepto: 1, valor: 2 }), ["Concepto", "Valor neto de la venta antes de impuestos y retenciones"]);
    expect(frase).toBe("Ingreso neto sin impuestos = Valor neto de la venta antes de impuest…");
  });
});

describe("Activos fijos", () => {
  it("dice costo, depreciación, lo capitalizado y la cuenta dentro del grupo", () => {
    const s = spec({ grupo: 1, costo: 2, depreciacion: 3, valorizacion: 4 }, { prefijoClasificador: 2 });
    expect(resumen("AFI", s, ["Clase", "Costo histórico", "Dep. acum.", "Valoriz."])).toEqual([
      "Costo de adquisición = Costo histórico",
      "Depreciación acumulada = Dep. acum.",
      "Valorización = Valoriz.",
      "Grupo de activo en «Clase»",
      "La cuenta va dentro del grupo, después de 2 caracteres",
    ]);
  });
  it("dice que no trae columna de depreciación", () => {
    expect(resumen("AFI", spec({ grupo: 1, costo: 2 }), ["Clase", "Valor"])).toContain("Sin columna de depreciación");
  });
});

describe("Cartera y CxP", () => {
  const edades = (n: number) => Array.from({ length: n }, (_, i) => ({ columna: 3 + i, etiqueta: i === 0 ? "POR  VENCER" : `${i * 30}` }));
  it("dice qué es cada fila, el saldo, los rangos y el agrupador", () => {
    const s = spec({ nit: 1, total: 2, cuenta: 0 }, { tipoFormato: "edades", familias: { edades: edades(5) }, clasificadorModo: "global" });
    expect(resumen("CAR", s, ["NIT", "Saldo total"])).toEqual([
      "Cada fila es un tercero con su saldo repartido por edades",
      "Saldo = Saldo total",
      "5 rangos de vencimiento, de «POR VENCER» a «120»",
      "Un único clasificador para todo el archivo",
    ]);
  });
  it("por documento, con el tercero en cabecera, signo contrario y en divisa", () => {
    const s = spec({ nit: 1, documento: 2, total: 3 }, { tipoFormato: "documento", terceroModo: "cabecera", invertirSigno: true, monedaArchivo: "USD" });
    expect(resumen("CXP", s, ["Proveedor", "Factura", "Importe"])).toEqual([
      "Cada fila es un documento (factura, nota) del tercero",
      "Saldo = Importe",
      "El tercero va en una fila de título y lo suyo debajo",
      "La deuda viene en negativo",
      "Importes en USD",
    ]);
  });
  it("sin columna de saldo, la suma de los rangos", () => {
    expect(resumen("CAR", spec({ nit: 1, total: 0 }, { tipoFormato: "edades", familias: { edades: edades(3) } }), ["NIT"]))
      .toContain("Saldo = suma de los rangos de vencimiento");
  });
});

describe("Nómina", () => {
  it("un solo valor, con las deducciones por código", () => {
    const s = spec({ codigo: 1, concepto: 2, valor: 3, periodo: 4 }, { codigosDeduccion: [{ desde: 500, hasta: 799 }] });
    expect(resumen("NOM", s, ["Cód.", "Nombre", "Vlr", "AAAAMM"])).toEqual([
      "Valor = Vlr",
      "Deducciones por código: 500-799",
      "Código del concepto en «Cód.» y su nombre en «Nombre»",
      "Período de cada fila en «AAAAMM»",
    ]);
  });
  it("devengo y deducción aparte, concepto en un renglón de título", () => {
    const s = spec({ codigo: 1, devengo: 2, deduccion: 3 }, { clasificadorModo: "seccion" });
    expect(resumen("NOM", s, ["Concepto", "Devengado", "Descuentos"])).toEqual([
      "Devengo = Devengado y deducción = Descuentos",
      "Concepto en un renglón de título, encima de los que agrupa",
      "Sin período por fila",
    ]);
  });
  it("débito y crédito, con cuenta y centro de costo", () => {
    const s = spec({ concepto: 1, debito: 2, credito: 3, cuenta: 4, agrupador: 5, fecha: 6 });
    expect(resumen("NOM", s, ["Detalle", "Debe", "Haber", "Cta", "C. costo", "Fecha"])).toEqual([
      "Débito = Debe y crédito = Haber",
      "Concepto en «Detalle», sin código",
      "Trae la cuenta contable en «Cta»",
      "Centro de costo en «C. costo»",
      "Período de cada fila en «Fecha»",
    ]);
  });
});

describe("Inventarios", () => {
  it("valor total de su columna y el tipo en renglones de título", () => {
    expect(resumen("INV", spec({ tipo: 1, valorTotal: 2 }, { clasificadorModo: "seccion" }), ["Ref", "Costo total"])).toEqual([
      "Valor total = Costo total",
      "Tipo de inventario en un renglón de título, encima de los que agrupa",
    ]);
  });
  it("sin valor total, cantidad por unitario", () => {
    expect(resumen("INV", spec({ tipo: 1, cantidad: 2, valorUnitario: 3 }), ["Grupo", "Cant", "Vr unit"])).toEqual([
      "Valor total = Cant × Vr unit",
      "Tipo de inventario en «Grupo»",
    ]);
  });
  it("con datos mezclados en una celda o en varias filas", () => {
    const s = spec({ tipo: 0, valorTotal: 0 }, {
      clasificadorModo: "global",
      lecturaEstructurada: {
        version: 1,
        registro: { ancla: { columna: 1, operador: "no_vacia" }, maxFilas: 2 },
        campos: [
          { rol: "referencia", fuente: { columna: 1, desplazamientoFila: 0, selector: { tipo: "separador", separador: "-", indice: 1 } } },
          { rol: "valorTotal", fuente: { columna: 2, desplazamientoFila: 1, selector: { tipo: "completa" } } },
        ],
      },
    });
    expect(resumen("INV", s, [])).toEqual([
      "Varios datos en una misma celda",
      "Cada producto ocupa varias filas",
      "Un único tipo de inventario para todo el archivo",
    ]);
  });
});
