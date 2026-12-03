import { describe, expect, it } from "vitest";
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { descriptorModulo } from "../descriptores";
import { coincidenciasPorVersion, mejorVersion, motivoPropuesta, versionesAplicables, type VersionCandidata } from "./mejor-version";
import { versionesCoincidentes } from "./versiones-coincidentes";

const INV = descriptorModulo("INV")!;
const columnas = (mapa: Record<string, number>) => Object.fromEntries(INV.columnas.map((rol) => [rol.nombre, mapa[rol.nombre] ?? 0]));

const version = (datos: Partial<VersionCandidata> & { id: number }): VersionCandidata => ({
  version: 1,
  estado: "aprobada",
  clienteOrigenId: null,
  hoja: "Inventario",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  encabezado: ["Tipo", "Referencia", "Cantidad", "Valor total"],
  spec: { hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2, columnas: columnas({ tipo: 1, referencia: 2, cantidad: 3, valorTotal: 4 }) },
  ...datos,
});

const hoja = (nombre: string, filas: (string | number | null)[][], extra: Partial<GridHoja> = {}): GridHoja => ({ nombre, filas, ...extra });

describe("mejorVersion", () => {
  it("solo ofrece la local a su cliente y la prefiere en empate con la global", () => {
    const local = version({ id: 2, estado: "validada_cliente", clienteOrigenId: 5 });
    const global = version({ id: 1, version: 10 });
    expect(versionesAplicables([local, global], 6)).toEqual([global]);
    const libro = [hoja("Inventario", [["Tipo", "Referencia", "Cantidad", "Valor total"]])];
    expect(mejorVersion(INV, libro, versionesAplicables([global, local], 5))?.version.id).toBe(2);
  });
  it("encuentra el encabezado debajo de las filas de título y metadatos", () => {
    const libro = [
      hoja("Hoja1", [
        ["COMERCIALIZADORA S.A.S."],
        ["Fecha de corte:", "31/12/2025"],
        ["Tipo", "Referencia", "Cantidad", "Valor total"],
        ["MP", "A-1", 3, 300],
      ]),
    ];
    const r = mejorVersion(INV, libro, [version({ id: 1 })]);
    expect(r).toMatchObject({ hoja: "Hoja1", filaEncabezado: 3 });
    expect(r?.coincidencia.porcentaje).toBe(100);
  });

  it("no busca en hojas ocultas salvo que el usuario la elija", () => {
    const libro = [
      hoja("Resumen", [["Cliente", "Total"], ["X", 1]]),
      hoja("Auxiliar", [["Tipo", "Referencia", "Cantidad", "Valor total"]], { oculta: true }),
    ];
    expect(mejorVersion(INV, libro, [version({ id: 1 })])?.coincidencia.elegible).toBe(false);
    expect(mejorVersion(INV, libro, [version({ id: 1 })], { hojaElegida: "Auxiliar" })).toMatchObject({ hoja: "Auxiliar", filaEncabezado: 1 });
  });

  it("en empate prefiere la aprobada y luego la versión más nueva", () => {
    const libro = [hoja("Inventario", [["Tipo", "Referencia", "Cantidad", "Valor total"]])];
    const pendienteNueva = version({ id: 2, version: 3, estado: "pendiente", clienteOrigenId: 5 });
    const aprobadaVieja = version({ id: 1, version: 1 });
    const aprobadaNueva = version({ id: 3, version: 2 });
    expect(mejorVersion(INV, libro, [pendienteNueva, aprobadaVieja])?.version.id).toBe(1);
    expect(mejorVersion(INV, libro, [aprobadaVieja, aprobadaNueva])?.version.id).toBe(3);
  });

  it("devuelve la mejor aunque no alcance el umbral, para explicar la parada", () => {
    const libro = [hoja("Hoja1", [["Nit", "Nombre", "Saldo"]])];
    const r = mejorVersion(INV, libro, [version({ id: 1 })]);
    expect(r?.coincidencia.elegible).toBe(false);
    expect(r?.coincidencia.faltantesRequeridos).toEqual(["Tipo de inventario", "Valor total"]);
  });

  it("una versión que sirve gana a otra con más % a la que le falta una columna obligatoria", () => {
    const extras = ["Bodega", "Lote", "Ubicación", "Marca", "Línea", "Grupo", "Color", "Talla", "Unidad", "Proveedor", "Estado", "Fecha"];
    // v1: el archivo trae todo menos «Valor total» → 90 % (18 de 20) pero no elegible.
    const sinTotal = version({
      id: 1,
      version: 1,
      encabezado: ["Tipo", "Referencia", "Cantidad", ...extras, "Valor total"],
      spec: { hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2, columnas: columnas({ tipo: 1, referencia: 2, cantidad: 3, valorTotal: 16 }) },
    });
    // v2: lee «Costo» como valor y el archivo lo trae → 86 % (6 de 7), elegible.
    const conCosto = version({
      id: 2,
      version: 2,
      encabezado: ["Tipo", "Referencia", "Costo", "Serie"],
      spec: { hoja: "Inventario", filaEncabezado: 1, primeraFilaDatos: 2, columnas: columnas({ tipo: 1, referencia: 2, valorTotal: 3 }) },
    });
    const libro = [hoja("Inventario", [["Tipo", "Referencia", "Cantidad", ...extras, "Costo"]])];
    expect(mejorVersion(INV, libro, [sinTotal])?.coincidencia).toMatchObject({ porcentaje: 90, elegible: false });
    const r = mejorVersion(INV, libro, [sinTotal, conCosto]);
    expect(r?.version.id).toBe(2);
    expect(r?.coincidencia).toMatchObject({ porcentaje: 86, elegible: true });
  });

  it("sin versiones no hay candidata", () => {
    expect(mejorVersion(INV, [hoja("H", [["Tipo", "Valor total"]])], [])).toBeNull();
  });
});

describe("mejorVersion · Cartera con un formato por edades y otro por documento", () => {
  const CAR = descriptorModulo("CAR")!;
  const columnasCar = (mapa: Record<string, number>) => Object.fromEntries(CAR.columnas.map((rol) => [rol.nombre, mapa[rol.nombre] ?? 0]));
  const edades = (desde: number) => [
    { columna: desde, etiqueta: "Corriente", clase: "corriente" as const },
    { columna: desde + 1, etiqueta: "De 1 a 30", clase: "vencido" as const },
    { columna: desde + 2, etiqueta: "De 31 a 60", clase: "vencido" as const },
  ];
  const ENC_EDADES = ["NIT", "Nombre", "Corriente", "De 1 a 30", "De 31 a 60", "Total"];
  const ENC_DOCUMENTO = ["NIT", "Nombre", "Documento", "Fecha", "Vencimiento", "Corriente", "De 1 a 30", "De 31 a 60", "Total"];
  const porEdades: VersionCandidata = {
    id: 20, version: 2, estado: "aprobada", clienteOrigenId: null, hoja: "Cartera", filaEncabezado: 1, primeraFilaDatos: 2,
    encabezado: ENC_EDADES,
    spec: {
      hoja: "Cartera", filaEncabezado: 1, primeraFilaDatos: 2, tipoFormato: "edades",
      columnas: columnasCar({ nit: 1, nombre: 2, total: 6 }), familias: { edades: edades(3) },
    },
  };
  const porDocumento: VersionCandidata = {
    id: 10, version: 1, estado: "aprobada", clienteOrigenId: null, hoja: "Cartera", filaEncabezado: 1, primeraFilaDatos: 2,
    encabezado: ENC_DOCUMENTO,
    spec: {
      hoja: "Cartera", filaEncabezado: 1, primeraFilaDatos: 2, tipoFormato: "documento_edades",
      columnas: columnasCar({ nit: 1, nombre: 2, documento: 3, fecha: 4, vencimiento: 5, total: 9 }), familias: { edades: edades(6) },
    },
  };

  it("un archivo por documento se lee con la versión por documento aunque la de edades sea más nueva", () => {
    const libro = [hoja("Cartera", [ENC_DOCUMENTO, ["900", "ACME", "F-1", "2025-11-01", "2025-12-01", 0, 10, 0, 10]])];
    // Las dos coinciden al 100 %: los rótulos del formato por edades están todos en el detallado.
    expect(mejorVersion(CAR, libro, [porEdades])?.coincidencia).toMatchObject({ porcentaje: 100, elegible: true });
    expect(mejorVersion(CAR, libro, [porEdades, porDocumento])?.version.id).toBe(10);
    expect(mejorVersion(CAR, libro, [porDocumento, porEdades])?.version.id).toBe(10);
  });

  it("un archivo por edades no se lee con la versión por documento", () => {
    const libro = [hoja("Cartera", [ENC_EDADES, ["900", "ACME", 0, 10, 0, 10]])];
    const soloDocumento = mejorVersion(CAR, libro, [porDocumento]);
    expect(soloDocumento?.coincidencia.elegible).toBe(false);
    expect(soloDocumento?.coincidencia.faltantesRequeridos).toContain("Documento / factura");
    expect(mejorVersion(CAR, libro, [porDocumento, porEdades])?.version.id).toBe(20);
  });

  it("con varias que sirven, la carga las ve todas: la propuesta primero, con su motivo", () => {
    const libro = [hoja("Cartera", [ENC_DOCUMENTO, ["900", "ACME", "F-1", "2025-11-01", "2025-12-01", 0, 10, 0, 10]])];
    for (const orden of [[porEdades, porDocumento], [porDocumento, porEdades]]) {
      const todas = coincidenciasPorVersion(CAR, libro, orden);
      // La primera es siempre la que elegiría `mejorVersion`.
      expect(todas.map((u) => u.version.id)).toEqual([10, 20]);
      expect(todas[0].version.id).toBe(mejorVersion(CAR, libro, orden)?.version.id);
    }
    const { versiones, motivo } = versionesCoincidentes(CAR, coincidenciasPorVersion(CAR, libro, [porEdades, { ...porDocumento, nota: " SIESA 8.5 · auxiliar por documento " }]));
    expect(versiones).toMatchObject([
      { versionId: 10, version: 1, porcentaje: 100, propuesta: true, formato: "Por documento y edades", nota: "SIESA 8.5 · auxiliar por documento" },
      { versionId: 20, version: 2, porcentaje: 100, propuesta: false, formato: "Por edades", nota: null },
    ]);
    // Cada una dice en palabras qué lee; Cartera no declara qué trae el archivo.
    expect(versiones[0].resumen[0]).toBe("Cada fila es un documento con su saldo repartido por edades");
    expect(versiones[1].resumen[0]).toBe("Cada fila es un tercero con su saldo repartido por edades");
    expect(versiones[0].contenido).toEqual({ declarado: null, texto: null });
    expect(versiones[0].columnasReconocidas).toBeGreaterThan(versiones[1].columnasReconocidas);
    expect(motivo).toBe("reconoce más columnas del archivo");
  });

  it("solo se ofrecen las versiones con que se puede leer el archivo", () => {
    const libro = [hoja("Cartera", [ENC_EDADES, ["900", "ACME", 0, 10, 0, 10]])];
    const { versiones, motivo } = versionesCoincidentes(CAR, coincidenciasPorVersion(CAR, libro, [porDocumento, porEdades]));
    expect(versiones.map((v) => v.versionId)).toEqual([20]);
    expect(motivo).toBeNull();
  });
});

describe("mejorVersion · Ingresos con una versión por fórmula y otra por columna (HGI, 2/Dic/2026)", () => {
  const ING = descriptorModulo("ING")!;
  const columnasIng = (mapa: Record<string, number>) => Object.fromEntries(ING.columnas.map((rol) => [rol.nombre, mapa[rol.nombre] ?? 0]));
  const rolIng = (etiqueta: RegExp) => ING.columnas.find((rol) => etiqueta.test(rol.etiqueta))!.nombre;
  const [documento, tercero, fecha] = [rolIng(/documento/i), rolIng(/tercero/i), rolIng(/fecha/i)];
  const ingreso = (datos: Partial<VersionCandidata> & Pick<VersionCandidata, "id" | "encabezado" | "spec">): VersionCandidata => ({
    version: datos.id, estado: "aprobada", clienteOrigenId: null, hoja: "X", filaEncabezado: 1, primeraFilaDatos: 2, ...datos,
  });
  const ENC_DEVOLUCIONES = ["Pre.", "Número     Fecha", "", "Cliente", "", "Nombre", "Doc. Ref.", "Subtotal", "Dcto. Prods.", "Impuesto", "Rte. IVA.", "Retención", "Neto"];
  const ENC_NOTAS = ["Pre.", "Número     Fecha", "Fecha", "Cliente", "Nombre", "Doc. Ref.", "Subtotal", "Dcto. Prods.", "Impuesto", "Rte. IVA.", "Retención", "Neto"];
  const base = { hoja: "X", filaEncabezado: 1, primeraFilaDatos: 2, clasificadorModo: "global" as const };
  // Lee cinco columnas (la fórmula, dos); en el archivo de devoluciones le falta «Fecha».
  const notas = ingreso({
    id: 6,
    encabezado: ENC_NOTAS,
    spec: { ...base, columnas: columnasIng({ [documento]: 6, [tercero]: 4, [fecha]: 3 }), valorFormula: [{ columna: 7, signo: "+" }, { columna: 11, signo: "-" }] },
  });
  // Lee cuatro; la de la fecha no tiene rótulo en el archivo, así que no cuenta.
  const devoluciones = ingreso({
    id: 8,
    encabezado: ENC_DEVOLUCIONES,
    spec: { ...base, columnas: columnasIng({ [documento]: 7, [tercero]: 4, [fecha]: 3, [ING.valor]: 13 }) },
  });
  const fila = (encabezado: string[]) => encabezado.map((celda) => celda || null);

  it("si reconocen las mismas columnas se propone la de mayor coincidencia, aunque la otra lea más", () => {
    const libro = [hoja("DVM", [fila(ENC_DEVOLUCIONES)])];
    for (const orden of [[notas, devoluciones], [devoluciones, notas]]) {
      expect(mejorVersion(ING, libro, orden)?.version.id).toBe(8);
      const { versiones, motivo } = versionesCoincidentes(ING, coincidenciasPorVersion(ING, libro, orden));
      expect(versiones).toMatchObject([
        { version: 8, porcentaje: 100, columnasReconocidas: 11, propuesta: true },
        { version: 6, porcentaje: 88, columnasReconocidas: 11, propuesta: false },
      ]);
      expect(motivo).toBe("tiene mayor coincidencia");
    }
  });

  it("el archivo de notas crédito se sigue leyendo con la suya: reconoce una columna más", () => {
    const libro = [hoja("NCM", [fila(ENC_NOTAS)])];
    for (const orden of [[notas, devoluciones], [devoluciones, notas]]) {
      expect(mejorVersion(ING, libro, orden)?.version.id).toBe(6);
    }
  });

  it("mismas columnas y misma coincidencia: se propone la que lee más", () => {
    const soloNeto = ingreso({ id: 9, encabezado: ENC_NOTAS, spec: { ...base, columnas: columnasIng({ [documento]: 6, [ING.valor]: 12 }) } });
    const libro = [hoja("NCM", [fila(ENC_NOTAS)])];
    const { versiones, motivo } = versionesCoincidentes(ING, coincidenciasPorVersion(ING, libro, [soloNeto, notas]));
    expect(versiones.map((v) => [v.version, v.porcentaje])).toEqual([[6, 100], [9, 100]]);
    expect(motivo).toBe("lee más columnas del archivo");
  });
});

describe("motivoPropuesta", () => {
  const libro = [hoja("Inventario", [["Tipo", "Referencia", "Cantidad", "Valor total"]])];
  it("en empate de columnas y coincidencia, dice si es la del cliente, la aprobada o la más reciente", () => {
    const delCliente = coincidenciasPorVersion(INV, libro, [version({ id: 2, estado: "validada_cliente", clienteOrigenId: 5 }), version({ id: 1, version: 10 })]);
    expect(motivoPropuesta(delCliente[0], delCliente[1])).toBe("es la versión de este cliente");
    const nuevas = coincidenciasPorVersion(INV, libro, [version({ id: 1, version: 1 }), version({ id: 3, version: 2 })]);
    expect(nuevas[0].version.id).toBe(3);
    expect(motivoPropuesta(nuevas[0], nuevas[1])).toBe("es la más reciente");
  });
});

describe("versionesAplicables", () => {
  it("las pendientes solo sirven al cliente del que salieron", () => {
    const todas = [
      { id: 1, estado: "aprobada", clienteOrigenId: null },
      { id: 2, estado: "pendiente", clienteOrigenId: 7 },
      { id: 3, estado: "pendiente", clienteOrigenId: null },
      { id: 4, estado: "inactiva", clienteOrigenId: 7 },
    ];
    expect(versionesAplicables(todas, 7).map((v) => v.id)).toEqual([1, 2]);
    expect(versionesAplicables(todas, 8).map((v) => v.id)).toEqual([1]);
  });
});
