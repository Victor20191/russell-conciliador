"use client";

// Pestaña «Conciliación» de un cargue de AutoReteICA: los ingresos del auxiliar del cliente frente a la
// base declarada, en total y por municipio, las cuentas que no entran en la base, las marcas que explican
// las diferencias y la tabla que lleva cada centro de costo a su municipio.
// Los datos ya llegan calculados del servidor (`conciliarIca`).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { CeldaMarcas, compartiblesPara, MarcaModal, ObservacionesDeMarcas, type AccionesMarcas, type FilaConMarcas } from "@/app/(app)/impuestos/[impuesto]/[id]/marca-modal";
import { Alerta, RotuloNivel } from "@/components/alerta";
import { CampoArchivo } from "@/components/campo-archivo";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { SelectBuscable, type OpcionBuscable } from "@/components/select-buscable";
import { BotonPantallaCompleta, CLASE_TARJETA, claseScrollTabla, propsRegionPantallaCompleta, usePantallaCompletaTabla } from "@/components/tabla-pantalla-completa";
import { Card, CardHeader } from "@/components/ui";
import { cargarCentrosIca, guardarUbicacionesIca, quitarAuxiliarIca } from "@/app/actions/autoreteica-conciliacion";
import { eliminarSoporteMarcaIca, guardarMarcaIca, quitarMarcaIca, quitarMarcaIcaDeFila, usarMarcaIcaEnFila } from "@/app/actions/autoreteica-marcas";
import { notifyActionState, notifyError, notifySuccess } from "@/lib/client-notifications";
import type { ActionState } from "@/lib/definitions";
import { textoRangoMesesIca } from "@/lib/impuestos/autoreteica/auxiliar-mapeo";
import { ROTULO_BALANCE_ICA } from "@/lib/impuestos/autoreteica/balance-ingresos";
import {
  NIVEL_ESTADO_CONCILIACION_ICA,
  notasMunicipioIca,
  partesDiferenciaIca,
  ROTULO_ESTADO_CONCILIACION_ICA,
  type CentroIngresoIca,
  type CiudadSinDeclaracionIca,
  type ConciliacionIca,
  type FilaConciliacionIca,
  type RenglonDetalleIca,
} from "@/lib/impuestos/autoreteica/conciliacion";
import { claveMunicipioIca } from "@/lib/impuestos/autoreteica/marcas-conciliacion";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { formatoCentavosIca, formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";
import type { ArchivoAuxiliarIcaVista, BalanceConciliacionIcaVista, CargueIcaVista, ConciliacionIcaVista } from "@/lib/impuestos/autoreteica/pantalla";
import { AdjuntarAuxiliarModal } from "./auxiliar-modal";
import { CuentasDelBalance } from "./balance-client";
import { CuentasExcluidas, ExcluirCuentasModal, type AperturaExclusion } from "./exclusiones-client";

const BOTON_PRIMARIO = "inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60";
const BOTON_SECUNDARIO = "inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-60";
const TITULO_TABLA = "sticky top-0 z-10 bg-ink-50 px-2 py-2 shadow-[inset_0_-1px_0_var(--color-ink-150)]";
const FILA_TITULOS = "text-left text-[10.5px] font-semibold uppercase tracking-wide text-ink-500";

const pesos = (v: string | null) => (v == null ? "" : formatoCentavosIca(Number(v)));
const esCero = (v: string) => Number(v) === 0;
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const lista = (textos: readonly string[]) => (textos.length < 2 ? (textos[0] ?? "") : `${textos.slice(0, -1).join(", ")} y ${textos[textos.length - 1]}`);

const ACCIONES_MARCAS: AccionesMarcas = {
  guardar: guardarMarcaIca,
  quitar: quitarMarcaIca,
  usarEnFila: usarMarcaIcaEnFila,
  quitarDeFila: quitarMarcaIcaDeFila,
  eliminarSoporte: eliminarSoporteMarcaIca,
};

export function PestanaConciliacion({ cargue, puedeCargar, puedeMarcar }: { cargue: CargueIcaVista; puedeCargar: boolean; puedeMarcar: boolean }) {
  const { conciliacion } = cargue;
  const { resultado } = conciliacion;
  const [adjuntando, setAdjuntando] = useState(false);
  const [excluyendo, setExcluyendo] = useState<AperturaExclusion | null>(null);
  const sinMunicipio = conciliacion.centros.filter((c) => c.municipioId == null && !c.municipio).length;

  return (
    <div className="flex flex-col gap-4">
      <ArchivosAuxiliar cargue={cargue} puedeCargar={puedeCargar} onAdjuntar={() => setAdjuntando(true)} />
      {resultado && (
        <>
          <Totales resultado={resultado} balance={conciliacion.balance} mesCorte={cargue.mesCorte} />
          {conciliacion.balance && <CuentasDelBalance cargueId={cargue.id} balance={conciliacion.balance} puedeMarcar={puedeMarcar} acciones={ACCIONES_MARCAS} />}
          <CuentasExcluidas cargueId={cargue.id} conciliacion={conciliacion} puedeMarcar={puedeMarcar} onAbrir={setExcluyendo} />
          {sinMunicipio > 0 && (
            <Alerta nivel="accion" rotulo="Falta el municipio" titulo={`${sinMunicipio} ${sinMunicipio === 1 ? "centro de costo no tiene" : "centros de costo no tienen"} municipio`}>
              Sus ingresos ({pesos(resultado.totales.sinUbicar)}) no están en ningún municipio de la tabla. Asígnalos en «Centros de costo», más abajo.
            </Alerta>
          )}
          <Municipios cargue={cargue} resultado={resultado} puedeMarcar={puedeMarcar} />
          {resultado.sinDeclaracion.length > 0 && <SinDeclaracion cargue={cargue} ciudades={resultado.sinDeclaracion} puedeCargar={puedeCargar} />}
          {resultado.sinCentro.length > 0 && <SinCentro cuentas={resultado.sinCentro} onExcluir={puedeMarcar ? (cuenta) => setExcluyendo({ exclusion: null, cuentas: [cuenta] }) : null} />}
          {conciliacion.centros.length > 0 && (
            // Al guardar, lo que faltaba cambia: la tabla se monta de nuevo con lo guardado.
            <CentrosDeCosto key={conciliacion.centros.map((c) => `${c.centro}:${c.municipioId ?? c.municipio ?? ""}`).join("|")} cargue={cargue} puedeCargar={puedeCargar} />
          )}
        </>
      )}
      {excluyendo && <ExcluirCuentasModal cargueId={cargue.id} conciliacion={conciliacion} apertura={excluyendo} onCerrar={() => setExcluyendo(null)} />}
      {adjuntando && <AdjuntarAuxiliarModal cargueId={cargue.id} anio={cargue.anio} mesCorte={cargue.mesCorte} onCerrar={() => setAdjuntando(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------------------------

function ArchivosAuxiliar({ cargue, puedeCargar, onAdjuntar }: { cargue: CargueIcaVista; puedeCargar: boolean; onAdjuntar: () => void }) {
  const { archivos, mesesSinAuxiliar } = cargue.conciliacion;
  const [quitando, setQuitando] = useState<ArchivoAuxiliarIcaVista | null>(null);
  const boton = puedeCargar && (
    <button type="button" onClick={onAdjuntar} className={BOTON_PRIMARIO}>
      <Icon name="upload" size={13} /> Adjuntar auxiliar
    </button>
  );
  return (
    <Card>
      <CardHeader title="Auxiliar de ingresos del cliente" right={boton} />
      {archivos.length === 0 ? (
        <div className="px-4 py-4 text-[12.5px] text-ink-700">
          <p>
            Para conciliar la base declarada por municipio hace falta el reporte de ingresos (cuentas 4) del ERP del cliente, de enero a {nombreMes(cargue.mesCorte)} de {cargue.anio}. Puede ser un solo Excel o uno por mes.
          </p>
          <p className="mt-2 font-semibold">El archivo (.xlsx, hasta 60 MB) debe traer:</p>
          <ul className="mt-0.5 list-disc pl-5">
            <li>La <b>cuenta</b> contable. Solo se suman las que empiezan por 4: si el archivo es muy grande, pídelo solo con esa clase.</li>
            <li>El <b>municipio</b> o, si el ERP no lo trae, el <b>centro de costo</b>, que se lleva a su municipio con una tabla del cliente.</li>
            <li>El <b>débito</b> y el <b>crédito</b>, o un solo <b>valor neto</b>.</li>
            <li>La <b>fecha</b> o el mes, si los tiene. Sin fecha, el archivo tiene que venir cortado a {nombreMes(cargue.mesCorte)}.</li>
          </ul>
          {!puedeCargar && <p className="mt-2 text-ink-500">Todavía no hay un auxiliar en este cargue.</p>}
        </div>
      ) : (
        // `relative`: el título oculto de la última columna no ensancha la página en el celular.
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] text-[12px]">
            <thead>
              <tr className={`border-b border-ink-150 bg-ink-50 ${FILA_TITULOS}`}>
                <th className="px-4 py-2">Archivo</th>
                <th className="px-2 py-2">Meses</th>
                <th className="px-2 py-2 text-right">Ingresos</th>
                <th className="px-2 py-2">Adjuntado por</th>
                {puedeCargar && <th className="px-4 py-2"><span className="sr-only">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {archivos.map((a) => (
                <tr key={a.id} className="border-b border-ink-100 align-top last:border-0">
                  <td className="px-4 py-2">
                    <div className="font-semibold text-ink-800">{a.nombreArchivo}</div>
                    <div className="text-[11px] text-ink-500">Hoja «{a.hoja}» · {a.filas.toLocaleString("es-CO")} filas sumadas</div>
                    {a.avisos.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-[11px] text-ink-600">
                        {a.avisos.map((aviso) => <li key={aviso}>{aviso}</li>)}
                      </ul>
                    )}
                  </td>
                  <td className="px-2 py-2 text-ink-700">
                    {textoRangoMesesIca(a).replace(/^./, (c) => c.toUpperCase())}
                    {!a.conFecha && <div className="text-[11px] text-ink-500">El archivo no trae fecha: los confirmó quien lo adjuntó</div>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{pesos(a.total)}</td>
                  <td className="px-2 py-2 text-ink-700">
                    {a.cargadoPor ?? "—"}
                    <div className="text-[11px] text-ink-500">{fechaHora(a.cargadoEn)}</div>
                  </td>
                  {puedeCargar && (
                    <td className="px-4 py-2 text-right">
                      <button type="button" onClick={() => setQuitando(a)} className={BOTON_SECUNDARIO}>
                        <Icon name="trash" size={13} /> Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mesesSinAuxiliar.length > 0 && (
        <div className="px-4 pb-4 pt-2">
          <Alerta nivel="bloquea" rotulo="Faltan ingresos" titulo={`Ningún archivo trae ${lista(mesesSinAuxiliar.map(nombreMes))}`}>
            Las diferencias no son reales hasta tener todos los meses de enero a {nombreMes(cargue.mesCorte)}. Adjunta los que faltan.
          </Alerta>
        </div>
      )}
      {quitando && <QuitarAuxiliarModal cargueId={cargue.id} archivo={quitando} onCerrar={() => setQuitando(null)} />}
    </Card>
  );
}

function QuitarAuxiliarModal({ cargueId, archivo, onCerrar }: { cargueId: number; archivo: ArchivoAuxiliarIcaVista; onCerrar: () => void }) {
  const router = useRouter();
  const [quitando, iniciar] = useTransition();
  const quitar = () => iniciar(async () => {
    const r = await quitarAuxiliarIca({ cargueId, auxiliarId: archivo.id });
    if (!r?.ok) {
      notifyError("No se quitó el auxiliar", r?.message);
      return;
    }
    notifySuccess("Auxiliar quitado", r.message);
    onCerrar();
    router.refresh();
  });
  return (
    <Modal
      open
      onClose={onCerrar}
      title="Quitar el auxiliar de ingresos"
      footer={
        <button type="button" onClick={quitar} disabled={quitando} className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-err-400 disabled:opacity-60">
          {quitando ? <EstadoProcesando>Quitando</EstadoProcesando> : <><Icon name="trash" size={14} /> Quitar</>}
        </button>
      }
    >
      <p className="text-[13px] text-ink-700">
        Los ingresos de «{archivo.nombreArchivo}» ({textoRangoMesesIca(archivo)}) salen de la conciliación. La tabla de centros de costo del cliente se conserva. Para volver a tenerlos hay que adjuntar el archivo otra vez.
      </p>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Totales
// ---------------------------------------------------------------------------------------------

function Total({ titulo, valor, children }: { titulo: string; valor: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border border-ink-150 px-3 py-2.5">
      <p className="text-[11px] font-semibold text-ink-500">{titulo}</p>
      <p className="mt-0.5 text-[17px] font-bold tabular-nums text-navy-800">{valor}</p>
      {children && <div className="mt-1 text-[11.5px] text-ink-600">{children}</div>}
    </div>
  );
}

/** Lo que se resta por las cuentas excluidas y lo que queda; nada si no hay. */
function SinExcluidas({ excluido, base }: { excluido: string; base: string }) {
  if (esCero(excluido)) return null;
  return (
    <dl className="mb-1 flex flex-col gap-0.5 border-b border-ink-100 pb-1">
      <div className="flex justify-between gap-3">
        <dt>Menos cuentas excluidas</dt>
        <dd className="whitespace-nowrap tabular-nums">{pesos(excluido)}</dd>
      </div>
      <div className="flex justify-between gap-3 font-semibold text-ink-800">
        <dt>Queda en la base</dt>
        <dd className="whitespace-nowrap tabular-nums">{pesos(base)}</dd>
      </div>
    </dl>
  );
}

function Totales({ resultado, balance, mesCorte }: { resultado: ConciliacionIca; balance: BalanceConciliacionIcaVista | null; mesCorte: number }) {
  const t = resultado.totales;
  const partes = partesDiferenciaIca(t);
  return (
    <Card>
      <CardHeader title={`Total de ingresos de la empresa · enero a ${nombreMes(mesCorte)}`} />
      <div className="grid gap-3 p-4 md:grid-cols-3">
        <Total titulo="Base declarada (campo 4)" valor={pesos(t.declarado)}>Suma de las declaraciones confirmadas que cuentan.</Total>
        <Total titulo="Auxiliar de ingresos" valor={pesos(t.auxiliar)}>
          <SinExcluidas excluido={t.excluido} base={t.base} />
          Total frente a lo declarado: <b className="tabular-nums">{pesos(t.diferencia)}</b>
        </Total>
        {balance?.hay ? (
          <Total titulo="Balance cerrado (cuentas 4)" valor={pesos(balance.total)}>
            <SinExcluidas excluido={balance.excluido} base={balance.base} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <RotuloNivel nivel={balance.estado === "no_coincide" ? "bloquea" : "resuelta"} rotulo={ROTULO_BALANCE_ICA[balance.estado]} />
              {!esCero(balance.diferencia) && <span>Auxiliar menos balance: <b className="tabular-nums">{pesos(balance.diferencia)}</b></span>}
            </div>
            <Link href={`/balance/${balance.id}`} className="mt-1 inline-block font-semibold text-blue-700 hover:underline">Balance {balance.descripcion}</Link>
          </Total>
        ) : (
          <Total titulo="Balance cerrado (cuentas 4)" valor="—">{balance?.mensaje}</Total>
        )}
      </div>
      {partes.length > 0 && (
        <div className="border-t border-ink-100 px-4 py-3 text-[12px] text-ink-700">
          <p className="font-semibold text-ink-800">De qué se compone la diferencia entre el auxiliar y lo declarado</p>
          <dl className="mt-1 max-w-2xl">
            {partes.map((p) => (
              <div key={p.texto} className="flex justify-between gap-4 border-b border-ink-100 py-1">
                <dt>{p.texto}</dt>
                <dd className="whitespace-nowrap tabular-nums">{pesos(p.valor)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 py-1 font-semibold text-navy-800">
              <dt>Auxiliar menos declarado</dt>
              <dd className="whitespace-nowrap tabular-nums">{pesos(t.diferencia)}</dd>
            </div>
          </dl>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Por municipio
// ---------------------------------------------------------------------------------------------

const pideAlgo = (f: FilaConciliacionIca) => NIVEL_ESTADO_CONCILIACION_ICA[f.estado] === "accion" || NIVEL_ESTADO_CONCILIACION_ICA[f.estado] === "bloquea";

/**
 * Un municipio como lo piden las piezas de las marcas. Mientras no se pueda comparar no hay cifra: se
 * muestra lo que sus marcas explicaban.
 */
function conMarcas(f: FilaConciliacionIca): FilaConMarcas {
  return f.diferencia == null
    ? { clave: claveMunicipioIca(f.municipioId), titulo: `${f.nombre} (todavía no se compara)`, cifra: f.marcas.marcas.reduce((s, m) => s + m.monto, 0), marcas: f.marcas }
    : { clave: claveMunicipioIca(f.municipioId), titulo: f.nombre, cifra: Number(f.diferencia), marcas: f.marcas };
}

/** La tabla por municipio y, debajo, la explicación de cada marca. */
function Municipios({ cargue, resultado, puedeMarcar }: { cargue: CargueIcaVista; resultado: ConciliacionIca; puedeMarcar: boolean }) {
  const [marcando, setMarcando] = useState<{ clave: string; numero: number | null } | null>(null);
  const filas = [
    ...resultado.filas.map(conMarcas),
    ...resultado.marcasSinFila.map(({ municipioId, marcas }): FilaConMarcas => ({
      clave: claveMunicipioIca(municipioId),
      titulo: `${cargue.completitud.retirados.find((r) => r.municipioId === municipioId)?.nombre ?? "Municipio"} (retirado del cargue)`,
      cifra: marcas.reduce((s, m) => s + m.monto, 0),
      marcas: { marcas, explicado: 0, porExplicar: 0, explicada: true },
    })),
  ];
  const fila = marcando ? filas.find((f) => f.clave === marcando.clave) : undefined;
  const municipio = fila && resultado.filas.find((f) => claveMunicipioIca(f.municipioId) === fila.clave);
  const marca = fila?.marcas.marcas.find((m) => m.numero === marcando?.numero) ?? null;
  return (
    <>
      <TablaMunicipios
        conciliacion={cargue.conciliacion}
        filas={resultado.filas}
        mesCorte={cargue.mesCorte}
        puedeMarcar={puedeMarcar}
        onMarcar={(municipioId) => setMarcando({ clave: claveMunicipioIca(municipioId), numero: null })}
      />
      <ObservacionesDeMarcas
        revisionId={cargue.id}
        titulo="marcas de los municipios"
        filas={filas}
        puedeEditar={puedeMarcar}
        onEditar={(clave, numero) => setMarcando({ clave, numero })}
        acciones={ACCIONES_MARCAS}
      />
      {fila && (
        <MarcaModal
          key={`${fila.clave}|${marca?.numero ?? "nueva"}`}
          revisionId={cargue.id}
          clave={fila.clave}
          titulo={fila.titulo}
          marca={marca}
          monto={{ cifra: fila.cifra, fila: fila.marcas }}
          compartibles={marca ? [] : compartiblesPara(filas, fila)}
          placeholder="Ej.: ventas de julio que el almacén facturó desde otra ciudad. El detalle va en el anexo."
          resumen={
            municipio?.diferencia != null && (
              <>
                Diferencia de hoy: <b className="tabular-nums text-ink-800">{pesos(municipio.diferencia)}</b> (auxiliar {pesos(municipio.auxiliar)} − base declarada {pesos(municipio.declarado ?? "0")}).
              </>
            )
          }
          acciones={ACCIONES_MARCAS}
          onClose={() => setMarcando(null)}
        />
      )}
    </>
  );
}

function TablaMunicipios({
  conciliacion,
  filas,
  mesCorte,
  puedeMarcar,
  onMarcar,
}: {
  conciliacion: ConciliacionIcaVista;
  filas: FilaConciliacionIca[];
  mesCorte: number;
  puedeMarcar: boolean;
  onMarcar: (municipioId: number) => void;
}) {
  const { pantallaCompleta, alternar } = usePantallaCompletaTabla();
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [abiertos, setAbiertos] = useState<ReadonlySet<number>>(new Set());
  const pendientes = filas.filter(pideAlgo).length;
  const visibles = soloPendientes ? filas.filter(pideAlgo) : filas;
  const abrir = (id: number) => setAbiertos((previos) => {
    const nuevos = new Set(previos);
    if (!nuevos.delete(id)) nuevos.add(id);
    return nuevos;
  });
  return (
    <div role="region" aria-label="Conciliación por municipio" {...propsRegionPantallaCompleta(pantallaCompleta, CLASE_TARJETA)}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink-100 bg-white px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-navy-800">Por municipio</h2>
          <p className="text-[11.5px] text-ink-500">
            Acumulado de enero al último período que cada municipio ya declara. La diferencia es el auxiliar menos la base declarada; desde {formatoPesosIca(conciliacion.umbral)} queda «Por explicar» y se explica con una marca.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-700">
            <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} /> Ver solo lo pendiente ({pendientes})
          </label>
          <BotonPantallaCompleta activa={pantallaCompleta} onToggle={alternar} />
        </div>
      </div>
      <div className={claseScrollTabla(pantallaCompleta, null)}>
        <table className="w-full min-w-[920px] text-[12px]">
          <thead>
            <tr className={FILA_TITULOS}>
              <th className={TITULO_TABLA}>Municipio</th>
              <th className={TITULO_TABLA}>Hasta</th>
              <th className={`${TITULO_TABLA} text-right`}>Base declarada (4)</th>
              <th className={`${TITULO_TABLA} text-right`}>Ingresos del auxiliar</th>
              <th className={`${TITULO_TABLA} text-right`}>Diferencia</th>
              <th className={`${TITULO_TABLA} text-center`}>Marcas</th>
              <th className={TITULO_TABLA}>Estado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => (
              <Fragment key={f.municipioId}>
                <tr className="border-b border-ink-100 align-top">
                  <td className="px-2 py-2">
                    <button type="button" aria-expanded={abiertos.has(f.municipioId)} onClick={() => abrir(f.municipioId)} className="inline-flex items-start gap-1 text-left">
                      <Icon name={abiertos.has(f.municipioId) ? "chev-d" : "chev-r"} size={14} className="mt-0.5 shrink-0 text-ink-400" />
                      <span>
                        <span className="font-semibold text-navy-800">{f.nombre}</span>
                        <span className="block text-[11px] text-ink-500">{f.departamento} · {f.periodicidad}</span>
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-ink-700">{f.mesHasta > 0 ? nombreMes(f.mesHasta) : "—"}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{pesos(f.declarado)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{pesos(f.auxiliar)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums">{pesos(f.diferencia)}</td>
                  <td className="px-2 py-2 text-center">
                    <CeldaMarcas
                      fila={f.marcas}
                      cifra={Number(f.diferencia ?? 0)}
                      requiereMarca={f.estado === "por_explicar"}
                      admiteMarca={f.diferencia != null && !esCero(f.diferencia)}
                      puedeEditar={puedeMarcar}
                      onAgregar={() => onMarcar(f.municipioId)}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <RotuloNivel nivel={NIVEL_ESTADO_CONCILIACION_ICA[f.estado]} rotulo={ROTULO_ESTADO_CONCILIACION_ICA[f.estado]} />
                    <NotasDelMunicipio fila={f} archivos={conciliacion.archivos} mesCorte={mesCorte} />
                  </td>
                </tr>
                {abiertos.has(f.municipioId) && (
                  <tr className="border-b border-ink-150 bg-ink-50/60">
                    <td colSpan={7} className="px-4 py-3">
                      <div className="grid gap-4 lg:grid-cols-2">
                        <DetalleIngresos titulo="Por cuenta" renglones={f.cuentas} />
                        <DetalleIngresos titulo="Por centro de costo" renglones={f.centros} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[12.5px] text-ink-500">
                  {filas.length === 0 ? "El cargue no tiene municipios activos." : "Ningún municipio tiene algo pendiente."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Por qué todavía no se compara, o qué ingresos quedan por fuera o mezclados. */
function NotasDelMunicipio({ fila, archivos, mesCorte }: { fila: FilaConciliacionIca; archivos: ArchivoAuxiliarIcaVista[]; mesCorte: number }) {
  const notas = notasMunicipioIca(fila, archivos, mesCorte, 3);
  if (notas.length === 0) return null;
  return (
    <ul className="mt-1 text-[11px] text-ink-600">
      {notas.map((n) => <li key={n}>{n}</li>)}
    </ul>
  );
}

function DetalleIngresos({ titulo, renglones }: { titulo: string; renglones: RenglonDetalleIca[] }) {
  return (
    <div>
      <p className="text-[11.5px] font-semibold text-ink-800">{titulo}</p>
      {renglones.length === 0 ? (
        <p className="mt-1 text-[11.5px] text-ink-500">El auxiliar no trae ingresos de este municipio.</p>
      ) : (
        <div className="mt-1 max-h-72 overflow-auto rounded-md border border-ink-150 bg-white">
          <table className="w-full text-[11.5px]">
            <tbody>
              {renglones.map((r) => (
                <tr key={r.codigo} className="border-b border-ink-100 last:border-0">
                  <td className="px-2 py-1 text-ink-700"><span className="tabular-nums">{r.codigo || "Sin centro"}</span>{r.nombre ? ` · ${r.nombre}` : ""}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{pesos(r.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Ciudades y centros de costo
// ---------------------------------------------------------------------------------------------

/** Guarda asignaciones de la tabla del cliente y refresca la conciliación. */
function useGuardarUbicaciones(cargueId: number) {
  const router = useRouter();
  const [guardando, iniciar] = useTransition();
  const guardar = (ubicaciones: { tipo: "centro" | "municipio"; texto: string; nombre: string | null; municipioId: number | null; municipio: string | null }[]) =>
    iniciar(async () => {
      const r = await guardarUbicacionesIca({ cargueId, ubicaciones });
      if (!r?.ok) {
        notifyError("No se guardó la asignación", r?.message);
        return;
      }
      notifySuccess("Conciliación actualizada", r.message);
      router.refresh();
    });
  return { guardando, guardar };
}

function SinDeclaracion({ cargue, ciudades, puedeCargar }: { cargue: CargueIcaVista; ciudades: CiudadSinDeclaracionIca[]; puedeCargar: boolean }) {
  const { guardando, guardar } = useGuardarUbicaciones(cargue.id);
  const opciones = cargue.municipios.filter((m) => m.estado === "activo").map((m): OpcionBuscable => ({ value: String(m.municipioId), label: m.nombre, sublabel: m.departamento }));
  return (
    <Card>
      <CardHeader title={`Ingresos sin declaración en el cargue (${ciudades.length})`} />
      <p className="px-4 pt-3 text-[12px] text-ink-600">
        El auxiliar trae ventas en estos municipios, pero no están activos en el cargue. Solo informan: si el cliente declara en alguno, agrega sus documentos en «Municipios». Si es uno del cargue escrito de otra forma, indica cuál es.
      </p>
      <div className="max-h-96 overflow-auto px-4 pb-4 pt-2">
        <table className="w-full min-w-[560px] text-[12px]">
          <thead>
            <tr className={FILA_TITULOS}>
              <th className={TITULO_TABLA}>Municipio en el auxiliar</th>
              <th className={`${TITULO_TABLA} text-right`}>Ingresos</th>
              {puedeCargar && <th className={TITULO_TABLA}>Es este municipio del cargue</th>}
            </tr>
          </thead>
          <tbody>
            {ciudades.map((c) => (
              <tr key={c.llave} className="border-b border-ink-100">
                <td className="px-2 py-1.5 text-ink-800">{c.nombre}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{pesos(c.valor)}</td>
                {puedeCargar && (
                  <td className="w-72 px-2 py-1.5">
                    {c.enCatalogo ? (
                      <span className="text-[11.5px] text-ink-500">Está en el catálogo</span>
                    ) : (
                      <SelectBuscable
                        opciones={opciones}
                        value=""
                        onChange={(v) => v && guardar([{ tipo: "municipio", texto: c.nombre, nombre: null, municipioId: Number(v), municipio: null }])}
                        placeholder="Elegir municipio…"
                        ariaLabel={`Municipio del cargue que corresponde a ${c.nombre}`}
                        cargando={guardando}
                      />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Lo que el archivo no ubica: ni ciudad ni centro de costo. Se muestra por cuenta, para saber qué es. */
function SinCentro({ cuentas, onExcluir }: { cuentas: RenglonDetalleIca[]; onExcluir: ((cuenta: string) => void) | null }) {
  return (
    <Card>
      <CardHeader title={`Ingresos sin municipio ni centro de costo (${cuentas.length} ${cuentas.length === 1 ? "cuenta" : "cuentas"})`} />
      <p className="px-4 pt-3 text-[12px] text-ink-600">
        Estas filas del auxiliar no traen ninguno de los dos, así que no se pueden llevar a un municipio. Si son ventas de un almacén, pide el auxiliar con su centro de costo y adjúntalo de nuevo; si el cliente no las declara en el ICA, exclúyelas con su explicación.
      </p>
      <div className="max-h-96 overflow-auto px-4 pb-4 pt-2">
        <table className="w-full min-w-[480px] text-[12px]">
          <thead>
            <tr className={FILA_TITULOS}>
              <th className={TITULO_TABLA}>Cuenta</th>
              <th className={TITULO_TABLA}>Nombre</th>
              <th className={`${TITULO_TABLA} text-right`}>Ingresos</th>
              {onExcluir && <th className={TITULO_TABLA}><span className="sr-only">Acciones</span></th>}
            </tr>
          </thead>
          <tbody>
            {cuentas.map((c) => (
              <tr key={c.codigo} className="border-b border-ink-100 text-ink-800">
                <td className="px-2 py-1.5 tabular-nums">{c.codigo}</td>
                <td className="px-2 py-1.5">{c.nombre ?? ""}</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{pesos(c.valor)}</td>
                {onExcluir && (
                  <td className="px-2 py-1 text-right">
                    <button type="button" onClick={() => onExcluir(c.codigo)} aria-label={`Excluir la cuenta ${c.codigo}`} className={BOTON_SECUNDARIO}>Excluir</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Un municipio del catálogo («id:12») o escrito a mano («texto:Riohacha»). */
const valorDeCentro = (c: Pick<CentroIngresoIca, "municipioId" | "municipio">) => (c.municipioId != null ? `id:${c.municipioId}` : c.municipio ? `texto:${c.municipio}` : "");
const destinoDeValor = (v: string) => ({
  municipioId: v.startsWith("id:") ? Number(v.slice(3)) : null,
  municipio: v.startsWith("texto:") ? v.slice(6) : null,
});

function CentrosDeCosto({ cargue, puedeCargar }: { cargue: CargueIcaVista; puedeCargar: boolean }) {
  const { centros, municipios } = cargue.conciliacion;
  const { guardando, guardar } = useGuardarUbicaciones(cargue.id);
  const sinAsignar = centros.filter((c) => !valorDeCentro(c));
  const [soloFaltantes, setSoloFaltantes] = useState(sinAsignar.length > 0);
  // Los que nombran un municipio llegan con él elegido, sin guardar.
  const [elegidos, setElegidos] = useState<Record<string, string>>(() => Object.fromEntries(sinAsignar.flatMap((c) => (c.sugeridoId != null ? [[c.centro, `id:${c.sugeridoId}`]] : []))));
  const opciones = useMemo(() => {
    const escritos = new Set([...centros.map((c) => c.municipio), ...Object.values(elegidos).map((v) => destinoDeValor(v).municipio)].filter((m): m is string => !!m));
    return [
      ...municipios.map((m): OpcionBuscable => ({ value: `id:${m.id}`, label: m.nombre, sublabel: m.departamento })),
      ...[...escritos].map((m): OpcionBuscable => ({ value: `texto:${m}`, label: m, sublabel: "No está en el catálogo" })),
    ];
  }, [centros, municipios, elegidos]);
  const cambios = centros.filter((c) => elegidos[c.centro] !== undefined && elegidos[c.centro] !== valorDeCentro(c));
  const visibles = soloFaltantes ? sinAsignar : centros;
  const elegir = (centro: string, valor: string) => setElegidos((previos) => ({ ...previos, [centro]: valor }));

  return (
    <Card>
      <CardHeader
        title={`Centros de costo (${centros.length - sinAsignar.length} de ${centros.length} con municipio)`}
        right={
          puedeCargar && (
            <button
              type="button"
              disabled={guardando || cambios.length === 0}
              onClick={() => guardar(cambios.map((c) => ({ tipo: "centro" as const, texto: c.centro, nombre: c.nombre, ...destinoDeValor(elegidos[c.centro]!) })))}
              className={BOTON_PRIMARIO}
            >
              {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : <><Icon name="check" size={13} /> Guardar {cambios.length > 0 ? `(${cambios.length})` : ""}</>}
            </button>
          )
        }
      />
      <div className="flex flex-col gap-3 px-4 py-3 text-[12px] text-ink-600">
        <p>
          El auxiliar no trae el municipio en estas ventas: se toma del centro de costo. La tabla es del cliente y sirve para todos sus cargues. Los que tienen el nombre del municipio llegan con él propuesto; revísalos antes de guardar.
        </p>
        {puedeCargar && <TablaPorExcel cargueId={cargue.id} />}
        <label className="inline-flex items-center gap-1.5 text-ink-700">
          <input type="checkbox" checked={soloFaltantes} onChange={(e) => setSoloFaltantes(e.target.checked)} /> Ver solo los que no tienen municipio ({sinAsignar.length})
        </label>
      </div>
      <div className="max-h-[520px] min-h-40 overflow-auto px-4 pb-4">
        <table className="w-full min-w-[640px] text-[12px]">
          <thead>
            <tr className={FILA_TITULOS}>
              <th className={TITULO_TABLA}>Centro de costo</th>
              <th className={`${TITULO_TABLA} text-right`}>Ingresos</th>
              <th className={TITULO_TABLA}>Municipio</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((c) => {
              const valor = elegidos[c.centro] ?? valorDeCentro(c);
              return (
                <tr key={c.centro} className="border-b border-ink-100 align-top">
                  <td className="px-2 py-1.5 text-ink-800"><span className="tabular-nums">{c.centro}</span>{c.nombre ? ` · ${c.nombre}` : ""}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{pesos(c.valor)}</td>
                  <td className="w-80 px-2 py-1.5">
                    {puedeCargar ? (
                      <SelectBuscable
                        opciones={opciones}
                        value={valor}
                        onChange={(v) => elegir(c.centro, v)}
                        placeholder="Elegir municipio…"
                        ariaLabel={`Municipio del centro de costo ${c.centro}`}
                        agregar={{ etiqueta: (t) => `Usar «${t}» (no está en el catálogo)`, alAgregar: (t) => elegir(c.centro, `texto:${t}`) }}
                      />
                    ) : (
                      opciones.find((o) => o.value === valorDeCentro(c))?.label ?? <span className="text-ink-400">Sin municipio</span>
                    )}
                    {valor !== valorDeCentro(c) && <span className="text-[11px] text-warn-700">Sin guardar</span>}
                  </td>
                </tr>
              );
            })}
            {visibles.length === 0 && (
              <tr><td colSpan={3} className="px-2 py-4 text-center text-ink-500">Todos los centros de costo tienen municipio.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const SIN_RESULTADO: ActionState = {};

function TablaPorExcel({ cargueId }: { cargueId: number }) {
  const router = useRouter();
  const [estado, accion, cargando] = useActionState(cargarCentrosIca, SIN_RESULTADO);
  useEffect(() => {
    if (!estado) return;
    notifyActionState(estado, { success: estado.message ?? "Centros guardados", error: "No se cargó la tabla" });
    if (estado.ok) router.refresh();
  }, [estado, router]);
  return (
    <form action={accion} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="cargueId" value={cargueId} />
      <a href={`/api/impuestos/autoreteica/cargues/${cargueId}/centros`} download className={BOTON_SECUNDARIO}>
        <Icon name="download" size={13} /> Descargar la tabla en Excel
      </a>
      <CampoArchivo name="archivo" accept=".xlsx" required aria-label="Tabla de centros de costo en Excel" className="rounded-md border border-ink-200 bg-white text-[12px]" />
      <button type="submit" disabled={cargando} className={BOTON_SECUNDARIO}>
        {cargando ? <EstadoProcesando>Cargando</EstadoProcesando> : <><Icon name="upload" size={13} /> Cargar la tabla</>}
      </button>
    </form>
  );
}
