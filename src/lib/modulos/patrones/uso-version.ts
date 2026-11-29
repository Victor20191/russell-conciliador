// Quién usa una versión de patrón: los clientes cuyos cargues se leyeron con ella. Puro, sin BD;
// lo arma `usoVersionPatron` para el detalle de la versión en «Patrones de archivo».
//
// «La usa hoy» un cliente cuando su ÚLTIMO cargue del módulo se leyó con esta versión; si después
// cargó con otra (u otro aplicativo, o sin patrón), «la usó antes». Los clientes fuera de la cartera
// de quien consulta no se nombran: solo se cuentan.

export type CargueDeModulo = {
  clienteId: number;
  nombreCliente: string;
  periodo: string;
  patronVersionId: number | null;
  creadoEn: Date;
  cargadoPor: string | null;
};

export type BorradorConVersion = { clienteId: number; nombreCliente: string; archivoNombre: string; creadoEn: Date };

export type UsoClienteVm = {
  clienteId: number;
  cliente: string;
  /** Cargues de este cliente leídos con la versión. */
  cargues: number;
  /** El más reciente con esta versión. */
  ultimoPeriodo: string;
  ultimoCargueEn: string;
  cargadoPor: string | null;
  /** Solo si ya no la usa: con qué se leyó su último cargue («la v6», «otro aplicativo»…). */
  ahoraCon: string | null;
};

export type UsoVersionVm = {
  hoy: UsoClienteVm[];
  antes: UsoClienteVm[];
  borradores: { cliente: string; archivo: string; creadoEn: string }[];
  /** Clientes fuera de la cartera de quien consulta que la usan hoy o la usaron. */
  fueraDeCartera: number;
};

/**
 * @param cargues Todos los cargues del módulo de los clientes que alguna vez la usaron.
 * @param versiones Número y aplicativo de cada versión del módulo, para decir con qué carga hoy.
 */
export function usoDeVersion(entrada: {
  versionId: number;
  erpId: number;
  cargues: readonly CargueDeModulo[];
  borradores: readonly BorradorConVersion[];
  versiones: ReadonlyMap<number, { version: number; erpId: number }>;
  enCartera: (clienteId: number) => boolean;
}): UsoVersionVm {
  const porCliente = new Map<number, CargueDeModulo[]>();
  for (const c of entrada.cargues) porCliente.set(c.clienteId, [...(porCliente.get(c.clienteId) ?? []), c]);

  const hoy: UsoClienteVm[] = [];
  const antes: UsoClienteVm[] = [];
  const fuera = new Set<number>();
  for (const [clienteId, todos] of porCliente) {
    const conEsta = todos.filter((c) => c.patronVersionId === entrada.versionId);
    if (conEsta.length === 0) continue;
    if (!entrada.enCartera(clienteId)) { fuera.add(clienteId); continue; }
    const masReciente = (lista: CargueDeModulo[]) => lista.reduce((a, b) => (b.creadoEn > a.creadoEn ? b : a));
    const ultimoConEsta = masReciente(conEsta);
    const ultimo = masReciente(todos);
    const laUsaHoy = ultimo.patronVersionId === entrada.versionId;
    const otra = ultimo.patronVersionId != null ? entrada.versiones.get(ultimo.patronVersionId) : undefined;
    const fila: UsoClienteVm = {
      clienteId,
      cliente: ultimoConEsta.nombreCliente,
      cargues: conEsta.length,
      ultimoPeriodo: ultimoConEsta.periodo,
      ultimoCargueEn: ultimoConEsta.creadoEn.toISOString(),
      cargadoPor: ultimoConEsta.cargadoPor,
      ahoraCon: laUsaHoy
        ? null
        : otra
          ? otra.erpId === entrada.erpId ? `la v${otra.version}` : "un patrón de otro aplicativo"
          : "sin patrón (formato propio o lectura configurada en la carga)",
    };
    (laUsaHoy ? hoy : antes).push(fila);
  }
  const porNombre = (a: UsoClienteVm, b: UsoClienteVm) => a.cliente.localeCompare(b.cliente, "es");
  return {
    hoy: hoy.sort(porNombre),
    antes: antes.sort(porNombre),
    borradores: entrada.borradores
      .filter((b) => {
        if (entrada.enCartera(b.clienteId)) return true;
        fuera.add(b.clienteId);
        return false;
      })
      .sort((a, b) => b.creadoEn.getTime() - a.creadoEn.getTime())
      .map((b) => ({ cliente: b.nombreCliente, archivo: b.archivoNombre, creadoEn: b.creadoEn.toISOString() })),
    fueraDeCartera: fuera.size,
  };
}
