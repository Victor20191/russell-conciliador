// Auxiliar de ingresos frente a la clase 4 del balance cerrado, cuenta por cuenta — puro, sin BD.
//
// El balance comprueba que el auxiliar esté completo: se comparan los dos totales, también con las
// cuentas excluidas de la base. Si no coinciden, aquí se ve en qué cuentas está la diferencia y cada una
// se explica con una marca (clave «balance:42100101»), con las reglas de las marcas de los municipios.
// Las cuentas excluidas son una sola lista: se restan del auxiliar y del balance.
import type { NivelAlerta } from "@/lib/alertas/nivel";
import { requiereMarcaPorUmbral } from "@/lib/balance/umbrales-alertas";
import { bajoUmbral, explicarFila, marcasPorFila, type MarcaFila, type MarcaGuardada, type MarcasFila } from "@/lib/impuestos/retencion/marcas";
import { centavosIca, textoDeCentavosIca } from "./completitud";
import type { RenglonDetalleIca } from "./conciliacion";
import { claveBalanceIca, cuentaDeClaveIca } from "./marcas-conciliacion";

const CERO = BigInt(0);

export type EstadoCuentaBalanceIca = "cuadra" | "informativa" | "explicada" | "por_explicar" | "sin_auxiliar" | "sin_balance";

export const ROTULO_CUENTA_BALANCE_ICA: Record<EstadoCuentaBalanceIca, string> = {
  cuadra: "Cuadra",
  informativa: "Diferencia informativa",
  explicada: "Explicada",
  por_explicar: "Por explicar",
  sin_auxiliar: "No está en el auxiliar",
  sin_balance: "No está en el balance",
};

export const NIVEL_CUENTA_BALANCE_ICA: Record<EstadoCuentaBalanceIca, NivelAlerta> = {
  cuadra: "resuelta",
  informativa: "informativa",
  explicada: "resuelta",
  por_explicar: "accion",
  sin_auxiliar: "bloquea",
  sin_balance: "bloquea",
};

/** ¿La cuenta pide una explicación? */
export const cuentaPorExplicarIca = (estado: EstadoCuentaBalanceIca) => estado === "por_explicar" || estado === "sin_auxiliar" || estado === "sin_balance";

export type FilaBalanceIca = {
  cuenta: string;
  nombre: string | null;
  /** Cuántas cuentas más detalladas de uno de los dos se sumaron para compararla; 0 si los dos traen la misma. */
  sumadas: number;
  /** null: no la trae. */
  auxiliar: string | null;
  balance: string | null;
  /** Auxiliar − balance. */
  diferencia: string;
  excluida: boolean;
  estado: EstadoCuentaBalanceIca;
  marcas: MarcasFila;
};

export type EstadoBalanceIca = "coincide" | "explicada" | "no_coincide";

export const ROTULO_BALANCE_ICA: Record<EstadoBalanceIca, string> = {
  coincide: "Coincide con el auxiliar",
  explicada: "Diferencia explicada",
  no_coincide: "No coincide con el auxiliar",
};

export type ComparacionBalanceIca = {
  total: string;
  /** Saldo de las cuentas excluidas de la base, y lo que queda sin ellas. */
  excluido: string;
  base: string;
  /** Auxiliar − balance, con todas las cuentas. */
  diferencia: string;
  estado: EstadoBalanceIca;
  /** Las cuentas con diferencia o con marcas, por código. */
  filas: FilaBalanceIca[];
  /** Cuántas cuentas valen lo mismo en los dos. */
  iguales: number;
  /** Ninguna cuenta está en los dos: el cliente no usa los mismos códigos y la comparación por cuenta no sirve. */
  codigosDistintos: boolean;
  /** Marcas de cuentas que ya no están en ninguno de los dos. */
  marcasSinFila: { cuenta: string; marcas: MarcaFila[] }[];
};

/**
 * A qué cuenta se lleva cada una: a la más corta que es su comienzo. Si el balance trae «413505» y el
 * auxiliar «41350501» y «41350502», las dos se suman en «413505».
 */
function cuentasComunes(cuentas: Iterable<string>): Map<string, string> {
  const comunes = new Map<string, string>();
  let comun = "";
  for (const c of [...new Set(cuentas)].sort()) {
    if (comun === "" || !c.startsWith(comun)) comun = c;
    comunes.set(c, comun);
  }
  return comunes;
}

const valor = (r: RenglonDetalleIca) => centavosIca(r.valor) ?? CERO;
const sumar = (renglones: readonly RenglonDetalleIca[]) => renglones.reduce((s, r) => s + valor(r), CERO);

/** Las marcas de cuentas cuando no hay un balance con qué compararlas. */
export function marcasDeCuentasIca(marcas: readonly MarcaGuardada[], conFila: ReadonlySet<string> = new Set()): { cuenta: string; marcas: MarcaFila[] }[] {
  return [...marcasPorFila(marcas)].flatMap(([clave, suyas]) => {
    const cuenta = cuentaDeClaveIca(clave);
    return cuenta == null || conFila.has(cuenta) ? [] : [{ cuenta, marcas: suyas }];
  });
}

/**
 * Compara por cuenta. Las dos listas traen los ingresos en positivo y sin cuentas agrupadoras; la del
 * auxiliar, también las excluidas.
 */
export function compararBalanceIca(e: {
  auxiliar: readonly RenglonDetalleIca[];
  balance: readonly RenglonDetalleIca[];
  excluidas: ReadonlySet<string>;
  marcas: readonly MarcaGuardada[];
  umbral: number;
}): ComparacionBalanceIca {
  const comunes = cuentasComunes([...e.auxiliar, ...e.balance].map((r) => r.codigo));
  const grupos = new Map<string, { auxiliar: RenglonDetalleIca[]; balance: RenglonDetalleIca[] }>();
  for (const lado of ["auxiliar", "balance"] as const) {
    for (const r of e[lado]) {
      const comun = comunes.get(r.codigo)!;
      const grupo = grupos.get(comun) ?? { auxiliar: [], balance: [] };
      grupo[lado].push(r);
      grupos.set(comun, grupo);
    }
  }

  const total = sumar(e.balance);
  const diferenciaTotal = sumar(e.auxiliar) - total;
  const coincide = !requiereMarcaPorUmbral(Number(diferenciaTotal) / 100, e.umbral);
  const marcasDe = marcasPorFila(e.marcas);

  let excluido = CERO;
  let sinExplicar = CERO;
  let iguales = 0;
  const filas: FilaBalanceIca[] = [];
  for (const [cuenta, { auxiliar, balance }] of [...grupos].sort(([a], [b]) => a.localeCompare(b))) {
    const suyas = auxiliar.length > 0 ? auxiliar : balance;
    const fuera = suyas.filter((r) => e.excluidas.has(r.codigo));
    const excluida = fuera.length === suyas.length;
    // Si el balance no separa las excluidas de las demás, se resta lo que valen en el auxiliar.
    if (balance.length > 0) excluido += excluida ? sumar(balance) : sumar(fuera);

    const diferencia = sumar(auxiliar) - sumar(balance);
    const marcas = marcasDe.get(claveBalanceIca(cuenta)) ?? [];
    if (diferencia === CERO && marcas.length === 0) {
      if (auxiliar.length > 0) iguales += 1;
      continue;
    }
    const pesos = Number(diferencia) / 100;
    const explicadas = explicarFila(pesos, marcas, bajoUmbral(e.umbral));
    const sinMarcas: EstadoCuentaBalanceIca =
      diferencia === CERO ? "cuadra"
      : coincide || !requiereMarcaPorUmbral(pesos, e.umbral) ? "informativa"
      : auxiliar.length === 0 ? "sin_auxiliar"
      : balance.length === 0 ? "sin_balance"
      : "por_explicar";
    if (!explicadas.explicada) sinExplicar += diferencia;
    const todas = [...balance, ...auxiliar];
    filas.push({
      cuenta,
      nombre: todas.find((r) => r.codigo === cuenta && r.nombre)?.nombre ?? null,
      sumadas: todas.filter((r) => r.codigo !== cuenta).length,
      auxiliar: auxiliar.length > 0 ? textoDeCentavosIca(sumar(auxiliar)) : null,
      balance: balance.length > 0 ? textoDeCentavosIca(sumar(balance)) : null,
      diferencia: textoDeCentavosIca(diferencia),
      excluida,
      estado: explicadas.explicada && cuentaPorExplicarIca(sinMarcas) ? "explicada" : sinMarcas,
      marcas: explicadas,
    });
  }

  // Varias diferencias pequeñas pueden sumar más del umbral: también se explican.
  const explicada = !filas.some((f) => cuentaPorExplicarIca(f.estado)) && !requiereMarcaPorUmbral(Number(sinExplicar) / 100, e.umbral);
  return {
    total: textoDeCentavosIca(total),
    excluido: textoDeCentavosIca(excluido),
    base: textoDeCentavosIca(total - excluido),
    diferencia: textoDeCentavosIca(diferenciaTotal),
    estado: coincide ? "coincide" : explicada ? "explicada" : "no_coincide",
    filas,
    iguales,
    codigosDistintos: e.auxiliar.length > 0 && e.balance.length > 0 && ![...grupos.values()].some((g) => g.auxiliar.length > 0 && g.balance.length > 0),
    marcasSinFila: marcasDeCuentasIca(e.marcas, new Set(grupos.keys())),
  };
}
