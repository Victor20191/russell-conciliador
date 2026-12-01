import { describe, expect, it } from "vitest";
import { enfoqueDeFila, enfoqueDeFilas, enfoqueDeSubtotal, MAX_FILAS_ENFOQUE, normalizarEnfoque } from "./enfoque-filas";

describe("enfoqueDeSubtotal", () => {
  it("subtotal al pie: muestra su bloque de arriba hasta el subtotal y lo resalta", () => {
    const e = enfoqueDeSubtotal({ filaSubtotal: 376, bloque: { desde: 370, hasta: 375, items: 6 } });
    expect(e).toMatchObject({ desde: 370, hasta: 376, destacada: 376 });
    expect(e.etiqueta).toBe("Fila 376 del Excel y su bloque (filas 370 a 376)");
  });

  it("subtotal en cabeza: el tramo empieza en el subtotal", () => {
    expect(enfoqueDeSubtotal({ filaSubtotal: 10, bloque: { desde: 11, hasta: 20, items: 10 } })).toMatchObject({ desde: 10, hasta: 20, destacada: 10 });
  });

  it("sin bloque: solo la fila", () => {
    expect(enfoqueDeSubtotal({ filaSubtotal: 42, bloque: { desde: 42, hasta: 42, items: 0 } })).toEqual(enfoqueDeFila(42));
  });

  it("un bloque más largo que una página se recorta por el extremo lejano al subtotal", () => {
    const alPie = enfoqueDeSubtotal({ filaSubtotal: 5_000, bloque: { desde: 2, hasta: 4_999, items: 4_998 } });
    expect(alPie).toMatchObject({ desde: 5_000 - MAX_FILAS_ENFOQUE + 1, hasta: 5_000, destacada: 5_000 });
    expect(alPie.etiqueta).toContain("anteriores");
    expect(alPie.etiqueta).toContain("de la fila 2 a la 5000");
    const enCabeza = enfoqueDeSubtotal({ filaSubtotal: 2, bloque: { desde: 3, hasta: 5_000, items: 4_998 } });
    expect(enCabeza).toMatchObject({ desde: 2, hasta: 2 + MAX_FILAS_ENFOQUE - 1, destacada: 2 });
    expect(enCabeza.etiqueta).toContain("siguientes");
  });
});

describe("enfoqueDeFilas", () => {
  it("ordena, quita repetidas y descarta lo que no es una fila", () => {
    expect(enfoqueDeFilas([1197, 376, 376, 0, -3, 1.5, 801], "Subtotales").filas).toEqual([376, 801, 1197]);
  });
});

describe("normalizarEnfoque", () => {
  it("acepta una lista de filas y la deja ordenada y sin repetir", () => {
    expect(normalizarEnfoque({ filas: [801, 376, 801] })).toEqual({ filas: [376, 801] });
  });

  it("acota la lista al tope", () => {
    const filas = Array.from({ length: MAX_FILAS_ENFOQUE + 50 }, (_, i) => i + 1);
    expect(normalizarEnfoque({ filas })).toEqual({ filas: filas.slice(0, MAX_FILAS_ENFOQUE) });
  });

  it("acepta un tramo y lo acota al tope", () => {
    expect(normalizarEnfoque({ desde: 370, hasta: 376 })).toEqual({ desde: 370, hasta: 376 });
    expect(normalizarEnfoque({ desde: 1, hasta: 100_000 })).toEqual({ desde: 1, hasta: MAX_FILAS_ENFOQUE });
  });

  it("rechaza lo que no es un enfoque", () => {
    expect(normalizarEnfoque(undefined)).toBeNull();
    expect(normalizarEnfoque(null)).toBeNull();
    expect(normalizarEnfoque("376")).toBeNull();
    expect(normalizarEnfoque({ filas: [] })).toBeNull();
    expect(normalizarEnfoque({ filas: ["376", 0] })).toBeNull();
    expect(normalizarEnfoque({ desde: 376, hasta: 370 })).toBeNull();
    expect(normalizarEnfoque({ desde: 0, hasta: 10 })).toBeNull();
    expect(normalizarEnfoque({ desde: 1 })).toBeNull();
  });
});
