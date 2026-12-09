import { describe, expect, it } from "vitest";
import { fmtContable } from "@/lib/format";
import { filtrarFilasDetalleModulo } from "./filtros-detalle-modulo";
import { celdaSinValor, columnasVisiblesDetalle, fechaDeCelda, soltarFiltrosYOrden, textoCeldaDetalle, tituloCeldaDetalle, valorColumnaDetalle, valorOrdenFiltroDetalle, vistaColumnasDetalle } from "./celda-detalle-modulo";

const SALDO = { nombre: "total", tipo: "moneda", esValor: true };
const edad = (etiqueta: string) => ({ nombre: `_edades:${etiqueta}`, tipo: "moneda", familia: { clave: "_edades", etiqueta } });
const FECHA = { nombre: "fecha", tipo: "fecha" };

// Auxiliar SIESA de Zarzal (CxC), tercero 1000414786: el ERP imprime el total del documento en
// $0 y su saldo en el rango; la cabecera del tercero trae el total del bloque.
const cabecera = { valor: 0, datos: { nit: "1000414786", total: 429476, _edades: { Corriente: -115040, "De 1 a 30": 544516 }, _saldoDeclarado: 429476 } };
const notaCredito = { valor: -25160, datos: { documento: "001-NCM-00492829-000", fecha: "45925", total: 0, _edades: { Corriente: -25160, "De 1 a 30": 0 }, _sumaEdades: -25160, _saldoReportado: 0, _origenValor: "familia" } };
const factura = { valor: 398500, datos: { documento: "001-FVM-00733438-000", fecha: "46008", total: 0, _edades: { Corriente: 0, "De 1 a 30": 398500 }, _sumaEdades: 398500, _saldoReportado: 0, _origenValor: "familia" } };

describe("celda del detalle · saldo", () => {
  it("muestra el saldo que el motor derivó de los rangos, no el $0 del archivo", () => {
    expect(valorColumnaDetalle(notaCredito, SALDO)).toBe(-25160);
    expect(textoCeldaDetalle(valorColumnaDetalle(factura, SALDO), SALDO)).toBe(fmtContable(398500));
    expect(tituloCeldaDetalle(notaCredito, SALDO)).toBe(`Suma de los rangos de vencimiento; el archivo traía ${fmtContable(0)} en esta columna.`);
  });

  it("la cabecera del tercero conserva el total que declara para su bloque", () => {
    expect(valorColumnaDetalle(cabecera, SALDO)).toBe(429476);
    expect(tituloCeldaDetalle(cabecera, SALDO)).toBeUndefined();
  });

  it("sin la marca de columna del valor se lee lo que trae el archivo (Inventarios, Nómina)", () => {
    expect(valorColumnaDetalle(notaCredito, { nombre: "total", tipo: "moneda" })).toBe(0);
  });

  it("un saldo en divisa se explica con la TRM", () => {
    const usd = { valor: 272005415.97, datos: { total: 72398.09, _saldoDivisa: 72398.09, _moneda: "USD", _trm: 3757.08, _origenValor: "columna" } };
    expect(valorColumnaDetalle(usd, SALDO)).toBe(272005415.97);
    expect(tituloCeldaDetalle(usd, SALDO)).toContain("USD");
    expect(tituloCeldaDetalle(usd, SALDO)).toContain("TRM");
  });

  it("el filtro compara contra el mismo saldo que se ve", () => {
    const filas = [cabecera, notaCredito, factura] as unknown as { valor: number; datos: Record<string, string | number | null> }[];
    expect(filtrarFilasDetalleModulo(filas, [SALDO], { total: "< 0" }, valorColumnaDetalle)).toEqual([notaCredito]);
  });
});

describe("celda del detalle · rangos y fechas", () => {
  it("lee el rango del mapa y deja en blanco los que no aplican", () => {
    expect(valorColumnaDetalle(factura, edad("De 1 a 30"))).toBe(398500);
    expect(textoCeldaDetalle(valorColumnaDetalle(factura, edad("Corriente")), edad("Corriente"))).toBe("—");
    expect(valorColumnaDetalle(factura, edad("De 361 o mas"))).toBeNull();
  });

  it("muestra la fecha dd/mm/aaaa aunque llegue como serial de Excel", () => {
    expect(textoCeldaDetalle(notaCredito.datos.fecha, FECHA)).toBe("25/09/2025");
    expect(textoCeldaDetalle("2025-12-27", FECHA)).toBe("27/12/2025");
    expect(textoCeldaDetalle("NACIONALES", FECHA)).toBe("NACIONALES");
    expect(fechaDeCelda("46008")).toBe("2025-12-17");
    expect(fechaDeCelda(new Date(Date.UTC(2025, 11, 31)))).toBe("2025-12-31");
  });
});

describe("columnas visibles del detalle", () => {
  it("oculta lo vacío y los rangos que no suman; nunca el valor ni el clasificador", () => {
    // Aceros Mapa (SIESA): trae NIT y saldo, el cupo de crédito y los posfechados, sin DV ni rangos altos.
    const conCupo = { valor: -79246, datos: { nit: "800161633", total: -79246, _edades: { Cupo: 150_000_000, Posfechados: 0 }, _origenValor: "columna" } };
    const columnas = [
      { nombre: "cuenta", tipo: "texto" },
      { nombre: "nit", tipo: "texto" },
      { nombre: "dv", tipo: "texto" },
      SALDO,
      edad("Corriente"),
      edad("De 1 a 30"),
      edad("De 361 o mas"),
      edad("Cupo"),
      edad("Posfechados"),
    ];
    const { visibles, ocultas } = columnasVisiblesDetalle(columnas, [cabecera, notaCredito, factura, conCupo], ["cuenta"]);
    expect(visibles.map((c) => c.nombre)).toEqual(["cuenta", "nit", "total", "_edades:Corriente", "_edades:De 1 a 30"]);
    expect(ocultas.map((c) => c.nombre)).toEqual(["dv", "_edades:De 361 o mas", "_edades:Cupo", "_edades:Posfechados"]);
  });
});

describe("«Ocultar rangos» en el detalle", () => {
  // DERMAPAU, Cartera: documento, días y saldo, seis rangos con dato y uno vacío.
  const DIAS = { nombre: "diasVencidos", tipo: "numero" };
  const DV = { nombre: "dv", tipo: "texto" };
  const rangos = ["1-30", "31-60", "61-90", "91-180", "181-360", "Vigente"].map(edad);
  const todas = [DIAS, SALDO, DV, ...rangos, edad("Más de 360")];
  const visibles = [DIAS, SALDO, ...rangos];
  const ocultas = [DV, edad("Más de 360")];

  it("con los rangos a la vista no cambia nada y los cuenta", () => {
    const v = vistaColumnasDetalle({ todas, visibles, ocultas, verTodas: false, ocultarRangos: false });
    expect(v.columnas).toEqual(visibles);
    expect(v.ocultas).toEqual(ocultas);
    expect(v.rangos).toBe(6);
  });

  it("los esconde y «Mostrar todas las columnas» ya no los cuenta", () => {
    const v = vistaColumnasDetalle({ todas, visibles, ocultas, verTodas: false, ocultarRangos: true });
    expect(v.columnas.map((c) => c.nombre)).toEqual(["diasVencidos", "total"]);
    expect(v.ocultas.map((c) => c.nombre)).toEqual(["dv"]);
    expect(v.rangos).toBe(6);
  });

  it("con todas las columnas a la vista, esconde también los rangos vacíos", () => {
    const v = vistaColumnasDetalle({ todas, visibles, ocultas, verTodas: true, ocultarRangos: true });
    expect(v.columnas.map((c) => c.nombre)).toEqual(["diasVencidos", "total", "dv"]);
    expect(v.rangos).toBe(7);
  });

  it("un módulo sin rangos no tiene botón", () => {
    const v = vistaColumnasDetalle({ todas: [DIAS, SALDO], visibles: [DIAS, SALDO], ocultas: [], verTodas: false, ocultarRangos: false });
    expect(v.rangos).toBe(0);
  });

  it("suelta el filtro y el orden de un rango escondido, y nada más", () => {
    const nombres = new Set(rangos.map((c) => c.nombre));
    const filtros = { "_edades:1-30": "> 0", diasVencidos: "> 90" };
    const r = soltarFiltrosYOrden(filtros, { columna: "_edades:31-60", direccion: "asc" }, nombres);
    expect(r.filtros).toEqual({ diasVencidos: "> 90" });
    expect(r.orden).toBeNull();
    // Sin nada que soltar, los mismos objetos: la tabla no vuelve a pedir sus filas.
    const sinRangos = { diasVencidos: "> 90" };
    const orden = { columna: "total", direccion: "desc" };
    const igual = soltarFiltrosYOrden(sinRangos, orden, nombres);
    expect(igual.filtros).toBe(sinRangos);
    expect(igual.orden).toBe(orden);
  });
});

describe("celdaSinValor", () => {
  it("es exactamente lo que textoCeldaDetalle pinta «—»", () => {
    const TEXTO = { nombre: "referencia", tipo: "texto" };
    const casos: [string | number | null, { nombre: string; tipo: string; familia?: { clave: string; etiqueta: string } }][] = [
      [null, TEXTO], ["", TEXTO], ["0000126", TEXTO], [0, SALDO], [0, edad("Corriente")], [25160, edad("Corriente")], ["", FECHA],
    ];
    for (const [valor, columna] of casos) {
      expect(celdaSinValor(valor, columna), `${String(valor)} · ${columna.nombre}`).toBe(textoCeldaDetalle(valor, columna) === "—");
    }
  });
});

describe("celda del detalle · diferencia de cantidad × valor unitario", () => {
  const diferencia = { nombre: "_diferencia", tipo: "moneda", calculada: { resultado: "valorTotal", producto: ["cantidad", "valorUnitario"] as [string, string] } };
  const fila = (valorTotal: number, cantidad: number | null, valorUnitario: number | null) => ({ valor: valorTotal, datos: { valorTotal, cantidad, valorUnitario } });

  it("muestra cuánto no cuadra, con su signo, y «—» cuando cuadra o falta un dato", () => {
    expect(valorColumnaDetalle(fila(757803.72, 3, 228899.236666), diferencia)).toBe(71106.01);
    expect(valorColumnaDetalle(fila(386200.4, 4, 103045.3), diferencia)).toBe(-25980.8);
    expect(valorColumnaDetalle(fila(300, 3, 100), diferencia)).toBeNull();
    expect(valorColumnaDetalle(fila(300, null, 100), diferencia)).toBeNull();
    expect(textoCeldaDetalle(valorColumnaDetalle(fila(300, 3, 100), diferencia), diferencia)).toBe("—");
    expect(tituloCeldaDetalle(fila(300, 3, 100), diferencia)).toBe("Cuadra con cantidad × valor unitario.");
  });

  it("se ordena y se filtra por el tamaño de la diferencia, sin importar el signo", () => {
    const filas = [fila(1010, 1, 1000), fila(386200.4, 4, 103045.3), fila(757803.72, 3, 228899.236666), fila(300, 3, 100)];
    expect(filas.map((f) => valorOrdenFiltroDetalle(f, diferencia))).toEqual([10, 25980.8, 71106.01, null]);
    const grandes = filtrarFilasDetalleModulo(filas, [diferencia], { _diferencia: "> 1000" }, valorOrdenFiltroDetalle);
    expect(grandes.map((f) => f.valor)).toEqual([386200.4, 757803.72]);
    // Las demás columnas no cambian: se ordenan y filtran con su valor de siempre.
    expect(valorOrdenFiltroDetalle(fila(-300, 3, 100), { nombre: "valorTotal", tipo: "moneda" })).toBe(-300);
  });
});
