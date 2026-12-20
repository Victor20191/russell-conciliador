// «Probar el mapeo», completo: lectura, respuestas propuestas y diagnóstico — puro, sin BD.
//
// Lo usan las dos pruebas (el editor de patrones y el modal de la carga) y la medición del banco
// (`npm run modulos:probar`). La lectura es siempre la de `revisarMapeoMuestra`, con las respuestas de
// la carga por `mapeoDeCarga`: lo que se ve aquí es lo que saldría en el borrador.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { datosConExtrasCartera } from "../cartera/detalle-cartera";
import type { DescriptorModulo } from "../descriptores";
import { diagnosticarMapeo } from "../extraccion/diagnostico-mapeo";
import type { SpecModulo } from "../extraccion/esquema";
import { hojaPorNombre } from "../extraccion/hoja-por-nombre";
import type { FilaModulo, ResultadoTransformModulo } from "../extraccion/transformar";
import { vistaPruebaMapeo, type PruebaMapeo } from "../extraccion/vista-prueba-mapeo";
import type { RespuestasCarga } from "../mapeo-de-carga";
import { esMes, filaHastaElCorte } from "../nomina/periodo";
import { esImputable } from "../promocion";
import { corteDelArchivo } from "./corte-archivo";
import { celdaDelPie, celdaDelTotal, controlDeLaPrueba, mesDeCorteDelArchivo, type FilaProbada, type PropuestasPrueba } from "./propuestas-prueba";
import { FILAS_MAXIMAS_PRUEBA, revisarMapeoMuestra, type RevisionMapeoMuestra } from "./revision-mapeo";

export type OpcionesPruebaMapeo = {
  /** Las respuestas de la carga con que se lee, y si el mapeo viene de un patrón. */
  carga: { respuestas: RespuestasCarga; conPatron: boolean };
  /**
   * El administrador no ha respondido la prueba: la celda del total, la del pie y el mes se buscan en
   * el archivo. Con respuestas suyas, mandan las suyas.
   */
  proponer?: boolean;
  /** Leer todas las filas aunque pasen de `FILAS_MAXIMAS_PRUEBA`. */
  archivoCompleto?: boolean;
  nombreArchivo?: string | null;
  ahora?: Date;
};

function filasProbadas(descriptor: DescriptorModulo, revision: RevisionMapeoMuestra): FilaProbada[] {
  const numericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
  return (revision.lectura?.filas ?? []).map((f) => {
    const fila = { ...f, omitida: f.omitida ?? null };
    const conExtras = { ...fila, datos: datosConExtrasCartera(f.datos, f) };
    return { ...fila, imputable: esImputable(conExtras, numericas) };
  });
}

/** ¿Toda fila dice su mes y cae en el corte? Entonces declararlo no cambia nada de lo leído. */
const todasHastaElCorte = (filas: readonly FilaModulo[], corte: string): boolean =>
  filas.every(({ datos: { periodoDesde, periodoHasta } }) => esMes(periodoDesde) && esMes(periodoHasta) && filaHastaElCorte({ desde: periodoDesde, hasta: periodoHasta }, corte));

export function probarMapeo(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  spec: SpecModulo,
  opciones: OpcionesPruebaMapeo,
): PruebaMapeo {
  return probarMapeoConLectura(descriptor, hojas, spec, opciones).prueba;
}

/** La prueba y la lectura de la que salió: la búsqueda de variantes mira sus filas. */
export function probarMapeoConLectura(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  spec: SpecModulo,
  opciones: OpcionesPruebaMapeo,
): { prueba: PruebaMapeo; filas: FilaProbada[]; hoja: GridHoja | null; leido: SpecModulo } {
  const { conPatron } = opciones.carga;
  const revisar = (respuestas: RespuestasCarga, lectura?: ResultadoTransformModulo) => revisarMapeoMuestra(descriptor, hojas, spec, {
    exigirTipoFormato: true,
    ...(lectura ? { lectura } : {}),
    ...(opciones.archivoCompleto ? {} : { maxFilasDatos: FILAS_MAXIMAS_PRUEBA }),
    carga: { respuestas, conPatron },
  });

  const esNomina = descriptor.nomina?.periodoPorFila === true;
  let respuestas: RespuestasCarga = opciones.proponer
    ? { ...opciones.carga.respuestas, total: { trae: false }, celdaTotal: null, pie: null, celdaPie: null, ...(esNomina ? { periodo: null } : {}) }
    : opciones.carga.respuestas;
  let revision = revisar(respuestas);
  let filas = filasProbadas(descriptor, revision);
  const propuestas: PropuestasPrueba = {};

  // En un archivo leído a medias el total no se puede buscar: lo leído no es todo.
  const hallado = revision.hoja && revision.lectura && !revision.recorte && descriptor.confirmarTotalEnCarga
    ? celdaDelTotal(descriptor, revision.carga?.spec ?? revision.spec, revision.hoja, filas)
    : null;
  if (opciones.proponer && revision.hoja && revision.lectura) {
    const mes = esNomina && !revision.recorte ? mesDeCorteDelArchivo(filas) : null;
    if (hallado) propuestas.total = hallado;
    if (mes) propuestas.mes = mes;
    if (hallado || mes) {
      respuestas = {
        ...respuestas,
        ...(hallado ? { total: { trae: true, columna: 0, fila: 0 }, celdaTotal: hallado.celda } : {}),
        ...(mes ? { periodo: mes } : {}),
      };
      const mismaLectura = !hallado && mes != null && todasHastaElCorte(revision.lectura.filas, mes);
      revision = revisar(respuestas, mismaLectura ? revision.lectura : undefined);
      filas = filasProbadas(descriptor, revision);
    }
    // El pie solo se propone si con él el total del archivo cuadra.
    const pie = celdaDelPie(descriptor, revision.hoja ?? hojas[0], filas);
    if (pie) {
      const conPie = revisar({ ...respuestas, celdaPie: pie.celda });
      const filasConPie = filasProbadas(descriptor, conPie);
      if (controlDeLaPrueba(descriptor, filasConPie).granTotal?.estado === "cuadra") {
        propuestas.pie = pie;
        revision = conPie;
        filas = filasConPie;
      }
    }
  }

  const leido = revision.carga?.spec ?? revision.spec;
  const sinResponder = hallado && leido.subtotalesFila == null ? { celda: hallado.celda, importe: hallado.importe } : null;
  const hoja = revision.hoja ?? hojaPorNombre(hojas, revision.spec.hoja) ?? null;
  const prueba: PruebaMapeo = {
    ...vistaPruebaMapeo({
      descriptor,
      spec: revision.spec,
      hoja: revision.hoja,
      lectura: revision.lectura,
      impedimentos: revision.impedimentos,
      recorte: revision.recorte,
      carga: revision.carga,
    }),
    diagnostico: diagnosticarMapeo({
      descriptor,
      spec: leido,
      // Con una columna obligatoria sin mapear no hay lectura, pero sí hoja: los campos se revisan igual.
      hoja,
      lectura: revision.lectura,
      impedimentos: revision.impedimentos,
      pendientes: revision.carga?.pendientes ?? [],
      recorte: revision.recorte,
      celdaConTotal: sinResponder,
    }),
    propuestas,
    corte: propuestas.mes
      ? { mes: propuestas.mes, origen: "las filas del archivo" }
      : revision.hoja && revision.lectura
        ? corteDelArchivo({ nombreArchivo: opciones.nombreArchivo ?? null, hoja: revision.hoja, filaEncabezado: revision.spec.filaEncabezado, filas: revision.lectura.filas, ahora: opciones.ahora })
        : null,
  };
  return { prueba, filas, hoja, leido };
}
