// Balance por tercero en LISTA PLANA (ISUZU REMANUFACTURA, 2026): una fila por cuenta y NIT,
// sin fila de total por cuenta. El saldo que no tiene tercero viene con NIT «0» y sin nombre,
// con la misma forma que la fila de TOTAL de otros reportes (LABORATORIO MARIA SALOME, donde
// la fila con NIT y tercero en 0 sí es la cuenta). Tomarla por el total descartaba los demás
// terceros de esa cuenta y el balance quedaba descuadrado sin que el archivo lo estuviera.
//
// La forma no las distingue; los importes sí. Se exigen las DOS señales y, ante la duda, la
// fila sigue siendo el total de la cuenta:
//  1. en ninguna cuenta los terceros suman su fila sin tercero (si fuera el total, sumarían);
//  2. el archivo cuadra contando todas las filas y deja de cuadrar si se descarta el detalle.
//
// Módulo PURO: decide por cuenta sin tocar la transformación.
import type { FilaBloque } from "./bloques-cuenta-tercero";
import { toleranciaRedondeoTerceros } from "@/lib/balance/staging-tercero";

const IMPORTES = ["saldoInicial", "debitos", "creditos", "saldoFinal"] as const;

type Suma = { movimiento: number; saldo: number };

/**
 * Cuentas cuya fila sin tercero es una PARTE de su saldo (se suma con sus terceros) y no su
 * total. `filas`: solo cuentas de movimiento, con el crédito en positivo; `tolerancia`: hasta
 * qué diferencia se considera que el archivo cuadra.
 */
export function cuentasConSaldoSinTercero(filas: readonly FilaBloque[], tolerancia: number): Set<string> {
  const porCodigo = new Map<string, { sin: FilaBloque[]; con: FilaBloque[] }>();
  for (const f of filas) {
    const grupo = porCodigo.get(f.codigo) ?? { sin: [], con: [] };
    (f.conIdentidad ? grupo.con : grupo.sin).push(f);
    porCodigo.set(f.codigo, grupo);
  }
  const mixtas = new Set<string>();
  for (const [codigo, { sin, con }] of porCodigo) {
    if (sin.length === 0 || con.length === 0) continue;
    const cuenta = sin[0];
    const margen = Math.max(1, toleranciaRedondeoTerceros(con.length));
    const sumas = IMPORTES.map((c) => con.reduce((s, f) => s + f[c], 0));
    const sinImportes = IMPORTES.every((c, i) => Math.abs(cuenta[c]) <= margen && Math.abs(sumas[i]) <= margen);
    // Con una sola cuenta donde los terceros sumen su fila, el archivo trae totales por cuenta.
    if (!sinImportes && IMPORTES.every((c, i) => Math.abs(sumas[i] - cuenta[c]) <= margen)) return new Set();
    mixtas.add(codigo);
  }
  if (mixtas.size === 0) return mixtas;

  const todas: Suma = { movimiento: 0, saldo: 0 };
  const sinDetalle: Suma = { movimiento: 0, saldo: 0 };
  for (const f of filas) {
    const movimiento = f.debitos - f.creditos;
    todas.movimiento += movimiento;
    todas.saldo += f.saldoFinal;
    if (f.conIdentidad && mixtas.has(f.codigo)) continue;
    sinDetalle.movimiento += movimiento;
    sinDetalle.saldo += f.saldoFinal;
  }
  const cuadra = (v: number) => Math.abs(v) <= tolerancia;
  if (!cuadra(todas.movimiento)) return new Set();
  if (!cuadra(sinDetalle.movimiento)) return mixtas;
  // El detalle no mueve la partida doble (cuentas sin movimiento en el período): deciden los
  // saldos finales, que con signo suman 0. En magnitud no cuadran y la fila sigue siendo el total.
  return cuadra(todas.saldo) && !cuadra(sinDetalle.saldo) ? mixtas : new Set();
}
