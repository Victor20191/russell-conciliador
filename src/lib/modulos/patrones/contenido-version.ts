// QUÉ TRAE el archivo de una versión de patrón (Ingresos: facturas, notas crédito…; Activos fijos:
// costo, depreciación) — puro, sin BD.
//
// Se responde en cada carga y no sale del mapeo: el mismo formato puede servir para las facturas y
// para las notas crédito. Para reconocer la versión, el administrador puede DECLARARLO; si no, se
// dice lo que ya se cargó con ella. Declararlo no cambia cómo se lee el archivo: la carga sigue
// preguntando y, si la respuesta es otra, avisa sin bloquear.
import { CONTENIDOS_ACTIVOS, INFO_CONTENIDO_ACTIVOS } from "../activos/contenido-archivo";
import type { DescriptorModulo } from "../descriptores";
import { CONTENIDOS_ARCHIVO, INFO_CONTENIDO_ARCHIVO } from "../ingresos/contenido-archivo";
import { lecturaDeArchivo, type ArchivoAgregado } from "./edicion-version";
import { versionDeLectura, type LecturaAuditada } from "./version-desde-auditoria";

export type OpcionContenido = {
  id: string;
  /** Como lo anota la auditoría de la lectura («Notas crédito»). */
  rotulo: string;
  /** Como se muestra junto a la versión («Solo notas crédito»). */
  texto: string;
  ayuda: string;
};

export type ContenidoCargado = { id: string; cargues: number };

/** Una versión como la nombra la auditoría de sus lecturas. */
export type VersionLeible = { id: number; erpNombre: string; version: number; creadoEn: Date };

/** Lo que se sabe de una versión: lo declarado y, si no se ha declarado, lo que ya se cargó con ella. */
export type ContenidoVersion = { declarado: string | null; cargado: ContenidoCargado[] };

const DE_INGRESOS: OpcionContenido[] = CONTENIDOS_ARCHIVO.map((id) => {
  const { rotulo, ayuda } = INFO_CONTENIDO_ARCHIVO[id];
  return { id, rotulo, texto: id === "mixto" ? rotulo : `Solo ${rotulo.toLowerCase()}`, ayuda };
});
const DE_ACTIVOS: OpcionContenido[] = CONTENIDOS_ACTIVOS.map((id) => {
  const { rotulo, ayuda } = INFO_CONTENIDO_ACTIVOS[id];
  return { id, rotulo, texto: rotulo, ayuda };
});

type Modulo = Pick<DescriptorModulo, "confirmarContenidoEnCarga" | "confirmarContenidoActivosEnCarga">;

/** Las respuestas de «¿Qué trae este archivo?» del módulo; vacía en los que no lo preguntan. */
export function opcionesContenido(descriptor: Modulo): readonly OpcionContenido[] {
  if (descriptor.confirmarContenidoEnCarga) return DE_INGRESOS;
  if (descriptor.confirmarContenidoActivosEnCarga) return DE_ACTIVOS;
  return [];
}

/** El contenido declarado si el módulo lo admite; `null` si no hay o no se reconoce. */
export function contenidoDeclaradoValido(descriptor: Modulo, valor: unknown): string | null {
  return opcionesContenido(descriptor).find((o) => o.id === valor)?.id ?? null;
}

/** «Solo facturas»; `null` si no es un contenido del módulo. */
export function textoContenido(descriptor: Modulo, id: string | null | undefined): string | null {
  return opcionesContenido(descriptor).find((o) => o.id === id)?.texto ?? null;
}

const minuscula = (texto: string) => texto.charAt(0).toLowerCase() + texto.slice(1);

/**
 * Lo que se muestra junto a la versión: «Solo facturas» (declarado) o «hasta ahora: solo facturas
 * (3 cargues)». `null` si no hay nada que decir.
 */
export function descripcionContenido(descriptor: Modulo, contenido: ContenidoVersion): { texto: string; declarado: boolean } | null {
  const declarado = textoContenido(descriptor, contenido.declarado);
  if (declarado) return { texto: declarado, declarado: true };
  const partes = contenido.cargado.flatMap((c) => {
    const texto = textoContenido(descriptor, c.id);
    return texto ? [`${minuscula(texto)} (${c.cargues === 1 ? "un cargue" : `${c.cargues} cargues`})`] : [];
  });
  if (partes.length === 0) return null;
  const lista = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
  return { texto: `hasta ahora: ${lista}`, declarado: false };
}

/** Lo que la pantalla muestra de una versión. `declarado`: el contenido declarado, si lo hay. */
export type ContenidoVersionVm = { declarado: string | null; texto: string | null };

export function contenidoVersionVm(descriptor: Modulo, contenido: ContenidoVersion): ContenidoVersionVm {
  const declarado = contenidoDeclaradoValido(descriptor, contenido.declarado);
  return { declarado, texto: descripcionContenido(descriptor, { ...contenido, declarado })?.texto ?? null };
}

/** El contenido que anota el detalle de una lectura («· contenido: Notas crédito (signo…»). */
export function contenidoDeLectura(descriptor: Modulo, detalle: string): string | null {
  const rotulo = /· contenido: (.+?)(?= · | \(|$)/.exec(detalle)?.[1];
  return rotulo ? opcionesContenido(descriptor).find((o) => o.rotulo === rotulo)?.id ?? null : null;
}

/**
 * Lo que ya se cargó con cada versión, contando cargues en firme (un cargue con dos archivos de
 * facturas cuenta una vez), del contenido más usado al menos usado. La lectura de cada archivo se
 * ubica en la auditoría, que anota la versión y el contenido; lo leído antes de que se preguntara
 * el contenido no cuenta.
 */
export function contenidoCargadoPorVersion(
  descriptor: Modulo,
  versiones: readonly VersionLeible[],
  archivos: readonly (ArchivoAgregado & { encabezadoId: number | null })[],
  lecturas: readonly LecturaAuditada[],
): Map<number, ContenidoCargado[]> {
  const cargues = new Map<number, Map<string, Set<number>>>();
  for (const archivo of archivos) {
    if (archivo.encabezadoId == null) continue;
    const lectura = lecturaDeArchivo(archivo, lecturas);
    const leida = lectura ? versionDeLectura(lectura.detail) : null;
    const contenido = lectura ? contenidoDeLectura(descriptor, lectura.detail) : null;
    if (!lectura || !leida || !contenido) continue;
    // Una versión borrada deja libre su número: lo leído antes de crear esta no es suyo.
    const version = versiones.find((v) => v.erpNombre === leida.erpNombre && v.version === leida.version && v.creadoEn <= lectura.createdAt);
    if (!version) continue;
    const deVersion = cargues.get(version.id) ?? new Map<string, Set<number>>();
    deVersion.set(contenido, (deVersion.get(contenido) ?? new Set<number>()).add(archivo.encabezadoId));
    cargues.set(version.id, deVersion);
  }
  return new Map([...cargues].map(([id, deVersion]) => [
    id,
    [...deVersion].map(([contenido, ids]) => ({ id: contenido, cargues: ids.size })).sort((a, b) => b.cargues - a.cargues),
  ]));
}

/** Aviso de la carga cuando la respuesta no es lo que declara la versión. No bloquea. */
export function avisoContenidoDistinto(
  descriptor: Modulo,
  version: { version: number; declarado: string | null },
  respondido: string | null,
): string | null {
  const declarado = textoContenido(descriptor, version.declarado);
  const respuesta = textoContenido(descriptor, respondido);
  if (!declarado || !respuesta || version.declarado === respondido) return null;
  return `La versión ${version.version} está declarada para ${minuscula(declarado)} y respondiste ${minuscula(respuesta)}. Revisa la respuesta y que sea la versión correcta; la carga puede seguir.`;
}

/** Lo mismo, para la auditoría de la lectura. */
export function detalleAuditoriaContenidoDistinto(descriptor: Modulo, declarado: string | null, respondido: string | null): string {
  const texto = textoContenido(descriptor, declarado);
  return texto && respondido && declarado !== respondido ? ` · la versión está declarada para ${minuscula(texto)}` : "";
}
