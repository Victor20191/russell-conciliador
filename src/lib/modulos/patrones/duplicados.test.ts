import { describe, expect, it } from "vitest";
import { descriptorModulo } from "../descriptores";
import { firmaVersion, versionesRepetidas, type VersionGuardada } from "./duplicados";

const CAR = descriptorModulo("CAR")!;
const ENCABEZADO = ["NIT", "Nombre", "Documento", "Saldo"];
const spec = (extra: Record<string, unknown> = {}) => ({
  hoja: "Cartera",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  tipoFormato: "documento",
  columnas: { nit: 1, nombre: 2, documento: 3, total: 4 },
  ...extra,
});

let siguiente = 1;
const version = (datos: Partial<VersionGuardada> = {}): VersionGuardada => ({
  id: siguiente++,
  erpId: 3,
  erpNombre: "SIESA",
  moduloCodigo: "CAR",
  version: 1,
  estado: "aprobada",
  clienteOrigenId: null,
  clienteOrigenNombre: null,
  encabezadoJson: ENCABEZADO,
  specJson: spec(),
  hoja: "Cartera",
  vecesUsado: 0,
  ultimoUsoEn: null,
  tieneMuestra: true,
  ...datos,
});

const repetidas = (vs: VersionGuardada[]) => versionesRepetidas(vs, descriptorModulo);

describe("firmaVersion: qué hace iguales a dos versiones", () => {
  it("no importan la hoja, la fila del encabezado de la muestra, las tildes ni el orden de las llaves", () => {
    const a = firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: spec() });
    const b = firmaVersion(CAR, {
      encabezadoJson: ["nit", "NOMBRE", "Documento", "Saldo", "", ""],
      specJson: { columnas: { total: 4, documento: 3, nombre: 2, nit: 1 }, tipoFormato: "documento", primeraFilaDatos: 7, filaEncabezado: 6, hoja: "Sheet1" },
    });
    expect(a).not.toBeNull();
    expect(b).toBe(a);
  });

  it("sí importan una columna distinta, un rótulo distinto y las filas entre el encabezado y los datos", () => {
    const base = firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: spec() });
    expect(firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: spec({ columnas: { nit: 1, nombre: 2, documento: 3, total: 5 } }) })).not.toBe(base);
    expect(firmaVersion(CAR, { encabezadoJson: ["NIT", "Nombre", "Factura", "Saldo"], specJson: spec() })).not.toBe(base);
    expect(firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: spec({ primeraFilaDatos: 3 }) })).not.toBe(base);
    expect(firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: spec({ tipoFormato: "edades" }) })).not.toBe(base);
  });

  it("un mapeo ilegible no tiene firma", () => {
    expect(firmaVersion(CAR, { encabezadoJson: ENCABEZADO, specJson: { columnas: "x" } })).toBeNull();
    expect(firmaVersion(CAR, { encabezadoJson: null, specJson: spec() })).toBeNull();
  });
});

describe("versionesRepetidas", () => {
  it("con una aprobada se conserva la mejor aprobada y sobran las demás, aunque sean de un cliente", () => {
    const v1 = version({ version: 1, vecesUsado: 2 });
    const v2 = version({ version: 2, vecesUsado: 9 });
    const delCliente = version({ version: 3, estado: "validada_cliente", clienteOrigenId: 58 });
    const inactiva = version({ version: 4, estado: "inactiva" });
    const r = repetidas([v1, v2, delCliente, inactiva]);
    expect(r.retiros.map((x) => [x.version.version, x.igualA.version, x.desactivarAntes])).toEqual([
      [1, 2, true],
      [3, 2, true],
      [4, 2, false],
    ]);
  });

  it("sin aprobada se conserva una por cliente: borrar la de otro cliente le quitaría el patrón", () => {
    const deA1 = version({ version: 1, estado: "validada_cliente", clienteOrigenId: 10, vecesUsado: 1 });
    const deA2 = version({ version: 2, estado: "pendiente", clienteOrigenId: 10 });
    const deB = version({ version: 3, estado: "validada_cliente", clienteOrigenId: 20 });
    const r = repetidas([deA1, deA2, deB]);
    expect(r.retiros.map((x) => [x.version.version, x.igualA.version])).toEqual([[2, 1]]);
    expect(r.porCliente).toHaveLength(1);
    expect(r.porCliente[0].versiones.map((v) => v.version).sort()).toEqual([1, 3]);
  });

  it("las de otro aplicativo o módulo, o con otro mapeo, no son repetidas", () => {
    const r = repetidas([
      version({ version: 1 }),
      version({ version: 1, erpId: 4, erpNombre: "World Office" }),
      version({ version: 2, specJson: spec({ tipoFormato: "documento_edades" }) }),
    ]);
    expect(r.retiros).toEqual([]);
  });

  it("si todas están inactivas se deja una, la mejor", () => {
    const r = repetidas([version({ version: 1, estado: "inactiva" }), version({ version: 2, estado: "inactiva", vecesUsado: 4 })]);
    expect(r.retiros.map((x) => [x.version.version, x.igualA.version, x.desactivarAntes])).toEqual([[1, 2, false]]);
  });

  it("las ilegibles se informan aparte y no se tocan", () => {
    const rota = version({ specJson: { columnas: "x" } });
    const r = repetidas([rota, version()]);
    expect(r.ilegibles).toEqual([rota]);
    expect(r.retiros).toEqual([]);
  });
});
