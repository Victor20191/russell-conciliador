import { describe, expect, it } from "vitest";
import {
  coberturaCatalogo, estadoCatalogoNomina, faltaCatalogo, motivoCierreCatalogo, notaOtraLlave, sumarMesesISO, vigenciaDeclaracion,
  type DeclaracionSinCatalogo,
} from "./estado-catalogo";

const declaracion = (d: Partial<DeclaracionSinCatalogo>): DeclaracionSinCatalogo => ({
  id: 1, justificacion: "El cliente confirmó que no lo maneja", estado: "pendiente", declaradoPor: "Ana", declaradoPorId: 7, declaradoEn: "2026-12-03T15:00:00.000Z",
  resueltoPor: null, resueltoEn: null, notaResolucion: null, vigenteDesde: null, vigenteHasta: null, ...d,
});
const base = { clienteId: 9, agruparPor: "codigo" as const, cobertura: { enCatalogo: 0, total: 343 }, totalCatalogo: 0, minimo: 80, declaraciones: [], fechaISO: "2026-12-03" };

describe("cobertura", () => {
  it("cuenta conceptos distintos, con el código canónico", () => {
    expect(coberturaCatalogo("codigo", ["001", "1", "2", "HED", "(sin clasificar)"], ["1", "1", "99", "HED"])).toEqual({ enCatalogo: 2, total: 3 });
  });
  it("por nombre respeta mayúsculas y colapsa espacios", () => {
    expect(coberturaCatalogo("concepto", ["SUELDO  BASICO", "Auxilio"], ["SUELDO BASICO", "AUXILIO"])).toEqual({ enCatalogo: 1, total: 2 });
  });
});

describe("vigencia de 4 meses", () => {
  it("desde la aprobación, ajustando fin de mes y cambio de año", () => {
    expect(vigenciaDeclaracion("2026-12-03")).toEqual({ desde: "2026-12-03", hasta: "2027-04-03" });
    expect(sumarMesesISO("2026-10-31", 4)).toBe("2027-02-28");
    expect(sumarMesesISO("2026-08-31", 4)).toBe("2026-12-31");
  });
});

describe("estado", () => {
  it("sin catálogo e incompleto impiden cerrar", () => {
    expect(estadoCatalogoNomina(base)).toMatchObject({ tipo: "sin_catalogo", impideCierre: true });
    const inc = estadoCatalogoNomina({ ...base, totalCatalogo: 5, cobertura: { enCatalogo: 5, total: 343 } });
    expect(inc).toMatchObject({ tipo: "incompleto", impideCierre: true });
    expect(faltaCatalogo(inc)).toBe("Catálogo incompleto: 5 de 343 conceptos (mínimo 80 %).");
    expect(motivoCierreCatalogo(inc)).toContain("Conceptos de nómina");
  });
  it("el mínimo es inclusivo y no redondea", () => {
    expect(estadoCatalogoNomina({ ...base, totalCatalogo: 8, cobertura: { enCatalogo: 8, total: 10 } }).tipo).toBe("completo");
    expect(estadoCatalogoNomina({ ...base, totalCatalogo: 799, cobertura: { enCatalogo: 799, total: 1000 } }).tipo).toBe("incompleto");
  });
  it("por cuenta contable o sin conceptos no aplica", () => {
    expect(estadoCatalogoNomina({ ...base, agruparPor: "cuenta" })).toMatchObject({ tipo: "no_aplica", impideCierre: false });
    expect(estadoCatalogoNomina({ ...base, cobertura: { enCatalogo: 0, total: 0 } }).tipo).toBe("no_aplica");
  });
  it("pendiente sigue impidiendo el cierre; aprobada lo permite mientras esté vigente", () => {
    expect(estadoCatalogoNomina({ ...base, declaraciones: [declaracion({})] })).toMatchObject({ tipo: "en_aprobacion", impideCierre: true });
    const aprobada = declaracion({ estado: "aprobada", vigenteDesde: "2026-12-03", vigenteHasta: "2027-04-03" });
    expect(estadoCatalogoNomina({ ...base, declaraciones: [aprobada] })).toMatchObject({ tipo: "exceptuado", impideCierre: false, diasRestantes: 121 });
    expect(estadoCatalogoNomina({ ...base, declaraciones: [aprobada], fechaISO: "2027-04-03" }).tipo).toBe("exceptuado");
    expect(estadoCatalogoNomina({ ...base, declaraciones: [aprobada], fechaISO: "2027-04-04" })).toMatchObject({ tipo: "sin_catalogo", anterior: { id: 1 } });
  });
  it("una renovación pendiente no quita la vigente, y el catálogo completo manda sobre la declaración", () => {
    const decl = [declaracion({ estado: "aprobada", vigenteDesde: "2026-12-01", vigenteHasta: "2027-04-01" }), declaracion({ id: 2 })];
    expect(estadoCatalogoNomina({ ...base, declaraciones: decl })).toMatchObject({ tipo: "exceptuado", pendiente: { id: 2 } });
    expect(estadoCatalogoNomina({ ...base, declaraciones: decl, totalCatalogo: 343, cobertura: { enCatalogo: 343, total: 343 } }).tipo).toBe("completo");
  });
  it("una aprobada y retirada deja de servir; una rechazada se explica", () => {
    expect(estadoCatalogoNomina({ ...base, declaraciones: [declaracion({ estado: "retirada", vigenteDesde: "2026-12-01", vigenteHasta: "2027-04-01" })] }).tipo).toBe("sin_catalogo");
    expect(estadoCatalogoNomina({ ...base, declaraciones: [declaracion({ estado: "rechazada" })] })).toMatchObject({ tipo: "sin_catalogo", anterior: { estado: "rechazada" } });
  });
  it("dice cuando el catálogo está por otra llave", () => {
    expect(notaOtraLlave(estadoCatalogoNomina({ ...base, totalCatalogo: 52 }))).toContain("ninguno coincide por «Código del concepto»");
  });
});
