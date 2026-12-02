// Lo DECLARADO al leer el archivo de un borrador, para la lista de borradores: qué trae (Ingresos y
// Activos fijos), qué es cada fila y la moneda (Cartera y CxP), cómo se agrupan los conceptos y si se
// separa por centro (Nómina), y cómo viene el tipo de inventario. Puro, sin BD.
//
// Sale del spec del lote, que guarda las respuestas de la carga: lo que declare la versión del
// patrón no reemplaza lo que se respondió para ESE archivo.
import { INFO_CONTENIDO_ACTIVOS, leerContenidoActivosDeLote, type ContenidoActivos } from "./activos/contenido-archivo";
import { INFO_TIPO_FORMATO, tipoFormatoCartera, type TipoFormatoCartera } from "./cartera/tipo-formato";
import { datosCorreccionDeLote } from "./correccion-lectura";
import type { DescriptorModulo } from "./descriptores";
import { SpecModuloSchema, type SpecModulo } from "./extraccion/esquema";
import { contenidoResta, descripcionContenidoCargado, leerContenidoDeLote } from "./ingresos/contenido-archivo";
import { agruparPorDeLote, etiquetaAgruparPor, type AgruparPorNomina } from "./nomina/agrupar-por";
import { ROL_AGRUPADOR_CARGA } from "./patrones/aplicar";
import { textoContenido } from "./patrones/contenido-version";
import { modoClasificadorDe, type ModoClasificador } from "./perfil-modulo";

/** El color del chip: lo distinto se ve distinto (lo que resta y lo que llega a medias, en naranja). */
export type TonoDeclarado = "blue" | "ok" | "warn" | "ink";
export type DeclaradoBorrador = {
  texto: string;
  tono: TonoDeclarado;
  /** Explicación al pasar el puntero. */
  detalle: string;
};

const TONO_ACTIVOS: Record<ContenidoActivos, TonoDeclarado> = { ambos: "ok", costo: "blue", depreciacion: "warn" };
const TONO_FORMATO: Record<TipoFormatoCartera, TonoDeclarado> = { documento: "blue", edades: "ok", documento_edades: "ok", cuenta_tercero: "warn" };
const TONO_AGRUPAR: Record<AgruparPorNomina, TonoDeclarado> = { codigo: "blue", concepto: "ok", cuenta: "warn" };
const TIPO_INVENTARIO: Record<ModoClasificador, { texto: string; detalle: string }> = {
  columna: { texto: "Tipo en cada fila", detalle: "El tipo de inventario viene en una columna, en cada fila." },
  arrastrar: { texto: "Tipo una vez por bloque", detalle: "El tipo de inventario se escribe una vez y vale para las filas que siguen." },
  seccion: { texto: "Tipo en renglón de título", detalle: "El tipo de inventario va en un renglón de título, encima de los productos que agrupa." },
  global: { texto: "Un único tipo", detalle: "Todo el archivo es de un mismo tipo de inventario." },
};

function deIngresos(descriptor: DescriptorModulo, specJson: unknown): DeclaradoBorrador[] {
  const s = leerContenidoDeLote(specJson);
  const texto = textoContenido(descriptor, s?.contenido);
  if (!s || !texto) return [];
  const tono: TonoDeclarado = contenidoResta(s.contenido) ? "warn" : s.contenido === "mixto" ? "ok" : "blue";
  return [{ texto, tono, detalle: `Declarado al cargarlo: ${descripcionContenidoCargado(s.contenido, s.invertido)}.` }];
}

function deActivos(specJson: unknown): DeclaradoBorrador[] {
  const contenido = leerContenidoActivosDeLote(specJson);
  if (!contenido) return [];
  const { rotulo, ayuda } = INFO_CONTENIDO_ACTIVOS[contenido];
  return [{ texto: rotulo, tono: TONO_ACTIVOS[contenido], detalle: `Declarado al cargarlo. ${ayuda}` }];
}

function deCartera(spec: SpecModulo | null): DeclaradoBorrador[] {
  if (!spec) return [];
  const { tipo } = tipoFormatoCartera(spec);
  const { etiqueta, fila } = INFO_TIPO_FORMATO[tipo];
  return [
    { texto: etiqueta, tono: TONO_FORMATO[tipo], detalle: `${fila}.` },
    ...(spec.monedaArchivo && spec.monedaArchivo !== "COP"
      ? [{ texto: spec.monedaArchivo, tono: "warn" as const, detalle: `Los importes del archivo vienen en ${spec.monedaArchivo}.` }]
      : []),
  ];
}

function deNomina(descriptor: DescriptorModulo, specJson: unknown, spec: SpecModulo | null): DeclaradoBorrador[] {
  const agruparPor = agruparPorDeLote(specJson);
  const etiqueta = etiquetaAgruparPor(agruparPor).toLocaleLowerCase("es");
  const separa = (spec?.columnas[ROL_AGRUPADOR_CARGA] ?? 0) >= 1;
  const respondioNo = datosCorreccionDeLote(specJson, true).respuestas.separarAgrupador === false;
  return [
    { texto: `Por ${etiqueta}`, tono: TONO_AGRUPAR[agruparPor], detalle: `Los conceptos se agrupan por ${etiqueta}.` },
    ...(!descriptor.confirmarAgrupadorEnCarga
      ? []
      : separa
        ? [{ texto: "Por centro de costo", tono: "ok" as const, detalle: "El cargue se separa por centro de costo." }]
        : respondioNo
          ? [{ texto: "Sin separar por centro", tono: "ink" as const, detalle: "Al cargarlo se respondió que no se separa por centro de costo." }]
          : []),
  ];
}

function deInventarios(spec: SpecModulo | null): DeclaradoBorrador[] {
  if (!spec) return [];
  const reglas = spec.lecturaEstructurada;
  const modo: ModoClasificador = reglas?.seccion
    ? "seccion"
    : reglas?.campos.some((c) => c.rol === "tipo") ? "columna" : modoClasificadorDe(spec);
  const { texto, detalle } = TIPO_INVENTARIO[modo];
  return [{ texto, tono: modo === "global" ? "ok" : "blue", detalle }];
}

/** Lo declarado al leer el archivo del borrador; vacío si el borrador no lo registró. */
export function declaradoDeBorrador(descriptor: DescriptorModulo, specJson: unknown): DeclaradoBorrador[] {
  if (descriptor.confirmarContenidoEnCarga) return deIngresos(descriptor, specJson);
  if (descriptor.confirmarContenidoActivosEnCarga) return deActivos(specJson);
  const leido = SpecModuloSchema.safeParse(specJson);
  const spec = leido.success ? leido.data : null;
  if (descriptor.crucePorTercero.detalleTercero) return deCartera(spec);
  if (descriptor.consolidado) return deNomina(descriptor, specJson, spec);
  return descriptor.codigo === "INV" ? deInventarios(spec) : [];
}
