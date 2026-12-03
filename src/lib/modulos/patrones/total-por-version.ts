// El total que daría el archivo leído con UNA versión del patrón y lo respondido hasta ahora en la
// carga. Puro, sin BD.
//
// Es la misma lectura que hace «Crear borrador» —la misma ubicación de la versión, las respuestas por
// `mapeoDeCarga` y el mismo criterio de qué suma (`promoverStaging`)—, así que el total que se ve al
// escoger la versión es el del borrador. No crea nada.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { esMonedaExtranjera } from "../cartera/moneda";
import type { DescriptorModulo } from "../descriptores";
import { transformarModulo } from "../extraccion/transformar";
import { mapeoDeCarga, type RespuestasCarga } from "../mapeo-de-carga";
import type { AgruparPorNomina } from "../nomina/agrupar-por";
import { normalizarSpecModuloArchivo } from "../perfil-modulo";
import { esImputable, promoverStaging, type FilaStagingModulo } from "../promocion";
import { controlSubtotales } from "../subtotales";
import { aplicarPatronASpec } from "./aplicar";
import { mejorVersion, type VersionCandidata } from "./mejor-version";
import type { TotalVersion } from "./total-version";

const FALTA_TRM = "Falta la TRM de cierre: los importes están en moneda extranjera.";

export function totalConVersion(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  version: VersionCandidata,
  opciones: {
    /** Hoja donde la versión encontró su encabezado. */
    hoja: string | null;
    respuestas: RespuestasCarga;
    /** Hoja con que se respondió la carga: la celda del total solo vale en ella. */
    hojaRespuestas: string | null;
    /** Nómina: un anexo se agrupa como el cargue al que se suma. */
    anexoAgruparPor?: AgruparPorNomina | null;
    ahora?: Date;
  },
): TotalVersion {
  const sinTotal = (motivo: string): TotalVersion => ({ versionId: version.id, ok: false, motivo });

  const ubicacion = mejorVersion(descriptor, hojas, [version], { hojaElegida: opciones.hoja });
  const hoja = ubicacion ? hojas.find((h) => h.nombre === ubicacion.hoja) : undefined;
  if (!ubicacion?.coincidencia.elegible || !hoja) return sinTotal("El archivo ya no coincide con esta versión.");
  const base = normalizarSpecModuloArchivo(descriptor, aplicarPatronASpec(descriptor, ubicacion, hoja).spec);
  if (base.lecturaEstructurada) return sinTotal("Se lee con la asistencia de Inventarios.");

  const respuestas: RespuestasCarga = hoja.nombre === opciones.hojaRespuestas
    ? opciones.respuestas
    : { ...opciones.respuestas, total: null, celdaTotal: null, subtotalesFila: null };
  const mapeo = mapeoDeCarga(descriptor, base, hoja, respuestas, {
    conPatron: true,
    faltantes: "seguir",
    anexoAgruparPor: opciones.anexoAgruparPor,
    ahora: opciones.ahora,
  });
  if (!mapeo.ok) return sinTotal(mapeo.message);
  const { spec } = mapeo;
  // Sin la TRM se leerían dólares como si fueran pesos: no hay total que mostrar.
  if (descriptor.crucePorTercero.detalleTercero && esMonedaExtranjera(spec.monedaArchivo) && !(spec.trmCierre != null && spec.trmCierre > 0)) {
    return sinTotal(FALTA_TRM);
  }

  const lectura = transformarModulo(descriptor, spec, hoja);
  if (lectura.erroresLectura?.length) return sinTotal(lectura.erroresLectura[0]);
  if (lectura.importesSinTrm?.length) return sinTotal(FALTA_TRM);
  if (lectura.sinNotasCreditoReconocidas) return sinTotal("Ninguna fila se reconoce como nota crédito para aplicarle el signo.");

  const filas: FilaStagingModulo[] = lectura.filas.map((f) => ({
    filaNum: f.filaNum,
    clasificador: f.clasificador,
    valor: f.valor,
    datos: f.datos,
    tipoFila: f.tipoFila,
    omitida: f.omitida ?? null,
    motivo: f.motivo ?? null,
  }));
  if (!filas.some((f) => f.tipoFila === "movimiento")) return sinTotal("Con esta versión no se lee ningún ítem.");
  const columnasNumericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
  const promocion = promoverStaging(filas, columnasNumericas);
  const { granTotal } = controlSubtotales(filas, (f) => esImputable({ ...f, omitida: f.omitida ?? null }, columnasNumericas));
  return {
    versionId: version.id,
    ok: true,
    total: promocion.total,
    filas: promocion.filas,
    archivo: granTotal && granTotal.estado !== "no_validado" && granTotal.diferencia != null
      ? {
          filaNum: granTotal.filaNum,
          total: granTotal.subtotalArchivo,
          diferencia: granTotal.diferencia,
          cuadra: granTotal.estado === "cuadra",
        }
      : null,
    provisional: mapeo.pendientes.length > 0,
  };
}
