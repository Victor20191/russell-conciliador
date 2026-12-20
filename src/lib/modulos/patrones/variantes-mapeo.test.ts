import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo, type DescriptorModulo } from "../descriptores";
import { convieneProbarVariantes } from "../extraccion/diagnostico-mapeo";
import type { SpecModulo } from "../extraccion/esquema";
import { preguntasCargaDeModulo, respuestasCargaDeFormulario } from "../mapeo-de-carga";
import { camposRespuestasPrueba, RESPUESTAS_PRUEBA_INICIALES } from "../respuestas-carga-prueba";
import { explicarDiferencia } from "./explicar-diferencia";
import { motivoDeDescarte, probarVariantesMapeo, type EntradaVariantesMapeo } from "./variantes-mapeo";
import { vistaVariantesMapeo } from "./variantes-mapeo-vista";

const CAR = descriptorModulo("CAR")!;
const AFI = descriptorModulo("AFI")!;
const NOM = descriptorModulo("NOM")!;

const hoja = (filas: CeldaCruda[][], nombre = "Hoja1"): GridHoja => ({ nombre, filas });
const buscar = (descriptor: DescriptorModulo, hojas: GridHoja[], spec: SpecModulo, opciones: Partial<EntradaVariantesMapeo> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(camposRespuestasPrueba(preguntasCargaDeModulo(descriptor), spec, RESPUESTAS_PRUEBA_INICIALES))) fd.set(k, v);
  return probarVariantesMapeo({
    descriptor, hojas, spec, carga: { respuestas: respuestasCargaDeFormulario(fd), conPatron: true }, proponer: true, ceder: async () => {}, ...opciones,
  });
};

// Veinte facturas de cinco clientes, con el valor original y lo que falta por cobrar.
const ENCABEZADO = ["NIT", "Cliente", "Factura", "Fecha", "Vencimiento", "Importe factura", "Saldo"];
const FACTURAS: CeldaCruda[][] = Array.from({ length: 20 }, (_, i) => [
  900_100_200 + (i % 5) * 1_111, `Cliente ${"ABCDE"[i % 5]} SAS`, `FE-${1001 + i}`, `2026-0${(i % 8) + 1}-15`, `2026-0${(i % 8) + 2}-15`, 25_000 * (i + 1), 10_000 * (i + 1),
]);
const SALDO = 2_100_000;
const CARTERA: CeldaCruda[][] = [ENCABEZADO, ...FACTURAS, ["Total general", null, null, null, null, null, SALDO]];
const SPEC: SpecModulo = {
  hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2,
  columnas: { nit: 1, nombre: 2, documento: 3, fecha: 4, vencimiento: 5, total: 7 },
  clasificadorModo: "global", tipoFormato: "documento",
};
const conColumnas = (columnas: Record<string, number>): SpecModulo => ({ ...SPEC, columnas: { ...SPEC.columnas, ...columnas } });

describe("probarVariantesMapeo", () => {
  it("con el mapeo bueno no propone nada, ni hace falta buscar", async () => {
    const r = await buscar(CAR, [hoja(CARTERA)], SPEC);
    expect(r.actual.diagnostico).toMatchObject({ veredicto: "listo", total: SALDO });
    expect(convieneProbarVariantes(r.actual.diagnostico)).toBe(false);
    expect(r.variantes).toEqual([]);
  });

  it("encuentra la columna del valor que coincide con el total del archivo", async () => {
    const r = await buscar(CAR, [hoja(CARTERA)], conColumnas({ total: 6 }));
    expect(convieneProbarVariantes(r.actual.diagnostico)).toBe(true);
    expect(r.variantes).toHaveLength(1);
    expect(r.variantes[0].spec.columnas.total).toBe(7);
    expect(r.variantes[0].diagnostico).toMatchObject({ veredicto: "listo", total: SALDO, filas: 20 });
  });

  it("corrige juntos los campos que señala la prueba", async () => {
    const r = await buscar(CAR, [hoja(CARTERA)], conColumnas({ nit: 2, vencimiento: 1 }));
    expect(r.variantes[0].spec.columnas).toMatchObject({ nit: 1, vencimiento: 5 });
    expect(r.variantes[0].diagnostico.veredicto).toBe("listo");
  });

  it("busca en otra hoja cuando la elegida no es el auxiliar", async () => {
    const resumen = hoja([["Cuenta", "Concepto", "Valor"], ["130505", "Saldo contable", SALDO], ["130505", "Saldo del módulo", SALDO], ["", "Diferencia", 0]], "Resumen");
    const r = await buscar(CAR, [resumen, hoja(CARTERA, "Cartera ")], { ...SPEC, hoja: "Resumen", columnas: { ...SPEC.columnas, nit: 1, nombre: 2, documento: 0, fecha: 0, vencimiento: 0, total: 3 } });
    expect(r.variantes[0].hoja?.nombre).toBe("Cartera ");
    expect(r.variantes[0].diagnostico).toMatchObject({ veredicto: "listo", total: SALDO });
  });

  it("encuentra el NIT aunque ningún título lo nombre", async () => {
    const filas = CARTERA.map((f, i) => (i === 0 ? ["TR", ...f.slice(1)] : f));
    const r = await buscar(CAR, [hoja(filas)], conColumnas({ nit: 0 }));
    expect(r.variantes[0].spec.columnas.nit).toBe(1);
    expect(r.variantes[0].diagnostico.total).toBe(SALDO);
  });

  it("no propone una columna que dice ser otra cosa, aunque sume lo mismo", async () => {
    const filas = CARTERA.map((f, i) => (i === 0 ? [...f.slice(0, 6), "Créditos"] : f));
    const r = await buscar(CAR, [hoja(filas)], conColumnas({ total: 6 }));
    expect(r.variantes).toEqual([]);
  });

  it("respeta el cupo de lecturas y avisa que no alcanzó", async () => {
    const r = await buscar(CAR, [hoja(CARTERA)], conColumnas({ total: 6 }), { maxLecturas: 2 });
    expect(r).toMatchObject({ lecturas: 2, agotada: true });
  });

  it("se detiene al acabarse el tiempo", async () => {
    let reloj = 0;
    const r = await buscar(CAR, [hoja(CARTERA)], conColumnas({ total: 6 }), { limiteMs: 10, ahora: () => (reloj += 8) });
    expect(r.agotada).toBe(true);
    expect(r.lecturas).toBeLessThan(5);
  });

  it("cambia juntos el costo, la depreciación y el neto cuando vienen en dos normas", async () => {
    const activos: CeldaCruda[][] = [
      ["Grupo", "Código", "Activo", "Costo PCGA", "Depreciación PCGA", "Neto PCGA", "Costo NIIF", "Depreciación NIIF", "Neto NIIF"],
      ...Array.from({ length: 12 }, (_, i): CeldaCruda[] => {
        const pcga = 1_000_000 + i * 37_000;
        const niif = 900_000 + i * 29_000;
        return [i < 6 ? "152405" : "152805", `AF${100 + i}`, `Equipo ${"ABCDEFGHIJKL"[i]}`, pcga, 250_000 + i * 1_000, pcga - 250_000 - i * 1_000, niif, 300_000 + i * 900, niif - 300_000 - i * 900];
      }),
    ];
    const spec: SpecModulo = { hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { grupo: 1, codigo: 2, descripcion: 3, costo: 4, depreciacion: 5, valorNeto: 6 } };
    const r = await buscar(AFI, [hoja(activos)], spec);
    expect(r.variantes[0].spec.columnas).toMatchObject({ costo: 7, depreciacion: 8, valorNeto: 9 });
  });
});

describe("motivoDeDescarte", () => {
  const leer = async (spec: SpecModulo, filas = CARTERA) => (await buscar(CAR, [hoja(filas)], spec, { maxLecturas: 1 })).actual;

  it("acepta la lectura buena", async () => {
    expect(motivoDeDescarte(CAR, await leer(conColumnas({ total: 6 })), await leer(SPEC))).toBeNull();
  });

  it("descarta la que cuadra porque dejó de leer filas", async () => {
    const aMedias: CeldaCruda[][] = CARTERA.map((f, i) => (i > 10 ? [...f.slice(0, 5), null, f[6]] : f));
    const buena = await leer(SPEC, aMedias);
    const corta = await leer(conColumnas({ total: 6 }), aMedias);
    expect(corta.diagnostico.filas).toBeLessThan(buena.diagnostico.filas);
    expect(motivoDeDescarte(CAR, buena, corta)).toBe("pierde filas");
  });

  it("descarta la que no tiene nada que la respalde", async () => {
    const sinTotal = CARTERA.slice(0, -1);
    expect(motivoDeDescarte(CAR, await leer(conColumnas({ total: 6 }), sinTotal), await leer(SPEC, sinTotal))).toBe("nada la respalda");
  });

  it("descarta la que suma un balance: sus filas se anulan", async () => {
    const anulada: CeldaCruda[][] = [ENCABEZADO, ...FACTURAS.map((f, i) => [...f.slice(0, 6), i % 2 ? -50_000 : 50_000])];
    expect(motivoDeDescarte(CAR, await leer(conColumnas({ total: 6 }), anulada), await leer(SPEC, anulada))).toBe("suma cero");
  });
});

describe("vistaVariantesMapeo", () => {
  it("cuenta lo que cambia con los rótulos de la pantalla, y las cifras antes y después", async () => {
    const vista = vistaVariantesMapeo(CAR, await buscar(CAR, [hoja(CARTERA)], conColumnas({ total: 6, vencimiento: 1 })), 1.2);
    expect(vista.actual.veredicto).toBe("falta");
    const [v] = vista.variantes;
    expect(v).toMatchObject({ veredicto: "listo", filas: 20, total: SALDO, cambiaHoja: false, hoja: "Hoja1" });
    expect(v.cambios).toEqual(expect.arrayContaining([expect.stringContaining("G «Saldo» (antes F «Importe factura»)"), expect.stringContaining("E «Vencimiento» (antes A «NIT»)")]));
    expect(v.coincide.length).toBeGreaterThan(0);
    expect(vista.explicacion).toBeNull();
  });

  it("nombra también las respuestas del mapeo que cambian", async () => {
    const r = await buscar(CAR, [hoja(CARTERA)], { ...conColumnas({ total: 6 }), clasificadorModo: undefined, tipoFormato: undefined });
    const cambios = vistaVariantesMapeo(CAR, r, 0).variantes[0].cambios.join(" | ");
    expect(cambios).toContain("«Un único clasificador para todo el archivo»");
    expect(cambios).toContain("Tipo de formato: «Por documento» (antes sin elegir)");
  });

  it("de otra hoja solo dice cuál es: todo su mapeo es nuevo", async () => {
    const resumen = hoja([["Cuenta", "Concepto", "Valor"], ["130505", "Saldo contable", SALDO], ["130505", "Saldo del módulo", SALDO], ["", "Diferencia", 0]], "Resumen");
    const r = await buscar(CAR, [resumen, hoja(CARTERA, "Cartera ")], { ...SPEC, hoja: "Resumen", columnas: { ...SPEC.columnas, nit: 1, nombre: 2, documento: 0, fecha: 0, vencimiento: 0, total: 3 } });
    const [v] = vistaVariantesMapeo(CAR, r, 0).variantes;
    expect(v).toMatchObject({ cambiaHoja: true, hoja: "Cartera ", spec: { hoja: "Cartera " } });
    expect(v.cambios).toEqual(["Leer la hoja «Cartera» con las columnas que el sistema reconoce en ella"]);
  });

  it("si el mapeo de ahora no lee nada, explica la lectura que más se acerca", async () => {
    const filas = [ENCABEZADO, ...FACTURAS, [900_777_888, "Anticipo por aplicar", "RC-9", "2026-05-15", "2026-06-15", 777_777, 777_777], ["Total general", null, null, null, null, null, SALDO]];
    const r = await buscar(CAR, [hoja(filas)], { ...SPEC, clasificadorModo: undefined });
    expect(r.actual.diagnostico.filas).toBe(0);
    expect(r.variantes).toEqual([]);
    const explicacion = vistaVariantesMapeo(CAR, r, 0).explicacion;
    expect(explicacion?.causa).toBe("lectura");
    expect(explicacion?.hallazgos[0]).toContain("$ 2.877.777 en 21 filas, con: ");
    expect(explicacion?.hallazgos[0]).toContain("«Un único clasificador para todo el archivo»");
    expect(explicacion?.hallazgos[1]).toContain("fila 22 («Anticipo por aplicar»)");
  });

  it("sin variantes siempre explica algo", async () => {
    const r = await buscar(CAR, [hoja(CARTERA.slice(0, -1))], SPEC);
    expect(r.variantes).toEqual([]);
    expect(vistaVariantesMapeo(CAR, r, 0).explicacion?.hallazgos.length).toBeGreaterThan(0);
  });
});

describe("explicarDiferencia", () => {
  const explicar = async (filas: CeldaCruda[][], spec = SPEC, descriptor = CAR) =>
    explicarDiferencia(descriptor, (await buscar(descriptor, [hoja(filas)], spec, { maxLecturas: 1 })).actual);
  const conTotal = (total: number, ...extra: CeldaCruda[][]): CeldaCruda[][] => [ENCABEZADO, ...FACTURAS, ...extra, ["Total general", null, null, null, null, null, total]];

  it("sin nada que corregir no explica", async () => {
    expect(await explicar(CARTERA)).toBeNull();
  });

  it("nombra la única fila cuyo importe es la diferencia", async () => {
    const e = await explicar(conTotal(SALDO, [900_777_888, "Anticipo por aplicar", "RC-9", "2026-05-15", "2026-06-15", 777_777, 777_777]));
    expect(e?.causa).toBe("lectura");
    expect(e?.hallazgos[0]).toContain("fila 22 («Anticipo por aplicar»)");
  });

  it("reconoce las notas crédito que vienen en positivo", async () => {
    const notas: CeldaCruda[][] = [33_100, 41_700, 12_900].map((v, i) => [900_100_200, "Cliente A SAS", `Nota crédito ${i + 1}`, "2026-05-15", "2026-06-15", v, v]);
    const e = await explicar(conTotal(SALDO - 87_700, ...notas));
    expect(e?.hallazgos[0]).toContain("3 filas vienen en positivo ($ 87.700)");
  });

  it("dice que el total solo es el del último listado de la hoja", async () => {
    const otras: CeldaCruda[][] = [51_300, 62_900, 70_100].map((v, i) => [900_555_111, "Cliente Z SAS", `AJ-${i + 1}`, "2026-05-15", "2026-06-15", v, v]);
    const e = await explicar(conTotal(184_300, ...otras));
    expect(e?.hallazgos[0]).toContain("solo suma las filas 22 a 24");
    expect(e?.hallazgos[0]).toContain("más de un listado");
  });

  it("si nada la explica, no culpa al archivo", async () => {
    const e = await explicar(conTotal(SALDO + 123_457));
    expect(e).toMatchObject({ causa: "sin_resolver" });
    expect(e?.hallazgos[0]).toContain("No corresponde a una fila ni a una columna");
  });

  it("sin el NIT mapeado dice en qué columna parece venir, o que hay que pedirlo", async () => {
    const sinTitulo = CARTERA.map((f, i) => (i === 0 ? ["TR", ...f.slice(1)] : f));
    expect(await explicar(sinTitulo, conColumnas({ nit: 0 }))).toMatchObject({ causa: "lectura", hallazgos: [expect.stringContaining("A «TR»")] });
    const sinNit = CARTERA.map((f, i) => (i === 0 ? ["Zona", ...f.slice(1)] : ["Norte", ...f.slice(1)]));
    expect(await explicar(sinNit, conColumnas({ nit: 0 }))).toMatchObject({ causa: "archivo", hallazgos: [expect.stringContaining("pide el auxiliar con el NIT")] });
  });

  it("nómina con cada concepto en su columna: ningún mapeo la lee", async () => {
    const conceptos = ["Sueldo básico", "Auxilio de transporte", "Horas extras", "Salud", "Pensión", "Prima", "Cesantías", "Vacaciones"];
    const filas: CeldaCruda[][] = [
      ["Cédula", "Empleado", ...conceptos],
      ...Array.from({ length: 15 }, (_, i): CeldaCruda[] => [43_100_200 + i * 1_317, `Empleado ${"ABCDEFGHIJKLMNO"[i]}`, ...conceptos.map((_c, j) => 100_000 * (j + 1) + i * 1_370)]),
    ];
    const e = await explicar(filas, { hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { cedula: 1, nombre: 2, concepto: 3, valor: 4 } }, NOM);
    expect(e?.causa).toBe("archivo");
    expect(e?.hallazgos[0]).toContain("renglón por concepto");
  });
});
