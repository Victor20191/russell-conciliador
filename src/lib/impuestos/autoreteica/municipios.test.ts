import { describe, expect, it } from "vitest";
import {
  DEPARTAMENTOS,
  departamentoCanonico,
  distanciaEdicion,
  esMesFinalValido,
  etiquetaMesFinal,
  limpiarNombreMunicipio,
  llaveMunicipio,
  mensajeParecido,
  mesDePalabra,
  mesFinalDesdeTexto,
  mesesFinalesEnPalabras,
  mesesFinalesValidos,
  municipiosParecidos,
  nombresCasiIguales,
  normalizarPeriodicidadIca,
  normalizarTextoMunicipio,
  periodosDelAnio,
  problemaCodigoDane,
  type MunicipioCatalogo,
} from "./municipios";

function municipio(id: number, nombre: string, departamento: string, activo = true): MunicipioCatalogo {
  return { id, nombre, departamento, llave: llaveMunicipio(nombre, departamento), activo };
}

describe("normalizarTextoMunicipio y llave", () => {
  it("quita tildes, diéresis y puntuación, pasa a mayúsculas y colapsa espacios", () => {
    expect(normalizarTextoMunicipio("  Itagüí ")).toBe("ITAGUI");
    expect(normalizarTextoMunicipio("San José de Cúcuta")).toBe("SAN JOSE DE CUCUTA");
    expect(normalizarTextoMunicipio("El Carmen de Viboral,  (Ant.)")).toBe("EL CARMEN DE VIBORAL ANT");
    expect(normalizarTextoMunicipio("Nariño")).toBe("NARINO");
    expect(normalizarTextoMunicipio(null)).toBe("");
  });

  it("la llave no distingue tildes, mayúsculas ni puntuación", () => {
    expect(llaveMunicipio("Itagüí", "Antioquia")).toBe("ITAGUI|ANTIOQUIA");
    expect(llaveMunicipio("ITAGUI", "antioquia")).toBe(llaveMunicipio("Itagüí", "Antioquia"));
    expect(llaveMunicipio("Bogotá", "Bogotá, D. C.")).toBe(llaveMunicipio("BOGOTA", "Bogota D.C."));
  });

  it("lleva el departamento a su nombre oficial antes de armar la llave", () => {
    expect(llaveMunicipio("Cali", "Valle")).toBe(llaveMunicipio("Cali", "Valle del Cauca"));
    expect(llaveMunicipio("Riohacha", "Guajira")).toBe("RIOHACHA|LA GUAJIRA");
    expect(llaveMunicipio("Bogotá", "Distrito Capital")).toBe("BOGOTA|BOGOTA D C");
  });

  it("el nombre que se muestra conserva tildes y solo quita espacios sobrantes", () => {
    expect(limpiarNombreMunicipio("  Santa   Rosa de Osos ")).toBe("Santa Rosa de Osos");
  });
});

describe("departamentos", () => {
  it("son los 32 departamentos y Bogotá, D. C., sin repetidos", () => {
    expect(DEPARTAMENTOS).toHaveLength(33);
    expect(new Set(DEPARTAMENTOS.map((d) => d.nombre)).size).toBe(33);
    expect(new Set(DEPARTAMENTOS.map((d) => d.codigoDane)).size).toBe(33);
    expect(DEPARTAMENTOS.every((d) => /^\d{2}$/.test(d.codigoDane))).toBe(true);
  });

  it("reconoce el departamento sin importar tildes, mayúsculas ni puntuación", () => {
    expect(departamentoCanonico("ATLANTICO")?.nombre).toBe("Atlántico");
    expect(departamentoCanonico("bogota d.c.")?.nombre).toBe("Bogotá, D. C.");
    expect(departamentoCanonico("Bogotá DC")?.nombre).toBe("Bogotá, D. C.");
    expect(departamentoCanonico("Bogota")?.nombre).toBe("Bogotá, D. C.");
    expect(departamentoCanonico("Valle")?.nombre).toBe("Valle del Cauca");
    expect(departamentoCanonico("San Andres")?.nombre).toBe("San Andrés, Providencia y Santa Catalina");
    expect(departamentoCanonico("Norte de Santander")?.codigoDane).toBe("54");
  });

  it("no inventa departamentos", () => {
    expect(departamentoCanonico("Medellín")).toBeNull();
    expect(departamentoCanonico("")).toBeNull();
    expect(departamentoCanonico("Santanderes")).toBeNull();
  });

  it("el código DANE del municipio es opcional, de 5 dígitos y del mismo departamento", () => {
    expect(problemaCodigoDane("", "Antioquia")).toBeNull();
    expect(problemaCodigoDane(null, "Antioquia")).toBeNull();
    expect(problemaCodigoDane("05360", "Antioquia")).toBeNull();
    expect(problemaCodigoDane("5360", "Antioquia")).toMatch(/5 dígitos/);
    expect(problemaCodigoDane("76001", "Antioquia")).toMatch(/es de Valle del Cauca/);
  });
});

describe("parecidos y homónimos", () => {
  const catalogo = [
    municipio(1, "Bogotá", "Bogotá, D. C."),
    municipio(2, "Itagüí", "Antioquia"),
    municipio(3, "Armenia", "Quindío"),
    municipio(4, "Rionegro", "Antioquia"),
    municipio(5, "Santa Marta", "Magdalena", false),
    municipio(6, "Cali", "Valle del Cauca"),
  ];

  it("la misma llave es un repetido aunque cambien tildes o mayúsculas", () => {
    const r = municipiosParecidos({ nombre: "Bogota", departamento: "Bogota DC" }, catalogo);
    expect(r).toEqual([{ municipio: catalogo[0], tipo: "repetido" }]);
    const itagui = municipiosParecidos({ nombre: "ITAGUI", departamento: "antioquia" }, catalogo);
    expect(itagui[0]?.tipo).toBe("repetido");
    expect(mensajeParecido(itagui[0]!)).toContain("Itagüí · Antioquia");
  });

  it("el mismo nombre en otro departamento es un homónimo", () => {
    const r = municipiosParecidos({ nombre: "Armenia", departamento: "Antioquia" }, catalogo);
    expect(r).toEqual([{ municipio: catalogo[2], tipo: "homonimo" }]);
    expect(municipiosParecidos({ nombre: "Rionegro", departamento: "Santander" }, catalogo)[0]?.tipo).toBe("homonimo");
  });

  it("una letra de diferencia, dos letras cambiadas o solo los espacios es un parecido", () => {
    expect(municipiosParecidos({ nombre: "Itaguí", departamento: "Antioquia" }, catalogo)[0]?.tipo).toBe("repetido");
    expect(municipiosParecidos({ nombre: "Itagüi", departamento: "Caldas" }, catalogo)[0]?.tipo).toBe("homonimo");
    expect(municipiosParecidos({ nombre: "Itagi", departamento: "Antioquia" }, catalogo)).toEqual([{ municipio: catalogo[1], tipo: "parecido" }]);
    expect(municipiosParecidos({ nombre: "Itagiu", departamento: "Antioquia" }, catalogo)[0]?.tipo).toBe("parecido");
    expect(municipiosParecidos({ nombre: "Rio Negro", departamento: "Antioquia" }, catalogo)[0]?.tipo).toBe("parecido");
    expect(municipiosParecidos({ nombre: "Bogata", departamento: "Cundinamarca" }, catalogo)[0]?.tipo).toBe("parecido");
  });

  it("compara también contra los inactivos", () => {
    const r = municipiosParecidos({ nombre: "Santamarta", departamento: "Magdalena" }, catalogo);
    expect(r[0]).toEqual({ municipio: catalogo[4], tipo: "parecido" });
    expect(mensajeParecido(r[0]!)).toContain("(inactivo)");
  });

  it("los nombres cortos no se avisan por una letra", () => {
    // Uré (Córdoba) y Une (Cundinamarca) son municipios distintos.
    expect(municipiosParecidos({ nombre: "Uré", departamento: "Córdoba" }, [municipio(20, "Une", "Cundinamarca")])).toEqual([]);
    expect(municipiosParecidos({ nombre: "Calí", departamento: "Cauca" }, catalogo)[0]?.tipo).toBe("homonimo");
    expect(nombresCasiIguales("CALI", "CALA")).toBe(true);
    expect(nombresCasiIguales("CAL", "CAI")).toBe(false);
  });

  it("al editar se excluye el propio municipio", () => {
    expect(municipiosParecidos({ nombre: "Itagüí", departamento: "Antioquia" }, catalogo, 2)).toEqual([]);
  });

  it("nombres distintos no se avisan", () => {
    expect(municipiosParecidos({ nombre: "Medellín", departamento: "Antioquia" }, catalogo)).toEqual([]);
    expect(municipiosParecidos({ nombre: "   ", departamento: "Antioquia" }, catalogo)).toEqual([]);
  });

  it("ordena: repetido, parecidos y luego homónimos", () => {
    const cat = [municipio(10, "Barbosa", "Santander"), municipio(11, "Barbosa", "Antioquia"), municipio(12, "Barboza", "Antioquia")];
    expect(municipiosParecidos({ nombre: "Barbosa", departamento: "Antioquia" }, cat).map((p) => [p.municipio.id, p.tipo])).toEqual([
      [11, "repetido"],
      [12, "parecido"],
      [10, "homonimo"],
    ]);
  });

  it("distancia de edición con transposición", () => {
    expect(distanciaEdicion("ITAGUI", "ITAGUI")).toBe(0);
    expect(distanciaEdicion("ITAGUI", "ITAGIU")).toBe(1);
    expect(distanciaEdicion("ITAGUI", "ITAGU")).toBe(1);
    expect(distanciaEdicion("ENVIGADO", "ENVIGDAO")).toBe(1);
    expect(distanciaEdicion("CALI", "PASTO")).toBeGreaterThan(1);
  });
});

describe("periodicidad y mes final (D5)", () => {
  it("reconoce la periodicidad escrita de varias formas", () => {
    expect(normalizarPeriodicidadIca("mensual")).toBe("Mensual");
    expect(normalizarPeriodicidadIca("MENSUAL")).toBe("Mensual");
    expect(normalizarPeriodicidadIca("Bimestral")).toBe("Bimestral");
    expect(normalizarPeriodicidadIca("bimestre")).toBe("Bimestral");
    expect(normalizarPeriodicidadIca("Anual")).toBeNull();
    expect(normalizarPeriodicidadIca("")).toBeNull();
  });

  it("meses finales válidos por periodicidad", () => {
    expect(mesesFinalesValidos("Mensual")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(mesesFinalesValidos("Bimestral")).toEqual([2, 4, 6, 8, 10, 12]);
    expect(esMesFinalValido("Bimestral", 8)).toBe(true);
    expect(esMesFinalValido("Bimestral", 7)).toBe(false);
    expect(esMesFinalValido("Mensual", 13)).toBe(false);
    expect(mesesFinalesEnPalabras("Bimestral")).toBe("febrero, abril, junio, agosto, octubre y diciembre");
  });

  it("nombra el período por su mes final", () => {
    expect(etiquetaMesFinal("Mensual", 8)).toBe("Agosto");
    expect(etiquetaMesFinal("Bimestral", 8)).toBe("Bimestre 04 · Julio-Agosto");
    expect(etiquetaMesFinal("Bimestral", 2)).toBe("Bimestre 01 · Enero-Febrero");
    expect(etiquetaMesFinal("Bimestral", 7)).toBe("Mes 7");
  });

  it("los períodos del año van por mes final", () => {
    expect(periodosDelAnio("Mensual")).toHaveLength(12);
    expect(periodosDelAnio("Bimestral")).toEqual([
      { mesFinal: 2, etiqueta: "Bimestre 01 · Enero-Febrero" },
      { mesFinal: 4, etiqueta: "Bimestre 02 · Marzo-Abril" },
      { mesFinal: 6, etiqueta: "Bimestre 03 · Mayo-Junio" },
      { mesFinal: 8, etiqueta: "Bimestre 04 · Julio-Agosto" },
      { mesFinal: 10, etiqueta: "Bimestre 05 · Septiembre-Octubre" },
      { mesFinal: 12, etiqueta: "Bimestre 06 · Noviembre-Diciembre" },
    ]);
  });

  it("lee el mes final de un número, del nombre del mes o del período", () => {
    expect(mesFinalDesdeTexto("8")).toBe(8);
    expect(mesFinalDesdeTexto("08")).toBe(8);
    expect(mesFinalDesdeTexto("8.0")).toBe(8);
    expect(mesFinalDesdeTexto("agosto")).toBe(8);
    expect(mesFinalDesdeTexto("Setiembre")).toBe(9);
    expect(mesFinalDesdeTexto("Bimestre 04 · Julio-Agosto")).toBe(8);
    expect(mesFinalDesdeTexto("Bimestre 4")).toBe(8);
    expect(mesFinalDesdeTexto("BIM 6")).toBe(12);
    expect(mesFinalDesdeTexto("13")).toBeNull();
    expect(mesFinalDesdeTexto("")).toBeNull();
    expect(mesFinalDesdeTexto("cuando toque")).toBeNull();
  });
});

describe("mesDePalabra", () => {
  it("el nombre del mes o su abreviatura desde tres letras", () => {
    expect(["ENE", "FEBR", "MARZ", "ABRIL", "MAYO", "JUN", "JUL", "AGOST", "SEPT", "OCTUB", "NOV", "DICIEM"].map(mesDePalabra)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect([mesDePalabra("SET"), mesDePalabra("SETIEMBRE")]).toEqual([9, 9]);
  });

  it("no es un mes: menos de tres letras u otra palabra", () => {
    for (const palabra of ["", "MA", "JU", "MARCA", "AGOSTINI", "MES"]) expect(mesDePalabra(palabra), palabra).toBeNull();
  });
});
