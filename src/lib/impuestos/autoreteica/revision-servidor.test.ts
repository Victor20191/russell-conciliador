// La lista del cargue y «Revisar» calculan los mismos controles. La base es una simulación en
// memoria (`vi.mock` de Prisma): nunca se toca la real.
import { describe, expect, it, vi } from "vitest";
import { lecturaDe, NEIVA_ENERO, NEIVA_FEBRERO, NIT_FICTICIO_ICA, RAZON_SOCIAL_FICTICIA_ICA, VILLAVICENCIO_BIM3 } from "./__fixtures__/declaraciones-ica";
import { normalizarLecturaIca, type DeclaracionCrudaIca } from "./lectura";
import { controlesRevisionIca } from "./revision";
import { controlesPorConfirmarIca, leerDeclaracionIcaGuardada, revisionDeDeclaracionIca, type CargueParaRevisarIca } from "./revision-servidor";

vi.mock("@/lib/prisma", () => ({ default: {} }));

type Fila = Record<string, unknown>;
type Consulta = { where?: Fila; orderBy?: Record<string, "asc" | "desc">[]; distinct?: string[] };

/** El `where` de Prisma que usan estas consultas: igualdad, `in`, `not`, `OR` y llaves compuestas. */
function coincide(fila: Fila, where: Fila = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    if (k === "OR") return (cond as Fila[]).some((w) => coincide(fila, w));
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as { in?: unknown[]; not?: unknown };
      if ("in" in c) return c.in!.includes(fila[k]);
      if ("not" in c) return fila[k] !== c.not;
      return coincide(fila, cond as Fila); // llave compuesta (`cargueId_municipioId`)
    }
    return fila[k] === cond;
  });
}

const valorOrden = (v: unknown) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : -Infinity);

function tabla(filas: Fila[]) {
  const findMany = async (a: Consulta = {}) => {
    let r = filas.filter((f) => coincide(f, a.where));
    for (const orden of [...(a.orderBy ?? [])].reverse()) {
      const [campo, dir] = Object.entries(orden)[0]!;
      r = [...r].sort((x, y) => (valorOrden(x[campo]) - valorOrden(y[campo])) * (dir === "desc" ? -1 : 1));
    }
    if (a.distinct) {
      const vistos = new Set<string>();
      r = r.filter((f) => {
        const k = a.distinct!.map((c) => String(f[c])).join("|");
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      });
    }
    return r;
  };
  return { findMany, findFirst: async (a: Consulta) => (await findMany(a))[0] ?? null, findUnique: async (a: Consulta) => (await findMany(a))[0] ?? null };
}

const NEIVA = { id: 1, nombre: "Neiva", departamento: "Huila" };
const VILLAVICENCIO = { id: 2, nombre: "Villavicencio", departamento: "Meta" };
const CLIENTE = 7;
const OTRO_CLIENTE = 8;

function declaracion(id: number, municipio: typeof NEIVA, cruda: DeclaracionCrudaIca, mesFinal: number, periodicidad: string, extra: Fila = {}): Fila {
  const lectura = lecturaDe(cruda);
  const leida = normalizarLecturaIca(lectura).declaraciones[0]!;
  return {
    id,
    clienteId: CLIENTE,
    municipioId: municipio.id,
    anio: 2026,
    mesFinal,
    periodicidad,
    clase: leida.clase,
    tipo: "inicial",
    numero: leida.numero,
    numeroCorregido: null,
    establecimiento: null,
    estado: "por_confirmar",
    presentada: leida.presentada,
    borrador: leida.borrador,
    entidadLeida: leida.entidad,
    nitLeido: leida.nit,
    dvLeido: leida.dv,
    razonSocial: leida.razonSocial,
    fechaPresentacion: null,
    fechaLimiteLeida: null,
    fechaPago: null,
    camposAusentes: null,
    nombreArchivo: `declaracion-${id}.pdf`,
    tipoArchivo: "pdf",
    claveObjeto: null,
    lecturaJson: lectura,
    // Lo que se guardó al leer: la lista ya no lo usa (aquí, a propósito, un control viejo).
    controlesJson: { indice: 0, periodoLeido: { mesFinal, periodicidad, origen: "texto" }, controles: [{ clave: "viejo", nivel: "informativa", mensaje: "De la lectura." }] },
    corregidoAMano: null,
    confirmadoEn: null,
    creadoEn: new Date(Date.UTC(2026, 11, 1)),
    municipio,
    campos: leida.campos.map((c) => ({ ...c, digitado: false, corregido: false })),
    ...extra,
  };
}

const llaveDe = (cruda: DeclaracionCrudaIca, renglon: string) => normalizarLecturaIca(lecturaDe(cruda)).declaraciones[0]!.campos.find((c) => c.renglon === renglon)!.llave;

const declaraciones: Fila[] = [
  // Enero de Neiva, confirmada: deja sus «No viene» para la siguiente del municipio.
  declaracion(1, NEIVA, NEIVA_ENERO, 1, "Mensual", { estado: "confirmado", confirmadoEn: new Date(Date.UTC(2026, 1, 10)), camposAusentes: ["bomberil", "seguridad"] }),
  declaracion(2, NEIVA, NEIVA_FEBRERO, 2, "Mensual"),
  declaracion(3, VILLAVICENCIO, VILLAVICENCIO_BIM3, 6, "Bimestral"),
  // De otro cliente: no es del cargue.
  declaracion(9, NEIVA, NEIVA_FEBRERO, 2, "Mensual", { clienteId: OTRO_CLIENTE }),
];

const db = {
  declaracionIcaCargada: tabla(declaraciones),
  homologacionCampoIca: tabla([
    { municipioId: NEIVA.id, llave: llaveDe(NEIVA_ENERO, "19"), campo: "total_a_pagar", usos: 1, municipio: { nombre: NEIVA.nombre } },
    { municipioId: NEIVA.id, llave: llaveDe(NEIVA_ENERO, "22"), campo: "no_se_usa", usos: 1, municipio: { nombre: NEIVA.nombre } },
  ]),
  cargueIcaMunicipio: tabla([
    { cargueId: 5, municipioId: NEIVA.id, periodicidad: "Mensual" },
    { cargueId: 5, municipioId: VILLAVICENCIO.id, periodicidad: "Bimestral" },
  ]),
  clienteMunicipioIca: tabla([{ clienteId: CLIENTE, municipioId: NEIVA.id, periodicidad: "Mensual" }]),
  // El calendario de Neiva: el NIT ficticio termina en 6. La otra fila de otro dígito y la de la tabla
  // bimestral no son del cliente (declara mensual en Neiva).
  vencimientoMunicipioIca: tabla([
    { municipioId: NEIVA.id, periodicidad: "Mensual", anio: 2026, mesFinal: 2, digito: 6, fecha: new Date(Date.UTC(2026, 2, 20)) },
    { municipioId: NEIVA.id, periodicidad: "Mensual", anio: 2026, mesFinal: 2, digito: 5, fecha: new Date(Date.UTC(2026, 2, 19)) },
    { municipioId: NEIVA.id, periodicidad: "Bimestral", anio: 2026, mesFinal: 2, digito: 6, fecha: new Date(Date.UTC(2026, 2, 25)) },
  ]),
} as never;

const CARGUE: CargueParaRevisarIca = { id: 5, clienteId: CLIENTE, nombreCliente: RAZON_SOCIAL_FICTICIA_ICA, nitCliente: NIT_FICTICIO_ICA, anio: 2026, mesCorte: 12 };

describe("controlesPorConfirmarIca: la lista del cargue ve lo mismo que «Revisar»", () => {
  it("cada declaración por confirmar tiene los controles que muestra «Revisar» al abrirla", async () => {
    const lista = await controlesPorConfirmarIca(db, CARGUE, [1, 2, 3, 9]);
    // Ni la confirmada ni la de otro cliente.
    expect([...lista.keys()].sort()).toEqual([2, 3]);
    for (const id of [2, 3]) {
      const d = (await leerDeclaracionIcaGuardada(db, id))!;
      const r = await revisionDeDeclaracionIca(db, CARGUE, d);
      expect(lista.get(id)).toEqual(controlesRevisionIca(r.estado, r.contexto).controles);
    }
    // Ya no se arrastra lo guardado al leer el archivo.
    expect(lista.get(2)!.map((c) => c.clave)).not.toContain("viejo");
  });

  it("la homologación de hoy cuenta: con el 19 homologado, febrero de Neiva cuadra y Villavicencio lo toma «como en Neiva»", async () => {
    const lista = await controlesPorConfirmarIca(db, CARGUE, [2, 3]);
    expect(lista.get(2)!.map((c) => c.clave)).not.toContain("suma");
    expect(lista.get(3)!.map((c) => c.clave)).not.toContain("suma");
  });

  it("el vencimiento sale del calendario del municipio: su periodicidad y el último dígito del NIT", async () => {
    const neiva = await revisionDeDeclaracionIca(db, CARGUE, (await leerDeclaracionIcaGuardada(db, 2))!);
    expect(neiva.contexto.vencimientos).toEqual({ 2: "2026-03-20" });
    // Villavicencio no tiene calendario.
    const villavicencio = await revisionDeDeclaracionIca(db, CARGUE, (await leerDeclaracionIcaGuardada(db, 3))!);
    expect(villavicencio.contexto.vencimientos).toEqual({});
    // Sin dígitos en el NIT, ninguno.
    const sinNit = await revisionDeDeclaracionIca(db, { ...CARGUE, nitCliente: "" }, (await leerDeclaracionIcaGuardada(db, 2))!);
    expect(sinNit.contexto.vencimientos).toEqual({});
  });

  it("sin declaraciones no consulta nada", async () => {
    expect((await controlesPorConfirmarIca({} as never, CARGUE, [])).size).toBe(0);
  });
});
