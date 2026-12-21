import { describe, expect, it } from "vitest";
import { convertirImporte, formatoCentavosIca, formatoPesosIca } from "./numeros";

describe("convertirImporte (formatos de la sección 4 del PROMPT)", () => {
  it.each([
    ["3.671.000", 3671000],
    ["3,671,000", 3671000],
    ["$61,000.00", 61000],
    ["$ 4.319.011", 4319011],
    ["441,218,129.0", 441218129],
    ["8641000", 8641000],
    ["-3.589.000", -3589000],
    ["$.00", 0],
    ["61000.00", 61000],
    ["376,603", 376603],
    ["283,575", 283575],
    ["1.234,56", 1234.56],
    ["3,671.5", 3671.5],
    ["0,5", 0.5],
    ["COP 1.000", 1000],
    ["  2.891.000  ", 2891000],
  ])("%s → %s", (texto, valor) => {
    expect(convertirImporte(texto)).toBe(valor);
  });

  it("lee el signo: menos al inicio o al final, y los paréntesis contables", () => {
    expect(convertirImporte("(1.000)")).toBe(-1000);
    expect(convertirImporte("1.000-")).toBe(-1000);
    expect(convertirImporte("− 146,000")).toBe(-146000);
    expect(convertirImporte("-0")).toBe(0);
  });

  it.each(["", "   ", "abc", "1.2345", "12,34,567", "1.000.00.0", "1,2,3", "$", "--5"])("«%s» es ambiguo o vacío: null", (texto) => {
    expect(convertirImporte(texto)).toBeNull();
  });

  it("acepta null y undefined", () => {
    expect(convertirImporte(null)).toBeNull();
    expect(convertirImporte(undefined)).toBeNull();
  });
});

describe("formatoCentavosIca", () => {
  it("siempre lleva dos decimales, también si la cifra es entera", () => {
    expect(formatoCentavosIca(-3671000)).toBe("-3.671.000,00");
    expect(formatoCentavosIca(1234.5)).toBe("1.234,50");
    expect(formatoCentavosIca(0)).toBe("0,00");
    expect(formatoCentavosIca(-0)).toBe("0,00");
  });
});

describe("formatoPesosIca", () => {
  it("usa el separador de miles de Colombia y solo muestra centavos si los hay", () => {
    expect(formatoPesosIca(3671000)).toBe("3.671.000");
    expect(formatoPesosIca(-1000)).toBe("-1.000");
    expect(formatoPesosIca(1234.5)).toBe("1.234,50");
  });
});
