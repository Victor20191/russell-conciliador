import { describe, expect, it } from "vitest";
import { INFO_CONTENIDO_ACTIVOS } from "../activos/contenido-archivo";
import { descriptorModulo } from "../descriptores";
import { CONTENIDOS_ARCHIVO, detalleAuditoriaContenido, type ContenidoArchivo } from "../ingresos/contenido-archivo";
import {
  avisoContenidoDistinto, contenidoCargadoPorVersion, contenidoDeclaradoValido, contenidoDeLectura, descripcionContenido,
  contenidoVersionVm, detalleAuditoriaContenidoDistinto, opcionesContenido,
} from "./contenido-version";
import { versionDeLectura, type LecturaAuditada } from "./version-desde-auditoria";

const ING = descriptorModulo("ING")!;
const AFI = descriptorModulo("AFI")!;
const CAR = descriptorModulo("CAR")!;

const sha = (n: number) => String(n).padStart(12, "a").padEnd(64, "0");
const dia = (d: number) => new Date(Date.UTC(2026, 11, d));
const archivo = (id: number, d: number, encabezadoId: number | null = id) => ({ id, clienteId: 5, huellaSha256: sha(id), creadoEn: dia(d), encabezadoId });
/** El detalle como lo escribe `leerDatosModulo`: con la función real del contenido. */
const detalle = (n: number, version: number, contenido: ContenidoArchivo, extra = "") =>
  `40 filas · ventas.xlsx · patrón HGI v${version} (100 %)${extra}`
  + detalleAuditoriaContenido({ contenido, invertido: contenido === "notas_credito", declarado: "positivo", ventas: "positivo", positivos: 3, negativos: 1, notasCredito: null } as unknown as Parameters<typeof detalleAuditoriaContenido>[0])
  + ` · original conservado · SHA-256 ${sha(n).slice(0, 12)}…`;
const lectura = (n: number, d: number, texto: string): LecturaAuditada => ({ clientId: 5, detail: texto, createdAt: dia(d) });

describe("opciones de cada módulo", () => {
  it("Ingresos y Activos fijos declaran qué traen; los demás no", () => {
    expect(opcionesContenido(ING).map((o) => o.texto)).toEqual([
      "Facturas y notas crédito", "Solo facturas", "Solo notas crédito", "Solo devoluciones", "Solo notas débito",
    ]);
    expect(opcionesContenido(AFI).map((o) => o.texto)).toEqual(["Costo y depreciación", "Solo costo", "Solo depreciación"]);
    expect(opcionesContenido(CAR)).toEqual([]);
  });
  it("solo acepta un contenido del módulo", () => {
    expect(contenidoDeclaradoValido(ING, "facturas")).toBe("facturas");
    expect(contenidoDeclaradoValido(AFI, "facturas")).toBeNull();
    expect(contenidoDeclaradoValido(CAR, "facturas")).toBeNull();
    expect(contenidoDeclaradoValido(ING, null)).toBeNull();
  });
});

describe("lo que anota la auditoría de la lectura", () => {
  it("reconoce cada contenido de Ingresos tal como se escribe", () => {
    for (const c of CONTENIDOS_ARCHIVO) {
      const texto = detalle(1, 4, c);
      expect(contenidoDeLectura(ING, texto)).toBe(c);
      expect(versionDeLectura(texto)).toMatchObject({ erpNombre: "HGI", version: 4 });
    }
  });
  it("y los de Activos fijos", () => {
    for (const [id, { rotulo }] of Object.entries(INFO_CONTENIDO_ACTIVOS)) {
      expect(contenidoDeLectura(AFI, `9 filas · activos.xlsx · patrón SIESA v1 (100 %) · contenido: ${rotulo} · original conservado · SHA-256 x…`)).toBe(id);
    }
  });
  it("una lectura anterior a la pregunta no dice nada", () => {
    expect(contenidoDeLectura(ING, "40 filas · ventas.xlsx · patrón HGI v4 (100 %) · original conservado")).toBeNull();
  });
});

const V4 = { id: 40, erpNombre: "HGI", version: 4, creadoEn: dia(1) };
const V3 = { id: 30, erpNombre: "HGI", version: 3, creadoEn: dia(1) };

describe("lo ya cargado con cada versión", () => {
  it("cuenta cargues en firme por versión y contenido", () => {
    const archivos = [archivo(1, 1), archivo(2, 2), archivo(3, 3), archivo(4, 4, 1), archivo(5, 5, null)];
    const lecturas = [
      lectura(1, 1, detalle(1, 4, "facturas")),
      lectura(2, 2, detalle(2, 4, "facturas", ", escogida en la carga (se proponía la v5)")),
      lectura(3, 3, detalle(3, 3, "notas_credito")),
      // Otro archivo de facturas agregado al cargue 1: el mismo cargue.
      lectura(4, 4, detalle(4, 4, "facturas")),
      // Sin cargue en firme.
      lectura(5, 5, detalle(5, 4, "notas_credito")),
    ];
    const cargado = contenidoCargadoPorVersion(ING, [V4, V3], archivos, lecturas);
    expect(cargado.get(40)).toEqual([{ id: "facturas", cargues: 2 }]);
    expect(cargado.get(30)).toEqual([{ id: "notas_credito", cargues: 1 }]);
  });
  it("ordena del más usado al menos usado", () => {
    const archivos = [archivo(1, 1), archivo(2, 2), archivo(3, 3)];
    const lecturas = [lectura(1, 1, detalle(1, 4, "notas_credito")), lectura(2, 2, detalle(2, 4, "facturas")), lectura(3, 3, detalle(3, 4, "facturas"))];
    const cargado = contenidoCargadoPorVersion(ING, [V4], archivos, lecturas).get(40)!;
    expect(cargado).toEqual([{ id: "facturas", cargues: 2 }, { id: "notas_credito", cargues: 1 }]);
    expect(descripcionContenido(ING, { declarado: null, cargado })).toEqual({
      texto: "hasta ahora: solo facturas (2 cargues) y solo notas crédito (un cargue)", declarado: false,
    });
  });
});

it("no hereda lo de una versión borrada que tenía el mismo número, ni lo de otro aplicativo", () => {
  const archivos = [archivo(1, 1)];
  const lecturas = [lectura(1, 1, detalle(1, 4, "facturas"))];
  expect(contenidoCargadoPorVersion(ING, [{ ...V4, creadoEn: dia(2) }], archivos, lecturas).size).toBe(0);
  expect(contenidoCargadoPorVersion(ING, [{ ...V4, erpNombre: "SIIGO" }], archivos, lecturas).size).toBe(0);
});

describe("lo que se muestra junto a la versión", () => {
  it("un contenido guardado que el módulo no reconoce cuenta como sin declarar", () => {
    expect(contenidoVersionVm(AFI, { declarado: "facturas", cargado: [] })).toEqual({ declarado: null, texto: null });
    expect(contenidoVersionVm(AFI, { declarado: "costo", cargado: [] })).toEqual({ declarado: "costo", texto: "Solo costo" });
  });
  it("manda lo declarado; si no, lo cargado; si no, nada", () => {
    const cargado = [{ id: "notas_credito", cargues: 1 }];
    expect(descripcionContenido(ING, { declarado: "facturas", cargado })).toEqual({ texto: "Solo facturas", declarado: true });
    expect(descripcionContenido(ING, { declarado: null, cargado })?.texto).toBe("hasta ahora: solo notas crédito (un cargue)");
    expect(descripcionContenido(ING, { declarado: null, cargado: [] })).toBeNull();
    expect(descripcionContenido(CAR, { declarado: "facturas", cargado })).toBeNull();
  });
});

describe("respuesta distinta de lo declarado", () => {
  it("avisa solo si la versión lo declara y la respuesta es otra", () => {
    expect(avisoContenidoDistinto(ING, { version: 3, declarado: "notas_credito" }, "facturas"))
      .toMatch(/^La versión 3 está declarada para solo notas crédito y respondiste solo facturas\./);
    expect(avisoContenidoDistinto(ING, { version: 3, declarado: "facturas" }, "facturas")).toBeNull();
    expect(avisoContenidoDistinto(ING, { version: 3, declarado: null }, "facturas")).toBeNull();
    expect(avisoContenidoDistinto(ING, { version: 3, declarado: "facturas" }, null)).toBeNull();
  });
  it("queda en la auditoría sin confundir lo que se cargó", () => {
    const extra = detalleAuditoriaContenidoDistinto(ING, "notas_credito", "facturas");
    expect(extra).toBe(" · la versión está declarada para solo notas crédito");
    expect(contenidoDeLectura(ING, detalle(1, 4, "facturas") + extra)).toBe("facturas");
    expect(detalleAuditoriaContenidoDistinto(ING, "facturas", "facturas")).toBe("");
    expect(detalleAuditoriaContenidoDistinto(ING, null, "facturas")).toBe("");
  });
});
