// Lo que «Probar variantes» muestra en el editor del patrón — puro, sin BD.
//
// Cada variante se cuenta por lo que cambia frente al mapeo del editor, con los rótulos que se ven en
// pantalla, y con lo que pasaría al usarla: filas, total, qué coincide y qué queda por revisar.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { modoTerceroDe } from "../cartera/modo-tercero";
import { INFO_TIPO_FORMATO } from "../cartera/tipo-formato";
import type { DescriptorModulo } from "../descriptores";
import type { DiagnosticoMapeo, VeredictoMapeo } from "../extraccion/diagnostico-mapeo";
import type { SpecModulo } from "../extraccion/esquema";
import { etiquetaAgrupador } from "../etiqueta-agrupador";
import { letraColumnaModulo, modoClasificadorDe, type ModoClasificador } from "../perfil-modulo";
import type { ExplicacionMapeo } from "./explicar-diferencia";
import { explicarDiferencia } from "./explicar-diferencia";
import type { LecturaProbada, ResultadoVariantesMapeo } from "./variantes-mapeo";

export type LecturaVista = { veredicto: VeredictoMapeo; filas: number; total: number };

export type VarianteMapeoVista = LecturaVista & {
  id: string;
  cambios: string[];
  /** Lo que el archivo trae para comparar y coincide con esta lectura. */
  coincide: string[];
  /** Lo que quedaría por corregir o confirmar. */
  pendiente: string[];
  spec: SpecModulo;
  hoja: string;
  /** Es de otra hoja: el editor debe cargar sus columnas antes de usarla. */
  cambiaHoja: boolean;
};

export type VariantesMapeoVista = {
  actual: LecturaVista;
  variantes: VarianteMapeoVista[];
  /** Solo sin variantes: por qué no hay otra lectura mejor. */
  explicacion: ExplicacionMapeo | null;
  lecturas: number;
  descartadas: number;
  agotada: boolean;
  segundos: number;
};

const MAX_CAMBIOS = 6;
const MAX_PENDIENTES = 3;

/** Los rótulos de las tarjetas del editor (`dibujos-formato.tsx`). */
const ROTULO_TOTALES: Record<NonNullable<SpecModulo["subtotales"]>, string> = {
  auto: "Detectarlas solas",
  rotulo: "Solo las que dicen «Total»",
  nunca: "No trae totales",
  manual: "Indicarlas yo",
};
const ROTULO_AGRUPADOR: Record<ModoClasificador, string> = {
  columna: "En cada fila",
  arrastrar: "Una vez por bloque",
  seccion: "En un renglón de título",
  global: "Un único clasificador para todo el archivo",
};
const ROTULO_NIT = { columna: "En cada fila", cabecera: "En una fila del cliente, con sus documentos debajo" } as const;

/** Qué cambia del mapeo del editor al de una variante, con los nombres que se ven en pantalla. */
export function cambiosDelMapeo(descriptor: DescriptorModulo, antes: LecturaProbada, despues: LecturaProbada): string[] {
  const hoja = despues.hoja;
  const a = antes.spec;
  const b = despues.spec;
  if (hoja && hoja.nombre !== antes.hoja?.nombre) return [`Leer la hoja «${hoja.nombre.trim()}» con las columnas que el sistema reconoce en ella`];
  if (a.filaEncabezado !== b.filaEncabezado) {
    return [`Tomar los títulos de la fila ${filaDeExcel(hoja, b.filaEncabezado)} con las columnas que el sistema reconoce en ella`];
  }
  const columna = (c: number): string => {
    if (c < 1) return "sin mapear";
    const titulo = String(hoja?.filas[b.filaEncabezado - 1]?.[c - 1] ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    return `${letraColumnaModulo(c + (hoja?.columnaInicial ?? 0))}${titulo ? ` «${titulo}»` : ""}`;
  };
  const cambios: string[] = [];
  for (const rol of descriptor.columnas) {
    const de = a.columnas[rol.nombre] ?? 0;
    const hasta = b.columnas[rol.nombre] ?? 0;
    if (de !== hasta) cambios.push(`${rol.etiqueta}: ${columna(hasta)} (antes ${columna(de)})`);
  }
  if (modoClasificadorDe(a) !== modoClasificadorDe(b)) {
    const rol = descriptor.columnas.find((c) => c.nombre === descriptor.clasificador);
    cambios.push(`${etiquetaAgrupador(rol?.etiqueta ?? descriptor.clasificador)}: «${ROTULO_AGRUPADOR[modoClasificadorDe(b)]}»`);
  }

  const suman = (s: SpecModulo) => new Map((s.familias?.edades ?? []).filter((r) => r.clase !== "excluir").map((r) => [r.columna, r.etiqueta]));
  const [rangosDe, rangosHasta] = [suman(a), suman(b)];
  const entran = [...rangosHasta].filter(([c]) => !rangosDe.has(c)).map(([, etiqueta]) => `«${etiqueta}»`);
  const salen = [...rangosDe].filter(([c]) => !rangosHasta.has(c)).map(([, etiqueta]) => `«${etiqueta}»`);
  if (entran.length > 0) cambios.push(`Rangos de vencimiento que entran: ${entran.join(", ")}`);
  if (salen.length > 0) cambios.push(`Rangos de vencimiento que no suman: ${salen.join(", ")}`);

  if (descriptor.crucePorTercero.detalleTercero) {
    if (a.tipoFormato !== b.tipoFormato) {
      const tipo = (s: SpecModulo) => (s.tipoFormato ? `«${INFO_TIPO_FORMATO[s.tipoFormato].etiqueta}»` : "sin elegir");
      cambios.push(`Tipo de formato: ${tipo(b)} (antes ${tipo(a)})`);
    }
    if (modoTerceroDe(a) !== modoTerceroDe(b)) cambios.push(`El NIT viene: «${ROTULO_NIT[modoTerceroDe(b)]}» (antes «${ROTULO_NIT[modoTerceroDe(a)]}»)`);
  }
  const [totalesDe, totalesHasta] = [a.subtotales ?? "auto", b.subtotales ?? "auto"];
  if (totalesDe !== totalesHasta) cambios.push(`Filas de total: «${ROTULO_TOTALES[totalesHasta]}» (antes «${ROTULO_TOTALES[totalesDe]}»)`);

  if (cambios.length === 0) return ["Usar el mapeo que propone el sistema"];
  return cambios.length > MAX_CAMBIOS ? [...cambios.slice(0, MAX_CAMBIOS - 1), `y ${cambios.length - MAX_CAMBIOS + 1} cambios más`] : cambios;
}

const filaDeExcel = (hoja: GridHoja | null, fila: number): number => hoja?.filasFisicas?.[fila - 1] ?? fila;

const resumen = (d: DiagnosticoMapeo): LecturaVista => ({ veredicto: d.veredicto, filas: d.filas, total: d.total });

const SIN_OTRA_LECTURA: ExplicacionMapeo = {
  causa: "sin_resolver",
  hallazgos: ["Ninguna otra hoja, columna ni opción de lectura lo deja mejor. Revisa lo señalado arriba con quien conoce el archivo."],
};

/** Por qué no hay variantes. Si el mapeo de ahora no lee nada, se explica la lectura a la que menos le falta. */
function explicacionSinVariantes(descriptor: DescriptorModulo, r: ResultadoVariantesMapeo): ExplicacionMapeo {
  const propia = explicarDiferencia(descriptor, r.actual);
  if (propia || !r.cercana) return propia ?? SIN_OTRA_LECTURA;
  const { filas, total } = r.cercana.diagnostico;
  const conCambios = `La lectura más cercana suma $ ${total.toLocaleString("es-CO", { maximumFractionDigits: 2 })} en ${filas.toLocaleString("es-CO")} filas, con: ${cambiosDelMapeo(descriptor, r.actual, r.cercana).join("; ")}.`;
  const suya = explicarDiferencia(descriptor, r.cercana);
  return { causa: suya?.causa ?? "sin_resolver", hallazgos: [conCambios, ...(suya?.hallazgos ?? ["Aun así queda algo por corregir: ponlo así, vuelve a probar y revisa lo que señale."])] };
}

export function vistaVariantesMapeo(descriptor: DescriptorModulo, r: ResultadoVariantesMapeo, segundos: number): VariantesMapeoVista {
  return {
    actual: resumen(r.actual.diagnostico),
    variantes: r.variantes.map((v, i) => {
      const hoja = v.hoja?.nombre ?? v.spec.hoja;
      const { comprobaciones } = v.diagnostico;
      return {
        ...resumen(v.diagnostico),
        id: String(i + 1),
        cambios: cambiosDelMapeo(descriptor, r.actual, v),
        coincide: comprobaciones.filter((c) => c.nivel === "bien").map((c) => c.titulo),
        pendiente: comprobaciones.filter((c) => c.nivel === "corregir" || c.nivel === "confirmar").slice(0, MAX_PENDIENTES).map((c) => `${c.titulo}. ${c.detalle}`),
        spec: { ...v.spec, hoja },
        hoja,
        cambiaHoja: hoja !== r.actual.hoja?.nombre,
      };
    }),
    explicacion: r.variantes.length > 0 ? null : explicacionSinVariantes(descriptor, r),
    lecturas: r.lecturas,
    descartadas: r.descartadas,
    agotada: r.agotada,
    segundos,
  };
}
