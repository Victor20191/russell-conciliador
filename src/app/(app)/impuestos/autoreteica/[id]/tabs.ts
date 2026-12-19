/** Pestañas de un cargue de AutoReteICA. Vive en un módulo NEUTRO (sin `"use client"`) para que la
 *  ayuda en pantalla (`src/lib/ayuda`) use los mismos identificadores que la pantalla. */
export const TABS_CARGUE_ICA = ["municipios", "completitud", "oportunidad", "valores", "conciliacion"] as const;
export type TabCargueIca = (typeof TABS_CARGUE_ICA)[number];
