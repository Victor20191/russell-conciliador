import { describe, expect, it } from "vitest";
import {
  APARTADO_B4,
  BARRANQUILLA_BM1,
  CUCUTA_BM4_CORRECCION,
  declaracion,
  f,
  lecturaDe,
  MAGANGUE_BM2,
  NEIVA_ENERO,
  NEIVA_SEPTIEMBRE,
  NIT_FICTICIO_ICA,
  SINCELEJO_Y_DOSQUEBRADAS,
  SOPORTE_DE_PAGO,
  VALLEDUPAR_BIM4,
} from "./__fixtures__/declaraciones-ica";
import { convertirFechaIca, esRotuloSancion, LecturaDeclaracionIcaSchema, normalizarDeclaracionIca, normalizarLecturaIca, parsearLecturaGuardadaIca, radicadoImpresoIca } from "./lectura";

describe("esquema de la salida de la IA", () => {
  it("los fixtures cumplen el esquema", () => {
    for (const l of [BARRANQUILLA_BM1, SINCELEJO_Y_DOSQUEBRADAS, SOPORTE_DE_PAGO, lecturaDe(NEIVA_ENERO)]) {
      expect(LecturaDeclaracionIcaSchema.safeParse(l).success).toBe(true);
    }
  });

  it("rechaza una clasificación que no existe", () => {
    const mala = lecturaDe({ ...NEIVA_ENERO, campos: [{ ...NEIVA_ENERO.campos[0]!, campoPropuesto: "impuesto_inventado" as never }] });
    expect(LecturaDeclaracionIcaSchema.safeParse(mala).success).toBe(false);
  });
});

describe("convertirFechaIca", () => {
  it.each([
    ["2026-09-30", "2026-09-30"],
    ["20260930", "2026-09-30"],
    ["30/09/2026", "2026-09-30"],
    ["5/9/2026", "2026-09-05"],
    ["15 de septiembre de 2026", "2026-09-15"],
    ["Septiembre 15 de 2026", "2026-09-15"],
    // Año de dos cifras y la hora (Apartadó).
    ["11/05/26 4:04:31 p. m.", "2026-05-11"],
    ["11/03/26 9:44:44 a. m.", "2026-03-11"],
    ["5/9/26", "2026-09-05"],
    ["5 / 9 / 26", "2026-09-05"],
    // La hora de dos cifras no se pega al año (antes salía 2610-05-11).
    ["11/05/26 10:15:00 a. m.", "2026-05-11"],
    ["30/09/2026 10:15", "2026-09-30"],
  ])("«%s» → %s", (texto, iso) => {
    expect(convertirFechaIca(texto)).toBe(iso);
  });

  it.each(["23/09/026", "31/02/2026", "31/02/26", "13/13/26", "septiembre de 2026", "", "sin fecha"])("«%s» no se convierte: queda vacía", (texto) => {
    expect(convertirFechaIca(texto)).toBeNull();
  });
});

describe("normalizarLecturaIca", () => {
  it("un PDF con dos declaraciones (dos municipios) trae las dos", () => {
    const l = normalizarLecturaIca(SINCELEJO_Y_DOSQUEBRADAS);
    expect(l.declaraciones.map((d) => d.entidad)).toEqual(["ALCALDÍA DE SINCELEJO", "MUNICIPIO DE DOSQUEBRADAS"]);
  });

  it("un soporte de pago no trae declaraciones", () => {
    expect(normalizarLecturaIca({ ...SOPORTE_DE_PAGO, declaraciones: [NEIVA_ENERO] }).declaraciones).toEqual([]);
  });

  it("convierte los importes con su signo y conserva el texto leído", () => {
    const d = normalizarLecturaIca(BARRANQUILLA_BM1).declaraciones[0]!;
    const r24 = d.campos.find((c) => c.renglon === "24")!;
    expect(r24.valorTexto).toBe("-3.589.000");
    expect(r24.valor).toBe(-3589000);
    expect(d.campos.find((c) => c.renglon === "29")!.valor).toBe(23616000);
    expect(d.numero).toBe("0801202600456");
    expect(d.campos.every((c, i) => c.orden === i + 1)).toBe(true);
  });

  it("los renglones repetidos por sección tienen llaves distintas (Magangué, 28 a 31)", () => {
    const d = normalizarDeclaracionIca(MAGANGUE_BM2);
    const total = d.campos.filter((c) => c.renglon === "31");
    expect(total.map((c) => c.seccion)).toEqual(["Liquidación", "Pagos"]);
    expect(total.map((c) => c.llave)).toEqual(["TOTAL A PAGAR||1", "TOTAL A PAGAR||2"]);
    expect(new Set(d.campos.map((c) => c.llave)).size).toBe(d.campos.length);
  });

  it("un radicado «0» no es número (Apartadó)", () => {
    expect(normalizarDeclaracionIca(APARTADO_B4).numero).toBeNull();
  });

  it("las fechas no llevan importe y se convierten aparte; «23/09/026» queda sin convertir", () => {
    const valledupar = normalizarDeclaracionIca(VALLEDUPAR_BIM4);
    expect(valledupar.fechaPresentacion).toEqual({ texto: "23/09/026", iso: null });
    expect(valledupar.campos.find((c) => c.campo === "fecha_presentacion")!.valor).toBeNull();
    expect(normalizarDeclaracionIca(NEIVA_ENERO).fechaLimite).toEqual({ texto: "2026-02-20", iso: "2026-02-20" });
  });

  it("la opción de uso «corrección» la vuelve corrección, con el número que corrige", () => {
    const d = normalizarDeclaracionIca(CUCUTA_BM4_CORRECCION);
    expect(d.tipo).toBe("correccion");
    expect(d.numeroCorregido).toBe("042408");
  });

  describe("la constancia de presentación, cuando la IA no dice si la hay", () => {
    const leer = (campos: ReturnType<typeof f>[], extra: Parameters<typeof declaracion>[3] = {}) => {
      const d = normalizarDeclaracionIca(declaracion("MUNICIPIO DE ITAGUI", "Antioquia", campos, { presentada: "", constanciaPresentacion: "", ...extra }));
      return { presentada: d.presentada, constancia: d.constancia };
    };
    const RADICADO = f("", "Radicado", "26010100012345", "radicado");

    it("cuenta el radicado impreso, lo haya propuesto la IA para el campo 3 o no", () => {
      const esperado = { presentada: true, constancia: "Radicado 26010100012345" };
      expect(leer([RADICADO])).toEqual(esperado);
      expect(leer([f("", "Radicado", "26010100012345", "")])).toEqual(esperado);
      expect(leer([f("", "No. de radicación", "26010100012345", "")])).toEqual(esperado);
    });

    it("si respondió, manda su respuesta", () => {
      expect(leer([RADICADO], { presentada: "no" })).toEqual({ presentada: false, constancia: null });
      expect(leer([RADICADO], { presentada: "si", constanciaPresentacion: "Sello RECIBIDO" })).toEqual({ presentada: true, constancia: "Sello RECIBIDO" });
    });

    it("con señales de borrador no se supone presentada", () => {
      expect(leer([RADICADO], { borrador: "si" })).toEqual({ presentada: null, constancia: null });
    });

    it("no cuentan el radicado vacío, «0» o «N/A», el de otra declaración, una fecha ni el número del formulario", () => {
      const no = { presentada: null, constancia: null };
      for (const valor of ["", "0", "N/A"]) expect(leer([f("", "Radicado", valor, "radicado")])).toEqual(no);
      for (const rotulo of ["Radicado que se corrige", "Radicado de la declaración anterior", "Radicado declaración inicial", "Fecha de radicación", "No. de formulario"]) {
        expect(leer([f("", rotulo, "26010100012345", "radicado")])).toEqual(no);
      }
    });

    it("toma el radicado propio aunque antes esté el de la que se corrige", () => {
      expect(radicadoImpresoIca([{ rotulo: "Radicado que se corrige", valorTexto: "111" }, { rotulo: "RADICADO", valorTexto: "222" }])).toBe("222");
    });
  });

  it("la fecha de pago está en pausa: si la IA la propone, el renglón queda sin campo", () => {
    const d = normalizarDeclaracionIca(declaracion("ALCALDÍA DE NEIVA", "Huila", [f("", "FECHA DE PAGO", "2026-02-18", "fecha_pago"), f("", "RADICADO", "260100012345", "radicado")]));
    expect(d.campos.map((c) => c.campo)).toEqual([null, "radicado"]);
  });

  it("NIT y DV: separa el DV pegado y descarta el año ilegible", () => {
    const d = normalizarDeclaracionIca(declaracion("ALCALDÍA DE NEIVA", "Huila", [], { nit: `${NIT_FICTICIO_ICA}8`, dv: "", anio: "2O26" }));
    expect(d.nit).toBe(NIT_FICTICIO_ICA);
    expect(d.dv).toBe("8");
    expect(d.anio).toBeNull();
  });

  describe("las sanciones van por su orden en el formulario, no por su tipo", () => {
    it("un solo renglón de sanciones va a la 1, marque o no el tipo; el tipo marcado queda como pista", () => {
      for (const tipo of ["", "extemporaneidad", "correccion", "inexactitud"] as const) {
        const d = normalizarDeclaracionIca({ ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: tipo });
        expect(d.campos.find((c) => c.renglon === "18")!.campo).toBe("sancion_1");
        expect(d.tipoSancionMarcado).toBe(tipo === "" ? null : tipo);
        expect(d.tiposSancion).toEqual({});
      }
    });

    it("con dos, la primera es la 1 y la segunda la 2, aunque la IA las proponga al revés; una tercera suma como «otro»", () => {
      const d = normalizarDeclaracionIca(
        declaracion("ALCALDÍA DE GIRARDOT", "Cundinamarca", [
          f("11", "SANCIÓN POR CORRECCIÓN", "10.000", "sancion_2"),
          f("12", "INTERESES", "0", "intereses"),
          f("14", "SANCIÓN POR EXTEMPORANEIDAD", "5.000", "sancion_1"),
          f("15", "OTRAS SANCIONES", "1.000", "sancion_2"),
        ]),
      );
      expect(d.campos.map((c) => c.campo)).toEqual(["sancion_1", "intereses", "sancion_2", "otro_suma"]);
    });

    it("las columnas de un mismo renglón van a la misma sanción; un título sin valor no corre la posición", () => {
      const d = normalizarDeclaracionIca(
        declaracion("ALCALDÍA DE GIRARDOT", "Cundinamarca", [
          f("", "SANCIONES", ""),
          f("24", "MAS SANCIÓN POR EXTEMPORANEIDAD", "0", "sancion_1", { columna: "BASE" }),
          f("24", "MAS SANCIÓN POR EXTEMPORANEIDAD", "7.000", "sancion_1", { columna: "VALOR" }),
          f("25", "MAS OTRAS SANCIONES", "", "sancion_1", { columna: "VALOR" }),
        ]),
      );
      expect(d.campos.map((c) => c.campo)).toEqual([null, "sancion_1", "sancion_1", "sancion_2"]);
    });

    it("una lectura guardada con las claves de antes se lee por posición", () => {
      const vieja = lecturaDe(
        declaracion("ALCALDÍA DE GIRARDOT", "Cundinamarca", [f("11", "SANCIÓN POR CORRECCIÓN", "10.000", "sancion_1"), f("14", "SANCIÓN POR EXTEMPORANEIDAD", "5.000", "sancion_2")]),
      ) as unknown as { declaraciones: { campos: { campoPropuesto: string }[] }[] };
      vieja.declaraciones[0]!.campos[0]!.campoPropuesto = "sancion_correccion";
      vieja.declaraciones[0]!.campos[1]!.campoPropuesto = "sancion_extemporaneidad";
      expect(LecturaDeclaracionIcaSchema.safeParse(vieja).success).toBe(false);
      const leida = parsearLecturaGuardadaIca(vieja);
      expect(leida.success).toBe(true);
      expect(normalizarLecturaIca(leida.data!).declaraciones[0]!.campos.map((c) => c.campo)).toEqual(["sancion_1", "sancion_2"]);
    });
  });

  it("reconoce los rótulos de sanción, no el del tipo", () => {
    expect(esRotuloSancion("MAS SANCIONES")).toBe(true);
    expect(esRotuloSancion("Sanción de extemporaneidad")).toBe(true);
    expect(esRotuloSancion("Tipo de sanción")).toBe(false);
    expect(esRotuloSancion("Intereses")).toBe(false);
  });
});
