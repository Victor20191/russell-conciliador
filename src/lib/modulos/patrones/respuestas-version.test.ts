import { describe, expect, it } from "vitest";
import { descriptorModulo } from "../descriptores";
import { RESPUESTAS_PRUEBA_INICIALES } from "../respuestas-carga-prueba";
import { respuestasDeVersion } from "./respuestas-version";

const ING = descriptorModulo("ING")!;
const AFI = descriptorModulo("AFI")!;
const base = { guardadas: null, contenidoDeclarado: null, lectura: null };
// HGI v8 de NATURFAR, tal como quedó en la auditoría.
const DEVOLUCIONES = "42 filas · 2. Reporte devoluciones año 2026.xlsx · patrón HGI v8 (100 %) · el archivo no trae total · contenido: Devoluciones · devoluciones declaradas en positivo (signo invertido: 41 valores en positivo, 0 en negativo) · original conservado";

describe("con qué respuestas arranca la prueba de una versión", () => {
  it("las guardadas mandan, aunque se sepa otra cosa de la versión", () => {
    const guardadas = { ...RESPUESTAS_PRUEBA_INICIALES, contenido: "notas_credito", signoNotasCredito: "positivo", total: "si", celdaTotal: "M160" };
    expect(respuestasDeVersion(ING, { guardadas, contenidoDeclarado: "facturas", lectura: DEVOLUCIONES })).toEqual(guardadas);
  });

  it("sin guardar: lo declarado y los signos de la última lectura", () => {
    expect(respuestasDeVersion(ING, { ...base, contenidoDeclarado: "devoluciones", lectura: DEVOLUCIONES })).toEqual({
      ...RESPUESTAS_PRUEBA_INICIALES, contenido: "devoluciones", signoNotasCredito: "positivo",
    });
    expect(respuestasDeVersion(ING, { ...base, lectura: DEVOLUCIONES }).contenido).toBe("devoluciones");
    expect(respuestasDeVersion(ING, { ...base, lectura: "16 filas · ND.xlsx · patrón HGI v7 (100 %) · contenido: Notas débito · notas débito declaradas en negativo (archivo invertido)" }))
      .toMatchObject({ contenido: "notas_debito", signoVentas: "negativo" });
    expect(respuestasDeVersion(ING, { ...base, lectura: "9 filas · x · patrón A v1 (100 %) · contenido: Facturas y notas crédito · ventas declaradas en positivo · notas crédito declaradas en negativo (0 notas crédito reconocidas)" }))
      .toMatchObject({ contenido: "mixto", signoVentas: "positivo", signoNotasCredito: "negativo" });
  });

  it("sin nada que saber, lo más habitual; Activos fijos usa su propia pregunta", () => {
    expect(respuestasDeVersion(ING, base)).toEqual(RESPUESTAS_PRUEBA_INICIALES);
    expect(respuestasDeVersion(AFI, { ...base, contenidoDeclarado: "depreciacion" })).toEqual({ ...RESPUESTAS_PRUEBA_INICIALES, contenidoActivos: "depreciacion" });
  });
});
