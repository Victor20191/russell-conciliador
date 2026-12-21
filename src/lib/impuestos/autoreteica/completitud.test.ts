import { describe, expect, it } from "vitest";
import {
  centavosIca,
  completitudIca,
  cumplimientoIca,
  diasPresentacionIca,
  marcaMunicipioIca,
  numeroComparableIca,
  periodosTardeIca,
  sumarValoresIca,
  textoCompletosIca,
  textoCumplimientoIca,
  textoDiasIca,
  textoResumenCompletitudIca,
  valoresIca,
  vigentesDelPeriodo,
  type CausalSinDeclaracionIca,
  type DeclaracionCompletitudIca,
  type EntradaCompletitudIca,
  type MunicipioCargueCompletitudIca,
} from "./completitud";
import type { ValoresConfirmadosIca } from "./revision";

// Fixtures ANONIMIZADOS: los municipios y las cifras son los de los casos del PROMPT §8; el cliente
// no aparece (la lógica no lo necesita) y los números de formulario son inventados.

describe("marca de completo o incompleto por municipio", () => {
  const fila = (completos: number, porConfirmar: number, faltan: number) => ({ esperados: completos + porConfirmar + faltan, completos, porConfirmar, faltan });

  it("el color es el de lo más grave: falta, solo por confirmar o completo", () => {
    expect(marcaMunicipioIca(fila(4, 0, 0))).toEqual({ nivel: "resuelta", conteo: "4 de 4", detalle: null });
    expect(marcaMunicipioIca(fila(3, 1, 0))).toEqual({ nivel: "accion", conteo: "3 de 4", detalle: "Falta 1 por confirmar" });
    expect(marcaMunicipioIca(fila(3, 0, 1))).toEqual({ nivel: "bloquea", conteo: "3 de 4", detalle: "Falta 1 por cargar" });
    expect(marcaMunicipioIca(fila(0, 3, 1))).toEqual({ nivel: "bloquea", conteo: "0 de 4", detalle: "Falta 1 por cargar · faltan 3 por confirmar" });
    expect(marcaMunicipioIca(fila(0, 0, 8))).toEqual({ nivel: "bloquea", conteo: "0 de 8", detalle: "Faltan 8 por cargar" });
  });

  it("si el corte no cierra ningún período del municipio, no hay color", () => {
    expect(marcaMunicipioIca(fila(0, 0, 0))).toEqual({ nivel: null, conteo: "Sin períodos al corte", detalle: null });
  });
});

const SIN_VALORES: ValoresConfirmadosIca = {
  base: null,
  autorretencionIca: null,
  sancion1: null,
  sancion2: null,
  intereses: null,
  bomberil: null,
  avisosTableros: null,
  seguridad: null,
  retencionesAFavor: null,
  totalAPagar: null,
  reteicaTerceros: null,
  saldoFavorAnterior: null,
  saldoAFavor: null,
  otroSuma: null,
  otroResta: null,
};

let siguienteId = 1;

function municipio(municipioId: number, nombre: string, periodicidad: "Mensual" | "Bimestral", extra: Partial<MunicipioCargueCompletitudIca> = {}): MunicipioCargueCompletitudIca {
  return { municipioId, nombre, departamento: "Departamento", periodicidad, estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null, ...extra };
}

function declaracion(municipioId: number, mesFinal: number | null, extra: Partial<DeclaracionCompletitudIca> = {}): DeclaracionCompletitudIca {
  const id = extra.id ?? siguienteId++;
  return {
    id,
    municipioId,
    municipio: `Municipio ${municipioId}`,
    estado: "confirmado",
    mesFinal,
    periodicidad: null,
    clase: "rete_auto",
    tipo: "inicial",
    numero: `F-${id}`,
    numeroCorregido: null,
    establecimiento: null,
    fechaPresentacion: null,
    fechaLimiteLeida: null,
    fechaPago: null,
    valores: SIN_VALORES,
    tiposSancion: {},
    nombreArchivo: `declaracion-${id}.pdf`,
    confirmadoEn: `2026-10-01T15:00:${String(id % 60).padStart(2, "0")}.000Z`,
    creadoEn: "2026-10-01T14:00:00.000Z",
    ...extra,
  };
}

const valores = (v: Partial<ValoresConfirmadosIca>): ValoresConfirmadosIca => ({ ...SIN_VALORES, ...v });

function entrada(municipios: MunicipioCargueCompletitudIca[], declaraciones: DeclaracionCompletitudIca[], extra: Partial<EntradaCompletitudIca> = {}): EntradaCompletitudIca {
  return { mesCorte: 8, municipios, declaraciones, causales: [], ...extra };
}

const NEIVA = 1;
const CARTAGENA = 2;
const CUCUTA = 3;
const PEREIRA = 4;
const IBAGUE = 5;
const SANTA_MARTA = 6;
const GIRARDOT = 7;
const BUCARAMANGA = 8;
const PALMIRA = 9;
const PIEDECUESTA = 10;
const BARRANQUILLA = 11;
const SOACHA = 12;

describe("completitudIca · corte a agosto", () => {
  it("mensual espera 8 períodos y bimestral 4, con todo en falta si no hay nada", () => {
    const r = completitudIca(entrada([municipio(NEIVA, "Neiva", "Mensual"), municipio(CARTAGENA, "Cartagena", "Bimestral")], []));
    const neiva = r.filas.find((f) => f.municipioId === NEIVA)!;
    const cartagena = r.filas.find((f) => f.municipioId === CARTAGENA)!;
    expect(neiva.celdas.map((c) => c.mesFinal)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(neiva.celdas.every((c) => c.meses === 1 && c.estado === "falta" && c.nivel === "bloquea")).toBe(true);
    expect(cartagena.celdas.map((c) => c.mesFinal)).toEqual([2, 4, 6, 8]);
    expect(cartagena.celdas.map((c) => c.etiqueta)).toEqual([
      "Bimestre 01 · Enero-Febrero",
      "Bimestre 02 · Marzo-Abril",
      "Bimestre 03 · Mayo-Junio",
      "Bimestre 04 · Julio-Agosto",
    ]);
    expect(cartagena.celdas[0]!.meses).toBe(2);
    expect(r.resumen).toMatchObject({ esperados: 12, completos: 0, faltan: 12, porConfirmar: 0, municipios: 2, municipiosSinDocumentos: 2 });
  });

  it("confirmada = completo; solo por confirmar = por confirmar; las dos = completo que avisa", () => {
    const r = completitudIca(
      entrada(
        [municipio(NEIVA, "Neiva", "Mensual")],
        [
          declaracion(NEIVA, 1),
          declaracion(NEIVA, 2, { estado: "por_confirmar" }),
          declaracion(NEIVA, 3),
          declaracion(NEIVA, 3, { estado: "por_confirmar", tipo: "correccion" }),
          declaracion(NEIVA, 4, { estado: "descartado" }),
        ],
      ),
    );
    const [enero, febrero, marzo, abril] = r.filas[0]!.celdas;
    expect(enero).toMatchObject({ estado: "completo", nivel: "resuelta", confirmadas: 1, porConfirmar: 0 });
    expect(febrero).toMatchObject({ estado: "por_confirmar", nivel: "accion", porConfirmar: 1 });
    expect(marzo).toMatchObject({ estado: "completo", confirmadas: 1, porConfirmar: 1 });
    expect(abril).toMatchObject({ estado: "falta", declaraciones: [] }); // la descartada no cuenta
    expect(r.resumen).toMatchObject({ esperados: 8, completos: 2, porConfirmar: 1, faltan: 5 });
    expect(r.filas[0]!.documentos).toBe(4);
  });

  it("una declaración con autorretención en 0 cuenta como presentada (Girardot, abril)", () => {
    const d = declaracion(GIRARDOT, 4, { valores: valores({ autorretencionIca: "0.00", reteicaTerceros: "47000.00", totalAPagar: "47000.00" }) });
    const r = completitudIca(entrada([municipio(GIRARDOT, "Girardot", "Mensual")], [d]));
    expect(r.filas[0]!.celdas[3]).toMatchObject({ estado: "completo", vigentes: [d.id] });
  });

  it("con correcciones cuenta la última (Cúcuta BM4, corrección de la 042408)", () => {
    const inicial = declaracion(CUCUTA, 8, { numero: "042408", confirmadoEn: "2026-09-10T15:00:00.000Z", valores: valores({ autorretencionIca: "3000000.00", totalAPagar: "3500000.00" }) });
    const correccion = declaracion(CUCUTA, 8, {
      tipo: "correccion",
      numero: "051120",
      numeroCorregido: "42408",
      confirmadoEn: "2026-09-20T15:00:00.000Z",
      valores: valores({ autorretencionIca: "3389000.00", avisosTableros: "509000.00", bomberil: "169000.00", totalAPagar: "4067000.00" }),
    });
    const bm1 = declaracion(CUCUTA, 2, { valores: valores({ autorretencionIca: "3059000.00", avisosTableros: "459000.00", bomberil: "153000.00", totalAPagar: "3671000.00" }) });
    const ent = entrada([municipio(CUCUTA, "Cúcuta", "Bimestral")], [correccion, inicial, bm1]);
    const r = completitudIca(ent);
    const bm4 = r.filas[0]!.celdas[3]!;
    expect(bm4).toMatchObject({ estado: "completo", confirmadas: 2, establecimientos: 1, conCorreccion: true, vigentes: [correccion.id] });
    expect(bm4.declaraciones.find((x) => x.id === inicial.id)).toMatchObject({ vigente: false, reemplazadaPor: correccion.id });

    const v = valoresIca(r, ent.declaraciones);
    expect(v.municipios[0]!.periodos[3]!.valores.totalAPagar).toBe("4067000.00");
    expect(v.municipios[0]!.periodos[3]!.radicado).toBe("051120");
    expect(v.municipios[0]!.acumulado.totalAPagar).toBe("7738000.00"); // 3.671.000 + 4.067.000
    expect(v.total.totalAPagar).toBe("7738000.00");
  });

  it("una corrección sin número que encadenar reemplaza a la más reciente del período", () => {
    const a = declaracion(NEIVA, 5, { numero: null, confirmadoEn: "2026-06-10T15:00:00.000Z" });
    const b = declaracion(NEIVA, 5, { tipo: "correccion", numero: null, confirmadoEn: "2026-06-11T15:00:00.000Z" });
    const c = declaracion(NEIVA, 5, { tipo: "correccion", numero: null, confirmadoEn: "2026-06-12T15:00:00.000Z" });
    expect(vigentesDelPeriodo([c, a, b]).vigentes).toEqual([c.id]);
  });

  it("cadena 001 → 002 → 003 deja la 003; dos correcciones de la misma dejan la más reciente", () => {
    const a = declaracion(NEIVA, 6, { numero: "001", confirmadoEn: "2026-07-01T15:00:00.000Z" });
    const b = declaracion(NEIVA, 6, { tipo: "correccion", numero: "002", numeroCorregido: "001", confirmadoEn: "2026-07-02T15:00:00.000Z" });
    const c = declaracion(NEIVA, 6, { tipo: "correccion", numero: "003", numeroCorregido: "002", confirmadoEn: "2026-07-03T15:00:00.000Z" });
    expect(vigentesDelPeriodo([a, b, c]).vigentes).toEqual([c.id]);
    const d = declaracion(NEIVA, 6, { tipo: "correccion", numero: "004", numeroCorregido: "001", confirmadoEn: "2026-07-04T15:00:00.000Z" });
    const e = declaracion(NEIVA, 6, { tipo: "correccion", numero: "005", numeroCorregido: "001", confirmadoEn: "2026-07-05T15:00:00.000Z" });
    expect(vigentesDelPeriodo([a, d, e]).vigentes).toEqual([e.id]);
  });

  it("la corrección de un establecimiento no reemplaza al otro establecimiento", () => {
    const norte = declaracion(NEIVA, 7, { establecimiento: "Tienda Norte", confirmadoEn: "2026-08-01T15:00:00.000Z" });
    const sur = declaracion(NEIVA, 7, { establecimiento: "Tienda Sur", confirmadoEn: "2026-08-02T15:00:00.000Z" });
    const corrNorte = declaracion(NEIVA, 7, { tipo: "correccion", numero: null, establecimiento: "TIENDA NORTE", confirmadoEn: "2026-08-03T15:00:00.000Z" });
    expect(vigentesDelPeriodo([norte, sur, corrNorte]).vigentes).toEqual([sur.id, corrNorte.id]);
  });

  it("con varios establecimientos, todos cuentan y se suman (Pereira BM1, cinco tiendas)", () => {
    const totales = ["455000.00", "120000.00", "98000.50", "77000.25", "64000.25"];
    const tiendas = totales.map((total, i) =>
      declaracion(PEREIRA, 2, { establecimiento: `Tienda ${i + 1}`, valores: valores({ autorretencionIca: total, totalAPagar: total, reteicaTerceros: i === 0 ? null : "1000.00", otroResta: i === 0 ? "300.00" : null }) }),
    );
    const ent = entrada([municipio(PEREIRA, "Pereira", "Bimestral")], tiendas);
    const r = completitudIca(ent);
    const bm1 = r.filas[0]!.celdas[0]!;
    expect(bm1).toMatchObject({ estado: "completo", confirmadas: 5, establecimientos: 5, conCorreccion: false });
    const v = valoresIca(r, ent.declaraciones);
    expect(v.municipios[0]!.periodos[0]!.valores.totalAPagar).toBe("814001.00");
    expect(v.municipios[0]!.periodos[0]!.valores.reteicaTerceros).toBe("4000.00");
    expect(v.municipios[0]!.periodos[0]!.valores.otroResta).toBe("300.00");
    expect(v.municipios[0]!.periodos[0]!.tiposSancion).toEqual({ sancion_1: null, sancion_2: null });
    expect(v.municipios[0]!.periodos[0]!.valores.otroSuma).toBeNull();
    expect(v.total.otroResta).toBe("300.00");
    expect(v.municipios[0]!.periodos[0]!.valores.base).toBeNull(); // «No viene» queda vacío, no 0
    expect(v.municipios[0]!.periodos[0]!.establecimientos).toBe(5);
  });

  it("el tipo de cada sanción del período: el de sus vigentes, sin repetir", () => {
    const con = (establecimiento: string, tiposSancion: DeclaracionCompletitudIca["tiposSancion"]) =>
      declaracion(PEREIRA, 2, { establecimiento, tiposSancion, valores: valores({ sancion1: "1000.00", totalAPagar: "1000.00" }) });
    const ent = entrada(
      [municipio(PEREIRA, "Pereira", "Bimestral")],
      [
        con("Tienda 1", { sancion_1: { tipo: "extemporaneidad", cual: null } }),
        con("Tienda 2", { sancion_1: { tipo: "extemporaneidad", cual: null } }),
        con("Tienda 3", { sancion_1: { tipo: "otra", cual: "por no enviar información" } }),
      ],
    );
    const p = valoresIca(completitudIca(ent), ent.declaraciones).municipios[0]!.periodos[0]!;
    expect(p.valores.sancion1).toBe("3000.00");
    expect(p.tiposSancion).toEqual({ sancion_1: "Extemporaneidad, Otra: por no enviar información", sancion_2: null });
  });

  it("la causal deja el período «sin declaración», que cuenta como resuelto", () => {
    const causal: CausalSinDeclaracionIca = { municipioId: CARTAGENA, mesFinal: 4, causal: "No tuvo operaciones en el municipio", registradoPor: "Staff", registradoEn: "2026-09-01T15:00:00.000Z" };
    const r = completitudIca(entrada([municipio(CARTAGENA, "Cartagena", "Bimestral")], [declaracion(CARTAGENA, 2)], { causales: [causal] }));
    const [bm1, bm2, bm3] = r.filas[0]!.celdas;
    expect(bm1!.estado).toBe("completo");
    expect(bm2).toMatchObject({ estado: "sin_declaracion", nivel: "resuelta", causal });
    expect(bm3!.estado).toBe("falta");
    expect(r.resumen).toMatchObject({ esperados: 4, completos: 2, sinDeclaracion: 1, faltan: 2 });
  });

  it("si llega una por confirmar a un período con causal, queda por confirmar", () => {
    const causal: CausalSinDeclaracionIca = { municipioId: NEIVA, mesFinal: 2, causal: "Sin ingresos en el mes", registradoPor: null, registradoEn: "2026-09-01T15:00:00.000Z" };
    const r = completitudIca(entrada([municipio(NEIVA, "Neiva", "Mensual")], [declaracion(NEIVA, 2, { estado: "por_confirmar" })], { causales: [causal] }));
    expect(r.filas[0]!.celdas[1]).toMatchObject({ estado: "por_confirmar", causal });
  });

  it("un municipio retirado no entra en los totales y se lista aparte con su motivo", () => {
    const r = completitudIca(
      entrada(
        [
          municipio(NEIVA, "Neiva", "Mensual"),
          municipio(SANTA_MARTA, "Santa Marta", "Bimestral", { estado: "retirado", motivoRetiro: "El cliente cerró la tienda", retiradoPor: "Senior", retiradoEn: "2026-09-02T15:00:00.000Z" }),
        ],
        [declaracion(SANTA_MARTA, 2), declaracion(SANTA_MARTA, 4, { estado: "por_confirmar" })],
      ),
    );
    expect(r.filas.map((f) => f.nombre)).toEqual(["Neiva"]);
    expect(r.retirados).toEqual([
      expect.objectContaining({ nombre: "Santa Marta", motivo: "El cliente cerró la tienda", retiradoPor: "Senior", documentos: 2 }),
    ]);
    expect(r.fuera).toEqual([]); // sus declaraciones no se listan como fuera de período
    expect(r.resumen).toMatchObject({ esperados: 8, municipios: 1, retirados: 1 });
  });

  it("lo posterior al corte, de otra periodicidad, de un mes que no cierra período, sin período o de otro municipio no cuenta y se lista aparte", () => {
    const septiembre = declaracion(NEIVA, 9, { periodicidad: "Mensual" });
    const mensualEnBimestral = declaracion(CARTAGENA, 8, { periodicidad: "Mensual" });
    const julio = declaracion(CARTAGENA, 7);
    const sinPeriodo = declaracion(NEIVA, null, { estado: "por_confirmar" });
    const deOtro = declaracion(BUCARAMANGA, 3, { municipio: "Bucaramanga" });
    const r = completitudIca(
      entrada([municipio(NEIVA, "Neiva", "Mensual"), municipio(CARTAGENA, "Cartagena", "Bimestral")], [septiembre, mensualEnBimestral, julio, sinPeriodo, deOtro]),
    );
    const motivo = (id: number) => r.fuera.find((f) => f.id === id);
    expect(motivo(septiembre.id)).toMatchObject({ motivo: "posterior_al_corte", periodo: "Septiembre", explicacion: "Septiembre es posterior al corte (agosto)." });
    expect(motivo(mensualEnBimestral.id)).toMatchObject({ motivo: "otra_periodicidad", explicacion: "El formulario es mensual; en el cargue, Cartagena es bimestral." });
    expect(motivo(julio.id)).toMatchObject({ motivo: "no_esperado", explicacion: "Julio no cierra un período bimestral." });
    expect(motivo(sinPeriodo.id)).toMatchObject({ motivo: "sin_periodo", periodo: null });
    expect(motivo(deOtro.id)).toMatchObject({ motivo: "municipio_fuera_del_cargue", explicacion: "Bucaramanga no está en este cargue." });
    expect(r.filas.flatMap((f) => f.celdas).every((c) => c.estado === "falta")).toBe(true);
    expect(r.resumen.fueraDePeriodos).toBe(5);
    // Tienen documentos, aunque ninguno cuente.
    expect(r.resumen.municipiosSinDocumentos).toBe(0);
  });
});

describe("completitudIca · MEDIPIEL a septiembre (anonimizado)", () => {
  const mensuales = [municipio(NEIVA, "Neiva", "Mensual"), municipio(BUCARAMANGA, "Bucaramanga", "Mensual"), municipio(PALMIRA, "Palmira", "Mensual"), municipio(PIEDECUESTA, "Piedecuesta", "Mensual")];
  const bimestrales = [
    municipio(BARRANQUILLA, "Barranquilla", "Bimestral"),
    municipio(CARTAGENA, "Cartagena", "Bimestral"),
    municipio(SOACHA, "Soacha", "Bimestral"),
    municipio(IBAGUE, "Ibagué", "Bimestral"),
    municipio(SANTA_MARTA, "Santa Marta", "Bimestral"),
  ];
  const declaraciones = [
    ...mensuales.flatMap((m) => Array.from({ length: 9 }, (_, i) => declaracion(m.municipioId, i + 1))),
    ...bimestrales.filter((m) => m.municipioId !== IBAGUE && m.municipioId !== SANTA_MARTA).flatMap((m) => [2, 4, 6, 8].map((mes) => declaracion(m.municipioId, mes))),
  ];

  it("los mensuales esperan 9 y los bimestrales 4; los configurados sin nada aparecen en falta", () => {
    const r = completitudIca({ mesCorte: 9, municipios: [...mensuales, ...bimestrales], declaraciones, causales: [] });
    for (const f of r.filas) expect(f.esperados, f.nombre).toBe(f.periodicidad === "Mensual" ? 9 : 4);
    const ibague = r.filas.find((f) => f.nombre === "Ibagué")!;
    const santaMarta = r.filas.find((f) => f.nombre === "Santa Marta")!;
    expect(ibague.celdas.map((c) => c.estado)).toEqual(["falta", "falta", "falta", "falta"]);
    expect(santaMarta.faltan).toBe(4);
    expect(r.resumen).toMatchObject({ esperados: 56, completos: 48, faltan: 8, porConfirmar: 0, municipiosSinDocumentos: 2 });
    expect(textoResumenCompletitudIca(r.resumen)).toBe("48 de 56 períodos completos · 0 por confirmar · 2 municipios sin documentos");
    expect(textoCompletosIca(r.resumen)).toBe("48 de 56");
  });

  it("con la causal registrada, Ibagué y Santa Marta quedan resueltos", () => {
    const causales = [IBAGUE, SANTA_MARTA].flatMap((municipioId) =>
      [2, 4, 6, 8].map((mesFinal) => ({ municipioId, mesFinal, causal: "El cliente no tiene operaciones gravadas en el municipio", registradoPor: "Senior", registradoEn: "2026-10-05T15:00:00.000Z" })),
    );
    const r = completitudIca({ mesCorte: 9, municipios: [...mensuales, ...bimestrales], declaraciones, causales });
    expect(r.resumen).toMatchObject({ esperados: 56, completos: 56, sinDeclaracion: 8, faltan: 0 });
    expect(r.filas.find((f) => f.nombre === "Ibagué")!.celdas.every((c) => c.estado === "sin_declaracion")).toBe(true);
  });
});

describe("valores · aritmética exacta y días", () => {
  it("suma en centavos, sin coma flotante, y deja null lo que no trae valor", () => {
    expect(sumarValoresIca(["0.10", "0.20"])).toBe("0.30");
    expect(sumarValoresIca(["99999999999999.99", "0.01"])).toBe("100000000000000.00");
    expect(sumarValoresIca([null, null])).toBeNull();
    expect(sumarValoresIca([null, "0"])).toBe("0.00");
    expect(sumarValoresIca(["-1.5", "1"])).toBe("-0.50");
    expect(centavosIca("337000")).toBe(BigInt(33700000));
    expect(centavosIca("abc")).toBeNull();
  });

  it("días = presentación − vencimiento del Excel: positivo es tarde", () => {
    expect(diasPresentacionIca("2026-09-25", "2026-09-22")).toBe(3);
    expect(diasPresentacionIca("2026-09-22", "2026-09-22")).toBe(0);
    expect(diasPresentacionIca("2026-03-01", "2026-02-27")).toBe(2);
    expect(diasPresentacionIca("2026-09-20", "2026-09-22")).toBe(-2);
    expect(diasPresentacionIca(null, "2026-09-22")).toBeNull();
    expect(diasPresentacionIca("2026-09-22", null)).toBeNull();
    expect(textoDiasIca(3)).toBe("3 días tarde");
    expect(textoDiasIca(-1)).toBe("1 día antes");
    expect(textoDiasIca(0)).toBe("El mismo día");
  });

  it("la vista de valores toma el vencimiento del Excel y la última presentación de las vigentes", () => {
    const a = declaracion(PEREIRA, 2, { establecimiento: "Tienda 1", fechaPresentacion: "2026-03-10", fechaLimiteLeida: "2026-03-12", numero: "R-1", valores: valores({ totalAPagar: "100.00" }) });
    const b = declaracion(PEREIRA, 2, { establecimiento: "Tienda 2", fechaPresentacion: "2026-03-14", numero: "R-2", valores: valores({ totalAPagar: "200.00" }) });
    const ent = entrada([municipio(PEREIRA, "Pereira", "Bimestral")], [a, b], { vencimientos: [{ municipioId: PEREIRA, mesFinal: 2, fecha: "2026-03-12" }] });
    const v = valoresIca(completitudIca(ent), ent.declaraciones);
    const bm1 = v.municipios[0]!.periodos[0]!;
    expect(bm1).toMatchObject({ vencimiento: "2026-03-12", fechaPresentacion: "2026-03-14", fechaLimiteLeida: "2026-03-12", radicado: "R-1, R-2", dias: 2, cumplimiento: "tarde" });
    expect(bm1.valores.totalAPagar).toBe("300.00");
    expect(periodosTardeIca(v)).toBe(1);
    // Los períodos sin confirmadas quedan vacíos.
    expect(v.municipios[0]!.periodos[1]!.valores.totalAPagar).toBeNull();
    expect(v.municipios[0]!.periodos[1]!.dias).toBeNull();
    expect(v.municipios[0]!.periodos[1]!.cumplimiento).toBeNull();
  });

  it("oportunidad: a tiempo hasta el día del vencimiento, tarde después, sin calendario si falta el vencimiento", () => {
    expect(cumplimientoIca("2026-03-12", "2026-03-12")).toBe("a_tiempo");
    expect(cumplimientoIca("2026-03-10", "2026-03-12")).toBe("a_tiempo");
    expect(cumplimientoIca("2026-03-13", "2026-03-12")).toBe("tarde");
    expect(cumplimientoIca("2026-03-13", null)).toBe("sin_calendario");
    expect(cumplimientoIca(null, "2026-03-12")).toBeNull();
    expect(textoCumplimientoIca("a_tiempo", 0)).toBe("A tiempo · el mismo día");
    expect(textoCumplimientoIca("a_tiempo", -2)).toBe("A tiempo · 2 días calendario antes");
    expect(textoCumplimientoIca("tarde", 1)).toBe("Tarde · 1 día calendario");
    expect(textoCumplimientoIca("sin_calendario", null)).toBe("Sin calendario");
  });

  it("número comparable: sin puntuación ni ceros a la izquierda", () => {
    expect(numeroComparableIca("042408")).toBe("42408");
    expect(numeroComparableIca(" No. 0424-08 ")).toBe("NO042408");
    expect(numeroComparableIca(null)).toBe("");
    expect(numeroComparableIca("000")).toBe("0");
  });
});
