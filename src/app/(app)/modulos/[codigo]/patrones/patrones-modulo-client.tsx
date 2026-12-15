"use client";

// Lista de patrones de archivo de un módulo, agrupada por aplicativo, con sus versiones.
import { Fragment, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardHeader, Chip, EmptyState } from "@/components/ui";
import { Icon } from "@/components/icons";
import { BarraPestanas, Pestana } from "@/components/pestanas";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { mensajeMuestraPatronMuyGrande } from "@/lib/modulos/limites-archivo";
import type { PatronAplicativoVm, VersionPatronVm } from "@/lib/modulos/patrones/servidor";
import { ETIQUETA_ESTADO_PATRON, FILAS_DATOS_MUESTRA, motivoNoBorrable, motivoNoEditable } from "@/lib/modulos/patrones/version";
import { asignarClienteMuestraVersionPatron, borrarVersionPatron, cambiarEstadoVersionPatron, declararContenidoVersion, declararTipoFormatoVersion, generarMuestraRecortadaVersion, subirMuestraVersionPatron } from "@/app/actions/patrones-modulo";
import { Modal } from "@/components/modal";
import { CampoClienteMuestra, type ClienteMuestra } from "./campo-cliente-muestra";
import { DescripcionVersion } from "../descripcion-version";
import { ResumenLecturaEstructurada } from "../resumen-lectura-estructurada";
import { UsoVersionPatron } from "./uso-version-patron";
import { BuscadorListado } from "../listado-compartido";
import { filtrarPatrones } from "@/lib/modulos/busqueda-listas";
import type { OpcionContenido } from "@/lib/modulos/patrones/contenido-version";
import { esTipoFormatoDeclarable, INFO_TIPO_FORMATO, nivelDeTipoFormato, TIPOS_FORMATO_DECLARABLES, type TipoFormatoCartera } from "@/lib/modulos/cartera/tipo-formato";

const TONO_ESTADO = { aprobada: "ok", pendiente: "warn", validada_cliente: "blue", inactiva: "ink" } as const;

const BANDEJAS = ["Por revisar", "En uso", "Inactivos"] as const;
type Bandeja = typeof BANDEJAS[number];
function pertenece(version: VersionPatronVm, bandeja: Bandeja) {
  if (bandeja === "Por revisar") return version.estado === "pendiente" || version.estado === "validada_cliente";
  if (bandeja === "En uso") return version.estado === "aprobada" || version.estado === "validada_cliente" || (version.estado === "pendiente" && version.clienteOrigenNombre != null);
  return version.estado === "inactiva";
}

const botonAccion = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-40";

function tamano(bytes: number | null): string {
  if (bytes == null) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function PatronesModuloClient({
  moduloCodigo,
  moduloLabel,
  patrones,
  puedeAdministrar,
  contenidos = [],
  clientes = [],
}: {
  moduloCodigo: string;
  moduloLabel: string;
  patrones: PatronAplicativoVm[];
  puedeAdministrar: boolean;
  /** Ingresos y Activos fijos: lo que se puede declarar en «Qué trae» (vacía en los demás). */
  contenidos?: readonly OpcionContenido[];
  /** Para «Cliente de la muestra» (solo llega a quien administra patrones). */
  clientes?: ClienteMuestra[];
}) {
  const ruta = `/modulos/${moduloCodigo.toLowerCase()}/patrones`;
  const [bandeja, setBandeja] = useState<Bandeja>(() => patrones.some((p) => p.versiones.some((v) => pertenece(v, "Por revisar"))) ? "Por revisar" : "En uso");
  const [busqueda, setBusqueda] = useState("");
  // El buscador filtra antes que la pestaña: el conteo de cada pestaña dice dónde quedó lo buscado.
  const encontrados = filtrarPatrones(patrones, busqueda);
  const visibles = encontrados.map((p) => ({ ...p, versiones: p.versiones.filter((v) => pertenece(v, bandeja)) })).filter((p) => p.versiones.length > 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 max-w-3xl text-[12px] leading-relaxed text-ink-500">
          {`Cada versión define cómo se lee el archivo de ${moduloLabel.toLowerCase()}. Al aprobarla se ofrece a todos los clientes del aplicativo. Los patrones se crean solo aquí: un archivo que no coincide con ninguno no se carga hasta que haya uno.`}
        </p>
        {puedeAdministrar && (
          <Link href={`${ruta}/nueva`} className="whitespace-nowrap rounded-md bg-navy-700 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-navy-600">
            Nuevo patrón
          </Link>
        )}
      </div>

      <BarraPestanas etiqueta="Estado de los patrones">
        {BANDEJAS.map((nombre) => {
          const cantidad = encontrados.reduce((n, p) => n + p.versiones.filter((v) => pertenece(v, nombre)).length, 0);
          return <Pestana key={nombre} activa={bandeja === nombre} onClick={() => setBandeja(nombre)} label={nombre} conteo={cantidad} />;
        })}
      </BarraPestanas>

      {patrones.length > 0 && (
        <BuscadorListado busqueda={busqueda} setBusqueda={setBusqueda} etiqueta="Buscar por aplicativo, versión, hoja, columna, archivo de muestra o cliente" />
      )}

      {visibles.length === 0 ? (
        <Card>
          {busqueda.trim() !== "" && patrones.length > 0 ? (
            <EmptyState
              icon="doc"
              title={`Ningún patrón ${bandeja.toLowerCase()} coincide con la búsqueda`}
              description="Mira el conteo de las otras pestañas o prueba con otra palabra: el aplicativo, «v3», la hoja, un título de columna, el archivo de muestra o el cliente."
            />
          ) : (
            <EmptyState
              icon="doc"
              title={patrones.length ? `Sin patrones ${bandeja.toLowerCase()}` : "Todavía no hay patrones para este módulo"}
              description="Crea un patrón a partir de una muestra del aplicativo con «Nuevo patrón»."
            />
          )}
        </Card>
      ) : (
        visibles.map((patron) => (
          <GrupoAplicativo key={patron.erp.id} patron={patron} ruta={ruta} puedeAdministrar={puedeAdministrar} contenidos={contenidos} clientes={clientes} moduloLabel={moduloLabel} />
        ))
      )}
    </div>
  );
}

function GrupoAplicativo({ patron, ruta, puedeAdministrar, contenidos, clientes, moduloLabel }: { patron: PatronAplicativoVm; ruta: string; puedeAdministrar: boolean; contenidos: readonly OpcionContenido[]; clientes: ClienteMuestra[]; moduloLabel: string }) {
  // Varias versiones pueden quedar abiertas a la vez para compararlas.
  const [abiertas, setAbiertas] = useState<ReadonlySet<number>>(() => new Set());
  const alternar = (id: number) =>
    setAbiertas((actual) => {
      const siguiente = new Set(actual);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  const aprobadas = patron.versiones.filter((v) => v.estado === "aprobada").length;
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={`${patron.erp.nombre}${patron.erp.activo ? "" : " (inactivo)"}`}
        right={
          <span className="min-w-0 text-right text-[11.5px] text-ink-500">
            {patron.clientes} cliente{patron.clientes === 1 ? "" : "s"} · {patron.versiones.length} {patron.versiones.length === 1 ? "versión" : "versiones"} · {aprobadas} aprobada{aprobadas === 1 ? "" : "s"}
            {puedeAdministrar && patron.erp.activo && (
              <Link href={`${ruta}/nueva?erp=${patron.erp.id}`} className="ml-3 whitespace-nowrap font-semibold text-blue-700 hover:underline">Nueva versión</Link>
            )}
          </span>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[12px]">
          <thead className="bg-ink-50 text-left text-[10.5px] uppercase tracking-wider text-ink-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Versión</th>
              <th className="px-3 py-2 font-semibold">Formato</th>
              <th className="px-3 py-2 font-semibold">Muestra</th>
              <th className="px-3 py-2 text-right font-semibold">Usos</th>
              <th className="px-3 py-2 font-semibold">Creada</th>
              <th className="px-3 py-2 text-right font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {patron.versiones.map((version) => (
              <Fragment key={version.id}>
                <FilaVersion
                  version={version}
                  erpId={patron.erp.id}
                  erpNombre={patron.erp.nombre}
                  ruta={ruta}
                  puedeAdministrar={puedeAdministrar}
                  contenidos={contenidos}
                  clientes={clientes}
                  abierta={abiertas.has(version.id)}
                  onAlternar={() => alternar(version.id)}
                />
                {abiertas.has(version.id) && (
                  <tr className="border-t border-ink-100 bg-ink-50/60">
                    <td colSpan={6} className="px-4 py-3 text-[11.5px] text-ink-600">
                      <div className="mb-1 font-semibold text-ink-700">Rótulos con que se reconoce el archivo</div>
                      <div className="flex flex-wrap gap-1">
                        {version.rotulos.length === 0
                          ? <span className="italic text-ink-400">Sin rótulos guardados</span>
                          : version.rotulos.map((r, i) => <span key={`${r}-${i}`} className="rounded border border-ink-200 bg-white px-1.5 py-0.5">{r}</span>)}
                      </div>
                      <div className="mt-2"><b>Subtotales y total al pie:</b> {version.totales}</div>
                      {version.lecturaEstructurada && <div className="mt-3 rounded-md border border-ink-200 bg-white p-3"><ResumenLecturaEstructurada reglas={version.lecturaEstructurada} /></div>}
                      {version.evidencia && <div className="mt-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2"><b>Carga confirmada:</b> {version.evidencia.nombreArchivo} · {fmtDateTime(version.evidencia.confirmadoEn)}. El original permanece privado para el cliente.</div>}
                      {version.versionBase != null && <div className="mt-2"><b>Comparada con v{version.versionBase}:</b> {version.diferencias.length ? version.diferencias.join(" · ") : "Sin cambios en las reglas de lectura."}</div>}
                      {version.estado === "validada_cliente" && (
                        <div className="mt-1 text-blue-800">
                          Ya se utiliza para este cliente.{" "}
                          {version.muestra?.recorte
                            ? `Su muestra es una copia del original con su formato (las primeras ${FILAS_DATOS_MUESTRA} filas de datos; nombres y NIT/cédulas de personas ficticios): descárgala, revísala y apruébala para todo el aplicativo, o cámbiala por otra muestra.`
                            : version.muestra
                              ? "Revisa su muestra y apruébala para compartir el formato con todo el aplicativo."
                              : "Para compartir el formato genera la muestra desde el original o sube una, y apruébala."}
                        </div>
                      )}
                      {version.nota && <div className="mt-1 whitespace-pre-line"><b>Nota:</b> {version.nota}</div>}
                      {version.aprobadoPor && <div className="mt-1">Aprobada por {version.aprobadoPor} el {fmtDateTime(version.aprobadoEn)}.</div>}
                      {version.ultimoUsoEn && <div className="mt-1">Último uso: {fmtDateTime(version.ultimoUsoEn)}.</div>}
                      <UsoVersionPatron versionId={version.id} moduloLabel={moduloLabel} vecesUsado={version.vecesUsado} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const NIVEL_FILA = { documento: "un documento", tercero: "un tercero" } as const;

/**
 * Declara el tipo de formato de una versión sin tocar sus columnas. En una aprobada solo se declara
 * una vez (la versión se creó antes de que existiera el tipo); para cambiarlo, versión nueva.
 */
function DeclararTipoModal({ version, onClose }: { version: VersionPatronVm; onClose: () => void }) {
  const router = useRouter();
  const formato = version.formato!;
  // Un formato retirado (por cuenta y NIT) no es una opción: se parte de la primera declarable.
  const retirado = !esTipoFormatoDeclarable(formato.tipo);
  const [tipo, setTipo] = useState<TipoFormatoCartera>(retirado ? TIPOS_FORMATO_DECLARABLES[0] : formato.tipo);
  const [guardando, startGuardar] = useTransition();
  const nivelNuevo = nivelDeTipoFormato(tipo);
  const cambiaNivel = nivelNuevo !== formato.nivel;
  const guardar = () => {
    startGuardar(async () => {
      const r = await declararTipoFormatoVersion({ id: version.id, actualizadoEn: version.actualizadoEn, tipoFormato: tipo });
      if (!r.ok) { notifyError(r.message ?? "No se pudo declarar el tipo de formato."); return; }
      notifySuccess(r.message ?? "Tipo de formato declarado.");
      onClose();
      router.refresh();
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Tipo de formato · v${version.version}`}
      size="md"
      footer={
        <button type="button" disabled={guardando} onClick={guardar} className="rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60">
          {guardando ? "Guardando…" : formato.declarado ? "Cambiar tipo" : "Declarar tipo"}
        </button>
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <p className="text-[12px] leading-relaxed text-ink-600">
          {formato.declarado
            ? <>Hoy es <b>{formato.etiqueta.toLowerCase()}</b>.</>
            : <>La versión no lo declara; por su mapeo parece <b>{formato.etiqueta.toLowerCase()}</b>.</>}{" "}
          Las columnas no cambian. Lo que declares rige desde el próximo archivo: los cargues ya hechos conservan su lectura.
          {retirado && " Ese formato ya no se acepta: sin documento ni edades no hay con qué validar el auxiliar, así que esta versión no lee ningún archivo y no se puede aprobar."}
          {version.estado !== "pendiente" && " En una versión aprobada o inactiva el tipo se declara una sola vez."}
        </p>
        <fieldset className="flex flex-col gap-2">
          {TIPOS_FORMATO_DECLARABLES.map((t) => (
            <label key={t} className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 ${tipo === t ? "border-blue-400 bg-blue-50" : "border-ink-150"}`}>
              <input type="radio" name={`tipo-${version.id}`} checked={tipo === t} onChange={() => setTipo(t)} className="mt-0.5" />
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">
                  {INFO_TIPO_FORMATO[t].etiqueta}
                  {t === formato.tipo && !formato.declarado && <span className="ml-1 text-[11px] font-normal text-ink-400">(sugerido)</span>}
                </span>
                <span className="text-[11.5px] text-ink-500">{INFO_TIPO_FORMATO[t].fila}.</span>
                <span className="text-[11.5px] text-ink-500">Se valida: {INFO_TIPO_FORMATO[t].controles.join("; ").toLowerCase()}.</span>
              </span>
            </label>
          ))}
        </fieldset>
        {cambiaNivel && (
          <p className="rounded-md border border-warn-500 bg-warn-100 px-3 py-2 text-[11.5px] leading-relaxed text-warn-700">
            Hoy cada fila de este formato se lee como {NIVEL_FILA[formato.nivel]}; con este tipo se leerá como {NIVEL_FILA[nivelNuevo]}.
            Cambia qué suma en el período y qué entra como control. Confírmalo con la muestra antes de guardar.
          </p>
        )}
      </div>
    </Modal>
  );
}

/**
 * Declara qué trae el archivo de una versión (Ingresos y Activos fijos). En cualquier estado: no toca
 * el mapeo ni cómo se lee, solo lo que se muestra y el aviso de la carga.
 */
function DeclararContenidoModal({
  version,
  actual,
  segunCargues,
  opciones,
  erpNombre,
  onClose,
}: {
  version: VersionPatronVm;
  actual: string | null;
  /** Sin declarar: lo que ya se cargó con ella. */
  segunCargues: string | null;
  opciones: readonly OpcionContenido[];
  erpNombre: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [contenido, setContenido] = useState<string | null>(actual);
  const [guardando, startGuardar] = useTransition();
  const guardar = () => {
    startGuardar(async () => {
      const r = await declararContenidoVersion({ id: version.id, actualizadoEn: version.actualizadoEn, contenido });
      if (!r.ok) { notifyError(r.message ?? "No se pudo declarar qué trae el archivo."); return; }
      notifySuccess(r.message ?? "Qué trae el archivo quedó declarado.");
      onClose();
      router.refresh();
    });
  };
  const todas: { id: string | null; texto: string; detalle: string }[] = [
    ...opciones.map((o) => ({ id: o.id, texto: o.texto, detalle: o.id === actual ? "Es lo declarado hoy." : "" })),
    { id: null, texto: "Sin declarar", detalle: "El formato sirve para varios contenidos: se muestra lo que se ha cargado con esta versión." },
  ];
  return (
    <Modal
      open
      onClose={onClose}
      title={`Qué trae el archivo · ${erpNombre} v${version.version}`}
      size="md"
      footer={
        <button type="button" disabled={guardando || contenido === actual} onClick={guardar} className="rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60">
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px] text-ink-700">
        <p className="text-[12px] leading-relaxed text-ink-600">
          Se muestra junto a la versión, aquí y en la carga, para reconocerla. No cambia cómo se lee el archivo: la carga sigue
          preguntando «¿Qué trae este archivo?» y, si se responde otra cosa, avisa sin detenerse.
          {segunCargues && <> Esta versión no lo declara; <b>{segunCargues}</b>.</>}
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Qué trae el archivo de esta versión</legend>
          {todas.map((o) => (
            <label key={o.id ?? "sin-declarar"} className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 ${contenido === o.id ? "border-blue-400 bg-blue-50" : "border-ink-150"}`}>
              <input type="radio" name={`contenido-${version.id}`} checked={contenido === o.id} onChange={() => setContenido(o.id)} className="mt-0.5" />
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{o.texto}</span>
                {o.detalle && <span className="text-[11.5px] text-ink-500">{o.detalle}</span>}
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </Modal>
  );
}

/**
 * «Indicar cliente» (21/Oct/2026): de qué cliente es la muestra de una versión que ya la tenía sin
 * ese dato. Opcional y solo de consulta; una vez guardado no se cambia desde aquí.
 */
function IndicarClienteMuestraModal({
  version,
  clientes,
  inicial,
  onClose,
}: {
  version: VersionPatronVm;
  clientes: ClienteMuestra[];
  inicial: number | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [clienteId, setClienteId] = useState<number | null>(inicial);
  const [guardando, startGuardar] = useTransition();
  const guardar = () => {
    if (clienteId == null) return;
    startGuardar(async () => {
      const r = await asignarClienteMuestraVersionPatron(version.id, clienteId);
      if (!r.ok) { notifyError(r.message ?? "No se pudo guardar el cliente de la muestra."); return; }
      notifySuccess(r.message ?? "Cliente de la muestra guardado.");
      onClose();
      router.refresh();
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cliente de la muestra · v${version.version}`}
      size="md"
      footer={
        <button type="button" disabled={guardando || clienteId == null} onClick={guardar} className={`${botonAccion} bg-navy-700 text-white`}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      }
    >
      <div className="space-y-3 text-[12.5px] text-ink-600">
        <p>
          ¿De qué cliente es <b>{version.muestra?.nombre ?? "la muestra"}</b>? Queda solo como consulta: el patrón no se limita a ese cliente.
          Una vez guardado no se cambia desde aquí; si se reemplaza la muestra, se vuelve a pedir.
        </p>
        <CampoClienteMuestra clientes={clientes} value={clienteId} onChange={setClienteId} />
      </div>
    </Modal>
  );
}

/** Confirma el borrado de una versión pendiente o inactiva. Se cierra solo con la X. */
function BorrarVersionModal({ version, erpNombre, onClose }: { version: VersionPatronVm; erpNombre: string; onClose: () => void }) {
  const router = useRouter();
  const [borrando, startBorrar] = useTransition();
  const borrar = () => {
    startBorrar(async () => {
      const r = await borrarVersionPatron({ id: version.id });
      if (!r.ok) { notifyError(r.message ?? "No se pudo borrar la versión."); return; }
      notifySuccess(r.message ?? "Versión borrada.");
      onClose();
      router.refresh();
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Borrar versión · ${erpNombre} v${version.version}`}
      size="md"
      footer={
        <button type="button" disabled={borrando} onClick={borrar} className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-err-400 disabled:opacity-60">
          <Icon name="trash" size={12} />{borrando ? "Borrando…" : "Borrar versión"}
        </button>
      }
    >
      <div className="flex flex-col gap-2 text-[12.5px] leading-relaxed text-ink-700">
        <p>
          Se borra la versión <b>v{version.version}</b> ({ETIQUETA_ESTADO_PATRON[version.estado].toLowerCase()}
          {version.clienteOrigenNombre && version.estado === "pendiente" ? <>, solo para {version.clienteOrigenNombre}</> : null})
          {version.muestra ? <> y su muestra <b>{version.muestra.nombre}</b></> : null}. No se puede deshacer.
        </p>
        <p className="text-[12px] text-ink-600">
          {version.vecesUsado > 0
            ? <>Se usó en {version.vecesUsado === 1 ? "un cargue" : `${version.vecesUsado} cargues`}: esos datos no cambian, porque cada cargue guarda su propio mapeo. </>
            : null}
          Los próximos archivos con este formato ya no se reconocerán con esta versión.
        </p>
      </div>
    </Modal>
  );
}

function FilaVersion({
  version,
  erpId,
  erpNombre,
  ruta,
  puedeAdministrar,
  contenidos,
  clientes,
  abierta,
  onAlternar,
}: {
  version: VersionPatronVm;
  erpId: number;
  erpNombre: string;
  ruta: string;
  puedeAdministrar: boolean;
  contenidos: readonly OpcionContenido[];
  clientes: ClienteMuestra[];
  abierta: boolean;
  onAlternar: () => void;
}) {
  const router = useRouter();
  const [ocupado, startAccion] = useTransition();
  const archivoRef = useRef<HTMLInputElement>(null);
  const [declarando, setDeclarando] = useState(false);
  const [declarandoContenido, setDeclarandoContenido] = useState(false);
  const [borrandoVersion, setBorrandoVersion] = useState(false);
  // La muestra elegida espera en un modal: hay que decir de qué cliente es (y, en una versión local,
  // confirmar que se puede compartir) antes de subirla.
  const [muestraElegida, setMuestraElegida] = useState<File | null>(null);
  const [compartibleConfirmada, setCompartibleConfirmada] = useState(false);
  const [clienteMuestraId, setClienteMuestraId] = useState<number | null>(null);
  const [indicandoCliente, setIndicandoCliente] = useState(false);
  // Preselección: el cliente para el que es la versión, si está en la lista.
  const clienteSugerido = version.clienteOrigenId != null && clientes.some((c) => c.id === version.clienteOrigenId) ? version.clienteOrigenId : null;

  const cambiarEstado = (estado: "aprobada" | "inactiva" | "validada_cliente") => {
    startAccion(async () => {
      const r = await cambiarEstadoVersionPatron({ id: version.id, estado });
      if (r.ok) notifySuccess(r.message ?? "Versión actualizada.");
      else notifyError(r.message ?? "No se pudo actualizar la versión.");
      router.refresh();
    });
  };
  const subirMuestra = (archivo: File, clienteId: number, compartible = false) => {
    startAccion(async () => {
      const fd = new FormData();
      fd.set("versionId", String(version.id));
      fd.set("archivo", archivo);
      fd.set("muestraClienteId", String(clienteId));
      if (compartible) fd.set("muestraCompartible", "1");
      const r = await subirMuestraVersionPatron(fd);
      if (r.ok) notifySuccess(r.message ?? "Muestra guardada.");
      else notifyError(r.message ?? "No se pudo guardar la muestra.");
      router.refresh();
    });
  };

  const generarMuestra = () => {
    startAccion(async () => {
      const r = await generarMuestraRecortadaVersion(version.id);
      if (r.ok) notifySuccess(r.message ?? "Muestra generada.");
      else notifyError(r.message ?? "No se pudo generar la muestra.");
      router.refresh();
    });
  };

  const pendiente = version.estado === "pendiente";
  const local = version.estado === "validada_cliente";
  const reactivarLocal = version.estado === "inactiva" && version.evidencia != null && version.aprobadoEn == null;
  const noEditable = motivoNoEditable({ estado: version.estado, conMuestra: version.muestra != null });
  // Una pendiente cambia su tipo cuando quiera; las demás solo lo declaran si no lo tenían.
  const puedeDeclararTipo = version.formato != null && (pendiente || !version.formato.declarado);
  return (
    <tr className="border-t border-ink-100 align-top">
      <td className="px-3 py-2.5">
        <button type="button" onClick={onAlternar} aria-expanded={abierta} className="inline-flex items-center gap-1 font-semibold text-ink-800">
          <Icon name={abierta ? "chev-d" : "chev-r"} size={12} />v{version.version}
        </button>
        <div className="mt-1"><Chip label={ETIQUETA_ESTADO_PATRON[version.estado]} tone={TONO_ESTADO[version.estado]} /></div>
        {version.clienteOrigenNombre && (pendiente || local) && (
          <div className="mt-1 text-[10.5px] text-ink-400">Solo para {version.clienteOrigenNombre}</div>
        )}
      </td>
      <td className="px-3 py-2.5 text-ink-600">
        <div>Hoja «{version.hoja}» · encabezado fila {version.filaEncabezado} · datos desde fila {version.primeraFilaDatos}</div>
        {version.formato && (
          <div className="mt-1">
            <Chip
              label={`${version.formato.declarado ? version.formato.etiqueta : `Sin declarar · parece ${version.formato.etiqueta.toLowerCase()}`}${esTipoFormatoDeclarable(version.formato.tipo) ? "" : " · ya no se acepta"}`}
              tone={version.formato.declarado ? "blue" : "warn"}
            />
          </div>
        )}
        <div className="mt-1">
          <DescripcionVersion contenido={version.contenido} resumen={version.resumen} sinDeclarar={version.contenido ? "Sin declarar" : undefined} />
        </div>
        <div className="mt-1 text-[11px] text-ink-500">{version.resumenColumnas || "—"}</div>
      </td>
      <td className="px-3 py-2.5">
        {version.muestra ? (
          <span className="text-ink-600" title={version.muestra.nombre}>
            {/* La descarga quien ve la lista, no solo el administrador. */}
            <a
              href={`/api/modulos/patrones/muestras/${version.id}`}
              download
              title={`Descargar la muestra · ${version.muestra.nombre}`}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
            >
              <Icon name="download" size={11} />
              {version.muestra.nombre.length > 28 ? `${version.muestra.nombre.slice(0, 27)}…` : version.muestra.nombre}
            </a>
            <span className="ml-1 text-[10.5px] text-ink-400">{tamano(version.muestra.tamanoBytes)}</span>
            {/* De qué cliente salió el archivo: solo de consulta, no limita la versión a ese cliente. */}
            {version.muestra.cliente ? (
              <span className="mt-0.5 block text-[10.5px] text-ink-500" title="De qué cliente es el archivo de la muestra. Es solo de consulta: el patrón no queda limitado a ese cliente.">
                Muestra de {version.muestra.cliente}
              </span>
            ) : puedeAdministrar && (
              <button type="button" disabled={ocupado} onClick={() => { setClienteMuestraId(clienteSugerido); setIndicandoCliente(true); }} className="mt-0.5 block text-[10.5px] font-semibold text-blue-700 hover:underline disabled:opacity-60">
                Indicar cliente
              </button>
            )}
            {version.muestra.recorte && (
              <span className="mt-1 block" title={`Copia del original del cargue con su formato: las primeras ${FILAS_DATOS_MUESTRA} filas de datos, con nombres y NIT/cédulas de personas ficticios; verificada contra el patrón.`}>
                <Chip label="Copia del original" tone="blue" />
              </span>
            )}
          </span>
        ) : (
          <Chip label="Sin muestra" tone="warn" />
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-ink-600">
        {/* El número abre el detalle, donde se ve quién la usa. */}
        {version.vecesUsado > 0 ? (
          <button type="button" onClick={onAlternar} aria-expanded={abierta} title="Ver quién la usa" className="font-semibold text-blue-700 hover:underline">
            {version.vecesUsado}
          </button>
        ) : 0}
      </td>
      <td className="px-3 py-2.5 text-ink-500">
        <div>{fmtDate(version.creadoEn)}</div>
        <div className="text-[10.5px]">{version.creadoPor ?? "—"}</div>
      </td>
      <td className="px-3 py-2.5">
        {puedeAdministrar ? (
          <div className="flex flex-wrap justify-end gap-1">
            {version.estado !== "aprobada" && (
              <button
                type="button"
                disabled={ocupado || (!reactivarLocal && !version.muestra)}
                title={version.muestra || reactivarLocal ? undefined : "Sube la muestra antes de aprobar"}
                onClick={() => cambiarEstado(reactivarLocal ? "validada_cliente" : "aprobada")}
                className={`${botonAccion} border-ok-500 text-ok-700 hover:bg-ok-100`}
              >
                <Icon name="check" size={11} />{reactivarLocal ? "Reactivar para cliente" : version.estado === "inactiva" ? "Reactivar" : "Aprobar"}
              </button>
            )}
            {puedeDeclararTipo && (
              <button type="button" disabled={ocupado} onClick={() => setDeclarando(true)} className={`${botonAccion} ${version.formato?.declarado ? "border-ink-200 text-ink-700 hover:bg-ink-50" : "border-warn-500 text-warn-700 hover:bg-warn-100"}`}>
                <Icon name="edit" size={11} />{version.formato?.declarado ? "Cambiar tipo" : "Declarar tipo"}
              </button>
            )}
            {version.contenido && contenidos.length > 0 && (
              <button
                type="button"
                disabled={ocupado}
                title="Qué trae el archivo de esta versión: se muestra aquí y en la carga. No cambia cómo se lee."
                onClick={() => setDeclarandoContenido(true)}
                className={`${botonAccion} border-ink-200 text-ink-700 hover:bg-ink-50`}
              >
                <Icon name="edit" size={11} />{version.contenido.declarado ? "Cambiar qué trae" : "Declarar qué trae"}
              </button>
            )}
            {noEditable == null ? (
              <Link href={`${ruta}/${version.id}`} className={`${botonAccion} border-ink-200 text-ink-700 hover:bg-ink-50`}>
                <Icon name="edit" size={11} />Editar
              </Link>
            ) : (
              <button type="button" disabled title={noEditable} className={`${botonAccion} border-ink-200 text-ink-700`}>
                <Icon name="edit" size={11} />Editar
              </button>
            )}
            {version.evidencia && ((local && !version.muestra) || version.muestra?.recorte) && (
              <button type="button" disabled={ocupado} onClick={generarMuestra} title="Copia del original del cargue con su formato: las primeras filas de datos, con nombres y NIT/cédulas de personas ficticios" className={`${botonAccion} border-blue-300 text-blue-800 hover:bg-blue-50`}>
                <Icon name="doc" size={11} />{version.muestra ? "Regenerar muestra" : "Generar muestra"}
              </button>
            )}
            {(pendiente || local) && (
              <>
                <button type="button" disabled={ocupado} onClick={() => archivoRef.current?.click()} className={`${botonAccion} border-ink-200 text-ink-700 hover:bg-ink-50`}>
                  <Icon name="upload" size={11} />{version.muestra ? "Cambiar muestra" : "Subir muestra"}
                </button>
                <input
                  ref={archivoRef}
                  type="file"
                  accept=".xlsx,.xlsm,.xls,.xlsb,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const archivo = e.target.files?.[0];
                    e.target.value = "";
                    if (!archivo) return;
                    const muyGrande = mensajeMuestraPatronMuyGrande(archivo.size);
                    if (muyGrande) { notifyError(muyGrande); return; }
                    setCompartibleConfirmada(false);
                    setClienteMuestraId(clienteSugerido);
                    setMuestraElegida(archivo);
                  }}
                />
              </>
            )}
            {(version.muestra || local) && (
              <Link href={`${ruta}/nueva?erp=${erpId}&base=${version.id}`} className={`${botonAccion} border-ink-200 text-ink-700 hover:bg-ink-50`}>
                <Icon name="plus" size={11} />Nueva a partir de esta
              </Link>
            )}
            {version.estado !== "inactiva" && (
              <button type="button" disabled={ocupado} onClick={() => cambiarEstado("inactiva")} className={`${botonAccion} border-err-100 text-err-700 hover:bg-err-50`}>
                <Icon name="x" size={11} />Desactivar
              </button>
            )}
            {motivoNoBorrable(version) == null && (
              <button type="button" disabled={ocupado} onClick={() => setBorrandoVersion(true)} className={`${botonAccion} border-err-100 text-err-700 hover:bg-err-50`}>
                <Icon name="trash" size={11} />Borrar
              </button>
            )}
          </div>
        ) : (
          <span className="block text-right text-[11px] text-ink-400">—</span>
        )}
        {declarando && <DeclararTipoModal version={version} onClose={() => setDeclarando(false)} />}
        {declarandoContenido && version.contenido && (
          <DeclararContenidoModal version={version} actual={version.contenido.declarado} segunCargues={version.contenido.declarado ? null : version.contenido.texto} opciones={contenidos} erpNombre={erpNombre} onClose={() => setDeclarandoContenido(false)} />
        )}
        {borrandoVersion && <BorrarVersionModal version={version} erpNombre={erpNombre} onClose={() => setBorrandoVersion(false)} />}
        {muestraElegida && (
          <Modal
            open
            title={local ? "Muestra para compartir el formato" : version.muestra ? "Cambiar la muestra" : "Subir la muestra"}
            onClose={() => setMuestraElegida(null)}
            footer={
              <button
                type="button"
                disabled={ocupado || clienteMuestraId == null || (local && !compartibleConfirmada)}
                className={`${botonAccion} bg-navy-700 text-white`}
                onClick={() => {
                  if (clienteMuestraId == null) return;
                  const archivo = muestraElegida;
                  setMuestraElegida(null);
                  subirMuestra(archivo, clienteMuestraId, local);
                }}
              >
                Probar y guardar muestra
              </button>
            }
          >
            <div className="space-y-3 text-[12.5px] text-ink-600">
              <p>
                Se probará <b>{muestraElegida.name}</b> con {local ? "la estructura confirmada. El original privado del cliente permanece separado." : "el formato de esta versión."}
              </p>
              <CampoClienteMuestra clientes={clientes} value={clienteMuestraId} onChange={setClienteMuestraId} />
              {local && (
                <label className="flex items-start gap-2"><input type="checkbox" checked={compartibleConfirmada} onChange={(e) => setCompartibleConfirmada(e.target.checked)} className="mt-0.5" /><span>Esta muestra no contiene información privada y puede compartirse con los usuarios del aplicativo al aprobar el patrón.</span></label>
              )}
            </div>
          </Modal>
        )}
        {indicandoCliente && <IndicarClienteMuestraModal version={version} clientes={clientes} inicial={clienteMuestraId} onClose={() => setIndicandoCliente(false)} />}
      </td>
    </tr>
  );
}
