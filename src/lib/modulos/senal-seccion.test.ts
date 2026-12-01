import { describe, expect, it } from "vitest";
import {
  SENAL_NEGRITA,
  conSenalSeccion,
  descripcionSenalSeccion,
  opcionesSenalSeccion,
  sinSenalSeccion,
  sugerirSenalSeccion,
  valorSenalSeccion,
} from "./senal-seccion";

const letra = (c: number) => String.fromCharCode(64 + c);
const ROLES_NOM = [
  { nombre: "codigo", etiqueta: "Código del concepto" },
  { nombre: "concepto", etiqueta: "Concepto" },
  { nombre: "cedula", etiqueta: "Cédula / documento" },
  { nombre: "empleado", etiqueta: "Empleado" },
  { nombre: "agrupador", etiqueta: "Centro de costo / grupo" },
  { nombre: "cantidad", etiqueta: "Cantidad / horas / días" },
  { nombre: "valor", etiqueta: "Valor" },
];
// NATUFAR: el código y la cédula en la A, el concepto y el empleado en la C.
const NATUFAR = { columnas: { codigo: 1, concepto: 3, cedula: 1, empleado: 3, agrupador: 0, cantidad: 7, valor: 8 } };
const MUESTRA_NATUFAR = [
  ["01", null, "SALARIO BASICO", null, null, null, "14,973.00", "204,770,161.00"],
  ["1001362341", null, "GALLEGO VALENCIA LAURA", null, null, null, "168.00", "1,968,120.00"],
  ["1001539100", null, "HINCAPIE NARANJO LILIA YULIANA", null, null, null, "210.00", "1,750,906.00"],
];

describe("opcionesSenalSeccion", () => {
  it("ofrece la negrita y una opción por columna mapeada, sin la del agrupador ni campos sin mapear", () => {
    const opciones = opcionesSenalSeccion(ROLES_NOM, NATUFAR, "codigo", letra);
    expect(opciones.map((o) => [o.valor, o.etiqueta])).toEqual([
      [SENAL_NEGRITA, "Por la negrita (ninguna columna viene vacía)"],
      ["concepto", "Viene vacía la columna C («Concepto» / «Empleado»)"],
      ["cantidad", "Viene vacía la columna G («Cantidad / horas / días»)"],
      ["valor", "Viene vacía la columna H («Valor»)"],
    ]);
  });
});

describe("valorSenalSeccion", () => {
  const opciones = opcionesSenalSeccion(ROLES_NOM, NATUFAR, "codigo", letra);

  it("nunca muestra una opción que no esté guardada", () => {
    // «descripcion» era el valor por defecto y en Nómina no existe: el selector mostraba «Concepto».
    expect(valorSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "descripcion" }, opciones)).toBe("");
    expect(valorSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "agrupador" }, opciones)).toBe("");
    expect(valorSenalSeccion(NATUFAR, opciones)).toBe("");
  });

  it("reconoce la negrita y la columna guardada, aunque el rol sea el otro de la misma columna", () => {
    expect(valorSenalSeccion({ ...NATUFAR, seccionSenal: ["negrita"] }, opciones)).toBe(SENAL_NEGRITA);
    expect(valorSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "empleado" }, opciones)).toBe("concepto");
    expect(valorSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "valor" }, opciones)).toBe("valor");
  });
});

describe("conSenalSeccion / sinSenalSeccion", () => {
  it("guarda la negrita sola o la columna, nunca las dos", () => {
    expect(conSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "valor" }, SENAL_NEGRITA)).toMatchObject({ seccionColumnaVaciaRol: undefined, seccionSenal: ["negrita"] });
    expect(conSenalSeccion({ ...NATUFAR, seccionSenal: ["negrita"] }, "valor")).toMatchObject({ seccionColumnaVaciaRol: "valor", seccionSenal: undefined });
    expect(sinSenalSeccion({ ...NATUFAR, seccionSenal: ["negrita"] })).toMatchObject({ seccionColumnaVaciaRol: undefined, seccionSenal: undefined });
  });
});

describe("sugerirSenalSeccion", () => {
  it("con títulos que traen todas sus columnas (NATUFAR) propone la negrita", () => {
    const opciones = opcionesSenalSeccion(ROLES_NOM, NATUFAR, "codigo", letra);
    expect(sugerirSenalSeccion(MUESTRA_NATUFAR, NATUFAR, "codigo", opciones)).toBe(SENAL_NEGRITA);
  });

  it("con títulos que dejan vacía una columna, propone esa columna", () => {
    const roles = [
      { nombre: "tipo", etiqueta: "Tipo" },
      { nombre: "referencia", etiqueta: "Referencia" },
      { nombre: "descripcion", etiqueta: "Descripción" },
      { nombre: "valorTotal", etiqueta: "Valor total" },
    ];
    const spec = { columnas: { tipo: 1, referencia: 1, descripcion: 2, valorTotal: 3 } };
    const muestra = [
      ["IEMPAQUE", null, 76804996],
      ["0000126", "ADHESIVO CAJA", 1072500],
      ["0000016", "CAJ INDI", 3785612.21],
      ["PLASTICOS", null, 5000000],
      ["0000200", "BOLSA X 100", 5000000],
      ["0000201", "BOLSA X 50", 2500000],
    ];
    const opciones = opcionesSenalSeccion(roles, spec, "tipo", letra);
    expect(sugerirSenalSeccion(muestra, spec, "tipo", opciones)).toBe("descripcion");
  });
});

describe("descripcionSenalSeccion", () => {
  it("dice cómo se reconoce el título guardado", () => {
    expect(descripcionSenalSeccion({ ...NATUFAR, seccionSenal: ["negrita"] }, ROLES_NOM)).toBe("Por la negrita");
    expect(descripcionSenalSeccion({ ...NATUFAR, seccionColumnaVaciaRol: "empleado" }, ROLES_NOM)).toBe("Por la negrita o porque viene vacía la columna de «Empleado»");
    expect(descripcionSenalSeccion(NATUFAR, ROLES_NOM)).toBe("Sin definir");
  });
});
