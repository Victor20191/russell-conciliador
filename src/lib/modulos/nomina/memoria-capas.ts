// Memoria de conceptos de Nómina en DOS CAPAS (`docs/nomina/catalogo-y-memoria-manual.md`):
//  - `catalogo`: lo cargado con la plantilla o el catálogo del ERP (/config/conceptos-nomina);
//  - `manual`:   lo guardado en el Consolidado de un cargue o con el lápiz de la pestaña manual.
// Por concepto —(dimensión, código o nombre, centro)— rige la capa manual si tiene alguna fila; si
// no, la del catálogo. Una capa no borra a la otra. Los demás módulos solo tienen la manual.
//
// Puro: sin BD. Pruebas en `memoria-capas.test.ts`.

export const CAPA_CATALOGO = "catalogo";
export const CAPA_MANUAL = "manual";
export type CapaMemoria = typeof CAPA_CATALOGO | typeof CAPA_MANUAL;

export function esCapaMemoria(v: unknown): v is CapaMemoria {
  return v === CAPA_CATALOGO || v === CAPA_MANUAL;
}

type FilaConCapa = { clasificador: string; agrupador?: string | null; agruparPor?: string | null; capa?: string | null };

/** El concepto al que pertenece una fila: dimensión, código o nombre y centro de costo. */
export function llaveConceptoCapa(f: Omit<FilaConCapa, "capa">): string {
  return `${f.agruparPor ?? "codigo"}\u0000${f.clasificador}\u0000${f.agrupador ?? ""}`;
}

/** Una fila sin capa (datos anteriores a las capas) se lee como manual, que es como quedó migrada. */
const capaDe = (f: FilaConCapa): CapaMemoria => (f.capa === CAPA_CATALOGO ? CAPA_CATALOGO : CAPA_MANUAL);

/**
 * La memoria que rige: por concepto, sus filas manuales si tiene alguna y, si no, las del catálogo.
 * Devuelve además los conceptos cuya capa manual tapa un catálogo (para avisarlo en pantalla).
 * Conserva el orden de las filas.
 */
export function memoriaEfectiva<T extends FilaConCapa>(filas: readonly T[]): { filas: T[]; catalogoDebajo: Set<string> } {
  const conManual = new Set<string>();
  const conCatalogo = new Set<string>();
  for (const f of filas) (capaDe(f) === CAPA_MANUAL ? conManual : conCatalogo).add(llaveConceptoCapa(f));
  const catalogoDebajo = new Set([...conManual].filter((k) => conCatalogo.has(k)));
  return {
    filas: filas.filter((f) => capaDe(f) === CAPA_MANUAL || !conManual.has(llaveConceptoCapa(f))),
    catalogoDebajo,
  };
}

/**
 * Diagnóstico previo a la migración de capas: conceptos de Nómina que HOY mezclan filas de carga
 * masiva con filas manuales (o «del archivo») en el mismo centro. Al separar las capas rige solo la
 * manual, así que su cruce puede cambiar: el informe dice qué cuentas Russell regían antes (todas) y
 * cuáles después (solo las manuales).
 */
export function conceptosConCapasMezcladas<
  T extends { clienteId: number; agruparPor: string; clasificador: string; agrupador: string; origen: string; cuenta4: string; cuenta6: string; cuentaCliente: string },
>(filas: readonly T[]): { clienteId: number; agruparPor: string; clasificador: string; agrupador: string; antes: string[]; despues: string[]; catalogo: T[]; manual: T[] }[] {
  const porConcepto = new Map<string, { catalogo: T[]; manual: T[] }>();
  for (const f of filas) {
    const k = `${f.clienteId}\u0000${llaveConceptoCapa(f)}`;
    const g = porConcepto.get(k) ?? { catalogo: [], manual: [] };
    (f.origen === "carga_masiva" ? g.catalogo : g.manual).push(f);
    porConcepto.set(k, g);
  }
  const russell = (fs: T[]) => [...new Set(fs.map((f) => f.cuenta6 || f.cuenta4).filter(Boolean))].sort();
  return [...porConcepto.values()]
    .filter((g) => g.catalogo.length > 0 && g.manual.length > 0)
    .map((g) => {
      const f = g.catalogo[0];
      return {
        clienteId: f.clienteId,
        agruparPor: f.agruparPor,
        clasificador: f.clasificador,
        agrupador: f.agrupador,
        antes: russell([...g.catalogo, ...g.manual]),
        despues: russell(g.manual),
        catalogo: g.catalogo,
        manual: g.manual,
      };
    });
}

/** Qué capas tiene cada concepto (para las pestañas de Conceptos de nómina). */
export function capasPorConcepto(filas: readonly FilaConCapa[]): Map<string, { catalogo: boolean; manual: boolean }> {
  const m = new Map<string, { catalogo: boolean; manual: boolean }>();
  for (const f of filas) {
    const k = llaveConceptoCapa(f);
    const previa = m.get(k) ?? { catalogo: false, manual: false };
    m.set(k, capaDe(f) === CAPA_CATALOGO ? { ...previa, catalogo: true } : { ...previa, manual: true });
  }
  return m;
}
