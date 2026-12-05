import { describe, expect, it } from "vitest";
import { archivosDeVersion, archivosRotuladosDeVersion, observacionesSinAnexo, parsearAnexos, parsearAnexosConLote } from "./archivos-carga";

describe("parsearAnexos", () => {
  it("sin observaciones o sin anexos devuelve lista vacía", () => {
    expect(parsearAnexos(null)).toEqual([]);
    expect(parsearAnexos("")).toEqual([]);
    expect(parsearAnexos("Nota libre sin ningún anexo.")).toEqual([]);
  });

  it("un anexo con hoja", () => {
    const obs = "Anexo: kardex-diciembre.xlsx · hoja: Kardex Dic (+120 ítems) · 2026-08-25 [lote:abc-123]";
    expect(parsearAnexos(obs)).toEqual([
      { archivo: "kardex-diciembre.xlsx", hoja: "Kardex Dic" },
    ]);
  });

  it("anexo viejo sin hoja (formato legado) resuelve hoja=null", () => {
    const obs = "Anexo: kardex-diciembre.xlsx (+120 ítems) · 2026-08-25 [lote:abc-123]";
    expect(parsearAnexos(obs)).toEqual([{ archivo: "kardex-diciembre.xlsx", hoja: null }]);
  });

  it("varios anexos, en orden", () => {
    const obs = [
      "Anexo: parte1.xlsx · hoja: Hoja1 (+10 ítems) · 2026-08-01 [lote:l1]",
      "Anexo: parte2.xlsx (+5 ítems) · 2026-08-02 [lote:l2]",
      "Anexo: parte3.xlsx · hoja: Hoja3 (+3 ítems) · 2026-08-03 [lote:l3]",
    ].join("\n");
    expect(parsearAnexos(obs)).toEqual([
      { archivo: "parte1.xlsx", hoja: "Hoja1" },
      { archivo: "parte2.xlsx", hoja: null },
      { archivo: "parte3.xlsx", hoja: "Hoja3" },
    ]);
  });

  it("observaciones con texto no-anexo mezclado ignora las demás líneas", () => {
    const obs = [
      "Cargue revisado con el cliente por correo.",
      "Anexo: extra.xlsx · hoja: Extra (+7 ítems) · 2026-08-10 — nota del usuario [lote:l9]",
      "Pendiente confirmar IVA del tercer trimestre.",
    ].join("\n");
    expect(parsearAnexos(obs)).toEqual([{ archivo: "extra.xlsx", hoja: "Extra" }]);
  });

  it("conserva la observación libre pegada a la línea sin romper el parseo", () => {
    const obs = "Anexo: kardex.xlsx · hoja: Kardex (+2 ítems) · 2026-08-25 — revisar con el cliente [lote:x]";
    expect(parsearAnexos(obs)).toEqual([{ archivo: "kardex.xlsx", hoja: "Kardex" }]);
  });
});

describe("observaciones con archivos agregados", () => {
  const OBS = [
    "Revisado con el cliente.",
    "Anexo: parte1.xlsx · hoja: Hoja1 (+10 ítems) · 2026-08-01 — llegó por correo",
    "y falta confirmar el IVA [lote:l1]",
    "Anexo: viejo.xlsx (+5 ítems) · 2026-08-02",
    "Nota suelta.",
    "Anexo: parte2.xlsx (+3 ítems) · 2026-08-03 [lote:l2]",
  ].join("\n");

  it("cada anexo con su lote y sus filas, aunque su observación tenga varios renglones", () => {
    expect(parsearAnexosConLote(OBS)).toEqual([
      { archivo: "parte1.xlsx", hoja: "Hoja1", loteId: "l1", items: 10 },
      { archivo: "viejo.xlsx", hoja: null, loteId: null, items: 5 },
      { archivo: "parte2.xlsx", hoja: null, loteId: "l2", items: 3 },
    ]);
  });

  it("quita solo el renglón del archivo pedido, con su observación", () => {
    expect(observacionesSinAnexo(OBS, "l1")).toBe([
      "Revisado con el cliente.",
      "Anexo: viejo.xlsx (+5 ítems) · 2026-08-02",
      "Nota suelta.",
      "Anexo: parte2.xlsx (+3 ítems) · 2026-08-03 [lote:l2]",
    ].join("\n"));
    expect(observacionesSinAnexo(OBS, "otro")).toBe(OBS);
    expect(observacionesSinAnexo("Anexo: a.xlsx (+1 ítem) · 2026-08-03 [lote:a]", "a")).toBeNull();
  });
});

describe("archivosRotuladosDeVersion", () => {
  const OBS = [
    "Anexo: notas.xlsx · hoja: NC (+4 ítems) · Notas crédito · 2026-09-29 [lote:nc-1]",
    "Anexo: viejo.xlsx (+2 ítems) · 2026-01-01 [lote:viejo]",
  ].join("\n");

  it("la línea con el contenido sigue leyéndose como antes", () => {
    expect(parsearAnexos(OBS)).toEqual([{ archivo: "notas.xlsx", hoja: "NC" }, { archivo: "viejo.xlsx", hoja: null }]);
    expect(parsearAnexosConLote(OBS).map((a) => a.loteId)).toEqual(["nc-1", "viejo"]);
  });

  const rotulo = (texto: string) => ({ texto, resta: false, detalle: "", posterior: false });

  it("empareja el principal por su lote y cada anexo por su marca", () => {
    const lista = archivosRotuladosDeVersion("facturas.xlsx", "Ventas", OBS, [
      { loteId: "f-1", previo: false, rotulo: rotulo("Facturas") },
      { loteId: "nc-1", previo: false, rotulo: rotulo("Notas crédito") },
    ], "f-1");
    expect(lista.map((a) => [a.archivo, a.esAnexo, a.loteId, a.rotulo?.texto])).toEqual([
      ["facturas.xlsx", false, "f-1", "Facturas"],
      ["notas.xlsx", true, "nc-1", "Notas crédito"],
      ["viejo.xlsx", true, "viejo", undefined],
    ]);
  });

  it("el principal de un cargue que no guardó su lote se empareja por la entrada sin lote", () => {
    expect(archivosRotuladosDeVersion("a.xlsx", null, null, [{ loteId: null, previo: false, rotulo: rotulo("Facturas") }], null).map((a) => a.rotulo?.texto))
      .toEqual(["Facturas"]);
  });

  it("un cargue anterior (sin lista) queda sin rótulos; la entrada «previo» no rotula a nadie", () => {
    expect(archivosRotuladosDeVersion("a.xlsx", null, null, [], "x").map((a) => a.rotulo)).toEqual([null]);
    const conPrevio = archivosRotuladosDeVersion("a.xlsx", null, OBS, [
      { loteId: "x", previo: true, rotulo: null },
      { loteId: "nc-1", previo: false, rotulo: rotulo("Notas crédito") },
    ], "x");
    expect(conPrevio.map((a) => a.rotulo?.texto ?? null)).toEqual([null, "Notas crédito", null]);
  });

  it("cada archivo dice con qué se leyó: el principal el del cargue y cada anexo el suyo", () => {
    const lista = archivosRotuladosDeVersion("facturas.xlsx", "Ventas", OBS, [], "f-1", {
      principal: "patrón Ilimitada v1 (100 %)", porLote: { "nc-1": "patrón Ilimitada v2 (100 %)" },
    });
    expect(lista.map((a) => a.leidoCon)).toEqual(["patrón Ilimitada v1 (100 %)", "patrón Ilimitada v2 (100 %)", null]);
    expect(archivosRotuladosDeVersion("a.xlsx", null, OBS, [], "x").map((a) => a.leidoCon)).toEqual([null, null, null]);
  });
});

describe("archivosDeVersion", () => {
  it("solo el principal cuando no hay anexos", () => {
    expect(archivosDeVersion("balance.xlsx", "Hoja1", null)).toEqual([
      { archivo: "balance.xlsx", hoja: "Hoja1", esAnexo: false },
    ]);
  });

  it("principal + anexos, en orden, marcando esAnexo", () => {
    const obs = [
      "Anexo: parte1.xlsx · hoja: HojaA (+10 ítems) · 2026-08-01 [lote:l1]",
      "Anexo: parte2.xlsx (+5 ítems) · 2026-08-02 [lote:l2]",
    ].join("\n");
    expect(archivosDeVersion("principal.xlsx", "HojaP", obs)).toEqual([
      { archivo: "principal.xlsx", hoja: "HojaP", esAnexo: false },
      { archivo: "parte1.xlsx", hoja: "HojaA", esAnexo: true },
      { archivo: "parte2.xlsx", hoja: null, esAnexo: true },
    ]);
  });

  it("archivoNombre null (cargue histórico) devuelve solo los anexos, si los hay", () => {
    expect(archivosDeVersion(null, null, null)).toEqual([]);
    const obs = "Anexo: parte1.xlsx · hoja: HojaA (+10 ítems) · 2026-08-01 [lote:l1]";
    expect(archivosDeVersion(null, null, obs)).toEqual([
      { archivo: "parte1.xlsx", hoja: "HojaA", esAnexo: true },
    ]);
  });

  it("hoja del principal null cuando el dato es histórico (sin hoja registrada)", () => {
    expect(archivosDeVersion("legado.xlsx", null, null)).toEqual([
      { archivo: "legado.xlsx", hoja: null, esAnexo: false },
    ]);
  });
});
