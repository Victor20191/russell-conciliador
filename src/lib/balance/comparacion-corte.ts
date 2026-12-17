// Comparación de SALDOS FINALES entre dos balances del mismo corte (18/Oct/2026) — puro.
//
// Los módulos concilian contra el saldo final, así que dos balances con la misma fecha de corte
// —el mensual y el anual, el por cuenta y el por terceros— tienen que coincidir cuenta a cuenta en
// esa columna. El saldo inicial y los movimientos NO se comparan: un balance anual y uno mensual
// los traen distintos por definición.
//
// Reglas (las mismas a centavos del control anterior entre aperturas):
//  - La llave es el código completo de la cuenta del cliente (`cuenta8`); las filas repetidas se suman.
//  - Nivel común (17/Dic/2026, MONTACARGAS MASTER): si un balance llega a un nivel menos detallado
//    —el por terceros de HGI llega a subcuentas de 6 dígitos y el por cuenta a auxiliares de 8—,
//    las cuentas del otro se suman hasta ese código y se compara ahí (`llavesNivelComun`). Antes
//    11052001 nunca encontraba a 110520 y salían cientos de diferencias que no existían.
//  - Una cuenta ausente en un balance vale 0: si el otro la trae en 0, coincide.
//  - Se guardan TODAS las diferencias a centavos. Solo las que alcanzan el umbral «Diferencia entre
//    balances del mismo corte» (`corte_saldo_final` de /config/parametros, inclusive) vuelven
//    inconsistente el par; las menores se muestran pero no impiden cerrar. El umbral se aplica al
//    LEER (`resumenDiferenciasCorte`), como los demás parámetros de alertas: cambiarlo rige de
//    inmediato sin recalcular las comparaciones guardadas.
import { z } from "zod";
import { redondearMonto } from "./montos-cruce";

export type FilaSaldoFinal = { cuenta8: string; nombreCuenta: string; saldoFinal: number };

export type EstadoDiferenciaCorte = "descuadre" | "solo_a" | "solo_b";

export type DiferenciaCorte = {
  cuenta8: string;
  nombre: string;
  saldoA: number;
  saldoB: number;
  /** A − B. */
  diferencia: number;
  estado: EstadoDiferenciaCorte;
  /**
   * Solo cuando la cuenta se comparó al nivel común: cuántas cuentas de cada balance se sumaron en
   * ella (p. ej. `{ a: 6, b: 1 }`: seis auxiliares de A contra la subcuenta de B).
   */
  agrupadas?: { a: number; b: number };
};

export type ResultadoComparacionCorte = {
  coincide: boolean;
  cuentasComparadas: number;
  diferencias: DiferenciaCorte[];
};

/** Suma por cuenta (redondeada a centavos), con el primer nombre que aparezca. */
export function agregarSaldosFinales(filas: readonly FilaSaldoFinal[]): Map<string, { nombre: string; saldoFinal: number }> {
  const porCuenta = new Map<string, { nombre: string; saldoFinal: number }>();
  for (const f of filas) {
    const previo = porCuenta.get(f.cuenta8);
    if (previo) previo.saldoFinal = redondearMonto(previo.saldoFinal + Number(f.saldoFinal));
    else porCuenta.set(f.cuenta8, { nombre: f.nombreCuenta, saldoFinal: redondearMonto(Number(f.saldoFinal)) });
  }
  return porCuenta;
}

/**
 * Largo mínimo de la cuenta en que se agrupa al nivel común: la cuenta PUC (4 dígitos). Una clase o
 * un grupo nunca son el detalle de un balance; si una fila suelta de clase llegara al detalle, no
 * debe sumar toda la clase del otro balance y esconder sus diferencias.
 */
const LARGO_MINIMO_NIVEL_COMUN = 4;

/**
 * Llave de comparación de cada código de los dos balances. Un código que el otro balance no trae,
 * pero del que trae un prefijo (el más largo, de 4 dígitos o más), se suma hasta ese prefijo: el
 * otro no detalla más abajo. Se cierra de forma transitiva y la llave de cada grupo es su código
 * más corto, que es prefijo de todos los demás. Un código que los dos traen queda como está, así
 * que dos balances con el mismo detalle se comparan cuenta a cuenta, como siempre.
 */
export function llavesNivelComun(codigosA: Iterable<string>, codigosB: Iterable<string>): Map<string, string> {
  const a = new Set(codigosA);
  const b = new Set(codigosB);
  const padre = new Map<string, string>();
  for (const c of [...a, ...b]) padre.set(c, c);
  const raiz = (c: string): string => {
    let r = c;
    while (padre.get(r) !== r) r = padre.get(r)!;
    for (let x = c; x !== r; ) { const siguiente = padre.get(x)!; padre.set(x, r); x = siguiente; }
    return r;
  };
  const unir = (x: string, y: string) => {
    const rx = raiz(x);
    const ry = raiz(y);
    if (rx === ry) return;
    const xPrimero = rx.length < ry.length || (rx.length === ry.length && rx < ry);
    padre.set(xPrimero ? ry : rx, xPrimero ? rx : ry);
  };
  const prefijoEnOtro = (codigo: string, otro: ReadonlySet<string>): string | null => {
    if (otro.has(codigo)) return null;
    for (let largo = codigo.length - 1; largo >= LARGO_MINIMO_NIVEL_COMUN; largo--) {
      const prefijo = codigo.slice(0, largo);
      if (otro.has(prefijo)) return prefijo;
    }
    return null;
  };
  for (const c of a) { const p = prefijoEnOtro(c, b); if (p) unir(c, p); }
  for (const c of b) { const p = prefijoEnOtro(c, a); if (p) unir(c, p); }
  return new Map([...padre.keys()].map((c) => [c, raiz(c)]));
}

type LadoNivelComun = { saldoFinal: number; codigos: Set<string>; nombre: string | null; nombreLlave: string | null };

function agregarPorLlave(porCuenta: Map<string, { nombre: string; saldoFinal: number }>, llaves: Map<string, string>): Map<string, LadoNivelComun> {
  const porLlave = new Map<string, LadoNivelComun>();
  for (const [cuenta8, { nombre, saldoFinal }] of porCuenta) {
    const llave = llaves.get(cuenta8) ?? cuenta8;
    const lado = porLlave.get(llave) ?? { saldoFinal: 0, codigos: new Set<string>(), nombre: null, nombreLlave: null };
    lado.saldoFinal = redondearMonto(lado.saldoFinal + saldoFinal);
    lado.codigos.add(cuenta8);
    lado.nombre ??= nombre;
    if (cuenta8 === llave) lado.nombreLlave = nombre;
    porLlave.set(llave, lado);
  }
  return porLlave;
}

/** ¿El lado se sumó desde otras cuentas (no trae solo la de la llave)? */
const agrupaOtras = (lado: LadoNivelComun | undefined, llave: string) => lado != null && (lado.codigos.size > 1 || !lado.codigos.has(llave));

export function compararSaldosFinales(filasA: readonly FilaSaldoFinal[], filasB: readonly FilaSaldoFinal[]): ResultadoComparacionCorte {
  const porCuentaA = agregarSaldosFinales(filasA);
  const porCuentaB = agregarSaldosFinales(filasB);
  const llaves = llavesNivelComun(porCuentaA.keys(), porCuentaB.keys());
  const a = agregarPorLlave(porCuentaA, llaves);
  const b = agregarPorLlave(porCuentaB, llaves);
  const cuentas = [...new Set([...a.keys(), ...b.keys()])].sort();
  const diferencias: DiferenciaCorte[] = [];
  for (const cuenta8 of cuentas) {
    const ladoA = a.get(cuenta8);
    const ladoB = b.get(cuenta8);
    const saldoA = ladoA?.saldoFinal ?? 0;
    const saldoB = ladoB?.saldoFinal ?? 0;
    const diferencia = redondearMonto(saldoA - saldoB);
    if (diferencia === 0) continue;
    const agrupada = agrupaOtras(ladoA, cuenta8) || agrupaOtras(ladoB, cuenta8);
    diferencias.push({
      cuenta8,
      nombre: ladoA?.nombreLlave ?? ladoB?.nombreLlave ?? ladoA?.nombre ?? ladoB?.nombre ?? cuenta8,
      saldoA,
      saldoB,
      diferencia,
      estado: !ladoB ? "solo_a" : !ladoA ? "solo_b" : "descuadre",
      ...(agrupada ? { agrupadas: { a: ladoA?.codigos.size ?? 0, b: ladoB?.codigos.size ?? 0 } } : {}),
    });
  }
  return { coincide: diferencias.length === 0, cuentasComparadas: cuentas.length, diferencias };
}

/**
 * ¿Esta diferencia vuelve inconsistentes los dos balances? Desde el umbral, INCLUSIVE (la misma
 * regla de los demás umbrales). Con el umbral en cero, cualquier diferencia de un centavo cuenta.
 */
export function esDiferenciaMaterialCorte(diferencia: number, umbral: number): boolean {
  const monto = Math.abs(redondearMonto(diferencia));
  return monto > 0 && monto >= umbral;
}

export type ResumenDiferenciasCorte = {
  /** Alguna cuenta difiere desde el umbral: el par es inconsistente e impide cerrar. */
  inconsistente: boolean;
  /** Cuentas que difieren desde el umbral. */
  materiales: number;
  /** Cuentas que difieren por debajo del umbral: se muestran, no bloquean. */
  menores: number;
};

export function resumenDiferenciasCorte(diferencias: readonly Pick<DiferenciaCorte, "diferencia">[], umbral: number): ResumenDiferenciasCorte {
  const materiales = diferencias.filter((d) => esDiferenciaMaterialCorte(d.diferencia, umbral)).length;
  return { inconsistente: materiales > 0, materiales, menores: diferencias.length - materiales };
}

/** Lo que se guarda en `balance_comparacion_corte.resultado`: solo las cuentas con diferencia. */
export const REVISION_COMPARACION_CORTE = 1;

const DiferenciaSchema = z.object({
  cuenta8: z.string(),
  nombre: z.string(),
  saldoA: z.number().finite(),
  saldoB: z.number().finite(),
  diferencia: z.number().finite(),
  estado: z.enum(["descuadre", "solo_a", "solo_b"]),
  // Opcional: las comparaciones guardadas antes del nivel común no lo traen y siguen siendo válidas.
  agrupadas: z.object({ a: z.number().int().nonnegative(), b: z.number().int().nonnegative() }).optional(),
});

export const SnapshotComparacionCorteSchema = z.object({
  revision: z.literal(REVISION_COMPARACION_CORTE),
  precision: z.literal(0.01),
  cuentasComparadas: z.number().int().nonnegative(),
  diferencias: z.array(DiferenciaSchema),
});

export type SnapshotComparacionCorte = z.infer<typeof SnapshotComparacionCorteSchema>;

export function snapshotComparacion(resultado: ResultadoComparacionCorte): SnapshotComparacionCorte {
  return { revision: REVISION_COMPARACION_CORTE, precision: 0.01, cuentasComparadas: resultado.cuentasComparadas, diferencias: resultado.diferencias };
}

/** Diferencias vistas desde el balance `desde`: A/B se reordenan para que «este» quede primero. */
export function diferenciasDesde(diferencias: readonly DiferenciaCorte[], desdeEsA: boolean): DiferenciaCorte[] {
  if (desdeEsA) return [...diferencias];
  return diferencias.map((d) => ({
    ...d,
    saldoA: d.saldoB,
    saldoB: d.saldoA,
    diferencia: redondearMonto(-d.diferencia),
    estado: d.estado === "solo_a" ? "solo_b" : d.estado === "solo_b" ? "solo_a" : d.estado,
    ...(d.agrupadas ? { agrupadas: { a: d.agrupadas.b, b: d.agrupadas.a } } : {}),
  }));
}
