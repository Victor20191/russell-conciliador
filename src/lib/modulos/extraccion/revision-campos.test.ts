import { describe, expect, it } from "vitest";
import type { CeldaCruda } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import { ContenidoHoja } from "./contenido-columnas";
import type { SpecModulo } from "./esquema";
import { columnaEnNiif, revisarCampos } from "./revision-campos";
import { transformarModulo } from "./transformar";

const CAR = descriptorModulo("CAR")!;
const TITULOS = ["NIT", "Cliente", "Factura", "Fecha", "Vencimiento", "Saldo", "Sucursal"];
const FILAS: CeldaCruda[][] = Array.from({ length: 20 }, (_, i) => [
  900_100_200 + (i % 5) * 1_111, `Cliente ${"ABCDE"[i % 5]} SAS`, `FE-${1001 + i}`, `2026-0${(i % 8) + 1}-15`, `2026-0${(i % 8) + 2}-15`, 10_000 * (i + 1), null,
]);
const SPEC: SpecModulo = {
  hoja: "H", filaEncabezado: 1, primeraFilaDatos: 2,
  columnas: { nit: 1, nombre: 2, documento: 3, fecha: 4, vencimiento: 5, total: 6 },
  clasificadorModo: "global", tipoFormato: "documento",
};
const revisar = (filas: CeldaCruda[][], spec: SpecModulo = SPEC, titulos: CeldaCruda[] = TITULOS) => {
  const hoja = { nombre: "H", filas: [titulos, ...filas] };
  const sumadas = transformarModulo(CAR, spec, hoja).filas.filter((f) => f.tipoFila === "movimiento");
  return Object.fromEntries(revisarCampos(CAR, hoja, spec, sumadas).map((r) => [r.campo, r]));
};

describe("revisarCampos", () => {
  it("con el mapeo bueno no dice nada", () => expect(revisar(FILAS)).toEqual({}));

  it("una columna vacía: en un campo opcional solo informa", () => {
    const r = revisar(FILAS, { ...SPEC, columnas: { ...SPEC.columnas, sucursal: 7 } });
    expect(Object.keys(r)).toEqual(["sucursal"]);
    expect(r.sucursal).toMatchObject({ nivel: "informa" });
    expect(r.sucursal.detalle).toContain("está vacía en este archivo");
  });
  it("las filas que suman sin NIT: pocas se confirman, la mitad se corrige y una suelta no avisa", () => {
    const sinNit = (cuantas: number) => revisar(FILAS.map((f, i) => (i < cuantas ? [null, ...f.slice(1)] : f))).nit;
    expect(sinNit(1)).toBeUndefined();
    expect(sinNit(4)).toMatchObject({ nivel: "confirmar" });
    expect(sinNit(4).detalle).toContain("4 de 20 de las filas que suman no lo traen");
    expect(sinNit(12)).toMatchObject({ nivel: "corregir" });
  });
  it("el documento sin mapear se confirma; un campo que no identifica la fila solo informa", () => {
    const r = revisar(FILAS, { ...SPEC, columnas: { ...SPEC.columnas, documento: 0, vencimiento: 0 } });
    expect(r.documento).toMatchObject({ nivel: "confirmar", columna: 3 });
    expect(r.vencimiento).toMatchObject({ nivel: "informa", columna: 5 });
  });
});

describe("columnaEnNiif", () => {
  const contenido = new ContenidoHoja({ nombre: "H", filas: [["Costo PCGA", "Costo NIIF", "Costo neto NIIF", "Vida útil PCGA"], [1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]] }, 1);
  it("encuentra el mismo importe en NIIF, y solo desde la otra norma", () => {
    expect(columnaEnNiif(contenido, 1)).toBe(2);
    expect(columnaEnNiif(contenido, 2)).toBe(0);
    expect(columnaEnNiif(contenido, 4)).toBe(0);
  });
});
