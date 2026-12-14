// Orden de los grupos del consolidado del borrador (los botones «toca para filtrar») — puro.
//
// Por su nombre: los códigos de menor a mayor como números («2» antes de «10»), los textos en
// orden alfabético sin distinguir mayúsculas ni tildes, y «(sin clasificar)» siempre al final.
import { GRUPO_SIN_CLASIFICAR } from "./borrador-resumen";

const colador = new Intl.Collator("es-CO", { numeric: true, sensitivity: "base" });

export function compararNombreGrupo(a: string, b: string): number {
  const sinA = a === GRUPO_SIN_CLASIFICAR;
  const sinB = b === GRUPO_SIN_CLASIFICAR;
  if (sinA !== sinB) return sinA ? 1 : -1;
  return colador.compare(a.trim(), b.trim()) || a.localeCompare(b);
}

export function ordenarGruposPorNombre<G extends { clasificador: string }>(grupos: readonly G[]): G[] {
  return [...grupos].sort((x, y) => compararNombreGrupo(x.clasificador, y.clasificador));
}
