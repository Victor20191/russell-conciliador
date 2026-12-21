import { describe, expect, it } from "vitest";
import { dvNit } from "@/lib/nit";
import {
  APARTADO_B4,
  ARMENIA_BM1,
  BARRANQUILLA_BM1,
  BARRANQUILLA_BM1_DECLARACION,
  BOGOTA_BIM4,
  CARTAGENA_BM4,
  CUCUTA_BM1,
  CUCUTA_BM4_CORRECCION,
  declaracion,
  DOSQUEBRADAS_BORRADOR,
  f,
  GIRARDOT_ABRIL,
  lecturaDe,
  MAGANGUE_BM2,
  NEIVA_ENERO,
  NEIVA_SEPTIEMBRE,
  NIT_FICTICIO_ICA,
  RAZON_SOCIAL_FICTICIA_ICA,
  OTRO_DOCUMENTO,
  PALMIRA_AGOSTO,
  PEREIRA_BM1,
  PIEDECUESTA_AGOSTO,
  reclasificar,
  SINCELEJO_Y_DOSQUEBRADAS,
  SOACHA_BM5,
  SOPORTE_DE_PAGO,
  VALLEDUPAR_BIM1,
  VALLEDUPAR_BIM4,
} from "./__fixtures__/declaraciones-ica";
import {
  controlesDeclaracionIca,
  controlesParaGuardar,
  convieneReleer,
  cuantosImpidenConfirmar,
  dobleConteoIca,
  dvDistintaIca,
  entidadCoincide,
  evaluarLecturaIca,
  leerControlesGuardados,
  lecturaIgualOMejor,
  mensajeSaldoAFavorIca,
  MENSAJE_SOLO_RETEICA,
  MENSAJE_SOPORTE_PAGO,
  MENSAJE_TOTAL_VARIOS,
  mensajeSancionesSinTipoIca,
  pareceRetencionATercerosIca,
  pistaSumaIca,
  razonSocialDelClienteIca,
  sumaDeclaracionIca,
  TOLERANCIA_SUMA_ICA,
  type ContextoControlesIca,
  type EvaluacionIca,
} from "./controles";
import { normalizarDeclaracionIca, normalizarLecturaIca, type DeclaracionCrudaIca, type DeclaracionLeidaIca, type LecturaCrudaIca } from "./lectura";
import { nivelAlertaControlIca } from "./revision";
import type { PeriodicidadIca } from "./municipios";

/** Contexto de un cargue de 2026 con cierre a diciembre (salvo que se diga otra cosa). */
function ctx(nombre: string, departamento: string, periodicidad: PeriodicidadIca, extra: Partial<ContextoControlesIca> = {}): ContextoControlesIca {
  return { nitCliente: NIT_FICTICIO_ICA, nombreCliente: RAZON_SOCIAL_FICTICIA_ICA, municipio: { nombre, departamento }, anio: 2026, mesCorte: 12, periodicidadElegida: periodicidad, nombreArchivo: "declaracion.pdf", ...extra };
}

function evaluar(lectura: LecturaCrudaIca | DeclaracionCrudaIca, contexto: ContextoControlesIca): EvaluacionIca {
  const cruda = "tipoDocumento" in lectura ? lectura : lecturaDe(lectura);
  return evaluarLecturaIca(normalizarLecturaIca(cruda), contexto);
}

const claves = (e: EvaluacionIca) => e.controles.map((c) => c.clave);
const control = (e: EvaluacionIca, clave: string) => e.controles.find((c) => c.clave === clave);
const camposDe = (d: DeclaracionCrudaIca) => normalizarDeclaracionIca(d).campos;

const NEIVA = ctx("Neiva", "Huila", "Mensual");
const BARRANQUILLA = ctx("Barranquilla", "Atlántico", "Bimestral");
const CARTAGENA = ctx("Cartagena de Indias", "Bolívar", "Bimestral");
const CUCUTA = ctx("San José de Cúcuta", "Norte de Santander", "Bimestral");

describe("suma de los campos frente al total (tolerancia 1.000)", () => {
  it.each([
    ["Barranquilla BM1", BARRANQUILLA_BM1_DECLARACION, 23616000],
    ["Cartagena BM4", CARTAGENA_BM4, 3266000],
    ["Cúcuta BM1 (miles con coma)", CUCUTA_BM1, 3671000],
    ["Cúcuta BM4 (corrección)", CUCUTA_BM4_CORRECCION, 4067000],
    ["Armenia (otro valor que resta)", ARMENIA_BM1, 1713000],
    ["Pereira (códigos)", PEREIRA_BM1, 455000],
    ["Soacha BM5", SOACHA_BM5, 103000],
    ["Magangué BM2 (secciones repetidas)", MAGANGUE_BM2, 1640000],
    ["Girardot (solo ReteICA)", GIRARDOT_ABRIL, 47000],
    ["Apartadó B4", APARTADO_B4, 3914000],
    ["Piedecuesta (columna E en «No se usa»)", PIEDECUESTA_AGOSTO, 284000],
    ["Palmira (campo 5 = 20 + 22, con centavos)", PALMIRA_AGOSTO, 398000],
  ])("%s cuadra", (_caso, d, total) => {
    const suma = sumaDeclaracionIca(camposDe(d));
    expect(suma).toMatchObject({ esperado: total, total, diferencia: 0, cuadra: true });
  });

  it("la diferencia de hasta 1.000 se tolera; un peso más, no", () => {
    const con = (total: string) => camposDe(declaracion("X", "Y", [f("1", "AUTO", "1.000.000", "autorretencion_ica"), f("2", "TOTAL", total, "total_a_pagar")]));
    expect(sumaDeclaracionIca(con("1.001.000"))!.cuadra).toBe(true);
    expect(sumaDeclaracionIca(con("999.000"))!.cuadra).toBe(true);
    expect(sumaDeclaracionIca(con("1.001.001"))).toMatchObject({ cuadra: false, diferencia: TOLERANCIA_SUMA_ICA + 1 });
  });

  it("lo que resta se toma en valor absoluto y el esperado no baja de 0", () => {
    const negativo = camposDe(declaracion("X", "Y", [f("1", "AUTO", "500.000", "autorretencion_ica"), f("2", "LE PRACTICARON", "-200.000", "retenciones_a_favor"), f("3", "TOTAL", "300.000", "total_a_pagar")]));
    expect(sumaDeclaracionIca(negativo)!.cuadra).toBe(true);
    const saldoAFavor = camposDe(declaracion("X", "Y", [f("1", "AUTO", "100.000", "autorretencion_ica"), f("2", "LE PRACTICARON", "300.000", "retenciones_a_favor"), f("3", "TOTAL", "0", "total_a_pagar")]));
    expect(sumaDeclaracionIca(saldoAFavor)).toMatchObject({ esperado: 0, cuadra: true });
  });

  it("sin un único total no hay suma", () => {
    expect(sumaDeclaracionIca(camposDe(VALLEDUPAR_BIM4))).toBeNull();
    expect(sumaDeclaracionIca(camposDe(declaracion("X", "Y", [f("1", "AUTO", "1.000", "autorretencion_ica")])))).toBeNull();
  });

  it("si la suma no cuadra, avisa y pide releer", () => {
    const e = evaluar(reclasificar(SOACHA_BM5, { "20": "no_se_usa" }), ctx("Soacha", "Cundinamarca", "Bimestral"));
    expect(control(e, "suma")).toMatchObject({ nivel: "informativa", releer: true });
    expect(control(e, "suma")!.mensaje).toContain("Esperado 249.000; total leído 103.000");
    expect(convieneReleer(e)).toBe(true);
  });
});

describe("total en 0 (Neiva y Bogotá)", () => {
  it("Neiva enero: la IA propone el 22 en 0, avisa; con el 19 como total, cuadra", () => {
    const propuesta = evaluar(NEIVA_ENERO, NEIVA);
    expect(claves(propuesta)).toEqual(expect.arrayContaining(["suma", "total_cero"]));
    expect(propuesta.suma).toMatchObject({ esperado: 848000, total: 0, cuadra: false });

    const corregida = evaluar(reclasificar(NEIVA_ENERO, { "19": "total_a_pagar", "22": "no_se_usa" }), NEIVA);
    expect(corregida.suma).toMatchObject({ esperado: 848000, total: 848000, cuadra: true });
    expect(claves(corregida)).not.toContain("total_cero");
    expect(claves(corregida)).not.toContain("suma");
  });

  it("Bogotá BIM 4: el 27 en 0 («presentada sin pago») avisa; el total está en el 25", () => {
    const bogota = ctx("Bogotá, D. C.", "Bogotá, D. C.", "Bimestral");
    expect(claves(evaluar(BOGOTA_BIM4, bogota))).toContain("total_cero");
    const corregida = evaluar(reclasificar(BOGOTA_BIM4, { "25": "total_a_pagar", "27": "no_se_usa" }), bogota);
    expect(corregida.suma).toMatchObject({ total: 2891000, cuadra: true });
    expect(claves(corregida)).not.toContain("total_cero");
  });
});

describe("autorretención en 0 (Girardot)", () => {
  it("no bloquea por el campo 5: avisa que solo trae ReteICA", () => {
    const e = evaluar(GIRARDOT_ABRIL, ctx("Girardot", "Cundinamarca", "Mensual"));
    expect(control(e, "solo_reteica")).toEqual({ clave: "solo_reteica", nivel: "informativa", mensaje: MENSAJE_SOLO_RETEICA });
    expect(claves(e)).not.toContain("campo_2");
    expect(claves(e)).not.toContain("suma");
    expect(e.periodo).toEqual({ mesFinal: 4, periodicidad: "Mensual", origen: "texto" });
  });

  it("sin ningún renglón de autorretención, falta el campo 5 y se relee", () => {
    const e = evaluar(reclasificar(GIRARDOT_ABRIL, { "5": "no_se_usa" }), ctx("Girardot", "Cundinamarca", "Mensual"));
    expect(control(e, "campo_2")).toMatchObject({ nivel: "bloquea", releer: true });
  });
});

describe("doble conteo", () => {
  it("Barranquilla: el 21 (17 + 19 + 20) asignado también avisa", () => {
    expect(dobleConteoIca(camposDe(BARRANQUILLA_BM1_DECLARACION))).toEqual([]);
    const avisos = dobleConteoIca(camposDe(reclasificar(BARRANQUILLA_BM1_DECLARACION, { "21": "autorretencion_ica" })));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.mensaje).toContain("renglón 21");
    expect(avisos[0]!.mensaje).toContain("renglón 17 + renglón 19 + renglón 20");
    expect(avisos[0]!.nivel).toBe("informativa");
  });

  it("Apartadó: el 23 (retención y autorretención) asignado a ReteICA avisa", () => {
    const avisos = dobleConteoIca(camposDe(reclasificar(APARTADO_B4, { "23": "reteica_terceros" })));
    expect(avisos.map((a) => a.mensaje)).toEqual([expect.stringContaining("renglón 23")]);
  });

  it("Palmira: el 24 (que suma retención y autorretención) asignado avisa", () => {
    const avisos = dobleConteoIca(camposDe(reclasificar(PALMIRA_AGOSTO, { "24": "otro_suma" })));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.mensaje).toContain("renglón 24");
  });

  it("Cúcuta: el 17 repite el valor del 20", () => {
    const e = evaluar(reclasificar(CUCUTA_BM1, { "17": "autorretencion_ica" }), CUCUTA);
    expect(claves(e).filter((c) => c.startsWith("doble_conteo"))).toHaveLength(1);
    expect(control(e, "suma")).toBeDefined();
  });

  it("Piedecuesta: la columna E sin redondear frente al 11", () => {
    expect(dobleConteoIca(camposDe(PIEDECUESTA_AGOSTO))).toEqual([]);
    expect(dobleConteoIca(camposDe(reclasificar(PIEDECUESTA_AGOSTO, { "11": "autorretencion_ica" })))).toHaveLength(1);
  });

  it("no da falsos avisos en declaraciones que cuadran", () => {
    for (const d of [CARTAGENA_BM4, CUCUTA_BM1, ARMENIA_BM1, PEREIRA_BM1, SOACHA_BM5, MAGANGUE_BM2, GIRARDOT_ABRIL, APARTADO_B4, PALMIRA_AGOSTO]) {
      expect(dobleConteoIca(camposDe(d)), d.entidad).toEqual([]);
    }
  });
});

describe("saldos a favor (9 y 14)", () => {
  const BASE = [f("17", "AUTORRETENCIÓN", "500.000", "autorretencion_ica"), f("23", "MENOS RETENCIONES QUE LE PRACTICARON", "100.000", "retenciones_a_favor")] as const;

  it("el saldo a favor del período anterior (9) resta, aunque venga negativo", () => {
    const d = declaracion("X", "Y", [...BASE, f("25", "MENOS SALDO A FAVOR BIMESTRE ANTERIOR", "-150.000", "saldo_favor_anterior"), f("31", "TOTAL A PAGAR", "250.000", "total_a_pagar")]);
    expect(sumaDeclaracionIca(camposDe(d))).toMatchObject({ esperado: 250000, cuadra: true });
  });

  it("el saldo a favor de la declaración (14) no entra en la suma: cuadra si es lo que resta de más", () => {
    const d = declaracion("X", "Y", [
      ...BASE,
      f("25", "MENOS SALDO A FAVOR BIMESTRE ANTERIOR", "700.000", "saldo_favor_anterior"),
      f("30", "SALDO A FAVOR", "300.000", "saldo_a_favor"),
      f("31", "TOTAL A PAGAR", "0", "total_a_pagar"),
    ]);
    expect(sumaDeclaracionIca(camposDe(d))).toMatchObject({ esperado: 0, total: 0, cuadra: true });
    expect(mensajeSaldoAFavorIca(camposDe(d))).toBeNull();
    const e = evaluar(d, NEIVA);
    expect(claves(e)).not.toContain("saldo_a_favor");
    // Se piden como los demás: sin renglón ni «No viene», faltan.
    expect(control(evaluar(declaracion("X", "Y", [...BASE, f("31", "TOTAL A PAGAR", "400.000", "total_a_pagar")]), NEIVA), "campos_faltantes")!.mensaje).toMatch(/ 9, .* y 14:/);
  });

  it("un saldo a favor que no es lo que resta de más avisa, sin impedir confirmar", () => {
    const distinto = camposDe(declaracion("X", "Y", [...BASE, f("25", "MENOS SALDO ANTERIOR", "700.000", "saldo_favor_anterior"), f("30", "SALDO A FAVOR", "250.000", "saldo_a_favor"), f("31", "TOTAL A PAGAR", "0", "total_a_pagar")]));
    expect(mensajeSaldoAFavorIca(distinto)).toBe("El saldo a favor (14) es 250.000; lo que resta menos lo que suma da 300.000: revisa la clasificación.");
    const conTotal = declaracion("X", "Y", [...BASE, f("30", "SALDO A FAVOR", "400.000", "saldo_a_favor"), f("31", "TOTAL A PAGAR", "400.000", "total_a_pagar")]);
    const e = evaluar(conTotal, NEIVA);
    expect(control(e, "saldo_a_favor")).toEqual({
      clave: "saldo_a_favor",
      nivel: "informativa",
      mensaje: "El saldo a favor (14) es 400.000, pero lo que resta no supera lo que suma: revisa si va en otro campo o si falta un renglón que resta.",
    });
    // En 0 no dice nada.
    expect(mensajeSaldoAFavorIca(camposDe(declaracion("X", "Y", [...BASE, f("30", "SALDO A FAVOR", "0", "saldo_a_favor"), f("31", "TOTAL A PAGAR", "400.000", "total_a_pagar")])))).toBeNull();
  });
});

describe("fecha de presentación posterior a hoy", () => {
  const VALLEDUPAR = ctx("Valledupar", "Cesar", "Bimestral");

  it("no deja confirmar: casi siempre es un error al escribirla (2610 por 2026)", () => {
    const e = evaluar(VALLEDUPAR_BIM1, { ...VALLEDUPAR, hoy: "2026-03-19" });
    expect(control(e, "presentacion_futura")).toEqual({
      clave: "presentacion_futura",
      nivel: "bloquea",
      mensaje: "La fecha de presentación (2) es 20/03/2026, posterior a hoy: corrígela en la cabecera.",
    });
  });

  it("el mismo día o antes no dice nada; sin la fecha de hoy no se compara", () => {
    expect(claves(evaluar(VALLEDUPAR_BIM1, { ...VALLEDUPAR, hoy: "2026-03-20" }))).not.toContain("presentacion_futura");
    expect(claves(evaluar(VALLEDUPAR_BIM1, VALLEDUPAR))).not.toContain("presentacion_futura");
  });
});

describe("campo 13 (total a pagar)", () => {
  it("Valledupar: el total en más de un renglón no deja confirmar", () => {
    const e = evaluar(VALLEDUPAR_BIM4, ctx("Valledupar", "Cesar", "Bimestral"));
    expect(control(e, "campo_8_varios")).toEqual({ clave: "campo_8_varios", nivel: "bloquea", mensaje: MENSAJE_TOTAL_VARIOS, releer: true });
    expect(e.suma).toBeNull();
  });

  it("con el total en dos renglones (32 y 35) tampoco", () => {
    const e = evaluar(reclasificar(VALLEDUPAR_BIM4, { "30": "no_se_usa" }), ctx("Valledupar", "Cesar", "Bimestral"));
    expect(control(e, "campo_8_varios")!.nivel).toBe("bloquea");
    expect(cuantosImpidenConfirmar(e.controles)).toBeGreaterThan(0);
  });

  it("Valledupar con un solo total cuadra; la fecha «23/09/026» queda vacía con aviso", () => {
    const e = evaluar(reclasificar(VALLEDUPAR_BIM4, { "30": "no_se_usa", "32": "no_se_usa" }), ctx("Valledupar", "Cesar", "Bimestral"));
    expect(claves(e)).not.toContain("campo_8_varios");
    expect(e.suma).toMatchObject({ total: 1802000, cuadra: true });
    expect(control(e, "fecha_presentacion")).toMatchObject({ nivel: "informativa" });
    expect(control(e, "fecha_presentacion")!.mensaje).toContain("23/09/026");
  });

  it("Barranquilla: el total en 26, 27 y 29 asignado a los tres no deja confirmar", () => {
    const e = evaluar(reclasificar(BARRANQUILLA_BM1_DECLARACION, { "26": "total_a_pagar", "27": "total_a_pagar" }), BARRANQUILLA);
    expect(control(e, "campo_8_varios")!.nivel).toBe("bloquea");
  });

  it("sin total, falta el campo 11", () => {
    const e = evaluar(reclasificar(SOACHA_BM5, { "27": "no_se_usa" }), ctx("Soacha", "Cundinamarca", "Bimestral"));
    expect(control(e, "campo_8")).toMatchObject({ nivel: "bloquea", releer: true });
  });
});

describe("municipio: la entidad que expide, no la dirección", () => {
  it("Cartagena: la dirección dice «Medellín», pero la entidad es Cartagena", () => {
    const e = evaluar(CARTAGENA_BM4, { ...CARTAGENA, nombreArchivo: "Declaracion Rete-Autoica BM4.pdf" });
    expect(e.rechazo).toBeNull();
    expect(claves(e)).not.toContain("municipio");
    expect(e.periodo).toMatchObject({ mesFinal: 8, periodicidad: "Bimestral" });
    expect(e.suma).toMatchObject({ cuadra: true });
  });

  it("Cartagena cargada en Cartago no deja confirmar", () => {
    const e = evaluar(CARTAGENA_BM4, ctx("Cartago", "Valle del Cauca", "Bimestral"));
    expect(control(e, "municipio")).toMatchObject({ nivel: "bloquea" });
    expect(control(e, "municipio")!.mensaje).toContain("no de Cartago");
  });

  it("reconoce el municipio por sus palabras con peso", () => {
    expect(entidadCoincide("ALCALDÍA DE CÚCUTA", "San José de Cúcuta")).toBe(true);
    expect(entidadCoincide("DISTRITO TURÍSTICO Y CULTURAL DE CARTAGENA DE INDIAS", "Cartagena de Indias")).toBe(true);
    expect(entidadCoincide("SECRETARÍA DISTRITAL DE HACIENDA DE BOGOTÁ, D. C.", "Bogotá, D. C.")).toBe(true);
    expect(entidadCoincide("MUNICIPIO DE ARMENIA", "Armenia")).toBe(true);
    expect(entidadCoincide("DISTRITO DE CARTAGENA DE INDIAS", "Cartago")).toBe(false);
    expect(entidadCoincide("", "Neiva")).toBe(false);
  });

  it("sin entidad avisa; con otro departamento, también", () => {
    expect(control(evaluar({ ...NEIVA_ENERO, entidad: "" }, NEIVA), "municipio_desconocido")!.nivel).toBe("informativa");
    expect(control(evaluar(ARMENIA_BM1, ctx("Armenia", "Antioquia", "Bimestral")), "departamento")!.nivel).toBe("informativa");
  });
});

describe("contribuyente", () => {
  it("Armenia imprime «Dv 0»: está sin diligenciar y no avisa", () => {
    const e = evaluar(ARMENIA_BM1, ctx("Armenia", "Quindío", "Bimestral"));
    expect(e.declaracion!.dv).toBe("0");
    expect(claves(e)).not.toContain("dv");
    expect(dvDistintaIca("0", NIT_FICTICIO_ICA)).toEqual({ esperada: dvNit(NIT_FICTICIO_ICA), sinDiligenciar: true });
  });

  it("otra DV que no es la del cliente avisa, no bloquea", () => {
    const esperada = dvNit(NIT_FICTICIO_ICA)!;
    const otra = String(esperada === 9 ? 1 : 9);
    const e = evaluar({ ...ARMENIA_BM1, dv: otra }, ctx("Armenia", "Quindío", "Bimestral"));
    expect(control(e, "dv")).toEqual({ clave: "dv", nivel: "informativa", mensaje: `La DV impresa (${otra}) no es la del cliente (${esperada}).` });
    expect(cuantosImpidenConfirmar(e.controles.filter((c) => c.clave === "dv"))).toBe(0);
  });

  it("no hay nada que decir si la DV coincide (aunque sea 0), si no se imprimió o si el NIT no la tiene", () => {
    const conDvCero = Array.from({ length: 50 }, (_, i) => String(900000000 + i)).find((n) => dvNit(n) === 0)!;
    expect(dvDistintaIca("0", conDvCero)).toBeNull();
    expect(dvDistintaIca(String(dvNit(NIT_FICTICIO_ICA)), NIT_FICTICIO_ICA)).toBeNull();
    expect(dvDistintaIca(null, NIT_FICTICIO_ICA)).toBeNull();
    expect(dvDistintaIca("3", "")).toBeNull();
  });

  it("Armenia: sanciones en dos renglones en 0, no pide tipo", () => {
    expect(claves(evaluar(ARMENIA_BM1, ctx("Armenia", "Quindío", "Bimestral")))).not.toContain("sancion_tipo");
  });

  it("NIT ilegible: avisa y pide releer", () => {
    expect(control(evaluar({ ...NEIVA_ENERO, nit: "", dv: "" }, NEIVA), "nit_ilegible")).toMatchObject({ nivel: "informativa", releer: true });
  });
});

describe("las sanciones (Neiva septiembre: un solo renglón «Más sanciones» de 262.000)", () => {
  it("el renglón va a la sanción 1 y cuadra: 365.000 + 262.000 = 627.000", () => {
    const e = evaluar(NEIVA_SEPTIEMBRE, NEIVA);
    expect(camposDe(NEIVA_SEPTIEMBRE).find((c) => c.renglon === "18")!.campo).toBe("sancion_1");
    expect(claves(e)).not.toContain("sin_clasificar");
    expect(e.suma).toMatchObject({ esperado: 627000, cuadra: true });
  });

  it("con valor, pide el tipo (ámbar) aunque el formulario lo marque: es solo una pista", () => {
    for (const lectura of [NEIVA_SEPTIEMBRE, { ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: "extemporaneidad" as const }]) {
      const e = evaluar(lectura, NEIVA);
      expect(control(e, "sancion_tipo")).toMatchObject({ nivel: "bloquea" });
      expect(control(e, "sancion_tipo")!.mensaje).toBe(
        "La sanción 1 (10) es de $ 262.000: elige de qué es (extemporaneidad, corrección, inexactitud, por no declarar u otra).",
      );
      expect(nivelAlertaControlIca(control(e, "sancion_tipo")!)).toBe("accion");
    }
  });

  it("con el tipo elegido no pide nada; «Otra» pide además cuál", () => {
    const d = normalizarLecturaIca(lecturaDe(NEIVA_SEPTIEMBRE)).declaraciones[0]!;
    const conTipo = (tiposSancion: DeclaracionLeidaIca["tiposSancion"]) =>
      controlesDeclaracionIca({ ...d, tiposSancion }, { mesFinal: 9, periodicidad: "Mensual", origen: "ia" }, NEIVA).controles.map((c) => c.clave);
    expect(conTipo({ sancion_1: { tipo: "extemporaneidad", cual: null } })).not.toContain("sancion_tipo");
    expect(conTipo({ sancion_1: { tipo: "otra", cual: "por no enviar información" } })).not.toContain("sancion_tipo");
    expect(conTipo({ sancion_1: { tipo: "otra", cual: null } })).toContain("sancion_tipo");
    expect(mensajeSancionesSinTipoIca([{ campo: "sancion_1", valor: 1000, falta: "cual" }])).toBe("La sanción 1 (10) es «Otra»: escribe cuál.");
  });
});

describe("año, período y fechas", () => {
  it("sin fecha de presentación recuerda escribirla; con ella, o con una impresa que no se convirtió, no", () => {
    const sin = evaluar(NEIVA_ENERO, NEIVA);
    expect(control(sin, "sin_fecha_presentacion")).toEqual({
      clave: "sin_fecha_presentacion",
      nivel: "informativa",
      mensaje: "El formulario no trae la fecha de presentación (2): escríbela a mano, del sello, el radicado o el soporte de pago. Sin ella, «Oportunidad» no puede decir si se presentó a tiempo.",
    });
    const con = evaluar({ ...NEIVA_ENERO, campos: [...NEIVA_ENERO.campos, f("", "FECHA DE PRESENTACIÓN", "18/02/2026", "fecha_presentacion")] }, NEIVA);
    expect(claves(con)).not.toContain("sin_fecha_presentacion");
    const ilegible = evaluar({ ...NEIVA_ENERO, campos: [...NEIVA_ENERO.campos, f("", "FECHA DE PRESENTACIÓN", "23/09/026", "fecha_presentacion")] }, NEIVA);
    expect(claves(ilegible)).toContain("fecha_presentacion");
    expect(claves(ilegible)).not.toContain("sin_fecha_presentacion");
  });

  it("el año distinto del cargue no deja confirmar; el ilegible pide releer", () => {
    expect(control(evaluar({ ...NEIVA_ENERO, anio: "2025" }, NEIVA), "anio")).toMatchObject({ nivel: "bloquea", mensaje: "La declaración es del año 2025; el cargue es de 2026." });
    expect(control(evaluar({ ...NEIVA_ENERO, anio: "" }, NEIVA), "anio")).toMatchObject({ nivel: "bloquea", releer: true });
  });

  it("sin período no deja confirmar; del nombre del archivo avisa", () => {
    const sin = evaluar({ ...NEIVA_ENERO, periodoImpreso: "", periodicidad: "" }, NEIVA);
    expect(control(sin, "periodo")).toMatchObject({ nivel: "bloquea", releer: true });
    const delArchivo = evaluar({ ...NEIVA_ENERO, periodoImpreso: "", periodicidad: "" }, { ...NEIVA, nombreArchivo: "AUTO ICA ENERO.pdf" });
    expect(delArchivo.periodo).toEqual({ mesFinal: 1, periodicidad: "Mensual", origen: "archivo" });
    expect(control(delArchivo, "periodo_archivo")!.nivel).toBe("informativa");
    expect(claves(delArchivo)).not.toContain("periodo_nombre");
  });

  it("avisa si el nombre del archivo dice un período que no es el leído; no cambia el período", () => {
    const e = evaluar(CUCUTA_BM4_CORRECCION, { ...CUCUTA, nombreArchivo: "Autorretencion BIM 3 2026.pdf" });
    expect(e.periodo).toMatchObject({ mesFinal: 8, origen: "texto" });
    expect(control(e, "periodo_nombre")).toEqual({
      clave: "periodo_nombre",
      nivel: "informativa",
      mensaje: "El nombre del archivo dice Bimestre 03 · Mayo-Junio y el formulario se leyó como Bimestre 04 · Julio-Agosto: compruébalo en el original.",
    });
    expect(claves(evaluar(CUCUTA_BM4_CORRECCION, { ...CUCUTA, nombreArchivo: "BM4 Correccion.pdf" }))).not.toContain("periodo_nombre");
    // Si el formulario no dice la periodicidad, se compara con la del municipio en el cargue.
    const lapso = { ...CUCUTA_BM4_CORRECCION, periodoImpreso: "2026/08", periodicidad: "" };
    expect(claves(evaluar(lapso, { ...CUCUTA, nombreArchivo: "AUTO ICA JULIO.pdf" }))).not.toContain("periodo_nombre");
  });

  it("avisa la periodicidad distinta de la elegida y el período posterior al corte", () => {
    const e = evaluar(CUCUTA_BM4_CORRECCION, { ...CUCUTA, periodicidadElegida: "Mensual", mesCorte: 6 });
    expect(control(e, "periodicidad")!.mensaje).toBe("El formulario es bimestral; para este municipio se eligió mensual.");
    expect(control(e, "periodo_posterior")!.mensaje).toContain("Bimestre 04");
  });

  it("avisa la clase del formulario distinta de la del municipio en Municipios ICA", () => {
    const e = evaluar(NEIVA_ENERO, { ...NEIVA, claseElegida: "auto" });
    expect(control(e, "clase")).toMatchObject({
      nivel: "informativa",
      mensaje: "El formulario es de retención y autorretención; en Municipios ICA el municipio es de solo autorretención. Si se leyó mal, corrige la clase.",
    });
    expect(control(evaluar({ ...NEIVA_ENERO, clase: "ica" }, { ...NEIVA, claseElegida: "rete_auto" }), "clase")!.mensaje).toContain("una declaración de ICA");
    // Iguales, sin clase en el municipio o sin clase leída: no avisa.
    expect(claves(evaluar(NEIVA_ENERO, { ...NEIVA, claseElegida: "rete_auto" }))).not.toContain("clase");
    expect(claves(evaluar(NEIVA_ENERO, { ...NEIVA, claseElegida: null }))).not.toContain("clase");
    expect(claves(evaluar({ ...NEIVA_ENERO, clase: "" }, { ...NEIVA, claseElegida: "auto" }))).not.toContain("clase");
  });

  it("el vencimiento lo manda el calendario del municipio", () => {
    expect(control(evaluar(NEIVA_ENERO, { ...NEIVA, vencimientoCalendario: null }), "sin_vencimiento")!.nivel).toBe("informativa");
    expect(control(evaluar(NEIVA_ENERO, { ...NEIVA, vencimientoCalendario: "2026-02-18" }), "vencimiento")!.mensaje).toContain("2026-02-18");
    expect(claves(evaluar(NEIVA_ENERO, { ...NEIVA, vencimientoCalendario: "2026-02-20" }))).not.toContain("vencimiento");
    expect(claves(evaluar(NEIVA_ENERO, NEIVA))).not.toContain("sin_vencimiento");
  });

  it("avisa si ya hay otra del mismo municipio y período", () => {
    const e = evaluar(NEIVA_ENERO, { ...NEIVA, otrasDelPeriodo: [{ numero: "260100012345", establecimiento: null }] });
    expect(control(e, "periodo_repetido")!.mensaje).toContain("mismo número");
  });
});

describe("campos que faltan y renglones sin clasificar", () => {
  it("pide los campos de dinero que no llegaron (también los saldos a favor), salvo los marcados «No viene en el formulario»", () => {
    const e = evaluar(SOACHA_BM5, ctx("Soacha", "Cundinamarca", "Bimestral"));
    expect(control(e, "campos_faltantes")!.mensaje).toBe("Faltan los campos 4, 6.3, 7, 9, 10, 11, 12 y 14: escribe su valor o márcalos «No viene en el formulario».");
    const conAusentes = evaluar(
      SOACHA_BM5,
      ctx("Soacha", "Cundinamarca", "Bimestral", { ausentes: ["base", "sancion_1", "sancion_2", "intereses", "seguridad", "reteica_terceros", "saldo_favor_anterior", "saldo_a_favor"] }),
    );
    expect(claves(conAusentes)).not.toContain("campos_faltantes");
    expect(cuantosImpidenConfirmar(conAusentes.controles)).toBe(0);
  });

  it("la ReteICA a terceros solo se pide en los formularios de retención y autorretención", () => {
    const soloAuto = evaluar({ ...SOACHA_BM5, clase: "auto" }, ctx("Soacha", "Cundinamarca", "Bimestral"));
    expect(control(soloAuto, "campos_faltantes")!.mensaje).toBe("Faltan los campos 4, 6.3, 9, 10, 11, 12 y 14: escribe su valor o márcalos «No viene en el formulario».");
  });

  it("un renglón con valor sin clasificar no deja confirmar; uno en 0, sí", () => {
    const e = evaluar(reclasificar(SOACHA_BM5, { "19": "" }), ctx("Soacha", "Cundinamarca", "Bimestral"));
    expect(control(e, "sin_clasificar")!.mensaje).toContain("renglón 19");
  });
});

describe("la pista cuando la suma no cuadra (Apartadó)", () => {
  const APARTADO = ctx("Apartadó", "Antioquia", "Bimestral");

  it("el 23 como ReteICA cuenta dos veces la autorretención: lo dice y nombra el renglón", () => {
    const e = evaluar(reclasificar(APARTADO_B4, { "19": "no_se_usa", "21": "no_se_usa", "23": "reteica_terceros" }), APARTADO);
    expect(control(e, "suma")!.mensaje).toContain(
      "La diferencia es justo la autorretención (3.659.000): parece contada dos veces. El renglón 23, 3.914.000, en «Retenciones practicadas a terceros (ReteICA)», puede ser un total que ya la incluye: si es así, pásalo a «No se usa» y clasifica su detalle.",
    );
  });

  it("el detalle de retención que quedó en «No se usa» suma la diferencia: lo nombra", () => {
    const e = evaluar(reclasificar(APARTADO_B4, { "19": "no_se_usa", "21": "no_se_usa" }), APARTADO);
    expect(control(e, "suma")!.mensaje).toContain(
      "Los renglones 19 y 21 suman la diferencia (255.000): si son retenciones practicadas a terceros, clasifícalos como «Retenciones practicadas a terceros (ReteICA)».",
    );
  });

  it("sin pista si la diferencia no encaja con ninguno de los dos casos", () => {
    expect(pistaSumaIca(camposDe(APARTADO_B4), { esperado: 3914000, total: 3964000, diferencia: 50000, cuadra: false })).toBeNull();
    expect(pistaSumaIca(camposDe(APARTADO_B4), { esperado: 3964000, total: 3914000, diferencia: -50000, cuadra: false })).toBeNull();
  });

  it("reconoce la retención a terceros por el rótulo: no la autorretención, los totales, lo que le practicaron ni la base", () => {
    const si = (rotulo: string, columna = "") => pareceRetencionATercerosIca({ rotulo, columna });
    expect(si("21.RETENCIONES CAUSADAS POR ACTIVIDAD DE SERVICIOS", "VALOR")).toBe(true);
    expect(si("Retención por compras")).toBe(true);
    expect(si("ReteICA practicada a terceros")).toBe(true);
    expect(si("21.RETENCIONES CAUSADAS POR ACTIVIDAD DE SERVICIOS", "BASE GRAVABLE")).toBe(false);
    expect(si("15.AUTORETENCION POR ACTIVIDAD COMERCIAL", "VALOR")).toBe(false);
    expect(si("Autorretención de industria y comercio")).toBe(false);
    expect(si("23.TOTAL DE RETENCIONES PRACTICADAS A TITULO DE IMPUESTO DE INDUSTRIA Y COMERCIO", "VALOR")).toBe(false);
    expect(si("Menos retenciones que le practicaron")).toBe(false);
  });
});

describe("presentación y borradores", () => {
  it("«Borrador BIM 4» se carga con aviso", () => {
    const e = evaluar(DOSQUEBRADAS_BORRADOR, ctx("Dosquebradas", "Risaralda", "Bimestral"));
    expect(e.rechazo).toBeNull();
    expect(control(e, "borrador")).toEqual({ clave: "borrador", nivel: "informativa", mensaje: "Tiene señales de borrador: marca de agua BORRADOR." });
  });

  it("sin constancia de presentación avisa; «solo pago» también", () => {
    expect(claves(evaluar({ ...NEIVA_ENERO, presentada: "no" }, NEIVA))).toContain("sin_constancia");
    const sinRespuesta = { ...NEIVA_ENERO, presentada: "" as const, constanciaPresentacion: "" };
    const sinRadicado = sinRespuesta.campos.filter((c) => !/radicad/i.test(c.rotulo));
    expect(claves(evaluar({ ...sinRespuesta, campos: sinRadicado }, NEIVA))).toContain("sin_constancia");
    expect(claves(evaluar({ ...sinRespuesta, campos: [...sinRadicado, f("", "Radicado", "26010100012345", "radicado")] }, NEIVA))).not.toContain("sin_constancia");
    expect(claves(evaluar({ ...NEIVA_ENERO, opcionUso: "solo_pago" }, NEIVA))).toContain("solo_pago");
  });
});

describe("un PDF con dos municipios y las copias", () => {
  it("toma la del municipio elegido y avisa la otra", () => {
    const dosquebradas = evaluar(SINCELEJO_Y_DOSQUEBRADAS, ctx("Dosquebradas", "Risaralda", "Bimestral"));
    expect(dosquebradas.indice).toBe(1);
    expect(control(dosquebradas, "otra_declaracion_1")!.mensaje).toContain("ALCALDÍA DE SINCELEJO");
    expect(claves(dosquebradas)).not.toContain("municipio");

    const sincelejo = evaluar(SINCELEJO_Y_DOSQUEBRADAS, ctx("Sincelejo", "Sucre", "Bimestral"));
    expect(sincelejo.indice).toBe(0);
    expect(sincelejo.suma).toMatchObject({ total: 2456000, cuadra: true });
    expect(control(sincelejo, "otra_declaracion_2")!.mensaje).toContain("DOSQUEBRADAS");
  });

  it("Barranquilla: tres copias de la misma declaración, se lee una sin avisos de otra declaración", () => {
    const e = evaluar(BARRANQUILLA_BM1, BARRANQUILLA);
    expect(e.indice).toBe(0);
    expect(claves(e).some((c) => c.startsWith("otra_declaracion"))).toBe(false);
    expect(e.suma).toMatchObject({ total: 23616000, cuadra: true });
  });
});

describe("rechazos: no se guarda nada", () => {
  it("un soporte de pago", () => {
    const e = evaluar(SOPORTE_DE_PAGO, NEIVA);
    expect(e.rechazo).toBe(MENSAJE_SOPORTE_PAGO);
    expect(e.declaracion).toBeNull();
    expect(convieneReleer(e)).toBe(true);
  });

  it("otro documento, diciendo qué parece", () => {
    expect(evaluar(OTRO_DOCUMENTO, NEIVA).rechazo).toBe("No es una declaración de ICA (parece un certificado de retención de ICA). Por ahora solo se cargan declaraciones.");
  });

  it("una declaración sin declaraciones", () => {
    expect(evaluar(lecturaDe(), NEIVA).rechazo).toBe("No se encontró ninguna declaración de ICA en el archivo.");
  });

  it("el NIT de otro contribuyente", () => {
    const e = evaluar({ ...NEIVA_ENERO, nit: "800999888", dv: "1", razonSocial: "OTRA EMPRESA S.A.S." }, NEIVA);
    expect(e.rechazo).toBe(`El NIT del declarante (800999888) no es el del cliente (${NIT_FICTICIO_ICA}).`);
    // Sin razón social legible tampoco hay con qué dudar del NIT.
    expect(evaluar({ ...NEIVA_ENERO, nit: "800999888", dv: "", razonSocial: "" }, NEIVA).rechazo).toContain("no es el del cliente");
  });

  it("un NIT casi igual al del cliente con otro nombre se rechaza, y dice que puede ser la calidad", () => {
    const e = evaluar({ ...NEIVA_ENERO, nit: "900123458", dv: "", razonSocial: "Tienda del Centro" }, NEIVA);
    expect(e.rechazo).toContain(`El NIT del declarante (900123458) no es el del cliente (${NIT_FICTICIO_ICA}). Se parecen:`);
    expect(e.rechazo).toContain("súbela con mejor calidad");
  });

  it("otro NIT con la razón social del cliente no se rechaza: avisa, y vale la pena releer", () => {
    for (const nit of ["900128456", "800999888"]) {
      const e = evaluar({ ...NEIVA_ENERO, nit, dv: "", razonSocial: "Comercializadora Ejemplo SAS" }, NEIVA);
      expect(e.rechazo, nit).toBeNull();
      expect(control(e, "nit_distinto"), nit).toEqual({
        clave: "nit_distinto",
        nivel: "informativa",
        mensaje: `El NIT se leyó ${nit} y el del cliente es ${NIT_FICTICIO_ICA}, pero la razón social es la del cliente. Puede que el documento no se lea bien: comprueba en el original el NIT y los valores.`,
        releer: true,
      });
      expect(claves(e), nit).not.toContain("dv");
      expect(convieneReleer(e), nit).toBe(true);
    }
    expect(claves(evaluar(NEIVA_ENERO, NEIVA))).not.toContain("nit_distinto");
  });

  it("la razón social del cliente: sin contar tildes, puntos, espacios ni una letra; la forma jurídica, si las dos la traen", () => {
    const cliente = "COMERCIALIZADORA EJEMPLO S.A.S";
    for (const leida of ["Comercializadora Ejemplo S.A.S.", "COMERCIALIZADORAEJEMPLO S.A.S", "COMERCIALIZADORA EJEMPL0 SAS", "Comercializadora Ejemplo"]) {
      expect(razonSocialDelClienteIca(leida, cliente), leida).toBe(true);
    }
    for (const leida of ["COMERCIALIZADORA EJEMPLO LTDA", "COMERCIALIZADORA EJEMPLO S.A.", "COMERCIALIZADORA EJEMPLO DEL NORTE S.A.S.", "EJEMPLO", "", null]) {
      expect(razonSocialDelClienteIca(leida, cliente), String(leida)).toBe(false);
    }
    expect(razonSocialDelClienteIca("", "")).toBe(false);
  });

  it("el mismo NIT con o sin DV no se rechaza", () => {
    expect(evaluar({ ...NEIVA_ENERO, nit: `${NIT_FICTICIO_ICA}-8`, dv: "" }, NEIVA).rechazo).toBeNull();
  });
});

describe("cascada y lo que se guarda", () => {
  it("relee por rechazo o por controles de lectura, no por campos que faltan ni por municipio", () => {
    expect(convieneReleer(evaluar(SOACHA_BM5, ctx("Soacha", "Cundinamarca", "Bimestral")))).toBe(false);
    expect(convieneReleer(evaluar(CARTAGENA_BM4, ctx("Cartago", "Valle del Cauca", "Bimestral")))).toBe(false);
    expect(convieneReleer(evaluar(NEIVA_ENERO, NEIVA))).toBe(true);
  });

  it("se queda con la lectura que no se rechaza y tiene menos controles que motivan releer", () => {
    const buena = evaluar(reclasificar(NEIVA_ENERO, { "19": "total_a_pagar", "22": "no_se_usa" }), NEIVA);
    const mala = evaluar(NEIVA_ENERO, NEIVA);
    const rechazada = evaluar(SOPORTE_DE_PAGO, NEIVA);
    expect(lecturaIgualOMejor(buena, mala)).toBe(true);
    expect(lecturaIgualOMejor(mala, buena)).toBe(false);
    expect(lecturaIgualOMejor(mala, rechazada)).toBe(true);
    expect(lecturaIgualOMejor(buena, buena)).toBe(true);
  });

  it("controles_json guarda la declaración elegida, el período, la suma y los controles, y se vuelve a leer", () => {
    const e = evaluar(SINCELEJO_Y_DOSQUEBRADAS, ctx("Dosquebradas", "Risaralda", "Bimestral"));
    const guardado = JSON.parse(JSON.stringify(controlesParaGuardar(e)));
    expect(guardado.indice).toBe(1);
    expect(guardado.periodo).toEqual({ mesFinal: 6, periodicidad: "Bimestral", origen: "texto" });
    expect(leerControlesGuardados(guardado)).toEqual(e.controles.map(({ clave, nivel, mensaje }) => ({ clave, nivel, mensaje })));
    expect(leerControlesGuardados(null)).toEqual([]);
    expect(leerControlesGuardados({ controles: [{ clave: 1 }, { clave: "x", nivel: "otro", mensaje: "m" }] })).toEqual([]);
  });
});
