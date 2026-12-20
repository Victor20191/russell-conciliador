import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorizePermiso: vi.fn(),
  logAudit: vi.fn(),
  ingerir: vi.fn(),
  subirObjeto: vi.fn(),
  eliminarObjeto: vi.fn(),
  obtenerObjeto: vi.fn(),
  erpFindUnique: vi.fn(),
  versionFindUnique: vi.fn(),
  versionUpdateMany: vi.fn(),
  versionDeleteMany: vi.fn(),
  clienteFindUnique: vi.fn(),
  usoVersionParaEditar: vi.fn(),
  tx: {
    versionPatronArchivoModulo: { findMany: vi.fn(), create: vi.fn() },
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ authorizePermiso: mocks.authorizePermiso }));
// «Quién la usa» consulta la cartera de quien mira; estas pruebas no la necesitan.
vi.mock("@/lib/rbac/contexto", () => ({ alcanceLecturaUsuario: vi.fn(async () => ({ todos: true })) }));
vi.mock("@/lib/modulos/patrones/edicion-version-servidor", () => ({ carguesDeVersion: vi.fn(async () => []), usoVersionParaEditar: mocks.usoVersionParaEditar }));
// El balance del cliente tiene su propia prueba (patrones-modulo-balance.test.ts).
vi.mock("@/lib/modulos/patrones/comparacion-balance-servidor", () => ({ compararTotalConBalance: vi.fn() }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: vi.fn(async () => ({ id: 1, name: "Admin" })) }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/errores", () => ({ mensajeErrorBD: (_c: string, e: unknown) => String(e), registrarError: vi.fn() }));
vi.mock("@/lib/concurrency", () => ({
  tomarCandadoTransaccion: vi.fn(),
  transaccionSerializable: async (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx),
}));
vi.mock("@/lib/balance/extraccion/ingesta", () => ({ ingerir: mocks.ingerir }));
vi.mock("@/lib/storage/objetos", () => ({
  almacenamientoDisponible: () => true,
  subirObjeto: mocks.subirObjeto,
  obtenerObjeto: mocks.obtenerObjeto,
  eliminarObjeto: mocks.eliminarObjeto,
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    erp: { findUnique: mocks.erpFindUnique },
    client: { findUnique: mocks.clienteFindUnique },
    versionPatronArchivoModulo: { findUnique: mocks.versionFindUnique, updateMany: mocks.versionUpdateMany, deleteMany: mocks.versionDeleteMany },
  },
}));

import { actualizarVersionPatron, analizarMuestraPatron, asistirMuestraPatronInventario, asignarClienteMuestraVersionPatron, borrarVersionPatron, cambiarEstadoVersionPatron, crearVersionPatron, declararContenidoVersion, declararTipoFormatoVersion, subirMuestraVersionPatron } from "./patrones-modulo";

const HOJA = {
  nombre: "Inventario",
  filas: [
    ["Tipo", "Referencia", "Cantidad", "Valor total"],
    ["MP", "A-1", 3, 300],
    ["PT", "B-2", 1, 150],
  ],
};
const SPEC = {
  hoja: "Inventario",
  filaEncabezado: 1,
  primeraFilaDatos: 2,
  columnas: { tipo: 1, referencia: 2, cantidad: 3, valorTotal: 4 },
};

describe("patrón local confirmado y muestra compartida", () => {
  const version = () => ({ id: 7, version: 2, estado: "validada_cliente", clienteOrigenId: 5, archivoOrigenId: 9,
    moduloCodigo: "INV", specJson: SPEC, encabezadoJson: HOJA.filas[0], actualizadoEn: new Date("2026-10-03T00:00:00Z"),
    muestraClaveObjeto: null, erp: { code: "SIIGO", name: "SIIGO" } });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.versionFindUnique.mockResolvedValue(version());
    mocks.versionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [HOJA] });
    mocks.obtenerObjeto.mockResolvedValue({ cuerpo: new Uint8Array([1, 2, 3]) });
    mocks.clienteFindUnique.mockResolvedValue({ id: 5, name: "KAKARAKA S.A.S." });
  });

  it("no permite editar una estructura usada ni aprobar sin muestra", async () => {
    expect(await actualizarVersionPatron({ id: 7, actualizadoEn: version().actualizadoEn.toISOString(), specJson: JSON.stringify(SPEC) })).toMatchObject({ ok: false });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "aprobada" })).toMatchObject({ ok: false });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });

  it("exige confirmación explícita de muestra compartible y mantiene inmutable el spec", async () => {
    const fd = formulario({ versionId: "7" });
    expect(await subirMuestraVersionPatron(fd)).toMatchObject({ ok: false });
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
    fd.set("muestraCompartible", "1");
    expect(await subirMuestraVersionPatron(fd)).toMatchObject({ ok: true });
    const data = mocks.versionUpdateMany.mock.calls[0][0].data;
    expect(data.muestraClaveObjeto).toContain("/v2/");
    expect(data).toMatchObject({ muestraClienteId: 5, muestraClienteNombre: "KAKARAKA S.A.S." });
    expect(data).not.toHaveProperty("specJson");
    expect(data).not.toHaveProperty("encabezadoJson");
    expect(data).not.toHaveProperty("archivoOrigenId");
  });

  it("«Indicar cliente» solo escribe en una muestra que aún no lo tiene, en cualquier estado, y no toca nada más", async () => {
    // Sin muestra no hay a qué ponerle cliente: se indica al subirla.
    expect(await asignarClienteMuestraVersionPatron(7, 5)).toEqual({ ok: false, message: "La versión no tiene muestra: el cliente se indica al subirla." });
    mocks.versionFindUnique.mockResolvedValue({ ...version(), estado: "aprobada", muestraClaveObjeto: "muestra-global", muestraNombre: "kardex.xlsx", muestraClienteId: null });
    expect(await asignarClienteMuestraVersionPatron(7, 5)).toMatchObject({ ok: true });
    const { where, data } = mocks.versionUpdateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: 7, muestraClienteId: null, muestraClaveObjeto: "muestra-global" });
    expect(data).toEqual({ muestraClienteId: 5, muestraClienteNombre: "KAKARAKA S.A.S." });
    expect(mocks.logAudit.mock.calls[0][0]).toMatchObject({ action: "INDICÓ EL CLIENTE DE LA MUESTRA DEL PATRÓN" });

    mocks.versionUpdateMany.mockClear();
    mocks.versionFindUnique.mockResolvedValue({ ...version(), muestraClaveObjeto: "m", muestraClienteId: 8, muestraClienteNombre: "OTRO S.A.S." });
    expect(await asignarClienteMuestraVersionPatron(7, 5)).toEqual({ ok: false, message: "Ya se indicó de qué cliente es la muestra (OTRO S.A.S.)." });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });

  it("vuelve a probar la muestra compartida al aprobar y rechaza una inválida", async () => {
    mocks.versionFindUnique.mockResolvedValue({ ...version(), muestraClaveObjeto: "muestra-global", muestraNombre: "prueba.xlsx" });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "aprobada" })).toMatchObject({ ok: true });
    expect(mocks.obtenerObjeto).toHaveBeenCalledWith("muestra-global");
    mocks.versionUpdateMany.mockClear();
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [{ nombre: "Otra", filas: [["Nada", "Aquí"]] }] });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "aprobada" })).toMatchObject({ ok: false });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });

  it("impide operar sobre la evidencia de un cliente fuera del alcance", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, message: "Sin alcance" });
    expect(await subirMuestraVersionPatron(formulario({ versionId: "7", muestraCompartible: "1" }))).toEqual({ ok: false, message: "Sin alcance" });
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
  });

  it("reactiva una local sin muestra compartida, pero no convierte una inactiva global en local", async () => {
    mocks.versionFindUnique.mockResolvedValue({ ...version(), estado: "inactiva" });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "validada_cliente" })).toMatchObject({ ok: true });
    mocks.versionUpdateMany.mockClear();
    mocks.versionFindUnique.mockResolvedValue({ ...version(), estado: "inactiva", archivoOrigenId: null });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "validada_cliente" })).toMatchObject({ ok: false });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });
});

function formulario(extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("moduloCodigo", "INV");
  fd.set("erpId", "3");
  fd.set("specJson", JSON.stringify(SPEC));
  fd.set("archivo", new File([new Uint8Array([1, 2, 3])], "kardex.xlsx"));
  fd.set("muestraClienteId", "5");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

describe("patrones de archivo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.erpFindUnique.mockResolvedValue({ id: 3, code: "SIIGO", name: "SIIGO", active: true });
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [HOJA] });
    mocks.subirObjeto.mockResolvedValue(undefined);
    mocks.eliminarObjeto.mockResolvedValue(undefined);
    mocks.tx.versionPatronArchivoModulo.findMany.mockResolvedValue([{ version: 1 }, { version: 3 }]);
    mocks.tx.versionPatronArchivoModulo.create.mockImplementation(async ({ data }: { data: { version: number } }) => ({ id: 40, version: data.version }));
    mocks.clienteFindUnique.mockResolvedValue({ id: 5, name: "KAKARAKA S.A.S." });
  });

  it("crea la versión siguiente con la muestra, el encabezado y el mapeo reutilizable", async () => {
    const r = await crearVersionPatron(formulario({ nota: "Informe de kardex", aprobar: "1" }));

    expect(r).toMatchObject({ ok: true, versionId: 40, version: 4 });
    expect(mocks.authorizePermiso).toHaveBeenCalledWith("perfiles_carga:administrar");
    expect(mocks.subirObjeto.mock.calls[0][0].key).toBe("software/modulos/inv/patrones/siigo/v4/kardex.xlsx");
    const data = mocks.tx.versionPatronArchivoModulo.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      erpId: 3,
      moduloCodigo: "INV",
      version: 4,
      estado: "aprobada",
      hoja: "Inventario",
      encabezadoJson: ["Tipo", "Referencia", "Cantidad", "Valor total"],
      muestraNombre: "kardex.xlsx",
      muestraClienteId: 5,
      muestraClienteNombre: "KAKARAKA S.A.S.",
      nota: "Informe de kardex",
      aprobadoPor: "Admin",
    });
    expect(data.specJson.columnas).toMatchObject({ tipo: 1, valorTotal: 4 });
    // El cliente de la muestra es solo de consulta: no restringe la versión.
    expect(data).not.toHaveProperty("clienteOrigenId");
    expect(mocks.logAudit.mock.calls[0][0].detail).toContain("muestra de KAKARAKA S.A.S.");
  });

  it("exige indicar de qué cliente es la muestra, y que exista y esté en el alcance", async () => {
    expect(await crearVersionPatron(formulario({ muestraClienteId: "" }))).toEqual({ ok: false, message: "Indica de qué cliente es la muestra." });
    mocks.clienteFindUnique.mockResolvedValueOnce(null);
    expect(await crearVersionPatron(formulario())).toEqual({ ok: false, message: "El cliente de la muestra ya no existe." });
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, message: "Sin alcance" });
    expect(await crearVersionPatron(formulario())).toEqual({ ok: false, message: "Sin alcance" });
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
    expect(mocks.tx.versionPatronArchivoModulo.create).not.toHaveBeenCalled();
  });

  it("dice si la muestra no sirve, con el texto para pedir otra y el mes del nombre del archivo", async () => {
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [{ nombre: "CXP", filas: [["Proveedor", "Nombre", "TOTAL"], ...Array.from({ length: 10 }, (_, i) => [String(900100200 + i * 7), `PROVEEDOR ${"ABCDEFGHIJ"[i]}`, 1000 + i])] }] });
    const r = await analizarMuestraPatron(formulario({ moduloCodigo: "CXP" }));
    expect(r).toMatchObject({ ok: true, avisoArchivo: { motivo: "sin_documento", nivel: "bloquea" } });
    expect(r.avisoArchivo?.solicitud).toContain("«kardex.xlsx»");
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [HOJA] });
    expect(await analizarMuestraPatron(formulario())).not.toHaveProperty("avisoArchivo");
  });

  it("un balance como muestra de Inventarios se detiene antes de leerlo, y no se puede guardar", async () => {
    const balance = { nombre: "Balance", filas: [
      ["Cuenta", "Nombre cuenta", "Saldo inicial", "Débitos", "Créditos", "Saldo final"],
      ...["110505", "143505", "220505", "310505", "413505", "510506"].map((c, i) => [c, `CUENTA ${i}`, 100, 50, 20, 130]),
    ] };
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [balance] });
    const r = await asistirMuestraPatronInventario(formulario());
    expect(r).toMatchObject({ ok: false, avisoArchivo: { motivo: "balance" } });
    expect(r).not.toHaveProperty("lectura");
    const guardado = await crearVersionPatron(formulario({ specJson: JSON.stringify({ hoja: "Balance", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { tipo: 1, referencia: 2, valorTotal: 6 } }) }));
    expect(guardado).toMatchObject({ ok: false, message: expect.stringContaining("balance") });
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
  });

  it("no crea patrones para «Formato propio» ni con un mapeo que no lee filas", async () => {
    mocks.erpFindUnique.mockResolvedValueOnce({ id: 9, code: "MANUAL", name: "Formato propio", active: true });
    expect(await crearVersionPatron(formulario())).toEqual({ ok: false, message: "«Formato propio» no tiene patrones: se mapea en cada carga." });

    const sinValor = formulario({ specJson: JSON.stringify({ ...SPEC, columnas: { tipo: 1 } }) });
    expect(await crearVersionPatron(sinValor)).toEqual({ ok: false, message: "Falta la columna obligatoria «Valor total»." });
    expect(mocks.subirObjeto).not.toHaveBeenCalled();
  });

  it("si falla el registro, retira la muestra ya subida", async () => {
    mocks.tx.versionPatronArchivoModulo.create.mockRejectedValueOnce(new Error("choque"));
    const r = await crearVersionPatron(formulario());
    expect(r.ok).toBe(false);
    expect(mocks.eliminarObjeto).toHaveBeenCalledWith("software/modulos/inv/patrones/siigo/v4/kardex.xlsx");
  });

  it("aprobar exige la muestra; desactivar no", async () => {
    mocks.versionFindUnique.mockResolvedValue({ id: 7, version: 2, estado: "pendiente", muestraClaveObjeto: null, moduloCodigo: "CXP", erp: { name: "SIESA" } });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "aprobada" }))
      .toEqual({ ok: false, message: "Sube el archivo de muestra antes de aprobar la versión." });

    mocks.versionUpdateMany.mockResolvedValue({ count: 1 });
    expect(await cambiarEstadoVersionPatron({ id: 7, estado: "inactiva" })).toEqual({ ok: true, message: "Versión 2 desactivada." });
    expect(mocks.versionUpdateMany).toHaveBeenCalledWith({ where: { id: 7, estado: "pendiente" }, data: { estado: "inactiva" } });
  });

  it("Cartera y CxP exigen declarar el tipo de formato para crear y para aprobar", async () => {
    mocks.ingerir.mockResolvedValue({
      modo: "tabular",
      hojas: [{ nombre: "CxP", filas: [["NIT", "Nombre", "Documento", "Saldo"], ["900123456", "ACME", "F-1", 100], ["800111222", "BETA", "F-2", 50]] }],
    });
    const specCxp = { hoja: "CxP", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { nit: 1, nombre: 2, documento: 3, total: 4 }, clasificadorModo: "global" };
    const sinAgrupador = formulario({ moduloCodigo: "CXP", specJson: JSON.stringify({ ...specCxp, clasificadorModo: undefined, tipoFormato: "documento" }) });
    expect(await crearVersionPatron(sinAgrupador)).toEqual({ ok: false, message: "Falta «Cuenta contable del archivo u otro campo como agrupador»: escoge su columna o, si el archivo no lo trae, «Un único clasificador para todo el archivo»." });
    const sinTipo = formulario({ moduloCodigo: "CXP", specJson: JSON.stringify(specCxp) });
    expect(await crearVersionPatron(sinTipo)).toEqual({ ok: false, message: "Elige el tipo de formato del archivo: por documento, por edades o por documento y edades." });

    const porEdades = formulario({ moduloCodigo: "CXP", specJson: JSON.stringify({ ...specCxp, tipoFormato: "edades" }) });
    expect(await crearVersionPatron(porEdades)).toEqual({ ok: false, message: "El formato por edades necesita los rangos de vencimiento." });

    const porDocumento = formulario({ moduloCodigo: "CXP", specJson: JSON.stringify({ ...specCxp, tipoFormato: "documento" }) });
    expect(await crearVersionPatron(porDocumento)).toMatchObject({ ok: true });
    const data = mocks.tx.versionPatronArchivoModulo.create.mock.calls.at(-1)?.[0].data;
    expect(data.specJson).toMatchObject({ tipoFormato: "documento", nivel: "documento" });

    mocks.versionFindUnique.mockResolvedValue({
      id: 8, version: 3, estado: "pendiente", muestraClaveObjeto: "software/x.xlsx", moduloCodigo: "CXP",
      specJson: specCxp, erp: { name: "SIESA" },
    });
    expect(await cambiarEstadoVersionPatron({ id: 8, estado: "aprobada" })).toEqual({
      ok: false,
      message: "Elige el tipo de formato del archivo: por documento, por edades o por documento y edades. Edita la versión antes de aprobarla.",
    });
  });
});

describe("declarar el tipo de formato de una versión", () => {
  const ACTUALIZADO = new Date("2026-09-17T10:00:00.000Z");
  const RANGOS = [{ columna: 3, etiqueta: "Corriente", clase: "corriente" }, { columna: 4, etiqueta: "De 1 a 30", clase: "vencido" }];
  const specEdades = { hoja: "CxP", filaEncabezado: 1, primeraFilaDatos: 2, columnas: { nit: 1, nombre: 2, total: 5 }, familias: { edades: RANGOS } };
  const version = (extra: Record<string, unknown> = {}) => ({
    id: 9, version: 2, estado: "aprobada", moduloCodigo: "CXP", specJson: specEdades,
    actualizadoEn: ACTUALIZADO, erp: { name: "SIESA" }, ...extra,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.versionUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("declara el tipo de una aprobada que no lo tenía, sin tocar sus columnas", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    const r = await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "edades" });
    expect(r).toEqual({ ok: true, message: "Versión 2: por edades." });
    expect(mocks.authorizePermiso).toHaveBeenCalledWith("perfiles_carga:administrar");
    const llamada = mocks.versionUpdateMany.mock.calls[0][0];
    expect(llamada.where).toEqual({ id: 9, estado: "aprobada", actualizadoEn: ACTUALIZADO });
    expect(llamada.data.specJson).toMatchObject({ tipoFormato: "edades", nivel: "tercero", columnas: { nit: 1, nombre: 2, total: 5 } });
    expect(mocks.logAudit.mock.calls[0][0]).toMatchObject({
      action: "DECLARÓ TIPO DE FORMATO DEL PATRÓN",
      entity: "Cuentas por Pagar · SIESA v2",
      detail: "Por edades · antes: sin declarar (parecía por edades) · versión aprobada",
    });
  });

  it("avisa cuando el tipo cambia cómo se lee cada fila y exige su columna", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ estado: "pendiente" }));
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "documento_edades" }))
      .toEqual({ ok: false, message: "El formato por documento y edades necesita la columna del documento." });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();

    mocks.versionFindUnique.mockResolvedValue(version({ estado: "pendiente", specJson: { ...specEdades, columnas: { ...specEdades.columnas, documento: 6 } } }));
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "edades" })).toMatchObject({ ok: true });
    expect(mocks.logAudit.mock.calls.at(-1)?.[0].detail).toBe("Por edades · antes: sin declarar (parecía por documento y edades) · versión pendiente · cada fila pasa de documento a tercero");
  });

  it("una aprobada con tipo declarado no se cambia; tampoco una versión que cambió o de otro módulo", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ specJson: { ...specEdades, tipoFormato: "edades" } }));
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "edades" }))
      .toEqual({ ok: true, message: "La versión 2 ya es por edades." });
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "documento" }))
      .toEqual({ ok: false, message: "Esta versión ya tiene su tipo declarado y no está pendiente: para cambiarlo desactívala y edítala, o crea una versión nueva a partir de ella." });

    mocks.versionFindUnique.mockResolvedValue(version());
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: "2026-01-01T00:00:00.000Z", tipoFormato: "edades" }))
      .toEqual({ ok: false, message: "La versión cambió desde que la abriste. Recarga la página." });

    mocks.versionFindUnique.mockResolvedValue(version({ moduloCodigo: "INV" }));
    expect(await declararTipoFormatoVersion({ id: 9, actualizadoEn: ACTUALIZADO.toISOString(), tipoFormato: "edades" }))
      .toEqual({ ok: false, message: "El tipo de formato solo aplica a Cartera y Cuentas por pagar." });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });
});

describe("declarar qué trae el archivo de una versión", () => {
  const ACTUALIZADO = new Date("2026-12-02T10:00:00.000Z");
  const version = (extra: Record<string, unknown> = {}) => ({
    id: 14, version: 4, estado: "aprobada", moduloCodigo: "ING", contenidoDeclarado: null, clienteOrigenId: null,
    actualizadoEn: ACTUALIZADO, erp: { name: "HGI" }, ...extra,
  });
  const declarar = (contenido: string | null, actualizadoEn = ACTUALIZADO.toISOString()) => declararContenidoVersion({ id: 14, actualizadoEn, contenido });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.versionUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("se declara en cualquier estado y solo guarda ese dato, sin tocar el mapeo", async () => {
    for (const estado of ["aprobada", "pendiente", "validada_cliente", "inactiva"]) {
      mocks.versionUpdateMany.mockClear();
      mocks.versionFindUnique.mockResolvedValue(version({ estado }));
      expect(await declarar("facturas")).toEqual({ ok: true, message: "Versión 4: solo facturas." });
      expect(mocks.versionUpdateMany.mock.calls[0][0]).toEqual({ where: { id: 14, actualizadoEn: ACTUALIZADO }, data: { contenidoDeclarado: "facturas" } });
    }
    expect(mocks.authorizePermiso).toHaveBeenCalledWith("perfiles_carga:administrar");
    expect(mocks.logAudit.mock.calls[0][0]).toMatchObject({
      action: "DECLARÓ QUÉ TRAE EL PATRÓN",
      entity: "Ingresos · HGI v4",
      detail: "Solo facturas · antes: sin declarar · versión aprobada",
    });
  });

  it("se puede cambiar y dejar sin declarar", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ contenidoDeclarado: "facturas" }));
    expect(await declarar(null)).toEqual({ ok: true, message: "Versión 4: sin declarar." });
    expect(mocks.logAudit.mock.calls[0][0].detail).toBe("Sin declarar · antes: Solo facturas · versión aprobada");
  });

  it("no guarda lo que ya está, lo que no es del módulo, ni una versión que cambió", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ contenidoDeclarado: "facturas" }));
    expect(await declarar("facturas")).toEqual({ ok: true, message: "La versión 4 ya está así: solo facturas." });
    expect(await declarar("costo")).toEqual({ ok: false, message: "Elige qué trae el archivo." });
    expect(await declarar("notas_credito", "2026-01-01T00:00:00.000Z")).toEqual({ ok: false, message: "La versión cambió desde que la abriste. Recarga la página." });
    mocks.versionFindUnique.mockResolvedValue(version({ moduloCodigo: "CAR" }));
    expect(await declarar("facturas")).toEqual({ ok: false, message: "Qué trae el archivo solo se declara en Ingresos y Activos fijos." });
    mocks.versionFindUnique.mockResolvedValue(version({ moduloCodigo: "AFI" }));
    expect(await declarar("depreciacion")).toEqual({ ok: true, message: "Versión 4: solo depreciación." });
    expect(mocks.versionUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("solo la declara quien administra patrones", async () => {
    mocks.authorizePermiso.mockResolvedValue({ ok: false, message: "Sin permiso" });
    expect(await declarar("facturas")).toEqual({ ok: false, message: "Sin permiso" });
    expect(mocks.versionFindUnique).not.toHaveBeenCalled();
  });
});

describe("editar una versión", () => {
  const ACTUALIZADO = new Date("2026-12-02T10:00:00.000Z");
  const version = (extra: Record<string, unknown> = {}) => ({
    id: 12, version: 4, estado: "inactiva", moduloCodigo: "INV", clienteOrigenId: null, specJson: SPEC, encabezadoJson: HOJA.filas[0],
    actualizadoEn: ACTUALIZADO, muestraClaveObjeto: "muestra", muestraNombre: "kardex.xlsx", erp: { name: "HGI" }, ...extra,
  });
  const entrada = (extra: Record<string, unknown> = {}) => ({ id: 12, actualizadoEn: ACTUALIZADO.toISOString(), specJson: JSON.stringify(SPEC), nota: "", ...extra });
  const SIN_USO = { uso: { total: 0, cargues: [], fueraDeCartera: 0, huella: "" }, cargues: [] };
  const CARGUE = {
    clave: "c7", clienteId: 5, nombreCliente: "NATURFAR", periodo: "2026-08", version: 1, agregado: false,
    archivoNombre: "ventas.xlsx", cargadoEn: ACTUALIZADO, cargadoPor: "Victor Rivera",
  };
  const CON_USO = { uso: { total: 1, cargues: [], fueraDeCartera: 0, huella: "c7" }, cargues: [CARGUE] };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.versionUpdateMany.mockResolvedValue({ count: 1 });
    mocks.ingerir.mockResolvedValue({ modo: "tabular", hojas: [{ ...HOJA, columnaInicial: 1, filasFisicas: [4, 6, 7] }] });
    mocks.obtenerObjeto.mockResolvedValue({ cuerpo: new Uint8Array([1, 2, 3]) });
    mocks.usoVersionParaEditar.mockResolvedValue(SIN_USO);
  });

  it("una inactiva sin cargues en firme se edita y sigue inactiva", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    expect(await actualizarVersionPatron(entrada())).toEqual({ ok: true, message: "Versión 4 actualizada. Sigue inactiva: reactívala para usarla." });
    const { where, data } = mocks.versionUpdateMany.mock.calls[0][0];
    expect(where).toEqual({ id: 12, estado: "inactiva", actualizadoEn: ACTUALIZADO });
    expect(data).not.toHaveProperty("estado");
    // La lista muestra las letras y las filas de Excel del mapeo editado.
    expect(data).toMatchObject({ columnaInicial: 1, filaEncabezadoExcel: 4, primeraFilaDatosExcel: 6 });
    expect(mocks.logAudit.mock.calls[0][0].detail).not.toContain("cargue en firme");
  });

  it("guarda las respuestas con que se probó, saneadas; sin ellas conserva las que tenía", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    await actualizarVersionPatron(entrada({ respuestasPrueba: { total: "si", celdaTotal: "M160", contenido: "devoluciones", signoNotasCredito: "positivo", otro: 1 } }));
    expect(mocks.versionUpdateMany.mock.calls[0][0].data.respuestasPrueba).toEqual(expect.objectContaining({ total: "si", celdaTotal: "M160", contenido: "devoluciones", signoNotasCredito: "positivo" }));
    expect(mocks.versionUpdateMany.mock.calls[0][0].data.respuestasPrueba).not.toHaveProperty("otro");
    await actualizarVersionPatron(entrada());
    expect(mocks.versionUpdateMany.mock.calls[1][0].data).not.toHaveProperty("respuestasPrueba");
  });

  it("con cargues en firme pregunta antes de guardar y solo guarda lo que se confirmó", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    mocks.usoVersionParaEditar.mockResolvedValue(CON_USO);
    expect(await actualizarVersionPatron(entrada())).toMatchObject({ ok: false, uso: { total: 1, huella: "c7" } });
    // Se confirmó con otros cargues a la vista: se vuelve a preguntar.
    expect(await actualizarVersionPatron(entrada({ usoConfirmado: "c6" }))).toMatchObject({ ok: false, uso: { huella: "c7" } });
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();

    expect(await actualizarVersionPatron(entrada({ usoConfirmado: "c7" }))).toMatchObject({ ok: true });
    expect(mocks.versionUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.logAudit.mock.calls[0][0]).toMatchObject({ action: "EDITÓ PATRÓN DE ARCHIVO" });
    expect(mocks.logAudit.mock.calls[0][0].detail).toContain("confirmó modificarla con un cargue en firme: NATURFAR 2026-08 v1");
  });

  it("la aprobada y la validada para un cliente se desactivan antes; sin muestra no se edita", async () => {
    for (const estado of ["aprobada", "validada_cliente"]) {
      mocks.versionFindUnique.mockResolvedValue(version({ estado }));
      expect((await actualizarVersionPatron(entrada())).message).toMatch(/^Desactiva la versión antes de editarla/);
    }
    mocks.versionFindUnique.mockResolvedValue(version({ muestraClaveObjeto: null }));
    expect(await actualizarVersionPatron(entrada())).toEqual({ ok: false, message: "La versión no tiene muestra: se edita sobre ella." });
    expect(mocks.usoVersionParaEditar).not.toHaveBeenCalled();
    expect(mocks.versionUpdateMany).not.toHaveBeenCalled();
  });
});

describe("borrar una versión", () => {
  const version = (extra: Record<string, unknown> = {}) => ({
    id: 11, version: 4, estado: "inactiva", moduloCodigo: "CAR", vecesUsado: 1,
    muestraClaveObjeto: "software/modulos/car/patrones/siesa/v4/Detalle.xls", muestraNombre: "Detalle.xls",
    clienteOrigenNombre: null, erp: { name: "SIESA" }, ...extra,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizePermiso.mockResolvedValue({ ok: true });
    mocks.versionDeleteMany.mockResolvedValue({ count: 1 });
    mocks.eliminarObjeto.mockResolvedValue(undefined);
  });

  it("borra una inactiva ya usada, retira su muestra y lo deja en la auditoría", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    expect(await borrarVersionPatron({ id: 11 })).toEqual({ ok: true, message: "Versión 4 borrada." });
    expect(mocks.versionDeleteMany).toHaveBeenCalledWith({ where: { id: 11, estado: "inactiva" } });
    expect(mocks.eliminarObjeto).toHaveBeenCalledWith("software/modulos/car/patrones/siesa/v4/Detalle.xls");
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "BORRÓ PATRÓN DE ARCHIVO", entity: "CAR · SIESA v4", detail: "inactiva · 1 uso · muestra Detalle.xls",
    }));
  });

  it("borra una pendiente sin muestra de un solo cliente", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ estado: "pendiente", vecesUsado: 0, muestraClaveObjeto: null, muestraNombre: null, clienteOrigenNombre: "DARROW" }));
    expect((await borrarVersionPatron({ id: 11 })).ok).toBe(true);
    expect(mocks.eliminarObjeto).not.toHaveBeenCalled();
    expect(mocks.logAudit.mock.calls[0][0].detail).toBe("pendiente · 0 usos · sin muestra · solo para DARROW");
  });

  it("una aprobada no se borra: primero se desactiva", async () => {
    mocks.versionFindUnique.mockResolvedValue(version({ estado: "aprobada" }));
    const r = await borrarVersionPatron({ id: 11 });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Desactiva la versión antes de borrarla/);
    expect(mocks.versionDeleteMany).not.toHaveBeenCalled();
  });

  it("si cambió entretanto (la aprobaron o ya no existe) no borra ni toca la muestra", async () => {
    mocks.versionFindUnique.mockResolvedValue(version());
    mocks.versionDeleteMany.mockResolvedValue({ count: 0 });
    expect(await borrarVersionPatron({ id: 11 })).toEqual({ ok: false, message: "La versión cambió mientras se borraba. Recarga la página." });
    expect(mocks.eliminarObjeto).not.toHaveBeenCalled();

    mocks.versionFindUnique.mockResolvedValue(null);
    expect(await borrarVersionPatron({ id: 11 })).toEqual({ ok: false, message: "La versión ya no existe." });
  });

  it("exige el permiso de administrar", async () => {
    mocks.authorizePermiso.mockResolvedValue({ ok: false, message: "Sin permiso." });
    expect(await borrarVersionPatron({ id: 11 })).toEqual({ ok: false, message: "Sin permiso." });
    expect(mocks.versionFindUnique).not.toHaveBeenCalled();
  });
});
