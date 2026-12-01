"use client";

// «Corregir lectura» con las columnas del patrón ajustadas: qué se hace con el ajuste. Solo lo ve un
// administrador; los demás ajustan solo para esa lectura. Las reglas viven en `ajuste-correccion.ts`
// y el servidor las vuelve a exigir.
import { useId } from "react";
import { motivoNoModificable, type DestinoAjuste } from "@/lib/modulos/patrones/ajuste-correccion";

export function DestinoAjustePatron({
  aplicativo,
  version,
  estado,
  cliente,
  valor,
  onCambiar,
  desactivarAnterior,
  onDesactivarAnterior,
  ocupado,
}: {
  aplicativo: string;
  /** La versión cuyas columnas se ajustan. */
  version: number;
  estado: string;
  cliente: string;
  valor: DestinoAjuste;
  onCambiar: (destino: DestinoAjuste) => void;
  desactivarAnterior: boolean;
  onDesactivarAnterior: (marcada: boolean) => void;
  ocupado: boolean;
}) {
  const nombre = useId();
  const noModificable = motivoNoModificable({ version, estado });
  const opcion = (destino: DestinoAjuste, titulo: string, detalle: string, deshabilitada = false) => (
    <label
      className={`flex items-start gap-2 rounded-md border px-3 py-2 ${valor === destino ? "border-navy-700 bg-blue-50" : "border-ink-200 bg-white"} ${deshabilitada ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <input
        type="radio"
        name={nombre}
        className="mt-0.5"
        checked={valor === destino}
        disabled={deshabilitada || ocupado}
        onChange={() => onCambiar(destino)}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[12px] font-semibold text-ink-800">{titulo}</span>
        <span className="text-[11.5px] leading-snug text-ink-600">{detalle}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1 text-[11.5px] font-semibold text-ink-700">¿Qué hacemos con este ajuste?</legend>
      {opcion("lectura", "Solo para esta lectura", `El patrón no cambia: el ajuste vale solo para este borrador.`)}
      {opcion(
        "version_nueva",
        `Crear una versión nueva de ${aplicativo}`,
        `Nace pendiente, con este mapeo y una copia de este archivo como muestra (nombres y NIT/cédulas de personas ficticios). Sirve solo a ${cliente} hasta que la apruebes en «Patrones».`,
      )}
      {valor === "version_nueva" && (
        <label className="ml-6 flex items-start gap-2 text-[11.5px] leading-snug text-ink-700">
          <input type="checkbox" className="mt-0.5" checked={desactivarAnterior} disabled={ocupado} onChange={(e) => onDesactivarAnterior(e.target.checked)} />
          <span>
            Desactivar la v{version} al crear la nueva.
            {estado === "aprobada" ? ` Deja de ofrecerse a todos los clientes de ${aplicativo}; los cargues ya hechos no cambian.` : " Los cargues ya hechos no cambian."}
          </span>
        </label>
      )}
      {opcion(
        "modificar_version",
        `Modificar la v${version}`,
        noModificable ?? "Cambia el mapeo de la versión pendiente; su muestra pasa a ser una copia de este archivo.",
        noModificable != null,
      )}
    </fieldset>
  );
}
