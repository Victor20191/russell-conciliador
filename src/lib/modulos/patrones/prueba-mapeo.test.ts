import { describe, expect, it } from "vitest";
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { motivosPorCampo } from "../extraccion/diagnostico-mapeo";
import { preguntasCargaDeModulo, respuestasCargaDeFormulario } from "../mapeo-de-carga";
import { camposRespuestasPrueba, conPropuestas, RESPUESTAS_PRUEBA_INICIALES, sinResponderDelArchivo, type RespuestasPrueba } from "../respuestas-carga-prueba";
import { probarMapeo, type OpcionesPruebaMapeo } from "./prueba-mapeo";

const CAR = descriptorModulo("CAR")!;
const AFI = descriptorModulo("AFI")!;
const INV = descriptorModulo("INV")!;
const ING = descriptorModulo("ING")!;
const NOM = descriptorModulo("NOM")!;
const AHORA = new Date("2026-12-19T15:00:00Z");

const hoja = (filas: CeldaCruda[][]): GridHoja => ({ nombre: "Hoja1", filas });
const probar = (
  descriptor: typeof CAR,
  filas: CeldaCruda[][],
  spec: Omit<SpecModulo, "hoja" | "filaEncabezado" | "primeraFilaDatos"> & Partial<SpecModulo>,
  { responde, ...opciones }: Partial<OpcionesPruebaMapeo> & { responde?: Partial<RespuestasPrueba> } = {},
) => {
  // Como el panel del editor: las respuestas viajan en el formulario y las lee el lector de la carga.
  const mapeo: SpecModulo = { hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2, ...spec };
  const campos = camposRespuestasPrueba(preguntasCargaDeModulo(descriptor), mapeo, { ...RESPUESTAS_PRUEBA_INICIALES, ...responde });
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return probarMapeo(descriptor, [hoja(filas)], mapeo, {
    carga: { respuestas: respuestasCargaDeFormulario(fd), conPatron: true }, proponer: responde == null, ahora: AHORA, ...opciones,
  });
};
const comprobacion = (r: ReturnType<typeof probar>, id: string) => r.diagnostico.comprobaciones.find((c) => c.id === id);

// Veinte facturas de cinco clientes: columnas con datos variados, como un archivo real.
const FACTURAS: CeldaCruda[][] = Array.from({ length: 20 }, (_, i) => [
  900_100_200 + (i % 5) * 1_111, `Cliente ${"ABCDE"[i % 5]} SAS`, `FE-${1001 + i}`, `2026-0${(i % 8) + 1}-15`, `2026-0${(i % 8) + 2}-15`, 10_000 * (i + 1),
]);
const TOTAL = 2_100_000;
const CARTERA: CeldaCruda[][] = [["NIT", "Cliente", "Factura", "Fecha", "Vencimiento", "Saldo"], ...FACTURAS];
const SPEC_CAR: SpecModulo = {
  hoja: "Hoja1", filaEncabezado: 1, primeraFilaDatos: 2,
  columnas: { nit: 1, nombre: 2, documento: 3, fecha: 4, vencimiento: 5, total: 6 },
  clasificadorModo: "global", tipoFormato: "documento",
};

describe("probarMapeo: el veredicto", () => {
  it("con un total que coincide y los campos bien: listo, y dice cuánto leyó", () => {
    const r = probar(CAR, [...CARTERA, ["Total general", null, null, null, null, TOTAL]], SPEC_CAR);
    expect(r.diagnostico).toMatchObject({ veredicto: "listo", total: TOTAL, filas: 20 });
    expect(comprobacion(r, "total_archivo")?.nivel).toBe("bien");
    expect(r.propuestas.total).toMatchObject({ celda: "F22", importe: TOTAL });
    expect(r.impedimentos).toEqual([]);
  });
  it("sin nada con qué comparar: por confirmar, nunca listo", () => {
    const r = probar(CAR, CARTERA, SPEC_CAR);
    expect(r.diagnostico.veredicto).toBe("confirmar");
    expect(comprobacion(r, "sin_total")?.detalle).toContain("$ 2.100.000 en 20 filas");
  });
  it("si el total del archivo es otro: falta, y lo señala en el valor", () => {
    const r = probar(CAR, [...CARTERA, ["Total general", null, null, null, null, TOTAL + 500_000]], SPEC_CAR);
    expect(r.diagnostico.veredicto).toBe("falta");
    expect(comprobacion(r, "total_archivo")).toMatchObject({ nivel: "corregir", campo: "total" });
    expect(comprobacion(r, "total_archivo")?.detalle).toContain("−$ 500.000 de diferencia");
  });
  it("el total puede cuadrar con los campos mal: los señala y propone su columna", () => {
    const r = probar(CAR, [...CARTERA, ["Total general", null, null, null, null, TOTAL]], { ...SPEC_CAR, columnas: { ...SPEC_CAR.columnas, nit: 2, vencimiento: 1 } });
    expect(comprobacion(r, "total_archivo")?.nivel).toBe("bien");
    expect(r.diagnostico.veredicto).toBe("falta");
    const motivos = motivosPorCampo(r.diagnostico);
    expect(motivos.nit[0]).toMatchObject({ nivel: "corregir", columna: 1 });
    expect(motivos.vencimiento[0]).toMatchObject({ nivel: "corregir", columna: 5 });
    expect(motivos.documento).toBeUndefined();
  });
  it("con una columna obligatoria sin mapear no hay lectura, pero sí dice cuál parece", () => {
    const r = probar(CAR, CARTERA, { ...SPEC_CAR, columnas: { ...SPEC_CAR.columnas, nit: 0 } });
    expect(r.diagnostico).toMatchObject({ veredicto: "falta", total: 0, filas: 0 });
    expect(motivosPorCampo(r.diagnostico).nit[0].columna).toBe(1);
  });
  it("las filas con valor por encima de la primera fila de datos no se pierden en silencio", () => {
    // Un bloque contiguo lo recupera el motor solo; separado por una fila en blanco, hay que decirlo.
    const contiguas = probar(CAR, CARTERA, { ...SPEC_CAR, primeraFilaDatos: 4 });
    expect(contiguas.diagnostico).toMatchObject({ total: TOTAL, filas: 20 });
    const separadas = probar(CAR, [...CARTERA.slice(0, 3), [null, null, null, null, null, null], ...CARTERA.slice(3)], { ...SPEC_CAR, primeraFilaDatos: 5 });
    expect(comprobacion(separadas, "filas_arriba")).toMatchObject({ nivel: "corregir" });
    expect(comprobacion(separadas, "filas_arriba")?.detalle).toContain("2 filas con valor quedan por encima");
  });
});

describe("probarMapeo: lo que busca en el archivo", () => {
  const CON_PIE: CeldaCruda[][] = [...CARTERA, ["Total general", null, null, null, null, TOTAL], ["Fin del reporte de cartera", null, "X-1", null, null, 45]];

  it("el pie de página que quedó sumando después del total", () => {
    const r = probar(CAR, CON_PIE, SPEC_CAR);
    expect(r.propuestas.pie).toEqual({ celda: "A23", texto: "Fin del reporte de cartera" });
    expect(r.diagnostico).toMatchObject({ veredicto: "listo", total: TOTAL });
    // Si ya hay respuestas no lo cambia: dice qué celda trae el total y que la lectura suma otra cosa.
    const sin = probar(CAR, CON_PIE, SPEC_CAR, { proponer: false });
    expect(sin.diagnostico).toMatchObject({ veredicto: "confirmar", total: TOTAL + 45 });
    expect(comprobacion(sin, "sin_total")?.detalle).toContain("La celda F22 trae $ 2.100.000 y la lectura suma $ 2.100.045");
    // Con la celda indicada, la diferencia señala desde qué fila sobra.
    const indicada = probar(CAR, CON_PIE, SPEC_CAR, { responde: { total: "si", celdaTotal: "F22" } });
    expect(indicada.diagnostico.veredicto).toBe("falta");
    expect(comprobacion(indicada, "total_archivo")?.detalle).toContain("desde la 23");
  });
  it("un total encima de los datos, sin rótulo", () => {
    const filas: CeldaCruda[][] = [[null, null, null, null, null, TOTAL], ...CARTERA];
    const r = probar(CAR, filas, { ...SPEC_CAR, filaEncabezado: 2, primeraFilaDatos: 3 });
    expect(r.propuestas.total?.celda).toBe("F1");
    expect(r.diagnostico.veredicto).toBe("listo");
  });
  it("con respuestas del administrador no propone: lo dice para que lo indique", () => {
    const r = probar(CAR, [...CARTERA, [null, null, null, null, TOTAL, null]], SPEC_CAR, { proponer: false });
    expect(r.propuestas).toEqual({});
    expect(r.diagnostico.veredicto).toBe("confirmar");
    expect(comprobacion(r, "sin_total")?.detalle).toContain("La celda E22 trae $ 2.100.000");
  });
  it("un archivo leído a medias nunca queda listo ni se le busca el total", () => {
    const muchas = Array.from({ length: 30_050 }, (_, i): CeldaCruda[] => [900_100_200 + (i % 50), `Cliente ${i % 50} SAS`, `FE-${i}`, "2026-01-15", "2026-02-15", 1_000]);
    const filas = [CARTERA[0], ...muchas, ["Total general", null, null, null, null, 30_050_000] as CeldaCruda[]];
    const r = probar(CAR, filas, SPEC_CAR);
    expect(r.recorte).toMatchObject({ filasLeidas: 30_000 });
    expect(r.propuestas).toEqual({});
    expect(comprobacion(r, "recorte")?.nivel).toBe("confirmar");
    expect(r.diagnostico.veredicto).not.toBe("listo");
    const completa = probar(CAR, filas, SPEC_CAR, { archivoCompleto: true });
    expect(completa.recorte).toBeNull();
    expect(completa.diagnostico.total).toBe(30_050_000);
    expect(comprobacion(completa, "total_archivo")?.nivel).toBe("bien");
  }, 60_000);
});

describe("probarMapeo: los controles de cada módulo", () => {
  it("Activos fijos: costo − depreciación = neto, y la norma del costo", () => {
    const titulos = ["Cuenta", "Placa", "Descripción", "Costo PCGA", "Depreciación acumulada PCGA", "Costo neto PCGA", "Costo NIIF"];
    const filas: CeldaCruda[][] = [titulos, ...Array.from({ length: 12 }, (_, i): CeldaCruda[] => ["15240501", `A-${i + 1}`, `Equipo número ${i + 1}`, 1_000_000 + i * 10_000, 200_000 + i * 1_000, 800_000 + i * 9_000, 1_500_000 + i * 10_000])];
    const spec = { columnas: { grupo: 1, placa: 2, descripcion: 3, costo: 4, depreciacion: 5, valorNeto: 6 }, clasificadorModo: "columna" as const };
    const r = probar(AFI, filas, spec);
    expect(comprobacion(r, "neto_activos")?.nivel).toBe("bien");
    expect(comprobacion(r, "norma_costo")).toMatchObject({ nivel: "confirmar", columna: 7 });
    expect(r.diagnostico.depreciacion).toBe(2_466_000);
    // Con la columna equivocada de neto, la cuenta no da.
    const mal = probar(AFI, filas, { ...spec, columnas: { ...spec.columnas, valorNeto: 7 } });
    expect(comprobacion(mal, "neto_activos")).toMatchObject({ nivel: "corregir", campo: "valorNeto" });
  });
  it("Inventarios: cantidad × unitario = total", () => {
    const filas: CeldaCruda[][] = [["Tipo", "Referencia", "Descripción", "Cantidad", "Costo unitario", "Valor total"], ...Array.from({ length: 12 }, (_, i): CeldaCruda[] => [i % 2 ? "Materia prima" : "Producto terminado", `REF-${100 + i}`, `Producto ${i}`, i + 2, 5_000, (i + 2) * 5_000])];
    const spec = { columnas: { tipo: 1, referencia: 2, descripcion: 3, cantidad: 4, valorUnitario: 5, valorTotal: 6 }, clasificadorModo: "columna" as const };
    expect(comprobacion(probar(INV, filas, spec), "cantidad_unitario")?.nivel).toBe("bien");
    const otras = filas.map((f, i) => (i === 0 ? f : [...f.slice(0, 4), 9_000, f[5]]));
    expect(comprobacion(probar(INV, otras, spec), "cantidad_unitario")).toMatchObject({ nivel: "corregir", campo: "valorUnitario" });
  });
  it("Ingresos: la columna que ya trae el IVA se corrige por la base", () => {
    const filas: CeldaCruda[][] = [["Concepto", "Factura", "Cliente", "Subtotal", "IVA", "Neto"], ...Array.from({ length: 12 }, (_, i): CeldaCruda[] => ["Ventas nacionales", `FE-${i}`, `Cliente ${i}`, 100_000 * (i + 1), 19_000 * (i + 1), 119_000 * (i + 1)])];
    const columnas = { concepto: 1, documento: 2, tercero: 3 };
    const mal = probar(ING, filas, { columnas: { ...columnas, valor: 6 }, clasificadorModo: "columna", valorSinImpuestos: true } as never);
    expect(comprobacion(mal, "con_iva")).toMatchObject({ nivel: "corregir", columna: 4 });
    expect(comprobacion(probar(ING, filas, { columnas: { ...columnas, valor: 4 }, clasificadorModo: "columna" }), "con_iva")?.nivel).toBe("bien");
  });
  it("Nómina: propone el último mes y leer con él da lo mismo que volver a leer", () => {
    const filas: CeldaCruda[][] = [["Código", "Concepto", "Cédula", "Empleado", "Periodo", "Valor"], ...Array.from({ length: 12 }, (_, i): CeldaCruda[] => [`${i % 3 + 1}`, ["Sueldo", "Bonificación", "Auxilio"][i % 3], 1_144_000_100 + i, `Empleado ${"ABCDEFGHIJKL"[i]} Ruiz`, `2025${String(i + 1).padStart(2, "0")}`, 100_000 + i])];
    const spec = { columnas: { codigo: 1, concepto: 2, cedula: 3, empleado: 4, periodo: 5, valor: 6 }, clasificadorModo: "columna" as const };
    const r = probar(NOM, filas, spec);
    expect(r.propuestas.mes).toBe("2025-12");
    expect(r.corte).toEqual({ mes: "2025-12", origen: "las filas del archivo" });
    const declarado = probar(NOM, filas, spec, { responde: { mes: "2025-12" } });
    expect(r.filas).toEqual(declarado.filas);
    expect(r.diagnostico.total).toBe(declarado.diagnostico.total);
    // De dos años no propone: con el último mes, las del año anterior quedarían por fuera.
    const dosAnios = filas.map((f, i) => (i === 1 ? [...f.slice(0, 4), "202412", f[5]] : f));
    expect(probar(NOM, dosAnios, spec).propuestas.mes).toBeUndefined();
  });
});

describe("las respuestas encontradas en el panel", () => {
  it("se ven como respuestas, pero siguen sin responder hasta que alguien las toque", () => {
    expect(sinResponderDelArchivo(RESPUESTAS_PRUEBA_INICIALES)).toBe(true);
    expect(sinResponderDelArchivo({ ...RESPUESTAS_PRUEBA_INICIALES, contenido: "facturas" })).toBe(true);
    const vistas = conPropuestas(RESPUESTAS_PRUEBA_INICIALES, { total: { celda: "M160", texto: "10", fila: 160, importe: 10 }, pie: { celda: "A25", texto: "pie" }, mes: "2025-12" });
    expect(vistas).toMatchObject({ total: "si", celdaTotal: "M160", celdaPie: "A25", mes: "2025-12" });
    expect(sinResponderDelArchivo(vistas)).toBe(false);
  });
});
