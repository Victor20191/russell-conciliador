import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import { normalizarSpecModulo } from "../perfil-modulo";
import { controlSubtotales } from "../subtotales";
import { cuentaDelClasificador } from "../cuenta-clasificador";
import type { SpecModulo } from "./esquema";
import { transformarModulo } from "./transformar";

const CXP = descriptorModulo("CXP")!;

// CxP de DERMAPAU en OASISCOM (dic/2026), en pequeño. Bajo cada cuenta («Cuenta:») viene un renglón
// por tercero («Tercero:», con su NIT y su nombre en la misma columna que la cuenta) y sus documentos,
// que traen el NIT en su propia columna y el año bajo la de la cuenta. Cada tercero cierra con
// «Total Tercero:» y cada cuenta con «Total Cuenta:», que escribe su total bajo «Documento».
// Columnas: A marca · B cuenta/año/rótulo · C NIT · D fecha · E tipo · F documento · G Vigente · H 1-30.
const FILAS: CeldaCruda[][] = [
  [null, null, "Tercero", "Fecha", null, "Documento", "Vigente", "1-30"],
  ["Cuenta:", "21050106  PROVEEDORES NACIONALES"],
  ["Tercero:", "  890903938  BANCOLOMBIA S.A"],
  [9, 2026, 890903938, "2026-08-30", "CE", 1022, 0, -100],
  [9, 2026, 890903938, "2026-08-28", "CE", 1023, -50, 0],
  [null, "Total Tercero:", null, -150, null, null, -50, -100],
  ["Tercero:", "  800088702  EPS SURAMERICANA"],
  [9, 2026, 800088702, "2026-07-31", "NM", 24, 0, -30],
  [9, 2026, 800088702, "2026-07-31", "NM", 26, -20, 0],
  [null, "Total Tercero:", null, -50, null, null, -20, -30],
  [null, "Total Cuenta:", null, 21050106, null, -200, -70, -130],
  ["Cuenta:", "23012106  APORTES SALUD"],
  ["Tercero:", "  800130907  SALUD TOTAL EPS"],
  [9, 2026, 800130907, "2026-09-30", "NM", 31, -40, 0],
  [9, 2026, 800130907, "2026-09-15", "NM", 32, 0, 40],
  [null, "Total Tercero:", null, 0, null, null, -40, 40],
  // La cuenta suma cero, pero sus rangos no: la detección no tiene cifra que comparar.
  [null, "Total Cuenta:", null, 23012106, null, 0, -40, 40],
  // Un tercero que suma cero cierra con «Total Tercero:» en cero, y el siguiente tiene un solo documento.
  ["Cuenta:", "25010106  ANTICIPO CLIENTES"],
  ["Tercero:", "  770493581  GOOGLE LLC"],
  [9, 2026, 770493581, "2026-08-26", "CP", 111, 0, -186],
  [9, 2026, 770493581, "2026-08-26", "NC", 6, 0, 186],
  [null, "Total Tercero:", null, 0, null, null, 0, 0],
  ["Tercero:", "  1216719118  ZULUAGA MORENO"],
  [9, 2026, 1216719118, "2026-09-22", "FH", 18373, -15, -60],
  [null, "Total Tercero:", null, -75, null, null, -15, -60],
  [null, "Total Cuenta:", null, 25010106, null, -75, -15, -60],
];
// La marca y la cuenta de los renglones de sección, y el rótulo de los totales, en negrita.
const NEGRITA = FILAS.map((f) => f.map((_, c) => (String(f[0] ?? "").endsWith(":") && c <= 1) || (String(f[1] ?? "").startsWith("Total") && c === 1)));
const hoja: GridHoja = { nombre: "Hoja1", filas: FILAS, negrita: NEGRITA };

const SPEC: SpecModulo = normalizarSpecModulo(CXP, {
  hoja: "Hoja1",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { cuenta: 2, nit: 3, fecha: 4, tipoDocumento: 5, documento: 6 },
  clasificadorModo: "seccion",
  seccionColumnaVaciaRol: "documento",
  terceroModo: "columna",
  arrastrarRoles: ["nit"],
  nivel: "documento",
  tipoFormato: "documento_edades",
  edadesModo: "ancho",
  invertirSigno: true,
  familias: { edades: [{ etiqueta: "Vigente", columna: 7, clase: "corriente" }, { etiqueta: "1-30", columna: 8, clase: "vencido" }] },
} as SpecModulo);

const lectura = () => transformarModulo(CXP, SPEC, hoja);
const movimientos = () => lectura().filas.filter((f) => f.tipoFila === "movimiento");

describe("agrupador en renglones de sección con la cabecera de cada tercero debajo de su cuenta", () => {
  it("la cuenta sale del renglón «Cuenta:», no del tercero que va debajo", () => {
    expect(movimientos().map((f) => [f.filaNum, cuentaDelClasificador(f.clasificador)])).toEqual([
      [4, "21050106"], [5, "21050106"], [8, "21050106"], [9, "21050106"], [14, "23012106"], [15, "23012106"],
      [20, "25010106"], [21, "25010106"], [24, "25010106"],
    ]);
  });

  it("cada documento toma el nombre que la cabecera de su tercero escribe junto al NIT", () => {
    expect(movimientos().map((f) => f.datos.nombre)).toEqual([
      "BANCOLOMBIA S.A", "BANCOLOMBIA S.A", "EPS SURAMERICANA", "EPS SURAMERICANA", "SALUD TOTAL EPS", "SALUD TOTAL EPS",
      "GOOGLE LLC", "GOOGLE LLC", "ZULUAGA MORENO",
    ]);
  });

  it("el «Total Cuenta:» en cero con su cifra bajo «Documento» no se lee como un documento", () => {
    const fila17 = lectura().filas.find((f) => f.filaNum === 17);
    expect(fila17?.tipoFila).not.toBe("movimiento");
    expect(movimientos()).toHaveLength(9);
  });

  it("el «Total Cuenta:» se compara con su cuenta entera, saltando los «Total Tercero:» de en medio", () => {
    const control = controlSubtotales(lectura().filas);
    const cuenta = control.grupos.find((g) => g.filaSubtotal === 11);
    expect(cuenta).toMatchObject({ subtotalArchivo: 200, sumaMovimientos: 200, estado: "cuadra" });
    expect(cuentaDelClasificador(cuenta?.clasificador)).toBe("21050106");
    expect(control.grupos.find((g) => g.filaSubtotal === 26)).toMatchObject({ subtotalArchivo: 75, sumaMovimientos: 75, estado: "cuadra" });
    expect(control.descuadres).toBe(0);
  });

  it("cada tercero declara su saldo una vez: el «Total Cuenta:» no lo repite y un «Total» en cero cierra el bloque", () => {
    // ZULUAGA (fila 25) tiene un solo documento y va debajo de GOOGLE, que suma cero: su total es
    // solo suyo. El «Total Cuenta:» de su cuenta (fila 26) es el mismo importe y no se cuenta otra vez.
    expect(lectura().filas.filter((f) => f.saldoDeclarado != null).map((f) => [f.filaNum, f.datos.nit, f.saldoDeclarado])).toEqual([
      [6, "890903938", 150], [10, "800088702", 50], [25, "1216719118", 75],
    ]);
  });

  it("un renglón de sección que no empieza por el NIT de lo que sigue sigue siendo una cuenta", () => {
    // Sin la columna del NIT no hay con qué reconocer al tercero: manda la sección, como antes.
    const sinNit = { ...SPEC, columnas: { ...SPEC.columnas, nit: 0 } };
    const r = transformarModulo(CXP, sinNit, hoja);
    expect(r.filas.filter((f) => f.tipoFila === "movimiento" && f.filaNum === 4).map((f) => f.clasificador)).toEqual(["890903938 BANCOLOMBIA S.A"]);
  });
});
