import { describe, expect, it } from "vitest";
import {
  esDescuadreAccionable,
  esDescuadreInformativo,
  esSaldoContrarioAccionable,
  esSaldoContrarioInformativo,
  esClaveUmbral,
  esMagnitudAccionable,
  esMagnitudInformativo,
  getUmbralDef,
  nivelDiferencia,
  requiereMarcaPorUmbral,
  UMBRALES_ALERTAS_DEFECTO,
  UMBRALES_CATALOGO,
  type UmbralesAlertas,
} from "./umbrales-alertas";

const FABRICA = UMBRALES_ALERTAS_DEFECTO;

describe("umbrales de alertas contables", () => {
  it("trata descuadres menores de $2.000 como informativos y $2.000 como alerta", () => {
    expect(esDescuadreInformativo(1_999, FABRICA)).toBe(true);
    expect(esDescuadreAccionable(-1_999, FABRICA)).toBe(false);
    expect(esDescuadreInformativo(2_000, FABRICA)).toBe(false);
    expect(esDescuadreAccionable(-2_000, FABRICA)).toBe(true);
  });

  it("solo alerta naturaleza contraria cuando supera $50.000", () => {
    expect(esSaldoContrarioInformativo(50_000, false, FABRICA)).toBe(true);
    expect(esSaldoContrarioAccionable(-50_000, false, FABRICA)).toBe(false);
    expect(esSaldoContrarioInformativo(50_001, false, FABRICA)).toBe(false);
    expect(esSaldoContrarioAccionable(-50_001, false, FABRICA)).toBe(true);
    expect(esSaldoContrarioAccionable(90_000, true, FABRICA)).toBe(false);
  });
});

describe("nivelDiferencia: un solo umbral para las diferencias del balance, al centavo", () => {
  it("cero solo si redondeada a centavos no hay diferencia", () => {
    expect(nivelDiferencia(0, FABRICA)).toBe("cero");
    expect(nivelDiferencia(0.004, FABRICA)).toBe("cero");
    expect(nivelDiferencia(-0.004, FABRICA)).toBe("cero");
    expect(nivelDiferencia(null, FABRICA)).toBe("cero");
    expect(nivelDiferencia(Number.NaN, FABRICA)).toBe("cero");
    expect(nivelDiferencia(0.01, FABRICA)).toBe("informativa");
  });

  it("informativa por debajo del umbral y alerta desde el umbral, inclusive y con cualquier signo", () => {
    expect(nivelDiferencia(1_000, FABRICA)).toBe("informativa");
    expect(nivelDiferencia(1_999.99, FABRICA)).toBe("informativa");
    expect(nivelDiferencia(-1_999.99, FABRICA)).toBe("informativa");
    // 1.999,996 redondea a 2.000,00: alerta (la pantalla, la lista y el servidor deciden igual).
    expect(nivelDiferencia(1_999.996, FABRICA)).toBe("alerta");
    expect(nivelDiferencia(2_000, FABRICA)).toBe("alerta");
    expect(nivelDiferencia(-2_000, FABRICA)).toBe("alerta");
  });

  it("con el umbral en cero toda diferencia de un centavo es alerta, pero cero sigue siendo cero", () => {
    const enCero = { descuadre: 0 };
    expect(nivelDiferencia(0.01, enCero)).toBe("alerta");
    expect(nivelDiferencia(0.004, enCero)).toBe("cero");
    expect(esDescuadreAccionable(0, { ...FABRICA, descuadre: 0 })).toBe(false);
  });
});

describe("umbrales parametrizados desde /config/parametros", () => {
  // Los mismos montos cambian de veredicto al mover el umbral: es la garantía de
  // que la parametrización manda y no queda ningún valor de fábrica cableado.
  const SUBIDOS: UmbralesAlertas = { ...FABRICA, descuadre: 100_000, naturaleza: 1_000_000 };
  const EN_CERO: UmbralesAlertas = { ...FABRICA, descuadre: 0, naturaleza: 0 };

  it("subir el umbral degrada a informativas alertas que antes eran accionables", () => {
    expect(esDescuadreAccionable(50_000, FABRICA)).toBe(true);
    expect(esDescuadreAccionable(50_000, SUBIDOS)).toBe(false);
    expect(esDescuadreInformativo(50_000, SUBIDOS)).toBe(true);

    expect(esSaldoContrarioAccionable(-500_000, false, FABRICA)).toBe(true);
    expect(esSaldoContrarioAccionable(-500_000, false, SUBIDOS)).toBe(false);
    expect(esSaldoContrarioInformativo(-500_000, false, SUBIDOS)).toBe(true);
  });

  it("con el umbral en cero toda diferencia real es accionable y ninguna informativa", () => {
    expect(esDescuadreAccionable(1, EN_CERO)).toBe(true);
    expect(esDescuadreInformativo(1, EN_CERO)).toBe(false);
    // Una diferencia de cero nunca alerta, sin importar el umbral.
    expect(esDescuadreInformativo(0, EN_CERO)).toBe(false);
    expect(esSaldoContrarioAccionable(-1, false, EN_CERO)).toBe(true);
    // Un saldo que SÍ concuerda con su naturaleza jamás alerta.
    expect(esSaldoContrarioAccionable(-1, true, EN_CERO)).toBe(false);
  });
});

describe("catálogo de umbrales", () => {
  it("expone las claves conocidas con sus valores de fábrica y su sección", () => {
    expect(UMBRALES_CATALOGO.map((u) => u.clave)).toEqual([
      "descuadre",
      "naturaleza",
      "corte_saldo_final",
      "cedula_modulos",
      "tercero_diferencia",
      "tercero_naturaleza",
      "afi_detalle",
      "nomina_cobertura_catalogo",
      "impuestos_diferencia",
      "ica_ingresos_municipio",
    ]);
    expect(getUmbralDef("descuadre")?.defecto).toBe(2_000);
    expect(getUmbralDef("naturaleza")?.defecto).toBe(50_000);
    // El margen propio de la partida doble y la ecuación se retiró el 20/Oct/2026: rige «descuadre».
    expect(getUmbralDef("cuadre_contable")).toBeUndefined();
    expect(getUmbralDef("descuadre")?.nombre).toBe("Diferencias y descuadres del balance");
    expect(getUmbralDef("corte_saldo_final")?.defecto).toBe(1_000);
    expect(getUmbralDef("cedula_modulos")?.defecto).toBe(2_000);
    expect(getUmbralDef("tercero_diferencia")?.defecto).toBe(2_000);
    expect(getUmbralDef("tercero_naturaleza")?.defecto).toBe(10_000);
    expect(getUmbralDef("afi_detalle")?.defecto).toBe(10_000);
    expect(UMBRALES_CATALOGO.filter((u) => u.seccion === "balance").map((u) => u.clave)).toEqual(["descuadre", "naturaleza", "corte_saldo_final"]);
    expect(UMBRALES_CATALOGO.filter((u) => u.seccion === "modulos")).toHaveLength(5);
    expect(getUmbralDef("nomina_cobertura_catalogo")).toMatchObject({ seccion: "modulos", defecto: 80, minimo: 1, maximo: 100, unidad: "porcentaje" });
    expect(getUmbralDef("impuestos_diferencia")).toMatchObject({ seccion: "impuestos", defecto: 501, nombre: "Diferencias de impuestos" });
    expect(getUmbralDef("ica_ingresos_municipio")).toMatchObject({ seccion: "impuestos", defecto: 2_000, minimo: 0 });
  });

  it("exige marca desde el umbral inclusive, con cualquier signo", () => {
    expect(requiereMarcaPorUmbral(1_999.99, 2_000)).toBe(false);
    expect(requiereMarcaPorUmbral(2_000, 2_000)).toBe(true);
    expect(requiereMarcaPorUmbral(-2_000, 2_000)).toBe(true);
    expect(requiereMarcaPorUmbral(-1_999.99, 2_000)).toBe(false);
    // Con el umbral en cero, cualquier diferencia exige marca.
    expect(requiereMarcaPorUmbral(0.02, 0)).toBe(true);
  });

  it("rechaza claves desconocidas (la Server Action no debe escribirlas)", () => {
    expect(esClaveUmbral("descuadre")).toBe(true);
    expect(esClaveUmbral("inventada")).toBe(false);
    expect(getUmbralDef("inventada")).toBeUndefined();
  });

  it("los valores de fábrica del catálogo y del objeto por defecto coinciden", () => {
    for (const def of UMBRALES_CATALOGO) {
      expect(UMBRALES_ALERTAS_DEFECTO[def.clave]).toBe(def.defecto);
    }
  });

  it("magnitud: solo un valor NEGATIVO (signo contrario) alerta; positivo o cero, no", () => {
    // Positivo (dominante) o cero → nunca es alerta de magnitud.
    expect(esMagnitudAccionable(1_000_000)).toBe(false);
    expect(esMagnitudInformativo(1_000_000)).toBe(false);
    expect(esMagnitudAccionable(0)).toBe(false);
    expect(esMagnitudAccionable(null)).toBe(false);
    // Negativo (contrario): informativo bajo $50.000, accionable desde $50.000.
    expect(esMagnitudInformativo(-49_999)).toBe(true);
    expect(esMagnitudAccionable(-49_999)).toBe(false);
    expect(esMagnitudInformativo(-50_000)).toBe(false);
    expect(esMagnitudAccionable(-50_000)).toBe(true);
  });
});
