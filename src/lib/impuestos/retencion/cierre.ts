import { alcanceSaldoInicial, controlesPorPagarDe, etiquetaFilaCruce, type CruceRetencionVista } from "./cruce";
import type { FilaOportunidad } from "./oportunidad";
import { conceptosSinRecibo, type ResultadoPagos } from "./pagos";
import type { PeriodoRevision } from "./periodos-revision";
import { avisoPorPagar } from "./por-pagar";

/**
 * Qué falta para cerrar en firme una revisión de Retención en la fuente (puro). Exige: cada período
 * del corte con su 350 confirmado o su causal, el 350 original cargado cuando llegó una corrección
 * (una marca no lo reemplaza), ningún formulario por confirmar en esos períodos, el cruce contable
 * disponible y marca en cada fila desde el umbral, marca en lo restado como saldo inicial (si se
 * restó), y marca en cada mes con «Diferencia en el pago», con un recibo que paga un 350 de otro
 * período, con recibos 490 sin 350 (también con la causal de que no hubo formulario) o al que le falta
 * un 490 que el 350 obliga a pagar: la falta del recibo no bloquea, pero la marca dice por qué no se
 * tiene. Los avisos no impiden cerrar.
 */

export type TipoPendiente = "formularios" | "cruce" | "pagos" | "saldo_inicial";

export type PendienteCierre = { tipo: TipoPendiente; texto: string };

/** «marca 3» o «marcas 3 y 5». */
function etiquetaNumeros(numeros: readonly number[]): string {
  if (numeros.length === 1) return `marca ${numeros[0]}`;
  return `marcas ${numeros.slice(0, -1).join(", ")} y ${numeros[numeros.length - 1]}`;
}

export type EvaluacionCierreRetencion = { pendientes: PendienteCierre[]; avisos: string[] };

const pesos = (n: number) => `${n < 0 ? "-" : ""}$ ${Math.abs(n).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

export function evaluarCierreRetencion(e: {
  /** El formulario de la declaración (350, 300 o 2593); sin él, 350. */
  codigo?: string;
  periodos: readonly PeriodoRevision[];
  cruce: CruceRetencionVista;
  pagos: ResultadoPagos;
  oportunidad: readonly FilaOportunidad[];
  etiquetaPeriodo: (periodo: number) => string;
  /** El impuesto todavía no tiene cruce contable (el anticipo del Régimen Simple): no es un pendiente. */
  sinCruce?: boolean;
}): EvaluacionCierreRetencion {
  const pendientes: PendienteCierre[] = [];
  const avisos: string[] = [];
  const etq = e.etiquetaPeriodo;
  const codigo = e.codigo ?? "350";
  const elPeriodo = codigo === "350" ? "el mes" : "el período";

  for (const p of e.periodos) {
    if (!p.cadena.vigente && !p.causal) pendientes.push({ tipo: "formularios", texto: `${etq(p.periodo)}: falta el ${codigo} o la causal de que no hubo formulario.` });
    if (p.cadena.vigente && p.cadena.faltaOriginal) {
      pendientes.push({ tipo: "formularios", texto: `${etq(p.periodo)}: falta el ${codigo} original ${p.cadena.faltaOriginal}; hay que cargarlo para cerrar en firme.` });
    }
    if (p.porConfirmar > 0) {
      pendientes.push({ tipo: "formularios", texto: `${etq(p.periodo)}: ${p.porConfirmar} ${p.porConfirmar === 1 ? "formulario" : "formularios"} por confirmar.` });
    }
    for (const a of p.avisos) avisos.push(`${etq(p.periodo)}: ${a}`);
  }

  if (e.cruce.estado !== "listo") {
    if (!e.sinCruce) pendientes.push({ tipo: "cruce", texto: `Cruce contable: ${e.cruce.mensaje}` });
  } else {
    for (const f of e.cruce.resultado.grupos.flatMap((g) => g.filas)) {
      if (!f.requiereMarca || f.explicada) continue;
      pendientes.push({
        tipo: "cruce",
        texto: `Cruce contable · ${etiquetaFilaCruce(f)}: la diferencia de ${pesos(f.diferencia)} ${f.marcas.length > 0 ? `tiene ${pesos(f.porExplicar)} sin explicar con sus marcas` : "exige marca"}.`,
      });
    }
    if (e.cruce.resultado.grupos.some((g) => g.filas.some((f) => f.posiblesDian.length > 0))) {
      avisos.push("Cruce contable: hay terceros sin NIT con nombre de la DIAN que no se restaron.");
    }
    // Los controles por pagar (RST: consumo, IVA e ICA) solo avisan: no exigen marca ni impiden cerrar.
    for (const c of controlesPorPagarDe(e.cruce.resultado)) {
      const aviso = avisoPorPagar(c);
      if (aviso) avisos.push(aviso);
    }
    // Lo restado como saldo inicial se documenta con una marca en Novedades: sin ella (o si el total
    // cambió) es pendiente; con ella queda como aviso. Una copia antigua sin el dato no lo menciona.
    const inicial = e.cruce.resultado.saldoInicial;
    if (inicial?.restado) {
      const marcas = e.cruce.resultado.marcasSaldoInicial;
      const texto = `saldos restados de NITs con saldo inicial a enero (${alcanceSaldoInicial(inicial)}): se resta el saldo inicial del saldo final, por ${pesos(inicial.monto)}`;
      if (marcas?.explicada) avisos.push(`Cruce contable: ${texto} (${etiquetaNumeros(marcas.marcas.map((m) => m.numero))}).`);
      else pendientes.push({ tipo: "saldo_inicial", texto: `${texto.charAt(0).toUpperCase()}${texto.slice(1)}, ${marcas && marcas.marcas.length > 0 ? `con ${pesos(marcas.porExplicar)} sin explicar con sus marcas` : "sin marca"}.` });
    }
  }

  for (const f of e.pagos.filas) {
    if (!f.requiereMarca || f.explicada) continue;
    const sin350 = f.recibosSin350 ?? [];
    const motivos = [
      ...(sin350.length > 0
        ? [`${elPeriodo} no tiene ${codigo} y tiene ${sin350.length === 1 ? "un recibo 490" : `${sin350.length} recibos 490`} por ${pesos(f.totalPagado)}`]
        : f.diferencia !== 0 ? [`diferencia en el pago de ${pesos(f.diferencia)}`] : []),
      ...(f.recibosDeOtro350 ?? []).map((r) => `el recibo ${r.numero} paga el formulario ${r.numeroPagado}, que no es un ${codigo} de este período`),
      ...conceptosSinRecibo(f).map((d) => `falta el 490 concepto ${d.concepto} (la marca explica por qué no se tiene)`),
    ];
    pendientes.push({
      tipo: "pagos",
      texto: `${etq(f.periodo)}: ${motivos.join("; ")} ${f.marcas.length > 0 ? `con ${pesos(f.porExplicar)} sin explicar con sus marcas` : "sin marca"}.`,
    });
  }

  return { pendientes, avisos };
}
