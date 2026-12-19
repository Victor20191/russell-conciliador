// Base gravable calculada (AutoReteICA · «Revisar») — puro, sin BD.
//
// Hay formularios que no traen la base gravable (Bucaramanga): traen la autorretención por tipo
// («por venta de bienes», «por venta de servicios», «otras autorretenciones») y la base se despeja con
// la tarifa de cada una: base = valor del renglón ÷ tarifa. Quien revisa marca la base «No viene»,
// escoge de qué renglones se calcula (hasta tres) y escribe la tarifa, por mil, de los que traen valor:
// 2.100.000 ÷ 4,2 por mil (0,0042) = 500.000.000. Al confirmar, ese resultado se guarda como el campo 4.
//
// Se recuerda para la siguiente declaración: los renglones, por municipio (los de su última
// confirmada, de cualquier cliente); la tarifa de cada renglón, por cliente y municipio (depende de la
// actividad del cliente).

import { llaveComparableIca, llavesCasiIgualesIca, mismoRenglonSinRotuloIca } from "./homologacion";
import { convertirImporte } from "./numeros";

/** Con cuántos renglones, como máximo, se calcula la base. */
export const MAX_FUENTES_BASE_ICA = 3;
/** Una tarifa por mil mayor que esta no existe: es un error al escribirla. */
export const TARIFA_MAXIMA_POR_MIL_ICA = 1000;
/** Fuera de este rango la tarifa es muy rara: la pantalla pregunta, no lo impide. */
export const TARIFA_USUAL_POR_MIL_ICA = { minima: 0.1, maxima: 50 } as const;

/** Un renglón del que se calcula la base: su valor dividido por su tarifa (por mil). */
export type FuenteBaseIca = { orden: number; tarifaPorMil: number | null };

export type BaseCalculadaIca = {
  fuentes: FuenteBaseIca[];
  /** Renglones con los que se calculaba en la última confirmada del municipio y que no están en esta lectura. */
  sinEncontrar: string[];
};

/** Lo que estas funciones necesitan de un renglón de la declaración. */
export type RenglonParaBaseIca = {
  orden: number;
  renglon: string | null;
  rotulo: string;
  columna: string | null;
  valorTexto: string;
  valor: number | null;
  llave: string;
  digitado?: boolean;
};

// ---------------------------------------------------------------------------------------------
// Tarifa
// ---------------------------------------------------------------------------------------------

export const tarifaValidaIca = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= TARIFA_MAXIMA_POR_MIL_ICA;

/** «4,2» o «4.2» (por mil) → 4.2; null si no es una tarifa. Hasta seis decimales. */
export function leerTarifaPorMilIca(texto: string | null | undefined): number | null {
  const t = String(texto ?? "").replace(/\s+/g, "");
  if (!/^\d{1,4}(?:[.,]\d{1,6})?$/.test(t)) return null;
  const n = Number(t.replace(",", "."));
  return tarifaValidaIca(n) ? n : null;
}

/** ¿La tarifa está fuera de lo usual? Casi siempre es el factor (0,0042) escrito donde va el por mil (4,2). */
export const tarifaRaraIca = (tarifaPorMil: number) => tarifaPorMil < TARIFA_USUAL_POR_MIL_ICA.minima || tarifaPorMil > TARIFA_USUAL_POR_MIL_ICA.maxima;

/** «4,2»: la tarifa por mil como se escribe. */
export const textoTarifaIca = (tarifaPorMil: number) => tarifaPorMil.toLocaleString("es-CO", { maximumFractionDigits: 6, useGrouping: false });

/** «0,0042»: el factor por el que se divide (4,2 por mil). */
export const textoFactorIca = (tarifaPorMil: number) => (tarifaPorMil / 1000).toLocaleString("es-CO", { maximumFractionDigits: 9, useGrouping: false });

// ---------------------------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------------------------

/** El valor de un renglón para el cálculo: el suyo o, si su campo no es de dinero, el importe que trae escrito. */
export const valorRenglonBaseIca = (r: Pick<RenglonParaBaseIca, "valor" | "valorTexto">): number | null => r.valor ?? convertirImporte(r.valorTexto);

/** La base de un renglón: su valor dividido por la tarifa, al peso. null sin valor o sin tarifa. */
export function baseDeRenglonIca(valor: number | null, tarifaPorMil: number | null): number | null {
  if (valor == null || !tarifaValidaIca(tarifaPorMil)) return null;
  const base = Math.round((valor * 1000) / tarifaPorMil);
  return base === 0 ? 0 : base;
}

export type FilaBaseCalculadaIca = {
  orden: number;
  renglon: string | null;
  rotulo: string;
  columna: string | null;
  /** El valor del renglón (null si no trae un importe). */
  valor: number | null;
  tarifaPorMil: number | null;
  /** Lo que aporta a la base; null si no trae valor (no suma) o si le falta la tarifa. */
  base: number | null;
  /** Trae valor y no tiene tarifa: la base no se puede calcular. */
  faltaTarifa: boolean;
};

export type CalculoBaseIca = {
  filas: FilaBaseCalculadaIca[];
  /** La base gravable, al peso; null si a algún renglón con valor le falta la tarifa o no hay renglones. */
  total: number | null;
  faltanTarifas: number;
};

/** La base calculada, renglón por renglón. Un renglón sin valor (o en 0) no suma y no pide tarifa. */
export function calcularBaseIca(renglones: readonly RenglonParaBaseIca[], base: BaseCalculadaIca): CalculoBaseIca {
  const porOrden = new Map(renglones.filter((r) => !r.digitado).map((r) => [r.orden, r]));
  const filas: FilaBaseCalculadaIca[] = base.fuentes.flatMap((f) => {
    const r = porOrden.get(f.orden);
    if (!r) return [];
    const valor = valorRenglonBaseIca(r);
    const conValor = valor != null && valor !== 0;
    const tarifaPorMil = tarifaValidaIca(f.tarifaPorMil) ? f.tarifaPorMil : null;
    return [
      {
        orden: r.orden,
        renglon: r.renglon?.trim() || null,
        rotulo: r.rotulo.trim(),
        columna: r.columna?.trim() || null,
        valor,
        tarifaPorMil,
        base: conValor ? baseDeRenglonIca(valor, tarifaPorMil) : null,
        faltaTarifa: conValor && tarifaPorMil == null,
      },
    ];
  });
  const faltanTarifas = filas.filter((f) => f.faltaTarifa).length;
  const total = filas.length === 0 || faltanTarifas > 0 ? null : filas.reduce((s, f) => s + (f.base ?? 0), 0);
  return { filas, total, faltanTarifas };
}

/**
 * Los renglones leídos que se ofrecen para calcular la base: los que traen un importe o vienen vacíos,
 * y los ya elegidos. Primero los que van a la autorretención (5), que es de donde sale; después los
 * demás (la lectura también trae el año, el NIT o un teléfono), cada grupo en el orden del formulario.
 */
export function candidatosBaseIca<T extends RenglonParaBaseIca & { campo: string | null }>(renglones: readonly T[], elegidos: ReadonlySet<number>): { autorretencion: T[]; demas: T[] } {
  const candidatos = renglones.filter((r) => !r.digitado && (elegidos.has(r.orden) || valorRenglonBaseIca(r) != null || r.valorTexto.trim() === ""));
  return { autorretencion: candidatos.filter((r) => r.campo === "autorretencion_ica"), demas: candidatos.filter((r) => r.campo !== "autorretencion_ica") };
}

/** «5 AUTORETENCIÓN POR VENTA DE BIENES · IND Y CIO»: el renglón como está en el formulario. */
export function nombreRenglonBaseIca(r: { renglon: string | null; rotulo: string; columna: string | null }): string {
  const limpio = (s: string | null | undefined) => String(s ?? "").replace(/\s+/g, " ").trim();
  const partes = [limpio(r.renglon), limpio(r.rotulo)].filter(Boolean).join(" ");
  return limpio(r.columna) ? `${partes} · ${limpio(r.columna)}` : partes;
}

// ---------------------------------------------------------------------------------------------
// Validación de lo que manda la pantalla
// ---------------------------------------------------------------------------------------------

const redondearTarifa = (n: number) => Math.round(n * 1e6) / 1e6;

/** ¿Dos cálculos son el mismo (los mismos renglones, en orden, con las mismas tarifas)? */
export function mismaBaseCalculadaIca(a: BaseCalculadaIca | null, b: BaseCalculadaIca | null): boolean {
  if (a == null || b == null) return a === b;
  return (
    a.fuentes.length === b.fuentes.length &&
    a.fuentes.every((f, i) => f.orden === b.fuentes[i]!.orden && f.tarifaPorMil === b.fuentes[i]!.tarifaPorMil) &&
    a.sinEncontrar.join("|") === b.sinEncontrar.join("|")
  );
}

/**
 * Revisa el cálculo que manda la pantalla contra los renglones leídos: de uno a tres renglones
 * distintos, que existan, y cada tarifa vacía o válida. Devuelve el cálculo limpio o el motivo.
 */
export function validarBaseCalculadaIca(
  renglones: readonly RenglonParaBaseIca[],
  pedida: { fuentes: readonly { orden: number; tarifaPorMil: number | null }[]; sinEncontrar?: readonly string[] },
): { ok: true; base: BaseCalculadaIca } | { ok: false; message: string } {
  const sinEncontrar = [...new Set((pedida.sinEncontrar ?? []).map((s) => String(s).replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean))].slice(0, MAX_FUENTES_BASE_ICA);
  if (pedida.fuentes.length > MAX_FUENTES_BASE_ICA) return { ok: false, message: `La base gravable se calcula con máximo ${MAX_FUENTES_BASE_ICA} renglones.` };
  if (pedida.fuentes.length === 0 && sinEncontrar.length === 0) return { ok: false, message: "Elige al menos un renglón para calcular la base gravable." };
  const leidos = new Map(renglones.filter((r) => !r.digitado).map((r) => [r.orden, r]));
  const vistos = new Set<number>();
  const fuentes: FuenteBaseIca[] = [];
  for (const f of pedida.fuentes) {
    const r = leidos.get(f.orden);
    if (!r) return { ok: false, message: "La declaración cambió mientras la revisabas. Recarga la página." };
    if (vistos.has(f.orden)) return { ok: false, message: `El renglón «${nombreRenglonBaseIca(r)}» está dos veces en el cálculo de la base gravable.` };
    vistos.add(f.orden);
    if (f.tarifaPorMil != null && !tarifaValidaIca(f.tarifaPorMil)) {
      return { ok: false, message: `La tarifa del renglón «${nombreRenglonBaseIca(r)}» no es válida: escríbela por mil (por ejemplo 4,2).` };
    }
    fuentes.push({ orden: f.orden, tarifaPorMil: f.tarifaPorMil == null ? null : redondearTarifa(f.tarifaPorMil) });
  }
  return { ok: true, base: { fuentes, sinEncontrar } };
}

// ---------------------------------------------------------------------------------------------
// Lo que se guarda en `base_calculada`
// ---------------------------------------------------------------------------------------------

/** Cada renglón va con su llave y su rótulo: así se reconoce en la siguiente declaración del municipio. */
export type FuenteBaseGuardadaIca = { orden: number; llave: string; renglon: string | null; rotulo: string; columna: string | null; tarifaPorMil: number | null };
export type BaseCalculadaGuardadaIca = { fuentes: FuenteBaseGuardadaIca[]; sinEncontrar: string[] };

export function baseCalculadaParaGuardarIca(renglones: readonly RenglonParaBaseIca[], base: BaseCalculadaIca | null): BaseCalculadaGuardadaIca | null {
  if (!base) return null;
  const leidos = new Map(renglones.filter((r) => !r.digitado).map((r) => [r.orden, r]));
  const fuentes = base.fuentes.flatMap((f) => {
    const r = leidos.get(f.orden);
    return r ? [{ orden: r.orden, llave: r.llave, renglon: r.renglon?.trim() || null, rotulo: r.rotulo.trim(), columna: r.columna?.trim() || null, tarifaPorMil: f.tarifaPorMil }] : [];
  });
  return fuentes.length === 0 && base.sinEncontrar.length === 0 ? null : { fuentes, sinEncontrar: [...base.sinEncontrar] };
}

const textoONull = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);

/** Un `base_calculada` guardado; null si no hay o no tiene la forma esperada. */
export function leerBaseCalculadaGuardadaIca(json: unknown): BaseCalculadaGuardadaIca | null {
  if (!json || typeof json !== "object") return null;
  const j = json as { fuentes?: unknown; sinEncontrar?: unknown };
  if (!Array.isArray(j.fuentes)) return null;
  const fuentes: FuenteBaseGuardadaIca[] = j.fuentes.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const f = x as Record<string, unknown>;
    if (typeof f.orden !== "number" || !Number.isInteger(f.orden) || typeof f.llave !== "string" || typeof f.rotulo !== "string") return [];
    return [{ orden: f.orden, llave: f.llave, renglon: textoONull(f.renglon), rotulo: f.rotulo, columna: textoONull(f.columna), tarifaPorMil: tarifaValidaIca(f.tarifaPorMil) ? f.tarifaPorMil : null }];
  });
  const sinEncontrar = Array.isArray(j.sinEncontrar) ? j.sinEncontrar.filter((s): s is string => typeof s === "string" && s.trim() !== "") : [];
  return fuentes.length === 0 && sinEncontrar.length === 0 ? null : { fuentes: fuentes.slice(0, MAX_FUENTES_BASE_ICA), sinEncontrar: sinEncontrar.slice(0, MAX_FUENTES_BASE_ICA) };
}

/** El cálculo guardado, sobre los renglones de hoy: cada uno por su orden si conserva la llave, o por su llave. */
export function baseCalculadaDeGuardadaIca(renglones: readonly RenglonParaBaseIca[], guardada: BaseCalculadaGuardadaIca | null): BaseCalculadaIca | null {
  if (!guardada) return null;
  const leidos = renglones.filter((r) => !r.digitado);
  const usados = new Set<number>();
  const fuentes: FuenteBaseIca[] = [];
  for (const g of guardada.fuentes) {
    const r = leidos.find((x) => x.orden === g.orden && x.llave === g.llave && !usados.has(x.orden)) ?? leidos.find((x) => x.llave === g.llave && !usados.has(x.orden));
    if (!r) continue;
    usados.add(r.orden);
    fuentes.push({ orden: r.orden, tarifaPorMil: g.tarifaPorMil });
  }
  return fuentes.length === 0 && guardada.sinEncontrar.length === 0 ? null : { fuentes, sinEncontrar: [...guardada.sinEncontrar] };
}

// ---------------------------------------------------------------------------------------------
// Lo que se recuerda
// ---------------------------------------------------------------------------------------------

export type MemoriaBaseCalculadaIca = {
  /** Los renglones con los que se calculó en la última confirmada del municipio (de cualquier cliente). */
  fuentes: readonly Pick<FuenteBaseGuardadaIca, "llave" | "renglon" | "rotulo" | "columna">[];
  /** La tarifa de cada renglón (por su llave como se compara) en las confirmadas del cliente en el municipio. */
  tarifas: Readonly<Record<string, number>>;
};

/**
 * La tarifa de cada renglón en los cálculos guardados, de la confirmada más reciente a la más vieja:
 * gana la primera que la traiga. Un mes en que el renglón vino en 0 no trae tarifa y no la borra.
 */
export function tarifasRecordadasIca(guardadas: readonly (BaseCalculadaGuardadaIca | null)[]): Record<string, number> {
  const tarifas: Record<string, number> = {};
  for (const g of guardadas) {
    for (const f of g?.fuentes ?? []) {
      const llave = llaveComparableIca(f.llave);
      if (f.tarifaPorMil != null && tarifas[llave] === undefined) tarifas[llave] = f.tarifaPorMil;
    }
  }
  return tarifas;
}

/** El renglón de esta lectura que corresponde a uno recordado: la misma llave, la misma como se compara, casi igual o el mismo número sin rótulo. */
function renglonRecordado(leidos: readonly RenglonParaBaseIca[], usados: ReadonlySet<number>, m: MemoriaBaseCalculadaIca["fuentes"][number]): RenglonParaBaseIca | undefined {
  const libres = leidos.filter((r) => !usados.has(r.orden));
  const comparable = llaveComparableIca(m.llave);
  return (
    libres.find((r) => r.llave === m.llave) ??
    libres.find((r) => llaveComparableIca(r.llave) === comparable) ??
    libres.find((r) => llavesCasiIgualesIca(r.llave, m.llave)) ??
    libres.find((r) => mismoRenglonSinRotuloIca(r.llave, r.renglon, { llave: m.llave, renglon: m.renglon }))
  );
}

/**
 * El cálculo que se propone en una declaración sin revisar: los renglones recordados que están en
 * esta lectura, con la tarifa recordada del cliente. Los que no están se avisan (`sinEncontrar`).
 * null si no hay nada recordado.
 */
export function proponerBaseCalculadaIca(renglones: readonly RenglonParaBaseIca[], memoria: MemoriaBaseCalculadaIca | null | undefined): BaseCalculadaIca | null {
  if (!memoria || memoria.fuentes.length === 0) return null;
  const leidos = renglones.filter((r) => !r.digitado);
  const usados = new Set<number>();
  const fuentes: FuenteBaseIca[] = [];
  const sinEncontrar: string[] = [];
  for (const m of memoria.fuentes.slice(0, MAX_FUENTES_BASE_ICA)) {
    const r = renglonRecordado(leidos, usados, m);
    if (!r) {
      sinEncontrar.push(nombreRenglonBaseIca(m));
      continue;
    }
    usados.add(r.orden);
    const tarifa = memoria.tarifas[llaveComparableIca(m.llave)] ?? memoria.tarifas[llaveComparableIca(r.llave)];
    fuentes.push({ orden: r.orden, tarifaPorMil: tarifaValidaIca(tarifa) ? tarifa : null });
  }
  return { fuentes, sinEncontrar };
}

// ---------------------------------------------------------------------------------------------
// Controles
// ---------------------------------------------------------------------------------------------

/** Lo que el cálculo deja pendiente: una tarifa que falta (impide confirmar) o un renglón recordado que no está (avisa). */
export function pendientesBaseCalculadaIca(renglones: readonly RenglonParaBaseIca[], base: BaseCalculadaIca | null): { sinTarifa: string[]; sinEncontrar: string[]; sinRenglones: boolean } {
  if (!base) return { sinTarifa: [], sinEncontrar: [], sinRenglones: false };
  const calculo = calcularBaseIca(renglones, base);
  return { sinTarifa: calculo.filas.filter((f) => f.faltaTarifa).map(nombreRenglonBaseIca), sinEncontrar: [...base.sinEncontrar], sinRenglones: calculo.filas.length === 0 };
}
