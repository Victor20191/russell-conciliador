import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/catalogo-nomina-declaracion", () => ({
  declararSinCatalogoNomina: vi.fn(), resolverDeclaracionCatalogo: vi.fn(), retirarDeclaracionCatalogo: vi.fn(),
}));
import { estadoCatalogoNomina, type DeclaracionSinCatalogo } from "@/lib/modulos/nomina/estado-catalogo";
import { AlertaCatalogoNomina, AvisoCatalogoCarga } from "./alerta-catalogo-nomina";

const APROBADA: DeclaracionSinCatalogo = {
  id: 1, justificacion: "Liquida a mano.", estado: "aprobada", declaradoPor: "Ana", declaradoPorId: 7, declaradoEn: "2026-08-01T15:00:00.000Z",
  resueltoPor: "Luis", resueltoEn: "2026-08-02T15:00:00.000Z", notaResolucion: null, vigenteDesde: "2026-08-02",
};
const texto = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const alerta = (declaraciones: DeclaracionSinCatalogo[], puedeAprobar = true) => texto(createElement(AlertaCatalogoNomina, {
  estado: estadoCatalogoNomina({ clienteId: 9, agruparPor: "codigo", cobertura: { enCatalogo: 0, total: 40 }, totalCatalogo: 0, minimo: 80, declaraciones, fechaISO: "2027-06-30" }),
  puedeDeclarar: true, puedeAprobar, usuarioId: 7,
}));

describe("alerta del catálogo de nómina", () => {
  it("aprobada hace más de cuatro meses sigue rigiendo: dice que no vence y no pide declarar ni renovar", () => {
    const t = alerta([APROBADA]);
    expect(t).toContain("Aprobada por Luis el 02/Ago/2026 : vale para todos los períodos de Nómina del cliente y no vence.");
    expect(t).toContain("Retirar aprobación");
    expect(t).not.toMatch(/Renovar|Vence|Declarar|Impide cerrar/);
    expect(alerta([APROBADA], false)).not.toContain("Retirar aprobación");
  });
  it("sin aprobación impide cerrar y ofrece declararlo", () => {
    expect(alerta([])).toMatch(/Impide cerrar.*Declarar que el cliente no tiene catálogo/);
  });
  it("al cargar, el cliente aprobado no pide el catálogo", () => {
    const aviso = (aprobadaDesde: string | null) => texto(createElement(AvisoCatalogoCarga, { clienteId: 9, conceptos: 0, aprobadaDesde, porAprobar: false }));
    expect(aviso("2026-08-02")).toContain("Se aprobó el 02/Ago/2026 y vale para todos sus períodos.");
    expect(aviso(null)).toContain("sin catálogo no se podrá cerrar la conciliación");
  });
});
