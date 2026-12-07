import { describe, expect, it } from "vitest";
import { esPieDeReporte, esPieMarcado, piesReconocidos, textoDelPie, textoPieValido } from "./pie-reporte";

describe("esPieDeReporte", () => {
  it("reconoce el pie del ERP con su paginación", () => {
    expect(esPieDeReporte(["Siesa Enterprise Net 1.25.0", null, "Pág.", 1, "/", 1])).toBe(true); // CxP Aceros Mapa
    expect(esPieDeReporte(["SBS 1.25.0", 1, "/", 1])).toBe(true); // CxP Mineralin
    expect(esPieDeReporte([null, null, "Siesa Enterprise Net 1.25.0", null])).toBe(true); // Cartera Zarzal
    expect(esPieDeReporte(["Siesa Enterprise Net 1.24.0", "Página", 3, "de", 12])).toBe(true);
  });

  it("reconoce los pies de SIIGO, SAP Business One y HGI", () => {
    expect(esPieDeReporte(["Procesado en: Enero 02 2026 16:26"])).toBe(true); // SIIGO, Cartera CIT
    // SIIGO lo imprime en una celda combinada a lo ancho de la fila: el texto llega a cada columna
    // (CORPORACION SUPERARSE, Cartera y CxP).
    expect(esPieDeReporte(Array(13).fill("Procesado en: noviembre 26 2026 08:50"))).toBe(true);
    expect(esPieDeReporte(["Page 94 of 94", "Impreso por SAP Business One"])).toBe(true); // Inventarios SAP B1
    expect(esPieDeReporte(["Impreso por SAP Business One"])).toBe(true);
    expect(esPieDeReporte(["Sistemas Administrativo ZoftKrates - ZhSoft - www.zhsystems.com"])).toBe(true); // Ingresos HGI
    expect(esPieDeReporte([null, "Página 3 de 12"])).toBe(true);
  });

  it("no confunde un tercero ni una fila con importes", () => {
    expect(esPieDeReporte(["900123456", "SOLUCIONES 3.0.1 SAS", 1_500_000])).toBe(false);
    expect(esPieDeReporte(["Siesa Enterprise Net 1.25.0", 45_919_189_109.59])).toBe(false);
    expect(esPieDeReporte(["Procesado en: noviembre 26 2026 08:50", 126_500])).toBe(false);
    expect(esPieDeReporte(["900123456", "IMPRESOS GRAFICOS SAS", "FV-12", 50_000])).toBe(false);
    expect(esPieDeReporte(["800111222", "WWW.TIENDA.COM SAS", 80_000])).toBe(false);
    expect(esPieDeReporte(["Total", 0, 1500])).toBe(false);
    expect(esPieDeReporte([1, "/", 1])).toBe(false);
    expect(esPieDeReporte([null, ""])).toBe(false);
  });
});

describe("textoDelPie", () => {
  it("nombra la fila por su primera celda con texto", () => {
    expect(textoDelPie([null, " Procesado en: Enero 02 2026 16:26 ", "x"])).toBe("Procesado en: Enero 02 2026 16:26");
    expect(textoDelPie([null, ""])).toBe("");
  });
});

describe("pie marcado en la carga", () => {
  it("reconoce el mismo texto en la misma columna aunque cambien las cifras", () => {
    const texto = "Generado por Contapyme el 26/11/2026 08:50";
    expect(esPieMarcado(["Generado por Contapyme el 26/11/2026 08:51", 26112026], 1, texto)).toBe(true);
    expect(esPieMarcado(["GENERADO POR CONTAPYME EL 27/11/2026 09:00"], 1, texto)).toBe(true);
    expect(esPieMarcado([null, texto], 1, texto)).toBe(false); // otra columna
    expect(esPieMarcado(["900123456", "Generado"], 1, texto)).toBe(false);
    expect(esPieMarcado([texto], undefined, texto)).toBe(false);
  });

  it("solo sirve un texto con letras", () => {
    expect(textoPieValido("Página 1 de 3")).toBe(true);
    expect(textoPieValido("26/11/2026 08:50")).toBe(false);
    expect(textoPieValido("FV")).toBe(false);
  });

  it("lista los pies reconocidos, uno por texto, con su primera fila", () => {
    const filas = [
      ["Nit", "Nombre", "Saldo"],
      ["800197463", "UNO", 100],
      Array(3).fill("Procesado en: noviembre 26 2026 08:50"),
      ["900123456", "DOS", 50],
      Array(3).fill("Procesado en: noviembre 26 2026 08:50"),
    ];
    expect(piesReconocidos(filas, 1)).toEqual([{ fila: 3, texto: "Procesado en: noviembre 26 2026 08:50", veces: 2 }]);
    expect(piesReconocidos(filas, 1, (i) => i + 10)[0].fila).toBe(12);
  });
});
