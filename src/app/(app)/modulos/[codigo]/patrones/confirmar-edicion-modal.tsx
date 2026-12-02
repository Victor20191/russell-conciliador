"use client";

// Editar una versión de patrón que ya leyó cargues en firme: dice cuáles (cliente, período, fecha y
// quién cargó) y deja decidir entre modificarla o crear una versión nueva a partir de ella.
import Link from "next/link";
import { Modal } from "@/components/modal";
import { fmtDate } from "@/lib/format";
import type { UsoEdicionVm } from "@/lib/modulos/patrones/edicion-version";

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : `${n} ${varios}`);

/** «un cargue en firme» / «3 cargues en firme». */
export function textoCarguesEnFirme(total: number): string {
  return plural(total, "un cargue en firme", "cargues en firme");
}

export function ConfirmarEdicionModal({
  uso,
  nombreVersion,
  inactiva,
  alGuardar,
  rutaNueva,
  onConfirmar,
  onClose,
}: {
  uso: UsoEdicionVm;
  /** «HGI v4». */
  nombreVersion: string;
  inactiva: boolean;
  /** La pregunta salió al guardar: entró otro cargue desde que se abrió el editor. */
  alGuardar: boolean;
  rutaNueva: string;
  onConfirmar: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title={`¿Modificar ${nombreVersion}?`}
      size="xl"
      footer={
        <>
          <Link href={rutaNueva} className="rounded-md border border-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-navy-700 hover:bg-blue-50">
            Crear una versión nueva
          </Link>
          <button type="button" onClick={onConfirmar} className="rounded-md bg-navy-700 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-navy-600">
            {alGuardar ? "Sí, guardar los cambios" : "Sí, modificar esta versión"}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[12.5px] leading-relaxed text-ink-700">
        <p>
          {alGuardar && "Mientras editabas cambió lo que se leyó con esta versión. "}
          ¿Seguro que quieres modificarla? <b>{nombreVersion}</b> ya se usó en {textoCarguesEnFirme(uso.total)}:
        </p>
        {uso.cargues.length > 0 && (
          <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
            {uso.cargues.map((c) => (
              <li key={c.clave} className="rounded-md border border-warn-500 bg-warn-100 px-3 py-2">
                <div className="font-semibold text-ink-800">{c.cliente}</div>
                <div className="text-[12px] text-ink-600">
                  {c.agregado ? "Archivo agregado al cargue" : "Cargue"} de {c.periodo} (v{c.version}), cargado el {fmtDate(c.cargadoEn)} por {c.cargadoPor ?? "un usuario sin registrar"}
                </div>
                {c.archivo && <div className="break-words text-[11.5px] text-ink-500">{c.archivo}</div>}
              </li>
            ))}
          </ul>
        )}
        {uso.fueraDeCartera > 0 && (
          <p className="text-[12px] text-ink-600">
            {uso.cargues.length > 0 ? "Además, " : ""}
            {plural(uso.fueraDeCartera, "un cargue de un cliente fuera de tu cartera", "cargues de clientes fuera de tu cartera")}.
          </p>
        )}
        <p className="text-[12px] text-ink-600">
          {uso.total === 1 ? "Ese cargue no cambia, pero seguirá diciendo que se leyó" : "Esos cargues no cambian, pero seguirán diciendo que se leyeron"} con {nombreVersion}.
          {inactiva ? " Lo que modifiques rige cuando reactives la versión." : " Lo que modifiques rige desde el próximo archivo."}{" "}
          Si prefieres conservarla como está, crea una versión nueva a partir de ella.
        </p>
      </div>
    </Modal>
  );
}
