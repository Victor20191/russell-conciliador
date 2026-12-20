// El veredicto de «Probar el mapeo»: si quedó bien, qué falta o qué hay que confirmar, y por qué.
// Lo decide `diagnosticarMapeo`; aquí solo se pinta, con los niveles de `docs/alertas-niveles.md`.
import type { ReactNode } from "react";
import { Alerta, RotuloNivel } from "@/components/alerta";
import type { NivelAlerta } from "@/lib/alertas/nivel";
import type { DiagnosticoMapeo, NivelComprobacion, VeredictoMapeo } from "@/lib/modulos/extraccion/diagnostico-mapeo";

const NIVEL_VEREDICTO: Record<VeredictoMapeo, NivelAlerta> = { listo: "resuelta", confirmar: "accion", falta: "bloquea" };
const COMPROBACION: Record<NivelComprobacion, { nivel: NivelAlerta; rotulo: string }> = {
  corregir: { nivel: "bloquea", rotulo: "Corregir" },
  confirmar: { nivel: "accion", rotulo: "Confirmar" },
  informa: { nivel: "informativa", rotulo: "Para saber" },
  bien: { nivel: "resuelta", rotulo: "Coincide" },
};

const EXPLICACION: Record<VeredictoMapeo, string> = {
  listo: "Lo leído coincide con lo que el archivo trae para comparar.",
  confirmar: "Nada está mal, pero hay algo que solo sabe quien conoce el archivo.",
  falta: "Corrige lo señalado y vuelve a probar. Cada motivo aparece también junto a su campo.",
};

const pesos = (v: number): string => `${v < 0 ? "−" : ""}$ ${Math.abs(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

export function SemaforoMapeo({
  diagnostico,
  rotuloListo,
  acciones = {},
}: {
  diagnostico: DiagnosticoMapeo;
  /** «Listo para guardar» en el patrón, «Listo para leer» en la carga. */
  rotuloListo: string;
  /** Botón con que se atiende una comprobación, por su `id`. */
  acciones?: Record<string, ReactNode>;
}) {
  const { veredicto, total, filas, comprobaciones } = diagnostico;
  const rotulo = { listo: rotuloListo, confirmar: "Por confirmar", falta: "Falta esto" }[veredicto];
  return (
    <div className="flex flex-col gap-2">
      <Alerta
        nivel={NIVEL_VEREDICTO[veredicto]}
        rotulo={rotulo}
        role="status"
        titulo={filas > 0 ? `${pesos(total)} en ${filas.toLocaleString("es-CO")} ${filas === 1 ? "fila que suma" : "filas que suman"}` : "Ninguna fila suma con este mapeo"}
      >
        {EXPLICACION[veredicto]}
      </Alerta>
      {comprobaciones.length > 0 && (
        <ul className="divide-y divide-ink-100 rounded-md border border-ink-150">
          {comprobaciones.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start gap-x-2.5 gap-y-1 px-3 py-2 text-[12px] leading-relaxed text-ink-700">
              <RotuloNivel nivel={COMPROBACION[c.nivel].nivel} rotulo={COMPROBACION[c.nivel].rotulo} className="w-24 justify-center" />
              <span className="min-w-0 flex-1 basis-64">
                <span className="font-semibold text-ink-800">{c.titulo}.</span> {c.detalle}
              </span>
              {acciones[c.id]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
