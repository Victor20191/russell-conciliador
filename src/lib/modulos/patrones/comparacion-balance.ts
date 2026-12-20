// «Probar el mapeo»: el total leído frente al balance del cliente — puro, sin BD.
//
// Coincidir con el balance es la mejor señal de que el archivo se leyó bien. No coincidir no prueba lo
// contrario: encontrar esa diferencia es el trabajo de la conciliación. Por eso solo informa y nunca
// cambia el veredicto del mapeo.
export type LadoBalance = {
  /** «Cartera», «Costo», «Depreciación acumulada». */
  etiqueta: string;
  archivo: number;
  /** El saldo del balance que se concilia: sin las cuentas no modulares. */
  balance: number;
  /** Lo que el balance trae en cuentas no modulares y quedó por fuera de `balance`. */
  noModular: number;
  diferencia: number;
  coincide: boolean;
};

export type ComparacionBalance =
  | {
    estado: "comparado";
    /** AAAA-MM. */
    periodo: string;
    /** El balance contra el que se comparó (`describirBalanceCruce`). */
    balance: string;
    lados: LadoBalance[];
    coincide: boolean;
  }
  /** No hay balance que sirva, o el prevalidador no deja usarlo: el motivo, en palabras del cruce. */
  | { estado: "sin_balance"; periodo: string; motivo: string };

const redondear = (v: number): number => Math.round(v * 100) / 100 + 0 || 0;

export function compararConBalance(entrada: {
  periodo: string;
  balance: string;
  /** `contable` y `noModular` como los trae la cédula: el primero incluye al segundo. */
  lados: readonly { etiqueta: string; archivo: number; contable: number; noModular: number }[];
  /** Desde esta diferencia (inclusive) ya no coincide: la de la cédula. */
  tolerancia: number;
}): ComparacionBalance {
  const lados = entrada.lados.map((l): LadoBalance => {
    const balance = redondear(l.contable - l.noModular);
    const diferencia = redondear(l.archivo - balance);
    return { etiqueta: l.etiqueta, archivo: l.archivo, balance, noModular: redondear(l.noModular), diferencia, coincide: Math.abs(diferencia) < entrada.tolerancia };
  });
  return { estado: "comparado", periodo: entrada.periodo, balance: entrada.balance, lados, coincide: lados.length > 0 && lados.every((l) => l.coincide) };
}
