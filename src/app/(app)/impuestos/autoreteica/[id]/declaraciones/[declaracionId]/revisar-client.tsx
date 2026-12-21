"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { LeyendaAlertas } from "@/components/leyenda-alertas";
import { Modal } from "@/components/modal";
import { SelectBuscable } from "@/components/select-buscable";
import { Card, CardHeader, Chip } from "@/components/ui";
import {
  confirmarDeclaracionIca,
  descartarDeclaracionIca,
  guardarRevisionDeclaracionIca,
  pasarDeclaracionIcaAMunicipio,
  reabrirDeclaracionIca,
  releerDeclaracionIcaConModeloCapaz,
} from "@/app/actions/autoreteica-cargues";
import { hrefMunicipiosIca } from "@/app/(app)/config/municipios-ica/tabs";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import type { NivelAlerta } from "@/lib/alertas/nivel";
import {
  MAX_FUENTES_BASE_ICA,
  baseDeRenglonIca,
  candidatosBaseIca,
  leerTarifaPorMilIca,
  nombreRenglonBaseIca,
  tarifaRaraIca,
  TARIFA_USUAL_POR_MIL_ICA,
  textoFactorIca,
  textoTarifaIca,
  valorRenglonBaseIca,
  type BaseCalculadaIca,
} from "@/lib/impuestos/autoreteica/base-calculada";
import {
  CAMPO_RETEICA_ICA,
  esCampoRevisionIca,
  CAMPOS_AUXILIARES_ICA,
  CAMPOS_DINERO_ICA,
  CAMPOS_ICA_EN_USO,
  campoPausadoIca,
  definicionCampoIca,
  esCampoSancionIca,
  esClasificacionIca,
  etiquetaCortaCampoIca,
  numeroCampoIca,
  nombreClasificacionIca,
  type CampoSancionIca,
  type ClaveCampoRevisionIca,
} from "@/lib/impuestos/autoreteica/campos";
import {
  MAX_CUAL_SANCION_ICA,
  NOMBRE_TIPO_SANCION_ICA,
  TIPOS_SANCION_ICA,
  textoTipoSancionIca,
  tipoSancionCompletoIca,
  type TipoSancionElegidaIca,
  type TipoSancionIca,
} from "@/lib/impuestos/autoreteica/sanciones";
import { dvDistintaIca } from "@/lib/impuestos/autoreteica/controles";
import { etiquetaOrigenCampoIca, sinClasificarAManoIca } from "@/lib/impuestos/autoreteica/homologacion";
import type { OrigenCampoIca } from "@/lib/impuestos/autoreteica/lectura";
import { etiquetaMesFinal, mesesFinalesValidos, nombreMes, PERIODICIDADES_ICA, type PeriodicidadIca } from "@/lib/impuestos/autoreteica/municipios";
import { convertirImporte, formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";
import { ETIQUETA_CLASE_ICA, type ResultadoConfirmacionIca, type RevisionIcaVista } from "@/lib/impuestos/autoreteica/pantalla";
import {
  aplicarCambiosRevisionIca,
  CAMPOS_AUSENTABLES_ICA,
  cambiosDeEstadoIca,
  camposFaltantesIca,
  controlesDeConfirmadaIca,
  controlesRevisionIca,
  impidenConfirmarIca,
  LARGO_EXPLICACION_SUMA_ICA,
  marcarFaltantesComoAusentesIca,
  nivelAlertaControlIca,
  resumenCamposIca,
  textoSumaIca,
  type CambiosRevisionIca,
  type CampoResumenIca,
  type EstadoRevisionIca,
  type PropuestaRenglonIca,
} from "@/lib/impuestos/autoreteica/revision";
import type { SumaIca } from "@/lib/impuestos/autoreteica/controles";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const BOTON_PELIGRO = "inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-err-400 disabled:opacity-60";
const CLASE_CAMPO = "h-8 w-full rounded-md border border-ink-200 bg-white px-2 text-[12.5px] text-ink-700 outline-none focus:border-blue-400 disabled:bg-ink-50 disabled:text-ink-500";
const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500";

type Cabecera = CambiosRevisionIca["cabecera"];
/** Lo que el usuario ya contestó a las preguntas de la confirmación. */
type Respuestas = { conflictos?: "actualizar" | "solo_documento"; relacion?: "correccion" | "establecimiento"; establecimiento?: string };

const pesos = (v: string | number | null) => (v == null ? "—" : `$ ${formatoPesosIca(Number(v))}`);
/** Cuánto se espera después del último cambio para guardar solo. */
const PAUSA_GUARDADO_MS = 2000;
const horaCorta = (d: Date) => d.toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" });

const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export default function RevisarDeclaracionIcaClient({
  revision,
  puedeCargar,
  puedeEditar,
  puedeEliminar,
  modeloCapaz,
}: {
  revision: RevisionIcaVista;
  puedeCargar: boolean;
  puedeEditar: boolean;
  puedeEliminar: boolean;
  /** El modelo de «Leer de nuevo con el modelo capaz». */
  modeloCapaz: string;
}) {
  const router = useRouter();
  const porConfirmar = revision.estadoDeclaracion === "por_confirmar";
  const editable = porConfirmar && puedeCargar;
  const base = revision.estado;
  const inicial = useMemo(() => cambiosDeEstadoIca(base), [base]);
  const [cambios, setCambios] = useState<CambiosRevisionIca>(inicial);
  const propuestas = revision.propuestas;
  const aplicado = useMemo(() => aplicarCambiosRevisionIca(base, cambios, propuestas), [base, cambios, propuestas]);
  const estado: EstadoRevisionIca = aplicado.ok ? aplicado.estado : base;
  const confirmada = revision.estadoDeclaracion === "confirmado";
  const { controles, suma } = useMemo(() => {
    const r = controlesRevisionIca(estado, revision.contexto);
    return confirmada ? { ...r, controles: controlesDeConfirmadaIca(r.controles) } : r;
  }, [estado, revision.contexto, confirmada]);
  const bloqueos = impidenConfirmarIca(controles);
  const vencimiento = estado.cabecera.mesFinal != null ? (revision.contexto.vencimientos[estado.cabecera.mesFinal] ?? null) : null;
  const resumen = useMemo(() => resumenCamposIca(estado, vencimiento, { confirmada }), [estado, vencimiento, confirmada]);

  const [enviando, setEnviando] = useState<null | "confirmar">(null);
  const [pregunta, setPregunta] = useState<{ r: ResultadoConfirmacionIca; respuestas: Respuestas } | null>(null);
  const [pasando, setPasando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [reabriendo, setReabriendo] = useState(false);
  const [releyendo, setReleyendo] = useState(false);

  // Guardado automático: unos segundos después del último cambio (los que no son válidos no se
  // aplican, así que lo que hay en pantalla siempre se puede guardar). Uno a la vez; no recarga la
  // página, para no mover lo que se está escribiendo.
  const json = JSON.stringify(cambios);
  const [guardadoJson, setGuardadoJson] = useState(() => JSON.stringify(inicial));
  const [fase, setFase] = useState<"listo" | "guardando" | "error">("listo");
  const [guardadoEn, setGuardadoEn] = useState<Date | null>(null);
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null);
  const sinGuardar = editable && json !== guardadoJson;
  const pausado = enviando != null || pasando || descartando || releyendo;
  const actual = useRef(json);
  const ultimoGuardado = useRef(guardadoJson);
  const enVuelo = useRef<Promise<boolean> | null>(null);
  const conError = useRef(false);
  const terminada = useRef(false);
  const pausadoRef = useRef(pausado);
  useEffect(() => {
    actual.current = json;
    pausadoRef.current = pausado;
  });

  /** Guarda lo que hay en pantalla si cambió desde lo último guardado; espera al que esté en curso. */
  const guardarAhora = useCallback(async (): Promise<boolean> => {
    while (enVuelo.current) await enVuelo.current;
    const enPantalla = actual.current;
    if (enPantalla === ultimoGuardado.current) return true;
    const vuelo = (async () => {
      setFase("guardando");
      let mensaje: string;
      try {
        const fd = new FormData();
        fd.set("cargueId", String(revision.cargueId));
        fd.set("id", String(revision.id));
        fd.set("cambios", enPantalla);
        const r = await guardarRevisionDeclaracionIca({}, fd);
        if (r.ok) {
          ultimoGuardado.current = enPantalla;
          conError.current = false;
          setGuardadoJson(enPantalla);
          setGuardadoEn(new Date());
          setErrorGuardado(null);
          setFase("listo");
          return true;
        }
        mensaje = r.message ?? "No se pudo guardar.";
      } catch {
        mensaje = "No se pudo guardar: revisa la conexión.";
      }
      // El aviso sale una vez; mientras siga fallando, lo dice el encabezado.
      if (!conError.current) notifyError(`${mensaje} Lo que cambiaste sigue en pantalla.`);
      conError.current = true;
      setErrorGuardado(mensaje);
      setFase("error");
      return false;
    })();
    enVuelo.current = vuelo;
    try {
      return await vuelo;
    } finally {
      if (enVuelo.current === vuelo) enVuelo.current = null;
    }
  }, [revision.cargueId, revision.id]);

  // Cada cambio reinicia la espera. Tras un error no se reintenta solo hasta el siguiente cambio
  // (o «Reintentar»), para no repetir el mismo error cada dos segundos.
  useEffect(() => {
    if (!sinGuardar || pausado) return;
    const t = setTimeout(() => void guardarAhora(), PAUSA_GUARDADO_MS);
    return () => clearTimeout(t);
  }, [json, sinGuardar, pausado, guardarAhora]);

  // Al salir de la página (un enlace de la aplicación) con algo por guardar, se guarda ya.
  useEffect(
    () => () => {
      if (!terminada.current && !pausadoRef.current && actual.current !== ultimoGuardado.current) void guardarAhora();
    },
    [guardarAhora],
  );

  // Cerrar o recargar la pestaña con algo por guardar: el diálogo del navegador.
  const porGuardar = sinGuardar || fase === "guardando";
  useEffect(() => {
    if (!porGuardar) return;
    const alCerrar = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", alCerrar);
    return () => window.removeEventListener("beforeunload", alCerrar);
  }, [porGuardar]);

  /** Aplica un cambio solo si es válido (lo que no lo es, se dice y no se aplica). */
  const cambiar = (f: (c: CambiosRevisionIca) => CambiosRevisionIca): boolean => {
    const nuevos = f(cambios);
    const r = aplicarCambiosRevisionIca(base, nuevos, propuestas);
    if (!r.ok) {
      notifyError(r.message);
      return false;
    }
    // Un «No viene» de un campo que ya tiene valor deja de contar, y con él el cálculo de la base.
    setCambios({ ...nuevos, ausentes: r.estado.ausentes, baseCalculada: r.estado.baseCalculada });
    return true;
  };
  const setCabecera = <K extends keyof Cabecera>(k: K, v: Cabecera[K]) => cambiar((c) => ({ ...c, cabecera: { ...c.cabecera, [k]: v } }));

  const datos = (extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("cargueId", String(revision.cargueId));
    fd.set("id", String(revision.id));
    fd.set("cambios", JSON.stringify(cambios));
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  async function confirmar(respuestas: Respuestas) {
    setEnviando("confirmar");
    // Confirmar lleva lo que hay en pantalla; solo se espera a que termine el guardado en curso.
    while (enVuelo.current) await enVuelo.current;
    let r: ResultadoConfirmacionIca;
    try {
      r = await confirmarDeclaracionIca({}, datos({ conflictos: respuestas.conflictos ?? "", relacion: respuestas.relacion ?? "", establecimiento: respuestas.establecimiento ?? "" }));
    } catch {
      r = { ok: false, message: "No se pudo confirmar. Vuelve a intentarlo." };
    }
    setEnviando(null);
    if (r.ok) {
      terminada.current = true;
      setPregunta(null);
      notifySuccess(r.message ?? "Declaración confirmada.");
      router.push(`/impuestos/autoreteica/${revision.cargueId}`);
      router.refresh();
      return;
    }
    if (r.pideRelacion?.length || r.conflictos?.length) {
      setPregunta({ r, respuestas });
      return;
    }
    notifyError(r.message ?? "No se pudo confirmar.");
  }

  const nBloqueos = bloqueos.length;
  const puedeDescartar = (porConfirmar && puedeCargar) || (confirmada && puedeEliminar);
  // Reabre quien puede descartar una confirmada.
  const puedeReabrir = confirmada && puedeEliminar;
  const municipioErrado = controles.some((c) => c.clave === "municipio");
  // Releer con el mismo modelo daría lo mismo (la lectura es determinista); sin original no hay qué leer.
  const yaCapaz = revision.modeloLectura === modeloCapaz;
  const motivoSinReleer = yaCapaz
    ? `Ya se leyó con el modelo capaz (${modeloCapaz}): leerla otra vez daría lo mismo`
    : !revision.tieneOriginal
      ? "No se guardó el original: descártala y vuelve a cargar el archivo"
      : null;
  // Lo propuesto por la última confirmada (sin decidir) vuelve a proponerse al leer de nuevo: no se pierde.
  const conCambiosAMano =
    revision.corregidoAMano != null ||
    estado.ausentes.some((a) => !estado.ausentesPropuestos.includes(a)) ||
    (estado.baseCalculada != null && !estado.baseCalculadaPropuesta) ||
    estado.explicacionSuma != null ||
    Object.keys(estado.cabecera.tiposSancion).length > 0 ||
    estado.renglones.some((x) => x.origenCampo === "usuario");
  const conVistaPrevia = revision.tieneOriginal && revision.tipoArchivo === "imagen";

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3 text-[12.5px]">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <EstadoDeclaracion revision={revision} />
              <span className="text-ink-600">
                {revision.municipio} <span className="text-ink-400">({revision.departamento})</span>
              </span>
            </div>
            <span className="text-[11.5px] text-ink-500">
              Cargada por {revision.cargadoPor ?? "—"} el {fechaHora(revision.creadoEn)} · leída con {revision.modeloLectura}
              {revision.confirmadoEn ? ` · confirmada por ${revision.confirmadoPor ?? "—"} el ${fechaHora(revision.confirmadoEn)}` : ""}
              {revision.descartadoEn ? ` · descartada por ${revision.descartadoPor ?? "—"} el ${fechaHora(revision.descartadoEn)}` : ""}
            </span>
            {revision.reabiertaEn && (
              <span className="text-[11.5px] text-ink-500">
                Reabierta por {revision.reabiertaPor ?? "—"} el {fechaHora(revision.reabiertaEn)}
                {revision.motivoReapertura ? <> · motivo: <span className="text-ink-700">{revision.motivoReapertura}</span></> : null}
                {porConfirmar ? " · corrígela y vuelve a confirmarla" : ""}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <IndicadorGuardado fase={fase} sinGuardar={sinGuardar} guardadoEn={guardadoEn} error={errorGuardado} onReintentar={() => void guardarAhora()} />
            )}
            {editable && revision.municipiosParaPasar.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  // Lo que se cambió se guarda antes de pasarla.
                  await guardarAhora();
                  setPasando(true);
                }}
                disabled={enviando != null}
                className={BOTON_SECUNDARIO}
              >
                <Icon name="building" size={12} /> Pasar a otro municipio
              </button>
            )}
            {editable && (
              <button
                type="button"
                onClick={async () => {
                  // Lo pendiente se guarda antes, para que al recargar no quede nada por guardar.
                  await guardarAhora();
                  setReleyendo(true);
                }}
                disabled={enviando != null || motivoSinReleer != null}
                className={BOTON_SECUNDARIO}
                title={motivoSinReleer ?? `Vuelve a leer el original con ${modeloCapaz}`}
              >
                <Icon name="ai" size={12} /> Leer de nuevo con el modelo capaz
              </button>
            )}
            {puedeReabrir && (
              <button type="button" onClick={() => setReabriendo(true)} className={BOTON_SECUNDARIO}>
                <Icon name="edit" size={12} /> Reabrir
              </button>
            )}
            {puedeDescartar && (
              <button type="button" onClick={() => setDescartando(true)} disabled={enviando != null} className={BOTON_SECUNDARIO}>
                <Icon name="trash" size={12} /> Descartar
              </button>
            )}
            {editable && (
              <button
                type="button"
                onClick={() => confirmar({})}
                disabled={enviando != null || nBloqueos > 0}
                className={BOTON_PRIMARIO}
                title={nBloqueos > 0 ? "Resuelve primero lo que impide confirmar" : undefined}
              >
                {enviando === "confirmar" ? <EstadoProcesando>Confirmando</EstadoProcesando> : <><Icon name="file-check" size={13} /> Confirmar</>}
              </button>
            )}
          </div>
        </div>
      </Card>

      <LeyendaAlertas />

      {/* Solo la imagen se ve dentro de la página: con ella, el original va a la izquierda y fijo. Un PDF
          se abre en una ventana aparte, así que su tarjeta va arriba y lo demás usa todo el ancho. */}
      <div className={`grid gap-4 ${conVistaPrevia ? "xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : ""}`}>
        <div className={conVistaPrevia ? "xl:sticky xl:top-4 xl:self-start" : ""}>
          <PanelOriginal revision={revision} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Controles controles={controles} sumaTexto={textoSumaIca(suma)} porConfirmar={porConfirmar} revision={revision} />
          {suma && !suma.cuadra && (porConfirmar || estado.explicacionSuma) && (
            <ExplicacionSuma
              suma={suma}
              valor={editable ? (cambios.explicacionSuma ?? "") : (estado.explicacionSuma ?? "")}
              editable={editable}
              onCambiar={(v) => cambiar((c) => ({ ...c, explicacionSuma: v }))}
            />
          )}
          {editable && municipioErrado && revision.municipiosParaPasar.length > 0 && (
            <Alerta
              nivel="bloquea"
              rotulo="Corrige el municipio"
              titulo={`El documento no parece de ${revision.municipio}`}
              accion={<button type="button" onClick={() => setPasando(true)} className={BOTON_SECUNDARIO}>Pasar al municipio correcto</button>}
            >
              Pásalo al municipio que lo expide: si no está en el cargue ni en la configuración del cliente, se agrega a los dos.
            </Alerta>
          )}
          {/* Los id son los destinos de «Ir a …» en los controles. */}
          <div id="ica-cabecera" className="scroll-mt-20">
            <CabeceraRevision revision={revision} estado={estado} cambios={cambios} editable={editable} puedeEditar={puedeEditar} setCabecera={setCabecera} cambiar={cambiar} />
          </div>
          <div id="ica-campos" className="scroll-mt-20">
            <CamposResumen resumen={resumen} estado={estado} cambios={cambios} editable={editable} puedeEditar={puedeEditar} cambiar={cambiar} confirmada={confirmada} municipio={revision.municipio} />
          </div>
          <div id="ica-renglones" className="scroll-mt-20">
            <TablaRenglones estado={estado} propuestas={propuestas} cambios={cambios} editable={editable} puedeEditar={puedeEditar} cambiar={cambiar} />
          </div>
          {revision.corregidoAMano && !porConfirmar && <CorreccionesGuardadas revision={revision} />}
        </div>
      </div>

      {pregunta && (
        <PreguntaConfirmacionModal
          pregunta={pregunta}
          establecimiento={estado.cabecera.establecimiento ?? ""}
          enviando={enviando === "confirmar"}
          onResponder={(respuestas) => confirmar(respuestas)}
          onClose={() => setPregunta(null)}
        />
      )}
      {pasando && <PasarMunicipioModal revision={revision} sucio={sinGuardar} onClose={() => setPasando(false)} />}
      {descartando && <DescartarModal revision={revision} onClose={() => setDescartando(false)} />}
      {reabriendo && <ReabrirModal revision={revision} onClose={() => setReabriendo(false)} />}
      {releyendo && (
        <ReleerModal
          revision={revision}
          modeloCapaz={modeloCapaz}
          conCambiosAMano={conCambiosAMano}
          onClose={() => setReleyendo(false)}
          onReleida={() => {
            // Lo de pantalla queda viejo: no se guarda al recargar con la lectura nueva.
            terminada.current = true;
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function EstadoDeclaracion({ revision }: { revision: RevisionIcaVista }) {
  if (revision.estadoDeclaracion === "confirmado") return <Chip label="Confirmada" tone="ok" />;
  if (revision.estadoDeclaracion === "descartado") return <Chip label="Descartada" tone="ink" />;
  return <Chip label="Por confirmar" tone="warn" />;
}

// ---------------------------------------------------------------------------------------------
// Original
// ---------------------------------------------------------------------------------------------

function PanelOriginal({ revision }: { revision: RevisionIcaVista }) {
  const [ampliada, setAmpliada] = useState(false);
  const url = `/api/impuestos/autoreteica/declaraciones/${revision.id}`;
  const abrirAUnLado = () => {
    const ancho = Math.round(window.screen.availWidth / 2);
    window.open(`${url}?ver=1`, `original-ica-${revision.id}`, `popup,left=0,top=0,width=${ancho},height=${window.screen.availHeight}`);
  };
  return (
    <Card className="overflow-hidden p-0">
      <CardHeader
        title="Original"
        right={
          revision.tieneOriginal ? (
            <span className="flex flex-wrap gap-1.5">
              {revision.tipoArchivo === "imagen" && (
                <button type="button" onClick={() => setAmpliada((a) => !a)} className={BOTON_SECUNDARIO}>
                  <Icon name={ampliada ? "minimize" : "maximize"} size={12} /> {ampliada ? "Ajustar" : "Ampliar"}
                </button>
              )}
              <button type="button" onClick={abrirAUnLado} className={BOTON_SECUNDARIO}>
                <Icon name="eye" size={12} /> Abrir a un lado
              </button>
              <a href={url} className={BOTON_SECUNDARIO}>
                <Icon name="download" size={12} /> Descargar
              </a>
            </span>
          ) : undefined
        }
      />
      <div className="px-4 py-3 text-[12px] text-ink-600">
        <div className="mb-2 truncate text-[11.5px] text-ink-500" title={revision.nombreArchivo}>{revision.nombreArchivo}</div>
        {!revision.tieneOriginal ? (
          <p>El original no se guardó.</p>
        ) : revision.tipoArchivo === "imagen" ? (
          <div className="max-h-[78vh] overflow-auto rounded-md border border-ink-150 bg-ink-50">
            {/* eslint-disable-next-line @next/next/no-img-element -- endpoint autenticado; el original no pasa por el optimizador */}
            <img src={`${url}?ver=1`} alt={`Original de la declaración de ${revision.municipio}`} className={ampliada ? "max-w-none" : "w-full"} style={ampliada ? { width: "200%" } : undefined} />
          </div>
        ) : (
          <p>
            El original es un PDF: con «Abrir a un lado» se abre en una ventana aparte, para tenerlo junto a esta mientras revisas. Si el navegador lo descarga en lugar de
            mostrarlo, ábrelo desde la descarga.
          </p>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Controles
// ---------------------------------------------------------------------------------------------

const ROTULO_CONTROL: Record<NivelAlerta, string> = { bloquea: "Corrígelo", accion: "Resuélvelo aquí", informativa: "Aviso", resuelta: "Listo" };

/** Dónde se resuelve cada punto que impide confirmar (los `id` de las secciones de esta pantalla). */
const DESTINO_CONTROL: Record<string, { id: string; texto: string }> = {
  municipio: { id: "ica-cabecera", texto: "Ir a la cabecera" },
  anio: { id: "ica-cabecera", texto: "Ir a la cabecera" },
  periodo: { id: "ica-cabecera", texto: "Ir a la cabecera" },
  presentacion_futura: { id: "ica-cabecera", texto: "Ir a la cabecera" },
  suma: { id: "ica-explicacion-suma", texto: "Explicar la diferencia" },
  campo_2: { id: "ica-campos", texto: "Ir a los campos" },
  campo_8: { id: "ica-campos", texto: "Ir a los campos" },
  campos_faltantes: { id: "ica-campos", texto: "Ir a los campos" },
  base_tarifa: { id: "ica-campos", texto: "Ir a los campos" },
  base_en_cero: { id: "ica-campos", texto: "Ir a los campos" },
  campo_8_varios: { id: "ica-renglones", texto: "Ir a los campos leídos" },
  sin_clasificar: { id: "ica-renglones", texto: "Ir a los campos leídos" },
  valor_ilegible: { id: "ica-renglones", texto: "Ir a los campos leídos" },
  sancion_tipo: { id: "ica-campos", texto: "Ir a los campos" },
};

/** Lleva a una sección; si es un campo, lo deja en el centro y con el cursor puesto. */
const irASeccion = (id: string) => {
  const el = document.getElementById(id);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  } else {
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
};

/** Los avisos que se atienden escribiendo un dato de la cabecera: llevan a ese dato. */
const DESTINO_AVISO: Record<string, { id: string; texto: string }> = {
  sin_fecha_presentacion: { id: "ica-presentacion", texto: "Escribir la fecha" },
  fecha_presentacion: { id: "ica-presentacion", texto: "Escribir la fecha" },
};

const CLASE_ENLACE_CONTROL = "shrink-0 text-[11.5px] font-semibold text-blue-600 hover:underline";

/** Municipios ICA › Vencimientos con el municipio, el cliente y el año del cargue (de ahí sale el campo 1, el vencimiento). */
const hrefVencimientosIca = (revision: RevisionIcaVista) =>
  hrefMunicipiosIca({ pestana: "vencimientos", clienteId: revision.clienteId, anio: revision.anioCargue, municipioId: revision.municipioId });

/**
 * Enlace a la pestaña de vencimientos. Se abre en otra pestaña del navegador para no perder lo que no
 * se ha guardado aquí; al volver, la fecha aparece al recargar la declaración.
 */
function EnlaceVencimientos({ revision, texto }: { revision: RevisionIcaVista; texto: string }) {
  return (
    <Link
      href={hrefVencimientosIca(revision)}
      target="_blank"
      rel="noopener"
      title="Se abre en otra pestaña: al volver, recarga esta para ver la fecha"
      className={`inline-flex items-center gap-1 ${CLASE_ENLACE_CONTROL}`}
    >
      <Icon name="calendar" size={11} /> {texto}
    </Link>
  );
}

/**
 * La explicación de la diferencia en la suma: siempre se pide y, sin ella, no se confirma. Se escribe
 * aquí y se guarda sola con lo demás; confirmada, solo se lee.
 */
function ExplicacionSuma({ suma, valor, editable, onCambiar }: { suma: SumaIca; valor: string; editable: boolean; onCambiar: (v: string) => void }) {
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-2 text-[12.5px]">
        <span className="font-semibold text-ink-800">Diferencia en la suma</span>
        <span className="text-ink-600">
          La suma de los campos da $ {formatoPesosIca(suma.esperado)} y el total a pagar es $ {formatoPesosIca(suma.total)}: hay una diferencia de $ {formatoPesosIca(Math.abs(suma.diferencia))}.{editable ? " Explica por qué: sin la explicación no se confirma." : ""}
        </span>
        {editable ? (
          <textarea
            id="ica-explicacion-suma"
            value={valor}
            onChange={(e) => onCambiar(e.target.value)}
            maxLength={LARGO_EXPLICACION_SUMA_ICA}
            rows={3}
            placeholder="Por ejemplo: el pago se hizo con otro formulario y este quedó en 0."
            aria-label="Explicación de la diferencia en la suma"
            className="scroll-mt-20 rounded-md border border-ink-200 px-2 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400"
          />
        ) : (
          <span className="whitespace-pre-wrap text-ink-800">{valor || "Sin explicación todavía."}</span>
        )}
      </div>
    </Card>
  );
}

type ControlRevision = ReturnType<typeof controlesRevisionIca>["controles"][number];

function FilaControl({ c, conDestino, revision }: { c: ControlRevision; conDestino: boolean; revision: RevisionIcaVista }) {
  const n = nivelAlertaControlIca(c);
  const destino = conDestino ? DESTINO_CONTROL[c.clave] : DESTINO_AVISO[c.clave];
  return (
    <li className="flex items-start gap-2 text-[12px] text-ink-700">
      <RotuloNivel nivel={n} rotulo={ROTULO_CONTROL[n]} className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">{c.mensaje}</span>
      {destino && (
        <button type="button" onClick={() => irASeccion(destino.id)} className={CLASE_ENLACE_CONTROL}>
          {destino.texto}
        </button>
      )}
      {/* El vencimiento no se resuelve en esta pantalla: se carga en Municipios ICA. */}
      {c.clave === "sin_vencimiento" && <EnlaceVencimientos revision={revision} texto="Ir a Vencimientos" />}
    </li>
  );
}

const SUBTITULO_CONTROLES = "mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-600";

/**
 * Los controles de la declaración. Por confirmar, en dos grupos: lo que impide confirmar (cada punto
 * con un enlace a la sección donde se resuelve) y los avisos, que no lo impiden.
 */
function Controles({
  controles,
  sumaTexto,
  porConfirmar,
  revision,
}: {
  controles: ReturnType<typeof controlesRevisionIca>["controles"];
  sumaTexto: string | null;
  porConfirmar: boolean;
  revision: RevisionIcaVista;
}) {
  const lista = porConfirmar ? impidenConfirmarIca(controles) : [];
  const impiden = lista.length;
  const avisos = porConfirmar ? controles.filter((c) => c.nivel !== "bloquea") : controles;
  const titulo = !porConfirmar
    ? "Controles"
    : impiden === 0
      ? "Nada impide confirmar"
      : impiden === 1
        ? "1 punto impide confirmar"
        : `${impiden} puntos impiden confirmar`;
  const nivel: NivelAlerta = !porConfirmar
    ? controles.length === 0
      ? "resuelta"
      : "informativa"
    : impiden === 0
      ? "resuelta"
      : controles.some((c) => nivelAlertaControlIca(c) === "bloquea")
        ? "bloquea"
        : "accion";
  return (
    <Alerta nivel={nivel} rotulo={porConfirmar ? (impiden === 0 ? "Lista para confirmar" : "Por resolver") : undefined} titulo={titulo}>
      {controles.length === 0 ? (
        <span>{sumaTexto ?? "Sin observaciones."}</span>
      ) : (
        <div className="flex flex-col gap-3">
          {impiden > 0 && (
            <div>
              <div className={SUBTITULO_CONTROLES}>{impiden === 1 ? "Impide confirmar" : "Impiden confirmar"}</div>
              <ul className="flex flex-col gap-1.5">
                {lista.map((c, i) => <FilaControl key={`${c.clave}-${i}`} c={c} conDestino revision={revision} />)}
              </ul>
            </div>
          )}
          {avisos.length > 0 && (
            <div className={impiden > 0 ? "border-t border-ink-150 pt-3" : ""}>
              {porConfirmar && <div className={SUBTITULO_CONTROLES}>Avisos: no impiden confirmar</div>}
              <ul className="flex flex-col gap-1.5">
                {avisos.map((c, i) => <FilaControl key={`${c.clave}-${i}`} c={c} conDestino={false} revision={revision} />)}
              </ul>
            </div>
          )}
          {sumaTexto && !controles.some((c) => c.clave === "suma") && <div className="text-[12px] text-ink-500">{sumaTexto}</div>}
        </div>
      )}
    </Alerta>
  );
}

// ---------------------------------------------------------------------------------------------
// Cabecera
// ---------------------------------------------------------------------------------------------

function Fila({ etiqueta, children, leido, nota }: { etiqueta: string; children: React.ReactNode; leido?: string | null; nota?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_minmax(0,1fr)] items-start gap-2 border-b border-ink-100 py-2 last:border-0">
      <span className="pt-1.5 text-[12px] font-medium text-ink-600">{etiqueta}</span>
      <div className="flex min-w-0 flex-col gap-1">
        {children}
        {leido !== undefined && <span className="text-[11px] text-ink-500">Leído: {leido ?? "—"} · <span className="font-semibold text-blue-600">corregido a mano</span></span>}
        {nota && <span className="text-[11px] text-ink-500">{nota}</span>}
      </div>
    </div>
  );
}

function CabeceraRevision({
  revision,
  estado,
  cambios,
  editable,
  puedeEditar,
  setCabecera,
  cambiar,
}: {
  revision: RevisionIcaVista;
  estado: EstadoRevisionIca;
  cambios: CambiosRevisionIca;
  editable: boolean;
  puedeEditar: boolean;
  setCabecera: <K extends keyof Cabecera>(k: K, v: Cabecera[K]) => boolean;
  cambiar: (f: (c: CambiosRevisionIca) => CambiosRevisionIca) => boolean;
}) {
  const c = estado.cabecera;
  const leida = revision.cabeceraLeida;
  const k = cambios.cabecera;
  const anioCargue = revision.anioCargue;
  const anios = [...new Set([anioCargue - 3, anioCargue - 2, anioCargue - 1, anioCargue, anioCargue + 1, ...(k.anio != null ? [k.anio] : [])])].sort((a, b) => a - b);
  const meses = k.periodicidad ? mesesFinalesValidos(k.periodicidad) : Array.from({ length: 12 }, (_, i) => i + 1);
  const textoPeriodo = (mes: number | null, p: PeriodicidadIca | null) => (mes == null ? null : p ? etiquetaMesFinal(p, mes) : nombreMes(mes));
  const distinto = (a: unknown, b: unknown) => (a ?? null) !== (b ?? null);
  const editaPeriodo = editable && puedeEditar;
  const dv = c.nit ? dvDistintaIca(c.dv, revision.contexto.nitCliente) : null;
  const nitLeido = c.nit ? `${c.nit}${c.dv ? `-${c.dv}` : ""}` : "No se leyó";

  return (
    <Card className="p-0">
      <CardHeader title="Cabecera" right={!puedeEditar && editable ? <span className="text-[11px] text-ink-500">Año y período: los corrige quien tiene permiso para corregir impuestos.</span> : undefined} />
      <div className="px-4 py-1 text-[12.5px]">
        <Fila etiqueta="NIT y DV" nota={`Del cliente: ${revision.contexto.nitCliente}${c.razonSocial ? ` · ${c.razonSocial}` : ""}`}>
          <span className="pt-1.5 font-semibold tabular-nums text-ink-800">{nitLeido}</span>
          {dv?.sinDiligenciar && <span className="text-[11px] text-ink-500">El formulario trae la DV en 0, sin diligenciar; la del cliente es {dv.esperada}.</span>}
        </Fila>
        <Fila etiqueta="Municipio" nota={`Elegido: ${revision.municipio} (${revision.departamento})`}>
          <span className="pt-1.5 font-semibold text-ink-800">
            {c.entidad ?? "No se leyó la entidad"}
            {c.departamento ? <span className="font-normal text-ink-500"> · {c.departamento}</span> : null}
          </span>
        </Fila>
        <Fila etiqueta="Año gravable" leido={distinto(leida.anio, c.anio) ? (leida.anio == null ? null : String(leida.anio)) : undefined}>
          <select value={k.anio ?? ""} onChange={(e) => setCabecera("anio", e.target.value ? Number(e.target.value) : null)} disabled={!editaPeriodo} className={`${CLASE_CAMPO} max-w-[140px]`} aria-label="Año gravable">
            <option value="">Sin año</option>
            {anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </Fila>
        <Fila etiqueta="Período" leido={distinto(textoPeriodo(leida.mesFinal, leida.periodicidad), textoPeriodo(c.mesFinal, c.periodicidad)) ? textoPeriodo(leida.mesFinal, leida.periodicidad) : undefined}
          nota={c.periodoImpreso ? `Impreso: «${c.periodoImpreso}»` : undefined}>
          <div className="flex flex-wrap gap-2">
            <select
              value={k.periodicidad ?? ""}
              onChange={(e) => {
                const p = (e.target.value || null) as PeriodicidadIca | null;
                // Un mes que no cierra un período de la periodicidad nueva se borra: hay que elegirlo de nuevo.
                const mesFinal = p && k.mesFinal != null && !mesesFinalesValidos(p).includes(k.mesFinal) ? null : k.mesFinal;
                cambiar((x) => ({ ...x, cabecera: { ...x.cabecera, periodicidad: p, mesFinal } }));
              }}
              disabled={!editaPeriodo}
              className={`${CLASE_CAMPO} max-w-[140px]`}
              aria-label="Periodicidad"
            >
              <option value="">Sin periodicidad</option>
              {PERIODICIDADES_ICA.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={k.mesFinal ?? ""} onChange={(e) => setCabecera("mesFinal", e.target.value ? Number(e.target.value) : null)} disabled={!editaPeriodo} className={`${CLASE_CAMPO} max-w-[220px]`} aria-label="Período">
              <option value="">Sin período</option>
              {meses.map((m) => <option key={m} value={m}>{k.periodicidad ? etiquetaMesFinal(k.periodicidad, m) : nombreMes(m)}</option>)}
            </select>
          </div>
        </Fila>
        <Fila etiqueta="Clase" leido={distinto(leida.clase, c.clase) ? (leida.clase ? ETIQUETA_CLASE_ICA[leida.clase] : null) : undefined}>
          <select value={k.clase ?? ""} onChange={(e) => setCabecera("clase", (e.target.value || null) as Cabecera["clase"])} disabled={!editable} className={`${CLASE_CAMPO} max-w-[260px]`} aria-label="Clase">
            <option value="">Sin definir</option>
            {Object.entries(ETIQUETA_CLASE_ICA).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Fila>
        <Fila etiqueta="Tipo" leido={distinto(leida.tipo, c.tipo) ? (leida.tipo === "correccion" ? "Corrección" : "Inicial") : undefined}>
          <div className="flex flex-wrap gap-2">
            <select value={k.tipo} onChange={(e) => setCabecera("tipo", e.target.value === "correccion" ? "correccion" : "inicial")} disabled={!editable} className={`${CLASE_CAMPO} max-w-[140px]`} aria-label="Tipo">
              <option value="inicial">Inicial</option>
              <option value="correccion">Corrección</option>
            </select>
            {k.tipo === "correccion" && (
              <input value={k.numeroCorregido ?? ""} onChange={(e) => setCabecera("numeroCorregido", e.target.value || null)} disabled={!editable} maxLength={60} placeholder="Número que corrige" className={`${CLASE_CAMPO} max-w-[200px]`} aria-label="Número que corrige" />
            )}
          </div>
        </Fila>
        <Fila etiqueta={`Número (${numeroCampoIca("radicado")})`} leido={distinto(leida.numero, c.numero) ? leida.numero : undefined}>
          <input value={k.numero ?? ""} onChange={(e) => setCabecera("numero", e.target.value || null)} disabled={!editable} maxLength={60} className={`${CLASE_CAMPO} max-w-[240px]`} aria-label="Número o radicado" />
        </Fila>
        <Fila etiqueta="Establecimiento" leido={distinto(leida.establecimiento, c.establecimiento) ? leida.establecimiento : undefined}>
          <input value={k.establecimiento ?? ""} onChange={(e) => setCabecera("establecimiento", e.target.value || null)} disabled={!editable} maxLength={120} placeholder="Solo si el cliente declara por establecimiento" className={`${CLASE_CAMPO} max-w-[320px]`} aria-label="Establecimiento" />
        </Fila>
        <Fila etiqueta={`Presentación (${numeroCampoIca("fecha_presentacion")})`} leido={distinto(leida.fechaPresentacion?.iso, c.fechaPresentacion?.iso) ? (leida.fechaPresentacion?.iso ?? leida.fechaPresentacion?.texto ?? null) : undefined}
          nota={c.fechaPresentacion && !c.fechaPresentacion.iso ? `Impresa: «${c.fechaPresentacion.texto}» (no es una fecha válida)` : undefined}>
          <input id="ica-presentacion" type="date" value={k.fechaPresentacion ?? ""} onChange={(e) => setCabecera("fechaPresentacion", e.target.value || null)} disabled={!editable} className={`${CLASE_CAMPO} max-w-[180px] scroll-mt-20`} aria-label="Fecha de presentación" />
        </Fila>
        <Fila etiqueta={`Vencimiento (${numeroCampoIca("fecha_vencimiento")})`} nota={c.fechaLimite ? `El formulario dice: ${c.fechaLimite.iso ?? c.fechaLimite.texto}` : undefined}>
          {c.mesFinal == null ? (
            <span className="pt-1.5 text-ink-800">—</span>
          ) : revision.contexto.vencimientos[c.mesFinal] ? (
            <span className="pt-1.5 text-ink-800">{revision.contexto.vencimientos[c.mesFinal]}</span>
          ) : (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 text-ink-800">
              Sin vencimiento en el calendario del municipio
              <EnlaceVencimientos revision={revision} texto="Cargar vencimientos" />
            </span>
          )}
        </Fila>
        <Fila etiqueta="Documento">
          <span className="flex flex-wrap gap-1.5 pt-1">
            {c.borrador ? <Chip label="Parece borrador" tone="warn" /> : null}
            {c.presentada === true ? <Chip label="Presentada" tone="ok" /> : c.presentada === false ? <Chip label="Sin constancia de presentación" tone="warn" /> : null}
            {c.constancia ? <Chip label={`Constancia: ${c.constancia}`} tone="ink" /> : null}
            {c.tituloFormulario ? <span className="text-[11.5px] text-ink-500">{c.tituloFormulario}</span> : null}
          </span>
        </Fila>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// El tipo de cada sanción
// ---------------------------------------------------------------------------------------------

/**
 * El tipo de una sanción con valor (10 y 11): lo elige quien revisa en cada declaración. Si el
 * formulario lo marca con una casilla, se muestra como pista con «Usarlo», pero no se elige solo.
 */
function TipoSancion({
  campo,
  estado,
  cambios,
  editable,
  cambiar,
}: {
  campo: CampoSancionIca;
  estado: EstadoRevisionIca;
  cambios: CambiosRevisionIca;
  editable: boolean;
  cambiar: (f: (c: CambiosRevisionIca) => CambiosRevisionIca) => boolean;
}) {
  const elegido = estado.cabecera.tiposSancion[campo];
  // Lo escrito en «¿Cuál?» tal cual (con sus espacios); el estado lo guarda limpio.
  const escrito = cambios.cabecera.tiposSancion[campo];
  const marcado = estado.cabecera.tipoSancionMarcado;
  if (!editable) {
    return (
      <span className="mt-1 block text-[11.5px] text-ink-600">
        Tipo: {elegido ? <span className="font-semibold text-ink-800">{textoTipoSancionIca(elegido)}</span> : "sin elegir"}
      </span>
    );
  }
  const poner = (t: TipoSancionElegidaIca | null) =>
    cambiar((c) => {
      const tipos = { ...c.cabecera.tiposSancion };
      if (t) tipos[campo] = t;
      else delete tipos[campo];
      return { ...c, cabecera: { ...c.cabecera, tiposSancion: tipos } };
    });
  const completo = tipoSancionCompletoIca(elegido);
  const id = `tipo-${campo}`;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <label htmlFor={id} className="text-[11.5px] text-ink-600">Tipo</label>
      <select
        id={id}
        value={escrito?.tipo ?? ""}
        onChange={(e) => {
          const tipo = e.target.value as TipoSancionIca | "";
          poner(tipo ? { tipo, cual: tipo === "otra" ? (escrito?.cual ?? null) : null } : null);
        }}
        className={`${CLASE_CAMPO} w-44 ${completo ? "" : "border-warn-500"}`}
      >
        <option value="">Elige el tipo…</option>
        {TIPOS_SANCION_ICA.map((t) => (
          <option key={t} value={t}>{NOMBRE_TIPO_SANCION_ICA[t]}</option>
        ))}
      </select>
      {escrito?.tipo === "otra" && (
        <input
          value={escrito.cual ?? ""}
          onChange={(e) => poner({ tipo: "otra", cual: e.target.value })}
          placeholder="¿Cuál?"
          maxLength={MAX_CUAL_SANCION_ICA}
          aria-label={`Cuál es la sanción ${numeroCampoIca(campo)}`}
          className={`${CLASE_CAMPO} w-52 ${completo ? "" : "border-warn-500"}`}
        />
      )}
      {marcado && (
        <span className="text-[11px] text-ink-500">
          El formulario marca «{NOMBRE_TIPO_SANCION_ICA[marcado].toLowerCase()}»
          {escrito?.tipo !== marcado && (
            <>
              {" · "}
              <button type="button" onClick={() => poner({ tipo: marcado, cual: null })} className="font-semibold text-blue-600 hover:underline">
                Usarlo
              </button>
            </>
          )}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Los campos de la declaración (sin los que están en pausa)
// ---------------------------------------------------------------------------------------------

/** Cada renglón que alimenta el campo, con su rótulo y su columna como están en el formulario. */
function DeDondeSale({ c }: { c: CampoResumenIca }) {
  // La base calculada: cada renglón con su valor, su tarifa y lo que aporta.
  if (c.calculo) {
    if (c.calculo.filas.length === 0 && c.calculo.sinEncontrar.length === 0) return <>—</>;
    return (
      <ul className="flex flex-col gap-1">
        {c.calculo.filas.map((f) => (
          <li key={f.orden}>
            {f.renglon && <span className="font-semibold tabular-nums text-ink-700">{f.renglon}</span>} <span className="text-ink-600">{f.rotulo}</span>
            {f.columna && <span className="text-ink-400"> · {f.columna}</span>}
            <span className="block tabular-nums">
              {f.base != null
                ? `${pesos(f.valor)} ÷ ${textoTarifaIca(f.tarifaPorMil!)} por mil = ${pesos(f.base)}`
                : f.faltaTarifa
                  ? `${pesos(f.valor)}: falta la tarifa`
                  : "Sin valor: no suma"}
            </span>
          </li>
        ))}
        {c.calculo.sinEncontrar.map((n) => (
          <li key={n}>No está en esta lectura: <span className="text-ink-600">{n}</span></li>
        ))}
      </ul>
    );
  }
  if (c.fuentes.length === 0) return <>—</>;
  return (
    <ul className="flex flex-col gap-0.5">
      {c.fuentes.map((f, i) => (
        <li key={i}>
          {f.escrito ? (
            "Escrito a mano"
          ) : (
            <>
              {f.renglon && <span className="font-semibold tabular-nums text-ink-700">{f.renglon}</span>} <span className="text-ink-600">{f.rotulo}</span>
              {f.columna && <span className="text-ink-400"> · {f.columna}</span>}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function EstadoCampo({ c }: { c: CampoResumenIca }) {
  switch (c.estado) {
    case "encontrado":
      return <Chip label="Encontrado" tone="ok" />;
    case "falta":
      return <RotuloNivel nivel="accion" rotulo="Falta" />;
    case "no_viene":
      return <Chip label="No viene en el formulario" tone="ink" />;
    case "propuesto_no_viene":
      return <Chip label="No viene (como el último formulario confirmado del municipio)" tone="info" />;
    case "calculado":
      if (c.calculo && c.calculo.faltanTarifas > 0) return <RotuloNivel nivel="accion" rotulo="Falta la tarifa" />;
      if (c.calculo?.enCero) return <RotuloNivel nivel="accion" rotulo="Revisa el cálculo" />;
      if (!c.calculo || c.calculo.filas.length === 0) return <Chip label="No viene: sin renglones para calcularla" tone="ink" />;
      return c.calculo.propuesto ? <Chip label="Calculada (como el último formulario confirmado del municipio)" tone="info" /> : <Chip label="Calculada con la tarifa" tone="ok" />;
    case "no_se_pide":
      return <span className="text-[11.5px] text-ink-500">No se pide</span>;
    case "no_se_pedia":
      return <span className="text-[11.5px] text-ink-500">No se pedía al confirmar</span>;
    default:
      return <Chip label="Informativo" tone="info" />;
  }
}

function CamposResumen({
  resumen,
  estado,
  cambios,
  editable,
  puedeEditar,
  cambiar,
  confirmada,
  municipio,
}: {
  resumen: CampoResumenIca[];
  estado: EstadoRevisionIca;
  cambios: CambiosRevisionIca;
  editable: boolean;
  puedeEditar: boolean;
  cambiar: (f: (c: CambiosRevisionIca) => CambiosRevisionIca) => boolean;
  confirmada: boolean;
  municipio: string;
}) {
  const [escritos, setEscritos] = useState<Record<string, string>>({});
  // El modal «Calcular la base gravable» (la base no viene y se despeja con la tarifa).
  const [calculando, setCalculando] = useState(false);
  const usarCalculo = (b: BaseCalculadaIca) => cambiar((c) => ({ ...c, ausentes: [...c.ausentes.filter((a) => a !== "base"), "base"], baseCalculada: b }));
  const quitarCalculo = () => cambiar((c) => ({ ...c, baseCalculada: null }));
  const faltantes = camposFaltantesIca(estado);
  const enBloque = faltantes.filter((k) => k !== "autorretencion_ica" && k !== "total_a_pagar" && k !== CAMPO_RETEICA_ICA);
  const dinero = new Set<string>(CAMPOS_DINERO_ICA);
  const ausentable = (k: ClaveCampoRevisionIca) => CAMPOS_AUSENTABLES_ICA.includes(k);

  const noViene = (k: ClaveCampoRevisionIca, si: boolean) => cambiar((c) => ({ ...c, ausentes: si ? [...c.ausentes.filter((a) => a !== k), k] : c.ausentes.filter((a) => a !== k) }));
  const escribir = (k: ClaveCampoRevisionIca) => {
    const texto = (escritos[k] ?? "").trim();
    if (convertirImporte(texto) == null) {
      notifyError(`Escribe el valor del campo ${etiquetaCortaCampoIca(k)} como un importe (por ejemplo 1.250.000).`);
      return;
    }
    if (cambiar((c) => ({ ...c, digitados: [...c.digitados.filter((d) => d.campo !== k), { campo: k, valorTexto: texto }], ausentes: c.ausentes.filter((a) => a !== k) }))) {
      setEscritos((e) => ({ ...e, [k]: "" }));
    }
  };
  const quitarEscrito = (k: ClaveCampoRevisionIca) => cambiar((c) => ({ ...c, digitados: c.digitados.filter((d) => d.campo !== k) }));

  // Dos secciones: las fechas y el radicado (no suman al total) arriba; los valores en pesos abajo.
  const datos = resumen.filter((c) => definicionCampoIca(c.clave).tipo !== "dinero");
  const valores = resumen.filter((c) => definicionCampoIca(c.clave).tipo === "dinero");
  const seccion = (titulo: string, nota: string) => (
    <tr className="border-b border-ink-150 bg-white">
      <th colSpan={editable ? 5 : 4} scope="colgroup" className="px-3 pb-1.5 pt-3 text-left font-normal">
        <span className="text-[12px] font-semibold text-navy-800">{titulo}</span> <span className="text-[11px] text-ink-500">· {nota}</span>
      </th>
    </tr>
  );
  const fila = (c: CampoResumenIca) => {
    const escrito = estado.renglones.find((r) => r.digitado && r.campo === c.clave);
    const def = definicionCampoIca(c.clave);
    // Los otros que suman o restan solo se muestran: no se piden, ni se escriben, ni se marcan «No viene».
    const pedido = esCampoRevisionIca(c.clave) ? c.clave : null;
    // El total a pagar cierra la sección como el renglón de total de las demás tablas: raya azul y negrilla.
    const esTotal = c.clave === "total_a_pagar";
    return (
      <tr key={c.clave} className={`align-top ${esTotal ? "border-t-2 border-navy-700 bg-ink-50" : "border-b border-ink-100 last:border-0"}`}>
        <td className="px-3 py-2">
          <span className="font-semibold text-navy-800">{c.numero}</span> <span className={esTotal ? "font-bold text-navy-800" : "text-ink-700"}>{c.nombre}</span>
          {def.nota && <span className="block text-[11px] text-ink-500">{def.nota}</span>}
          {/* Una sanción con valor lleva su tipo. */}
          {esCampoSancionIca(c.clave) && Number(c.valor ?? 0) > 0 && <TipoSancion campo={c.clave} estado={estado} cambios={cambios} editable={editable} cambiar={cambiar} />}
        </td>
        <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${esTotal ? "font-bold text-navy-800" : "text-ink-800"}`}>{c.valor == null ? "—" : def.tipo === "dinero" ? pesos(c.valor) : c.valor}</td>
        <td className="px-3 py-2"><EstadoCampo c={c} /></td>
        <td className="px-3 py-2 text-[11.5px] text-ink-500">
          {c.clave === "fecha_vencimiento" ? "Calendario de vencimientos del municipio" : c.clave === "fecha_pago" ? "La escribe quien revisa" : <DeDondeSale c={c} />}
        </td>
        {editable && (
          <td className="px-3 py-2">
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {pedido && c.estado === "falta" && dinero.has(pedido) && puedeEditar && (
                <>
                  <input
                    value={escritos[pedido] ?? ""}
                    onChange={(e) => setEscritos((x) => ({ ...x, [pedido]: e.target.value }))}
                    placeholder="Valor"
                    maxLength={60}
                    className={`${CLASE_CAMPO} w-32`}
                    aria-label={`Valor del campo ${c.numero}`}
                  />
                  <button type="button" onClick={() => escribir(pedido)} className={BOTON_SECUNDARIO}>Escribir</button>
                </>
              )}
              {pedido && c.estado === "falta" && ausentable(pedido) && (
                <button
                  type="button"
                  onClick={() => {
                    // La base que no viene se puede calcular con la tarifa: se pregunta enseguida.
                    if (noViene(pedido, true) && pedido === "base" && puedeEditar) setCalculando(true);
                  }}
                  className={BOTON_SECUNDARIO}
                >
                  No viene
                </button>
              )}
              {pedido === "base" && puedeEditar && (c.estado === "no_viene" || c.estado === "propuesto_no_viene") && (
                <button type="button" onClick={() => setCalculando(true)} className={BOTON_SECUNDARIO}>Calcularla</button>
              )}
              {pedido === "base" && puedeEditar && c.estado === "calculado" && (
                <>
                  <button type="button" onClick={() => setCalculando(true)} className={BOTON_SECUNDARIO}>Cambiar el cálculo</button>
                  <button type="button" onClick={quitarCalculo} className={BOTON_SECUNDARIO}>
                    <Icon name="x" size={11} /> Quitar el cálculo
                  </button>
                </>
              )}
              {pedido && (c.estado === "no_viene" || c.estado === "propuesto_no_viene" || c.estado === "calculado") && (
                <button type="button" onClick={() => noViene(pedido, false)} className={BOTON_SECUNDARIO}>Sí viene</button>
              )}
              {pedido && escrito && puedeEditar && (
                <button type="button" onClick={() => quitarEscrito(pedido)} className={BOTON_SECUNDARIO}>
                  <Icon name="x" size={11} /> Quitar lo escrito
                </button>
              )}
            </div>
          </td>
        )}
      </tr>
    );
  };

  return (
    <>
    <Card className="overflow-x-auto p-0">
      <CardHeader
        title={confirmada ? "Los campos de la declaración (guardados al confirmar)" : "Los campos de la declaración"}
        right={
          editable && enBloque.length > 0 ? (
            <button type="button" onClick={() => cambiar((c) => ({ ...c, ausentes: marcarFaltantesComoAusentesIca(estado).ausentes }))} className={BOTON_SECUNDARIO}>
              Marcar los que faltan como «No viene»{enBloque.length > 1 ? ` (${enBloque.length})` : ""}
            </button>
          ) : undefined
        }
      />
      <table className="w-full min-w-[720px] text-[12.5px]">
        <thead>
          <tr className="border-b border-ink-150 bg-ink-50">
            <th className={TH}>Campo</th>
            <th className={`${TH} text-right`}>Valor</th>
            <th className={TH}>Estado</th>
            <th className={TH}>De dónde sale</th>
            {editable && <th className={TH}><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        {datos.length > 0 && (
          <tbody>
            {seccion("Datos de la presentación", "fechas y radicado: no entran en el total")}
            {datos.map(fila)}
          </tbody>
        )}
        <tbody className="border-t border-ink-150">
          {seccion("Valores", "suman o restan para llegar al total a pagar")}
          {valores.map(fila)}
        </tbody>
      </table>
      {editable && (
        <p className="border-t border-ink-100 px-4 py-2 text-[11.5px] text-ink-500">
          Un campo de dinero que no está en el formulario se marca «No viene» (el {numeroCampoIca("autorretencion_ica")}, el {numeroCampoIca(CAMPO_RETEICA_ICA)} y el {numeroCampoIca("total_a_pagar")}, uno por uno); el que sí está se clasifica en la tabla de abajo
          {puedeEditar ? " o se escribe aquí" : ""}. Lo marcado «No viene» se propone en la siguiente declaración del municipio.
          {puedeEditar ? ` Si la base gravable (${numeroCampoIca("base")}) no viene, se calcula con la tarifa: valor del renglón de autorretención ÷ su tarifa.` : ""}
        </p>
      )}
    </Card>
    {calculando && <BaseCalculadaModal estado={estado} municipio={municipio} onUsar={usarCalculo} onClose={() => setCalculando(false)} />}
    </>
  );
}

/**
 * «Calcular la base gravable»: el formulario no la trae y se despeja de la autorretención con la
 * tarifa. Se eligen hasta tres renglones leídos y se escribe la tarifa, por mil, de los que traen
 * valor: base = valor ÷ tarifa. Los renglones se proponen en la siguiente declaración del municipio;
 * la tarifa de cada uno, en las del cliente.
 */
function BaseCalculadaModal({ estado, municipio, onUsar, onClose }: { estado: EstadoRevisionIca; municipio: string; onUsar: (b: BaseCalculadaIca) => boolean; onClose: () => void }) {
  const actual = estado.baseCalculada;
  // Sin cálculo todavía no llega nada elegido: el renglón clasificado como autorretención (5) suele ser
  // el total, y la tarifa cambia por tipo (bienes, servicios, otras).
  const [elegidos, setElegidos] = useState<number[]>(() => (actual?.fuentes ?? []).map((f) => f.orden));
  const [tarifas, setTarifas] = useState<Record<number, string>>(() =>
    Object.fromEntries((actual?.fuentes ?? []).flatMap((f) => (f.tarifaPorMil == null ? [] : [[f.orden, textoTarifaIca(f.tarifaPorMil)]]))),
  );
  const [buscar, setBuscar] = useState("");
  const [soloElegidos, setSoloElegidos] = useState(false);

  const marcados = new Set(elegidos);
  const candidatos = candidatosBaseIca(estado.renglones, marcados);
  const aguja = buscar.trim().toLocaleLowerCase("es");
  const visible = (r: EstadoRevisionIca["renglones"][number]) => (soloElegidos ? marcados.has(r.orden) : true) && (aguja === "" || nombreRenglonBaseIca(r).toLocaleLowerCase("es").includes(aguja));
  const grupos = [
    { clave: "autorretencion", titulo: `Los de la autorretención (${numeroCampoIca("autorretencion_ica")})`, filas: candidatos.autorretencion.filter(visible) },
    { clave: "demas", titulo: "Los demás renglones", filas: candidatos.demas.filter(visible) },
  ].filter((g) => g.filas.length > 0);
  const lleno = elegidos.length >= MAX_FUENTES_BASE_ICA;
  const alternar = (orden: number) => setElegidos((e) => (e.includes(orden) ? e.filter((o) => o !== orden) : e.length >= MAX_FUENTES_BASE_ICA ? e : [...e, orden]));

  const filas = estado.renglones
    .filter((r) => !r.digitado && marcados.has(r.orden))
    .map((r) => {
      const valor = valorRenglonBaseIca(r);
      const conValor = valor != null && valor !== 0;
      const texto = (tarifas[r.orden] ?? "").trim();
      const tarifa = leerTarifaPorMilIca(texto);
      return { r, valor, conValor, texto, tarifa, invalida: texto !== "" && tarifa == null, falta: conValor && texto === "", base: conValor ? baseDeRenglonIca(valor, tarifa) : null };
    });
  const completo = filas.length > 0 && filas.every((f) => !f.invalida && !f.falta);
  const total = completo ? filas.reduce((s, f) => s + (f.base ?? 0), 0) : null;
  const raras = filas.filter((f) => f.tarifa != null && tarifaRaraIca(f.tarifa));

  const usar = () => {
    if (!completo) return;
    if (onUsar({ fuentes: filas.map((f) => ({ orden: f.r.orden, tarifaPorMil: f.tarifa })), sinEncontrar: [] })) onClose();
  };

  return (
    <Modal open onClose={onClose} title="Calcular la base gravable" size="3xl" footer={
      <button type="button" disabled={!completo} onClick={usar} className={BOTON_PRIMARIO}>Usar este cálculo</button>
    }>
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <p>
          El formulario no trae la base gravable ({numeroCampoIca("base")}). Elige de qué renglones se calcula (hasta {MAX_FUENTES_BASE_ICA}) y escribe la tarifa de los que traen valor:
          la base es el <span className="font-semibold">valor del renglón dividido por su tarifa</span>.
        </p>
        {actual && actual.sinEncontrar.length > 0 && (
          <Alerta nivel="informativa" titulo="Un renglón con el que se calculaba no está en esta lectura">
            {actual.sinEncontrar.join("; ")}. Búscalo abajo por si se leyó con otro nombre; al usar el cálculo, este aviso se quita.
          </Alerta>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar un renglón" className={`${CLASE_CAMPO} max-w-xs`} aria-label="Buscar un renglón" />
          <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-600">
            <input type="checkbox" checked={soloElegidos} onChange={(e) => setSoloElegidos(e.target.checked)} /> Ver solo los elegidos
          </label>
          <span className="ml-auto text-[11.5px] text-ink-500">{elegidos.length} de {MAX_FUENTES_BASE_ICA} elegidos</span>
        </div>
        <div className="max-h-56 overflow-y-auto rounded-md border border-ink-150">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-ink-50">
              <tr className="border-b border-ink-150">
                <th className={`${TH} w-8`}><span className="sr-only">Elegir</span></th>
                <th className={TH}>Renglón</th>
                <th className={`${TH} text-right`}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {grupos.flatMap((g) => [
                <tr key={g.clave} className="border-b border-ink-100 bg-ink-50">
                  <td colSpan={3} className="px-3 py-1 text-[11.5px] font-semibold text-navy-800">{g.titulo}</td>
                </tr>,
                ...g.filas.map((r) => {
                  const marcado = marcados.has(r.orden);
                  const valor = valorRenglonBaseIca(r);
                  return (
                    <tr key={r.orden} className={`border-b border-ink-100 last:border-0 ${marcado ? "bg-blue-50" : ""}`}>
                      <td className="px-3 py-1.5">
                        <input type="checkbox" checked={marcado} disabled={!marcado && lleno} onChange={() => alternar(r.orden)} aria-label={`Calcular con ${nombreRenglonBaseIca(r)}`} />
                      </td>
                      <td className="px-3 py-1.5">
                        {r.renglon && <span className="font-semibold tabular-nums text-ink-700">{r.renglon}</span>} <span className="text-ink-700">{r.rotulo}</span>
                        {r.columna && <span className="text-ink-400"> · {r.columna}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-ink-800">{valor == null ? "—" : pesos(valor)}</td>
                    </tr>
                  );
                }),
              ])}
              {grupos.length === 0 && (
                <tr><td colSpan={3} className="px-3 py-3 text-center text-ink-500">{candidatos.autorretencion.length + candidatos.demas.length === 0 ? "La lectura no trae renglones con valor." : "Ningún renglón coincide con la búsqueda."}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {lleno && <p className="text-[11.5px] text-ink-500">Ya hay {MAX_FUENTES_BASE_ICA} renglones elegidos: para escoger otro, quita uno.</p>}

        {filas.length > 0 && (
          <div className="rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-ink-150 bg-ink-50">
                  <th className={TH}>Renglón elegido</th>
                  <th className={`${TH} text-right`}>Valor</th>
                  <th className={TH}>Tarifa (por mil)</th>
                  <th className={`${TH} text-right`}>Base</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.r.orden} className="border-b border-ink-100 align-top last:border-0">
                    <td className="px-3 py-2">
                      {f.r.renglon && <span className="font-semibold tabular-nums text-ink-700">{f.r.renglon}</span>} <span className="text-ink-700">{f.r.rotulo}</span>
                      {f.r.columna && <span className="text-ink-400"> · {f.r.columna}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-800">{f.valor == null ? "—" : pesos(f.valor)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          value={tarifas[f.r.orden] ?? ""}
                          onChange={(e) => setTarifas((t) => ({ ...t, [f.r.orden]: e.target.value }))}
                          placeholder={f.conValor ? "Ej. 4,2" : undefined}
                          maxLength={12}
                          inputMode="decimal"
                          className={`${CLASE_CAMPO} w-20 text-right tabular-nums`}
                          aria-label={`Tarifa por mil de ${nombreRenglonBaseIca(f.r)}`}
                        />
                        <span className="whitespace-nowrap text-[11.5px] text-ink-500">{f.tarifa != null ? `por mil = ${textoFactorIca(f.tarifa)}` : "por mil"}</span>
                      </div>
                      {f.invalida && <span className="mt-1 block text-[11.5px] text-err-700">Escríbela por mil, por ejemplo 4,2.</span>}
                      {f.falta && <span className="mt-1 block text-[11.5px] text-ink-500">Trae valor: escribe su tarifa.</span>}
                      {!f.conValor && <span className="mt-1 block text-[11.5px] text-ink-500">Sin valor en este período: la tarifa puede quedar vacía.</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-800">
                      {f.base != null ? (
                        <>
                          <span className="block text-[11px] text-ink-500">{pesos(f.valor)} ÷ {textoFactorIca(f.tarifa!)}</span>
                          <span className="font-semibold">{pesos(f.base)}</span>
                        </>
                      ) : f.conValor ? "—" : "No suma"}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-navy-700 bg-ink-50">
                  <td colSpan={3} className="px-3 py-2 font-bold text-navy-800">Base gravable calculada</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums text-navy-800">{total == null ? "—" : pesos(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {raras.length > 0 && (
          <Alerta nivel="informativa" titulo="Revisa la tarifa">
            Lo usual está entre {textoTarifaIca(TARIFA_USUAL_POR_MIL_ICA.minima)} y {textoTarifaIca(TARIFA_USUAL_POR_MIL_ICA.maxima)} por mil. Se escribe por mil (4,2), no el factor (0,0042).
          </Alerta>
        )}
        <p className="text-[11.5px] text-ink-500">
          Los renglones elegidos se proponen en la siguiente declaración de {municipio}; la tarifa de cada uno, en las siguientes de este cliente en {municipio}. La base calculada es
          aproximada: el impuesto del formulario viene redondeado.
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Campos leídos
// ---------------------------------------------------------------------------------------------

const TONO_ORIGEN: Record<OrigenCampoIca, "ok" | "warn" | "info" | "ai" | "blue"> = { homologado: "ok", parecido: "warn", otro_municipio: "info", ia: "ai", usuario: "blue" };
type Filtro = "todos" | "con_valor" | "con_campo" | "sin_clasificar";

/** El renglón va a un campo (los de la declaración o los otros que suman o restan). */
const vaACampo = (campo: string | null) => campo != null && campo !== "no_se_usa";
/** La barra azul oscuro a la izquierda de los renglones que van a un campo (sin mover el texto). */
const BARRA_CAMPO = "shadow-[inset_3px_0_0_var(--color-navy-700)]";
/** CLASE_CAMPO con otro color de texto: agregar una segunda clase de color no la pisa (manda el orden del CSS). */
const conTexto = (texto: string, deshabilitado: string) => CLASE_CAMPO.replace("text-ink-700", texto).replace("disabled:text-ink-500", deshabilitado);
const CLASE_VALOR_CON_CAMPO = `${conTexto("text-ink-900", "disabled:text-ink-900")} font-semibold`;
const CLASE_NO_SE_USA = conTexto("text-ink-400", "disabled:text-ink-400");
const CLASE_SELECT_CON_CAMPO = `${conTexto("text-navy-800", "disabled:text-navy-800").replace("border-ink-200", "border-navy-400")} font-semibold`;

/** Junto a los botones: si lo cambiado ya quedó guardado, se está guardando o no se pudo. */
function IndicadorGuardado({
  fase,
  sinGuardar,
  guardadoEn,
  error,
  onReintentar,
}: {
  fase: "listo" | "guardando" | "error";
  sinGuardar: boolean;
  guardadoEn: Date | null;
  error: string | null;
  onReintentar: () => void;
}) {
  const clase = "inline-flex items-center gap-1.5 text-[11.5px]";
  if (fase === "guardando") return <span className={`${clase} text-ink-500`}><EstadoProcesando>Guardando</EstadoProcesando></span>;
  // Si tras el error lo que hay en pantalla volvió a ser lo guardado, no queda nada pendiente.
  if (fase === "error" && sinGuardar) {
    return (
      <span className={clase} title={error ?? undefined}>
        <RotuloNivel nivel="accion" rotulo="Sin guardar" />
        <button type="button" onClick={onReintentar} className="font-semibold text-blue-600 hover:underline">Reintentar</button>
      </span>
    );
  }
  if (sinGuardar) return <span className={`${clase} text-ink-500`}>Por guardar…</span>;
  if (guardadoEn) return <span className={`${clase} text-ink-500`}><Icon name="check" size={12} /> Guardado a las {horaCorta(guardadoEn)}</span>;
  return <span className={`${clase} text-ink-400`}>Los cambios se guardan solos</span>;
}

function TablaRenglones({
  estado,
  propuestas,
  cambios,
  editable,
  puedeEditar,
  cambiar,
}: {
  estado: EstadoRevisionIca;
  /** La propuesta de cada renglón sin lo que eligió el usuario: «Volver a lo propuesto». */
  propuestas: readonly PropuestaRenglonIca[];
  cambios: CambiosRevisionIca;
  editable: boolean;
  puedeEditar: boolean;
  cambiar: (f: (c: CambiosRevisionIca) => CambiosRevisionIca) => boolean;
}) {
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const propuestos = new Map(propuestas.map((p) => [p.orden, p]));
  const textoDe = new Map(cambios.renglones.map((r) => [r.orden, r.valorTexto]));
  const leidos = estado.renglones.filter((r) => !r.digitado);
  const totalConCampo = leidos.filter((r) => vaACampo(r.campo)).length;
  const visibles = leidos.filter((r) =>
    filtro === "con_valor" ? r.valor != null && r.valor !== 0 : filtro === "con_campo" ? vaACampo(r.campo) : filtro === "sin_clasificar" ? r.campo == null && r.valor != null && r.valor !== 0 : true,
  );
  const setRenglon = (orden: number, f: (r: CambiosRevisionIca["renglones"][number]) => CambiosRevisionIca["renglones"][number]) =>
    cambiar((c) => ({ ...c, renglones: c.renglones.map((r) => (r.orden === orden ? f(r) : r)) }));

  return (
    <Card className="overflow-x-auto p-0">
      <CardHeader
        title={`Campos leídos (${leidos.length})`}
        right={
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className={`${CLASE_CAMPO} w-auto`} aria-label="Filtrar renglones">
            <option value="todos">Todos los renglones</option>
            <option value="con_valor">Solo con valor</option>
            <option value="con_campo">Solo los que van a un campo ({totalConCampo})</option>
            <option value="sin_clasificar">Con valor y sin campo</option>
          </select>
        }
      />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink-100 px-4 py-1.5 text-[11.5px] text-ink-500">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-3.5 w-[3px] rounded-sm bg-navy-700" />
          Va a un campo
        </span>
        <span className="text-ink-400">En gris: «No se usa»</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-warn-100" />
          Con valor y sin campo
        </span>
      </p>
      {/* Anchos fijos: el valor es lo que más se revisa y no debe quedar aplastado; el rótulo toma
          lo que sobra y parte su texto en varias líneas. */}
      <table className="w-full min-w-[1380px] table-fixed text-[12.5px]">
        <colgroup>
          <col className="w-[76px]" />
          <col />
          <col className="w-[110px]" />
          <col className="w-[120px]" />
          <col className="w-[360px]" />
          <col className="w-[300px]" />
          <col className="w-[200px]" />
        </colgroup>
        <thead>
          <tr className="border-b border-ink-150 bg-ink-50">
            <th className={TH}>Renglón</th>
            <th className={TH}>Rótulo</th>
            <th className={TH}>Columna</th>
            <th className={TH}>Sección</th>
            <th className={`${TH} text-right`}>Valor</th>
            <th className={TH}>Campo</th>
            <th className={TH}>Origen</th>
          </tr>
        </thead>
        <tbody>
          {visibles.length === 0 && (
            <tr>
              <td colSpan={7} className="px-3 py-4 text-center text-ink-500">No hay renglones con ese filtro.</td>
            </tr>
          )}
          {visibles.map((r) => {
            const propuesto = propuestos.get(r.orden);
            const aMano = r.origenCampo === "usuario";
            const puedeVolver = aMano && propuesto != null && propuesto.origenCampo !== "usuario";
            const sinCampoConValor = r.campo == null && r.valor != null && r.valor !== 0;
            const conCampo = vaACampo(r.campo);
            const noSeUsa = r.campo === "no_se_usa";
            // Como el control «valor_ilegible»: «No se usa» puede llevar texto (razón social, ciudad).
            const ilegible = r.campo != null && r.campo !== "no_se_usa" && definicionCampoIca(r.campo).tipo === "dinero" && r.valor == null && r.valorTexto.trim() !== "";
            return (
              <tr key={r.orden} className={`border-b border-ink-100 align-top last:border-0 ${sinCampoConValor ? "bg-warn-100" : ""}`}>
                <td className={`break-words px-3 py-2 tabular-nums ${noSeUsa ? "text-ink-400" : "text-ink-600"} ${conCampo ? BARRA_CAMPO : ""}`}>{r.renglon ?? "—"}</td>
                <td className={`break-words px-3 py-2 ${noSeUsa ? "text-ink-400" : conCampo ? "font-semibold text-ink-900" : "text-ink-800"}`}>{r.rotulo}</td>
                <td className={`break-words px-3 py-2 ${noSeUsa ? "text-ink-400" : "text-ink-600"}`}>{r.columna ?? ""}</td>
                <td className={`break-words px-3 py-2 text-[11.5px] ${noSeUsa ? "text-ink-400" : "text-ink-500"}`}>{r.seccion ?? ""}</td>
                <td className="px-3 py-2 text-right">
                  {editable && puedeEditar ? (
                    <input
                      value={textoDe.get(r.orden) ?? r.valorTexto}
                      onChange={(e) => setRenglon(r.orden, (x) => ({ ...x, valorTexto: e.target.value }))}
                      maxLength={60}
                      title={textoDe.get(r.orden) ?? r.valorTexto}
                      className={`${conCampo ? CLASE_VALOR_CON_CAMPO : noSeUsa ? CLASE_NO_SE_USA : CLASE_CAMPO} text-right tabular-nums ${ilegible ? "border-err-700" : ""}`}
                      aria-label={`Valor del renglón ${r.renglon ?? r.rotulo}`}
                    />
                  ) : (
                    <span className={`break-words tabular-nums ${conCampo ? "font-semibold text-ink-900" : noSeUsa ? "text-ink-400" : "text-ink-800"}`}>{r.valorTexto || "—"}</span>
                  )}
                  {r.corregido && <div className="mt-0.5 text-[11px] text-ink-500">Leído: {r.valorLeido ?? "—"}</div>}
                  {ilegible && <div className="mt-0.5 text-[11px] text-err-700">No es un importe</div>}
                </td>
                <td className="px-3 py-2">
                  <select
                    value={r.campo ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setRenglon(r.orden, (x) => ({ ...x, campo: esClasificacionIca(v) ? v : null, aMano: true }));
                    }}
                    disabled={!editable}
                    className={conCampo ? CLASE_SELECT_CON_CAMPO : noSeUsa ? CLASE_NO_SE_USA : CLASE_CAMPO}
                    aria-label={`Campo del renglón ${r.renglon ?? r.rotulo}`}
                  >
                    <option value="">Sin clasificar</option>
                    <optgroup label="Los campos de la declaración">
                      {CAMPOS_ICA_EN_USO.map((c) => <option key={c.clave} value={c.clave}>{c.numero} · {c.nombre}</option>)}
                      {r.campo && campoPausadoIca(r.campo) && <option value={r.campo}>{nombreClasificacionIca(r.campo)} (en pausa)</option>}
                    </optgroup>
                    <optgroup label="Otras clasificaciones">
                      {CAMPOS_AUXILIARES_ICA.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}
                    </optgroup>
                  </select>
                  {editable && sinClasificarAManoIca(r) && !sinCampoConValor && (
                    <div className="mt-0.5 text-[11px] text-ink-500">Al confirmar se recuerda como «No se usa» para el municipio.</div>
                  )}
                  {puedeVolver && editable && (
                    <button type="button" onClick={() => setRenglon(r.orden, (x) => ({ ...x, aMano: false }))} className="mt-1 text-[11px] font-semibold text-blue-600 hover:underline">
                      Volver a lo propuesto ({propuesto.campo ? nombreClasificacionIca(propuesto.campo) : "sin clasificar"})
                    </button>
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.origenCampo ? <Chip label={etiquetaOrigenCampoIca(r.origenCampo, r.comoEn)} tone={TONO_ORIGEN[r.origenCampo]} /> : <span className="text-[11.5px] text-ink-400">Sin identificar</span>}
                  {r.campoIa && r.campoIa !== r.campo && r.origenCampo !== "ia" && (
                    <div className="mt-0.5 text-[11px] text-ink-500">La IA propuso: {nombreClasificacionIca(r.campoIa)}</div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Lo corregido a mano (confirmadas y descartadas)
// ---------------------------------------------------------------------------------------------

function CorreccionesGuardadas({ revision }: { revision: RevisionIcaVista }) {
  const c = revision.corregidoAMano!;
  return (
    <Alerta nivel="informativa" titulo="Corregido a mano frente a lo leído">
      <ul className="list-disc pl-5">
        {c.cabecera.map((x) => <li key={x.clave}>{x.dato}: {x.leido ?? "—"} → {x.nuevo ?? "—"}</li>)}
        {c.valores.map((x) => <li key={x.orden}>{x.renglon ? `Renglón ${x.renglon}` : x.rotulo}: {x.leido} → {x.nuevo}</li>)}
        {c.digitados.map((x) => <li key={x.campo}>Campo {etiquetaCortaCampoIca(x.campo)} escrito a mano: {x.valor}</li>)}
        {c.ausentes.length > 0 && <li>«No viene en el formulario»: {c.ausentes.map((k) => etiquetaCortaCampoIca(k)).join(", ")}</li>}
      </ul>
    </Alerta>
  );
}

// ---------------------------------------------------------------------------------------------
// Modales
// ---------------------------------------------------------------------------------------------

function PreguntaConfirmacionModal({
  pregunta,
  establecimiento: establecimientoInicial,
  enviando,
  onResponder,
  onClose,
}: {
  pregunta: { r: ResultadoConfirmacionIca; respuestas: Respuestas };
  establecimiento: string;
  enviando: boolean;
  onResponder: (r: Respuestas) => void;
  onClose: () => void;
}) {
  const { r, respuestas } = pregunta;
  const [relacion, setRelacion] = useState<Respuestas["relacion"]>(respuestas.relacion);
  const [establecimiento, setEstablecimiento] = useState(respuestas.establecimiento ?? establecimientoInicial);

  if (r.pideRelacion?.length) {
    const listo = relacion === "correccion" || (relacion === "establecimiento" && establecimiento.trim() !== "");
    return (
      <Modal open onClose={onClose} title="Ya hay una confirmada de este período" size="lg" footer={
        <button type="button" disabled={!listo || enviando} onClick={() => onResponder({ ...respuestas, relacion, establecimiento })} className={BOTON_PRIMARIO}>
          {enviando ? <EstadoProcesando>Confirmando</EstadoProcesando> : "Seguir con la confirmación"}
        </button>
      }>
        <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
          <p>Del mismo municipio y período ya está confirmada:</p>
          <ul className="list-disc pl-5">
            {r.pideRelacion.map((o, i) => <li key={i}>Número {o.numero ?? "sin leer"}{o.establecimiento ? ` · establecimiento ${o.establecimiento}` : ""}</li>)}
          </ul>
          <p>¿Qué es esta declaración?</p>
          <label className="flex items-start gap-2">
            <input type="radio" name="relacion" checked={relacion === "correccion"} onChange={() => setRelacion("correccion")} className="mt-0.5" />
            <span><span className="font-semibold">Una corrección</span> de la ya confirmada: queda como tipo «Corrección».</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="relacion" checked={relacion === "establecimiento"} onChange={() => setRelacion("establecimiento")} className="mt-0.5" />
            <span><span className="font-semibold">De otro establecimiento</span> del cliente en el mismo municipio.</span>
          </label>
          {relacion === "establecimiento" && (
            <input value={establecimiento} onChange={(e) => setEstablecimiento(e.target.value)} maxLength={120} placeholder="Nombre, placa o matrícula del establecimiento" className={CLASE_CAMPO} aria-label="Establecimiento" />
          )}
        </div>
      </Modal>
    );
  }

  const conflictos = r.conflictos ?? [];
  const nombre = (k: string) => (esClasificacionIca(k) ? nombreClasificacionIca(k) : k);
  return (
    <Modal open onClose={onClose} title="Rótulos homologados a otro campo" size="xl" footer={
      <span className="flex flex-wrap gap-2">
        <button type="button" disabled={enviando} onClick={() => onResponder({ ...respuestas, conflictos: "solo_documento" })} className={BOTON_SECUNDARIO}>
          Solo este documento
        </button>
        <button type="button" disabled={enviando} onClick={() => onResponder({ ...respuestas, conflictos: "actualizar" })} className={BOTON_PRIMARIO}>
          {enviando ? <EstadoProcesando>Confirmando</EstadoProcesando> : "Actualizar la homologación"}
        </button>
      </span>
    }>
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <p>En este municipio {conflictos.length === 1 ? "este rótulo ya estaba homologado" : "estos rótulos ya estaban homologados"} a otro campo:</p>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-ink-150 bg-ink-50">
              <th className={TH}>Rótulo</th>
              <th className={TH}>Homologado a</th>
              <th className={TH}>En este documento</th>
            </tr>
          </thead>
          <tbody>
            {conflictos.map((c) => (
              <tr key={c.llave} className="border-b border-ink-100 last:border-0">
                <td className="px-3 py-2">{c.renglon ? <span className="tabular-nums text-ink-500">{c.renglon} · </span> : null}{c.rotulo}{c.columna ? <span className="text-ink-500"> ({c.columna})</span> : null}</td>
                <td className="px-3 py-2">{nombre(c.campoHomologado)}</td>
                <td className="px-3 py-2 font-semibold text-ink-800">{nombre(c.campoDocumento)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-ink-500">
          «Actualizar la homologación» deja el campo de este documento para las próximas declaraciones del municipio. «Solo este documento» confirma esta así y deja la
          homologación como estaba. En los dos casos esta declaración se guarda con lo que ves.
        </p>
      </div>
    </Modal>
  );
}

function PasarMunicipioModal({ revision, sucio, onClose }: { revision: RevisionIcaVista; sucio: boolean; onClose: () => void }) {
  const router = useRouter();
  const sugerido = revision.municipiosParaPasar.find((m) => m.sugerido);
  const [municipioId, setMunicipioId] = useState(sugerido ? String(sugerido.id) : "");
  const [enviando, setEnviando] = useState(false);
  const opciones = revision.municipiosParaPasar.map((m) => ({ value: String(m.id), label: m.nombre, sublabel: `${m.departamento}${m.sugerido ? " · coincide con lo leído" : ""}` }));

  async function pasar() {
    setEnviando(true);
    const fd = new FormData();
    fd.set("cargueId", String(revision.cargueId));
    fd.set("id", String(revision.id));
    fd.set("municipioId", municipioId);
    try {
      const r = await pasarDeclaracionIcaAMunicipio({}, fd);
      if (r.ok) {
        notifySuccess(r.message ?? "Declaración pasada.");
        onClose();
        router.refresh();
      } else notifyError(r.message ?? "No se pudo pasar la declaración.");
    } catch {
      notifyError("No se pudo pasar la declaración. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Pasar a otro municipio" size="lg" footer={
      <button type="button" disabled={!municipioId || enviando} onClick={pasar} className={BOTON_PRIMARIO}>
        {enviando ? <EstadoProcesando>Pasando</EstadoProcesando> : "Pasar la declaración"}
      </button>
    }>
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <p>
          Hoy está en <span className="font-semibold">{revision.municipio}</span>. El documento dice: <span className="font-semibold">{revision.cabeceraLeida.entidad ?? "no se leyó la entidad"}</span>.
        </p>
        <SelectBuscable opciones={opciones} value={municipioId} onChange={setMunicipioId} placeholder="Busca el municipio" ariaLabel="Municipio" />
        <p className="text-ink-500">
          Si el municipio no está en el cargue ni en la configuración del cliente, se agrega a los dos. Los renglones se vuelven a proponer con la homologación del municipio nuevo.
        </p>
        {sucio && <Alerta nivel="accion" rotulo="Cambios sin guardar" titulo="Lo que cambiaste y no guardaste se pierde al pasarla" />}
      </div>
    </Modal>
  );
}

/**
 * «Leer de nuevo con el modelo capaz»: con confirmación, vuelve a leer el original guardado con el modelo
 * capaz y reemplaza la lectura. Si falla, la declaración sigue como estaba.
 */
function ReleerModal({
  revision,
  modeloCapaz,
  conCambiosAMano,
  onClose,
  onReleida,
}: {
  revision: RevisionIcaVista;
  modeloCapaz: string;
  conCambiosAMano: boolean;
  onClose: () => void;
  onReleida: () => void;
}) {
  const [enviando, setEnviando] = useState(false);

  async function releer() {
    setEnviando(true);
    const fd = new FormData();
    fd.set("cargueId", String(revision.cargueId));
    fd.set("id", String(revision.id));
    try {
      const r = await releerDeclaracionIcaConModeloCapaz({}, fd);
      if (r.ok) {
        notifySuccess(r.message ?? "Declaración leída de nuevo.");
        onClose();
        onReleida();
      } else notifyError(r.message ?? "No se pudo leer de nuevo la declaración.");
    } catch {
      notifyError("No se pudo leer de nuevo la declaración. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Leer de nuevo con el modelo capaz" size="md" footer={
      <button type="button" disabled={enviando} onClick={releer} className={BOTON_PRIMARIO}>
        {enviando ? <EstadoProcesando>Leyendo con el modelo capaz</EstadoProcesando> : <><Icon name="ai" size={14} /> Sí, leer de nuevo</>}
      </button>
    }>
      <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <p>
          Se vuelve a leer el original ({revision.nombreArchivo}) con <span className="font-semibold">{modeloCapaz}</span>. Hoy está leída con {revision.modeloLectura}.
        </p>
        <p className="text-ink-500">
          Sirve cuando la IA leyó mal un valor o un rótulo: el modelo capaz lee con más cuidado, pero tarda más (hasta un par de minutos) y cuesta más. La declaración queda
          como recién cargada: renglones con la homologación de hoy y controles de nuevo. Si la lectura falla, sigue como estaba.
        </p>
        {conCambiosAMano ? (
          <Alerta nivel="accion" rotulo="Se pierde" titulo="Lo que hiciste a mano en esta declaración se pierde">
            Las correcciones, los renglones clasificados a mano, lo marcado «No viene» y el tipo de las sanciones.
          </Alerta>
        ) : null}
      </div>
    </Modal>
  );
}

function ReabrirModal({ revision, onClose }: { revision: RevisionIcaVista; onClose: () => void }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function reabrir() {
    setEnviando(true);
    const fd = new FormData();
    fd.set("id", String(revision.id));
    fd.set("motivo", motivo);
    try {
      const r = await reabrirDeclaracionIca({}, fd);
      if (r.ok) {
        notifySuccess(r.message ?? "Declaración reabierta.");
        onClose();
        router.refresh();
      } else notifyError(r.message ?? "No se pudo reabrir la declaración.");
    } catch {
      notifyError("No se pudo reabrir la declaración. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Reabrir declaración" size="md" footer={
      <button type="button" disabled={enviando || motivo.trim() === ""} onClick={reabrir} className={BOTON_PRIMARIO}>
        {enviando ? <EstadoProcesando>Reabriendo</EstadoProcesando> : <><Icon name="edit" size={14} /> Sí, reabrir</>}
      </button>
    }>
      <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <p>
          La declaración de <span className="font-semibold text-ink-900">{revision.municipio}</span> ({revision.nombreArchivo}) vuelve a «Por confirmar» con todo lo que tiene: la
          clasificación de los renglones, lo escrito a mano, los «No viene» y la cabecera. Corriges lo que haga falta y la confirmas de nuevo; el archivo no se vuelve a leer.
        </p>
        <p className="text-ink-500">
          Mientras tanto no cuenta como confirmada en Completitud, Valores, Oportunidad ni en el Excel. La reapertura queda en la declaración y en la bitácora.
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-medium text-ink-600">Motivo</span>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="Por ejemplo: la fecha de presentación quedó mal escrita."
            className="rounded-md border border-ink-200 px-2 py-1.5 text-[12.5px] outline-none focus:border-blue-400"
          />
        </label>
      </div>
    </Modal>
  );
}

function DescartarModal({ revision, onClose }: { revision: RevisionIcaVista; onClose: () => void }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const confirmada = revision.estadoDeclaracion === "confirmado";

  async function descartar() {
    setEnviando(true);
    const fd = new FormData();
    fd.set("id", String(revision.id));
    fd.set("motivo", motivo);
    try {
      const r = await descartarDeclaracionIca({}, fd);
      if (r.ok) {
        notifySuccess(r.message ?? "Declaración descartada.");
        router.push(`/impuestos/autoreteica/${revision.cargueId}`);
        router.refresh();
      } else notifyError(r.message ?? "No se pudo descartar la declaración.");
    } catch {
      notifyError("No se pudo descartar la declaración. Vuelve a intentarlo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Descartar declaración" size="md" footer={
      <button type="button" disabled={enviando} onClick={descartar} className={BOTON_PELIGRO}>
        {enviando ? <EstadoProcesando>Descartando</EstadoProcesando> : <><Icon name="trash" size={14} /> Sí, descartar</>}
      </button>
    }>
      <div className="flex flex-col gap-2 text-[12.5px] text-ink-700">
        <p>
          Se descarta la declaración de <span className="font-semibold text-ink-900">{revision.municipio}</span> ({revision.nombreArchivo}){confirmada ? ", que está confirmada" : ""}.
        </p>
        <p className="text-ink-500">
          Deja de contar y el archivo se puede volver a cargar. {confirmada ? "Sus valores confirmados dejan de usarse; la homologación aprendida se conserva. " : ""}El descarte queda en la bitácora.
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-medium text-ink-600">Motivo (opcional)</span>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} rows={2} className="rounded-md border border-ink-200 px-2 py-1.5 text-[12.5px] outline-none focus:border-blue-400" />
        </label>
      </div>
    </Modal>
  );
}
