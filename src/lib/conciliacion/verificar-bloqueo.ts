import "server-only";
import { referenciaCierre } from "./referencia-cierre";

/**
 * GUARD server-only de la conciliación en firme (fail-closed).
 *
 * Lee `cuenta_bloqueada_conciliacion` / `conciliacion_modulo_cierre` y expone las
 * comprobaciones que usan las Server Actions del balance y de la homologación. Todas
 * aceptan un cliente de transacción opcional para correr DENTRO del candado de la
 * acción que protegen. La lógica de comparación es pura (`cuentas-bloqueo.ts`).
 */
import prisma from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { getCurrentUser, verifySession } from "@/lib/dal";
import { authorizePermiso, type AuthzResult } from "@/lib/rbac";
import { ROLES_ALCANCE_GLOBAL } from "@/lib/rbac/jerarquia";
import { tomarCandadoTransaccion, type TransactionClient } from "@/lib/concurrency";
import { descriptorModulo, MODULOS_IMPORT } from "@/lib/modulos/descriptores";
import { cierreLeeMemoriaEnVivo } from "./copia-cierre";
import {
  alcanceDeCierres,
  entraEnAlcance,
  ESTADO_CIERRE_FIRME,
  esResponsableSeniorOGerente,
  evaluarCambiosBloqueados,
  mensajeConciliacionEnFirme,
  mensajePeriodoEnFirme,
  mesDeCorteBalance,
  violacionesCambioHomologacion,
  type CambioHomologacion,
  type CuentaBloqueada,
  type FilaDetalleBloqueo,
  type FilaTerceroEnFirme,
  type ViolacionBloqueo,
} from "./cuentas-bloqueo";

type Db = TransactionClient | typeof prisma;

/**
 * El balance sobre el que se opera: su período (texto) y su fecha final. Los cierres que lo protegen
 * son los de su MES DE CORTE (`mesDeCorteBalance`): un balance «Diciembre 2025» queda protegido por
 * la conciliación cerrada contra «Enero 2025 – Diciembre 2025», porque terminan en la misma fecha y
 * sus saldos finales son los mismos. Se conserva además la coincidencia por el texto del período,
 * que era el único criterio hasta el 29/Sep/2026.
 */
export type BalanceDelCorte = { periodo: string; periodoFin: Date };

/** Cierres en firme que protegen al balance: los de su mes de corte o los de su mismo período. */
function cierresDelCorte(balance: BalanceDelCorte) {
  return {
    estado: ESTADO_CIERRE_FIRME,
    OR: [{ periodo: mesDeCorteBalance(balance.periodoFin) }, { balancePeriodo: balance.periodo }],
  };
}

export type CierreFirme = {
  id: number;
  moduloCodigo: string;
  periodo: string;
  balancePeriodo: string;
  balanceEncabezadoId: number;
  moduloDatoEncabezadoId: number;
  cerradoPor: string;
  cerradoEn: Date;
  cuentasRussell: string[];
  /** Cuentas de 6 dígitos del cierre (Cartera, CxP); vacío en los cierres por cuenta de 4. */
  cuentasRussell6: string[];
};

export type CuentaBloqueadaConCierre = CuentaBloqueada & { cierre: CierreFirme };

/** Error tipado que lanzan los puntos de enforcement dentro de una transacción. */
export class ErrorConciliacionEnFirme extends Error {
  readonly cierres: CierreFirme[];
  readonly violaciones: ViolacionBloqueo[];
  constructor(cierres: CierreFirme[], violaciones: ViolacionBloqueo[] = []) {
    super(mensajeConciliacionEnFirme(cierres, violaciones));
    this.name = "ErrorConciliacionEnFirme";
    this.cierres = cierres;
    this.violaciones = violaciones;
  }
}

function aCierre(c: {
  id: number;
  moduloCodigo: string;
  periodo: string;
  balancePeriodo: string;
  balanceEncabezadoId: number;
  moduloDatoEncabezadoId: number;
  cerradoPor: string;
  cerradoEn: Date;
  cuentasRussell: unknown;
  cuentasRussell6: unknown;
}): CierreFirme {
  return {
    id: c.id,
    moduloCodigo: c.moduloCodigo,
    periodo: c.periodo,
    balancePeriodo: c.balancePeriodo,
    balanceEncabezadoId: c.balanceEncabezadoId,
    moduloDatoEncabezadoId: c.moduloDatoEncabezadoId,
    cerradoPor: c.cerradoPor,
    cerradoEn: c.cerradoEn,
    cuentasRussell: Array.isArray(c.cuentasRussell) ? c.cuentasRussell.map(String) : [],
    cuentasRussell6: Array.isArray(c.cuentasRussell6) ? c.cuentasRussell6.map(String) : [],
  };
}

const SELECT_CIERRE = {
  id: true,
  moduloCodigo: true,
  periodo: true,
  balancePeriodo: true,
  balanceEncabezadoId: true,
  moduloDatoEncabezadoId: true,
  cerradoPor: true,
  cerradoEn: true,
  cuentasRussell: true,
  cuentasRussell6: true,
} as const;

/** Cierres EN FIRME de un cliente; con `balance` se acota a los de su mes de corte (misma fecha fin). */
export async function cierresFirmes(clienteId: number, balance?: BalanceDelCorte, db: Db = prisma): Promise<CierreFirme[]> {
  const rows = await db.conciliacionModuloCierre.findMany({
    where: { clienteId, ...(balance ? cierresDelCorte(balance) : { estado: ESTADO_CIERRE_FIRME }) },
    select: SELECT_CIERRE,
    orderBy: { id: "asc" },
  });
  return rows.map(aCierre);
}

/**
 * Detalle por tercero ligado a un balance (misma llave `loteId` que la captura), reducido a lo que
 * se compara en las cuentas en firme. null = el balance no conserva detalle por tercero.
 */
export async function filasTerceroEnFirmeDeBalance(db: Db, balanceId: number): Promise<FilaTerceroEnFirme[] | null> {
  const balance = await db.balancePruebaEncabezado.findUnique({ where: { id: balanceId }, select: { loteId: true } });
  if (!balance?.loteId) return null;
  const captura = await db.balanceTerceroEncabezado.findFirst({ where: { loteId: balance.loteId }, select: { id: true } });
  if (!captura) return null;
  const filas = await db.balanceTerceroDetalle.findMany({
    where: { encabezadoId: captura.id },
    select: { cuenta8: true, claveTercero: true, nitTercero: true, saldoFinal: true },
  });
  return filas.map((f) => ({ cuenta8: f.cuenta8, tercero: f.claveTercero ?? f.nitTercero, saldoFinal: Number(f.saldoFinal) }));
}

/** Cierre en firme que referencia un balance concreto (cualquier módulo). */
export async function cierresFirmesDeBalance(balanceIds: number[], db: Db = prisma): Promise<CierreFirme[]> {
  if (balanceIds.length === 0) return [];
  const rows = await db.conciliacionModuloCierre.findMany({
    where: { balanceEncabezadoId: { in: balanceIds }, estado: ESTADO_CIERRE_FIRME },
    select: SELECT_CIERRE,
    orderBy: { id: "asc" },
  });
  return rows.map(aCierre);
}

/**
 * Cuentas bloqueadas que protegen a un balance del cliente (las de los cierres de su mes de
 * corte), con su cierre. Con `filtro` se acota a cuentas exactas o a un prefijo (grupo de 6 díg.).
 */
export async function cuentasBloqueadas(
  clienteId: number,
  balance: BalanceDelCorte,
  filtro?: { cuentas?: string[]; prefijo?: string },
  db: Db = prisma,
): Promise<CuentaBloqueadaConCierre[]> {
  if (filtro?.cuentas && filtro.cuentas.length === 0 && !filtro.prefijo) return [];
  const rows = await db.cuentaBloqueadaConciliacion.findMany({
    where: {
      clienteId,
      cierre: cierresDelCorte(balance),
      ...(filtro?.cuentas ? { cuenta: { in: filtro.cuentas } } : {}),
      ...(filtro?.prefijo ? { cuenta: { startsWith: filtro.prefijo } } : {}),
    },
    select: {
      cuenta: true,
      cuenta6Russell: true,
      saldoInicial: true,
      debitos: true,
      creditos: true,
      saldoFinal: true,
      cierre: { select: SELECT_CIERRE },
    },
    orderBy: { cuenta: "asc" },
  });
  return rows.map((r) => ({
    cuenta8: r.cuenta,
    cuenta6Russell: r.cuenta6Russell,
    saldoInicial: Number(r.saldoInicial),
    debitos: Number(r.debitos),
    creditos: Number(r.creditos),
    saldoFinal: Number(r.saldoFinal),
    cierre: aCierre(r.cierre),
  }));
}

/** Cuentas bloqueadas de un cliente en CUALQUIER período (memoria de homologación, que no distingue período). */
export async function cuentasBloqueadasCliente(
  clienteId: number,
  filtro: { cuentas?: string[]; prefijo?: string },
  db: Db = prisma,
): Promise<CuentaBloqueadaConCierre[]> {
  if (!filtro.cuentas?.length && !filtro.prefijo) return [];
  const rows = await db.cuentaBloqueadaConciliacion.findMany({
    where: {
      clienteId,
      cierre: { estado: ESTADO_CIERRE_FIRME },
      ...(filtro.cuentas ? { cuenta: { in: filtro.cuentas } } : {}),
      ...(filtro.prefijo ? { cuenta: { startsWith: filtro.prefijo } } : {}),
    },
    select: {
      cuenta: true,
      cuenta6Russell: true,
      saldoInicial: true,
      debitos: true,
      creditos: true,
      saldoFinal: true,
      cierre: { select: SELECT_CIERRE },
    },
    orderBy: { cuenta: "asc" },
  });
  return rows.map((r) => ({
    cuenta8: r.cuenta,
    cuenta6Russell: r.cuenta6Russell,
    saldoInicial: Number(r.saldoInicial),
    debitos: Number(r.debitos),
    creditos: Number(r.creditos),
    saldoFinal: Number(r.saldoFinal),
    cierre: aCierre(r.cierre),
  }));
}

function cierresUnicos(filas: readonly CuentaBloqueadaConCierre[]): CierreFirme[] {
  const m = new Map<number, CierreFirme>();
  for (const f of filas) m.set(f.cierre.id, f.cierre);
  return [...m.values()];
}

/**
 * Enforcement para un balance NUEVO: si su mes de corte (su fecha fin) tiene cuentas en firme
 * y el cargue las altera (saldo final, homologación, ausencia con saldo) o mete cuentas nuevas
 * con saldo al módulo cerrado, lanza `ErrorConciliacionEnFirme`. No tiene que ser el mismo
 * período: basta con que termine en la misma fecha. Sin cierres → no-op.
 */
export async function exigirCargueCompatibleConCierres(
  clienteId: number,
  balance: BalanceDelCorte,
  filasNuevas: readonly FilaDetalleBloqueo[],
  db: Db = prisma,
): Promise<void> {
  const cierres = await cierresFirmes(clienteId, balance, db);
  if (cierres.length === 0) return;
  const bloqueadas = await cuentasBloqueadas(clienteId, balance, undefined, db);
  const cerradas = alcanceDeCierres(cierres);
  const violaciones = evaluarCambiosBloqueados(bloqueadas, filasNuevas, cerradas);
  if (violaciones.length > 0) throw new ErrorConciliacionEnFirme(cierres, violaciones);
}

/**
 * Enforcement para editar la homologación de una cuenta del balance (asignar, dejar
 * pendiente, eliminar la fila). `alcance` grupo → cualquier cuenta del prefijo (el de 6, o
 * el de 4 o 2 de una regla de nivel). Una cuenta en firme cuya homologación ya es el
 * destino no cambia, así que no bloquea.
 * Además, homologar HACIA una cuenta Russell de un módulo cerrado del período mete una
 * cuenta nueva en la conciliación (regla 3). Devuelve el mensaje o null.
 */
export async function bloqueoHomologacionBalance(
  p: {
    clienteId: number;
    /** El balance que se edita: lo protegen los cierres de su mes de corte. */
    balance: BalanceDelCorte;
    cuenta8: string;
    cuenta6: string;
    alcanceGrupo: boolean;
    /** Prefijo del alcance grupal cuando no es el grupo de 6 («74», «7405»). */
    prefijo?: string | null;
    /** Estándar destino (null = quitar/pendiente/eliminar). */
    codigoDestino: string | null;
  },
  db: Db = prisma,
): Promise<{ message: string; cierres: CierreFirme[] } | null> {
  const bloqueadas = (await cuentasBloqueadas(
    p.clienteId,
    p.balance,
    p.alcanceGrupo ? { prefijo: p.prefijo || p.cuenta6 } : { cuentas: [p.cuenta8] },
    db,
  )).filter((b) => p.codigoDestino == null || b.cuenta6Russell !== p.codigoDestino);
  if (bloqueadas.length > 0) {
    const cierres = cierresUnicos(bloqueadas);
    return {
      cierres,
      message: mensajeConciliacionEnFirme(
        cierres,
        bloqueadas.slice(0, 3).map((b) => ({ cuenta8: b.cuenta8, motivo: "homologacion", detalle: `${b.cuenta8} está conciliada` })),
      ),
    };
  }
  if (p.codigoDestino) {
    const cierres = (await cierresFirmes(p.clienteId, p.balance, db))
      .filter((c) => entraEnAlcance(p.codigoDestino, alcanceDeCierres([c])));
    if (cierres.length > 0) {
      return {
        cierres,
        message: mensajeConciliacionEnFirme(cierres, [
          { cuenta8: p.cuenta8, motivo: "nueva_en_modulo", detalle: `${p.cuenta8} entraría al módulo conciliado (homologada a ${p.codigoDestino})` },
        ]),
      };
    }
  }
  return null;
}

/**
 * Enforcement para la MEMORIA de homologación (/config/mapeo-cliente, «Homologar (PUC)»). La memoria
 * no distingue período y solo decide cómo se homologan los cargues SIGUIENTES; desde el 19/Oct/2026
 * se juzga como el detalle del balance: lo que está en firme lo protegen el cargue
 * (`exigirCargueCompatibleConCierres`) y «Aplicar también a balances existentes»
 * (`exigirCambioHomologacionCompatible`), cada balance por su corte. Aquí solo se bloquea la cuenta o
 * grupo en firme en una conciliación cuyo cruce todavía LEE la memoria en vivo: Nómina sin copia
 * congelada válida (`cierreLeeMemoriaEnVivo`). Devuelve el mensaje o null.
 */
export async function bloqueoMemoriaHomologacion(
  p: { clienteId: number; codigo: string; alcanceGrupo: boolean },
  db: Db = prisma,
): Promise<{ message: string; cierres: CierreFirme[] } | null> {
  const enFirme = (await cuentasBloqueadasCliente(
    p.clienteId,
    p.alcanceGrupo || p.codigo.length <= 6 ? { prefijo: p.codigo } : { cuentas: [p.codigo] },
    db,
  )).filter((b) => descriptorModulo(b.cierre.moduloCodigo)?.nomina != null);
  if (enFirme.length === 0) return null;
  const copias = await db.conciliacionModuloCierre.findMany({
    where: { id: { in: cierresUnicos(enFirme).map((c) => c.id) } },
    select: { id: true, moduloCodigo: true, copiaCongelada: true },
  });
  const enVivo = new Set(copias.filter((c) => cierreLeeMemoriaEnVivo(c, true)).map((c) => c.id));
  const bloqueadas = enFirme.filter((b) => enVivo.has(b.cierre.id));
  if (bloqueadas.length === 0) return null;
  const cierres = cierresUnicos(bloqueadas);
  return {
    cierres,
    message: mensajeConciliacionEnFirme(
      cierres,
      bloqueadas.slice(0, 3).map((b) => ({
        cuenta8: b.cuenta8,
        motivo: "homologacion",
        detalle: `${b.cuenta8} está conciliada en ${b.cierre.balancePeriodo} y esa conciliación de Nómina aún lee esta memoria (no tiene copia congelada)`,
      })),
    ),
  };
}

/**
 * Enforcement para la memoria de CONCEPTOS de Nómina (`/config/conceptos-nomina`: plantilla, catálogo
 * del ERP y eliminar un concepto). Como la memoria de homologación: una conciliación de Nómina en firme
 * con copia congelada válida lee su copia y no cambia; solo se bloquea cuando alguno de los clientes
 * tiene una cuyo cruce todavía LEE la memoria en vivo (`cierreLeeMemoriaEnVivo`). Devuelve el mensaje
 * o null.
 */
export async function bloqueoMemoriaConceptosNomina(clienteIds: readonly number[], db: Db = prisma): Promise<string | null> {
  if (clienteIds.length === 0) return null;
  const modulosNomina = Object.values(MODULOS_IMPORT).filter((d) => d.nomina != null).map((d) => d.codigo);
  const cierres = await db.conciliacionModuloCierre.findMany({
    where: { clienteId: { in: [...clienteIds] }, estado: ESTADO_CIERRE_FIRME, moduloCodigo: { in: modulosNomina } },
    select: { moduloCodigo: true, periodo: true, cerradoPor: true, moduloDatoEncabezadoId: true, copiaCongelada: true },
  });
  const enVivo = cierres.filter((c) => cierreLeeMemoriaEnVivo(c, true));
  if (enVivo.length === 0) return null;
  const lista = enVivo
    .map((c) => `${c.moduloCodigo} · ${c.periodo} (cargue #${c.moduloDatoEncabezadoId}, cerró ${c.cerradoPor})`)
    .join("; ");
  return `No se pueden cambiar los conceptos de nómina: la conciliación de ${lista} está en firme y todavía lee esta memoria (no tiene copia congelada). Pide al senior o gerente del cliente que la desbloquee para continuar.`;
}

/**
 * Enforcement para re-homologar filas de un balance confirmado («Re-homologar», reaplicar el mapeo,
 * «Aplicar también a balances existentes»): ninguna cuenta en firme puede cambiar de homologación
 * y ninguna otra puede entrar CON SALDO al alcance de un módulo cerrado del corte (regla 3, la misma
 * de `persistirCargue` y `asignarCuentaEstandar`). Solo se evalúan las filas que cambian, así que lo
 * que ya estaba antes no bloquea. Lanza `ErrorConciliacionEnFirme`; sin cierres del corte es no-op.
 */
export async function exigirCambioHomologacionCompatible(
  p: { clienteId: number; balance: BalanceDelCorte; cambios: readonly CambioHomologacion[] },
  db: Db = prisma,
): Promise<void> {
  if (p.cambios.length === 0) return;
  const cierres = await cierresFirmes(p.clienteId, p.balance, db);
  if (cierres.length === 0) return;
  const bloqueadas = await cuentasBloqueadas(p.clienteId, p.balance, undefined, db);
  const violaciones = violacionesCambioHomologacion(bloqueadas, p.cambios, alcanceDeCierres(cierres));
  if (violaciones.length > 0) throw new ErrorConciliacionEnFirme(cierres, violaciones);
}

// ===== Período de un módulo en firme: solo lectura =====

/** Cliente + módulo + período del módulo: la llave de un cierre (`conciliacion_modulo_cierre_unico`). */
export type ClavePeriodoModulo = { clienteId: number; moduloCodigo: string; periodo: string };

/**
 * Lo lanza `exigirPeriodoAbierto` cuando la conciliación del período está en firme: mientras lo esté,
 * nada de lo que alimenta su cruce se puede cambiar (cuentas del Consolidado, marcas,
 * emparejamientos, cargar otro archivo o versión, eliminar el cargue). Solo «Desbloquear» lo reabre.
 */
export class ErrorPeriodoEnFirme extends Error {
  readonly cierre: CierreFirme;
  readonly clave: ClavePeriodoModulo;
  readonly operacion: string;
  constructor(cierre: CierreFirme, clave: ClavePeriodoModulo, operacion: string) {
    super(mensajePeriodoEnFirme(cierre, operacion));
    this.name = "ErrorPeriodoEnFirme";
    this.cierre = cierre;
    this.clave = clave;
    this.operacion = operacion;
  }
}

/** El cierre EN FIRME del período del módulo, o null. */
export async function cierreFirmeDelPeriodo(db: Db, clave: ClavePeriodoModulo): Promise<CierreFirme | null> {
  const row = await db.conciliacionModuloCierre.findFirst({
    where: { clienteId: clave.clienteId, moduloCodigo: clave.moduloCodigo, periodo: clave.periodo, estado: ESTADO_CIERRE_FIRME },
    select: SELECT_CIERRE,
  });
  return row ? aCierre(row) : null;
}

/**
 * Exige que la conciliación del período NO esté en firme; si lo está, lanza `ErrorPeriodoEnFirme`.
 * Dentro de una transacción (`enTransaccion`) toma antes el candado `conciliacion-cierre:` —el
 * mismo de cerrar y desbloquear—, así la escritura y el cierre no se cruzan: o el cierre ve la
 * escritura ya hecha, o la escritura ve el cierre y se rechaza.
 */
export async function exigirPeriodoAbierto(
  db: Db,
  clave: ClavePeriodoModulo,
  opciones: { operacion: string; enTransaccion?: boolean },
): Promise<void> {
  if (opciones.enTransaccion) {
    await tomarCandadoTransaccion(db as TransactionClient, `conciliacion-cierre:${clave.clienteId}:${clave.moduloCodigo}:${clave.periodo}`);
  }
  const cierre = await cierreFirmeDelPeriodo(db, clave);
  if (cierre) throw new ErrorPeriodoEnFirme(cierre, clave, opciones.operacion);
}

/**
 * Lo mismo a partir del cargue: cliente, módulo y período salen del ENCABEZADO en el servidor,
 * nunca del navegador. Devuelve esos datos para que la acción no los vuelva a leer. Un cargue que
 * no existe no se rechaza aquí (cada acción ya responde por eso): devuelve null.
 */
export async function exigirPeriodoAbiertoDeCargue(
  db: Db,
  encabezadoId: number,
  opciones: { operacion: string; enTransaccion?: boolean },
): Promise<(ClavePeriodoModulo & { nombreCliente: string }) | null> {
  const encabezado = await db.moduloDatoEncabezado.findUnique({
    where: { id: encabezadoId },
    select: { clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true },
  });
  if (!encabezado) return null;
  await exigirPeriodoAbierto(db, encabezado, opciones);
  return encabezado;
}

/**
 * Traduce `ErrorPeriodoEnFirme` a la respuesta de una acción `ActionState` y deja el intento en la
 * auditoría; cualquier otro error devuelve null para que la acción siga con su propio manejo.
 * Llamarla FUERA de la transacción (la auditoría no debe deshacerse con ella).
 */
export async function respuestaPeriodoEnFirme(
  e: unknown,
  contexto: { entidad?: string; detalle?: string } = {},
): Promise<{ ok: false; message: string } | null> {
  if (!(e instanceof ErrorPeriodoEnFirme)) return null;
  await registrarIntentoBloqueado({
    clienteId: e.clave.clienteId,
    entidad: contexto.entidad ?? `${e.clave.moduloCodigo} · ${e.clave.periodo}`,
    operacion: e.operacion,
    cierres: [e.cierre],
    detalle: contexto.detalle,
  });
  return { ok: false, message: e.message };
}

/** Evento de auditoría de un intento de manipulación bloqueado (best-effort). */
export async function registrarIntentoBloqueado(p: {
  clienteId: number;
  entidad: string;
  operacion: string;
  cierres: readonly CierreFirme[];
  detalle?: string;
  usuario?: string | null;
}): Promise<void> {
  const user = p.usuario ?? (await getCurrentUser())?.name ?? "Sistema";
  await logAudit({
    user,
    action: "CONCILIACIÓN EN FIRME · INTENTO BLOQUEADO",
    entity: p.entidad,
    detail: `${p.operacion} · ${p.cierres.map((c) => `${referenciaCierre(c).modulo} ${c.periodo} (${referenciaCierre(c).etiqueta})`).join(", ")}${p.detalle ? ` · ${p.detalle}` : ""}`,
    clientId: p.clienteId,
  });
}

/**
 * Autoriza cerrar/desbloquear la conciliación: permiso de rol + alcance de LECTURA
 * sobre el cliente + ser senior o gerente ASIGNADO (los roles de alcance global
 * —Superadministrador— pasan sin asignación).
 */
/**
 * ¿Puede comentar las alertas del archivo que exigen comentario para cerrar? El staff (quien edita
 * el módulo con alcance de escritura, como las marcas) y también el senior o gerente asignado, que
 * solo tiene lectura sobre el cliente. Los roles de alcance global pasan por el permiso de lectura.
 */
export async function autorizarComentarioAlertaModulo(clienteId: number): Promise<AuthzResult> {
  const edicion = await authorizePermiso("modulos_datos:editar", { clientId: clienteId });
  if (edicion.ok) return edicion;
  const lectura = await authorizePermiso("modulos_datos:ver", { clientId: clienteId, modo: "lectura" });
  if (!lectura.ok) return edicion;
  const session = await verifySession();
  if (ROLES_ALCANCE_GLOBAL.has(session.role)) return lectura;
  const asignaciones = await prisma.clientAssignment.findMany({
    where: { clientId: clienteId, userId: session.userId, role: { in: ["senior", "gerente"] } },
    select: { role: true, userId: true, active: true, validFrom: true, validUntil: true },
  });
  if (!esResponsableSeniorOGerente(asignaciones, session.userId)) {
    return { ok: false, message: "Solo el staff, el senior o el gerente asignados al cliente pueden comentar las alertas." };
  }
  return lectura;
}

export async function autorizarCierreConciliacion(
  permiso: "conciliaciones:cerrar" | "conciliaciones:desbloquear",
  clienteId: number,
): Promise<AuthzResult> {
  const authz = await authorizePermiso(permiso, { clientId: clienteId, modo: "lectura" });
  if (!authz.ok) return authz;
  const session = await verifySession();
  if (ROLES_ALCANCE_GLOBAL.has(session.role)) return authz;
  const asignaciones = await prisma.clientAssignment.findMany({
    where: { clientId: clienteId, userId: session.userId, role: { in: ["senior", "gerente"] } },
    select: { role: true, userId: true, active: true, validFrom: true, validUntil: true },
  });
  if (!esResponsableSeniorOGerente(asignaciones, session.userId)) {
    return { ok: false, message: "Solo el senior o gerente asignado al cliente puede hacer esto." };
  }
  return authz;
}
