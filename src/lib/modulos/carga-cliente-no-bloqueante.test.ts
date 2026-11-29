import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const modal = readFileSync(
  new URL("../../app/(app)/modulos/[codigo]/cargar-modulo-modal.tsx", import.meta.url),
  "utf8",
);

const editor = readFileSync(
  new URL("../../app/(app)/modulos/[codigo]/editor-mapeo-modulo.tsx", import.meta.url),
  "utf8",
);

describe("selección no bloqueante de archivos de módulos", () => {
  it("retiene el File sin leer ni descomprimir sus bytes en el navegador", () => {
    expect(modal).toContain("const archivoRef = useRef<File | null>(null)");
    expect(modal).not.toContain("arrayBuffer(");
    expect(modal).not.toContain("leerHojasParaPreview");
    expect(modal).not.toContain("exceljs");
  });

  it("envía el mismo File al servidor y conserva el cambio de hoja tras el análisis", () => {
    // Analizar y leer mandan el File tal cual; «Corregir lectura» no tiene File y manda el borrador
    // cuyo original ya está conservado.
    expect(modal.match(/fd\.set\("archivo", archivoRef\.current!?\)/g)).toHaveLength(2);
    expect(modal).toContain('fd.set("corrigeLoteId", correccion.loteId)');
    expect(modal).toContain('fd.set("reemplazaLoteId", correccion.loteId)');
    // Con patrón, el cambio de hoja se ofrece en la confirmación; con archivo manual, en el editor.
    expect(modal).toContain("(analisis.hojas?.length ?? 0) > 1");
    expect(modal).toContain("onChange={(e) => analizar(e.target.value)}");
    expect(modal).toContain("onCambiarHoja={(hoja) => analizar(hoja)}");
    expect(editor).toContain("onChange={(e) => onCambiarHoja(e.target.value)}");
  });
});
