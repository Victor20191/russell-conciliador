import { describe, expect, it } from "vitest";
import { agregadosLeidosCon, detalleAuditoriaUso, usoParaEditar, type CargueConVersion } from "./edicion-version";
import type { LecturaAuditada } from "./version-desde-auditoria";

const SHA = "abcdef123456".padEnd(64, "0");
const dia = (d: number) => new Date(Date.UTC(2026, 11, d));
const archivo = (id: number, d: number, extra: Partial<{ clienteId: number; huellaSha256: string | null }> = {}) =>
  ({ id, clienteId: 5, huellaSha256: SHA, creadoEn: dia(d), ...extra });
const lectura = (version: number, d: number, extra: Partial<LecturaAuditada> = {}): LecturaAuditada => ({
  clientId: 5,
  detail: `40 filas · notas.xlsx · patrón HGI v${version} (100 %) · original conservado · SHA-256 ${SHA.slice(0, 12)}…`,
  createdAt: dia(d),
  ...extra,
});
const HGI_V3 = { erpNombre: "HGI", version: 3 };

describe("archivos agregados a un cargue leídos con la versión", () => {
  it("toma la lectura de ese cliente y ese contenido desde que se recibió el archivo", () => {
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(3, 2)], HGI_V3).map((a) => a.id)).toEqual([1]);
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(4, 2)], HGI_V3)).toEqual([]);
    // De otro cliente, de otro contenido, o anterior al archivo: no es su lectura.
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(3, 2, { clientId: 6 })], HGI_V3)).toEqual([]);
    expect(agregadosLeidosCon([archivo(1, 2, { huellaSha256: "9".repeat(64) })], [lectura(3, 2)], HGI_V3)).toEqual([]);
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(3, 1)], HGI_V3)).toEqual([]);
    expect(agregadosLeidosCon([archivo(1, 2, { huellaSha256: null })], [lectura(3, 2)], HGI_V3)).toEqual([]);
  });

  it("una relectura posterior del mismo archivo con otra versión no lo cambia", () => {
    const lecturas = [lectura(5, 4), lectura(3, 2)];
    expect(agregadosLeidosCon([archivo(1, 2)], lecturas, HGI_V3).map((a) => a.id)).toEqual([1]);
    expect(agregadosLeidosCon([archivo(1, 2)], lecturas, { erpNombre: "HGI", version: 5 })).toEqual([]);
  });

  it("no confunde v3 con v30 ni con otro aplicativo", () => {
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(30, 2)], HGI_V3)).toEqual([]);
    expect(agregadosLeidosCon([archivo(1, 2)], [lectura(3, 2)], { erpNombre: "SIIGO", version: 3 })).toEqual([]);
  });
});

const cargue = (clave: string, clienteId: number, d: number, extra: Partial<CargueConVersion> = {}): CargueConVersion => ({
  clave, clienteId, nombreCliente: `Cliente ${clienteId}`, periodo: "2026-08", version: 1, agregado: false,
  archivoNombre: "ventas.xlsx", cargadoEn: dia(d), cargadoPor: "Victor Rivera", ...extra,
});

describe("lo que ve quien va a editar la versión", () => {
  it("sin cargues en firme no hay nada que confirmar", () => {
    expect(usoParaEditar([], () => true)).toEqual({ total: 0, cargues: [], fueraDeCartera: 0, huella: "" });
  });

  it("nombra cliente, período, fecha y quién cargó, del más reciente al más antiguo", () => {
    const uso = usoParaEditar([cargue("c1", 5, 1), cargue("a9", 5, 2, { agregado: true })], () => true);
    expect(uso.total).toBe(2);
    expect(uso.cargues.map((c) => c.clave)).toEqual(["a9", "c1"]);
    expect(uso.cargues[1]).toMatchObject({ cliente: "Cliente 5", periodo: "2026-08", cargadoPor: "Victor Rivera", agregado: false, cargadoEn: "2026-12-01T00:00:00.000Z" });
  });

  it("los clientes fuera de la cartera cuentan y se confirman, pero no se nombran", () => {
    const uso = usoParaEditar([cargue("c1", 5, 1), cargue("c2", 6, 2)], (id) => id === 5);
    expect(uso).toMatchObject({ total: 2, fueraDeCartera: 1, huella: "c1,c2" });
    expect(uso.cargues.map((c) => c.cliente)).toEqual(["Cliente 5"]);
  });

  it("la huella no depende del orden y cambia si entra otro cargue", () => {
    const a = usoParaEditar([cargue("c1", 5, 1), cargue("c2", 5, 2)], () => true).huella;
    expect(usoParaEditar([cargue("c2", 5, 2), cargue("c1", 5, 1)], () => true).huella).toBe(a);
    expect(usoParaEditar([cargue("c1", 5, 1)], () => true).huella).not.toBe(a);
  });
});

describe("detalle de auditoría", () => {
  it("nombra hasta cinco cargues", () => {
    expect(detalleAuditoriaUso([])).toBe("");
    expect(detalleAuditoriaUso([cargue("c1", 5, 1)])).toBe(" · confirmó modificarla con un cargue en firme: Cliente 5 2026-08 v1");
    const siete = Array.from({ length: 7 }, (_, i) => cargue(`c${i}`, i, 1));
    expect(detalleAuditoriaUso(siete)).toMatch(/con 7 cargues en firme: .*Cliente 4 2026-08 v1 y 2 más$/);
  });
});
