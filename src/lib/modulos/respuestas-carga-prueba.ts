// Las respuestas de la carga que SUPONE la prueba del mapeo en el editor de patrones. Puro y sin
// dependencias de servidor: lo usa el panel de la prueba en el navegador.
//
// El editor no tiene carga: no hay a quién preguntarle si el archivo trae total, qué trae, cómo
// se agrupa… Pero el borrador sale del mapeo MÁS esas respuestas (`mapeoDeCarga`), así que la
// prueba las pide también —como se dejaron al guardar la versión o, si no, con lo más habitual— y
// las manda con los MISMOS campos
// que el modal de carga. El servidor las lee con el mismo lector (`respuestasCargaDeFormulario`).
import type { SpecModulo } from "./extraccion/esquema";
import type { PreguntasCarga } from "./mapeo-de-carga";
import type { PropuestasPrueba } from "./patrones/propuestas-prueba";
import { esContenidoActivos } from "./activos/contenido-archivo";
import { esContenidoArchivo, esSignoNotasCredito, esSignoVentas, exigeSignoNotasCredito, exigeSignoVentas } from "./ingresos/contenido-archivo";

export type RespuestasPrueba = {
  /** «¿El archivo trae el valor total?» */
  total: "si" | "no";
  /** La celda del total como en Excel («M160»), con «Sí». */
  celdaTotal: string;
  /** TRM de cierre de una hoja en divisa, tal como se escribe («4.150,25»). */
  trm: string;
  separarCentro: "si" | "no";
  /** Vacío = la primera opción que el mapeo permite. */
  agruparPor: string;
  contenido: string;
  signoVentas: string;
  signoNotasCredito: string;
  contenidoActivos: string;
  /** Mes de corte AAAA-MM; vacío = sin mes (entran todas las filas). */
  mes: string;
  /** La celda de un pie de página que no se reconoce solo («A25»); vacío = ninguno. */
  celdaPie: string;
};

/** Lo que se supone mientras el administrador no cambie nada: el caso más común de la carga. */
export const RESPUESTAS_PRUEBA_INICIALES: RespuestasPrueba = {
  total: "no",
  celdaTotal: "",
  trm: "",
  separarCentro: "si",
  agruparPor: "",
  contenido: "mixto",
  signoVentas: "positivo",
  signoNotasCredito: "negativo",
  contenidoActivos: "ambos",
  mes: "",
  celdaPie: "",
};

/** ¿Siguen sin responder las que la prueba puede buscar en el archivo: el total, el pie y el mes? */
export const sinResponderDelArchivo = (r: RespuestasPrueba): boolean =>
  r.total === "no" && r.celdaTotal.trim() === "" && r.celdaPie.trim() === "" && r.mes === "";

/** Las respuestas como se ven en el panel, con lo que la prueba encontró en el archivo. */
export const conPropuestas = (r: RespuestasPrueba, p: PropuestasPrueba): RespuestasPrueba => ({
  ...r,
  ...(p.total ? { total: "si" as const, celdaTotal: p.total.celda } : {}),
  ...(p.pie ? { celdaPie: p.pie.celda } : {}),
  ...(p.mes ? { mes: p.mes } : {}),
});

/**
 * Las respuestas guardadas con una versión de patrón. Lo que no sea válido queda en lo habitual;
 * `null` si no hay nada guardado. La usa también el servidor antes de guardarlas.
 */
export function leerRespuestasPrueba(valor: unknown): RespuestasPrueba | null {
  if (valor == null || typeof valor !== "object" || Array.isArray(valor)) return null;
  const v = valor as Record<string, unknown>;
  const inicial = RESPUESTAS_PRUEBA_INICIALES;
  const texto = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  return {
    total: v.total === "si" ? "si" : "no",
    celdaTotal: texto(v.celdaTotal, 12),
    trm: texto(v.trm, 30),
    separarCentro: v.separarCentro === "no" ? "no" : "si",
    agruparPor: texto(v.agruparPor, 40),
    contenido: esContenidoArchivo(v.contenido) ? v.contenido : inicial.contenido,
    signoVentas: esSignoVentas(v.signoVentas) ? v.signoVentas : inicial.signoVentas,
    signoNotasCredito: esSignoNotasCredito(v.signoNotasCredito) ? v.signoNotasCredito : inicial.signoNotasCredito,
    contenidoActivos: esContenidoActivos(v.contenidoActivos) ? v.contenidoActivos : inicial.contenidoActivos,
    mes: typeof v.mes === "string" && /^\d{4}-\d{2}$/.test(v.mes) ? v.mes : "",
    celdaPie: texto(v.celdaPie, 12),
  };
}

export type PreguntasVisibles = {
  total: boolean;
  trm: boolean;
  centro: boolean;
  agruparPor: { id: string; etiqueta: string }[];
  contenido: boolean;
  contenidoActivos: boolean;
  mes: boolean;
};

/** Las preguntas que el modal haría con ESTE mapeo (el centro y la agrupación dependen de él). */
export function preguntasVisibles(preguntas: PreguntasCarga, spec: Pick<SpecModulo, "columnas" | "monedaArchivo">): PreguntasVisibles {
  return {
    total: preguntas.total,
    trm: preguntas.trm && !!spec.monedaArchivo && spec.monedaArchivo !== "COP",
    centro: preguntas.centroCosto && (spec.columnas.agrupador ?? 0) >= 1,
    agruparPor: (preguntas.agruparPor ?? []).filter((o) => (spec.columnas[o.rol] ?? 0) >= 1).map(({ id, etiqueta }) => ({ id, etiqueta })),
    contenido: preguntas.contenido,
    contenidoActivos: preguntas.contenidoActivos,
    mes: preguntas.mesDeCorte,
  };
}

/** «4.150,25» o «4150.25» → «4150.25». */
function numeroEscrito(texto: string): string {
  const limpio = texto.trim().replace(/\s/g, "");
  return limpio.includes(",") ? limpio.replace(/\./g, "").replace(",", ".") : limpio;
}

/**
 * Los campos del formulario que manda la prueba: los MISMOS nombres que manda el modal de carga
 * («totalArchivo», «separarAgrupador», «contenidoArchivo»…), solo de las preguntas que aplican.
 */
export function camposRespuestasPrueba(
  preguntas: PreguntasCarga,
  spec: Pick<SpecModulo, "columnas" | "monedaArchivo">,
  r: RespuestasPrueba,
): Record<string, string> {
  const visibles = preguntasVisibles(preguntas, spec);
  const campos: Record<string, string> = {};
  if (visibles.total) {
    campos.totalArchivo = r.total;
    if (r.total === "si") campos.celdaTotal = r.celdaTotal.trim();
  }
  if (visibles.trm && r.trm.trim()) campos.trmCierre = numeroEscrito(r.trm);
  if (visibles.centro) campos.separarAgrupador = r.separarCentro;
  if (visibles.agruparPor.length > 0) {
    const elegida = visibles.agruparPor.find((o) => o.id === r.agruparPor) ?? visibles.agruparPor[0];
    campos.agruparPor = elegida.id;
  }
  if (visibles.contenido) {
    campos.contenidoArchivo = r.contenido;
    const contenido = esContenidoArchivo(r.contenido) ? r.contenido : null;
    if (exigeSignoVentas(contenido)) campos.signoVentas = r.signoVentas;
    if (exigeSignoNotasCredito(contenido)) campos.signoNotasCredito = r.signoNotasCredito;
  }
  if (visibles.contenidoActivos) campos.contenidoActivos = r.contenidoActivos;
  if (visibles.mes && /^\d{4}-\d{2}$/.test(r.mes)) campos.periodoFin = `${r.mes}-01`;
  // El pie de página se pregunta en todos los módulos; los que se reconocen solos no hace falta ubicarlos.
  if (r.celdaPie.trim()) campos.celdaPie = r.celdaPie.trim();
  return campos;
}
