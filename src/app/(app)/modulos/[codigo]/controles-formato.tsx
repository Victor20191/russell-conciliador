// CONTROLES DEL FORMATO (Cartera y CxP): una barra por control que pide el tipo del archivo —
// documentos contra el total del cliente, edades contra el total, terceros contra el total de su
// cuenta— con su veredicto, o «sin validar» y el porqué cuando el archivo no trae con qué
// comparar. Lo usan el borrador (resumen, dentro de «Validación del archivo») y las Novedades del
// dato cargado (con las tablas).
import { Alerta } from "@/components/alerta";
import { ROTULO_EFECTO_CARGA } from "@/components/efecto-carga";
import { fmtContable, fmtNum } from "@/lib/format";
import type { ControlesFormatoCartera, EstadoControlFormato, RangosSinCifras } from "@/lib/modulos/cartera/controles-formato";
import { esTipoFormatoDeclarable, INFO_TIPO_FORMATO } from "@/lib/modulos/cartera/tipo-formato";

const TONO: Record<EstadoControlFormato, string> = {
  cuadra: "border-ok-100 bg-ok-100 text-ok-700",
  descuadre: "border-info-200 bg-info-50 text-info-700",
  no_validado: "border-ink-150 bg-ink-50 text-ink-600",
};
/** Documentos y edades: el descuadre pide un comentario para cerrar (ámbar). El de cuenta solo informa. */
const TONO_COMENTARIO: Record<EstadoControlFormato, string> = { ...TONO, descuadre: "border-warn-300 bg-warn-50 text-warn-700" };
const VEREDICTO: Record<EstadoControlFormato, string> = {
  cuadra: "cuadra",
  descuadre: "no coincide",
  no_validado: "sin validar",
};
const encabezadoTabla = "bg-ink-50 text-left text-ink-500";
const celda = "px-2.5 py-1.5";
/** Diferencias que se nombran en el resumen del borrador (el detalle completo va en Novedades). */
const EN_RESUMEN = 4;

function Mas({ cantidad, mostradas }: { cantidad: number; mostradas: number }) {
  if (cantidad <= mostradas) return null;
  return <div className="mt-1 text-[11.5px] text-ink-500">y {fmtNum(cantidad - mostradas)} más.</div>;
}

const plural = (n: number, uno: string, varios: string) => `${fmtNum(n)} ${n === 1 ? uno : varios}`;
/** «, 3 documentos» cuando la diferencia es de todo el bloque del cliente. */
const documentosDelBloque = (n: number | undefined) => (n != null && n > 1 ? `, ${fmtNum(n)} documentos` : "");

/** Rangos que se nombran en el aviso de rangos vacíos. */
const RANGOS_EN_AVISO = 8;

/**
 * Formato con edades cuyos documentos no traen cifra en ningún rango: el cargue queda sin edades.
 * Informa (azul): se puede cargar igual. En el borrador dice cómo corregirlo antes de cargar; en el
 * cargue, que hay que volver a cargar.
 */
function AvisoRangosSinCifras({ aviso, cargado }: { aviso: RangosSinCifras; cargado: boolean }) {
  const { documentos, rangos } = aviso;
  const nombrados = rangos.slice(0, RANGOS_EN_AVISO).join(", ") + (rangos.length > RANGOS_EN_AVISO ? "…" : "");
  const cuales = rangos.length > 0 ? `cifra en sus rangos (${nombrados})` : "rangos de edad, aunque el formato los pide";
  return (
    <Alerta nivel="informativa" rotulo={cargado ? undefined : ROTULO_EFECTO_CARGA.informativa} titulo="Los rangos de edad vienen vacíos">
      {documentos === 1 ? `El único documento con saldo no trae ${cuales}` : `Ninguno de los ${fmtNum(documentos)} documentos con saldo trae ${cuales}`}
      {cargado ? ", así que este cargue quedó sin edades." : ", así que se cargaría sin edades."} Suele pasar cuando la lectura toma cada rango
      de la columna de su título y en el archivo las cifras están en otra.{" "}
      {cargado
        ? "Si el archivo sí trae las edades, vuelve a cargarlo con una versión del patrón que las lea."
        : "Si el archivo sí trae las edades, usa «Corregir lectura» con otra versión del patrón o pide a un administrador que corrija la versión."}
    </Alerta>
  );
}

export function ControlesFormato({
  controles,
  detalle = false,
}: {
  controles: ControlesFormatoCartera;
  /** Con tablas de diferencias (Novedades); sin él, un resumen de una línea (borrador). */
  detalle?: boolean;
}) {
  const { documentosVsCliente: docs, edadesVsTotal: edades, tercerosVsCuenta: porCuenta } = controles;
  const formato = controles.tipos.map((t) => INFO_TIPO_FORMATO[t].etiqueta).join(" + ");
  // Cargues anteriores al 22/Sep/2026: se leyeron por cuenta y NIT, que ya no se acepta.
  const retirado = controles.tipos.filter((t) => !esTipoFormatoDeclarable(t)).map((t) => INFO_TIPO_FORMATO[t].etiqueta);
  return (
    <div className="flex flex-col gap-1.5" aria-label="Controles del formato">
      <div className="text-[11.5px] text-ink-600">
        <span className="font-semibold text-ink-700">Formato: {formato}</span>
        {controles.deducido ? " · deducido del mapeo, el patrón no lo declara" : ""}
      </div>
      {retirado.length > 0 && (
        <div className="rounded-md border border-info-500 bg-info-100 px-3 py-2 text-[11.5px] leading-relaxed text-info-700">
          Este cargue se leyó con el formato «{retirado.join(" + ")}», que ya no se acepta: sin documento ni edades no hay con qué validar el
          auxiliar. Lo cargado se conserva con sus controles; para el próximo período pide el auxiliar por documento o por edades.
        </div>
      )}

      {controles.rangosSinCifras && <AvisoRangosSinCifras aviso={controles.rangosSinCifras} cargado={detalle} />}

      {docs && (
        <div className={`rounded-md border px-3 py-2 text-[12px] ${TONO_COMENTARIO[docs.estado]}`}>
          <span className="font-semibold">Documentos vs subtotal del cliente — {VEREDICTO[docs.estado]}:</span>{" "}
          {docs.estado === "no_validado" ? (
            docs.motivo
          ) : docs.estado === "cuadra" ? (
            <>
              {docs.comparados === 1 ? "el cliente con subtotal coincide" : `los ${fmtNum(docs.comparados)} clientes con subtotal coinciden`} con la
              suma de sus documentos (<span className="font-semibold">{fmtContable(docs.totales.declarado)}</span>).
            </>
          ) : (
            <>
              {plural(docs.diferencias.cantidad, "cliente difiere", "clientes difieren")} de la suma de sus documentos
              {" "}(Δ total <span className="font-semibold">{fmtContable(docs.totales.diferencia)}</span>).
              {!detalle && (
                <>
                  {" "}
                  {docs.diferencias.filas.slice(0, EN_RESUMEN).map((f) => `${f.nombre ?? f.claveTercero}: subtotal ${fmtContable(f.declarado)} vs Σ ${fmtContable(f.calculado)}`).join("; ")}
                  {docs.diferencias.cantidad > EN_RESUMEN ? "…" : "."}
                </>
              )}
            </>
          )}
          {docs.sinTotal > 0 && (
            <span className="ml-1 opacity-80">{plural(docs.sinTotal, "cliente no trae", "clientes no traen")} total en el archivo.</span>
          )}
        </div>
      )}
      {detalle && docs && docs.diferencias.cantidad > 0 && (
        <div>
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className={encabezadoTabla}>
                <tr>
                  <th className={`${celda} font-semibold`}>Cliente</th>
                  <th className={`${celda} font-semibold`}>Identificación</th>
                  <th className={`${celda} text-right font-semibold`}>Total del archivo</th>
                  <th className={`${celda} text-right font-semibold`}>Σ documentos</th>
                  <th className={`${celda} text-right font-semibold`}>Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {docs.diferencias.filas.map((f) => (
                  <tr key={f.claveTercero} className="border-t border-ink-100">
                    <td className={`${celda} text-ink-700`}>{f.nombre ?? "—"}</td>
                    <td className={`whitespace-nowrap ${celda} tabular-nums text-ink-500`}>{f.claveTercero.startsWith("~") ? "—" : f.claveTercero}</td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{fmtContable(f.declarado)}</td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{f.estado === "solo_declarado" ? "sin documentos" : fmtContable(f.calculado)}</td>
                    <td className={`${celda} whitespace-nowrap text-right font-semibold tabular-nums text-err-700`}>{fmtContable(f.diferencia)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Mas cantidad={docs.diferencias.cantidad} mostradas={docs.diferencias.filas.length} />
        </div>
      )}

      {porCuenta && (
        <div className={`rounded-md border px-3 py-2 text-[12px] ${TONO[porCuenta.estado]}`}>
          <span className="font-semibold">Terceros vs total de la cuenta — {VEREDICTO[porCuenta.estado]}:</span>{" "}
          {porCuenta.estado === "no_validado" ? (
            porCuenta.motivo
          ) : porCuenta.estado === "cuadra" ? (
            <>
              {porCuenta.comparadas === 1 ? "la cuenta con total coincide" : `las ${fmtNum(porCuenta.comparadas)} cuentas con total coinciden`} con la
              suma de sus terceros (<span className="font-semibold">{fmtContable(porCuenta.totales.declarado)}</span>).
            </>
          ) : (
            <>
              {plural(porCuenta.diferencias.cantidad, "cuenta difiere", "cuentas difieren")} de la suma de sus terceros
              {" "}(Δ total <span className="font-semibold">{fmtContable(porCuenta.totales.diferencia)}</span>).
              {!detalle && (
                <>
                  {" "}
                  {porCuenta.diferencias.filas.slice(0, EN_RESUMEN).map((f) => `${f.cuenta}: total ${fmtContable(f.declarado)} vs Σ ${fmtContable(f.calculado)}`).join("; ")}
                  {porCuenta.diferencias.cantidad > EN_RESUMEN ? "…" : "."}
                </>
              )}
            </>
          )}
          {porCuenta.sinTotal > 0 && (
            <span className="ml-1 opacity-80">{plural(porCuenta.sinTotal, "cuenta no trae", "cuentas no traen")} total en el archivo.</span>
          )}
        </div>
      )}
      {detalle && porCuenta && porCuenta.diferencias.cantidad > 0 && (
        <div>
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className={encabezadoTabla}>
                <tr>
                  <th className={`${celda} font-semibold`}>Cuenta</th>
                  <th className={`${celda} font-semibold`}>Descripción</th>
                  <th className={`${celda} text-right font-semibold`}>Total del archivo</th>
                  <th className={`${celda} text-right font-semibold`}>Σ terceros</th>
                  <th className={`${celda} text-right font-semibold`}>Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {porCuenta.diferencias.filas.map((f) => (
                  <tr key={f.cuenta} className="border-t border-ink-100">
                    <td className={`whitespace-nowrap ${celda} tabular-nums text-ink-700`}>{f.cuenta}</td>
                    <td className={`${celda} text-ink-700`}>{f.nombre ?? "—"}</td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{fmtContable(f.declarado)}</td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{fmtContable(f.calculado)}</td>
                    <td className={`${celda} whitespace-nowrap text-right font-semibold tabular-nums text-err-700`}>{fmtContable(f.diferencia)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Mas cantidad={porCuenta.diferencias.cantidad} mostradas={porCuenta.diferencias.filas.length} />
        </div>
      )}

      {edades && (
        <div className={`rounded-md border px-3 py-2 text-[12px] ${TONO_COMENTARIO[edades.estado]}`}>
          <span className="font-semibold">Edades vs total — {VEREDICTO[edades.estado]}:</span>{" "}
          {edades.estado !== "no_validado" && edades.saldoEnPrimeraFila && (
            <>el archivo trae el saldo de cada cliente solo en su primera fila, así que se compara contra las edades de todos sus documentos: </>
          )}
          {edades.estado === "no_validado" ? (
            edades.motivo
          ) : edades.estado === "cuadra" ? (
            edades.saldoEnPrimeraFila ? (
              <>en {edades.comparadas === 1 ? "el cliente" : `los ${fmtNum(edades.comparadas)} clientes`} con edades y saldo, las edades suman el saldo.</>
            ) : (
              <>en {edades.comparadas === 1 ? "la fila" : `las ${fmtNum(edades.comparadas)} filas`} con edades y total, las edades suman el total.</>
            )
          ) : (
            <>
              {edades.saldoEnPrimeraFila
                ? <>en {plural(edades.diferencias.cantidad, "cliente", "clientes")} de {fmtNum(edades.comparadas)} la suma de las edades no es el saldo.</>
                : <>en {plural(edades.diferencias.cantidad, "fila", "filas")} de {fmtNum(edades.comparadas)} la suma de las edades no es el total.</>}
              {!detalle && (
                <>
                  {" "}
                  {edades.diferencias.filas.slice(0, EN_RESUMEN).map((f) => `fila ${f.filaNum} del Excel (${f.tercero}${documentosDelBloque(f.documentos)}): total ${fmtContable(f.total)} vs Σ ${fmtContable(f.sumaEdades)}`).join("; ")}
                  {edades.diferencias.cantidad > EN_RESUMEN ? "…" : "."}
                </>
              )}
            </>
          )}
        </div>
      )}
      {detalle && edades && edades.diferencias.cantidad > 0 && (
        <div>
          <div className="overflow-x-auto rounded-md border border-ink-150">
            <table className="w-full text-[12px]">
              <thead className={encabezadoTabla}>
                <tr>
                  <th className={`${celda} font-semibold`} title="Número de fila en el archivo original, el mismo que muestra Excel">Fila Excel</th>
                  <th className={`${celda} font-semibold`}>Tercero</th>
                  <th className={`${celda} font-semibold`}>Documento</th>
                  <th className={`${celda} text-right font-semibold`}>Total</th>
                  <th className={`${celda} text-right font-semibold`}>Σ edades</th>
                  <th className={`${celda} text-right font-semibold`}>Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {edades.diferencias.filas.map((f) => (
                  <tr key={f.filaNum} className="border-t border-ink-100">
                    <td className={`whitespace-nowrap ${celda} tabular-nums text-ink-500`}>{f.filaNum}</td>
                    <td className={`${celda} text-ink-700`}>{f.tercero}</td>
                    <td className={`${celda} text-ink-700`}>
                      {f.documento ?? "—"}
                      {f.documentos != null && f.documentos > 1 && <span className="text-ink-500"> y {plural(f.documentos - 1, "documento más", "documentos más")}</span>}
                    </td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{fmtContable(f.total)}</td>
                    <td className={`${celda} whitespace-nowrap text-right tabular-nums text-ink-700`}>{fmtContable(f.sumaEdades)}</td>
                    <td className={`${celda} whitespace-nowrap text-right font-semibold tabular-nums text-err-700`}>{fmtContable(f.diferencia)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Mas cantidad={edades.diferencias.cantidad} mostradas={edades.diferencias.filas.length} />
        </div>
      )}
    </div>
  );
}
