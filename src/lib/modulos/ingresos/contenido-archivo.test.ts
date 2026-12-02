import { describe, expect, it } from "vitest";
import {
  avisosContenido as avisosSigno,
  clasificadorRenglonPropio,
  contenidoResta,
  descripcionContenidoCargado,
  esFilaNotaCredito,
  exigeSignoNotasCredito,
  exigeSignoVentas,
  infoSignoNotasCredito,
  infoSignoVentas,
  leerContenidoDeLote as leerSigno,
  mensajeSignoNotasCredito,
  mensajeSignoVentas,
  nombraDevolucion,
  nombraNotaDebito,
  notasConSignoDeVentas,
} from "./contenido-archivo";
import {
  agregarContenidoArchivo,
  avisosContenido,
  clasificadorNotaCredito,
  contarSignos,
  detalleAuditoriaContenido,
  esContenidoArchivo,
  invertirNotasCredito,
  leerContenidoArchivos,
  leerContenidoDeLote,
  nombraNotaCredito,
  ofertaAnexo,
  type ContenidoArchivoCargue,
  type VigentePeriodoModulo,
} from "./contenido-archivo";

describe("signo de un archivo de solo notas crédito", () => {
  it("cuenta positivos y negativos sin vacíos ni ceros", () => {
    expect(contarSignos([100, -20, null, 0, undefined, 30, Number.NaN])).toEqual({ positivos: 2, negativos: 1, suma: 110 });
  });

  it("invierte cuando la mayoría viene en positivo y no cuando ya viene en negativo", () => {
    expect(invertirNotasCredito({ positivos: 120, negativos: 2, suma: 5_000 })).toBe(true);
    expect(invertirNotasCredito({ positivos: 2, negativos: 120, suma: -5_000 })).toBe(false);
  });

  it("en un empate decide la suma, y sin valores no invierte", () => {
    expect(invertirNotasCredito({ positivos: 1, negativos: 1, suma: 80 })).toBe(true);
    expect(invertirNotasCredito({ positivos: 1, negativos: 1, suma: -80 })).toBe(false);
    expect(invertirNotasCredito({ positivos: 0, negativos: 0, suma: 0 })).toBe(false);
  });
});

describe("renglón propio de las notas crédito", () => {
  it("antepone «Notas crédito» al concepto, o lo usa solo si la fila no trae concepto", () => {
    expect(clasificadorNotaCredito("Ventas nacionales")).toBe("Notas crédito · Ventas nacionales");
    expect(clasificadorNotaCredito("  Ventas   nacionales ")).toBe("Notas crédito · Ventas nacionales");
    expect(clasificadorNotaCredito(null)).toBe("Notas crédito");
    expect(clasificadorNotaCredito("   ")).toBe("Notas crédito");
  });

  it("es idempotente y respeta un concepto que ya nombra una nota crédito", () => {
    const una = clasificadorNotaCredito("Ventas");
    expect(clasificadorNotaCredito(una)).toBe(una);
    expect(clasificadorNotaCredito("Nota Crédito")).toBe("Nota Crédito");
    expect(clasificadorNotaCredito("NOTAS DE CREDITO VENTAS")).toBe("NOTAS DE CREDITO VENTAS");
    expect(clasificadorNotaCredito("NC ventas")).toBe("NC ventas");
    expect(nombraNotaCredito("Factura de Venta")).toBe(false);
    expect(nombraNotaCredito("Crédito comercial")).toBe(false);
  });
});

describe("lectores tolerantes", () => {
  it("valida el contenido declarado", () => {
    expect(esContenidoArchivo("notas_credito")).toBe(true);
    expect(esContenidoArchivo("devoluciones")).toBe(true);
    expect(esContenidoArchivo("notas_debito")).toBe(true);
    expect(esContenidoArchivo("otra")).toBe(false);
    expect(esContenidoArchivo(null)).toBe(false);
  });

  it("lee lo que la lectura dejó en el spec del lote", () => {
    expect(leerContenidoDeLote({ signoContenido: { contenido: "notas_credito", invertido: true, positivos: 3, negativos: 1 } }))
      .toEqual({ contenido: "notas_credito", invertido: true, positivos: 3, negativos: 1 });
    expect(leerContenidoDeLote({ signoContenido: { contenido: "otra" } })).toBeNull();
    expect(leerContenidoDeLote({})).toBeNull();
    expect(leerContenidoDeLote(null)).toBeNull();
  });

  it("lee la lista por archivo del cargue; null = cargue anterior", () => {
    expect(leerContenidoArchivos(null)).toBeNull();
    expect(leerContenidoArchivos({})).toBeNull();
    expect(leerContenidoArchivos([])).toBeNull();
    expect(leerContenidoArchivos([
      { loteId: "a", archivo: "facturas.xlsx", contenido: "facturas", signoInvertido: false, filas: 10, total: 1_200 },
      { archivo: 5 },
      { loteId: null, archivo: "viejo.xlsx", contenido: "raro", filas: -1, total: "x", previo: true },
    ])).toEqual([
      { loteId: "a", archivo: "facturas.xlsx", contenido: "facturas", signoInvertido: false, filas: 10, total: 1_200 },
      { loteId: null, archivo: "viejo.xlsx", contenido: null, signoInvertido: false, filas: 0, total: 0, previo: true },
    ]);
  });
});

describe("lista por archivo del cargue", () => {
  const nuevo: ContenidoArchivoCargue = { loteId: "nc", archivo: "notas.xlsx", contenido: "notas_credito", signoInvertido: true, filas: 4, total: -80 };

  it("suma el archivo a la lista existente", () => {
    const actual: ContenidoArchivoCargue[] = [{ loteId: "f", archivo: "facturas.xlsx", contenido: "facturas", signoInvertido: false, filas: 10, total: 1_200 }];
    expect(agregarContenidoArchivo(actual, { loteId: "f", archivo: "facturas.xlsx", filas: 10, total: 1_200 }, nuevo)).toEqual([...actual, nuevo]);
  });

  it("sobre un cargue anterior, arranca con lo que ya tenía como entrada «previo»", () => {
    expect(agregarContenidoArchivo(null, { loteId: "v1", archivo: null, filas: 10, total: 1_200 }, nuevo)).toEqual([
      { loteId: "v1", archivo: "Archivos anteriores", contenido: null, signoInvertido: false, filas: 10, total: 1_200, previo: true },
      nuevo,
    ]);
  });
});

describe("oferta de agregar al cargue vigente", () => {
  const vigente: VigentePeriodoModulo = {
    encabezadoId: 7,
    version: 1,
    periodo: "2025-12",
    total: 1_200,
    filas: 10,
    congelado: false,
    enFirme: false,
    contenidos: ["facturas"],
  };

  it("ofrece agregar notas crédito a un cargue vigente", () => {
    expect(ofertaAnexo("notas_credito", vigente)).toEqual({ ofrecer: true, aviso: null });
  });

  it("no ofrece nada para facturas o un archivo mixto sobre un cargue de facturas", () => {
    expect(ofertaAnexo("facturas", vigente)).toEqual({ ofrecer: false, aviso: null });
    expect(ofertaAnexo("mixto", vigente)).toEqual({ ofrecer: false, aviso: null });
  });

  it("ofrece agregar facturas a un cargue que solo tiene notas crédito", () => {
    expect(ofertaAnexo("facturas", { ...vigente, contenidos: ["notas_credito"] }).ofrecer).toBe(true);
    // Un cargue anterior (sin lista) no dice qué tenía: no se ofrece.
    expect(ofertaAnexo("facturas", { ...vigente, contenidos: null }).ofrecer).toBe(false);
  });

  it("ofrece agregar devoluciones y notas débito, que son parte del mismo cargue", () => {
    expect(ofertaAnexo("devoluciones", vigente)).toEqual({ ofrecer: true, aviso: null });
    expect(ofertaAnexo("notas_debito", vigente)).toEqual({ ofrecer: true, aviso: null });
    expect(ofertaAnexo("devoluciones", { ...vigente, enFirme: true }).ofrecer).toBe(false);
    expect(ofertaAnexo("notas_debito", { ...vigente, congelado: true }).aviso).toMatch(/congelada/);
  });

  it("ofrece agregar las facturas si el cargue todavía no las tiene", () => {
    expect(ofertaAnexo("facturas", { ...vigente, contenidos: ["devoluciones", "notas_credito", "notas_debito"] }).ofrecer).toBe(true);
    expect(ofertaAnexo("facturas", { ...vigente, contenidos: ["facturas", "devoluciones"] }).ofrecer).toBe(false);
    expect(ofertaAnexo("facturas", { ...vigente, contenidos: ["devoluciones", null] }).ofrecer).toBe(false);
    // Un archivo mixto puede traer las mismas notas crédito: solo se ofrece si el cargue no las tiene.
    expect(ofertaAnexo("mixto", { ...vigente, contenidos: ["devoluciones"] }).ofrecer).toBe(true);
    expect(ofertaAnexo("mixto", { ...vigente, contenidos: ["devoluciones", "notas_credito"] }).ofrecer).toBe(false);
  });

  it("sin cargue vigente o sin respuesta no hay oferta", () => {
    expect(ofertaAnexo("notas_credito", null)).toEqual({ ofrecer: false, aviso: null });
    expect(ofertaAnexo(null, vigente)).toEqual({ ofrecer: false, aviso: null });
  });

  it("con el cargue congelado o la conciliación en firme no se ofrece y se explica", () => {
    const congelado = ofertaAnexo("notas_credito", { ...vigente, congelado: true });
    expect(congelado.ofrecer).toBe(false);
    expect(congelado.aviso).toMatch(/congelada/);
    const enFirme = ofertaAnexo("notas_credito", { ...vigente, enFirme: true });
    expect(enFirme.ofrecer).toBe(false);
    expect(enFirme.aviso).toMatch(/en firme/);
  });
});

describe("lo que cuenta el borrador y la bitácora", () => {
  it("notas crédito invertidas: lo informa y avisa las filas que quedaron sumando", () => {
    const avisos = avisosContenido({ contenido: "notas_credito", invertido: true, positivos: 40, negativos: 2 });
    expect(avisos.map((a) => a.tono)).toEqual(["info", "aviso"]);
    expect(avisos[0].texto).toMatch(/se cambiaron a negativo/);
    expect(avisos[1].texto).toMatch(/2 filas venían en negativo/);
  });

  it("notas crédito ya negativas: se dejan igual", () => {
    const avisos = avisosContenido({ contenido: "notas_credito", invertido: false, positivos: 0, negativos: 12 });
    expect(avisos).toHaveLength(1);
    expect(avisos[0].texto).toMatch(/ya venían en negativo/);
  });

  it("solo facturas con la mayoría en negativo: pregunta si no eran notas crédito", () => {
    expect(avisosContenido({ contenido: "facturas", invertido: false, positivos: 1, negativos: 9 })[0].tono).toBe("aviso");
    expect(avisosContenido({ contenido: "facturas", invertido: false, positivos: 9, negativos: 1 })).toEqual([]);
    expect(avisosContenido({ contenido: "mixto", invertido: false, positivos: 1, negativos: 9 })).toEqual([]);
  });

  it("detalle de auditoría", () => {
    expect(detalleAuditoriaContenido(null)).toBe("");
    expect(detalleAuditoriaContenido({ contenido: "facturas", invertido: false, positivos: 3, negativos: 0 })).toBe(" · contenido: Facturas");
    expect(detalleAuditoriaContenido({ contenido: "notas_credito", invertido: true, positivos: 3, negativos: 1 }))
      .toBe(" · contenido: Notas crédito (signo invertido: 3 valores en positivo, 1 en negativo)");
  });
});

describe("signo declarado de las notas crédito (17/Oct/2026)", () => {
  it("se pregunta con notas crédito en el archivo", () => {
    expect(exigeSignoNotasCredito("mixto")).toBe(true);
    expect(exigeSignoNotasCredito("notas_credito")).toBe(true);
    expect(exigeSignoNotasCredito("facturas")).toBe(false);
  });

  it("reconoce la nota crédito por el concepto o el documento", () => {
    expect(esFilaNotaCredito("Nota Crédito", "D-1")).toBe(true);
    expect(esFilaNotaCredito("Ventas", "NC-1043")).toBe(true);
    expect(esFilaNotaCredito("Ventas", "NC1043")).toBe(true);
    expect(esFilaNotaCredito("Ventas", "N.C. 12")).toBe(true);
    expect(esFilaNotaCredito("Ventas", "F-1043")).toBe(false);
    expect(esFilaNotaCredito("Ventas nacionales", null)).toBe(false);
  });

  it("contenido dudoso: lo declarado contradice lo que trae el archivo", () => {
    const dudoso = avisosSigno({ contenido: "notas_credito", invertido: true, positivos: 1, negativos: 5, declarado: "positivo" });
    expect(dudoso.some((a) => a.tono === "aviso" && /quedaron SUMANDO/.test(a.texto))).toBe(true);
    const mixto = avisosSigno({ contenido: "mixto", invertido: false, positivos: 3, negativos: 0, declarado: "negativo", notasCredito: { reconocidas: 2, enPositivo: 2, invertidas: 0 } });
    expect(mixto.some((a) => a.tono === "aviso" && /quedaron SUMANDO/.test(a.texto))).toBe(true);
    const bien = avisosSigno({ contenido: "mixto", invertido: false, positivos: 3, negativos: 0, declarado: "positivo", notasCredito: { reconocidas: 2, enPositivo: 2, invertidas: 2 } });
    expect(bien).toEqual([expect.objectContaining({ tono: "info" })]);
  });

  it("el spec del lote conserva la declaración y lo hecho en el mixto", () => {
    expect(leerSigno({ signoContenido: { contenido: "mixto", invertido: false, positivos: 2, negativos: 0, declarado: "positivo", notasCredito: { reconocidas: 1, enPositivo: 1, invertidas: 1 } } }))
      .toEqual({ contenido: "mixto", invertido: false, positivos: 2, negativos: 0, declarado: "positivo", notasCredito: { reconocidas: 1, enPositivo: 1, invertidas: 1 } });
    // Un lote anterior no trae la declaración.
    expect(leerSigno({ signoContenido: { contenido: "notas_credito", invertido: true, positivos: 2, negativos: 0 } })).not.toHaveProperty("declarado");
  });
});

describe("signo declarado de las ventas (19/Oct/2026)", () => {
  it("se pregunta con facturas en el archivo", () => {
    expect(exigeSignoVentas("mixto")).toBe(true);
    expect(exigeSignoVentas("facturas")).toBe(true);
    expect(exigeSignoVentas("notas_credito")).toBe(false);
    expect(exigeSignoVentas(null)).toBe(false);
  });

  it("las notas crédito se cambian solo si vienen con el mismo signo de las ventas", () => {
    expect(notasConSignoDeVentas("positivo", "positivo")).toBe(true);
    expect(notasConSignoDeVentas("negativo", "positivo")).toBe(false);
    expect(notasConSignoDeVentas("negativo", "negativo")).toBe(true);
    expect(notasConSignoDeVentas("positivo", "negativo")).toBe(false);
    // Lote anterior, sin el signo de las ventas: se toman en positivo, como antes.
    expect(notasConSignoDeVentas("positivo", undefined)).toBe(true);
  });

  it("las opciones de las notas crédito se dicen frente a las ventas", () => {
    expect(infoSignoNotasCredito("positivo", "positivo").opcion).toBe("En positivo (hay que cambiarlas a negativo)");
    expect(infoSignoNotasCredito("positivo", null).opcion).toBe("En positivo (hay que cambiarlas a negativo)");
    expect(infoSignoNotasCredito("positivo", "negativo").opcion).toMatch(/al revés de las ventas \(ya restan\)/);
    expect(infoSignoNotasCredito("negativo", "negativo").opcion).toMatch(/igual que las ventas/);
  });

  it("ventas en negativo coherentes con el archivo: informa la inversión", () => {
    const avisos = avisosSigno({ contenido: "mixto", invertido: true, positivos: 2263, negativos: 22314, ventas: "negativo", declarado: "positivo", notasCredito: { reconocidas: 0, enPositivo: 0, invertidas: 0 } });
    expect(avisos).toEqual([expect.objectContaining({ tono: "info", texto: expect.stringMatching(/se invirtió el archivo entero.*2\.263 filas que venían en positivo/) })]);
  });

  it("contenido dudoso: las ventas declaradas contradicen el archivo", () => {
    // Kakaraka: declaradas en positivo y la mayoría venía en negativo → en el cruce saldría al revés.
    const alReves = avisosSigno({ contenido: "mixto", invertido: false, positivos: 2263, negativos: 22314, ventas: "positivo", declarado: "negativo", notasCredito: { reconocidas: 0, enPositivo: 0, invertidas: 0 } });
    expect(alReves.some((a) => a.tono === "aviso" && /signo contrario a la contabilidad/.test(a.texto) && /«En negativo \(signo contable/.test(a.texto))).toBe(true);
    const negativoDeMas = avisosSigno({ contenido: "facturas", invertido: true, positivos: 10, negativos: 1, ventas: "negativo" });
    expect(negativoDeMas.some((a) => a.tono === "aviso" && /quedaron RESTANDO/.test(a.texto))).toBe(true);
    // Solo facturas declaradas en positivo con la mayoría en negativo: también sugiere notas crédito.
    const facturas = avisosSigno({ contenido: "facturas", invertido: false, positivos: 1, negativos: 9, ventas: "positivo" });
    expect(facturas).toHaveLength(1);
    expect(facturas[0].texto).toMatch(/Solo notas crédito/);
  });

  it("archivo mixto con ventas en negativo: notas que quedaron sumando se nombran frente a las ventas", () => {
    const avisos = avisosSigno({ contenido: "mixto", invertido: true, positivos: 1, negativos: 9, ventas: "negativo", declarado: "positivo", notasCredito: { reconocidas: 2, enPositivo: 1, invertidas: 0 } });
    expect(avisos.some((a) => a.tono === "aviso" && /viene en negativo, igual que las ventas, y quedó SUMANDO/.test(a.texto) && /«En negativo, igual que las ventas/.test(a.texto))).toBe(true);
    const cambiadas = avisosSigno({ contenido: "mixto", invertido: true, positivos: 0, negativos: 10, ventas: "negativo", declarado: "negativo", notasCredito: { reconocidas: 2, enPositivo: 2, invertidas: 2 } });
    expect(cambiadas.some((a) => a.tono === "info" && /igual que las ventas, se les cambió el signo/.test(a.texto))).toBe(true);
  });

  it("el lote y la bitácora conservan el signo de las ventas", () => {
    const lote = { signoContenido: { contenido: "mixto", invertido: true, positivos: 1, negativos: 3, ventas: "negativo", declarado: "positivo" } };
    expect(leerSigno(lote)).toMatchObject({ ventas: "negativo", invertido: true });
    expect(leerSigno({ signoContenido: { ...lote.signoContenido, ventas: "al revés" } })).not.toHaveProperty("ventas");
    expect(detalleAuditoriaContenido(leerSigno(lote))).toBe(" · contenido: Facturas y notas crédito · ventas declaradas en negativo (archivo invertido) · notas crédito declaradas en positivo");
  });
});

describe("devoluciones y notas débito en su propio archivo (2/Dic/2026)", () => {
  it("las devoluciones restan con su signo declarado; las notas débito suman, con el suyo", () => {
    expect([contenidoResta("notas_credito"), contenidoResta("devoluciones"), contenidoResta("notas_debito"), contenidoResta("facturas"), contenidoResta("mixto")])
      .toEqual([true, true, false, false, false]);
    expect([exigeSignoNotasCredito("devoluciones"), exigeSignoVentas("devoluciones")]).toEqual([true, false]);
    expect([exigeSignoNotasCredito("notas_debito"), exigeSignoVentas("notas_debito")]).toEqual([false, true]);
    expect(mensajeSignoNotasCredito("devoluciones")).toMatch(/vienen las devoluciones/);
    expect(mensajeSignoVentas("notas_debito")).toMatch(/vienen las notas débito/);
    expect(infoSignoVentas("negativo", "notas_debito").opcion).toBe("En negativo (hay que cambiarlas a positivo)");
    expect(infoSignoVentas("negativo", "facturas").opcion).toMatch(/signo contable/);
  });

  it("cada una va a su renglón propio, sin repetir el nombre", () => {
    expect(clasificadorRenglonPropio("devoluciones", "DVM")).toBe("Devoluciones · DVM");
    expect(clasificadorRenglonPropio("notas_debito", "NDM")).toBe("Notas débito · NDM");
    expect(clasificadorRenglonPropio("devoluciones", null)).toBe("Devoluciones");
    expect(clasificadorRenglonPropio("devoluciones", "DEVOLUCIONES EN VENTAS")).toBe("DEVOLUCIONES EN VENTAS");
    expect(clasificadorRenglonPropio("notas_debito", "Nota Débito")).toBe("Nota Débito");
    const una = clasificadorRenglonPropio("notas_debito", "Intereses");
    expect(clasificadorRenglonPropio("notas_debito", una)).toBe(una);
    expect([nombraDevolucion("Devolución mercancía"), nombraDevolucion("Ventas")]).toEqual([true, false]);
    expect([nombraNotaDebito("ND-12"), nombraNotaDebito("NDM"), nombraNotaDebito("Crédito")]).toEqual([true, false, false]);
  });

  it("devoluciones: el borrador cuenta el cambio de signo y avisa si lo declarado no coincide", () => {
    const bien = avisosSigno({ contenido: "devoluciones", invertido: true, positivos: 41, negativos: 0, declarado: "positivo" });
    expect(bien).toEqual([{ tono: "info", texto: expect.stringMatching(/como devoluciones .*41 filas.*se cambiaron a negativo.*«Devoluciones · …»/) }]);
    const alReves = avisosSigno({ contenido: "devoluciones", invertido: true, positivos: 0, negativos: 41, declarado: "positivo" });
    expect(alReves[0]).toEqual({ tono: "aviso", texto: expect.stringMatching(/las devoluciones vienen en positivo.*quedaron SUMANDO/) });
  });

  it("notas débito: informa que suman y avisa si quedaron restando", () => {
    const bien = avisosSigno({ contenido: "notas_debito", invertido: false, positivos: 6, negativos: 0, ventas: "positivo" });
    expect(bien).toEqual([{ tono: "info", texto: expect.stringMatching(/sus valores suman\. .*«Notas débito · …»/) }]);
    const invertidas = avisosSigno({ contenido: "notas_debito", invertido: true, positivos: 1, negativos: 6, ventas: "negativo" });
    expect(invertidas.map((a) => a.tono)).toEqual(["info", "aviso"]);
    expect(invertidas[0].texto).toMatch(/se cambiaron a positivo: 6 filas/);
    expect(invertidas[1].texto).toMatch(/1 fila venía en positivo y quedó restando/);
    for (const s of [{ invertido: false, positivos: 1, negativos: 6, ventas: "positivo" }, { invertido: true, positivos: 6, negativos: 1, ventas: "negativo" }] as const) {
      const avisos = avisosSigno({ contenido: "notas_debito", ...s });
      expect(avisos).toEqual([{ tono: "aviso", texto: expect.stringMatching(/quedaron RESTANDO/) }]);
    }
  });

  it("la bitácora y las pantallas las nombran por lo que son", () => {
    expect(detalleAuditoriaContenido({ contenido: "devoluciones", invertido: true, positivos: 41, negativos: 0, declarado: "positivo" }))
      .toBe(" · contenido: Devoluciones · devoluciones declaradas en positivo (signo invertido: 41 valores en positivo, 0 en negativo)");
    expect(detalleAuditoriaContenido({ contenido: "notas_debito", invertido: false, positivos: 6, negativos: 0, ventas: "positivo" }))
      .toBe(" · contenido: Notas débito · notas débito declaradas en positivo");
    expect(descripcionContenidoCargado("devoluciones", true)).toBe("Devoluciones · venían en positivo, se cambiaron a negativo");
    expect(descripcionContenidoCargado("notas_debito", false)).toBe("Notas débito · ya venían en positivo");
    expect(descripcionContenidoCargado("notas_credito", false)).toBe("Notas crédito · ya venían en negativo");
    expect(descripcionContenidoCargado("facturas", false)).toBe("Facturas");
    expect(leerSigno({ signoContenido: { contenido: "notas_debito", invertido: false, positivos: 6, negativos: 0, ventas: "positivo" } }))
      .toEqual({ contenido: "notas_debito", invertido: false, positivos: 6, negativos: 0, ventas: "positivo" });
  });
});
