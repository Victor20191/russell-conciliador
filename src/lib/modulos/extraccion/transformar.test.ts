import { describe, it, expect } from "vitest";
import { MODULOS_IMPORT } from "../descriptores";
import { transformarModulo } from "./transformar";
import { invalidarValorAmbiguoIngresos, sugerirSpec, rolesRequeridosFaltantes } from "./sugerir";
import { controlSubtotales } from "../subtotales";
import { esImputable, type FilaStagingModulo } from "../promocion";
import type { GridHoja, CeldaCruda } from "@/lib/balance/extraccion/ingesta";
import type { SpecModulo } from "./esquema";

const INV = MODULOS_IMPORT.INV;
const hoja = (filas: CeldaCruda[][], negrita?: boolean[][]): GridHoja => ({ nombre: "Inventario", filas, negrita });

// Spec directo (columnas A..F) para probar el transform sin depender del sugeridor.
const SPEC: SpecModulo = {
  hoja: "Inventario",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { tipo: 1, referencia: 2, descripcion: 3, cantidad: 4, valorUnitario: 5, valorTotal: 6 },
};
const ENC: CeldaCruda[] = ["Tipo", "Referencia", "Descripción", "Cantidad", "Vr unit", "Vr total"];

describe("transformarModulo (INV)", () => {
  it("mapea columnas, promueve clasificador+valor y deja lo propio en datos", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["Materia prima", "REF-1", "Tornillo", 10, 100, 1000]]));
    expect(r.filas).toHaveLength(1);
    expect(r.filas[0]).toMatchObject({ clasificador: "Materia prima", valor: 1000, tipoFila: "movimiento" });
    expect(r.filas[0].datos).toMatchObject({ referencia: "REF-1", descripcion: "Tornillo", cantidad: 10, valorUnitario: 100 });
    expect(r.filasLeidas).toBe(1);
  });

  it("DERIVA valorTotal = cantidad × valorUnitario cuando falta", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["Producto terminado", "REF-2", "Mesa", 2, 5000, null]]));
    expect(r.filas[0].valor).toBe(10000);
    expect(r.filas[0].datos.valorTotal).toBe(10000);
    expect(r.excepciones).toHaveLength(0);
  });

  it("conserva el cero explícito del total de inventario y sólo informa la diferencia", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["Producto terminado", "REF-2", "Mesa", 2, 10, 0]]));
    expect(r.filas[0].valor).toBe(0);
    expect(r.filas[0].datos.valorTotal).toBe(0);
    expect(r.excepciones).toEqual([{ filaNum: 2, mensaje: "valorTotal (0) ≠ cantidad×valorUnitario (20)" }]);
  });

  it("no reemplaza un costo unitario explícito en cero al calcular el cociente", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["Producto terminado", "REF-2", "Mesa", 2, 0, 20]]));
    expect(r.filas[0].datos.valorUnitario).toBe(0);
    expect(r.filas[0].valor).toBe(20);
  });

  it("DERIVA valorUnitario = valorTotal ÷ cantidad cuando falta el unitario", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["A", "R", "D", 100000, null, 37612287.42]]));
    expect(r.filas[0].datos.valorUnitario).toBeCloseTo(376.12, 2);
    expect(r.filas[0].valor).toBe(37612287.42); // el total no se toca
  });

  it("no divide por cero al derivar el unitario", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["A", "R", "D", 0, null, 5000]]));
    expect(r.filas[0].datos.valorUnitario).toBeNull();
  });

  it("AVISA si el archivo trae valorTotal y no concuerda con cantidad×unit (no lo pisa)", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["A", "R", "D", 2, 100, 999]])); // 2×100=200 ≠ 999
    expect(r.filas[0].valor).toBe(999);
    expect(r.excepciones).toHaveLength(1);
    expect(r.excepciones[0].mensaje).toMatch(/valorTotal/);
  });

  it("en INV la negrita entra como MOVIMIENTO OMITIDO (rescatable), nunca como agrupadora", () => {
    // (Sin rótulo de total ni suma de bloque: si lo tuviera, pasaría a `total` — ver
    // «subtotales del archivo» más abajo.)
    const filas = [ENC, ["Materia prima", "NEG-1", "", 0, 0, 5000], ["A", "R", "D", 1, 10, 10]];
    const negrita = [[], [true, true, true, true, true, true], [false, false, false, false, false, false]];
    const r = transformarModulo(INV, SPEC, hoja(filas, negrita));
    const subtotal = r.filas.find((f) => f.datos.referencia === "NEG-1");
    expect(subtotal?.tipoFila).toBe("movimiento");
    expect(subtotal?.omitida).toBe(true);
    // La fila normal no se toca: sin marca de omisión.
    expect(r.filas.find((f) => f.datos.referencia === "R")?.omitida).toBeUndefined();
    // Sigue fuera del valor y fuera del conteo de leídas.
    expect(r.filasExcluidas).toBe(1);
    expect(r.filasLeidas).toBe(1);
  });

  it("un módulo SIN negritaComoOmitida mantiene la marca de agrupadora", () => {
    const descriptorRigido = { ...INV, negritaComoOmitida: undefined };
    const filas = [ENC, ["Materia prima", "SUBTOTAL", "", 0, 0, 5000], ["A", "R", "D", 1, 10, 10]];
    const negrita = [[], [true, true, true, true, true, true], [false, false, false, false, false, false]];
    const r = transformarModulo(descriptorRigido, SPEC, hoja(filas, negrita));
    const subtotal = r.filas.find((f) => f.datos.referencia === "SUBTOTAL");
    expect(subtotal?.tipoFila).toBe("agrupadora");
    expect(subtotal?.omitida).toBeUndefined();
    expect(r.filasExcluidas).toBe(1);
  });

  it("salta filas vacías", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, [null, null, null, null, null, null], ["A", "R", "D", 1, 10, 10]]));
    expect(r.filas).toHaveLength(1);
  });

  it("ARRASTRA el clasificador agrupado (celda combinada tipo SAP) cuando el spec lo pide", () => {
    // El «tipo» aparece una sola vez al inicio del bloque; las filas de abajo lo traen vacío.
    const filas: CeldaCruda[][] = [
      ENC,
      ["1405", "REF-1", "Ítem A", 1, 10, 100],
      [null, "REF-2", "Ítem B", 1, 10, 200],
      [null, "REF-3", "Ítem C", 1, 10, 300],
      ["1430", "REF-4", "Ítem D", 1, 10, 400],
      [null, "REF-5", "Ítem E", 1, 10, 500],
    ];
    const spec: SpecModulo = { ...SPEC, arrastrarClasificador: true };
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas.map((f) => f.clasificador)).toEqual(["1405", "1405", "1405", "1430", "1430"]);
    // El detalle (datos) también refleja el valor heredado, no null.
    expect(r.filas[1].datos.tipo).toBe("1405");
  });

  it("ARRASTRAR: SIEMBRA el clasificador cuando la cuenta del primer bloque quedó por encima de primeraFilaDatos", () => {
    // El encabezado ("Tipo") está en la fila 1, la cuenta real "14059805" aparece UNA vez en
    // la fila 2, pero el spec (mal detectado) fija primeraFilaDatos en la fila 4. Las filas 2
    // y 3 (cuenta real + su vecina con la columna de cuenta vacía) son datos reales del mismo
    // bloque de arrastre: con la Parte A (recuperación del inicio efectivo) ya NO se pierden
    // —se cargan igual que las de abajo— así que el seed ya no hace falta para ESTE caso
    // (el bucle principal las procesa directo); se mantiene como red de seguridad para cuando
    // la recuperación no alcanza la fila con la cuenta (ver el otro test del seed).
    const filas: CeldaCruda[][] = [
      ENC, // fila 1 (índice 0): encabezado — la col 1 es "Tipo"
      ["14059805", "REF-0", "Ítem 0", 1, 10, 100], // fila 2 (índice 1): la cuenta real
      [null, "REF-1", "Ítem 1", 1, 10, 100], // fila 3 (índice 2): misma cuenta arrastrada
      [null, "REF-2", "Ítem 2", 1, 10, 200], // fila 4 (índice 3): primeraFilaDatos (mal detectada)
      [null, "REF-3", "Ítem 3", 1, 10, 300],
      ["14059900", "REF-4", "Ítem 4", 1, 10, 400], // reaparece el clasificador: arrastre normal
    ];
    const spec: SpecModulo = { ...SPEC, clasificadorModo: "arrastrar", primeraFilaDatos: 4 };
    const r = transformarModulo(INV, spec, hoja(filas));
    // Las 5 filas de datos (2..6) se cargan TODAS ahora; antes las filas 2 y 3 se perdían en silencio.
    expect(r.filas.map((f) => f.filaNum)).toEqual([2, 3, 4, 5, 6]);
    expect(r.filas.map((f) => f.clasificador)).toEqual(["14059805", "14059805", "14059805", "14059805", "14059900"]);
    expect(r.filas[0].datos.tipo).toBe("14059805");
    expect(r.filasOmitidasArriba).toBe(0);
  });

  it("ARRASTRAR con siembra: el bloque que SÍ trae clasificador en la primera fila de datos no cambia", () => {
    const filas: CeldaCruda[][] = [
      ENC,
      ["1405", "REF-1", "Ítem A", 1, 10, 100],
      [null, "REF-2", "Ítem B", 1, 10, 200],
    ];
    const spec: SpecModulo = { ...SPEC, clasificadorModo: "arrastrar", primeraFilaDatos: 2 };
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas.map((f) => f.clasificador)).toEqual(["1405", "1405"]);
  });

  it("ARRASTRAR: la salvaguarda NO siembra con la etiqueta del encabezado (sin cuenta real arriba)", () => {
    // Por encima de primeraFilaDatos solo está el encabezado ("Tipo", que matchea el rol
    // "tipo" del descriptor INV vía sinónimo). No hay ninguna cuenta real que sembrar.
    const filas: CeldaCruda[][] = [
      ENC, // fila 1 (índice 0): encabezado
      [null, "REF-1", "Ítem 1", 1, 10, 100], // fila 2 (índice 1): primeraFilaDatos, clasificador vacío
      [null, "REF-2", "Ítem 2", 1, 10, 200],
    ];
    const spec: SpecModulo = { ...SPEC, clasificadorModo: "arrastrar", primeraFilaDatos: 2 };
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas.map((f) => f.clasificador)).toEqual([null, null]);
  });

  it("SIN arrastrar, las filas con clasificador vacío quedan en null", () => {
    const filas: CeldaCruda[][] = [ENC, ["1405", "REF-1", "A", 1, 10, 100], [null, "REF-2", "B", 1, 10, 200]];
    const r = transformarModulo(INV, SPEC, hoja(filas));
    expect(r.filas.map((f) => f.clasificador)).toEqual(["1405", null]);
  });

  it("modo GLOBAL: todo el archivo cae en un único clasificador (sin columna de tipo)", () => {
    const spec: SpecModulo = { ...SPEC, columnas: { ...SPEC.columnas, tipo: 0 }, clasificadorModo: "global" };
    const filas: CeldaCruda[][] = [ENC, ["", "REF-1", "A", 1, 10, 100], ["", "REF-2", "B", 2, 10, 200]];
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas.map((f) => f.clasificador)).toEqual(["GLOBAL", "GLOBAL"]);
    expect(r.filas.every((f) => f.datos.tipo === "GLOBAL")).toBe(true);
  });

  it("PARTE A — recupera las filas de datos líderes cuando primeraFilaDatos quedó demasiado abajo", () => {
    // Caso real: el encabezado trae "Cuenta LM" (col 1), la cuenta real "14059805" aparece
    // UNA vez en la fila 2 y las 5 filas siguientes la heredan (arrastre), pero el spec (mal
    // detectado / heredado de un perfil) fija primeraFilaDatos en la fila 8 — deja las 6
    // filas de datos reales fuera del bucle. Deben recuperarse todas, sin perder ninguna.
    const filas: CeldaCruda[][] = [
      ENC, // fila 1 (índice 0): encabezado
      ["14059805", "4MBC", "Item 4MBC", 1, 37612287, 37612287], // fila 2: cuenta real
      [null, "DIISOPROPIL", "Item DIISOPROPIL", 1, 4500000, 4500000], // fila 3
      [null, "DIBUTIL", "Item DIBUTIL", 1, 5400000, 5400000], // fila 4
      [null, "COPOLIMEROS", "Item COPOLIMEROS", 1, 33400000, 33400000], // fila 5
      [null, "ACLOXA1", "Item ACLOXA1", 1, 2300000, 2300000], // fila 6
      [null, "ACLOXA2", "Item ACLOXA2", 1, 2300000, 2300000], // fila 7
      ["14059900", "REF-X", "Item X", 1, 10, 10], // fila 8: primeraFilaDatos (mal detectada)
    ];
    const spec: SpecModulo = { ...SPEC, clasificadorModo: "arrastrar", primeraFilaDatos: 8 };
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas).toHaveLength(7); // las 6 filas líderes + la que ya estaba en primeraFilaDatos
    expect(r.filas.slice(0, 6).every((f) => f.clasificador === "14059805")).toBe(true);
    expect(r.filas.map((f) => f.filaNum)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(r.filas[6].clasificador).toBe("14059900");
    expect(r.filasOmitidasArriba).toBe(0); // no quedó nada real por encima: recuperación completa
  });

  it("PARTE A — no-op cuando primeraFilaDatos ya es correcto (la fila anterior es el encabezado)", () => {
    const r = transformarModulo(INV, SPEC, hoja([ENC, ["Materia prima", "REF-1", "Tornillo", 10, 100, 1000]]));
    expect(r.filas).toHaveLength(1); // no arrastra filas de más
    expect(r.filas[0].filaNum).toBe(2);
    expect(r.filasOmitidasArriba).toBe(0);
  });

  it("PARTE B — reconciliación: avisa si queda una fila con valor separada del bloque por encima del inicio", () => {
    const filas: CeldaCruda[][] = [
      ENC, // fila 1 (índice 0): encabezado — valor no numérico, no cuenta como dato
      ["9999", "REF-SEP", "Item separado", 1, 50000, 50000], // fila 2: dato real, pero AISLADO
      [null, null, null, null, null, null], // fila 3: blanco — corta la recuperación contigua
      ["1405", "REF-1", "Item A", 1, 10, 100], // fila 4: primeraFilaDatos
    ];
    const spec: SpecModulo = { ...SPEC, primeraFilaDatos: 4 };
    const r = transformarModulo(INV, spec, hoja(filas));
    expect(r.filas).toHaveLength(1); // la Parte A no la arrastra (el blanco corta la contigüidad)
    expect(r.filasOmitidasArriba).toBe(1);
    expect(r.omitidasMuestra).toEqual([{ filaNum: 2, valor: 50000 }]);
  });

  it("modo SECCIÓN: el tipo va en renglones de encabezado (misma columna que el código)", () => {
    // Columna A = tipo Y referencia; el encabezado de sección tiene la Descripción vacía.
    // "Gran total" se descarta y no fija sección; IEMPAQUE clasifica a sus ítems.
    const spec: SpecModulo = {
      hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2,
      columnas: { tipo: 1, referencia: 1, descripcion: 2, cantidad: 5, valorUnitario: 4, valorTotal: 3 },
      clasificadorModo: "seccion", seccionColumnaVaciaRol: "descripcion",
    };
    const filas: CeldaCruda[][] = [
      ["Item", "Desc", "Costo total", "Costo uni", "Existencia"],
      ["Gran total", null, 18043376373.25, null, 19157300],
      ["IEMPAQUE", null, 76804996, null, 1162500],
      ["0000126", "ADHESIVO CAJA", 1072500, 390, 2750],
      ["0000016", "CAJ INDI VAMENGOC", 3785612.21, 257.05, 14727],
      ["PLASTICOS", null, 5000000, null, 100],
      ["0000200", "BOLSA X 100", 5000000, 500, 10000],
    ];
    const r = transformarModulo(INV, spec, hoja(filas));
    const items = r.filas.filter((f) => f.tipoFila === "movimiento");
    expect(items.map((f) => ({ ref: f.datos.referencia, tipo: f.clasificador, valor: f.valor }))).toEqual([
      { ref: "0000126", tipo: "IEMPAQUE", valor: 1072500 },
      { ref: "0000016", tipo: "IEMPAQUE", valor: 3785612.21 },
      { ref: "0000200", tipo: "PLASTICOS", valor: 5000000 },
    ]);
    // Los encabezados de sección y el Gran total no cuentan como ítems.
    expect(items).toHaveLength(3);
    // El «Gran total» ya no se descarta en silencio: queda como fila `total` (control).
    expect(r.filas.find((f) => f.filaNum === 2)).toMatchObject({ tipoFila: "total", motivo: expect.stringMatching(/^gran_total:/) });
  });

  it("modo SECCIÓN: un renglón «Total <sección>» al pie del bloque queda como subtotal de esa sección", () => {
    const spec: SpecModulo = {
      hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2,
      columnas: { tipo: 1, referencia: 1, descripcion: 2, cantidad: 5, valorUnitario: 4, valorTotal: 3 },
      clasificadorModo: "seccion", seccionColumnaVaciaRol: "descripcion",
    };
    const filas: CeldaCruda[][] = [
      ["Item", "Desc", "Costo total", "Costo uni", "Existencia"],
      ["IEMPAQUE", null, null, null, null],
      ["0000126", "ADHESIVO CAJA", 1000, 390, 2750],
      ["0000016", "CAJ INDI", 2000, 257.05, 14727],
      ["Total IEMPAQUE", null, 3000, null, null],
      ["PLASTICOS", null, null, null, null],
      ["0000200", "BOLSA X 100", 5000, 500, 10000],
    ];
    const r = transformarModulo(INV, spec, hoja(filas));
    const total = r.filas.find((f) => f.filaNum === 5);
    expect(total).toMatchObject({ tipoFila: "total", clasificador: "IEMPAQUE", valor: 3000, motivo: "subtotal:rotulo,aritmetica" });
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.clasificador)).toEqual(["IEMPAQUE", "IEMPAQUE", "PLASTICOS"]);
  });
});

describe("transformarModulo · subtotales del archivo", () => {
  const filasConSubtotales: CeldaCruda[][] = [
    ENC,
    ["Materia prima", "R1", "Tornillo", 1, 100, 100],
    ["Materia prima", "R2", "Tuerca", 1, 200, 200],
    ["Total Materia prima", null, null, null, null, 300],
    ["Producto terminado", "R3", "Mesa", 1, 50, 50],
    ["Producto terminado", "R4", "Silla", 1, 70, 70],
    ["Total Producto terminado", null, null, null, null, 120],
    ["Gran total", null, null, null, null, 420],
  ];

  it("subtotales ROTULADOS por tipo → `total` con el clasificador del grupo y motivo; no cuentan como leídas", () => {
    const r = transformarModulo(INV, SPEC, hoja(filasConSubtotales));
    const totales = r.filas.filter((f) => f.tipoFila === "total");
    expect(totales.map((f) => [f.filaNum, f.clasificador, f.motivo])).toEqual([
      [4, "Materia prima", "subtotal:rotulo,sin_detalle,aritmetica"],
      [7, "Producto terminado", "subtotal:rotulo,sin_detalle,aritmetica"],
      [8, null, "gran_total:rotulo,sin_detalle"],
    ]);
    expect(totales[0].datos.tipo).toBe("Materia prima");
    expect(totales.every((f) => f.omitida === undefined)).toBe(true);
    expect(r.filasLeidas).toBe(4);
    expect(r.filasExcluidas).toBe(3);
  });

  it("CSV sin negrita ni rótulo: la fila sin referencia que suma el bloque es subtotal", () => {
    const filas: CeldaCruda[][] = [
      ENC,
      ["A", "R1", "x", 1, 100, 100],
      ["A", "R2", "y", 1, 250, 250],
      ["A", null, null, null, null, 350],
      ["B", "R3", "z", 1, 10, 10],
    ];
    const r = transformarModulo(INV, SPEC, hoja(filas));
    expect(r.filas[2]).toMatchObject({ tipoFila: "total", clasificador: "A", motivo: "subtotal:sin_detalle,aritmetica" });
  });

  it("negrita + subtotal → `total` (no OMITIDA), para que entre al control", () => {
    const filas: CeldaCruda[][] = [ENC, ["A", "R1", "x", 1, 100, 100], ["A", "R2", "y", 1, 250, 250], ["Total A", null, null, null, null, 350]];
    const negrita = [[], [false, false, false, false, false, false], [false, false, false, false, false, false], [true, true, true, true, true, true]];
    const r = transformarModulo(INV, SPEC, hoja(filas, negrita));
    expect(r.filas[2]).toMatchObject({ tipoFila: "total", motivo: "subtotal:rotulo,sin_detalle,negrita,aritmetica" });
    expect(r.filas[2].omitida).toBeUndefined();
  });

  it("spec.subtotales = «nunca» desactiva la detección (vuelve al comportamiento anterior)", () => {
    const r = transformarModulo(INV, { ...SPEC, subtotales: "nunca" }, hoja(filasConSubtotales));
    expect(r.filas.every((f) => f.tipoFila === "movimiento")).toBe(true);
    expect(r.filasLeidas).toBe(7);
  });

  it("spec.subtotales = «rotulo» ignora el subtotal sin rótulo", () => {
    const filas: CeldaCruda[][] = [ENC, ["A", "R1", "x", 1, 100, 100], ["A", "R2", "y", 1, 250, 250], ["A", null, null, null, null, 350]];
    const r = transformarModulo(INV, { ...SPEC, subtotales: "rotulo" }, hoja(filas));
    expect(r.filas[2].tipoFila).toBe("movimiento");
  });
});

describe("sugerirSpec (INV)", () => {
  it("detecta el encabezado (aunque haya un título arriba) y mapea por etiqueta", () => {
    const h = hoja([
      ["Reporte de inventario a marzo 2026"],
      ["Tipo", "Referencia", "Descripción", "Cantidad", "Valor unitario", "Valor total"],
      ["A", "R", "D", 1, 10, 10],
    ]);
    const spec = sugerirSpec(INV, h);
    expect(spec.filaEncabezado).toBe(2);
    expect(spec.primeraFilaDatos).toBe(3);
    expect(spec.columnas).toMatchObject({ tipo: 1, referencia: 2, descripcion: 3, cantidad: 4, valorUnitario: 5, valorTotal: 6 });
    expect(rolesRequeridosFaltantes(INV, spec)).toEqual([]);
  });

  it("reconoce sinónimos y distingue «valor unitario» de «valor total»", () => {
    const h = hoja([["Clase", "SKU", "Nombre", "Cant", "Vr unitario", "Vr total"], ["A", "R", "D", 1, 10, 10]]);
    const spec = sugerirSpec(INV, h);
    expect(spec.columnas).toMatchObject({ tipo: 1, referencia: 2, descripcion: 3, cantidad: 4, valorUnitario: 5, valorTotal: 6 });
  });

  it("con «Valor» ambiguo lo asigna a valorTotal (exacto gana al fragmento)", () => {
    const h = hoja([["Tipo", "Referencia", "Valor"], ["A", "R", 10]]);
    const spec = sugerirSpec(INV, h);
    expect(spec.columnas.valorTotal).toBe(3);
    expect(spec.columnas.valorUnitario).toBe(0);
  });

  it("«COSTO» a secas es el valor TOTAL, no el unitario (empate: gana el rol requerido)", () => {
    // Caso real de los inventarios: el archivo trae CANTIDAD y COSTO, donde COSTO ya es el
    // costo de la línea. «costo» es fragmento tanto de «costo unitario» como de «costo total»,
    // así que ambos roles puntúan igual; si gana el unitario, el valor total se DERIVA como
    // cantidad × unitario y el módulo queda multiplicado por la cantidad.
    const h = hoja([["Categoria", "Referencia", "Cantidad", "Costo"], ["1", "R-1", 23, 5_349_020.53]]);
    const spec = sugerirSpec(INV, h);
    expect(spec.columnas.valorTotal).toBe(4);
    expect(spec.columnas.valorUnitario).toBe(0);
    expect(transformarModulo(INV, spec, h).filas[0].valor).toBe(5_349_020.53);
  });

  it("con AMBAS columnas explícitas cada una va a su rol (el desempate no las toca)", () => {
    const h = hoja([["Tipo", "Referencia", "Cantidad", "Costo unitario", "Costo total"], ["A", "R", 2, 5, 10]]);
    expect(sugerirSpec(INV, h).columnas).toMatchObject({ valorUnitario: 4, valorTotal: 5 });
  });

  it("no sugiere ni transforma el rol histórico tercero/proveedor", () => {
    const h = hoja([
      ["Tipo", "Referencia", "Valor total", "Proveedor"],
      ["Materia prima", "R-1", 100, "900123456 ACME"],
    ]);
    const sugerido = sugerirSpec(INV, h);
    expect(sugerido.columnas).not.toHaveProperty("tercero");

    const legado: SpecModulo = {
      ...sugerido,
      columnas: { ...sugerido.columnas, tercero: 4 },
    };
    const transformado = transformarModulo(INV, legado, h);
    expect(transformado.filas[0]?.datos).not.toHaveProperty("tercero");
  });
});

describe("sugerirSpec (ING)", () => {
  const ING = MODULOS_IMPORT.ING;

  it.each(["Total", "Valor total", "Total factura", "Importe total"])(
    "no sugiere automáticamente el encabezado ambiguo «%s» como ingreso neto",
    (encabezado) => {
      const spec = sugerirSpec(ING, hoja([
        ["Concepto", "Documento", encabezado],
        ["Venta", "F-1", 119_000],
      ]));
      expect(spec.columnas.valor).toBe(0);
      expect(rolesRequeridosFaltantes(ING, spec)).toContain("valor");
    },
  );

  it.each(["Subtotal", "Base gravable", "Venta neta", "Valor sin IVA", "Total sin IVA"])(
    "sí sugiere la base neta explícita «%s»",
    (encabezado) => {
      const spec = sugerirSpec(ING, hoja([
        ["Concepto", "Documento", encabezado],
        ["Venta", "F-1", 100_000],
      ]));
      expect(spec.columnas.valor).toBe(3);
    },
  );

  it("lee el VALOR como fórmula de varias columnas (SAP: neto + fletes) y deja la evidencia", () => {
    // B Clase · C Documento · D «Total sin Descuento» · E «Total Fletes» · F «Total Impuestos».
    const grid = hoja([
      ["Clase", "Documento", "Total sin Descuento", "Total Fletes", "Total Impuestos"],
      ["Factura", "686823", 2300999.6, 138060, 463421.4],
      ["Factura", "697929", 5650700.02, null, 1073633],
      ["Factura", "000001", null, null, null],
    ]);
    const spec: SpecModulo = {
      hoja: grid.nombre,
      filaEncabezado: 1,
      primeraFilaDatos: 2,
      columnas: { concepto: 1, documento: 2, valor: 0 },
      valorFormula: [{ columna: 3, signo: "+" }, { columna: 4, signo: "+" }],
    };
    const r = transformarModulo(ING, spec, grid);
    expect(r.filas.map((f) => f.valor)).toEqual([2439059.6, 5650700.02, 0]);
    expect(r.filas[0].datos.valor).toBe(2439059.6);
    expect(r.filas[0]).toMatchObject({
      origenValor: "formula",
      terminosFormula: { "C · Total sin Descuento": 2300999.6, "D · Total Fletes": 138060 },
    });
    // Sin ningún término con dato, la fila se lee igual que con la columna del valor vacía:
    // valor vacío (no un cero inventado), sin evidencia y sin imputar.
    const vacia = r.filas[2];
    expect(vacia.datos.valor).toBeNull();
    expect(vacia.terminosFormula).toBeUndefined();
    const staging: FilaStagingModulo = { ...vacia, omitida: vacia.omitida ?? null };
    expect(esImputable(staging, ["valor"])).toBe(false);
  });

  it("con fórmula, una resta también vale (total del documento − impuestos)", () => {
    const grid = hoja([
      ["Clase", "Documento", "Total Documento", "Total Impuestos"],
      ["Factura", "686823", 2902481, 463421.4],
    ]);
    const r = transformarModulo(ING, {
      hoja: grid.nombre,
      filaEncabezado: 1,
      primeraFilaDatos: 2,
      columnas: { concepto: 1, documento: 2, valor: 0 },
      valorFormula: [{ columna: 3, signo: "+" }, { columna: 4, signo: "-" }],
    }, grid);
    expect(r.filas[0].valor).toBe(2439059.6);
  });

  it("invalida el rol valor de un perfil antiguo sin perder los demás mapeos", () => {
    const grid = hoja([["Concepto", "Documento", "Total factura"]]);
    const anterior: SpecModulo = {
      hoja: grid.nombre,
      filaEncabezado: 1,
      primeraFilaDatos: 2,
      columnas: { concepto: 1, documento: 2, valor: 3 },
    };
    const resultado = invalidarValorAmbiguoIngresos(ING, grid, anterior);
    expect(resultado.invalidado).toBe(true);
    expect(resultado.spec.columnas).toMatchObject({ concepto: 1, documento: 2, valor: 0 });
  });
});

// ===== Nómina: el clasificador es el CÓDIGO del concepto, con respaldo en el texto =====
const NOM = MODULOS_IMPORT.NOM;
const hojaNom = (filas: CeldaCruda[][]): GridHoja => ({ nombre: "Nómina", filas });
const SPEC_NOM: SpecModulo = {
  hoja: "Nómina",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { codigo: 1, concepto: 2, cedula: 3, empleado: 4, area: 5, valor: 6 },
};
const ENC_NOM: CeldaCruda[] = ["Código", "Concepto", "Cédula", "Empleado", "Área", "Valor"];

describe("transformarModulo (NOM)", () => {
  it("clasifica por el CÓDIGO del concepto cuando el archivo lo trae", () => {
    const r = transformarModulo(
      NOM,
      SPEC_NOM,
      hojaNom([ENC_NOM, ["001", "Sueldo básico", "1144", "Ana Ruiz", "Admón", 2500000]]),
    );
    expect(r.filas[0].clasificador).toBe("1"); // código CANÓNICO: «001» y «1» son el mismo concepto
    expect(r.filas[0].datos.concepto).toBe("Sueldo básico");
  });

  it("el «Total <cédula>» de SIESA no hereda el concepto de arriba: no suma dos veces (LAMINAIRE)", () => {
    const spec: SpecModulo = { ...SPEC_NOM, arrastrarRoles: ["cedula", "empleado", "codigo", "concepto"] };
    const r = transformarModulo(
      NOM,
      spec,
      hojaNom([
        ENC_NOM,
        ["100", "Salario", "1144", "Ana Ruiz", "0", 2500000],
        ["VACAC", "Vacaciones", "1144", "Ana Ruiz", "0", 500000],
        [null, null, "Total 1144", null, null, 3000000],
        ["100", "Salario", "2255", "Luis Pérez", "0", 2000000],
        [null, null, "Total 2255", null, null, 2000000],
        [null, null, "Total general", null, null, 5000000],
      ]),
    );
    const movimientos = r.filas.filter((f) => f.tipoFila === "movimiento");
    expect(movimientos.map((f) => f.filaNum)).toEqual([2, 3, 5]);
    expect(movimientos.reduce((s, f) => s + Number(f.valor ?? 0), 0)).toBe(5000000);
    // Una fila de detalle sin concepto SÍ lo sigue heredando.
    const conHueco = transformarModulo(NOM, spec, hojaNom([ENC_NOM, ["100", "Salario", "1144", "Ana Ruiz", "0", 1], [null, null, "1144", null, null, 2]]));
    expect(conHueco.filas[1]).toMatchObject({ tipoFila: "movimiento", datos: { codigo: "100", concepto: "Salario" } });
  });

  it("sin código, cae al TEXTO del concepto (archivos que no traen la columna)", () => {
    const spec: SpecModulo = { ...SPEC_NOM, columnas: { ...SPEC_NOM.columnas, codigo: 0 } };
    const r = transformarModulo(
      NOM,
      spec,
      hojaNom([ENC_NOM, [null, "Auxilio de transporte", "1144", "Ana Ruiz", "Admón", 140000]]),
    );
    expect(r.filas[0].clasificador).toBe("Auxilio de transporte");
  });

  it("la fila sin código pero con concepto no queda sin clasificar", () => {
    const r = transformarModulo(
      NOM,
      SPEC_NOM,
      hojaNom([ENC_NOM, ["001", "Sueldo básico", "1", "Ana", "A", 100], [null, "Cesantías", "1", "Ana", "A", 50]]),
    );
    expect(r.filas.map((f) => f.clasificador)).toEqual(["1", "Cesantías"]);
  });

  it("modo SECCIÓN: el título «01 SALARIO BASICO» da código Y nombre a los empleados de debajo (NATUFAR)", () => {
    // El título del concepto va en negrita con su total; los empleados usan las mismas columnas:
    // la cédula en la del código y el nombre en la del concepto.
    const spec: SpecModulo = {
      hoja: "Nómina", filaEncabezado: 1, primeraFilaDatos: 2,
      columnas: { codigo: 1, concepto: 2, cedula: 1, empleado: 2, cantidad: 3, valor: 4 },
      clasificadorModo: "seccion", seccionColumnaVaciaRol: "empleado",
    };
    const filas: CeldaCruda[][] = [
      ["CODIGO", "DESCRIPCION", "CANTIDAD", "VALOR"],
      ["01", "SALARIO BASICO", "378.00", "3,719,026.00"],
      ["1001362341", "GALLEGO VALENCIA LAURA", "168.00", "1,968,120.00"],
      ["1001539100", "HINCAPIE NARANJO LILIA YULIANA", "210.00", "1,750,906.00"],
      ["30", "APORTE SALUD 4%", "0.00", "-148,758.00"],
      ["1001362341", "GALLEGO VALENCIA LAURA", "0.00", "-78,725.00"],
      ["1001539100", "HINCAPIE NARANJO LILIA YULIANA", "0.00", "-70,033.00"],
    ];
    const titulo = [true, true, true, true];
    const normal = [false, false, false, false];
    const r = transformarModulo(NOM, spec, { nombre: "Nómina", filas, negrita: [normal, titulo, normal, normal, titulo, normal, normal] });
    const items = r.filas.filter((f) => f.tipoFila === "movimiento");
    expect(items.map((f) => ({ codigo: f.clasificador, concepto: f.datos.concepto, cedula: f.datos.cedula, empleado: f.datos.empleado, valor: f.valor }))).toEqual([
      { codigo: "1", concepto: "SALARIO BASICO", cedula: "1001362341", empleado: "GALLEGO VALENCIA LAURA", valor: 1968120 },
      { codigo: "1", concepto: "SALARIO BASICO", cedula: "1001539100", empleado: "HINCAPIE NARANJO LILIA YULIANA", valor: 1750906 },
      { codigo: "30", concepto: "APORTE SALUD 4%", cedula: "1001362341", empleado: "GALLEGO VALENCIA LAURA", valor: -78725 },
      { codigo: "30", concepto: "APORTE SALUD 4%", cedula: "1001539100", empleado: "HINCAPIE NARANJO LILIA YULIANA", valor: -70033 },
    ]);
  });

  it("modo SECCIÓN: un título sin nombre deja el concepto de cada fila", () => {
    const spec: SpecModulo = {
      hoja: "Nómina", filaEncabezado: 1, primeraFilaDatos: 2,
      columnas: { codigo: 1, concepto: 2, cedula: 3, empleado: 4, valor: 5 },
      clasificadorModo: "seccion", seccionColumnaVaciaRol: "concepto",
    };
    const r = transformarModulo(NOM, spec, hojaNom([
      ["Código", "Concepto", "Cédula", "Empleado", "Valor"],
      ["001", null, null, null, null],
      ["001", "Sueldo básico", "1144", "Ana Ruiz", 2500000],
    ]));
    const items = r.filas.filter((f) => f.tipoFila === "movimiento");
    expect(items.map((f) => [f.clasificador, f.datos.concepto])).toEqual([["1", "Sueldo básico"]]);
  });

  it("con corte en diciembre entran los meses del año hasta el corte; lo posterior y lo de otros años queda fuera", () => {
    // El cruce compara contra el SALDO FINAL del balance al corte (21/Sep/2026): un archivo anual
    // cargado a diciembre entra completo, un mes de 2026 o una hoja de 2024 no.
    const spec: SpecModulo = { ...SPEC_NOM, columnas: { ...SPEC_NOM.columnas, periodo: 7 }, periodoHasta: "2025-12" };
    const r = transformarModulo(NOM, spec, hojaNom([
      [...ENC_NOM, "Período"],
      ["001", "Sueldo", "1", "Ana", "A", 100, "202501"],
      ["001", "Sueldo", "1", "Ana", "A", 200, "202506"],
      ["001", "Sueldo", "1", "Ana", "A", 300, "202512"],
      ["001", "Sueldo", "1", "Ana", "A", 400, "202601"],
      ["001", "Sueldo", "1", "Ana", "A", 500, "202412"],
    ]));
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.valor)).toEqual([100, 200, 300]);
    expect(r.filas.filter((f) => f.motivo === "fuera_de_periodo").map((f) => f.filaNum)).toEqual([5, 6]);
    // Con corte en junio, lo de julio en adelante queda fuera.
    const junio = transformarModulo(NOM, { ...spec, periodoHasta: "2025-06" }, hojaNom([
      [...ENC_NOM, "Período"],
      ["001", "Sueldo", "1", "Ana", "A", 100, "202501"],
      ["001", "Sueldo", "1", "Ana", "A", 200, "202506"],
      ["001", "Sueldo", "1", "Ana", "A", 300, "202507"],
    ]));
    expect(junio.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.valor)).toEqual([100, 200]);
  });

  it("HGI «LIQUIDACION» por empleado: la fila del empleado da la cédula a sus conceptos y no suma", () => {
    // Como lo imprime HGI (GEN PROMOTORA 2025): título, encabezado en la fila 5, cada empleado con
    // su cédula en CODIGO y su total en VALOR, y «DOCUMENTO» con números que no son cédulas.
    const h = hojaNom([
      ["GEN PROMOTORA DE PROYECTOS S.A.S", null, null, null, null, "2026-03-06"],
      ["NIT  890,926,050-2", null, null, null, null, null],
      ["LIQUIDACION", null, null, null, null, null],
      ["PERIODO 24 DE 2025  ENTRE 2025-01-01  Y 2025-12-31", null, null, null, null, null],
      ["CODIGO", "DESCRIPCION", null, "DOCUMENTO", "CANTIDAD", "VALOR"],
      ["1022093434", "GALLO LEZCANO DANIEL ALBERTO", null, 0, 3429.99, 19922093],
      ["01", "SALARIO BASICO", null, 0, 2709.99, 17082000],
      ["02", "AUXILIO DE TRANSPORTE", null, 0, 0, 2400000],
      ["15", "PRIMA", null, 1, 360, 1123373],
      ["30", "APORTE SALUD", null, 0, 0, -683280],
      ["1022099401", "FLOREZ DIAZ DUVAN ESTIVEN", null, 0, 3429.99, 12000000],
      ["01", "SALARIO BASICO", null, 0, 1954.66, 12751316],
      ["31", "APORTE PENSIÓN", null, 4, 0, -751316],
      [null, "TOTALES", null, 5, 7494.63, 31922093],
    ]);
    const spec = sugerirSpec(NOM, h);
    expect(spec.columnas).toMatchObject({ codigo: 1, concepto: 2, valor: 6, cedula: 0 });
    expect(rolesRequeridosFaltantes(NOM, spec)).toEqual([]);

    const res = transformarModulo(NOM, { ...spec, periodoHasta: "2025-12" }, h);
    const empleados = res.filas.filter((f) => f.motivo === "empleado:cabecera");
    expect(empleados.map((f) => [f.datos.cedula, f.datos.empleado, f.valor])).toEqual([
      ["1022093434", "GALLO LEZCANO DANIEL ALBERTO", 0],
      ["1022099401", "FLOREZ DIAZ DUVAN ESTIVEN", 0],
    ]);
    const conceptos = res.filas.filter((f) => f.tipoFila === "movimiento");
    expect(conceptos).toHaveLength(6);
    expect(conceptos.reduce((s, f) => s + f.valor, 0)).toBe(31922093);
    expect(conceptos.map((f) => `${f.clasificador}:${f.datos.cedula}`)).toEqual([
      "1:1022093434", "2:1022093434", "15:1022093434", "30:1022093434", "1:1022099401", "31:1022099401",
    ]);
    expect(res.excepciones).toEqual([]);
  });

  it("NOMINAI con códigos de deducción: los conceptos 500–799 se restan", () => {
    // Como KP EMPAQUES 2025: «Concepto» trae «001 - BASICO», todo el «Valor» en positivo y ninguna
    // columna dice qué es deducción. El formato declara 500–799.
    const h = hojaNom([
      ["Centro de Costo", "Empleado", "Concepto", "Turno", "Salario Hora", "Vinculación", "Préstamo", "Tiempo", "Valor", "Mes"],
      ["100101 - DIRECTORES", "8032318 - GALLEGO GUZMAN MARVIN", "001 - BASICO", "001 - BASICO", "17,828.45", "Ausente", null, 61.3, 1093479, "Enero"],
      ["100101 - DIRECTORES", "8032318 - GALLEGO GUZMAN MARVIN", "106 - DEV. DEDUCC FESERT", "001 - BASICO", "17,828.45", "Ausente", null, 0, 1000, "Enero"],
      ["100101 - DIRECTORES", "8032318 - GALLEGO GUZMAN MARVIN", "541 - DEDUC. FESERT", "001 - BASICO", "17,828.45", "Ausente", null, 0, 50000, "Enero"],
      ["100101 - DIRECTORES", "8032318 - GALLEGO GUZMAN MARVIN", "602 - EPS SURA", "001 - BASICO", "17,828.45", "Ausente", null, 0, 43740, "Enero"],
    ]);
    const base = sugerirSpec(NOM, h);
    const spec: SpecModulo = { ...base, periodoHasta: "2025-12", codigosDeduccion: [{ desde: 500, hasta: 799 }] };
    const res = transformarModulo(NOM, spec, h);
    const leidas = res.filas.filter((f) => f.tipoFila === "movimiento").map((f) => [f.clasificador, f.valor, f.datos.naturaleza]);
    expect(leidas).toEqual([
      ["1", 1093479, "devengo"],
      ["106", 1000, "devengo"],
      ["541", -50000, "deduccion"],
      ["602", -43740, "deduccion"],
    ]);
    // Sin los códigos, todo entraba como devengo.
    const sinCodigos = transformarModulo(NOM, { ...base, periodoHasta: "2025-12" }, h);
    expect(sinCodigos.filas.filter((f) => f.tipoFila === "movimiento").every((f) => f.valor > 0)).toBe(true);

    // NOMINAI v2 de KP: el patrón mapea el CÓDIGO y el CONCEPTO a la misma columna C. La celda
    // «541 - DEDUC. FESERT» se parte en código «541» y nombre, y la llave es el código canónico.
    const mismaColumna: SpecModulo = { ...spec, columnas: { ...spec.columnas, codigo: spec.columnas.concepto } };
    const partido = transformarModulo(NOM, mismaColumna, h).filas.filter((f) => f.tipoFila === "movimiento");
    expect(partido.map((f) => [f.clasificador, f.datos.concepto, f.valor])).toEqual([
      ["1", "BASICO", 1093479],
      ["106", "DEV. DEDUCC FESERT", 1000],
      ["541", "DEDUC. FESERT", -50000],
      ["602", "EPS SURA", -43740],
    ]);
  });

  it("los «Códigos que no se cargan» quedan como «no suma», con su importe para incluirlos a mano", () => {
    // Como ZARZAL (SIESA): devengo y deducción en columnas aparte; el formato deja fuera 500-1000.
    const h = hojaNom([
      ["Tercero", "Descripción", "Periodo", "Concepto", "Descripción Concepto", "Devengo", "Deducción"],
      ["3563245", "VALENCIA LOPEZ ANDRES", "202501", "18", "VACACIONES", 797918, 0],
      ["3563245", "VALENCIA LOPEZ ANDRES", "202501", "501", "DEDUCCION SALUD", 0, 151600],
      ["3563245", "VALENCIA LOPEZ ANDRES", "202501", "1000", "OTRA DEDUCCION", 0, 5000],
      ["3563245", "VALENCIA LOPEZ ANDRES", "202501", "1001", "PRIMA", 300000, 0],
    ]);
    const base = sugerirSpec(NOM, h);
    const spec: SpecModulo = { ...base, periodoHasta: "2025-12", codigosExcluidos: [{ desde: 500, hasta: 1000 }] };
    const res = transformarModulo(NOM, spec, h);
    expect(res.filas.filter((f) => f.tipoFila === "movimiento").map((f) => [f.clasificador, f.valor])).toEqual([
      ["18", 797918],
      ["1001", 300000],
    ]);
    const fuera = res.filas.filter((f) => f.motivo === "codigo_excluido");
    expect(fuera.map((f) => [f.clasificador, f.valor, f.valorApartado])).toEqual([
      ["501", 0, -151600],
      ["1000", 0, -5000],
    ]);
    // Sin el campo, las dos deducciones entran.
    expect(transformarModulo(NOM, { ...base, periodoHasta: "2025-12" }, h).filas.filter((f) => f.tipoFila === "movimiento")).toHaveLength(4);
  });

  it("el sugeridor mapea «Código del concepto» sin robarse la columna del concepto", () => {
    const h = hojaNom([
      ["Código del concepto", "Concepto", "Cédula", "Empleado", "Centro de costo", "Valor"],
      ["001", "Sueldo", "1", "Ana", "A", 100],
    ]);
    const spec = sugerirSpec(NOM, h);
    expect(spec.columnas).toMatchObject({ codigo: 1, concepto: 2, cedula: 3, valor: 6 });
    expect(rolesRequeridosFaltantes(NOM, spec)).toEqual([]);
  });
});

describe("subtotales en modo MANUAL (columna marcadora)", () => {
  // Archivo cuyo subtotal no lo delata ningún rótulo ni la negrita: solo una columna
  // suelta (G) que el ERP llena únicamente en esos renglones.
  const SPEC_MANUAL: SpecModulo = { ...SPEC, subtotales: "manual", subtotalesColumna: 7 };
  const filas: CeldaCruda[][] = [
    [...ENC, "Marca"],
    ["Materia prima", "R1", "Tornillo", 1, 100, 100, null],
    ["Materia prima", "R2", "Tuerca", 1, 200, 200, null],
    ["Materia prima", "", "", null, null, 300, "ACUMULA"],
    ["Producto terminado", "R3", "Mesa", 1, 50, 50, null],
    ["Producto terminado", "R4", "Silla", 1, 70, 70, null],
    ["Producto terminado", "", "", null, null, 120, "ACUMULA"],
  ];

  it("marca como `total` solo las filas cuya columna marcadora trae valor", () => {
    const r = transformarModulo(INV, SPEC_MANUAL, hoja(filas));
    expect(r.filas.filter((f) => f.tipoFila === "total").map((f) => [f.filaNum, f.valor, f.clasificador]))
      .toEqual([[4, 300, "Materia prima"], [7, 120, "Producto terminado"]]);
    expect(r.filas.filter((f) => f.tipoFila === "movimiento")).toHaveLength(4);
    expect(r.filasLeidas).toBe(4);
  });

  it("con TEXTO, solo las celdas que lo contienen marcan (las demás siguen siendo movimientos)", () => {
    const conOtra = [...filas];
    conOtra[5] = ["Producto terminado", "R4", "Silla", 1, 70, 70, "OBS"];
    const r = transformarModulo(INV, { ...SPEC_MANUAL, subtotalesTexto: "acumula" }, hoja(conOtra));
    expect(r.filas.filter((f) => f.tipoFila === "total").map((f) => f.filaNum)).toEqual([4, 7]);
    expect(r.filas.find((f) => f.filaNum === 6)?.tipoFila).toBe("movimiento");
  });

  it("sin la columna marcadora no marca nada (el modo manual no adivina)", () => {
    const r = transformarModulo(INV, { ...SPEC_MANUAL, subtotalesColumna: undefined }, hoja(filas));
    expect(r.filas.some((f) => f.tipoFila === "total")).toBe(false);
  });

  it("usa la fila física exacta como gran total y excluye el cuadro de control posterior", () => {
    const filaM = (
      tipo: CeldaCruda,
      referencia: CeldaCruda,
      descripcion: CeldaCruda,
      cantidad: CeldaCruda,
      valor: CeldaCruda,
      rotuloControl: CeldaCruda = null,
    ) => {
      const celdas: CeldaCruda[] = Array.from({ length: 13 }, () => null);
      celdas[0] = referencia;
      celdas[2] = descripcion;
      celdas[5] = tipo;
      // En INVENTARIO.xlsx el cuadro de cierre se rotula en una columna auxiliar no
      // mapeada; no debe confundirse con referencia/descripcion de un movimiento.
      celdas[7] = rotuloControl;
      celdas[11] = cantidad;
      celdas[12] = valor;
      return celdas;
    };
    const spec: SpecModulo = {
      hoja: "Inventario",
      filaEncabezado: 1,
      primeraFilaDatos: 2,
      columnas: { tipo: 6, referencia: 1, descripcion: 3, cantidad: 12, valorUnitario: 0, valorTotal: 13 },
      subtotales: "manual",
      subtotalesColumna: 13,
      subtotalesFila: 1347,
      subtotalesTexto: "6000",
    };
    const filas = [
      filaM("Categoría", "Referencia", "Descripción", "Cantidad", "Costo"),
      filaM("A", "R1", "Ítem 1", 1, 1_000),
      filaM("A", "R2", "Ítem 2", 1, 2_000),
      filaM("B", "R3", "Ítem 3", 1, 3_000),
      filaM(null, null, null, null, 6_000, "SALDO INVENTARIO"),
      filaM(null, null, null, null, 6_000.5, "BALANCE INVENTARIO"),
      filaM(null, null, null, null, -0.5),
      filaM(null, null, null, null, 5_999.9, "SALDO CONTABILIDAD"),
      filaM(null, null, null, null, -0.1),
      filaM(null, null, null, null, 5_999.9),
      filaM(null, null, null, null, 0.1),
    ];
    const grid: GridHoja = {
      nombre: "Inventario",
      filas,
      filasFisicas: [1, 2, 3, 4, 1347, 1349, 1350, 1351, 1352, 1355, 1357],
    };

    const r = transformarModulo(INV, spec, grid);

    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum)).toEqual([2, 3, 4]);
    expect(r.filas.find((f) => f.filaNum === 1347)).toMatchObject({
      tipoFila: "total",
      valor: 6_000,
      motivo: "gran_total:marca_manual",
    });
    expect(r.filas.filter((f) => f.tipoFila === "agrupadora").map((f) => f.filaNum))
      .toEqual([1349, 1350, 1351, 1352, 1355, 1357]);
    expect(r.filasLeidas).toBe(3);
    expect(r.filasExcluidas).toBe(7);
    expect(controlSubtotales(r.filas).granTotal).toMatchObject({
      filaNum: 1347,
      sumaMovimientos: 6_000,
      subtotalArchivo: 6_000,
      estado: "cuadra",
    });
  });

  it("no excluye ni oculta detalle real posterior a la coordenada exacta", () => {
    const spec: SpecModulo = {
      ...SPEC_MANUAL,
      subtotalesFila: 4,
      subtotalesTexto: "300",
    };
    const conDetallePosterior: CeldaCruda[][] = [
      [...ENC, "Marca"],
      ["A", "R1", "Ítem 1", 1, 100, 100, null],
      ["A", "R2", "Ítem 2", 1, 200, 200, null],
      [null, null, null, null, null, 300, 300],
      [null, null, null, null, null, -0.5, null],
      ["B", "R3", "Detalle posterior", 1, 50, 50, null],
    ];

    const r = transformarModulo(INV, spec, hoja(conDetallePosterior));

    expect(r.filas.find((f) => f.filaNum === 4)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual" });
    expect(r.filas.find((f) => f.filaNum === 5)?.tipoFila).toBe("movimiento");
    expect(r.filas.find((f) => f.filaNum === 6)?.tipoFila).toBe("movimiento");
    expect(controlSubtotales(r.filas).granTotal?.estado).toBe("descuadre");
  });
});

// Cargue con patrón de Inventarios: «¿El archivo trae el valor total? Sí» fija la celda aunque la
// versión del patrón detecte los totales sola («auto»). La celda es el gran total; los subtotales
// rotulados por tipo se siguen reconociendo y nada se imputa dos veces.
describe("celda del total del cargue con detección automática", () => {
  const grid: CeldaCruda[][] = [
    ENC,
    ["Materia prima", "R1", "Tornillo", 1, 100, 100],
    ["Materia prima", "R2", "Tuerca", 1, 200, 200],
    ["Total Materia prima", null, null, null, null, 300],
    ["Producto terminado", "R3", "Mesa", 1, 50, 50],
    ["Total Producto terminado", null, null, null, null, 50],
    [null, null, null, null, null, 350],
  ];

  it("la celda ubicada es el gran total y los subtotales por tipo siguen fuera del detalle", () => {
    const spec: SpecModulo = { ...SPEC, subtotalesColumna: 6, subtotalesFila: 7, subtotalesTexto: "350" };
    const r = transformarModulo(INV, spec, hoja(grid));
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum)).toEqual([2, 3, 5]);
    expect(r.filas.find((f) => f.filaNum === 7)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual" });
    expect(r.filas.filter((f) => f.tipoFila === "total").map((f) => f.filaNum)).toEqual([4, 6, 7]);
    expect(controlSubtotales(r.filas).granTotal).toMatchObject({ filaNum: 7, subtotalArchivo: 350, sumaMovimientos: 350, estado: "cuadra" });
  });

  it("la celda ubicada ENCIMA del encabezado (Sofsin: totales en la fila 1) también es el gran total", () => {
    const arriba: CeldaCruda[][] = [[null, null, null, null, null, 350], ...grid.filter((f) => f !== grid[6])];
    const spec: SpecModulo = { ...SPEC, filaEncabezado: 2, primeraFilaDatos: 3, subtotalesColumna: 6, subtotalesFila: 1, subtotalesTexto: "350" };
    const r = transformarModulo(INV, spec, hoja(arriba));
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum)).toEqual([3, 4, 6]);
    expect(r.filas.find((f) => f.filaNum === 1)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual" });
    expect(controlSubtotales(r.filas).granTotal).toMatchObject({ filaNum: 1, subtotalArchivo: 350, sumaMovimientos: 350, estado: "cuadra" });
  });

  it("una fila que no es la ubicada no se vuelve el gran total por estar en la columna", () => {
    const spec: SpecModulo = { ...SPEC, subtotalesColumna: 6, subtotalesFila: 6, subtotalesTexto: "50" };
    const r = transformarModulo(INV, spec, hoja(grid));
    expect(r.filas.find((f) => f.filaNum === 6)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual" });
    // Lo que sigue a la celda sin columnas de detalle es cuadro de control: fuera, nunca un ítem.
    expect(r.filas.find((f) => f.filaNum === 7)).toMatchObject({ tipoFila: "agrupadora", motivo: "cola_control:cola,sin_detalle" });
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum)).toEqual([2, 3, 5]);
    expect(controlSubtotales(r.filas).granTotal?.estado).toBe("descuadre");
  });
});

// 19/Oct/2026: los seis módulos preguntan «¿El archivo trae el valor total?» al cargar con patrón.
// En Nómina la fila «TOTAL…» y la que no trae concepto salían por atajos propios (subtotal o
// excluida) y la celda que ubicó el usuario nunca llegaba a ser el gran total.
describe("NOM · celda del total ubicada por el usuario", () => {
  const conTotal = (total: CeldaCruda[]) => hojaNom([
    ENC_NOM,
    ["001", "Sueldo básico", "1144", "Ana Ruiz", "Admón", 2_500_000],
    ["002", "Auxilio de transporte", "1144", "Ana Ruiz", "Admón", 100_000],
    total,
  ]);
  const conCelda: SpecModulo = { ...SPEC_NOM, subtotalesColumna: 6, subtotalesFila: 4 };

  it("una fila rotulada «TOTAL GENERAL» es el gran total y el control cuadra", () => {
    const grid = conTotal([null, "TOTAL GENERAL", null, null, null, 2_600_000]);
    // Sin la celda, el rótulo la deja como subtotal del archivo.
    expect(transformarModulo(NOM, SPEC_NOM, grid).filas.find((f) => f.filaNum === 4)).toMatchObject({ tipoFila: "total", motivo: "subtotal:rotulo" });
    const r = transformarModulo(NOM, conCelda, grid);
    expect(r.filas.find((f) => f.filaNum === 4)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual", valor: 2_600_000 });
    expect(r.filas.filter((f) => f.tipoFila === "movimiento").map((f) => f.filaNum)).toEqual([2, 3]);
    expect(controlSubtotales(r.filas).granTotal).toMatchObject({ filaNum: 4, subtotalArchivo: 2_600_000, sumaMovimientos: 2_600_000, estado: "cuadra" });
  });

  it("una fila sin concepto (excluida por sí sola) también se vuelve el gran total", () => {
    const grid = conTotal([null, null, null, null, null, 2_600_000]);
    expect(transformarModulo(NOM, SPEC_NOM, grid).filas.find((f) => f.filaNum === 4)).toMatchObject({ tipoFila: "agrupadora", motivo: "sin_concepto" });
    const r = transformarModulo(NOM, conCelda, grid);
    expect(r.filas.find((f) => f.filaNum === 4)).toMatchObject({ tipoFila: "total", motivo: "gran_total:marca_manual", valor: 2_600_000 });
    expect(controlSubtotales(r.filas).granTotal?.estado).toBe("cuadra");
  });
});

describe("NOM · signo de la columna de deducción (24/Sep/2026)", () => {
  const ENC: CeldaCruda[] = ["Concepto", "Descripción Concepto", "Nit", "Empleado", "Centro", "Devengo", "Deducción"];
  const SPEC: SpecModulo = {
    hoja: "Nómina",
    filaEncabezado: 1,
    primeraFilaDatos: 2,
    columnas: { codigo: 1, concepto: 2, cedula: 3, empleado: 4, agrupador: 5, devengo: 6, deduccion: 7 },
  };
  const leer = (filas: CeldaCruda[][]) => transformarModulo(NOM, SPEC, hojaNom([ENC, ...filas])).filas.map((f) => f.valor);

  it("SIESA: las deducciones van en positivo, así que una negativa es una reversa y devuelve", () => {
    // INCODOL: 59.204 deducciones positivas y dos reversas de embargo judicial.
    expect(leer([
      ["100", "SALARIO BASICO", "1", "Ana", "AS", 1000, 0],
      ["610", "DESCUENTO EMBARGO JUDICIAL", "1", "Ana", "AS", 0, 96180],
      ["610", "DESCUENTO EMBARGO JUDICIAL", "1", "Ana", "AS", 0, -23064],
    ])).toEqual([1000, -96180, 23064]);
  });

  it("Ofimática: si la columna viene toda en negativo, el signo no informa y se toma la magnitud", () => {
    expect(leer([
      ["100", "SALARIO BASICO", "1", "Ana", "AS", 1000, 0],
      ["501", "APORTE SALUD", "1", "Ana", "AS", 0, -19236],
      ["503", "APORTE PENSION", "1", "Ana", "AS", 0, -19236],
    ])).toEqual([1000, -19236, -19236]);
  });
});

describe("transformarModulo (ING) · qué trae el archivo: facturas o notas crédito", () => {
  const ING = MODULOS_IMPORT.ING;
  const ENC_ING: CeldaCruda[] = ["Concepto", "Documento", "Valor"];
  const SPEC_ING: SpecModulo = { hoja: "Ingresos", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, documento: 2, valor: 3 } };
  const hojaIng = (filas: CeldaCruda[][]): GridHoja => ({ nombre: "Ingresos", filas: [ENC_ING, ...filas] });
  const imputables = (filas: ReturnType<typeof transformarModulo>["filas"]) => filas.filter((f) => f.tipoFila === "movimiento");
  const control = (r: ReturnType<typeof transformarModulo>) =>
    controlSubtotales(r.filas, (f) => f.tipoFila === "movimiento" && f.omitida !== true && f.valor !== 0);

  it("solo notas crédito en POSITIVO: invierte el archivo, rotula sus renglones y el total sigue cuadrando", () => {
    const grid = hojaIng([
      ["Ventas nacionales", "NC-1", 50],
      ["Ventas nacionales", "NC-2", 30],
      ["Exportaciones", "NC-3", 20],
      ["Total", null, 100],
    ]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito" }, grid);
    expect(r.contenido).toEqual({ contenido: "notas_credito", invertido: true, positivos: 3, negativos: 0 });
    expect(imputables(r.filas).map((f) => [f.clasificador, f.valor])).toEqual([
      ["Notas crédito · Ventas nacionales", -50],
      ["Notas crédito · Ventas nacionales", -30],
      ["Notas crédito · Exportaciones", -20],
    ]);
    expect(r.filas[0].datos.concepto).toBe("Notas crédito · Ventas nacionales");
    expect(r.filas[0]).toMatchObject({ contenido: "notas_credito", signoInvertido: true });
    // La fila del total también se invierte: el control del archivo cuadra y el gran total no se rotula.
    const total = r.filas.find((f) => f.tipoFila === "total")!;
    expect(total).toMatchObject({ valor: -100, clasificador: null });
    expect(control(r).granTotal).toMatchObject({ subtotalArchivo: -100, sumaMovimientos: -100, estado: "cuadra" });
  });

  it("la celda del total que ubicó el usuario cuenta como total, no como nota crédito, y queda en negativo", () => {
    const grid = hojaIng([
      ["Ventas", "NC-1", 50],
      ["Ventas", "NC-2", 30],
      [null, null, 80],
    ]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito", subtotalesColumna: 3, subtotalesFila: 4 }, grid);
    expect(r.contenido).toMatchObject({ invertido: true, positivos: 2 });
    const total = r.filas.find((f) => f.filaNum === 4)!;
    expect(total).toMatchObject({ tipoFila: "total", valor: -80 });
    expect(total.motivo?.startsWith("gran_total:marca_manual")).toBe(true);
  });

  it("notas crédito que YA vienen en negativo: se dejan con su signo (solo se rotulan)", () => {
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito" }, hojaIng([
      ["Ventas", "NC-1", -50],
      ["Ventas", "NC-2", -30],
    ]));
    expect(r.contenido).toEqual({ contenido: "notas_credito", invertido: false, positivos: 0, negativos: 2 });
    expect(imputables(r.filas).map((f) => [f.clasificador, f.valor])).toEqual([["Notas crédito · Ventas", -50], ["Notas crédito · Ventas", -30]]);
    expect(r.filas[0].signoInvertido).toBeUndefined();
  });

  it("una reversa en negativo dentro de un archivo en positivo termina sumando", () => {
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito" }, hojaIng([
      ["Ventas", "NC-1", 50],
      ["Ventas", "NC-2", 30],
      ["Ventas", "REV-1", -10],
    ]));
    expect(imputables(r.filas).map((f) => f.valor)).toEqual([-50, -30, 10]);
    expect(r.contenido).toMatchObject({ invertido: true, positivos: 2, negativos: 1 });
  });

  it("con el valor por FÓRMULA decide el valor de la fila e invierte cada término", () => {
    const grid: GridHoja = {
      nombre: "Ingresos",
      filas: [
        ["Clase", "Documento", "Total sin Descuento", "Total Fletes"],
        ["Nota Crédito", "NC-1", 1_000, 50],
        ["Nota Crédito", "NC-2", 400, null],
      ],
    };
    const spec: SpecModulo = {
      hoja: "Ingresos", filaEncabezado: 1, primeraFilaDatos: 2,
      columnas: { concepto: 1, documento: 2, valor: 0 },
      valorFormula: [{ columna: 3, signo: "+" }, { columna: 4, signo: "+" }],
      contenidoArchivo: "notas_credito",
    };
    const r = transformarModulo(ING, spec, grid);
    expect(r.contenido).toMatchObject({ invertido: true, positivos: 2 });
    // El concepto ya nombra una nota crédito: el renglón conserva su nombre (y su cuenta guardada).
    expect(r.filas.map((f) => [f.clasificador, f.valor])).toEqual([["Nota Crédito", -1050], ["Nota Crédito", -400]]);
    expect(r.filas[0].terminosFormula).toEqual({ "C · Total sin Descuento": -1000, "D · Total Fletes": -50 });
  });

  it("un subtotal por concepto sigue reconociéndose y se rotula junto con su bloque", () => {
    const filas: CeldaCruda[][] = [
      ["Ventas nacionales", "NC-1", 50],
      ["Ventas nacionales", "NC-2", 30],
      ["Total Ventas nacionales", null, 80],
      ["Exportaciones", "NC-3", 20],
      ["Exportaciones", "NC-4", 10],
      ["Total Exportaciones", null, 30],
    ];
    const comoFacturas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "facturas" }, hojaIng(filas));
    const comoNotas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito" }, hojaIng(filas));
    // Misma lectura (qué filas son total y por qué), solo cambian signo y renglón.
    expect(comoNotas.filas.map((f) => [f.filaNum, f.tipoFila, f.motivo])).toEqual(comoFacturas.filas.map((f) => [f.filaNum, f.tipoFila, f.motivo]));
    const subtotal = comoNotas.filas.find((f) => f.filaNum === 4)!;
    expect(subtotal).toMatchObject({ tipoFila: "total", valor: -80, clasificador: "Notas crédito · Ventas nacionales" });
    const grupos = control(comoNotas).grupos;
    expect(grupos.map((g) => [g.clasificador, g.subtotalArchivo, g.sumaMovimientos])).toEqual([
      ["Notas crédito · Ventas nacionales", -80, -80],
      ["Notas crédito · Exportaciones", -30, -30],
    ]);
  });

  it("el signo DECLARADO manda sobre la mayoría en un archivo de solo notas crédito", () => {
    const grid = hojaIng([["Ventas", "NC-1", -50], ["Ventas", "NC-2", -30]]);
    // Declaradas en positivo aunque vengan en negativo: se invierten igual (el borrador lo avisa).
    const positivo = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito", signoNotasCredito: "positivo" }, grid);
    expect(positivo.contenido).toMatchObject({ invertido: true, declarado: "positivo", negativos: 2 });
    expect(imputables(positivo.filas).map((f) => f.valor)).toEqual([50, 30]);
    const negativo = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito", signoNotasCredito: "negativo" }, grid);
    expect(negativo.contenido).toMatchObject({ invertido: false, declarado: "negativo" });
    expect(imputables(negativo.filas).map((f) => f.valor)).toEqual([-50, -30]);
  });

  it("archivo mixto con notas crédito en positivo: se invierten las que su concepto o documento nombra", () => {
    const grid = hojaIng([
      ["Ventas", "F-1", 1_000],
      ["Ventas", "NC-1", 80],
      ["Nota Crédito", "D-7", 20],
      ["Ventas", "NC12", 5],
    ]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoNotasCredito: "positivo" }, grid);
    expect(imputables(r.filas).map((f) => [f.clasificador, f.valor, f.signoInvertido ?? false])).toEqual([
      ["Ventas", 1_000, false],
      ["Ventas", -80, true],
      ["Nota Crédito", -20, true],
      ["Ventas", -5, true],
    ]);
    expect(r.contenido).toMatchObject({ declarado: "positivo", notasCredito: { reconocidas: 3, enPositivo: 3, invertidas: 3 } });
    expect(r.sinNotasCreditoReconocidas).toBeUndefined();
  });

  it("archivo mixto declarado en positivo sin ninguna nota crédito reconocible detiene la carga", () => {
    const grid = hojaIng([["Ventas", "F-1", 1_000], ["Ventas", "F-2", 80]]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoNotasCredito: "positivo" }, grid);
    expect(r.sinNotasCreditoReconocidas).toBe(true);
  });

  it("archivo mixto declarado en negativo: no cambia nada y cuenta las que aun así vienen en positivo", () => {
    const grid = hojaIng([["Ventas", "F-1", 1_000], ["Ventas", "NC-1", 80], ["Ventas", "NC-2", -30]]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoNotasCredito: "negativo" }, grid);
    expect(imputables(r.filas).map((f) => f.valor)).toEqual([1_000, 80, -30]);
    expect(r.contenido).toMatchObject({ notasCredito: { reconocidas: 2, enPositivo: 1, invertidas: 0 } });
  });

  it("facturas y archivo mixto se leen exactamente como antes", () => {
    const grid = hojaIng([["Ventas", "F-1", 1_000], ["Ventas", "NC-1", -80], ["Total", null, 920]]);
    const antes = transformarModulo(ING, SPEC_ING, grid);
    for (const contenidoArchivo of ["facturas", "mixto"] as const) {
      const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo }, grid);
      expect(r.filas).toEqual(antes.filas);
      expect(r.contenido).toMatchObject({ contenido: contenidoArchivo, invertido: false, positivos: 1, negativos: 1 });
    }
    expect(antes.contenido).toBeUndefined();
  });

  it("ventas en NEGATIVO (signo contable, Kakaraka): invierte el archivo entero, el total incluido", () => {
    // SIIGO exporta las ventas como créditos y las devoluciones como débitos.
    const grid = hojaIng([
      ["Ventas", "38451", -1_000_000],
      ["Ventas", "38452", -500_000],
      ["Devoluciones", "5663", 25_000],
      ["Devoluciones", "410", 200_000],
      ["Total", null, -1_275_000],
    ]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoVentas: "negativo", signoNotasCredito: "positivo" }, grid);
    expect(imputables(r.filas).map((f) => [f.clasificador, f.valor, f.signoInvertido ?? false])).toEqual([
      ["Ventas", 1_000_000, true],
      ["Ventas", 500_000, true],
      ["Devoluciones", -25_000, true],
      ["Devoluciones", -200_000, true],
    ]);
    expect(r.filas.find((f) => f.tipoFila === "total")).toMatchObject({ valor: 1_275_000, signoInvertido: true });
    expect(control(r).granTotal).toMatchObject({ subtotalArchivo: 1_275_000, sumaMovimientos: 1_275_000, estado: "cuadra" });
    // Las notas «en positivo» con las ventas en negativo ya restan: no hace falta reconocerlas.
    expect(r.contenido).toEqual({
      contenido: "mixto", invertido: true, positivos: 2, negativos: 2, declarado: "positivo", ventas: "negativo",
      notasCredito: { reconocidas: 0, enPositivo: 0, invertidas: 0 },
    });
    expect(r.sinNotasCreditoReconocidas).toBeUndefined();
  });

  it("solo facturas en negativo también se invierten; en positivo se leen como antes", () => {
    const grid = hojaIng([["Ventas", "F-1", -1_000], ["Ventas", "F-2", -200]]);
    const negativo = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "facturas", signoVentas: "negativo" }, grid);
    expect(imputables(negativo.filas).map((f) => f.valor)).toEqual([1_000, 200]);
    expect(negativo.contenido).toMatchObject({ invertido: true, ventas: "negativo" });
    const positivo = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "facturas", signoVentas: "positivo" }, grid);
    expect(positivo.filas).toEqual(transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "facturas" }, grid).filas);
    expect(positivo.contenido).toMatchObject({ invertido: false, ventas: "positivo" });
    // El signo de las ventas no aplica a un archivo de solo notas crédito.
    const notas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_credito", signoNotasCredito: "negativo", signoVentas: "negativo" }, hojaIng([["Ventas", "NC-1", -50]]));
    expect(imputables(notas.filas).map((f) => f.valor)).toEqual([-50]);
    expect(notas.contenido).not.toHaveProperty("ventas");
  });

  it("mixto con ventas y notas crédito en negativo: se invierte el archivo y a las notas se les devuelve el signo", () => {
    const grid = hojaIng([["Ventas", "F-1", -1_000], ["Ventas", "NC-1", -80]]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoVentas: "negativo", signoNotasCredito: "negativo" }, grid);
    expect(imputables(r.filas).map((f) => [f.valor, f.signoInvertido ?? false])).toEqual([[1_000, true], [-80, false]]);
    expect(r.contenido).toMatchObject({ notasCredito: { reconocidas: 1, enPositivo: 1, invertidas: 1 } });
    // Mismo signo que las ventas y ninguna reconocible: la carga no sigue.
    const sinNotas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoVentas: "negativo", signoNotasCredito: "negativo" }, hojaIng([["F", "1", -1_000]]));
    expect(sinNotas.sinNotasCreditoReconocidas).toBe(true);
  });

  it("mixto con ventas en negativo: una nota que vino como las ventas queda sumando y se cuenta", () => {
    const grid = hojaIng([["Ventas", "F-1", -1_000], ["Ventas", "NC-1", 30], ["Ventas", "NC-2", -20]]);
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "mixto", signoVentas: "negativo", signoNotasCredito: "positivo" }, grid);
    expect(imputables(r.filas).map((f) => f.valor)).toEqual([1_000, -30, 20]);
    expect(r.contenido).toMatchObject({ notasCredito: { reconocidas: 2, enPositivo: 1, invertidas: 0 } });
  });

  it("solo devoluciones en positivo: restan, en su renglón propio, y el total sigue cuadrando", () => {
    const r = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "devoluciones", signoNotasCredito: "positivo" }, hojaIng([
      ["DVM", "264", 50],
      ["DVM", "265", 30],
      ["Exportaciones", "266", 20],
      ["Total", null, 100],
    ]));
    expect(imputables(r.filas).map((f) => [f.clasificador, f.valor])).toEqual([["Devoluciones · DVM", -50], ["Devoluciones · DVM", -30], ["Devoluciones · Exportaciones", -20]]);
    expect(r.filas[0]).toMatchObject({ contenido: "devoluciones", signoInvertido: true });
    expect(r.contenido).toEqual({ contenido: "devoluciones", invertido: true, positivos: 3, negativos: 0, declarado: "positivo" });
    expect(control(r).granTotal).toMatchObject({ subtotalArchivo: -100, sumaMovimientos: -100, estado: "cuadra" });
    const negativas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "devoluciones", signoNotasCredito: "negativo" }, hojaIng([["DVM", "264", -50]]));
    expect(imputables(negativas.filas).map((f) => f.valor)).toEqual([-50]);
  });

  it("solo notas débito: suman en su renglón propio; en negativo se cambian a positivo", () => {
    const positivas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_debito", signoVentas: "positivo" }, hojaIng([["NDM", "49", 40], ["NDM", "50", 10]]));
    expect(imputables(positivas.filas).map((f) => [f.clasificador, f.valor, f.contenido, f.signoInvertido])).toEqual([
      ["Notas débito · NDM", 40, "notas_debito", undefined],
      ["Notas débito · NDM", 10, "notas_debito", undefined],
    ]);
    const negativas = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "notas_debito", signoVentas: "negativo" }, hojaIng([["NDM", "49", -40], ["Total", null, -40]]));
    expect(imputables(negativas.filas).map((f) => [f.valor, f.signoInvertido])).toEqual([[40, true]]);
    expect(negativas.contenido).toEqual({ contenido: "notas_debito", invertido: true, positivos: 0, negativos: 1, ventas: "negativo" });
  });

  it("con un agrupador único el renglón se llama como el tipo de archivo; en uno mixto queda «GLOBAL»", () => {
    const grid = hojaIng([["x", "1", 40]]);
    const global = { ...SPEC_ING, columnas: { ...SPEC_ING.columnas, concepto: 0 }, clasificadorModo: "global" as const };
    const renglon = (extra: Partial<SpecModulo>) => imputables(transformarModulo(ING, { ...global, ...extra }, grid).filas).map((f) => f.clasificador);
    expect(renglon({ contenidoArchivo: "devoluciones", signoNotasCredito: "positivo" })).toEqual(["Devoluciones · GLOBAL"]);
    expect(renglon({ contenidoArchivo: "notas_debito", signoVentas: "positivo" })).toEqual(["Notas débito · GLOBAL"]);
    expect(renglon({ contenidoArchivo: "notas_credito", signoNotasCredito: "positivo" })).toEqual(["Notas crédito · GLOBAL"]);
    expect(renglon({ contenidoArchivo: "facturas", signoVentas: "positivo" })).toEqual(["Facturas · GLOBAL"]);
    expect(renglon({ contenidoArchivo: "mixto", signoVentas: "positivo", signoNotasCredito: "negativo" })).toEqual(["GLOBAL"]);
    // Con columna de agrupador, las facturas conservan lo que trae el archivo.
    const conColumna = transformarModulo(ING, { ...SPEC_ING, contenidoArchivo: "facturas", signoVentas: "positivo" }, grid);
    expect(imputables(conColumna.filas).map((f) => [f.clasificador, f.datos.concepto])).toEqual([["x", "x"]]);
  });

  it("un módulo que no pregunta el contenido lo ignora", () => {
    const grid = hoja([ENC, ["Materia prima", "REF-1", "Tornillo", 10, 100, 1000]]);
    const conCampo = transformarModulo(INV, { ...SPEC, contenidoArchivo: "notas_credito" }, grid);
    expect(conCampo).toEqual(transformarModulo(INV, SPEC, grid));
  });
});

describe("valor por fórmula · la negrita se mira en las columnas de la fórmula", () => {
  const ING = MODULOS_IMPORT.ING;
  // NATURFAR (HGI): sin columna del valor (Subtotal − Dcto.) ni agrupador, y los totales en negrita.
  const ENC_HGI: CeldaCruda[] = ["Cliente", "Nombre", "Número", "Subtotal", "Dcto. Prods.", "Dcto. Cial."];
  const F = (cliente: string | null, nombre: string | null, numero: CeldaCruda, sub: number, d1 = 0, d2 = 0): CeldaCruda[] => [cliente, nombre, numero, sub, d1, d2];
  const FACTURAS = [F("900", "Uno", 101, 1_000, 100), F("901", "Dos", 102, 2_000, 0, 50), F("902", "Tres", 103, 500), F("903", "Cuatro", 104, 700, 20)];
  const VALORES = [900, 1_950, 500, 680];
  const MES = F(null, "Total Mes:", null, 4_200, 120, 50);
  const GENERAL = F(null, "TOTAL GENERAL", null, 4_200, 120, 50);
  const SPEC_HGI: SpecModulo = {
    hoja: "Ventas", filaEncabezado: 1, primeraFilaDatos: 2, clasificadorModo: "global",
    columnas: { concepto: 0, documento: 3, tercero: 1, fecha: 0, valor: 0 },
    valorFormula: [{ columna: 4, signo: "+" }, { columna: 5, signo: "-" }, { columna: 6, signo: "-" }],
    contenidoArchivo: "facturas", signoVentas: "positivo", subtotales: "nunca",
  };
  const NEGRITA = [true, true, true, true, true, true];
  const NORMAL = [false, false, false, false, false, false];
  const leer = (filas: CeldaCruda[][], negrita: boolean[][], extra: Partial<SpecModulo> = {}) =>
    transformarModulo(ING, { ...SPEC_HGI, ...extra }, { nombre: "Ventas", filas: [ENC_HGI, ...filas], negrita: [NEGRITA, ...negrita] });
  const suman = (r: ReturnType<typeof leer>) => (r.filas as FilaStagingModulo[]).filter((f) => esImputable(f)).map((f) => f.valor);
  const sinDocumento = FACTURAS.map((f) => [f[0], f[1], null, ...f.slice(3)]);

  it("«No trae totales»: las filas de total en negrita no suman y quedan en el borrador", () => {
    const r = leer([...FACTURAS, MES, GENERAL], [NORMAL, NORMAL, NORMAL, NORMAL, NEGRITA, NEGRITA]);
    expect(suman(r)).toEqual(VALORES);
    expect(r.filas.slice(4)).toMatchObject([{ tipoFila: "agrupadora", motivo: "negrita" }, { tipoFila: "agrupadora", motivo: "negrita" }]);
    expect(r.contenido).toMatchObject({ positivos: 4 });
  });

  it("el total que la lectura reconoce por su rótulo conserva su control", () => {
    const general = F("TOTAL GENERAL", null, null, 4_200, 120, 50);
    const r = leer([...FACTURAS, MES, general], [NORMAL, NORMAL, NORMAL, NORMAL, NEGRITA, NEGRITA], { subtotales: "rotulo" });
    expect(suman(r)).toEqual(VALORES);
    expect(r.filas.map((f) => f.tipoFila).slice(4)).toEqual(["agrupadora", "total"]);
    expect(r.filas[5].valor).toBe(4_030);
  });

  it("una factura resaltada suma: trae su documento, o solo una de sus cifras va en negrita", () => {
    expect(suman(leer(FACTURAS, [NEGRITA, NORMAL, NORMAL, NORMAL]))).toEqual(VALORES);
    expect(suman(leer(sinDocumento, [[true, true, true, true, false, false], NORMAL, NORMAL, NORMAL]))).toEqual(VALORES);
    // Un texto sin número en la columna del documento («Nro. Clientes») no es un documento.
    const conTexto = [...FACTURAS, [null, "TOTAL GENERAL", "Nro. Clientes", 4_200, 120, 50]];
    expect(suman(leer(conTexto, [NORMAL, NORMAL, NORMAL, NORMAL, NEGRITA]))).toEqual(VALORES);
  });

  it("si la mayoría del archivo va en negrita, la negrita no separa nada", () => {
    expect(suman(leer(sinDocumento, [NEGRITA, NEGRITA, NEGRITA, NORMAL]))).toEqual(VALORES);
  });
});

describe("el mismo total impreso dos veces, sin negrita", () => {
  it("«Automática»: ninguna de las dos copias suma y el archivo queda con un solo gran total", () => {
    const filas: CeldaCruda[][] = [
      ENC,
      ["Materia prima", "REF-1", "Tornillo", 10, 100, 1000],
      ["Producto terminado", "REF-2", "Mesa", 1, 900, 900],
      ["Repuestos", "REF-3", "Motor", 1, 700, 700],
      ["Empaques", "REF-4", "Caja", 4, 100, 400],
      ["Total mes", null, null, null, null, 3000],
      ["Total general", null, null, null, null, 3000],
    ];
    const r = transformarModulo(INV, SPEC, hoja(filas));
    expect((r.filas as FilaStagingModulo[]).filter((f) => esImputable(f)).map((f) => f.valor)).toEqual([1000, 900, 700, 400]);
    expect(r.filas.filter((f) => f.motivo?.startsWith("gran_total"))).toHaveLength(1);
  });
});
