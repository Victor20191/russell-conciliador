import { describe, expect, it } from "vitest";
import { armarMapa, mapaBalance, mapaBorradorBalance, mapaBorradorModulo, mapaCargueModulo, pasoActual, pasoCatalogoConceptosNomina, type EntradaMapaBalance, type EntradaMapaModulo } from "./mapa";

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

  it("Cartera y CxP: los terceros con obligaciones de más de 360 días sin marca también detienen en marcas", () => {
    const solo = mapaCargueModulo({ ...base, obligacionesAntiguasPendientes: 1, motivoNoCerrable: "Faltan marcas" });
    expect(pasoActual(solo)).toMatchObject({ clave: "marcas", detalle: "1 tercero con obligaciones de más de 360 días sin marca." });
    const todo = mapaCargueModulo({ ...base, marcasPendientes: 2, obligacionesAntiguasPendientes: 3, alertasPendientes: 1, motivoNoCerrable: "Faltan marcas" });
    expect(pasoActual(todo)).toMatchObject({
      clave: "marcas",
      detalle: "2 diferencias sin marca, 3 terceros con obligaciones de más de 360 días sin marca y 1 alerta por atender.",
    });
  });

  it("habilitado y luego en firme", () => {
    expect(pasoActual(mapaCargueModulo(base))?.clave).toBe("cerrado");
    expect(mapaCargueModulo({ ...base, cruceCalculado: false, enFirme: true }).every((p) => p.estado === "hecho")).toBe(true);
  });
});

describe("Nómina: catálogo de conceptos en paralelo", () => {
  it("sin catálogo: pendiente, recuerda que es opcional y ofrece cargarlo con el cliente elegido", () => {
    const p = pasoCatalogoConceptosNomina({ clienteId: 69, agruparPor: "codigo", porDimension: {} });
    expect(p).toMatchObject({
      hecho: false,
      titular: "Este cliente NO tiene cargado un catálogo de conceptos de nómina.",
      enlace: { href: "/config/conceptos-nomina?cliente=69", texto: "Cargar catálogo" },
    });
    expect(p.detalle).toContain("opcional");
  });

  it("con catálogo por la llave del archivo: cumplido, con el total de conceptos", () => {
    const p = pasoCatalogoConceptosNomina({ clienteId: 7, agruparPor: "codigo", porDimension: { codigo: 52, concepto: 1 } });
    expect(p).toMatchObject({ hecho: true, titular: "Este cliente ya tiene cargado un catálogo de conceptos de nómina: 53 conceptos.", enlace: { texto: "Ver catálogo" } });
  });

  it("agrupado por la cuenta del cliente: dice que el archivo no necesita el catálogo", () => {
    const sin = pasoCatalogoConceptosNomina({ clienteId: 7, agruparPor: "cuenta", porDimension: {} });
    expect(sin).toMatchObject({ hecho: false, titular: "Este cliente NO tiene cargado un catálogo de conceptos de nómina.", enlace: { texto: "Cargar catálogo" } });
    expect(sin.detalle).toContain("no necesita el catálogo");
    const otro = pasoCatalogoConceptosNomina({ clienteId: 7, agruparPor: "cuenta", porDimension: { codigo: 52 } });
    expect(otro).toMatchObject({ hecho: false, titular: "Este cliente tiene un catálogo de conceptos de nómina (52 conceptos).", enlace: { texto: "Ver catálogo" } });
    expect(pasoCatalogoConceptosNomina({ clienteId: 7, agruparPor: "cuenta", porDimension: { cuenta: 3 } }).hecho).toBe(true);
  });

  it("con catálogo solo por otra llave: no cuenta, y dice por qué", () => {
    const p = pasoCatalogoConceptosNomina({ clienteId: 7, agruparPor: "concepto", porDimension: { codigo: 1 } });
    expect(p.hecho).toBe(false);
    expect(p.titular).toBe("Este cliente tiene un catálogo de conceptos de nómina (1 concepto), pero ninguno por «Nombre del concepto».");
  });
});
