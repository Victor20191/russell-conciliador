"use client";

// Cola de lectura con IA compartida: los formularios DIAN (Retención, IVA y RST) y las declaraciones
// de ICA (AutoReteICA). Lee los archivos de a dos, muestra «Leyendo N de M» y el resultado de cada
// archivo. La lógica de la cola es pura (`src/lib/cola-lectura.ts`).

import { useState } from "react";
import { EstadoProcesando } from "@/components/estado-procesando";
import { CONCURRENCIA_LECTURA, procesarEnCola, resumenCola, type EnCola } from "@/lib/cola-lectura";

/** Lo que devuelve la acción que lee un archivo. */
export type ResultadoLecturaArchivo = { ok?: boolean; message?: string };

export function useColaLectura({
  procesar,
  onLeido,
  onTerminar,
}: {
  /** Lee UN archivo (la Server Action). */
  procesar: (archivo: File) => Promise<ResultadoLecturaArchivo>;
  /** Después de cada archivo leído (para que aparezca de una vez en la pantalla). */
  onLeido?: () => void;
  /** Al terminar la cola. */
  onTerminar?: () => void;
}) {
  const [cola, setCola] = useState<EnCola[]>([]);
  const [trabajando, setTrabajando] = useState(false);

  async function leer(archivos: File[]) {
    if (archivos.length === 0) return;
    setTrabajando(true);
    setCola(archivos.map((a) => ({ nombre: a.name, estado: "pendiente" })));
    const actualizar = (i: number, cambio: Partial<EnCola>) => setCola((c) => c.map((x, j) => (j === i ? { ...x, ...cambio } : x)));
    // De a pocos a la vez: cada lectura con IA tarda unos segundos y un fallo no detiene los demás.
    await procesarEnCola(archivos, CONCURRENCIA_LECTURA, async (archivo, i) => {
      actualizar(i, { estado: "leyendo" });
      try {
        const r = await procesar(archivo);
        actualizar(i, { estado: r.ok ? "ok" : "error", mensaje: r.message });
        if (r.ok) onLeido?.();
      } catch {
        actualizar(i, { estado: "error", mensaje: `${archivo.name}: no se pudo importar.` });
      }
    });
    setTrabajando(false);
    onTerminar?.();
  }

  return { cola, trabajando, leer, limpiar: () => setCola([]) };
}

/** «Leyendo N de M» y una línea por archivo, en verde si se leyó y en magenta si se rechazó. */
export function ProgresoCola({ cola, trabajando, className = "mt-3" }: { cola: EnCola[]; trabajando: boolean; className?: string }) {
  if (cola.length === 0) return null;
  const { terminados } = resumenCola(cola);
  return (
    <div className={`flex flex-col gap-1 text-[12px] ${className}`}>
      {trabajando && <span className="text-ink-500"><EstadoProcesando>Leyendo {terminados} de {cola.length}</EstadoProcesando></span>}
      {cola.map((c, i) => (
        <div key={`${c.nombre}-${i}`} className={c.estado === "error" ? "text-err-700" : c.estado === "ok" ? "text-ok-700" : "text-ink-500"}>
          {c.estado === "pendiente" ? `${c.nombre}: en espera` : c.estado === "leyendo" ? `${c.nombre}: leyendo…` : c.mensaje}
        </div>
      ))}
    </div>
  );
}
