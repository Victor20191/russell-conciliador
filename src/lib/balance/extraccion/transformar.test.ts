import { describe, it, expect } from "vitest";
import {
  parseNumeroFlexible,
  normalizarCodigo,
  controlConcuerda,
  elegirMovimiento,
  marcarSubtotalesDuplicados,
  reclasificarRepetidos,
  construirCuadre,
  transformarTabular,
  validarDirecta,
  ajustarPrimeraFilaDatos,
  resolverCuentaDeReferencia,
  REGLA_SALDO_SIN_TERCERO,
  REGLA_TERCEROS_NO_SUMAN_CUENTA,
  type ParamsExtraccion,
} from "./transformar";
import type { MappingSpec } from "./esquema";
import type { GridHoja } from "./ingesta";
import { reclasificarHuerfanas } from "../borrador";

describe("subtotales al pie en negrita", () => {
  it("conserva las cuentas de un reporte paginado y no las captura como terceros", () => {
    const filas: GridHoja["filas"] = [["Código", "Nombre", "SI", "DB", "CR", "Saldo"]];
    const negrita: boolean[][] = [Array(6).fill(true)];
    const cuentas: string[] = [];
    for (let i = 0; i < 24; i++) {
      const credito = i >= 12;
      const padre = String((credito ? 220500 : 110500) + i);
      const codigo = `${padre}01`;
      cuentas.push(codigo);
      const montos = [0, credito ? 0 : 100, credito ? 100 : 0, credito ? -100 : 100];
      filas.push([codigo, "Cuenta contable", ...montos]);
      negrita.push(Array(6).fill(false));
      filas.push([`${i % 2 ? "SUBTOTAL" : "TOTAL"} ${padre}`, "Subtotal de la cuenta", ...montos]);
      negrita.push(Array(6).fill(true));
    }
    filas.push(["", "Totales Prueba", 0, 1200, 1200, 0]);
    negrita.push(Array(6).fill(true));
    const resultado = transformarTabular(spec(), [{ nombre: "Balance", filas, negrita }], PARAMS);
    expect(resultado.importReady.map((c) => c.code)).toEqual(cuentas);
    expect(resultado.filasTercero ?? []).toHaveLength(0);
    expect(resultado.cuadre.cuadra).toBe(true);
    expect(resultado.cuadre.sumaDebitos).toBe(1200);
    expect(resultado.cuadre.sumaCreditos).toBe(1200);
  });
});

const PARAMS: ParamsExtraccion = {
  nit: "900.451.227-3",
  periodoInicial: "2026-05-01",
  periodoFinal: "2026-05-31",
  estandar: "AUTO",
};

function spec(over: Partial<MappingSpec> = {}): MappingSpec {
  return {
    hoja: "Balance",
    filaEncabezado: 1,
    primeraFilaDatos: 2,
    columnas: { codigo: 1, codigoFragmentos: [], nombre: 2, saldoInicial: 3, debitos: 4, creditos: 5, saldoFinal: 6, saldoFinalDebito: 0, saldoFinalCredito: 0, tercero: 0 },
    signoCredito: "firmado",
    reglaDetalle: { tipo: "prefijo", columna: null, valor: null },
    agregarPorTercero: false,
    prefijoDocumentoTercero: null,
    subtotalesTercero: "auto",
    nit: { valor: null, fuente: "NINGUNO" },
    periodoInicial: { valor: null, fuente: "NINGUNO" },
    periodoFinal: { valor: null, fuente: "NINGUNO" },
    estandar: "AUTO",
    importable: true,
    motivoNoImportable: null,
    excepciones: [],
    confianza: 0.9,
    notas: null,
    ...over,
  };
}

describe("parseNumeroFlexible", () => {
  it("formato es-CO (miles «.», decimal «,»)", () => {
    expect(parseNumeroFlexible("1.234.567,89")).toBe(1234567.89);
    expect(parseNumeroFlexible("1.234")).toBe(1234); // un punto + 3 dígitos → miles
    expect(parseNumeroFlexible("12,5")).toBe(12.5); // una coma + ≤2 → decimal
  });
  it("formato US (miles «,», decimal «.»)", () => {
    expect(parseNumeroFlexible("1,234,567.89")).toBe(1234567.89);
    expect(parseNumeroFlexible("1,500")).toBe(1500); // una coma + 3 dígitos → miles
    expect(parseNumeroFlexible("1.50")).toBe(1.5);
  });
  it("COP, $, paréntesis y signo", () => {
    expect(parseNumeroFlexible("$ 1.000")).toBe(1000);
    expect(parseNumeroFlexible("1.234.567 COP")).toBe(1234567);
    expect(parseNumeroFlexible("(2.000)")).toBe(-2000);
    expect(parseNumeroFlexible("-1.234,50")).toBe(-1234.5);
  });
  it("vacío→0, no numérico→null", () => {
    expect(parseNumeroFlexible("")).toBe(0);
    expect(parseNumeroFlexible("abc")).toBeNull();
  });
});

describe("normalizarCodigo", () => {
  it("conserva ceros iniciales y quita puntos/espacios", () => {
    expect(normalizarCodigo("0110.05")).toBe("011005");
    expect(normalizarCodigo(" 11 05 05 ")).toBe("110505");
    expect(normalizarCodigo(110505)).toBe("110505");
  });
  it("extrae el código cuando viene EMBEBIDO en el nombre", () => {
    expect(normalizarCodigo("11050501 - Caja General")).toBe("11050501");
    expect(normalizarCodigo("11100501 - Bancolombia Cuenta Corriente Nro.613-748953-32")).toBe("11100501");
  });
  it("concatena el código PUC en notación de GUIONES (todos los tramos numéricos)", () => {
    expect(normalizarCodigo("1105-05-04")).toBe("11050504");
    expect(normalizarCodigo("1130-05-04")).toBe("11300504");
    expect(normalizarCodigo("1305-05-05")).toBe("13050505");
    expect(normalizarCodigo("1105-10-19")).toBe("11051019");
    // NO se confunde con «código - nombre» (tras el guion hay TEXTO): token inicial.
    expect(normalizarCodigo("11050501 - Caja General")).toBe("11050501");
    // NO se confunde con el DETALLE POR TERCERO (`-0-` de 1 díg y/o NIT ≥7 díg): trunca.
    expect(normalizarCodigo("120520-0-00-800011002")).toBe("120520");
    expect(normalizarCodigo("11100501-0-00")).toBe("11100501");
    expect(normalizarCodigo("135515-0-00")).toBe("135515");
  });
  it("quita el sufijo alfabético (INAC/A/AS)", () => {
    expect(normalizarCodigo("236550INAC")).toBe("236550");
    expect(normalizarCodigo("23680503A")).toBe("23680503");
  });
  it("un rótulo de texto puro no produce código numérico (se excluirá)", () => {
    expect(/^\d+$/.test(normalizarCodigo("TOTAL ACTIVOS"))).toBe(false);
  });

  it("extrae el código de subtotales «al final» (TOTAL 110505 → 110505)", () => {
    expect(normalizarCodigo("TOTAL 110505")).toBe("110505");
    expect(normalizarCodigo("SUBTOTAL 1105")).toBe("1105");
    expect(normalizarCodigo("Total: 11 05 05")).toBe("110505");
  });
});

describe("construirCuadre · partida doble", () => {
  const totales = { detectado: true, debitos: 100, creditos: 100 };
  it("cuadra cuando Σ débitos = Σ créditos (≤ 1 COP)", () => {
    const c = construirCuadre(totales, 100, 100);
    expect(c.partidaDobleCuadra).toBe(true);
    expect(c.diferenciaPartidaDoble).toBe(0);
  });
  it("NO cuadra ante cualquier diferencia, sin tolerancia de %", () => {
    // 164M sobre 175 mil M es < 0,1 %, pero igual debe marcarse descuadrado.
    const c = construirCuadre({ detectado: true, debitos: 175_593_035_623, creditos: 175_757_323_542 }, 175_593_035_623, 175_757_323_542);
    expect(c.partidaDobleCuadra).toBe(false);
    expect(c.diferenciaPartidaDoble).toBe(175_593_035_623 - 175_757_323_542);
  });
  it("1 COP de diferencia se tolera (redondeo)", () => {
    expect(construirCuadre(totales, 100, 101).partidaDobleCuadra).toBe(true);
    expect(construirCuadre(totales, 100, 102).partidaDobleCuadra).toBe(false);
  });
});

describe("controlConcuerda", () => {
  it("cuadra en convención firmada", () => {
    expect(controlConcuerda(1000, 500, 0, 1500)).toBe(true); // débito
    expect(controlConcuerda(-2000, 0, 1000, -3000)).toBe(true); // crédito firmado
  });
  it("cuadra en convención magnitud (orientación inversa)", () => {
    expect(controlConcuerda(2000, 0, 1000, 3000)).toBe(true); // crédito en magnitud
  });
  it("descuadre real falla ambas orientaciones", () => {
    expect(controlConcuerda(1000, 0, 500, 800)).toBe(false);
  });
});

describe("marcarSubtotalesDuplicados", () => {
  it("marca la cuenta de 6 díg cuyas 4 columnas = una de 8 díg del mismo grupo (caso 141006/14101004)", () => {
    const filas = [
      { codigo: "141006", saldoInicial: 9531, debitos: 0, creditos: 0, saldoFinal: 9531 },
      { codigo: "14101004", saldoInicial: 9531, debitos: 0, creditos: 0, saldoFinal: 9531 },
      { codigo: "141001", saldoInicial: 100, debitos: 0, creditos: 0, saldoFinal: 100 }, // sin gemelo
    ];
    expect([...marcarSubtotalesDuplicados(filas)].map((f) => f.codigo)).toEqual(["141006"]);
  });
  it("no marca si las columnas difieren o todo es 0", () => {
    expect(
      marcarSubtotalesDuplicados([
        { codigo: "141006", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 0 }, // todo 0
        { codigo: "14101004", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 0 },
        { codigo: "220505", saldoInicial: 100, debitos: 0, creditos: 0, saldoFinal: 100 },
        { codigo: "22050501", saldoInicial: 200, debitos: 0, creditos: 0, saldoFinal: 200 }, // valor distinto
      ]).size,
    ).toBe(0);
  });
  // AUTOLLANTAS NUTIBARA: 110510 CAJAS MENORES y 11050505 CAJA BASE, ambas sin movimiento
  // y con $3.500.000. La 1105 del archivo (24.238.967) solo cuadra contando las dos.
  const cajas = [
    { codigo: "11050501", saldoInicial: 0, debitos: 611183474, creditos: 593944507, saldoFinal: 17238967 },
    { codigo: "11050505", saldoInicial: 3500000, debitos: 0, creditos: 0, saldoFinal: 3500000 },
    { codigo: "110510", saldoInicial: 3500000, debitos: 0, creditos: 0, saldoFinal: 3500000 },
  ];
  it("no marca la de 6 díg si el total del grupo de 4 díg solo cuadra contándola (110510 / 11050505)", () => {
    const total1105 = { codigo: "1105", saldoInicial: 7000000, debitos: 611183474, creditos: 593944507, saldoFinal: 24238967 };
    expect(marcarSubtotalesDuplicados(cajas, [total1105]).size).toBe(0);
  });
  it("sin total del grupo, o con uno ambiguo, rige solo la firma", () => {
    expect([...marcarSubtotalesDuplicados(cajas)].map((f) => f.codigo)).toEqual(["110510"]);
    const sucursal = { codigo: "1105", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 24238967 };
    expect([...marcarSubtotalesDuplicados(cajas, [sucursal, { ...sucursal }])].map((f) => f.codigo)).toEqual(["110510"]);
  });
  it("con el total del grupo, el duplicado real se sigue marcando (141006 / 14101004)", () => {
    const filas = [
      { codigo: "141006", saldoInicial: 9531, debitos: 0, creditos: 0, saldoFinal: 9531 },
      { codigo: "14101004", saldoInicial: 9531, debitos: 0, creditos: 0, saldoFinal: 9531 },
    ];
    const total1410 = { codigo: "1410", saldoInicial: 9531, debitos: 0, creditos: 0, saldoFinal: 9531 };
    expect([...marcarSubtotalesDuplicados(filas, [total1410])].map((f) => f.codigo)).toEqual(["141006"]);
  });
});

describe("reclasificarRepetidos", () => {
  it("la 2ª aparición consecutiva del mismo código pasa de agrupadora a movimiento", () => {
    const filas = [
      { filaNum: 1, codigo: "1105", tipoFila: "agrupadora" as const },
      { filaNum: 2, codigo: "1105", tipoFila: "agrupadora" as const },
      { filaNum: 3, codigo: "110505", tipoFila: "movimiento" as const },
    ];
    const cambiadas = reclasificarRepetidos(filas);
    expect(cambiadas.map((f) => f.filaNum)).toEqual([2]);
    expect(filas[0].tipoFila).toBe("agrupadora"); // la primera se conserva como encabezado
    expect(filas[1].tipoFila).toBe("movimiento"); // la repetición pasa a movimiento
  });
  it("no toca códigos que no se repiten", () => {
    const filas = [
      { filaNum: 1, codigo: "1105", tipoFila: "agrupadora" as const },
      { filaNum: 2, codigo: "1110", tipoFila: "agrupadora" as const },
    ];
    expect(reclasificarRepetidos(filas)).toHaveLength(0);
  });
});

describe("elegirMovimiento", () => {
  it("conserva el signo cuando la identidad firmada explica el saldo", () => {
    expect(elegirMovimiento(14_900_064.22, -8_829_085.77, 449_106, 5_621_872.45)).toEqual({ db: -8_829_085.77, cr: 449_106 });
    expect(elegirMovimiento(0, 1000, 0, 1000)).toEqual({ db: 1000, cr: 0 }); // débito normal, sin cambio
  });
  it("cae a magnitud cuando el signo NO explica el saldo (SAP / nota débito)", () => {
    expect(elegirMovimiento(-100, 0, -900, -1000)).toEqual({ db: 0, cr: 900 }); // crédito firmado-negativo
    expect(elegirMovimiento(0, -50, 0, 50)).toEqual({ db: 50, cr: 0 }); // nota débito con saldo en magnitud
  });
});

describe("transformarTabular", () => {
  const hoja: GridHoja = {
    nombre: "Balance",
    filas: [
      ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
      [11, "DISPONIBLE", 0, 0, 0, 1500], // padre (len 2) → excluido
      [110505, "Caja", 1000, 500, 0, 1500], // ✓
      [220505, "Proveedores", -2000, 0, 1000, -3000], // ✓ crédito firmado
      ["TOTAL", "Total activo", "", "", "", 4500], // código no numérico → excluido
      [130505, "Clientes", 1000, 0, 500, 800], // descuadre (800 ≠ 500)
    ],
  };
  const r = transformarTabular(spec(), [hoja], PARAMS);

  it("importa solo filas de detalle que cuadran", () => {
    expect(r.importReady.map((c) => c.code).sort()).toEqual(["110505", "220505"]);
    const caja = r.importReady.find((c) => c.code === "110505")!;
    expect(caja).toMatchObject({ prevBalance: 1000, balance: 1500, debitos: 500, creditos: 0 });
  });
  it("excluye padres y totales, y reporta descuadres", () => {
    expect(r.resumen.filasExcluidas).toBe(2); // 11 (padre) + TOTAL
    expect(r.resumen.filasDescuadre).toBe(1);
    expect(r.excepciones.some((e) => /Descuadre/.test(e.regla))).toBe(true);
  });
  it("staging: conserva TODAS las filas leídas, clasificadas (no pierde ninguna)", () => {
    // 5 filas de datos (la cabecera no cuenta): nada se descarta, solo se etiqueta.
    expect(r.filasCrudas).toHaveLength(5);
    const tipo = (codigo: string) => r.filasCrudas.find((f) => f.codigo === codigo)?.tipoFila;
    expect(tipo("11")).toBe("agrupadora"); // padre
    expect(tipo("110505")).toBe("movimiento");
    expect(tipo("220505")).toBe("movimiento");
    expect(tipo("130505")).toBe("descuadre"); // movimiento que no cuadró → re-etiquetado
    // La fila TOTAL (código no numérico) queda como "total" con codigo vacío.
    expect(r.filasCrudas.find((f) => f.tipoFila === "total")?.codigo).toBe("");
  });
  it("la cabecera usa los parámetros del modal (PARAMETRO)", () => {
    expect(r.cabecera.nit).toEqual({ valor: "900.451.227-3", fuente: "PARAMETRO" });
    expect(r.cabecera.periodoFinal.valor).toBe("2026-05-31");
  });

  it("adopta el código EMBEBIDO en el nombre cuando la columna de código va vacía (agrupadoras sin código propio)", () => {
    // Formato donde las AGRUPADORAS traen su código pegado al nombre («1105 - CAJA») y la
    // columna de código solo trae el de las HOJAS. Sin el fallback, las agrupadoras quedan
    // sin código y se pierden como «total».
    const hojaEmb: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        ["", "1105 - CAJA", 2000, 0, 0, 2000], // agrupadora: código SOLO en el nombre
        ["11051001", "ADMINISTRACION MEDELIN", 2000, 0, 0, 2000], // hoja: código en su columna
        ["", "Total general", "", "", "", 2000], // sin patrón «código -» → NO adopta código
      ],
    };
    const rr = transformarTabular(spec(), [hojaEmb], PARAMS);
    const caja = rr.filasCrudas.find((f) => f.nombre === "CAJA");
    expect(caja?.codigo).toBe("1105"); // adoptó el código del nombre
    expect(caja?.nombre).toBe("CAJA"); // el nombre queda sin el prefijo
    const hoja = rr.filasCrudas.find((f) => f.codigo === "11051001");
    expect(hoja?.nombre).toBe("ADMINISTRACION MEDELIN"); // la hoja no se toca
    expect(rr.filasCrudas.find((f) => f.nombre === "Total general")?.codigo).toBe("");
  });

  it("regla de detalle «movimiento»: toda cuenta numérica se toma como movimiento (lista plana, sin agrupadoras)", () => {
    const hojaPlana: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        ["11", "DISPONIBLE", 1500, 0, 0, 1500], // con «prefijo» sería agrupadora (prefijo de 110505)
        ["110505", "Caja", 1000, 500, 0, 1500],
      ],
    };
    const rr = transformarTabular(spec({ reglaDetalle: { tipo: "movimiento", columna: null, valor: null } }), [hojaPlana], PARAMS);
    const tipo = (codigo: string) => rr.filasCrudas.find((f) => f.codigo === codigo)?.tipoFila;
    expect(tipo("11")).toBe("movimiento"); // NO se agrupa aunque sea prefijo de 110505
    expect(tipo("110505")).toBe("movimiento");
  });

  it("concatena el código PUC FRAGMENTADO en varias columnas (SIIGO auxiliares)", () => {
    const hojaFrag: GridHoja = {
      nombre: "Balance",
      filas: [
        ["GRUPO", "CUENTA", "SUBCUENTA", "AUXILIAR", "SUBAUXILIAR", "Descripción", "Saldo anterior", "Débito", "Crédito", "Nuevo saldo"],
        ["1", "", "", "", "", "ACTIVO", 1700, 600, 50, 2250], // clase → agrupadora
        ["11", "05", "05", "", "", "CAJA GENERAL", 1000, 500, 0, 1500], // 110505
        ["11", "05", "10", "01", "", "OFICINA MEDELLIN", 500, 0, 0, 500], // 11051001
        [11, 10, 5, "", "", "BANCOLOMBIA", 200, 100, 50, 250], // fragmentos NUMÉRICOS (cero perdido)
      ],
    };
    const s = spec({ columnas: { ...spec().columnas, codigo: 0, codigoFragmentos: [1, 2, 3, 4, 5], nombre: 6, saldoInicial: 7, debitos: 8, creditos: 9, saldoFinal: 10 } });
    const rr = transformarTabular(s, [hojaFrag], PARAMS);
    const cod = (nom: string) => rr.filasCrudas.find((f) => f.nombre === nom)?.codigo;
    expect(cod("CAJA GENERAL")).toBe("110505");
    expect(cod("OFICINA MEDELLIN")).toBe("11051001");
    expect(cod("BANCOLOMBIA")).toBe("111005"); // 11 + 10 + "05" (cero re-completado)
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "11051001", "111005"]);
  });

  it("ignora codigoFragmentos con índices inválidos ([0]) y usa la columna de código", () => {
    // La IA a veces expresa «sin fragmentos» como [0] (generaliza el 0=ausente de los
    // campos escalares al arreglo). Sin el filtro, el código quedaba vacío en TODAS las
    // filas y el archivo terminaba en 0 cuentas importables (caso CORPO LA MUJER).
    const s = spec({ columnas: { ...spec().columnas, codigoFragmentos: [0] } });
    const rr = transformarTabular(s, [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "220505"]);
  });

  it("fija NIF cuando llega como tipo de balance por defecto", () => {
    const rr = transformarTabular(spec({ estandar: "PCGA" }), [hoja], { ...PARAMS, estandar: "NIF" });
    expect(rr.cabecera.estandar).toBe("NIF");
    expect(rr.resumen.estandar).toBe("NIF");
  });

  it("normaliza créditos negativos (SAP) a magnitud positiva", () => {
    const hojaSap: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        [240805, "IVA", -100, 0, -900, -1000], // crédito firmado negativo; 1000 = 100? -1000=-100+0-900 ✓
      ],
    };
    const rr = transformarTabular(spec(), [hojaSap], PARAMS);
    expect(rr.importReady[0]).toMatchObject({ code: "240805", creditos: 900 });
  });

  it("normaliza por columna: en DÉBITO mayoritariamente + un valor negativo (reversa) se conserva NEGATIVO (contrario) y cuadra", () => {
    // Caso real COMESTIBLES DAN (143560): débito neto −8.829.085,77. En una columna
    // débito mayoritariamente positiva es un valor CONTRARIO: se conserva negativo.
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        [110505, "Caja", 0, 1_000, 0, 1_000], // débito + normal
        [110510, "Bancos", 0, 2_000, 0, 2_000], // débito + normal
        [143560, "Salsas", 14_900_064.22, -8_829_085.77, 449_106, 5_621_872.45], // reversa: débito − (contrario)
      ],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.resumen.filasDescuadre).toBe(0);
    expect(rr.importReady.find((c) => c.code === "143560")).toMatchObject({ debitos: -8_829_085.77, creditos: 449_106, balance: 5_621_872.45 });
  });

  it("normaliza por columna: en HABER mayoritariamente − (SAP firmado), normales suben + y una reversa (Haber +) queda NEGATIVA", () => {
    // MEDIPIEL (SAP BW query): el Haber viene firmado — negativo = crédito normal,
    // positivo = reversa (efecto débito). Se detecta por mayoría y se niega la columna.
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        [11001000, "Banco", 2_039_499_288, 60_388_094_439, -59_642_886_544, 2_784_707_183], // Haber − normal
        [41000000, "Ingresos", -1_000, 0, -500, -1_500], // Haber − normal
        [42000000, "Otros ing", -2_000, 0, -300, -2_300], // Haber − normal
        [26151007, "Provisión fletes", -808_659_348, 0, 808_659_348, 0], // reversa: Haber + (contrario)
      ],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.resumen.filasDescuadre).toBe(0);
    // Crédito normal → magnitud positiva; reversa (Haber +) → crédito NEGATIVO (contrario).
    expect(rr.importReady.find((c) => c.code === "11001000")).toMatchObject({ debitos: 60_388_094_439, creditos: 59_642_886_544, balance: 2_784_707_183 });
    expect(rr.importReady.find((c) => c.code === "26151007")).toMatchObject({ debitos: 0, creditos: -808_659_348, balance: 0 });
  });

  it("elegirMovimiento: conserva los signos (ya normalizados) que cumplen el control; si no, magnitud", () => {
    // Crédito contrario ya normalizado a negativo: cumple el control → se conserva.
    expect(elegirMovimiento(-808_659_348, 0, -808_659_348, 0)).toEqual({ db: 0, cr: -808_659_348 });
    // Débito neto negativo que cumple el control → se conserva.
    expect(elegirMovimiento(14_900_064.22, -8_829_085.77, 449_106, 5_621_872.45)).toEqual({ db: -8_829_085.77, cr: 449_106 });
    // Ninguna orientación con esos signos explica el saldo → magnitud.
    expect(elegirMovimiento(0, -50, 0, 50)).toEqual({ db: 50, cr: 0 });
  });

  it("la suma de cuadre resta la reversa (partida doble cuadra con el origen)", () => {
    const hojaPd: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo anterior", "Débito", "Crédito", "Saldo final"],
        [110505, "Caja", 0, 1000, 0, 1000], // débito normal
        [143560, "Salsas", 100, -1000, 0, -900], // reversa: débito neto −1000
        [240805, "IVA", 0, 0, 0, 0],
        ["TOTAL", "Sumas iguales", "", 0, 0, 0], // gran total del archivo (Σdéb = Σcré)
      ],
    };
    const rr = transformarTabular(spec(), [hojaPd], PARAMS);
    // Σ firmada: 1000 + (−1000) = 0, no 2000 como daría |x|.
    expect(rr.cuadre.sumaDebitos).toBe(0);
    expect(rr.cuadre.diferenciaPartidaDoble).toBe(0);
    expect(rr.cuadre.partidaDobleCuadra).toBe(true);
  });

  it("agrega por tercero sumando los importes aunque el modelo no active agregarPorTercero", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Cli A", 100, 500, 0, 600, "T1"],
        [130505, "Cli B", 200, 200, 0, 400, "T2"],
      ],
    };
    const s = spec({ agregarPorTercero: false, columnas: { ...spec().columnas, tercero: 7 } });
    const rr = transformarTabular(s, [hojaT], PARAMS);
    expect(rr.importReady).toHaveLength(1);
    expect(rr.importReady[0]).toMatchObject({ code: "130505", prevBalance: 300, balance: 1000, debitos: 700 });
  });

  it("balance por tercero: si existe fila consolidada del mismo código, omite el detalle para no doble-contar", () => {
    const B = [true, true, false, false, false, false, false];
    const P = [false, false, false, false, false, false, false];
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Clientes", 100, 500, 0, 600, ""], // consolidado: se usa
        [130505, "Clientes A", 40, 200, 0, 240, "Tercero A"], // detalle duplicado: se omite
        [130505, "Clientes B", 60, 300, 0, 360, "Tercero B"], // detalle duplicado: se omite
        [220505, "Proveedor A", -100, 0, 50, -150, "Proveedor A"], // sin consolidado: se agrega
        [220505, "Proveedor B", -200, 0, 50, -250, "Proveedor B"],
      ],
      negrita: [P, B, P, P, P, P],
    };
    const s = spec({ agregarPorTercero: true, columnas: { ...spec().columnas, tercero: 7 } });
    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["130505", "220505"]);
    expect(rr.importReady.find((c) => c.code === "130505")).toMatchObject({ prevBalance: 100, debitos: 500, creditos: 0, balance: 600 });
    expect(rr.importReady.find((c) => c.code === "220505")).toMatchObject({ prevBalance: -300, debitos: 0, creditos: 100, balance: -400 });
    expect(rr.resumen.filasExcluidas).toBe(2);
    expect(rr.filasCrudas).toHaveLength(3);
    expect(rr.excepciones.some((e) => e.regla === "Detalle por tercero omitido por fila consolidada")).toBe(true);
  });

  it("IGB por terceros: conserva el consolidado marcado Cuenta y omite resúmenes NIT vacíos del mismo código", () => {
    // Layout real de la variante IGB: Rompimiento (A), Tercero (B), código (F),
    // nombre (H) y montos (K:N). La fila Cuenta es el consolidado; las filas sin
    // tercero que reaparecen después son resúmenes de otras jerarquías del reporte.
    const r = (
      rompimiento: string,
      tercero: string,
      codigo: string,
      nombre: string,
      si: number,
      db: number,
      cr: number,
      sf: number,
    ): GridHoja["filas"][number] => [
      rompimiento, tercero, "", "", "", codigo, "", nombre, "", "", si, db, cr, sf,
    ];
    const hojaIgb: GridHoja = {
      nombre: "BC TERCEROS MAYO IGB",
      filas: [
        ["Rompimiento", "Tercero", "", "", "", "Código", "", "Cuenta", "", "", "SI", "DB", "CR", "Saldo"],
        r("Cuenta", "", "21051045", "Obligaciones", -1_979_166_662, 387_500_000, 0, -1_591_666_662),
        r("Auxiliar", "", "21051045", "Obligaciones", -2_169_872_455, 0, 0, -2_169_872_455),
        r("Tercero", "900123456", "21051045", "Obligaciones", -1_000_000_000, 0, 0, -1_000_000_000),
        r("Tercero", "900987654", "21051045", "Obligaciones", -1_169_872_455, 0, 0, -1_169_872_455),
        r("Cuenta", "", "37050545", "Resultado", 0.01, 0, 0, 0.01),
        r("Centro", "", "37050545", "Resultado", -3_534_525_947, 0, 0, -3_534_525_947),
        r("Tercero", "901111111", "37050545", "Resultado", -3_534_525_947, 0, 0, -3_534_525_947),
      ],
    };
    const columnas = {
      ...spec().columnas,
      codigo: 6,
      nombre: 8,
      saldoInicial: 11,
      debitos: 12,
      creditos: 13,
      saldoFinal: 14,
      tercero: 2,
    };
    const s = spec({
      hoja: hojaIgb.nombre,
      columnas,
      reglaDetalle: { tipo: "columna", columna: 1, valor: "Cuenta" },
      agregarPorTercero: false,
    });

    const rr = transformarTabular(s, [hojaIgb], PARAMS);

    expect(rr.importReady).toEqual([
      expect.objectContaining({ code: "21051045", prevBalance: -1_979_166_662, debitos: 387_500_000, creditos: 0, balance: -1_591_666_662 }),
      expect.objectContaining({ code: "37050545", prevBalance: 0.01, debitos: 0, creditos: 0, balance: 0.01 }),
    ]);
    expect(rr.filasCrudas.map((f) => f.filaNum)).toEqual([2, 6]);
    expect(rr.excepciones.some((e) => e.regla === "Resumen por tercero omitido por fila consolidada")).toBe(true);
  });

  it("preserva repeticiones legítimas sin evidencia de detalle por tercero", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Sucursal A", 100, 20, 0, 120, ""],
        [130505, "Sucursal B", 200, 30, 0, 230, ""],
      ],
    };
    const s = spec({ columnas: { ...spec().columnas, tercero: 7 } });
    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady).toHaveLength(1);
    expect(rr.importReady[0]).toMatchObject({ code: "130505", prevBalance: 300, debitos: 50, creditos: 0, balance: 350 });
    expect(rr.filasCrudas).toHaveLength(2);
    expect(rr.excepciones.some((e) => e.regla === "Resumen por tercero omitido por fila consolidada")).toBe(false);
  });

  it("preserva consolidados repetidos si el archivo no identifica una única fila consolidada", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Sucursal A", 100, 20, 0, 120, ""],
        [130505, "Sucursal B", 200, 30, 0, 230, ""],
        [130505, "Detalle informativo", 300, 50, 0, 350, "T-1"],
      ],
    };
    // La regla por prefijo no aporta una marca que permita decidir cuál de las dos
    // filas vacías es consolidada global; se conserva el fallback anterior.
    const s = spec({
      columnas: { ...spec().columnas, tercero: 7 },
      reglaDetalle: { tipo: "prefijo", columna: null, valor: null },
    });
    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady).toHaveLength(1);
    expect(rr.importReady[0]).toMatchObject({ code: "130505", prevBalance: 300, debitos: 50, creditos: 0, balance: 350 });
    expect(rr.filasCrudas).toHaveLength(2);
    expect(rr.excepciones.some((e) => e.regla === "Resumen por tercero omitido por fila consolidada")).toBe(false);
  });

  it("sin fila Cuenta, agrega el detalle NIT como movimiento y conserva rotación aunque el saldo neto sea cero", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Rompimiento", "Tercero", "Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["Cta Nivel 4", "", 135535, "DESCUENTOS TRIBUTARIOS", 0, 50, 50, 0],
        ["NIT", "", 13553501, "Descuento tributario ICA", -100, 50, 0, -50],
        ["NIT", "T-2", 13553501, "Descuento tributario ICA", 100, 0, 50, 50],
        ["Centro", "", 13553501, "Resumen alternativo", 0, 50, 50, 0],
      ],
    };
    const s = spec({
      columnas: {
        ...spec().columnas,
        codigo: 3,
        nombre: 4,
        saldoInicial: 5,
        debitos: 6,
        creditos: 7,
        saldoFinal: 8,
        tercero: 2,
      },
      reglaDetalle: { tipo: "columna", columna: 1, valor: "Cuenta" },
      agregarPorTercero: false,
    });

    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady).toEqual([
      expect.objectContaining({
        code: "13553501",
        prevBalance: 0,
        debitos: 50,
        creditos: 50,
        balance: 0,
      }),
    ]);
    expect(rr.filasCrudas.filter((f) => f.filaNum === 3 || f.filaNum === 4)).toEqual([
      expect.objectContaining({ filaNum: 3, tipoFila: "movimiento", saldoInicial: -100, debitos: 50, creditos: 0, saldoFinal: -50 }),
      expect.objectContaining({ filaNum: 4, tipoFila: "movimiento", saldoInicial: 100, debitos: 0, creditos: 50, saldoFinal: 50 }),
    ]);
    expect(rr.filasCrudas.find((f) => f.filaNum === 5)?.tipoFila).toBe("agrupadora");
    expect(rr.cuadre.partidaDobleCuadra).toBe(true);
  });

  it("conserva varias filas Cuenta y omite las dimensiones alternativas del mismo código", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Rompimiento", "Tercero", "Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["Cuenta", "", 130505, "Sucursal A", 100, 20, 0, 120],
        ["Cuenta", "", 130505, "Sucursal B", 200, 30, 0, 230],
        ["Auxiliar", "", 130505, "Resumen por auxiliar", 300, 50, 0, 350],
        ["Centro", "", 130505, "Resumen por centro", 300, 50, 0, 350],
        ["NIT", "T-1", 130505, "Detalle informativo", 300, 50, 0, 350],
      ],
    };
    const s = spec({
      columnas: {
        ...spec().columnas,
        codigo: 3,
        nombre: 4,
        saldoInicial: 5,
        debitos: 6,
        creditos: 7,
        saldoFinal: 8,
        tercero: 2,
      },
      reglaDetalle: { tipo: "columna", columna: 1, valor: "Cuenta" },
    });
    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady).toHaveLength(1);
    expect(rr.importReady[0]).toMatchObject({ code: "130505", prevBalance: 300, debitos: 50, creditos: 0, balance: 350 });
    expect(rr.filasCrudas).toHaveLength(2);
    expect(rr.filasCrudas.map((f) => f.filaNum)).toEqual([2, 3]);
    expect(rr.filasCrudas.every((f) => f.tipoFila === "movimiento")).toBe(true);
    expect(rr.excepciones.some((e) => e.regla === "Resumen por tercero omitido por fila consolidada")).toBe(true);
  });

  it("no deduplica filas Cuenta idénticas: pueden pertenecer a sucursales distintas", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Rompimiento", "Tercero", "Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["Cuenta", "", 130505, "Sucursal A", 100, 20, 0, 120],
        ["Cuenta", "", 130505, "Sucursal B", 100, 20, 0, 120],
        ["Auxiliar", "", 130505, "Resumen por auxiliar", 200, 40, 0, 240],
      ],
    };
    const s = spec({
      columnas: {
        ...spec().columnas,
        codigo: 3,
        nombre: 4,
        saldoInicial: 5,
        debitos: 6,
        creditos: 7,
        saldoFinal: 8,
        tercero: 2,
      },
      reglaDetalle: { tipo: "columna", columna: 1, valor: "Cuenta" },
    });

    const rr = transformarTabular(s, [hojaT], PARAMS);

    expect(rr.importReady).toHaveLength(1);
    expect(rr.importReady[0]).toMatchObject({ code: "130505", prevBalance: 200, debitos: 40, creditos: 0, balance: 240 });
    expect(rr.filasCrudas.map((f) => f.filaNum)).toEqual([2, 3]);
  });

  it("sin columnas de movimiento, acepta por saldo sin validar control", () => {
    const hojaSaldo: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "Saldo"],
        [110505, "Caja", 1500],
        [220505, "Proveedores", -3000],
      ],
    };
    const s = spec({ columnas: { ...spec().columnas, saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 3 } });
    const rr = transformarTabular(s, [hojaSaldo], PARAMS);
    expect(rr.importReady).toHaveLength(2);
    expect(rr.resumen.filasDescuadre).toBe(0);
  });

  it("sin columna de saldo final, computa el saldo con movimientos en magnitud (SIGN-2)", () => {
    const hojaSinSaldoFinal: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR"],
        [110505, "Caja", 0, -50, 0], // débito en negativo (nota débito) y SIN columna de saldo final
      ],
    };
    const s = spec({ columnas: { ...spec().columnas, saldoInicial: 3, debitos: 4, creditos: 5, saldoFinal: 0, saldoFinalDebito: 0, saldoFinalCredito: 0 } });
    const rr = transformarTabular(s, [hojaSinSaldoFinal], PARAMS);
    expect(rr.importReady[0]).toMatchObject({ code: "110505", balance: 50, debitos: 50 });
  });

  it("por prefijo: con auxiliares de 8 dígitos excluye la subcuenta padre de 6", () => {
    const hojaN8: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "Caja general (padre)", 1000, 0, 0, 1000], // tiene auxiliares debajo → agrupadora
        [11050501, "Caja sede A", 600, 0, 0, 600], // auxiliar 8 ✓
        [11050502, "Caja sede B", 400, 0, 0, 400], // auxiliar 8 ✓
      ],
    };
    const rr = transformarTabular(spec(), [hojaN8], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["11050501", "11050502"]);
    expect(rr.resumen.cuentasMovimiento).toBe(2);
    expect(rr.resumen.cuentasAgrupadoras).toBe(1); // 110505
  });

  it("negrita como marcador (convención consistente): una de 6 díg con hijos de 8 pero SIN negrita es movimiento (caso 135510)", () => {
    // La negrita marca la MAYORÍA de los padres (1105,1110,1305,1355) → convención
    // válida, así que se usa Y corrige 135510 (prefijo de 8 díg pero sin negrita → movimiento).
    const B = [true, true, false, false, false, false];
    const P = [false, false, false, false, false, false];
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [1105, "EFECTIVO", 0, 0, 0, 0], // agrupadora (negrita)
        [110505, "CAJA", 10, 0, 0, 10], // movimiento
        [1110, "BANCOS", 0, 0, 0, 0], // agrupadora (negrita)
        [111005, "BANCO X", 20, 0, 0, 20], // movimiento
        [1305, "CLIENTES", 0, 0, 0, 0], // agrupadora (negrita)
        [130505, "CLIENTES NAL", 15, 0, 0, 15], // movimiento
        [1355, "IMPUESTOS", 0, 0, 0, 0], // agrupadora (negrita)
        [135505, "RETEFUENTE", 5, 0, 0, 5], // movimiento
        [135510, "ANTICIPO ICA", 30, 0, 0, 30], // prefijo de 8 díg pero SIN negrita → movimiento
        [13551011, "AUTORRET ITAGUI", 70, 0, 0, 70], // movimiento
      ],
      negrita: [P, B, P, B, P, B, P, B, P, P, P],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "111005", "130505", "135505", "135510", "13551011"]);
    expect(rr.resumen.cuentasAgrupadoras).toBe(4); // 1105, 1110, 1305, 1355
  });

  it("negrita como marcador: un padre SIN negrita cuyo saldo YA está cubierto por sus hojas NO se importa doblado", () => {
    // Mismo patrón del caso 135510 pero con el saldo del padre EXPLICADO por su
    // detalle (70 = 70): importar ambos doblaría el saldo. La negrita no anula la
    // evidencia estructural — el padre cubierto queda agrupadora.
    const B = [true, true, false, false, false, false];
    const P = [false, false, false, false, false, false];
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [1105, "EFECTIVO", 0, 0, 0, 0], // agrupadora (negrita)
        [110505, "CAJA", 10, 0, 0, 10], // movimiento
        [1110, "BANCOS", 0, 0, 0, 0], // agrupadora (negrita)
        [111005, "BANCO X", 20, 0, 0, 20], // movimiento
        [1305, "CLIENTES", 0, 0, 0, 0], // agrupadora (negrita)
        [130505, "CLIENTES NAL", 15, 0, 0, 15], // movimiento
        [1355, "IMPUESTOS", 0, 0, 0, 0], // agrupadora (negrita)
        [135505, "RETEFUENTE", 5, 0, 0, 5], // movimiento
        [135510, "ANTICIPO ICA", 70, 0, 0, 70], // SIN negrita pero saldo = Σ hijos → agrupadora
        [13551011, "AUTORRET ITAGUI", 70, 0, 0, 70], // movimiento (el detalle que lo explica)
      ],
      negrita: [P, B, P, B, P, B, P, B, P, P, P],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "111005", "130505", "135505", "13551011"]);
    expect(rr.resumen.cuentasAgrupadoras).toBe(5); // 1105, 1110, 1305, 1355 y 135510 (cubierto)
  });

  it("negrita SOLO en 6 díg (el ERP no marca clase/grupo): NO es marcador válido → cae a prefijo", () => {
    // Patrón HOSPITAL: solo la subcuenta 110505 va en negrita; las agrupadoras
    // 1/11/1105 no. La negrita no marca los padres → se ignora y clasifica por prefijo.
    const B = [true, true, false, false, false, false];
    const P = [false, false, false, false, false, false];
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [1, "ACTIVO", 0, 0, 0, 0], // agrupadora clase (SIN negrita)
        [11, "DISPONIBLE", 0, 0, 0, 0], // agrupadora grupo (SIN negrita)
        [1105, "CAJA", 0, 0, 0, 0], // agrupadora cuenta (SIN negrita)
        [110505, "CAJA GENERAL", 0, 0, 0, 0], // agrupadora subcuenta (EN negrita)
        [11050501, "CAJA A", 100, 0, 0, 100], // hoja
      ],
      negrita: [P, P, P, P, B, P],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code)).toEqual(["11050501"]); // solo la hoja
    expect(rr.resumen.cuentasAgrupadoras).toBe(4); // 1, 11, 1105, 110505
  });

  it("negrita ESPORÁDICA (no concuerda con la estructura): cae a la heurística por prefijo", () => {
    // Aquí la negrita NO marca agrupadoras (está en hojas y las agrupadoras van sin
    // negrita): concuerda poco con el prefijo → se ignora y clasifica por prefijo.
    const B = [true, true, false, false, false, false];
    const P = [false, false, false, false, false, false];
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [11, "DISPONIBLE", 0, 0, 0, 0], // agrupadora (SIN negrita)
        [1105, "CAJA", 0, 0, 0, 0], // agrupadora (SIN negrita)
        [110505, "CAJA GENERAL", 10, 0, 0, 10], // hoja, EN negrita (esporádica)
        [110510, "CAJAS MENORES", 20, 0, 0, 20], // hoja, EN negrita (esporádica)
      ],
      negrita: [P, P, P, B, B],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    // Si usara la negrita marcaría 11/1105 como movimiento (bug). Con el respaldo por
    // prefijo, los imputables son las hojas 110505/110510.
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "110510"]);
    expect(rr.resumen.cuentasAgrupadoras).toBe(2); // 11 y 1105
  });

  it("sin negrita: cae a la heurística por prefijo (135510 con hijo de 8 → agrupadora)", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [1355, "IMPUESTOS", 0, 0, 0, 100],
        [135510, "ANTICIPO ICA", 30, 0, 0, 30],
        [13551011, "AUTORRET ITAGUI", 70, 0, 0, 70],
      ], // sin `negrita` → heurística estructural
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["13551011"]); // 135510 es agrupadora por prefijo
  });

  it("por prefijo: una subcuenta de 6 sin hijos es movimiento; el grupo de 2 se excluye", () => {
    const hojaN6: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [11, "DISPONIBLE (padre)", 0, 0, 0, 1000], // grupo de 2 díg. → excluido (piso PUC)
        [110505, "Caja", 1000, 0, 0, 1000], // subcuenta 6 sin hijos ✓
        [220505, "Proveedores", -2000, 0, 1000, -3000], // subcuenta 6 sin hijos ✓
      ],
    };
    const rr = transformarTabular(spec(), [hojaN6], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "220505"]);
  });

  it("profundidad MIXTA: hoja de 6 dígitos junto a auxiliares de 8 (caso que la longitud fija perdía) + cuadre TOTALES", () => {
    const hojaMixta: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [1105, "Caja", 0, 0, 0, 0], // cuenta de 4 → agrupadora
        [110505, "Caja general", 0, 100, 0, 100], // 6 díg. SIN hijos → MOVIMIENTO (longitudMin=8 la perdía)
        [110510, "Cajas menores", 0, 0, 0, 0], // 6 díg. CON hijos → agrupadora
        [11051001, "Caja menor A", 0, 40, 0, 40], // auxiliar 8 ✓
        [11051002, "Caja menor B", 0, 60, 0, 60], // auxiliar 8 ✓
        [220505, "Proveedores", 0, 0, 200, -200], // 6 díg. crédito → MOVIMIENTO
        ["", "TOTALES", "", 200, 200, ""], // gran total balanceado del archivo
      ],
    };
    const rr = transformarTabular(spec(), [hojaMixta], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["110505", "11051001", "11051002", "220505"]);
    expect(rr.resumen.cuentasMovimiento).toBe(4);
    expect(rr.resumen.cuentasAgrupadoras).toBe(2); // 1105, 110510
    expect(rr.cuadre.detectado).toBe(true);
    expect(rr.cuadre.totalDebitos).toBe(200);
    expect(rr.cuadre.totalCreditos).toBe(200);
    expect(rr.cuadre.sumaDebitos).toBe(200); // 100 + 40 + 60
    expect(rr.cuadre.cuadra).toBe(true);
  });

  it("cuadre TOTALES: bloquea (cuadra=false) cuando la suma de hojas no coincide con el gran total", () => {
    const hojaDescuadrada: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "Caja general", 0, 100, 0, 100],
        [11051001, "Caja menor A", 0, 40, 0, 40],
        [11051002, "Caja menor B", 0, 60, 0, 60],
        [220505, "Proveedores", 0, 0, 200, -200],
        ["", "GRAN TOTAL", "", 300, 300, ""], // dice 300/300 pero las hojas suman 200/200
      ],
    };
    const rr = transformarTabular(spec(), [hojaDescuadrada], PARAMS);
    expect(rr.cuadre.detectado).toBe(true);
    expect(rr.cuadre.sumaDebitos).toBe(200);
    expect(rr.cuadre.totalDebitos).toBe(300);
    expect(rr.cuadre.cuadra).toBe(false);
  });

  it("detectarTotales ignora subtotales por sección (plural) y elige el gran total BALANCEADO", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "Caja", 0, 100, 0, 100],
        [220505, "Proveedores", 0, 0, 100, -100],
        ["", "TOTAL ACTIVOS", "", 100, 0, ""], // subtotal de sección (plural) → ignorado
        ["", "TOTAL PASIVOS", "", 0, 100, ""], // subtotal de sección (plural) → ignorado
        ["", "TOTALES", "", 100, 100, ""], // gran total balanceado → ESTE
      ],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.cuadre.detectado).toBe(true);
    expect(rr.cuadre.totalDebitos).toBe(100);
    expect(rr.cuadre.totalCreditos).toBe(100);
    expect(rr.cuadre.cuadra).toBe(true);
  });

  it("sin gran total balanceado (solo un subtotal de una columna) → cuadre NO aplica, no bloquea", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "Caja", 0, 100, 0, 100],
        ["", "TOTAL ACTIVOS", "", 100, 0, ""], // sección, una sola columna → no es gran total
      ],
    };
    const rr = transformarTabular(spec(), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code)).toEqual(["110505"]);
    expect(rr.cuadre.detectado).toBe(false); // no se bloquea por un subtotal de sección
  });

  it("marca de imputable: NUNCA importa una agrupadora con hijos (la marca refina al prefijo)", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Imputa"],
        [110510, "Cajas menores (madre)", 0, 0, 0, 0, "x"], // marcada PERO tiene hijos → NO se importa
        [11051001, "Caja A", 0, 40, 0, 40, "x"], // marcada, hoja ✓
        [11051002, "Caja B", 0, 60, 0, 60, "x"], // marcada, hoja ✓
      ],
    };
    const rr = transformarTabular(spec({ reglaDetalle: { tipo: "columna", columna: 7, valor: "x" } }), [hoja], PARAMS);
    expect(rr.importReady.map((c) => c.code).sort()).toEqual(["11051001", "11051002"]); // sin 110510 → sin doble conteo
  });

  it("archivo marcado no importable → 0 filas + excepción", () => {
    const rr = transformarTabular(spec({ importable: false, motivoNoImportable: "Solo movimientos." }), [hoja], PARAMS);
    expect(rr.importReady).toHaveLength(0);
    expect(rr.excepciones.some((e) => /no importable/i.test(e.regla))).toBe(true);
  });
});

describe("validarDirecta (PDF)", () => {
  it("valida las filas extraídas por el modelo", () => {
    const r = validarDirecta(
      {
        nit: { valor: "800070771-1", fuente: "FUENTE" },
        periodoInicial: { valor: "2026-03-01", fuente: "FUENTE" },
        periodoFinal: { valor: "2026-03-31", fuente: "FUENTE" },
        estandar: "NIIF",
        agregarPorTercero: false,
        importable: true,
        motivoNoImportable: null,
        excepciones: [],
        notas: null,
        filas: [
          { cuenta: "110505", nombre: "Caja", saldoInicial: 1000, debitos: 500, creditos: 0, saldo: 1500 },
          { cuenta: "13", nombre: "Deudores", saldoInicial: 0, debitos: 0, creditos: 0, saldo: 999 }, // padre len 2 → excluido
        ],
      },
      { ...PARAMS, nit: null, periodoInicial: null, periodoFinal: null, estandar: "NIIF" },
    );
    expect(r.importReady.map((c) => c.code)).toEqual(["110505"]);
    expect(r.cabecera.nit).toEqual({ valor: "800070771-1", fuente: "FUENTE" });
    expect(r.cabecera.estandar).toBe("NIIF");
  });
});

describe("ajustarPrimeraFilaDatos (guardia del rango de datos)", () => {
  // Encabezado en F2 y datos reales desde F3, pero el spec declara F8: las filas
  // F3-F7 (5 cuentas numéricas) se perderían.
  const hoja: GridHoja = {
    nombre: "Balance",
    filas: [
      ["EMPRESA XYZ S.A.S. NIT 900123456", "", "", "", "", ""],
      ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
      [110505, "CAJA", 100, 0, 0, 100],
      [110510, "BANCOS", 200, 0, 0, 200],
      [130505, "CLIENTES", 300, 0, 0, 300],
      [220505, "PROVEEDORES", -250, 0, 0, -250],
      [240505, "IMPUESTOS", -150, 0, 0, -150],
      [250505, "SALARIOS", -200, 0, 0, -200],
    ],
  };

  it("amplía el rango cuando hay 3+ cuentas antes de la primera fila declarada", () => {
    expect(ajustarPrimeraFilaDatos(hoja, spec({ filaEncabezado: 2, primeraFilaDatos: 8 }))).toBe(3);
  });

  it("no ajusta con evidencia insuficiente (<3 filas numéricas saltadas)", () => {
    // Solo F3 y F4 quedan en el rango saltado.
    expect(ajustarPrimeraFilaDatos(hoja, spec({ filaEncabezado: 2, primeraFilaDatos: 5 }))).toBe(5);
  });

  it("no ajusta cuando el spec ya es correcto", () => {
    expect(ajustarPrimeraFilaDatos(hoja, spec({ filaEncabezado: 2, primeraFilaDatos: 3 }))).toBe(3);
  });

  it("transformarTabular aplica el ajuste y emite la excepción", () => {
    const r = transformarTabular(spec({ filaEncabezado: 2, primeraFilaDatos: 8 }), [hoja], PARAMS);
    expect(r.importReady.map((c) => c.code).sort()).toEqual(["110505", "110510", "130505", "220505", "240505", "250505"]);
    expect(r.excepciones.some((e) => e.campo === "primeraFilaDatos")).toBe(true);
  });

  it("un dato suelto del encabezado (p. ej. NIT numérico) no dispara el ajuste", () => {
    const conNit: GridHoja = {
      nombre: "Balance",
      filas: [
        ["900123456", "", "", "", "", ""], // NIT solo en la col 1
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "CAJA", 100, 0, 0, 100],
      ],
    };
    expect(ajustarPrimeraFilaDatos(conNit, spec({ filaEncabezado: 0, primeraFilaDatos: 3 }))).toBe(3);
  });
});

describe("transformarTabular: balance por tercero con CUENTAS EN NEGRITA", () => {
  const HDR = ["Código", "Cuenta", "Saldo ant", "Débito", "Crédito", "Saldo final"];
  const BOLD6 = [true, true, true, true, true, true];
  const PLANO6 = [false, false, false, false, false, false];

  it("descarta el detalle por tercero SIN negrita y conserva las cuentas en negrita", () => {
    const filas: GridHoja["filas"] = [HDR];
    const negrita: boolean[][] = [BOLD6];
    const cuenta = (cod: string, nom: string, sf: number) => { filas.push([cod, nom, 0, 0, 0, sf]); negrita.push(BOLD6); };
    const tercero = (cod: string, nom: string, sf: number) => { filas.push([cod, nom, 0, 0, 0, sf]); negrita.push(PLANO6); };
    cuenta("1105", "CAJA", 0); // padre en negrita
    for (let i = 1; i <= 24; i++) {
      const c = `1105${String(i).padStart(2, "0")}`; // 110501..110524 (hojas)
      cuenta(c, `CTA ${i}`, i * 100);
      tercero("0", "GENERAL", i * 100); // tercero genérico → descartar
    }
    tercero("890903938", "BANCOLOMBIA S.A.", 0); // NIT bajo la última cuenta → descartar
    const hoja: GridHoja = { nombre: "Balance", filas, negrita };
    const r = transformarTabular(spec(), [hoja], PARAMS);
    // El detalle por tercero NO sobrevive al staging:
    expect(r.filasCrudas.some((f) => f.codigoCrudo === "0")).toBe(false);
    expect(r.filasCrudas.some((f) => f.codigoCrudo === "890903938")).toBe(false);
    // Las 24 cuentas hoja + el padre 1105 sí:
    expect(r.filasCrudas.filter((f) => /^1105\d\d$/.test(f.codigo)).length).toBe(24);
    expect(r.filasCrudas.some((f) => f.codigo === "1105")).toBe(true);
    expect(r.excepciones.some((e) => /descartado \(sin negrita\)/.test(e.regla))).toBe(true);
  });

  it("SIESA por tercero con las AGRUPADORAS en negrita: conserva el auxiliar listado bajo una subcuenta ajena (LABORATORIOS DELTA)", () => {
    // A código · B cuenta · C NIT · D tercero · E..H importes. La negrita marca las
    // agrupadoras («130505 - NACIONALES») y cada auxiliar viene repetido por tercero. El
    // ERP lista algunos auxiliares bajo una subcuenta que no es la suya por código
    // (13059901 bajo 130505; 15921605 bajo 151690): NO son terceros y deben llegar al
    // borrador, aunque sean más del 20 % de las filas en negrita.
    const B8 = Array(8).fill(true);
    const P8 = Array(8).fill(false);
    const filas: GridHoja["filas"] = [["Auxiliar", "Desc. auxiliar", "Tercero", "Razón social", "Saldo inicial", "Débitos", "Créditos", "Saldo final"]];
    const negrita: boolean[][] = [B8];
    const agrupadora = (rotulo: string, sf: number) => { filas.push([rotulo, null, null, null, sf, 0, 0, sf]); negrita.push(B8); };
    const aux = (cod: string, nom: string, nit: string, sf: number) => { filas.push([cod, nom, nit, `TERCERO ${nit}`, sf, 0, 0, sf]); negrita.push(P8); };
    for (let i = 10; i < 34; i++) {
      agrupadora(`13${i}05 - SUBCUENTA ${i}`, 400);
      for (let t = 1; t <= 3; t++) aux(`13${i}0505`, `AUXILIAR ${i}`, `9001000${t}`, 100);
      aux(`13${i}9901`, `PROVISION ${i}`, "", 100); // auxiliar bajo una subcuenta ajena
    }
    const hoja: GridHoja = { nombre: "Sheet1", filas, negrita };
    const columnas = { ...spec().columnas, codigo: 1, nombre: 2, tercero: 3, nombreTercero: 4, saldoInicial: 5, debitos: 6, creditos: 7, saldoFinal: 8 };
    const r = transformarTabular(spec({ hoja: "Sheet1", columnas }), [hoja], PARAMS);
    expect(r.filasCrudas.filter((f) => /^13\d\d9901$/.test(f.codigo))).toHaveLength(24);
    expect(r.importReady.find((c) => c.code === "13109901")?.balance).toBe(100);
    // Cada subcuenta cuadra con sus filas: 3 terceros del auxiliar + el auxiliar ajeno.
    const movimientos = r.filasCrudas.filter((f) => f.tipoFila === "movimiento");
    expect(movimientos.reduce((s, f) => s + f.saldoFinal, 0)).toBe(24 * 400);
    expect(r.excepciones.some((e) => /descartado \(sin negrita\)/.test(e.regla))).toBe(false);
  });

  it("NO descarta una hoja real SIN negrita que SÍ extiende a su padre en negrita", () => {
    const filas: GridHoja["filas"] = [HDR,
      ["1105", "CAJA", 0, 0, 0, 300],
      ["110505", "CAJA GENERAL", 100, 0, 0, 100], // hoja no-negrita, extiende 1105
      ["110510", "CAJAS MENORES", 200, 0, 0, 200],
    ];
    const negrita: boolean[][] = [BOLD6, BOLD6, PLANO6, PLANO6];
    const hoja: GridHoja = { nombre: "Balance", filas, negrita };
    const r = transformarTabular(spec(), [hoja], PARAMS);
    expect(r.filasCrudas.some((f) => f.codigo === "110505")).toBe(true);
    expect(r.filasCrudas.some((f) => f.codigo === "110510")).toBe(true);
  });
});

describe("transformarTabular — fila de la cuenta con NIT y tercero en «0» (LABORATORIO MARIA SALOME)", () => {
  // A cuenta · B descripción · C NIT · D tercero · E..H importes. Cada nivel trae NIT y
  // tercero en 0; debajo de cada auxiliar, sus terceros con el mismo código. En 13551505
  // el detalle trae una línea de la DIAN que el total de la cuenta no incluye.
  const hojaLms = (): GridHoja => ({
    nombre: "Sep X Terceros",
    filas: [
      ["Cuentas", "Descripción", "Nit", "Tercero", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
      [1355, "ANTICIPO DE IMPUESTOS", 0, 0, 1300, 200, 0, 1500],
      [135515, "RETENCION EN LA FUENTE", 0, 0, 1300, 200, 0, 1500],
      [13551505, "COMPRAS", 0, 0, 1000, 200, 0, 1200],
      [13551505, "COMPRAS", 900409561, "AC3 GROUP S A S", 600, 150, 0, 750],
      [13551505, "COMPRAS", 860026123, "COOPERATIVA NACIONAL", 400, 50, 0, 450],
      [13551505, "COMPRAS", 800197268, "DIRECCION DE IMPUESTOS Y ADUANAS NACIONALES", -2590, 0, 0, -2590],
      [13551506, "COMPRAS TC", 0, 0, 300, 0, 0, 300],
      [13551506, "COMPRAS TC", 890903938, "BANCOLOMBIA S.A.", 300, 0, 0, 300],
    ],
  });
  const columnas = { ...spec().columnas, codigo: 1, nombre: 2, tercero: 3, nombreTercero: 4, saldoInicial: 5, debitos: 6, creditos: 7, saldoFinal: 8 };

  it("la fila con NIT y tercero en 0 es la cuenta: no se suma con sus terceros", () => {
    const r = transformarTabular(spec({ hoja: "Sep X Terceros", columnas }), [hojaLms()], PARAMS);
    expect(r.importReady.map((c) => [c.code, c.balance])).toEqual([["13551505", 1200], ["13551506", 300]]);
    expect(r.filasCrudas.find((f) => f.codigo === "135515")?.tipoFila).toBe("agrupadora");
    expect(r.filasTercero?.filter((t) => t.codigo === "13551505")).toHaveLength(3);
  });

  it("avisa las cuentas cuyos terceros no suman el saldo de la fila de la cuenta", () => {
    const r = transformarTabular(spec({ hoja: "Sep X Terceros", columnas }), [hojaLms()], PARAMS);
    const aviso = r.excepciones.find((e) => e.regla === REGLA_TERCEROS_NO_SUMAN_CUENTA);
    expect(aviso?.valor).toBe("1 cuenta(s): 13551505");
  });
});

describe("transformarTabular — NIT «0» como saldo sin tercero en una lista plana (ISUZU REMANUFACTURA)", () => {
  // Una fila por cuenta y NIT, sin total por cuenta. La 42102005 trae un renglón con NIT «0»
  // y sin nombre, que es su saldo sin tercero; la partida doble solo cuadra si se suma todo.
  const columnas = { ...spec().columnas, codigo: 1, nombre: 2, tercero: 3, nombreTercero: 4, saldoInicial: 5, debitos: 6, creditos: 7, saldoFinal: 8 };
  const hojaIsuzu = (): GridHoja => ({
    nombre: "Sheet",
    filas: [
      ["codigo", "cuenta", "nit", "razon_social", "saldo_ant", "debito", "credito", "saldo_nuevo"],
      ["11100505", "BANCOLOMBIA", "0", "", 350000, 1100000, 0, 1450000],
      ["42102005", "DIFERENCIA EN CAMBIO", "0", "", 0, 0, 100000, -100000],
      ["42102005", "DIFERENCIA EN CAMBIO", "801791849", "DIESEL SOUTH PARTS, LLC", -100000, 0, 0, -100000],
      ["42102005", "DIFERENCIA EN CAMBIO", "501070100090", "ISUZU MOTORS LIMITED", -250000, 0, 1000000, -1250000],
    ],
  });

  it("suma la fila con NIT «0» con los demás terceros de la cuenta", () => {
    const r = transformarTabular(spec({ hoja: "Sheet", columnas, agregarPorTercero: true }), [hojaIsuzu()], PARAMS);
    expect(r.importReady.map((c) => [c.code, c.balance])).toEqual([["11100505", 1450000], ["42102005", -1450000]]);
    expect(r.filasCrudas.filter((f) => f.tipoFila === "movimiento")).toHaveLength(4);
  });

  it("guarda el saldo sin tercero para que los terceros sumen la cuenta, y lo informa", () => {
    const r = transformarTabular(spec({ hoja: "Sheet", columnas, agregarPorTercero: true }), [hojaIsuzu()], PARAMS);
    const terceros = (r.filasTercero ?? []).filter((t) => t.codigo === "42102005");
    expect(terceros.map((t) => [t.nitTercero, t.nombreTercero])).toContainEqual([null, "Sin tercero"]);
    expect(terceros.reduce((s, t) => s + t.saldoFinal, 0)).toBe(-1450000);
    expect(r.excepciones.find((e) => e.regla === REGLA_SALDO_SIN_TERCERO)?.valor).toBe("1 cuenta(s): 42102005");
    expect(r.excepciones.some((e) => e.regla === REGLA_TERCEROS_NO_SUMAN_CUENTA)).toBe(false);
  });
});

describe("transformarTabular — filasTercero (staging paralelo del detalle por tercero)", () => {
  it("agregar columnas de identidad no cambia filas, clasificación ni importes del borrador", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Documento", "Nombre tercero", "Tipo", "DV"],
        [130505, "Clientes", 100, 500, 200, 400, "0012345678", "Ana Pérez", "CC", ""],
        [130505, "Clientes", 20, 50, 10, 60, "900123456", "ACME SAS", "NIT", "7"],
      ],
    };
    const base = transformarTabular(spec({ columnas: { ...spec().columnas, tercero: 7 } }), [hojaT], PARAMS);
    const enriquecida = transformarTabular(spec({
      columnas: { ...spec().columnas, tercero: 7, nombreTercero: 8, tipoDocumentoTercero: 9, dvTercero: 10 },
    }), [hojaT], PARAMS);

    expect(enriquecida.filasCrudas).toEqual(base.filasCrudas);
    expect(enriquecida.importReady).toEqual(base.importReady);
    expect(enriquecida.resumen).toEqual(base.resumen);
    expect(enriquecida.filasTercero?.[0].identidadTercero).toMatchObject({
      tipoDocumento: "CC", numeroDocumento: "0012345678", nombre: "Ana Pérez",
    });
    expect(enriquecida.filasTercero?.[1].identidadTercero).toMatchObject({
      tipoDocumento: "NIT", numeroDocumento: "900123456", digitoVerificacion: "7", nombre: "ACME SAS",
    });
  });

  it("captura el detalle de los movimientos con celda Tercero antes de agregar por cuenta", () => {
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Cli A", 100, 500, 0, 600, "800011002 ACME SAS"],
        [130505, "Cli B", 200, 200, 0, 400, "Cliente sin NIT"],
      ],
    };
    const s = spec({ columnas: { ...spec().columnas, tercero: 7 } });
    const rr = transformarTabular(s, [hojaT], PARAMS);
    expect(rr.importReady).toHaveLength(1); // agregado por cuenta, como siempre
    expect(rr.filasTercero).toHaveLength(2);
    expect(rr.filasTercero?.[0]).toMatchObject({
      codigo: "130505", nitTercero: "800011002", nombreTercero: "ACME SAS",
      saldoInicial: 100, debitos: 500, creditos: 0, saldoFinal: 600,
    });
    expect(rr.filasTercero?.[1]).toMatchObject({ codigo: "130505", nitTercero: null, nombreTercero: "Cliente sin NIT" });
  });

  it("también captura el detalle OMITIDO por la fila consolidada (no se pierde al excluirse)", () => {
    const B = [true, true, false, false, false, false, false];
    const P = [false, false, false, false, false, false, false];
    const hojaT: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo", "Tercero"],
        [130505, "Clientes", 100, 500, 0, 600, ""],
        [130505, "Clientes A", 40, 200, 0, 240, "Tercero A"],
        [130505, "Clientes B", 60, 300, 0, 360, "Tercero B"],
        [220505, "Proveedor A", -100, 0, 50, -150, "Proveedor A"],
        [220505, "Proveedor B", -200, 0, 50, -250, "Proveedor B"],
      ],
      negrita: [P, B, P, P, P, P],
    };
    const s = spec({ agregarPorTercero: true, columnas: { ...spec().columnas, tercero: 7 } });
    const rr = transformarTabular(s, [hojaT], PARAMS);
    expect(rr.filasTercero).toHaveLength(4);
    const t130505 = rr.filasTercero!.filter((f) => f.codigo === "130505");
    expect(t130505.map((f) => f.nombreTercero)).toEqual(["Tercero A", "Tercero B"]);
    expect(t130505[0]).toMatchObject({ saldoInicial: 40, debitos: 200, saldoFinal: 240 });
    expect(rr.filasTercero!.filter((f) => f.codigo === "220505")).toHaveLength(2);
  });

  it("un archivo sin columna Tercero no expone filasTercero", () => {
    const hojaN: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        [110505, "Caja", 0, 100, 0, 100],
      ],
    };
    const rr = transformarTabular(spec(), [hojaN], PARAMS);
    expect(rr.filasTercero).toBeUndefined();
  });
});

describe("transformarTabular — detalle por tercero con código «-NIT» (guion inicial, Zeus SpreadsheetML)", () => {
  it("captura el detalle bajo su cuenta explícita, sin columna Tercero mapeada", () => {
    const hojaZ: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["120505", "INVERSIONES TEMPORALES", 0, 0, 0, 0], // cuenta consolidada, sin saldo propio
        ["-800111222", "BANCO PRUEBA SA", 0, 1000, 0, 1000], // detalle por tercero
        ["-900222333", "FIDUCIARIA PRUEBA SA", 0, 0, 0, 0], // detalle por tercero, sin movimiento
        ["TOTAL 120505       ", "INVERSIONES TEMPORALES", 0, 1000, 0, 1000], // subtotal que cierra el bloque
      ],
    };
    const rr = transformarTabular(spec(), [hojaZ], PARAMS);
    expect(rr.filasTercero).toHaveLength(2);
    expect(rr.filasTercero?.[0]).toMatchObject({
      codigo: "120505",
      nitTercero: "800111222",
      nombreTercero: "BANCO PRUEBA SA",
      identidadTercero: { numeroDocumento: "800111222" },
      debitos: 1000,
      saldoFinal: 1000,
    });
    expect(rr.filasTercero?.[1]).toMatchObject({
      codigo: "120505",
      nitTercero: "900222333",
      nombreTercero: "FIDUCIARIA PRUEBA SA",
      saldoFinal: 0,
    });
    // Las filas "-NIT" NO son código de cuenta imputable: siguen clasificadas "total",
    // igual que antes de capturar el detalle (el cambio es puramente aditivo).
    const filasGuion = rr.filasCrudas.filter((f) => f.codigoCrudo.startsWith("-"));
    expect(filasGuion).toHaveLength(2);
    expect(filasGuion.every((f) => f.tipoFila === "total" && f.codigo === "")).toBe(true);
    // El saldo real de la cuenta (lo que reporta el TOTAL que cierra el bloque) se
    // sigue viendo reflejado en lo importable; la captura del tercero no lo pierde.
    expect(rr.importReady.some((c) => c.code === "120505" && c.balance === 1000)).toBe(true);
    expect(rr.excepciones.some((e) => /capturado \(código con guion inicial\)/.test(e.regla))).toBe(true);
  });

  it("NO confunde un guion INTERNO jerárquico (1105-05-01) con el patrón de tercero", () => {
    const hojaJ: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["1105-05-01", "CAJA GENERAL", 0, 100, 0, 100], // notación PUC con guiones, NO es tercero
      ],
    };
    const rr = transformarTabular(spec(), [hojaJ], PARAMS);
    expect(rr.filasTercero).toBeUndefined();
    expect(rr.filasCrudas).toHaveLength(1);
    expect(rr.filasCrudas[0]).toMatchObject({ codigo: "11050501", tipoFila: "movimiento" });
    expect(rr.importReady).toEqual([{ code: "11050501", name: "CAJA GENERAL", prevBalance: 0, balance: 100, debitos: 100, creditos: 0 }]);
  });

  it("no interfiere con la detección de TOTAL/subtotal de otra cuenta sin detalle por tercero", () => {
    const hojaM: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["110505", "CAJA GENERAL", 0, 500, 0, 500], // cuenta normal, sin desglose por tercero
        ["TOTAL 1105", "CAJA", 0, 500, 0, 500], // subtotal normal (código MÁS CORTO = agrupadora)
        ["120505", "INVERSIONES TEMPORALES", 0, 0, 0, 0],
        ["-800111222", "BANCO PRUEBA SA", 0, 1000, 0, 1000],
        ["TOTAL 120505       ", "INVERSIONES TEMPORALES", 0, 1000, 0, 1000],
      ],
    };
    const rr = transformarTabular(spec(), [hojaM], PARAMS);
    // El subtotal "TOTAL 1105" (agrupadora por prefijo) se sigue excluyendo igual que
    // antes; no genera detalle por tercero porque su código NO empieza con guion.
    expect(rr.filasCrudas.find((f) => f.codigoCrudo === "TOTAL 1105")?.tipoFila).toBe("agrupadora");
    expect(rr.filasTercero).toHaveLength(1);
    expect(rr.filasTercero?.[0]).toMatchObject({ codigo: "120505", nitTercero: "800111222" });
    // El movimiento de la cuenta SIN desglose por tercero se sigue importando igual.
    expect(rr.importReady.some((c) => c.code === "110505" && c.balance === 500)).toBe(true);
  });

  it("límite: código «-NIT» SIN cuenta explícita previa en el bloque no se captura ni rompe", () => {
    const hojaS: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
        ["-800111222", "BANCO PRUEBA SA", 0, 1000, 0, 1000], // huérfano: ninguna cuenta antes
      ],
    };
    const rr = transformarTabular(spec(), [hojaS], PARAMS);
    expect(rr.filasTercero ?? []).toHaveLength(0);
    expect(rr.filasCrudas).toHaveLength(1);
    expect(rr.filasCrudas[0]).toMatchObject({ tipoFila: "total", codigo: "" });
  });

  it("preserva el bloque a través de un encabezado de página y lo cierra al llegar a TOTAL", () => {
    const rr = transformarTabular(spec(), [{ nombre: "Balance", filas: [
      ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
      ["120505", "INVERSIONES", null, null, null, null],
      ["-800111222", "BANCO PRUEBA", 0, 100, 0, 100],
      ["Listado de Anexos de Balance"],
      ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
      ["-900222333", "FIDUCIARIA PRUEBA", 0, 200, 0, 200],
      ["TOTAL 120505", "INVERSIONES", 0, 300, 0, 300],
      ["-800333444", "HUÉRFANO", 0, 500, 0, 500],
    ] }], PARAMS);
    expect(rr.filasTercero?.map((f) => f.nitTercero)).toEqual(["800111222", "900222333"]);
    expect(rr.importReady).toContainEqual({ code: "120505", name: "INVERSIONES", prevBalance: 0, debitos: 300, creditos: 0, balance: 300 });
  });

  it("no atribuye números negativos a terceros sin un bloque confirmado de la misma cuenta", () => {
    const rr = transformarTabular(spec(), [{ nombre: "Balance", filas: [
      ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
      ["110505", "CAJA", 0, 100, 0, 100],
      ["-900111222", "VALOR NEGATIVO", 0, 100, 0, 100],
      ["TOTAL 110505", "CAJA", 0, 100, 0, 100],
      ["120505", "INVERSIONES", null, null, null, null],
      ["-800111222", "BLOQUE INCOMPLETO", 0, 100, 0, 100],
      ["TOTAL 1205", "TOTAL DE OTRA CUENTA", 0, 100, 0, 100],
    ] }], PARAMS);
    expect(rr.filasTercero ?? []).toHaveLength(0);
  });

  it("conserva documentos alfanuméricos y DV explícitos sin convertirlos en cuentas ni deducir su tipo", () => {
    const rr = transformarTabular(spec(), [{ nombre: "Balance", filas: [
      ["Código", "Cuenta", "SI", "DB", "CR", "Saldo"],
      ["130505", "CLIENTES", null, null, null, null],
      ["-14AK44723", "CLIENTE EXTERIOR", 0, 100, 0, 100],
      ["-900123456-7", "SOCIEDAD LOCAL", 0, 200, 0, 200],
      ["-CGONNYPML", "OTRO CLIENTE", 0, 0, 0, 0],
      ["TOTAL 130505", "CLIENTES", 0, 300, 0, 300],
    ] }], PARAMS);
    expect(rr.filasTercero).toHaveLength(3);
    expect(rr.filasTercero?.[0]).toMatchObject({ codigo: "130505", nitTercero: null, nombreTercero: "CLIENTE EXTERIOR", identidadTercero: { numeroDocumento: "14AK44723", tipoDocumento: null } });
    expect(rr.filasTercero?.[1]).toMatchObject({ codigo: "130505", nitTercero: "900123456", nombreTercero: "SOCIEDAD LOCAL", identidadTercero: { numeroDocumento: "900123456", digitoVerificacion: "7" } });
    expect(rr.filasTercero?.[2]).toMatchObject({ codigo: "130505", nitTercero: null, nombreTercero: "OTRO CLIENTE", identidadTercero: { numeroDocumento: "CGONNYPML", tipoDocumento: null } });
    expect([...new Set(rr.importReady.map((c) => c.code))]).toEqual(["130505"]);
    expect(rr.importReady.reduce((s, c) => s + (c.debitos ?? 0), 0)).toBe(300);
  });
});

// Panel «Reconocer terceros» del modal de carga: override EXPLÍCITO del usuario
// sobre cómo vienen los subtotales por tercero, sin tocar los patrones
// especializados (negrita, guion) que tienen su propia evidencia estructural.
describe("subtotalesTercero (panel «Ajustar lectura terceros»)", () => {
  const colsConTercero = { ...spec().columnas, tercero: 7 };
  // Formato CORPO LA MUJER: por cada tercero, un renglón de TOTAL y debajo el
  // mismo tercero por centro de costo (que lo suma).
  const totalMasDetalle = (terceros: number): GridHoja => {
    const filas: (string | number)[][] = [["Código", "Nombre", "SI", "DB", "CR", "Saldo", "Tercero"], ["110505", "Caja", 0, terceros * 30, 0, terceros * 30, ""]];
    for (let i = 0; i < terceros; i++) {
      const nit = String(900000000 + i);
      filas.push(["110505", "Caja", 0, 30, 0, 30, nit], ["110505", "Caja", 0, 10, 0, 10, nit], ["110505", "Caja", 0, 20, 0, 20, nit]);
    }
    return { nombre: "Balance", filas };
  };

  it('"total_mas_detalle": conserva solo el total de cada tercero, sin duplicar tercero ni cuenta', () => {
    const r = transformarTabular(spec({ columnas: colsConTercero, subtotalesTercero: "total_mas_detalle" }), [totalMasDetalle(2)], PARAMS);
    expect(r.filasTercero).toHaveLength(2);
    expect(r.filasTercero?.map((t) => t.debitos)).toEqual([30, 30]);
    expect(r.importReady.find((c) => c.code === "110505")?.debitos).toBe(60);
    expect(r.excepciones.some((e) => e.regla === "Detalle omitido bajo el total de su tercero")).toBe(true);
  });

  it("el desglose omitido no queda en el staging: el borrador no lo revive como movimiento (Corpo Mujer 370505)", () => {
    const r = transformarTabular(spec({ columnas: colsConTercero, subtotalesTercero: "total_mas_detalle" }), [totalMasDetalle(2)], PARAMS);
    // Solo la fila de la cuenta: ni los totales por tercero ni su desglose llevan el código.
    expect(r.filasCrudas.filter((f) => f.codigo === "110505").map((f) => f.tipoFila)).toEqual(["movimiento"]);
    const filas = r.filasCrudas.map((f) => ({ ...f, tipoFilaForzado: null, desacoplada: false, padreManual: null }));
    reclasificarHuerfanas(filas);
    const movimientos = filas.filter((f) => f.codigo === "110505" && f.tipoFila === "movimiento");
    expect(movimientos.reduce((a, f) => a + f.saldoFinal, 0)).toBe(60);
  });

  it('"auto" lo detecta solo cuando el patrón domina el archivo', () => {
    const r = transformarTabular(spec({ columnas: colsConTercero }), [totalMasDetalle(25)], PARAMS);
    expect(r.filasTercero).toHaveLength(25);
    // Con pocos bloques no hay evidencia suficiente: «auto» no toca nada.
    const pocos = transformarTabular(spec({ columnas: colsConTercero }), [totalMasDetalle(2)], PARAMS);
    expect(pocos.filasTercero).toHaveLength(6);
  });

  it('"tercero_totalizado": nunca omite renglones aunque cuadren', () => {
    const r = transformarTabular(spec({ columnas: colsConTercero, subtotalesTercero: "tercero_totalizado" }), [totalMasDetalle(25)], PARAMS);
    expect(r.filasTercero).toHaveLength(75);
  });

  it("no toma como detalle dos renglones del mismo tercero que no suman el primero", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        ["Código", "Nombre", "SI", "DB", "CR", "Saldo", "Tercero"],
        ["110505", "Caja", 0, 100, 0, 100, ""],
        ["110505", "Caja", 0, 40, 0, 40, "900111111"],
        ["110505", "Caja", 0, 60, 0, 60, "900111111"],
      ],
    };
    const r = transformarTabular(spec({ columnas: colsConTercero, subtotalesTercero: "total_mas_detalle" }), [hoja], PARAMS);
    expect(r.filasTercero).toHaveLength(2);
  });
});

describe("transformarTabular — cuenta re-listada con guiones y tercero «*SIN NOMBRE*» (QUIFARMA)", () => {
  // Cada cuenta viene plana («11050501», el total), repetida con guiones («1105-05-01») y
  // debajo sus terceros con el mismo código: con NIT y, a veces, «*SIN NOMBRE*» sin NIT.
  // La columna C es el nombre de la cuenta o el del tercero según la fila; las cuentas
  // van en negrita.
  const T = Array(7).fill(true);
  const N = Array(7).fill(false);
  function hojaQuifarma(): GridHoja {
    const filas: GridHoja["filas"] = [["Cuenta", "NIT", "Descripcion", "Saldo Inicial", "Debitos", "Creditos", "Saldo Final"]];
    const negrita: boolean[][] = [T];
    const fila = (valores: GridHoja["filas"][number], b: boolean) => { filas.push(valores); negrita.push(b ? T : N); };
    fila(["1105", "", "CAJA", 130, 12, 47, 95], true);
    fila(["110505", "", "CAJA", 130, 12, 47, 95], true);
    fila(["11050501", "", "CAJA GENERAL", 100, 0, 40, 60], true);
    fila(["1105-05-01", "", "CAJA GENERAL", 100, 0, 40, 60], true);
    fila(["1105-05-01", "", "*SIN NOMBRE*                    ", 10, 0, 0, 10], false);
    fila(["1105-05-01", "890938300", "QUIFARMA S.A.S                  ", 90, 0, 40, 50], false);
    // Sin fila plana: la de guiones ES la cuenta.
    fila(["1105-05-04", "", "DOLARES EN CAJA", 30, 5, 0, 35], true);
    fila(["1105-05-04", "", "*SIN NOMBRE*", -5, 5, 0, 0], false);
    fila(["1105-05-04", "TCM-0761", "BANCOLOMBIA S.A", 35, 0, 0, 35], false);
    // Solo un tercero, sin NIT, con los mismos importes de la cuenta.
    fila(["11050508", "", "CAJA ECOMMERCE", 0, 7, 7, 0], true);
    fila(["1105-05-08", "", "CAJA ECOMMERCE", 0, 7, 7, 0], true);
    fila(["1105-05-08", "", "*SIN NOMBRE*", 0, 7, 7, 0], false);
    fila(["1305", "", "CLIENTES", 350, 70, 35, 385], true);
    fila(["130505", "", "NACIONALES", 350, 70, 35, 385], true);
    fila(["13050501", "", "CLIENTES NACIONALES", 350, 70, 35, 385], true);
    fila(["1305-05-01", "", "CLIENTES NACIONALES", 350, 70, 35, 385], true);
    for (let i = 0; i < 35; i++) fila(["1305-05-01", String(900000100 + i), `CLIENTE ${i} S.A.S`, 10, 2, 1, 11], false);
    fila(["Total General", "", "", 0, 82, 82, 0], false);
    return { nombre: "SEPTIEMBRE", filas, negrita };
  }
  const columnas = { ...spec().columnas, codigo: 1, nombre: 3, saldoInicial: 4, debitos: 5, creditos: 6, saldoFinal: 7, tercero: 2, nombreTercero: 0 };
  const specQ = (over: Partial<MappingSpec["columnas"]> = {}) =>
    spec({ hoja: "SEPTIEMBRE", signoCredito: "magnitud", columnas: { ...columnas, ...over } });

  it("cuenta cada auxiliar una sola vez y cuadra contra el total del archivo", () => {
    const rr = transformarTabular(specQ(), [hojaQuifarma()], PARAMS);
    const porCodigo = Object.fromEntries(rr.importReady.map((c) => [c.code, [c.prevBalance, c.debitos, c.creditos, c.balance]]));
    expect(porCodigo).toEqual({
      "11050501": [100, 0, 40, 60],
      "11050504": [30, 5, 0, 35],
      "11050508": [0, 7, 7, 0],
      "13050501": [350, 70, 35, 385],
    });
    expect(rr.cuadre.cuadra).toBe(true);
    // Ni la repetición ni los terceros sin documento llegan como filas de la cuenta.
    expect(rr.filasCrudas.filter((f) => f.tipoFila === "movimiento").map((f) => f.codigoCrudo)).toEqual(["11050501", "1105-05-04", "11050508", "13050501"]);
    expect(rr.excepciones.find((e) => e.regla === "Cuenta repetida en otra notación")?.valor).toBe("3 fila(s)");
    expect(rr.excepciones.find((e) => e.regla === "Tercero sin documento dentro del detalle de la cuenta")?.valor).toBe("3 fila(s)");
  });

  it("guarda el «*SIN NOMBRE*» como tercero y los terceros de cada cuenta suman su total", () => {
    const rr = transformarTabular(specQ(), [hojaQuifarma()], PARAMS);
    const terceros = rr.filasTercero ?? [];
    const caja = terceros.filter((t) => t.codigo === "11050501");
    expect(caja.map((t) => [t.nitTercero, t.nombreTercero, t.nombreCuenta, t.saldoFinal])).toEqual([
      [null, "*SIN NOMBRE*", "CAJA GENERAL", 10],
      ["890938300", "QUIFARMA S.A.S", "CAJA GENERAL", 50],
    ]);
    expect(caja[1].identidadTercero?.nombre).toBe("QUIFARMA S.A.S");
    // Documento alfanumérico: el nombre es el de la columna C, el documento se conserva.
    const dolares = terceros.filter((t) => t.codigo === "11050504");
    expect(dolares.map((t) => t.nombreTercero)).toEqual(["*SIN NOMBRE*", "BANCOLOMBIA S.A"]);
    expect(dolares[1].identidadTercero?.numeroDocumento).toBe("TCM-0761");
    expect(terceros.filter((t) => t.codigo === "11050508").map((t) => t.nombreTercero)).toEqual(["*SIN NOMBRE*"]);
    for (const c of rr.importReady) {
      const suyos = terceros.filter((t) => t.codigo === c.code);
      expect(suyos.reduce((s, t) => s + t.saldoInicial, 0)).toBeCloseTo(c.prevBalance ?? 0, 2);
      expect(suyos.reduce((s, t) => s + t.debitos, 0)).toBeCloseTo(c.debitos ?? 0, 2);
      expect(suyos.reduce((s, t) => s + t.creditos, 0)).toBeCloseTo(c.creditos ?? 0, 2);
      expect(suyos.reduce((s, t) => s + t.saldoFinal, 0)).toBeCloseTo(c.balance, 2);
    }
  });

  it("lee igual si la estructura declara la columna del nombre de la cuenta como nombre del tercero", () => {
    const base = transformarTabular(specQ(), [hojaQuifarma()], PARAMS);
    const compartida = transformarTabular(specQ({ nombreTercero: 3 }), [hojaQuifarma()], PARAMS);
    expect(compartida.importReady).toEqual(base.importReady);
    expect(compartida.filasTercero?.map((t) => [t.codigo, t.nitTercero, t.nombreTercero])).toEqual(base.filasTercero?.map((t) => [t.codigo, t.nitTercero, t.nombreTercero]));
  });
});

describe("transformarTabular — tabla por tercero: cuenta sin valores, terceros por nombre y «Total» al pie", () => {
  const columnas = { codigo: 1, codigoFragmentos: [], nombre: 1, saldoInicial: 2, debitos: 3, creditos: 4, saldoFinal: 5, saldoFinalDebito: 0, saldoFinalCredito: 0, tercero: 0 };
  const hojaTabla = (totalCaja: number[] = [1400, 0, 100, 1300]): GridHoja => ({
    nombre: "Balance",
    filas: [
      [null, "Saldo Inicial", "Débitos", "Créditos", "Saldo Final"],
      ["1 ACTIVO", null, null, null, null],
      ["11 DISPONIBLE", null, null, null, null],
      ["1105 CAJA", null, null, null, null],
      ["110515 TARJETA PREPAGO VISA CAJA MENOR", null, null, null, null],
      ["BANCOLOMBIA S.A.", 500, 0, 0, 500],
      ["3M COLOMBIA S.A.", 900, 0, 100, 800], // nombre que empieza por número: sigue siendo tercero
      ["TERCERO SIN SALDO", 0, 0, 0, 0],
      ["Total 110515 TARJETA PREPAGO VISA CAJA MENOR", ...totalCaja],
      ["Total 1105 CAJA", ...totalCaja],
      ["Total 11 DISPONIBLE", ...totalCaja],
      ["Total 1 ACTIVO", ...totalCaja],
      ["2 PASIVO", null, null, null, null],
      ["25 OBLIGACIONES LABORALES", null, null, null, null],
      ["2510 CESANTIAS CONSOLIDADAS", null, null, null, null],
      ["251010 LEY 50 DE 1990 Y NORMAS POSTERIORES", null, null, null, null],
      ["PEREZ GOMEZ  JUAN", 1400, 100, 0, 1300],
      ["Total 251010 LEY 50 DE 1990 Y NORMAS POSTERIORES", 1400, 100, 0, 1300],
      ["Total 2510 CESANTIAS CONSOLIDADAS", 1400, 100, 0, 1300],
      ["Total 25 OBLIGACIONES LABORALES", 1400, 100, 0, 1300],
      ["Total 2 PASIVO", 1400, 100, 0, 1300],
      ["Total general", 2800, 100, 100, 2600],
    ],
  });

  it("construye el saldo de cada cuenta sumando sus terceros y guarda los terceros por nombre", () => {
    const rr = transformarTabular(spec({ columnas, signoCredito: "magnitud" }), [hojaTabla()], PARAMS);
    expect(rr.importReady.map((c) => [c.code, c.name, c.prevBalance, c.debitos, c.creditos, c.balance])).toEqual([
      ["110515", "TARJETA PREPAGO VISA CAJA MENOR", 1400, 0, 100, 1300],
      ["251010", "LEY 50 DE 1990 Y NORMAS POSTERIORES", 1400, 100, 0, 1300],
    ]);
    expect(rr.filasTercero?.map((t) => [t.codigo, t.nitTercero, t.nombreTercero, t.saldoFinal])).toEqual([
      ["110515", null, "BANCOLOMBIA S.A.", 500],
      ["110515", null, "3M COLOMBIA S.A.", 800],
      ["110515", null, "TERCERO SIN SALDO", 0],
      ["251010", null, "PEREZ GOMEZ JUAN", 1300],
    ]);
    expect(rr.filasTercero?.[0].nombreCuenta).toBe("TARJETA PREPAGO VISA CAJA MENOR");
    // Las agrupadoras vienen con la fila vacía: toman su «Total» al pie.
    expect(rr.filasCrudas.filter((f) => f.tipoFila === "agrupadora").map((f) => [f.codigo, f.saldoInicial, f.debitos, f.creditos, f.saldoFinal])).toEqual([
      ["1", 1400, 0, 100, 1300],
      ["11", 1400, 0, 100, 1300],
      ["1105", 1400, 0, 100, 1300],
      ["2", 1400, 100, 0, 1300],
      ["25", 1400, 100, 0, 1300],
      ["2510", 1400, 100, 0, 1300],
    ]);
    expect(rr.excepciones.some((e) => e.regla === "Saldo de la cuenta construido desde sus terceros" && e.valor === "2 cuenta(s)")).toBe(true);
    expect(rr.excepciones.some((e) => e.regla === "Los terceros no suman el total al pie de la cuenta")).toBe(false);
    expect(rr.cuadre.partidaDobleCuadra).toBe(true);
  });

  it("da lo mismo si la estructura declara el tercero en la columna de la cuenta", () => {
    const base = transformarTabular(spec({ columnas, signoCredito: "magnitud" }), [hojaTabla()], PARAMS);
    for (const extra of [{ tercero: 1 }, { nombreTercero: 1 }]) {
      const rr = transformarTabular(spec({ columnas: { ...columnas, ...extra }, signoCredito: "magnitud" }), [hojaTabla()], PARAMS);
      expect(rr.importReady).toEqual(base.importReady);
      expect(rr.filasTercero?.map((t) => [t.codigo, t.nombreTercero, t.saldoFinal])).toEqual(base.filasTercero?.map((t) => [t.codigo, t.nombreTercero, t.saldoFinal]));
    }
  });

  it("avisa cuando los terceros no suman el total al pie, y carga la suma de los terceros", () => {
    const rr = transformarTabular(spec({ columnas, signoCredito: "magnitud" }), [hojaTabla([1400, 0, 100, 9999])], PARAMS);
    expect(rr.importReady.find((c) => c.code === "110515")?.balance).toBe(1300);
    const aviso = rr.excepciones.find((e) => e.regla === "Los terceros no suman el total al pie de la cuenta");
    expect(aviso?.valor).toBe("1 cuenta(s): 110515");
  });

  it("no toma como terceros las subcuentas con valores bajo una cuenta sin valores", () => {
    const hoja: GridHoja = {
      nombre: "Balance",
      filas: [
        [null, "Saldo Inicial", "Débitos", "Créditos", "Saldo Final"],
        ["110505 CAJA", null, null, null, null],
        ["11050501 CAJA GENERAL", 100, 0, 0, 100],
        ["11050502 CAJA MENOR", 50, 0, 0, 50],
        ["Total 110505 CAJA", 150, 0, 0, 150],
      ],
    };
    const rr = transformarTabular(spec({ columnas, signoCredito: "magnitud" }), [hoja], PARAMS);
    expect(rr.filasTercero).toBeUndefined();
    expect(rr.importReady.map((c) => [c.code, c.balance])).toEqual([["11050501", 100], ["11050502", 50]]);
  });
});

describe("normalizarCodigo — código y nombre con números en la misma celda", () => {
  it("separa el código cuando el nombre trae números", () => {
    expect(normalizarCodigo("251010 LEY 50 DE 1990 Y NORMAS POSTERIORES")).toBe("251010");
    expect(normalizarCodigo("417501 DEVOLUCIONES 6810")).toBe("417501");
    expect(normalizarCodigo("110515 TARJETA PREPAGO VISA CAJA MENOR")).toBe("110515");
  });
  it("no convierte en cuenta un rótulo de total ni un nombre", () => {
    expect(/^\d+$/.test(normalizarCodigo("Total 251010 LEY 50 DE 1990"))).toBe(false);
    expect(/^\d+$/.test(normalizarCodigo("BANCOLOMBIA CTA CTE 313 670 478 15"))).toBe(false);
  });
});

describe("transformarTabular — cuenta en dos columnas: «Cuenta» con el NIT del tercero y «Cta» (GAF)", () => {
  // Cuenta | Descripción | Inicial | Débito | Crédito | Saldo | Cta | Ampliado | Nit Real
  const ENCABEZADO = ["Cuenta", "Descripción", "Inicial", "Débito", "Crédito", "Saldo", "Cta", "Ampliado", "Nit Real"];
  const cuenta = (codigo: number, nombre: string, m: number[]) => [codigo, nombre, ...m, codigo, "U", 0];
  const tercero = (nit: number, nombre: string, cta: number, m: number[]) => [nit, nombre, ...m, cta, "N", ""];
  const separador = () => ["", "", "", "", "", "", "", "N", ""];
  const hojaGaf = (extra130505: (string | number)[][] = []): GridHoja => ({
    nombre: "09 X TER",
    filas: [
      ENCABEZADO,
      cuenta(1, "ACTIVO", [11250, 5125, 2000, 14375]),
      cuenta(11, "DISPONIBLE", [1250, 125, 0, 1375]),
      cuenta(1105, "CAJA", [1250, 125, 0, 1375]),
      cuenta(110505, "CAJA GENERAL", [50, 5, 0, 55]),
      cuenta(110515, "BASE CAJA MENOR", [1200, 120, 0, 1320]),
      ...Array.from({ length: 12 }, (_, i) => tercero(1020457000 + i, `EMPLEADO ${i}`, 110515, [100, 10, 0, 110])),
      separador(),
      cuenta(13, "DEUDORES", [10000, 5000, 2000, 13000]),
      cuenta(1305, "CLIENTES", [10000, 5000, 2000, 13000]),
      cuenta(130505, "NACIONALES", [10000, 5000, 2000, 13000]),
      ...Array.from({ length: 10 }, (_, i) => tercero(890900000 + i, `CLIENTE ${i} S.A.S.`, 130505, [1000, 500, 200, 1300])),
      ...extra130505,
      separador(),
      cuenta(2, "PASIVO", [-1500, 300, 900, -2100]),
      cuenta(22, "PROVEEDORES", [-1500, 300, 900, -2100]),
      cuenta(2205, "NACIONALES", [-1500, 300, 900, -2100]),
      ...Array.from({ length: 3 }, (_, i) => tercero(860000100 + i, `PROVEEDOR ${i}`, 2205, [-500, 100, 300, -700])),
      separador(),
    ],
  });
  const columnas = { codigo: 7, codigoFragmentos: [], nombre: 2, saldoInicial: 3, debitos: 4, creditos: 5, saldoFinal: 6, saldoFinalDebito: 0, saldoFinalCredito: 0, tercero: 0, nombreTercero: 0 };
  const leer = (over: Partial<MappingSpec> = {}, hoja = hojaGaf()) =>
    transformarTabular(spec({ hoja: "09 X TER", columnas, signoCredito: "magnitud", ...over }), [hoja], PARAMS);
  const cuentas = (r: ReturnType<typeof leer>) => r.importReady.map((c) => [c.code, c.name, c.prevBalance, c.debitos, c.creditos, c.balance]);
  const terceros = (r: ReturnType<typeof leer>) => (r.filasTercero ?? []).map((t) => [t.codigo, t.nombreCuenta, t.nitTercero, t.nombreTercero, t.saldoFinal]);

  it("toma el saldo de la fila de la cuenta y guarda cada NIT como tercero de su cuenta", () => {
    const r = leer();
    expect(cuentas(r)).toEqual([
      ["110505", "CAJA GENERAL", 50, 5, 0, 55],
      ["110515", "BASE CAJA MENOR", 1200, 120, 0, 1320],
      ["130505", "NACIONALES", 10000, 5000, 2000, 13000],
    ]);
    // Ningún NIT entra como cuenta y la cuenta de 4 dígitos con terceros queda para el borrador.
    expect(r.filasCrudas.map((f) => f.codigo)).toEqual(["1", "11", "1105", "110505", "110515", "13", "1305", "130505", "2", "22", "2205"]);
    expect(r.filasCrudas.find((f) => f.codigo === "2205")?.saldoFinal).toBe(-2100);
    const t = terceros(r);
    expect(t).toHaveLength(25);
    expect(t[0]).toEqual(["110515", "BASE CAJA MENOR", "102045700", "EMPLEADO 0", 110]);
    expect(t[12]).toEqual(["130505", "NACIONALES", "890900000", "CLIENTE 0 S.A.S.", 1300]);
    expect(t[24]).toEqual(["2205", "NACIONALES", "860000102", "PROVEEDOR 2", -700]);
    // La fila de la cuenta nunca se guarda como tercero de sí misma.
    expect((r.filasTercero ?? []).some((x) => x.identidadTercero?.documentoOriginal === x.codigo)).toBe(false);
    expect(r.excepciones.map((e) => e.regla)).toContain("Tercero en la columna de la cuenta");
    expect(r.excepciones.map((e) => e.regla)).not.toContain("Los terceros no suman el saldo de su cuenta");
  });

  it("lee igual sea cual sea la columna que la estructura tomó como código o tercero", () => {
    const base = leer();
    const variantes: Partial<MappingSpec>[] = [
      { columnas: { ...columnas, codigo: 1 } }, // «Cuenta»: el NIT quedaba como una cuenta
      { columnas: { ...columnas, tercero: 9 } }, // «Nit Real»: 0 en las cuentas, vacía en los terceros
      { columnas: { ...columnas, tercero: 1 } }, // ya bien mapeado
      { columnas: { ...columnas, codigo: 1, nombreTercero: 8 } }, // «Ampliado» no es el nombre
      { reglaDetalle: { tipo: "columna", columna: 8, valor: "U" } }, // marca de cuenta por «Ampliado»
    ];
    for (const over of variantes) {
      const r = leer(over);
      expect(cuentas(r)).toEqual(cuentas(base));
      expect(terceros(r)).toEqual(terceros(base));
    }
  });

  it("sin corrección no avisa: la estructura ya leía la cuenta de «Cta» y el tercero de «Cuenta»", () => {
    const r = leer({ columnas: { ...columnas, tercero: 1 } });
    expect(r.excepciones.map((e) => e.regla)).not.toContain("Tercero en la columna de la cuenta");
  });

  it("avisa las cuentas cuyos terceros no suman la cuenta y conserva el saldo de la cuenta", () => {
    const r = leer({}, hojaGaf([tercero(99999999999, "NIT CIERRE", 130505, [-500, 0, 0, -500])]));
    expect(cuentas(r).find((c) => c[0] === "130505")).toEqual(["130505", "NACIONALES", 10000, 5000, 2000, 13000]);
    expect(r.excepciones.find((e) => e.regla === "Los terceros no suman el saldo de su cuenta")?.valor).toBe("1 cuenta(s): 130505");
  });

  it("no confunde con este formato una segunda columna de cuenta sin terceros ni un detalle sin documento", () => {
    const porCuenta: GridHoja = {
      nombre: "09 X TER",
      filas: [ENCABEZADO, ...Array.from({ length: 30 }, (_, i) => cuenta(110500 + i, `CUENTA ${i}`, [1, 0, 0, 1]))],
    };
    expect(resolverCuentaDeReferencia(spec({ hoja: "09 X TER", columnas }), porCuenta)).toBeNull();
    // Código repetido en el detalle con la otra columna vacía (SIIGO «por cuenta»): no es este formato.
    const repetido: GridHoja = {
      nombre: "09 X TER",
      filas: [ENCABEZADO, cuenta(110515, "BASE CAJA MENOR", [30, 0, 0, 30]),
        ...Array.from({ length: 30 }, (_, i) => ["", `EMPLEADO ${i}`, 1, 0, 0, 1, 110515, "N", ""])],
    };
    expect(resolverCuentaDeReferencia(spec({ hoja: "09 X TER", columnas }), repetido)).toBeNull();
  });
});
