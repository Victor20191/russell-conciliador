import { describe, expect, it } from "vitest";
import {
  contarCarguesIcaPorEstado,
  ESTADOS_CARGUE_ICA,
  estadoCargueIca,
  etiquetaEstadoCargueIca,
  filtrarCarguesIcaPorEstado,
} from "./listado-cargues";

const cargue = (id: number, documentos: number, esperados: number, completos: number, periodosPorConfirmar: number) => ({
  id,
  documentos,
  esperados,
  completos,
  periodosPorConfirmar,
});

describe("estadoCargueIca", () => {
  it("sin declaraciones ni causales: sin documentos", () => {
    expect(estadoCargueIca(cargue(1, 0, 10, 0, 0))).toBe("sin_documentos");
    expect(estadoCargueIca(cargue(1, 0, 0, 0, 0))).toBe("sin_documentos");
  });

  it("algún período sin nada: faltan, aunque haya otros por confirmar", () => {
    expect(estadoCargueIca(cargue(1, 3, 10, 0, 3))).toBe("faltan");
    expect(estadoCargueIca(cargue(1, 8, 10, 8, 0))).toBe("faltan");
    // Solo causales registradas, sin documentos, pero no todas.
    expect(estadoCargueIca(cargue(1, 0, 10, 4, 0))).toBe("faltan");
  });

  it("todos con algo y alguno solo por confirmar: por confirmar", () => {
    expect(estadoCargueIca(cargue(1, 10, 10, 0, 10))).toBe("por_confirmar");
    expect(estadoCargueIca(cargue(1, 10, 10, 7, 3))).toBe("por_confirmar");
  });

  it("todos resueltos: completo, también si se resolvieron solo con causales", () => {
    expect(estadoCargueIca(cargue(1, 12, 10, 10, 0))).toBe("completo");
    expect(estadoCargueIca(cargue(1, 0, 6, 6, 0))).toBe("completo");
  });
});

describe("conteo y filtro por estado", () => {
  const cargues = [cargue(1, 0, 10, 0, 0), cargue(2, 10, 10, 0, 10), cargue(3, 4, 10, 2, 2), cargue(4, 10, 10, 10, 0), cargue(5, 9, 10, 1, 9)];

  it("cuenta cada estado y suma el total", () => {
    expect(contarCarguesIcaPorEstado(cargues)).toEqual({ sin_documentos: 1, faltan: 1, por_confirmar: 2, completo: 1 });
  });

  it("filtra por el estado elegido; sin estado deja todos", () => {
    expect(filtrarCarguesIcaPorEstado(cargues, "por_confirmar").map((c) => c.id)).toEqual([2, 5]);
    expect(filtrarCarguesIcaPorEstado(cargues, null).map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it("las etiquetas van en el orden en que avanza un cargue", () => {
    expect(ESTADOS_CARGUE_ICA.map((e) => etiquetaEstadoCargueIca(e.valor))).toEqual(["Sin documentos", "Faltan períodos", "Por confirmar", "Completo"]);
  });
});
