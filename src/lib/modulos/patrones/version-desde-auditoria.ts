// Con qué versión de patrón se leyó un cargue confirmado ANTES de que el cargue la guardara
// (`modulo_dato_encabezado.patron_version_id`). Puro, sin BD; lo usa
// `scripts/completar-version-patron-cargues.ts`.
//
// Cada lectura dejó en la auditoría «LEYÓ archivo de <módulo>», con el cliente, el nombre del
// archivo y «· patrón <aplicativo> v<n> (<p> %)». El cargue es la última lectura de ese archivo
// para ese cliente antes de confirmarse.

export type LecturaAuditada = { clientId: number | null; detail: string; createdAt: Date };

export type VersionLeida = { erpNombre: string; version: number; porcentaje: number };

/** La versión que anota el detalle de una lectura, o `null` si no se leyó con patrón. */
export function versionDeLectura(detalle: string): VersionLeida | null {
  const m = /· patrón (.+?) v(\d+) \((\d+) %\)/.exec(detalle);
  return m ? { erpNombre: m[1], version: Number(m[2]), porcentaje: Number(m[3]) } : null;
}

/**
 * La lectura de la que salió el cargue: del mismo cliente, del mismo archivo (el detalle empieza
 * por «<n> filas · <archivo>») y la más reciente antes de confirmarlo.
 */
export function lecturaDelCargue(
  cargue: { clienteId: number; archivoNombre: string | null; creadoEn: Date },
  lecturas: readonly LecturaAuditada[],
): LecturaAuditada | null {
  if (!cargue.archivoNombre) return null;
  const marca = ` filas · ${cargue.archivoNombre}`;
  let mejor: LecturaAuditada | null = null;
  for (const l of lecturas) {
    if (l.clientId !== cargue.clienteId || l.createdAt > cargue.creadoEn) continue;
    const i = l.detail.indexOf(marca);
    // Justo después del nombre sigue « · » o el fin: «a.xls» no debe tomar la lectura de «a.xlsx».
    const siguiente = l.detail.slice(i + marca.length, i + marca.length + 3);
    if (i < 0 || !/^\d+$/.test(l.detail.slice(0, i)) || (siguiente !== "" && siguiente !== " · ")) continue;
    if (!mejor || l.createdAt > mejor.createdAt) mejor = l;
  }
  return mejor;
}
