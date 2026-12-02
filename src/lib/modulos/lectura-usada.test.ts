import { describe, expect, it } from "vitest";
import { textoLecturaDelCargue, textoLecturaUsada } from "./lectura-usada";

describe("textoLecturaUsada", () => {
  it("con patrón dice el aplicativo, la versión y la coincidencia", () => {
    expect(textoLecturaUsada({ origen: "patron", patron: { existe: true, erpNombre: "SIESA", version: 3 }, porcentaje: 100 }))
      .toBe("patrón SIESA v3 (100 %)");
    expect(textoLecturaUsada({ origen: "patron", patron: { existe: true, erpNombre: "P&A", version: 5 }, porcentaje: null }))
      .toBe("patrón P&A v5");
  });

  it("dice cuando la versión ya se borró o nunca se registró", () => {
    expect(textoLecturaUsada({ origen: "patron", patron: { existe: false }, porcentaje: 96 })).toBe("una versión de patrón que ya se borró (96 %)");
    expect(textoLecturaUsada({ origen: "patron", patron: null, porcentaje: null })).toBe("patrón de archivo (versión no registrada)");
  });

  it("con formato propio dice cuál en el borrador y solo que fue uno en el cargue", () => {
    expect(textoLecturaUsada({ origen: "perfil", patron: null, porcentaje: 100, formatoPropio: { archivoEjemplo: "Módulo CxC.xlsx" } }))
      .toBe("formato propio del cliente · ejemplo «Módulo CxC.xlsx»");
    expect(textoLecturaUsada({ origen: "manual", patron: null, porcentaje: null, formatoPropio: { archivoEjemplo: null } }))
      .toBe("formato propio del cliente, con el mapeo ajustado");
    expect(textoLecturaUsada({ origen: "perfil", patron: null, porcentaje: null })).toBe("formato propio del cliente");
  });

  it("los demás orígenes", () => {
    expect(textoLecturaUsada({ origen: "manual", patron: null, porcentaje: null, configuradaEnCarga: true })).toBe("lectura configurada en la carga, sin patrón");
    expect(textoLecturaUsada({ origen: "manual", patron: null, porcentaje: null })).toBe("mapeo hecho a mano");
    expect(textoLecturaUsada({ origen: "ia", patron: null, porcentaje: null })).toBe("sugerencia automática de columnas");
    expect(textoLecturaUsada({ origen: null, patron: null, porcentaje: null })).toBeNull();
  });
});

describe("textoLecturaDelCargue", () => {
  const principal = { texto: "patrón Ilimitada v1 (100 %)", sinPorcentaje: "patrón Ilimitada v1" };

  it("sin agregados, o leídos con lo mismo, dice lo del principal", () => {
    expect(textoLecturaDelCargue(principal, [])).toBe("patrón Ilimitada v1 (100 %)");
    expect(textoLecturaDelCargue(principal, ["patrón Ilimitada v1", null])).toBe("patrón Ilimitada v1 (100 %)");
    expect(textoLecturaDelCargue({ texto: null, sinPorcentaje: null }, [null])).toBeNull();
  });

  it("si un agregado se leyó con otra cosa, lo dice y agrupa los repetidos", () => {
    expect(textoLecturaDelCargue(principal, ["patrón Ilimitada v2"])).toBe("patrón Ilimitada v1 (100 %) · anexo con patrón Ilimitada v2");
    expect(textoLecturaDelCargue({ texto: "patrón HGI v2", sinPorcentaje: "patrón HGI v2" }, ["patrón HGI v1", "patrón HGI v3", "patrón HGI v3", "patrón HGI v1"]))
      .toBe("patrón HGI v2 · anexos con patrón HGI v1 (2 archivos), patrón HGI v3 (2 archivos)");
    expect(textoLecturaDelCargue({ texto: null, sinPorcentaje: null }, ["patrón HGI v1"])).toBe("anexo con patrón HGI v1");
  });
});
