"use client";

// «Probar variantes (Beta)»: junto al editor de estructura del borrador. Vuelve a
// leer el archivo con el motor actual combinando opciones por rondas y muestra
// cuál deja el borrador cuadrado; si ninguna, los arreglos por cuenta que faltan
// en el borrador y si la diferencia viene del archivo. No guarda nada: «Usar esta
// variante» reprocesa sin IA con la estructura de la variante (lo mismo que el editor).
import { useState, useTransition } from "react";
import { Alerta } from "@/components/alerta";
import { Chip } from "@/components/ui";
import { Icon } from "@/components/icons";
import { notifyError } from "@/lib/client-notifications";
import { chevronDivulgacion } from "@/lib/ui/chevron-divulgacion";
import type { SpecCarga } from "@/lib/balance/extraccion/esquema";
import type { ArreglosVista, DiagnosticoVista, PruebaVariantesVista, VarianteVista } from "@/lib/balance/extraccion/variantes-vista";

export type ProbarVariantesFn = (
  spec: SpecCarga,
) => Promise<{ ok: true; prueba: PruebaVariantesVista } | { ok: false; message: string } | null>;

function EstadoVariante({ v }: { v: Pick<VarianteVista, "estado"> }) {
  if (v.estado === "cuadrado") return <Chip label="Cuadrado" tone="ok" />;
  if (v.estado === "sin_verificar") return <Chip label="Sin verificar" tone="ink" />;
  return <Chip label="Descuadrado" tone="err" />;
}

function ComoAplicar({ v }: { v: VarianteVista }) {
  if (v.esActual || v.aplicableEnEditor) return null;
  const pasos: string[] = [];
  if (v.cambiarImputarSoloHojas) pasos.push("cambiar «Imputar solo hojas» en la memoria de carga del cliente");
  if (v.quitarCorrecciones) pasos.push("revisar y borrar las correcciones guardadas del cliente que no apliquen a este archivo");
  if (v.quitarCorreccionesDe.length > 0) {
    pasos.push(`borrar la corrección guardada de ${v.quitarCorreccionesDe.length === 1 ? "la cuenta" : "las cuentas"} ${v.quitarCorreccionesDe.join(", ")}`);
  }
  return (
    <p className="text-[11px] leading-relaxed text-ink-500">
      {v.cambiosEstructura.length > 0
        ? `La parte de la estructura (${v.cambiosEstructura.join(" + ")}) se aplica con «Usar su estructura»; además hay que `
        : "No es un cambio de la estructura: para aplicarla hay que "}
      {pasos.join(" y ")} (Configuración › Perfiles de carga) y volver a leer el archivo.
    </p>
  );
}

function ArreglosCuenta({ a, actualId }: { a: ArreglosVista; actualId: string | undefined }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-ink-150 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <EstadoVariante v={a} />
        <span className="text-[12px] font-semibold text-ink-700">Arreglos por cuenta en el borrador</span>
      </div>
      <p className="text-[11px] leading-relaxed text-ink-500">
        {a.sobreId === actualId || a.sobre.length === 0
          ? "Sobre la lectura actual:"
          : `Sobre la variante «${a.sobre.join(" + ")}» (úsala primero):`}
      </p>
      <ol className="list-decimal pl-5 text-[11.5px] leading-relaxed text-ink-700">
        {a.pasos.map((p) => (
          <li key={p.texto}>
            <span className="font-semibold">{p.texto}</span>
            <span className="text-ink-500"> — {p.motivo}{p.soloEnBorrador ? " Solo en este borrador: el código se repite y no se memoriza." : ""}</span>
          </li>
        ))}
      </ol>
      {a.motivos.length > 0 && (
        <ul className="list-disc pl-5 text-[11px] leading-relaxed text-ink-600">
          {a.motivos.map((m) => <li key={m}>Aun así: {m}</li>)}
        </ul>
      )}
      <p className="text-[11px] leading-relaxed text-ink-500">
        Se hacen en el borrador (Desacoplar, Omitir del cálculo, Incluir de nuevo, Convertir en agrupadora o el tabulador para mover) y, al pulsar
        «Guardar cambios», {a.memorizables > 0 ? `${a.memorizables} quedan memorizados para las próximas cargas del cliente` : "no se memorizan"}.
        Omitir quita el saldo de la cuenta: confírmalo con el archivo antes de hacerlo.
      </p>
    </div>
  );
}

function Diagnostico({ d }: { d: DiagnosticoVista }) {
  const titulo =
    d.causa === "archivo"
      ? "La diferencia que queda viene del archivo"
      : d.causa === "lectura"
        ? "Hay señales de que el archivo se está leyendo mal"
        : "No se encontró una lectura que cuadre";
  return (
    <Alerta nivel="informativa" titulo={titulo}>
      {d.hallazgos.length > 0 ? (
        <ul className="list-disc pl-4">
          {d.hallazgos.map((h) => <li key={h.texto}>{h.texto}</li>)}
        </ul>
      ) : (
        "Ninguna opción de lectura ni arreglo por cuenta lo deja cuadrado: el archivo necesita revisión o un ajuste del motor."
      )}
    </Alerta>
  );
}

export function ProbarVariantesPanel({
  spec,
  reprocesando,
  onProbar,
  onUsar,
}: {
  spec: SpecCarga;
  reprocesando: boolean;
  onProbar: ProbarVariantesFn;
  onUsar: (spec: SpecCarga) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [prueba, setPrueba] = useState<PruebaVariantesVista | null>(null);
  const [probando, startProbar] = useTransition();

  const probar = () => {
    startProbar(async () => {
      const r = await onProbar(spec);
      if (!r) return;
      if (!r.ok) { notifyError(r.message); return; }
      setPrueba(r.prueba);
    });
  };

  const ocupado = probando || reprocesando;

  return (
    <div className="rounded-md border border-ink-150">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        aria-controls="probar-variantes-balance"
        className="flex w-full items-center justify-between px-3 py-2 text-[12px] font-semibold text-ink-600 hover:bg-ink-50"
      >
        <span className="inline-flex items-center gap-1.5">
          <Icon name="sliders" size={13} /> Probar variantes de lectura
          <Chip label="Beta" tone="ai" />
        </span>
        <Icon name={chevronDivulgacion(abierto)} size={12} className="text-ink-400" />
      </button>
      {abierto && (
        <div id="probar-variantes-balance" className="flex flex-col gap-3 border-t border-ink-100 px-3 py-3">
          <p className="text-[11.5px] leading-relaxed text-ink-500">
            Vuelve a leer el archivo combinando opciones por rondas —convención del crédito, débitos y créditos, las columnas de montos
            que cuadran fila a fila, la columna de código, la primera fila, otra hoja si la elegida no se deja leer, cuentas de detalle, terceros, «Imputar solo
            hojas» y las correcciones guardadas del cliente— hasta que una deje el borrador cuadrado. Si ninguna lo logra, busca los
            arreglos por cuenta que faltan en el borrador y dice si lo que queda viene del archivo.{" "}
            <span className="font-semibold">Sin IA y sin guardar nada.</span>
          </p>
          <button
            type="button"
            onClick={probar}
            disabled={ocupado}
            className="inline-flex w-fit items-center gap-1.5 rounded-md bg-navy-700 px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Icon name="play" size={12} /> {probando ? "Probando variantes…" : prueba ? "Probar de nuevo" : "Probar variantes"}
          </button>

          {prueba && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-ink-500">
                {prueba.evaluadas} variante(s) probada(s) ({prueba.lecturas} lectura(s) del archivo) en {prueba.segundos.toFixed(1)} s.
                {prueba.agotada && " Se acabó el tiempo de la búsqueda: lo mostrado es lo mejor hasta ese punto."}
                {prueba.correccionesCliente > 0 && ` El cliente tiene ${prueba.correccionesCliente} corrección(es) guardada(s).`}
                {prueba.imputarSoloHojasCliente && " El cliente tiene «Imputar solo hojas»."}
              </p>
              <ul className="flex flex-col gap-2">
                {prueba.variantes.map((v) => (
                  <li key={v.id} className={`flex flex-col gap-1 rounded-md border px-3 py-2 ${v.esActual ? "border-ink-200 bg-ink-50" : "border-ink-150"}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <EstadoVariante v={v} />
                      <span className="text-[12px] font-semibold text-ink-700">
                        {v.esActual ? "Lectura actual" : v.cambios.join(" + ")}
                      </span>
                      <span className="text-[11px] tabular-nums text-ink-500">
                        {v.cuentas.toLocaleString("es-CO")} cuentas{v.terceros > 0 ? ` · ${v.terceros.toLocaleString("es-CO")} terceros` : ""}
                      </span>
                      {!v.esActual && v.cambiosEstructura.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onUsar(v.spec)}
                          disabled={ocupado}
                          className="ml-auto inline-flex items-center gap-1 rounded-md border border-navy-200 px-2 py-0.5 text-[11.5px] font-semibold text-navy-700 hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {v.aplicableEnEditor ? "Usar esta variante" : "Usar su estructura"}
                        </button>
                      )}
                    </div>
                    {v.motivos.length > 0 && (
                      <ul className="list-disc pl-5 text-[11px] leading-relaxed text-ink-600">
                        {v.motivos.map((m) => <li key={m}>{m}</li>)}
                      </ul>
                    )}
                    {v.advertencia && <p className="text-[11px] leading-relaxed text-warn-700">{v.advertencia}</p>}
                    {v.avisoFilas && <p className="text-[11px] leading-relaxed text-warn-700">{v.avisoFilas}</p>}
                    <ComoAplicar v={v} />
                  </li>
                ))}
              </ul>
              {prueba.arreglos && <ArreglosCuenta a={prueba.arreglos} actualId={prueba.variantes.find((v) => v.esActual)?.id} />}
              {prueba.diagnostico && <Diagnostico d={prueba.diagnostico} />}
              {prueba.sinEfecto.length > 0 && (
                <p className="text-[11px] leading-relaxed text-ink-500">
                  Sin efecto por sí solas en este archivo: {prueba.sinEfecto.join(" · ")}.
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-ink-500">
                «Usar esta variante» reprocesa el archivo sin IA con esa estructura; para que las próximas cargas la usen, guárdala como
                perfil desde «Ajustar estructura del archivo».
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
