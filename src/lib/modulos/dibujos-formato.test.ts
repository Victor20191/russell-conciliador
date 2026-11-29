import { describe, expect, it } from "vitest";
import { MODULOS_IMPORT } from "./descriptores";
import { ejemploDibujo, familiaDibujo, muestraPareceSeccion } from "./dibujos-formato";

describe("familiaDibujo: cada módulo se dibuja con sus propios encabezados", () => {
  it.each([
    ["INV", "inventario"],
    ["AFI", "activos"],
    ["CAR", "cartera"],
    ["CXP", "cxp"],
    ["ING", "ingresos"],
    ["NOM", "nomina"],
  ])("%s → %s", (codigo, familia) => {
    const d = MODULOS_IMPORT[codigo];
    expect(familiaDibujo(d.columnas, d.clasificador)).toBe(familia);
  });

  it("todos los módulos que se importan tienen un dibujo propio, no el genérico", () => {
    for (const d of Object.values(MODULOS_IMPORT)) {
      expect(familiaDibujo(d.columnas, d.clasificador), d.codigo).not.toBe("generico");
    }
  });

  it("los totales de cada grupo de ejemplo suman sus ítems", () => {
    const n = (s: string) => Number(s.replace(/\./g, ""));
    for (const familia of ["inventario", "activos", "cartera", "cxp", "ingresos", "nomina", "generico"] as const) {
      for (const g of ejemploDibujo(familia).grupos) {
        expect(g.items.reduce((s, i) => s + n(i.valor), 0), `${familia} ${g.codigo}`).toBe(n(g.total));
      }
    }
  });
});

describe("muestraPareceSeccion", () => {
  // Columnas: 1 = tipo y referencia (compartida), 2 = descripción, 3 = valor.
  const columnas = { tipo: 1, referencia: 1, descripcion: 2, valorTotal: 3 };
  const seccion = [
    ["MP Materia prima", null, null],
    ["H-01", "Harina", 4200],
    ["A-02", "Azúcar", 1800],
    ["PT Producto terminado", null, null],
    ["G-01", "Galleta", 6500],
  ];

  it("el clasificador comparte columna con el código y hay renglones sin valor: es de título", () => {
    expect(muestraPareceSeccion(seccion, columnas, "tipo", "valorTotal")).toBe(true);
  });

  it("con el clasificador en su propia columna no se recomienda (puede ser por bloque)", () => {
    expect(muestraPareceSeccion(seccion, { ...columnas, referencia: 4 }, "tipo", "valorTotal")).toBe(false);
  });

  it("sin renglones con el valor vacío no se recomienda", () => {
    const sinTitulos = seccion.filter((f) => f[2] != null);
    expect(muestraPareceSeccion(sinTitulos, columnas, "tipo", "valorTotal")).toBe(false);
  });

  it("compartir columna con el NIT no cuenta: ahí la fila del cliente no es un título de sección", () => {
    const cartera = [
      ["900123", null],
      [null, 1200],
    ];
    expect(muestraPareceSeccion(cartera, { cuenta: 1, nit: 1, total: 2 }, "cuenta", "total")).toBe(false);
  });

  it("sin el clasificador o el valor mapeados no hay recomendación", () => {
    expect(muestraPareceSeccion(seccion, { ...columnas, tipo: 0 }, "tipo", "valorTotal")).toBe(false);
    expect(muestraPareceSeccion(seccion, { ...columnas, valorTotal: 0 }, "tipo", "valorTotal")).toBe(false);
  });
});
