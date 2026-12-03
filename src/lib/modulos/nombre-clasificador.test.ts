import { describe, expect, it } from "vitest";
import {
  grupoSinNombreDe,
  gruposNombrables,
  nombreFinalAgrupador,
  nombreParecido,
  normalizarNombreClasificador,
  opcionesNombreClasificador,
  prefijoDeLectura,
  type LecturaAgrupador,
} from "./nombre-clasificador";

describe("nombre del agrupador del borrador", () => {
  it("los grupos que nombra el sistema: sin clasificador y GLOBAL", () => {
    expect(grupoSinNombreDe(null)).toBe("sin_clasificar");
    expect(grupoSinNombreDe("   ")).toBe("sin_clasificar");
    expect(grupoSinNombreDe("GLOBAL")).toBe("global");
    expect(grupoSinNombreDe("130505")).toBeNull();
    expect(grupoSinNombreDe("Global")).toBeNull(); // solo el nombre exacto que pone el modo global
  });

  it("acepta letras y números, limpia espacios y rechaza vacío, largo y el nombre reservado", () => {
    expect(normalizarNombreClasificador("  Cartera   USD ")).toEqual({ ok: true, nombre: "Cartera USD" });
    expect(normalizarNombreClasificador("130510")).toEqual({ ok: true, nombre: "130510" });
    expect(normalizarNombreClasificador("  ")).toMatchObject({ ok: false });
    expect(normalizarNombreClasificador("x".repeat(81))).toMatchObject({ ok: false });
    expect(normalizarNombreClasificador("(Sin Clasificar)")).toMatchObject({ ok: false });
  });

  it("ofrece primero los nombres del cargue destino, luego los de la memoria, sin repetir", () => {
    const opciones = opcionesNombreClasificador({
      destino: { version: 3, nombres: ["USD", null, "  "] },
      memoria: [
        { nombre: "USD", cuentas: ["130510"] },
        { nombre: "COP", cuentas: ["130505", "130505"] },
        { nombre: "(sin clasificar)", cuentas: ["130505"] },
        { nombre: "GLOBAL", cuentas: [] },
      ],
      delBorrador: [null, "COP"],
    });
    expect(opciones).toEqual([
      { nombre: "USD", detalle: "ya en la v3 · se junta con esas filas · usado antes · R-130510", enDestino: true },
      { nombre: "COP", detalle: "usado antes · R-130505 · en este borrador", enDestino: false },
      { nombre: "GLOBAL", detalle: "usado antes", enDestino: false },
    ]);
  });

  it("avisa cuando lo escrito difiere de una opción solo en mayúsculas, tildes o espacios", () => {
    const opciones = [{ nombre: "Mercancía" }, { nombre: "USD" }];
    expect(nombreParecido("MERCANCIA", opciones)).toBe("Mercancía");
    expect(nombreParecido("Mercancía", opciones)).toBeNull();
    expect(nombreParecido("EUR", opciones)).toBeNull();
  });
});

describe("agrupador único de Ingresos", () => {
  const unico = (contenido: LecturaAgrupador["contenido"]): LecturaAgrupador => ({ unico: true, contenido });

  it("reconoce el nombre sugerido de cada tipo; el mixto solo lleva GLOBAL, sin prefijo", () => {
    expect(grupoSinNombreDe("Facturas · GLOBAL", unico("facturas"))).toBe("global");
    expect(grupoSinNombreDe("Notas crédito · GLOBAL", unico("notas_credito"))).toBe("global");
    expect(grupoSinNombreDe("Devoluciones", unico("devoluciones"))).toBe("global"); // leído antes
    expect(grupoSinNombreDe("Facturas · GLOBAL", unico("mixto"))).toBeNull();
    expect(prefijoDeLectura(unico("mixto"))).toBeNull();
    expect(prefijoDeLectura({ unico: false, contenido: "facturas" })).toBeNull();
    expect(prefijoDeLectura({ unico: false, contenido: "notas_credito" })).toBe("notas_credito");
  });

  it("se puede nombrar siempre, también después de nombrado; con columna solo lo que nombró el sistema", () => {
    const grupo = (clasificador: string | null) => ({ clasificador, filas: 3, total: 10 });
    expect(gruposNombrables([grupo("Facturas · GLOBAL")], unico("facturas"))).toMatchObject([{ actual: "Facturas · GLOBAL", grupo: "global", sugerido: true }]);
    expect(gruposNombrables([grupo("Facturas · NACIONALES")], unico("facturas"))).toMatchObject([{ sugerido: false }]);
    expect(gruposNombrables([grupo("BODEGA NORTE")], unico(null))).toMatchObject([{ sugerido: false }]);
    const columna: LecturaAgrupador = { unico: false, contenido: "notas_credito" };
    expect(gruposNombrables([grupo("Notas crédito · EV"), grupo("Notas crédito"), grupo(null)], columna).map((g) => [g.etiqueta, g.grupo]))
      .toEqual([["Notas crédito", "sin_clasificar"], ["(sin clasificar)", "sin_clasificar"]]);
    // Repartido a mano en muchos: solo los que siguen con el nombre del sistema.
    const muchos = ["A", "B", "C", "D", "E", "GLOBAL"].map(grupo);
    expect(gruposNombrables(muchos, unico(null)).map((g) => g.etiqueta)).toEqual(["GLOBAL"]);
  });

  it("el nombre conserva el prefijo, sin repetirlo", () => {
    expect(nombreFinalAgrupador(" NACIONALES ", "facturas", [])).toBe("Facturas · NACIONALES");
    expect(nombreFinalAgrupador("Facturas nacionales", "facturas", [])).toBe("Facturas nacionales");
    expect(nombreFinalAgrupador("GLOBAL", "notas_credito", ["GLOBAL"])).toBe("Notas crédito · GLOBAL");
    expect(nombreFinalAgrupador("VENTAS", "facturas", ["VENTAS"])).toBe("VENTAS"); // se junta con lo que ya usa
    expect(nombreFinalAgrupador("Notas crédito · X", "facturas", ["Notas crédito · X"])).toBe("Facturas · Notas crédito · X");
    expect(nombreFinalAgrupador("BODEGA", null, [])).toBe("BODEGA");
  });

  it("solo ofrece nombres del mismo tipo y no el actual", () => {
    const ofrecidos = (prefijo: "facturas" | "notas_credito") => opcionesNombreClasificador({
      destino: { version: 2, nombres: ["Facturas", "Notas crédito · GLOBAL", "Devoluciones · DVM"] },
      memoria: [{ nombre: "GLOBAL", cuentas: ["410505"] }],
      delBorrador: ["Facturas · GLOBAL"],
      prefijo, excluir: ["Facturas · GLOBAL"],
    }).map((o) => o.nombre);
    expect(ofrecidos("facturas")).toEqual(["Facturas", "GLOBAL"]);
    expect(ofrecidos("notas_credito")).toEqual(["Notas crédito · GLOBAL"]);
  });
});
