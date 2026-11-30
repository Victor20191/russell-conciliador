import { describe, expect, test } from "vitest";
import { planEdicionConcepto, russellDeFila, sinFilasRepetidas, type FilaConceptoActual } from "./editar-concepto";

const fila = (extra: Partial<FilaConceptoActual>): FilaConceptoActual => ({
  cuentaCliente: "51050601",
  cuenta4: "5105",
  cuenta6: "510506",
  grupo: "sueldos",
  subcuentaPuc: "06",
  ...extra,
});

describe("planEdicionConcepto", () => {
  const actuales = [
    fila({}),
    // Clase «00» de SIIGO: sin cuenta Russell.
    fila({ cuentaCliente: "0005060000", cuenta4: "", cuenta6: "" }),
    // Fila antigua: solo el subgrupo de 4.
    fila({ cuentaCliente: "", cuenta4: "5105", cuenta6: "" }),
  ];

  test("conserva los pares que el concepto ya tenía, aunque no tengan Russell o sea de 4 dígitos", () => {
    const plan = planEdicionConcepto(actuales, [
      { cuentaCliente: "51050601", russell: "510506" },
      { cuentaCliente: "0005060000", russell: "" },
      { cuentaCliente: "", russell: "5105" },
    ]);
    expect(plan).toEqual({ ok: true, conservadas: actuales, nuevas: [] });
  });

  test("lo que cambia o es nuevo se resuelve aparte; las filas vacías y repetidas no cuentan", () => {
    const plan = planEdicionConcepto(actuales, [
      { cuentaCliente: "5105.06.01", russell: "720506" }, // cambió la cuenta Russell
      { cuentaCliente: "0005060000", russell: "" },
      { cuentaCliente: "", russell: "" }, // fila vacía del formulario
      { cuentaCliente: "52050601", russell: "" }, // nueva, automática
      { cuentaCliente: "52050601", russell: "" }, // repetida
    ]);
    expect(plan).toEqual({
      ok: true,
      conservadas: [actuales[1]],
      nuevas: [
        { cuentaCliente: "51050601", russell: "720506" },
        { cuentaCliente: "52050601", russell: "" },
      ],
    });
  });

  test("exige al menos una cuenta y cuentas válidas", () => {
    expect(planEdicionConcepto(actuales, [{ cuentaCliente: " ", russell: "" }])).toMatchObject({ ok: false, message: expect.stringContaining("al menos una cuenta") });
    expect(planEdicionConcepto(actuales, [{ cuentaCliente: "5105", russell: "" }])).toMatchObject({ ok: false, message: expect.stringContaining("6 dígitos") });
    expect(planEdicionConcepto(actuales, [{ cuentaCliente: "88888888", russell: "" }])).toMatchObject({ ok: false, message: expect.stringContaining("comodín") });
    // Una cuenta Russell nueva de 4 dígitos no vale (solo se conserva la antigua tal cual).
    expect(planEdicionConcepto(actuales, [{ cuentaCliente: "51050601", russell: "5105" }])).toMatchObject({ ok: false, message: expect.stringContaining("Russell debe tener 6") });
  });
});

test("russellDeFila: la de 6 o, en filas antiguas, la de 4", () => {
  expect(russellDeFila({ cuenta4: "5105", cuenta6: "510506" })).toBe("510506");
  expect(russellDeFila({ cuenta4: "5105", cuenta6: "" })).toBe("5105");
  expect(russellDeFila({ cuenta4: "", cuenta6: "" })).toBe("");
});

test("sinFilasRepetidas: una cuenta nueva que resuelve igual que una conservada no se duplica", () => {
  const filas = [
    { cuenta4: "5105", cuenta6: "510506", cuentaCliente: "51050601", origen: "conservada" },
    { cuenta4: "5105", cuenta6: "510506", cuentaCliente: "51050601", origen: "nueva" },
    { cuenta4: "5105", cuenta6: "510506", cuentaCliente: "", origen: "nueva" },
  ];
  expect(sinFilasRepetidas(filas).map((f) => f.origen)).toEqual(["conservada", "nueva"]);
});
