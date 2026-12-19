/**
 * AutoReteICA · municipios y períodos (puro, sin BD).
 *
 * - La LLAVE de un municipio es «NOMBRE|DEPARTAMENTO» sin tildes, en mayúsculas, sin puntuación y con
 *   los espacios colapsados (`municipio_ica.llave`, única). Así «Itagüí · Antioquia» e «ITAGUI ·
 *   antioquia» son el mismo y no se pueden repetir.
 * - El departamento se valida y se escribe con la lista fija de los 32 departamentos más Bogotá,
 *   D. C. (`DEPARTAMENTOS`): lo que llega del Excel («Bogota DC», «Valle», «Guajira») se lleva a su
 *   nombre oficial antes de armar la llave.
 * - Al agregar un municipio se buscan los parecidos del catálogo: la misma llave no se deja guardar;
 *   el mismo nombre en otro departamento es un homónimo (Armenia, Rionegro, Barbosa) y solo se
 *   informa; un nombre casi igual (una letra de diferencia, dos letras cambiadas de lugar o solo los
 *   espacios) es un aviso que el usuario confirma.
 * - El período se guarda por su MES FINAL (D5): el bimestre 4 es el 8. No depende de la
 *   periodicidad, así que un municipio que cambia de periodicidad dentro del año no rompe nada.
 */

import { etiquetaPeriodo, mesesCorteValidos, periodosEsperados } from "@/lib/impuestos/periodicidad";

// ---------------------------------------------------------------------------------------------
// Texto normalizado y llave
// ---------------------------------------------------------------------------------------------

/** Sin tildes, en mayúsculas, la puntuación como espacio y los espacios colapsados. */
export function normalizarTextoMunicipio(texto: string | null | undefined): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** El texto normalizado sin espacios: «D. C.», «D.C.» y «DC» quedan iguales. */
function compacto(texto: string): string {
  return normalizarTextoMunicipio(texto).replace(/ /g, "");
}

/** El nombre como se muestra: el que escribió el usuario, sin espacios sobrantes. */
export function limpiarNombreMunicipio(nombre: string | null | undefined): string {
  return String(nombre ?? "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------------------------
// Departamentos
// ---------------------------------------------------------------------------------------------

export type Departamento = {
  /** Nombre oficial, como se guarda y se muestra. */
  nombre: string;
  /** Código DANE del departamento: los dos primeros dígitos del código de sus municipios. */
  codigoDane: string;
  /** Otras formas de escribirlo que se aceptan del Excel. */
  alias?: readonly string[];
};

/** Los 32 departamentos y Bogotá, D. C., en orden alfabético. */
export const DEPARTAMENTOS: readonly Departamento[] = [
  { nombre: "Amazonas", codigoDane: "91" },
  { nombre: "Antioquia", codigoDane: "05" },
  { nombre: "Arauca", codigoDane: "81" },
  { nombre: "Atlántico", codigoDane: "08" },
  {
    nombre: "Bogotá, D. C.",
    codigoDane: "11",
    alias: ["Bogotá", "Bogotá Distrito Capital", "Distrito Capital", "Distrito Capital de Bogotá", "Santafé de Bogotá", "Santa Fe de Bogotá"],
  },
  { nombre: "Bolívar", codigoDane: "13" },
  { nombre: "Boyacá", codigoDane: "15" },
  { nombre: "Caldas", codigoDane: "17" },
  { nombre: "Caquetá", codigoDane: "18" },
  { nombre: "Casanare", codigoDane: "85" },
  { nombre: "Cauca", codigoDane: "19" },
  { nombre: "Cesar", codigoDane: "20" },
  { nombre: "Chocó", codigoDane: "27" },
  { nombre: "Córdoba", codigoDane: "23" },
  { nombre: "Cundinamarca", codigoDane: "25" },
  { nombre: "Guainía", codigoDane: "94" },
  { nombre: "Guaviare", codigoDane: "95" },
  { nombre: "Huila", codigoDane: "41" },
  { nombre: "La Guajira", codigoDane: "44", alias: ["Guajira"] },
  { nombre: "Magdalena", codigoDane: "47" },
  { nombre: "Meta", codigoDane: "50" },
  { nombre: "Nariño", codigoDane: "52" },
  { nombre: "Norte de Santander", codigoDane: "54", alias: ["Norte Santander", "N. de Santander", "N. Santander"] },
  { nombre: "Putumayo", codigoDane: "86" },
  { nombre: "Quindío", codigoDane: "63" },
  { nombre: "Risaralda", codigoDane: "66" },
  {
    nombre: "San Andrés, Providencia y Santa Catalina",
    codigoDane: "88",
    alias: ["San Andrés", "San Andrés y Providencia", "San Andrés Islas", "Archipiélago de San Andrés, Providencia y Santa Catalina"],
  },
  { nombre: "Santander", codigoDane: "68" },
  { nombre: "Sucre", codigoDane: "70" },
  { nombre: "Tolima", codigoDane: "73" },
  { nombre: "Valle del Cauca", codigoDane: "76", alias: ["Valle"] },
  { nombre: "Vaupés", codigoDane: "97" },
  { nombre: "Vichada", codigoDane: "99" },
];

const DEPARTAMENTO_POR_CLAVE: ReadonlyMap<string, Departamento> = new Map(
  DEPARTAMENTOS.flatMap((d) => [d.nombre, ...(d.alias ?? [])].map((forma) => [compacto(forma), d] as const)),
);

/** El departamento de la lista que corresponde al texto, sin importar tildes, mayúsculas ni puntuación. */
export function departamentoCanonico(texto: string | null | undefined): Departamento | null {
  const clave = compacto(texto ?? "");
  return clave ? (DEPARTAMENTO_POR_CLAVE.get(clave) ?? null) : null;
}

/**
 * Llave única del municipio: nombre y departamento normalizados. El departamento se lleva primero a
 * su nombre oficial («Bogota DC» → «Bogotá, D. C.»), así cualquier forma de escribirlo da la misma llave.
 */
export function llaveMunicipio(nombre: string, departamento: string): string {
  const depto = departamentoCanonico(departamento)?.nombre ?? departamento;
  return `${normalizarTextoMunicipio(nombre)}|${normalizarTextoMunicipio(depto)}`;
}

/** La parte del nombre de una llave («ITAGUI|ANTIOQUIA» → «ITAGUI»). */
export function nombreDeLlave(llave: string): string {
  return llave.split("|")[0] ?? "";
}

/**
 * El código DANE del municipio es opcional; si viene, son 5 dígitos y empieza por el código del
 * departamento (Medellín 05001, Neiva 41001). Devuelve el problema o null.
 */
export function problemaCodigoDane(codigo: string | null | undefined, departamento: string): string | null {
  const limpio = String(codigo ?? "").trim();
  if (limpio === "") return null;
  if (!/^\d{5}$/.test(limpio)) return "El código DANE del municipio tiene 5 dígitos (por ejemplo, 05001 para Medellín).";
  const depto = departamentoCanonico(departamento);
  if (depto && !limpio.startsWith(depto.codigoDane)) {
    const otro = DEPARTAMENTOS.find((d) => limpio.startsWith(d.codigoDane));
    return `El código DANE ${limpio} ${otro ? `es de ${otro.nombre}` : "no es de ningún departamento"}: los municipios de ${depto.nombre} empiezan por ${depto.codigoDane}.`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Municipios parecidos
// ---------------------------------------------------------------------------------------------

export type MunicipioCatalogo = { id: number; nombre: string; departamento: string; llave: string; activo: boolean };

/**
 * - `repetido`: la misma llave. No se deja guardar.
 * - `homonimo`: el mismo nombre normalizado en otro departamento. Solo se informa.
 * - `parecido`: un nombre casi igual. Se avisa y el usuario confirma.
 */
export type TipoParecido = "repetido" | "homonimo" | "parecido";

export type MunicipioParecido = { municipio: MunicipioCatalogo; tipo: TipoParecido };

/** Distancia de edición con transposición de dos letras vecinas («Itagiu» e «Itagui» están a 1). */
export function distanciaEdicion(a: string, b: string): number {
  if (a === b) return 0;
  const filas = a.length + 1;
  const columnas = b.length + 1;
  const d: number[][] = Array.from({ length: filas }, (_, i) => Array.from({ length: columnas }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < filas; i++) {
    for (let j = 1; j < columnas; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + costo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Largo mínimo para avisar por una letra de diferencia: con menos, cualquier nombre corto se parecería. */
const LARGO_MINIMO_PARECIDO = 4;

/**
 * ¿Dos nombres ya normalizados son casi iguales? Solo cambian los espacios («SANTA MARTA» y
 * «SANTAMARTA») o hay una letra de diferencia o dos letras vecinas cambiadas de lugar.
 */
export function nombresCasiIguales(a: string, b: string): boolean {
  const ca = a.replace(/ /g, "");
  const cb = b.replace(/ /g, "");
  if (ca === "" || cb === "") return false;
  if (ca === cb) return true;
  if (Math.min(ca.length, cb.length) < LARGO_MINIMO_PARECIDO) return false;
  return Math.abs(ca.length - cb.length) <= 1 && distanciaEdicion(ca, cb) <= 1;
}

const ORDEN_TIPO: Record<TipoParecido, number> = { repetido: 0, parecido: 1, homonimo: 2 };

/**
 * Los municipios del catálogo que se parecen al que se va a agregar o editar (`excluirId`: el que se
 * edita). Primero el repetido, luego los parecidos y al final los homónimos.
 */
export function municipiosParecidos(
  candidato: { nombre: string; departamento: string },
  catalogo: readonly MunicipioCatalogo[],
  excluirId?: number | null,
): MunicipioParecido[] {
  const nombre = normalizarTextoMunicipio(candidato.nombre);
  if (nombre === "") return [];
  const llave = llaveMunicipio(candidato.nombre, candidato.departamento);
  const salida: MunicipioParecido[] = [];
  for (const m of catalogo) {
    if (excluirId != null && m.id === excluirId) continue;
    const otro = nombreDeLlave(m.llave);
    if (m.llave === llave) salida.push({ municipio: m, tipo: "repetido" });
    else if (otro === nombre) salida.push({ municipio: m, tipo: "homonimo" });
    else if (nombresCasiIguales(nombre, otro)) salida.push({ municipio: m, tipo: "parecido" });
  }
  return salida.sort(
    (x, y) => ORDEN_TIPO[x.tipo] - ORDEN_TIPO[y.tipo] || x.municipio.nombre.localeCompare(y.municipio.nombre, "es") || x.municipio.departamento.localeCompare(y.municipio.departamento, "es"),
  );
}

/** «Itagüí · Antioquia», con «(inactivo)» si no está activo. */
export function nombreCompletoMunicipio(m: Pick<MunicipioCatalogo, "nombre" | "departamento"> & { activo?: boolean }): string {
  return `${m.nombre} · ${m.departamento}${m.activo === false ? " (inactivo)" : ""}`;
}

/** El texto del aviso de un parecido, para la pantalla y para la carga masiva. */
export function mensajeParecido(p: MunicipioParecido): string {
  const existente = `«${nombreCompletoMunicipio(p.municipio)}»`;
  switch (p.tipo) {
    case "repetido":
      return `Ya existe ${existente}: sin tildes, mayúsculas ni puntuación se escribe igual. No se puede repetir.`;
    case "homonimo":
      return `También existe ${existente}. Es otro municipio con el mismo nombre: revisa que el departamento sea el correcto.`;
    case "parecido":
      return `Se parece a ${existente}. Si es el mismo, usa ese en vez de crear otro.`;
  }
}

// ---------------------------------------------------------------------------------------------
// Periodicidad y período por mes final (D5)
// ---------------------------------------------------------------------------------------------

export const PERIODICIDADES_ICA = ["Mensual", "Bimestral"] as const;
/** Largo máximo de la nota de un municipio del cliente. */
export const MAX_NOTA_MUNICIPIO_CLIENTE = 500;
export type PeriodicidadIca = (typeof PERIODICIDADES_ICA)[number];

export function esPeriodicidadIca(valor: unknown): valor is PeriodicidadIca {
  return typeof valor === "string" && (PERIODICIDADES_ICA as readonly string[]).includes(valor);
}

/** «mensual», «MENSUAL», «Bimestre», «bim»… → la periodicidad; null si no se reconoce. */
export function normalizarPeriodicidadIca(texto: string | null | undefined): PeriodicidadIca | null {
  const t = normalizarTextoMunicipio(texto);
  if (t === "") return null;
  if (t.startsWith("BIM") || t === "BIMESTRAL") return "Bimestral";
  if (t.startsWith("MENS") || t === "MES") return "Mensual";
  return null;
}

/** Meses en que cierra un período: mensual del 1 al 12; bimestral 2, 4, 6, 8, 10 y 12. */
export function mesesFinalesValidos(periodicidad: PeriodicidadIca): number[] {
  return mesesCorteValidos(periodicidad);
}

export function esMesFinalValido(periodicidad: PeriodicidadIca, mesFinal: number): boolean {
  return mesesFinalesValidos(periodicidad).includes(mesFinal);
}

const NOMBRES_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] as const;

/** «agosto»: el nombre del mes en minúscula (para frases). */
export function nombreMes(mes: number): string {
  return NOMBRES_MES[mes - 1] ?? `mes ${mes}`;
}

/**
 * Nombre legible del período a partir de su mes final: «Agosto» (mensual) o «Bimestre 04 ·
 * Julio-Agosto» (bimestral). Un mes que no cierra un período de esa periodicidad se nombra solo
 * por el mes.
 */
export function etiquetaMesFinal(periodicidad: PeriodicidadIca, mesFinal: number): string {
  if (!esMesFinalValido(periodicidad, mesFinal)) return `Mes ${mesFinal}`;
  return periodicidad === "Bimestral" ? etiquetaPeriodo("Bimestral", mesFinal / 2) : etiquetaPeriodo("Mensual", mesFinal);
}

/** Los períodos del año de una periodicidad, por su mes final y con su nombre. */
export function periodosDelAnio(periodicidad: PeriodicidadIca): { mesFinal: number; etiqueta: string }[] {
  return periodosEsperados(periodicidad, 12).map((p) => ({ mesFinal: p.mesFin, etiqueta: etiquetaMesFinal(periodicidad, p.mesFin) }));
}

/** Qué meses cierran un período, en palabras («febrero, abril, junio, agosto, octubre y diciembre»). */
export function mesesFinalesEnPalabras(periodicidad: PeriodicidadIca): string {
  const meses = mesesFinalesValidos(periodicidad).map(nombreMes);
  return meses.length > 1 ? `${meses.slice(0, -1).join(", ")} y ${meses.at(-1)}` : (meses[0] ?? "");
}

/** «AGO», «AGOS», «AGOST» y «AGOSTO»: el nombre y sus abreviaturas desde tres letras (ninguna se repite entre meses). */
const conAbreviaturas = (nombre: string, mes: number): (readonly [string, number])[] =>
  Array.from({ length: nombre.length - 2 }, (_, i) => [nombre.slice(0, i + 3), mes] as const);

const MES_POR_PALABRA: ReadonlyMap<string, number> = new Map([
  ...NOMBRES_MES.flatMap((m, i) => conAbreviaturas(normalizarTextoMunicipio(m), i + 1)),
  ...conAbreviaturas("SETIEMBRE", 9),
]);

/** El mes de una palabra ya normalizada («AGOSTO», «AGO», «AGOST», «SETIEMBRE»); null si no es un mes. */
export function mesDePalabra(palabra: string): number | null {
  return MES_POR_PALABRA.get(palabra) ?? null;
}

/**
 * El mes final escrito en una celda: un número del 1 al 12 («8», «08»), el nombre del mes o el del
 * período («Agosto», «Bimestre 04 · Julio-Agosto»: cuenta el último mes) o el bimestre por su
 * número («Bimestre 4», «BIM 4» → 8). null si no se reconoce.
 */
export function mesFinalDesdeTexto(texto: string | null | undefined): number | null {
  const crudo = String(texto ?? "").trim();
  if (crudo === "") return null;
  if (/^\d{1,2}(\.0+)?$/.test(crudo)) {
    const n = Number(crudo);
    return n >= 1 && n <= 12 ? n : null;
  }
  const palabras = normalizarTextoMunicipio(crudo).split(" ");
  const meses = palabras.map((p) => MES_POR_PALABRA.get(p)).filter((m): m is number => m != null);
  if (meses.length > 0) return meses[meses.length - 1]!;
  const bimestre = /^BIM[A-Z]*$/.test(palabras[0] ?? "") ? Number(palabras[1]) : NaN;
  if (Number.isInteger(bimestre) && bimestre >= 1 && bimestre <= 6) return bimestre * 2;
  return null;
}
