import { describe, expect, it } from "vitest";
import { datosCorreccionDeLote, lecturaParaCorregir } from "./correccion-lectura";
import type { SpecModulo } from "./extraccion/esquema";

const spec: SpecModulo = {
  hoja: "CXC",
  filaEncabezado: 6,
  primeraFilaDatos: 7,
  columnas: { cuenta: 4, nit: 6, nombre: 10, documento: 5, total: 13 },
  tipoFormato: "documento",
} as SpecModulo;

describe("lecturaParaCorregir: lo que cada lectura deja en el spec del lote", () => {
  it("guarda el aplicativo, la hoja, el mapeo y las respuestas, como JSON", () => {
    const guardada = lecturaParaCorregir({
      erpId: 7,
      hoja: "CXC",
      configurada: true,
      sinFormatoManual: false,
      spec,
      respuestas: { fechaCorte: "2026-10-31", total: { trae: true, columna: 13, fila: 160 }, contenidoArchivo: null, periodo: "2026-10" },
    });
    expect(guardada).toMatchObject({ erpId: 7, hoja: "CXC", configurada: true, spec: { hoja: "CXC", columnas: { nit: 6 } } });
    expect(guardada?.respuestas.total).toEqual({ trae: true, columna: 13, fila: 160 });
  });

  it("si algo no encaja no impide leer: devuelve undefined", () => {
    expect(lecturaParaCorregir({ erpId: 0, hoja: "X", configurada: false, sinFormatoManual: false, spec: null, respuestas: {} })).toBeUndefined();
  });
});

describe("datosCorreccionDeLote", () => {
  it("con lo guardado al leer, restaura todo; «Agrupar por» manda lo del borrador", () => {
    const correccion = lecturaParaCorregir({
      erpId: 7, hoja: "Nómina", configurada: false, sinFormatoManual: true, spec,
      respuestas: { agruparPor: "codigo", separarAgrupador: false },
    });
    const datos = datosCorreccionDeLote({ ...spec, correccion, agruparPor: "concepto" }, false);
    expect(datos.parcial).toBe(false);
    expect(datos.erpId).toBe(7);
    expect(datos.sinFormatoManual).toBe(true);
    expect(datos.spec?.columnas.nit).toBe(6);
    expect(datos.respuestas.agruparPor).toBe("concepto");
    expect(datos.respuestas.separarAgrupador).toBe(false);
  });

  it("borrador anterior sin patrón: el mapeo es el del lote, sin lo que es de ese cargue", () => {
    const datos = datosCorreccionDeLote({
      ...spec,
      fechaCorte: "2026-10-31",
      subtotales: "manual",
      subtotalesColumna: 5,
      subtotalesFila: 160,
      reconciliacion: { filas: 3 },
      propuestaPatron: { version: 1 },
      signoContenido: { contenido: "mixto", invertido: false, positivos: 1, negativos: 0, declarado: "negativo", ventas: "positivo" },
    }, false);
    expect(datos.parcial).toBe(true);
    expect(datos.erpId).toBeNull();
    expect(datos.hoja).toBe("CXC");
    expect(datos.spec).not.toBeNull();
    expect(datos.spec).not.toHaveProperty("reconciliacion");
    expect(datos.spec).not.toHaveProperty("propuestaPatron");
    expect(datos.respuestas.fechaCorte).toBe("2026-10-31");
    expect(datos.respuestas.total).toEqual({ trae: true, columna: 5, fila: 160 });
    expect(datos.respuestas.contenidoArchivo).toBe("mixto");
    expect(datos.respuestas.signoNotasCredito).toBe("negativo");
    expect(datos.respuestas.signoVentas).toBe("positivo");
  });

  it("borrador anterior leído con patrón: no hay mapeo que restaurar (lo pone el patrón)", () => {
    const datos = datosCorreccionDeLote({ ...spec, trmCierre: 4100 }, true);
    expect(datos.spec).toBeNull();
    expect(datos.respuestas.trmCierre).toBe(4100);
  });

  it("un spec ilegible no rompe nada", () => {
    const datos = datosCorreccionDeLote(null, false);
    expect(datos).toMatchObject({ erpId: null, hoja: null, spec: null, parcial: true });
  });
});
