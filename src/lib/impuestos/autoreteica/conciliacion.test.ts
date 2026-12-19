import { describe, expect, it } from "vitest";
import type { FilaAuxiliarIca } from "./auxiliar-mapeo";
import { completitudIca, valoresIca, type CausalSinDeclaracionIca, type DeclaracionCompletitudIca, type MunicipioCargueCompletitudIca } from "./completitud";
import {
  archivosSinSepararIca,
  centrosDelAuxiliarIca,
  conciliarIca,
  municipioDeTextoIca,
  municipiosPorExplicarIca,
  notasMunicipioIca,
  sugerirMunicipioDeCentroIca,
  type MunicipioIcaRef,
  type UbicacionIngresoIca,
} from "./conciliacion";
import { claveMunicipioIca } from "./marcas-conciliacion";
import type { ValoresConfirmadosIca } from "./revision";
import type { MarcaGuardada } from "@/lib/impuestos/retencion/marcas";

const NEIVA = { id: 1, nombre: "Neiva", departamento: "Huila" };
const CARTAGENA = { id: 2, nombre: "Cartagena", departamento: "Bolívar" };
const ARMENIA_Q = { id: 3, nombre: "Armenia", departamento: "Quindío" };
const ARMENIA_A = { id: 4, nombre: "Armenia", departamento: "Antioquia" };
const ITAGUI = { id: 5, nombre: "Itagüí", departamento: "Antioquia" };
const BOGOTA = { id: 6, nombre: "Bogotá", departamento: "Bogotá, D. C." };
const CATALOGO: MunicipioIcaRef[] = [NEIVA, CARTAGENA, ARMENIA_Q, ARMENIA_A, ITAGUI, BOGOTA];

function delCargue(m: MunicipioIcaRef, periodicidad: "Mensual" | "Bimestral"): MunicipioCargueCompletitudIca {
  return { municipioId: m.id, nombre: m.nombre, departamento: m.departamento, periodicidad, estado: "activo", motivoRetiro: null, retiradoPor: null, retiradoEn: null };
}

let id = 0;
function declaracion(m: MunicipioIcaRef, mesFinal: number, base: string | null, estado = "confirmado"): DeclaracionCompletitudIca {
  id += 1;
  return {
    id, municipioId: m.id, municipio: m.nombre, estado, mesFinal, periodicidad: null, clase: "rete_auto", tipo: "inicial", numero: `F-${id}`, numeroCorregido: null, establecimiento: null,
    fechaPresentacion: null, fechaLimiteLeida: null, fechaPago: null, valores: { base } as ValoresConfirmadosIca, tiposSancion: {}, nombreArchivo: `d-${id}.pdf`,
    confirmadoEn: "2026-10-01T15:00:00.000Z", creadoEn: "2026-10-01T14:00:00.000Z",
  };
}

const ingreso = (valor: string, extra: Partial<FilaAuxiliarIca> = {}): FilaAuxiliarIca => ({ cuenta: "413501", nombreCuenta: "Ventas", centro: null, nombreCentro: null, municipio: null, mes: null, valor, ...extra });

function conciliar(datos: {
  municipios: MunicipioCargueCompletitudIca[];
  declaraciones: DeclaracionCompletitudIca[];
  auxiliar: FilaAuxiliarIca[];
  ubicaciones?: UbicacionIngresoIca[];
  causales?: CausalSinDeclaracionIca[];
  mesCorte?: number;
  excluidas?: string[];
  marcas?: MarcaGuardada[];
}) {
  const mesCorte = datos.mesCorte ?? 2;
  const completitud = completitudIca({ mesCorte, municipios: datos.municipios, declaraciones: datos.declaraciones, causales: datos.causales ?? [] });
  return conciliarIca({ completitud, valores: valoresIca(completitud, datos.declaraciones), auxiliar: datos.auxiliar, catalogo: CATALOGO, ubicaciones: datos.ubicaciones ?? [], excluidas: new Set(datos.excluidas), marcas: datos.marcas ?? [], umbral: 2_000, mesCorte });
}

const marca = (numero: number, m: MunicipioIcaRef, monto: number, extra: Partial<MarcaGuardada> = {}): MarcaGuardada => ({
  clave: claveMunicipioIca(m.id), numero, nota: "Ventas facturadas desde otra ciudad", referenciaAnexo: null, diferencia: monto, monto, marcadoPor: "Ana", marcadoEn: "2026-10-02T15:00:00.000Z", ...extra,
});

describe("municipioDeTextoIca", () => {
  it("reconoce el nombre sin tildes, con el departamento o en su forma larga", () => {
    for (const [texto, esperado] of [["ITAGUI", ITAGUI], ["Itagüí - Antioquia", ITAGUI], ["Cartagena de Indias", CARTAGENA], ["BOGOTA D.C.", BOGOTA], ["Municipio de Neiva", NEIVA]] as const) {
      expect(municipioDeTextoIca(texto, [], CATALOGO)).toBe(esperado);
    }
  });

  it("un homónimo se resuelve con el del cargue o con el departamento; si no, queda para asignar", () => {
    expect(municipioDeTextoIca("Armenia", [], CATALOGO)).toBeNull();
    expect(municipioDeTextoIca("Armenia", [ARMENIA_Q], CATALOGO)).toBe(ARMENIA_Q);
    expect(municipioDeTextoIca("ARMENIA (ANTIOQUIA)", [ARMENIA_Q], CATALOGO)).toBe(ARMENIA_A);
    expect(municipioDeTextoIca("Sabaneta", [], CATALOGO)).toBeNull();
  });
});

describe("sugerirMunicipioDeCentroIca", () => {
  it("propone el municipio que nombra el centro, si es uno solo", () => {
    expect(sugerirMunicipioDeCentroIca("ALMACEN NEIVA 2", CATALOGO)).toBe(NEIVA);
    expect(sugerirMunicipioDeCentroIca("BODEGA NEIVA - CARTAGENA", CATALOGO)).toBeNull();
    expect(sugerirMunicipioDeCentroIca("ALMACEN ARMENIA", CATALOGO)).toBeNull(); // hay dos Armenias
    expect(sugerirMunicipioDeCentroIca("CENTRO NEIVANO", CATALOGO)).toBeNull();
    expect(sugerirMunicipioDeCentroIca(null, CATALOGO)).toBeNull();
  });
});

describe("conciliarIca", () => {
  it("cuadra, diferencia informativa y por explicar desde el umbral", () => {
    const municipios = [delCargue(NEIVA, "Bimestral"), delCargue(CARTAGENA, "Bimestral"), delCargue(ITAGUI, "Bimestral")];
    const r = conciliar({
      municipios,
      declaraciones: [declaracion(NEIVA, 2, "100000.00"), declaracion(CARTAGENA, 2, "100000.00"), declaracion(ITAGUI, 2, "100000.00")],
      auxiliar: [ingreso("100000.00", { municipio: "NEIVA" }), ingreso("101999.99", { municipio: "Cartagena" }), ingreso("98000.00", { municipio: "Itagui" })],
    });
    const de = (m: MunicipioIcaRef) => r.filas.find((f) => f.municipioId === m.id)!;
    expect(de(NEIVA)).toMatchObject({ estado: "cuadra", diferencia: "0.00" });
    expect(de(CARTAGENA)).toMatchObject({ estado: "informativa", diferencia: "1999.99" });
    expect(de(ITAGUI)).toMatchObject({ estado: "por_explicar", diferencia: "-2000.00" });
    expect(municipiosPorExplicarIca(r)).toBe(1);
  });

  it("con algo por confirmar o faltante no hay diferencia, pero se ve lo que hay", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Mensual"), delCargue(CARTAGENA, "Mensual"), delCargue(ITAGUI, "Bimestral")],
      declaraciones: [declaracion(NEIVA, 1, "50000.00"), declaracion(NEIVA, 2, "60000.00", "por_confirmar"), declaracion(CARTAGENA, 1, "50000.00"), declaracion(ITAGUI, 2, null)],
      auxiliar: [ingreso("110000.00", { municipio: "Neiva" })],
    });
    expect(r.filas.find((f) => f.municipioId === NEIVA.id)).toMatchObject({ estado: "por_confirmar", diferencia: null, declarado: "50000.00", auxiliar: "110000.00", pendientes: ["Febrero: por confirmar"] });
    expect(r.filas.find((f) => f.municipioId === CARTAGENA.id)).toMatchObject({ estado: "incompleto", pendientes: ["Febrero: falta la declaración"] });
    expect(r.filas.find((f) => f.municipioId === ITAGUI.id)).toMatchObject({ estado: "incompleto", pendientes: ["Bimestre 01 · Enero-Febrero: confirmada sin la base gravable"] });
  });

  it("declarado sin ingresos en el auxiliar se distingue de una diferencia; con la causal y sin ventas, cuadra", () => {
    const causal: CausalSinDeclaracionIca = { municipioId: CARTAGENA.id, mesFinal: 2, causal: "Sin ingresos", registradoPor: null, registradoEn: "2026-03-01T00:00:00.000Z" };
    const r = conciliar({ municipios: [delCargue(NEIVA, "Bimestral"), delCargue(CARTAGENA, "Bimestral")], declaraciones: [declaracion(NEIVA, 2, "100000.00")], causales: [causal], auxiliar: [] });
    expect(r.filas.find((f) => f.municipioId === NEIVA.id)).toMatchObject({ estado: "sin_ingresos", diferencia: "-100000.00" });
    expect(r.filas.find((f) => f.municipioId === CARTAGENA.id)).toMatchObject({ estado: "cuadra", declarado: null });
  });

  it("toma el municipio del centro de costo cuando el archivo no trae la ciudad", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Bimestral")],
      declaraciones: [declaracion(NEIVA, 2, "900.00")],
      ubicaciones: [
        { tipo: "centro", llave: "0010", municipioId: NEIVA.id, municipio: null },
        { tipo: "centro", llave: "0020", municipioId: null, municipio: "Sabaneta" },
      ],
      auxiliar: [
        ingreso("1000.00", { centro: "0010", nombreCentro: "Almacén 10" }),
        ingreso("-100.00", { centro: "0010", cuenta: "417501", nombreCuenta: "Devoluciones" }),
        ingreso("70.00", { centro: "0020" }),
        ingreso("30.00", { centro: "0099", nombreCentro: "Nuevo" }),
        ingreso("5.00"),
      ],
    });
    expect(r.filas[0]).toMatchObject({
      estado: "cuadra",
      cuentas: [{ codigo: "413501", nombre: "Ventas", valor: "1000.00" }, { codigo: "417501", nombre: "Devoluciones", valor: "-100.00" }],
      centros: [{ codigo: "0010", nombre: "Almacén 10", valor: "900.00" }],
    });
    expect(r.sinDeclaracion).toEqual([{ llave: "SABANETA", nombre: "Sabaneta", enCatalogo: false, valor: "70.00" }]);
    expect(r.sinUbicar).toEqual([{ codigo: "0099", nombre: "Nuevo", valor: "30.00" }]);
  });

  it("lo que no trae ciudad ni centro va aparte, por cuenta: asignar los centros no lo ubica", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Bimestral")],
      declaraciones: [declaracion(NEIVA, 2, "100.00")],
      ubicaciones: [{ tipo: "centro", llave: "0010", municipioId: NEIVA.id, municipio: null }],
      auxiliar: [
        ingreso("100.00", { centro: "0010" }),
        ingreso("40.00", { cuenta: "421005", nombreCuenta: "Rendimientos" }),
        ingreso("-15.00", { cuenta: "421005", nombreCuenta: "Rendimientos" }),
        ingreso("60.00", { cuenta: "413524", nombreCuenta: "Ventas en línea" }),
      ],
    });
    expect(r.sinUbicar).toEqual([]);
    expect(r.sinCentro).toEqual([{ codigo: "413524", nombre: "Ventas en línea", valor: "60.00" }, { codigo: "421005", nombre: "Rendimientos", valor: "25.00" }]);
    expect(r.totales).toMatchObject({ porMunicipios: "0.00", sinUbicar: "0.00", sinCentro: "85.00", diferencia: "85.00" });
  });

  it("la ciudad escrita de otra forma se lleva al municipio asignado", () => {
    const base = { municipios: [delCargue(ITAGUI, "Bimestral")], declaraciones: [declaracion(ITAGUI, 2, "10.00")], auxiliar: [ingreso("10.00", { municipio: "ITAG. ANT" })] };
    expect(conciliar(base).sinDeclaracion[0]).toMatchObject({ nombre: "ITAG. ANT", enCatalogo: false });
    const r = conciliar({ ...base, ubicaciones: [{ tipo: "municipio", llave: "ITAG ANT", municipioId: ITAGUI.id, municipio: null }] });
    expect(r.filas[0]!.estado).toBe("cuadra");
    expect(r.sinDeclaracion).toEqual([]);
  });

  it("con el bimestre abierto, el mes suelto va aparte y lo posterior al corte no entra", () => {
    const r = conciliar({
      mesCorte: 3,
      municipios: [delCargue(CARTAGENA, "Bimestral"), delCargue(NEIVA, "Mensual")],
      declaraciones: [declaracion(CARTAGENA, 2, "20.00"), declaracion(NEIVA, 1, "1.00"), declaracion(NEIVA, 2, "1.00"), declaracion(NEIVA, 3, "1.00")],
      auxiliar: [1, 2, 3, 4].flatMap((mes) => [ingreso("10.00", { municipio: "Cartagena", mes }), ingreso("1.00", { municipio: "Neiva", mes })]),
    });
    expect(r.filas.find((f) => f.municipioId === CARTAGENA.id)).toMatchObject({ mesHasta: 2, auxiliar: "20.00", posterior: "10.00", estado: "cuadra" });
    expect(r.filas.find((f) => f.municipioId === NEIVA.id)).toMatchObject({ mesHasta: 3, auxiliar: "3.00", posterior: null, estado: "cuadra" });
    expect(r.totales).toMatchObject({ auxiliar: "33.00", declarado: "23.00", diferencia: "10.00", posterior: "10.00" });
  });

  it("una cuenta excluida no entra en ningún municipio, pero sigue en el total del auxiliar", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Bimestral")],
      declaraciones: [declaracion(NEIVA, 2, "100.00")],
      excluidas: ["421005"],
      auxiliar: [
        ingreso("100.00", { municipio: "Neiva" }),
        ingreso("7000.00", { cuenta: "421005", nombreCuenta: "Rendimientos", municipio: "Neiva" }),
        ingreso("3000.00", { cuenta: "421005", nombreCuenta: "Rendimientos" }),
      ],
    });
    expect(r.filas[0]).toMatchObject({ estado: "cuadra", auxiliar: "100.00", excluido: "7000.00", cuentas: [{ codigo: "413501", nombre: "Ventas", valor: "100.00" }] });
    expect(r.sinCentro).toEqual([]);
    expect(r.cuentas).toEqual([{ codigo: "413501", nombre: "Ventas", valor: "100.00" }, { codigo: "421005", nombre: "Rendimientos", valor: "10000.00" }]);
    expect(r.totales).toMatchObject({ auxiliar: "10100.00", excluido: "10000.00", porMunicipios: "0.00", diferencia: "10000.00" });
  });

  it("las marcas explican la diferencia cuando lo que falta queda por debajo del umbral", () => {
    const base = { municipios: [delCargue(NEIVA, "Bimestral")], declaraciones: [declaracion(NEIVA, 2, "100000.00")], auxiliar: [ingreso("160000.50", { municipio: "Neiva" })] };
    const insuficiente = conciliar({ ...base, marcas: [marca(1, NEIVA, 50_000)] });
    expect(insuficiente.filas[0]).toMatchObject({ estado: "por_explicar", diferencia: "60000.50", marcas: { explicado: 50_000, porExplicar: 10_000.5, explicada: false } });
    expect(municipiosPorExplicarIca(insuficiente)).toBe(1);
    const cubierta = conciliar({ ...base, marcas: [marca(2, NEIVA, 9_000), marca(1, NEIVA, 50_000)] });
    expect(cubierta.filas[0]).toMatchObject({ estado: "explicada", marcas: { porExplicar: 1_000.5, explicada: true } });
    expect(cubierta.filas[0]!.marcas.marcas.map((m) => m.numero)).toEqual([1, 2]);
    expect(municipiosPorExplicarIca(cubierta)).toBe(0);
  });

  it("una marca explica también otro municipio y lo declarado sin ingresos en el auxiliar", () => {
    const compartida = marca(1, NEIVA, 5_000, { compartidaEn: [{ clave: claveMunicipioIca(CARTAGENA.id), monto: -5_000, diferencia: -5_000 }] });
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Bimestral"), delCargue(CARTAGENA, "Bimestral")],
      declaraciones: [declaracion(NEIVA, 2, "1000.00"), declaracion(CARTAGENA, 2, "5000.00")],
      auxiliar: [ingreso("6000.00", { municipio: "Neiva" })],
      marcas: [compartida],
    });
    expect(r.filas.map((f) => f.estado)).toEqual(["explicada", "explicada"]);
  });

  it("sin diferencia que comparar, las marcas se conservan sin pedir nada; las de un municipio retirado salen aparte", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Bimestral"), { ...delCargue(ITAGUI, "Bimestral"), estado: "retirado" }],
      declaraciones: [declaracion(NEIVA, 2, "1000.00", "por_confirmar")],
      auxiliar: [ingreso("9000.00", { municipio: "Neiva" })],
      marcas: [marca(1, NEIVA, 8_000), marca(2, ITAGUI, 3_000)],
    });
    expect(r.filas).toHaveLength(1);
    expect(r.filas[0]).toMatchObject({ estado: "por_confirmar", diferencia: null, marcas: { porExplicar: 0, explicada: true } });
    expect(r.marcasSinFila).toMatchObject([{ municipioId: ITAGUI.id, marcas: [{ numero: 2 }] }]);
  });

  it("las seis partes suman la diferencia total", () => {
    const r = conciliar({
      mesCorte: 3,
      municipios: [delCargue(CARTAGENA, "Bimestral"), delCargue(NEIVA, "Mensual")],
      declaraciones: [declaracion(CARTAGENA, 2, "1234.56"), declaracion(NEIVA, 1, "50.00", "por_confirmar")],
      auxiliar: [ingreso("2000.10", { municipio: "Cartagena", mes: 1 }), ingreso("7.07", { municipio: "Cartagena", mes: 3 }), ingreso("80.00", { municipio: "Neiva", mes: 1 }), ingreso("300.00", { municipio: "Sabaneta", mes: 2 }), ingreso("11.11", { centro: "X", mes: 2 }), ingreso("3.03", { mes: 2 }), ingreso("0.09", { cuenta: "421005", mes: 3 })],
      excluidas: ["421005"],
    });
    const t = r.totales;
    const suma = [t.porMunicipios, t.excluido, t.sinDeclaracion, t.sinUbicar, t.sinCentro, t.posterior].reduce((a, v) => a + Math.round(Number(v) * 100), 0);
    expect(suma).toBe(Math.round(Number(t.diferencia) * 100));
    expect(t).toMatchObject({ declarado: "1234.56", auxiliar: "2401.40", excluido: "0.09", sinDeclaracion: "300.00", sinUbicar: "11.11", sinCentro: "3.03", posterior: "7.07" });
  });
});

describe("la base gravable calculada con la tarifa", () => {
  it("se compara como cualquier base y las notas del municipio dicen de qué períodos es aproximada", () => {
    const r = conciliar({
      municipios: [delCargue(NEIVA, "Mensual")],
      // Enero trae la base; la de febrero no viene en el formulario y se calculó (2.100.000 ÷ 4,2 por mil).
      declaraciones: [declaracion(NEIVA, 1, "100000000.00"), { ...declaracion(NEIVA, 2, "500000000.00"), baseCalculada: true }],
      auxiliar: [ingreso("100000000.00", { municipio: "Neiva", mes: 1 }), ingreso("500100000.00", { municipio: "Neiva", mes: 2 })],
    });
    const fila = r.filas[0]!;
    expect(fila).toMatchObject({ declarado: "600000000.00", diferencia: "100000.00", estado: "por_explicar", pendientes: [], baseCalculada: ["Febrero"] });
    expect(notasMunicipioIca(fila, [], 2)).toEqual(["La base de febrero se calculó con la tarifa (el formulario no la trae): es aproximada, porque el impuesto viene redondeado"]);
    // Sin ninguna calculada, no hay nota.
    const sin = conciliar({ municipios: [delCargue(NEIVA, "Mensual")], declaraciones: [declaracion(NEIVA, 1, "1.00"), declaracion(NEIVA, 2, "1.00")], auxiliar: [] });
    expect(sin.filas[0]!.baseCalculada).toEqual([]);
  });
});

describe("centrosDelAuxiliarIca", () => {
  it("lista los centros sin ciudad, de mayor a menor, con su municipio o el propuesto", () => {
    const centros = centrosDelAuxiliarIca(
      [ingreso("10.00", { centro: "A", nombreCentro: "Tienda Neiva" }), ingreso("50.00", { centro: "B" }), ingreso("5.00", { centro: "A" }), ingreso("99.00", { centro: "C", municipio: "Cartagena" })],
      [{ tipo: "centro", llave: "B", municipioId: CARTAGENA.id, municipio: null }],
      CATALOGO,
    );
    expect(centros).toEqual([
      { centro: "B", nombre: null, valor: "50.00", municipioId: CARTAGENA.id, municipio: null, sugeridoId: null },
      { centro: "A", nombre: "Tienda Neiva", valor: "15.00", municipioId: null, municipio: null, sugeridoId: NEIVA.id },
    ]);
  });
});

describe("archivosSinSepararIca", () => {
  it("avisa del archivo sin fecha que llega más allá de lo declarado", () => {
    const archivo = (mesDesde: number, mesHasta: number, conFecha: boolean) => ({ mesDesde, mesHasta, conFecha });
    expect(archivosSinSepararIca([archivo(1, 9, false), archivo(1, 9, true), archivo(1, 8, false)], 8)).toEqual([archivo(1, 9, false)]);
  });
});
