// El total que daría el archivo leído con UNA versión del patrón, o con UN formato propio del cliente,
// y lo respondido hasta ahora en la carga. Puro, sin BD.
//
// Es la misma lectura que hace «Crear borrador» —la misma ubicación de la versión o del formato, las
// respuestas por `mapeoDeCarga` y el mismo criterio de qué suma (`promoverStaging`)—, así que el
// total que se ve al escoger es el del borrador. No crea nada.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { esMonedaExtranjera } from "../cartera/moneda";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { transformarModulo } from "../extraccion/transformar";
import { elegirFormatoManual, type FormatoManualGuardado } from "../formatos-manuales";
import { mapeoDeCarga, type RespuestasCarga } from "../mapeo-de-carga";
import type { AgruparPorNomina } from "../nomina/agrupar-por";
import { normalizarSpecModuloArchivo, validarSpecModulo } from "../perfil-modulo";
import { esImputable, promoverStaging, type FilaStagingModulo } from "../promocion";
import { controlSubtotales } from "../subtotales";
import { aplicarPatronASpec } from "./aplicar";
import { mejorVersion, type VersionCandidata } from "./mejor-version";
import type { TotalVersion } from "./total-version";

const FALTA_TRM = "Falta la TRM de cierre: los importes están en moneda extranjera.";

export type OpcionesTotal = {
  /** Hoja donde la versión o el formato encontró su encabezado. */
  hoja: string | null;
  respuestas: RespuestasCarga;
  /** Hoja con que se respondió la carga: la celda del total solo vale en ella. */
  hojaRespuestas: string | null;
  /** Nómina: un anexo se agrupa como el cargue al que se suma. */
  anexoAgruparPor?: AgruparPorNomina | null;
  ahora?: Date;
};

/** Con una versión del patrón: del modal solo llegan los datos de ESTE cargue. */
export function totalConVersion(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  version: VersionCandidata,
  opciones: OpcionesTotal,
): TotalVersion {
  const sinTotal = (motivo: string): TotalVersion => ({ id: version.id, ok: false, motivo });

  const ubicacion = mejorVersion(descriptor, hojas, [version], { hojaElegida: opciones.hoja });
  const hoja = ubicacion ? hojas.find((h) => h.nombre === ubicacion.hoja) : undefined;
  if (!ubicacion?.coincidencia.elegible || !hoja) return sinTotal("El archivo ya no coincide con esta versión.");
  const base = normalizarSpecModuloArchivo(descriptor, aplicarPatronASpec(descriptor, ubicacion, hoja).spec);
  if (base.lecturaEstructurada) return sinTotal("Se lee con la asistencia de Inventarios.");

  const respuestas: RespuestasCarga = hoja.nombre === opciones.hojaRespuestas
    ? opciones.respuestas
    : {
        ...opciones.respuestas,
        total: null,
        celdaTotal: null,
        subtotalesFila: null,
        // Un pie ubicado a mano también es de esa hoja; el reconocido solo vale en cualquiera.
        ...(opciones.respuestas.pie?.trae === true || opciones.respuestas.celdaPie ? { pie: null, celdaPie: null } : {}),
      };
  return totalConMapeo(descriptor, version.id, base, hoja, respuestas, { ...opciones, conPatron: true, nombre: "esta versión" });
}

/**
 * Con un formato propio del cliente. El mapeo se arma en la carga, así que la fecha de corte, la TRM y
 * la celda del total van dentro de él: el formato que se está leyendo (`specEnPantalla`) se suma tal
 * como está en la pantalla, y a los demás se les ponen la fecha de corte y la TRM de este cargue.
 */
export function totalConFormato(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  formato: FormatoManualGuardado,
  opciones: OpcionesTotal & { specEnPantalla?: SpecModulo | null },
): TotalVersion {
  const sinTotal = (motivo: string): TotalVersion => ({ id: formato.id, ok: false, motivo });

  const pantalla = opciones.specEnPantalla;
  const elegido = pantalla ? null : elegirFormatoManual(descriptor, hojas, [formato], { hojaElegida: opciones.hoja });
  if (!pantalla && !elegido) return sinTotal("El archivo ya no coincide con este formato.");
  const nombreHoja = pantalla?.hoja ?? elegido!.ubicacion.hoja;
  const hoja = hojas.find((h) => h.nombre === nombreHoja);
  if (!hoja) return sinTotal("El archivo ya no coincide con este formato.");
  const { fechaCorte, trmCierre } = opciones.respuestas;
  const base = normalizarSpecModuloArchivo(descriptor, pantalla ?? {
    ...elegido!.spec,
    ...(fechaCorte ? { fechaCorte } : {}),
    ...(trmCierre != null && trmCierre > 0 ? { trmCierre } : {}),
  });
  if (base.lecturaEstructurada) return sinTotal("Se lee con la asistencia de Inventarios.");
  const errorMapeo = validarSpecModulo(descriptor, base);
  if (errorMapeo) return sinTotal(errorMapeo);
  return totalConMapeo(descriptor, formato.id, base, hoja, opciones.respuestas, { ...opciones, conPatron: false, nombre: "este formato" });
}

function totalConMapeo(
  descriptor: DescriptorModulo,
  id: number,
  base: SpecModulo,
  hoja: GridHoja,
  respuestas: RespuestasCarga,
  opciones: Pick<OpcionesTotal, "anexoAgruparPor" | "ahora"> & { conPatron: boolean; nombre: string },
): TotalVersion {
  const sinTotal = (motivo: string): TotalVersion => ({ id, ok: false, motivo });

  const mapeo = mapeoDeCarga(descriptor, base, hoja, respuestas, {
    conPatron: opciones.conPatron,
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
  if (!filas.some((f) => f.tipoFila === "movimiento")) return sinTotal(`Con ${opciones.nombre} no se lee ningún ítem.`);
  const columnasNumericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
  const promocion = promoverStaging(filas, columnasNumericas);
  const imputable = (f: { tipoFila: string; omitida?: boolean | null; valor: number; datos: Record<string, unknown> }) =>
    esImputable({ ...f, omitida: f.omitida ?? null }, columnasNumericas);
  const { granTotal } = controlSubtotales(filas, imputable);
  // Filas que suman DESPUÉS del total del archivo: casi siempre un pie de página que no se reconoce.
  // Un total ENCIMA de todos los datos (Sofsin: fila 1, sobre el encabezado) no tiene pie: lo que
  // sigue es el archivo entero.
  const primeraImputable = Math.min(...filas.filter((f) => imputable(f)).map((f) => f.filaNum));
  const despues = granTotal && granTotal.filaNum > primeraImputable
    ? filas.filter((f) => f.filaNum > granTotal.filaNum && imputable(f))
    : [];
  return {
    id,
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
    ...(granTotal && despues.length > 0
      ? {
          trasElTotal: {
            filaTotal: granTotal.filaNum,
            filas: despues.map((f) => f.filaNum).slice(0, 10),
            cantidad: despues.length,
            valor: Math.round(despues.reduce((s, f) => s + (f.valor ?? 0), 0) * 100) / 100,
          },
        }
      : {}),
    provisional: mapeo.pendientes.length > 0,
  };
}
