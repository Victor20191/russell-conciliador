// Buscadores de «Patrones de archivo» y «Formatos propios» (14/Dic/2026): cada palabra
// escrita tiene que aparecer en alguno de los textos de la fila, sin tildes ni mayúsculas.
import { normalizarBusqueda } from "./listado";
import type { PatronAplicativoVm, VersionPatronVm } from "./patrones/servidor";
import type { ClienteFormatosManualesVm, FormatoManualVm } from "./formatos-manuales-servidor";

/** Las palabras del buscador; vacía si no se escribió nada. */
export function palabrasBusqueda(busqueda: string): string[] {
  return normalizarBusqueda(busqueda).split(/\s+/).filter(Boolean);
}

/** Todas las palabras aparecen en el conjunto de textos (NIT con o sin puntos y guion). */
export function coincidenPalabras(palabras: readonly string[], textos: readonly (string | number | null | undefined)[]): boolean {
  if (palabras.length === 0) return true;
  const pajar = normalizarBusqueda(textos.filter((t) => t != null && t !== "").join(" "));
  const soloDigitos = pajar.replace(/[.\-\s]/g, "");
  return palabras.every((p) => pajar.includes(p) || (/^[\d.\-]+$/.test(p) && soloDigitos.includes(p.replace(/[.\-]/g, ""))));
}

function textosVersion(aplicativo: string, v: VersionPatronVm): (string | number | null | undefined)[] {
  return [
    aplicativo,
    `v${v.version}`,
    `versión ${v.version}`,
    v.hoja,
    v.resumenColumnas,
    ...v.rotulos,
    v.muestra?.nombre,
    v.muestra?.cliente,
    v.clienteOrigenNombre,
    v.nota,
    v.creadoPor,
    v.aprobadoPor,
    v.evidencia?.nombreArchivo,
  ];
}

/**
 * Los patrones que coinciden: si la búsqueda nombra el aplicativo, quedan todas sus versiones;
 * si no, solo las versiones que coinciden (por hoja, columnas, muestra, cliente, nota…).
 */
export function filtrarPatrones(patrones: readonly PatronAplicativoVm[], busqueda: string): PatronAplicativoVm[] {
  const palabras = palabrasBusqueda(busqueda);
  if (palabras.length === 0) return [...patrones];
  return patrones
    .map((p) => ({ ...p, versiones: p.versiones.filter((v) => coincidenPalabras(palabras, textosVersion(p.erp.nombre, v))) }))
    .filter((p) => p.versiones.length > 0);
}

function textosFormato(grupo: ClienteFormatosManualesVm, f: FormatoManualVm): (string | null | undefined)[] {
  return [grupo.cliente, grupo.nit, f.archivoEjemplo, f.hojaEjemplo, f.resumenColumnas, f.guardadoPor, ...f.titulos];
}

/** Los formatos propios que coinciden, por cliente (nombre o NIT), archivo, hoja, columnas, títulos o quién lo guardó. */
export function filtrarFormatosPropios(clientes: readonly ClienteFormatosManualesVm[], busqueda: string): ClienteFormatosManualesVm[] {
  const palabras = palabrasBusqueda(busqueda);
  if (palabras.length === 0) return [...clientes];
  return clientes
    .map((g) => ({ ...g, formatos: g.formatos.filter((f) => coincidenPalabras(palabras, textosFormato(g, f))) }))
    .filter((g) => g.formatos.length > 0);
}
