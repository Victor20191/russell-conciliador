import { describe, expect, it } from "vitest";
import { f, GIRARDOT_ABRIL, NEIVA_ENERO, VILLAVICENCIO_BIM3 } from "./__fixtures__/declaraciones-ica";
import {
  aplicarPrecedenciaIca,
  columnaComparableIca,
  compararRenglonHomologacionIca,
  etiquetaOrigenCampoIca,
  llaveComparableIca,
  llavesCasiIgualesIca,
  llavesParaBuscarIca,
  mensajeConflictoHomologacionIca,
  mismoRenglonSinRotuloIca,
  partesLlaveIca,
  mismoRotuloSinColumnaIca,
  planHomologacionIca,
  proponerCampoIca,
  resumenHomologacionIca,
  rotulosCasiIgualesIca,
  type HomologacionIca,
  type HomologacionParaResumenIca,
  type RenglonParaPrecedencia,
} from "./homologacion";
import { normalizarDeclaracionIca } from "./lectura";
import { llaveRotuloIca, llavesRotulosIca } from "./rotulos";

const NEIVA = 1;
const VILLAVICENCIO = 2;
const PEREIRA = 3;

const h = (municipioId: number, municipio: string, llave: string, campo: HomologacionIca["campo"], usos = 1): HomologacionIca => ({ municipioId, municipio, llave, campo, usos });
const llave = (rotulo: string, columna = "", aparicion = 1) => llaveRotuloIca({ rotulo, columna }, aparicion);
const renglon = (l: string, campoIa: RenglonParaPrecedencia["campoIa"] = null, extra: Partial<RenglonParaPrecedencia> = {}): RenglonParaPrecedencia => ({
  llave: l,
  campo: campoIa,
  origenCampo: campoIa ? "ia" : null,
  campoIa,
  ...extra,
});

describe("llave con aparición", () => {
  it("separa rótulo, columna y aparición", () => {
    expect(partesLlaveIca(llave("15. BASE GRAVABLE AUTORRETENCIÓN", "BASE"))).toEqual({ rotulo: "BASE GRAVABLE AUTORRETENCION", columna: "BASE", aparicion: 1 });
    expect(partesLlaveIca("SIN PARTES")).toEqual({ rotulo: "SIN PARTES", columna: "", aparicion: 1 });
  });

  it("Girardot: la homologación de la primera «SANCIÓN» no se aplica a la segunda", () => {
    const campos = normalizarDeclaracionIca(GIRARDOT_ABRIL).campos;
    const [s11, s14] = campos.filter((c) => c.rotulo === "SANCIÓN");
    expect(s11!.llave).toBe("SANCION||1");
    expect(s14!.llave).toBe("SANCION||2");
    const homologaciones = [h(9, "Girardot", "SANCION||1", "sancion_1")];
    expect(proponerCampoIca(s11!.llave, null, 9, homologaciones)).toMatchObject({ campo: "sancion_1", origenCampo: "homologado" });
    expect(proponerCampoIca(s14!.llave, null, 9, homologaciones)).toMatchObject({ campo: null, origenCampo: null });
  });

  it("la matriz de Bucaramanga: la misma fila en tres columnas da tres llaves", () => {
    const llaves = llavesRotulosIca([
      { rotulo: "TOTAL AUTORRETENCIÓN", columna: "IND Y CIO" },
      { rotulo: "TOTAL AUTORRETENCIÓN", columna: "AVISOS Y TABL" },
      { rotulo: "TOTAL AUTORRETENCIÓN", columna: "S. BOMB" },
    ]);
    expect(new Set(llaves).size).toBe(3);
    expect(llaves[2]).toBe("TOTAL AUTORRETENCION|S BOMB|1");
  });
});

describe("precedencia (PROMPT §6.3)", () => {
  const TOTAL_SALDO = llave("19 TOTAL SALDO A CARGO");
  const homologaciones = [h(NEIVA, "Neiva", TOTAL_SALDO, "total_a_pagar", 3)];

  it("1. la homologación del mismo municipio se aplica: «Homologado»", () => {
    const p = proponerCampoIca(TOTAL_SALDO, "no_se_usa", NEIVA, homologaciones);
    expect(p).toEqual({ campo: "total_a_pagar", origenCampo: "homologado", comoEn: [] });
    expect(etiquetaOrigenCampoIca(p.origenCampo)).toBe("Homologado");
  });

  it("2. la de otros municipios, si todas coinciden, se propone: «Como en Neiva»", () => {
    const p = proponerCampoIca(TOTAL_SALDO, "no_se_usa", VILLAVICENCIO, homologaciones);
    expect(p).toEqual({ campo: "total_a_pagar", origenCampo: "otro_municipio", comoEn: ["Neiva"] });
    expect(etiquetaOrigenCampoIca(p.origenCampo, p.comoEn)).toBe("Como en Neiva");
    const varias = [...homologaciones, h(PEREIRA, "Pereira", TOTAL_SALDO, "total_a_pagar", 7)];
    const q = proponerCampoIca(TOTAL_SALDO, null, VILLAVICENCIO, varias);
    expect(q.comoEn).toEqual(["Pereira", "Neiva"]);
    expect(etiquetaOrigenCampoIca(q.origenCampo, q.comoEn)).toBe("Como en Pereira y 1 más");
  });

  it("si los otros municipios no coinciden, manda la IA", () => {
    const distintas = [...homologaciones, h(PEREIRA, "Pereira", TOTAL_SALDO, "no_se_usa")];
    expect(proponerCampoIca(TOTAL_SALDO, "no_se_usa", VILLAVICENCIO, distintas)).toEqual({ campo: "no_se_usa", origenCampo: "ia", comoEn: [] });
  });

  it("3. la propuesta de la IA; 4. nada: «Sin identificar»", () => {
    expect(proponerCampoIca(llave("AUTORRETENCIÓN ICA"), "autorretencion_ica", VILLAVICENCIO, homologaciones).origenCampo).toBe("ia");
    expect(etiquetaOrigenCampoIca("ia")).toBe("Propuesto por la IA");
    const nada = proponerCampoIca(llave("MAS SANCIONES"), null, VILLAVICENCIO, homologaciones);
    expect(nada).toEqual({ campo: null, origenCampo: null, comoEn: [] });
    expect(etiquetaOrigenCampoIca(nada.origenCampo)).toBe("Sin identificar");
  });

  it("un campo en pausa (la fecha de pago) no se propone, ni homologado ni por la IA", () => {
    const pago = llave("FECHA DE PAGO");
    const conPago = [h(NEIVA, "Neiva", pago, "fecha_pago"), h(PEREIRA, "Pereira", pago, "fecha_pago")];
    expect(proponerCampoIca(pago, "fecha_pago", NEIVA, conPago)).toEqual({ campo: null, origenCampo: null, comoEn: [] });
    expect(proponerCampoIca(pago, "fecha_pago", VILLAVICENCIO, conPago)).toEqual({ campo: null, origenCampo: null, comoEn: [] });
  });

  it("la homologación del municipio gana a la de otros municipios", () => {
    const ambas = [h(VILLAVICENCIO, "Villavicencio", TOTAL_SALDO, "no_se_usa"), ...homologaciones];
    expect(proponerCampoIca(TOTAL_SALDO, null, VILLAVICENCIO, ambas)).toMatchObject({ campo: "no_se_usa", origenCampo: "homologado" });
  });

  it("lo que clasificó el usuario y lo que escribió no se pisa", () => {
    const filas = [
      renglon(TOTAL_SALDO, "no_se_usa", { campo: "otro_suma", origenCampo: "usuario" }),
      renglon("DIGITADO|base|1", null, { campo: "base", origenCampo: "usuario", digitado: true }),
      renglon(TOTAL_SALDO, "no_se_usa"),
    ];
    const r = aplicarPrecedenciaIca(filas, NEIVA, homologaciones);
    expect(r.map((x) => [x.campo, x.origenCampo])).toEqual([
      ["otro_suma", "usuario"],
      ["base", "usuario"],
      ["total_a_pagar", "homologado"],
    ]);
  });

  it("Villavicencio: con la homologación de Neiva, todos sus renglones llegan «como en Neiva»", () => {
    const neiva = normalizarDeclaracionIca(NEIVA_ENERO).campos;
    const homologadas = neiva.map((c) => h(NEIVA, "Neiva", c.llave, c.renglon === "19" ? "total_a_pagar" : c.renglon === "22" ? "no_se_usa" : c.campo!));
    const villavicencio = normalizarDeclaracionIca(VILLAVICENCIO_BIM3).campos.map((c) => ({ ...c, campoIa: c.campo }));
    const r = aplicarPrecedenciaIca(villavicencio, VILLAVICENCIO, homologadas);
    const total = r.find((c) => c.renglon === "20")!;
    expect(total).toMatchObject({ campo: "total_a_pagar", origenCampo: "otro_municipio", comoEn: ["Neiva"] });
    expect(r.find((c) => c.renglon === "23")).toMatchObject({ campo: "no_se_usa", origenCampo: "otro_municipio" });
    expect(r.every((c) => c.origenCampo === "otro_municipio")).toBe(true);
  });
});

describe("casi exacta: se propone, no se aplica", () => {
  it("un rótulo escaneado con una letra de más o cambiada es casi igual", () => {
    expect(rotulosCasiIgualesIca("TOTAL SALDO A CARGO", "TOTAL SALDO A CARG0")).toBe(false); // cambia una cifra
    expect(rotulosCasiIgualesIca("TOTAL SALDO A CARGO", "TOTAL SAIDO A CARGO")).toBe(true);
    expect(rotulosCasiIgualesIca("TOTAL SALDO A CARGO", "TOTALSALDO A CARGO")).toBe(true);
    expect(rotulosCasiIgualesIca("AUTORRETENCION ICA", "AUTORETENCION ICA")).toBe(true);
  });

  it("los rótulos cortos tienen que ser iguales; dos letras en uno de 19 ya no son casi iguales", () => {
    expect(rotulosCasiIgualesIca("SANCION", "SANCIOM")).toBe(false);
    expect(rotulosCasiIgualesIca("TOTAL SALDO A CARGO", "TOTAL SAIDO A CARCO")).toBe(false);
    expect(rotulosCasiIgualesIca("BASE GRAVABLE 2", "BASE GRAVABLE 3")).toBe(false);
  });

  it("la columna y la aparición tienen que ser las mismas; los renglones sin rótulo no se comparan", () => {
    expect(llavesCasiIgualesIca(llave("TOTAL SALDO A CARGO"), llave("TOTAL SAIDO A CARGO"))).toBe(true);
    expect(llavesCasiIgualesIca(llave("TOTAL SALDO A CARGO", "BASE"), llave("TOTAL SAIDO A CARGO"))).toBe(false);
    expect(llavesCasiIgualesIca(llave("TOTAL SALDO A CARGO", "", 2), llave("TOTAL SAIDO A CARGO"))).toBe(false);
    expect(llavesCasiIgualesIca("RENGLON 18||1", "RENGLON 19||1")).toBe(false);
  });

  it("en el mismo municipio se propone «Parecido a lo homologado»; en otros municipios no cuenta", () => {
    const homologadas = [h(NEIVA, "Neiva", llave("TOTAL SALDO A CARGO"), "total_a_pagar")];
    const escaneada = llave("TOTAL SAIDO A CARGO");
    const p = proponerCampoIca(escaneada, "no_se_usa", NEIVA, homologadas);
    expect(p).toEqual({ campo: "total_a_pagar", origenCampo: "parecido", comoEn: [] });
    expect(etiquetaOrigenCampoIca(p.origenCampo)).toBe("Parecido a lo homologado");
    expect(proponerCampoIca(escaneada, "no_se_usa", VILLAVICENCIO, homologadas)).toMatchObject({ origenCampo: "ia" });
  });

  it("si dos homologaciones casi iguales no coinciden en el campo, no propone ninguna", () => {
    const homologadas = [h(NEIVA, "Neiva", llave("TOTAL SALDO A CARGO"), "total_a_pagar"), h(NEIVA, "Neiva", llave("TOTAL SALDO A CARGA"), "no_se_usa")];
    expect(proponerCampoIca(llave("TOTAL SALDO A CARGE"), null, NEIVA, homologadas).origenCampo).toBeNull();
  });
});

describe("renglón leído sin rótulo (Envigado BM3 y BM4)", () => {
  const ENVIGADO = 4;
  const sinRotulo = (n: string, aparicion = 1) => llaveRotuloIca({ rotulo: "", renglon: n }, aparicion);
  const envigado = [
    { ...h(ENVIGADO, "Envigado", llave("Total ingresos gravables"), "base", 2), renglon: "19.2" },
    { ...h(ENVIGADO, "Envigado", llave("Total autorretención"), "autorretencion_ica", 2), renglon: "19.3" },
    { ...h(ENVIGADO, "Envigado", llave("Ingresos gravables del bimestre en el municipio ($ COP)"), "no_se_usa", 2), renglon: "16" },
  ];

  it("se reconoce por su número de renglón en el mismo municipio: «Parecido a lo homologado»", () => {
    expect(sinRotulo("19.2")).toBe("RENGLON 19 2||1");
    expect(proponerCampoIca(sinRotulo("19.2"), "no_se_usa", ENVIGADO, envigado, "19.2")).toEqual({ campo: "base", origenCampo: "parecido", comoEn: [] });
    expect(proponerCampoIca(sinRotulo("19.3", 2), "no_se_usa", ENVIGADO, envigado, "19.3")).toEqual({ campo: "autorretencion_ica", origenCampo: "parecido", comoEn: [] });
    const r = aplicarPrecedenciaIca([renglon(sinRotulo("19.2"), "no_se_usa", { renglon: "19.2" })], ENVIGADO, envigado);
    expect(r[0]).toMatchObject({ campo: "base", origenCampo: "parecido" });
  });

  it("al revés también: una homologación sin rótulo reconoce el renglón que sí lo trae", () => {
    const deUnoSinRotulo = [{ ...h(ENVIGADO, "Envigado", sinRotulo("19.2"), "base"), renglon: "19.2" }];
    expect(proponerCampoIca(llave("Total ingresos gravables"), null, ENVIGADO, deUnoSinRotulo, "19.2")).toMatchObject({ campo: "base", origenCampo: "parecido" });
  });

  it("con rótulo en los dos manda el rótulo; otra columna u otro número no cuentan", () => {
    expect(mismoRenglonSinRotuloIca(llave("Total ingreso"), "19.2", envigado[0]!)).toBe(false);
    expect(mismoRenglonSinRotuloIca(llaveRotuloIca({ rotulo: "", renglon: "19.2", columna: "Base" }, 1), "19.2", envigado[0]!)).toBe(false);
    expect(mismoRenglonSinRotuloIca(sinRotulo("19.1"), "19.1", envigado[0]!)).toBe(false);
    expect(mismoRenglonSinRotuloIca(sinRotulo("19.2"), "19.2", { llave: envigado[0]!.llave, renglon: null })).toBe(false);
    expect(proponerCampoIca(llaveRotuloIca({ rotulo: null, renglon: null }, 1), "no_se_usa", ENVIGADO, envigado, null)).toMatchObject({ origenCampo: "ia" });
  });

  it("si el número es de renglones con campos distintos (el 29 de Apartadó, dos veces), no propone", () => {
    const apartado = [
      { ...h(ENVIGADO, "Apartadó", llave("Menos saldo a favor", "Valor"), "saldo_favor_anterior"), renglon: "29" },
      { ...h(ENVIGADO, "Apartadó", llave("Total saldo a favor", "Valor"), "saldo_a_favor"), renglon: "29" },
    ];
    expect(proponerCampoIca(llaveRotuloIca({ rotulo: "", renglon: "29", columna: "Valor" }, 1), null, ENVIGADO, apartado, "29")).toEqual({ campo: null, origenCampo: null, comoEn: [] });
  });

  it("solo en su municipio: ni por número ni por la llave sin rótulo se propone desde otro", () => {
    expect(proponerCampoIca(sinRotulo("19.2"), "no_se_usa", NEIVA, envigado, "19.2")).toMatchObject({ campo: "no_se_usa", origenCampo: "ia" });
    const deOtro = [{ ...h(ENVIGADO, "Envigado", sinRotulo("19.2"), "base"), renglon: "19.2" }];
    expect(proponerCampoIca(sinRotulo("19.2"), null, NEIVA, deOtro, "19.2")).toEqual({ campo: null, origenCampo: null, comoEn: [] });
    expect(proponerCampoIca(sinRotulo("19.2"), null, ENVIGADO, deOtro, "19.2")).toMatchObject({ campo: "base", origenCampo: "homologado" });
  });
});

describe("la columna por su número (Envigado BM1 «16» y BM2 «16. Ingresos gravables…»)", () => {
  const ENVIGADO = 4;
  // Lo que dejó la confirmación del BM1: la IA leyó las columnas solo con el número.
  const bm1 = [
    { ...h(ENVIGADO, "Envigado", llave("Ingresos gravables del bimestre en el municipio ($ COP)", "16"), "no_se_usa"), renglon: "16" },
    { ...h(ENVIGADO, "Envigado", llave("Tarifa", "17"), "no_se_usa"), renglon: "17" },
    { ...h(ENVIGADO, "Envigado", llave("Total valor autorretención ($ COP)", "18"), "no_se_usa"), renglon: "18" },
    h(ENVIGADO, "Envigado", llave("Total", "15"), "no_se_usa"),
    h(ENVIGADO, "Envigado", llave("Total", "16"), "no_se_usa"),
    h(ENVIGADO, "Envigado", llave("Total", "18"), "no_se_usa"),
    { ...h(ENVIGADO, "Envigado", llave("Total ingresos gravables"), "base"), renglon: "19.2" },
    { ...h(ENVIGADO, "Envigado", llave("Total autorretención"), "autorretencion_ica"), renglon: "19.3" },
  ];
  // En el BM2 la IA leyó la columna con su texto y propuso el 16 y el 18 a la base y la autorretención.
  const bm2 = {
    r16: llave("Ingresos gravables del bimestre en el município ($ COP)", "16. Ingresos gravables del bimestre en el município ($ COP)"),
    r17: llave("Tarifa", "17. Tarifa"),
    r18: llave("Total valor autorretención ($ COP)", "18. Total valor autorretención ($ COP)"),
    total15: llave("Total", "15. Ingreso por actividad excluída, exenta, no sujeta, exportación, devolución, rebajas y descuentos en el municipio ($ COP)"),
    total16: llave("Total", "16. Ingresos gravables del bimestre en el município ($ COP)"),
  };

  it("la columna que empieza por un número cuenta por ese número", () => {
    expect(columnaComparableIca("16")).toBe("16");
    expect(columnaComparableIca("16 INGRESOS GRAVABLES DEL BIMESTRE EN EL MUNICIPIO COP")).toBe("16");
    expect(columnaComparableIca("19 2 TOTAL INGRESOS")).toBe("19 2");
    expect(columnaComparableIca("IND Y CIO")).toBe("IND Y CIO");
    expect(columnaComparableIca("E")).toBe("E");
    expect(columnaComparableIca("2026")).toBe("2026");
    expect(columnaComparableIca("15 000")).toBe("15 000");
    expect(columnaComparableIca("")).toBe("");
    expect(llaveComparableIca(bm2.r16)).toBe(bm1[0]!.llave);
    expect(llavesParaBuscarIca([bm2.r16, bm1[0]!.llave])).toEqual([bm2.r16, bm1[0]!.llave]);
  });

  it("la homologación del BM1 se aplica al BM2: el 16, el 17, el 18 y los «Total» quedan «Homologado · No se usa»", () => {
    const renglones = [
      renglon(bm2.r16, "base", { renglon: "16" }),
      renglon(bm2.r17, "no_se_usa", { renglon: "17" }),
      renglon(bm2.r18, "autorretencion_ica", { renglon: "18" }),
      renglon(bm2.total15, "no_se_usa"),
      renglon(bm2.total16, "no_se_usa"),
      renglon(llave("Total ingresos gravables"), "no_se_usa", { renglon: "19.2" }),
      renglon(llave("Total autorretención"), "no_se_usa", { renglon: "19.3" }),
    ];
    const r = aplicarPrecedenciaIca(renglones, ENVIGADO, bm1);
    expect(r.map((x) => [x.campo, x.origenCampo])).toEqual([
      ["no_se_usa", "homologado"],
      ["no_se_usa", "homologado"],
      ["no_se_usa", "homologado"],
      ["no_se_usa", "homologado"],
      ["no_se_usa", "homologado"],
      ["base", "homologado"],
      ["autorretencion_ica", "homologado"],
    ]);
  });

  it("otro número de columna no cuenta; y desde otro municipio se propone «Como en Envigado»", () => {
    expect(proponerCampoIca(llave("Total", "17. Tarifa"), null, ENVIGADO, bm1)).toEqual({ campo: null, origenCampo: null, comoEn: [] });
    expect(proponerCampoIca(bm2.r16, "base", NEIVA, bm1)).toEqual({ campo: "no_se_usa", origenCampo: "otro_municipio", comoEn: ["Envigado"] });
  });

  it("si la exacta y la del número no coinciden, manda la exacta; si dos del número no coinciden, ninguna", () => {
    const conExacta = [...bm1, h(ENVIGADO, "Envigado", bm2.r16, "base")];
    expect(proponerCampoIca(bm2.r16, null, ENVIGADO, conExacta)).toMatchObject({ campo: "base", origenCampo: "homologado" });
    const dos = [h(ENVIGADO, "Envigado", llave("Total", "16"), "no_se_usa"), h(ENVIGADO, "Envigado", llave("Total", "16. Otro texto"), "base")];
    expect(proponerCampoIca(llave("Total", "16. Ingresos"), "otro_suma", ENVIGADO, dos)).toMatchObject({ campo: "otro_suma", origenCampo: "ia" });
  });

  it("al confirmar el BM2 no se crea otra homologación: es la misma del BM1", () => {
    const filas = [{ llave: bm2.r16, rotulo: "Ingresos gravables del bimestre en el município ($ COP)", columna: "16. Ingresos gravables…", renglon: "16", campo: "no_se_usa" as const }];
    const plan = planHomologacionIca(filas, [{ id: 7, llave: bm1[0]!.llave, campo: "no_se_usa" }]);
    expect(plan.nuevas).toEqual([]);
    expect(plan.iguales.map((x) => x.id)).toEqual([7]);
    const otra = planHomologacionIca([{ ...filas[0]!, campo: "base" as const }], [{ id: 7, llave: bm1[0]!.llave, campo: "no_se_usa" }]);
    expect(otra.conflictos).toMatchObject([{ id: 7, campoHomologado: "no_se_usa", campoDocumento: "base" }]);
  });
});

describe("el mismo rótulo con la columna en una sola de las dos lecturas (las sanciones de Bucaramanga)", () => {
  const BUCARAMANGA = 5;
  const CORRECCION = "SANCIÓN POR CORRECCIÓN: 10% del mayor valor sin emplazamiento";
  const INEXACTITUD = "SANCIÓN POR INEXACTITUD: 1/4 de la impuesta";
  const EXTEMPORANEIDAD = "SANCIÓN POR EXTEMPORANEIDAD: 10% por mes o fracción";
  const AUTORRETENCION = "AUTORETENCIÓN POR VENTA DE BIENES";
  const b = (rotulo: string, columna: string, campo: HomologacionIca["campo"]) => h(BUCARAMANGA, "Bucaramanga", llave(rotulo, columna), campo);
  // Lo homologado: las sanciones se leyeron sin columna; la autorretención, en la matriz.
  const homologado = [
    b(CORRECCION, "", "sancion_1"),
    b(INEXACTITUD, "", "sancion_1"),
    b(EXTEMPORANEIDAD, "", "sancion_2"),
    b(AUTORRETENCION, "IND Y CIO", "autorretencion_ica"),
    b(AUTORRETENCION, "AVISOS Y TABL", "avisos_tableros"),
    b(AUTORRETENCION, "TOTAL", "no_se_usa"),
  ];
  const campos = (filas: RenglonParaPrecedencia[], con = homologado, municipio = BUCARAMANGA) => aplicarPrecedenciaIca(filas, municipio, con).map((x) => [x.campo, x.origenCampo]);

  it("leídas con la columna «TOTAL» llegan a su campo homologado, no al que propone la IA", () => {
    expect(campos([renglon(llave(CORRECCION, "TOTAL"), "sancion_1"), renglon(llave(INEXACTITUD, "TOTAL"), "sancion_2"), renglon(llave(EXTEMPORANEIDAD, "TOTAL"), "otro_suma")])).toEqual([
      ["sancion_1", "parecido"],
      ["sancion_1", "parecido"],
      ["sancion_2", "parecido"],
    ]);
  });

  it("al revés también: homologada con columna y leída sin ella", () => {
    expect(campos([renglon(llave(INEXACTITUD), "sancion_2")], [b(INEXACTITUD, "TOTAL", "sancion_1")])).toEqual([["sancion_1", "parecido"]]);
  });

  it("si está la exacta, manda la exacta", () => {
    expect(campos([renglon(llave(INEXACTITUD, "TOTAL"), "otro_suma")], [...homologado, b(INEXACTITUD, "TOTAL", "sancion_2")])).toEqual([["sancion_2", "homologado"]]);
  });

  it("una fila de matriz no se confunde: ni varias columnas en el documento ni campos distintos en lo homologado", () => {
    // El rótulo llega en dos columnas: la homologación sin columna no dice cuál es.
    expect(campos([renglon(llave(INEXACTITUD, "IND Y CIO"), "otro_suma"), renglon(llave(INEXACTITUD, "TOTAL"), "sancion_2")])).toEqual([
      ["otro_suma", "ia"],
      ["sancion_2", "ia"],
    ]);
    // Llega sin columna y lo homologado va a campos distintos según la columna.
    expect(campos([renglon(llave(AUTORRETENCION), "autorretencion_ica")])).toEqual([["autorretencion_ica", "ia"]]);
    // Dos columnas distintas no son una columna que falta.
    expect(campos([renglon(llave(AUTORRETENCION, "S. BOMB"), "bomberil")])).toEqual([["bomberil", "ia"]]);
  });

  it("solo en su municipio, y la segunda aparición del rótulo no es la primera", () => {
    expect(campos([renglon(llave(INEXACTITUD, "TOTAL"), "sancion_2")], homologado, NEIVA)).toEqual([["sancion_2", "ia"]]);
    expect(mismoRotuloSinColumnaIca(llave("SANCIÓN", "TOTAL", 2), llave("SANCIÓN", "", 1))).toBe(false);
    expect(mismoRotuloSinColumnaIca(llave("SANCIÓN", "TOTAL"), llave("SANCIÓN", ""))).toBe(true);
    expect(mismoRotuloSinColumnaIca(llave("SANCIÓN", "TOTAL"), llave("SANCIÓN", "VALOR"))).toBe(false);
  });
});

describe("al confirmar: plan de la homologación y conflictos", () => {
  const r = (renglonN: string, rotulo: string, campo: RenglonParaPrecedencia["campo"], columna: string | null = null) => {
    const c = f(renglonN, rotulo, "0");
    return { llave: llaveRotuloIca({ rotulo: c.rotulo, columna }, 1), rotulo: c.rotulo, columna, renglon: renglonN, campo };
  };

  it("crea las que faltan, suma uso a las iguales y separa los conflictos", () => {
    const filas = [
      r("17", "AUTORRETENCIÓN ICA", "autorretencion_ica"),
      r("19", "TOTAL SALDO A CARGO", "total_a_pagar"),
      r("22", "TOTAL A PAGAR", "total_a_pagar"),
      r("20", "SALDO A FAVOR", null),
      { ...r("", "Valor escrito", "base"), digitado: true },
    ];
    const existentes = [
      { id: 10, llave: filas[1]!.llave, campo: "total_a_pagar" },
      { id: 11, llave: filas[2]!.llave, campo: "no_se_usa" },
    ];
    const plan = planHomologacionIca(filas, existentes);
    expect(plan.nuevas.map((x) => x.renglon)).toEqual(["17"]);
    expect(plan.iguales.map((x) => x.id)).toEqual([10]);
    expect(plan.conflictos).toHaveLength(1);
    expect(plan.conflictos[0]).toMatchObject({ id: 11, campoHomologado: "no_se_usa", campoDocumento: "total_a_pagar" });
    expect(mensajeConflictoHomologacionIca(plan.conflictos[0]!)).toBe("El renglón 22 «TOTAL A PAGAR» está homologado a «No se usa» y aquí va a «13 · Total a pagar».");
  });

  it("lo que se dejó «Sin clasificar» a mano se recuerda como «No se usa»; lo que nadie tocó, no se guarda", () => {
    const aMano = { ...r("1", "RETENCIÓN POR COMPRA DE BIENES", null, "IND Y CIO"), origenCampo: "usuario" as const };
    const sinTocar = { ...r("2", "NOMBRE DEL CONTADOR", null), origenCampo: null };
    const nuevo = planHomologacionIca([aMano, sinTocar], []);
    expect(nuevo.nuevas).toMatchObject([{ renglon: "1", campo: "no_se_usa" }]);

    // Ya en «No se usa»: solo suma un uso. Homologado a un campo: se pregunta.
    expect(planHomologacionIca([aMano], [{ id: 8, llave: aMano.llave, campo: "no_se_usa" }]).iguales.map((x) => x.id)).toEqual([8]);
    const otra = planHomologacionIca([aMano], [{ id: 8, llave: aMano.llave, campo: "reteica_terceros" }]);
    expect(otra.nuevas).toEqual([]);
    expect(otra.conflictos).toMatchObject([{ id: 8, campoHomologado: "reteica_terceros", campoDocumento: "no_se_usa" }]);
  });

  it("las sanciones se homologan por su posición: la 1 y la 2 son campos distintos", () => {
    const fila = r("18", "MAS SANCIONES", "sancion_1");
    expect(planHomologacionIca([fila], [{ id: 5, llave: fila.llave, campo: "sancion_1" }]).iguales.map((x) => x.id)).toEqual([5]);
    const otra = planHomologacionIca([fila], [{ id: 5, llave: fila.llave, campo: "sancion_2" }]);
    expect(otra.conflictos).toMatchObject([{ id: 5, campoHomologado: "sancion_2", campoDocumento: "sancion_1" }]);
  });
});

describe("Homologación de campos ICA: orden del formulario y resumen por campo", () => {
  const fila = (renglonVisto: string | null, rotulo: string, campo: string, columna: string | null = null, aparicion = 1): HomologacionParaResumenIca => ({
    renglonVisto,
    rotulo,
    llave: llave(rotulo, columna ?? "", aparicion),
    columna,
    campo,
  });
  // Como el formulario de Apartadó: los renglones en matriz (base gravable y valor) y dos «29».
  const APARTADO = [
    fila("30", "TOTAL A PAGAR", "total_a_pagar"),
    fila("29", "TOTAL SALDO A FAVOR (RENGLÓN 23+24+25+26-27) si resultado menor a cero", "saldo_a_favor", "VALOR"),
    fila("29", "TOTAL SALDO A FAVOR (RENGLÓN 23+24+25+26-27) si resultado menor a cero", "no_se_usa", "BASE GRAVABLE"),
    fila("29", "MAS INTERESES DE MORA", "intereses"),
    fila("27", "MENOS SALDO A FAVOR", "saldo_favor_anterior", "VALOR"),
    fila("27", "MENOS SALDO A FAVOR", "no_se_usa", "BASE GRAVABLE"),
    fila("15", "AUTORETENCION POR ACTIVIDAD COMERCIAL", "autorretencion_ica", "VALOR"),
    fila("15", "AUTORETENCION POR ACTIVIDAD COMERCIAL", "base", "BASE GRAVABLE"),
    fila("16", "AUTORETENCION POR ACTIVIDAD SERVICIOS", "autorretencion_ica", "VALOR"),
    fila(null, "FECHA", "fecha_presentacion"),
    fila(null, "No.", "radicado"),
  ];

  it("ordena como el formulario: sin número primero, luego por número (2 antes que 10) y en el renglón por rótulo y columna", () => {
    const orden = [...APARTADO].sort(compararRenglonHomologacionIca).map((h) => `${h.renglonVisto ?? "—"} ${h.rotulo.slice(0, 12)} ${h.columna ?? ""}`.trim());
    expect(orden).toEqual([
      "— FECHA",
      "— No.",
      "15 AUTORETENCIO BASE GRAVABLE",
      "15 AUTORETENCIO VALOR",
      "16 AUTORETENCIO VALOR",
      "27 MENOS SALDO  BASE GRAVABLE",
      "27 MENOS SALDO  VALOR",
      "29 MAS INTERESE",
      "29 TOTAL SALDO  BASE GRAVABLE",
      "29 TOTAL SALDO  VALOR",
      "30 TOTAL A PAGA",
    ]);
    expect([fila("10", "B", "base"), fila("2", "A", "base"), fila("6.2", "C", "base"), fila("6.1", "D", "base")].sort(compararRenglonHomologacionIca).map((h) => h.renglonVisto)).toEqual([
      "2",
      "6.1",
      "6.2",
      "10",
    ]);
  });

  it("dice a qué renglones va cada campo, en el orden de «Revisar»", () => {
    const r = resumenHomologacionIca(APARTADO);
    expect(r.datos.map((c) => c.numero)).toEqual(["1", "2", "3"]);
    expect(r.datos.find((c) => c.clave === "fecha_vencimiento")?.renglones).toEqual([]);
    expect(r.valores.map((c) => c.numero)).toEqual(["4", "5", "6.1", "6.2", "6.3", "7", "8", "9", "10", "11", "12", "13", "14"]);
    const renglones = (clave: string) => r.valores.find((c) => c.clave === clave)?.renglones.map((h) => `${h.renglonVisto} ${h.columna ?? ""}`.trim());
    expect(renglones("autorretencion_ica")).toEqual(["15 VALOR", "16 VALOR"]);
    expect(renglones("saldo_favor_anterior")).toEqual(["27 VALOR"]);
    expect(renglones("saldo_a_favor")).toEqual(["29 VALOR"]);
    expect(renglones("intereses")).toEqual(["29"]);
    expect(renglones("seguridad")).toEqual([]);
    expect(r.noSeUsan).toBe(2);
    // 2, 3, 4, 5, 9, 12, 13 y 14 de los 15 con número (el 1 sale del calendario).
    expect(r.conRenglon).toBe(8);
    expect(r.pedidos).toBe(15);
    expect(r.enPausa).toEqual([]);
  });

  it("los otros que suman o restan salen solo si algún renglón va a ellos, antes del total; un campo en pausa va aparte", () => {
    const r = resumenHomologacionIca([...APARTADO, fila("26", "OTROS", "otro_resta", "VALOR"), fila(null, "FECHA DE PAGO", "fecha_pago")]);
    expect(r.valores.map((c) => c.numero || c.clave).slice(-4)).toEqual(["12", "otro_resta", "13", "14"]);
    expect(r.valores.some((c) => c.clave === "otro_suma")).toBe(false);
    expect(r.enPausa.map((h) => h.rotulo)).toEqual(["FECHA DE PAGO"]);
    expect(r.conRenglon).toBe(8);
    expect(resumenHomologacionIca([]).conRenglon).toBe(0);
  });
});
