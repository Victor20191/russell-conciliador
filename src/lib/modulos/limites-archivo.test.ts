import { describe, expect, it } from "vitest";
import { MAX_ARCHIVO_MODULO_BYTES, mensajeArchivoModuloMuyGrande, mensajeMuestraPatronMuyGrande } from "./limites-archivo";

describe("tope del archivo de un módulo", () => {
  it("deja pasar el archivo hasta el tope", () => {
    expect(mensajeArchivoModuloMuyGrande(MAX_ARCHIVO_MODULO_BYTES)).toBeNull();
    expect(mensajeArchivoModuloMuyGrande(36 * 1024 * 1024)).toBeNull();
  });

  it("al archivo más grande le dice cuánto pesa y que lo parta", () => {
    // FACTURACION 2025 ZZ.txt de ZARZAL: 20 meses de facturación en un solo archivo.
    const aviso = mensajeArchivoModuloMuyGrande(123_549_725);
    expect(aviso).toContain("pesa 117,8 MB");
    expect(aviso).toContain("máximo para cargar es 60,0 MB");
    expect(aviso).toContain("Pártelo");
    expect(aviso).not.toMatch(/conexi/i);
  });
});

describe("tope de la muestra de un patrón", () => {
  it("deja pasar la muestra hasta el tope", () => {
    expect(mensajeMuestraPatronMuyGrande(MAX_ARCHIVO_MODULO_BYTES)).toBeNull();
  });

  it("a la muestra más grande le dice cuánto pesa y que suba un recorte", () => {
    // Módulo Ingresos Optimización.xlsx de la Cámara de Comercio: 1,6 millones de recibos.
    const aviso = mensajeMuestraPatronMuyGrande(94_151_925);
    expect(aviso).toContain("pesa 89,8 MB");
    expect(aviso).toContain("máximo para una muestra es 60,0 MB");
    expect(aviso).toContain("unas miles de filas");
  });
});
