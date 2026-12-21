// Completitud y valores de un cargue de AutoReteICA (Fase 4) — puro, sin BD.
//
// Para cada municipio ACTIVO del cargue, los períodos esperados salen de la periodicidad del
// municipio en el cargue y del mes de corte (`periodosEsperados`: a agosto, mensual espera 8 y
// bimestral 4; a septiembre, 9 y 4). Cada período (una celda, por su mes final, D5) se cruza con las
// declaraciones NO descartadas del cliente y el año en ese municipio:
//   · completo        hay al menos una confirmada (aunque además haya alguna por confirmar);
//   · por confirmar   solo hay por confirmar (manda sobre una causal registrada: el documento la
//                     contradice);
//   · sin declaración no hay ninguna, pero se registró la causal (cuenta como resuelto);
//   · falta           nada de lo anterior.
// Con correcciones cuenta la última; con varios establecimientos, se suman (`vigentesDelPeriodo`). Una
// declaración con autorretención en 0 cuenta como presentada: el estado no mira los valores.
// Lo que no cae en un período esperado (sin período, posterior al corte, de otra periodicidad, de un
// mes que no cierra un período o de un municipio que no está en el cargue) no cuenta y se lista
// aparte con su motivo. Un municipio retirado del cargue no entra en los totales: se lista aparte.
//
// Los valores salen de las columnas materializadas al confirmar (D7), nunca de los renglones: null es
// «sin dato» o «No viene» y se muestra vacío, no 0. Se suman en centavos con BigInt (sin coma flotante).

import type { NivelAlerta } from "@/lib/alertas/nivel";
import { mesesPorPeriodo, periodosEsperados } from "@/lib/impuestos/periodicidad";
import { CAMPOS_SANCION_ICA, numeroCampoIca, type CampoSancionIca } from "./campos";
import { esMesFinalValido, esPeriodicidadIca, etiquetaMesFinal, nombreMes, normalizarTextoMunicipio } from "./municipios";
import type { ColumnaValorIca, ValoresConfirmadosIca } from "./revision";
import { textoTipoSancionIca, type TiposSancionIca } from "./sanciones";

// ---------------------------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------------------------

/** Un municipio del cargue, activo o retirado. */
export type MunicipioCargueCompletitudIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  /** La del municipio en el cargue: Mensual | Bimestral. */
  periodicidad: string;
  /** activo | retirado */
  estado: string;
  motivoRetiro: string | null;
  retiradoPor: string | null;
  /** ISO. */
  retiradoEn: string | null;
};

/** Una declaración del cliente y el año (las descartadas no cuentan para nada). */
export type DeclaracionCompletitudIca = {
  id: number;
  municipioId: number;
  /** Nombre del municipio (para las de municipios que no están en el cargue). */
  municipio: string;
  /** Su departamento: distingue homónimos en el Excel. */
  departamento?: string;
  /** por_confirmar | confirmado | descartado */
  estado: string;
  mesFinal: number | null;
  /** La del formulario: Mensual | Bimestral, o null si no se supo. */
  periodicidad: string | null;
  clase: string | null;
  /** inicial | correccion */
  tipo: string;
  numero: string | null;
  numeroCorregido: string | null;
  establecimiento: string | null;
  /** AAAA-MM-DD. */
  fechaPresentacion: string | null;
  fechaLimiteLeida: string | null;
  fechaPago: string | null;
  /** D7: las sumas guardadas al confirmar; todas null mientras está por confirmar. */
  valores: ValoresConfirmadosIca;
  /** El tipo de cada sanción con valor (10 y 11), como lo eligió quien revisó. */
  tiposSancion: TiposSancionIca;
  /** La base gravable (4) no venía en el formulario y se calculó con la tarifa. */
  baseCalculada?: boolean;
  /** Por qué la suma de los campos no da el total a pagar, como la escribió quien revisó. */
  explicacionSuma?: string | null;
  nombreArchivo: string;
  /** ISO: ordena las correcciones. */
  confirmadoEn: string | null;
  creadoEn: string;
};

/** La causal de un período sin declaración. */
export type CausalSinDeclaracionIca = {
  municipioId: number;
  mesFinal: number;
  causal: string;
  registradoPor: string | null;
  /** ISO. */
  registradoEn: string;
};

/** El vencimiento (campo 1) de un municipio y período: el del calendario del municipio para el dígito del NIT del cliente. */
export type VencimientoCompletitudIca = { municipioId: number; mesFinal: number; fecha: string };

export type EntradaCompletitudIca = {
  mesCorte: number;
  municipios: readonly MunicipioCargueCompletitudIca[];
  declaraciones: readonly DeclaracionCompletitudIca[];
  causales: readonly CausalSinDeclaracionIca[];
  vencimientos?: readonly VencimientoCompletitudIca[];
};

// ---------------------------------------------------------------------------------------------
// Salida
// ---------------------------------------------------------------------------------------------

export type EstadoPeriodoIca = "completo" | "por_confirmar" | "falta" | "sin_declaracion";

export const ROTULO_ESTADO_PERIODO_ICA: Record<EstadoPeriodoIca, string> = {
  completo: "Completo",
  por_confirmar: "Por confirmar",
  falta: "Falta",
  sin_declaracion: "Sin declaración",
};

/**
 * El color dice qué hacer (`docs/alertas-niveles.md`): lo que falta exige cargar la declaración o
 * registrar la causal (magenta, como «falta el formulario original»); lo que está por confirmar se
 * resuelve en «Revisar» (ámbar, como «Formulario por confirmar»); completo y sin declaración ya se
 * atendieron (verde).
 */
export const NIVEL_ESTADO_PERIODO_ICA: Record<EstadoPeriodoIca, NivelAlerta> = {
  completo: "resuelta",
  sin_declaracion: "resuelta",
  por_confirmar: "accion",
  falta: "bloquea",
};

/** Una declaración del período, para el detalle de la celda. */
export type DeclaracionDelPeriodoIca = {
  id: number;
  estado: string;
  tipo: string;
  numero: string | null;
  numeroCorregido: string | null;
  establecimiento: string | null;
  nombreArchivo: string;
  /** Confirmada y cuenta (la última de su corrección, una por establecimiento). */
  vigente: boolean;
  /** La corrección que la reemplaza, si una la reemplaza. */
  reemplazadaPor: number | null;
};

export type CeldaCompletitudIca = {
  mesFinal: number;
  /** Cuántos meses cubre (1 mensual, 2 bimestral): la celda ocupa esas columnas. */
  meses: number;
  /** «Agosto» o «Bimestre 04 · Julio-Agosto». */
  etiqueta: string;
  estado: EstadoPeriodoIca;
  nivel: NivelAlerta;
  confirmadas: number;
  porConfirmar: number;
  /** Ids de las confirmadas que cuentan. */
  vigentes: number[];
  /** Cuántas cuentan: más de una son establecimientos que se suman. */
  establecimientos: number;
  /** Alguna confirmada del período es una corrección. */
  conCorreccion: boolean;
  causal: CausalSinDeclaracionIca | null;
  declaraciones: DeclaracionDelPeriodoIca[];
  /** Campo 1, del calendario del municipio (AAAA-MM-DD). */
  vencimiento: string | null;
};

export type FilaCompletitudIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  periodicidad: string;
  /** Declaraciones no descartadas del municipio en el año (de cualquier período). */
  documentos: number;
  celdas: CeldaCompletitudIca[];
  esperados: number;
  /** Completos más sin declaración. */
  completos: number;
  porConfirmar: number;
  faltan: number;
  sinDeclaracion: number;
};

export type MunicipioRetiradoCompletitudIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  periodicidad: string;
  motivo: string | null;
  retiradoPor: string | null;
  retiradoEn: string | null;
  documentos: number;
};

export type MotivoFueraIca = "sin_periodo" | "municipio_fuera_del_cargue" | "posterior_al_corte" | "otra_periodicidad" | "no_esperado";

export type DeclaracionFueraIca = {
  id: number;
  municipioId: number;
  municipio: string;
  estado: string;
  tipo: string;
  numero: string | null;
  mesFinal: number | null;
  /** El período como se lee, o null si no tiene. */
  periodo: string | null;
  motivo: MotivoFueraIca;
  explicacion: string;
};

export type ResumenCompletitudIca = {
  /** Períodos esperados de los municipios activos. */
  esperados: number;
  /** Completos más sin declaración (lo resuelto). */
  completos: number;
  sinDeclaracion: number;
  /** Períodos que solo tienen declaraciones por confirmar. */
  porConfirmar: number;
  faltan: number;
  municipios: number;
  retirados: number;
  /** Municipios activos sin ninguna declaración del año. */
  municipiosSinDocumentos: number;
  fueraDePeriodos: number;
};

export type CompletitudIca = {
  mesCorte: number;
  filas: FilaCompletitudIca[];
  retirados: MunicipioRetiradoCompletitudIca[];
  fuera: DeclaracionFueraIca[];
  resumen: ResumenCompletitudIca;
};

// ---------------------------------------------------------------------------------------------
// Correcciones y establecimientos
// ---------------------------------------------------------------------------------------------

/** Número de formulario comparable: solo letras y dígitos, en mayúscula y sin ceros a la izquierda. */
export function numeroComparableIca(numero: string | null | undefined): string {
  return String(numero ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase().replace(/^0+(?=.)/, "");
}

const momento = (d: Pick<DeclaracionCompletitudIca, "confirmadoEn" | "creadoEn">) => d.confirmadoEn ?? d.creadoEn;

/** Orden en que se confirmaron (o se cargaron): la más reciente al final. */
function cronologico<T extends Pick<DeclaracionCompletitudIca, "id" | "confirmadoEn" | "creadoEn">>(a: T, b: T): number {
  const ma = momento(a);
  const mb = momento(b);
  return ma < mb ? -1 : ma > mb ? 1 : a.id - b.id;
}

type ParaVigentes = Pick<DeclaracionCompletitudIca, "id" | "tipo" | "numero" | "numeroCorregido" | "establecimiento" | "confirmadoEn" | "creadoEn">;

/**
 * Las confirmadas de un municipio y período que cuentan:
 *   1. Una corrección que dice qué número corrige reemplaza a la anterior con ese número y a las
 *      correcciones anteriores del mismo número (la cadena 001 → 002 → 003 deja la 003).
 *   2. Una corrección que no se puede encadenar reemplaza a la más reciente que siga contando y sea
 *      anterior: la del mismo establecimiento; si la corrección no dice el establecimiento, o
 *      ninguna lo dice, la más reciente del período.
 *   3. Las que quedan son establecimientos distintos y se suman.
 */
export function vigentesDelPeriodo(confirmadas: readonly ParaVigentes[]): { vigentes: number[]; reemplazadaPor: Map<number, number> } {
  const orden = [...confirmadas].sort(cronologico);
  const reemplazadaPor = new Map<number, number>();
  const encadenadas = new Set<number>();

  orden.forEach((c, i) => {
    if (c.tipo !== "correccion") return;
    const objetivo = numeroComparableIca(c.numeroCorregido);
    if (!objetivo) return;
    const anteriores = orden.slice(0, i).filter(
      (o) => numeroComparableIca(o.numero) === objetivo || (o.tipo === "correccion" && numeroComparableIca(o.numeroCorregido) === objetivo),
    );
    if (anteriores.length === 0) return;
    encadenadas.add(c.id);
    for (const o of anteriores) reemplazadaPor.set(o.id, c.id);
  });

  orden.forEach((c, i) => {
    if (c.tipo !== "correccion" || encadenadas.has(c.id)) return;
    const candidatas = orden.slice(0, i).filter((o) => !reemplazadaPor.has(o.id));
    if (candidatas.length === 0) return;
    const propio = normalizarTextoMunicipio(c.establecimiento);
    const mismas = candidatas.filter((o) => normalizarTextoMunicipio(o.establecimiento) === propio);
    const sinNombre = propio === "" || candidatas.every((o) => normalizarTextoMunicipio(o.establecimiento) === "");
    const objetivo = mismas.at(-1) ?? (sinNombre ? candidatas.at(-1) : undefined);
    if (objetivo) reemplazadaPor.set(objetivo.id, c.id);
  });

  return { vigentes: orden.filter((o) => !reemplazadaPor.has(o.id)).map((o) => o.id), reemplazadaPor };
}

// ---------------------------------------------------------------------------------------------
// Completitud
// ---------------------------------------------------------------------------------------------

/** «Agosto», «Bimestre 04 · Julio-Agosto»; con otra periodicidad o sin ella, el mes. */
export function etiquetaPeriodoCompletitudIca(periodicidad: string | null, mesFinal: number): string {
  if (esPeriodicidadIca(periodicidad) && esMesFinalValido(periodicidad, mesFinal)) return etiquetaMesFinal(periodicidad, mesFinal);
  return mayuscula(nombreMes(mesFinal));
}

const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

const llave = (municipioId: number, mesFinal: number) => `${municipioId}|${mesFinal}`;

function motivoFuera(
  d: DeclaracionCompletitudIca,
  municipio: MunicipioCargueCompletitudIca | undefined,
  mesCorte: number,
  esperados: ReadonlySet<number>,
): { motivo: MotivoFueraIca; explicacion: string } | null {
  if (d.mesFinal == null) return { motivo: "sin_periodo", explicacion: "No tiene período: complétalo en «Revisar»." };
  if (!municipio) return { motivo: "municipio_fuera_del_cargue", explicacion: `${d.municipio} no está en este cargue.` };
  const periodo = etiquetaPeriodoCompletitudIca(d.periodicidad ?? municipio.periodicidad, d.mesFinal);
  if (d.mesFinal > mesCorte) return { motivo: "posterior_al_corte", explicacion: `${periodo} es posterior al corte (${nombreMes(mesCorte)}).` };
  if (esPeriodicidadIca(d.periodicidad) && d.periodicidad !== municipio.periodicidad) {
    return {
      motivo: "otra_periodicidad",
      explicacion: `El formulario es ${d.periodicidad.toLowerCase()}; en el cargue, ${municipio.nombre} es ${municipio.periodicidad.toLowerCase()}.`,
    };
  }
  if (!esperados.has(d.mesFinal)) {
    return { motivo: "no_esperado", explicacion: `${mayuscula(nombreMes(d.mesFinal))} no cierra un período ${municipio.periodicidad.toLowerCase()}.` };
  }
  return null;
}

const porNombre = <T extends { nombre: string; departamento: string }>(a: T, b: T) =>
  a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es");

/** La completitud del cargue: celdas por municipio activo, retirados, lo que queda fuera y el resumen. */
export function completitudIca(e: EntradaCompletitudIca): CompletitudIca {
  const vivas = e.declaraciones.filter((d) => d.estado !== "descartado");
  const delCargue = new Map(e.municipios.map((m) => [m.municipioId, m]));
  const causales = new Map(e.causales.map((c) => [llave(c.municipioId, c.mesFinal), c]));
  const vencimientos = new Map((e.vencimientos ?? []).map((v) => [llave(v.municipioId, v.mesFinal), v.fecha]));
  const documentosDe = (municipioId: number) => vivas.filter((d) => d.municipioId === municipioId).length;

  const fuera: DeclaracionFueraIca[] = [];
  const enCelda = new Map<string, DeclaracionCompletitudIca[]>();
  const esperadosDe = new Map<number, Set<number>>();
  for (const m of e.municipios) {
    esperadosDe.set(m.municipioId, new Set(periodosEsperados(m.periodicidad, e.mesCorte).map((p) => p.mesFin)));
  }

  for (const d of vivas) {
    const municipio = delCargue.get(d.municipioId);
    if (municipio && municipio.estado !== "activo") continue; // cuenta en el retirado
    const motivo = motivoFuera(d, municipio, e.mesCorte, esperadosDe.get(d.municipioId) ?? new Set());
    if (motivo) {
      fuera.push({
        id: d.id,
        municipioId: d.municipioId,
        municipio: d.municipio,
        estado: d.estado,
        tipo: d.tipo,
        numero: d.numero,
        mesFinal: d.mesFinal,
        periodo: d.mesFinal == null ? null : etiquetaPeriodoCompletitudIca(d.periodicidad ?? municipio?.periodicidad ?? null, d.mesFinal),
        ...motivo,
      });
      continue;
    }
    const k = llave(d.municipioId, d.mesFinal!);
    enCelda.set(k, [...(enCelda.get(k) ?? []), d]);
  }

  const filas: FilaCompletitudIca[] = e.municipios
    .filter((m) => m.estado === "activo")
    .map((m) => {
      const meses = mesesPorPeriodo(m.periodicidad);
      const celdas = periodosEsperados(m.periodicidad, e.mesCorte).map(({ mesFin }): CeldaCompletitudIca => {
        const k = llave(m.municipioId, mesFin);
        const suyas = enCelda.get(k) ?? [];
        const confirmadas = suyas.filter((d) => d.estado === "confirmado");
        const porConfirmar = suyas.filter((d) => d.estado === "por_confirmar");
        const causal = causales.get(k) ?? null;
        const { vigentes, reemplazadaPor } = vigentesDelPeriodo(confirmadas);
        const estado: EstadoPeriodoIca =
          confirmadas.length > 0 ? "completo" : porConfirmar.length > 0 ? "por_confirmar" : causal ? "sin_declaracion" : "falta";
        const vigentesSet = new Set(vigentes);
        return {
          mesFinal: mesFin,
          meses,
          etiqueta: etiquetaPeriodoCompletitudIca(m.periodicidad, mesFin),
          estado,
          nivel: NIVEL_ESTADO_PERIODO_ICA[estado],
          confirmadas: confirmadas.length,
          porConfirmar: porConfirmar.length,
          vigentes,
          establecimientos: vigentes.length,
          conCorreccion: confirmadas.some((d) => d.tipo === "correccion"),
          causal,
          declaraciones: [...confirmadas.sort(cronologico), ...porConfirmar.sort(cronologico)].map((d) => ({
            id: d.id,
            estado: d.estado,
            tipo: d.tipo,
            numero: d.numero,
            numeroCorregido: d.numeroCorregido,
            establecimiento: d.establecimiento,
            nombreArchivo: d.nombreArchivo,
            vigente: vigentesSet.has(d.id),
            reemplazadaPor: reemplazadaPor.get(d.id) ?? null,
          })),
          vencimiento: vencimientos.get(k) ?? null,
        };
      });
      const cuenta = (estado: EstadoPeriodoIca) => celdas.filter((c) => c.estado === estado).length;
      return {
        municipioId: m.municipioId,
        nombre: m.nombre,
        departamento: m.departamento,
        periodicidad: m.periodicidad,
        documentos: documentosDe(m.municipioId),
        celdas,
        esperados: celdas.length,
        completos: cuenta("completo") + cuenta("sin_declaracion"),
        porConfirmar: cuenta("por_confirmar"),
        faltan: cuenta("falta"),
        sinDeclaracion: cuenta("sin_declaracion"),
      };
    })
    .sort(porNombre);

  const retirados: MunicipioRetiradoCompletitudIca[] = e.municipios
    .filter((m) => m.estado !== "activo")
    .map((m) => ({
      municipioId: m.municipioId,
      nombre: m.nombre,
      departamento: m.departamento,
      periodicidad: m.periodicidad,
      motivo: m.motivoRetiro,
      retiradoPor: m.retiradoPor,
      retiradoEn: m.retiradoEn,
      documentos: documentosDe(m.municipioId),
    }))
    .sort(porNombre);

  fuera.sort((a, b) => a.municipio.localeCompare(b.municipio, "es") || (a.mesFinal ?? 0) - (b.mesFinal ?? 0) || a.id - b.id);

  const suma = (f: (x: FilaCompletitudIca) => number) => filas.reduce((s, x) => s + f(x), 0);
  return {
    mesCorte: e.mesCorte,
    filas,
    retirados,
    fuera,
    resumen: {
      esperados: suma((x) => x.esperados),
      completos: suma((x) => x.completos),
      sinDeclaracion: suma((x) => x.sinDeclaracion),
      porConfirmar: suma((x) => x.porConfirmar),
      faltan: suma((x) => x.faltan),
      municipios: filas.length,
      retirados: retirados.length,
      municipiosSinDocumentos: filas.filter((x) => x.documentos === 0).length,
      fueraDePeriodos: fuera.length,
    },
  };
}

/** «61 de 84 períodos completos · 3 por confirmar · 2 municipios sin documentos». */
export function textoResumenCompletitudIca(r: Pick<ResumenCompletitudIca, "esperados" | "completos" | "porConfirmar" | "municipiosSinDocumentos">): string {
  const completos = `${r.completos} de ${r.esperados} ${r.esperados === 1 ? "período completo" : "períodos completos"}`;
  const sinDocs = `${r.municipiosSinDocumentos} ${r.municipiosSinDocumentos === 1 ? "municipio" : "municipios"} sin documentos`;
  return `${completos} · ${r.porConfirmar} por confirmar · ${sinDocs}`;
}

/** Lo que dice la celda: el estado y, si aplica, la corrección, los establecimientos o la causal. */
export function textoCeldaCompletitudIca(c: CeldaCompletitudIca): string {
  const partes: string[] = [ROTULO_ESTADO_PERIODO_ICA[c.estado]];
  if (c.estado === "completo") {
    if (c.conCorreccion) partes.push("con corrección");
    if (c.establecimientos > 1) partes.push(`${c.establecimientos} establecimientos`);
    if (c.porConfirmar > 0) partes.push(`${c.porConfirmar} por confirmar`);
  }
  if (c.estado === "por_confirmar" && c.porConfirmar > 1) partes.push(`${c.porConfirmar} documentos`);
  if (c.causal && c.estado !== "completo") partes.push(`causal: ${c.causal.causal}`);
  return partes.join(" · ");
}

/**
 * La marca de un municipio en la pestaña «Municipios»: sus períodos hasta el corte, con el color de
 * lo más grave que tenga (falta → magenta; solo por confirmar → ámbar; todos resueltos → verde).
 * `nivel` null: el corte todavía no cierra ningún período suyo.
 */
export type MarcaMunicipioIca = { nivel: NivelAlerta | null; conteo: string; detalle: string | null };
export function marcaMunicipioIca(f: Pick<FilaCompletitudIca, "esperados" | "completos" | "porConfirmar" | "faltan">): MarcaMunicipioIca {
  if (f.esperados === 0) return { nivel: null, conteo: "Sin períodos al corte", detalle: null };
  const estado: EstadoPeriodoIca = f.faltan > 0 ? "falta" : f.porConfirmar > 0 ? "por_confirmar" : "completo";
  const falta = (n: number, que: string) => (n > 0 ? `${n === 1 ? "falta" : "faltan"} ${n} por ${que}` : null);
  const detalle = [falta(f.faltan, "cargar"), falta(f.porConfirmar, "confirmar")].filter((t) => t != null).join(" · ");
  return { nivel: NIVEL_ESTADO_PERIODO_ICA[estado], conteo: textoCompletosIca(f), detalle: detalle === "" ? null : detalle.replace(/^./, (c) => c.toUpperCase()) };
}

/** «61 de 84»: la columna «Completos» del listado. */
export function textoCompletosIca(r: Pick<ResumenCompletitudIca, "esperados" | "completos">): string {
  return `${r.completos} de ${r.esperados}`;
}

// ---------------------------------------------------------------------------------------------
// Valores (aritmética exacta en centavos)
// ---------------------------------------------------------------------------------------------

const CIEN = BigInt(100);
const CERO = BigInt(0);

/** «337000.00», «12», «-1.5» → centavos exactos; null si está vacío o no es un número. */
export function centavosIca(valor: string | null | undefined): bigint | null {
  if (valor == null) return null;
  const m = /^(-)?(\d+)(?:\.(\d*))?$/.exec(String(valor).trim());
  if (!m) return null;
  const [, signo, entera, fraccion = ""] = m;
  let c = BigInt(entera) * CIEN + BigInt(`${fraccion}00`.slice(0, 2));
  if (fraccion.length > 2 && Number(fraccion[2]) >= 5) c += BigInt(1);
  return signo ? -c : c;
}

/** Centavos → «337000.00». */
export function textoDeCentavosIca(c: bigint): string {
  const negativo = c < CERO;
  const a = negativo ? -c : c;
  return `${negativo ? "-" : ""}${(a / CIEN).toString()}.${(a % CIEN).toString().padStart(2, "0")}`;
}

/** Suma exacta; null si ninguno trae valor (vacío o «No viene»). */
export function sumarValoresIca(valores: readonly (string | null | undefined)[]): string | null {
  let total: bigint | null = null;
  for (const v of valores) {
    const c = centavosIca(v);
    if (c == null) continue;
    total = (total ?? CERO) + c;
  }
  return total == null ? null : textoDeCentavosIca(total);
}

/**
 * Las columnas de la vista de valores y del Excel, en el orden de «Revisar»: los campos de dinero 4 a
 * 12, los otros valores que suman o restan para llegar al total (lo pagado en la declaración que se
 * corrige, otras sanciones, exenciones…), el total a pagar (13) y el saldo a favor (14). El número sale
 * de la definición del campo.
 */
export const COLUMNAS_VALORES_ICA = [
  { columna: "base", numero: numeroCampoIca("base"), nombre: "Base gravable" },
  { columna: "autorretencionIca", numero: numeroCampoIca("autorretencion_ica"), nombre: "Autorretención" },
  { columna: "avisosTableros", numero: numeroCampoIca("avisos_tableros"), nombre: "Avisos y tableros" },
  { columna: "bomberil", numero: numeroCampoIca("bomberil"), nombre: "Bomberil" },
  { columna: "seguridad", numero: numeroCampoIca("seguridad"), nombre: "Seguridad" },
  { columna: "reteicaTerceros", numero: numeroCampoIca("reteica_terceros"), nombre: "ReteICA a terceros" },
  { columna: "retencionesAFavor", numero: numeroCampoIca("retenciones_a_favor"), nombre: "Retenciones que le practicaron" },
  { columna: "saldoFavorAnterior", numero: numeroCampoIca("saldo_favor_anterior"), nombre: "Saldo a favor anterior" },
  { columna: "sancion1", numero: numeroCampoIca("sancion_1"), nombre: "Sanción 1" },
  { columna: "sancion2", numero: numeroCampoIca("sancion_2"), nombre: "Sanción 2" },
  { columna: "intereses", numero: numeroCampoIca("intereses"), nombre: "Intereses de mora" },
  { columna: "otroSuma", numero: "", nombre: "Otros que suman" },
  { columna: "otroResta", numero: "", nombre: "Otros que restan" },
  { columna: "totalAPagar", numero: numeroCampoIca("total_a_pagar"), nombre: "Total a pagar" },
  { columna: "saldoAFavor", numero: numeroCampoIca("saldo_a_favor"), nombre: "Saldo a favor" },
] as const satisfies readonly { columna: ColumnaValorIca; numero: string; nombre: string }[];

export type ColumnaVistaValoresIca = (typeof COLUMNAS_VALORES_ICA)[number]["columna"];
export type ValoresVistaIca = Record<ColumnaVistaValoresIca, string | null>;

/** Las columnas de las sanciones: debajo de su valor va el tipo. */
export const SANCION_DE_COLUMNA_ICA: Partial<Record<ColumnaVistaValoresIca, CampoSancionIca>> = { sancion1: "sancion_1", sancion2: "sancion_2" };

/** El tipo de cada sanción en un período: los de sus declaraciones vigentes, sin repetir («Extemporaneidad, Corrección»). */
export type TiposSancionPeriodoIca = Record<CampoSancionIca, string | null>;

function tiposSancionDelPeriodo(vigentes: readonly DeclaracionCompletitudIca[]): TiposSancionPeriodoIca {
  const salida = {} as TiposSancionPeriodoIca;
  for (const campo of CAMPOS_SANCION_ICA) {
    const textos = [...new Set(vigentes.flatMap((d) => (d.tiposSancion[campo] ? [textoTipoSancionIca(d.tiposSancion[campo]!)] : [])))];
    salida[campo] = textos.length > 0 ? textos.join(", ") : null;
  }
  return salida;
}

function sumarColumnas(grupos: readonly Partial<Record<ColumnaVistaValoresIca, string | null>>[]): ValoresVistaIca {
  const salida = {} as ValoresVistaIca;
  for (const { columna } of COLUMNAS_VALORES_ICA) salida[columna] = sumarValoresIca(grupos.map((g) => g[columna] ?? null));
  return salida;
}

/** Días entre dos fechas AAAA-MM-DD (hasta − desde), sin horas ni zona. */
export function diasEntreFechasIca(desde: string, hasta: string): number | null {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(desde);
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hasta);
  if (!a || !b) return null;
  const utc = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/**
 * Días de la presentación frente al vencimiento del Excel (campo 1): presentación − vencimiento.
 * Positivo = se presentó después del vencimiento (tarde); 0 = el mismo día; negativo = antes. Sin
 * vencimiento del Excel o sin presentación, null (la fecha límite leída del formulario es solo
 * referencia y no se usa).
 */
export function diasPresentacionIca(presentacion: string | null, vencimiento: string | null): number | null {
  if (!presentacion || !vencimiento) return null;
  return diasEntreFechasIca(vencimiento, presentacion);
}

const ultima = (fechas: readonly (string | null)[]) =>
  fechas.filter((f): f is string => Boolean(f)).sort().at(-1) ?? null;

/**
 * El cumplimiento de la fecha de un período (pestaña «Oportunidad»): «a tiempo» si se presentó el día
 * del vencimiento o antes, «tarde» si después, y «sin calendario» si se presentó y el municipio no
 * tiene el vencimiento de ese período en su calendario.
 */
export type CumplimientoIca = "a_tiempo" | "tarde" | "sin_calendario";

/** Sin fecha de presentación (o con una fecha que no se entiende), null: no hay qué medir. */
export function cumplimientoIca(fechaPresentacion: string | null, vencimiento: string | null): CumplimientoIca | null {
  if (!fechaPresentacion) return null;
  if (!vencimiento) return "sin_calendario";
  const dias = diasPresentacionIca(fechaPresentacion, vencimiento);
  if (dias == null) return null;
  return dias > 0 ? "tarde" : "a_tiempo";
}

/** «A tiempo · 2 días calendario antes», «A tiempo · el mismo día», «Tarde · 3 días calendario», «Sin calendario». */
export function textoCumplimientoIca(cumplimiento: CumplimientoIca, dias: number | null): string {
  if (cumplimiento === "sin_calendario") return "Sin calendario";
  if (dias == null) return cumplimiento === "tarde" ? "Tarde" : "A tiempo";
  const n = Math.abs(dias);
  const enDias = `${n} ${n === 1 ? "día" : "días"} calendario`;
  if (cumplimiento === "tarde") return `Tarde · ${enDias}`;
  return dias === 0 ? "A tiempo · el mismo día" : `A tiempo · ${enDias} antes`;
}

/** Cuántos períodos de la vista se presentaron después del vencimiento (el número de la pestaña). */
export const periodosTardeIca = (vista: VistaValoresIca) =>
  vista.municipios.reduce((n, m) => n + m.periodos.filter((p) => p.cumplimiento === "tarde").length, 0);

export type ValoresPeriodoIca = {
  mesFinal: number;
  etiqueta: string;
  estado: EstadoPeriodoIca;
  establecimientos: number;
  conCorreccion: boolean;
  /** Suma de las vigentes; null = sin dato o «No viene». */
  valores: ValoresVistaIca;
  /** El tipo de cada sanción, de las vigentes. */
  tiposSancion: TiposSancionPeriodoIca;
  /** La base gravable de alguna de las vigentes no venía y se calculó con la tarifa. */
  baseCalculada: boolean;
  /** Campo 1: el del calendario del municipio. */
  vencimiento: string | null;
  /** La fecha límite impresa en el formulario (referencia). */
  fechaLimiteLeida: string | null;
  /** Campo 2: la última de las vigentes. */
  fechaPresentacion: string | null;
  /** La fecha de pago (en pausa): la última de las vigentes. */
  fechaPago: string | null;
  /** Campo 3: los números de las vigentes. */
  radicado: string | null;
  dias: number | null;
  /** Si se presentó a tiempo frente al vencimiento; null sin fecha de presentación. */
  cumplimiento: CumplimientoIca | null;
};

export type ValoresMunicipioIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  periodicidad: string;
  periodos: ValoresPeriodoIca[];
  acumulado: ValoresVistaIca;
};

export type VistaValoresIca = { municipios: ValoresMunicipioIca[]; total: ValoresVistaIca };

/**
 * Los valores por municipio activo y período esperado (solo cuentan las confirmadas vigentes), con
 * el acumulado de cada municipio y el total del cargue.
 */
export function valoresIca(completitud: CompletitudIca, declaraciones: readonly DeclaracionCompletitudIca[]): VistaValoresIca {
  const porId = new Map(declaraciones.map((d) => [d.id, d]));
  const municipios = completitud.filas.map((fila): ValoresMunicipioIca => {
    const periodos = fila.celdas.map((celda): ValoresPeriodoIca => {
      const vigentes = celda.vigentes.map((id) => porId.get(id)).filter((d): d is DeclaracionCompletitudIca => Boolean(d));
      const fechaPresentacion = ultima(vigentes.map((d) => d.fechaPresentacion));
      const radicados = vigentes.map((d) => d.numero?.trim()).filter((n): n is string => Boolean(n));
      return {
        mesFinal: celda.mesFinal,
        etiqueta: celda.etiqueta,
        estado: celda.estado,
        establecimientos: celda.establecimientos,
        conCorreccion: celda.conCorreccion,
        valores: sumarColumnas(vigentes.map((d) => d.valores)),
        tiposSancion: tiposSancionDelPeriodo(vigentes),
        baseCalculada: vigentes.some((d) => d.baseCalculada === true),
        vencimiento: celda.vencimiento,
        fechaLimiteLeida: ultima(vigentes.map((d) => d.fechaLimiteLeida)),
        fechaPresentacion,
        fechaPago: ultima(vigentes.map((d) => d.fechaPago)),
        radicado: radicados.length > 0 ? radicados.join(", ") : null,
        dias: diasPresentacionIca(fechaPresentacion, celda.vencimiento),
        cumplimiento: cumplimientoIca(fechaPresentacion, celda.vencimiento),
      };
    });
    return {
      municipioId: fila.municipioId,
      nombre: fila.nombre,
      departamento: fila.departamento,
      periodicidad: fila.periodicidad,
      periodos,
      acumulado: sumarColumnas(periodos.map((p) => p.valores)),
    };
  });
  return { municipios, total: sumarColumnas(municipios.map((m) => m.acumulado)) };
}

/** «3 días tarde», «El mismo día», «2 días antes». */
export function textoDiasIca(dias: number | null): string | null {
  if (dias == null) return null;
  if (dias === 0) return "El mismo día";
  const n = Math.abs(dias);
  return `${n} ${n === 1 ? "día" : "días"} ${dias > 0 ? "tarde" : "antes"}`;
}
