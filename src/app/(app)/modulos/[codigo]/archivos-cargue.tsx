"use client";

// Columna «Archivo» del listado de cargues. Un cargue de un solo archivo muestra todo; uno armado con
// varios (el principal más los agregados) deja a la vista cuántos son y qué trae cada uno, y el
// detalle de cada archivo —nombre, hoja, con qué se leyó y quién cargó— se expande.
import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui";
import type { ArchivoCargaRotulado } from "@/lib/modulos/archivos-carga";
import { contenidoResta, descripcionContenidoCargado, INFO_CONTENIDO_ARCHIVO, type ContenidoArchivo } from "@/lib/modulos/ingresos/contenido-archivo";
import { capitalizarLectura } from "@/lib/modulos/lectura-usada";
import { chevronDivulgacion } from "@/lib/ui/chevron-divulgacion";
import { etiquetaOrigen } from "./listado-compartido";

/** Qué trae un archivo del cargue (Ingresos): «Facturas», «Notas crédito», «Devoluciones»… En ámbar, lo que resta. */
function RotuloContenido({ contenido, invertido, archivo }: { contenido: ContenidoArchivo; invertido: boolean; archivo?: string }) {
  return (
    <span
      className={`rounded px-1 text-[9.5px] font-medium uppercase tracking-wide ${contenidoResta(contenido) ? "bg-warn-100 text-warn-700" : "bg-blue-50 text-navy-700"}`}
      title={`${archivo ? `${archivo} · ` : ""}Declarado al cargarlo: ${descripcionContenidoCargado(contenido, invertido)}.`}
    >
      {INFO_CONTENIDO_ARCHIVO[contenido].rotulo}
    </span>
  );
}

export function ArchivosCargue({
  archivos,
  archivoNombre,
  hoja,
  leidoCon,
  origen,
  cargadoPor,
  href,
  abrirPorBusqueda,
  comentarios,
}: {
  /** El principal (si el cargue guardó su nombre) y los agregados, en orden. */
  archivos: readonly ArchivoCargaRotulado[];
  archivoNombre: string | null;
  hoja: string | null;
  leidoCon: string | null;
  origen: string | null;
  cargadoPor: string | null;
  /** El cargue, para abrirlo desde el nombre del archivo. */
  href: string;
  /** El buscador encontró el archivo por su nombre: el detalle se muestra, porque ahí está. */
  abrirPorBusqueda: boolean;
  /** Las conversaciones del cargue: siempre a la vista. */
  comentarios?: ReactNode;
}) {
  const idDetalle = useId();
  // Lo que el usuario decidió manda; mientras no toque el botón, se abre solo por la búsqueda.
  const [elegido, setElegido] = useState<boolean | null>(null);
  const principal = archivos.find((a) => !a.esAnexo) ?? null;
  const anexos = archivos.filter((a) => a.esAnexo);
  // El principal SIEMPRE existe aunque el cargue legado no guardara su nombre.
  const total = 1 + anexos.length;
  const varios = anexos.length > 0;
  const abierto = elegido ?? abrirPorBusqueda;

  const detalle = (
    <>
      <span className="flex flex-wrap items-center gap-1.5">
        {/* Los cargues antiguos no guardaron el nombre del archivo: ahí el renglón se abre por «Ver». */}
        {archivoNombre ? (
          <Link href={href} className="truncate font-medium text-blue-600 hover:underline" title={archivoNombre}>
            {archivoNombre}
          </Link>
        ) : (
          <span className="text-ink-400" title="Cargue histórico sin nombre de archivo">
            — sin archivo —
          </span>
        )}
        {hoja && (
          <span className="text-[10.5px] text-ink-400" title="Hoja importada">
            · hoja «{hoja}»
          </span>
        )}
        {principal?.contenido && <RotuloContenido contenido={principal.contenido} invertido={principal.signoInvertido} />}
        {!varios && comentarios}
      </span>
      {/* Con qué se leyó el archivo principal; cada anexo dice el suyo. */}
      <span className="block text-[10.5px] text-ink-400">{leidoCon ? capitalizarLectura(leidoCon) : etiquetaOrigen(origen)}</span>
      {/* Archivos agregados al cargue (mismo período, misma versión vigente), con su hoja. */}
      {anexos.map((anexo, i) => (
        <span key={`${anexo.archivo}-${i}`} className="mt-1 block">
          <span className="flex flex-wrap items-center gap-1 text-[11px] text-ink-500">
            <span className="rounded bg-ink-100 px-1 text-[9.5px] font-medium uppercase tracking-wide text-ink-400">
              anexo
            </span>
            <span className="truncate" title={anexo.archivo}>
              {anexo.archivo}
            </span>
            {anexo.hoja && <span className="text-[10.5px] text-ink-400">· hoja «{anexo.hoja}»</span>}
            {anexo.contenido && <RotuloContenido contenido={anexo.contenido} invertido={anexo.signoInvertido} />}
          </span>
          {anexo.leidoCon && <span className="block text-[10.5px] text-ink-400">{capitalizarLectura(anexo.leidoCon)}</span>}
        </span>
      ))}
      {cargadoPor && <span className="block text-[10.5px] text-ink-400">por {cargadoPor}</span>}
    </>
  );
  if (!varios) return detalle;

  return (
    <>
      <span className="flex flex-wrap items-center gap-1.5">
        {/* AVISO de carga fraccionada: el período no salió de un solo archivo, sino del principal
            más los agregados. Siempre a la vista, con lo que trae cada uno. */}
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={idDetalle}
          onClick={() => setElegido(!abierto)}
          // Sin globo: quedaría encima del detalle que se abre. El nombre de cada archivo sale en su etiqueta.
          aria-label={`${abierto ? "Ocultar" : "Ver"} el detalle de los ${total} archivos`}
          className="inline-flex items-center gap-1 rounded-md py-0.5 pr-1 text-ink-500 hover:bg-ink-100"
        >
          <Icon name={chevronDivulgacion(abierto)} size={12} className="shrink-0" />
          <Chip label={`${total} archivos`} tone="warn" />
        </button>
        {archivos.map((a, i) => a.contenido && (
          <RotuloContenido key={`${a.archivo}-${i}`} contenido={a.contenido} invertido={a.signoInvertido} archivo={a.archivo} />
        ))}
        {comentarios}
      </span>
      <div id={idDetalle} hidden={!abierto} className="mt-1.5 border-l-2 border-ink-150 pl-2">
        {detalle}
      </div>
    </>
  );
}
