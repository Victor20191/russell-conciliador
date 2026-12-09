import { describe, expect, it } from "vitest";
import { alternarVisibles, conClaves, estadoSeleccionVisible, seleccionVigente, textoOcultasPorFiltro } from "./seleccion-filas";

const TODAS = ["TECNOQUIMICAS", "OLIVER WYMAN", "INDAER EUROPE", "GWORLD", "CENTRAL DE INVERSIONES"];

describe("selección de filas con filtros", () => {
  it("lo marcado sobrevive al filtro y la acción ve todo lo marcado", () => {
    // Marca tres, filtra «centr» y marca la que buscaba.
    let seleccion = new Set(["TECNOQUIMICAS", "OLIVER WYMAN", "INDAER EUROPE"]);
    const visibles = ["CENTRAL DE INVERSIONES"];
    seleccion = conClaves(seleccion, ["CENTRAL DE INVERSIONES"], true);
    const vigente = seleccionVigente(seleccion, TODAS);
    expect(vigente).toEqual(["TECNOQUIMICAS", "OLIVER WYMAN", "INDAER EUROPE", "CENTRAL DE INVERSIONES"]);
    expect(estadoSeleccionVisible(seleccion, visibles, vigente.length)).toEqual({ marcadasVisibles: 1, ocultas: 3, todas: true, algunas: false });
  });

  it("descarta lo marcado que ya no está en la tabla y respeta el orden de la tabla", () => {
    const seleccion = new Set(["GWORLD", "YA NO EXISTE", "TECNOQUIMICAS"]);
    expect(seleccionVigente(seleccion, TODAS)).toEqual(["TECNOQUIMICAS", "GWORLD"]);
    expect(seleccionVigente(new Set<string>(), TODAS)).toEqual([]);
  });

  it("la casilla del encabezado suma o resta solo las visibles", () => {
    const fuera = new Set(["TECNOQUIMICAS"]);
    const visibles = ["GWORLD", "CENTRAL DE INVERSIONES"];
    const marcadas = alternarVisibles(fuera, visibles);
    expect([...marcadas].sort()).toEqual(["CENTRAL DE INVERSIONES", "GWORLD", "TECNOQUIMICAS"]);
    // Con todas las visibles marcadas, el clic las desmarca y deja la de fuera.
    expect([...alternarVisibles(marcadas, visibles)]).toEqual(["TECNOQUIMICAS"]);
    // A medias, el clic completa las visibles.
    expect([...alternarVisibles(new Set(["GWORLD"]), visibles)].sort()).toEqual(["CENTRAL DE INVERSIONES", "GWORLD"]);
    // Sin visibles no cambia nada.
    expect([...alternarVisibles(fuera, [])]).toEqual(["TECNOQUIMICAS"]);
  });

  it("estado del encabezado sobre las visibles", () => {
    const visibles = ["GWORLD", "CENTRAL DE INVERSIONES"];
    expect(estadoSeleccionVisible(new Set<string>(), visibles, 0)).toEqual({ marcadasVisibles: 0, ocultas: 0, todas: false, algunas: false });
    expect(estadoSeleccionVisible(new Set(["GWORLD"]), visibles, 1)).toEqual({ marcadasVisibles: 1, ocultas: 0, todas: false, algunas: true });
    expect(estadoSeleccionVisible(new Set(["TECNOQUIMICAS"]), [], 1)).toEqual({ marcadasVisibles: 0, ocultas: 1, todas: false, algunas: false });
  });

  it("conClaves no toca la selección previa", () => {
    const previa = new Set([1, 2]);
    const siguiente = conClaves(previa, [2, 3], false);
    expect([...previa]).toEqual([1, 2]);
    expect([...siguiente]).toEqual([1]);
  });

  it("texto de las marcadas ocultas", () => {
    expect(textoOcultasPorFiltro(0)).toBe("");
    expect(textoOcultasPorFiltro(1)).toBe("1 no se ve con los filtros");
    expect(textoOcultasPorFiltro(1200)).toBe("1.200 no se ven con los filtros");
  });
});
