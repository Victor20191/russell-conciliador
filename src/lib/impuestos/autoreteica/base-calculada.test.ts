// La base gravable que no viene en el formulario y se calcula con la tarifa. Cifras inventadas.
import { describe, expect, it } from "vitest";
import { BUCARAMANGA_TIPOS_AGOSTO as AGOSTO, BUCARAMANGA_TIPOS_JULIO as JULIO, bucaramangaPorTipo as formulario } from "./__fixtures__/declaraciones-ica";
import { RevisionDeclaracionIcaSchema } from "@/lib/definitions";
import {
  baseCalculadaDeGuardadaIca,
  baseCalculadaParaGuardarIca,
  baseDeRenglonIca,
  calcularBaseIca,
  candidatosBaseIca,
  leerBaseCalculadaGuardadaIca,
  leerTarifaPorMilIca,
  nombreRenglonBaseIca,
  proponerBaseCalculadaIca,
  tarifaRaraIca,
  tarifasRecordadasIca,
  textoFactorIca,
  textoTarifaIca,
  validarBaseCalculadaIca,
  type BaseCalculadaIca,
  type MemoriaBaseCalculadaIca,
} from "./base-calculada";
import { normalizarDeclaracionIca, type DeclaracionCrudaIca } from "./lectura";
import {
  aplicarCambiosRevisionIca,
  cambiosDeEstadoIca,
  cambiosQueExigenEditarIca,
  controlesRevisionIca,
  estadoDesdeGuardadoIca,
  estadoDesdeLecturaIca,
  impidenConfirmarIca,
  marcarFaltantesComoAusentesIca,
  materializarCamposIca,
  nivelAlertaControlIca,
  resumenCamposIca,
  type CambiosRevisionIca,
  type ContextoRevisionIca,
  type EstadoRevisionIca,
} from "./revision";

// El formulario de las pruebas es como el de Bucaramanga: la autorretención por tipo (renglones 5, 6 y
// 7) y sin base gravable. Julio trae solo venta de bienes; agosto, bienes y servicios.

const PERIODO = (mesFinal: number) => ({ mesFinal, periodicidad: "Mensual" as const, origen: "texto" as const });
const CTX: ContextoRevisionIca = {
  nitCliente: "900123456",
  nombreCliente: "COMERCIALIZADORA EJEMPLO S.A.S.",
  municipio: { nombre: "Bucaramanga", departamento: "Santander" },
  anio: 2026,
  mesCorte: 12,
  periodicidadElegida: "Mensual",
  nombreArchivo: "declaracion.pdf",
  vencimientos: {},
  otras: [],
};

/** La lectura con todo lo que falta marcado «No viene» (también la base gravable). */
const estadoDe = (d: DeclaracionCrudaIca, mes: number) => marcarFaltantesComoAusentesIca(estadoDesdeLecturaIca(normalizarDeclaracionIca(d), PERIODO(mes)));
const ordenDe = (e: EstadoRevisionIca, renglon: string) => e.renglones.find((r) => r.renglon === renglon)!.orden;
function cambiar(e: EstadoRevisionIca, f: (c: CambiosRevisionIca) => void): EstadoRevisionIca {
  const c = cambiosDeEstadoIca(e);
  f(c);
  const r = aplicarCambiosRevisionIca(e, c);
  if (!r.ok) throw new Error(r.message);
  return r.estado;
}
/** El usuario calcula la base con los renglones 5, 6 y 7 y las tarifas dadas (por mil). */
const calcular = (e: EstadoRevisionIca, tarifas: Record<string, number | null>) =>
  cambiar(e, (c) => {
    c.baseCalculada = { fuentes: Object.entries(tarifas).map(([renglon, tarifaPorMil]) => ({ orden: ordenDe(e, renglon), tarifaPorMil })), sinEncontrar: [] };
  });

describe("los renglones que se ofrecen", () => {
  it("primero los de la autorretención (5); lo que no es un importe no sale, salvo que ya esté elegido", () => {
    const e = estadoDe(JULIO, 7);
    const { autorretencion, demas } = candidatosBaseIca(e.renglones, new Set());
    expect(autorretencion.map((r) => r.renglon)).toEqual(["5+6+7"]);
    expect(demas.map((r) => r.renglon)).toEqual(["4", "5", "6", "7", "15"]);
    const conTexto = e.renglones.map((r) => (r.renglon === "6" ? { ...r, valor: null, valorTexto: "Calle 1" } : r));
    expect(candidatosBaseIca(conTexto, new Set()).demas.map((r) => r.renglon)).toEqual(["4", "5", "7", "15"]);
    expect(candidatosBaseIca(conTexto, new Set([ordenDe(e, "6")])).demas.map((r) => r.renglon)).toContain("6");
  });
});

describe("un cálculo en 0", () => {
  it("no se puede confirmar si la autorretención (5) tiene valor", () => {
    // Julio solo trae bienes (renglón 5): calcular con servicios y otras da 0.
    const enCero = calcular(estadoDe(JULIO, 7), { "6": null, "7": null });
    const control = impidenConfirmarIca(controlesRevisionIca(enCero, CTX).controles).find((k) => k.clave === "base_en_cero")!;
    expect(control.mensaje).toContain("no traen valor y la autorretención (5) sí");
    expect(nivelAlertaControlIca(control)).toBe("accion");
    expect(resumenCamposIca(enCero, null).find((c) => c.clave === "base")).toMatchObject({ estado: "calculado", calculo: { total: 0, enCero: true } });
    // Con el renglón que trae el valor se resuelve.
    const bien = calcular(estadoDe(JULIO, 7), { "5": 4.2, "6": null });
    expect(controlesRevisionIca(bien, CTX).controles.map((k) => k.clave)).not.toContain("base_en_cero");
  });

  it("un período sin autorretención sí queda con la base en 0", () => {
    const sinVentas = calcular(estadoDe(formulario("0", "0", "0", "0", "PERIODO JULIO"), 7), { "5": null, "6": null, "7": null });
    expect(controlesRevisionIca(sinVentas, CTX).controles.map((k) => k.clave)).not.toContain("base_en_cero");
    expect(materializarCamposIca(sinVentas).base).toBe("0.00");
  });
});

describe("la tarifa por mil", () => {
  it("se escribe con coma o con punto y es mayor que cero", () => {
    expect(leerTarifaPorMilIca("4,2")).toBe(4.2);
    expect(leerTarifaPorMilIca("4.2")).toBe(4.2);
    expect(leerTarifaPorMilIca(" 7 ")).toBe(7);
    expect(leerTarifaPorMilIca("11,04")).toBe(11.04);
    for (const mala of ["", "0", "0,0", "abc", "4,2 por mil", "1001", "-4", "4,2,1", null]) expect(leerTarifaPorMilIca(mala)).toBeNull();
  });

  it("4,2 por mil equivale a 0,0042; el factor escrito donde va el por mil es una tarifa rara", () => {
    expect(textoTarifaIca(4.2)).toBe("4,2");
    expect(textoFactorIca(4.2)).toBe("0,0042");
    expect(textoFactorIca(11.04)).toBe("0,01104");
    expect(tarifaRaraIca(4.2)).toBe(false);
    expect(tarifaRaraIca(leerTarifaPorMilIca("0,0042")!)).toBe(true);
    expect(tarifaRaraIca(420)).toBe(true);
  });
});

describe("calcular la base", () => {
  it("es el valor dividido por la tarifa, al peso", () => {
    expect(baseDeRenglonIca(2_100_000, 4.2)).toBe(500_000_000);
    expect(baseDeRenglonIca(1_000_000, 4.2)).toBe(238_095_238); // 238.095.238,095…
    expect(baseDeRenglonIca(630_000, 7)).toBe(90_000_000);
    expect(baseDeRenglonIca(0, 4.2)).toBe(0);
    expect(baseDeRenglonIca(null, 4.2)).toBeNull();
    expect(baseDeRenglonIca(2_100_000, null)).toBeNull();
  });

  it("un renglón sin valor no suma ni pide tarifa; uno con valor y sin tarifa deja la base sin calcular", () => {
    const e = estadoDe(AGOSTO, 8);
    const base = (tarifas: (number | null)[]): BaseCalculadaIca => ({ fuentes: ["5", "6", "7"].map((r, i) => ({ orden: ordenDe(e, r), tarifaPorMil: tarifas[i]! })), sinEncontrar: [] });
    const completo = calcularBaseIca(e.renglones, base([4.2, 7, null]));
    expect(completo.filas.map((x) => x.base)).toEqual([238_095_238, 90_000_000, null]);
    expect(completo).toMatchObject({ total: 328_095_238, faltanTarifas: 0 });
    expect(completo.filas[2]).toMatchObject({ valor: 0, faltaTarifa: false });
    const incompleto = calcularBaseIca(e.renglones, base([4.2, null, null]));
    expect(incompleto).toMatchObject({ total: null, faltanTarifas: 1 });
    expect(incompleto.filas[1]).toMatchObject({ faltaTarifa: true, base: null });
    expect(nombreRenglonBaseIca(completo.filas[0]!)).toBe("5 AUTORETENCIÓN POR VENTA DE BIENES · IND Y CIO");
  });

  it("de uno a tres renglones distintos de la lectura, con tarifas válidas", () => {
    const e = estadoDe(JULIO, 7);
    const o = (r: string) => ordenDe(e, r);
    const pedir = (fuentes: { orden: number; tarifaPorMil: number | null }[]) => validarBaseCalculadaIca(e.renglones, { fuentes });
    expect(pedir([{ orden: o("5"), tarifaPorMil: 4.2 }])).toEqual({ ok: true, base: { fuentes: [{ orden: o("5"), tarifaPorMil: 4.2 }], sinEncontrar: [] } });
    expect(pedir([])).toMatchObject({ ok: false, message: expect.stringContaining("al menos un renglón") });
    expect(pedir(["4", "5", "6", "7"].map((r) => ({ orden: o(r), tarifaPorMil: 4.2 })))).toMatchObject({ ok: false, message: expect.stringContaining("máximo 3") });
    expect(pedir([{ orden: o("5"), tarifaPorMil: 4.2 }, { orden: o("5"), tarifaPorMil: 7 }])).toMatchObject({ ok: false, message: expect.stringContaining("dos veces") });
    expect(pedir([{ orden: 999, tarifaPorMil: 4.2 }])).toMatchObject({ ok: false, message: expect.stringContaining("Recarga") });
    expect(pedir([{ orden: o("5"), tarifaPorMil: 0 }])).toMatchObject({ ok: false, message: expect.stringContaining("por mil") });
    expect(pedir([{ orden: o("5"), tarifaPorMil: 4.2000004 }])).toMatchObject({ ok: true, base: { fuentes: [{ tarifaPorMil: 4.2 }] } });
  });
});

describe("la base calculada en «Revisar»", () => {
  it("se guarda como el campo 4 al confirmar y se muestra renglón por renglón", () => {
    const sinCalculo = estadoDe(JULIO, 7);
    expect(sinCalculo.ausentes).toContain("base");
    expect(materializarCamposIca(sinCalculo).base).toBeNull();
    const e = calcular(sinCalculo, { "5": 4.2, "6": null, "7": null });
    expect(materializarCamposIca(e)).toMatchObject({ base: "500000000.00", autorretencionIca: "2100000.00" });
    const campo = resumenCamposIca(e, null).find((c) => c.clave === "base")!;
    expect(campo).toMatchObject({ estado: "calculado", valor: "500000000.00", calculo: { total: 500_000_000, faltanTarifas: 0, propuesto: false } });
    expect(campo.calculo!.filas.map((x) => [x.renglon, x.base])).toEqual([["5", 500_000_000], ["6", null], ["7", null]]);
    expect(impidenConfirmarIca(controlesRevisionIca(e, CTX).controles)).toEqual([]);
    expect(controlesRevisionIca(e, CTX).controles.map((k) => k.clave)).not.toContain("base_tarifa");
  });

  it("al corregir el valor de un renglón, la base se recalcula", () => {
    const e = calcular(estadoDe(JULIO, 7), { "5": 4.2 });
    const corregido = cambiar(e, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === ordenDe(e, "5") ? { ...r, valorTexto: "4.200.000" } : r));
    });
    expect(materializarCamposIca(corregido).base).toBe("1000000000.00");
  });

  it("un renglón con valor y sin tarifa impide confirmar, y se resuelve ahí mismo", () => {
    const e = calcular(estadoDe(AGOSTO, 8), { "5": 4.2, "6": null, "7": null });
    const control = controlesRevisionIca(e, CTX).controles.find((k) => k.clave === "base_tarifa")!;
    expect(control).toMatchObject({ nivel: "bloquea", mensaje: expect.stringContaining("6 AUTORETENCIÓN POR VENTA DE SERVICIOS · IND Y CIO") });
    expect(nivelAlertaControlIca(control)).toBe("accion");
    expect(materializarCamposIca(e).base).toBeNull();
    expect(resumenCamposIca(e, null).find((c) => c.clave === "base")).toMatchObject({ estado: "calculado", valor: null, calculo: { faltanTarifas: 1 } });
    const completo = calcular(e, { "5": 4.2, "6": 7, "7": null });
    expect(controlesRevisionIca(completo, CTX).controles.map((k) => k.clave)).not.toContain("base_tarifa");
    expect(materializarCamposIca(completo).base).toBe("328095238.00");
  });

  it("si la base deja de estar «No viene», el cálculo se suelta", () => {
    const e = calcular(estadoDe(JULIO, 7), { "5": 4.2 });
    const siViene = cambiar(e, (c) => {
      c.ausentes = c.ausentes.filter((a) => a !== "base");
    });
    expect(siViene.baseCalculada).toBeNull();
    expect(resumenCamposIca(siViene, null).find((c) => c.clave === "base")!.estado).toBe("falta");
    const escrita = cambiar(e, (c) => {
      c.digitados = [{ campo: "base", valorTexto: "480.000.000" }];
    });
    expect(escrita.baseCalculada).toBeNull();
    expect(materializarCamposIca(escrita).base).toBe("480000000.00");
    // Quitar el cálculo deja la base «No viene».
    const sinCalculo = cambiar(e, (c) => {
      c.baseCalculada = null;
    });
    expect(sinCalculo.ausentes).toContain("base");
    expect(resumenCamposIca(sinCalculo, null).find((c) => c.clave === "base")!.estado).toBe("no_viene");
  });

  it("una pantalla abierta desde antes (sin el dato) no toca el cálculo; un cálculo inválido no se aplica", () => {
    const e = calcular(estadoDe(JULIO, 7), { "5": 4.2 });
    const viejos = cambiosDeEstadoIca(e);
    delete viejos.baseCalculada;
    const r = aplicarCambiosRevisionIca(e, viejos);
    expect(r.ok && r.estado.baseCalculada).toEqual(e.baseCalculada);
    const malos = { ...cambiosDeEstadoIca(e), baseCalculada: { fuentes: [{ orden: 999, tarifaPorMil: 4.2 }], sinEncontrar: [] } };
    expect(aplicarCambiosRevisionIca(e, malos)).toMatchObject({ ok: false });
  });

  it("calcular o cambiar el cálculo pide el permiso para corregir; aceptarlo como está o quitarlo, no", () => {
    const antes = estadoDe(JULIO, 7);
    const e = calcular(antes, { "5": 4.2 });
    expect(cambiosQueExigenEditarIca(antes, e)).toEqual(["el cálculo de la base gravable"]);
    expect(cambiosQueExigenEditarIca(e, e)).toEqual([]);
    expect(cambiosQueExigenEditarIca(e, calcular(e, { "5": 7 }))).toEqual(["el cálculo de la base gravable"]);
    expect(cambiosQueExigenEditarIca(e, cambiar(e, (c) => void (c.baseCalculada = null)))).toEqual([]);
  });

  it("el esquema de lo que manda la pantalla admite el cálculo, su ausencia y rechaza una tarifa imposible", () => {
    const e = calcular(estadoDe(JULIO, 7), { "5": 4.2 });
    const enviar = (cambios: unknown) => RevisionDeclaracionIcaSchema.safeParse({ cargueId: "1", id: "2", cambios: JSON.stringify(cambios) });
    const c = cambiosDeEstadoIca(e);
    const ok = enviar(c);
    expect(ok.success && ok.data.cambios.baseCalculada).toEqual(e.baseCalculada);
    expect(enviar({ ...c, baseCalculada: null }).success).toBe(true);
    // Una pestaña abierta con la versión anterior no manda el dato.
    const viejo = enviar(Object.fromEntries(Object.entries(c).filter(([k]) => k !== "baseCalculada")));
    expect(viejo.success && viejo.data.cambios.baseCalculada).toBeUndefined();
    expect(enviar({ ...c, baseCalculada: { fuentes: [{ orden: 1, tarifaPorMil: 5000 }], sinEncontrar: [] } }).success).toBe(false);
  });
});

describe("lo que se guarda y lo que se recuerda", () => {
  const julio = calcular(estadoDe(JULIO, 7), { "5": 4.2, "6": null, "7": null });
  const guardadaJulio = baseCalculadaParaGuardarIca(julio.renglones, julio.baseCalculada)!;

  it("se guarda cada renglón con su llave y su rótulo, y se lee igual", () => {
    expect(guardadaJulio.fuentes.map((x) => [x.renglon, x.rotulo, x.columna, x.tarifaPorMil])).toEqual([
      ["5", "AUTORETENCIÓN POR VENTA DE BIENES", "IND Y CIO", 4.2],
      ["6", "AUTORETENCIÓN POR VENTA DE SERVICIOS", "IND Y CIO", null],
      ["7", "OTRAS AUTORETENCIONES", "IND Y CIO", null],
    ]);
    const leida = leerBaseCalculadaGuardadaIca(JSON.parse(JSON.stringify(guardadaJulio)));
    expect(leida).toEqual(guardadaJulio);
    expect(baseCalculadaDeGuardadaIca(julio.renglones, leida)).toEqual(julio.baseCalculada);
    expect(baseCalculadaParaGuardarIca(julio.renglones, null)).toBeNull();
    for (const basura of [null, undefined, "x", {}, { fuentes: "no" }, { fuentes: [{ orden: "1" }] }]) expect(leerBaseCalculadaGuardadaIca(basura)).toBeNull();
  });

  it("la tarifa de cada renglón es la de la confirmada más reciente que la traiga", () => {
    const agosto = calcular(estadoDe(AGOSTO, 8), { "5": 4.5, "6": 7, "7": null });
    const guardadaAgosto = baseCalculadaParaGuardarIca(agosto.renglones, agosto.baseCalculada)!;
    const tarifas = tarifasRecordadasIca([guardadaAgosto, null, guardadaJulio]);
    expect(Object.values(tarifas).sort()).toEqual([4.5, 7]);
    // Julio no trae la tarifa de servicios: no borra la de agosto si es más reciente.
    expect(Object.values(tarifasRecordadasIca([guardadaJulio, guardadaAgosto])).sort()).toEqual([4.2, 7]);
  });

  /** Agosto, sin revisar: la última confirmada del municipio es la de julio. */
  const agostoSinRevisar = (memoriaBase: MemoriaBaseCalculadaIca | null, d = AGOSTO) => {
    const leida = normalizarDeclaracionIca(d);
    return estadoDesdeGuardadoIca({
      leida,
      periodoLeido: PERIODO(8),
      cabecera: { mesFinal: 8, periodicidad: "Mensual", clase: "rete_auto", tipo: "inicial", numero: null, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: {} },
      renglones: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
      ausentesGuardados: null,
      ausentesAnterior: julio.ausentes,
      memoriaBase,
    });
  };

  it("en la siguiente declaración se proponen los mismos renglones con la tarifa del cliente; falta la del renglón nuevo con valor", () => {
    const agosto = agostoSinRevisar({ fuentes: guardadaJulio.fuentes, tarifas: tarifasRecordadasIca([guardadaJulio]) });
    expect(agosto.baseCalculadaPropuesta).toBe(true);
    expect(agosto.baseCalculada!.fuentes.map((x) => x.tarifaPorMil)).toEqual([4.2, null, null]);
    expect(agosto.baseCalculada!.sinEncontrar).toEqual([]);
    expect(resumenCamposIca(agosto, null).find((c) => c.clave === "base")!.calculo).toMatchObject({ propuesto: true, faltanTarifas: 1 });
    // Servicios trae valor por primera vez: se pide su tarifa.
    expect(controlesRevisionIca(agosto, CTX).controles.find((k) => k.clave === "base_tarifa")!.mensaje).toContain("VENTA DE SERVICIOS");
    // Lo que manda la pantalla sin tocarlo sigue siendo la propuesta; al escribir la tarifa, ya es del usuario.
    const igual = aplicarCambiosRevisionIca(agosto, cambiosDeEstadoIca(agosto));
    expect(igual.ok && igual.estado.baseCalculadaPropuesta).toBe(true);
    const conTarifa = cambiar(agosto, (c) => {
      c.baseCalculada = { ...c.baseCalculada!, fuentes: c.baseCalculada!.fuentes.map((x, i) => (i === 1 ? { ...x, tarifaPorMil: 7 } : x)) };
    });
    expect(conTarifa.baseCalculadaPropuesta).toBe(false);
    expect(materializarCamposIca(conTarifa).base).toBe("328095238.00");
  });

  it("otro cliente en el mismo municipio recibe los renglones, sin tarifas", () => {
    const agosto = agostoSinRevisar({ fuentes: guardadaJulio.fuentes, tarifas: {} });
    expect(agosto.baseCalculada!.fuentes.map((x) => x.tarifaPorMil)).toEqual([null, null, null]);
    expect(resumenCamposIca(agosto, null).find((c) => c.clave === "base")!.calculo!.faltanTarifas).toBe(2);
  });

  it("sin nada recordado, o con la base ya revisada, no se propone", () => {
    expect(agostoSinRevisar(null)).toMatchObject({ baseCalculada: null, baseCalculadaPropuesta: false });
    expect(agostoSinRevisar({ fuentes: [], tarifas: {} }).baseCalculada).toBeNull();
    const leida = normalizarDeclaracionIca(AGOSTO);
    const revisada = estadoDesdeGuardadoIca({
      leida,
      periodoLeido: PERIODO(8),
      cabecera: { mesFinal: 8, periodicidad: "Mensual", clase: "rete_auto", tipo: "inicial", numero: null, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: {} },
      renglones: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
      ausentesGuardados: ["base"],
      baseGuardada: null,
      memoriaBase: { fuentes: guardadaJulio.fuentes, tarifas: { x: 4.2 } },
    });
    expect(revisada).toMatchObject({ ausentes: ["base"], baseCalculada: null, baseCalculadaPropuesta: false });
  });

  it("un rótulo leído casi igual se reconoce; el que no está en la lectura se avisa", () => {
    const casiIgual = formulario("1.000.000", "630.000", "0", "1.630.000", "PERIODO AGOSTO", "AUTORRETENCIÓN POR VENTA DE BIENES");
    const memoria = { fuentes: guardadaJulio.fuentes, tarifas: tarifasRecordadasIca([guardadaJulio]) };
    const reconocido = agostoSinRevisar(memoria, casiIgual);
    expect(reconocido.baseCalculada).toMatchObject({ sinEncontrar: [] });
    expect(reconocido.baseCalculada!.fuentes.map((x) => x.tarifaPorMil)).toEqual([4.2, null, null]);

    const sinServicios: DeclaracionCrudaIca = { ...AGOSTO, campos: AGOSTO.campos.filter((c) => c.renglon !== "6") };
    const incompleto = agostoSinRevisar(memoria, sinServicios);
    expect(incompleto.baseCalculada!.fuentes).toHaveLength(2);
    expect(incompleto.baseCalculada!.sinEncontrar).toEqual(["6 AUTORETENCIÓN POR VENTA DE SERVICIOS · IND Y CIO"]);
    const aviso = controlesRevisionIca(incompleto, CTX).controles.find((k) => k.clave === "base_renglon")!;
    expect(aviso).toMatchObject({ nivel: "informativa", mensaje: expect.stringContaining("la base puede quedar corta") });
    // Con otro renglón que suma, es solo un aviso.
    expect(controlesRevisionIca(incompleto, CTX).controles.map((k) => k.clave)).not.toContain("base_en_cero");
    expect(proponerBaseCalculadaIca([], memoria)).toMatchObject({ fuentes: [], sinEncontrar: expect.arrayContaining(["7 OTRAS AUTORETENCIONES · IND Y CIO"]) });
  });
});
