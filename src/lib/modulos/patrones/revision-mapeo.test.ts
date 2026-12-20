import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import {
  FILAS_MAXIMAS_PRUEBA,
  MENSAJE_ENCABEZADO_POBRE,
  MENSAJE_SIN_FILAS,
  MENSAJE_TIPO_FORMATO,
  revisarMapeoMuestra,
} from "./revision-mapeo";

const INV = descriptorModulo("INV")!;
const ING = descriptorModulo("ING")!;
const NOM = descriptorModulo("NOM")!;
const CXP = descriptorModulo("CXP")!;

const HOJA: GridHoja = {
  nombre: "Inventario",
  filas: [
    ["Tipo", "Referencia", "Cantidad", "Valor total"],
    ["MP", "A-1", 3, 300],
    ["PT", "B-2", 1, 150],
  ],
};
const SPEC: SpecModulo = {
  hoja: "Inventario",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { tipo: 1, referencia: 2, cantidad: 3, valorTotal: 4 },
};

const revisar = (spec: Partial<SpecModulo> = {}, hojas: GridHoja[] = [HOJA], descriptor = INV) =>
  revisarMapeoMuestra(descriptor, hojas, { ...SPEC, ...spec }, { exigirTipoFormato: true });

describe("revisarMapeoMuestra", () => {
  const estructurada: SpecModulo = {
    hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2, columnas: {}, clasificadorModo: "global",
    lecturaEstructurada: {
      version: 1, registro: { ancla: { columna: 1, operador: "empieza", texto: "Item:" }, maxFilas: 1 },
      campos: [
        { rol: "referencia", fuente: { columna: 1, desplazamientoFila: 0, selector: { tipo: "etiqueta", inicio: "Item:", fin: "Costo:" } } },
        { rol: "valorTotal", fuente: { columna: 1, desplazamientoFila: 0, selector: { tipo: "etiqueta", inicio: "Costo:" } } },
      ],
    },
  };
  const revisarEstructurada = (filas: GridHoja["filas"], spec = estructurada) => revisarMapeoMuestra(
    INV, [{ nombre: "Inventario", filas: [["Detalle"], ...filas] }], spec, { exigirTipoFormato: true },
  );

  it("admite un rótulo únicamente con reglas estructuradas válidas y una muestra completa", () => {
    expect(revisarEstructurada([["Item:A · Costo:100"]]).impedimentos).toEqual([]);
    const sinRotulo = revisarMapeoMuestra(INV, [{ nombre: "Inventario", filas: [[null], ["Item:A · Costo:100"]] }], estructurada, { exigirTipoFormato: true });
    expect(sinRotulo.impedimentos).toContain(MENSAJE_ENCABEZADO_POBRE);
  });

  it("bloquea aprobar contenido sin interpretar aunque haya movimientos válidos", () => {
    const revision = revisarEstructurada([["Item:A · Costo:100"], ["Ajuste fuera del formato: 50"]]);
    expect(revision.lectura?.filas.some((fila) => fila.tipoFila === "movimiento")).toBe(true);
    expect(revision.impedimentos.join(" ")).toContain("Contenido sin interpretar");
  });

  it("no aprueba registros que el motor terminó interpretando como totales", () => {
    const revision = revisarEstructurada([["Item:A · Costo:100"], ["Item:Total general · Costo:100"]]);
    expect(revision.lectura?.filas.some((fila) => fila.tipoFila === "movimiento")).toBe(true);
    expect(revision.impedimentos.join(" ")).toContain("no produjo un movimiento");
  });

  it("bloquea bloques incompletos y valores ilegibles de una muestra estructurada", () => {
    const bloques = structuredClone(estructurada);
    bloques.lecturaEstructurada!.registro.maxFilas = 2;
    bloques.lecturaEstructurada!.campos[1].fuente.desplazamientoFila = 1;
    expect(revisarEstructurada([["Item:A · Costo:100"], ["Item:B · Costo:200"]], bloques).impedimentos.join(" ")).toContain("otro bloque");
    expect(revisarEstructurada([["Item:A · Costo:100"], ["Item:B · Costo:ilegible"]]).impedimentos.join(" ")).toContain("ilegible");
  });

  it("exige resolver tipos ambiguos antes de aprobar para todos los clientes", () => {
    const sinTipo = structuredClone(estructurada);
    sinTipo.clasificadorModo = "columna";
    sinTipo.lecturaEstructurada!.campos[0].fuente.selector = { tipo: "etiqueta", inicio: "Item:", fin: "Tipo:" };
    sinTipo.lecturaEstructurada!.campos.push({ rol: "tipo", fuente: { columna: 1, desplazamientoFila: 0, selector: { tipo: "etiqueta", inicio: "Tipo:", fin: "Costo:" } } });
    expect(revisarEstructurada([["Item:A · Tipo: · Costo:100"]], sinTipo).impedimentos.join(" ")).toContain("sin tipo");
  });

  it("con un mapeo bueno no pone impedimentos y devuelve la lectura de la muestra", () => {
    const r = revisar();

    expect(r.impedimentos).toEqual([]);
    expect(r.hoja?.nombre).toBe("Inventario");
    expect(r.encabezado).toEqual(["Tipo", "Referencia", "Cantidad", "Valor total"]);
    expect(r.lectura?.filas.filter((f) => f.tipoFila === "movimiento")).toHaveLength(2);
    expect(r.spec.columnas).toMatchObject({ tipo: 1, valorTotal: 4 });
  });

  it("no transforma cuando el spec no valida: una lectura así no diría nada", () => {
    const sinValor = revisar({ columnas: { tipo: 1 } });
    expect(sinValor.impedimentos).toEqual(["Falta la columna obligatoria «Valor total»."]);
    expect(sinValor.lectura).toBeNull();
    expect(sinValor.hoja).toBeNull();

    const otraHoja = revisar({ hoja: "Resumen" });
    expect(otraHoja.impedimentos).toEqual(["La muestra no tiene la hoja «Resumen»."]);
    expect(otraHoja.lectura).toBeNull();
  });

  it("el tipo de formato de Cartera y CxP solo se exige cuando se pide", () => {
    const hoja: GridHoja = {
      nombre: "CxP",
      filas: [
        ["NIT", "Proveedor", "Documento", "Saldo"],
        ["900123456", "ACME", "FV-1", 500],
      ],
    };
    const spec: SpecModulo = {
      hoja: "CxP",
      filaEncabezado: 1,
      primeraFilaDatos: 2,
      columnas: { nit: 1, nombre: 2, documento: 3, total: 4 },
      clasificadorModo: "global",
    };

    expect(revisarMapeoMuestra(CXP, [hoja], spec, { exigirTipoFormato: true }).impedimentos)
      .toEqual([MENSAJE_TIPO_FORMATO]);
    expect(revisarMapeoMuestra(CXP, [hoja], spec, { exigirTipoFormato: false }).impedimentos).toEqual([]);
    expect(revisarMapeoMuestra(CXP, [hoja], { ...spec, tipoFormato: "documento" }, { exigirTipoFormato: true }).impedimentos)
      .toEqual([]);
  });

  it("al armar el mapeo de Cartera y CxP el agrupador es obligatorio: su columna o «Un único clasificador»", () => {
    const hoja: GridHoja = { nombre: "CxP", filas: [["NIT", "Proveedor", "Documento", "Saldo"], ["900123456", "ACME", "FV-1", 500]] };
    const spec: SpecModulo = { hoja: "CxP", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { nit: 1, nombre: 2, documento: 3, total: 4 }, tipoFormato: "documento" };
    expect(revisarMapeoMuestra(CXP, [hoja], spec, { exigirTipoFormato: true }).impedimentos[0]).toContain("«Un único clasificador para todo el archivo»");
    // Una versión ya guardada (subir su muestra) no lo exige.
    expect(revisarMapeoMuestra(CXP, [hoja], spec, { exigirTipoFormato: false }).impedimentos).toEqual([]);
    expect(revisarMapeoMuestra(CXP, [hoja], { ...spec, clasificadorModo: "global" }, { exigirTipoFormato: true }).impedimentos).toEqual([]);
  });

  it("el encabezado sin rótulos suficientes impide guardar, pero la lectura se devuelve igual", () => {
    const hoja: GridHoja = {
      nombre: "Inventario",
      filas: [
        ["Tipo", "", "", ""],
        ["MP", "A-1", 3, 300],
      ],
    };
    const r = revisar({}, [hoja]);

    expect(r.impedimentos).toEqual([MENSAJE_ENCABEZADO_POBRE]);
    expect(r.lectura?.filas).toHaveLength(1);
  });

  it("avisa que el mapeo no produce ninguna fila sin perder la hoja ni el encabezado", () => {
    const r = revisar({ primeraFilaDatos: 9 });

    expect(r.impedimentos).toEqual([MENSAJE_SIN_FILAS]);
    expect(r.lectura?.filas.some((f) => f.tipoFila === "movimiento")).toBe(false);
    expect(r.encabezado).toEqual(["Tipo", "Referencia", "Cantidad", "Valor total"]);
  });

  it("con tope de filas lee solo el principio del archivo y lo dice", () => {
    const filas: (string | number)[][] = [["Tipo", "Referencia", "Cantidad", "Valor total"]];
    for (let i = 0; i < 50; i++) filas.push(["MP", `A-${i}`, 1, 100]);
    const hoja: GridHoja = { nombre: "Inventario", filas };

    const completa = revisarMapeoMuestra(INV, [hoja], SPEC, { exigirTipoFormato: true });
    expect(completa.lectura?.filas).toHaveLength(50);
    expect(completa.recorte).toBeNull();

    const topeada = revisarMapeoMuestra(INV, [hoja], SPEC, { exigirTipoFormato: true, maxFilasDatos: 10 });
    expect(topeada.lectura?.filas).toHaveLength(10);
    expect(topeada.recorte).toEqual({ filasLeidas: 10, filasArchivo: 51 });
    // El encabezado que se guardaría no cambia: el corte empieza después de la primera fila de datos.
    expect(topeada.encabezado).toEqual(completa.encabezado);
    expect(topeada.impedimentos).toEqual([]);

    // Un tope mayor que el archivo no recorta nada.
    expect(revisarMapeoMuestra(INV, [hoja], SPEC, { exigirTipoFormato: true, maxFilasDatos: FILAS_MAXIMAS_PRUEBA }).recorte).toBeNull();
  });

  it("el asiento contable de la nómina se guarda solo confirmado; una versión que ya funcionaba no lo pide", () => {
    const hoja: GridHoja = {
      nombre: "Interfaz",
      filas: [
        ["Cuenta", "Cédula", "Concepto", "Fecha", "Débito", "Crédito"],
        ...Array.from({ length: 8 }, (_, i) => [i % 2 ? "250505" : "510506", String(43100200 + i), i % 2 ? "POR PAGAR" : "SUELDO", "2025-12-30", i % 2 ? 0 : 900000, i % 2 ? 900000 : 0]),
      ],
    };
    const spec: SpecModulo = { hoja: "Interfaz", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { cuenta: 1, cedula: 2, concepto: 3, fecha: 4, debito: 5, credito: 6 } };
    const impedimentos = (s: SpecModulo, exigirAgrupador?: boolean) =>
      revisarMapeoMuestra(NOM, [hoja], s, { exigirTipoFormato: true, ...(exigirAgrupador == null ? {} : { exigirAgrupador }) }).impedimentos.filter((i) => i.includes("asiento"));
    expect(impedimentos(spec)).toHaveLength(1);
    expect(impedimentos({ ...spec, asientoConfirmado: true })).toEqual([]);
    expect(impedimentos(spec, false)).toEqual([]);
    // La confirmación es del formato: queda en la versión.
    expect(revisarMapeoMuestra(NOM, [hoja], { ...spec, asientoConfirmado: true }, { exigirTipoFormato: true }).spec.asientoConfirmado).toBe(true);
  });

  it("Ingresos acepta una columna de total como valor, pero solo con la confirmación del IVA", () => {
    const hoja: GridHoja = {
      nombre: "Ventas",
      filas: [
        ["Concepto", "Total sin Descuento"],
        ["Servicios", 100000],
      ],
    };
    const spec: SpecModulo = { hoja: "Ventas", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { concepto: 1, valor: 2 } };

    const sinConfirmar = revisarMapeoMuestra(ING, [hoja], spec, { exigirTipoFormato: true });
    expect(sinConfirmar.impedimentos).toEqual(["Confirma que «Total sin Descuento» excluye el IVA: es una columna de total."]);
    expect(sinConfirmar.lectura?.filas).toHaveLength(1);

    const confirmado = revisarMapeoMuestra(ING, [hoja], { ...spec, valorSinImpuestosConfirmado: "total sin descuento" }, { exigirTipoFormato: true });
    expect(confirmado.impedimentos).toEqual([]);
    expect(confirmado.spec.valorSinImpuestosConfirmado).toBe("total sin descuento");
  });
});
