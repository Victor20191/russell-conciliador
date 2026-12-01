"use client";

// Cartera y CxP · OBLIGACIONES CON MÁS DE 360 DÍAS vencidas al corte. Es un aviso por obligación
// que exige marca: cada tercero con obligaciones de más de 360 días es un renglón, y entre sus
// marcas tienen que explicar su saldo de más de 360 días para cerrar la conciliación. La marca es
// la misma del cruce (numeración compartida del período); su detalle se lee al pie de la tarjeta.
import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { AvisoMarcas, avisoDesdeResumenMarcas } from "@/components/diferencias";
import { Modal } from "@/components/modal";
import ComentarioAncla from "@/components/comentario-ancla";
import { fmtContable } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { guardarMarcaCruce, quitarMarcaCruce } from "@/app/actions/modulos-datos";
import { DIAS_OBLIGACION_ANTIGUA } from "@/lib/modulos/cartera/validaciones-tercero";
import {
  anclaObligacionesAntiguas,
  anclaObservacionMarca,
  etiquetaMarca,
  leerMontoMarca,
  montoDeMarca,
  textoMontoMarca,
  MAX_NOTA_MARCA,
  MAX_REFERENCIA_ANEXO,
  type FilaObligacionesAntiguasMarcada,
  type MarcaCruce,
  type ObligacionesAntiguasMarcadas,
} from "@/lib/modulos/marcas-cruce";
import { CampoMontoMarca, EditorSoportesMarca, InsigniaMarca, ListaSoportesMarca } from "./soportes-marca";

/** Ancla de la tarjeta, para que las observaciones de las otras pestañas lleven a ella. */
export const ANCLA_OBLIGACIONES_ANTIGUAS = "obligaciones-antiguas";

const fechaLegible = (iso: string) => iso.split("-").reverse().join("/");

/** Cómo se nombra el tercero en la tabla, la marca y su hilo. */
export function etiquetaTerceroAntiguo(f: { clave: string; nombre: string | null }): string {
  if (f.clave.startsWith("~")) return `${f.nombre ?? f.clave.slice(1)} (sin NIT)`;
  if (f.clave.startsWith("fila:")) return f.nombre ?? "Sin tercero";
  return f.nombre ? `${f.clave} · ${f.nombre}` : f.clave;
}

export function ObligacionesAntiguasCard({
  datos,
  encabezadoId,
  comentarios,
  puedeEditar,
}: {
  datos: ObligacionesAntiguasMarcadas;
  encabezadoId: number;
  comentarios: Record<string, number>;
  puedeEditar: boolean;
}) {
  const router = useRouter();
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  // La marca que se escribe: la que se edita, o null para agregar una nueva al tercero.
  const [editando, setEditando] = useState<{ fila: FilaObligacionesAntiguasMarcada; marca: MarcaCruce | null } | null>(null);
  const [quitando, startQuitar] = useTransition();
  const quitar = (marca: MarcaCruce) => {
    startQuitar(async () => {
      const r = await quitarMarcaCruce({ encabezadoId, numero: marca.numero });
      if (r.ok) notifySuccess(r.message ?? "Marca retirada.");
      else notifyError(r.message ?? "No se pudo retirar la marca.");
      router.refresh();
    });
  };
  const alternar = (clave: string) =>
    setAbiertos((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(clave)) siguiente.delete(clave);
      else siguiente.add(clave);
      return siguiente;
    });

  const { terceros, resumen, sinRenglon, sinMedir } = datos;
  if (terceros.length === 0 && sinRenglon.length === 0 && sinMedir.cantidad === 0) return null;
  const observaciones = terceros.flatMap((fila) => fila.marcas.map((marca) => ({ fila, marca })));
  const entradas = [
    ...observaciones.map((o) => ({ numero: o.marca.numero, propia: o, huerfana: null as MarcaCruce | null })),
    ...sinRenglon.map((m) => ({ numero: m.numero, propia: null, huerfana: m })),
  ].sort((a, b) => a.numero - b.numero);

  return (
    <Card className="scroll-mt-24 p-0">
      <div id={ANCLA_OBLIGACIONES_ANTIGUAS} className="border-b border-ink-100 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-semibold text-ink-800">Obligaciones con más de {DIAS_OBLIGACION_ANTIGUA} días</span>
          {terceros.length > 0 && (
            <span className="text-[11px] text-ink-500">
              {datos.cantidad.toLocaleString("es-CO")} {datos.cantidad === 1 ? "obligación" : "obligaciones"} de {terceros.length.toLocaleString("es-CO")} {terceros.length === 1 ? "tercero" : "terceros"} · {fmtContable(datos.saldo)}
            </span>
          )}
        </div>
        {resumen.conDiferencia > 0 && (
          <div className="my-1.5">
            <AvisoMarcas resumen={avisoDesdeResumenMarcas(resumen)} unidad={{ uno: "tercero", varios: "terceros", masculino: true }} />
          </div>
        )}
        <p className="text-[11px] text-ink-500">
          Obligaciones vencidas hace más de {DIAS_OBLIGACION_ANTIGUA} días a la fecha de corte: desde su vencimiento o, si el archivo no lo trae, por sus días vencidos o sus rangos de edad de más de {DIAS_OBLIGACION_ANTIGUA} días. Los saldos a favor del tercero no cuentan. <b>Cada tercero exige marca para cerrar</b>: entre sus marcas tienen que explicar todo su saldo de más de {DIAS_OBLIGACION_ANTIGUA} días.
        </p>
        {sinMedir.cantidad > 0 && (
          <p className="mt-1 text-[11px] text-blue-800">
            {sinMedir.cantidad.toLocaleString("es-CO")} {sinMedir.cantidad === 1 ? "fila tiene" : "filas tienen"} {fmtContable(sinMedir.saldo)} en {sinMedir.rangos.map((r) => `«${r}»`).join(", ")}, sin vencimiento ni días: el archivo no separa lo que pasa de {DIAS_OBLIGACION_ANTIGUA} días y ese saldo no se pudo medir.
          </p>
        )}
      </div>

      {terceros.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-ink-50 text-left text-ink-500">
              <tr>
                <th className="px-3 py-2 font-semibold">Tercero</th>
                <th className="px-3 py-2 text-right font-semibold">Obligaciones</th>
                <th className="px-3 py-2 text-right font-semibold">Saldo de más de {DIAS_OBLIGACION_ANTIGUA} días</th>
                <th className="px-3 py-2 text-center font-semibold">Marca</th>
              </tr>
            </thead>
            <tbody>
              {terceros.map((f) => {
                const abierto = abiertos.has(f.clave);
                return (
                  <Fragment key={f.clave}>
                    <tr className="border-t border-ink-100 align-top">
                      <td className="px-3 py-2 text-ink-800">
                        <button
                          type="button"
                          onClick={() => alternar(f.clave)}
                          aria-expanded={abierto}
                          className="inline-flex items-start gap-1 text-left hover:text-navy-700"
                          title={abierto ? "Ocultar sus obligaciones" : "Ver sus obligaciones"}
                        >
                          <Icon name={abierto ? "chev-d" : "chev-r"} size={13} className="mt-0.5 shrink-0 text-ink-400" />
                          <span>{etiquetaTerceroAntiguo(f)}</span>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{f.cantidad.toLocaleString("es-CO")}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-err-700">{fmtContable(f.saldo)}</td>
                      <td className="px-3 py-2">
                        <CeldaMarca
                          fila={f}
                          encabezadoId={encabezadoId}
                          comentarios={comentarios[anclaObligacionesAntiguas(f.clave)] ?? 0}
                          puedeEditar={puedeEditar}
                          ocupado={quitando}
                          onMarcar={(marca) => setEditando({ fila: f, marca })}
                          onQuitar={quitar}
                        />
                      </td>
                    </tr>
                    {abierto && (
                      <tr className="border-t border-ink-100 bg-ink-50/60">
                        <td colSpan={4} className="px-3 py-2">
                          <DetalleObligaciones fila={f} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ink-200 bg-ink-50 font-semibold text-ink-800">
                <td className="px-3 py-2">Totales</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{datos.cantidad.toLocaleString("es-CO")}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(datos.saldo)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {entradas.length > 0 && (
        <div className="border-t border-ink-150">
          <div className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Observaciones · marcas de auditoría</div>
          <ol className="divide-y divide-ink-100">
            {entradas.map((e) => e.propia ? (
              <ObservacionAntigua
                key={`marca-${e.numero}`}
                fila={e.propia.fila}
                marca={e.propia.marca}
                puedeEditar={puedeEditar}
                ocupado={quitando}
                onEditar={() => setEditando({ fila: e.propia!.fila, marca: e.propia!.marca })}
                onQuitar={() => quitar(e.propia!.marca)}
              />
            ) : (
              <ObservacionSinRenglon key={`huerfana-${e.numero}`} marca={e.huerfana!} puedeEditar={puedeEditar} ocupado={quitando} onQuitar={() => quitar(e.huerfana!)} />
            ))}
          </ol>
        </div>
      )}

      {editando && (
        <ModalMarcaAntigua
          key={`${editando.fila.clave}:${editando.marca?.numero ?? "nueva"}`}
          fila={editando.fila}
          marca={editando.marca}
          encabezadoId={encabezadoId}
          onClose={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}

/** Las obligaciones de un tercero: documento, vencimiento y días (o el rango de edad) y saldo. */
function DetalleObligaciones({ fila }: { fila: FilaObligacionesAntiguasMarcada }) {
  return (
    <div className="overflow-x-auto rounded-md border border-ink-150 bg-white">
      <table className="w-full text-[12px]">
        <thead className="bg-ink-50 text-left text-ink-500">
          <tr>
            <th className="px-2.5 py-1.5 font-semibold" title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th>
            <th className="px-2.5 py-1.5 font-semibold">Documento</th>
            <th className="px-2.5 py-1.5 font-semibold">Vencimiento</th>
            <th className="px-2.5 py-1.5 text-right font-semibold">Días al corte</th>
            <th className="px-2.5 py-1.5 text-right font-semibold">Saldo</th>
          </tr>
        </thead>
        <tbody>
          {fila.obligaciones.map((o) => (
            <tr key={o.filaNum} className="border-t border-ink-100">
              <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-500">{o.filaNum}</td>
              <td className="px-2.5 py-1.5 text-ink-700">{o.documento ?? "—"}</td>
              <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-ink-700">{o.vencimiento ? fechaLegible(o.vencimiento) : "—"}</td>
              <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-ink-700">
                {o.dias != null ? o.dias.toLocaleString("es-CO") : <span className="text-ink-500">{o.rango}</span>}
              </td>
              <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold tabular-nums text-ink-800">{fmtContable(o.valor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {fila.cantidad > fila.obligaciones.length && (
        <div className="border-t border-ink-100 px-2.5 py-1 text-[11.5px] text-ink-500">
          y {(fila.cantidad - fila.obligaciones.length).toLocaleString("es-CO")} más.
        </div>
      )}
    </div>
  );
}

function CeldaMarca({
  fila,
  encabezadoId,
  comentarios,
  puedeEditar,
  ocupado,
  onMarcar,
  onQuitar,
}: {
  fila: FilaObligacionesAntiguasMarcada;
  encabezadoId: number;
  comentarios: number;
  puedeEditar: boolean;
  ocupado: boolean;
  /** Abre el modal: con la marca que se edita, o null para agregar una nueva. */
  onMarcar: (marca: MarcaCruce | null) => void;
  onQuitar: (marca: MarcaCruce) => void;
}) {
  const tono = fila.desactualizada ? "warn" : "ok";
  return (
    <div className="flex flex-col items-center gap-1">
      {fila.marcas.map((marca) => (
        <div key={marca.numero} className="flex items-center gap-1">
          <a href={`#${anclaObservacionMarca(marca.numero)}`} className="inline-flex">
            <InsigniaMarca numero={marca.numero} tono={tono} titulo={`Marca ${marca.numero} · explica ${fmtContable(montoDeMarca(marca))} · ver la observación al pie`} />
          </a>
          <span className="whitespace-nowrap text-[10.5px] tabular-nums text-ink-500">{fmtContable(montoDeMarca(marca))}</span>
          {puedeEditar && (
            <>
              <button type="button" onClick={() => onMarcar(marca)} disabled={ocupado} title="Editar la marca" aria-label="Editar la marca" className="rounded p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 disabled:opacity-60">
                <Icon name="edit" size={13} />
              </button>
              <button type="button" onClick={() => onQuitar(marca)} disabled={ocupado} title="Retirar la marca" aria-label="Retirar la marca" className="rounded p-1 text-ink-400 transition hover:bg-err-100 hover:text-err-700 disabled:opacity-60">
                <Icon name="trash" size={13} />
              </button>
            </>
          )}
        </div>
      ))}
      {fila.desactualizada && (
        <span className="whitespace-nowrap text-[10.5px] font-semibold text-warn-700" title={`Las marcas explican ${fmtContable(fila.explicado)} de ${fmtContable(fila.saldo)}.`}>
          Por explicar {fmtContable(fila.porExplicar)}
        </span>
      )}
      <div className="flex items-center justify-center gap-1">
        {fila.admiteMarca && (puedeEditar ? (
          <button
            type="button"
            onClick={() => onMarcar(null)}
            title={fila.marcas.length > 0 ? "Agregar otra marca a este tercero" : "Poner una marca a las obligaciones de este tercero"}
            aria-label={fila.marcas.length > 0 ? "Agregar otra marca" : "Poner una marca"}
            className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full border border-dashed px-1 transition hover:border-navy-700 hover:text-navy-700 ${
              fila.marcas.length === 0 || fila.desactualizada ? "border-warn-500 text-warn-700" : "border-ink-300 text-ink-400"
            }`}
          >
            <Icon name="plus" size={12} />
          </button>
        ) : fila.marcas.length === 0 ? (
          <span title="Sin marca" className="text-[11.5px] font-semibold text-warn-700">—</span>
        ) : null)}
        <ComentarioAncla
          tipo="modulos_datos"
          entityId={encabezadoId}
          anchor={anclaObligacionesAntiguas(fila.clave)}
          titulo={`Más de ${DIAS_OBLIGACION_ANTIGUA} días · ${etiquetaTerceroAntiguo(fila)}`}
          count={comentarios}
        />
      </div>
    </div>
  );
}

/** Una nota al pie: marca, tercero, lo que explica, detalle, anexo, soportes y quién la escribió. */
function ObservacionAntigua({
  fila,
  marca,
  puedeEditar,
  ocupado,
  onEditar,
  onQuitar,
}: {
  fila: FilaObligacionesAntiguasMarcada;
  marca: MarcaCruce;
  puedeEditar: boolean;
  ocupado: boolean;
  onEditar: () => void;
  onQuitar: () => void;
}) {
  return (
    <li id={anclaObservacionMarca(marca.numero)} className="flex gap-3 px-3 py-3 scroll-mt-24">
      <div className="pt-0.5">
        <InsigniaMarca numero={marca.numero} tono={fila.desactualizada ? "warn" : "ok"} titulo={`Marca ${marca.numero}`} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-semibold text-ink-800">{etiquetaTerceroAntiguo(fila)}</span>
          <span className="text-[12px] font-semibold tabular-nums text-ink-700" title="Lo que explica esta marca">Explica {fmtContable(montoDeMarca(marca))}</span>
          <span className="text-[11.5px] tabular-nums text-err-700" title={`Saldo de más de ${DIAS_OBLIGACION_ANTIGUA} días del tercero`}>de {fmtContable(fila.saldo)}</span>
          {fila.desactualizada && <Chip label={`Por explicar ${fmtContable(fila.porExplicar)}`} tone="warn" />}
        </div>
        <p className="whitespace-pre-wrap break-words text-[12px] text-ink-700">{marca.nota}</p>
        {marca.referenciaAnexo && <p className="text-[11.5px] text-ink-600"><span className="font-semibold">Anexo:</span> {marca.referenciaAnexo}</p>}
        <ListaSoportesMarca adjuntos={marca.adjuntos} />
        <span className="text-[10.5px] text-ink-400">{marca.marcadoPor ? `${marca.marcadoPor} · ` : ""}{marca.marcadoEn}</span>
      </div>
      {puedeEditar && (
        <div className="flex shrink-0 items-start gap-1">
          <button type="button" onClick={onEditar} disabled={ocupado} title="Editar la marca" aria-label="Editar la marca" className="rounded p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 disabled:opacity-60">
            <Icon name="edit" size={13} />
          </button>
          <button type="button" onClick={onQuitar} disabled={ocupado} title="Retirar la marca (se lleva sus soportes)" aria-label="Retirar la marca" className="rounded p-1 text-err-500 transition hover:bg-err-50 hover:text-err-700 disabled:opacity-60">
            <Icon name="trash" size={13} />
          </button>
        </div>
      )}
    </li>
  );
}

/** Una marca cuyo tercero ya no tiene obligaciones de más de 360 días: no cuenta, y se puede retirar. */
function ObservacionSinRenglon({ marca, puedeEditar, ocupado, onQuitar }: { marca: MarcaCruce; puedeEditar: boolean; ocupado: boolean; onQuitar: () => void }) {
  return (
    <li id={anclaObservacionMarca(marca.numero)} className="flex gap-3 bg-ink-50/60 px-3 py-2.5 scroll-mt-24">
      <div className="pt-0.5">
        <InsigniaMarca numero={marca.numero} tono="ink" titulo={`Marca ${marca.numero}`} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
          <span className="font-semibold text-ink-700">{etiquetaTerceroAntiguo({ clave: marca.clave ?? "", nombre: null })}</span>
          <span className="tabular-nums text-ink-500">{fmtContable(montoDeMarca(marca))}</span>
          <span className="rounded-full border border-ink-200 bg-white px-2 py-0.5 text-[10.5px] text-ink-500">
            El tercero ya no tiene obligaciones de más de {DIAS_OBLIGACION_ANTIGUA} días
          </span>
        </div>
        <p className="whitespace-pre-wrap break-words text-[11.5px] text-ink-600">{marca.nota}</p>
        <span className="text-[10.5px] text-ink-400">{marca.marcadoPor ? `${marca.marcadoPor} · ` : ""}{marca.marcadoEn}</span>
      </div>
      {puedeEditar && (
        <div className="flex shrink-0 items-start">
          <button type="button" onClick={onQuitar} disabled={ocupado} title="Retirar la marca (se lleva sus soportes)" aria-label="Retirar la marca" className="rounded p-1 text-err-500 transition hover:bg-err-50 hover:text-err-700 disabled:opacity-60">
            <Icon name="trash" size={13} />
          </button>
        </div>
      )}
    </li>
  );
}

function ModalMarcaAntigua({
  fila,
  marca,
  encabezadoId,
  onClose,
  onGuardado,
}: {
  fila: FilaObligacionesAntiguasMarcada;
  /** La marca que se edita; null para agregar una nueva al tercero. */
  marca: MarcaCruce | null;
  encabezadoId: number;
  onClose: () => void;
  onGuardado: () => void;
}) {
  // Lo que falta por explicar sin contar esta marca: el saldo menos lo que explican las demás.
  const otras = Math.round((fila.explicado - (marca ? montoDeMarca(marca) : 0)) * 100) / 100 + 0;
  const faltante = Math.round((fila.saldo - otras) * 100) / 100 + 0;
  const [nota, setNota] = useState(marca?.nota ?? "");
  const [anexo, setAnexo] = useState(marca?.referenciaAnexo ?? "");
  const [montoTexto, setMontoTexto] = useState(textoMontoMarca(marca ? montoDeMarca(marca) : faltante));
  const [nuevos, setNuevos] = useState<File[]>([]);
  const [guardando, startGuardar] = useTransition();
  const monto = leerMontoMarca(montoTexto);

  const guardar = () => {
    const texto = nota.trim();
    if (!texto || monto == null || guardando) return;
    startGuardar(async () => {
      const datos = new FormData();
      datos.set("encabezadoId", String(encabezadoId));
      datos.set("dimension", "antiguedad");
      datos.set("clave", fila.clave);
      if (marca) datos.set("numero", String(marca.numero));
      datos.set("monto", String(monto));
      datos.set("nota", texto);
      datos.set("referenciaAnexo", anexo.trim());
      // El saldo lo recalcula el servidor sobre el detalle vigente del cargue.
      for (const archivo of nuevos) datos.append("soportes", archivo);
      const r = await guardarMarcaCruce(datos);
      if (r.ok) {
        notifySuccess(r.message ?? "Marca guardada.");
        onGuardado();
      } else {
        notifyError(r.message ?? "No se pudo guardar la marca.");
      }
    });
  };

  const titulo = marca
    ? `${etiquetaMarca(marca.numero)} · ${etiquetaTerceroAntiguo(fila)}`
    : `${fila.marcas.length > 0 ? "Otra marca" : "Nueva marca"} · ${etiquetaTerceroAntiguo(fila)}`;

  return (
    <Modal
      open
      onClose={onClose}
      title={titulo}
      size="lg"
      footer={
        <button
          type="button"
          onClick={guardar}
          disabled={!nota.trim() || monto == null || guardando}
          className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {guardando ? "Guardando…" : marca ? "Guardar cambios" : "Poner marca"}
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-2 rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[12px] sm:grid-cols-2">
          <div>
            <div className="text-ink-500">Obligaciones con más de {DIAS_OBLIGACION_ANTIGUA} días</div>
            <div className="font-semibold tabular-nums text-ink-800">{fila.cantidad.toLocaleString("es-CO")}</div>
          </div>
          <div>
            <div className="text-ink-500">Saldo de más de {DIAS_OBLIGACION_ANTIGUA} días</div>
            <div className="font-semibold tabular-nums text-err-700">{fmtContable(fila.saldo)}</div>
          </div>
        </div>
        <CampoMontoMarca texto={montoTexto} onCambiar={setMontoTexto} faltante={faltante} cifra={fila.saldo} otras={otras} />
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-ink-700">Detalle de la marca</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value.slice(0, MAX_NOTA_MARCA))}
            rows={5}
            autoFocus
            placeholder="Explica por qué estas obligaciones siguen abiertas después de 360 días (gestión de cobro o pago, acuerdo, deterioro, confirmación) y cómo se soporta al corte."
            className="resize-y rounded-md border border-ink-200 px-3 py-2 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-navy-600"
          />
          <span className="self-end text-[10.5px] text-ink-400">{nota.length}/{MAX_NOTA_MARCA}</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-ink-700">
            Referencia al anexo <span className="font-normal text-ink-400">(opcional)</span>
          </span>
          <input
            type="text"
            value={anexo}
            onChange={(e) => setAnexo(e.target.value.slice(0, MAX_REFERENCIA_ANEXO))}
            placeholder="P. ej. Anexo C-5 · análisis de cartera mayor a 360 días"
            className="rounded-md border border-ink-200 px-3 py-2 text-[12.5px] focus:outline-none focus:ring-2 focus:ring-navy-600"
          />
        </label>
        <EditorSoportesMarca encabezadoId={encabezadoId} yaGuardados={marca?.adjuntos ?? []} nuevos={nuevos} onCambiarNuevos={setNuevos} />
        <p className="text-[11.5px] text-ink-500">
          Un tercero puede llevar varias marcas: cada una explica su monto y, para cerrar, entre todas tienen que cubrir su saldo de más de {DIAS_OBLIGACION_ANTIGUA} días. La numeración es la misma del cruce contable y del cruce por tercero.
        </p>
      </div>
    </Modal>
  );
}
