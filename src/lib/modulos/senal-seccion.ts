// Cómo se distingue el RENGLÓN DE TÍTULO (modo «seccion» del agrupador) de los renglones que
// agrupa. El motor reconoce siempre la negrita de la celda del agrupador; además puede mirar una
// columna mapeada que venga VACÍA en el título y llena en los renglones de abajo, para archivos
// sin negrita. Lógica pura: la usan el editor de patrones y de la carga, Configuración → Perfiles
// de carga y la validación del spec.
//
// La pantalla pregunta por una sola opción: «Por la negrita» (ninguna columna viene vacía, como
// NATUFAR: «01 · SALARIO BASICO» con su total) o «Viene vacía la columna X». Antes el selector
// partía de «descripcion», un campo que solo existe en Inventarios: en los demás módulos mostraba
// la primera opción sin haberla guardado y el patrón no dejaba guardar.
import type { SpecModulo } from "./extraccion/esquema";

/** Valor de la opción «Por la negrita» en el selector (no choca con ningún nombre de rol). */
export const SENAL_NEGRITA = "__negrita";

type SpecSenal = Pick<SpecModulo, "columnas" | "seccionColumnaVaciaRol" | "seccionSenal">;
type RolSenal = { nombre: string; etiqueta: string };
type Celda = string | number | boolean | null | undefined;

export type OpcionSenalSeccion = {
  /** `SENAL_NEGRITA` o el nombre del rol que se guarda en `seccionColumnaVaciaRol`. */
  valor: string;
  etiqueta: string;
  /** Columna (1-based de la grilla) que se mira; 0 para la negrita. */
  columna: number;
};

const texto = (v: Celda): string => String(v ?? "").trim();

/**
 * Opciones del selector: la negrita y una por COLUMNA mapeada distinta de la del agrupador. Dos
 * campos en la misma columna (Nómina: «Concepto» y «Empleado» en la C) son una sola opción: dan
 * lo mismo. Un campo sin mapear no se ofrece: no podría venir vacío en ningún renglón.
 */
export function opcionesSenalSeccion(
  roles: readonly RolSenal[],
  spec: SpecSenal,
  clasificadorRol: string,
  letra: (columna: number) => string,
): OpcionSenalSeccion[] {
  const colClasif = spec.columnas[clasificadorRol] ?? 0;
  const porColumna = new Map<number, RolSenal[]>();
  for (const rol of roles) {
    const col = spec.columnas[rol.nombre] ?? 0;
    if (rol.nombre === clasificadorRol || col < 1 || col === colClasif) continue;
    porColumna.set(col, [...(porColumna.get(col) ?? []), rol]);
  }
  const columnas = [...porColumna.entries()]
    .sort(([a], [b]) => a - b)
    .map(([columna, deLaColumna]) => ({
      valor: deLaColumna[0].nombre,
      etiqueta: `Viene vacía la columna ${letra(columna)} (${deLaColumna.map((r) => `«${r.etiqueta}»`).join(" / ")})`,
      columna,
    }));
  return [{ valor: SENAL_NEGRITA, etiqueta: "Por la negrita (ninguna columna viene vacía)", columna: 0 }, ...columnas];
}

/**
 * La opción que el spec tiene elegida, entre las que se ofrecen; `""` si no hay una válida (sin
 * elegir, o un campo que ya no está mapeado). Nunca se muestra una opción que no esté guardada.
 */
export function valorSenalSeccion(spec: SpecSenal, opciones: readonly OpcionSenalSeccion[]): string {
  const rol = spec.seccionColumnaVaciaRol?.trim();
  if (rol) {
    const col = spec.columnas[rol] ?? 0;
    return opciones.find((o) => o.columna >= 1 && o.columna === col)?.valor ?? "";
  }
  return spec.seccionSenal?.includes("negrita") ? SENAL_NEGRITA : "";
}

/** El spec con la señal elegida: la negrita sola, o la columna vacía (la negrita cuenta igual). */
export function conSenalSeccion<T extends SpecSenal>(spec: T, valor: string): T {
  if (valor === SENAL_NEGRITA) return { ...spec, seccionColumnaVaciaRol: undefined, seccionSenal: ["negrita"] };
  if (!valor) return { ...spec, seccionColumnaVaciaRol: undefined, seccionSenal: undefined };
  return { ...spec, seccionColumnaVaciaRol: valor, seccionSenal: undefined };
}

/** Sin señal: el spec queda sin los campos del modo sección (al salir de ese modo). */
export function sinSenalSeccion<T extends SpecSenal>(spec: T): T {
  return { ...spec, seccionColumnaVaciaRol: undefined, seccionSenal: undefined };
}

/**
 * Señal que se propone al elegir «En un renglón de título», mirando la muestra: la primera columna
 * ofrecida que viene vacía en algunos renglones con agrupador y llena en más renglones de los que
 * viene vacía (los títulos son pocos). Si ninguna cumple —el título trae todas sus columnas—, la
 * negrita.
 */
export function sugerirSenalSeccion(
  muestraFilas: readonly (readonly Celda[])[],
  spec: SpecSenal,
  clasificadorRol: string,
  opciones: readonly OpcionSenalSeccion[],
): string {
  const colClasif = spec.columnas[clasificadorRol] ?? 0;
  if (colClasif < 1) return SENAL_NEGRITA;
  const conAgrupador = muestraFilas.filter((f) => texto(f[colClasif - 1]) !== "");
  const elegida = opciones.find((o) => {
    if (o.columna < 1) return false;
    const vacias = conAgrupador.filter((f) => texto(f[o.columna - 1]) === "").length;
    const llenas = conAgrupador.length - vacias;
    return vacias >= 1 && llenas > vacias;
  });
  return elegida?.valor ?? SENAL_NEGRITA;
}

/** Cómo se describe la señal guardada (Configuración → Perfiles de carga). */
export function descripcionSenalSeccion(spec: SpecSenal, roles: readonly RolSenal[]): string {
  const rol = spec.seccionColumnaVaciaRol?.trim();
  if (rol) return `Por la negrita o porque viene vacía la columna de «${roles.find((r) => r.nombre === rol)?.etiqueta ?? rol}»`;
  return spec.seccionSenal?.includes("negrita") ? "Por la negrita" : "Sin definir";
}
