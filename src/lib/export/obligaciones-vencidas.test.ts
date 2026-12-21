import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { crearExcelObligacionesVencidas, type MetaExcelObligaciones } from "./obligaciones-vencidas";
import type { ObligacionesAntiguasComentadas, TerceroObligacionesComentado } from "@/lib/modulos/cartera/comentarios-obligaciones";

const META: MetaExcelObligaciones = {
  modulo: "Cartera", cliente: "MUMA S.A.S", periodo: "2026-09", version: 3, archivo: "cartera.xlsx",
  fechaCorte: "2026-09-30", enFirme: false, generadoEn: "21/Dic/2026 9:00 a. m.",
};
const tercero = (p: Partial<TerceroObligacionesComentado>): TerceroObligacionesComentado => ({
  clave: "900123456", nombre: "CLIENTE UNO", cantidad: 1, saldo: 100, diasMaximo: 120, comentario: null, cambio: false, marcas: [],
  obligaciones: [{ filaNum: 8, documento: "0001", vencimiento: "2026-06-02", dias: 120, rango: null, valor: 100 }],
  ...p,
});
const datos = (terceros: TerceroObligacionesComentado[], p: Partial<ObligacionesAntiguasComentadas> = {}): ObligacionesAntiguasComentadas => ({
  dias: 90,
  cantidad: terceros.reduce((s, t) => s + t.cantidad, 0),
  saldo: terceros.reduce((s, t) => s + t.saldo, 0),
  terceros,
  atendidos: 0,
  marcasSinTercero: [],
  sinMedir: { cantidad: 0, saldo: 0, rangos: [] },
  sinDatos: { cantidad: 0, terceros: 0, saldo: 0, todo: false },
  ...p,
});
async function abrir(o: ObligacionesAntiguasComentadas, meta = META) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await crearExcelObligacionesVencidas(o, meta)) as unknown as ArrayBuffer);
  const valores = (hoja: string, fila: number) => (wb.getWorksheet(hoja)!.getRow(fila).values as ExcelJS.CellValue[]).slice(1);
  return { wb, valores, nota: (fila: number) => String(wb.getWorksheet("Terceros")!.getCell(fila, 1).value ?? "") };
}

describe("crearExcelObligacionesVencidas", () => {
  it("«Terceros» trae lo de la tarjeta con su comentario y «Obligaciones» el detalle, con sus totales", async () => {
    const { wb, valores, nota } = await abrir(datos([
      tercero({
        cantidad: 2, saldo: 300, diasMaximo: 400,
        comentario: { clave: "900123456", comentario: "Se valida con el cliente", cantidad: 2, saldo: 300, comentadoPor: "Ana", comentadoEn: "20/Dic/2026" },
        obligaciones: [
          { filaNum: 9, documento: "0002", vencimiento: "2025-08-26", dias: 400, rango: null, valor: 200 },
          { filaNum: 8, documento: "0001", vencimiento: "2026-06-02", dias: 120, rango: null, valor: 100 },
        ],
      }),
    ]));
    expect(wb.worksheets.map((h) => h.name)).toEqual(["Terceros", "Obligaciones"]);
    expect(nota(1)).toBe("Obligaciones con más de 90 días de vencidas · Cartera");
    expect(nota(2)).toContain("corte 30/09/2026");
    expect(nota(4)).toContain("ficha del cliente");
    expect(nota(5)).toBe("");
    expect(valores("Terceros", 7)).toEqual(["NIT", "Tercero", "Obligaciones", "Días (máx.)", "Saldo con más de 90 días", "Comentario", "Comentado por", "Fecha del comentario"]);
    expect(valores("Terceros", 8)).toEqual(["900123456", "CLIENTE UNO", 2, 400, 300, "Se valida con el cliente", "Ana", "20/Dic/2026"]);
    expect(valores("Terceros", 9)[4]).toEqual({ formula: "SUBTOTAL(9,E8:E8)", result: 300 });
    // El documento queda como texto: no pierde los ceros de la izquierda.
    expect(valores("Obligaciones", 8)).toEqual(["900123456", "CLIENTE UNO", "0002", new Date("2025-08-26T00:00:00Z"), 400, 200, 9]);
    expect(valores("Obligaciones", 10)[5]).toEqual({ formula: "SUBTOTAL(9,F8:F9)", result: 300 });
  });

  it("medido por rango de edad agrega la columna del rango, y un tercero sin NIT lo dice", async () => {
    const { valores } = await abrir(datos([
      tercero({ clave: "~CONSUMIDOR FINAL", nombre: "Consumidor final", diasMaximo: null, obligaciones: [{ filaNum: 5, documento: null, vencimiento: null, dias: null, rango: "Más de 90", valor: 100 }] }),
      tercero({ clave: "fila:12", nombre: null, obligaciones: [{ filaNum: 12, documento: "F-1", vencimiento: null, dias: 95, rango: null, valor: 100 }] }),
    ]));
    expect(valores("Obligaciones", 7)).toContain("Rango de edad");
    expect(valores("Obligaciones", 8)[0]).toBe("Sin NIT");
    expect(valores("Obligaciones", 8)[1]).toBe("Consumidor final");
    expect(valores("Obligaciones", 8)[5]).toBe("Más de 90");
    expect(valores("Obligaciones", 9)[1]).toBe("Sin tercero");
    expect(valores("Obligaciones", 10)[6]).toEqual({ formula: "SUBTOTAL(9,G8:G9)", result: 200 });
  });

  it("avisa lo que no se pudo medir y con la conciliación en firme dice de dónde es el límite", async () => {
    const { nota } = await abrir(
      datos([tercero({})], { sinMedir: { cantidad: 1, saldo: 800, rangos: ["Más de 60"] }, sinDatos: { cantidad: 2, terceros: 1, saldo: 50, todo: false } }),
      { ...META, enFirme: true },
    );
    expect(nota(4)).toContain("cuando se cerró la conciliación");
    expect(nota(5)).toContain("2 filas de 1 tercero");
    expect(nota(5)).toContain("Más de 60");
  });

  it("las marcas de cuando la alerta las exigía van con el comentario", async () => {
    const marca = { dimension: "antiguedad", cuenta4: "", clave: "900123456", numero: 4, nota: "En cobro jurídico", referenciaAnexo: null, diferencia: 100, comentarioId: null, marcadoPor: "Luis", marcadoEn: "01/Dic/2026", adjuntos: [], noModulares: [] } as unknown as TerceroObligacionesComentado["marcas"][number];
    const { valores } = await abrir(datos([tercero({ marcas: [marca] })]));
    expect(valores("Terceros", 8).slice(5)).toEqual(["Marca 4: En cobro jurídico", "Luis", "01/Dic/2026"]);
  });
});
