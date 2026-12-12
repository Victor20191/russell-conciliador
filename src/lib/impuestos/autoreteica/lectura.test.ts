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
import { convertirFechaIca, esRotuloSancion, LecturaDeclaracionIcaSchema, normalizarDeclaracionIca, normalizarLecturaIca } from "./lectura";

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

  describe("sanción única con el tipo marcado (DISENO, hallazgo 7)", () => {
    it("propone el campo del tipo", () => {
      const d = normalizarDeclaracionIca({ ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: "extemporaneidad" });
      expect(d.campos.find((c) => c.renglon === "18")!.campo).toBe("sancion_extemporaneidad");
      const correccion = normalizarDeclaracionIca({ ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: "correccion" });
      expect(correccion.campos.find((c) => c.renglon === "18")!.campo).toBe("sancion_correccion");
    });

    it("inexactitud, no declarar u otra van a «Otro valor que suma»", () => {
      const d = normalizarDeclaracionIca({ ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: "inexactitud" });
      expect(d.campos.find((c) => c.renglon === "18")!.campo).toBe("otro_suma");
    });

    it("sin tipo marcado, la deja como la propuso la IA", () => {
      expect(normalizarDeclaracionIca(NEIVA_SEPTIEMBRE).campos.find((c) => c.renglon === "18")!.campo).toBeNull();
    });

    it("con dos sanciones no elige ninguna", () => {
      const d = normalizarDeclaracionIca(
        declaracion("ALCALDÍA DE GIRARDOT", "Cundinamarca", [f("11", "SANCIÓN", "10.000"), f("14", "SANCIÓN", "5.000")], { tipoSancionMarcado: "extemporaneidad" }),
      );
      expect(d.campos.map((c) => c.campo)).toEqual([null, null]);
    });
  });

  it("reconoce los rótulos de sanción, no el del tipo", () => {
    expect(esRotuloSancion("MAS SANCIONES")).toBe(true);
    expect(esRotuloSancion("Sanción de extemporaneidad")).toBe(true);
    expect(esRotuloSancion("Tipo de sanción")).toBe(false);
    expect(esRotuloSancion("Intereses")).toBe(false);
  });
});
