"use client";

// «Probar el mapeo»: el editor de patrones mapea columnas a ciegas —solo se ven dos celdas al
// lado de cada selector— y hasta ahora no había forma de saber si el patrón leería bien el
// archivo antes de guardarlo y aprobarlo. Este panel pide al servidor la MISMA lectura que hace
// el guardado (`revisarMapeoMuestra`), dice si quedó bien (`diagnosticarMapeo`) y muestra las
// primeras filas tal como quedan: qué fila del archivo es, si suma o no y por qué, y qué sacó el
// motor en cada columna.
//
// Es de SOLO LECTURA: no toca el mapeo del editor, así que probar nunca hace perder trabajo.
// Bajo demanda a propósito: en una versión nueva cada prueba vuelve a subir la muestra.
import { useEffect, useEffectEvent, useState, useTransition } from "react";
import { Card, Chip } from "@/components/ui";
import { notifyError } from "@/lib/client-notifications";
import { probarMapeoPatron, probarVariantesPatron } from "@/app/actions/patrones-modulo";
import { convieneProbarVariantes, motivosPorCampo } from "@/lib/modulos/extraccion/diagnostico-mapeo";
import type { SpecModulo } from "@/lib/modulos/extraccion/esquema";
import type { OrigenPruebaMapeo, ResultadoPruebaMapeo } from "@/lib/modulos/extraccion/vista-prueba-mapeo";
import { LIMITE_FILAS_PRUEBA } from "@/lib/modulos/extraccion/vista-prueba-mapeo";
import { textoCeldaDetalle } from "@/lib/modulos/celda-detalle-modulo";
import type { PreguntasCarga } from "@/lib/modulos/mapeo-de-carga";
import type { VarianteMapeoVista } from "@/lib/modulos/patrones/variantes-mapeo-vista";
import { camposRespuestasPrueba, conPropuestas, sinResponderDelArchivo, type RespuestasPrueba } from "@/lib/modulos/respuestas-carga-prueba";
import type { RevisionCampos } from "../editor-mapeo-modulo";
import { BalancePrueba } from "./balance-prueba";
import { RespuestasCargaPrueba } from "./respuestas-carga-prueba";
import { SemaforoMapeo } from "./semaforo-mapeo";
import { VariantesMapeoPanel } from "./variantes-mapeo-panel";

/** De dónde sale el archivo que se prueba: lo que el editor tenga a mano en ese momento. */
export type FuentePrueba =
  | { tipo: "muestra"; archivo: File }
  | { tipo: "version"; id: number }
  | { tipo: "original"; recepcionLoteId: string };

type Resultado = Extract<ResultadoPruebaMapeo, { ok: true }>;

const esNumerica = (tipo: string) => tipo === "numero" || tipo === "moneda";

function OrigenProbado({ origen }: { origen: OrigenPruebaMapeo }) {
  if (origen.tipo === "original") {
    return (
      <>
        Probado sobre «{origen.nombre}» de {origen.cliente} — archivo de referencia, no es la muestra del patrón.
      </>
    );
  }
  return <>Probado sobre «{origen.nombre}».</>;
}

export function PruebaMapeoPatron({
  moduloCodigo,
  clasificadorEtiqueta,
  spec,
  fuente,
  puedeProbar,
  onError,
  accion,
  respuestas,
  simularCarga,
  onRevision,
  clienteMuestra,
  variantes,
  probarAlAbrir = false,
}: {
  moduloCodigo: string;
  /** Cómo llama el módulo a lo que agrupa el archivo («Tipo de inventario», «Concepto»). */
  clasificadorEtiqueta: string;
  spec: SpecModulo;
  /**
   * Se resuelve al pulsar, no al pintar: en una versión nueva el archivo vive en un `ref` del
   * editor y leerlo durante el render no está permitido.
   */
  fuente: () => FuentePrueba | null;
  /** ¿Ya hay algún archivo con el que probar? */
  puedeProbar: boolean;
  /**
   * Se llama con el error de la prueba o, si la lectura salió, con el PRIMER impedimento del
   * mapeo: el editor decide si ese mensaje corresponde a un campo (y le lleva el foco). El panel
   * sigue mostrando todos los impedimentos; esto solo avisa, no cambia lo que se pinta.
   */
  onError?: (mensaje: string) => void;
  /**
   * La acción que lee el archivo. Por defecto la de la pantalla de patrones (administradores);
   * la carga pasa `probarMapeoCarga`, que prueba sobre el original con el permiso de cargar.
   */
  accion?: (fd: FormData) => Promise<ResultadoPruebaMapeo>;
  /**
   * En la CARGA: las respuestas que ya tiene el modal, con los mismos campos que «Leer y crear
   * borrador». La prueba lee con ellas, por la misma puerta que la carga (`mapeoDeCarga`).
   */
  respuestas?: () => Record<string, string>;
  /**
   * En el EDITOR DE PATRONES: las preguntas que hace la carga de este módulo y lo que se responde.
   * El panel las pide y la prueba lee con ellas, como leerá la carga. Las guarda el editor: sobreviven
   * a otra muestra u otra hoja y quedan con la versión.
   */
  simularCarga?: { preguntas: PreguntasCarga; respuestas: RespuestasPrueba; onCambio: (siguiente: RespuestasPrueba) => void };
  /** Lo que la prueba dijo de cada campo, para mostrarlo en el editor del mapeo. */
  onRevision?: (revision: RevisionCampos) => void;
  /**
   * EDITOR DE PATRONES: el cliente de la muestra, para comparar el total con su balance (`null` si aún
   * no se elige). Sin esta propiedad no se ofrece: en la carga, el cruce lo hace la conciliación.
   */
  clienteMuestra?: { id: number; nombre: string } | null;
  /**
   * EDITOR DE PATRONES: «Probar variantes (Beta)» cuando la prueba no queda lista. `onUsar` pone el
   * mapeo de la variante en el editor; con otra hoja, el editor carga antes sus columnas. Sin
   * `puedeCambiarHoja`, esa se elige a mano.
   */
  variantes?: { onUsar: (variante: VarianteMapeoVista) => void; puedeCambiarHoja: boolean };
  /** Se acaba de usar una variante de otra hoja: prueba el mapeo apenas aparece. */
  probarAlAbrir?: boolean;
}) {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [specProbado, setSpecProbado] = useState<string | null>(null);
  const [probando, startProbar] = useTransition();

  const [pruebas, setPruebas] = useState(0);
  // El total, el pie y el mes se buscan en el archivo hasta que alguien los responda aquí.
  const [respondido, setRespondido] = useState(false);
  const [leidoCompleto, setLeidoCompleto] = useState(false);

  // Las respuestas con que se probaría AHORA: las del modal o las que supone el panel.
  const camposDe = (mapeo: SpecModulo) => (simularCarga ? camposRespuestasPrueba(simularCarga.preguntas, mapeo, simularCarga.respuestas) : respuestas?.() ?? {});
  const proponer = simularCarga != null && !respondido && sinResponderDelArchivo(simularCarga.respuestas);
  // Lo probado vale mientras no cambien ni el mapeo ni las respuestas.
  const firmaDe = (mapeo: SpecModulo) => JSON.stringify({ spec: mapeo, campos: camposDe(mapeo), proponer });
  const obsoleto = resultado != null && specProbado !== firmaDe(spec);
  const propuestas = proponer && resultado ? resultado.propuestas : {};

  /** El archivo, el mapeo y las respuestas, como los reciben la prueba y las variantes. */
  const formulario = (mapeo: SpecModulo, archivoCompleto: boolean): FormData | null => {
    const origen = fuente();
    if (!origen) {
      notifyError("Sube la muestra del aplicativo para probar el mapeo.");
      return null;
    }
    const fd = new FormData();
    fd.set("moduloCodigo", moduloCodigo);
    fd.set("specJson", JSON.stringify(mapeo));
    for (const [clave, valor] of Object.entries(camposDe(mapeo))) fd.set(clave, valor);
    if (proponer) fd.set("proponer", "1");
    if (archivoCompleto) fd.set("archivoCompleto", "1");
    fd.set("fuente", origen.tipo);
    if (origen.tipo === "muestra") fd.set("archivo", origen.archivo);
    if (origen.tipo === "version") fd.set("versionId", String(origen.id));
    if (origen.tipo === "original") fd.set("recepcionLoteId", origen.recepcionLoteId);
    return fd;
  };

  const probar = (archivoCompleto = false, mapeo = spec) => {
    const fd = formulario(mapeo, archivoCompleto);
    if (!fd) return;
    startProbar(async () => {
      const r = await (accion ?? probarMapeoPatron)(fd);
      if (!r.ok) {
        const mensaje = r.message ?? "No se pudo probar el mapeo.";
        notifyError(mensaje);
        onError?.(mensaje);
        return;
      }
      setResultado(r);
      setSpecProbado(firmaDe(mapeo));
      setLeidoCompleto(archivoCompleto);
      setPruebas((n) => n + 1);
      onRevision?.({ spec: { hoja: mapeo.hoja, filaEncabezado: mapeo.filaEncabezado, columnas: mapeo.columnas }, motivos: motivosPorCampo(r.diagnostico) });
      const [primerImpedimento] = r.impedimentos;
      if (primerImpedimento) onError?.(primerImpedimento);
    });
  };

  const alAbrir = useEffectEvent(() => { if (probarAlAbrir) probar(); });
  useEffect(() => { alAbrir(); }, []);

  const sinMovimientos = resultado != null && resultado.filasProducidas > 0 && resultado.movimientos === 0;

  return (
    <Card className="flex flex-col gap-3 p-4 text-[12.5px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">Prueba del mapeo</span>
          {obsoleto && <Chip label="el mapeo o las respuestas cambiaron desde esta prueba" tone="warn" />}
        </div>
        <button
          type="button"
          onClick={() => probar()}
          disabled={probando || !puedeProbar}
          className="whitespace-nowrap rounded-md border border-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-navy-700 hover:bg-blue-50 disabled:opacity-60"
        >
          {probando ? "Probando…" : resultado ? "Volver a probar" : "Probar el mapeo"}
        </button>
      </div>

      {!resultado && (
        <p className="text-[11.5px] leading-snug text-ink-500">
          Lee el archivo y dice si el mapeo quedó bien: compara el total con el del archivo, revisa lo que trae cada
          campo y muestra las primeras filas como las va a leer el sistema, con el valor y
          el {clasificadorEtiqueta.toLowerCase()} de cada una. Con archivos grandes puede tardar unos segundos.
        </p>
      )}

      {resultado && (
        <div className={probando || obsoleto ? "opacity-60" : ""}>
          <SemaforoMapeo
            diagnostico={resultado.diagnostico}
            rotuloListo={simularCarga ? "Listo para guardar" : "Listo para leer"}
            acciones={{
              recorte: (
                <button type="button" onClick={() => probar(true)} disabled={probando || !puedeProbar} className="whitespace-nowrap font-semibold text-navy-700 underline underline-offset-2 disabled:opacity-60">
                  Leer el archivo completo
                </button>
              ),
            }}
          />
        </div>
      )}

      {variantes && resultado && !obsoleto && convieneProbarVariantes(resultado.diagnostico) && (
        <VariantesMapeoPanel
          key={pruebas}
          ocupado={probando}
          puedeCambiarHoja={variantes.puedeCambiarHoja}
          buscar={async () => {
            const fd = formulario(spec, leidoCompleto);
            return fd ? probarVariantesPatron(fd) : null;
          }}
          onUsar={(variante) => {
            variantes.onUsar(variante);
            if (!variante.cambiaHoja) probar(leidoCompleto, variante.spec);
          }}
        />
      )}

      {resultado && !obsoleto && clienteMuestra !== undefined && resultado.diagnostico.filas > 0 && !resultado.recorte && (
        <BalancePrueba
          key={`${pruebas}:${clienteMuestra?.id ?? ""}`}
          moduloCodigo={moduloCodigo}
          cliente={clienteMuestra}
          diagnostico={resultado.diagnostico}
          corte={resultado.corte}
        />
      )}

      {simularCarga && (
        <RespuestasCargaPrueba
          preguntas={simularCarga.preguntas}
          spec={spec}
          valor={conPropuestas(simularCarga.respuestas, propuestas)}
          propuestas={propuestas}
          onCambio={(siguiente, clave) => {
            // Responder el total, el pie o el mes acepta lo demás que se encontró; cambiar otra
            // respuesta no lo fija: se vuelve a buscar en la siguiente prueba.
            if (clave === "total" || clave === "celdaTotal" || clave === "celdaPie" || clave === "mes") {
              setRespondido(true);
              simularCarga.onCambio(siguiente);
            } else {
              simularCarga.onCambio({ ...simularCarga.respuestas, [clave]: siguiente[clave] });
            }
          }}
        />
      )}

      {resultado && (
        <div className={`flex flex-col gap-3 ${probando ? "opacity-60" : ""}`}>
          {resultado.pendientesCarga.length > 0 && (
            <p className="text-[11.5px] leading-snug text-ink-600">
              La carga no crearía el borrador hasta responder lo que falta. La tabla muestra la lectura sin esas respuestas.
            </p>
          )}
          {resultado.respuestasCarga.length > 0 && (
            <p className="text-[11.5px] leading-snug text-ink-600">
              <span className="font-semibold">Leído como en la carga, con:</span> {resultado.respuestasCarga.join(" · ")}.
            </p>
          )}
          {sinMovimientos && (
            <p className="text-[11.5px] leading-snug text-ink-600">
              El archivo produce {resultado.filasProducidas.toLocaleString("es-CO")} filas, pero ninguna suma: todas
              quedaron como total o agrupadora. Revisa la primera fila de datos y la columna del valor.
            </p>
          )}

          {resultado.avisos.map((a) => (
            <p key={a} className="rounded-md border border-ink-150 bg-ink-50 px-3 py-2 text-[11.5px] leading-relaxed text-ink-600">{a}</p>
          ))}

          {resultado.filas.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-ink-150">
              <table className="w-full text-[12px]">
                <thead className="bg-ink-50 text-left text-ink-500">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Fila</th>
                    <th className="px-2.5 py-2 font-semibold">Qué hace</th>
                    {resultado.columnas.map((c) => (
                      <th key={c.nombre} className={`px-2.5 py-2 font-semibold ${esNumerica(c.tipo) ? "text-right" : ""}`}>
                        {c.etiqueta}
                        <span className="ml-1 font-normal text-ink-400">{c.nota ? `· ${c.nota}` : c.letra}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {resultado.filas.map((f) => (
                    <tr
                      key={f.filaNum}
                      className={`border-t border-ink-100 ${f.tipoFila === "total" ? "bg-ink-50" : ""} ${f.imputa ? "" : "text-ink-400"} ${f.salto ? "border-t-2 border-dashed border-ink-300" : ""}`}
                    >
                      <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums">{f.filaNum}</td>
                      <td className="px-2.5 py-1.5">
                        <Chip label={f.motivoTexto} tone={f.imputa ? "ok" : "ink"} />
                      </td>
                      {resultado.columnas.map((c, i) => (
                        <td key={c.nombre} className={`px-2.5 py-1.5 ${esNumerica(c.tipo) ? "whitespace-nowrap text-right tabular-nums" : ""}`}>
                          {textoCeldaDetalle(f.celdas[i], c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[11.5px] leading-snug text-ink-500">
            {resultado.filas.length > 0 && (
              <>
                {resultado.filasProducidas > LIMITE_FILAS_PRUEBA
                  ? `Primeras ${LIMITE_FILAS_PRUEBA} de ${resultado.filasProducidas.toLocaleString("es-CO")} filas leídas`
                  : `${resultado.filasProducidas.toLocaleString("es-CO")} filas leídas`}
                {" · "}
                {resultado.movimientos.toLocaleString("es-CO")} suman
                {" · "}
              </>
            )}
            hoja «{resultado.hoja}» ({resultado.totalFilasHoja.toLocaleString("es-CO")} filas del archivo).{" "}
            <OrigenProbado origen={resultado.origen} />
          </p>
        </div>
      )}
    </Card>
  );
}
