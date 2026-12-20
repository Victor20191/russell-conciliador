// «Probar el mapeo»: qué dice el archivo de cada campo mapeado — puro, sin BD.
//
// Un total que cuadra no prueba que los campos estén bien: la fecha puede salir de la columna del
// vencimiento y el NIT de la del vendedor sin mover un peso. Aquí se mira lo que trae cada columna
// (`contenido-columnas.ts`), se compara con lo que propondría el sistema y se cuenta cuántas filas
// quedaron sin el dato. Cada aviso nombra su campo: la pantalla lo muestra junto a él.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo, RolColumna } from "../descriptores";
import { letraColumnaModulo, modoClasificadorDe } from "../perfil-modulo";
import { tipoConDocumento, tipoFormatoCartera } from "../cartera/tipo-formato";
import { contradiceColumna } from "./ajustes-por-contenido";
import { ContenidoHoja, esCandidataDebil } from "./contenido-columnas";
import type { SpecModulo } from "./esquema";
import { norm, sugerirSpec } from "./sugerir";
import { tieneValorFormula } from "./valor-formula";

export type RevisionCampo = {
  /** Rol del mapeo. */
  campo: string;
  etiqueta: string;
  nivel: "corregir" | "confirmar" | "informa";
  detalle: string;
  /** Columna (1-based en la grilla) que el sistema usaría en su lugar. */
  columna?: number;
};

/** Menos filas sin el dato que esto no dicen nada del mapeo: son del cliente. */
const MINIMO_SIN_DATO = 3;
const PROPORCION_SIN_DATO = 0.05;
const PROPORCION_CASI_TODAS = 0.5;

const vacio = (v: unknown): boolean => v == null || String(v).trim() === "";
const entero = (n: number): string => n.toLocaleString("es-CO");

/** El NIT y el nombre pueden venir en la fila del tercero: en las de detalle su columna va vacía. */
const ROLES_DEL_TERCERO = new Set(["nit", "nombre"]);

/** Los campos sin los que una fila que suma no se puede conciliar ni reconocer. */
function rolesClave(descriptor: DescriptorModulo, spec: SpecModulo): string[] {
  if (descriptor.crucePorTercero.detalleTercero) {
    return tipoConDocumento(tipoFormatoCartera(spec).tipo) ? ["nit", "documento"] : ["nit"];
  }
  // Nómina: la cédula. El código o el concepto ya es el clasificador, y el mes puede no venir por fila.
  return descriptor.nomina ? ["cedula"] : [];
}

const OTRA_NORMA = /\b(?:pcga|colgaap|fiscal(?:es)?|local(?:es)?)\b/;

/** La columna que repite el título de `columna` en NIIF («Costo PCGA» → «Costo NIIF»), o 0. */
export function columnaEnNiif(contenido: ContenidoHoja, columna: number): number {
  const actual = norm(contenido.titulo(columna));
  if (!OTRA_NORMA.test(actual)) return 0;
  const sinNorma = (t: string) => t.replace(OTRA_NORMA, "").replace(/\bniif\b/, "").replace(/\s+/g, " ").trim();
  for (let c = 1; c <= contenido.ancho; c++) {
    const otro = norm(contenido.titulo(c));
    if (c !== columna && /\bniif\b/.test(otro) && sinNorma(otro) === sinNorma(actual) && !contenido.sinDatos(c)) return c;
  }
  return 0;
}

export function revisarCampos(
  descriptor: DescriptorModulo,
  hoja: GridHoja,
  spec: SpecModulo,
  /** Las filas que suman, como quedaron leídas. */
  sumadas: readonly { clasificador: string | null; datos: Record<string, unknown> }[],
): RevisionCampo[] {
  // Con la lectura asistida de Inventarios los datos no salen de una columna entera.
  if (spec.lecturaEstructurada) return [];
  const contenido = new ContenidoHoja(hoja, spec.filaEncabezado);
  const sugerido = sugerirSpec(descriptor, hoja);
  const columna = (c: number): string => {
    const titulo = contenido.titulo(c).replace(/\s+/g, " ");
    return `${letraColumnaModulo(c + (hoja.columnaInicial ?? 0))}${titulo ? ` «${titulo.slice(0, 40)}»` : ""}`;
  };
  const rangos = new Set((spec.familias?.edades ?? []).map((e) => e.columna));
  const modo = modoClasificadorDe(spec);
  const conFormula = tieneValorFormula(spec);
  // La propuesta solo se compara si lee la hoja desde la misma fila de títulos.
  const mismaLectura = sugerido.filaEncabezado === spec.filaEncabezado;

  const revisarContenido = (rol: RolColumna): RevisionCampo | null => {
    const actual = spec.columnas[rol.nombre] ?? 0;
    const propuesta = mismaLectura ? sugerido.columnas[rol.nombre] ?? 0 : 0;
    const aviso = (nivel: RevisionCampo["nivel"], detalle: string): RevisionCampo =>
      ({ campo: rol.nombre, etiqueta: rol.etiqueta, nivel, detalle, ...(propuesta >= 1 && propuesta !== actual ? { columna: propuesta } : {}) });
    const esClasificador = rol.nombre === descriptor.clasificador;
    const otra = propuesta >= 1 && propuesta !== actual ? ` La columna ${columna(propuesta)} parece la correcta.` : "";
    if (contradiceColumna(rol, actual, contenido)) {
      return aviso("corregir", `La columna ${columna(actual)} no trae lo que pide este campo.${otra}`);
    }
    if (contenido.sinDatos(actual)) {
      const texto = `La columna ${columna(actual)} está vacía en este archivo.`;
      return otra ? aviso("corregir", texto + otra) : aviso(rol.requerido ? "corregir" : "informa", `${texto}${rol.requerido ? "" : " Déjala si otro archivo del mismo formato la trae."}`);
    }
    // En la fila de la cuenta o del tercero, las filas de detalle no dicen nada de su columna.
    const enOtraFila = (esClasificador && modo !== "columna") || (ROLES_DEL_TERCERO.has(rol.nombre) && spec.terceroModo != null && spec.terceroModo !== "columna");
    if (!enOtraFila && otra && esCandidataDebil(rol, actual, contenido)) {
      return aviso("confirmar", `La columna ${columna(actual)} trae casi siempre el mismo dato o viene en cero.${otra}`);
    }
    // Quien ya lee el importe en NIIF no necesita que se le proponga el mismo en otra norma.
    if (otra && columnaEnNiif(contenido, propuesta) === actual) return null;
    if (otra) return aviso("informa", `Usas la columna ${columna(actual)}; el sistema propondría la ${columna(propuesta)}.`);
    if (mismaLectura && propuesta < 1) return aviso("informa", `Usas la columna ${columna(actual)}; el sistema dejaría este campo sin mapear.`);
    return null;
  };

  const avisos = new Map<string, RevisionCampo>();
  const delValor = (rol: RolColumna) => rol.nombre === descriptor.valor && conFormula;
  const mapeados = descriptor.columnas.filter((rol) => (spec.columnas[rol.nombre] ?? 0) >= 1);
  for (const rol of mapeados) {
    if (delValor(rol) || (rol.nombre === descriptor.clasificador && modo === "global")) continue;
    const r = revisarContenido(rol);
    if (r) avisos.set(rol.nombre, r);
  }

  // Lo que está sin mapear y el archivo parece traer. Si la columna ya la usa otro campo, solo cuenta
  // cuando ese campo está mal o la comparten de verdad (la fecha y el nombre de INDAER).
  const claves = new Set(rolesClave(descriptor, spec));
  for (const rol of descriptor.columnas) {
    if ((spec.columnas[rol.nombre] ?? 0) >= 1 || delValor(rol)) continue;
    const propuesta = mismaLectura ? sugerido.columnas[rol.nombre] ?? 0 : 0;
    const ocupada = mapeados.some((o) => spec.columnas[o.nombre] === propuesta && sugerido.columnas[o.nombre] !== propuesta && !avisos.has(o.nombre));
    if (propuesta >= 1 && !ocupada && !rangos.has(propuesta) && !contenido.sinDatos(propuesta)) {
      avisos.set(rol.nombre, { campo: rol.nombre, etiqueta: rol.etiqueta, nivel: claves.has(rol.nombre) ? "confirmar" : "informa", detalle: `Está sin mapear y la columna ${columna(propuesta)} parece traerlo.`, columna: propuesta });
    } else if (claves.has(rol.nombre)) {
      avisos.set(rol.nombre, { campo: rol.nombre, etiqueta: rol.etiqueta, nivel: "confirmar", detalle: "Está sin mapear. Si el archivo lo trae, indica en qué columna." });
    }
  }

  // Filas que suman y quedaron sin el dato que las identifica.
  const sinDato = (rol: RolColumna, cuantas: number) => {
    const previo = avisos.get(rol.nombre);
    if (previo?.nivel === "corregir" || sumadas.length === 0) return;
    if (cuantas < MINIMO_SIN_DATO && cuantas < sumadas.length) return;
    const parte = cuantas / sumadas.length;
    if (parte < PROPORCION_SIN_DATO) return;
    const todas = cuantas === sumadas.length;
    avisos.set(rol.nombre, {
      ...(previo ?? {}),
      campo: rol.nombre,
      etiqueta: rol.etiqueta,
      nivel: parte >= PROPORCION_CASI_TODAS ? "corregir" : "confirmar",
      detalle: `${todas ? "Ninguna" : `${entero(cuantas)} de ${entero(sumadas.length)}`} de las filas que suman ${todas ? "lo trae" : "no lo traen"}.${previo ? ` ${previo.detalle}` : ""}`,
    });
  };
  for (const nombre of rolesClave(descriptor, spec)) {
    const rol = descriptor.columnas.find((c) => c.nombre === nombre);
    if (!rol || (spec.columnas[nombre] ?? 0) < 1 || nombre === descriptor.clasificador) continue;
    sinDato(rol, sumadas.filter((f) => vacio(f.datos[nombre])).length);
  }
  if (modo !== "global") {
    const rol = descriptor.columnas.find((c) => c.nombre === descriptor.clasificador);
    if (rol && (spec.columnas[rol.nombre] ?? 0) >= 1) sinDato(rol, sumadas.filter((f) => vacio(f.clasificador)).length);
  }
  return descriptor.columnas.flatMap((rc) => avisos.get(rc.nombre) ?? []);
}
