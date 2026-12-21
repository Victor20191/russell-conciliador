"use client";

// Cartera y CxP · OBLIGACIONES VENCIDAS hace más días que los de la ficha del cliente. Es una alerta
// informativa: no exige marca ni impide cerrar. Cada tercero admite un comentario opcional («se está
// validando con el cliente») y se pueden seleccionar varios para ponerles el mismo. Las marcas que se
// pusieron cuando la alerta las exigía se siguen leyendo al pie y se pueden retirar.
import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alerta } from "@/components/alerta";
import { Card, Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import ComentarioAncla from "@/components/comentario-ancla";
import { EstadoProcesando } from "@/components/estado-procesando";
import { SeleccionOculta } from "@/components/seleccion-oculta";
import { PageSizeSelect, PaginationControls, usePagination } from "@/components/pagination-controls";
import { confirmarDeMarca } from "@/components/controles-marca";
import { fmtContable } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { quitarMarcaCruce } from "@/app/actions/modulos-datos";
import { guardarComentarioObligaciones, quitarComentarioObligacion } from "@/app/actions/comentarios-obligaciones";
import { MAX_COMENTARIO_ALERTA, MIN_COMENTARIO_ALERTA } from "@/lib/modulos/comentarios-alertas";
import { textoMasDeDias } from "@/lib/modulos/cartera/dias-alerta-vencimiento";
import { estaAtendido, haySaldoSinMedir, type ObligacionesAntiguasComentadas, type TerceroObligacionesComentado } from "@/lib/modulos/cartera/comentarios-obligaciones";
import { anclaObligacionesAntiguas, anclaObservacionMarca, montoDeMarca, type MarcaCruce } from "@/lib/modulos/marcas-cruce";
import { InsigniaMarca, ListaSoportesMarca } from "./soportes-marca";

/** Ancla de la tarjeta, para que las observaciones de las otras pestañas lleven a ella. */
export const ANCLA_OBLIGACIONES_ANTIGUAS = "obligaciones-antiguas";

const fechaLegible = (iso: string) => iso.split("-").reverse().join("/");
const contar = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-CO")} ${n === 1 ? uno : varios}`;
const comparable = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es");

/** Cómo se nombra el tercero en la tabla, el comentario y su hilo. */
export function etiquetaTerceroAntiguo(f: { clave: string; nombre: string | null }): string {
  if (f.clave.startsWith("~")) return `${f.nombre ?? f.clave.slice(1)} (sin NIT)`;
  if (f.clave.startsWith("fila:")) return f.nombre ?? "Sin tercero";
  return f.nombre ? `${f.clave} · ${f.nombre}` : f.clave;
}

type Filtro = "todos" | "sin" | "con";

export function ObligacionesAntiguasCard({
  datos,
  encabezadoId,
  moduloCodigo,
  comentarios,
  puedeEditar,
  puedeComentar,
  enFirme = false,
}: {
  datos: ObligacionesAntiguasComentadas;
  encabezadoId: number;
  moduloCodigo: string;
  /** Mensajes por ancla de la conversación del cargue. */
  comentarios: Record<string, number>;
  /** Retirar las marcas que se pusieron cuando la alerta las exigía. */
  puedeEditar: boolean;
  /** Staff, senior o gerente asignados, con la conciliación abierta. */
  puedeComentar: boolean;
  /** Con la conciliación en firme los días son los del cierre. */
  enFirme?: boolean;
}) {
  const router = useRouter();
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [comentando, setComentando] = useState<TerceroObligacionesComentado[] | null>(null);
  const [ocupado, startOcupado] = useTransition();

  const { terceros, sinMedir, sinDatos, marcasSinTercero, dias } = datos;
  const conSaldoSinMedir = haySaldoSinMedir(datos);
  const textoDias = textoMasDeDias(dias);
  const texto = comparable(busqueda.trim());
  const filtrados = terceros.filter((t) =>
    (filtro === "todos" || (filtro === "con") === estaAtendido(t))
    && (!texto || comparable(etiquetaTerceroAntiguo(t)).includes(texto)));
  const pg = usePagination(filtrados);
  // Lo marcado cuenta aunque la búsqueda o el filtro lo escondan; una versión nueva sí puede sacar
  // terceros de la lista: solo cuentan los que siguen.
  const seleccionados = terceros.filter((t) => seleccion.has(t.clave));
  const enPagina = pg.pageItems.filter((t) => seleccion.has(t.clave)).length;
  const filtradosMarcados = filtrados.filter((t) => seleccion.has(t.clave)).length;
  const seleccionOculta = seleccionados.length - filtradosMarcados;
  const sinComentario = terceros.length - datos.atendidos;

  if (terceros.length === 0 && marcasSinTercero.length === 0 && !conSaldoSinMedir) return null;

  const alternar = (clave: string, set: typeof setAbiertos) =>
    set((prev) => {
      const siguiente = new Set(prev);
      if (!siguiente.delete(clave)) siguiente.add(clave);
      return siguiente;
    });
  const seleccionar = (claves: string[], poner: boolean) =>
    setSeleccion((prev) => {
      const siguiente = new Set(prev);
      for (const c of claves) if (poner) siguiente.add(c); else siguiente.delete(c);
      return siguiente;
    });
  const quitarComentario = async (t: TerceroObligacionesComentado) => {
    if (!(await confirmarDeMarca({ titulo: "Quitar comentario", mensaje: `¿Quitar el comentario de ${etiquetaTerceroAntiguo(t)}?`, accion: "Quitar" }))) return;
    startOcupado(async () => {
      const r = await quitarComentarioObligacion({ encabezadoId, clave: t.clave });
      if (r?.ok) notifySuccess(r.message ?? "Comentario retirado.");
      else notifyError(r?.message ?? "No se pudo quitar el comentario.");
      router.refresh();
    });
  };
  const quitarMarca = (marca: MarcaCruce) => {
    startOcupado(async () => {
      const r = await quitarMarcaCruce({ encabezadoId, numero: marca.numero });
      if (r?.ok) notifySuccess(r.message ?? "Marca retirada.");
      else notifyError(r?.message ?? "No se pudo retirar la marca.");
      router.refresh();
    });
  };

  const marcas = [
    ...terceros.flatMap((tercero) => tercero.marcas.map((marca) => ({ marca, tercero: tercero as TerceroObligacionesComentado | null }))),
    ...marcasSinTercero.map((marca) => ({ marca, tercero: null as TerceroObligacionesComentado | null })),
  ].sort((a, b) => a.marca.numero - b.marca.numero);

  return (
    <Card className="scroll-mt-24 p-0">
      <div id={ANCLA_OBLIGACIONES_ANTIGUAS} className="flex flex-col gap-2 border-b border-ink-100 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-semibold text-ink-800">Obligaciones con {textoDias} de vencidas</span>
          {terceros.length > 0 && (
            <span className="text-[11px] text-ink-500">
              {contar(datos.cantidad, "obligación", "obligaciones")} de {contar(terceros.length, "tercero", "terceros")} · {fmtContable(datos.saldo)}
            </span>
          )}
          {terceros.length > 0 && (
            <a
              href={`/modulos/${moduloCodigo.toLowerCase()}/${encabezadoId}/obligaciones-vencidas`}
              data-sin-aviso-salida
              className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-md border border-ok-200 bg-ok-100 px-2.5 py-1.5 text-[12px] font-semibold text-ok-700 hover:bg-ok-200"
              title={`Descarga en Excel los terceros con obligaciones de ${textoDias} de vencidas, con sus comentarios y todas sus obligaciones`}
            >
              <Icon name="download" size={13} /> Descargar en Excel
            </a>
          )}
        </div>
        {terceros.length > 0 && (
          <Alerta
            nivel={sinComentario === 0 ? "resuelta" : "informativa"}
            titulo={sinComentario === 0
              ? (terceros.length === 1 ? "El tercero ya tiene comentario" : `Los ${terceros.length.toLocaleString("es-CO")} terceros ya tienen comentario`)
              : `${contar(sinComentario, "tercero", "terceros")} sin comentario${datos.atendidos > 0 ? ` de ${terceros.length.toLocaleString("es-CO")}` : ""}`}
          >
            No impide cerrar la conciliación. El comentario por tercero es opcional: sirve para dejar en qué va (por ejemplo, que se está validando con el cliente).
          </Alerta>
        )}
        <p className="text-[11px] text-ink-500">
          Obligaciones vencidas hace {textoDias} a la fecha de corte: desde su vencimiento o, si el archivo no lo trae, por sus días vencidos o sus rangos de edad. Los saldos a favor del tercero no cuentan.{" "}
          {enFirme ? "Los días son los que regían cuando se cerró la conciliación." : "Los días son los de la ficha del cliente (Clientes)."}
        </p>
        {conSaldoSinMedir && (
          <Alerta nivel="informativa" titulo={sinDatos.todo ? "No se pudo medir" : `No se pudo medir ${fmtContable(sinDatos.saldo + sinMedir.saldo)}`}>
            {sinDatos.cantidad > 0 && (
              <p>
                {sinDatos.todo
                  ? <>El archivo no trae vencimiento, días vencidos ni rangos de edad: no se sabe si su saldo ({contar(sinDatos.cantidad, "fila", "filas")} de {contar(sinDatos.terceros, "tercero", "terceros")} · {fmtContable(sinDatos.saldo)}) tiene {textoDias} de vencido. Que no se listen obligaciones no quiere decir que todo esté al día.</>
                  : <>{contar(sinDatos.cantidad, "fila", "filas")} de {contar(sinDatos.terceros, "tercero", "terceros")} con saldo ({fmtContable(sinDatos.saldo)}) {sinDatos.cantidad === 1 ? "no trae" : "no traen"} vencimiento, días vencidos ni rangos de edad.</>}
              </p>
            )}
            {sinMedir.cantidad > 0 && (
              <p>
                {contar(sinMedir.cantidad, "fila tiene", "filas tienen")} {fmtContable(sinMedir.saldo)} en {sinMedir.rangos.map((r) => `«${r}»`).join(", ")}, sin vencimiento ni días: el archivo no separa lo que pasa de {contar(dias, "día", "días")}.
              </p>
            )}
            <p>No impide cerrar la conciliación.</p>
          </Alerta>
        )}
      </div>

      {terceros.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-3 py-2">
            <input
              type="search"
              value={busqueda}
              onChange={(e) => { setBusqueda(e.target.value); pg.resetToFirstPage(); }}
              placeholder="Buscar por NIT o nombre"
              aria-label="Buscar tercero"
              className="w-full min-w-0 rounded-md border border-ink-200 px-2.5 py-1.5 text-[12.5px] sm:w-64"
            />
            <select
              value={filtro}
              onChange={(e) => { setFiltro(e.target.value as Filtro); pg.resetToFirstPage(); }}
              aria-label="Filtrar por comentario"
              className="rounded-md border border-ink-200 bg-white px-2 py-1.5 text-[12.5px] text-ink-700 outline-none focus:border-blue-400"
            >
              <option value="todos">Todos los terceros</option>
              <option value="sin">Sin comentario</option>
              <option value="con">Con comentario</option>
            </select>
            <span className="text-[12px] text-ink-500">{filtrados.length.toLocaleString("es-CO")} de {contar(terceros.length, "tercero", "terceros")}</span>
            {filtrados.length > 50 && <PageSizeSelect value={pg.pageSize} onChange={pg.setPageSize} />}
          </div>

          {puedeComentar && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-ink-100 bg-ink-50/60 px-3 py-2 text-[12px] text-ink-600">
              <button
                type="button"
                onClick={() => setComentando(seleccionados)}
                disabled={seleccionados.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Icon name="msg" size={13} />
                {seleccionados.length > 0 ? `Comentar ${contar(seleccionados.length, "seleccionado", "seleccionados")}` : "Comentar seleccionados"}
              </button>
              {seleccionados.length === 0 && <span>Selecciona uno o varios terceros para ponerles el mismo comentario.</span>}
              <SeleccionOculta ocultas={seleccionOculta} />
              {filtradosMarcados < filtrados.length && (
                <button type="button" onClick={() => seleccionar(filtrados.map((t) => t.clave), true)} className="font-semibold text-blue-700 hover:underline">
                  Seleccionar {filtrados.length === terceros.length ? "todos" : "los filtrados"} ({filtrados.length.toLocaleString("es-CO")})
                </button>
              )}
              {seleccionados.length > 0 && (
                <button type="button" onClick={() => setSeleccion(new Set())} className="font-semibold text-blue-700 hover:underline">Quitar selección</button>
              )}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-ink-50 text-left text-ink-500">
                <tr>
                  {puedeComentar && (
                    <th className="w-9 px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label="Seleccionar los terceros de esta página"
                        checked={pg.pageItems.length > 0 && enPagina === pg.pageItems.length}
                        ref={(el) => { if (el) el.indeterminate = enPagina > 0 && enPagina < pg.pageItems.length; }}
                        onChange={(e) => seleccionar(pg.pageItems.map((t) => t.clave), e.target.checked)}
                      />
                    </th>
                  )}
                  <th className="px-3 py-2 font-semibold">Tercero</th>
                  <th className="px-3 py-2 text-right font-semibold">Obligaciones</th>
                  <th className="px-3 py-2 text-right font-semibold" title="Días vencidos al corte de su obligación más vencida">Días (máx.)</th>
                  <th className="px-3 py-2 text-right font-semibold">Saldo con {textoDias}</th>
                  <th className="px-3 py-2 font-semibold">Comentario</th>
                </tr>
              </thead>
              <tbody>
                {pg.pageItems.map((t) => {
                  const abierto = abiertos.has(t.clave);
                  return (
                    <Fragment key={t.clave}>
                      <tr className={`border-t border-ink-100 align-top ${seleccion.has(t.clave) ? "bg-blue-50" : ""}`}>
                        {puedeComentar && (
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              aria-label={`Seleccionar ${etiquetaTerceroAntiguo(t)}`}
                              checked={seleccion.has(t.clave)}
                              onChange={() => alternar(t.clave, setSeleccion)}
                            />
                          </td>
                        )}
                        <td className="px-3 py-2 text-ink-800">
                          <button
                            type="button"
                            onClick={() => alternar(t.clave, setAbiertos)}
                            aria-expanded={abierto}
                            className="inline-flex items-start gap-1 text-left hover:text-navy-700"
                            title={abierto ? "Ocultar sus obligaciones" : "Ver sus obligaciones"}
                          >
                            <Icon name={abierto ? "chev-d" : "chev-r"} size={13} className="mt-0.5 shrink-0 text-ink-400" />
                            <span>{etiquetaTerceroAntiguo(t)}</span>
                          </button>
                          {t.marcas.map((m) => (
                            <a key={m.numero} href={`#${anclaObservacionMarca(m.numero)}`} className="ml-1 inline-flex align-middle">
                              <InsigniaMarca numero={m.numero} tono="ink" titulo={`Marca ${m.numero} · ver la observación al pie`} />
                            </a>
                          ))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{t.cantidad.toLocaleString("es-CO")}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-700">{t.diasMaximo != null ? t.diasMaximo.toLocaleString("es-CO") : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-ink-800">{fmtContable(t.saldo)}</td>
                        <td className="min-w-[220px] px-3 py-2">
                          <CeldaComentario
                            tercero={t}
                            encabezadoId={encabezadoId}
                            mensajes={comentarios[anclaObligacionesAntiguas(t.clave)] ?? 0}
                            puedeComentar={puedeComentar}
                            ocupado={ocupado}
                            titulo={`Más de ${dias} días · ${etiquetaTerceroAntiguo(t)}`}
                            onComentar={() => setComentando([t])}
                            onQuitar={() => quitarComentario(t)}
                          />
                        </td>
                      </tr>
                      {abierto && (
                        <tr className="border-t border-ink-100 bg-ink-50/60">
                          <td colSpan={puedeComentar ? 6 : 5} className="px-3 py-2">
                            <DetalleObligaciones tercero={t} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {pg.pageItems.length === 0 && (
                  <tr className="border-t border-ink-100">
                    <td colSpan={puedeComentar ? 6 : 5} className="px-3 py-4 text-center text-ink-500">Ningún tercero con ese filtro.</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink-200 bg-ink-50 font-semibold text-ink-800">
                  {puedeComentar && <td />}
                  <td className="px-3 py-2">Totales</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{datos.cantidad.toLocaleString("es-CO")}</td>
                  <td />
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmtContable(datos.saldo)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {pg.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-3 py-2">
              <span className="text-[12px] text-ink-500">{pg.rangeLabel}</span>
              <PaginationControls currentPage={pg.page} totalPages={pg.totalPages} onPageChange={pg.setPage} />
            </div>
          )}
        </>
      )}

      {marcas.length > 0 && (
        <div className="border-t border-ink-150">
          <div className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500">Observaciones · marcas de auditoría ya puestas</div>
          <ol className="divide-y divide-ink-100">
            {marcas.map(({ marca, tercero }) => (
              <ObservacionMarca key={marca.numero} marca={marca} tercero={tercero} puedeEditar={puedeEditar} ocupado={ocupado} onQuitar={() => quitarMarca(marca)} />
            ))}
          </ol>
        </div>
      )}

      {comentando && comentando.length > 0 && (
        <ModalComentario
          key={comentando.map((t) => t.clave).join("|")}
          terceros={comentando}
          encabezadoId={encabezadoId}
          textoDias={textoDias}
          onClose={() => setComentando(null)}
          onGuardado={() => {
            seleccionar(comentando.map((t) => t.clave), false);
            setComentando(null);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}

/** El comentario de un tercero, con quién lo escribió y sus acciones. */
function CeldaComentario({
  tercero,
  encabezadoId,
  mensajes,
  puedeComentar,
  ocupado,
  titulo,
  onComentar,
  onQuitar,
}: {
  tercero: TerceroObligacionesComentado;
  encabezadoId: number;
  mensajes: number;
  puedeComentar: boolean;
  ocupado: boolean;
  titulo: string;
  onComentar: () => void;
  onQuitar: () => void;
}) {
  const c = tercero.comentario;
  return (
    <div className="flex flex-col gap-0.5">
      {c ? (
        <>
          <div className="flex items-start gap-1">
            <Icon name="check" size={13} stroke={2.4} className="mt-0.5 shrink-0 text-ok-700" />
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[12px] text-ink-700">{c.comentario}</p>
            {puedeComentar && (
              <span className="flex shrink-0">
                <button type="button" onClick={onComentar} disabled={ocupado} title="Editar el comentario" aria-label="Editar el comentario" className="rounded p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 disabled:opacity-60">
                  <Icon name="edit" size={13} />
                </button>
                <button type="button" onClick={onQuitar} disabled={ocupado} title="Quitar el comentario" aria-label="Quitar el comentario" className="rounded p-1 text-ink-400 transition hover:bg-err-100 hover:text-err-700 disabled:opacity-60">
                  <Icon name="trash" size={13} />
                </button>
              </span>
            )}
          </div>
          <span className="text-[10.5px] text-ink-400">{c.comentadoPor ? `${c.comentadoPor} · ` : ""}{c.comentadoEn}</span>
          {tercero.cambio && (
            <span className="text-[10.5px] text-info-700">
              Cuando se escribió: {contar(c.cantidad, "obligación", "obligaciones")} · {fmtContable(c.saldo)}
            </span>
          )}
        </>
      ) : puedeComentar ? (
        <button type="button" onClick={onComentar} className="inline-flex w-fit items-center gap-1 rounded-md border border-ink-200 bg-white px-2 py-0.5 text-[12px] font-semibold text-ink-700 hover:bg-ink-50">
          <Icon name="plus" size={12} /> Comentar
        </button>
      ) : (
        <span className="text-ink-400">—</span>
      )}
      {/* La conversación del renglón, si ya tenía mensajes. */}
      {mensajes > 0 && <ComentarioAncla tipo="modulos_datos" entityId={encabezadoId} anchor={anclaObligacionesAntiguas(tercero.clave)} titulo={titulo} count={mensajes} />}
    </div>
  );
}

/** Las obligaciones de un tercero: documento, vencimiento y días (o el rango de edad) y saldo. */
function DetalleObligaciones({ tercero }: { tercero: TerceroObligacionesComentado }) {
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
          {tercero.obligaciones.map((o) => (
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
      {tercero.cantidad > tercero.obligaciones.length && (
        <div className="border-t border-ink-100 px-2.5 py-1 text-[11.5px] text-ink-500">
          y {(tercero.cantidad - tercero.obligaciones.length).toLocaleString("es-CO")} más.
        </div>
      )}
    </div>
  );
}

/** Una marca de cuando la alerta las exigía: se lee y se puede retirar. */
function ObservacionMarca({
  marca,
  tercero,
  puedeEditar,
  ocupado,
  onQuitar,
}: {
  marca: MarcaCruce;
  /** null si el tercero ya no está en la alerta. */
  tercero: TerceroObligacionesComentado | null;
  puedeEditar: boolean;
  ocupado: boolean;
  onQuitar: () => void;
}) {
  return (
    <li id={anclaObservacionMarca(marca.numero)} className="flex scroll-mt-24 gap-3 px-3 py-2.5">
      <div className="pt-0.5">
        <InsigniaMarca numero={marca.numero} tono="ink" titulo={`Marca ${marca.numero}`} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
          <span className="font-semibold text-ink-800">{etiquetaTerceroAntiguo(tercero ?? { clave: marca.clave ?? "", nombre: null })}</span>
          <span className="tabular-nums text-ink-600">Explica {fmtContable(montoDeMarca(marca))}</span>
          {!tercero && <Chip label="El tercero ya no está en la alerta" tone="ink" />}
        </div>
        <p className="whitespace-pre-wrap break-words text-[12px] text-ink-700">{marca.nota}</p>
        {marca.referenciaAnexo && <p className="text-[11.5px] text-ink-600"><span className="font-semibold">Anexo:</span> {marca.referenciaAnexo}</p>}
        <ListaSoportesMarca adjuntos={marca.adjuntos} />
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

/** Terceros que se nombran en el modal; el resto se cuenta. */
const NOMBRADOS_EN_MODAL = 8;

/** Escribe el mismo comentario en uno o varios terceros. */
function ModalComentario({
  terceros,
  encabezadoId,
  textoDias,
  onClose,
  onGuardado,
}: {
  terceros: TerceroObligacionesComentado[];
  encabezadoId: number;
  textoDias: string;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const uno = terceros.length === 1 ? terceros[0] : null;
  const conComentario = terceros.filter((t) => t.comentario != null).length;
  const [texto, setTexto] = useState(uno?.comentario?.comentario ?? "");
  const [guardando, startGuardar] = useTransition();
  const largo = texto.trim().length;
  const valido = largo >= MIN_COMENTARIO_ALERTA && largo <= MAX_COMENTARIO_ALERTA;

  const guardar = () => {
    if (!valido || guardando) return;
    startGuardar(async () => {
      const r = await guardarComentarioObligaciones({ encabezadoId, claves: terceros.map((t) => t.clave), comentario: texto });
      if (r?.ok) {
        notifySuccess(r.message ?? "Comentario guardado.");
        onGuardado();
      } else {
        notifyError(r?.message ?? "No se pudo guardar el comentario.");
      }
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={uno ? `Comentario · ${etiquetaTerceroAntiguo(uno)}` : `El mismo comentario para ${contar(terceros.length, "tercero", "terceros")}`}
      footer={
        <button
          type="button"
          onClick={guardar}
          disabled={!valido || guardando}
          className="rounded-md bg-navy-700 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600 disabled:opacity-60"
        >
          {guardando ? <EstadoProcesando>Guardando</EstadoProcesando> : uno ? "Guardar comentario" : `Guardar en ${contar(terceros.length, "tercero", "terceros")}`}
        </button>
      }
    >
      <div className="flex flex-col gap-2.5">
        <div className="rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[12px] text-ink-600">
          <span className="font-semibold tabular-nums text-ink-800">
            {contar(terceros.reduce((s, t) => s + t.cantidad, 0), "obligación", "obligaciones")} · {fmtContable(Math.round(terceros.reduce((s, t) => s + t.saldo, 0) * 100) / 100)}
          </span>{" "}
          con {textoDias} de vencidas.
          {!uno && (
            <ul className="mt-1 list-disc pl-4">
              {terceros.slice(0, NOMBRADOS_EN_MODAL).map((t) => <li key={t.clave}>{etiquetaTerceroAntiguo(t)}</li>)}
              {terceros.length > NOMBRADOS_EN_MODAL && <li>y {(terceros.length - NOMBRADOS_EN_MODAL).toLocaleString("es-CO")} más.</li>}
            </ul>
          )}
        </div>
        {!uno && conComentario > 0 && (
          <Alerta nivel="accion" rotulo="Se reemplaza">
            {conComentario === 1 ? "1 de los seleccionados ya tiene comentario" : `${conComentario.toLocaleString("es-CO")} de los seleccionados ya tienen comentario`}: se reemplaza por este.
          </Alerta>
        )}
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={4}
          maxLength={MAX_COMENTARIO_ALERTA}
          autoFocus
          aria-label="Comentario"
          placeholder="En qué va: por ejemplo, se está validando con el cliente."
          className="w-full rounded-md border border-ink-200 px-3 py-2 text-[12.5px] text-ink-800 outline-none focus:border-blue-400"
        />
        <span className={`text-right text-[11px] ${largo < MIN_COMENTARIO_ALERTA ? "text-ink-500" : "text-ink-400"}`}>
          {largo < MIN_COMENTARIO_ALERTA ? `Mínimo ${MIN_COMENTARIO_ALERTA} caracteres (${largo})` : `${largo} / ${MAX_COMENTARIO_ALERTA}`}
        </span>
        <p className="text-[11.5px] text-ink-500">El comentario queda para todo el período y se conserva al cargar versiones nuevas. No hace falta para cerrar la conciliación.</p>
      </div>
    </Modal>
  );
}
