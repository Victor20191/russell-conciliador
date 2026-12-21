import { describe, expect, it } from "vitest";
import {
  APARTADO_B4,
  ARMENIA_BM1,
  BARRANQUILLA_BM1_DECLARACION,
  BUCARAMANGA_JULIO,
  NEIVA_ENERO,
  NEIVA_FEBRERO,
  NEIVA_SEPTIEMBRE,
  NIT_FICTICIO_ICA,
  RAZON_SOCIAL_FICTICIA_ICA,
  PALMIRA_AGOSTO,
  reclasificar,
  SINCELEJO_Y_DOSQUEBRADAS,
  SOACHA_BM5,
  VALLEDUPAR_BIM1,
  VALLEDUPAR_BIM4,
  VILLAVICENCIO_BIM3,
} from "./__fixtures__/declaraciones-ica";
import { RevisionDeclaracionIcaSchema } from "@/lib/definitions";
import { dvNit } from "@/lib/nit";
import type { ClasificacionIca, ClaveCampoRevisionIca } from "./campos";
import { MENSAJE_SUMA_NO_CUADRA } from "./controles";
import { planHomologacionIca, type HomologacionIca } from "./homologacion";
import { convertirFechaIca, normalizarDeclaracionIca, normalizarLecturaIca, type DeclaracionCrudaIca } from "./lectura";
import type { PeriodicidadIca } from "./municipios";
import { resolverPeriodoIca } from "./periodo";
import { columnasTiposSancionIca, tiposSancionDeColumnasIca, tiposSancionVigentesIca, type TipoSancionElegidaIca } from "./sanciones";
import {
  anioCorregidoIca,
  CAMPOS_AUSENTABLES_ICA,
  controlesDeConfirmadaIca,
  limpiarExplicacionSumaIca,
  aplicarCambiosRevisionIca,
  aplicarRelacionIca,
  cambiosDeEstadoIca,
  cambiosQueExigenEditarIca,
  camposFaltantesIca,
  controlesRevisionIca,
  correccionesAManoIca,
  estadoDesdeGuardadoIca,
  estadoDesdeLecturaIca,
  homologarLecturaIca,
  impidenConfirmarIca,
  leerControlesJsonIca,
  leerAusentesGuardados,
  propuestasRenglonesIca,
  leerCorreccionesIca,
  nivelAlertaControlIca,
  marcarFaltantesComoAusentesIca,
  materializarCamposIca,
  prepararEstadoIca,
  relacionConConfirmadasIca,
  resumenCamposIca,
  type ContextoRevisionIca,
  type EstadoRevisionIca,
} from "./revision";

const NEIVA = 1;
const VILLAVICENCIO = 2;
const VALLEDUPAR = 3;

function ctx(nombre: string, departamento: string, periodicidad: PeriodicidadIca, extra: Partial<ContextoRevisionIca> = {}): ContextoRevisionIca {
  return {
    nitCliente: NIT_FICTICIO_ICA,
    nombreCliente: RAZON_SOCIAL_FICTICIA_ICA,
    municipio: { nombre, departamento },
    anio: 2026,
    mesCorte: 12,
    periodicidadElegida: periodicidad,
    nombreArchivo: "declaracion.pdf",
    vencimientos: {},
    otras: [],
    ...extra,
  };
}
const CTX_NEIVA = ctx("Neiva", "Huila", "Mensual");
const CTX_VILLAVICENCIO = ctx("Villavicencio", "Meta", "Bimestral");
const CTX_VALLEDUPAR = ctx("Valledupar", "Cesar", "Bimestral");

/** El estado de una lectura recién hecha, con la precedencia aplicada. */
function estadoDe(d: DeclaracionCrudaIca, periodicidad: PeriodicidadIca, municipioId = 0, homologaciones: HomologacionIca[] = []): EstadoRevisionIca {
  const leida = normalizarDeclaracionIca(d);
  const periodo = resolverPeriodoIca({ texto: leida.periodoImpreso, numeroPropuesto: leida.periodoNumero, periodicidadLeida: leida.periodicidadLeida, periodicidadElegida: periodicidad, nombreArchivo: "x.pdf" });
  return prepararEstadoIca(estadoDesdeLecturaIca(leida, periodo), municipioId, homologaciones);
}

/** El usuario elige el campo de los renglones indicados (por número de renglón). */
function clasificar(e: EstadoRevisionIca, cambios: Record<string, ClasificacionIca | null>): EstadoRevisionIca {
  const c = cambiosDeEstadoIca(e);
  c.renglones = c.renglones.map((r) => {
    const fila = e.renglones.find((x) => x.orden === r.orden)!;
    return fila.renglon != null && fila.renglon in cambios ? { ...r, campo: cambios[fila.renglon]!, aMano: true } : r;
  });
  const r = aplicarCambiosRevisionIca(e, c);
  if (!r.ok) throw new Error(r.message);
  return r.estado;
}

function cambiar(e: EstadoRevisionIca, f: (c: ReturnType<typeof cambiosDeEstadoIca>) => void): EstadoRevisionIca {
  const c = cambiosDeEstadoIca(e);
  f(c);
  const r = aplicarCambiosRevisionIca(e, c);
  if (!r.ok) throw new Error(r.message);
  return r.estado;
}

/** El usuario marca la ReteICA a terceros «No viene en el formulario» (no se marca en bloque). */
const sinReteica = (e: EstadoRevisionIca) =>
  cambiar(e, (c) => {
    c.ausentes = [...c.ausentes, "reteica_terceros"];
  });

const claves = (e: EstadoRevisionIca, c: ContextoRevisionIca) => controlesRevisionIca(e, c).controles.map((k) => k.clave);
const bloqueos = (e: EstadoRevisionIca, c: ContextoRevisionIca) => impidenConfirmarIca(controlesRevisionIca(e, c).controles).map((k) => k.clave);

/** Lo que guarda la confirmación en la homologación del municipio, como lo lee la precedencia. */
function homologar(e: EstadoRevisionIca, municipioId: number, municipio: string, previas: HomologacionIca[] = []): HomologacionIca[] {
  const plan = planHomologacionIca(e.renglones, previas.filter((p) => p.municipioId === municipioId).map((p, i) => ({ id: i, llave: p.llave, campo: p.campo })));
  return [...previas, ...plan.nuevas.map((r) => ({ municipioId, municipio, llave: r.llave, campo: r.campo!, usos: 1 }))];
}

describe("Neiva: el campo 11 pasa al 19 y el mes siguiente llega homologado (§8)", () => {
  it("enero: la IA propone el 22 (0) y no cuadra; con el 19 cuadra; lo que falta se marca de una vez", () => {
    const leida = estadoDe(NEIVA_ENERO, "Mensual", NEIVA);
    const antes = controlesRevisionIca(leida, CTX_NEIVA);
    expect(antes.controles.find((k) => k.clave === "suma")!.mensaje).toContain(MENSAJE_SUMA_NO_CUADRA);
    expect(antes.controles.map((k) => k.clave)).toContain("total_cero");

    const clasificada = clasificar(leida, { "19": "total_a_pagar", "22": "no_se_usa" });
    const despues = controlesRevisionIca(clasificada, CTX_NEIVA);
    expect(despues.suma).toMatchObject({ esperado: 848000, total: 848000, cuadra: true });
    expect(despues.controles.map((k) => k.clave)).not.toContain("total_cero");
    expect(impidenConfirmarIca(despues.controles).map((k) => k.clave)).toEqual(["campos_faltantes"]);

    const lista = marcarFaltantesComoAusentesIca(clasificada);
    expect(lista.ausentes).toEqual(["avisos_tableros", "bomberil", "seguridad", "retenciones_a_favor", "saldo_favor_anterior", "sancion_2"]);
    expect(bloqueos(lista, CTX_NEIVA)).toEqual([]);
  });

  it("un renglón que se dejó «Sin clasificar» a mano en enero no lo vuelve a proponer la IA en febrero", () => {
    const leida = estadoDe(NEIVA_ENERO, "Mensual", NEIVA);
    expect(leida.renglones.find((r) => r.renglon === "22")).toMatchObject({ campo: "total_a_pagar", origenCampo: "ia" });
    const enero = marcarFaltantesComoAusentesIca(clasificar(leida, { "19": "total_a_pagar", "22": null }));
    expect(enero.renglones.find((r) => r.renglon === "22")).toMatchObject({ campo: null, origenCampo: "usuario" });
    expect(bloqueos(enero, CTX_NEIVA)).toEqual([]);

    const febrero = estadoDe(NEIVA_FEBRERO, "Mensual", NEIVA, homologar(enero, NEIVA, "Neiva"));
    expect(febrero.renglones.find((r) => r.renglon === "22")).toMatchObject({ campo: "no_se_usa", origenCampo: "homologado" });
    expect(bloqueos(febrero, CTX_NEIVA)).not.toContain("campo_8_varios");
  });

  it("febrero llega homologado (sin tocar nada) y Villavicencio, «como en Neiva»", () => {
    const enero = marcarFaltantesComoAusentesIca(clasificar(estadoDe(NEIVA_ENERO, "Mensual", NEIVA), { "19": "total_a_pagar", "22": "no_se_usa" }));
    const homologaciones = homologar(enero, NEIVA, "Neiva");

    const febrero = estadoDe(NEIVA_FEBRERO, "Mensual", NEIVA, homologaciones);
    expect(febrero.renglones.find((r) => r.renglon === "19")).toMatchObject({ campo: "total_a_pagar", origenCampo: "homologado" });
    expect(febrero.renglones.find((r) => r.renglon === "22")).toMatchObject({ campo: "no_se_usa", origenCampo: "homologado" });
    expect(controlesRevisionIca(febrero, CTX_NEIVA).suma).toMatchObject({ esperado: 850000, cuadra: true });

    const villavicencio = estadoDe(VILLAVICENCIO_BIM3, "Bimestral", VILLAVICENCIO, homologaciones);
    expect(villavicencio.renglones.find((r) => r.renglon === "20")).toMatchObject({ campo: "total_a_pagar", origenCampo: "otro_municipio", comoEn: ["Neiva"] });
    const r = controlesRevisionIca(villavicencio, CTX_VILLAVICENCIO);
    expect(r.suma).toMatchObject({ esperado: 5563000, total: 5563000, cuadra: true });
    expect(materializarCamposIca(villavicencio)).toMatchObject({ base: "927235000.00", autorretencionIca: "5563000.00", totalAPagar: "5563000.00" });
  });

  it("«No viene» de enero se propone en febrero, sin decidir todavía", () => {
    const enero = marcarFaltantesComoAusentesIca(clasificar(estadoDe(NEIVA_ENERO, "Mensual", NEIVA), { "19": "total_a_pagar", "22": "no_se_usa" }));
    const leida = normalizarDeclaracionIca(NEIVA_FEBRERO);
    const periodo = { mesFinal: 2, periodicidad: "Mensual" as const, origen: "texto" as const };
    const febrero = estadoDesdeGuardadoIca({
      leida,
      periodoLeido: periodo,
      cabecera: { mesFinal: 2, periodicidad: "Mensual", clase: "rete_auto", tipo: "inicial", numero: leida.numero, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: {} },
      renglones: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
      ausentesGuardados: null,
      ausentesAnterior: enero.ausentes,
    });
    expect(febrero.ausentes).toEqual(enero.ausentes);
    expect(febrero.ausentesPropuestos).toEqual(enero.ausentes);
    expect(resumenCamposIca(febrero, "2026-03-20").find((c) => c.clave === "bomberil")!.estado).toBe("propuesto_no_viene");
    // Guardada antes de confirmar enero (aunque sin «No viene»): se propone igual lo que siga faltando.
    const guardada = (ausentesGuardados: ClaveCampoRevisionIca[], escritos: { campo: string; valor: number }[] = []) =>
      estadoDesdeGuardadoIca({
        leida,
        periodoLeido: periodo,
        cabecera: { mesFinal: 2, periodicidad: "Mensual", clase: "rete_auto", tipo: "inicial", numero: leida.numero, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: {} },
        renglones: [
          ...leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
          ...escritos.map((e, i) => ({ orden: 1000 + i, renglon: null, rotulo: "Escrito a mano", columna: null, seccion: null, valorTexto: String(e.valor), valor: e.valor, campo: e.campo, origenCampo: "usuario", llave: `escrito-${i}`, digitado: true, corregido: false })),
        ],
        ausentesGuardados,
        ausentesAnterior: enero.ausentes,
      });
    const vacia = guardada([]);
    expect(vacia.ausentes).toEqual(enero.ausentes);
    expect(vacia.ausentesPropuestos).toEqual(enero.ausentes);
    expect(resumenCamposIca(vacia, "2026-03-20").find((c) => c.clave === "bomberil")!.estado).toBe("propuesto_no_viene");
    // Lo ya marcado sigue como suyo (no propuesto) y lo escrito a mano no se vuelve «No viene».
    const conBomberil = guardada(["bomberil"], [{ campo: enero.ausentes.find((k) => k !== "bomberil")!, valor: 1000 }]);
    expect(conBomberil.ausentes).toContain("bomberil");
    expect(conBomberil.ausentesPropuestos).not.toContain("bomberil");
    expect(conBomberil.ausentes).not.toContain(enero.ausentes.find((k) => k !== "bomberil"));
    // Sin confirmada anterior, nada que proponer.
    expect(estadoDesdeGuardadoIca({ leida, periodoLeido: periodo, cabecera: { mesFinal: 2, periodicidad: "Mensual", clase: null, tipo: "inicial", numero: null, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: {} }, renglones: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })), ausentesGuardados: [] }).ausentes).toEqual([]);
    expect(leerAusentesGuardados(null)).toBeNull();
    expect(leerAusentesGuardados(["bomberil", "inventado", "fecha_vencimiento"])).toEqual(["bomberil"]);
  });
});

describe("Fecha de presentación de una declaración por confirmar", () => {
  const base = normalizarDeclaracionIca(NEIVA_FEBRERO);
  const periodo = { mesFinal: 2, periodicidad: "Mensual" as const, origen: "texto" as const };
  /** La fecha de la cabecera con la leída (texto) y la guardada en la declaración. */
  const fecha = (texto: string, guardada: string | null = null) =>
    estadoDesdeGuardadoIca({
      leida: { ...base, fechaPresentacion: { texto, iso: convertirFechaIca(texto) } },
      periodoLeido: periodo,
      cabecera: { mesFinal: 2, periodicidad: "Mensual", clase: null, tipo: "inicial", numero: null, numeroCorregido: null, establecimiento: null, fechaPresentacion: guardada, fechaPago: null, tiposSancion: {} },
      renglones: base.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
      ausentesGuardados: [],
    }).cabecera.fechaPresentacion;

  it("sin fecha guardada, la leída que se convierte llega puesta (también en una leída antes de saber convertirla)", () => {
    expect(fecha("11/05/26 4:04:31 p. m.")).toEqual({ texto: "11/05/26 4:04:31 p. m.", iso: "2026-05-11" });
  });

  it("la que no se convierte sigue avisando; la guardada manda", () => {
    expect(fecha("23/09/026")).toEqual({ texto: "23/09/026", iso: null });
    expect(fecha("11/05/26 4:04:31 p. m.", "2026-05-12")).toEqual({ texto: "2026-05-12", iso: "2026-05-12" });
  });
});

describe("Valledupar: la homologación resiste el cambio de numeración (§8)", () => {
  it("lo confirmado en el BIM 1 deja el BIM 4 con un solo total, aunque los renglones cambiaron", () => {
    const bim1 = clasificar(estadoDe(VALLEDUPAR_BIM1, "Bimestral", VALLEDUPAR), { "30": "no_se_usa", "33": "no_se_usa" });
    expect(bloqueos(sinReteica(marcarFaltantesComoAusentesIca(bim1)), CTX_VALLEDUPAR)).toEqual([]);
    const homologaciones = homologar(bim1, VALLEDUPAR, "Valledupar");

    // Sin homologación, el BIM 4 trae el total en tres renglones.
    expect(bloqueos(estadoDe(VALLEDUPAR_BIM4, "Bimestral", VALLEDUPAR), CTX_VALLEDUPAR)).toContain("campo_8_varios");
    const bim4 = estadoDe(VALLEDUPAR_BIM4, "Bimestral", VALLEDUPAR, homologaciones);
    const totales = bim4.renglones.filter((r) => r.campo === "total_a_pagar");
    expect(totales.map((r) => [r.renglon, r.origenCampo])).toEqual([["30", "homologado"]]);
    expect(bim4.renglones.find((r) => r.renglon === "35")).toMatchObject({ campo: "no_se_usa", origenCampo: "homologado" });
    const r = controlesRevisionIca(bim4, CTX_VALLEDUPAR);
    expect(r.suma).toMatchObject({ esperado: 1802000, cuadra: true });
    expect(materializarCamposIca(bim4)).toMatchObject({ autorretencionIca: "1999000.00", avisosTableros: "300000.00", retencionesAFavor: "497000.00", saldoFavorAnterior: "0.00", totalAPagar: "1802000.00" });
  });
});

describe("recalcular los controles tras clasificar", () => {
  it("un renglón con valor sin campo bloquea; al clasificarlo, deja de bloquear", () => {
    const soacha = ctx("Soacha", "Cundinamarca", "Bimestral");
    const e = estadoDe(reclasificar(SOACHA_BM5, { "19": "" }), "Bimestral");
    expect(bloqueos(e, soacha)).toContain("sin_clasificar");
    const despues = clasificar(e, { "19": "bomberil" });
    expect(bloqueos(despues, soacha)).not.toContain("sin_clasificar");
    expect(despues.renglones.find((r) => r.renglon === "19")).toMatchObject({ origenCampo: "usuario" });
  });

  it("el campo 11 en dos renglones bloquea; pasar uno a «No se usa» lo resuelve", () => {
    const e = estadoDe(VALLEDUPAR_BIM4, "Bimestral");
    expect(bloqueos(e, CTX_VALLEDUPAR)).toContain("campo_8_varios");
    expect(bloqueos(clasificar(e, { "32": "no_se_usa", "35": "no_se_usa" }), CTX_VALLEDUPAR)).not.toContain("campo_8_varios");
  });
});

describe("qué impide confirmar y qué solo avisa", () => {
  it("impiden: municipio, año, período, campos 2 y 8, faltantes, sin clasificar, sanción única y valores que no son importe", () => {
    const base = estadoDe(NEIVA_ENERO, "Mensual");
    const conCabecera = (k: Partial<EstadoRevisionIca["cabecera"]>) => ({ ...base, cabecera: { ...base.cabecera, ...k } });
    expect(bloqueos(base, ctx("Pitalito", "Huila", "Mensual"))).toContain("municipio");
    expect(bloqueos(conCabecera({ anio: 2025 }), CTX_NEIVA)).toContain("anio");
    expect(bloqueos(conCabecera({ mesFinal: null }), CTX_NEIVA)).toContain("periodo");
    expect(bloqueos(clasificar(base, { "17": null }), CTX_NEIVA)).toEqual(expect.arrayContaining(["campo_2", "sin_clasificar"]));
    expect(bloqueos(clasificar(base, { "22": "no_se_usa" }), CTX_NEIVA)).toContain("campo_8");
    expect(bloqueos(base, CTX_NEIVA)).toContain("campos_faltantes");
    expect(bloqueos(estadoDe(NEIVA_SEPTIEMBRE, "Mensual"), CTX_NEIVA)).toContain("sancion_tipo");
    const ilegible = cambiar(base, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === 3 ? { ...r, valorTexto: "833.OOO" } : r));
    });
    expect(bloqueos(ilegible, CTX_NEIVA)).toContain("valor_ilegible");
  });

  it("solo avisan: el total en 0, el doble conteo, la DV, el período posterior, la constancia y el vencimiento; la suma pide explicación", () => {
    const e = marcarFaltantesComoAusentesIca(estadoDe(NEIVA_ENERO, "Mensual"));
    const c = { ...CTX_NEIVA, mesCorte: 1, vencimientos: { 1: "2026-02-18" } };
    const dvAjena = dvNit(NIT_FICTICIO_ICA) === 9 ? "1" : "9";
    const conAvisos = { ...e, cabecera: { ...e.cabecera, dv: dvAjena, presentada: null, mesFinal: 2 } };
    const r = controlesRevisionIca(conAvisos, c);
    expect(r.controles.map((k) => k.clave)).toEqual(expect.arrayContaining(["suma", "total_cero", "dv", "periodo_posterior", "sin_constancia", "sin_vencimiento"]));
    // La diferencia en la suma impide confirmar hasta explicarla: se resuelve aquí (ámbar).
    const suma = impidenConfirmarIca(r.controles);
    expect(suma.map((k) => k.clave)).toEqual(["suma"]);
    expect(nivelAlertaControlIca(suma[0]!)).toBe("accion");
    expect(suma[0]!.mensaje).toMatch(/Explica la diferencia para confirmar\.$/);
    // Explicada, queda resuelta (verde) y ya nada impide confirmar.
    const explicada = controlesRevisionIca({ ...conAvisos, explicacionSuma: "El pago se hizo con otro formulario." }, c).controles;
    expect(impidenConfirmarIca(explicada)).toEqual([]);
    const resuelta = explicada.find((k) => k.clave === "suma_explicada")!;
    expect(nivelAlertaControlIca(resuelta)).toBe("resuelta");
    expect(resuelta.mensaje).toContain("Explicada: «El pago se hizo con otro formulario.».");
    // Confirmada antes de que se pidiera: solo avisa.
    expect(controlesDeConfirmadaIca(r.controles).find((k) => k.clave === "suma")).toMatchObject({ nivel: "informativa" });
    expect(controlesDeConfirmadaIca(r.controles).find((k) => k.clave === "suma")!.mensaje).toMatch(/Se confirmó sin explicación\.$/);
    expect(claves(marcarFaltantesComoAusentesIca(estadoDe(BARRANQUILLA_BM1_DECLARACION, "Bimestral")), ctx("Barranquilla", "Atlántico", "Bimestral"))).not.toContain("doble_conteo_5");
  });

  it("la explicación de la suma llega limpia y recortada; sin el dato en los cambios, se conserva", () => {
    const e = marcarFaltantesComoAusentesIca(estadoDe(NEIVA_ENERO, "Mensual"));
    const con = aplicarCambiosRevisionIca(e, { ...cambiosDeEstadoIca(e), explicacionSuma: "  Pagado con otro formulario.  " });
    expect(con.ok && con.estado.explicacionSuma).toBe("Pagado con otro formulario.");
    if (!con.ok) return;
    const sinDato = { ...cambiosDeEstadoIca(con.estado), explicacionSuma: undefined };
    const igual = aplicarCambiosRevisionIca(con.estado, sinDato);
    expect(igual.ok && igual.estado.explicacionSuma).toBe("Pagado con otro formulario.");
    const vacia = aplicarCambiosRevisionIca(con.estado, { ...cambiosDeEstadoIca(con.estado), explicacionSuma: "   " });
    expect(vacia.ok && vacia.estado.explicacionSuma).toBeNull();
    expect(limpiarExplicacionSumaIca("x".repeat(1500))).toHaveLength(1000);
  });

  it("un NIT mal leído con la razón social del cliente avisa y no impide confirmar", () => {
    const e = marcarFaltantesComoAusentesIca(estadoDe({ ...NEIVA_ENERO, nit: "900128456", dv: "" }, "Mensual"));
    const r = controlesRevisionIca(e, CTX_NEIVA);
    expect(r.controles.find((k) => k.clave === "nit_distinto")?.mensaje).toContain("la razón social es la del cliente");
    expect(impidenConfirmarIca(r.controles).map((k) => k.clave)).not.toContain("nit_distinto");
    // Otra declaración del mismo archivo, al pasarla de municipio: sin la razón social, pide ver de quién es.
    const otra = { ...e, cabecera: { ...e.cabecera, razonSocial: "OTRA EMPRESA S.A.S." } };
    expect(controlesRevisionIca(otra, CTX_NEIVA).controles.find((k) => k.clave === "nit_distinto")?.mensaje).toContain("que la declaración sea del cliente");
  });

  it("el aviso de la fecha de presentación sigue con «No viene» y se va al escribirla", () => {
    const e = cambiar(marcarFaltantesComoAusentesIca(estadoDe(NEIVA_ENERO, "Mensual")), (x) => {
      x.ausentes = [...x.ausentes, "fecha_presentacion"];
    });
    expect(e.ausentes).toContain("fecha_presentacion");
    expect(claves(e, CTX_NEIVA)).toContain("sin_fecha_presentacion");
    expect(impidenConfirmarIca(controlesRevisionIca(e, CTX_NEIVA).controles).map((k) => k.clave)).not.toContain("sin_fecha_presentacion");
    expect(claves(cambiar(e, (x) => { x.cabecera.fechaPresentacion = "2026-02-18"; }), CTX_NEIVA)).not.toContain("sin_fecha_presentacion");
  });

  it("el aviso del nombre del archivo no impide confirmar y se va al elegir el período", () => {
    const e = marcarFaltantesComoAusentesIca(estadoDe(BARRANQUILLA_BM1_DECLARACION, "Bimestral"));
    const c = ctx("Barranquilla", "Atlántico", "Bimestral", { nombreArchivo: "Autorretencion BIM 2.pdf" });
    const k = controlesRevisionIca(e, c).controles.find((x) => x.clave === "periodo_nombre")!;
    expect(nivelAlertaControlIca(k)).toBe("informativa");
    expect(claves(cambiar(e, (x) => { x.cabecera.mesFinal = 4; }), c)).not.toContain("periodo_nombre");
  });

  it("otra del mismo período avisa; si ya está confirmada, el aviso dice que se preguntará", () => {
    const e = marcarFaltantesComoAusentesIca(clasificar(estadoDe(NEIVA_ENERO, "Mensual"), { "19": "total_a_pagar", "22": "no_se_usa" }));
    const otras = [{ id: 9, mesFinal: 1, numero: "999", establecimiento: null, tipo: "inicial", estado: "confirmado" }];
    const k = controlesRevisionIca(e, { ...CTX_NEIVA, otras }).controles.find((x) => x.clave === "periodo_repetido")!;
    expect(k.nivel).toBe("informativa");
    expect(k.mensaje).toContain("al confirmar se pregunta");
    expect(claves(e, { ...CTX_NEIVA, otras: [{ ...otras[0]!, mesFinal: 2 }] })).not.toContain("periodo_repetido");
  });
});

describe("el color de cada control en «Revisar» (docs/alertas-niveles.md)", () => {
  it("lo que se contesta eligiendo es ámbar; lo que exige corregir un dato, magenta; los avisos, azul", () => {
    for (const clave of ["campo_2", "campo_8", "campo_8_varios", "campos_faltantes", "sin_clasificar", "sancion_tipo"]) {
      expect(nivelAlertaControlIca({ clave, nivel: "bloquea" }), clave).toBe("accion");
    }
    for (const clave of ["municipio", "anio", "periodo", "valor_ilegible", "presentacion_futura"]) expect(nivelAlertaControlIca({ clave, nivel: "bloquea" }), clave).toBe("bloquea");
    for (const clave of ["suma", "dv", "periodo_repetido"]) expect(nivelAlertaControlIca({ clave, nivel: "informativa" }), clave).toBe("informativa");
  });

  it("Neiva enero recién leída: el campo 5 y el sin clasificar piden elegir; nada exige corregir un dato", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    const niveles = impidenConfirmarIca(controlesRevisionIca(e, CTX_NEIVA).controles).map(nivelAlertaControlIca);
    expect(niveles.length).toBeGreaterThan(0);
    expect(niveles.every((n) => n === "accion")).toBe(true);
  });
});

describe("el tipo de las sanciones (Neiva septiembre: «Más sanciones» de 262.000 en la sanción 1)", () => {
  const conTipo = (e: EstadoRevisionIca, tipo: TipoSancionElegidaIca) => cambiar(e, (c) => void (c.cabecera.tiposSancion = { sancion_1: tipo }));

  it("con el tipo elegido no queda nada por resolver y cuadra; se guarda solo el de la sanción con valor", () => {
    const e = sinReteica(marcarFaltantesComoAusentesIca(estadoDe(NEIVA_SEPTIEMBRE, "Mensual")));
    expect(bloqueos(e, CTX_NEIVA)).toEqual(["sancion_tipo"]);
    const elegida = conTipo(e, { tipo: "correccion", cual: null });
    expect(bloqueos(elegida, CTX_NEIVA)).toEqual([]);
    expect(controlesRevisionIca(elegida, CTX_NEIVA).suma).toMatchObject({ esperado: 627000, cuadra: true });
    expect(materializarCamposIca(elegida)).toMatchObject({ sancion1: "262000.00", sancion2: null });
    const conLaOtra = cambiar(elegida, (c) => void (c.cabecera.tiposSancion = { ...c.cabecera.tiposSancion, sancion_2: { tipo: "inexactitud", cual: null } }));
    expect(columnasTiposSancionIca(tiposSancionVigentesIca(conLaOtra.renglones, conLaOtra.cabecera.tiposSancion))).toEqual({
      tipoSancion1: "correccion",
      cualSancion1: null,
      tipoSancion2: null,
      cualSancion2: null,
    });
  });

  it("«Otra» pide cuál; lo escrito se guarda limpio y solo en «Otra»", () => {
    const e = sinReteica(marcarFaltantesComoAusentesIca(estadoDe(NEIVA_SEPTIEMBRE, "Mensual")));
    expect(bloqueos(conTipo(e, { tipo: "otra", cual: "  " }), CTX_NEIVA)).toEqual(["sancion_tipo"]);
    expect(conTipo(e, { tipo: "otra", cual: "  por  no enviar   información " }).cabecera.tiposSancion).toEqual({ sancion_1: { tipo: "otra", cual: "por no enviar información" } });
    expect(conTipo(e, { tipo: "extemporaneidad", cual: "sobra" }).cabecera.tiposSancion).toEqual({ sancion_1: { tipo: "extemporaneidad", cual: null } });
  });

  it("homologada o con el tipo marcado en el formulario, igual hay que elegirlo: la homologación no toca el tipo", () => {
    const leida = normalizarDeclaracionIca(NEIVA_SEPTIEMBRE);
    const sancion = leida.campos.find((c) => c.renglon === "18")!;
    const homologada: HomologacionIca[] = [{ municipioId: NEIVA, municipio: "Neiva", llave: sancion.llave, campo: "sancion_1", usos: 2 }];
    const marcada = estadoDe({ ...NEIVA_SEPTIEMBRE, tipoSancionMarcado: "correccion" }, "Mensual", NEIVA, homologada);
    expect(marcada.renglones.find((r) => r.renglon === "18")).toMatchObject({ campo: "sancion_1", origenCampo: "homologado" });
    expect(marcada.cabecera.tipoSancionMarcado).toBe("correccion");
    expect(bloqueos(marcada, CTX_NEIVA)).toContain("sancion_tipo");
  });

  it("el tipo guardado vuelve con la declaración", () => {
    const leida = normalizarDeclaracionIca(NEIVA_SEPTIEMBRE);
    const tipos = tiposSancionDeColumnasIca({ tipoSancion1: "otra", cualSancion1: "por no enviar información", tipoSancion2: "inventado", cualSancion2: null });
    expect(tipos).toEqual({ sancion_1: { tipo: "otra", cual: "por no enviar información" } });
    const guardada = estadoDesdeGuardadoIca({
      leida,
      periodoLeido: { mesFinal: 9, periodicidad: "Mensual", origen: "texto" },
      cabecera: { mesFinal: 9, periodicidad: "Mensual", clase: null, tipo: "inicial", numero: null, numeroCorregido: null, establecimiento: null, fechaPresentacion: null, fechaPago: null, tiposSancion: tipos },
      renglones: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
      ausentesGuardados: [],
    });
    expect(guardada.cabecera.tiposSancion).toEqual(tipos);
    expect(cambiosDeEstadoIca(guardada).cabecera.tiposSancion).toEqual(tipos);
  });

  it("Armenia: dos renglones de sanción, no se pregunta el tipo", () => {
    expect(claves(estadoDe(ARMENIA_BM1, "Bimestral"), ctx("Armenia", "Quindío", "Bimestral"))).not.toContain("sancion_tipo");
  });
});

describe("materializar los campos (D7)", () => {
  it("Palmira: el campo 5 suma los renglones 20 y 22", () => {
    const e = estadoDe(PALMIRA_AGOSTO, "Mensual");
    expect(materializarCamposIca(e)).toMatchObject({ autorretencionIca: "337000.00", reteicaTerceros: "61000.00", totalAPagar: "398000.00", base: null });
  });

  it("Bucaramanga: una fila de la matriz alimenta los campos 2, 3.1 y 3.2; lo que no viene queda en null", () => {
    const e = marcarFaltantesComoAusentesIca(estadoDe(BUCARAMANGA_JULIO, "Mensual"));
    expect(e.ausentes).toEqual(["base", "seguridad", "saldo_favor_anterior", "intereses", "saldo_a_favor"]);
    expect(bloqueos(e, ctx("Bucaramanga", "Santander", "Mensual"))).toEqual([]);
    expect(controlesRevisionIca(e, ctx("Bucaramanga", "Santander", "Mensual")).suma).toMatchObject({ esperado: 1577239, total: 1577000, cuadra: true });
    expect(materializarCamposIca(e)).toEqual({
      base: null,
      autorretencionIca: "1234567.00",
      sancion1: "0.00",
      sancion2: "0.00",
      intereses: null,
      bomberil: "37037.00",
      avisosTableros: "185185.00",
      seguridad: null,
      retencionesAFavor: "0.00",
      totalAPagar: "1577000.00",
      reteicaTerceros: "120450.00",
      saldoFavorAnterior: null,
      saldoAFavor: null,
      otroSuma: null,
      otroResta: null,
    });
  });

  it("lo que resta va en valor absoluto; un valor escrito a mano cuenta", () => {
    const armenia = estadoDe(ARMENIA_BM1, "Bimestral");
    expect(materializarCamposIca(armenia)).toMatchObject({ otroResta: "70000.00", totalAPagar: "1713000.00" });
    const negativo = cambiar(armenia, (c) => {
      c.renglones = c.renglones.map((r) => (r.campo === "otro_resta" ? { ...r, valorTexto: "-70.000" } : r));
    });
    expect(materializarCamposIca(negativo).otroResta).toBe("70000.00");
    const conBomberil = cambiar(armenia, (c) => {
      c.digitados = [{ campo: "bomberil", valorTexto: "12.500" }];
    });
    expect(materializarCamposIca(conBomberil).bomberil).toBe("12500.00");
    expect(camposFaltantesIca(conBomberil)).not.toContain("bomberil");
  });

  it("los saldos a favor (9 y 14) se guardan en valor absoluto y se piden como los demás: con valor o «No viene»", () => {
    const armenia = cambiar(estadoDe(ARMENIA_BM1, "Bimestral"), (c) => {
      c.renglones = c.renglones.map((r) => (r.campo === "otro_resta" ? { ...r, campo: "saldo_favor_anterior", aMano: true, valorTexto: "-70.000" } : r));
      c.digitados = [{ campo: "saldo_a_favor", valorTexto: "-5.000" }];
    });
    expect(materializarCamposIca(armenia)).toMatchObject({ saldoFavorAnterior: "70000.00", saldoAFavor: "5000.00", otroResta: null });
    expect(CAMPOS_AUSENTABLES_ICA).toContain("saldo_favor_anterior");
    expect(CAMPOS_AUSENTABLES_ICA).toContain("saldo_a_favor");
    const sinSaldos = estadoDe(ARMENIA_BM1, "Bimestral");
    expect(camposFaltantesIca(sinSaldos)).toEqual(expect.arrayContaining(["saldo_favor_anterior", "saldo_a_favor"]));
    expect(marcarFaltantesComoAusentesIca(sinSaldos).ausentes).toEqual(expect.arrayContaining(["saldo_favor_anterior", "saldo_a_favor"]));
  });

  it("el resumen de los campos dice qué se encontró, qué falta y qué no viene", () => {
    const e = clasificar(estadoDe(NEIVA_ENERO, "Mensual"), { "19": "total_a_pagar", "22": "no_se_usa" });
    const conAusente = { ...e, ausentes: ["bomberil" as const] };
    const resumen = resumenCamposIca(conAusente, "2026-02-20");
    const de = (k: string) => resumen.find((c) => c.clave === k)!;
    expect(de("total_a_pagar")).toMatchObject({ estado: "encontrado", valor: "848000.00", renglones: ["19"] });
    expect(de("bomberil").estado).toBe("no_viene");
    expect(de("avisos_tableros").estado).toBe("falta");
    expect(de("fecha_vencimiento")).toMatchObject({ estado: "informativo", valor: "2026-02-20" });
    expect(de("radicado")).toMatchObject({ estado: "encontrado", valor: "260100012345" });
    // Neiva es de retención y autorretención: la ReteICA a terceros se muestra después del 6.3, como en
    // los formularios; primero van los datos de la presentación y después los valores.
    expect(de("reteica_terceros")).toMatchObject({ numero: "7", estado: "encontrado" });
    // Los saldos a favor se piden: Neiva trae el 14 (en 0) y no el 9, que falta.
    expect(de("saldo_favor_anterior").estado).toBe("falta");
    expect(de("saldo_a_favor")).toMatchObject({ estado: "encontrado", valor: "0.00", renglones: ["20"] });
    // La fecha de pago está en pausa: no sale, y el radicado es el 3.
    expect(resumen.map((c) => c.numero || c.clave)).toEqual(["1", "2", "3", "4", "5", "6.1", "6.2", "6.3", "7", "8", "9", "10", "11", "12", "13", "14"]);
    expect(de("fecha_pago")).toBeUndefined();
    expect(resumen).toHaveLength(16);
  });

  it("en una confirmada, lo que faltaría no se pedía al confirmarla: ni «Falta» ni aviso", () => {
    const e = clasificar(estadoDe(NEIVA_ENERO, "Mensual"), { "19": "total_a_pagar", "22": "no_se_usa" });
    const conAusente = { ...e, ausentes: ["bomberil" as const] };
    const resumen = resumenCamposIca(conAusente, "2026-02-20", { confirmada: true });
    const de = (k: string) => resumen.find((c) => c.clave === k)!;
    expect(de("saldo_favor_anterior").estado).toBe("no_se_pedia");
    expect(de("avisos_tableros").estado).toBe("no_se_pedia");
    expect(de("bomberil").estado).toBe("no_viene");
    expect(de("saldo_a_favor").estado).toBe("encontrado");
    // Solo cambian los de dinero: la presentación (2) no impide confirmar y sigue como esté.
    expect(resumen.filter((c) => c.estado === "falta").map((c) => c.clave)).toEqual(["fecha_presentacion"]);
    const { controles } = controlesRevisionIca(conAusente, CTX_NEIVA);
    expect(controles.map((k) => k.clave)).toContain("campos_faltantes");
    expect(controlesDeConfirmadaIca(controles).map((k) => k.clave)).not.toContain("campos_faltantes");
  });
});

describe("guardar con textos largos leídos", () => {
  it("un texto leído de más de 60 caracteres no impide guardar y queda igual", () => {
    const actividad = "Comercio al por menor de productos farmacéuticos y medicinales, cosméticos y artículos de tocador en establecimientos especializados";
    const e = estadoDe({ ...APARTADO_B4, campos: [...APARTADO_B4.campos, { renglon: "", rotulo: "ACTIVIDAD ECONÓMICA", columna: "", seccion: "A. DATOS GENERALES", valor: actividad, campoPropuesto: "no_se_usa" }] }, "Bimestral");
    const cambios = cambiosDeEstadoIca(clasificar(e, { "23": "no_se_usa" }));
    const parsed = RevisionDeclaracionIcaSchema.safeParse({ cargueId: "1", id: "1", cambios: JSON.stringify(cambios) });
    expect(parsed.success).toBe(true);
    const r = aplicarCambiosRevisionIca(e, cambios);
    expect(r.ok && r.estado.renglones.find((x) => x.rotulo === "ACTIVIDAD ECONÓMICA")!.valorTexto).toBe(actividad);
  });
});

describe("la ReteICA a terceros (7, retención y autorretención)", () => {
  const CTX_APARTADO = ctx("Apartadó", "Antioquia", "Bimestral");
  const de = (e: EstadoRevisionIca, k: string) => resumenCamposIca(e, null).find((c) => c.clave === k);

  it("Apartadó: el valor de los renglones 19 a 22 se muestra y suma al total", () => {
    const e = estadoDe(APARTADO_B4, "Bimestral");
    expect(de(e, "reteica_terceros")).toMatchObject({ estado: "encontrado", valor: "255000.00", renglones: ["19", "21"] });
    // «De dónde sale» lleva el rótulo y la columna de cada renglón, como están en el formulario.
    expect(de(e, "autorretencion_ica")!.fuentes).toEqual([{ renglon: "18", rotulo: "AUTORRETENCIÓN", columna: "VALOR", escrito: false }]);
    expect(de(e, "reteica_terceros")!.fuentes.map((x) => `${x.renglon} ${x.rotulo}`)).toEqual(["19 RETENCIÓN COMPRAS", "21 RETENCIÓN SERVICIOS"]);
    expect(controlesRevisionIca(e, CTX_APARTADO).suma).toMatchObject({ esperado: 3914000, total: 3914000, cuadra: true });
    expect(materializarCamposIca(e).reteicaTerceros).toBe("255000.00");
  });

  it("sin renglón falta: no se marca en bloque; se escribe o se marca «No viene» uno por uno", () => {
    const e = marcarFaltantesComoAusentesIca(clasificar(estadoDe(APARTADO_B4, "Bimestral"), { "19": "no_se_usa", "21": "no_se_usa" }));
    expect(camposFaltantesIca(e)).toEqual(["reteica_terceros"]);
    expect(de(e, "reteica_terceros")!.estado).toBe("falta");
    expect(bloqueos(e, CTX_APARTADO)).toContain("campos_faltantes");

    const noViene = sinReteica(e);
    expect(de(noViene, "reteica_terceros")!.estado).toBe("no_viene");
    expect(bloqueos(noViene, CTX_APARTADO)).not.toContain("campos_faltantes");

    const escrita = cambiar(e, (c) => {
      c.digitados = [{ campo: "reteica_terceros", valorTexto: "255.000" }];
    });
    expect(de(escrita, "reteica_terceros")).toMatchObject({ estado: "encontrado", valor: "255000.00", renglones: ["escrito a mano"] });
    expect(de(escrita, "reteica_terceros")!.fuentes).toMatchObject([{ escrito: true }]);
    expect(controlesRevisionIca(escrita, CTX_APARTADO).suma).toMatchObject({ esperado: 3914000, cuadra: true });
  });

  it("en un formulario de solo autorretención no se pide: se muestra como «No se pide»", () => {
    const e = cambiar(clasificar(estadoDe(APARTADO_B4, "Bimestral"), { "19": "no_se_usa", "21": "no_se_usa" }), (c) => {
      c.cabecera.clase = "auto";
    });
    expect(de(e, "reteica_terceros")).toMatchObject({ numero: "7", estado: "no_se_pide" });
    expect(camposFaltantesIca(e)).not.toContain("reteica_terceros");
    expect(resumenCamposIca(e, null)).toHaveLength(16);
  });
});

describe("los otros que suman o restan en la tabla de campos", () => {
  const CTX_APARTADO = ctx("Apartadó", "Antioquia", "Bimestral");

  it("solo se muestran si algún renglón los alimenta, después del 12 y antes del total a pagar", () => {
    const sinOtros = resumenCamposIca(estadoDe(APARTADO_B4, "Bimestral"), null).map((c) => c.clave);
    expect(sinOtros).not.toContain("otro_suma");
    expect(sinOtros).not.toContain("otro_resta");

    // Un beneficio tributario que baja el total a pagar.
    const campos = [
      ...APARTADO_B4.campos.map((c) => (c.campoPropuesto === "total_a_pagar" ? { ...c, valor: "3.814.000" } : c)),
      { renglon: "27", rotulo: "MENOS BENEFICIO TRIBUTARIO", columna: "VALOR", seccion: "C. LIQUIDACIÓN PRIVADA", valor: "100.000", campoPropuesto: "otro_resta" as const },
    ];
    const e = estadoDe({ ...APARTADO_B4, campos }, "Bimestral");
    const resumen = resumenCamposIca(e, null);
    const claves = resumen.map((c) => c.clave);
    expect(claves.slice(claves.indexOf("intereses"), claves.indexOf("total_a_pagar") + 1)).toEqual(["intereses", "otro_resta", "total_a_pagar"]);
    expect(resumen.find((c) => c.clave === "otro_resta")).toMatchObject({ estado: "encontrado", valor: "100000.00", renglones: ["27"], numero: "" });
    expect(controlesRevisionIca(e, CTX_APARTADO).suma).toMatchObject({ esperado: 3814000, total: 3814000, cuadra: true });
    // No tiene número: no se pide ni se cuenta como faltante.
    expect(camposFaltantesIca(e)).not.toContain("otro_resta");
  });
});

describe("lo corregido a mano", () => {
  it("registra los valores, la cabecera, lo escrito y lo que no viene, frente a lo leído", () => {
    const leida = estadoDe(VALLEDUPAR_BIM4, "Bimestral");
    const e = cambiar(leida, (c) => {
      c.cabecera.fechaPresentacion = "2026-09-23";
      c.cabecera.mesFinal = 6;
      c.renglones = c.renglones.map((r) => (r.orden === 2 ? { ...r, valorTexto: "1.998.000" } : r));
      c.digitados = [{ campo: "bomberil", valorTexto: "10.000" }];
      c.ausentes = ["intereses"];
    });
    const correcciones = correccionesAManoIca(leida, e);
    expect(correcciones.cabecera).toEqual([
      { clave: "periodo", dato: "Período", leido: "Bimestre 04 · Julio-Agosto", nuevo: "Bimestre 03 · Mayo-Junio" },
      { clave: "fechaPresentacion", dato: "Fecha de presentación", leido: null, nuevo: "2026-09-23" },
    ]);
    expect(correcciones.valores).toEqual([{ orden: 2, renglon: "23", rotulo: "AUTORRETENCIÓN", leido: "1.999.000", nuevo: "1.998.000" }]);
    expect(correcciones.digitados).toEqual([{ campo: "bomberil", valor: "10.000" }]);
    expect(correcciones.ausentes).toEqual(["intereses"]);
    expect(e.renglones.find((r) => r.orden === 2)).toMatchObject({ corregido: true, valor: 1998000 });
    expect(e.cabecera.origenPeriodo).toBe("usuario");
  });

  it("lo guardado en corregido_a_mano se vuelve a leer para mostrarlo; vacío o ilegible, null", () => {
    const leida = estadoDe(VALLEDUPAR_BIM4, "Bimestral");
    const e = cambiar(leida, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === 2 ? { ...r, valorTexto: "1.998.000" } : r));
      c.ausentes = ["intereses"];
    });
    const guardado = JSON.parse(JSON.stringify(correccionesAManoIca(leida, e)));
    expect(leerCorreccionesIca(guardado)).toEqual(correccionesAManoIca(leida, e));
    expect(leerCorreccionesIca(null)).toBeNull();
    expect(leerCorreccionesIca({ cabecera: [], valores: [], digitados: [], ausentes: [] })).toBeNull();
    expect(leerCorreccionesIca({ valores: "x", ausentes: [3] })).toBeNull();
  });

  it("exigen «editar» los valores, lo escrito, el año y el período; clasificar y marcar «No viene», no", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    expect(cambiosQueExigenEditarIca(e, marcarFaltantesComoAusentesIca(clasificar(e, { "19": "total_a_pagar" })))).toEqual([]);
    const corregido = cambiar(e, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === 3 ? { ...r, valorTexto: "834.000" } : r));
      c.digitados = [{ campo: "bomberil", valorTexto: "1.000" }];
      c.cabecera.mesFinal = 2;
    });
    expect(cambiosQueExigenEditarIca(e, corregido)).toEqual(["el valor del renglón 17", "el valor escrito del campo 6.2", "el período"]);
    // Volver a guardar lo mismo no exige nada.
    expect(cambiosQueExigenEditarIca(corregido, corregido)).toEqual([]);
  });

  it("rechaza un valor escrito para un campo que ya tiene renglón, o que no es un importe", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    const c = cambiosDeEstadoIca(e);
    expect(aplicarCambiosRevisionIca(e, { ...c, digitados: [{ campo: "base", valorTexto: "1" }] })).toMatchObject({ ok: false });
    expect(aplicarCambiosRevisionIca(e, { ...c, digitados: [{ campo: "bomberil", valorTexto: "mil" }] })).toMatchObject({ ok: false });
    expect(aplicarCambiosRevisionIca(e, { ...c, renglones: [{ orden: 99, campo: null, aMano: true, valorTexto: "" }] })).toMatchObject({ ok: false });
    expect(aplicarCambiosRevisionIca(e, { ...c, cabecera: { ...c.cabecera, periodicidad: "Bimestral", mesFinal: 3 } })).toMatchObject({ ok: false });
  });

  it("lo que no tocó el usuario lo decide el servidor", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    const c = cambiosDeEstadoIca(e);
    c.renglones = c.renglones.map((r) => (r.orden === 5 ? { ...r, campo: "otro_suma", aMano: false } : r));
    const r = aplicarCambiosRevisionIca(e, c);
    expect(r.ok && r.estado.renglones.find((x) => x.orden === 5)!.campo).toBe("no_se_usa");
  });

  it("«Volver a lo propuesto» también sirve después de guardar: el renglón toma su propuesta", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    const leido = e.renglones.find((x) => x.orden === 5)!;
    // El usuario lo clasifica y se guarda: queda como suyo.
    const guardado = cambiar(e, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === 5 ? { ...r, campo: "otro_suma", aMano: true } : r));
    });
    expect(guardado.renglones.find((x) => x.orden === 5)).toMatchObject({ campo: "otro_suma", origenCampo: "usuario" });
    const propuestas = propuestasRenglonesIca(guardado, 0, []);
    expect(propuestas.find((p) => p.orden === 5)).toMatchObject({ campo: leido.campo, origenCampo: leido.origenCampo });
    expect(propuestas.every((p) => p.origenCampo !== "usuario")).toBe(true);
    // Vuelve a lo propuesto sobre lo guardado.
    const c = cambiosDeEstadoIca(guardado);
    c.renglones = c.renglones.map((r) => (r.orden === 5 ? { ...r, aMano: false } : r));
    const r = aplicarCambiosRevisionIca(guardado, c, propuestas);
    expect(r.ok && r.estado.renglones.find((x) => x.orden === 5)).toMatchObject({ campo: leido.campo, origenCampo: leido.origenCampo });
    // Sin las propuestas se quedaría lo del usuario.
    const sinPropuestas = aplicarCambiosRevisionIca(guardado, c);
    expect(sinPropuestas.ok && sinPropuestas.estado.renglones.find((x) => x.orden === 5)!.origenCampo).toBe("usuario");
  });

  it("la propuesta de un renglón que el usuario cambió sigue la homologación del municipio", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual", 1);
    const llave = e.renglones.find((x) => x.orden === 5)!.llave;
    const guardado = cambiar(e, (c) => {
      c.renglones = c.renglones.map((r) => (r.orden === 5 ? { ...r, campo: "otro_suma", aMano: true } : r));
    });
    const homologada: HomologacionIca = { municipioId: 1, municipio: "Neiva", llave, campo: "otro_resta", usos: 2 };
    expect(propuestasRenglonesIca(guardado, 1, [homologada]).find((p) => p.orden === 5)).toMatchObject({ campo: "otro_resta", origenCampo: "homologado" });
  });
});

describe("ya hay una confirmada del mismo municipio y período", () => {
  it("una corrección o un establecimiento distinto no preguntan; lo demás, sí", () => {
    expect(relacionConConfirmadasIca({ tipo: "inicial", establecimiento: null }, [])).toBe("ninguna");
    expect(relacionConConfirmadasIca({ tipo: "correccion", establecimiento: null }, [{ establecimiento: null }])).toBe("correccion");
    expect(relacionConConfirmadasIca({ tipo: "inicial", establecimiento: "Sede Norte" }, [{ establecimiento: "Sede Centro" }])).toBe("establecimiento");
    expect(relacionConConfirmadasIca({ tipo: "inicial", establecimiento: "Sede Norte" }, [{ establecimiento: "SEDE NORTE" }])).toBe("preguntar");
    expect(relacionConConfirmadasIca({ tipo: "inicial", establecimiento: "Sede Norte" }, [{ establecimiento: null }])).toBe("preguntar");
  });

  it("la respuesta: corrección toma el número de la confirmada; otro establecimiento pide su nombre", () => {
    const e = estadoDe(NEIVA_ENERO, "Mensual");
    const correccion = aplicarRelacionIca(e, "correccion", [{ numero: "2601000999" }]);
    expect(correccion.ok && correccion.estado.cabecera).toMatchObject({ tipo: "correccion", numeroCorregido: "2601000999" });
    expect(aplicarRelacionIca(e, "establecimiento", [], "")).toMatchObject({ ok: false });
    const otro = aplicarRelacionIca(e, "establecimiento", [], "  Sede   Norte ");
    expect(otro.ok && otro.estado.cabecera.establecimiento).toBe("Sede Norte");
  });
});

describe("lo guardado y la lectura al importar", () => {
  it("el año corregido sale de corregido_a_mano; el período leído, de controles_json", () => {
    const leida = estadoDe(NEIVA_ENERO, "Mensual");
    const e = { ...leida, cabecera: { ...leida.cabecera, anio: 2026 } };
    const conAnio = correccionesAManoIca({ ...leida, cabecera: { ...leida.cabecera, anio: null } }, e);
    expect(conAnio.cabecera).toEqual([{ clave: "anio", dato: "Año", leido: null, nuevo: "2026" }]);
    expect(anioCorregidoIca(conAnio)).toBe(2026);
    expect(anioCorregidoIca(null)).toBeNull();
    const periodo = { mesFinal: 8, periodicidad: "Bimestral", origen: "texto" };
    expect(leerControlesJsonIca({ indice: 1, periodo })).toEqual({ indice: 1, periodoLeido: periodo });
    expect(leerControlesJsonIca({ indice: 0, periodo: { ...periodo, mesFinal: 6, origen: "usuario" }, periodoLeido: periodo }).periodoLeido).toEqual(periodo);
    expect(leerControlesJsonIca("basura")).toEqual({ indice: 0, periodoLeido: { mesFinal: null, periodicidad: null, origen: null } });
  });

  it("en un PDF con dos municipios, la homologación toca solo la declaración elegida", () => {
    const lectura = normalizarLecturaIca(SINCELEJO_Y_DOSQUEBRADAS);
    const dosquebradas = lectura.declaraciones[1]!;
    const total = dosquebradas.campos.find((c) => c.renglon === "20")!;
    const homologadas: HomologacionIca[] = [{ municipioId: 7, municipio: "Dosquebradas", llave: total.llave, campo: "no_se_usa", usos: 1 }];
    const [sincelejo, dosq] = homologarLecturaIca(lectura, 1, 7, homologadas);
    expect(dosq!.campos.find((c) => c.renglon === "20")).toMatchObject({ campo: "no_se_usa", origenCampo: "homologado" });
    expect(sincelejo).toBe(lectura.declaraciones[0]);
  });
});
