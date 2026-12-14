import { describe, expect, it } from "vitest";
import { ordenarGruposPorNombre } from "./orden-grupos";

const nombres = (lista: string[]) => ordenarGruposPorNombre(lista.map((clasificador) => ({ clasificador }))).map((g) => g.clasificador);

describe("orden de los grupos del consolidado", () => {
  it("los códigos van de menor a mayor como números", () => {
    // Conceptos de nómina de GEN PROMOTORA en el orden en que venían del archivo.
    expect(nombres(["501", "502", "25", "18", "627", "27", "100", "2", "1", "14", "10"]))
      .toEqual(["1", "2", "10", "14", "18", "25", "27", "100", "501", "502", "627"]);
  });

  it("los nombres van en orden alfabético, sin importar mayúsculas ni tildes", () => {
    expect(nombres(["VACACIONES", "auxilio de transporte", "Bonificación", "BASICO"]))
      .toEqual(["auxilio de transporte", "BASICO", "Bonificación", "VACACIONES"]);
  });

  it("«(sin clasificar)» queda al final", () => {
    expect(nombres(["(sin clasificar)", "22050500", "13300500"])).toEqual(["13300500", "22050500", "(sin clasificar)"]);
  });
});
