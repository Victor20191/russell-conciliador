"use server";

// Carga MASIVA de los conceptos de nómina (RF-NOM-07/08/09/10), por dos vías:
//  - `importarConceptosNomina`: la plantilla Russell (cliente / grupo / código / nombre /
//    cuenta contable del cliente + centro opcional), varios clientes en un archivo.
//  - `importarCatalogoConceptosErp`: el catálogo tal como lo imprime el ERP del cliente (SIIGO
//    «INFORME CONCEPTOS DE NOMINA», INCODOL «EQUIVALENCIAS», NOMINAI «MAESTRO DE CONCEPTOS»…),
//    un cliente elegido en el modal.
//
// Ambas escriben en `consolidacion_modulo_cliente` del módulo NOM, la misma tabla que alimenta
// la pestaña «Consolidado» y el cruce contable: el CÓDIGO canónico del concepto queda como
// `clasificador`, el nombre como `descripcion`, el centro/clase como `agrupador` ('' = a todos)
// y, por cada cuenta del archivo, una fila con la cuenta del cliente (`cuenta_cliente`), su
// subcuenta PUC, el grupo RF-NOM-02 y la cuenta Russell de 6 (`cuenta_6`) cuando se pudo
// resolver: por la homologación del balance (`cuentas_cliente`, RF-NOM-10), por la estructura
// PUC de la cuenta (52050601 → 520506) o porque ya venía en Russell. Las cuentas de clase «00»
// (SIIGO: la clase la pone el centro de costo) y las de control (pasivo/activo/ingreso) quedan
// sin `cuenta_6`: la subcuenta sí se guarda y el cruce las usa (vista por subcuenta / control de
// deducciones).
//
// Reglas del cargue:
//  - Todo o nada: si una sola fila falla (cliente inexistente, cuenta ilegible, grupo
//    desconocido), no se escribe nada. Lo que no impide la carga se devuelve como AVISO.
//  - Cada (concepto, agrupador) REEMPLAZA sus cuentas anteriores; lo que el archivo no
//    menciona queda intacto (RF-NOM-09: la memoria persiste).
//  - Salvo con «Reemplazar el catálogo completo» (`reemplazarCatalogo` del formulario): entonces
//    se borra TODO el catálogo cargado de cada cliente del archivo y queda solo lo del archivo. Los
//    clientes que el archivo no trae no cambian.
//  - Todo esto es la capa del CATÁLOGO (`docs/nomina/catalogo-y-memoria-manual.md`): lo asignado a
//    mano en el Consolidado (capa manual) no se toca y, por concepto, sigue rigiendo sobre el catálogo.
//  - Alcance por cliente: se exige `modulos_datos:editar` sobre CADA cliente del archivo.

import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { mensajeErrorBD } from "@/lib/errores";
import { bloqueoMemoriaConceptosNomina } from "@/lib/conciliacion/verificar-bloqueo";
import { claveNit } from "@/lib/nit";
import { normalizar } from "@/lib/import/xlsx";
import type { ErrorImport } from "@/lib/import/maestros";
import { ingerir } from "@/lib/balance/extraccion/ingesta";
import {
  parseConceptosNominaWorkbook,
  planEscrituraConceptos,
  completarNombresConceptos,
  conceptosFueraDelArchivo,
  HOJA_CONCEPTOS,
  MODULO_CONCEPTOS_NOMINA,
  type ConceptoCatalogoEntrada,
  type FilaConceptoAEscribir,
  type ImportConceptosNominaState,
} from "@/lib/import/conceptos-nomina";
import { leerCatalogoConceptosErp } from "@/lib/import/conceptos-nomina-erp";
import { CAMPO_REEMPLAZAR_CATALOGO } from "@/lib/import/conceptos-nomina-formulario";
import { construirConfigMapeoCliente } from "@/lib/balance/mapeo-cliente-config";
import { cedulaModulo, cuentaAsignableCedula, cuentasCedula6, prefijosCuentaModulo } from "@/lib/modulos/cuentas-modulo";
import { descriptorVigente } from "@/lib/parametros/cuentas-conciliacion";
import { grupoConcepto, grupoPorSubcuentaPuc, sugerirGrupoConcepto } from "@/lib/modulos/nomina/grupos-concepto";
import { CAPA_CATALOGO, CAPA_MANUAL, esCapaMemoria, type CapaMemoria } from "@/lib/modulos/nomina/memoria-capas";
import { planEdicionConcepto, sinFilasRepetidas, type EditarConceptoNominaInput } from "@/lib/modulos/nomina/editar-concepto";
import { EditarConceptoNominaSchema, EliminarConceptosNominaSchema } from "@/lib/definitions";
import {
  claseDeCuentaCliente,
  destinoDeCuentaCliente,
  esCuentaComodin,
  resolverCuentaClienteARussell,
  subcuentaPucDe,
} from "@/lib/modulos/nomina/homologacion";
import { getCatalogoPrevalidador } from "@/lib/parametros/prevalidador";
import { esAgruparPor } from "@/lib/modulos/nomina/agrupar-por";

const PATH = "/config/conceptos-nomina";
const RUTA_MODULO = `/modulos/${MODULO_CONCEPTOS_NOMINA.toLowerCase()}`;
const MAX_BYTES = 12 * 1024 * 1024; // 12 MB (los libros de conciliación traen más hojas que el catálogo)
// Tandas de la escritura: el `OR` del borrado y el `createMany` no crecen sin límite.
const CLAVES_POR_BORRADO = 500;
const FILAS_POR_INSERCION = 1_000;
/** Tiempo de la transacción de escritura: el predeterminado de Prisma (5 s) no alcanza con la BD remota. */
const TIMEOUT_ESCRITURA_MS = 60_000;

type EntradaResuelta = ConceptoCatalogoEntrada & { clienteId: number; nombreCliente: string; hoja: string };
type FilaAEscribir = FilaConceptoAEscribir;

/**
 * Cédula vigente de Nómina para homologar conceptos: qué cuentas Russell admite el módulo y cuáles
 * existen en el plan. La usan la carga masiva y la edición a mano.
 */
async function contextoCedulaNomina() {
  // Las cuentas vigentes de /config/prevalidador: la homologación del concepto vale para todos los meses.
  const descriptor = await descriptorVigente(MODULO_CONCEPTOS_NOMINA);
  const prefijos = prefijosCuentaModulo(MODULO_CONCEPTOS_NOMINA, await getCatalogoPrevalidador());
  // Cuentas de la cédula de Nómina: las de gasto y los pasivos laborales que también concilia.
  const cedula = cedulaModulo(descriptor, prefijos);
  const cuentasRussell6 = cuentasCedula6(descriptor);
  const delModulo = (cuenta: string) => cuentaAsignableCedula(cedula, cuenta);
  const listado = cuentasRussell6.length ? cuentasRussell6.join(", ") : prefijos.length ? prefijos.join(", ") : "—";
  const codigosPlan = new Set(
    (await prisma.standardAccount.findMany({ where: { code: { in: cuentasRussell6 } }, select: { code: true } })).map((c) => c.code),
  );
  return { cuentasRussell6, delModulo, listado, codigosPlan };
}

/** Grupo de una cuenta cuando el concepto no lo trae: por la subcuenta (solo gasto) o por el nombre. */
function grupoSugerido(cuenta: string, nombre: string): string | null {
  return grupoPorSubcuentaPuc(destinoDeCuentaCliente(cuenta) === "gasto" ? subcuentaPucDe(cuenta) : null) ?? sugerirGrupoConcepto(nombre);
}

/**
 * Resuelve cada cuenta de cada entrada a su fila de BD y valida lo que impide la carga. La
 * memoria del balance del cliente (`cuentas_cliente`) se carga UNA vez por cliente.
 */
async function resolverEntradas(entradas: EntradaResuelta[]): Promise<{ filas: FilaAEscribir[]; problemas: ErrorImport[]; avisos: string[]; sinRussell: number }> {
  const { cuentasRussell6, delModulo, listado, codigosPlan } = await contextoCedulaNomina();

  const clienteIds = [...new Set(entradas.map((e) => e.clienteId))];
  const mapeoPorCliente = new Map<number, Map<string, string>>();
  for (const clienteId of clienteIds) {
    const filas = await prisma.clientAccount.findMany({
      where: { clienteId, cuenta6Russell: { not: null } },
      select: { code: true, cuenta6Russell: true, coincidencia: true, origenMapeo: true, actualizadoEn: true },
    });
    const config = construirConfigMapeoCliente(filas);
    mapeoPorCliente.set(clienteId, new Map([...config.entries()].map(([k, v]) => [k, v.std])));
  }

  const filas: FilaAEscribir[] = [];
  const problemas: ErrorImport[] = [];
  let porEstructura = 0;
  let sinRussell = 0;
  let gruposSugeridos = 0;
  const fueraDelModulo: string[] = [];
  const claseFuera: string[] = [];
  for (const e of entradas) {
    const mapeo = mapeoPorCliente.get(e.clienteId);
    for (const cuenta of e.cuentas) {
      if (esCuentaComodin(cuenta)) {
        problemas.push({ hoja: e.hoja, fila: e.fila, mensaje: `La cuenta «${cuenta}» es un comodín del ERP, no una cuenta contable.` });
        continue;
      }
      const destino = destinoDeCuentaCliente(cuenta);
      const sub = subcuentaPucDe(cuenta);
      const grupo = e.grupo ?? grupoSugerido(cuenta, e.concepto);
      if (!e.grupo && grupo) gruposSugeridos++;
      const base = {
        clienteId: e.clienteId,
        clasificador: e.codigo,
        // Sin código (plantilla), la llave es el nombre: aplica a los cargues agrupados por nombre.
        agruparPor: e.agruparPor ?? ("codigo" as const),
        // Opcional: sin nombre en el archivo, `escribirFilas` conserva el que ya tenía.
        descripcion: e.concepto.trim() || null,
        agrupador: e.agrupador,
        grupo,
        subcuentaPuc: sub,
      };
      // Russell de 6 escrita directamente (plantilla anterior / auditor).
      if (cuenta.length === 6 && delModulo(cuenta)) {
        if (!codigosPlan.has(cuenta)) {
          problemas.push({ hoja: e.hoja, fila: e.fila, mensaje: `La cuenta ${cuenta} no existe en el plan estándar Russell.` });
          continue;
        }
        filas.push({ ...base, cuentaCliente: "", cuenta4: cuenta.slice(0, 4), cuenta6: cuenta });
        continue;
      }
      const r = resolverCuentaClienteARussell(cuenta, mapeo, cuentasRussell6);
      if (destino === "control" && !(r && delModulo(r.cuenta6))) {
        // Libranzas, retención, préstamos, intereses: no cruzan contra el gasto; se conservan
        // con su cuenta del cliente para el control de deducciones (D1). Los pasivos que la
        // cédula sí concilia (cesantías 251010, homologada en el balance) siguen abajo.
        filas.push({ ...base, cuentaCliente: cuenta, cuenta4: "", cuenta6: "" });
        sinRussell++;
        continue;
      }
      if (r && delModulo(r.cuenta6)) {
        if (r.origen === "estructura") porEstructura++;
        filas.push({ ...base, cuentaCliente: cuenta, cuenta4: r.cuenta6.slice(0, 4), cuenta6: r.cuenta6 });
        continue;
      }
      if (r && !delModulo(r.cuenta6)) {
        // Homologada en el balance a una Russell fuera del módulo (510548, 519995…): se guarda
        // sin cuenta Russell —cruza por su subcuenta— y se avisa, sin bloquear la carga.
        fueraDelModulo.push(`${cuenta} → ${r.cuenta6}`);
        filas.push({ ...base, cuentaCliente: cuenta, cuenta4: "", cuenta6: "" });
        sinRussell++;
        continue;
      }
      const clase = claseDeCuentaCliente(cuenta);
      if (clase === null && sub) {
        // SIIGO «0005060000»: clase a cargo del centro de costo. Se guarda con subcuenta; la
        // cuenta Russell la decide una regla de clase (sin ella, el renglón agrupado del cruce).
        filas.push({ ...base, cuentaCliente: cuenta, cuenta4: "", cuenta6: "" });
        sinRussell++;
        continue;
      }
      // Gasto/costo de una clase que el módulo no concilia (61 asistencial, 53…): se guarda sin
      // cuenta Russell —queda visible como «sin Russell» y cruza por su subcuenta— y se avisa.
      // La carga no se bloquea por eso: la cuenta ES del cliente, solo que Nómina no la cruza.
      claseFuera.push(`${cuenta} (clase ${clase ?? "?"})`);
      filas.push({ ...base, cuentaCliente: cuenta, cuenta4: "", cuenta6: "" });
      sinRussell++;
    }
  }
  const avisos: string[] = [];
  if (porEstructura > 0) avisos.push(`${porEstructura} cuenta(s) del cliente no estaban homologadas en el balance: la cuenta Russell se derivó por su estructura PUC (clase + subcuenta). Revísalas al cargar el balance.`);
  if (fueraDelModulo.length > 0) avisos.push(`${fueraDelModulo.length} cuenta(s) del cliente están homologadas en el balance fuera del módulo de Nómina (${listado}) y quedan sin cuenta Russell: ${fueraDelModulo.slice(0, 5).join(", ")}${fueraDelModulo.length > 5 ? "…" : ""}.`);
  if (claseFuera.length > 0) avisos.push(`${claseFuera.length} cuenta(s) del cliente son de una clase que Nómina no concilia (solo 51/52/72/73) y quedan sin cuenta Russell: ${claseFuera.slice(0, 5).join(", ")}${claseFuera.length > 5 ? "…" : ""}.`);
  if (sinRussell > 0) avisos.push(`${sinRussell} cuenta(s) quedan sin cuenta Russell (clase «00» del ERP o cuentas de control): cruzan por su subcuenta PUC y por el control de deducciones.`);
  if (gruposSugeridos > 0) avisos.push(`${gruposSugeridos} concepto(s) sin grupo de cuenta contable: se sugirió por la subcuenta o por el nombre.`);
  return { filas, problemas, avisos, sinRussell };
}

/** Verifica alcance de escritura sobre cada cliente (fail-closed). */
async function clientesSinAlcance(clienteIds: number[]): Promise<Set<number>> {
  const alcance = await Promise.all(
    clienteIds.map(async (clienteId) => ({ clienteId, ok: (await authorizePermiso("modulos_datos:editar", { clientId: clienteId })).ok })),
  );
  return new Set(alcance.filter((a) => !a.ok).map((a) => a.clienteId));
}

/**
 * Escribe las filas: cada (cliente, concepto, agrupador) reemplaza su conjunto anterior o, con
 * `reemplazarCatalogo`, el catálogo entero de cada cliente del archivo se borra antes de insertar.
 * Todo en UNA transacción con pocas sentencias (un borrado y una inserción por tanda): antes eran
 * dos por concepto y un catálogo de 67 conceptos pasaba del tiempo de la transacción (P2028).
 */
async function escribirFilas(
  filas: FilaAEscribir[],
  actor: string | null,
  reemplazarCatalogo: boolean,
): Promise<{ actualizados: number; eliminados: number | null }> {
  const plan = planEscrituraConceptos(filas, actor);
  const { claves } = plan;
  const clienteIds = [...new Set(claves.map((c) => c.clienteId))];
  // Los nombres se toman de cualquier capa (el nombre es del concepto); lo «actualizado» y lo que el
  // reemplazo borra son solo del CATÁLOGO: lo asignado en el Consolidado no se toca.
  const previas = await prisma.consolidacionModuloCliente.findMany({
    where: { moduloCodigo: MODULO_CONCEPTOS_NOMINA, clienteId: { in: clienteIds }, clasificador: { in: [...new Set(claves.map((c) => c.clasificador))] } },
    select: { clienteId: true, agruparPor: true, clasificador: true, agrupador: true, descripcion: true, capa: true },
  });
  // El nombre es opcional: una fila sin él conserva el que ya tenía el concepto.
  const data = completarNombresConceptos(plan.data, previas);
  const llave = (c: { clienteId: number; agruparPor: string; clasificador: string; agrupador: string }) => `${c.clienteId}|${c.agruparPor}|${c.clasificador}|${c.agrupador}`;
  const yaExistian = new Set(previas.filter((p) => p.capa === CAPA_CATALOGO).map(llave));
  const actualizados = claves.filter((c) => yaExistian.has(llave(c))).length;
  const delCatalogo = { moduloCodigo: MODULO_CONCEPTOS_NOMINA, capa: CAPA_CATALOGO };
  // Reemplazo: cuántos conceptos del catálogo de hoy no vienen en el archivo y desaparecen (para el resumen).
  const eliminados = reemplazarCatalogo
    ? conceptosFueraDelArchivo(
        await prisma.consolidacionModuloCliente.findMany({
          where: { ...delCatalogo, clienteId: { in: clienteIds } },
          select: { clienteId: true, agruparPor: true, clasificador: true, agrupador: true },
          distinct: ["clienteId", "agruparPor", "clasificador", "agrupador"],
        }),
        claves,
      )
    : null;

  await prisma.$transaction(
    async (tx) => {
      if (reemplazarCatalogo) {
        await tx.consolidacionModuloCliente.deleteMany({ where: { ...delCatalogo, clienteId: { in: clienteIds } } });
      } else {
        for (let i = 0; i < claves.length; i += CLAVES_POR_BORRADO) {
          await tx.consolidacionModuloCliente.deleteMany({
            where: { ...delCatalogo, OR: claves.slice(i, i + CLAVES_POR_BORRADO) },
          });
        }
      }
      for (let i = 0; i < data.length; i += FILAS_POR_INSERCION) {
        await tx.consolidacionModuloCliente.createMany({ data: data.slice(i, i + FILAS_POR_INSERCION) });
      }
    },
    { maxWait: 5_000, timeout: TIMEOUT_ESCRITURA_MS },
  );
  return { actualizados, eliminados };
}

/** «Reemplazar el catálogo completo» marcado en el formulario. */
function pideReemplazarCatalogo(formData: FormData): boolean {
  return formData.get(CAMPO_REEMPLAZAR_CATALOGO) === "1";
}

async function cargarEntradas(entradas: EntradaResuelta[], accion: string, reemplazarCatalogo: boolean): Promise<ImportConceptosNominaState> {
  const clienteIds = [...new Set(entradas.map((e) => e.clienteId))];
  const sinAlcance = await clientesSinAlcance(clienteIds);
  const problemas: ErrorImport[] = [];
  for (const e of entradas) {
    if (sinAlcance.has(e.clienteId)) problemas.push({ hoja: e.hoja, fila: e.fila, mensaje: `No tienes permiso para configurar «${e.nombreCliente}».` });
  }
  const resuelto = await resolverEntradas(entradas);
  problemas.push(...resuelto.problemas);
  if (problemas.length > 0) {
    return { ok: false, message: `${problemas.length} problema(s) encontrados. No se importó nada.`, errores: problemas };
  }
  // Una conciliación de Nómina en firme sin copia congelada todavía lee esta memoria: cambiarla
  // cambiaría lo conciliado.
  const enFirme = await bloqueoMemoriaConceptosNomina(clienteIds);
  if (enFirme) return { ok: false, message: enFirme };

  const user = await getCurrentUser();
  const actor = user?.name ?? null;
  const { actualizados, eliminados } = await escribirFilas(resuelto.filas, actor, reemplazarCatalogo);
  const conceptos = new Set(entradas.map((e) => `${e.clienteId}|${e.agruparPor ?? "codigo"}|${e.codigo}|${e.agrupador}`)).size;
  const cuentas = resuelto.filas.length;
  await logAudit({
    user: actor ?? "Sistema",
    action: accion,
    entity: clienteIds.length === 1 ? entradas[0].nombreCliente : `${clienteIds.length} clientes`,
    detail:
      `${conceptos} concepto(s) · ${cuentas} cuenta(s) · ${actualizados} actualizado(s) · ${resuelto.sinRussell} sin Russell` +
      (eliminados != null ? ` · reemplazó el catálogo completo: ${eliminados} concepto(s) eliminado(s)` : ""),
    clientId: clienteIds.length === 1 ? clienteIds[0] : undefined,
  });
  revalidatePath(PATH);
  revalidatePath(RUTA_MODULO);
  return {
    ok: true,
    message: `${conceptos} concepto(s) importados.`,
    avisos: resuelto.avisos,
    resumen: {
      clientes: clienteIds.length,
      conceptos,
      cuentas,
      actualizados,
      sinRussell: resuelto.sinRussell,
      ...(eliminados != null ? { eliminados } : {}),
    },
  };
}

/** Plantilla Russell (RF-NOM-08): varios clientes en un archivo. */
export async function importarConceptosNomina(
  _prev: ImportConceptosNominaState,
  formData: FormData,
): Promise<ImportConceptosNominaState> {
  const authz = await authorizePermiso("modulos_datos:editar");
  if (!authz.ok) return { ok: false, message: authz.message };

  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { ok: false, message: "Adjunta el archivo Excel de conceptos (.xlsx)." };
  }
  if (archivo.size > MAX_BYTES) return { ok: false, message: "El archivo supera 12 MB." };

  try {
    const { filas, errores, avisos: avisosLectura = [] } = await parseConceptosNominaWorkbook(await archivo.arrayBuffer());
    if (errores.length > 0) {
      return { ok: false, message: `${errores.length} error(es) de formato. Corrige el archivo y reinténtalo.`, errores };
    }
    if (filas.length === 0) {
      return { ok: false, message: "No hay conceptos para importar (¿quedaron solo los ejemplos?)." };
    }

    // ---- Resolver el cliente de cada fila (por NIT, código o, si es único, nombre exacto) ----
    const clientes = await prisma.client.findMany({ select: { id: true, code: true, name: true, nit: true } });
    const porNit = new Map<string, { id: number; name: string }>();
    const porCodigo = new Map<string, { id: number; name: string }>();
    // Nombre → cliente; null si dos clientes se llaman igual (entonces el nombre no basta).
    const porNombre = new Map<string, { id: number; name: string } | null>();
    for (const c of clientes) {
      const nit = claveNit(c.nit);
      if (nit) porNit.set(nit, { id: c.id, name: c.name });
      porCodigo.set(normalizar(c.code), { id: c.id, name: c.name });
      const nombre = normalizar(c.name);
      porNombre.set(nombre, porNombre.has(nombre) ? null : { id: c.id, name: c.name });
    }
    const problemas: ErrorImport[] = [];
    const entradas: EntradaResuelta[] = [];
    for (const f of filas) {
      const digitos = claveNit(f.cliente);
      const cliente = (digitos ? porNit.get(digitos) : undefined) ?? porCodigo.get(normalizar(f.cliente)) ?? porNombre.get(normalizar(f.cliente));
      if (!cliente) {
        problemas.push({
          hoja: HOJA_CONCEPTOS,
          fila: f.fila,
          mensaje: porNombre.get(normalizar(f.cliente)) === null
            ? `Hay varios clientes llamados «${f.cliente}»: elígelo de la lista o escribe su NIT.`
            : `No existe un cliente con NIT, código o nombre «${f.cliente}».`,
        });
        continue;
      }
      entradas.push({ ...f, clienteId: cliente.id, nombreCliente: cliente.name, hoja: HOJA_CONCEPTOS });
    }
    if (problemas.length > 0) {
      return { ok: false, message: `${problemas.length} problema(s) encontrados. No se importó nada.`, errores: problemas };
    }
    const resultado = await cargarEntradas(entradas, "IMPORTÓ conceptos de nómina", pideReemplazarCatalogo(formData));
    return avisosLectura.length > 0 ? { ...resultado, avisos: [...avisosLectura, ...(resultado.avisos ?? [])] } : resultado;
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("importarConceptosNomina", e) };
  }
}

/** Catálogo nativo del ERP (RF-NOM-07): un cliente elegido en el modal; la hoja se detecta o se elige. */
export async function importarCatalogoConceptosErp(
  _prev: ImportConceptosNominaState,
  formData: FormData,
): Promise<ImportConceptosNominaState> {
  const clienteId = Number(formData.get("clienteId"));
  if (!Number.isInteger(clienteId) || clienteId <= 0) return { ok: false, message: "Elige el cliente al que pertenece el catálogo." };
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };

  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { ok: false, message: "Adjunta el catálogo de conceptos del ERP (.xlsx, .xls o .csv)." };
  if (archivo.size > MAX_BYTES) return { ok: false, message: "El archivo supera 12 MB." };
  const hojaPedida = String(formData.get("hoja") ?? "").trim() || null;

  try {
    const cliente = await prisma.client.findUnique({ where: { id: clienteId }, select: { id: true, name: true } });
    if (!cliente) return { ok: false, message: "El cliente no existe." };
    const ingesta = await ingerir(await archivo.arrayBuffer(), archivo.name);
    if (ingesta.modo !== "tabular") return { ok: false, message: "El catálogo debe ser una hoja de cálculo (.xlsx, .xls o .csv), no un PDF." };
    const lectura = leerCatalogoConceptosErp(ingesta.hojas, hojaPedida);
    if (!lectura) {
      return {
        ok: false,
        message: hojaPedida
          ? `En la hoja «${hojaPedida}» no se reconoce un catálogo de conceptos (código + cuenta contable).`
          : "No se reconoce un catálogo de conceptos en el archivo: hace falta una hoja con el código del concepto y su cuenta contable (p. ej. «INFORME CONCEPTOS DE NOMINA» de SIIGO o «EQUIVALENCIAS»).",
      };
    }
    if (lectura.filas.length === 0) return { ok: false, message: `La hoja «${lectura.deteccion.hoja}» no trae conceptos con cuenta contable.` };
    const entradas: EntradaResuelta[] = lectura.filas.map((f) => ({ ...f, clienteId: cliente.id, nombreCliente: cliente.name, hoja: lectura.deteccion.hoja }));
    const resultado = await cargarEntradas(entradas, "IMPORTÓ catálogo de conceptos del ERP", pideReemplazarCatalogo(formData));
    const otras = lectura.candidatas.filter((c) => c.hoja !== lectura.deteccion.hoja).map((c) => `«${c.hoja}» (${c.entradas})`);
    const avisos = [
      `Se leyó la hoja «${lectura.deteccion.hoja}» (encabezado en la fila ${lectura.deteccion.filaEncabezado}).${otras.length ? ` Otras hojas con conceptos: ${otras.join(", ")}.` : ""}`,
      ...lectura.avisos,
      ...(resultado.avisos ?? []),
    ];
    return { ...resultado, avisos };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("importarCatalogoConceptosErp", e) };
  }
}

/**
 * Edita a mano UN concepto: nombre, grupo, centro de costo y cuentas. El código y su dimensión no
 * cambian (son la llave con que se lee el archivo de nómina). Las cuentas que el concepto ya tenía
 * se guardan como están; las nuevas con cuenta Russell elegida se validan contra la cédula y las
 * nuevas sin ella se resuelven como en la carga masiva. Reescribe las filas del concepto en una
 * transacción y las deja con origen «manual».
 */
export async function editarConceptoNomina(input: EditarConceptoNominaInput): Promise<{ ok: boolean; message: string; avisos?: string[] }> {
  const permiso = await authorizePermiso("modulos_datos:editar");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const parsed = EditarConceptoNominaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos del concepto inválidos." };
  const d = parsed.data;
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: d.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const grupoElegido = d.grupo ? grupoConcepto(d.grupo)?.id ?? null : null;
  if (d.grupo && !grupoElegido) return { ok: false, message: "Grupo de cuenta contable no reconocido." };

  try {
    const enFirme = await bloqueoMemoriaConceptosNomina([d.clienteId]);
    if (enFirme) return { ok: false, message: enFirme };

    // La capa de la pestaña desde la que se edita: el catálogo cargado o lo asignado en el Consolidado.
    const llaveActual = {
      clienteId: d.clienteId,
      moduloCodigo: MODULO_CONCEPTOS_NOMINA,
      agruparPor: d.agruparPor,
      clasificador: d.codigo,
      agrupador: d.agrupadorActual,
      capa: d.capa,
    };
    const actuales = await prisma.consolidacionModuloCliente.findMany({
      where: llaveActual,
      select: { cuentaCliente: true, cuenta4: true, cuenta6: true, grupo: true, subcuentaPuc: true },
      orderBy: { id: "asc" },
    });
    if (actuales.length === 0) return { ok: false, message: "El concepto ya no existe. Recarga la página." };
    const cambiaCentro = d.agrupador !== d.agrupadorActual;
    if (cambiaCentro && (await prisma.consolidacionModuloCliente.count({ where: { ...llaveActual, agrupador: d.agrupador } })) > 0) {
      return {
        ok: false,
        message: `El concepto ${d.codigo} ya existe ${d.agrupador ? `en el centro «${d.agrupador}»` : "para todos los centros"}. Edita ese o elimínalo primero.`,
      };
    }

    const plan = planEdicionConcepto(actuales, d.cuentas);
    if (!plan.ok) return { ok: false, message: plan.message };

    const cliente = await prisma.client.findUnique({ where: { id: d.clienteId }, select: { name: true } });
    const nombreCliente = cliente?.name ?? `Cliente ${d.clienteId}`;
    const descripcion = d.descripcion || null;
    // El nombre sugiere el grupo; agrupado por nombre, la llave ES el nombre.
    const nombre = d.descripcion || (d.agruparPor === "concepto" ? d.codigo : "");
    type Fila = { grupo: string | null; subcuentaPuc: string | null; cuentaCliente: string; cuenta4: string; cuenta6: string };
    const filas: Fila[] = plan.conservadas.map((f) => ({
      grupo: grupoElegido ?? f.grupo,
      subcuentaPuc: f.subcuentaPuc,
      cuentaCliente: f.cuentaCliente,
      cuenta4: f.cuenta4,
      cuenta6: f.cuenta6,
    }));

    // Cuentas nuevas con cuenta Russell elegida: tienen que ser de la cédula de Nómina y del plan.
    const ctx = await contextoCedulaNomina();
    const automaticas: string[] = [];
    for (const c of plan.nuevas) {
      if (!c.russell) {
        automaticas.push(c.cuentaCliente);
        continue;
      }
      if (!ctx.delModulo(c.russell) || !ctx.codigosPlan.has(c.russell)) {
        return { ok: false, message: `La cuenta Russell ${c.russell} no es una cuenta de Nómina del plan estándar. Usa una de estas: ${ctx.listado}.` };
      }
      const base = c.cuentaCliente || c.russell;
      filas.push({
        grupo: grupoElegido ?? grupoSugerido(base, nombre),
        subcuentaPuc: subcuentaPucDe(base),
        cuentaCliente: c.cuentaCliente,
        cuenta4: c.russell.slice(0, 4),
        cuenta6: c.russell,
      });
    }

    // Cuentas nuevas en «automática»: la misma resolución que la carga masiva.
    let avisos: string[] = [];
    if (automaticas.length > 0) {
      const resuelto = await resolverEntradas([
        {
          fila: 0,
          codigo: d.codigo,
          concepto: nombre,
          grupo: grupoElegido,
          agrupador: d.agrupador,
          cuentas: automaticas,
          clienteId: d.clienteId,
          nombreCliente,
          hoja: "Edición",
        },
      ]);
      if (resuelto.problemas.length > 0) return { ok: false, message: resuelto.problemas[0].mensaje };
      avisos = resuelto.avisos;
      for (const f of resuelto.filas) {
        filas.push({ grupo: f.grupo, subcuentaPuc: f.subcuentaPuc, cuentaCliente: f.cuentaCliente, cuenta4: f.cuenta4, cuenta6: f.cuenta6 });
      }
    }

    const user = await getCurrentUser();
    const actor = user?.name ?? null;
    const data = sinFilasRepetidas(filas).map((f) => ({
      ...f,
      clienteId: d.clienteId,
      moduloCodigo: MODULO_CONCEPTOS_NOMINA,
      agruparPor: d.agruparPor,
      clasificador: d.codigo,
      agrupador: d.agrupador,
      descripcion,
      origen: "manual",
      capa: d.capa,
      actualizadoPor: actor,
    }));
    await prisma.$transaction(
      async (tx) => {
        await tx.consolidacionModuloCliente.deleteMany({ where: llaveActual });
        await tx.consolidacionModuloCliente.createMany({ data });
      },
      { maxWait: 5_000, timeout: TIMEOUT_ESCRITURA_MS },
    );

    await logAudit({
      user: actor ?? "Sistema",
      action: "EDITÓ concepto de nómina",
      entity: nombreCliente,
      detail:
        `${d.codigo}${d.agruparPor !== "codigo" ? ` (por ${d.agruparPor === "cuenta" ? "cuenta" : "nombre"})` : ""}` +
        ` · ${d.capa === CAPA_MANUAL ? "asignado en el Consolidado" : "catálogo"}` +
        (cambiaCentro ? ` · centro «${d.agrupadorActual || "todos"}» → «${d.agrupador || "todos"}»` : d.agrupador ? ` · ${d.agrupador}` : "") +
        ` · ${actuales.length} → ${data.length} cuenta(s)`,
      clientId: d.clienteId,
    });
    revalidatePath(PATH);
    revalidatePath(RUTA_MODULO);
    return { ok: true, message: "Concepto actualizado.", ...(avisos.length > 0 ? { avisos } : {}) };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("editarConceptoNomina", e) };
  }
}

/**
 * Borra en bloque los conceptos seleccionados en la tabla (cada uno por su llave exacta: cliente,
 * código, dimensión y centro), con todas sus cuentas. Exige alcance sobre CADA cliente y respeta
 * el bloqueo de las conciliaciones en firme; todo o nada, en una transacción.
 */
export async function eliminarConceptosNomina(input: {
  conceptos: { clienteId: number; codigo: string; agruparPor: string; agrupador: string; capa: string }[];
}): Promise<{ ok: boolean; message: string }> {
  const permiso = await authorizePermiso("modulos_datos:editar");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const parsed = EliminarConceptosNominaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Selección inválida." };
  // Una llave repetida en la selección cuenta una vez. Cada concepto se borra en SU capa (la pestaña).
  const porLlave = new Map(parsed.data.conceptos.map((c) => [`${c.clienteId}|${c.agruparPor}|${c.codigo}|${c.agrupador}|${c.capa}`, c]));
  const porCliente = new Map<number, (typeof parsed.data.conceptos)[number][]>();
  for (const c of porLlave.values()) porCliente.set(c.clienteId, [...(porCliente.get(c.clienteId) ?? []), c]);
  const clienteIds = [...porCliente.keys()];

  const sinAlcance = await clientesSinAlcance(clienteIds);
  if (sinAlcance.size > 0) {
    const nombres = await prisma.client.findMany({ where: { id: { in: [...sinAlcance] } }, select: { name: true } });
    return { ok: false, message: `No tienes permiso para configurar ${nombres.map((n) => `«${n.name}»`).join(", ") || "uno de los clientes"}. No se eliminó nada.` };
  }

  try {
    const enFirme = await bloqueoMemoriaConceptosNomina(clienteIds);
    if (enFirme) return { ok: false, message: enFirme };

    const borradas = new Map<number, number>();
    await prisma.$transaction(
      async (tx) => {
        for (const [clienteId, conceptos] of porCliente) {
          for (let i = 0; i < conceptos.length; i += CLAVES_POR_BORRADO) {
            const { count } = await tx.consolidacionModuloCliente.deleteMany({
              where: {
                clienteId,
                moduloCodigo: MODULO_CONCEPTOS_NOMINA,
                OR: conceptos.slice(i, i + CLAVES_POR_BORRADO).map((c) => ({ agruparPor: c.agruparPor, clasificador: c.codigo, agrupador: c.agrupador, capa: c.capa })),
              },
            });
            borradas.set(clienteId, (borradas.get(clienteId) ?? 0) + count);
          }
        }
      },
      { maxWait: 5_000, timeout: TIMEOUT_ESCRITURA_MS },
    );
    const totalCuentas = [...borradas.values()].reduce((s, n) => s + n, 0);
    if (totalCuentas === 0) return { ok: false, message: "Los conceptos seleccionados ya no existen. Recarga la página." };

    const [user, clientes] = await Promise.all([
      getCurrentUser(),
      prisma.client.findMany({ where: { id: { in: clienteIds } }, select: { id: true, name: true } }),
    ]);
    const nombre = new Map(clientes.map((c) => [c.id, c.name]));
    // Una entrada por cliente: misma acción que la papelera, para que el reporte de uso la cuente igual.
    for (const [clienteId, conceptos] of porCliente) {
      const codigos = conceptos.map((c) => `${c.codigo}${c.agrupador ? ` (${c.agrupador})` : ""}${c.capa === CAPA_MANUAL ? " [manual]" : " [catálogo]"}`);
      await logAudit({
        user: user?.name ?? "Sistema",
        action: "ELIMINÓ concepto de nómina",
        entity: nombre.get(clienteId) ?? `Cliente ${clienteId}`,
        detail: `En bloque: ${conceptos.length} concepto(s) · ${borradas.get(clienteId) ?? 0} cuenta(s) · ${codigos.slice(0, 20).join(", ")}${codigos.length > 20 ? "…" : ""}`,
        clientId: clienteId,
      });
    }

    revalidatePath(PATH);
    revalidatePath(RUTA_MODULO);
    const conceptos = porLlave.size;
    return { ok: true, message: `${conceptos} concepto(s) eliminado(s), con ${totalCuentas} cuenta(s).` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarConceptosNomina", e) };
  }
}

/** Borra un concepto (todas sus cuentas) de un cliente, en la capa de la pestaña desde la que se pide. */
export async function eliminarConceptoNomina(input: {
  clienteId: number;
  codigo: string;
  /** Si viene, borra solo ese centro/clase; si no, todos. */
  agrupador?: string | null;
  /** Dimensión de la llave (`agrupar_por`): el código, el nombre o la cuenta. Ausente = código. */
  agruparPor?: string | null;
  /** Capa de la memoria: el catálogo cargado o lo asignado en el Consolidado. */
  capa: CapaMemoria;
}): Promise<{ ok: boolean; message: string }> {
  const authz = await authorizePermiso("modulos_datos:editar", { clientId: input.clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  const codigo = String(input.codigo ?? "").trim();
  if (!codigo) return { ok: false, message: "Indica el código del concepto." };
  const agrupador = input.agrupador == null ? null : String(input.agrupador).trim();
  if (input.agruparPor != null && !esAgruparPor(input.agruparPor)) return { ok: false, message: "Concepto inválido." };
  if (!esCapaMemoria(input.capa)) return { ok: false, message: "Concepto inválido." };
  const agruparPor = input.agruparPor ?? "codigo";

  try {
    const enFirme = await bloqueoMemoriaConceptosNomina([input.clienteId]);
    if (enFirme) return { ok: false, message: enFirme };
    const { count } = await prisma.consolidacionModuloCliente.deleteMany({
      where: { clienteId: input.clienteId, moduloCodigo: MODULO_CONCEPTOS_NOMINA, agruparPor, clasificador: codigo, capa: input.capa, ...(agrupador == null ? {} : { agrupador }) },
    });
    if (count === 0) return { ok: false, message: "El concepto ya no existe." };

    const [user, cliente] = await Promise.all([
      getCurrentUser(),
      prisma.client.findUnique({ where: { id: input.clienteId }, select: { name: true } }),
    ]);
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ELIMINÓ concepto de nómina",
      entity: cliente?.name ?? `Cliente ${input.clienteId}`,
      detail: `${codigo}${agruparPor !== "codigo" ? ` (por ${agruparPor === "cuenta" ? "cuenta" : "nombre"})` : ""}${agrupador ? ` · ${agrupador}` : ""} · ${input.capa === CAPA_MANUAL ? "asignado en el Consolidado" : "catálogo"} · ${count} cuenta(s)`,
      clientId: input.clienteId,
    });

    revalidatePath(PATH);
    revalidatePath(RUTA_MODULO);
    return { ok: true, message: "Concepto eliminado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarConceptoNomina", e) };
  }
}
