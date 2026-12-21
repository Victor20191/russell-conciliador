// Marcas y cuentas excluidas de la conciliación de AutoReteICA — puro, sin BD.
//
// Viven en la tabla de marcas de los módulos (`marca_cruce_modulo`, dimensión `control`), con el código
// `ICA` y el período del cargue («2026-08»), y comparten una sola numeración:
//  - la marca de un municipio explica su diferencia, con las reglas de las marcas de Retención e IVA
//    (varias por municipio, cada una con su monto, y una que explica también a otros);
//  - la marca de una cuenta explica lo que vale distinto en el auxiliar y en el balance
//    (`balance-ingresos.ts`), con las mismas reglas;
//  - una exclusión es una marca con las cuentas que saca de la base (`cuenta_no_modular_cruce`): su nota
//    es la explicación de por qué no entran.
import type { AdjuntoMarca } from "@/lib/modulos/marcas-cruce";
import { centavosIca, textoDeCentavosIca } from "./completitud";

export const CODIGO_MARCAS_ICA = "ICA";
export const CLAVE_EXCLUSION_ICA = "exclusion";
export const CLAVE_MUNICIPIO_ICA = /^municipio:[1-9]\d{0,8}$/;

export const CLAVE_BALANCE_ICA = /^balance:4\d{0,39}$/;

export const claveBalanceIca = (cuenta: string) => `balance:${cuenta}`;
export const cuentaDeClaveIca = (clave: string) => (CLAVE_BALANCE_ICA.test(clave) ? clave.slice("balance:".length) : null);
export const claveMunicipioIca = (municipioId: number) => `municipio:${municipioId}`;
export const municipioDeClaveIca = (clave: string) => (CLAVE_MUNICIPIO_ICA.test(clave) ? Number(clave.slice("municipio:".length)) : null);
export const periodoMarcasIca = (cargue: { anio: number; mesCorte: number }) => `${cargue.anio}-${String(cargue.mesCorte).padStart(2, "0")}`;

export type CuentaExcluidaIca = {
  cuenta: string;
  nombre: string | null;
  /** Sus ingresos de hoy en el auxiliar; «0.00» si ya no los trae. */
  valor: string;
};

/** Cuentas de ingresos que no entran en la base, con la explicación de quien las sacó. */
export type ExclusionIca = {
  numero: number;
  nota: string;
  referenciaAnexo: string | null;
  marcadoPor: string | null;
  /** ISO. */
  marcadoEn: string;
  soportes: AdjuntoMarca[];
  cuentas: CuentaExcluidaIca[];
  total: string;
};

export type ExclusionGuardadaIca = Omit<ExclusionIca, "cuentas" | "total"> & { cuentas: { cuenta: string; nombre: string | null }[] };

export const cuentasExcluidasIca = (exclusiones: readonly { cuentas: readonly { cuenta: string }[] }[]): ReadonlySet<string> =>
  new Set(exclusiones.flatMap((e) => e.cuentas.map((c) => c.cuenta)));

/** Las exclusiones con lo que sacan hoy de la base, según los ingresos del auxiliar por cuenta. */
export function valorarExclusionesIca(guardadas: readonly ExclusionGuardadaIca[], ingresos: readonly { codigo: string; valor: string }[]): ExclusionIca[] {
  const valorDe = new Map(ingresos.map((c) => [c.codigo, c.valor]));
  return [...guardadas]
    .sort((a, b) => a.numero - b.numero)
    .map((e) => {
      const cuentas = [...e.cuentas].sort((a, b) => a.cuenta.localeCompare(b.cuenta)).map((c) => ({ ...c, valor: valorDe.get(c.cuenta) ?? "0.00" }));
      return { ...e, cuentas, total: textoDeCentavosIca(cuentas.reduce((s, c) => s + (centavosIca(c.valor) ?? BigInt(0)), BigInt(0))) };
    });
}

/**
 * De las exclusiones de un corte anterior, las que sirven en este: solo con las cuentas que trae el
 * auxiliar y que todavía no están excluidas.
 */
export function exclusionesParaTraerIca(
  anteriores: readonly ExclusionGuardadaIca[],
  ingresos: readonly { codigo: string }[],
  excluidas: ReadonlySet<string>,
): ExclusionGuardadaIca[] {
  const delAuxiliar = new Set(ingresos.map((c) => c.codigo));
  return anteriores
    .map((e) => ({ ...e, cuentas: e.cuentas.filter((c) => delAuxiliar.has(c.cuenta) && !excluidas.has(c.cuenta)) }))
    .filter((e) => e.cuentas.length > 0);
}
