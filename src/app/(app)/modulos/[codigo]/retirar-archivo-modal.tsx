"use client";

// La X junto a cada archivo de un cargue armado con varios: no retira nada por sí sola, abre la
// confirmación con lo que sale del cargue y cómo queda.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retirarArchivoCargueModulo } from "@/app/actions/modulos-datos";
import { EstadoProcesando } from "@/components/estado-procesando";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { notifyError, notifySuccess } from "@/lib/client-notifications";
import { fmtContable, fmtNum } from "@/lib/format";

export type CargueDelArchivo = {
  encabezadoId: number;
  clienteNombre: string;
  moduloLabel: string;
  periodo: string;
  version: number;
  total: number;
};

export function RetirarArchivoButton({
  cargue,
  archivo,
  hoja,
  loteId,
  filas,
  total,
  archivos,
  nuevoPrincipal,
  bloqueo,
}: {
  cargue: CargueDelArchivo;
  archivo: string;
  hoja: string | null;
  loteId: string | null;
  /** Lo que aportó; null = no se pudo establecer (entonces `bloqueo` dice por qué no se retira). */
  filas: number | null;
  total: number | null;
  /** Cuántos archivos tiene el cargue. */
  archivos: number;
  /** El archivo que pasa a ser el principal, si se retira el principal. */
  nuevoPrincipal: { archivo: string; hoja: string | null } | null;
  /** Por qué no se puede retirar (el servidor también lo rechaza); null = se puede. */
  bloqueo: string | null;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [retirando, startRetirar] = useTransition();
  const impedido = bloqueo ?? (filas == null || total == null ? "No se pudo establecer qué filas son de este archivo." : null);

  const confirmar = () => {
    if (filas == null) return;
    startRetirar(async () => {
      const r = await retirarArchivoCargueModulo({ encabezadoId: cargue.encabezadoId, loteId, filas, archivos });
      if (!r.ok) {
        notifyError(r.message ?? "No se pudo retirar el archivo.");
        return;
      }
      setAbierto(false);
      notifySuccess(r.message ?? "El archivo se retiró del cargue.");
      router.refresh();
    });
  };

  const filaResumen = (etiqueta: string, valor: string, resaltado = false) => (
    <div className={`flex items-baseline justify-between gap-3 px-3 py-1.5 ${resaltado ? "bg-ink-50 font-semibold text-ink-800" : "text-ink-600"}`}>
      <span>{etiqueta}</span>
      <span className="whitespace-nowrap tabular-nums">{valor}</span>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={impedido != null}
        title={impedido ?? "Retirar este archivo del cargue"}
        aria-label={`Retirar «${archivo}»${hoja ? ` (hoja «${hoja}»)` : ""} del cargue`}
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
          impedido ? "cursor-not-allowed border-ink-150 text-ink-300" : "border-err-200 text-err-600 hover:bg-err-50 hover:text-err-700"
        }`}
      >
        <Icon name="x" size={11} />
      </button>

      <Modal
        open={abierto}
        onClose={() => {
          if (!retirando) setAbierto(false);
        }}
        title="Retirar un archivo del cargue"
        size="xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAbierto(false)}
              disabled={retirando}
              className="rounded-md border border-ink-200 px-3 py-2 text-[12.5px] font-medium text-ink-600 hover:bg-ink-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={retirando}
              className="inline-flex items-center gap-1.5 rounded-md bg-err-700 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-err-400 disabled:opacity-60"
            >
              {retirando ? (
                <EstadoProcesando etiqueta="Retirando" />
              ) : (
                <>
                  <Icon name="x" size={14} /> Retirar archivo
                </>
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-[12.5px]">
          <div className="rounded-lg border border-ink-150 bg-ink-50 px-4 py-3">
            <p className="break-words text-[13px] font-semibold text-ink-800">{archivo}</p>
            <p className="mt-0.5 text-[12px] text-ink-500">
              {hoja ? `Hoja «${hoja}» · ` : ""}
              {cargue.clienteNombre} · {cargue.moduloLabel} · {cargue.periodo} · v{cargue.version}
            </p>
          </div>

          {filas != null && total != null && (
            <div className="divide-y divide-ink-100 overflow-hidden rounded-lg border border-ink-150">
              {filaResumen("Total del cargue hoy", fmtContable(cargue.total))}
              {filaResumen(`Sale con este archivo (${fmtNum(filas)} ${filas === 1 ? "fila" : "filas"})`, fmtContable(total))}
              {filaResumen(`Queda con ${archivos - 1 === 1 ? "1 archivo" : `${archivos - 1} archivos`}`, fmtContable(Math.round((cargue.total - total) * 100) / 100), true)}
            </div>
          )}

          <ul className="list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-ink-600">
            {nuevoPrincipal && (
              <li>
                Es el archivo principal: «{nuevoPrincipal.archivo}»{nuevoPrincipal.hoja ? ` (hoja «${nuevoPrincipal.hoja}»)` : ""} pasa a serlo.
              </li>
            )}
            <li>No se crea una versión nueva: cambia la v{cargue.version} y el cruce se mide con lo que queda.</li>
            <li>Se conservan las marcas, los emparejamientos y las cuentas asignadas. Los comentarios de sus filas pasan a la conversación general del cargue.</li>
          </ul>

          <div className="flex gap-2 rounded-lg border border-err-200 bg-err-50 px-3 py-2.5 text-[11.5px] leading-relaxed text-err-800">
            <span className="mt-0.5 shrink-0">
              <Icon name="warn" size={14} />
            </span>
            <p>
              Esta acción no se puede deshacer: para volver a sumarlo hay que cargarlo otra vez con «+». El archivo original no se
              borra; la bitácora conserva su contenido y su SHA-256.
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
}
