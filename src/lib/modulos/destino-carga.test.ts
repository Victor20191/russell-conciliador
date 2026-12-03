import { describe, expect, it } from "vitest";
import { descriptorModulo, modulosSoportados } from "./descriptores";
import { ofertaAgregarAlVigente } from "./destino-carga";

const vigente = { version: 2, periodo: "2026-08", congelado: false, enFirme: false };

describe("ofertaAgregarAlVigente", () => {
  it("sin cargue en el período no pregunta; con cargue, sí", () => {
    expect(ofertaAgregarAlVigente(null)).toEqual({ ofrecer: false, aviso: null });
    expect(ofertaAgregarAlVigente(vigente)).toEqual({ ofrecer: true, aviso: null });
  });

  it("en firme o congelada no se agrega, y dice por qué", () => {
    expect(ofertaAgregarAlVigente({ ...vigente, enFirme: true })).toMatchObject({ ofrecer: false, aviso: expect.stringContaining("La conciliación de 2026-08 está en firme") });
    expect(ofertaAgregarAlVigente({ ...vigente, congelado: true })).toEqual({
      ofrecer: false, aviso: "La v2 de 2026-08 está congelada: este archivo creará una versión nueva que la reemplaza.",
    });
  });

  it("lo preguntan siempre Cartera, CxP y Nómina; Ingresos y Activos fijos según lo que trae el archivo", () => {
    expect(modulosSoportados().filter((c) => descriptorModulo(c)!.preguntaDestinoEnCarga).sort()).toEqual(["CAR", "CXP", "NOM"]);
    for (const codigo of ["CAR", "CXP", "NOM"]) {
      const d = descriptorModulo(codigo)!;
      expect(d.confirmarContenidoEnCarga || d.confirmarContenidoActivosEnCarga || false).toBe(false);
    }
  });
});
