"use client";

// Columna «Archivo» del listado de cargues. Un cargue de un solo archivo muestra todo; uno armado con
// varios (el principal más los agregados) deja a la vista cuántos son y qué trae cada uno, y el
// detalle de cada archivo —nombre, hoja, cuánto aportó, con qué se leyó y quién cargó— se expande. Ahí
// cada archivo lleva su X para retirarlo del cargue.
import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui";
import { fmtContable, fmtNum } from "@/lib/format";
import type { ArchivoCargaRotulado } from "@/lib/modulos/archivos-carga";
import type { TotalArchivo } from "@/lib/modulos/reparto-archivos";
import { capitalizarLectura } from "@/lib/modulos/lectura-usada";
import type { RotuloQueTrae } from "@/lib/modulos/que-trae";
import { chevronDivulgacion } from "@/lib/ui/chevron-divulgacion";
import { DeclararQueTraeButton } from "./declarar-que-trae";
import { etiquetaOrigen } from "./listado-compartido";
import { RetirarArchivoButton, type CargueDelArchivo } from "./retirar-archivo-modal";

/** Qué trae un archivo del cargue: «Facturas», «Costo y depreciación», «Por documento»… En ámbar, lo que resta. */
function RotuloContenido({ rotulo, archivo }: { rotulo: RotuloQueTrae; archivo?: string }) {
  return (
    <span
      className={`rounded px-1 text-[9.5px] font-medium uppercase tracking-wide ${rotulo.resta ? "bg-warn-100 text-warn-700" : "bg-blue-50 text-navy-700"}`}
      title={`${archivo ? `${archivo} · ` : ""}${rotulo.detalle}`}
    >
      {rotulo.texto}
    </span>
  );
}

/** Cuánto aportó un archivo al total del cargue. */
function AporteArchivo({ total }: { total: TotalArchivo | undefined }) {
  if (!total) return null;
  return (
    <span className="block tabular-nums text-[11px] font-semibold text-ink-800" title="Lo que este archivo aporta al total del cargue">
      {fmtContable(total.total)} <span className="text-[10.5px] font-normal text-ink-400">· {fmtNum(total.filas)} {total.filas === 1 ? "fila" : "filas"}</span>
    </span>
  );
}

export function ArchivosCargue({
  archivos,
  totales = null,
  retiro = null,
  declarar = null,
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
  /** Lo que aportó cada archivo: el principal y los agregados, en orden. Null = no se pudo establecer. */
  totales?: readonly TotalArchivo[] | null;
  /** Quien puede eliminar el cargue puede retirar un archivo; `bloqueo` dice por qué no se puede hoy. */
  retiro?: { cargue: CargueDelArchivo; bloqueo: string | null } | null;
  /** Quien edita el cargue puede declarar qué trae un archivo que no lo registró; `bloqueo` dice por qué hoy no. */
  declarar?: { cargue: CargueDelArchivo; bloqueo: string | null } | null;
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
  /** La X del archivo (0 = el principal). Un anexo sin lote es de un cargue antiguo: no se identifica. */
  const botonRetirar = (indice: number, archivo: string, hojaArchivo: string | null) => retiro && varios && (
    <RetirarArchivoButton
      cargue={retiro.cargue}
      archivo={archivo}
      hoja={hojaArchivo}
      loteId={totales?.[indice]?.loteId ?? null}
      filas={totales?.[indice]?.filas ?? null}
      total={totales?.[indice]?.total ?? null}
      archivos={total}
      nuevoPrincipal={indice === 0 ? anexos[0] ?? null : null}
      bloqueo={retiro.bloqueo
        ?? (totales && (indice === 0 ? totales[1] : totales[indice])?.loteId == null
          ? "Es de un cargue antiguo que no identifica sus archivos: no se puede retirar por separado."
          : null)}
    />
  );
  /** Qué trae el archivo o, si no lo registró al cargarlo, cómo declararlo. */
  const queTrae = (a: ArchivoCargaRotulado | null) => {
    // Un anexo sin lote es de un cargue antiguo: no se identifica.
    const declarable = declarar && a && (!a.esAnexo || a.loteId != null) && (!a.rotulo || a.rotulo.posterior) ? declarar : null;
    return (
      <>
        {a?.rotulo && <RotuloContenido rotulo={a.rotulo} />}
        {declarable && a && (declarable.bloqueo
          ? !a.rotulo && <span className="text-[9.5px] uppercase tracking-wide text-ink-400" title={declarable.bloqueo}>Sin declarar qué trae</span>
          : <DeclararQueTraeButton cargue={declarable.cargue} archivo={a.archivo} hoja={a.hoja} loteId={a.loteId} cambiar={a.rotulo != null} />)}
      </>
    );
  };
  /** Un archivo con su X a la derecha (sin ella, ocupa todo el ancho). */
  const conBoton = (contenido: ReactNode, boton: ReactNode) => (boton ? (
    <div className="flex items-start gap-1.5">
      <div className="min-w-0 flex-1">{contenido}</div>
      {boton}
    </div>
  ) : contenido);

  const principalDetalle = (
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
        {queTrae(principal)}
        {!varios && comentarios}
      </span>
      {/* Con qué se leyó el archivo principal; cada anexo dice el suyo. */}
      <span className="block text-[10.5px] text-ink-400">{leidoCon ? capitalizarLectura(leidoCon) : etiquetaOrigen(origen)}</span>
      {varios && <AporteArchivo total={totales?.[0]} />}
    </>
  );
  const detalle = (
    <>
      {conBoton(principalDetalle, botonRetirar(0, archivoNombre ?? "archivo principal", hoja))}
      {/* Archivos agregados al cargue (mismo período, misma versión vigente), con su hoja. */}
      {anexos.map((anexo, i) => (
        <div key={`${anexo.archivo}-${i}`} className="mt-1.5">
          {conBoton(
            <>
              <span className="flex flex-wrap items-center gap-1 text-[11px] text-ink-500">
                <span className="rounded bg-ink-100 px-1 text-[9.5px] font-medium uppercase tracking-wide text-ink-400">
                  anexo
                </span>
                <span className="truncate" title={anexo.archivo}>
                  {anexo.archivo}
                </span>
                {anexo.hoja && <span className="text-[10.5px] text-ink-400">· hoja «{anexo.hoja}»</span>}
                {queTrae(anexo)}
              </span>
              {anexo.leidoCon && <span className="block text-[10.5px] text-ink-400">{capitalizarLectura(anexo.leidoCon)}</span>}
              <AporteArchivo total={totales?.[i + 1]} />
            </>,
            botonRetirar(i + 1, anexo.archivo, anexo.hoja),
          )}
        </div>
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
        {archivos.map((a, i) => a.rotulo && <RotuloContenido key={`${a.archivo}-${i}`} rotulo={a.rotulo} archivo={a.archivo} />)}
        {comentarios}
      </span>
      <div id={idDetalle} hidden={!abierto} className="mt-1.5 border-l-2 border-ink-150 pl-2">
        {detalle}
      </div>
    </>
  );
}
