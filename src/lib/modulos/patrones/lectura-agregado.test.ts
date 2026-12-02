import { describe, expect, it } from "vitest";
import { lecturaDeAgregado, type VersionConocida } from "./lectura-agregado";

const dia = (d: number, h = 9) => new Date(Date.UTC(2026, 8, d, h));
const sha = (c: string) => c.repeat(64);
const version = (id: number, n: number, creadoEn: Date, archivoOrigenId: number | null = null): VersionConocida => ({ id, erpNombre: "Ilimitada", version: n, creadoEn, archivoOrigenId });
const lectura = (detalle: string, cuando: Date, clientId = 52) => ({ clientId, detail: detalle, createdAt: cuando });
const archivo = { id: 166, clienteId: 52, huellaSha256: sha("d"), creadoEn: dia(29, 9) };
const cola = ` · original conservado · SHA-256 ${sha("d").slice(0, 12)}…`;

describe("con qué se leyó un archivo agregado, según la auditoría", () => {
  it("toma la primera lectura de ese contenido y cliente desde que se recibió", () => {
    const r = lecturaDeAgregado(archivo, [
      lectura(`808 filas · NC.xlsx · patrón Ilimitada v1 (90 %)${cola}`, dia(28)),
      lectura(`808 filas · NC.xlsx · patrón Ilimitada v2 (100 %)${cola}`, dia(29, 10)),
      lectura(`808 filas · NC.xlsx · patrón Ilimitada v3 (100 %)${cola}`, dia(30)),
      lectura(`808 filas · NC.xlsx · patrón Ilimitada v1 (100 %)${cola}`, dia(29, 9), 99),
    ], [version(66, 1, dia(29, 7)), version(67, 2, dia(29, 8)), version(68, 3, dia(29, 8))]);
    expect(r).toMatchObject({ origenExtraccion: "patron", patronVersionId: 67, patronCoincidencia: 100 });
  });

  it("una versión borrada, o creada después con el mismo número, no se atribuye", () => {
    const leidas = [lectura(`808 filas · NC.xlsx · patrón Ilimitada v2 (100 %)${cola}`, dia(29, 10))];
    expect(lecturaDeAgregado(archivo, leidas, [])).toMatchObject({ origenExtraccion: "patron", patronVersionId: null, patronCoincidencia: 100 });
    expect(lecturaDeAgregado(archivo, leidas, [version(80, 2, dia(30))])).toMatchObject({ patronVersionId: null });
  });

  it("una lectura configurada en la carga enlaza la versión que salió de ese archivo", () => {
    const leidas = [lectura(`10 filas · NC.xlsx · Ilimitada sin patrón · lectura configurada en la carga${cola}`, dia(29, 10))];
    expect(lecturaDeAgregado(archivo, leidas, [version(90, 3, dia(29, 11), 166)])).toMatchObject({ origenExtraccion: "manual", patronVersionId: 90, patronCoincidencia: null });
    expect(lecturaDeAgregado(archivo, leidas, [version(90, 3, dia(29, 11), 5)])).toMatchObject({ origenExtraccion: "manual", patronVersionId: null });
  });

  it("lo que la auditoría no dice no se inventa", () => {
    expect(lecturaDeAgregado(archivo, [lectura(`10 filas · Inventario.xlsx · Archivo manual${cola}`, dia(29, 10))], [])).toBeNull();
    expect(lecturaDeAgregado({ ...archivo, huellaSha256: null }, [lectura(`x${cola}`, dia(29, 10))], [])).toBeNull();
    expect(lecturaDeAgregado(archivo, [], [])).toBeNull();
  });
});
