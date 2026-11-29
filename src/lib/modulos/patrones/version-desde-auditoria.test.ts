import { describe, expect, it } from "vitest";
import { lecturaDelCargue, versionDeLectura, type LecturaAuditada } from "./version-desde-auditoria";

const dia = (d: number, h = 10) => new Date(Date.UTC(2026, 10, d, h));

describe("versionDeLectura", () => {
  it("toma el aplicativo, la versión y el % del detalle de la lectura", () => {
    expect(versionDeLectura("85 filas · CXCEdades.xls · patrón P&A v5 (100 %), escogida en la carga (se proponía la v6) · total …"))
      .toEqual({ erpNombre: "P&A", version: 5, porcentaje: 100 });
    expect(versionDeLectura("12 filas · a.xlsx · patrón SAP Business One v12 (86 %) · original conservado"))
      .toEqual({ erpNombre: "SAP Business One", version: 12, porcentaje: 86 });
  });

  it("sin patrón no hay versión", () => {
    expect(versionDeLectura("12 filas · a.xlsx · SIIGO sin patrón · lectura configurada en la carga")).toBeNull();
    expect(versionDeLectura("12 filas · a.xlsx · Formato propio · formato propio del cliente (100 %)")).toBeNull();
  });
});

describe("lecturaDelCargue", () => {
  const lecturas: LecturaAuditada[] = [
    { clientId: 58, createdAt: dia(20), detail: "85 filas · CXCEdades.xls · patrón P&A v4 (100 %)" },
    { clientId: 58, createdAt: dia(27), detail: "85 filas · CXCEdades.xls · patrón P&A v5 (100 %)" },
    { clientId: 58, createdAt: dia(28), detail: "85 filas · CXCEdades.xls · patrón P&A v6 (100 %)" },
    { clientId: 58, createdAt: dia(26), detail: "10 filas · CXCEdades.xlsx · patrón P&A v1 (90 %)" },
    { clientId: 7, createdAt: dia(26), detail: "85 filas · CXCEdades.xls · patrón P&A v3 (100 %)" },
  ];

  it("es la última lectura de ese archivo y ese cliente antes de confirmar", () => {
    const l = lecturaDelCargue({ clienteId: 58, archivoNombre: "CXCEdades.xls", creadoEn: dia(27, 12) }, lecturas);
    expect(l && versionDeLectura(l.detail)?.version).toBe(5);
  });

  it("no confunde un archivo con otro de nombre parecido ni con el de otro cliente", () => {
    const l = lecturaDelCargue({ clienteId: 58, archivoNombre: "CXCEdades.xlsx", creadoEn: dia(27, 12) }, lecturas);
    expect(l && versionDeLectura(l.detail)?.version).toBe(1);
    expect(lecturaDelCargue({ clienteId: 99, archivoNombre: "CXCEdades.xls", creadoEn: dia(27, 12) }, lecturas)).toBeNull();
  });

  it("sin archivo o sin lecturas previas no hay coincidencia", () => {
    expect(lecturaDelCargue({ clienteId: 58, archivoNombre: null, creadoEn: dia(27, 12) }, lecturas)).toBeNull();
    expect(lecturaDelCargue({ clienteId: 58, archivoNombre: "CXCEdades.xls", creadoEn: dia(1) }, lecturas)).toBeNull();
  });
});
