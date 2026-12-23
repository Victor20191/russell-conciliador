import { describe, expect, it } from "vitest";
import { construirConfigMapeoCliente, resolverMapeoCliente, type FilaMapeoCliente } from "./mapeo-cliente-config";
import { filasMemoriaDeCarga, type FilaDetalleMemoria } from "./memoria-carga";

const fila = (cuenta8: string, cuenta6Russell: string | null, coincidencia: number | null = 80, nombreCuenta = `Cuenta ${cuenta8}`): FilaDetalleMemoria =>
  ({ cuenta8, cuenta6: cuenta8.slice(0, 6), nombreCuenta, cuenta6Russell, coincidencia });

const guardar = (filas: ReturnType<typeof filasMemoriaDeCarga>): FilaMapeoCliente[] =>
  filas.map((f, id) => ({ id, code: f.code, cuenta6Russell: f.std, coincidencia: f.coincidencia, origenMapeo: "automatico" }));

// GRUPO AFIN, septiembre de 2026: el balance por cuenta dejó la venta excluida ($304.214
// millones) en 410530 y el balance por terceros, cargado después, la pasó a gravados.
const AFIN = [
  fila("41353803", "410530", 80, "VENTA DE MERCANCIA EXCLUIDA"),
  fila("41353805", "410505", 90, "MERCANCIA GRAVADA CON EL 19%"),
  fila("41353806", "417505", 75, "DESCUENTO LISTA 110"),
];

describe("filasMemoriaDeCarga", () => {
  it("volver a cargar deja cada cuenta con la homologación de la carga anterior", () => {
    const config = construirConfigMapeoCliente(guardar(filasMemoriaDeCarga(AFIN, new Map())));

    for (const f of AFIN) expect(resolverMapeoCliente(config, f.cuenta8)).toEqual({ std: f.cuenta6Russell, coincidencia: f.coincidencia });
  });

  it("la segunda carga recuerda exactamente lo mismo que la primera", () => {
    const primera = filasMemoriaDeCarga(AFIN, new Map());
    expect(filasMemoriaDeCarga(AFIN, construirConfigMapeoCliente(guardar(primera)))).toEqual(primera);
  });

  it("una cuenta nueva del grupo toma la regla del grupo: la de mayor coincidencia", () => {
    const memoria = filasMemoriaDeCarga(AFIN, new Map(), (g) => (g === "413538" ? "Ventas de mercancía" : null));

    expect(memoria.find((f) => f.code === "413538")).toEqual({ code: "413538", level: 6, name: "Ventas de mercancía", std: "410505", coincidencia: 90 });
    expect(resolverMapeoCliente(construirConfigMapeoCliente(guardar(memoria)), "41353899")?.std).toBe("410505");
  });

  it("la regla de grupo que ya tenía el cliente no la cambia la carga", () => {
    const config = new Map([["413538", { std: "410595", coincidencia: 100 }]]);
    expect(filasMemoriaDeCarga(AFIN, config).find((f) => f.code === "413538")).toMatchObject({ std: "410595", coincidencia: 100 });
  });

  it("la cuenta que quedó sin homologar toma la del grupo en la próxima carga", () => {
    const memoria = filasMemoriaDeCarga([...AFIN, fila("41353807", null, null)], new Map());
    expect(memoria.find((f) => f.code === "41353807")).toMatchObject({ std: "410505", coincidencia: 90 });
  });

  it("una imputable de 6 dígitos o menos es una sola fila, con su propio nombre", () => {
    expect(filasMemoriaDeCarga([fila("110505", "110501", 100, "Caja"), fila("3115", "311505", 70, "Aportes")], new Map())).toEqual([
      { code: "110505", level: 6, name: "Caja", std: "110501", coincidencia: 100 },
      { code: "3115", level: 4, name: "Aportes", std: "311505", coincidencia: 70 },
    ]);
  });

  it("no memoriza los pies de archivo sin código", () => {
    expect(filasMemoriaDeCarga([fila("", "410505"), fila("Total general", "410505")], new Map())).toEqual([]);
  });
});
