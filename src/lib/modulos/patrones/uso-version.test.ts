import { describe, expect, it } from "vitest";
import { usoDeVersion, type CargueDeModulo } from "./uso-version";

const cargue = (clienteId: number, nombre: string, periodo: string, patronVersionId: number | null, dia: number): CargueDeModulo => ({
  clienteId,
  nombreCliente: nombre,
  periodo,
  patronVersionId,
  creadoEn: new Date(Date.UTC(2026, 10, dia)),
  cargadoPor: "Yuli",
});

const versiones = new Map([
  [6, { version: 6, erpId: 3 }],
  [7, { version: 7, erpId: 3 }],
  [90, { version: 1, erpId: 9 }],
]);
const uso = (cargues: CargueDeModulo[], enCartera: (id: number) => boolean = () => true, borradores = []) =>
  usoDeVersion({ versionId: 6, erpId: 3, cargues, borradores, versiones, enCartera });

describe("usoDeVersion", () => {
  it("la usa hoy quien leyó con ella su último cargue; la usó antes quien después cargó con otra", () => {
    const r = uso([
      cargue(1, "INDAER", "2026-09", 6, 5),
      cargue(1, "INDAER", "2026-10", 6, 20),
      cargue(2, "Beta", "2026-09", 6, 3),
      cargue(2, "Beta", "2026-10", 7, 21),
      cargue(3, "Gamma", "2026-09", 6, 4),
      cargue(3, "Gamma", "2026-10", 90, 22),
      cargue(4, "Delta", "2026-09", 6, 2),
      cargue(4, "Delta", "2026-10", null, 23),
      cargue(5, "Épsilon", "2026-10", 7, 24),
    ]);
    expect(r.hoy).toEqual([
      expect.objectContaining({ cliente: "INDAER", cargues: 2, ultimoPeriodo: "2026-10", ahoraCon: null }),
    ]);
    expect(r.antes.map((c) => [c.cliente, c.ultimoPeriodo, c.ahoraCon])).toEqual([
      ["Beta", "2026-09", "la v7"],
      ["Delta", "2026-09", "sin patrón (formato propio o lectura configurada en la carga)"],
      ["Gamma", "2026-09", "un patrón de otro aplicativo"],
    ]);
  });

  it("los clientes fuera de la cartera de quien consulta solo se cuentan", () => {
    const r = usoDeVersion({
      versionId: 6,
      erpId: 3,
      versiones,
      enCartera: (id) => id === 1,
      cargues: [cargue(1, "INDAER", "2026-10", 6, 20), cargue(2, "Beta", "2026-10", 6, 21)],
      borradores: [
        { clienteId: 1, nombreCliente: "INDAER", archivoNombre: "CXC.xls", creadoEn: new Date(Date.UTC(2026, 10, 27)) },
        { clienteId: 3, nombreCliente: "Gamma", archivoNombre: "otro.xls", creadoEn: new Date(Date.UTC(2026, 10, 28)) },
      ],
    });
    expect(r.hoy.map((c) => c.cliente)).toEqual(["INDAER"]);
    expect(r.borradores.map((b) => b.cliente)).toEqual(["INDAER"]);
    expect(r.fueraDeCartera).toBe(2);
  });

  it("una versión que nadie usó no tiene clientes", () => {
    expect(uso([cargue(1, "INDAER", "2026-10", 7, 20)])).toEqual({ hoy: [], antes: [], borradores: [], fueraDeCartera: 0 });
  });
});
