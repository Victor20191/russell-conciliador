import { describe, expect, it } from "vitest";
import { armarMapa, mapaBalance, mapaBorradorBalance, mapaBorradorModulo, mapaCargueModulo, pasoActual, type EntradaMapaBalance, type EntradaMapaModulo } from "./mapa";
import { estadoCatalogoNomina } from "@/lib/modulos/nomina/estado-catalogo";

const estados = (m: { clave: string; estado: string }[]) => Object.fromEntries(m.map((p) => [p.clave, p.estado]));

describe("armarMapa", () => {
  it("el primer paso sin cumplir es el actual y los demás quedan pendientes", () => {
    const m = armarMapa([
      { clave: "a", titulo: "A", hecho: true },
      { clave: "b", titulo: "B", hecho: false, detalle: " falta algo " },
      { clave: "c", titulo: "C", hecho: true },
      { clave: "d", titulo: "D", hecho: false },
    ]);
    expect(estados(m)).toEqual({ a: "hecho", b: "actual", c: "hecho", d: "pendiente" });
    expect(pasoActual(m)).toMatchObject({ clave: "b", detalle: "falta algo" });
  });

  it("sin pasos pendientes no hay paso actual", () => {
    expect(pasoActual(armarMapa([{ clave: "a", titulo: "A", hecho: true }]))).toBeNull();
  });
});

describe("mapa de Balance", () => {
  const base: EntradaMapaBalance = { sinMapeo: 0, alertasPendientes: 0, mensajePrevalidador: null, mensajeCierre: null, cerrado: false };

  it("en el borrador el paso actual es el cargue, con lo que falta", () => {
    const m = mapaBorradorBalance({ motivoNoCargable: "Confirma el período del balance" });
    expect(pasoActual(m)).toMatchObject({ clave: "cargue", detalle: "Confirma el período del balance" });
    expect(m[0].estado).toBe("hecho");
    expect(pasoActual(mapaBorradorBalance({ motivoNoCargable: null }))?.detalle).toMatch(/Cargar balance/);
  });

  it("con cuentas sin homologar se detiene en el mapeo", () => {
    const m = mapaBalance({ ...base, sinMapeo: 3, mensajePrevalidador: "Prevalidador bloqueado", mensajeCierre: "Prevalidador bloqueado" });
    expect(pasoActual(m)).toMatchObject({ clave: "mapeo", detalle: "3 cuentas sin homologar al plan estándar." });
    expect(estados(m)).toMatchObject({ alertas: "hecho", prevalidador: "pendiente", habilitado: "pendiente", cerrado: "pendiente" });
  });

  it("con todo cumplido queda habilitado y el paso actual es cerrar", () => {
    const m = mapaBalance(base);
    expect(pasoActual(m)?.clave).toBe("cerrado");
    expect(estados(m).habilitado).toBe("hecho");
  });

  it("habilitado para cierre muestra el bloqueo que no es de los pasos anteriores", () => {
    const m = mapaBalance({ ...base, mensajeCierre: "Los saldos finales difieren de otro balance del corte." });
    expect(pasoActual(m)).toMatchObject({ clave: "habilitado", detalle: "Los saldos finales difieren de otro balance del corte." });
  });

  it("cerrado: todos los pasos cumplidos", () => {
    const m = mapaBalance({ ...base, sinMapeo: 2, mensajeCierre: "x", cerrado: true });
    expect(m.every((p) => p.estado === "hecho")).toBe(true);
  });
});

describe("mapa de Módulos", () => {
  const base: EntradaMapaModulo = {
    sinCuenta: 0, multiAsignado: 0, cruceCalculado: true, motivoSinCruce: null,
    marcasPendientes: 0, alertasPendientes: 0, motivoNoCerrable: null, enFirme: false,
  };

  it("en el borrador el paso actual es el cargue", () => {
    const m = mapaBorradorModulo();
    expect(estados(m)).toMatchObject({ patron: "hecho", borrador: "hecho", cargue: "actual", cuentas: "pendiente" });
  });

  it("con conceptos sin cuenta se detiene en la asignación", () => {
    const m = mapaCargueModulo({ ...base, sinCuenta: 1, multiAsignado: 2, motivoNoCerrable: "Hay diferencias sin marca" });
    expect(pasoActual(m)).toMatchObject({ clave: "cuentas", detalle: "1 concepto sin cuenta y 2 conceptos con más de una cuenta." });
  });

  it("sin balance cerrado se detiene en el cruce y no da por atendidas las marcas", () => {
    const motivo = "No hay un balance cerrado del mes.";
    const m = mapaCargueModulo({ ...base, cruceCalculado: false, motivoSinCruce: motivo, motivoNoCerrable: motivo });
    expect(pasoActual(m)).toMatchObject({ clave: "cruce", detalle: motivo });
    expect(estados(m)).toMatchObject({ marcas: "pendiente", habilitado: "pendiente" });
  });

  it("con diferencias y alertas pendientes se detiene en marcas", () => {
    const m = mapaCargueModulo({ ...base, marcasPendientes: 2, alertasPendientes: 1, motivoNoCerrable: "Faltan marcas" });
    expect(pasoActual(m)).toMatchObject({ clave: "marcas", detalle: "2 diferencias sin marca y 1 alerta por atender." });
  });

  it("habilitado y luego en firme", () => {
    expect(pasoActual(mapaCargueModulo(base))?.clave).toBe("cerrado");
    expect(mapaCargueModulo({ ...base, cruceCalculado: false, enFirme: true }).every((p) => p.estado === "hecho")).toBe(true);
  });
});

describe("Nómina: el catálogo de conceptos es el paso 1", () => {
  const estado = (p: Partial<Parameters<typeof estadoCatalogoNomina>[0]> = {}) => estadoCatalogoNomina({
    clienteId: 69, agruparPor: "codigo", cobertura: { enCatalogo: 0, total: 343 }, totalCatalogo: 0, minimo: 80, declaraciones: [], fechaISO: "2026-12-03", ...p,
  });
  const pendiente = {
    id: 1, justificacion: "x", estado: "pendiente" as const, declaradoPor: null, declaradoPorId: null, declaradoEn: "2026-12-03T00:00:00Z",
    resueltoPor: null, resueltoEn: null, notaResolucion: null, vigenteDesde: null, vigenteHasta: null,
  };

  it("sin catálogo queda en falta y no detiene a los demás", () => {
    const m = mapaBorradorModulo({ catalogo: estado() });
    expect(m[0]).toMatchObject({ clave: "catalogo", estado: "falta" });
    expect(m).toHaveLength(9);
    expect(pasoActual(m)?.clave).toBe("cargue");
  });

  it("por aprobar queda en espera; completo, cumplido", () => {
    expect(mapaBorradorModulo({ catalogo: estado({ declaraciones: [pendiente] }) })[0].estado).toBe("espera");
    expect(mapaBorradorModulo({ catalogo: estado({ totalCatalogo: 343, cobertura: { enCatalogo: 343, total: 343 } }) })[0].estado).toBe("hecho");
  });

  it("en firme conserva su estado real; los demás módulos no lo tienen", () => {
    const base = { sinCuenta: 0, multiAsignado: 0, cruceCalculado: true, motivoSinCruce: null, marcasPendientes: 0, alertasPendientes: 0, motivoNoCerrable: null, enFirme: true };
    expect(mapaCargueModulo({ ...base, catalogo: estado() }).map((p) => p.estado)).toEqual(["falta", ...Array(8).fill("hecho")]);
    expect(mapaCargueModulo(base)).toHaveLength(8);
  });
});
