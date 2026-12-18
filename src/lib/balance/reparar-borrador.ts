// ARREGLOS POR CUENTA del borrador (puro, sin BD ni IA).
//
// Cuando ninguna opción de lectura deja el borrador «Cuadrado», lo que falta casi
// siempre es lo que el auditor hace a mano en el borrador: desacoplar una cuenta
// que el ERP colgó de una agrupadora ajena, omitir una fila repetida, convertir una
// fila en agrupadora, moverla bajo otra (tabulador) o incluir de nuevo una fila que la
// lectura tachó como repetición. Esta búsqueda prueba esas
// mismas acciones sobre las agrupadoras que no cuadran, una a la vez, y se queda
// con la que más reduce la diferencia, hasta que el borrador cuadre o ninguna
// acción ayude. Cada acción por código se expresa como una corrección por cuenta
// (`CorreccionCuenta`), la misma que el cliente memoriza: lo que cuadra aquí cuadra
// igual cuando el auditor la hace en el borrador.
import type { FilaBorrador, NodoBorrador } from "./borrador";
import { construirVistaBorrador, type VistaBorrador } from "./borrador-vm";
import { planAplicarCorrecciones, type CorreccionCuenta, type FilaStagingCorreccion } from "./correcciones";
import { evaluarCuadreBorrador, resumirCuadreBorrador, type ResumenCuadreBorrador, type VeredictoCuadreBorrador } from "./cuadre-borrador";
import { colapsarTerceros, esBalancePorTercero } from "./terceros";
import type { UmbralesAlertas } from "./umbrales-alertas";

export type TipoArreglo = "desacoplar" | "omitir" | "agrupadora" | "mover" | "incluir";

export type ArregloCuenta = {
  tipo: TipoArreglo;
  /** Código de la cuenta sobre la que se actúa. */
  codigo: string;
  /** Solo una fila (códigos repetidos): se hace a mano en el borrador; no se memoriza por cuenta. */
  filaNum: number | null;
  /** Agrupadora destino («mover»). */
  destino: string | null;
  /** Qué hacer, en el lenguaje del borrador. */
  texto: string;
  /** Por qué se propone. */
  motivo: string;
};

export type EstadoArreglos = {
  veredicto: VeredictoCuadreBorrador;
  resumen: ResumenCuadreBorrador;
  descuadreTotal: number;
};

export type ResultadoArreglos = {
  pasos: ArregloCuenta[];
  antes: EstadoArreglos;
  despues: EstadoArreglos;
  /** Correcciones por cuenta equivalentes (las de una sola fila no se incluyen). */
  correcciones: CorreccionCuenta[];
  evaluaciones: number;
  /** Se cortó por tiempo con la búsqueda todavía abierta. */
  agotado: boolean;
};

const MAX_PASOS = 12;
const MAX_NODOS_POR_RONDA = 8;
const MAX_HIJOS_POR_NODO = 12;
const MAX_CANDIDATOS_POR_RONDA = 48;

export function descuadreTotalDe(r: Pick<ResumenCuadreBorrador, "ecuacionDiff" | "partidaDobleDiff" | "clases" | "agrupadoras">): number {
  const total =
    Math.abs(r.ecuacionDiff) +
    Math.abs(r.partidaDobleDiff) +
    r.clases.reduce((s, c) => s + Math.abs(c.diff), 0) +
    r.agrupadoras.reduce((s, a) => s + Math.abs(a.diff), 0);
  return Math.round(total * 100) / 100;
}

/** Vista y resumen EXACTAMENTE como `resumenCuadreDeFilas` (terceros colapsados, forzadas, auxiliares). */
export function analizarFilas(filas: FilaBorrador[]): { vista: VistaBorrador; resumen: ResumenCuadreBorrador } {
  const base = esBalancePorTercero(filas) ? colapsarTerceros(filas) : filas;
  const vista = construirVistaBorrador(base.map((f) => ({ ...f })), { preservarAgrupadorasForzadas: true, consolidarAuxiliares: true });
  return { vista, resumen: resumirCuadreBorrador(vista, base, new Set(), 0) };
}

const aStaging = (f: FilaBorrador): FilaStagingCorreccion => ({
  filaNum: f.filaNum,
  codigo: f.codigo,
  codigoCrudo: f.codigoCrudo,
  nombre: f.nombre,
  tipoFila: f.tipoFila,
  tipoFilaForzado: f.tipoFilaForzado ?? null,
  saldoInicial: f.saldoInicial,
  debitos: f.debitos,
  creditos: f.creditos,
  saldoFinal: f.saldoFinal,
  desacoplada: f.desacoplada ?? false,
  omitida: f.omitida ?? null,
  padreManual: f.padreManual ?? null,
});

export function correccionDeArreglo(a: ArregloCuenta): CorreccionCuenta | null {
  if (a.filaNum != null) return null;
  const base: CorreccionCuenta = { cuenta: a.codigo, nombre: null, tipoFilaForzado: null, desacoplada: null, omitida: null };
  switch (a.tipo) {
    case "desacoplar":
      return { ...base, desacoplada: true };
    case "omitir":
      return { ...base, omitida: true };
    case "incluir":
      return { ...base, omitida: false };
    case "agrupadora":
      return { ...base, tipoFilaForzado: "agrupadora" };
    case "mover":
      return a.destino ? { ...base, padreCodigo: a.destino } : null;
  }
}

/** Aplica los arreglos sobre una COPIA de las filas (mismo plan que las correcciones memorizadas). */
export function aplicarArreglos(filas: FilaBorrador[], arreglos: ArregloCuenta[]): FilaBorrador[] {
  const copia = filas.map((f) => ({ ...f }));
  const correcciones = arreglos.map(correccionDeArreglo).filter((c): c is CorreccionCuenta => c != null);
  if (correcciones.length > 0) {
    const porFila = new Map(copia.map((f) => [f.filaNum, f]));
    for (const cambio of planAplicarCorrecciones(copia.map(aStaging), correcciones).cambios) {
      const f = porFila.get(cambio.filaNum);
      if (!f) continue;
      if (cambio.tipoFila !== undefined) f.tipoFila = cambio.tipoFila;
      if (cambio.tipoFilaForzado !== undefined) f.tipoFilaForzado = cambio.tipoFilaForzado;
      if (cambio.desacoplada !== undefined) f.desacoplada = cambio.desacoplada;
      if (cambio.omitida !== undefined) f.omitida = cambio.omitida;
      if (cambio.padreManual !== undefined) f.padreManual = cambio.padreManual;
    }
  }
  for (const a of arreglos) {
    if (a.filaNum == null || a.tipo !== "omitir") continue;
    const f = copia.find((x) => x.filaNum === a.filaNum);
    if (f) f.omitida = true;
  }
  return copia;
}

const claveArreglo = (a: ArregloCuenta) => `${a.tipo}|${a.codigo}|${a.filaNum ?? ""}|${a.destino ?? ""}`;
const casiIgual = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) <= Math.max(1, Math.abs(b) * 0.0005);
const numerico = (c: string) => /^\d+$/.test(c);
const fmtM = (n: number) => Math.round(n).toLocaleString("es-CO");

/**
 * Acciones candidatas sobre las agrupadoras que no cuadran y las filas repetidas.
 * Cada candidata es una «movida» de uno o dos arreglos que se aplican juntos.
 */
function candidatos(filas: FilaBorrador[], vista: VistaBorrador, resumen: ResumenCuadreBorrador, hechos: Set<string>): ArregloCuenta[][] {
  const porCodigo = new Map<string, number>();
  const tipoDe = new Map<string, FilaBorrador["tipoFila"]>();
  for (const f of filas) {
    if (!f.codigo) continue;
    porCodigo.set(f.codigo, (porCodigo.get(f.codigo) ?? 0) + 1);
    if (!f.omitida) tipoDe.set(f.codigo, f.tipoFila);
  }
  // Filas que ya llegan omitidas (corrección del cliente o arreglo anterior): no se
  // proponen de nuevo. Las que tacha la vista por sí sola (p. ej. «Cuenta + NIT») sí.
  const omitidasDeAntes = new Set(filas.filter((f) => f.omitida === true).map((f) => f.filaNum));
  // Padre real por código: el código más largo del archivo que es prefijo del dado.
  const padrePorPrefijo = (codigo: string): string | null => {
    for (let n = codigo.length - 1; n >= 1; n--) {
      const p = codigo.slice(0, n);
      if (porCodigo.has(p)) return p;
    }
    return null;
  };
  const padre = new Map<NodoBorrador, NodoBorrador>();
  const conDescuadre: NodoBorrador[] = [];
  const recorrer = (n: NodoBorrador) => {
    if (n.descuadre != null && n.descuadre !== 0) conDescuadre.push(n);
    for (const h of n.hijos) {
      padre.set(h, n);
      recorrer(h);
    }
  };
  vista.arbol.forEach(recorrer);
  conDescuadre.sort((a, b) => Math.abs(b.descuadre!) - Math.abs(a.descuadre!));

  const out: ArregloCuenta[][] = [];
  const vistos = new Set<string>();
  const agregar = (...movida: ArregloCuenta[]) => {
    const k = movida.map(claveArreglo).join("+");
    if (vistos.has(k) || movida.every((a) => hechos.has(claveArreglo(a)))) return;
    vistos.add(k);
    out.push(movida);
  };
  // Omitir una fila: por cuenta si el código es único; si se repite, solo esa fila.
  const omitir = (h: NodoBorrador, motivo: string) => {
    const unica = (porCodigo.get(h.codigo) ?? 0) <= 1;
    agregar({
      tipo: "omitir",
      codigo: h.codigo,
      filaNum: unica ? null : h.filaNum,
      destino: null,
      texto: unica ? `Omitir del cálculo la cuenta ${h.codigo}` : `Omitir del cálculo la fila ${h.filaNum} (${h.codigo}, código repetido)`,
      motivo,
    });
  };

  for (const n of conDescuadre.slice(0, MAX_NODOS_POR_RONDA)) {
    const delta = n.descuadre!;
    const abuelo = padre.get(n);
    const hijos = n.hijos.filter((h) => !h.omitida && h.codigo && numerico(h.codigo));

    // Filas que la lectura tachó por repetir los valores de la de arriba (la regla
    // «Cuenta + NIT»): con dos filas iguales esa regla siempre se cumple, aunque sean
    // dos registros distintos (otro centro de costo u otro tercero con el mismo valor).
    // Si su saldo explica la diferencia, se propone incluirlas de nuevo; por cuenta,
    // como lo memoriza «Incluir de nuevo» en el borrador.
    const tachadas = n.hijos.filter(
      (h) => h.omitida === true && !omitidasDeAntes.has(h.filaNum) && h.codigo && numerico(h.codigo) && h.saldoFinal !== 0,
    );
    const incluir = (codigo: string, motivo: string): ArregloCuenta => ({
      tipo: "incluir",
      codigo,
      filaNum: null,
      destino: null,
      texto: `Incluir de nuevo la cuenta ${codigo}`,
      motivo,
    });
    const codigosTachados = [...new Set(tachadas.map((h) => h.codigo))];
    const sumaTachadas = tachadas.reduce((acc, h) => acc + h.saldoFinal, 0);
    if (codigosTachados.length > 1 && casiIgual(sumaTachadas, delta) && Math.sign(sumaTachadas) === Math.sign(delta)) {
      agregar(
        ...codigosTachados.slice(0, MAX_HIJOS_POR_NODO).map((c) =>
          incluir(c, `Las filas tachadas bajo ${n.codigo} por repetir los valores de la de arriba suman ${fmtM(sumaTachadas)}, justo su diferencia: son registros distintos (otro centro de costo o tercero), no repeticiones.`),
        ),
      );
    }
    for (const h of tachadas.slice(0, MAX_HIJOS_POR_NODO)) {
      if (Math.sign(h.saldoFinal) !== Math.sign(delta) || Math.abs(h.saldoFinal) > Math.abs(delta) + 1) continue;
      agregar(
        incluir(h.codigo, `La fila ${h.filaNum} quedó tachada por repetir los valores de la de arriba, y ${n.codigo} no cuadra sin ella (diferencia ${fmtM(delta)}).`),
      );
    }
    const firmas = new Map<string, NodoBorrador[]>();
    for (const h of hijos) {
      const k = `${h.saldoInicial}|${h.debitos}|${h.creditos}|${h.saldoFinal}`;
      if (h.saldoFinal !== 0) firmas.set(k, [...(firmas.get(k) ?? []), h]);
    }
    for (const h of hijos.slice(0, MAX_HIJOS_POR_NODO)) {
      const ajeno = n.codigo !== "" && numerico(n.codigo) && !h.codigo.startsWith(n.codigo);
      if (ajeno && !h.desacoplada) {
        const desacoplar: ArregloCuenta = {
          tipo: "desacoplar",
          codigo: h.codigo,
          filaNum: null,
          destino: null,
          texto: `Desacoplar la cuenta ${h.codigo}`,
          motivo: `Cuelga de ${n.codigo} pero su código no empieza por ${n.codigo}.`,
        };
        agregar(desacoplar);
        // Su padre real quedó como movimiento (el ERP no le listó hijos debajo):
        // al desacoplarla, hay que volverlo agrupadora o se cuenta dos veces.
        // También se prueba colgarla directamente de su padre real (tabulador), que
        // sirve aunque ese padre venga DESPUÉS en el archivo.
        const real = padrePorPrefijo(h.codigo);
        if (real && real !== n.codigo) {
          const mover: ArregloCuenta = {
            tipo: "mover",
            codigo: h.codigo,
            filaNum: null,
            destino: real,
            texto: `Mover la cuenta ${h.codigo} bajo ${real}`,
            motivo: `Cuelga de ${n.codigo} pero su padre por código es ${real}.`,
          };
          agregar(mover);
          if (tipoDe.get(real) === "movimiento" && (porCodigo.get(real) ?? 0) === 1) {
            const agrupadora: ArregloCuenta = {
              tipo: "agrupadora",
              codigo: real,
              filaNum: null,
              destino: null,
              texto: `Convertir en agrupadora la cuenta ${real}`,
              motivo: `Es el padre real de ${h.codigo} y quedó como movimiento porque el archivo no le listó hijos debajo.`,
            };
            agregar(desacoplar, agrupadora);
            agregar(agrupadora, mover);
          }
        }
      }
      const gemelos = firmas.get(`${h.saldoInicial}|${h.debitos}|${h.creditos}|${h.saldoFinal}`) ?? [];
      // Dos filas hermanas con los mismos cuatro valores: lo usual es que la segunda
      // sea el único hijo de la primera (el ERP marca el nivel con la sangría del
      // nombre, no con el código: 220501 › 220505). Se prueba convertir la primera en
      // agrupadora y colgar la segunda de ella; por código, vale para todas las
      // secciones del archivo (centros de operación) a la vez.
      const primera = gemelos.length > 1 ? gemelos.reduce((a, b) => (a.filaNum < b.filaNum ? a : b)) : null;
      if (primera && primera !== h && primera.codigo !== h.codigo && h.padreManual == null) {
        const comoAgrupadora: ArregloCuenta = {
          tipo: "agrupadora",
          codigo: primera.codigo,
          filaNum: null,
          destino: null,
          texto: `Convertir en agrupadora la cuenta ${primera.codigo}`,
          motivo: `Trae los mismos valores que ${h.codigo}, que va debajo de ella en el archivo: es su desglose.`,
        };
        const colgar: ArregloCuenta = {
          tipo: "mover",
          codigo: h.codigo,
          filaNum: null,
          destino: primera.codigo,
          texto: `Mover la cuenta ${h.codigo} bajo ${primera.codigo}`,
          motivo: `Es el desglose de ${primera.codigo} (mismos valores), no una cuenta más de ${n.codigo}.`,
        };
        if (primera.tipoFila === "movimiento") agregar(comoAgrupadora, colgar);
        else agregar(colgar);
      }
      if (casiIgual(h.saldoFinal, delta) || gemelos.length > 1) {
        omitir(h, gemelos.length > 1 ? `Repite los cuatro valores de otra fila bajo ${n.codigo}.` : `Su saldo (${fmtM(h.saldoFinal)}) es la diferencia de ${n.codigo}.`);
        if (h.tipoFila === "movimiento" && gemelos.length > 1) {
          agregar({
            tipo: "agrupadora",
            codigo: h.codigo,
            filaNum: null,
            destino: null,
            texto: `Convertir en agrupadora la cuenta ${h.codigo}`,
            motivo: `Otra fila bajo ${n.codigo} trae los mismos valores: puede ser su desglose.`,
          });
        }
      }
      if (abuelo && abuelo.codigo && numerico(abuelo.codigo) && abuelo.codigo[0] === h.codigo[0] && h.padreManual == null) {
        agregar({
          tipo: "mover",
          codigo: h.codigo,
          filaNum: null,
          destino: abuelo.codigo,
          texto: `Mover la cuenta ${h.codigo} bajo ${abuelo.codigo}`,
          motivo: `${n.codigo} no cuadra con su desglose (diferencia ${fmtM(delta)}).`,
        });
      }
    }
  }

  // Filas idénticas que explican la ecuación (una cuenta contada dos veces).
  if (Math.abs(resumen.ecuacionDiff) > 1 && out.length < MAX_CANDIDATOS_POR_RONDA) {
    const firmas = new Map<string, FilaBorrador[]>();
    for (const f of filas) {
      if (f.omitida || f.tipoFila !== "movimiento" || !numerico(f.codigo) || f.saldoFinal === 0) continue;
      if (!casiIgual(f.saldoFinal, resumen.ecuacionDiff)) continue;
      const k = `${f.saldoInicial}|${f.debitos}|${f.creditos}|${f.saldoFinal}`;
      firmas.set(k, [...(firmas.get(k) ?? []), f]);
    }
    for (const grupo of firmas.values()) {
      if (grupo.length < 2) continue;
      for (const f of grupo.slice(1)) {
        omitir({ ...f, descuadre: null, subtotalDuplicado: false, hijos: [] }, `Repite los cuatro valores de la cuenta ${grupo[0].codigo} y su saldo es la diferencia de la ecuación.`);
      }
    }
  }
  return out.slice(0, MAX_CANDIDATOS_POR_RONDA);
}

/**
 * Busca, paso a paso, los arreglos por cuenta que dejan el borrador cuadrado (o lo
 * más cerca posible). Prefiere desacoplar, mover o convertir antes que omitir:
 * omitir quita un saldo del balance y solo se elige si nada más mejora.
 */
export async function buscarArreglosCuenta(
  filas: FilaBorrador[],
  umbrales: UmbralesAlertas,
  opciones: { limiteMs?: number; ahora?: () => number; ceder?: () => Promise<void> } = {},
): Promise<ResultadoArreglos> {
  const ahora = opciones.ahora ?? Date.now;
  const ceder = opciones.ceder ?? (() => new Promise<void>((resolver) => setImmediate(resolver)));
  const fin = ahora() + (opciones.limiteMs ?? 10_000);
  const estado = (fs: FilaBorrador[]) => {
    const { vista, resumen } = analizarFilas(fs);
    return { vista, resumen, veredicto: evaluarCuadreBorrador(resumen, umbrales), descuadreTotal: descuadreTotalDe(resumen) };
  };
  const inicial = estado(filas);
  let actual = inicial;
  let filasActuales = filas;
  const pasos: ArregloCuenta[] = [];
  const hechos = new Set<string>();
  let evaluaciones = 1;
  let agotado = false;

  for (let paso = 0; paso < MAX_PASOS && actual.veredicto.estado !== "cuadrado"; paso++) {
    const cands = candidatos(filasActuales, actual.vista, actual.resumen, hechos);
    if (cands.length === 0) break;
    // Omitir quita un saldo del balance (y una cuenta legítima con el mismo valor
    // también «cuadra»): se elige solo si ningún otro arreglo mejora.
    let mejor: { a: ArregloCuenta[]; e: typeof actual; filas: FilaBorrador[] } | null = null;
    const puntaje = (e: typeof actual, a: ArregloCuenta[]) =>
      (a.some((x) => x.tipo === "omitir") ? 1e30 : 0) + (e.veredicto.estado === "cuadrado" ? 0 : 1e18) + e.descuadreTotal + a.length;
    for (const a of cands) {
      if (ahora() > fin) {
        agotado = true;
        break;
      }
      let e: typeof actual;
      let fs: FilaBorrador[];
      await ceder();
      try {
        fs = aplicarArreglos(filasActuales, a);
        e = estado(fs);
      } catch {
        continue;
      }
      evaluaciones++;
      // Debe mejorar de verdad (más de un peso) y no empeorar el veredicto.
      if (e.descuadreTotal >= actual.descuadreTotal - 1 && e.veredicto.estado !== "cuadrado") continue;
      if (!mejor || puntaje(e, a) < puntaje(mejor.e, mejor.a)) mejor = { a, e, filas: fs };
    }
    if (!mejor) break;
    for (const a of mejor.a) {
      if (hechos.has(claveArreglo(a))) continue;
      pasos.push(a);
      hechos.add(claveArreglo(a));
    }
    actual = mejor.e;
    filasActuales = mejor.filas;
    if (agotado) break;
  }

  const resumir = (e: typeof actual): EstadoArreglos => ({ veredicto: e.veredicto, resumen: e.resumen, descuadreTotal: e.descuadreTotal });
  return {
    pasos,
    antes: resumir(inicial),
    despues: resumir(actual),
    correcciones: pasos.map(correccionDeArreglo).filter((c): c is CorreccionCuenta => c != null),
    evaluaciones,
    agotado,
  };
}
