// Textos de la prueba de variantes (puro): lo que ven la pantalla «Probar
// variantes (Beta)» y `npm run balance:probar`.
import { fmt } from "@/lib/format";
import type { MotivoDescuadre } from "@/lib/balance/cuadre-borrador";
import type { DiagnosticoArchivo } from "@/lib/balance/diagnostico-archivo";
import type { SpecCarga } from "./esquema";
import type { ResultadoPruebaVariantes, ResultadoVariante } from "./variantes";

export function textoMotivo(m: MotivoDescuadre): string {
  switch (m.tipo) {
    case "ecuacion":
      return `Ecuación contable: ${fmt(m.monto)}`;
    case "partida_doble":
      return `Partida doble: ${fmt(m.monto)}`;
    case "clases":
      return `Clases que no cruzan con el archivo: ${m.clases.map((c) => `${c.clase} ${fmt(c.diff)}`).join(", ")}`;
    case "agrupadoras":
      return `${m.masDe ? "Más de " : ""}${m.cantidad} agrupadora(s) sin cuadrar con su desglose (${m.codigos.join(", ")}${m.cantidad > m.codigos.length ? "…" : ""})`;
  }
}

export function textoVeredicto(v: ResultadoVariante): string {
  if (v.veredicto.estado === "cuadrado") return "Cuadrado";
  if (v.veredicto.estado === "sin_verificar") return "Sin verificar";
  return `Descuadrado: ${v.veredicto.motivos.map(textoMotivo).join("; ")}`;
}

export type VarianteVista = {
  id: string;
  esActual: boolean;
  /** Cambios frente a la lectura actual, en el lenguaje del editor. */
  cambios: string[];
  /** Solo cambia la estructura: se aplica en el editor y luego «Reprocesar sin IA». */
  aplicableEnEditor: boolean;
  /** Los cambios que son de la estructura (los demás son opciones del cliente). */
  cambiosEstructura: string[];
  spec: SpecCarga;
  /** Cambios que no son de la estructura y que la pantalla explica cómo aplicar. */
  cambiarImputarSoloHojas: boolean;
  /** Quitar TODAS las correcciones guardadas del cliente. */
  quitarCorrecciones: boolean;
  /** Quitar solo las correcciones guardadas de estas cuentas. */
  quitarCorreccionesDe: string[];
  estado: "cuadrado" | "descuadrado" | "sin_verificar";
  motivos: string[];
  cuentas: number;
  terceros: number;
  advertencia: string | null;
  /** Aviso cuando muchas cuentas no cumplen la identidad del saldo (columnas dudosas). */
  avisoFilas: string | null;
};

export type ArreglosVista = {
  /** Variante sobre la que se hacen (cambios; vacío = la lectura actual). */
  sobre: string[];
  sobreId: string;
  pasos: { texto: string; motivo: string; soloEnBorrador: boolean }[];
  estado: "cuadrado" | "descuadrado" | "sin_verificar";
  motivos: string[];
  /** Cuántos pasos quedan memorizados al pulsar «Guardar cambios» en el borrador. */
  memorizables: number;
};

export type DiagnosticoVista = {
  causa: DiagnosticoArchivo["causa"];
  hallazgos: { texto: string; deLaLectura: boolean }[];
};

export type PruebaVariantesVista = {
  variantes: VarianteVista[];
  /** Opciones que no cambian nada en este archivo. */
  sinEfecto: string[];
  lecturas: number;
  /** Variantes evaluadas en total (incluye las que solo cambian opciones del cliente). */
  evaluadas: number;
  /** La búsqueda se cortó por tiempo o por tope. */
  agotada: boolean;
  arreglos: ArreglosVista | null;
  diagnostico: DiagnosticoVista | null;
  segundos: number;
  correccionesCliente: number;
  imputarSoloHojasCliente: boolean;
};

export function vistaPruebaVariantes(
  r: ResultadoPruebaVariantes,
  extra: { segundos: number; correccionesCliente: number; imputarSoloHojasCliente: boolean; maxVariantes?: number },
): PruebaVariantesVista {
  const aVista = (v: ResultadoVariante): VarianteVista => ({
    id: v.id,
    esActual: v === r.actual,
    cambios: v.cambios.map((c) => c.etiqueta),
    aplicableEnEditor: v.aplicableEnEditor,
    cambiosEstructura: v.cambios.filter((c) => c.dimension !== "soloHojas" && c.dimension !== "correcciones").map((c) => c.etiqueta),
    spec: v.config.spec,
    cambiarImputarSoloHojas: v.cambios.some((c) => c.dimension === "soloHojas"),
    quitarCorrecciones: !v.config.conCorrecciones && extra.correccionesCliente > 0,
    quitarCorreccionesDe: v.config.conCorrecciones ? v.config.sinCorreccionDe : [],
    estado: v.veredicto.estado,
    motivos: v.veredicto.estado === "descuadrado" ? v.veredicto.motivos.map(textoMotivo) : [],
    cuentas: v.cuentas,
    terceros: v.terceros,
    advertencia: v.advertencia,
    avisoFilas:
      v.cuadranFilas != null && v.cuadranFilas < 0.8
        ? `Solo el ${Math.round(v.cuadranFilas * 100)} % de las cuentas cumple saldo inicial + débitos − créditos = saldo final: las columnas de montos no parecen las correctas.`
        : null,
  });
  const vistaArreglos = (): ArreglosVista | null => {
    const a = r.arreglos;
    if (!a || a.pasos.length === 0) return null;
    const v = a.despues.veredicto;
    return {
      sobre: a.sobre.cambios.map((c) => c.etiqueta),
      sobreId: a.sobre.id,
      pasos: a.pasos.map((p) => ({ texto: p.texto, motivo: p.motivo, soloEnBorrador: p.filaNum != null })),
      estado: v.estado,
      motivos: v.estado === "descuadrado" ? v.motivos.map(textoMotivo) : [],
      memorizables: a.correcciones.length,
    };
  };
  const conEfecto = r.variantes.filter((v) => !v.sinEfecto);
  const top = conEfecto.slice(0, extra.maxVariantes ?? 8);
  // La lectura actual siempre se muestra, para comparar, y también la variante
  // sobre la que se buscaron los arreglos por cuenta.
  if (!top.includes(r.actual)) top.push(r.actual);
  if (r.arreglos && !top.includes(r.arreglos.sobre)) top.push(r.arreglos.sobre);
  return {
    variantes: top.map(aVista),
    sinEfecto: r.variantes.filter((v) => v.sinEfecto).map((v) => v.cambios.map((c) => c.etiqueta).join(" + ")),
    lecturas: r.lecturas,
    evaluadas: r.evaluadas,
    agotada: r.agotada,
    arreglos: vistaArreglos(),
    diagnostico: r.diagnostico
      ? { causa: r.diagnostico.causa, hallazgos: r.diagnostico.hallazgos.map((h) => ({ texto: h.texto, deLaLectura: h.deLaLectura })) }
      : null,
    segundos: extra.segundos,
    correccionesCliente: extra.correccionesCliente,
    imputarSoloHojasCliente: extra.imputarSoloHojasCliente,
  };
}
