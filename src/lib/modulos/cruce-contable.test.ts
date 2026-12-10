import { describe, it, expect } from "vitest";
import { CLAVE_SIN_CUENTA, NOMBRE_SIN_CUENTA, construirCruceContable, normalizarClaveCruce, type ClasificadorCruce } from "./cruce-contable";

const nombrePorCuenta = (cod: string): string | null => ({ "1435": "Mercancías no fabricadas", "1430": "Materias primas" }[cod] ?? null);

describe("construirCruceContable", () => {
  it("cuadre exacto", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "MP", total: 1000, cuentas4: ["1435"] }];
    const r = construirCruceContable({ contablePorCuenta: { "1435": 1000 }, consolidado, nombrePorCuenta });
    expect(r.filas).toEqual([
      { cuenta4: "1435", nombre: "Mercancías no fabricadas", detalleModulo: [{ clasificador: "MP", total: 1000 }], contable: 1000, inventario: 1000, noModular: 0, noModularModulo: 0, diferenciaBruta: 0, diferencia: 0, cuadra: true, estado: "cuadra" },
    ]);
  });

  it("descuadre por encima de la tolerancia", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "MP", total: 900, cuentas4: ["1435"] }];
    const r = construirCruceContable({ contablePorCuenta: { "1435": 1000 }, consolidado, nombrePorCuenta });
    expect(r.filas[0].estado).toBe("descuadre");
    expect(r.filas[0].diferencia).toBe(100);
    expect(r.filas[0].cuadra).toBe(false);
  });

  it("tolerancia: diferencia mínima cuadra igual", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "MP", total: 999.995, cuentas4: ["1435"] }];
    const r = construirCruceContable({ contablePorCuenta: { "1435": 1000 }, consolidado, nombrePorCuenta }, { tolerancia: 0.01 });
    expect(r.filas[0].estado).toBe("cuadra");
  });

  it("solo_contable: saldo en el balance sin inventario en archivos", () => {
    const r = construirCruceContable({ contablePorCuenta: { "1435": 500 }, consolidado: [], nombrePorCuenta });
    expect(r.filas).toEqual([
      { cuenta4: "1435", nombre: "Mercancías no fabricadas", detalleModulo: [], contable: 500, inventario: 0, noModular: 0, noModularModulo: 0, diferenciaBruta: 500, diferencia: 500, cuadra: false, estado: "solo_contable" },
    ]);
  });

  it("solo_inventario: valor en archivos sin saldo contable", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "PT", total: 300, cuentas4: ["1430"] }];
    const r = construirCruceContable({ contablePorCuenta: {}, consolidado, nombrePorCuenta });
    expect(r.filas).toEqual([
      { cuenta4: "1430", nombre: "Materias primas", detalleModulo: [{ clasificador: "PT", total: 300 }], contable: 0, inventario: 300, noModular: 0, noModularModulo: 0, diferenciaBruta: -300, diferencia: -300, cuadra: false, estado: "solo_inventario" },
    ]);
  });

  it("lo sin cuenta asignada forma el renglón del saldo sin cuenta, contra un contable en cero", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "SIN-CTA", total: 250, cuentas4: [] }];
    const r = construirCruceContable({ contablePorCuenta: {}, consolidado, nombrePorCuenta });
    expect(r.filas).toEqual([
      {
        cuenta4: CLAVE_SIN_CUENTA, nombre: NOMBRE_SIN_CUENTA, clasificadores: ["SIN-CTA"],
        contable: 0, inventario: 250, noModular: 0, noModularModulo: 0, diferenciaBruta: -250, diferencia: -250, cuadra: false, estado: "solo_inventario",
      },
    ]);
    expect(r.sinCuenta).toEqual([{ clasificador: "SIN-CTA", total: 250 }]);
  });

  it("clasificador con varias cuentas va a multiAsignado y no se reparte", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "AMBIGUO", total: 700, cuentas4: ["1430", "1435"] }];
    const r = construirCruceContable({ contablePorCuenta: {}, consolidado, nombrePorCuenta });
    expect(r.filas).toEqual([]);
    expect(r.multiAsignado).toEqual([{ clasificador: "AMBIGUO", total: 700, cuentas4: ["1430", "1435"] }]);
  });

  describe("filas agrupadas (agruparMultiAsignados)", () => {
    it("la bolsa asignada a dos cuentas se cruza contra la suma de ambas en una sola fila", () => {
      const r = construirCruceContable({
        contablePorCuenta: { "130505": 5_242_295_466.26, "280505": -55_478_114.75 },
        consolidado: [{ clasificador: "GLOBAL", total: 5_187_695_453.24, cuentas4: ["130505", "280505"] }],
        nombrePorCuenta: (c) => ({ "130505": "Clientes nacionales", "280505": "Anticipos" }[c] ?? null),
        agruparMultiAsignados: true,
      });
      expect(r.multiAsignado).toEqual([]);
      expect(r.filas).toEqual([
        {
          cuenta4: "130505+280505",
          nombre: "Clientes nacionales + Anticipos",
          cuentas: ["130505", "280505"],
          clasificadores: ["GLOBAL"],
          detalleModulo: [{ clasificador: "GLOBAL", total: 5_187_695_453.24 }],
          desglose: [
            { cuenta: "130505", nombre: "Clientes nacionales", contable: 5_242_295_466.26, noModular: 0 },
            { cuenta: "280505", nombre: "Anticipos", contable: -55_478_114.75, noModular: 0 },
          ],
          contable: 5_186_817_351.51,
          inventario: 5_187_695_453.24,
          noModular: 0,
          noModularModulo: 0,
          diferenciaBruta: -878_101.73,
          diferencia: -878_101.73,
          cuadra: false,
          estado: "descuadre",
        },
      ]);
      expect(r.totales).toMatchObject({ contable: 5_186_817_351.51, inventario: 5_187_695_453.24, diferencia: -878_101.73 });
    });

    it("absorbe los clasificadores 1:1 de las cuentas del grupo y suma lo no modular", () => {
      const r = construirCruceContable({
        contablePorCuenta: { "1305": 1000, "2805": -100, "1330": 50 },
        noModularPorCuenta: { "1305": 30 },
        consolidado: [
          { clasificador: "BOLSA", total: 800, cuentas4: ["1305", "2805"] },
          { clasificador: "PROPIO", total: 70, cuentas4: ["1305"] },
          { clasificador: "OTRO", total: 50, cuentas4: ["1330"] },
        ],
        nombrePorCuenta: () => null,
        agruparMultiAsignados: true,
      });
      expect(r.filas.map((f) => f.cuenta4)).toEqual(["1305+2805", "1330"]);
      expect(r.filas[0]).toMatchObject({ contable: 900, inventario: 870, noModular: 30, noModularModulo: 0, diferenciaBruta: 30, diferencia: 0, cuadra: true });
      expect(r.filas[1]).toMatchObject({ cuenta4: "1330", estado: "cuadra" });
      expect(r.filas[1].cuentas).toBeUndefined();
    });

    it("encadena grupos que comparten una cuenta", () => {
      const r = construirCruceContable({
        contablePorCuenta: { "1305": 10, "1310": 20, "2805": 30 },
        consolidado: [
          { clasificador: "A", total: 15, cuentas4: ["1305", "1310"] },
          { clasificador: "B", total: 45, cuentas4: ["1310", "2805"] },
        ],
        nombrePorCuenta: () => null,
        agruparMultiAsignados: true,
      });
      expect(r.filas).toHaveLength(1);
      expect(r.filas[0]).toMatchObject({ cuenta4: "1305+1310+2805", clasificadores: ["A", "B"], contable: 60, inventario: 60, cuadra: true });
      // En cadena, a cada uno le falta la cuenta del otro.
      expect(r.filas[0].cuentasDispares).toEqual([
        { clasificador: "A", cuentas: ["1305", "1310"], faltan: [{ cuenta: "2805", tienen: ["B"] }] },
        { clasificador: "B", cuentas: ["1310", "2805"], faltan: [{ cuenta: "1305", tienen: ["A"] }] },
      ]);
    });

    it("avisa del concepto al que le falta una cuenta del renglón, sin cambiar la cifra", () => {
      const r = construirCruceContable({
        contablePorCuenta: { "510506": 100, "520506": 200, "720505": 300 },
        consolidado: [
          { clasificador: "1", total: 400, cuentas4: ["510506", "520506", "720505"] },
          { clasificador: "6", total: 150, cuentas4: ["720505", "510506", "520506"] },
          { clasificador: "207", total: 50, cuentas4: ["510506", "520506"] },
        ],
        nombrePorCuenta: () => null,
        agruparMultiAsignados: true,
      });
      expect(r.filas).toHaveLength(1);
      expect(r.filas[0]).toMatchObject({ cuenta4: "510506+520506+720505", contable: 600, inventario: 600, cuadra: true });
      expect(r.filas[0].cuentasDispares).toEqual([
        { clasificador: "207", cuentas: ["510506", "520506"], faltan: [{ cuenta: "720505", tienen: ["1", "6"] }] },
      ]);
    });

    it("sin aviso cuando todos los conceptos del renglón tienen las mismas cuentas", () => {
      const r = construirCruceContable({
        contablePorCuenta: { "510506": 100, "520506": 200 },
        consolidado: [
          { clasificador: "1", total: 250, cuentas4: ["510506", "520506"] },
          { clasificador: "6", total: 40, cuentas4: ["520506", "510506"] },
          // Un concepto de una sola cuenta se absorbe y no se compara: no está «agrupado».
          { clasificador: "9", total: 10, cuentas4: ["510506"] },
        ],
        nombrePorCuenta: () => null,
        agruparMultiAsignados: true,
      });
      expect(r.filas).toHaveLength(1);
      expect(r.filas[0].cuentasDispares).toBeUndefined();
    });
  });

  it("normalizarClaveCruce acepta cuentas y grupos, y rechaza lo demás", () => {
    expect(normalizarClaveCruce("1435")).toBe("1435");
    expect(normalizarClaveCruce("280505+130505")).toBe("130505+280505");
    expect(normalizarClaveCruce("130505+130505")).toBe("");
    expect(normalizarClaveCruce("13050+280505")).toBe("");
    expect(normalizarClaveCruce("")).toBe("");
  });

  it("varios clasificadores 1:1 a la misma cuenta se suman", () => {
    const consolidado: ClasificadorCruce[] = [
      { clasificador: "MP-A", total: 400, cuentas4: ["1435"] },
      { clasificador: "MP-B", total: 300, cuentas4: ["1435"] },
    ];
    const r = construirCruceContable({ contablePorCuenta: { "1435": 700 }, consolidado, nombrePorCuenta });
    expect(r.filas[0]).toMatchObject({ cuenta4: "1435", contable: 700, inventario: 700, estado: "cuadra" });
  });

  it("totales suman las filas y el saldo sin cuenta (no multiAsignado)", () => {
    const consolidado: ClasificadorCruce[] = [
      { clasificador: "MP", total: 1000, cuentas4: ["1435"] },
      { clasificador: "PT", total: 300, cuentas4: ["1430"] },
      { clasificador: "SIN-CTA", total: 250, cuentas4: [] },
      { clasificador: "AMBIGUO", total: 700, cuentas4: ["1430", "1435"] },
    ];
    const r = construirCruceContable({ contablePorCuenta: { "1435": 1000, "1430": 250 }, consolidado, nombrePorCuenta });
    expect(r.totales).toEqual({ contable: 1250, inventario: 1550, noModular: 0, noModularModulo: 0, diferenciaBruta: -300, diferencia: -300 });
    expect(r.filas.at(-1)).toMatchObject({ cuenta4: CLAVE_SIN_CUENTA, inventario: 250 });
    expect(r.sinCuenta).toEqual([{ clasificador: "SIN-CTA", total: 250 }]);
    expect(r.multiAsignado).toEqual([{ clasificador: "AMBIGUO", total: 700, cuentas4: ["1430", "1435"] }]);
  });

  // Cuentas NO MODULARES: parte del saldo contable de una fila corresponde a cuentas del
  // cliente que no hacen parte de la conciliación del módulo. Se descuentan del lado
  // contable; `diferenciaBruta` conserva la cifra sin descontar.
  it("sin exclusiones el cruce es idéntico al de siempre: noModular 0 y bruta = ajustada", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500 },
      consolidado: [{ clasificador: "NO FABRICADAS", total: 300, cuentas4: ["1435"] }],
      nombrePorCuenta,
    });
    expect(r.filas[0]).toMatchObject({ noModular: 0, noModularModulo: 0, diferenciaBruta: 200, diferencia: 200, cuadra: false });
    expect(r.totales).toMatchObject({ noModular: 0, noModularModulo: 0, diferenciaBruta: 200, diferencia: 200 });
  });

  it("descuenta lo no modular de la diferencia y conserva la bruta", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500 },
      noModularPorCuenta: { "1435": 150 },
      consolidado: [{ clasificador: "NO FABRICADAS", total: 300, cuentas4: ["1435"] }],
      nombrePorCuenta,
    });
    expect(r.filas[0]).toMatchObject({ contable: 500, inventario: 300, noModular: 150, noModularModulo: 0, diferenciaBruta: 200, diferencia: 50 });
  });

  // Conceptos NO CONTABILIZADOS: lo que el archivo trae y la contabilidad no registra en esa
  // cuenta baja el lado del MÓDULO. Llega por renglón, con la misma llave que la marca.
  it("resta del módulo los conceptos declarados no contabilizados", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 300 },
      noContabilizadosPorFila: new Map([["1435", new Set(["MERMA"])]]),
      consolidado: [
        { clasificador: "NO FABRICADAS", total: 300, cuentas4: ["1435"] },
        { clasificador: "MERMA", total: 200, cuentas4: ["1435"] },
      ],
      nombrePorCuenta,
    });
    // El módulo trae 500 y 200 no se contabilizan: la fila cuadra contra los 300 del balance.
    expect(r.filas[0]).toMatchObject({ contable: 300, inventario: 500, noModular: 0, noModularModulo: 200, diferenciaBruta: -200, diferencia: 0, cuadra: true });
    expect(r.totales).toMatchObject({ noModularModulo: 200, diferencia: 0 });
  });

  it("un concepto no contabilizado de otro renglón no afecta a este", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500 },
      noContabilizadosPorFila: new Map([["1430", new Set(["NO FABRICADAS"])]]),
      consolidado: [{ clasificador: "NO FABRICADAS", total: 300, cuentas4: ["1435"] }],
      nombrePorCuenta,
    });
    expect(r.filas[0]).toMatchObject({ inventario: 300, noModularModulo: 0, diferencia: 200 });
  });

  it("una exclusión que explica toda la diferencia deja la fila cuadrada", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1465": 15_050_333 },
      noModularPorCuenta: { "1465": 14_107_833 },
      consolidado: [{ clasificador: "EN TRÁNSITO", total: 942_500, cuentas4: ["1465"] }],
      nombrePorCuenta,
    });
    expect(r.filas[0]).toMatchObject({ diferenciaBruta: 14_107_833, diferencia: 0, cuadra: true });
  });

  it("el estado sigue la PRESENCIA de saldo, no la diferencia ajustada", () => {
    // Todo el saldo contable es no modular y no hay archivos: cuadra, pero sigue siendo
    // una cuenta sin contraparte en el módulo y así debe verse.
    const r = construirCruceContable({
      contablePorCuenta: { "1499": 800 },
      noModularPorCuenta: { "1499": 800 },
      consolidado: [],
      nombrePorCuenta,
    });
    expect(r.filas[0]).toMatchObject({ estado: "solo_contable", cuadra: true, diferencia: 0, diferenciaBruta: 800 });
  });

  it("los totales suman lo no modular y la bruta por separado", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500, "1465": 300 },
      noModularPorCuenta: { "1435": 100, "1465": 300 },
      consolidado: [{ clasificador: "NO FABRICADAS", total: 200, cuentas4: ["1435"] }],
      nombrePorCuenta,
    });
    expect(r.totales).toMatchObject({ contable: 800, inventario: 200, noModular: 400, noModularModulo: 0, diferenciaBruta: 600, diferencia: 200 });
  });

  it("ordena las filas por cuenta4", () => {
    const consolidado: ClasificadorCruce[] = [{ clasificador: "A", total: 1, cuentas4: ["1499"] }];
    const r = construirCruceContable({ contablePorCuenta: { "1430": 1 }, consolidado, nombrePorCuenta });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1430", "1499"]);
  });
});

describe("orden de la cédula", () => {
  it("una llave de orden deja cada depreciación debajo de su activo", () => {
    const orden = (clave: string) => ({ "159205": "1516~159205", "159210": "1520~159210" }[clave] ?? clave);
    const consolidado: ClasificadorCruce[] = [
      { clasificador: "EDIF", total: 10, cuentas4: ["1516"] },
      { clasificador: "EDIF dep", total: 3, cuentas4: ["159205"] },
      { clasificador: "MAQ", total: 20, cuentas4: ["1520"] },
      { clasificador: "MAQ dep", total: 4, cuentas4: ["159210"] },
    ];
    const r = construirCruceContable({ contablePorCuenta: { "159299": 1 }, consolidado, nombrePorCuenta, ordenCuenta: orden });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1516", "159205", "1520", "159210", "159299"]);
    // Sin llave, por código como siempre.
    const s = construirCruceContable({ contablePorCuenta: { "159299": 1 }, consolidado, nombrePorCuenta });
    expect(s.filas.map((f) => f.cuenta4)).toEqual(["1516", "1520", "159205", "159210", "159299"]);
  });
});

// SALDO SIN CUENTA: lo del módulo sin cuenta asignada en el Consolidado es un renglón más, al
// final, contra un contable en cero; lo que no deba contar se marca no modular por clasificador.
describe("renglón del saldo sin cuenta", () => {
  const consolidado: ClasificadorCruce[] = [
    { clasificador: "220505", total: 11_388_561_892, cuentas4: ["220505"] },
    { clasificador: "241205", total: 320_648_000, cuentas4: [] },
    { clasificador: "212020", total: 87_000_000, cuentas4: [] },
    { clasificador: "233535", total: 29_989_957, cuentas4: [] },
  ];

  it("va al final, suma en el lado del módulo y entra a los totales", () => {
    const r = construirCruceContable({ contablePorCuenta: { "220505": 11_388_561_892 }, consolidado, nombrePorCuenta });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["220505", CLAVE_SIN_CUENTA]);
    expect(r.filas[1]).toMatchObject({ contable: 0, inventario: 437_637_957, diferencia: -437_637_957, cuadra: false, clasificadores: ["241205", "212020", "233535"] });
    expect(r.totales).toMatchObject({ inventario: 11_826_199_849, diferencia: -437_637_957 });
  });

  it("los clasificadores no modulares se descuentan del lado del módulo; todos fuera → cuadra", () => {
    const parcial = construirCruceContable({ contablePorCuenta: {}, consolidado, nombrePorCuenta, noModularSinCuenta: new Set(["212020"]) });
    const fila = parcial.filas.find((f) => f.cuenta4 === CLAVE_SIN_CUENTA)!;
    expect(fila).toMatchObject({ inventario: 437_637_957, noModularModulo: 87_000_000, diferenciaBruta: -437_637_957, diferencia: -350_637_957 });
    expect(parcial.totales.noModularModulo).toBe(87_000_000);

    const total = construirCruceContable({
      contablePorCuenta: {},
      consolidado,
      nombrePorCuenta,
      noModularSinCuenta: new Set(["241205", "212020", "233535"]),
    });
    expect(total.filas.find((f) => f.cuenta4 === CLAVE_SIN_CUENTA)).toMatchObject({ diferencia: 0, cuadra: true, estado: "solo_inventario" });
  });

  it("sin clasificadores sin cuenta no hay renglón; el valor relacionado sin cuenta solo se informa", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1504": 900 },
      consolidado: [
        { clasificador: "TERRENOS", total: 900, cuentas4: ["1504"] },
        { clasificador: "TERRENOS · Depreciación", total: 50, cuentas4: [], relacionado: true },
      ],
      nombrePorCuenta,
    });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1504"]);
    expect(r.sinCuenta).toEqual([]);
    expect(r.sinCuentaRelacionado).toEqual([{ clasificador: "TERRENOS · Depreciación", total: 50 }]);
  });

  it("la clave del renglón se acepta como llave de marca", () => {
    expect(normalizarClaveCruce(CLAVE_SIN_CUENTA)).toBe(CLAVE_SIN_CUENTA);
    expect(normalizarClaveCruce("SIN_CUENTAS")).toBe("");
  });
});

describe("detalleModulo: de donde sale el lado del modulo de cada fila", () => {
  it("una fila simple lista sus clasificadores, de mayor a menor", () => {
    const consolidado: ClasificadorCruce[] = [
      { clasificador: "1061", total: 485_720, cuentas4: ["510506"] },
      { clasificador: "1050", total: 697_905_638, cuentas4: ["510506"] },
    ];
    const r = construirCruceContable({ contablePorCuenta: { "510506": 700_000_000 }, consolidado, nombrePorCuenta });
    expect(r.filas[0].detalleModulo).toEqual([
      { clasificador: "1050", total: 697_905_638 },
      { clasificador: "1061", total: 485_720 },
    ]);
    expect(r.filas[0].inventario).toBe(698_391_358);
  });

  it("una fila agrupada suma los conceptos de varias cuentas y los 1:1 de cualquiera de ellas", () => {
    const consolidado: ClasificadorCruce[] = [
      { clasificador: "1050", total: 600, cuentas4: ["510506", "520506", "720505"] },
      { clasificador: "1061", total: 90, cuentas4: ["520506"] },
      { clasificador: "9999", total: 7, cuentas4: ["510530"] },
    ];
    const r = construirCruceContable(
      { contablePorCuenta: { "510506": 300, "520506": 300, "720505": 100, "510530": 7 }, consolidado, nombrePorCuenta, agruparMultiAsignados: true },
    );
    const agrupada = r.filas.find((f) => f.cuentas)!;
    expect(agrupada.detalleModulo).toEqual([
      { clasificador: "1050", total: 600 },
      // El que no va a todas las cuentas del renglón dice a cuáles sí.
      { clasificador: "1061", total: 90, soloEn: ["520506"] },
    ]);
    // La suma del desglose es exactamente el lado modulo de la fila.
    expect(agrupada.detalleModulo!.reduce((s, d) => s + d.total, 0)).toBe(agrupada.inventario);
    // La fila 1:1 de otra cuenta conserva el suyo.
    expect(r.filas.find((f) => f.cuenta4 === "510530")!.detalleModulo).toEqual([{ clasificador: "9999", total: 7 }]);
  });

  it("una fila solo contable no trae desglose del modulo", () => {
    const r = construirCruceContable({ contablePorCuenta: { "1435": 500 }, consolidado: [], nombrePorCuenta });
    expect(r.filas[0].detalleModulo).toEqual([]);
  });
});

describe("cuentasSiempre: la cédula completa", () => {
  const nombres: Record<string, string> = { "1435": "Mercancías no fabricadas", "1430": "Materias primas", "1455": "Materiales" };
  it("abre renglón para las cuentas parametrizadas que no movieron", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500 },
      cuentasSiempre: ["1430", "1435", "1455"],
      consolidado: [{ clasificador: "NO FABRICADAS", total: 500, cuentas4: ["1435"] }],
      nombrePorCuenta: (c) => nombres[c] ?? null,
    });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1430", "1435", "1455"]);
    // Las que no movieron quedan en cero y cuadran: no exigen marca ni cambian los totales.
    expect(r.filas[0]).toMatchObject({ contable: 0, inventario: 0, diferencia: 0, cuadra: true });
    expect(r.filas[2]).toMatchObject({ contable: 0, inventario: 0, cuadra: true });
    expect(r.totales).toMatchObject({ contable: 500, inventario: 500, diferencia: 0 });
  });

  it("una cuenta parametrizada que ya está en una fila agrupada no abre renglón propio", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 300, "1430": 200 },
      cuentasSiempre: ["1430", "1435"],
      consolidado: [{ clasificador: "GLOBAL", total: 500, cuentas4: ["1435", "1430"] }],
      nombrePorCuenta: (c) => nombres[c] ?? null,
      agruparMultiAsignados: true,
    });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1430+1435"]);
  });

  it("sin la lista, el cruce es el de siempre: solo lo que tiene cifra", () => {
    const r = construirCruceContable({
      contablePorCuenta: { "1435": 500 },
      consolidado: [],
      nombrePorCuenta: (c) => nombres[c] ?? null,
    });
    expect(r.filas.map((f) => f.cuenta4)).toEqual(["1435"]);
  });
});
