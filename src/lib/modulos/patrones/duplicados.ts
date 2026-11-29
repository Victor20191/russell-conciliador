// Versiones de patrón REPETIDAS: dos versiones del mismo aplicativo y módulo que reconocen el
// archivo por los mismos rótulos y lo leen con el mismo mapeo. Sobran: en la carga aparecen como
// dos opciones iguales y, si una se corrige, la otra sigue leyendo como antes. Puro, sin BD; lo usa
// `scripts/patrones-duplicados.ts`.
//
// Qué se conserva: si alguna está aprobada, la mejor aprobada (sirve a todos los clientes). Si no,
// una por cliente (una versión pendiente o del cliente solo sirve a ese cliente: borrar la de otro
// le quitaría el patrón). Las inactivas iguales a una activa sobran siempre.
import type { DescriptorModulo } from "../descriptores";
import { SpecModuloSchema } from "../extraccion/esquema";
import { normalizarSpecModulo } from "../perfil-modulo";
import { normalizarRotulo } from "./rotulos";

export type VersionGuardada = {
  id: number;
  erpId: number;
  erpNombre: string;
  moduloCodigo: string;
  version: number;
  estado: string;
  clienteOrigenId: number | null;
  clienteOrigenNombre: string | null;
  encabezadoJson: unknown;
  specJson: unknown;
  hoja: string;
  vecesUsado: number;
  ultimoUsoEn: Date | null;
  tieneMuestra: boolean;
};

const ACTIVAS = new Set(["aprobada", "validada_cliente", "pendiente"]);

/** Objeto con las llaves ordenadas y sin `undefined`: dos specs iguales dan el mismo texto. */
function estable(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(estable);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, estable(v)]),
    );
  }
  return valor;
}

/**
 * Lo que decide cómo se reconoce y se lee un archivo: los rótulos del encabezado (sin tildes ni
 * mayúsculas) y el mapeo normalizado. No cuentan el nombre de la hoja ni en qué fila estaba el
 * encabezado de la muestra (el patrón lo busca en cada archivo), sí cuántas filas hay de él a los
 * datos. `null` si la versión no se puede leer.
 */
export function firmaVersion(descriptor: DescriptorModulo, version: Pick<VersionGuardada, "encabezadoJson" | "specJson">): string | null {
  const parsed = SpecModuloSchema.safeParse(version.specJson);
  if (!parsed.success || !Array.isArray(version.encabezadoJson)) return null;
  const { hoja: _hoja, filaEncabezado, primeraFilaDatos, ...mapeo } = normalizarSpecModulo(descriptor, parsed.data);
  void _hoja;
  // Las columnas en 0 no se leen: da igual que estén o no.
  const columnas = Object.fromEntries(Object.entries(mapeo.columnas ?? {}).filter(([, c]) => (c ?? 0) > 0));
  const rotulos = (version.encabezadoJson as unknown[]).map(normalizarRotulo);
  while (rotulos.length > 0 && rotulos[rotulos.length - 1] === "") rotulos.pop();
  return JSON.stringify(estable({ rotulos, datosDesdeEncabezado: primeraFilaDatos - filaEncabezado, mapeo: { ...mapeo, columnas } }));
}

export type RetiroVersion = {
  version: VersionGuardada;
  /** La que se conserva y es igual a esta. */
  igualA: VersionGuardada;
  /** Aprobada o del cliente: primero se desactiva (así lo exige «Borrar» en la plataforma). */
  desactivarAntes: boolean;
};

export type ResultadoRepetidas = {
  retiros: RetiroVersion[];
  /** Grupos iguales que se conservan porque cada versión sirve a un cliente distinto. */
  porCliente: { versiones: VersionGuardada[] }[];
  /** Versiones cuyo mapeo guardado no se pudo leer: no se comparan. */
  ilegibles: VersionGuardada[];
};

/** De dos versiones iguales, ¿`a` se conserva antes que `b`? */
function preferible(a: VersionGuardada, b: VersionGuardada): number {
  const orden = (v: VersionGuardada) => (v.estado === "aprobada" ? 3 : v.estado === "validada_cliente" ? 2 : v.estado === "pendiente" ? 1 : 0);
  const criterios: [number, number][] = [
    [orden(a), orden(b)],
    [Number(a.tieneMuestra), Number(b.tieneMuestra)],
    [a.vecesUsado, b.vecesUsado],
    [a.ultimoUsoEn?.getTime() ?? 0, b.ultimoUsoEn?.getTime() ?? 0],
    [a.version, b.version],
  ];
  for (const [x, y] of criterios) if (x !== y) return y - x;
  return 0;
}

const retirar = (version: VersionGuardada, igualA: VersionGuardada): RetiroVersion => ({
  version,
  igualA,
  desactivarAntes: version.estado === "aprobada" || version.estado === "validada_cliente",
});

/** Las versiones que sobran por ser iguales a otra del mismo aplicativo y módulo. */
export function versionesRepetidas(
  versiones: readonly VersionGuardada[],
  descriptorDe: (codigo: string) => DescriptorModulo | null,
): ResultadoRepetidas {
  const grupos = new Map<string, VersionGuardada[]>();
  const ilegibles: VersionGuardada[] = [];
  for (const v of versiones) {
    const descriptor = descriptorDe(v.moduloCodigo);
    const firma = descriptor ? firmaVersion(descriptor, v) : null;
    if (!firma) { ilegibles.push(v); continue; }
    const clave = `${v.moduloCodigo}|${v.erpId}|${firma}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), v]);
  }

  const retiros: RetiroVersion[] = [];
  const porCliente: ResultadoRepetidas["porCliente"] = [];
  for (const grupo of grupos.values()) {
    if (grupo.length < 2) continue;
    const activas = grupo.filter((v) => ACTIVAS.has(v.estado));
    const inactivas = grupo.filter((v) => !ACTIVAS.has(v.estado));
    const aprobadas = activas.filter((v) => v.estado === "aprobada");
    if (activas.length === 0) {
      const [queda, ...resto] = [...inactivas].sort(preferible);
      resto.forEach((v) => retiros.push(retirar(v, queda)));
      continue;
    }
    if (aprobadas.length > 0) {
      // La aprobada sirve a todos: las demás sobran, también las de un cliente.
      const queda = [...aprobadas].sort(preferible)[0];
      grupo.filter((v) => v !== queda).forEach((v) => retiros.push(retirar(v, queda)));
      continue;
    }
    // Sin aprobada: una por cliente.
    const porClienteId = new Map<number | null, VersionGuardada[]>();
    for (const v of activas) porClienteId.set(v.clienteOrigenId, [...(porClienteId.get(v.clienteOrigenId) ?? []), v]);
    const conservadas: VersionGuardada[] = [];
    for (const delCliente of porClienteId.values()) {
      const [queda, ...resto] = [...delCliente].sort(preferible);
      conservadas.push(queda);
      resto.forEach((v) => retiros.push(retirar(v, queda)));
    }
    inactivas.forEach((v) => retiros.push(retirar(v, conservadas[0])));
    if (conservadas.length > 1) porCliente.push({ versiones: conservadas });
  }
  const orden = (r: RetiroVersion) => `${r.version.moduloCodigo}|${r.version.erpNombre}|${String(r.version.version).padStart(6, "0")}`;
  retiros.sort((a, b) => orden(a).localeCompare(orden(b)));
  return { retiros, porCliente, ilegibles };
}
