"use client";

// Adjuntar el auxiliar de ingresos a un cargue de AutoReteICA: se sube por partes (puede pesar decenas
// de MB), se comprueban la hoja y las columnas, y se lee.

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Alerta } from "@/components/alerta";
import { CampoArchivo } from "@/components/campo-archivo";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { adjuntarAuxiliarIca, previsualizarAuxiliarIca } from "@/app/actions/autoreteica-conciliacion";
import { cancelarArchivoBalanceTemporal, cargarArchivoBalanceTemporal, esCancelacionCarga } from "@/lib/balance/carga-archivo-cliente";
import { generarUuidV4Cliente } from "@/lib/balance/uuid-cliente";
import { notifySuccess } from "@/lib/client-notifications";
import {
  ETIQUETA_ROL_AUXILIAR_ICA,
  problemaMapeoAuxiliarIca,
  rolesDelMapeoIca,
  textoRangoMesesIca,
  type HojaAuxiliarIca,
  type MapeoAuxiliarIca,
  type RangoMesesIca,
  type RolAuxiliarIca,
  type VistaPreviaAuxiliarIca,
} from "@/lib/impuestos/autoreteica/auxiliar-mapeo";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const CLASE_CAMPO = "h-9 w-full rounded-md border border-ink-200 bg-white px-2 text-[12.5px] text-ink-800 outline-none focus:border-blue-400";

type Paso =
  | { tipo: "archivo" }
  | { tipo: "subiendo"; porcentaje: number }
  | { tipo: "columnas"; loteId: string; vista: VistaPreviaAuxiliarIca; mapeo: MapeoAuxiliarIca; leyendo: boolean };

const ROLES_UBICACION: readonly RolAuxiliarIca[] = ["cuenta", "nombreCuenta", "municipio", "centro", "nombreCentro", "fecha"];
const OBLIGATORIOS: ReadonlySet<RolAuxiliarIca> = new Set(["cuenta", "debito", "credito", "importe"]);

export function AdjuntarAuxiliarModal({ cargueId, anio, mesCorte, onCerrar }: { cargueId: number; anio: number; mesCorte: number; onCerrar: () => void }) {
  const router = useRouter();
  const subida = useRef<{ loteId: string; control: AbortController } | null>(null);
  const [paso, setPaso] = useState<Paso>({ tipo: "archivo" });
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [meses, setMeses] = useState<RangoMesesIca>({ mesDesde: 1, mesHasta: mesCorte });
  const [confirmaMeses, setConfirmaMeses] = useState(false);

  /** Suelta el archivo temporal que ya no se va a usar. */
  const soltar = () => {
    if (!subida.current) return;
    subida.current.control.abort();
    void cancelarArchivoBalanceTemporal(subida.current.loteId);
    subida.current = null;
  };
  const cerrar = () => {
    // La lectura no se puede detener a medias: al terminar, el archivo queda en la pestaña.
    if (paso.tipo !== "columnas" || !paso.leyendo) soltar();
    onCerrar();
  };

  const elegir = async (archivo: File | undefined) => {
    if (!archivo) return;
    soltar();
    setError(null);
    setConfirmaMeses(false);
    if (!/\.xlsx$/i.test(archivo.name)) {
      setPaso({ tipo: "archivo" });
      setError("El auxiliar debe ser un Excel .xlsx. Si el ERP lo entrega en otro formato, ábrelo en Excel y guárdalo como .xlsx.");
      return;
    }
    const loteId = generarUuidV4Cliente();
    const control = new AbortController();
    subida.current = { loteId, control };
    setNombre(archivo.name);
    setPaso({ tipo: "subiendo", porcentaje: 0 });
    try {
      await cargarArchivoBalanceTemporal(archivo, loteId, (porcentaje) => setPaso({ tipo: "subiendo", porcentaje }), control.signal);
      const r = await previsualizarAuxiliarIca({ cargueId, archivoLoteId: loteId });
      if (control.signal.aborted) return;
      const hoja = r.vista?.hojas.find((h) => h.nombre === r.vista?.hojaSugerida);
      if (!r.ok || !r.vista || !hoja) {
        soltar();
        setPaso({ tipo: "archivo" });
        setError(r.message ?? "No se pudo leer el archivo.");
        return;
      }
      setPaso({ tipo: "columnas", loteId, vista: r.vista, mapeo: hoja.mapeo, leyendo: false });
    } catch (e) {
      if (esCancelacionCarga(e) || control.signal.aborted) return;
      soltar();
      setPaso({ tipo: "archivo" });
      setError(e instanceof Error ? e.message : "No se pudo subir el archivo.");
    }
  };

  const leer = async () => {
    if (paso.tipo !== "columnas") return;
    setError(null);
    setPaso({ ...paso, leyendo: true });
    const r = await adjuntarAuxiliarIca({
      cargueId,
      archivoLoteId: paso.loteId,
      mapeo: paso.mapeo,
      meses: paso.mapeo.fecha > 0 ? null : meses,
      confirmaMeses,
    });
    if (!r?.ok) {
      setError(r?.message ?? "No se pudo leer el archivo.");
      setPaso({ ...paso, leyendo: false });
      return;
    }
    subida.current = null;
    notifySuccess("Auxiliar adjuntado", r.message);
    onCerrar();
    router.refresh();
  };

  const problema = paso.tipo === "columnas" ? problemaMapeoAuxiliarIca(paso.mapeo) : null;
  const faltaMeses = paso.tipo === "columnas" && paso.mapeo.fecha === 0 && !confirmaMeses;

  return (
    <Modal
      open
      onClose={cerrar}
      size="4xl"
      title="Adjuntar auxiliar de ingresos"
      footer={
        paso.tipo === "columnas" && (
          <button type="button" onClick={() => void leer()} disabled={paso.leyendo || problema != null || faltaMeses} className={BOTON_PRIMARIO}>
            {paso.leyendo ? <EstadoProcesando>Leyendo el archivo</EstadoProcesando> : <><Icon name="check" size={14} /> Leer y adjuntar</>}
          </button>
        )
      }
    >
      <div className="flex flex-col gap-4 text-[12.5px] text-ink-700">
        {error && <Alerta nivel="bloquea" rotulo="No se adjuntó">{error}</Alerta>}
        <CampoArchivo
          accept=".xlsx"
          aria-label="Auxiliar de ingresos en Excel"
          nombre={nombre || undefined}
          disabled={paso.tipo === "subiendo" || (paso.tipo === "columnas" && paso.leyendo)}
          onChange={(e) => {
            const archivo = e.target.files?.[0];
            e.target.value = "";
            void elegir(archivo);
          }}
          className="rounded-md border border-ink-200 bg-white text-[12.5px]"
        />
        {paso.tipo === "subiendo" && <EstadoProcesando>{paso.porcentaje < 100 ? `Subiendo el archivo: ${paso.porcentaje} %` : "Buscando las columnas"}</EstadoProcesando>}
        {paso.tipo === "columnas" && (
          <>
            <Columnas vista={paso.vista} mapeo={paso.mapeo} deshabilitado={paso.leyendo} onCambiar={(mapeo) => setPaso({ ...paso, mapeo })} />
            {problema && <Alerta nivel="accion" rotulo="Falta una columna">{problema}</Alerta>}
            {paso.mapeo.fecha > 0 ? (
              <p>Se suman los ingresos de {anio} hasta {nombreMes(mesCorte)}, según la fecha de cada fila. Lo posterior no entra.</p>
            ) : (
              <MesesDelArchivo meses={meses} anio={anio} mesCorte={mesCorte} confirmado={confirmaMeses} deshabilitado={paso.leyendo} onCambiar={(m) => { setMeses(m); setConfirmaMeses(false); }} onConfirmar={setConfirmaMeses} />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Columnas({ vista, mapeo, deshabilitado, onCambiar }: { vista: VistaPreviaAuxiliarIca; mapeo: MapeoAuxiliarIca; deshabilitado: boolean; onCambiar: (m: MapeoAuxiliarIca) => void }) {
  const hoja = vista.hojas.find((h) => h.nombre === mapeo.hoja) ?? vista.hojas[0]!;
  const selector = (rol: RolAuxiliarIca) => (
    <label key={rol} className="flex flex-col gap-1 text-[12px] font-medium">
      <span>{ETIQUETA_ROL_AUXILIAR_ICA[rol]}{OBLIGATORIOS.has(rol) && <span className="text-err-700"> *</span>}</span>
      <select className={CLASE_CAMPO} disabled={deshabilitado} value={mapeo[rol]} onChange={(e) => onCambiar({ ...mapeo, [rol]: Number(e.target.value) })}>
        <option value={0}>{OBLIGATORIOS.has(rol) ? "Escoge la columna" : "No la trae"}</option>
        {hoja.encabezados.map((e, i) => <option key={i} value={i + 1}>{e || `Columna ${i + 1}`}</option>)}
      </select>
    </label>
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-[12.5px] font-semibold text-ink-800">Qué columna es cada cosa</legend>
      <p className="text-[12px] text-ink-600">
        {hoja.recordado ? "Se proponen las columnas del último auxiliar del cliente." : "Se proponen las que se reconocen por su título."} Los títulos están en la fila {hoja.filaEncabezado}. Hace falta el municipio o el centro de costo; si el archivo trae los dos, indica ambos.
      </p>
      {vista.hojas.length > 1 && (
        <label className="flex max-w-sm flex-col gap-1 text-[12px] font-medium">
          Hoja del archivo
          <select
            className={CLASE_CAMPO}
            disabled={deshabilitado}
            value={hoja.nombre}
            onChange={(e) => {
              const otra = vista.hojas.find((h) => h.nombre === e.target.value);
              if (otra) onCambiar(otra.mapeo);
            }}
          >
            {vista.hojas.map((h) => <option key={h.nombre} value={h.nombre}>{h.nombre}</option>)}
          </select>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-3">{ROLES_UBICACION.map(selector)}</div>
      <div className="flex flex-wrap gap-4">
        {([["debito_credito", "Débito y crédito en columnas aparte"], ["importe", "Un solo valor neto"]] as const).map(([modo, texto]) => (
          <label key={modo} className="inline-flex items-center gap-1.5">
            <input type="radio" name="modo-auxiliar" disabled={deshabilitado} checked={mapeo.modo === modo} onChange={() => onCambiar({ ...mapeo, modo })} /> {texto}
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">{rolesDelMapeoIca(mapeo.modo).filter((r) => !ROLES_UBICACION.includes(r)).map(selector)}</div>
      <Muestra hoja={hoja} mapeo={mapeo} />
    </fieldset>
  );
}

/** Las primeras filas con solo las columnas elegidas, para comprobarlas de un vistazo. */
function Muestra({ hoja, mapeo }: { hoja: HojaAuxiliarIca; mapeo: MapeoAuxiliarIca }) {
  const elegidas = rolesDelMapeoIca(mapeo.modo).filter((r) => mapeo[r] > 0);
  if (elegidas.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-md border border-ink-150">
      <table className="w-full text-[11.5px]">
        <caption className="sr-only">Primeras filas del archivo con las columnas elegidas</caption>
        <thead>
          <tr className="border-b border-ink-150 bg-ink-50 text-left text-ink-600">
            {elegidas.map((r) => <th key={r} className="whitespace-nowrap px-2 py-1.5 font-semibold">{ETIQUETA_ROL_AUXILIAR_ICA[r]}</th>)}
          </tr>
        </thead>
        <tbody>
          {hoja.muestra.map((fila, i) => (
            <tr key={i} className="border-b border-ink-100 last:border-0">
              {elegidas.map((r) => <td key={r} className="whitespace-nowrap px-2 py-1 tabular-nums">{fila[mapeo[r] - 1] ?? ""}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MesesDelArchivo({ meses, anio, mesCorte, confirmado, deshabilitado, onCambiar, onConfirmar }: {
  meses: RangoMesesIca;
  anio: number;
  mesCorte: number;
  confirmado: boolean;
  deshabilitado: boolean;
  onCambiar: (m: RangoMesesIca) => void;
  onConfirmar: (v: boolean) => void;
}) {
  const selector = (clave: keyof RangoMesesIca, etiqueta: string) => (
    <label className="flex flex-col gap-1 text-[12px] font-medium">
      {etiqueta}
      <select className={CLASE_CAMPO} disabled={deshabilitado} value={meses[clave]} onChange={(e) => onCambiar({ ...meses, [clave]: Number(e.target.value) })}>
        {Array.from({ length: mesCorte }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
      </select>
    </label>
  );
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-ink-150 px-3 py-3">
      <legend className="px-1 text-[12.5px] font-semibold text-ink-800">Meses del archivo</legend>
      <p className="text-[12px] text-ink-600">El archivo no trae fecha: no se puede comprobar ni separar por mes. Indica qué meses cubre.</p>
      <div className="grid max-w-sm grid-cols-2 gap-3">
        {selector("mesDesde", "Desde")}
        {selector("mesHasta", "Hasta")}
      </div>
      <label className="inline-flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" disabled={deshabilitado} checked={confirmado} onChange={(e) => onConfirmar(e.target.checked)} />
        <span>Confirmo que el archivo trae solo los ingresos de <b>{textoRangoMesesIca(meses)} de {anio}</b>.</span>
      </label>
    </fieldset>
  );
}
