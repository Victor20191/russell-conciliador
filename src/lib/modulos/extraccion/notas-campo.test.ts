import { describe, expect, it } from "vitest";
import { descriptorModulo } from "../descriptores";
import { notaCampoMapeo } from "./notas-campo";

describe("notas bajo cada campo del mapeo", () => {
  it("Nómina explica todos sus campos menos el valor, que tiene su propia nota", () => {
    const nom = descriptorModulo("NOM")!;
    const sinNota = nom.columnas.map((c) => c.nombre).filter((rol) => !notaCampoMapeo("nom", rol));
    expect(sinNota).toEqual([nom.valor]);
  });

  it("solo nombra campos que existen en el descriptor", () => {
    const roles = new Set(descriptorModulo("NOM")!.columnas.map((c) => c.nombre));
    for (const rol of ["codigo", "fechaCorte", "tipoDocumento"]) expect(roles.has(rol)).toBe(true);
    expect(notaCampoMapeo("NOM", "inexistente")).toBeNull();
  });

  it("los demás módulos todavía no tienen notas", () => {
    expect(notaCampoMapeo("CAR", "cedula")).toBeNull();
  });
});
