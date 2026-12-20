"use client";

// Modal de carga del motor genérico de módulos. El analista confirma de qué APLICATIVO es el
// archivo (o elige otro, o «Formato propio») y el período; el servidor compara el archivo con los
// patrones de ese aplicativo:
//  - coincide ≥ 80 %: confirmación breve (solo datos del cargue) y borrador, sin mapear columnas
//    (Inventarios: su asistencia prepara el borrador y pide ayuda solo ante ambigüedades);
//  - sin coincidencia, en todos los módulos: la carga se detiene hasta que un administrador cree el
//    patrón en «Patrones»; la carga nunca configura ni guarda un patrón;
//  - «Formato propio» (aplicativo MANUAL; antes «Archivo manual»): mapeo de columnas a mano, memorizado por cliente.

import { BOTON_ARCHIVO_SUAVE, CampoArchivo } from "@/components/campo-archivo";
import { useEffect, useRef, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import { Modal } from "@/components/modal";
import { Icon, IconoEnTexto } from "@/components/icons";
import { SelectorClienteBuscable } from "@/components/selector-cliente-buscable";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { mensajeArchivoModuloMuyGrande } from "@/lib/modulos/limites-archivo";
import { Alerta } from "@/components/alerta";
import { totalesQueSeSumarian, type FilaRotuloGranTotal } from "@/lib/modulos/extraccion/rotulo-gran-total";
import type { SpecModulo } from "@/lib/modulos/extraccion/esquema";
import { CampoMes } from "@/components/campo-mes";
import { fechaCorteSugeridaDe, mesActualColombia, motivoFechaFutura, motivoPeriodoFuturo, nombrePeriodo, rangoDelPeriodo } from "@/lib/fecha-cargue";
import { letraColumnaModulo } from "@/lib/modulos/perfil-modulo";
import { etiquetaAgrupador, faltaAgrupador } from "@/lib/modulos/etiqueta-agrupador";
import { filaExcelDe } from "@/lib/modulos/filas-excel";
import { filaConMarcaTotales } from "@/lib/modulos/fila-marca-totales";
import { codigoEnRangos, textoRangosCodigos } from "@/lib/modulos/nomina/codigos-deduccion";
import { agruparPorMapeadas, agruparPorPreseleccion, type AgruparPorNomina } from "@/lib/modulos/nomina/agrupar-por";
import { INFO_TIPO_FORMATO, tipoFormatoCartera } from "@/lib/modulos/cartera/tipo-formato";
import {
  leerDatosModulo,
  analizarArchivoModulo,
  preferenciasCargaModulo,
  prepararCorreccionLecturaModulo,
  probarMapeoCarga,
  ubicarCeldaArchivoModulo,
  type AnalisisModulo,
  type CorreccionLecturaModulo,
} from "@/app/actions/modulos-datos";
import { esAgruparPor } from "@/lib/modulos/nomina/agrupar-por";
import type { VersionCoincidente } from "@/lib/modulos/patrones/versiones-coincidentes";
import { totalesAutomaticos } from "@/lib/modulos/patrones/total-version";
import { avisoContenidoDistinto } from "@/lib/modulos/patrones/contenido-version";
import { esContenidoArchivo, esSignoNotasCredito, esSignoVentas } from "@/lib/modulos/ingresos/contenido-archivo";
import { esContenidoActivos } from "@/lib/modulos/activos/contenido-archivo";
import { AvisoArchivoModulo } from "./aviso-archivo";
import { avisoResuelto, type AvisoArchivo } from "@/lib/modulos/extraccion/archivo-apto";
import { PruebaMapeoPatron } from "./patrones/prueba-mapeo-patron";
import type { CeldaMuestra } from "@/lib/modulos/extraccion/vista-analisis";
import { tieneValorFormula, validarValorFormula } from "@/lib/modulos/extraccion/valor-formula";
import { confirmacionValor, impedimentoValorSinConfirmar } from "@/lib/modulos/extraccion/valor-sin-impuestos";
import { columnaLetra } from "@/lib/balance/extraccion/hojas-cliente";
import { leerHojasLibro, type HojaLibro } from "@/lib/modulos/hojas-libro";
import { fmt } from "@/lib/format";
import {
  CONTENIDOS_ARCHIVO,
  exigeSignoNotasCredito,
  exigeSignoVentas,
  infoSignoNotasCredito,
  infoSignoVentas,
  nombreLoQueResta,
  nombreLoQueSuma,
  notasConSignoDeVentas,
  SIGNOS_NOTAS_CREDITO,
  SIGNOS_VENTAS,
  type SignoNotasCredito,
  type SignoVentas,
  INFO_CONTENIDO_ARCHIVO,
  ofertaAnexo,
  type ContenidoArchivo,
  type VigentePeriodoModulo,
} from "@/lib/modulos/ingresos/contenido-archivo";
import { CONTENIDOS_ACTIVOS, INFO_CONTENIDO_ACTIVOS, ofertaAnexoActivos, type ContenidoActivos } from "@/lib/modulos/activos/contenido-archivo";
import {
  confirmarAplicativoCargaModulo,
  listarAplicativosCargaModulo,
  type AplicativoOpcion,
} from "@/app/actions/aplicativos-cliente";
import { ofertaAgregarAlVigente, SIN_OFERTA_ANEXO, type DestinoCarga } from "@/lib/modulos/destino-carga";
import { PreguntaDestinoCarga } from "./pregunta-destino-carga";
import { faltaRespuestaPie, PreguntaPieCarga, respuestaPieInicial, type RespuestaPie } from "./pregunta-pie-carga";
import { textoPieValido } from "@/lib/modulos/extraccion/pie-reporte";
import { DescripcionVersion } from "./descripcion-version";
import { RecuadroPatron } from "./recuadro-patron";
import { NotaTotalesVersion, TotalDeVersion, useTotalesPorVersion, type TotalesPorVersion } from "./totales-version";
import { NotasCargaModulo } from "./notas-carga-modulo";
import { AvisoCatalogoCarga } from "./alerta-catalogo-nomina";
import { catalogoNominaDelCliente } from "@/app/actions/catalogo-nomina-declaracion";
import { AvisoFormatoPropio, ElegirFormatoPropio } from "./aviso-formato-propio";
import { DestinoAjustePatron } from "./destino-ajuste-patron";
import type { DestinoAjuste } from "@/lib/modulos/patrones/ajuste-correccion";
import { ConfirmacionFecha } from "@/components/confirmacion-fecha";
import { CamposCargueCartera, EditorMapeoModulo, avisosColumnaDobleAnalisis, celdaTxt, opcionesColumnaAnalisis, rolDerivado, type RevisionCampos, type RolModulo } from "./editor-mapeo-modulo";
import { AvisosColumnaDoble } from "./avisos-columna-doble";
import { prepararBorradorInventario } from "@/app/actions/asistencia-inventario";
import type { ResultadoAsistenciaVista } from "./asistencia-inventario-panel";

const AsistenciaInventarioPanel = dynamic(() => import("./asistencia-inventario-panel").then((m) => m.AsistenciaInventarioPanel));

export type { RolModulo };
export type ClienteModulo = {
  id: number;
  name: string;
  nit: string;
  /** Períodos («YYYY-MM») con la conciliación del módulo en firme: no reciben otro archivo ni otra versión. */
  periodosEnFirme?: string[];
};

/**
 * Adición declarada a un cargue existente. Cuando viene, el modal fija cliente y período
 * (el archivo se suma a ESE cargue, no a otro) y solo pide el aplicativo y el archivo.
 */
export type AnexoModulo = { encabezadoId: number; clienteId: number; clienteNombre: string; periodo: string };

type PropsCarga = {
  moduloCodigo: string;
  moduloLabel: string;
  roles: RolModulo[];
  clasificadorRol: string;
  conNivelCartera: boolean;
  clientes: ClienteModulo[];
  /** Muestra «Crear patrón» cuando un archivo no coincide (Administrador). */
  puedeAdministrarPatrones: boolean;
  /** Con patrón, pide confirmar la columna del clasificador en cada cargue (Inventarios). */
  confirmarClasificador: boolean;
  /**
   * Con patrón, pregunta en cada cargue si el archivo trae el valor total (los seis módulos); con
   * «Sí» propone la columna del rol de valor. null = no se pregunta.
   */
  confirmarTotal: { rolValor: string } | null;
  /** Con patrón que lee el centro de costo, pregunta si el cargue se separa por centro (Nómina). */
  confirmarAgrupador: boolean;
  /**
   * Nómina: con un patrón que lee la cuenta contable del cliente, avisa que los conceptos cruzarán por
   * esa cuenta y el catálogo de conceptos no hace falta para el cargue.
   */
  avisaCuentaArchivo: boolean;
  /** El rol del valor del descriptor: admite una fórmula de varias columnas. */
  rolValor: string;
  /** Ingresos: el valor de una columna de «total» se confirma sin IVA al mapear. */
  confirmarValorSinImpuestos: boolean;
  /** Activos fijos: el clasificador trae pegada la cuenta del cliente. */
  cuentaEnClasificador: boolean;
  /** Ingresos: cada carga declara si el archivo trae facturas, notas crédito o ambas. */
  confirmarContenido: boolean;
  /** Activos fijos: pregunta si el archivo trae costo, depreciación o las dos cosas. */
  confirmarContenidoActivos: boolean;
  /** Cartera, CxP y Nómina: si el período ya tiene cargue, pregunta si el archivo se agrega o crea una versión. */
  preguntaDestino: boolean;
  /**
   * Nómina: «¿Cómo agrupar los conceptos?» (código, nombre o cuenta del cliente) con las opciones
   * del descriptor. null = el módulo no lo pregunta.
   */
  opcionesAgruparPor?: OpcionAgruparPor[] | null;
};

type ModoClasificador = NonNullable<SpecModulo["clasificadorModo"]>;
type ClasificadorPatron = { columna: number; modo: ModoClasificador };
const modoClasificadorSpec = (s: SpecModulo): ModoClasificador => s.clasificadorModo ?? (s.arrastrarClasificador ? "arrastrar" : "columna");
/** Valor del selector para «un único valor para todo el archivo» (el servidor lo lee igual). */
const CLASIFICADOR_GLOBAL = -1;

/**
 * Confirmación del clasificador en una carga con patrón (Inventarios: «Tipo de inventario»).
 * Viene con lo que dice el patrón; lo que el analista cambie vale solo para este cargue.
 */
function ConfirmarClasificadorCarga({
  analisis,
  spec,
  setSpec,
  clasificadorRol,
  etiqueta,
  patron,
  confirmado,
  onConfirmar,
}: {
  analisis: AnalisisModulo;
  spec: SpecModulo;
  setSpec: Dispatch<SetStateAction<SpecModulo | null>>;
  clasificadorRol: string;
  etiqueta: string;
  patron: ClasificadorPatron;
  confirmado: boolean;
  onConfirmar: (valor: boolean) => void;
}) {
  const modo = modoClasificadorSpec(spec);
  const columna = spec.columnas[clasificadorRol] ?? 0;
  const letra = (c: number) => letraColumnaModulo(c + (analisis.columnaInicial ?? 0));
  const describir = ({ columna: c, modo: m }: ClasificadorPatron) =>
    m === "global"
      ? "un único valor para todo el archivo"
      : `la columna ${c > 0 ? letra(c) : "sin definir"}${m === "arrastrar" ? " (agrupado, se arrastra)" : m === "seccion" ? " (en un renglón de título)" : ""}`;
  const cambiado = modo !== patron.modo || (modo !== "global" && columna !== patron.columna);
  const valores = modo === "global" || columna < 1
    ? []
    : [...new Set((analisis.muestraFilas ?? []).map((f) => celdaTxt(f[columna - 1] ?? null).trim()).filter(Boolean))];
  const elegirColumna = (valor: number) => {
    onConfirmar(true);
    setSpec((s) => {
      if (!s) return s;
      if (valor === CLASIFICADOR_GLOBAL) return { ...s, clasificadorModo: "global", arrastrarClasificador: undefined };
      const actual = modoClasificadorSpec(s);
      const modoNuevo = actual !== "global" ? actual : patron.modo !== "global" ? patron.modo : "columna";
      return { ...s, columnas: { ...s.columnas, [clasificadorRol]: valor }, clasificadorModo: modoNuevo, arrastrarClasificador: undefined };
    });
  };
  const elegirModo = (valor: ModoClasificador) => {
    onConfirmar(true);
    setSpec((s) => (s ? { ...s, clasificadorModo: valor, arrastrarClasificador: undefined } : s));
  };
  const usarDelPatron = () => {
    onConfirmar(true);
    setSpec((s) => (s ? {
      ...s,
      columnas: { ...s.columnas, [clasificadorRol]: patron.columna },
      clasificadorModo: patron.modo,
      arrastrarClasificador: undefined,
    } : s));
  };
  const campo = "w-full min-w-0 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400";
  const nombre = etiqueta.toLowerCase();

  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        {etiquetaAgrupador(etiqueta)} <span className="text-err-600">*</span> · el patrón lo lee en {describir(patron)}
      </span>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <select
          aria-label={`Columna de ${nombre}`}
          value={modo === "global" ? CLASIFICADOR_GLOBAL : columna}
          onChange={(e) => elegirColumna(Number(e.target.value))}
          className={campo}
        >
          {modo !== "global" && columna < 1 && <option value={0}>— elige la columna —</option>}
          <option value={CLASIFICADOR_GLOBAL}>Un único {nombre} para todo el archivo</option>
          {opcionesColumnaAnalisis(analisis).map((o) => <option key={o.index1} value={o.index1}>{o.label}</option>)}
        </select>
        {modo !== "global" && (
          <select
            aria-label={`Cómo viene el ${nombre}`}
            value={modo}
            onChange={(e) => elegirModo(e.target.value as ModoClasificador)}
            className={campo}
          >
            <option value="columna">Con valor en cada fila</option>
            <option value="arrastrar">Agrupado: una vez por bloque (se arrastra)</option>
            {patron.modo === "seccion" && <option value="seccion">En un renglón de título</option>}
          </select>
        )}
      </div>
      {valores.length > 0 && (
        <span className="min-w-0 break-words text-[11px] leading-snug text-ink-500">
          En las primeras filas: {valores.slice(0, 5).join(" · ")}{valores.length > 5 ? " …" : ""}
        </span>
      )}
      {modo !== "global" && modo !== "seccion" && columna >= 1 && valores.length === 0 && (
        <span className="text-[11px] font-medium leading-snug text-warn-700">Esa columna viene vacía en las primeras filas de datos.</span>
      )}
      <label className="flex items-start gap-2 text-[12px] text-ink-700">
        <input type="checkbox" checked={confirmado} onChange={(e) => onConfirmar(e.target.checked)} className="mt-0.5" />
        <span>Confirmo el {nombre} de este archivo.</span>
      </label>
      <span className="text-[11px] leading-snug text-ink-500">
        {cambiado ? (
          <>
            Cambiado solo para este cargue: el patrón del aplicativo no se modifica.{" "}
            <button type="button" onClick={usarDelPatron} className="font-semibold text-blue-700 hover:underline">Usar el del patrón</button>
          </>
        ) : (
          "Si lo cambias, el cambio vale solo para este cargue: el patrón del aplicativo no se modifica."
        )}
      </span>
    </div>
  );
}

/**
 * Nómina: los «Códigos que no se cargan» del patrón son una sugerencia. Llega marcada dejarlos
 * fuera, como lo propone el patrón; «Cargar todos» vale solo para este cargue.
 */
function ConfirmarCodigosExcluidosCarga({
  analisis,
  spec,
  respuesta,
  onResponder,
}: {
  analisis: AnalisisModulo;
  spec: SpecModulo;
  respuesta: "si" | "no";
  onResponder: (valor: "si" | "no") => void;
}) {
  const rangos = textoRangosCodigos(spec.codigosExcluidos);
  const colCodigo = spec.columnas.codigo ?? 0;
  const colConcepto = spec.columnas.concepto ?? 0;
  const ejemplos = colCodigo >= 1
    ? [...new Set((analisis.muestraFilas ?? [])
        .map((f) => ({ codigo: celdaTxt(f[colCodigo - 1] ?? null).trim(), nombre: colConcepto >= 1 ? celdaTxt(f[colConcepto - 1] ?? null).trim() : "" }))
        .filter((c) => c.codigo && codigoEnRangos(c.codigo, spec.codigosExcluidos))
        .map((c) => `${c.codigo}${c.nombre ? ` ${c.nombre}` : ""}`))]
    : [];
  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        El patrón sugiere no cargar los códigos {rangos}. ¿Los dejas fuera?
      </span>
      {ejemplos.length > 0 && (
        <span className="min-w-0 break-words text-[11px] leading-snug text-ink-500">
          En las primeras filas: {ejemplos.slice(0, 4).join(" · ")}{ejemplos.length > 4 ? " …" : ""}
        </span>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-700" role="radiogroup" aria-label={`¿Dejar fuera los códigos ${rangos}?`}>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="excluir-codigos" checked={respuesta === "si"} onChange={() => onResponder("si")} />
          Sí, dejarlos fuera (como sugiere el patrón)
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="excluir-codigos" checked={respuesta === "no"} onChange={() => onResponder("no")} />
          No, cargar todos los conceptos
        </label>
      </div>
      <span className="text-[11px] leading-snug text-ink-500">
        {respuesta === "si"
          ? "En el borrador quedan como «no suma» y se pueden incluir de nuevo uno por uno."
          : "Entran todos los conceptos del archivo, también esos códigos."}{" "}
        Vale solo para este cargue: el patrón del aplicativo no se modifica.
      </span>
    </div>
  );
}

/** Rol del centro de costo que pregunta «¿Separar por centro de costo?» (el servidor usa el mismo). */
const ROL_CENTRO = "agrupador";
/** Con «cargar todos los conceptos», el resumen ya no dice «no se cargan: códigos …». */
const conExcluidosDeCarga = (s: SpecModulo, excluir: "si" | "no"): SpecModulo => {
  if (excluir === "si" || !s.codigosExcluidos) return s;
  const { codigosExcluidos: _fuera, ...resto } = s;
  void _fuera;
  return resto;
};
const sinCentro = (s: SpecModulo): SpecModulo => {
  const columnas = { ...s.columnas };
  delete columnas[ROL_CENTRO];
  return { ...s, columnas };
};

/**
 * «¿Separar por centro de costo?» (Nómina). Con «No» este cargue no lee la columna del centro y el
 * Consolidado queda por concepto. Se pregunta con patrón y también cuando el mapeo se arma en la
 * carga (5/Oct/2026): ni el patrón ni el mapeo que se guarda cambian.
 */
function ConfirmarCentroCarga({
  analisis,
  columna,
  respuesta,
  onResponder,
  conPatron = true,
}: {
  analisis: AnalisisModulo;
  columna: number;
  respuesta: "si" | "no" | null;
  onResponder: (valor: "si" | "no") => void;
  /** Sin patrón, la columna viene del mapeo que se está armando. */
  conPatron?: boolean;
}) {
  const valores = [...new Set((analisis.muestraFilas ?? []).map((f) => celdaTxt(f[columna - 1] ?? null).trim()).filter(Boolean))];
  const letra = letraColumnaModulo(columna + (analisis.columnaInicial ?? 0));
  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        ¿Separar por centro de costo? <span className="text-err-600">*</span> ·{" "}
        {conPatron ? `el patrón lo lee en la columna ${letra}` : `en el mapeo, el centro de costo es la columna ${letra}`}
      </span>
      {valores.length > 0 && (
        <span className="min-w-0 break-words text-[11px] leading-snug text-ink-500">
          En las primeras filas: {valores.slice(0, 5).join(" · ")}{valores.length > 5 ? " …" : ""}
        </span>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Separar por centro de costo?">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="separar-centro" checked={respuesta === "si"} onChange={() => onResponder("si")} />
          Sí, un renglón por concepto y centro
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" name="separar-centro" checked={respuesta === "no"} onChange={() => onResponder("no")} />
          No, solo por concepto
        </label>
      </div>
      {respuesta === "no" && (
        <span className="text-[11px] leading-snug text-ink-500">
          El Consolidado tendrá un renglón por concepto. Las asignaciones guardadas sin centro valen para todos los centros.
        </span>
      )}
      <span className="text-[11px] leading-snug text-ink-500">
        {conPatron
          ? "Vale solo para este cargue: el patrón del aplicativo no se modifica."
          : "Vale solo para este cargue: el mapeo que se guarda conserva la columna del centro de costo."}
      </span>
    </div>
  );
}

/** Una opción de «¿Cómo agrupar los conceptos?»: la dimensión y la columna que la forma. */
export type OpcionAgruparPor = { id: AgruparPorNomina; rol: string; etiqueta: string };

/**
 * «¿Cómo agrupar los conceptos?» (Nómina, 11/Oct/2026): código del concepto, nombre del concepto o
 * cuenta contable del cliente, solo entre lo que el mapeo trae. Llega pre-marcada con la última que
 * usó el cliente con ese patrón (o la propuesta) y el usuario la confirma o la cambia. Vale para
 * este cargue y se puede cambiar después en el Consolidado.
 */
function ConfirmarAgruparPorCarga({
  analisis,
  spec,
  opciones,
  valor,
  origen,
  onElegir,
}: {
  analisis: AnalisisModulo;
  spec: SpecModulo;
  opciones: OpcionAgruparPor[];
  valor: AgruparPorNomina | null;
  /** De dónde salió la marca inicial; null = la eligió el usuario. */
  origen: "patron" | "cliente" | "propuesta" | null;
  onElegir: (valor: AgruparPorNomina) => void;
}) {
  const letra = (columna: number) => letraColumnaModulo(columna + (analisis.columnaInicial ?? 0));
  const muestras = (columna: number) => [...new Set((analisis.muestraFilas ?? []).map((f) => celdaTxt(f[columna - 1] ?? null).trim()).filter(Boolean))];
  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        ¿Cómo agrupar los conceptos? <span className="text-err-600">*</span>
        {origen === "patron" && " · marcada la última que usó este cliente con este patrón"}
        {origen === "cliente" && " · marcada la última que usó este cliente"}
      </span>
      <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Cómo agrupar los conceptos?">
        {opciones.map((o) => {
          const columna = spec.columnas[o.rol] ?? 0;
          const mapeada = columna >= 1;
          const ejemplo = mapeada ? muestras(columna).slice(0, 3).join(" · ") : "";
          return (
            <label key={o.id} className={`inline-flex min-w-0 items-start gap-1.5 ${mapeada ? "" : "text-ink-400"}`}>
              <input type="radio" name="agrupar-por" className="mt-0.5" checked={valor === o.id} disabled={!mapeada} onChange={() => onElegir(o.id)} />
              <span className="min-w-0 break-words">
                {o.etiqueta}
                {mapeada
                  ? <span className="text-ink-500"> · columna {letra(columna)}{ejemplo ? ` (${ejemplo})` : ""}</span>
                  : <span> · no viene en el mapeo</span>}
              </span>
            </label>
          );
        })}
      </div>
      <span className="text-[11px] leading-snug text-ink-500">
        Cada renglón del Consolidado será un {valor ? opciones.find((o) => o.id === valor)?.etiqueta.toLocaleLowerCase("es") : "concepto"} (por centro de costo si se separa).
        Vale para este cargue y se puede cambiar después en el Consolidado; el patrón no se modifica.
      </span>
    </div>
  );
}

/** Rol de la cuenta contable del cliente en el descriptor de Nómina. */
const ROL_CUENTA = "cuenta";

/**
 * Nómina: el cargue lee la cuenta contable del cliente, con patrón o con el mapeo armado en la carga
 * (5/Oct/2026). Solo informa: los conceptos cruzarán por esa cuenta (homologada en el balance o por
 * su estructura PUC) y el catálogo de conceptos de /config/conceptos-nomina no hace falta para este
 * cargue, salvo en las filas sin cuenta válida.
 */
function AvisoCuentaArchivo({ analisis, columna, conPatron = true }: { analisis: AnalisisModulo; columna: number; conPatron?: boolean }) {
  const valores = [...new Set((analisis.muestraFilas ?? []).map((f) => celdaTxt(f[columna - 1] ?? null).trim()).filter(Boolean))];
  const letra = letraColumnaModulo(columna + (analisis.columnaInicial ?? 0));
  return (
    <div className="flex flex-col gap-1 rounded-md border border-ok-300 bg-ok-100 px-3 py-2.5 text-[11px] leading-snug text-ink-600">
      <span className="font-medium text-ok-700">
        {conPatron
          ? `El patrón lee la cuenta contable del cliente en la columna ${letra}.`
          : `En el mapeo, la cuenta contable del cliente es la columna ${letra}.`}
      </span>
      <span>
        Los conceptos cruzarán por esa cuenta y el catálogo de conceptos no hace falta para este cargue (salvo en las filas sin
        cuenta válida). Si un concepto trae varias cuentas, queda un renglón por cuenta.
      </span>
      {valores.length > 0 && (
        <span className="min-w-0 break-words text-ink-500">En las primeras filas: {valores.slice(0, 5).join(" · ")}{valores.length > 5 ? " …" : ""}</span>
      )}
    </div>
  );
}

/**
 * «¿Qué trae este archivo?» (Ingresos): facturas y notas crédito, o solo facturas, notas crédito,
 * devoluciones o notas débito. Vale solo para este cargue. Si el período ya tiene un cargue y este
 * archivo lo complementa (devoluciones sobre facturas, o al revés), ofrece agregarlo en vez de crear
 * una versión nueva que lo reemplace.
 */
/**
 * Activos fijos: qué trae este archivo — el costo, la depreciación o las dos cosas. Unos ERP sacan
 * las dos columnas juntas y otros imprimen dos reportes; leer la depreciación como costo inflaría
 * el activo y dejaría la 1592 en cero. Es del cargue, no del formato: se pregunta siempre.
 */
function ConfirmarContenidoActivos({
  contenido,
  onContenido,
  aviso,
  vigente,
  destino,
  onDestino,
}: {
  contenido: ContenidoActivos | null;
  onContenido: (valor: ContenidoActivos) => void;
  /** La versión del patrón declara otra cosa (no bloquea). */
  aviso: string | null;
  /** Cargue vigente del período; null en «Agregar archivo» o si el período no tiene cargue. */
  vigente: VigentePeriodoModulo | null;
  destino: DestinoCarga | null;
  onDestino: (valor: DestinoCarga) => void;
}) {
  const oferta = ofertaAnexoActivos(contenido, vigente ? { ...vigente, lados: vigente.lados ?? null } : null);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        ¿Qué trae este archivo? <span className="text-err-600">*</span>
      </span>
      <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Qué trae este archivo?">
        {CONTENIDOS_ACTIVOS.map((c) => (
          <label key={c} className="inline-flex items-center gap-1.5">
            <input type="radio" name="contenido-activos" checked={contenido === c} onChange={() => onContenido(c)} />
            {INFO_CONTENIDO_ACTIVOS[c].opcion}
          </label>
        ))}
      </div>
      {contenido && <span className="text-[11px] leading-snug text-ink-500">{INFO_CONTENIDO_ACTIVOS[contenido].ayuda}</span>}
      {aviso && (
        <span role="status" className="rounded-md border border-info-500 bg-info-100 px-2.5 py-1.5 text-[11px] leading-snug text-info-700">
          <IconoEnTexto name="info" />{aviso}
        </span>
      )}
      {oferta.ofrecer && vigente && (
        <div className="flex flex-col gap-1 rounded-md border border-navy-300 bg-white px-2.5 py-2">
          <span className="text-[11px] font-medium text-ink-700">
            {vigente.periodo} ya tiene la v{vigente.version} cargada ({vigente.filas.toLocaleString("es-CO")} filas · total {fmt(vigente.total)})
            {vigente.lados ? ` con ${vigente.lados.conCosto ? "el costo" : "la depreciación"}` : ""}.
            ¿Este archivo es la otra parte de ese cargue? <span className="text-err-600">*</span>
          </span>
          <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Agregar al cargue existente?">
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="destino-carga-activos" checked={destino === "agregar"} onChange={() => onDestino("agregar")} />
              Sí, agregarlo a la v{vigente.version} (la cédula compara el neto)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="destino-carga-activos" checked={destino === "nueva"} onChange={() => onDestino("nueva")} />
              No, crear una versión nueva que reemplace a la v{vigente.version}
            </label>
          </div>
        </div>
      )}
      {oferta.aviso && (
        <span className="rounded-md border border-info-500 bg-info-100 px-2.5 py-1.5 text-[11px] leading-snug text-info-700">{oferta.aviso}</span>
      )}
      {contenido && contenido !== "ambos" && !oferta.ofrecer && (
        <span className="text-[11px] leading-snug text-ink-600">
          El otro archivo se sube después con «Agregar archivo» sobre este mismo cargue, para que la cédula compare el neto.
        </span>
      )}
      <span className="text-[11px] leading-snug text-ink-500">Vale solo para este cargue: el patrón y el mapeo guardado no se modifican.</span>
    </div>
  );
}

function ConfirmarContenidoCarga({
  contenido,
  onContenido,
  aviso,
  ventas,
  onVentas,
  signo,
  onSigno,
  vigente,
  destino,
  onDestino,
}: {
  contenido: ContenidoArchivo | null;
  onContenido: (valor: ContenidoArchivo) => void;
  /** La versión del patrón declara otra cosa (no bloquea). */
  aviso: string | null;
  /** Con facturas o notas débito en el archivo: con qué signo vienen (se declara siempre). */
  ventas: SignoVentas | null;
  onVentas: (valor: SignoVentas) => void;
  /** Con notas crédito o devoluciones en el archivo: con qué signo vienen (se declara siempre). */
  signo: SignoNotasCredito | null;
  onSigno: (valor: SignoNotasCredito) => void;
  /** Cargue vigente del período; null en «Agregar archivo» o si el período no tiene cargue. */
  vigente: VigentePeriodoModulo | null;
  destino: DestinoCarga | null;
  onDestino: (valor: DestinoCarga) => void;
}) {
  const oferta = ofertaAnexo(contenido, vigente);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
      <span className="text-[11px] font-medium text-ink-600">
        ¿Qué trae este archivo? <span className="text-err-600">*</span>
      </span>
      <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Qué trae este archivo?">
        {CONTENIDOS_ARCHIVO.map((c) => (
          <label key={c} className="inline-flex items-center gap-1.5">
            <input type="radio" name="contenido-archivo" checked={contenido === c} onChange={() => onContenido(c)} />
            {INFO_CONTENIDO_ARCHIVO[c].opcion}
          </label>
        ))}
      </div>
      {contenido && (
        <span className="text-[11px] leading-snug text-ink-500">{INFO_CONTENIDO_ARCHIVO[contenido].ayuda}</span>
      )}
      {aviso && (
        <span role="status" className="rounded-md border border-info-500 bg-info-100 px-2.5 py-1.5 text-[11px] leading-snug text-info-700">
          <IconoEnTexto name="info" />{aviso}
        </span>
      )}
      {/* Ámbar mientras falte la respuesta: sin ella la carga no sigue (docs/alertas-niveles.md). */}
      {exigeSignoVentas(contenido) && (
        <div className={`flex flex-col gap-1 rounded-md border px-2.5 py-2 ${ventas ? "border-navy-300 bg-white" : "border-warn-500 bg-warn-100"}`}>
          <span className="text-[11px] font-medium text-ink-700">
            ¿Con qué signo vienen las {contenido === "notas_debito" ? nombreLoQueSuma(contenido) : "ventas (facturas)"} en el archivo? <span className="text-err-600">*</span>
          </span>
          <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label={`¿Con qué signo vienen las ${nombreLoQueSuma(contenido)}?`}>
            {SIGNOS_VENTAS.map((op) => (
              <label key={op} className="inline-flex items-center gap-1.5">
                <input type="radio" name="signo-ventas" checked={ventas === op} onChange={() => onVentas(op)} />
                {infoSignoVentas(op, contenido).opcion}
              </label>
            ))}
          </div>
          {ventas && <span className="text-[11px] leading-snug text-ink-500">{infoSignoVentas(ventas, contenido).ayuda}</span>}
        </div>
      )}
      {/* En un archivo mixto el signo de las notas se dice frente al de las ventas: va después. */}
      {exigeSignoNotasCredito(contenido) && (contenido !== "mixto" || ventas) && (
        <div className={`flex flex-col gap-1 rounded-md border px-2.5 py-2 ${signo ? "border-navy-300 bg-white" : "border-warn-500 bg-warn-100"}`}>
          <span className="text-[11px] font-medium text-ink-700">
            ¿Con qué signo vienen las {nombreLoQueResta(contenido)} en el archivo? <span className="text-err-600">*</span>
          </span>
          <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label={`¿Con qué signo vienen las ${nombreLoQueResta(contenido)}?`}>
            {SIGNOS_NOTAS_CREDITO.map((op) => (
              <label key={op} className="inline-flex items-center gap-1.5">
                <input type="radio" name="signo-notas-credito" checked={signo === op} onChange={() => onSigno(op)} />
                {infoSignoNotasCredito(op, contenido === "mixto" ? ventas : null).opcion}
              </label>
            ))}
          </div>
          {signo && (
            <span className="text-[11px] leading-snug text-ink-500">
              {contenido === "mixto" && notasConSignoDeVentas(signo, ventas)
                ? "Las notas crédito se reconocen por su concepto o su documento («Nota crédito», «NC…») y a esas filas se les cambia el signo para que resten. Si no se reconoce ninguna, la carga no sigue."
                : infoSignoNotasCredito(signo, contenido === "mixto" ? ventas : null).ayuda}
            </span>
          )}
        </div>
      )}
      {oferta.ofrecer && vigente && (
        <div className="flex flex-col gap-1 rounded-md border border-navy-300 bg-white px-2.5 py-2">
          <span className="text-[11px] font-medium text-ink-700">
            {vigente.periodo} ya tiene la v{vigente.version} cargada ({vigente.filas.toLocaleString("es-CO")} filas · total {fmt(vigente.total)}).
            ¿Este archivo es parte de ese cargue? <span className="text-err-600">*</span>
          </span>
          <div className="flex flex-col gap-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿Agregar al cargue existente?">
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="destino-carga" checked={destino === "agregar"} onChange={() => onDestino("agregar")} />
              Sí, agregarlo a la v{vigente.version} (se suma a lo cargado)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" name="destino-carga" checked={destino === "nueva"} onChange={() => onDestino("nueva")} />
              No, crear una versión nueva que reemplace a la v{vigente.version}
            </label>
          </div>
        </div>
      )}
      {oferta.aviso && (
        <span className="rounded-md border border-info-500 bg-info-100 px-2.5 py-1.5 text-[11px] leading-snug text-info-700">{oferta.aviso}</span>
      )}
      <span className="text-[11px] leading-snug text-ink-500">Vale solo para este cargue: el patrón y el mapeo guardado no se modifican.</span>
    </div>
  );
}

const formatoNumeroMarca = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });
const celdaTxtVisible = (v: CeldaMuestra): string => (
  typeof v === "number" ? formatoNumeroMarca.format(v) : celdaTxt(v)
);
const sinCoordenadaDeArchivo = (valor: SpecModulo): SpecModulo => ({ ...valor, subtotalesFila: undefined });

/** «NIT / cédula C · Saldo Q · rangos de vencimiento L–P (5)», con letras de Excel. */
function resumenMapeo(spec: SpecModulo, roles: RolModulo[], clasificadorRol: string, columnaInicial: number): string {
  const letra = (columna: number) => letraColumnaModulo(columna + columnaInicial);
  const partes = roles.flatMap((rol) => {
    if (rol.nombre === clasificadorRol && spec.clasificadorModo === "global") return [`${rol.etiqueta} global`];
    const columna = spec.columnas[rol.nombre] ?? 0;
    return columna > 0 ? [`${rol.etiqueta} ${letra(columna)}`] : [];
  });
  const edades = spec.familias?.edades ?? [];
  if (edades.length > 0) {
    const rango = edades.length === 1 ? letra(edades[0].columna) : `${letra(edades[0].columna)}–${letra(edades[edades.length - 1].columna)}`;
    partes.push(`rangos de vencimiento ${rango} (${edades.length})`);
  }
  if (spec.codigosDeduccion?.length) partes.push(`deducciones: códigos ${textoRangosCodigos(spec.codigosDeduccion)}`);
  if (spec.codigosExcluidos?.length) partes.push(`no se cargan: códigos ${textoRangosCodigos(spec.codigosExcluidos)}`);
  return partes.join(" · ");
}

/**
 * Botón «Agregar archivo» de la columna Acciones: abre el MISMO modal en modo adición.
 * Existe porque anexar o versionar es una decisión del usuario, no algo que el sistema
 * deba inferir de los datos — inferirlo comparando llaves (clasificador, referencia) fue
 * la causa de que un módulo llegara a duplicarse.
 */
export function AgregarArchivoButton(props: PropsCarga & { anexo: AnexoModulo; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title={`Agregar otro archivo al cargue de ${props.anexo.periodo} (no crea versión nueva)`}
        aria-label={`Agregar archivo al cargue de ${props.anexo.periodo}`}
        className={props.className}
      >
        <Icon name="plus" size={15} />
      </button>
      {abierto && <CargarModal {...props} onClose={() => setAbierto(false)} />}
    </>
  );
}

/**
 * El archivo coincide con varias versiones del patrón: se muestran todas con su coincidencia, el
 * total que darían, la propuesta marcada y por qué, y se puede leer con otra. El servidor vuelve a
 * comprobarla al leer.
 */
function ElegirVersionPatron({
  opciones,
  elegida,
  ocupado,
  totales,
  filasArchivo,
  onElegir,
}: {
  opciones: NonNullable<AnalisisModulo["versionesCoincidentes"]>;
  elegida: number;
  ocupado: boolean;
  /** El total que daría cada versión con lo respondido hasta ahora. */
  totales: TotalesPorVersion;
  filasArchivo: number | undefined;
  onElegir: (version: VersionCoincidente) => void;
}) {
  const propuesta = opciones.versiones.find((v) => v.propuesta);
  const variasHojas = new Set(opciones.versiones.map((v) => v.hoja)).size > 1;
  return (
    <fieldset disabled={ocupado} className="flex flex-col gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 py-2.5">
      <legend className="sr-only">Versión del patrón con que se lee el archivo</legend>
      <p className="text-[11.5px] leading-relaxed text-blue-800">
        Este archivo coincide con <b>{opciones.versiones.length} versiones</b> del patrón.
        {propuesta && <> Te proponemos la <b>versión {propuesta.version}</b>{opciones.motivo ? `: ${opciones.motivo}` : ""}.</>}
        {" "}Puedes leerlo con otra.
      </p>
      <ul className="flex flex-col gap-1">
        {opciones.versiones.map((v) => (
          <li key={v.versionId}>
            <label
              className={`flex cursor-pointer items-start gap-2 rounded-md border bg-white px-2.5 py-1.5 text-[12px] ${
                v.versionId === elegida ? "border-blue-400 ring-1 ring-blue-200" : "border-ink-150 hover:border-blue-200"
              }`}
            >
              <input
                type="radio"
                name="version-patron"
                checked={v.versionId === elegida}
                onChange={() => onElegir(v)}
                className="mt-0.5 shrink-0 accent-navy-700"
              />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="flex items-start gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-ink-800">Versión {v.version}</span>
                    {v.propuesta && (
                      <span className="ml-1.5 rounded bg-ok-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-ok-700">
                        propuesta
                      </span>
                    )}
                    <span className="block text-ink-600">
                      {v.porcentaje} % de coincidencia · reconoce {v.columnasReconocidas} columna{v.columnasReconocidas === 1 ? "" : "s"}
                      {v.formato ? ` · ${v.formato.toLowerCase()}` : ""}
                      {variasHojas ? ` · hoja «${v.hoja}»` : ""}
                      {v.estado !== "aprobada" ? " · solo para este cliente, pendiente de aprobación" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <TotalDeVersion total={totales.totales.get(v.versionId)} calculando={totales.calculando} />
                  </span>
                </span>
                <span className="mt-0.5 block"><DescripcionVersion contenido={v.contenido} resumen={v.resumen} /></span>
                {v.nota && <span className="mt-0.5 block break-words text-[11px] text-ink-500">Nota: {v.nota}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <NotaTotalesVersion estado={totales} filasArchivo={filasArchivo} />
      <p className="text-[11px] leading-snug text-blue-700">
        Al cambiar de versión se vuelve a revisar el archivo con ella: la pregunta del total se responde de nuevo; las demás respuestas se conservan.
      </p>
    </fieldset>
  );
}

/**
 * «Corregir lectura» de un borrador (Cartera, CxP, Ingresos, Activos fijos, Nómina): abre la carga
 * como quedó el borrador —el mismo original, cliente, período y aplicativo, sus respuestas y, sin
 * patrón, su mapeo— para cambiar lo que estaba mal. Al leer de nuevo, el borrador se reemplaza.
 */
export function CorregirLecturaButton(props: Omit<PropsCarga, "clientes"> & { loteId: string; bloqueado: boolean }) {
  const { loteId, bloqueado, ...carga } = props;
  const [correccion, setCorreccion] = useState<CorreccionLecturaModulo | null>(null);
  const [abriendo, startAbrir] = useTransition();
  const abrir = () => startAbrir(async () => {
    try {
      const r = await prepararCorreccionLecturaModulo(loteId);
      if (!r.ok) { notifyError(r.message); return; }
      setCorreccion(r.correccion);
    } catch {
      notifyError("No se pudo abrir la corrección. Verifica la conexión e intenta nuevamente.");
    }
  });
  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={bloqueado || abriendo}
        title={bloqueado ? "Guarda o descarta tus cambios antes de corregir la lectura." : "Volver a leer el mismo archivo cambiando el mapeo o las respuestas de la carga, sin empezar de cero."}
        className="rounded-md border border-navy-200 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-navy-700 hover:bg-blue-50 disabled:opacity-60"
      >
        {abriendo ? "Abriendo…" : "Corregir lectura"}
      </button>
      {correccion && (
        <CargarModal
          {...carga}
          clientes={[{ id: correccion.clienteId, name: correccion.clienteNombre, nit: correccion.clienteNit }]}
          correccion={correccion}
          anexo={correccion.anexo
            ? { encabezadoId: correccion.anexo.encabezadoId, clienteId: correccion.clienteId, clienteNombre: correccion.clienteNombre, periodo: correccion.anexo.periodo }
            : undefined}
          onClose={() => setCorreccion(null)}
        />
      )}
    </>
  );
}

/** Botón «Cargar <módulo>» + su modal. */
export function CargarModuloButton(props: PropsCarga) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="whitespace-nowrap rounded-md bg-navy-700 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-navy-600"
      >
        Cargar {props.moduloLabel.toLowerCase()}
      </button>
      {abierto && <CargarModal {...props} onClose={() => setAbierto(false)} />}
    </>
  );
}

type Fase = "archivo" | "patron" | "sin_patron" | "mapeo" | "asistencia";
type AplicativosCliente = { campoNombre: string; delCliente: AplicativoOpcion[]; catalogo: AplicativoOpcion[] };
type PrefsCarga = { hojaPreferida: string | null; observaciones: string | null };
/** Elección del aplicativo: el id de uno del cliente, u «otro» (del catálogo o nuevo). */
const OTRO = "otro";
const NUEVO = "nuevo";

function CargarModal({
  moduloCodigo,
  moduloLabel,
  roles,
  conNivelCartera,
  clasificadorRol,
  clientes,
  puedeAdministrarPatrones,
  confirmarClasificador,
  confirmarTotal,
  confirmarAgrupador,
  avisaCuentaArchivo,
  rolValor,
  confirmarValorSinImpuestos,
  cuentaEnClasificador,
  confirmarContenido,
  confirmarContenidoActivos,
  preguntaDestino,
  opcionesAgruparPor = null,
  anexo,
  correccion,
  onClose,
}: PropsCarga & {
  anexo?: AnexoModulo;
  /** «Corregir lectura»: la carga se abre como quedó ese borrador y, al leer, lo reemplaza. */
  correccion?: CorreccionLecturaModulo;
  onClose: () => void;
}) {
  const router = useRouter();
  // El archivo se conserva como File sin leer ni descomprimir en el navegador.
  // ExcelJS puede bloquear el hilo principal incluso con XLSX pequeños pero muy
  // comprimibles; la inspección completa pertenece al Server Action. Del libro solo se lee
  // el índice de hojas (`leerHojasLibro`), para que quien carga diga en cuál están los datos.
  // Al corregir una lectura no hay File: se usa el original que conservó el borrador.
  const archivoRef = useRef<File | null>(null);
  const [tieneArchivo, setTieneArchivo] = useState(correccion != null);
  /** El archivo se rechazó porque no es el del módulo: por qué, y el texto para pedir el correcto. */
  const [rechazoArchivo, setRechazoArchivo] = useState<AvisoArchivo | null>(null);
  const [nombreArchivo, setNombreArchivo] = useState(correccion?.nombreArchivo ?? "");
  // «Hoja del archivo»: con dos o más hojas se ofrece escoger una ("" = el sistema la busca).
  // La escogida acota cada análisis del archivo; el selector del mapeo la cambia solo para esa lectura.
  const [hojasArchivo, setHojasArchivo] = useState<HojaLibro[] | null>(null);
  const [hojaCarga, setHojaCarga] = useState("");
  const lecturaHojasRef = useRef(0);
  // La hoja en que se buscó el patrón en el último análisis (null = en todas): la dice el aviso sin patrón.
  const [hojaBuscada, setHojaBuscada] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<number | null>(anexo?.clienteId ?? correccion?.clienteId ?? (moduloCodigo === "INV" && clientes.length === 1 ? clientes[0].id : null));
  const [fase, setFase] = useState<Fase>("archivo");
  // Inventarios: el ejemplo sobre la grilla del original necesita ancho mientras está abierto.
  const [asistenciaAmplia, setAsistenciaAmplia] = useState(false);
  const [analisis, setAnalisis] = useState<AnalisisModulo | null>(null);
  const [recepcionLoteId, setRecepcionLoteId] = useState<string | null>(null);
  const [spec, setSpec] = useState<SpecModulo | null>(null);
  // Lo que «Probar el mapeo» dijo de cada campo: solo vale para el archivo que se probó.
  const [revisionCampos, setRevisionCampos] = useState<(RevisionCampos & { recepcionLoteId: string | null }) | null>(null);
  const [asistencia, setAsistencia] = useState<ResultadoAsistenciaVista | null>(null);
  const [mes, setMes] = useState(anexo?.periodo ?? correccion?.periodo ?? "");
  // El período y la fecha de corte se confirman al elegirlos: se guarda QUÉ valor se confirmó,
  // así que cambiar la fecha vuelve a pedir la confirmación. En un anexo el período viene fijo; al
  // corregir una lectura viene el del borrador, que ya se confirmó al cargarlo.
  const [mesConfirmado, setMesConfirmado] = useState<string | null>(anexo?.periodo ?? correccion?.periodo ?? null);
  const [corteConfirmado, setCorteConfirmado] = useState<string | null>(null);
  const [analizando, startAnalizar] = useTransition();
  const [leyendo, startLeer] = useTransition();
  const [ubicandoCelda, startUbicarCelda] = useTransition();
  // Aplicativo del archivo: el analista lo confirma entre los del cliente o elige otro.
  const [aplicativos, setAplicativos] = useState<AplicativosCliente | null>(null);
  const [eleccion, setEleccion] = useState(correccion ? String(correccion.erpId) : "");
  const [otroElegido, setOtroElegido] = useState("");
  const [nombreNuevo, setNombreNuevo] = useState("");
  // La fila solo sirve para resolver una coordenada de ESTE archivo (p. ej. M1347).
  const [filaMarcaTotales, setFilaMarcaTotales] = useState("");
  const [direccionMarcaTotales, setDireccionMarcaTotales] = useState<string | null>(null);
  const [valorMarcaTotalesVisible, setValorMarcaTotalesVisible] = useState<CeldaMuestra>(null);
  const [marcaManualLista, setMarcaManualLista] = useState(false);
  const solicitudCeldaRef = useRef(0);
  // Clasificador que trae el patrón y la confirmación del analista (solo para este cargue).
  const [clasificadorPatron, setClasificadorPatron] = useState<ClasificadorPatron | null>(null);
  const [clasificadorConfirmado, setClasificadorConfirmado] = useState(false);
  // «¿El archivo trae el valor total?» (solo este cargue): sin respuesta hasta que el analista elija.
  const [totalArchivo, setTotalArchivo] = useState<"si" | "no" | null>(null);
  // «¿El archivo trae pie de página?» (solo este cargue, los seis módulos): viene puesta si la
  // plataforma lo reconoce sola; si no, el analista responde o ubica la celda del pie.
  const [respuestaPie, setRespuestaPie] = useState<RespuestaPie | null>(null);
  const [ubicandoPie, startUbicarPie] = useTransition();
  const solicitudPieRef = useRef(0);
  // «¿Separar por centro de costo?» (solo este cargue, Nómina): sin respuesta hasta que el analista elija.
  // Se pregunta con patrón y cuando el mapeo se arma en la carga. La respuesta vale para la columna
  // del centro con que se dio: si en el mapeo se cambia esa columna, se vuelve a preguntar.
  const [separarCentro, setSepararCentro] = useState<"si" | "no" | null>(null);
  // Nómina: ¿dejar fuera los «Códigos que no se cargan» del patrón? Llega como lo sugiere el patrón.
  const [excluirCodigos, setExcluirCodigos] = useState<"si" | "no">("si");
  const conCodigosExcluidos = (spec?.codigosExcluidos?.length ?? 0) > 0;
  const [columnaCentroRespondida, setColumnaCentroRespondida] = useState(0);
  const colCentro = spec ? (spec.columnas[ROL_CENTRO] ?? 0) : 0;
  const respuestaCentro = separarCentro != null && columnaCentroRespondida === colCentro ? separarCentro : null;
  const responderCentro = (valor: "si" | "no") => {
    setSepararCentro(valor);
    setColumnaCentroRespondida(colCentro);
  };
  // «¿Cómo agrupar los conceptos?» (solo este cargue, Nómina). Llega marcada con la última que usó
  // el cliente con ese patrón —o la de por defecto entre lo mapeado— y vale lo que elija el usuario
  // mientras su columna siga en el mapeo; si deja de estarlo, vuelve a la marca inicial.
  const [agruparElegido, setAgruparElegido] = useState<AgruparPorNomina | null>(null);
  const agruparMapeadas = agruparPorMapeadas(spec?.columnas);
  const agruparInicial = agruparPorPreseleccion(analisis?.agruparPorUltimo?.agruparPor ?? null, agruparMapeadas);
  const agruparPor: AgruparPorNomina | null = opcionesAgruparPor
    ? agruparElegido && agruparMapeadas[agruparElegido] ? agruparElegido : agruparMapeadas[agruparInicial] ? agruparInicial : null
    : null;
  const origenAgruparPor: "patron" | "cliente" | "propuesta" | null = agruparPor == null || agruparPor === agruparElegido
    ? null
    : analisis?.agruparPorUltimo?.agruparPor === agruparPor ? analisis.agruparPorUltimo.origen : "propuesta";
  // «¿Qué trae este archivo?» (solo este cargue, Ingresos) y, si se ofrece, a dónde va.
  const [contenido, setContenido] = useState<ContenidoArchivo | null>(null);
  const [signoNotasCredito, setSignoNotasCredito] = useState<SignoNotasCredito | null>(null);
  const [signoVentas, setSignoVentas] = useState<SignoVentas | null>(null);
  const [contenidoActivos, setContenidoActivos] = useState<ContenidoActivos | null>(null);
  const [destinoCarga, setDestinoCarga] = useState<DestinoCarga | null>(null);
  // «Corregir lectura»: las columnas del patrón se ajustan en este modal solo para este cargue (no
  // cambian el patrón). Un archivo sin patrón no se configura aquí: se crea el patrón en «Patrones».
  const [configurando, setConfigurando] = useState(false);
  // Administrador: qué se hace con las columnas ajustadas (solo esta lectura, versión nueva o modificar la pendiente).
  const [destinoAjuste, setDestinoAjuste] = useState<DestinoAjuste>("lectura");
  const [desactivarAnterior, setDesactivarAnterior] = useState(false);
  // «Formato propio»: «No usar este formato» del cliente (21/Oct/2026). Se respeta al cambiar de hoja y al leer.
  // Solo un administrador lee sin el formato propio guardado (y mapea las columnas a mano).
  const [sinFormatoManual, setSinFormatoManual] = useState(puedeAdministrarPatrones && (correccion?.sinFormatoManual ?? false));
  const etiquetaClasificador = roles.find((rol) => rol.nombre === clasificadorRol)?.etiqueta ?? "Clasificador";
  // Preferencias de carga del cliente (Configuración › Perfiles de carga): se muestran las notas.
  const [prefs, setPrefs] = useState<PrefsCarga | null>(null);
  // Nómina: si el cliente elegido tiene catálogo de conceptos (o una declaración de que no lo tiene).
  const [catalogoNomina, setCatalogoNomina] = useState<Awaited<ReturnType<typeof catalogoNominaDelCliente>> | null>(null);
  const solicitudClienteRef = useRef(0);

  // Corregir lectura: el original se analiza una vez, al conocer los aplicativos del cliente, y las
  // respuestas del borrador se restauran en ese primer análisis (después manda lo que se cambie).
  const correccionAnalizadaRef = useRef(false);
  const correccionRestauradaRef = useRef(false);
  // Se lee con el patrón tal cual. Al corregir una lectura se pueden ajustar sus columnas: entonces
  // la lectura se configura en la carga, aunque el archivo coincida con el patrón.
  const leePorPatron = analisis?.modo === "patron" && analisis.coincidencia != null && !configurando;

  const reiniciarMarcaTotales = () => {
    solicitudCeldaRef.current += 1;
    setFilaMarcaTotales("");
    setDireccionMarcaTotales(null);
    setValorMarcaTotalesVisible(null);
    setMarcaManualLista(false);
  };
  const reiniciarAnalisis = () => {
    reiniciarMarcaTotales();
    setAnalisis(null);
    setSpec(null);
    setAsistencia(null);
    setRecepcionLoteId(null);
    setClasificadorPatron(null);
    setClasificadorConfirmado(false);
    setTotalArchivo(null);
    setRespuestaPie(null);
    setSepararCentro(null);
    setExcluirCodigos("si");
    setAgruparElegido(null);
    setContenido(null);
    setSignoNotasCredito(null);
    setSignoVentas(null);
    setContenidoActivos(null);
    setDestinoCarga(null);
    setConfigurando(false);
    setFase("archivo");
  };

  /** Consulta notas y aplicativos del cliente; solo actualiza el estado cuando responden. */
  const pedirDatosCliente = (id: number) => {
    const solicitud = ++solicitudClienteRef.current;
    preferenciasCargaModulo(id, moduloCodigo)
      .then((r) => {
        if (solicitud === solicitudClienteRef.current && r.ok) setPrefs({ hojaPreferida: r.hojaPreferida, observaciones: r.observaciones });
      })
      .catch(() => { /* las preferencias son informativas */ });
    if (moduloCodigo === "NOM") {
      catalogoNominaDelCliente(id)
        .then((r) => { if (solicitud === solicitudClienteRef.current && r.ok) setCatalogoNomina(r); })
        .catch(() => { /* el aviso también sale en el borrador */ });
    }
    listarAplicativosCargaModulo(id, moduloCodigo)
      .then((r) => {
        if (solicitud !== solicitudClienteRef.current) return;
        if (!r.ok) { notifyError(r.message ?? "No se pudieron consultar los aplicativos del cliente."); return; }
        setAplicativos({ campoNombre: r.campoNombre ?? "", delCliente: r.delCliente, catalogo: r.catalogo });
        // Sin aplicativos registrados no hay nada que confirmar: se elige directamente.
        if (r.delCliente.length === 0) setEleccion(OTRO);
        else if (moduloCodigo === "INV" && r.delCliente.length === 1) setEleccion(String(r.delCliente[0].id));
      })
      .catch((e) => {
        // Pestaña abierta con un build anterior al del servidor: la acción ya no existe con ese ID.
        if (unstable_isUnrecognizedActionError(e)) { notifyError("La plataforma se actualizó. Recarga la página (Ctrl+Shift+R) e intenta de nuevo."); return; }
        console.error("listarAplicativosCargaModulo", e);
        notifyError("No se pudieron consultar los aplicativos del cliente.");
      });
  };
  const cargarDatosCliente = (id: number) => {
    setPrefs(null);
    setCatalogoNomina(null);
    setAplicativos(null);
    setEleccion("");
    setOtroElegido("");
    setNombreNuevo("");
    pedirDatosCliente(id);
  };

  // Cliente fijado por un anexo o único cliente disponible: sus datos se piden al abrir.
  const clienteAnexo = anexo?.clienteId ?? correccion?.clienteId ?? (moduloCodigo === "INV" && clientes.length === 1 ? clientes[0].id : null);
  useEffect(() => {
    if (clienteAnexo != null) pedirDatosCliente(clienteAnexo);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir el modal
  }, [clienteAnexo]);

  const elegirCliente = (id: number | null) => {
    if (id !== clienteId) reiniciarAnalisis();
    setClienteId(id);
    if (id == null) {
      solicitudClienteRef.current += 1;
      setPrefs(null);
      setCatalogoNomina(null);
      setAplicativos(null);
      return;
    }
    cargarDatosCliente(id);
  };

  const onArchivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    reiniciarAnalisis();
    // Otro archivo: sus hojas se leen de nuevo y la lectura pendiente del anterior se descarta.
    const turnoHojas = ++lecturaHojasRef.current;
    setHojasArchivo(null);
    setRechazoArchivo(null);
    setHojaCarga("");
    // Un archivo por encima del tope llegaría cortado al servidor: se dice aquí, antes de enviarlo.
    const muyGrande = mensajeArchivoModuloMuyGrande(f.size);
    if (muyGrande) {
      notifyError(muyGrande);
      e.target.value = "";
      archivoRef.current = null;
      setNombreArchivo("");
      setTieneArchivo(false);
      return;
    }
    archivoRef.current = f;
    setNombreArchivo(f.name);
    setTieneArchivo(true);
    // Si el índice no se puede leer aquí, la carga sigue como siempre: el sistema busca la hoja.
    leerHojasLibro(f)
      .then((hojas) => { if (turnoHojas === lecturaHojasRef.current) setHojasArchivo(hojas.length > 1 ? hojas : null); })
      .catch(() => {});
  };

  const cambiarEleccion = (valor: string) => {
    reiniciarAnalisis();
    setEleccion(valor);
  };

  const eleccionLista = eleccion !== "" && (eleccion !== OTRO || (otroElegido !== "" && (otroElegido !== NUEVO || nombreNuevo.trim().length >= 2)));
  const mesValido = /^\d{4}-\d{2}$/.test(mes);
  // Ninguna fecha del cargue puede ser futura (calendario de Colombia; el mes en curso sí vale).
  // Un período con la conciliación en firme no recibe otro archivo ni otra versión (el servidor también
  // lo rechaza): se dice antes de subir nada.
  const mesEnFirme = !anexo && mesValido && clientes.find((c) => c.id === clienteId)?.periodosEnFirme?.includes(mes)
    ? `La conciliación de ${mes} está en firme para este cliente: no se puede cargar otro archivo ni otra versión de ese período hasta que el senior o gerente la desbloquee.`
    : null;
  const errorMes = !anexo && mesValido ? motivoPeriodoFuturo(mes) ?? mesEnFirme : null;
  const periodoListo = anexo != null || (mesValido && !errorMes && mesConfirmado === mes);
  // Fin del período o, si es el mes en curso, hoy (su fin todavía no llega).
  const fechaCorteSugerida = mes ? fechaCorteSugeridaDe(mes) ?? "" : "";

  /** El aplicativo elegido; si no estaba en la ficha del cliente, se agrega (o se crea) primero. */
  const resolverAplicativo = async (): Promise<AplicativoOpcion | null> => {
    if (!aplicativos || clienteId == null) return null;
    if (eleccion !== OTRO) return aplicativos.delCliente.find((a) => String(a.id) === eleccion) ?? null;
    const entrada = otroElegido === NUEVO ? { erpNuevo: nombreNuevo.trim() } : { erpId: Number(otroElegido) };
    const r = await confirmarAplicativoCargaModulo({ clienteId, moduloCodigo, ...entrada });
    if (!r.ok || !r.aplicativo) {
      notifyError(r.message ?? "No se pudo registrar el aplicativo del archivo.");
      return null;
    }
    const nuevo = r.aplicativo;
    if (r.agregado) notifySuccess(`${nuevo.nombre} se agregó a los aplicativos de ${aplicativos.campoNombre} del cliente.`);
    setAplicativos((a) => a && {
      ...a,
      delCliente: a.delCliente.some((x) => x.id === nuevo.id) ? a.delCliente : [...a.delCliente, nuevo],
      catalogo: a.catalogo.some((x) => x.id === nuevo.id) ? a.catalogo : [...a.catalogo, nuevo],
    });
    setEleccion(String(nuevo.id));
    setOtroElegido("");
    setNombreNuevo("");
    return nuevo;
  };

  const analizar = (
    hojaArg?: string,
    opciones: {
      sinFormato?: boolean;
      /** La versión del patrón que escogió el usuario (o con que se leyó el borrador que se corrige). */
      patronVersionId?: number | null;
      /** Al cambiar de versión: las respuestas que no dependen de las columnas se conservan. */
      conservarRespuestas?: boolean;
      /** El formato propio que escogió el usuario (o con que se leyó el borrador que se corrige). */
      formatoManualId?: number | null;
    } = {},
  ) => {
    if (!archivoRef.current && !correccion) { notifyError("Adjunta el archivo."); return; }
    const sinFormato = opciones.sinFormato ?? sinFormatoManual;
    if (clienteId == null) { notifyError("Selecciona el cliente."); return; }
    if (!anexo && !mesValido) { notifyError("Selecciona el período del archivo."); return; }
    if (errorMes) { notifyError(errorMes); return; }
    if (!periodoListo) { notifyError("Confirma el período del archivo."); return; }
    if (!eleccionLista) { notifyError("Confirma de qué aplicativo es el archivo."); return; }
    // Sin una hoja puntual (la del mapeo o la del borrador que se corrige), la de «Hoja del archivo».
    const hojaPedida = hojaArg ?? (hojaCarga || undefined);
    setRechazoArchivo(null);
    startAnalizar(async () => {
      try {
        const aplicativo = await resolverAplicativo();
        if (!aplicativo) return;
        const fd = new FormData();
        fd.set("moduloCodigo", moduloCodigo);
        fd.set("clienteId", String(clienteId));
        fd.set("erpId", String(aplicativo.id));
        if (hojaPedida) fd.set("hoja", hojaPedida);
        if (recepcionLoteId && !correccion) fd.set("recepcionLoteId", recepcionLoteId);
        fd.set("softwareOrigen", aplicativo.nombre);
        // Solo para ubicar el cargue vigente del período (oferta de agregar un archivo de notas crédito).
        if (!anexo && /^\d{4}-\d{2}$/.test(mes)) fd.set("periodo", mes);
        if (aplicativo.manual && sinFormato) fd.set("formatoManual", "ninguno");
        if (opciones.patronVersionId) fd.set("patronVersionId", String(opciones.patronVersionId));
        if (opciones.formatoManualId) fd.set("formatoManualId", String(opciones.formatoManualId));
        // Corregir lectura: el original del borrador, sin subirlo otra vez.
        if (archivoRef.current) fd.set("archivo", archivoRef.current);
        else if (correccion) fd.set("corrigeLoteId", correccion.loteId);
        const r = await analizarArchivoModulo(fd);
        if (r.recepcionLoteId) setRecepcionLoteId(r.recepcionLoteId);
        if (!r.ok) {
          if (r.avisoArchivo) { setRechazoArchivo(r.avisoArchivo); setFase("archivo"); return; }
          notifyError(r.message ?? "No se pudo analizar el archivo.");
          return;
        }
        setHojaBuscada(hojaPedida ?? null);
        // «Formato propio» sin un formato guardado que coincida: solo un administrador mapea el archivo.
        const sinFormatoGuardado = r.modo === "manual" && !puedeAdministrarPatrones && !r.formatoManual;
        // Corregir lectura, primer análisis: la carga queda como se leyó el borrador.
        const restaurar = correccion != null && !correccionRestauradaRef.current;
        if (restaurar) correccionRestauradaRef.current = true;
        if (restaurar && correccion.spec && r.spec && !sinFormatoGuardado && (r.modo === "manual" || (r.modo === "patron" && correccion.configurada))) {
          setSinFormatoManual(aplicativo.manual && sinFormato);
          reiniciarMarcaTotales();
          setAnalisis(r);
          // Quien no es administrador corrige con el mapeo del formato guardado; del borrador solo
          // conserva la fecha de corte y la TRM.
          setSpec(r.modo === "manual" && !puedeAdministrarPatrones
            ? { ...r.spec, fechaCorte: correccion.spec.fechaCorte, trmCierre: correccion.spec.trmCierre }
            : correccion.spec);
          setClasificadorPatron(null);
          setClasificadorConfirmado(false);
          setTotalArchivo(null);
          setRespuestaPie(respuestaPieInicial(r.piesReconocidos));
          // Con las columnas del patrón ajustadas, se sigue ajustando la lectura.
          setConfigurando(r.modo === "patron");
          setFase("mapeo");
          restaurarRespuestas(correccion.respuestas, correccion.spec, r, false);
          return;
        }
        setSinFormatoManual(aplicativo.manual && sinFormato);
        reiniciarMarcaTotales();
        setAnalisis(r);
        if (moduloCodigo === "INV" && !aplicativo.manual && r.recepcionLoteId && r.modo !== "sin_patron") {
          setFase("asistencia");
          setAsistencia(null);
          try {
            const preparada = await prepararBorradorInventario({
              recepcionLoteId: r.recepcionLoteId,
              periodo: mes,
              erpId: aplicativo.id,
              ...(hojaPedida ? { hoja: hojaPedida } : {}),
              ...(anexo ? { anexoEncabezadoId: anexo.encabezadoId } : {}),
            });
            setAsistencia(preparada);
            if (preparada.ok && preparada.estado === "borrador_preparado" && preparada.loteId) {
              notifySuccess("Borrador preparado", "Revisa los datos y confirma la carga para finalizar.");
              router.push(`/modulos/inv/borradores/${preparada.loteId}`);
            }
          } catch {
            setAsistencia({ ok: false, estado: "error_recuperable", message: "El original quedó guardado. No se pudo completar la lectura; puedes reintentar sin volver a subir el archivo." });
          }
          return;
        }
        // Sin patrón (o sin formato propio, para quien no es administrador) la carga se detiene,
        // también al cambiar de hoja mientras se ajustan columnas.
        if (r.modo === "sin_patron" || !r.spec || sinFormatoGuardado) {
          setSpec(null);
          setConfigurando(false);
          setFase("sin_patron");
          return;
        }
        setConfigurando(false);
        if (!r.spec) return;
        // Ni el perfil ni el patrón traen la fila del total: se ubica de nuevo en cada archivo.
        setSpec(sinCoordenadaDeArchivo(r.spec));
        // Cada análisis (también al cambiar de hoja) vuelve a pedir la confirmación del clasificador.
        setClasificadorPatron({ columna: r.spec.columnas[clasificadorRol] ?? 0, modo: modoClasificadorSpec(r.spec) });
        setClasificadorConfirmado(false);
        setTotalArchivo(null);
        // El pie es del archivo (y de la hoja): se vuelve a proponer en cada análisis.
        setRespuestaPie(respuestaPieInicial(r.piesReconocidos));
        if (!opciones.conservarRespuestas) {
          setSepararCentro(null);
          setExcluirCodigos("si");
          setAgruparElegido(null);
          setContenido(null);
          setSignoNotasCredito(null);
          setSignoVentas(null);
          setContenidoActivos(null);
          setDestinoCarga(null);
        }
        setFase(r.modo === "patron" ? "patron" : "mapeo");
        if (r.modo === "patron" && configurando) notifySuccess(`Esta hoja coincide con un patrón de ${r.aplicativo?.nombre ?? "el aplicativo"}: se leerá con él.`);
        if (restaurar) restaurarRespuestas(correccion.respuestas, sinCoordenadaDeArchivo(r.spec), r, r.modo === "patron");
        // El formato propio que coincidió se ve en el recuadro de la fase de mapeo.
      } catch {
        notifyError("No se pudo enviar el archivo al servidor. Verifica la conexión e intenta nuevamente.");
      }
    });
  };

  // El cargue que ya tiene el período, si este archivo se le podría agregar, y a cuál se agrega: el de
  // «Agregar archivo», o el vigente si así se respondió.
  const vigentePeriodo = anexo ? null : analisis?.vigentePeriodo ?? null;
  const ofertaDestino = preguntaDestino
    ? ofertaAgregarAlVigente(vigentePeriodo)
    : confirmarContenido
      ? ofertaAnexo(contenido, vigentePeriodo)
      : confirmarContenidoActivos
        ? ofertaAnexoActivos(contenidoActivos, vigentePeriodo ? { ...vigentePeriodo, lados: vigentePeriodo.lados ?? null } : null)
        : SIN_OFERTA_ANEXO;
  const anexoDestinoId = anexo?.encabezadoId
    ?? (ofertaDestino.ofrecer && destinoCarga === "agregar" ? vigentePeriodo?.encabezadoId ?? null : null);

  // Las respuestas de ESTE cargue, con los campos que lee el servidor (`respuestasCargaDeFormulario`).
  // Las mandan «Leer y crear borrador» y la prueba del mapeo: así la prueba lee igual que la carga.
  const camposRespuestasCarga = (): Record<string, string> => {
    const campos: Record<string, string> = {};
    if (!spec || !analisis) return campos;
    if (leePorPatron) {
      campos.fechaCorte = spec.fechaCorte ?? fechaCorteSugerida;
      if (spec.trmCierre) campos.trmCierre = String(spec.trmCierre);
      if (confirmarTotal != null) {
        if (totalArchivo) campos.totalArchivo = totalArchivo;
        if (totalArchivo === "si") {
          campos.subtotalesColumna = String(spec.subtotalesColumna);
          campos.subtotalesFila = String(spec.subtotalesFila);
        }
      } else if (spec.subtotalesFila) campos.subtotalesFila = String(spec.subtotalesFila);
      if (confirmarClasificador) {
        const modo = modoClasificadorSpec(spec);
        campos.clasificadorColumna = String(modo === "global" ? CLASIFICADOR_GLOBAL : spec.columnas[clasificadorRol] ?? 0);
        campos.clasificadorModo = modo;
      }
    }
    // El pie de página, con patrón y sin él: es del archivo, no del formato.
    if (respuestaPie?.modo === "auto") campos.pieArchivo = "auto";
    else if (respuestaPie?.modo === "no") campos.pieArchivo = "no";
    else if (respuestaPie?.modo === "si" && respuestaPie.ubicada) {
      campos.pieArchivo = "si";
      campos.pieColumna = String(respuestaPie.columna);
      campos.pieFila = String(respuestaPie.ubicada.fila);
    }
    if (confirmarAgrupador && colCentro >= 1 && respuestaCentro) campos.separarAgrupador = respuestaCentro;
    if (conCodigosExcluidos) campos.excluirCodigos = excluirCodigos;
    if (opcionesAgruparPor != null && anexoDestinoId == null && agruparPor) campos.agruparPor = agruparPor;
    if (mes) {
      campos.periodoInicio = `${mes}-01`;
      campos.periodoFin = `${mes}-01`;
    }
    if (confirmarContenido && contenido) campos.contenidoArchivo = contenido;
    if (confirmarContenido && exigeSignoVentas(contenido) && signoVentas) campos.signoVentas = signoVentas;
    if (confirmarContenido && exigeSignoNotasCredito(contenido) && signoNotasCredito) campos.signoNotasCredito = signoNotasCredito;
    if (confirmarContenidoActivos && contenidoActivos) campos.contenidoActivos = contenidoActivos;
    return campos;
  };

  // Varias versiones —o varios formatos propios— coinciden: el total que daría cada una con lo
  // respondido hasta ahora. Con formato propio la fecha de corte y la TRM van en el mapeo.
  // Mientras se analiza puede cambiar la versión o el formato: no hay total. Mientras se crea el
  // borrador, el que ya se calculó sigue a la vista y no se pide otro.
  const puedeTotales = !analizando;
  const versionesConTotal = puedeTotales && fase === "patron" && leePorPatron ? analisis?.versionesCoincidentes?.versiones : undefined;
  const formatosConTotal = puedeTotales && fase === "mapeo" && analisis?.modo === "manual" && !configurando && !sinFormatoManual
    ? analisis.formatosCoincidentes?.formatos
    : undefined;
  // Con una sola versión también se lee: así se avisa si algo suma después del total del archivo.
  const versionUnicaConTotal = puedeTotales && fase === "patron" && leePorPatron && !versionesConTotal && analisis?.coincidencia && spec
    ? [{ id: analisis.coincidencia.versionId, hoja: spec.hoja }]
    : undefined;
  const porVersion = versionesConTotal != null || versionUnicaConTotal != null;
  const opcionesConTotal = versionesConTotal?.map((v) => ({ id: v.versionId, hoja: v.hoja }))
    ?? versionUnicaConTotal
    ?? formatosConTotal?.map((f) => ({ id: f.id, hoja: f.hoja }));
  const totalesOpciones = useTotalesPorVersion(
    opcionesConTotal && spec && clienteId != null && recepcionLoteId && analisis?.aplicativo
      ? {
          tipo: porVersion ? "version" : "formato",
          moduloCodigo,
          clienteId,
          erpId: analisis.aplicativo.id,
          recepcionLoteId,
          hoja: spec.hoja,
          anexoEncabezadoId: anexoDestinoId,
          opciones: opcionesConTotal,
          respuestas: {
            ...camposRespuestasCarga(),
            ...(porVersion ? {} : {
              specJson: JSON.stringify(spec),
              ...(analisis.formatoManual ? { formatoManualId: String(analisis.formatoManual.id) } : {}),
              ...(spec.fechaCorte ? { fechaCorte: spec.fechaCorte } : {}),
              ...(spec.trmCierre ? { trmCierre: String(spec.trmCierre) } : {}),
            }),
          },
        }
      : null,
    totalesAutomaticos(analisis?.totalFilas, opcionesConTotal?.length ?? 0),
    leyendo,
  );
  // Lo que suma después del total del archivo con la versión (o el formato propio) que se lee.
  const idLeido = fase === "patron" ? analisis?.coincidencia?.versionId : analisis?.formatoManual?.id;
  const totalLeido = idLeido != null ? totalesOpciones.totales.get(idLeido) : undefined;
  const trasElTotal = totalLeido?.ok ? totalLeido.trasElTotal ?? null : null;
  // La versión dice «No trae totales» y una fila «Total general» cae en una columna mapeada: sumaría.
  const totalRotuladoSumado = fase === "patron" && spec ? totalesQueSeSumarian(spec, analisis?.rotulosGranTotal, { clasificador: clasificadorRol, valor: rolValor })[0] : undefined;

  // «¿Este archivo sirve?»: solo llega sin patrón ni formato propio que coincida.
  const avisoArchivo = analisis?.avisoArchivo ?? null;
  const avisoPorAtender = avisoArchivo && avisoArchivo.nivel !== "informativa" && !(spec && avisoResuelto(avisoArchivo, spec)) ? avisoArchivo : null;

  const leer = () => {
    const aplicativo = analisis?.aplicativo;
    if ((!archivoRef.current && !correccion) || !spec || !analisis || !aplicativo) { notifyError("Falta analizar el archivo."); return; }
    if (clienteId == null) { notifyError("Selecciona el cliente."); return; }
    if (!mesValido) { notifyError("Selecciona el período del archivo."); return; }
    if (errorMes) { notifyError(errorMes); return; }
    if (!periodoListo) { notifyError("Confirma el período del archivo."); return; }
    if (conNivelCartera) {
      const fechaCorte = spec.fechaCorte ?? fechaCorteSugerida;
      const errorCorte = fechaCorte ? motivoFechaFutura(fechaCorte, "La fecha de corte") : null;
      if (errorCorte) { notifyError(errorCorte); return; }
      if (spec.fechaCorte && spec.fechaCorte !== fechaCorteSugerida && corteConfirmado !== spec.fechaCorte) {
        notifyError("Confirma la fecha de corte.");
        return;
      }
    }
    const porPatron = leePorPatron;
    const pedirClasificador = porPatron && confirmarClasificador;
    const modoClasificadorCargue = modoClasificadorSpec(spec);
    if (pedirClasificador) {
      if (modoClasificadorCargue !== "global" && (spec.columnas[clasificadorRol] ?? 0) < 1) {
        notifyError(`Elige la columna de ${etiquetaClasificador.toLowerCase()} de este archivo.`);
        return;
      }
      if (!clasificadorConfirmado) {
        notifyError(`Confirma el ${etiquetaClasificador.toLowerCase()} de este archivo.`);
        return;
      }
    }
    if (!porPatron) {
      const modoClasificador = spec.clasificadorModo ?? (spec.arrastrarClasificador ? "arrastrar" : "columna");
      // «Valor» no falta cuando el archivo trae las columnas de las que se deriva (Nómina:
      // devengo y deducción, o débito y crédito), igual que en la validación del servidor.
      const faltantes = roles.filter((rc) => rc.requerido
        && !(rc.nombre === clasificadorRol && modoClasificador === "global")
        && !rolDerivado(rc, spec.columnas)
        && !(rc.nombre === rolValor && tieneValorFormula(spec))
        && (spec.columnas[rc.nombre] ?? 0) < 1);
      if (avisoPorAtender) { notifyError(avisoPorAtender.nivel === "accion" ? "Confirma en el aviso que el cliente no tiene otro reporte de nómina." : `${avisoPorAtender.titulo}.`); return; }
      if (faltantes.length) { notifyError("Faltan columnas obligatorias: " + faltantes.map((f) => f.etiqueta).join(", ") + "."); return; }
      // El agrupador: su columna o «Un único clasificador para todo el archivo» (Nómina agrupa por el concepto).
      const rolAgrupador = roles.find((rc) => rc.nombre === clasificadorRol);
      const sinAgrupador = rolAgrupador ? faltaAgrupador({ rol: clasificadorRol, etiqueta: rolAgrupador.etiqueta, requerido: rolAgrupador.requerido, tieneAlterno: roles.some((rc) => rc.nombre === "devengo") }, spec) : null;
      if (sinAgrupador) { notifyError(sinAgrupador); return; }
      const errorFormula = validarValorFormula(spec, (c) => columnaLetra(c - 1 + (analisis.columnaInicial ?? 0)));
      if (errorFormula) { notifyError(errorFormula); return; }
      if (confirmarValorSinImpuestos) {
        const sinConfirmar = impedimentoValorSinConfirmar({ valor: rolValor, confirmarValorSinImpuestos }, spec, analisis.encabezado ?? []);
        if (sinConfirmar) { notifyError(sinConfirmar); return; }
      }
      // Con las columnas del patrón ajustadas, el tipo de formato decide los controles de este cargue.
      if (configurando && conNivelCartera && !spec.tipoFormato) { notifyError("Elige el tipo de formato del archivo: por documento, por edades o por documento y edades."); return; }
    }
    if (conNivelCartera && spec.monedaArchivo && spec.monedaArchivo !== "COP" && !(spec.trmCierre && spec.trmCierre > 0)) {
      notifyError(`Indica la TRM de cierre: los importes están en ${spec.monedaArchivo}.`);
      return;
    }
    const filaManual = Number(filaMarcaTotales);
    const celdaTotalLista = (spec.subtotalesColumna ?? 0) >= 1 && marcaManualLista && Number.isInteger(filaManual) && spec.subtotalesFila === filaManual;
    // Con patrón y con el mapeo armado en la carga: basta que el centro de costo quede leído.
    const pedirCentro = confirmarAgrupador && colCentro >= 1;
    if (pedirCentro && respuestaCentro == null) { notifyError("Indica si este cargue se separa por centro de costo."); return; }
    // Nómina: cómo se agrupan los conceptos. Un anexo se agrupa como el cargue al que se suma.
    const pedirAgruparPor = opcionesAgruparPor != null && anexoDestinoId == null;
    if (pedirAgruparPor && agruparPor == null) { notifyError("Indica cómo agrupar los conceptos: por código, por nombre o por cuenta contable del cliente."); return; }
    // Ingresos y Activos fijos: qué trae el archivo, y si complementa el cargue del período, a dónde va.
    if (confirmarContenido && contenido == null) { notifyError("Indica qué trae este archivo."); return; }
    if (confirmarContenido && exigeSignoVentas(contenido) && signoVentas == null) { notifyError(`Indica con qué signo vienen las ${nombreLoQueSuma(contenido)} del archivo.`); return; }
    if (confirmarContenido && exigeSignoNotasCredito(contenido) && signoNotasCredito == null) { notifyError(`Indica con qué signo vienen las ${nombreLoQueResta(contenido)} del archivo.`); return; }
    if (confirmarContenidoActivos && contenidoActivos == null) { notifyError("Indica qué trae este archivo: costo, depreciación o ambos."); return; }
    if (ofertaDestino.ofrecer && destinoCarga == null) { notifyError("Indica si el archivo se agrega al cargue que ya existe o crea una versión nueva."); return; }
    const pedirTotal = porPatron && confirmarTotal != null;
    if (pedirTotal) {
      if (totalArchivo == null) { notifyError("Indica si el archivo trae el valor total."); return; }
      if (totalArchivo === "si" && !celdaTotalLista) { notifyError("Ubica la celda del valor total: columna y fila."); return; }
    } else if (spec.subtotales === "manual" && !celdaTotalLista) {
      notifyError("Escribe la fila y ubica la celda que marca el total.");
      return;
    }
    const faltaPie = faltaRespuestaPie(respuestaPie);
    if (faltaPie) { notifyError(faltaPie); return; }
    startLeer(async () => {
      const fd = new FormData();
      fd.set("moduloCodigo", moduloCodigo);
      fd.set("clienteId", String(clienteId));
      fd.set("erpId", String(aplicativo.id));
      fd.set("hoja", spec.hoja);
      if (porPatron) {
        // Con patrón el mapeo lo arma el servidor: solo viajan los datos de ESTE cargue.
        fd.set("patronVersionId", String(analisis.coincidencia!.versionId));
      } else {
        fd.set("specJson", JSON.stringify(spec));
        if (configurando) fd.set("configurarEnCarga", "1");
        // «No usar este formato» propio: el servidor no lo vuelve a aplicar ni lo anota en el lote.
        if (sinFormatoManual) fd.set("formatoManual", "ninguno");
        // El formato propio que se aplicó (el escogido, si coincidían varios): al confirmar se cuenta su uso.
        else if (analisis.formatoManual) fd.set("formatoManualId", String(analisis.formatoManual.id));
      }
      // Fecha de corte, TRM, total, clasificador, centro de costo, agrupación, período, contenido y
      // signos: los mismos campos que manda la prueba del mapeo.
      for (const [clave, valor] of Object.entries(camposRespuestasCarga())) fd.set(clave, valor);
      fd.set("softwareOrigen", aplicativo.nombre);
      if (anexoDestinoId != null) fd.set("anexoEncabezadoId", String(anexoDestinoId));
      if (correccion) {
        // Corregir lectura: el servidor vuelve a leer el original del borrador y lo reemplaza.
        fd.set("reemplazaLoteId", correccion.loteId);
        if (configurando && analisis.modo === "patron") {
          fd.set("ajustarColumnasPatron", "1");
          if (puedeAdministrarPatrones && destinoAjuste !== "lectura" && analisis.coincidencia) {
            fd.set("destinoAjuste", destinoAjuste);
            fd.set("patronAjustadoId", String(analisis.coincidencia.versionId));
            if (destinoAjuste === "version_nueva" && desactivarAnterior) fd.set("desactivarAnterior", "1");
          }
        }
      } else {
        if (recepcionLoteId) fd.set("recepcionLoteId", recepcionLoteId);
        fd.set("archivo", archivoRef.current!);
      }
      try {
        const r = await leerDatosModulo(undefined, fd);
        if (r.ok && r.loteId) {
          if (correccion) notifySuccess("Lectura corregida", `El borrador anterior se reemplazó por este.${r.patronGuardado ? ` ${r.patronGuardado}` : ""} Revisa y confirma la carga para finalizar.`);
          else notifySuccess("Borrador guardado", "El archivo quedó guardado como borrador. Revisa y confirma la carga para finalizar.");
          router.push(`/modulos/${moduloCodigo.toLowerCase()}/borradores/${r.loteId}`);
        } else {
          notifyError(r.message ?? "No se pudo leer el archivo.");
        }
      } catch {
        notifyError("No se pudo completar la carga. Verifica la conexión e intenta nuevamente.");
      }
    });
  };

  /** Al elegir qué trae el archivo, agregar al cargue vigente queda propuesto cuando se ofrece. */
  const elegirContenido = (valor: ContenidoArchivo) => {
    setContenido(valor);
    setDestinoCarga(ofertaAnexo(valor, vigentePeriodo).ofrecer ? "agregar" : null);
  };
  /** Igual en Activos fijos: al decir que el archivo trae un solo lado, se propone agregarlo. */
  const elegirContenidoActivos = (valor: ContenidoActivos) => {
    setContenidoActivos(valor);
    setDestinoCarga(ofertaAnexoActivos(valor, vigentePeriodo ? { ...vigentePeriodo, lados: vigentePeriodo.lados ?? null } : null).ofrecer ? "agregar" : null);
  };
  // Leyendo con el patrón: si la versión declara qué trae y se responde otra cosa, se avisa.
  const avisoContenido = leePorPatron && analisis?.coincidencia
    ? avisoContenidoDistinto(
        { confirmarContenidoEnCarga: confirmarContenido, confirmarContenidoActivosEnCarga: confirmarContenidoActivos },
        { version: analisis.coincidencia.version, declarado: analisis.coincidencia.contenido.declarado },
        confirmarContenido ? contenido : contenidoActivos,
      )
    : null;
  const preguntaContenidoActivos = confirmarContenidoActivos && analisis ? (
    <ConfirmarContenidoActivos
      contenido={contenidoActivos}
      onContenido={elegirContenidoActivos}
      aviso={avisoContenido}
      vigente={vigentePeriodo}
      destino={destinoCarga}
      onDestino={setDestinoCarga}
    />
  ) : null;
  const preguntaContenido = confirmarContenido && analisis ? (
    <ConfirmarContenidoCarga
      contenido={contenido}
      onContenido={elegirContenido}
      aviso={avisoContenido}
      ventas={signoVentas}
      onVentas={setSignoVentas}
      signo={signoNotasCredito}
      onSigno={setSignoNotasCredito}
      vigente={vigentePeriodo}
      destino={destinoCarga}
      onDestino={setDestinoCarga}
    />
  ) : null;
  // Cartera, CxP y Nómina: el período ya tiene cargue; ¿se agrega o crea una versión nueva?
  const preguntaDestinoCarga = preguntaDestino && vigentePeriodo
    ? <PreguntaDestinoCarga vigente={vigentePeriodo} destino={destinoCarga} onDestino={setDestinoCarga} />
    : null;
  // Nómina: «¿Cómo agrupar los conceptos?». En un anexo no se pregunta: se agrupa como su cargue.
  const preguntaAgruparPor = opcionesAgruparPor && analisis && spec
    ? anexoDestinoId != null
      ? <p className="rounded-md border border-ink-200 bg-ink-50 px-3 py-1.5 text-[11px] text-ink-600">Los conceptos se agrupan como en el cargue al que se agrega este archivo.</p>
      : <ConfirmarAgruparPorCarga analisis={analisis} spec={spec} opciones={opcionesAgruparPor} valor={agruparPor} origen={origenAgruparPor} onElegir={setAgruparElegido} />
    : null;

  const cambiarFilaMarcaTotales = (fila: string) => {
    solicitudCeldaRef.current += 1;
    setFilaMarcaTotales(fila);
    setDireccionMarcaTotales(null);
    setValorMarcaTotalesVisible(null);
    setMarcaManualLista(false);
    // Una coordenada modificada todavía no está validada: sin texto, «Leer» no usa el anterior.
    setSpec((s) => (s ? { ...s, subtotalesFila: undefined, subtotalesTexto: analisis?.modo === "patron" ? s.subtotalesTexto : undefined } : s));
  };
  /** «¿El archivo trae el valor total?»: con Sí propone la columna; con No no queda coordenada. */
  const responderTotal = (respuesta: "si" | "no") => {
    reiniciarMarcaTotales();
    setTotalArchivo(respuesta);
    setSpec((s) => {
      if (!s) return s;
      if (respuesta === "no") return { ...s, subtotalesFila: undefined };
      // La columna que el patrón ya usaba para marcar el total; si no, la del valor.
      const propuesta = s.subtotales === "manual" && (s.subtotalesColumna ?? 0) >= 1
        ? s.subtotalesColumna
        : (s.columnas[confirmarTotal?.rolValor ?? ""] ?? 0) || undefined;
      return { ...s, subtotalesColumna: propuesta, subtotalesFila: undefined };
    });
  };
  const cambiarColumnaTotal = (columna: number) => {
    reiniciarMarcaTotales();
    setSpec((s) => (s ? { ...s, subtotalesColumna: columna >= 1 ? columna : undefined, subtotalesFila: undefined } : s));
  };
  /** Lee la celda del total en el original y la deja como la fila del total de este cargue. */
  const ubicarCeldaTotal = (p: { columna: number; fila: number; hoja: string; recepcion: string; columnaInicial: number; conPatron: boolean }) => {
    if (clienteId == null) return;
    const solicitud = ++solicitudCeldaRef.current;
    startUbicarCelda(async () => {
      try {
        const resultado = await ubicarCeldaArchivoModulo({
          moduloCodigo,
          clienteId,
          recepcionLoteId: p.recepcion,
          hoja: p.hoja,
          columna: p.columna,
          columnaInicial: p.columnaInicial,
          fila: p.fila,
        });
        if (solicitud !== solicitudCeldaRef.current) return;
        if (!resultado.ok || resultado.valor == null || !resultado.direccion) {
          notifyError(resultado.message ?? "No se pudo ubicar la celda.");
          return;
        }
        const texto = celdaTxt(resultado.valor);
        // Con patrón el texto del marcador es del formato: la celda solo confirma la fila.
        setSpec((s) => (s ? {
          ...s,
          subtotalesColumna: p.columna,
          subtotalesFila: p.fila,
          subtotalesTexto: p.conPatron ? s.subtotalesTexto : texto,
        } : s));
        setFilaMarcaTotales(String(p.fila));
        setDireccionMarcaTotales(resultado.direccion);
        setValorMarcaTotalesVisible(resultado.valor);
        setMarcaManualLista(true);
      } catch {
        if (solicitud === solicitudCeldaRef.current) notifyError("No se pudo ubicar la celda. Verifica la conexión e intenta nuevamente.");
      }
    });
  };
  /** Lee en el original la celda del pie que no se reconoce solo y, si trae texto, la deja como respuesta. */
  const ubicarCeldaPie = (p: { columna: number; fila: number; hoja: string; recepcion: string; columnaInicial: number }) => {
    if (clienteId == null) return;
    const solicitud = ++solicitudPieRef.current;
    startUbicarPie(async () => {
      try {
        const resultado = await ubicarCeldaArchivoModulo({
          moduloCodigo,
          clienteId,
          recepcionLoteId: p.recepcion,
          hoja: p.hoja,
          columna: p.columna,
          columnaInicial: p.columnaInicial,
          fila: p.fila,
        });
        if (solicitud !== solicitudPieRef.current) return;
        if (!resultado.ok || resultado.valor == null || !resultado.direccion) {
          notifyError(resultado.message ?? "No se pudo ubicar la celda.");
          return;
        }
        const texto = celdaTxt(resultado.valor).trim();
        if (!textoPieValido(texto)) {
          notifyError(`La celda ${resultado.direccion} no sirve como pie de página: debe traer texto, no solo cifras.`);
          return;
        }
        setRespuestaPie({ modo: "si", columna: p.columna, fila: String(p.fila), ubicada: { fila: p.fila, texto, direccion: resultado.direccion } });
      } catch {
        if (solicitud === solicitudPieRef.current) notifyError("No se pudo ubicar la celda. Verifica la conexión e intenta nuevamente.");
      }
    });
  };
  const ubicarPie = (columna: number, fila: number) => {
    if (!analisis?.hoja || !recepcionLoteId) { notifyError("No se puede ubicar la celda sin volver a analizar el archivo."); return; }
    ubicarCeldaPie({ columna, fila, hoja: analisis.hoja, recepcion: recepcionLoteId, columnaInicial: analisis.columnaInicial ?? 0 });
  };
  /** «Sí, confirmo su ubicación» con la celda de la fila rotulada «Total general», de una vez. */
  const ubicarTotalRotulado = (f: FilaRotuloGranTotal) => {
    if (!analisis?.hoja || !recepcionLoteId || clienteId == null) {
      notifyError("No se puede ubicar la celda sin volver a analizar el archivo.");
      return;
    }
    responderTotal("si");
    ubicarCeldaTotal({ columna: f.columna, fila: f.filaNum, hoja: analisis.hoja, recepcion: recepcionLoteId, columnaInicial: analisis.columnaInicial ?? 0, conPatron: leePorPatron });
  };
  const ubicarMarcaTotales = () => {
    const columna = spec?.subtotalesColumna ?? 0;
    const fila = Number(filaMarcaTotales);
    if (columna < 1) { notifyError("Selecciona la columna donde está el dato."); return; }
    if (!Number.isInteger(fila) || fila < 1) { notifyError("Escribe un número de fila válido."); return; }
    if (!analisis?.hoja || !recepcionLoteId || clienteId == null) {
      notifyError("No se puede ubicar la celda sin volver a analizar el archivo.");
      return;
    }
    ubicarCeldaTotal({ columna, fila, hoja: analisis.hoja, recepcion: recepcionLoteId, columnaInicial: analisis.columnaInicial ?? 0, conPatron: leePorPatron });
  };

  /**
   * Corregir lectura: las respuestas con que se leyó el borrador, sobre el mapeo recién analizado.
   * Lo que ya no aplica (un centro de costo que el mapeo ya no lee) se vuelve a preguntar.
   */
  const restaurarRespuestas = (respuestas: CorreccionLecturaModulo["respuestas"], base: SpecModulo, r: AnalisisModulo, conPatron: boolean) => {
    let s = base;
    // Con patrón la fecha de corte y la TRM son respuestas; sin patrón ya vienen en el mapeo.
    if (conPatron && respuestas.fechaCorte) s = { ...s, fechaCorte: respuestas.fechaCorte };
    if (conPatron && respuestas.trmCierre) s = { ...s, trmCierre: respuestas.trmCierre };
    if (s.fechaCorte) setCorteConfirmado(s.fechaCorte);
    let celda: { columna: number; fila: number } | null = null;
    const total = respuestas.total;
    if (conPatron && confirmarTotal != null && total) {
      if (total.trae === false) setTotalArchivo("no");
      else if (total.trae === true && (total.columna ?? 0) >= 1 && (total.fila ?? 0) >= 1) {
        setTotalArchivo("si");
        s = { ...s, subtotalesColumna: total.columna, subtotalesFila: undefined };
        celda = { columna: total.columna!, fila: total.fila! };
      }
    } else if (!conPatron && s.subtotales === "manual" && (s.subtotalesColumna ?? 0) >= 1 && (s.subtotalesFila ?? 0) >= 1) {
      celda = { columna: s.subtotalesColumna!, fila: s.subtotalesFila! };
    }
    setSpec(s);
    const centro = s.columnas[ROL_CENTRO] ?? 0;
    if (respuestas.separarAgrupador != null && centro >= 1) {
      setSepararCentro(respuestas.separarAgrupador ? "si" : "no");
      setColumnaCentroRespondida(centro);
    }
    if (respuestas.excluirCodigos != null) setExcluirCodigos(respuestas.excluirCodigos ? "si" : "no");
    if (esAgruparPor(respuestas.agruparPor)) setAgruparElegido(respuestas.agruparPor);
    if (esContenidoArchivo(respuestas.contenidoArchivo)) setContenido(respuestas.contenidoArchivo);
    if (esSignoVentas(respuestas.signoVentas)) setSignoVentas(respuestas.signoVentas);
    if (esSignoNotasCredito(respuestas.signoNotasCredito)) setSignoNotasCredito(respuestas.signoNotasCredito);
    if (esContenidoActivos(respuestas.contenidoActivos)) setContenidoActivos(respuestas.contenidoActivos);
    // La celda del total se vuelve a ubicar en el original: así queda confirmada como al leer.
    if (celda && r.hoja && r.recepcionLoteId) {
      ubicarCeldaTotal({ ...celda, hoja: r.hoja, recepcion: r.recepcionLoteId, columnaInicial: r.columnaInicial ?? 0, conPatron });
    }
    // El pie: «No» se conserva; uno ubicado a mano se vuelve a ubicar en el original; el reconocido
    // solo ya viene propuesto por el análisis.
    const pie = respuestas.pie;
    if (pie?.trae === false && !(r.piesReconocidos?.length)) setRespuestaPie({ modo: "no" });
    else if (pie?.trae === true && pie.columna >= 1 && pie.fila >= 1 && r.hoja && r.recepcionLoteId) {
      setRespuestaPie({ modo: "si", columna: pie.columna, fila: String(pie.fila), ubicada: null });
      ubicarCeldaPie({ columna: pie.columna, fila: pie.fila, hoja: r.hoja, recepcion: r.recepcionLoteId, columnaInicial: r.columnaInicial ?? 0 });
    }
  };

  // Corregir lectura: en cuanto se conocen los aplicativos del cliente, se analiza el original.
  useEffect(() => {
    if (!correccion || correccionAnalizadaRef.current || aplicativos == null) return;
    correccionAnalizadaRef.current = true;
    analizar(correccion.hoja ?? undefined, { patronVersionId: correccion.patronVersionId, formatoManualId: correccion.formatoManualId });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una sola vez, al conocer los aplicativos
  }, [aplicativos]);

  /** Corregir lectura con patrón: sus columnas no sirven para este archivo; se ajustan para este cargue. */
  const ajustarColumnasPatron = () => {
    if (!spec || !analisis?.spec) return;
    reiniciarMarcaTotales();
    setTotalArchivo(null);
    // El mapeo del patrón tal cual, con su forma de reconocer los totales (la respuesta sobre el
    // total de la carga no aplica: en el editor el total se declara con «Indicarlas yo»), y con la
    // fecha de corte y la TRM que ya se respondieron.
    setSpec({ ...sinCoordenadaDeArchivo(analisis.spec), fechaCorte: spec.fechaCorte, trmCierre: spec.trmCierre });
    setDestinoAjuste("lectura");
    setDesactivarAnterior(false);
    setConfigurando(true);
    setFase("mapeo");
    // La marca de las filas de total del patrón (INDAER: la E con «Total cliente») se conserva: se
    // ubica sola la primera fila de este archivo que la trae, en vez de pedir otra vez la celda.
    const delPatron = analisis.spec;
    const filaMarca = delPatron.subtotales === "manual"
      ? filaConMarcaTotales(analisis, delPatron.primeraFilaDatos, delPatron.subtotalesColumna, delPatron.subtotalesTexto)
      : null;
    if (filaMarca != null && analisis.hoja && recepcionLoteId) {
      ubicarCeldaTotal({ columna: delPatron.subtotalesColumna ?? 0, fila: filaMarca, hoja: analisis.hoja, recepcion: recepcionLoteId, columnaInicial: analisis.columnaInicial ?? 0, conPatron: false });
    }
  };

  const colSubtotales = spec?.subtotalesColumna ?? 0;
  // «total»: la celda del total del archivo. «marca»: una de las filas de total, cuyo texto reconoce
  // a todas («Indicarlas yo» en el editor de la carga).
  const marcaTotalesCargaDe = (variante: "total" | "marca") => (
    <div className="flex flex-col gap-2">
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[10rem_auto] sm:items-end">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-[10.5px] text-ink-500">{variante === "marca" ? "Fila de Excel de un subtotal" : "Fila de Excel del total del archivo"}</span>
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={filaMarcaTotales}
            onChange={(e) => cambiarFilaMarcaTotales(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                ubicarMarcaTotales();
              }
            }}
            placeholder={variante === "marca" ? "Ej.: 14" : "Ej.: 160"}
            className="w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 tabular-nums text-[12px] text-ink-700 outline-none focus:border-blue-400"
          />
        </label>
        <button
          type="button"
          onClick={ubicarMarcaTotales}
          disabled={ubicandoCelda || colSubtotales < 1 || !filaMarcaTotales}
          className="justify-self-start rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[12px] font-semibold text-blue-800 hover:bg-blue-200 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {ubicandoCelda ? "Ubicando…" : "Ubicar celda"}
        </button>
      </div>
      <span className="text-[11px] leading-snug text-ink-500">
        {variante === "marca"
          ? "Escribe la fila de Excel de uno de los subtotales —por ejemplo, la de un «Total cliente»— y pulsa «Ubicar celda». La plataforma lee esa celda (columna y fila, como E14) y toma su texto para reconocer todos los subtotales."
          : "Escribe la fila de Excel del total del archivo, el del pie, y pulsa «Ubicar celda». La plataforma lee esa celda (columna y fila, como M160) y la compara con la suma de todo el archivo."}
      </span>
      {!marcaManualLista ? (
        <span className="text-[11px] font-semibold leading-snug text-err-700"><IconoEnTexto name="warn" />Ubica una celda con contenido antes de crear el borrador.</span>
      ) : (
        <span className="rounded-md border border-ok-500 bg-ok-100 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-ok-700">
          {direccionMarcaTotales} ubicada: «{celdaTxtVisible(valorMarcaTotalesVisible)}».
        </span>
      )}
    </div>
  );

  // «¿El archivo trae pie de página?»: con patrón y con el mapeo armado en la carga.
  const preguntaPie = analisis && spec ? (
    <PreguntaPieCarga
      reconocidos={analisis.piesReconocidos ?? []}
      respuesta={respuestaPie}
      onResponder={setRespuestaPie}
      opcionesColumna={opcionesColumnaAnalisis(analisis)}
      ubicando={ubicandoPie}
      onUbicar={ubicarPie}
      trasElTotal={trasElTotal}
    />
  ) : null;

  const botonSecundario = "rounded-md border border-ink-200 px-3 py-1.5 text-[12.5px] font-semibold text-ink-600 hover:bg-ink-50";
  const botonPrimario = "rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
  const aplicativoAnalizado = analisis?.aplicativo;
  const rutaPatrones = `/modulos/${moduloCodigo.toLowerCase()}/patrones`;
  const nombreCliente = clientes.find((c) => c.id === clienteId)?.name ?? "este cliente";
  const probarEnCarga = (fd: FormData) => {
    fd.set("clienteId", String(clienteId ?? ""));
    return probarMapeoCarga(fd);
  };

  const footer = fase === "archivo" ? (
    <>
      <button type="button" disabled={analizando} onClick={onClose} className={botonSecundario}>Cancelar</button>
      <button
        type="button"
        disabled={!tieneArchivo || clienteId == null || !eleccionLista || !periodoListo || analizando}
        onClick={() => analizar(undefined, { sinFormato: false })}
        className={botonPrimario}
      >
        {analizando ? "Preparando…" : moduloCodigo === "INV" ? "Preparar borrador" : "Analizar archivo"}
      </button>
    </>
  ) : fase === "asistencia" ? undefined : fase === "sin_patron" ? (
    <button type="button" onClick={() => setFase("archivo")} className={botonSecundario}>Atrás</button>
  ) : (
    <>
      <button type="button" onClick={() => { setConfigurando(false); setFase("archivo"); }} className={botonSecundario}>Atrás</button>
      <button type="button" disabled={leyendo || analizando} onClick={leer} className={botonPrimario}>
        {leyendo
          ? "Leyendo…"
          : correccion ? "Leer de nuevo y reemplazar el borrador" : fase === "patron" ? "Crear borrador" : "Leer y crear borrador"}
      </button>
    </>
  );

  // Corregir lectura: qué se pierde del borrador al leer de nuevo.
  const perdidas = correccion
    ? [
        correccion.ajustesManuales > 0 ? `${correccion.ajustesManuales} cambio${correccion.ajustesManuales === 1 ? "" : "s"} hecho${correccion.ajustesManuales === 1 ? "" : "s"} a mano` : null,
        correccion.comentarios > 0 ? `${correccion.comentarios} comentario${correccion.comentarios === 1 ? "" : "s"}` : null,
      ].filter((x): x is string => x != null)
    : [];

  return (
    <Modal
      open
      onClose={() => { if (!analizando) { if (fase === "asistencia") router.refresh(); onClose(); } }}
      title={correccion
        ? `Corregir lectura · ${moduloLabel.toLowerCase()}`
        : anexo ? `Agregar archivo · ${moduloLabel.toLowerCase()} ${anexo.periodo}` : `Cargar ${moduloLabel.toLowerCase()}`}
      size={fase === "asistencia" && asistenciaAmplia ? "4xl" : fase === "mapeo" || fase === "asistencia" ? "2xl" : "lg"}
      footer={footer}
    >
      {correccion && (
        <div className="mb-3 flex flex-col gap-1 rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed text-blue-800">
          <p>
            Corriges la lectura de <b className="break-words">{correccion.nombreArchivo}</b> con el original que conservó el borrador, sin volver a subirlo.
            Cambia lo que estaba mal y lee de nuevo: el borrador nuevo <b>reemplaza</b> al anterior.
          </p>
          {perdidas.length > 0 && (
            <p className="font-medium text-warn-700">
              <IconoEnTexto name="warn" />El borrador actual tiene {perdidas.join(" y ")}: se pierden al leer de nuevo.
            </p>
          )}
          {correccion.parcial && (
            <p className="text-blue-700">Este borrador se leyó antes de que existiera esta opción: revisa las respuestas de la carga, algunas hay que darlas otra vez.</p>
          )}
        </div>
      )}
      {fase === "archivo" && (
        <fieldset disabled={analizando} className="flex min-w-0 flex-col gap-3.5 text-[12.5px]">
          {rechazoArchivo && (
            <AvisoArchivoModulo aviso={rechazoArchivo} rotuloBloqueo="Bloquea la carga">
              <p className="mt-1">No se creó ningún borrador{correccion ? "" : " y el original quedó conservado en la Bitácora"}.</p>
            </AvisoArchivoModulo>
          )}
          {correccion && !anexo ? (
            <p className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[11.5px] text-ink-600">
              Cliente: <b>{correccion.clienteNombre}</b>. {analizando ? "Analizando el original…" : ""}
            </p>
          ) : anexo ? (
            <div className="rounded-md border border-navy-600 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed text-navy-800">
              <span className="font-semibold">Este archivo se AGREGARÁ al cargue existente.</span>
              <span className="ml-1">
                {anexo.clienteNombre} · período {anexo.periodo}. No se crea una versión nueva y el detalle actual se conserva;
                el archivo se suma. Cliente y período quedan fijos.
              </span>
            </div>
          ) : (
            <SelectorClienteBuscable clients={clientes} value={clienteId} onChange={elegirCliente} />
          )}

          {clienteId != null && catalogoNomina && <AvisoCatalogoCarga clienteId={clienteId} {...catalogoNomina} />}

          {clienteId != null && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-[11px] font-medium text-ink-600">
                ¿De qué aplicativo es este archivo? <span className="text-err-600">*</span>
              </legend>
              {aplicativos == null ? (
                <span className="text-[11px] text-ink-400">Consultando los aplicativos del cliente…</span>
              ) : (
                <>
                  {aplicativos.delCliente.length === 0 ? (
                    <p className="rounded-md border border-info-500 bg-info-100 px-2.5 py-1.5 text-[11px] leading-snug text-info-700">
                      El cliente no tiene aplicativo de {aplicativos.campoNombre.toLowerCase()} registrado. El que elijas se agregará a su ficha.
                    </p>
                  ) : (
                    <p className="text-[11px] text-ink-400">Aplicativos de {aplicativos.campoNombre.toLowerCase()} registrados para el cliente. Confirma el de este archivo.</p>
                  )}
                  {aplicativos.delCliente.map((a) => (
                    <label key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-700">
                      <input type="radio" name="aplicativo-archivo" checked={eleccion === String(a.id)} onChange={() => cambiarEleccion(String(a.id))} />
                      {a.nombre}{a.manual ? <span className="text-[11px] text-ink-400">(se mapea a mano)</span> : null}
                    </label>
                  ))}
                  {aplicativos.delCliente.length > 0 && (
                    <label className="flex items-center gap-2 text-[12.5px] text-ink-700">
                      <input type="radio" name="aplicativo-archivo" checked={eleccion === OTRO} onChange={() => cambiarEleccion(OTRO)} />
                      Otro aplicativo…
                    </label>
                  )}
                  {eleccion === OTRO && (
                    <div className="flex flex-col gap-1.5 sm:ml-6">
                      <select
                        value={otroElegido}
                        onChange={(e) => { reiniciarAnalisis(); setOtroElegido(e.target.value); }}
                        className="w-full min-w-0 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400"
                      >
                        <option value="">— elige el aplicativo —</option>
                        {aplicativos.catalogo
                          .filter((a) => !a.manual && !aplicativos.delCliente.some((d) => d.id === a.id))
                          .map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                        <option value={NUEVO}>Otro (escribir el nombre)…</option>
                        {aplicativos.catalogo
                          .filter((a) => a.manual && !aplicativos.delCliente.some((d) => d.id === a.id))
                          .map((a) => <option key={a.id} value={a.id}>{a.nombre} (se mapea a mano)</option>)}
                      </select>
                      {otroElegido === NUEVO && (
                        <input
                          type="text"
                          value={nombreNuevo}
                          maxLength={80}
                          onChange={(e) => setNombreNuevo(e.target.value)}
                          placeholder="Nombre del aplicativo"
                          className="w-full min-w-0 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400"
                        />
                      )}
                    </div>
                  )}
                </>
              )}
            </fieldset>
          )}

          {correccion ? (
            <p className="break-words text-[11.5px] text-ink-600">Archivo: <b>{nombreArchivo}</b> (el original del borrador).</p>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-ink-600">Archivo (Excel/CSV)</span>
              <span className="text-[11px] text-ink-500">Selecciónalo con el botón o arrástralo y suéltalo sobre este campo.</span>
              <CampoArchivo accept=".xlsx,.xlsm,.xls,.xlsb,.csv,.txt" onChange={onArchivo} nombre={nombreArchivo} claseBoton={BOTON_ARCHIVO_SUAVE} className="min-w-0 max-w-full text-[12px] text-ink-600" />
              {tieneArchivo && <span className="break-words text-[11px] text-ok-700">Listo: {nombreArchivo}</span>}
            </label>
          )}

          {!correccion && hojasArchivo && (
            <label className="flex w-full max-w-md flex-col gap-1">
              <span className="text-[11px] font-medium text-ink-600">Hoja del archivo</span>
              <span className="text-[11px] text-ink-500">
                El archivo trae {hojasArchivo.length} hojas. Si sabes en cuál están los datos, escógela y solo se lee esa; si no, el sistema la busca.
              </span>
              <select
                value={hojaCarga}
                onChange={(e) => setHojaCarga(e.target.value)}
                className="w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400"
              >
                <option value="">Que el sistema la busque</option>
                {hojasArchivo.map((h) => (
                  <option key={h.nombre} value={h.nombre}>{h.nombre}{h.oculta ? " (oculta)" : ""}</option>
                ))}
              </select>
            </label>
          )}

          {!anexo && (
            <div className="flex w-full max-w-md flex-col gap-1.5">
              <label className="flex w-full max-w-xs flex-col gap-1">
                <span className="text-[11px] font-medium text-ink-600">Período de {moduloLabel.toLowerCase()} <span className="text-err-600">*</span></span>
                <span className="text-[11px] text-ink-400">Mes de corte de la conciliación</span>
                <CampoMes required value={mes} max={mesActualColombia()} onChange={setMes} className="w-full rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-ink-700 outline-none focus:border-blue-400" />
              </label>
              {mesValido && (
                <ConfirmacionFecha
                  error={errorMes}
                  pregunta={<>Seleccionaste el período <b>{nombrePeriodo(mes)}</b> ({rangoDelPeriodo(mes)}).</>}
                  confirmada={mesConfirmado === mes}
                  confirmadaTexto={<>Período confirmado: {nombrePeriodo(mes)}.</>}
                  onConfirmar={() => setMesConfirmado(mes)}
                />
              )}
            </div>
          )}

          {prefs?.observaciones && <NotasCargaModulo notas={prefs.observaciones} />}
        </fieldset>
      )}

      {fase === "asistencia" && recepcionLoteId && analisis?.coincidencia && (
        <div className="mb-3">
          <RecuadroPatron
            aplicativo={analisis.aplicativo?.nombre}
            coincidencia={analisis.coincidencia}
            texto="La lectura del inventario parte de este patrón."
          />
        </div>
      )}
      {fase === "asistencia" && recepcionLoteId && (
        asistencia ? (
          <>
            <AsistenciaInventarioPanel
              recepcionLoteId={recepcionLoteId}
              periodo={mes}
              erpId={analisis?.aplicativo?.id}
              anexoEncabezadoId={anexo?.encabezadoId}
              resultadoInicial={asistencia}
              analisisInicial={analisis}
              roles={roles}
              onConstructorAbierto={setAsistenciaAmplia}
              onPreparado={(loteId) => {
                notifySuccess("Borrador preparado", "Revisa los datos y confirma la carga para finalizar.");
                router.push(`/modulos/inv/borradores/${loteId}`);
              }}
            />
            <p className="mt-4 text-[11px] text-ink-500">Puedes retomar este archivo desde <Link href="/modulos/inv/borradores" onClick={onClose} className="font-medium text-blue-600 hover:underline">Borradores · Lecturas por completar</Link>.</p>
          </>
        ) : (
          <div role="status" aria-live="polite" className="flex flex-col gap-2 border-l-2 border-navy-700 py-3 pl-4 text-[12px]">
            <p className="font-semibold text-ink-800">Preparando el borrador de inventarios…</p>
            <p className="leading-relaxed text-ink-500">Estamos reconociendo el formato y comprobando los registros y los totales. Si hace falta adaptar la lectura, la asistencia lo hará desde este mismo archivo.</p>
          </div>
        )
      )}

      {fase === "sin_patron" && analisis?.modo === "manual" && avisoArchivo?.nivel !== "bloquea" && (
        <div className="flex flex-col gap-3 text-[12.5px]">
          <div className="rounded-md border border-err-500 bg-err-100 px-3 py-2.5 text-[12px] leading-relaxed text-err-700">
            <p className="font-semibold">
              Este archivo no coincide con ningún formato propio de {nombreCliente} para {moduloLabel.toLowerCase()}.
            </p>
            <p className="mt-1.5">
              Solo un administrador mapea las columnas de un formato propio: debe cargar este archivo con «Formato propio» y guardar el
              formato al confirmar. Después cualquiera lo carga con ese formato. No se creó ningún borrador y el original quedó conservado.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/modulos/${moduloCodigo.toLowerCase()}/formatos-propios`} className="rounded-md border border-ink-200 px-3 py-1.5 text-[12px] font-semibold text-ink-700 hover:bg-ink-50">
              Ver formatos propios
            </Link>
          </div>
        </div>
      )}

      {fase === "sin_patron" && avisoArchivo?.nivel === "bloquea" && (
        <AvisoArchivoModulo aviso={avisoArchivo} rotuloBloqueo="Bloquea la carga">
          <p className="mt-1">No se creó ningún borrador y el original quedó conservado.</p>
        </AvisoArchivoModulo>
      )}

      {fase === "sin_patron" && analisis && analisis.modo !== "manual" && avisoArchivo?.nivel !== "bloquea" && (
        <div className="flex flex-col gap-3 text-[12.5px]">
          <div className="rounded-md border border-err-500 bg-err-100 px-3 py-2.5 text-[12px] leading-relaxed text-err-700">
            <p className="font-semibold">
              Este archivo no coincide con ningún patrón de {aplicativoAnalizado?.nombre ?? "este aplicativo"} para {moduloLabel.toLowerCase()}.
            </p>
            {analisis.sinPatron?.mejor ? (
              <p className="mt-1">
                La mejor coincidencia fue la versión {analisis.sinPatron.mejor.version} con {analisis.sinPatron.mejor.porcentaje} % (hoja «{analisis.sinPatron.mejor.hoja}»). Se necesita 80 % o más
                {analisis.sinPatron.mejor.faltantesRequeridos.length > 0 ? " y todas las columnas obligatorias" : ""}.
              </p>
            ) : (
              <p className="mt-1">
                {(analisis.sinPatron?.totalVersiones ?? 0) === 0
                  ? `Todavía no hay patrones de ${aplicativoAnalizado?.nombre ?? "este aplicativo"} para este módulo.`
                  : "Ninguna versión del patrón se parece a este archivo."}
              </p>
            )}
            {(analisis.sinPatron?.mejor?.faltantesRequeridos.length ?? 0) > 0 && (
              <p className="mt-1">Columnas obligatorias que no aparecen: {analisis.sinPatron!.mejor!.faltantesRequeridos.join(", ")}.</p>
            )}
            {(analisis.sinPatron?.mejor?.faltantes.length ?? 0) > 0 && (
              <p className="mt-1">Rótulos del patrón que no están en el archivo: {analisis.sinPatron!.mejor!.faltantes.join(", ")}.</p>
            )}
            {hojaBuscada ? (
              <p className="mt-1">
                Se buscó solo en la hoja «{hojaBuscada}», la que escogiste.
                {hojasArchivo ? " Si los datos están en otra, vuelve «Atrás» y cámbiala en «Hoja del archivo»." : ""}
              </p>
            ) : (analisis.hojas?.length ?? 0) > 1 && (
              <p className="mt-1">
                Se buscó en todas las hojas visibles del archivo.
                {hojasArchivo ? " Si sabes en cuál están los datos, vuelve «Atrás» y escógela en «Hoja del archivo»." : ""}
              </p>
            )}
            <p className="mt-1.5">
              {puedeAdministrarPatrones
                ? "Crea el patrón para este formato en «Patrones» (con «Crear patrón» este archivo queda de muestra); después vuelve a cargar el archivo. "
                : "Un administrador debe crear el patrón para este formato en «Patrones»; después vuelve a cargar el archivo. "}
              No se creó ningún borrador y el original quedó conservado.
            </p>
          </div>
          {avisoArchivo && <AvisoArchivoModulo aviso={avisoArchivo} rotuloBloqueo="Bloquea la carga" />}
          {analisis.advertenciaFormato && (
            <p className="rounded-md border border-err-200 bg-err-50 px-3 py-2 text-[11.5px] font-medium leading-relaxed text-err-700">{analisis.advertenciaFormato}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Link href={rutaPatrones} className="rounded-md border border-ink-200 px-3 py-1.5 text-[12px] font-semibold text-ink-700 hover:bg-ink-50">
              Ver patrones de archivo
            </Link>
            {puedeAdministrarPatrones && aplicativoAnalizado && (
              <Link
                href={`${rutaPatrones}/nueva?erp=${aplicativoAnalizado.id}${recepcionLoteId ? `&recepcion=${recepcionLoteId}` : ""}`}
                className="rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600"
              >
                Crear patrón
              </Link>
            )}
          </div>
        </div>
      )}

      {fase === "patron" && analisis?.coincidencia && spec && (
        <div className="flex flex-col gap-3 text-[12.5px]">
          {prefs?.observaciones && <NotasCargaModulo notas={prefs.observaciones} />}
          <RecuadroPatron
            aplicativo={aplicativoAnalizado?.nombre}
            coincidencia={analisis.coincidencia}
            texto="El archivo se leerá con este patrón, sin configurar columnas."
            totales={!analisis.versionesCoincidentes && leePorPatron ? totalesOpciones : undefined}
          />
          {!analisis.versionesCoincidentes && leePorPatron && (
            <NotaTotalesVersion estado={totalesOpciones} filasArchivo={analisis.totalFilas} unica />
          )}
          {analisis.versionesCoincidentes && (
            <ElegirVersionPatron
              opciones={analisis.versionesCoincidentes}
              elegida={analisis.coincidencia.versionId}
              ocupado={analizando || leyendo}
              totales={totalesOpciones}
              filasArchivo={analisis.totalFilas}
              onElegir={(v) => {
                if (v.versionId !== analisis.coincidencia?.versionId) analizar(undefined, { patronVersionId: v.versionId, conservarRespuestas: true });
              }}
            />
          )}
          {correccion && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink-200 bg-white px-3 py-2 text-[11.5px] leading-relaxed text-ink-600">
              <span className="min-w-0 flex-1">
                {puedeAdministrarPatrones
                  ? "¿Las columnas del patrón están mal para este archivo? Ajústalas; al leer de nuevo eliges si el ajuste vale solo para este cargue, si crea una versión nueva del patrón o, si la versión está pendiente, si la modifica."
                  : "¿Las columnas del patrón están mal para este archivo? Ajústalas solo para este cargue: el patrón no cambia. Si el formato del aplicativo cambió, un administrador debe crear una versión nueva del patrón."}
              </span>
              <button type="button" onClick={ajustarColumnasPatron} className="shrink-0 rounded-md border border-navy-200 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-navy-700 hover:bg-blue-50">
                Ajustar las columnas
              </button>
            </div>
          )}
          {analisis.coincidencia.advertencias.length > 0 && (
            <ul className="list-disc rounded-md border border-info-500 bg-info-100 py-2 pl-7 pr-3 text-[11.5px] leading-relaxed text-info-700">
              {analisis.coincidencia.advertencias.map((a) => <li key={a}>{a}</li>)}
            </ul>
          )}
          {/* El patrón se aplica sin mostrar el mapeo: si dos importes que se suman leen la misma
              columna, aquí es donde se ve que el valor quedará duplicado. */}
          <AvisosColumnaDoble
            avisos={avisosColumnaDobleAnalisis(analisis, spec, roles, rolValor)}
            consejo="Pide a un administrador que corrija el mapeo del patrón antes de cargar."
          />
          {(() => {
            // Ingresos: el patrón lee el valor de una columna (o fórmula) de «total» que el
            // administrador confirmó sin IVA al crearlo. Aquí solo se informa; no se pregunta.
            if (!confirmarValorSinImpuestos) return null;
            const { rotulo, confirmado } = confirmacionValor({ valor: rolValor, confirmarValorSinImpuestos }, spec, analisis.encabezado ?? []);
            if (!rotulo) return null;
            return (
              <p className={`rounded-md border px-3 py-2 text-[11.5px] leading-relaxed ${confirmado ? "border-info-500 bg-info-100 text-info-700" : "border-err-300 bg-err-100 text-err-700"}`}>
                {confirmado
                  ? <>El patrón lee el valor de <b>«{rotulo}»</b>; el administrador confirmó que excluye el IVA.</>
                  : <>El patrón lee el valor de <b>«{rotulo}»</b> y nadie confirmó que excluya el IVA: la carga se detendrá. Pide a un administrador que lo confirme en el patrón.</>}
              </p>
            );
          })()}
          {analisis.advertenciaHojas && (
            <p className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[11.5px] leading-relaxed text-info-700">{analisis.advertenciaHojas}</p>
          )}
          {(analisis.hojas?.length ?? 0) > 1 && (
            <label className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="shrink-0 text-[11px] font-medium text-ink-600">Hoja</span>
              <select value={spec.hoja} onChange={(e) => analizar(e.target.value)} className="min-w-0 max-w-full rounded-md border border-ink-200 bg-white px-2 py-1.5 text-ink-700 outline-none focus:border-blue-400">
                {analisis.hojas?.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
          )}
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[11.5px] text-ink-600 sm:grid-cols-[auto_1fr]">
            <dt className="font-medium text-ink-700">Hoja</dt>
            <dd className="min-w-0 break-words">«{spec.hoja}» · encabezado en la fila {filaExcelDe(analisis.filasExcel, spec.filaEncabezado)} · datos desde la fila {filaExcelDe(analisis.filasExcel, spec.primeraFilaDatos)} · {analisis.totalFilas} filas</dd>
            <dt className="font-medium text-ink-700">Columnas</dt>
            <dd className="min-w-0 break-words">{resumenMapeo(conExcluidosDeCarga(respuestaCentro === "no" ? sinCentro(spec) : spec, excluirCodigos), roles, clasificadorRol, analisis.columnaInicial ?? 0) || "—"}</dd>
            {conNivelCartera && (() => {
              const { tipo, declarado } = tipoFormatoCartera(spec);
              return (
                <>
                  <dt className="font-medium text-ink-700">Formato</dt>
                  <dd className="min-w-0 break-words">
                    {INFO_TIPO_FORMATO[tipo].etiqueta}
                    {declarado ? "" : " (deducido: el patrón no lo declara)"} · se validará{" "}
                    {INFO_TIPO_FORMATO[tipo].controles.join(" y ").toLowerCase()}
                  </dd>
                </>
              );
            })()}
          </dl>
          {analisis.periodosDetectados && analisis.periodosDetectados.length > 0 && (
            <p className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-[11.5px] leading-relaxed text-blue-800">
              <b>Períodos en el archivo:</b>{" "}
              {analisis.periodosDetectados.map((p) => `${p.periodo} (${p.filas.toLocaleString("es-CO")} filas)`).join(" · ")}.
              {analisis.periodosDetectados.length > 1 && ` Entran las filas de ${mes.slice(0, 4)} hasta ${mes}; las posteriores y las de años anteriores quedan fuera (se concilia contra el saldo final del balance a ese corte).`}
            </p>
          )}
          {preguntaContenido}
          {preguntaContenidoActivos}
          {preguntaDestinoCarga}
          {confirmarClasificador && clasificadorPatron && (
            <ConfirmarClasificadorCarga
              analisis={analisis}
              spec={spec}
              setSpec={setSpec}
              clasificadorRol={clasificadorRol}
              etiqueta={etiquetaClasificador}
              patron={clasificadorPatron}
              confirmado={clasificadorConfirmado}
              onConfirmar={setClasificadorConfirmado}
            />
          )}
          {confirmarAgrupador && colCentro >= 1 && (
            <ConfirmarCentroCarga
              analisis={analisis}
              columna={colCentro}
              respuesta={respuestaCentro}
              onResponder={responderCentro}
            />
          )}
          {conCodigosExcluidos && (
            <ConfirmarCodigosExcluidosCarga analisis={analisis} spec={spec} respuesta={excluirCodigos} onResponder={setExcluirCodigos} />
          )}
          {preguntaAgruparPor}
          {avisaCuentaArchivo && (spec.columnas[ROL_CUENTA] ?? 0) >= 1 && (
            <AvisoCuentaArchivo analisis={analisis} columna={spec.columnas[ROL_CUENTA] ?? 0} />
          )}
          {conNivelCartera && (
            <CamposCargueCartera
              spec={spec}
              setSpec={setSpec}
              fechaCorteSugerida={fechaCorteSugerida}
              corteConfirmado={corteConfirmado}
              onConfirmarCorte={setCorteConfirmado}
            />
          )}
          {confirmarTotal ? (
            <div className="flex flex-col gap-2 rounded-md border border-blue-300 bg-blue-100 px-3 py-2.5">
              <span className="text-[11px] font-medium text-ink-600">
                ¿El archivo trae el total del archivo? <span className="text-err-600">*</span>
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-700" role="radiogroup" aria-label="¿El archivo trae el total del archivo?">
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name="total-archivo" checked={totalArchivo === "si"} onChange={() => responderTotal("si")} />
                  Sí, confirmo su ubicación
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="radio" name="total-archivo" checked={totalArchivo === "no"} onChange={() => responderTotal("no")} />
                  No trae total
                </label>
              </div>
              {totalArchivo !== "si" && totalRotuladoSumado && (
                <Alerta
                  nivel="accion"
                  rotulo="Revisar"
                  titulo={`La fila ${totalRotuladoSumado.filaNum} dice «${totalRotuladoSumado.texto}»`}
                  accion={
                    <button
                      type="button"
                      onClick={() => ubicarTotalRotulado(totalRotuladoSumado)}
                      disabled={ubicandoCelda}
                      className="rounded-md border border-warn-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-warn-700 shadow-sm hover:bg-warn-50 disabled:opacity-60"
                    >
                      {ubicandoCelda ? "Ubicando…" : `Ubicar el total en ${totalRotuladoSumado.celda}`}
                    </button>
                  }
                >
                  La versión del patrón dice que el archivo no trae totales y esa fila no se aparta por negrita: se sumaría como un renglón más y el total del archivo quedaría doble. Ubícala como el total del archivo.
                  {puedeAdministrarPatrones && " Para los próximos archivos, cambia en el patrón «¿El archivo trae subtotales o un total al pie?» a «Solo las que dicen «Total»»."}
                </Alerta>
              )}
              {totalArchivo === "si" && (
                <>
                  <label className="flex min-w-0 flex-col gap-1 sm:max-w-xs">
                    <span className="text-[10.5px] text-ink-500">Columna del total del archivo</span>
                    <select
                      aria-label="Columna del total del archivo"
                      value={colSubtotales}
                      onChange={(e) => cambiarColumnaTotal(Number(e.target.value))}
                      className="w-full min-w-0 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 outline-none focus:border-blue-400"
                    >
                      {colSubtotales < 1 && <option value={0}>— elige la columna —</option>}
                      {opcionesColumnaAnalisis(analisis).map((o) => <option key={o.index1} value={o.index1}>{o.label}</option>)}
                    </select>
                  </label>
                  {marcaTotalesCargaDe("total")}
                </>
              )}
              {totalArchivo === "no" && (
                <span className="text-[11px] leading-snug text-ink-500">
                  {spec.subtotales === "nunca"
                    ? "El borrador no tendrá control del total del archivo."
                    : "No se fija ninguna celda. Si el archivo trae una fila que se reconoce como total (por ejemplo «TOTAL GENERAL»), el borrador igual compara contra ella y avisa cuál es. Los subtotales y las filas rotuladas «Total» no se suman al detalle."}
                </span>
              )}
              <span className="text-[11px] leading-snug text-ink-500">Vale solo para este cargue: el patrón del aplicativo no se modifica.</span>
            </div>
          ) : spec.subtotales === "manual" && (
            <div className="flex flex-col gap-2 rounded-md border border-ink-200 bg-white px-3 py-2.5">
              <span className="text-[11px] font-medium text-ink-600">
                Fila de un subtotal <span className="text-err-600">*</span> · el patrón los marca en la columna {letraColumnaModulo(colSubtotales + (analisis.columnaInicial ?? 0))}
                {spec.subtotalesTexto ? ` con «${spec.subtotalesTexto}»` : ""}
              </span>
              {marcaTotalesCargaDe("marca")}
            </div>
          )}
          {preguntaPie}
        </div>
      )}

      {fase === "mapeo" && analisis && spec && (
        <div className="flex flex-col gap-3 text-[12.5px]">
          {prefs?.observaciones && <NotasCargaModulo notas={prefs.observaciones} />}
          {configurando ? (
            <p className="rounded-md border border-blue-300 bg-blue-50 px-3 py-1.5 text-[11.5px] leading-relaxed text-blue-800">
              Ajustas las columnas del patrón {aplicativoAnalizado?.nombre ?? ""}{analisis.coincidencia ? ` v${analisis.coincidencia.version}` : ""}: indica qué es
              cada columna y prueba el mapeo.{puedeAdministrarPatrones ? " Al final eliges qué hacer con el ajuste." : " Vale solo para este cargue: el patrón no cambia."}
            </p>
          ) : (
            <>
              <AvisoFormatoPropio
                formato={analisis.formatoManual ?? null}
                cliente={nombreCliente}
                sinFormato={sinFormatoManual}
                puedeMapear={puedeAdministrarPatrones}
                ocupado={analizando}
                onNoUsar={() => analizar(spec.hoja, { sinFormato: true })}
                onUsar={() => analizar(undefined, { sinFormato: false })}
              />
              {analisis.formatosCoincidentes && !sinFormatoManual && (
                <ElegirFormatoPropio
                  opciones={analisis.formatosCoincidentes}
                  elegido={analisis.formatoManual?.id ?? null}
                  cliente={nombreCliente}
                  ocupado={analizando || leyendo}
                  totales={totalesOpciones}
                  filasArchivo={analisis.totalFilas}
                  onElegir={(f) => {
                    if (f.id !== analisis.formatoManual?.id) analizar(undefined, { sinFormato: false, formatoManualId: f.id, conservarRespuestas: true });
                  }}
                />
              )}
            </>
          )}
          {preguntaContenido}
          {preguntaContenidoActivos}
          {preguntaDestinoCarga}
          {avisoArchivo && (avisoPorAtender || avisoArchivo.motivo !== "sin_documento") && (
            <AvisoArchivoModulo
              aviso={avisoArchivo}
              rotuloBloqueo="Bloquea la carga"
              confirmado={avisoArchivo.motivo === "asiento" && !avisoPorAtender}
              onConfirmar={(si) => setSpec((s) => (s ? { ...s, asientoConfirmado: si || undefined } : s))}
            />
          )}
          <EditorMapeoModulo
            moduloCodigo={moduloCodigo}
            analisis={analisis}
            spec={spec}
            setSpec={setSpec}
            roles={roles}
            clasificadorRol={clasificadorRol}
            rolValor={rolValor}
            confirmarValorSinImpuestos={confirmarValorSinImpuestos}
            cuentaEnClasificador={cuentaEnClasificador}
            conNivelCartera={conNivelCartera}
            modo="carga"
            onCambiarHoja={(hoja) => analizar(hoja)}
            fechaCorteSugerida={fechaCorteSugerida}
            corteConfirmado={corteConfirmado}
            onConfirmarCorte={setCorteConfirmado}
            onCambioMarcaTotales={reiniciarMarcaTotales}
            marcaTotalesCarga={marcaTotalesCargaDe("marca")}
            exigirTipoFormato={configurando}
            mapeoBloqueado={analisis.modo === "manual" && !puedeAdministrarPatrones}
            revisionCampos={revisionCampos?.recepcionLoteId === recepcionLoteId ? revisionCampos : null}
          />
          {/* Nómina: el mismo aviso que con patrón, sobre la columna de la cuenta que quedó en el mapeo. */}
          {avisaCuentaArchivo && (spec.columnas[ROL_CUENTA] ?? 0) >= 1 && (
            <AvisoCuentaArchivo analisis={analisis} columna={spec.columnas[ROL_CUENTA] ?? 0} conPatron={false} />
          )}
          {/* Nómina: la misma pregunta que con patrón, sobre la columna del centro que quedó en el mapeo. */}
          {confirmarAgrupador && colCentro >= 1 && (
            <ConfirmarCentroCarga
              analisis={analisis}
              columna={colCentro}
              respuesta={respuestaCentro}
              onResponder={responderCentro}
              conPatron={false}
            />
          )}
          {preguntaAgruparPor}
          {preguntaPie}
          {configurando && correccion && puedeAdministrarPatrones && analisis.modo === "patron" && analisis.coincidencia && (
            <DestinoAjustePatron
              aplicativo={aplicativoAnalizado?.nombre ?? "el aplicativo"}
              version={analisis.coincidencia.version}
              estado={analisis.coincidencia.estado}
              cliente={nombreCliente}
              valor={destinoAjuste}
              onCambiar={setDestinoAjuste}
              desactivarAnterior={desactivarAnterior}
              onDesactivarAnterior={setDesactivarAnterior}
              ocupado={leyendo || analizando}
            />
          )}
          {(configurando || correccion) && (
            <PruebaMapeoPatron
              key={`${recepcionLoteId ?? ""}:${spec.hoja}`}
              moduloCodigo={moduloCodigo}
              clasificadorEtiqueta={etiquetaClasificador}
              spec={spec}
              fuente={() => (recepcionLoteId ? { tipo: "original", recepcionLoteId } : null)}
              puedeProbar={recepcionLoteId != null}
              accion={probarEnCarga}
              onRevision={(revision) => setRevisionCampos({ ...revision, recepcionLoteId })}
              respuestas={camposRespuestasCarga}
            />
          )}
        </div>
      )}
    </Modal>
  );
}
