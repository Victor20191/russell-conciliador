import { describe, expect, it } from "vitest";
import { corteDelArchivo, mesesEnTexto } from "./corte-archivo";

const AHORA = new Date("2026-12-19T15:00:00Z");
const corte = (p: { titulos?: unknown[]; nombre?: string; filas?: Record<string, unknown>[] }) => corteDelArchivo({
  nombreArchivo: p.nombre ?? null,
  hoja: { filas: [...(p.titulos ?? []).map((t) => [t]), ["NIT", "Saldo"]] as never },
  filaEncabezado: (p.titulos?.length ?? 0) + 1,
  filas: (p.filas ?? []).map((datos) => ({ datos })),
  ahora: AHORA,
});

describe("mesesEnTexto", () => {
  it.each([
    ["A 31 de diciembre de 2025", ["2025-12"]],
    ["Fecha de Análisis: Septiembre 30 de 2026", ["2026-09"]],
    ["DICIEMBRE 2025", ["2025-12"]],
    ["CARTERA DIC-2025", ["2025-12"]],
    ["Corte 2025-12-31", ["2025-12"]],
    ["Del 01/01/2025 al 31/12/2025", ["2025-12"]],
    ["Período 202509", ["2025-09"]],
    ["Balance 09/2026", ["2026-09"]],
    // Un día cualquiera no es un corte: es cuándo se imprimió.
    ["2026-01-14", []],
    ["5 de febrero de 2026", []],
    ["INDAER AVIATION TECHNICAL SERVICES S.A.S.", []],
  ])("%s", (texto, meses) => expect(mesesEnTexto(texto)).toEqual(meses));
});

describe("corteDelArchivo", () => {
  const conDias = (vencimiento: string, diasVencidos: number) => ({ vencimiento, diasVencidos });

  it("manda vencimiento + días vencidos, si da un fin de mes", () => {
    const filas = [conDias("2026-09-20", 10), conDias("2026-08-31", 30), conDias("2026-09-15", 15)];
    expect(corte({ filas, titulos: ["A 31 de agosto de 2026"] })).toEqual({ mes: "2026-09", origen: "los días vencidos del archivo" });
  });
  it("un reporte calculado a mitad de mes no dice su mes: se sigue buscando", () => {
    const filas = [conDias("2026-07-01", 6), conDias("2026-06-27", 10), conDias("2026-06-07", 30)];
    expect(corte({ filas })).toBeNull();
    expect(corte({ filas, nombre: "Cartera junio 2026.xlsx" })).toEqual({ mes: "2026-06", origen: "el nombre del archivo" });
  });
  it("en un rango, el último mes; y nunca la fecha de impresión ni un mes que no ha llegado", () => {
    expect(corte({ titulos: ["De enero de 2025 a diciembre de 2025", "Impreso el 31/01/2026"] })?.mes).toBe("2025-12");
    expect(corte({ titulos: ["Vigencia hasta diciembre de 2027"] })).toBeNull();
  });
  it("el nombre con el mes y el año separados; sin año no adivina", () => {
    expect(corte({ nombre: "AUXILIAR_SEPT CLIENTES 2026.xlsx" })?.mes).toBe("2026-09");
    expect(corte({ nombre: "CARTERA SEPTIEMBRE.xlsx" })).toBeNull();
  });
});
