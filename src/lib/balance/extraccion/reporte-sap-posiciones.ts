// Reporte SAP de POSICIONES de balance y PyG, comparativo (IDOM, 2026): no es un balance
// de prueba. Trae por cuenta el saldo de dos cortes —«Total períodos de comparación» (el
// mes anterior) y «Total períodos de informe» (el corte)— y su «Desviación absoluta»; la
// cuenta va en el plan SAP de la casa matriz («57000071 Caja Menor Medellín») dentro de
// una POSICIÓN que sí sigue la clase (1 activo, 2 pasivo, 3 patrimonio, 4 ingresos,
// 5 gastos), y los subtotales de cada posición van DESPUÉS de su detalle.
//
// Esta pasada lo convierte en la grilla de un balance de prueba común, fila por fila
// (conserva el número de fila del archivo), para que la IA, el editor de estructura y el
// perfil del cliente lo lean como cualquier otro:
//   - saldo inicial = comparación, saldo final = informe, y el movimiento neto
//     (informe − comparación) va a débitos si es positivo o a créditos si es negativo;
//   - código = posición + cuenta SAP (1111 + 57000071 → 111157000071): la clase y la
//     jerarquía salen de la posición, porque la cuenta SAP no es PUC (57000071 es caja);
//     la letra de las posiciones partidas se quita (51A → 51);
//   - el subtotal de cada posición queda como «TOTAL 1111» al pie de su detalle, con la
//     suma de las cuentas que se cargan; se omite el de una posición que agrupa cuentas
//     de otro prefijo (SAP mete la 1130 en la 112), porque por código no las contiene;
//   - NO se cargan: el resultado del ejercicio que SAP calcula dentro del patrimonio
//     (renglones con importe pero sin cuenta, p. ej. 3321 «Pérdidas y ganancias») ni el
//     subtotal sin cuentas que lo cierra contra el PyG (54): el resultado ya sale de las
//     clases 4 y 5 y se contaría dos veces. Tampoco las cuentas sin posición asignada
//     (CTASNOASIG: conversiones y cruces internos, que suman cero).
//
// Módulo PURO: solo transforma la grilla.
import type { CeldaCruda, GridHoja } from "./ingesta";
import { normalizarMonto } from "./transformar";

/** Filas iniciales donde se busca el encabezado del reporte. */
const FILAS_BUSQUEDA_ENCABEZADO = 30;
const TOLERANCIA = 1;

/** Posición SAP de balance/PyG: dígitos con una letra opcional al final (1111, 51A). */
const POSICION = /^(\d+)[A-Za-z]?$/;
/** Cuenta SAP al inicio del texto de la posición: «57000071 Caja Menor Medellín». */
const CUENTA_EN_TEXTO = /^([0-9A-Za-z]*\d[0-9A-Za-z]*)\s+(\S.*)$/;

export const REGLA_REPORTE_SAP_POSICIONES = "Reporte SAP de posiciones de balance convertido a balance de prueba";

const ENCABEZADO = ["Cuenta", "Nombre de la cuenta", "Saldo inicial", "Débitos", "Créditos", "Saldo final"] as const;

const NOMBRE_CLASE: Record<string, string> = {
  "1": "Activo",
  "2": "Pasivo",
  "3": "Patrimonio",
  "4": "Ingresos",
  "5": "Gastos",
  "6": "Costos de ventas",
  "7": "Costos de producción",
};

type ColumnasReporte = { posicion: number; texto: number; informe: number; comparacion: number };

const plano = (c: CeldaCruda): string =>
  String(c ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const texto = (c: CeldaCruda): string => (c == null ? "" : String(c).replace(/\s+/g, " ").trim());

const monto = (c: CeldaCruda): number => normalizarMonto(c) ?? 0;

const pesos = (n: number): string =>
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(n);

/** Fila (0-based) y columnas del encabezado del reporte SAP; null si la hoja no lo es. */
export function ubicarReporteSapPosiciones(hoja: GridHoja): { filaEncabezado: number; columnas: ColumnasReporte } | null {
  const limite = Math.min(hoja.filas.length, FILAS_BUSQUEDA_ENCABEZADO);
  for (let r = 0; r < limite; r++) {
    const celdas = (hoja.filas[r] ?? []).map(plano);
    const indice = (re: RegExp) => celdas.findIndex((c) => re.test(c));
    const columnas = {
      posicion: indice(/^pos(\.|icion)?\s*(de\s+)?balance/),
      texto: indice(/^texto\b.*posicion/),
      informe: indice(/^total\s+periodos?\s+de\s+informe/),
      comparacion: indice(/^total\s+periodos?\s+de\s+comparacion/),
    };
    if (Object.values(columnas).every((i) => i >= 0)) return { filaEncabezado: r, columnas };
  }
  return null;
}

type Cuenta = { fila: number; posicion: string; codigo: string; nombre: string; inicial: number; final: number };
type Subtotal = { fila: number; posicion: string; informe: number; comparacion: number };
type Omitido = { fila: number; posicion: string; rotulo: string; informe: number; comparacion: number };

/**
 * Convierte la hoja si es un reporte SAP de posiciones; si no, la devuelve tal cual.
 * La hoja convertida trae `lecturaConvertida` con el aviso que verá la persona.
 */
export function convertirReporteSapPosiciones(hoja: GridHoja): GridHoja {
  const ubicado = ubicarReporteSapPosiciones(hoja);
  if (!ubicado) return hoja;
  const { filaEncabezado, columnas } = ubicado;

  const cuentas: Cuenta[] = [];
  const subtotales: Subtotal[] = [];
  const resultado: Omitido[] = []; // importes sin cuenta dentro de una posición
  const sinPosicion: Omitido[] = []; // cuentas fuera de las posiciones (CTASNOASIG)
  const sinCodigoNumerico: Omitido[] = [];
  const totalesReporte: number[] = []; // CTASACTIVO, CTAS INGRE…: totales sin posición

  for (let r = filaEncabezado + 1; r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    const posicionCruda = texto(fila[columnas.posicion]);
    const rotulo = texto(fila[columnas.texto]);
    const informe = monto(fila[columnas.informe]);
    const comparacion = monto(fila[columnas.comparacion]);
    if (!posicionCruda) continue;
    const pos = POSICION.exec(posicionCruda);
    const cuenta = CUENTA_EN_TEXTO.exec(rotulo);
    if (!pos) {
      if (cuenta) sinPosicion.push({ fila: r, posicion: posicionCruda, rotulo, informe, comparacion });
      else if (!rotulo) totalesReporte.push(r);
      continue; // CTASACTIVO, CTAS GASTO…: totales del reporte, no posiciones
    }
    const posicion = pos[1];
    if (cuenta) {
      if (!/^\d+$/.test(cuenta[1])) {
        sinCodigoNumerico.push({ fila: r, posicion, rotulo, informe, comparacion });
        continue;
      }
      cuentas.push({ fila: r, posicion, codigo: posicion + cuenta[1], nombre: cuenta[2], inicial: comparacion, final: informe });
    } else if (!rotulo) {
      // El subtotal de una posición partida (51A) no es una posición propia: se omite.
      if (posicion === posicionCruda) subtotales.push({ fila: r, posicion, informe, comparacion });
    } else if (Math.abs(informe) > TOLERANCIA || Math.abs(comparacion) > TOLERANCIA) {
      resultado.push({ fila: r, posicion, rotulo, informe, comparacion });
    }
  }
  if (cuentas.length === 0) return hoja;

  // Subtotal SIN cuentas ni renglones debajo pero con importe (54): cierre del PyG contra
  // el resultado. Se omite igual que el resultado calculado.
  const cubierta = (p: string) =>
    cuentas.some((c) => c.posicion.startsWith(p)) || resultado.some((o) => o.posicion.startsWith(p));
  for (const s of subtotales) {
    if (!cubierta(s.posicion) && (Math.abs(s.informe) > TOLERANCIA || Math.abs(s.comparacion) > TOLERANCIA)) {
      resultado.push({ fila: s.fila, posicion: s.posicion, rotulo: `Posición ${s.posicion} sin cuentas`, informe: s.informe, comparacion: s.comparacion });
    }
  }

  const movimiento = (c: Cuenta) => c.final - c.inicial;
  const filaSubtotal = (posicion: string, debajo: Cuenta[]): CeldaCruda[] => [
    `TOTAL ${posicion}`,
    posicion.length === 1 ? (NOMBRE_CLASE[posicion] ?? `Clase ${posicion}`) : `Posición SAP ${posicion}`,
    debajo.reduce((t, c) => t + c.inicial, 0),
    debajo.reduce((t, c) => t + Math.max(movimiento(c), 0), 0),
    debajo.reduce((t, c) => t + Math.max(-movimiento(c), 0), 0),
    debajo.reduce((t, c) => t + c.final, 0),
  ];
  const filas: CeldaCruda[][] =hoja.filas.map((_, r) => (r < filaEncabezado ? [...(hoja.filas[r] ?? [])] : []));
  filas[filaEncabezado] = [...ENCABEZADO];
  for (const c of cuentas) {
    const neto = movimiento(c);
    filas[c.fila] = [c.codigo, c.nombre, c.inicial, Math.max(neto, 0), Math.max(-neto, 0), c.final];
  }

  // Un subtotal se conserva si agrupa EXACTAMENTE lo que su código contiene: las cuentas
  // cuyo código empieza por la posición son las de sus posiciones (no las de otro prefijo,
  // como 51A → 51 + 68060000 frente a la 516) y su importe en SAP es el de esas cuentas
  // más lo omitido debajo. Si no, el borrador lo vería descuadrado y se deja fuera.
  for (const s of subtotales) {
    const porPosicion = cuentas.filter((c) => c.posicion.startsWith(s.posicion));
    if (porPosicion.length === 0) continue;
    // Toda cuenta de sus posiciones empieza por su código; si hay MÁS cuentas con ese
    // prefijo, son de otra posición que el código confunde con esta.
    if (cuentas.filter((c) => c.codigo.startsWith(s.posicion)).length !== porPosicion.length) continue;
    const omitido = resultado.filter((o) => o.posicion.startsWith(s.posicion));
    const informeSap = porPosicion.reduce((t, c) => t + c.final, 0) + omitido.reduce((t, o) => t + o.informe, 0);
    const comparacionSap = porPosicion.reduce((t, c) => t + c.inicial, 0) + omitido.reduce((t, o) => t + o.comparacion, 0);
    if (Math.abs(s.informe - informeSap) > TOLERANCIA || Math.abs(s.comparacion - comparacionSap) > TOLERANCIA) continue;
    filas[s.fila] = filaSubtotal(s.posicion, porPosicion);
  }

  // Clase sin subtotal propio (SAP totaliza ingresos y gastos como «CTAS INGRE» y «CTAS
  // GASTO», sin la posición 4 ni la 5): su total va en el primer total del reporte que
  // sigue a su última cuenta, si no hay cuentas de otra clase en medio.
  const clases = [...new Set(cuentas.map((c) => c.posicion[0]))];
  for (const clase of clases) {
    if (filas.some((f) => f[0] === `TOTAL ${clase}`)) continue;
    const ultima = Math.max(...cuentas.filter((c) => c.posicion[0] === clase).map((c) => c.fila));
    const fila = totalesReporte.find((r) => r > ultima && filas[r].length === 0);
    if (fila == null) continue;
    if (cuentas.some((c) => c.posicion[0] !== clase && c.fila > ultima && c.fila < fila)) continue;
    filas[fila] = filaSubtotal(clase, cuentas.filter((c) => c.posicion[0] === clase));
  }

  const partes = [
    `Saldo inicial = «Total períodos de comparación», saldo final = «Total períodos de informe» y la «Desviación absoluta» va a débitos si es positiva o a créditos si es negativa. El código de cada cuenta es su posición SAP seguida de la cuenta (${cuentas[0].posicion} + ${cuentas[0].codigo.slice(cuentas[0].posicion.length)} → ${cuentas[0].codigo}): la clase sale de la posición.`,
  ];
  if (resultado.length > 0) {
    const detalle = resultado.map((o) => `${o.posicion} «${o.rotulo}» (${pesos(o.informe)})`).join(", ");
    partes.push(`No se cargan el resultado del ejercicio que SAP calcula dentro del balance ni su cierre: ${detalle}; el resultado ya sale de los ingresos y los gastos y se contaría dos veces.`);
  }
  if (sinPosicion.length > 0) {
    const informe = sinPosicion.reduce((t, o) => t + o.informe, 0);
    const comparacion = sinPosicion.reduce((t, o) => t + o.comparacion, 0);
    const sumanCero = Math.abs(informe) <= TOLERANCIA && Math.abs(comparacion) <= TOLERANCIA;
    partes.push(
      sumanCero
        ? `Tampoco las ${sinPosicion.length} cuentas sin posición asignada (${[...new Set(sinPosicion.map((o) => o.posicion))].join(", ")}), que suman cero.`
        : `Tampoco las ${sinPosicion.length} cuentas sin posición asignada (${[...new Set(sinPosicion.map((o) => o.posicion))].join(", ")}), que NO suman cero: ${pesos(informe)} al corte y ${pesos(comparacion)} al mes anterior. Revisar con el cliente.`,
    );
  }
  if (sinCodigoNumerico.length > 0) {
    partes.push(`Cuentas con letras en el código que no se cargan: ${sinCodigoNumerico.map((o) => `${o.posicion} «${o.rotulo}»`).join(", ")}.`);
  }

  return {
    nombre: hoja.nombre,
    filas,
    ...(hoja.filasFisicas ? { filasFisicas: hoja.filasFisicas } : {}),
    ...(hoja.oculta ? { oculta: hoja.oculta } : {}),
    lecturaConvertida: { regla: REGLA_REPORTE_SAP_POSICIONES, accion: partes.join(" ") },
  };
}

/** Aplica la conversión a cada hoja del libro. */
export function convertirReportesSapPosiciones(hojas: GridHoja[]): GridHoja[] {
  return hojas.map(convertirReporteSapPosiciones);
}
