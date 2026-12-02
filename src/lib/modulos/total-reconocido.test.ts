import { describe, expect, it } from "vitest";
import { descriptorModulo } from "./descriptores";
import { lecturaParaCorregir } from "./correccion-lectura";
import { formulaValorDeLote, respondioSinTotal, totalReconocido } from "./total-reconocido";

const ING = descriptorModulo("ING")!;
const loteCon = (total: { trae: boolean | null; columna?: number; fila?: number } | null, extra: Record<string, unknown> = {}) => ({
  specJson: {
    ...extra,
    correccion: lecturaParaCorregir({
      erpId: 7, hoja: "Table 1", configurada: false, sinFormatoManual: false, spec: null, respuestas: { total },
    }),
  },
  origenExtraccion: "patron",
});
const FORMULA = " · valor = Subtotal − Dcto. Prods. − Dcto. Cial.";
const fila = (extra: object = {}) => ({
  filaNum: 2_293,
  clasificador: "GLOBAL",
  datos: { tercero: "TOTAL GENERAL", documento: "Nro. Clientes" } as Record<string, unknown>,
  motivo: "gran_total:rotulo,negrita",
  ...extra,
});

describe("totalReconocido («No trae total» y el borrador igual compara)", () => {
  it("con «No» dice qué fila se reconoció, por qué texto y con qué fórmula", () => {
    expect(totalReconocido(ING, loteCon({ trae: false }, { detalleValor: FORMULA }), fila())).toEqual({
      filaNum: 2_293, por: "texto", rotulo: "TOTAL GENERAL", formula: "Subtotal − Dcto. Prods. − Dcto. Cial.",
    });
  });

  it("no avisa si se ubicó la celda, si no hay total o si la fila se marcó a mano en el borrador", () => {
    expect(totalReconocido(ING, loteCon({ trae: true, columna: 10, fila: 2_293 }), fila())).toBeNull();
    expect(totalReconocido(ING, loteCon({ trae: false }), null)).toBeNull();
    expect(totalReconocido(ING, loteCon({ trae: false }), fila({ tipoFilaForzado: "total" }))).toBeNull();
  });

  it("no avisa en un borrador leído sin patrón (no se pregunta) ni en uno anterior, sin la respuesta guardada", () => {
    expect(totalReconocido(ING, { ...loteCon({ trae: false }), origenExtraccion: "manual" }, fila())).toBeNull();
    expect(totalReconocido(ING, { specJson: {}, origenExtraccion: "patron" }, fila())).toBeNull();
    expect(respondioSinTotal(null, "patron")).toBe(false);
  });

  it("sin el texto en sus columnas distingue el rótulo del importe", () => {
    const sinTexto = { datos: { tercero: null } };
    expect(totalReconocido(ING, loteCon({ trae: false }), fila({ ...sinTexto, motivo: "gran_total:rotulo" }))?.por).toBe("rotulo");
    expect(totalReconocido(ING, loteCon({ trae: false }), fila({ ...sinTexto, motivo: "gran_total:cola,sin_detalle,aritmetica" }))?.por).toBe("importe");
  });
});

describe("formulaValorDeLote", () => {
  it("toma solo la fórmula, sin la confirmación del IVA, y null cuando el valor es una columna", () => {
    expect(formulaValorDeLote({ detalleValor: `${FORMULA} · valor de «Neto» confirmado sin IVA` })).toBe("Subtotal − Dcto. Prods. − Dcto. Cial.");
    expect(formulaValorDeLote({ detalleValor: " · valor de «Neto» confirmado sin IVA" })).toBeNull();
    expect(formulaValorDeLote({})).toBeNull();
    expect(formulaValorDeLote(null)).toBeNull();
  });
});
