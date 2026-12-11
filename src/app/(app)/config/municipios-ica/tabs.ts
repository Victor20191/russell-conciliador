/** Pestañas de Municipios ICA. Vive en un módulo NEUTRO (sin `"use client"`) para que la ayuda en
 *  pantalla (`src/lib/ayuda`) use los mismos identificadores que la pantalla. */
export const TABS_MUNICIPIOS_ICA = ["municipios", "clientes", "vencimientos"] as const;
export type TabMunicipiosIca = (typeof TABS_MUNICIPIOS_ICA)[number];

export function esTabMunicipiosIca(valor: string | undefined): valor is TabMunicipiosIca {
  return (TABS_MUNICIPIOS_ICA as readonly string[]).includes(valor ?? "");
}

export type ContextoUrlIca = { pestana: TabMunicipiosIca; clienteId: number | null; anio: number };

/** Ruta de la pantalla con la pestaña, el cliente y el año (los conserva al cambiar de pestaña). */
export function hrefMunicipiosIca({ pestana, clienteId, anio }: ContextoUrlIca): string {
  const params = new URLSearchParams({ pestana });
  if (clienteId != null) params.set("cliente", String(clienteId));
  params.set("anio", String(anio));
  return `/config/municipios-ica?${params.toString()}`;
}
