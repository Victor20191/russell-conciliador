"use server";

import * as z from "zod";
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { ClientSchema, ClientOperativoSchema, ClientResponsablesSchema, type ActionState } from "@/lib/definitions";
import { parseId } from "@/lib/ids";
import { nextClientCode } from "@/lib/client-code";
import { authorizePermiso } from "@/lib/rbac";
import { ROL_POR_FUNCION, ROL_SOCIO } from "@/lib/rbac/jerarquia";
import { mensajeErrorBD } from "@/lib/errores";
import { claveNit } from "@/lib/nit";
import { motivoNoEliminarCliente } from "@/lib/cliente-eliminacion";
import { motivoClienteFueraDeCartera } from "@/lib/cliente-cartera-creacion";
import { PROCESOS_ERP, campoErpProceso, esCodigoProcesoErp, type CodigoProcesoErp } from "@/lib/erp-procesos";
import { validarPeriodicidad } from "@/lib/impuestos/periodicidad";
import { DIAS_ALERTA_VENCIMIENTO_DEFECTO } from "@/lib/modulos/cartera/dias-alerta-vencimiento";

const PATH = "/config/clientes";

function parseModuleIds(formData: FormData): { ok: true; moduleIds: number[] } | { ok: false } {
  const parsedModuleIds = formData.getAll("moduleIds").map(parseId);
  if (parsedModuleIds.some((id) => id == null)) return { ok: false };
  return {
    ok: true,
    moduleIds: [...new Set(parsedModuleIds.filter((id): id is number => id != null))],
  };
}

async function moduleIdsExist(moduleIds: number[]): Promise<boolean> {
  if (moduleIds.length === 0) return true;
  const existingModules = await prisma.module.findMany({
    where: { id: { in: moduleIds } },
    select: { id: true },
  });
  return existingModules.length === moduleIds.length;
}

/** Formatos DIAN (IVA F-300, Retención F-350, ICA F-CHIP…) que el cliente
 *  activa en la sección "Módulos del cliente". Lista vacía = DIAN desactivado. */
function parseDianFormIds(formData: FormData): { ok: true; dianFormIds: number[] } | { ok: false } {
  const parsed = formData.getAll("dianFormIds").map(parseId);
  if (parsed.some((id) => id == null)) return { ok: false };
  return {
    ok: true,
    dianFormIds: [...new Set(parsed.filter((id): id is number => id != null))],
  };
}

async function dianFormIdsExist(dianFormIds: number[]): Promise<boolean> {
  if (dianFormIds.length === 0) return true;
  const existing = await prisma.dianForm.findMany({
    where: { id: { in: dianFormIds } },
    select: { id: true },
  });
  return existing.length === dianFormIds.length;
}

/**
 * Periodicidad de cada formato DIAN marcado (`dianPeriodicidad_<id>`), validada contra las
 * opciones del formulario (Retención en la fuente, IVA). Vacía = la del formulario. Un formato
 * sin opciones (ICA) no la lleva.
 */
async function parsePeriodicidadesDian(
  formData: FormData,
  dianFormIds: number[],
): Promise<{ ok: true; periodicidades: Map<number, string | null>; resumen: string } | { ok: false; message: string }> {
  const periodicidades = new Map<number, string | null>();
  if (dianFormIds.length === 0) return { ok: true, periodicidades, resumen: "" };
  const formularios = await prisma.dianForm.findMany({ where: { id: { in: dianFormIds } }, select: { id: true, key: true } });
  const partes: string[] = [];
  for (const f of formularios) {
    const valor = formData.get(`dianPeriodicidad_${f.id}`);
    const validada = validarPeriodicidad(f.key, typeof valor === "string" ? valor : null);
    if (!validada.ok) return { ok: false, message: validada.message };
    periodicidades.set(f.id, validada.periodicidad);
    if (validada.periodicidad) partes.push(`${f.key} ${validada.periodicidad}`);
  }
  return { ok: true, periodicidades, resumen: partes.length ? ` · periodicidad: ${partes.join(", ")}` : "" };
}

/** Aplicativos elegidos para un campo de la ficha (lista vacía = pendiente). */
type ErpProcesoFormulario = { codigo: CodigoProcesoErp; erpIds: number[] };
type ErpProcesoPersistible = ErpProcesoFormulario & { processId: number };
/** Aplicativos que el cliente ya tiene en cada campo. */
type ErpsExistentes = Map<CodigoProcesoErp, Set<number>>;

/** Compatibilidad con consumidores anteriores al formulario por proceso. */
async function erpValido(erpId: number): Promise<boolean> {
  const erp = await prisma.erp.findUnique({
    where: { id: erpId },
    select: { active: true },
  });
  return erp?.active === true;
}

/**
 * Los cuatro campos de aplicativo de la ficha: cada uno llega como varios `erpProceso_<COD>`
 * (uno por aplicativo elegido). Ninguno es obligatorio: sin aplicativos el campo queda pendiente.
 */
function parseErpsPorProceso(
  formData: FormData,
): { ok: true; asignaciones: ErpProcesoFormulario[] } | { ok: false; errors: Record<string, string[]> } {
  const asignaciones: ErpProcesoFormulario[] = [];
  const errors: Record<string, string[]> = {};
  for (const proceso of PROCESOS_ERP) {
    const campo = campoErpProceso(proceso.codigo);
    const ids = formData.getAll(campo).filter((valor) => String(valor).trim() !== "").map(parseId);
    if (ids.some((id) => id == null)) {
      errors[campo] = [`Selecciona aplicativos válidos para ${proceso.nombre}.`];
      continue;
    }
    asignaciones.push({ codigo: proceso.codigo, erpIds: [...new Set(ids as number[])] });
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, asignaciones };
}

async function validarErpsPorProceso(
  asignaciones: ErpProcesoFormulario[],
  opciones?: {
    existentes?: ErpsExistentes;
    erpLegado?: number | null;
  },
): Promise<
  | { ok: true; asignaciones: ErpProcesoPersistible[] }
  | { ok: false; message: string }
> {
  const erpIds = [...new Set(asignaciones.flatMap((item) => item.erpIds))];
  const [procesos, erps] = await Promise.all([
    prisma.erpProcess.findMany({
      where: { active: true, code: { in: asignaciones.map((item) => item.codigo) } },
      select: { id: true, code: true },
    }),
    erpIds.length > 0
      ? prisma.erp.findMany({
          where: { id: { in: erpIds } },
          select: { id: true, active: true },
        })
      : Promise.resolve([]),
  ]);

  const procesoPorCodigo = new Map(procesos.map((item) => [item.code, item.id]));
  if (asignaciones.some((item) => !procesoPorCodigo.has(item.codigo))) {
    return { ok: false, message: "Uno de los procesos ERP seleccionados no existe o está inactivo." };
  }

  const erpPorId = new Map(erps.map((item) => [item.id, item]));
  for (const asignacion of asignaciones) {
    for (const erpId of asignacion.erpIds) {
      const erp = erpPorId.get(erpId);
      if (!erp) return { ok: false, message: "Selecciona aplicativos válidos." };
      if (erp.active) continue;

      // Un aplicativo inactivado en el catálogo puede conservarse donde ya estaba, pero no
      // asignarse por primera vez ni trasladarse a otro campo.
      const yaEstaba = opciones?.existentes?.get(asignacion.codigo)?.has(erpId) === true;
      const heredadoLegado = asignacion.codigo === "CONT"
        && !opciones?.existentes?.has(asignacion.codigo)
        && opciones?.erpLegado === erpId;
      if (!yaEstaba && !heredadoLegado) {
        return { ok: false, message: "No puedes asignar un aplicativo inactivo." };
      }
    }
  }

  return {
    ok: true,
    asignaciones: asignaciones.map((item) => ({
      ...item,
      processId: procesoPorCodigo.get(item.codigo)!,
    })),
  };
}

/** Sector del catálogo maestro: debe existir y estar activo. */
async function sectorValido(sectorId: number): Promise<boolean> {
  const sector = await prisma.sector.findUnique({ where: { id: sectorId }, select: { active: true } });
  return sector?.active === true;
}

async function clienteConMismoNit(
  nit: string,
  excluirId?: number,
): Promise<{ id: number; code: string; name: string; nit: string } | null> {
  const nitNormalizado = claveNit(nit);
  if (!nitNormalizado) return null;

  const rows = excluirId
    ? await prisma.$queryRaw<{ id: number; code: string; name: string; nit: string }[]>`
        SELECT id, codigo AS code, nombre AS name, nit
        FROM clientes
        WHERE regexp_replace(nit, '[^0-9]', '', 'g') = ${nitNormalizado}
          AND id <> ${excluirId}
        LIMIT 1
      `
    : await prisma.$queryRaw<{ id: number; code: string; name: string; nit: string }[]>`
        SELECT id, codigo AS code, nombre AS name, nit
        FROM clientes
        WHERE regexp_replace(nit, '[^0-9]', '', 'g') = ${nitNormalizado}
        LIMIT 1
      `;

  return rows[0] ?? null;
}

function errorNitDuplicado(cliente: { code: string; name: string }): ActionState {
  return {
    ok: false,
    errors: {
      nit: [`Ya existe un cliente con este NIT (${cliente.code} - ${cliente.name}).`],
    },
  };
}

type Responsables = { gerenteId: number; seniorId: number; staffIds: number[] };
type ResponsablesValidados =
  | { ok: true; nombres: { gerente: string; senior: string; staffs: string[] } }
  | { ok: false; message: string };

/**
 * Valida los responsables del cliente: existen, están activos, tienen el rol
 * exacto de su función y respetan la jerarquía organizacional (el senior
 * reporta al gerente y CADA staff reporta al senior). Admite uno o varios
 * staff; el senior y el gerente son uno cada uno.
 */
async function validarResponsables({
  gerenteId,
  seniorId,
  staffIds,
}: Responsables): Promise<ResponsablesValidados> {
  const ids = [gerenteId, seniorId, ...staffIds];
  if (new Set(ids).size !== ids.length) {
    return { ok: false, message: "Los responsables deben ser personas distintas." };
  }

  const usuarios = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, role: true, active: true },
  });
  const porId = new Map(usuarios.map((u) => [u.id, u]));

  // Gerente y senior: uno cada uno, con su rol exacto.
  const unico: { funcion: "gerente" | "senior"; id: number }[] = [
    { funcion: "gerente", id: gerenteId },
    { funcion: "senior", id: seniorId },
  ];
  const nombres = { gerente: "", senior: "", staffs: [] as string[] };
  for (const { funcion, id } of unico) {
    const u = porId.get(id);
    const rolEsperado = ROL_POR_FUNCION[funcion];
    if (!u || !u.active || u.role !== rolEsperado) {
      return {
        ok: false,
        message: `El ${funcion} seleccionado no es un ${rolEsperado} activo.`,
      };
    }
    nombres[funcion] = u.name;
  }

  // Staff: uno o varios, todos con rol Staff activo.
  for (const staffId of staffIds) {
    const u = porId.get(staffId);
    if (!u || !u.active || u.role !== ROL_POR_FUNCION.staff) {
      return { ok: false, message: "Uno de los staff seleccionados no es un Staff activo." };
    }
    nombres.staffs.push(u.name);
  }

  // Jerarquía: el senior reporta al gerente y cada staff reporta al senior.
  const [seniorDelGerente, staffsDelSenior] = await Promise.all([
    prisma.userHierarchy.findFirst({
      where: { superiorId: gerenteId, subordinateId: seniorId },
      select: { id: true },
    }),
    prisma.userHierarchy.findMany({
      where: { superiorId: seniorId, subordinateId: { in: staffIds } },
      select: { subordinateId: true },
    }),
  ]);
  if (!seniorDelGerente) {
    return { ok: false, message: "El senior no reporta al gerente seleccionado." };
  }
  if (staffsDelSenior.length !== staffIds.length) {
    return { ok: false, message: "Uno de los staff no reporta al senior seleccionado." };
  }

  return { ok: true, nombres };
}

/**
 * Valida el socio responsable (campo informativo del cliente): debe existir,
 * estar activo y tener exactamente el rol Socio. NO crea asignación ni otorga
 * alcance de lectura — el Socio sigue derivando su acceso por jerarquía.
 */
async function validarSocio(
  socioId: number,
): Promise<{ ok: true; nombre: string } | { ok: false; message: string }> {
  const u = await prisma.user.findUnique({
    where: { id: socioId },
    select: { name: true, role: true, active: true },
  });
  if (!u || !u.active || u.role !== ROL_SOCIO) {
    return { ok: false, message: "El socio seleccionado no es un Socio activo." };
  }
  return { ok: true, nombre: u.name };
}

function parseResponsables(formData: FormData) {
  return ClientResponsablesSchema.safeParse({
    gerenteId: formData.get("gerenteId"),
    seniorId: formData.get("seniorId"),
    staffIds: formData.getAll("staffIds").filter((v) => v !== ""),
  });
}

/** Filas de asignación para el cliente: cada staff y el senior escriben (el senior hace todo
 *  lo del staff desde el 19/Oct/2026, además de revisar); el gerente solo consulta (lectura). */
function filasResponsables({
  gerenteId,
  seniorId,
  staffIds,
}: Responsables): { userId: number; role: string; writeScope: boolean }[] {
  return [
    ...staffIds.map((userId) => ({ userId, role: "staff", writeScope: true })),
    { userId: seniorId, role: "senior", writeScope: true },
    { userId: gerenteId, role: "gerente", writeScope: false },
  ];
}

export async function createClient(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("clientes:crear");
  if (!authz.ok) return { ok: false, message: authz.message };

  try {
    // El código se asigna automáticamente en el servidor (autoridad), por lo que
    // se ignora cualquier valor enviado desde el formulario.
    const existing = await prisma.client.findMany({ select: { code: true } });
    const code = nextClientCode(existing.map((c) => c.code));

    const syncErpsPorProceso = formData.get("syncErpsPorProceso") === "1";
    const erpsProceso = syncErpsPorProceso ? parseErpsPorProceso(formData) : null;
    if (erpsProceso && !erpsProceso.ok) return { ok: false, errors: erpsProceso.errors };
    // El ERP «único» legado del cliente es el primero de Contabilidad.
    const erpContable = erpsProceso?.asignaciones.find((item) => item.codigo === "CONT")?.erpIds[0] ?? null;

    const parsed = ClientSchema.safeParse({
      code,
      name: formData.get("name"),
      nit: formData.get("nit"),
      tipo: formData.get("tipo"),
      erpId: syncErpsPorProceso ? erpContable : formData.get("erpId"),
      sectorId: formData.get("sectorId"),
      regimenSimple: formData.get("regimenSimple"),
      diasAlertaVencimiento: formData.get("diasAlertaVencimiento"),
      socioId: formData.get("socioId"),
    });
    if (!parsed.success) {
      return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
    }
    const { socioId, ...data } = parsed.data;

    const duplicado = await clienteConMismoNit(data.nit);
    if (duplicado) return errorNitDuplicado(duplicado);

    const erpsValidados = erpsProceso
      ? await validarErpsPorProceso(erpsProceso.asignaciones)
      : null;
    if (erpsValidados && !erpsValidados.ok) return { ok: false, message: erpsValidados.message };
    if (!syncErpsPorProceso && data.erpId != null && !(await erpValido(data.erpId))) {
      return { ok: false, message: "Selecciona un ERP válido." };
    }
    if (data.sectorId != null && !(await sectorValido(data.sectorId))) {
      return { ok: false, message: "Selecciona un sector válido." };
    }

    const responsables = parseResponsables(formData);
    if (!responsables.success) {
      return { ok: false, errors: z.flattenError(responsables.error).fieldErrors };
    }
    const validados = await validarResponsables(responsables.data);
    if (!validados.ok) return { ok: false, message: validados.message };
    // Quien crea el cliente tiene que quedar con él en su cartera (los administradores, siempre).
    const gerentesDelSocio =
      authz.role === ROL_SOCIO
        ? new Set(
            (await prisma.userHierarchy.findMany({ where: { superiorId: authz.userId }, select: { subordinateId: true } })).map(
              (a) => a.subordinateId,
            ),
          )
        : new Set<number>();
    const fueraDeCartera = motivoClienteFueraDeCartera({ id: authz.userId, rol: authz.role }, responsables.data, gerentesDelSocio);
    if (fueraDeCartera) return { ok: false, message: fueraDeCartera };

    const socio = await validarSocio(socioId);
    if (!socio.ok) return { ok: false, message: socio.message };

    // Parametrizar módulos/DIAN al crear exige el mismo permiso de configuración
    // que al editar (defensa en profundidad): el formulario de creación incluye
    // la sección "Módulos del cliente".
    const configAuthz = await authorizePermiso("clientes:configurar");
    if (!configAuthz.ok) return { ok: false, message: configAuthz.message };

    const modulesResult = parseModuleIds(formData);
    if (!modulesResult.ok) {
      return { ok: false, message: "Selecciona módulos válidos." };
    }
    const moduleIds = modulesResult.moduleIds;
    if (!(await moduleIdsExist(moduleIds))) {
      return { ok: false, message: "Selecciona módulos válidos." };
    }

    const dianResult = parseDianFormIds(formData);
    if (!dianResult.ok) {
      return { ok: false, message: "Selecciona formatos DIAN válidos." };
    }
    const dianFormIds = dianResult.dianFormIds;
    if (!(await dianFormIdsExist(dianFormIds))) {
      return { ok: false, message: "Selecciona formatos DIAN válidos." };
    }
    const periodicidadesDian = await parsePeriodicidadesDian(formData, dianFormIds);
    if (!periodicidadesDian.ok) return { ok: false, message: periodicidadesDian.message };

    await prisma.$transaction(async (tx) => {
      const cliente = await tx.client.create({
        data: {
          ...data,
          socioId,
          modules: moduleIds.length
            ? {
                create: moduleIds.map((moduleId) => ({
                  moduleId,
                  status: "pending",
                })),
              }
            : undefined,
          dianForms: dianFormIds.length
            ? { create: dianFormIds.map((formId) => ({ formId, periodicidad: periodicidadesDian.periodicidades.get(formId) ?? null })) }
            : undefined,
        },
      });
      if (erpsValidados?.ok) {
        await tx.clientErpProcess.createMany({
          data: erpsValidados.asignaciones.flatMap((asignacion) =>
            asignacion.erpIds.map((erpId) => ({
              clientId: cliente.id,
              processId: asignacion.processId,
              erpId,
              status: "confirmado",
              source: "manual",
            })),
          ),
        });
      }
      await tx.clientAssignment.createMany({
        data: filasResponsables(responsables.data).map((r) => ({
          clientId: cliente.id,
          userId: r.userId,
          role: r.role,
          readScope: true,
          writeScope: r.writeScope,
          assignedById: authz.userId,
        })),
      });
    });

    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CREÓ CLIENTE",
      entity: data.code,
      detail: `${data.name} · ${data.nit} · tipo ${data.tipo} · Régimen Simple: ${data.regimenSimple ? "Sí" : "No"} · alerta de vencimiento: ${data.diasAlertaVencimiento ?? DIAS_ALERTA_VENCIMIENTO_DEFECTO} días · socio ${socio.nombre} · staff ${validados.nombres.staffs.join(", ")} / senior ${validados.nombres.senior} / gerente ${validados.nombres.gerente}${dianFormIds.length ? ` · formatos DIAN: ${dianFormIds.length}${periodicidadesDian.resumen}` : ""}`,
    });
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("createClient", e) };
  }
}

export async function updateClient(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const authz = await authorizePermiso("clientes:editar");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = parseId(formData.get("id"));
  if (!id) return { ok: false, message: "Cliente inexistente." };

  // Alcance por cartera: solo se editan los clientes donde se es responsable (modo
  // "lectura" = membresía: staff, senior y gerente asignados y el socio de ese gerente);
  // Admin/Superadmin tienen alcance global.
  const alcance = await authorizePermiso("clientes:editar", { clientId: id, modo: "lectura" });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  // Dos niveles (19/Oct/2026): `clientes:editar` guarda los datos OPERATIVOS (aplicativos,
  // sector, módulos y formatos DIAN); la ficha COMPLETA (nombre, NIT, tipo, socio y
  // responsables) exige además `clientes:configurar` sobre el cliente (Gerente/Socio en su
  // cartera y administradores). Sin ella esos campos se conservan como están, aunque el
  // formulario los envíe.
  const fichaCompleta = (await authorizePermiso("clientes:configurar", { clientId: id })).ok;

  try {
    const current = await prisma.client.findUnique({
      where: { id },
      include: {
        erpsPorProceso: {
          select: {
            processId: true,
            erpId: true,
            status: true,
            source: true,
            process: { select: { code: true } },
          },
        },
      },
    });
    if (!current) return { ok: false, message: "Cliente inexistente." };

    // El código no se edita: se conserva el ya asignado al cliente.
    const syncErpsPorProceso = formData.get("syncErpsPorProceso") === "1";
    const erpsProceso = syncErpsPorProceso ? parseErpsPorProceso(formData) : null;
    if (erpsProceso && !erpsProceso.ok) return { ok: false, errors: erpsProceso.errors };
    const erpContable = erpsProceso?.asignaciones.find((item) => item.codigo === "CONT")?.erpIds[0] ?? null;
    const erpFormulario = syncErpsPorProceso ? erpContable : formData.get("erpId");

    const operativos = ClientOperativoSchema.safeParse({
      erpId: erpFormulario,
      sectorId: formData.get("sectorId"),
      regimenSimple: formData.get("regimenSimple"),
      diasAlertaVencimiento: formData.get("diasAlertaVencimiento"),
    });
    if (!operativos.success) {
      return { ok: false, errors: z.flattenError(operativos.error).fieldErrors };
    }
    // Sin el campo en el formulario, el Régimen Simple y los días de alerta se conservan como están.
    const { erpId, sectorId, regimenSimple, diasAlertaVencimiento } = operativos.data;
    const cambioRegimen = regimenSimple !== undefined && regimenSimple !== current.regimenSimple;
    const cambioDias = diasAlertaVencimiento !== undefined && diasAlertaVencimiento !== current.diasAlertaVencimiento;

    let ficha: { name: string; nit: string; tipo: "A" | "B" | "C"; socioId: number } | null = null;
    if (fichaCompleta) {
      const parsed = ClientSchema.safeParse({
        code: current.code,
        name: formData.get("name"),
        nit: formData.get("nit"),
        tipo: formData.get("tipo"),
        erpId: erpFormulario,
        sectorId: formData.get("sectorId"),
        socioId: formData.get("socioId"),
      });
      if (!parsed.success) {
        return { ok: false, errors: z.flattenError(parsed.error).fieldErrors };
      }
      const { name, nit, tipo, socioId } = parsed.data;
      ficha = { name, nit, tipo, socioId };

      const duplicado = await clienteConMismoNit(nit, id);
      if (duplicado) return errorNitDuplicado(duplicado);
    }

    const existentes: ErpsExistentes = new Map();
    for (const asignacion of current.erpsPorProceso) {
      const codigo = asignacion.process.code;
      if (!esCodigoProcesoErp(codigo)) continue;
      const ids = existentes.get(codigo) ?? new Set<number>();
      ids.add(asignacion.erpId);
      existentes.set(codigo, ids);
    }
    const erpsValidados = erpsProceso
      ? await validarErpsPorProceso(erpsProceso.asignaciones, {
          existentes,
          erpLegado: current.erpId,
        })
      : null;
    if (erpsValidados && !erpsValidados.ok) return { ok: false, message: erpsValidados.message };
    if (!syncErpsPorProceso && erpId != null && !(await erpValido(erpId))) {
      return { ok: false, message: "Selecciona un ERP válido." };
    }
    if (sectorId != null && !(await sectorValido(sectorId))) {
      return { ok: false, message: "Selecciona un sector válido." };
    }

    let responsablesFicha: { filas: ReturnType<typeof filasResponsables>; nombres: { gerente: string; senior: string; staffs: string[] }; socio: string } | null = null;
    if (ficha) {
      const responsables = parseResponsables(formData);
      if (!responsables.success) {
        return { ok: false, errors: z.flattenError(responsables.error).fieldErrors };
      }
      const validados = await validarResponsables(responsables.data);
      if (!validados.ok) return { ok: false, message: validados.message };

      const socio = await validarSocio(ficha.socioId);
      if (!socio.ok) return { ok: false, message: socio.message };
      responsablesFicha = { filas: filasResponsables(responsables.data), nombres: validados.nombres, socio: socio.nombre };
    }

    const shouldSyncModules = formData.get("syncModules") === "1";
    let moduleIds: number[] | null = null;
    let dianFormIds: number[] | null = null;
    let periodicidadesDian: Map<number, string | null> = new Map();
    let resumenPeriodicidad = "";
    if (shouldSyncModules) {
      const modulesResult = parseModuleIds(formData);
      if (!modulesResult.ok) {
        return { ok: false, message: "Selecciona módulos válidos." };
      }
      moduleIds = modulesResult.moduleIds;
      if (!(await moduleIdsExist(moduleIds))) {
        return { ok: false, message: "Selecciona módulos válidos." };
      }

      const dianResult = parseDianFormIds(formData);
      if (!dianResult.ok) {
        return { ok: false, message: "Selecciona formatos DIAN válidos." };
      }
      dianFormIds = dianResult.dianFormIds;
      if (!(await dianFormIdsExist(dianFormIds))) {
        return { ok: false, message: "Selecciona formatos DIAN válidos." };
      }
      const periodicidades = await parsePeriodicidadesDian(formData, dianFormIds);
      if (!periodicidades.ok) return { ok: false, message: periodicidades.message };
      periodicidadesDian = periodicidades.periodicidades;
      resumenPeriodicidad = periodicidades.resumen;
    }

    await prisma.$transaction(async (tx) => {
      // erpId/sectorId con `?? null` para poder DEJARLOS vacíos (opcionales):
      // undefined no actualizaría la columna; null la limpia explícitamente.
      await tx.client.update({
        where: { id },
        data: { ...(ficha ?? {}), erpId: erpId ?? null, sectorId: sectorId ?? null, ...(regimenSimple !== undefined ? { regimenSimple } : {}), ...(diasAlertaVencimiento !== undefined ? { diasAlertaVencimiento } : {}) },
      });

      if (erpsValidados?.ok) {
        // Por campo: se retiran los aplicativos que ya no están y se agregan los nuevos; los que
        // siguen conservan su estado y su origen (heredado, importación, carga…).
        for (const asignacion of erpsValidados.asignaciones) {
          await tx.clientErpProcess.deleteMany({
            where: { clientId: id, processId: asignacion.processId, erpId: { notIn: asignacion.erpIds } },
          });
          const previos = existentes.get(asignacion.codigo) ?? new Set<number>();
          const nuevos = asignacion.erpIds.filter((erpId) => !previos.has(erpId));
          if (nuevos.length > 0) {
            await tx.clientErpProcess.createMany({
              data: nuevos.map((erpId) => ({ clientId: id, processId: asignacion.processId, erpId, status: "confirmado", source: "manual" })),
              skipDuplicates: true,
            });
          }
        }
      }

      // Sincroniza los responsables conservando la vigencia de los que siguen:
      // el upsert por (cliente, función, usuario) reactiva o crea cada
      // responsable actual, y el deleteMany retira las filas que ya no
      // corresponden (gerente/senior reemplazados o staff removidos).
      // Sin la ficha completa no se tocan.
      if (responsablesFicha) {
        const filas = responsablesFicha.filas;
        for (const r of filas) {
          await tx.clientAssignment.upsert({
            where: {
              clientId_role_userId: { clientId: id, role: r.role, userId: r.userId },
            },
            create: {
              clientId: id,
              userId: r.userId,
              role: r.role,
              readScope: true,
              writeScope: r.writeScope,
              assignedById: authz.userId,
            },
            update: { active: true, writeScope: r.writeScope, assignedById: authz.userId },
          });
        }
        await tx.clientAssignment.deleteMany({
          where: {
            clientId: id,
            NOT: { OR: filas.map((r) => ({ role: r.role, userId: r.userId })) },
          },
        });
      }

      if (moduleIds == null) return;

      await tx.clientModule.deleteMany({
        where: {
          clientId: id,
          ...(moduleIds.length > 0 ? { moduleId: { notIn: moduleIds } } : {}),
        },
      });
      for (const moduleId of moduleIds) {
        await tx.clientModule.upsert({
          where: { clientId_moduleId: { clientId: id, moduleId } },
          create: { clientId: id, moduleId, status: "pending" },
          update: {},
        });
      }

      // Formatos DIAN: viven en la misma sección "Módulos del cliente" y se
      // sincronizan con el mismo flag. Se retiran los deseleccionados y se
      // crean los nuevos, conservando los que siguen activos.
      if (dianFormIds == null) return;
      await tx.clientDianForm.deleteMany({
        where: {
          clientId: id,
          ...(dianFormIds.length > 0 ? { formId: { notIn: dianFormIds } } : {}),
        },
      });
      // Los que siguen activos conservan su fila y actualizan su periodicidad.
      for (const formId of dianFormIds) {
        const periodicidad = periodicidadesDian.get(formId) ?? null;
        await tx.clientDianForm.upsert({
          where: { clientId_formId: { clientId: id, formId } },
          create: { clientId: id, formId, periodicidad },
          update: { periodicidad },
        });
      }
    });

    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ACTUALIZÓ CLIENTE",
      entity: current.code,
      detail: `${ficha && responsablesFicha
        ? `${ficha.name} · ${ficha.nit} · tipo ${ficha.tipo} · socio ${responsablesFicha.socio} · staff ${responsablesFicha.nombres.staffs.join(", ")} / senior ${responsablesFicha.nombres.senior} / gerente ${responsablesFicha.nombres.gerente}`
        : `${current.name} · solo datos operativos`}${cambioRegimen ? ` · Régimen Simple: ${current.regimenSimple ? "Sí" : "No"} → ${regimenSimple ? "Sí" : "No"}` : ""}${cambioDias ? ` · alerta de vencimiento: ${current.diasAlertaVencimiento} → ${diasAlertaVencimiento} días` : ""}${erpsValidados?.ok ? ` · aplicativos: ${erpsValidados.asignaciones.map((a) => `${a.codigo} ${a.erpIds.length}`).join(", ")}` : ""}${moduleIds != null ? ` · módulos asignados: ${moduleIds.length}` : ""}${dianFormIds != null ? ` · formatos DIAN: ${dianFormIds.length}${resumenPeriodicidad}` : ""}`,
    });
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("updateClient", e) };
  }
}

export async function deleteClient(formData: FormData): Promise<ActionState> {
  // Eliminar un cliente es solo de los administradores (19/Oct/2026): borra también sus
  // responsables y no tiene vuelta atrás desde la pantalla.
  const authz = await authorizePermiso("clientes:eliminar");
  if (!authz.ok) return { ok: false, message: authz.message };
  const id = parseId(formData.get("id"));
  if (!id) return { ok: false, message: "Cliente inexistente." };
  const alcance = await authorizePermiso("clientes:eliminar", { clientId: id });
  if (!alcance.ok) return { ok: false, message: alcance.message };
  try {
    // Un cliente con balances, cargues o borradores no se elimina: esas filas lo referencian por
    // una FK suave y quedarían huérfanas. Se cuentan dentro de la transacción que lo borra.
    const motivo = await prisma.$transaction(async (tx) => {
      const [balances, borradoresBalance, cargues, borradoresModulo, archivosModulo, conciliaciones] = await Promise.all([
        tx.balancePruebaEncabezado.count({ where: { clienteId: id } }),
        tx.balanceImportacionLote.count({ where: { clienteId: id } }),
        tx.moduloDatoEncabezado.count({ where: { clienteId: id } }),
        tx.moduloImportacionLote.count({ where: { clienteId: id } }),
        tx.archivoOriginalModulo.count({ where: { clienteId: id } }),
        tx.conciliacionModuloCierre.count({ where: { clienteId: id } }),
      ]);
      const bloqueo = motivoNoEliminarCliente({ balances, borradoresBalance, cargues, borradoresModulo, archivosModulo, conciliaciones });
      if (bloqueo) return bloqueo;
      // Las asignaciones de responsables son FK suaves: se limpian a mano
      // en la misma transacción para no dejar filas huérfanas.
      await tx.clientAssignment.deleteMany({ where: { clientId: id } });
      await tx.client.delete({ where: { id } });
      return null;
    });
    if (motivo) return { ok: false, message: motivo };
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "ELIMINÓ CLIENTE",
      entity: String(id),
      detail: "Cliente, responsables y parametrizaciones",
    });
    revalidatePath(PATH);
    return { ok: true, message: "Cliente eliminado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("deleteClient", e) };
  }
}

export async function setClientModuleStatus(formData: FormData): Promise<ActionState> {
  const authz = await authorizePermiso("clientes:configurar");
  if (!authz.ok) return { ok: false, message: authz.message };
  const clientId = parseId(formData.get("clientId"));
  const moduleId = parseId(formData.get("moduleId"));
  const next = formData.get("next");
  if (!clientId || !moduleId) return { ok: false, message: "Cliente o módulo inválido." };
  // Validación de input: solo estados conocidos. `next` va directo a la columna
  // `estado`, así que no se confía en el valor del formulario.
  if (next !== "configured" && next !== "pending" && next !== "none") {
    return { ok: false, message: "Estado de módulo inválido." };
  }

  // Alcance por cartera: solo el responsable del cliente o un administrador.
  const alcance = await authorizePermiso("clientes:configurar", { clientId });
  if (!alcance.ok) return { ok: false, message: alcance.message };

  try {
    if (next === "none") {
      await prisma.clientModule.deleteMany({ where: { clientId, moduleId } });
    } else {
      await prisma.clientModule.upsert({
        where: { clientId_moduleId: { clientId, moduleId } },
        create: { clientId, moduleId, status: next },
        update: { status: next },
      });
    }
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CAMBIÓ ESTADO DE MÓDULO",
      entity: `cliente ${clientId} · módulo ${moduleId}`,
      detail: `estado → ${next}`,
    });
    revalidatePath(PATH);
    return { ok: true, message: "Estado de módulo actualizado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("setClientModuleStatus", e) };
  }
}

const BalanceTercerosSchema = z.object({
  clienteId: z.number().int().positive(),
  manejaTerceros: z.boolean(),
  nota: z.string().trim().min(10, "Escribe la anotación con el visto bueno (mínimo 10 caracteres).").max(1000, "La anotación es demasiado larga."),
});

/**
 * Excepción especial «el cliente NO maneja balance por terceros»: Cartera y CxP concilian contra el
 * balance por cuenta, sin cruce por tercero. Todos los clientes arrancan manejándolo; solo lo cambia
 * quien tiene `clientes:configurar` sobre el cliente (Gerente/Socio de su cartera y administradores),
 * siempre con una anotación de visto bueno que queda en el cliente y en la auditoría.
 */
export async function cambiarBalancePorTerceros(input: {
  clienteId: number;
  manejaTerceros: boolean;
  nota: string;
}): Promise<ActionState> {
  const parsed = BalanceTercerosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const { clienteId, manejaTerceros, nota } = parsed.data;
  const authz = await authorizePermiso("clientes:configurar", { clientId: clienteId });
  if (!authz.ok) return { ok: false, message: authz.message };
  try {
    const actual = await prisma.client.findUnique({
      where: { id: clienteId },
      select: { name: true, balancePorTerceros: true },
    });
    if (!actual) return { ok: false, message: "Cliente inexistente." };
    if (actual.balancePorTerceros === manejaTerceros) {
      return { ok: false, message: "El cliente ya tiene ese valor." };
    }
    const user = await getCurrentUser();
    await prisma.client.update({
      where: { id: clienteId },
      data: {
        balancePorTerceros: manejaTerceros,
        balanceTercerosNota: nota,
        balanceTercerosPor: user?.id ?? null,
        balanceTercerosEn: new Date(),
      },
    });
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "Cambiar balance por terceros",
      entity: `Cliente ${actual.name}`,
      detail: `${manejaTerceros ? "Maneja" : "No maneja"} balance por terceros. Visto bueno: ${nota}`,
      clientId: clienteId,
    });
    revalidatePath("/config/clientes");
    revalidatePath("/modulos");
    return {
      ok: true,
      message: manejaTerceros
        ? "El cliente vuelve a conciliar Cartera y CxP por tercero."
        : "El cliente concilia Cartera y CxP por cuenta, sin detalle de terceros.",
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("cambiarBalancePorTerceros", e) };
  }
}
