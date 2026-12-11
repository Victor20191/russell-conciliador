/** Pestañas de Municipios ICA. Vive en un módulo NEUTRO (sin `"use client"`) para que la ayuda en
 *  pantalla (`src/lib/ayuda`) use los mismos identificadores que la pantalla. */
export const TABS_MUNICIPIOS_ICA = ["municipios", "clientes", "vencimientos"] as const;
export type TabMunicipiosIca = (typeof TABS_MUNICIPIOS_ICA)[number];

export function esTabMunicipiosIca(valor: string | undefined): valor is TabMunicipiosIca {
  return (TABS_MUNICIPIOS_ICA as readonly string[]).includes(valor ?? "");
}

/** El municipio filtra la pestaña Vencimientos (el calendario es por municipio). */
export type ContextoUrlIca = { pestana: TabMunicipiosIca; clienteId: number | null; anio: number; municipioId?: number | null };

/** Ruta de la pantalla con la pestaña, el cliente, el año y el municipio (los conserva al cambiar de pestaña). */
export function hrefMunicipiosIca({ pestana, clienteId, anio, municipioId }: ContextoUrlIca): string {
  const params = new URLSearchParams({ pestana });
  if (clienteId != null) params.set("cliente", String(clienteId));
  params.set("anio", String(anio));
  if (municipioId != null) params.set("municipio", String(municipioId));
  return `/config/municipios-ica?${params.toString()}`;
}
