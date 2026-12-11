import { describe, expect, it } from "vitest";
import { SINCELEJO_Y_DOSQUEBRADAS, lecturaDe, NEIVA_ENERO } from "./__fixtures__/declaraciones-ica";
import { cargadaQueImpide, lecturaConVariasDeclaraciones } from "./huella";

const SINCELEJO = 10;
const DOSQUEBRADAS = 11;
const NEIVA = 12;

describe("archivo repetido", () => {
  it("sin cargas con la misma huella, se puede cargar", () => {
    expect(cargadaQueImpide([], NEIVA)).toBeNull();
  });

  it("ya cargado para el cliente, en cualquier municipio, se rechaza", () => {
    const iguales = [{ id: 1, municipioId: NEIVA, lecturaJson: lecturaDe(NEIVA_ENERO) }];
    expect(cargadaQueImpide(iguales, NEIVA)).toMatchObject({ id: 1 });
    expect(cargadaQueImpide(iguales, DOSQUEBRADAS)).toMatchObject({ id: 1 });
  });

  it("el PDF con dos municipios se carga una vez en cada uno", () => {
    const enSincelejo = [{ id: 2, municipioId: SINCELEJO, lecturaJson: SINCELEJO_Y_DOSQUEBRADAS }];
    expect(cargadaQueImpide(enSincelejo, DOSQUEBRADAS)).toBeNull();
    expect(cargadaQueImpide(enSincelejo, SINCELEJO)).toMatchObject({ id: 2 });
    const enLosDos = [...enSincelejo, { id: 3, municipioId: DOSQUEBRADAS, lecturaJson: SINCELEJO_Y_DOSQUEBRADAS }];
    expect(cargadaQueImpide(enLosDos, DOSQUEBRADAS)).toMatchObject({ id: 3 });
  });

  it("reconoce la lectura con varias declaraciones", () => {
    expect(lecturaConVariasDeclaraciones(SINCELEJO_Y_DOSQUEBRADAS)).toBe(true);
    expect(lecturaConVariasDeclaraciones(lecturaDe(NEIVA_ENERO))).toBe(false);
    expect(lecturaConVariasDeclaraciones(null)).toBe(false);
    expect(lecturaConVariasDeclaraciones({ declaraciones: "x" })).toBe(false);
  });
});
