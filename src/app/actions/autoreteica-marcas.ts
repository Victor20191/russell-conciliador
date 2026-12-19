"use server";

// AutoReteICA · Conciliación: las marcas que explican la diferencia de un municipio y las cuentas que no
// entran en la base, cada una con su explicación. Viven en las tablas de marcas de los módulos con el
// código `ICA` y el período del cargue (`marcas-conciliacion.ts`): son del cliente y del corte, y si el
// cargue se elimina y se vuelve a crear, siguen ahí. Todo pide `impuestos:editar` con alcance de
// escritura sobre el cliente, como las marcas de Retención e IVA.
//
// El id del cargue llega como `revisionId`: el diálogo y las observaciones son los de esas revisiones.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { tomarCandadoTransaccion } from "@/lib/candados";
import { getCurrentUser } from "@/lib/dal";
import type { ActionState } from "@/lib/definitions";
import { mensajeErrorBD } from "@/lib/errores";
import { persistirSoportesMarca, prepararSoportesMarca, soportesDelFormulario } from "@/lib/modulos/marcas-adjuntos-servidor";
import { siguienteNumeroMarca } from "@/lib/modulos/marcas-cruce";
import { eliminarObjeto } from "@/lib/storage/objetos";
import { cargarExcelCargueIca, cargueConAlcanceIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import { centavosIca, textoDeCentavosIca } from "@/lib/impuestos/autoreteica/completitud";
import { exclusionesDelCargueIca, ingresosDelCargueIca } from "@/lib/impuestos/autoreteica/conciliacion-servidor";
import { cuentasDelAuxiliarIca } from "@/lib/impuestos/autoreteica/conciliacion";
import {
  CLAVE_EXCLUSION_ICA,
  CLAVE_MUNICIPIO_ICA,
  CODIGO_MARCAS_ICA,
  cuentasExcluidasIca,
  exclusionesParaTraerIca,
  municipioDeClaveIca,
  periodoMarcasIca,
} from "@/lib/impuestos/autoreteica/marcas-conciliacion";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { formatoPesosIca } from "@/lib/impuestos/autoreteica/numeros";

const PERMISO = "impuestos:editar";
const RUTA = "/impuestos/autoreteica";

type Cargue = { id: number; clienteId: number; nombreCliente: string; anio: number; mesCorte: number };

const primerError = (issues: { message: string }[]) => issues[0]?.message ?? "Datos inválidos.";
const enPesos = (valor: string | number) => formatoPesosIca(Number(valor));
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const periodoMarcas = (c: Cargue) => ({ clienteId: c.clienteId, moduloCodigo: CODIGO_MARCAS_ICA, periodo: periodoMarcasIca(c) });
/** La numeración es una sola para marcas y exclusiones: quien escribe, espera a quien ya está escribiendo. */
const candado = (tx: Prisma.TransactionClient, c: Cargue) => tomarCandadoTransaccion(tx, `marca-autoreteica:${c.clienteId}:${periodoMarcasIca(c)}`);

async function siguienteNumero(tx: Prisma.TransactionClient, c: Cargue): Promise<number> {
  const usados = await tx.marcaCruceModulo.findMany({ where: periodoMarcas(c), select: { numero: true } });
  return siguienteNumeroMarca(usados.map((m) => m.numero));
}

async function auditar(cargue: Cargue, usuario: { name: string } | null, action: string, detail: string) {
  await logAudit({ user: usuario?.name ?? "Sistema", action, entity: `AutoReteICA · ${cargue.nombreCliente} · ${cargue.anio} corte ${nombreMes(cargue.mesCorte)}`, detail, clientId: cargue.clienteId });
  revalidatePath(`${RUTA}/${cargue.id}`);
}

// ---------------------------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------------------------

const id = z.coerce.number({ error: "La solicitud no es válida." }).int().positive({ error: "La solicitud no es válida." });
const nota = z.string().trim().min(10, { error: "Escribe la explicación (al menos 10 caracteres)." }).max(2000, { error: "La explicación es muy larga." });
const referenciaAnexo = z.string().trim().max(120, { error: "La referencia es muy larga (máximo 120 caracteres)." });
const clave = z.string().regex(CLAVE_MUNICIPIO_ICA, { error: "Municipio inválido." });
const vacioEsNull = (v: unknown) => (v == null || v === "" ? null : v);
const monto = z.preprocess(
  vacioEsNull,
  z.coerce.number({ error: "Indica el monto que explica la marca." }).refine((n) => Math.abs(n) < 1e13, { error: "El monto es muy grande." }).transform((n) => Math.round(n * 100) / 100 + 0),
);
const montoObligatorio = z.unknown().refine((v) => vacioEsNull(v) !== null, { error: "Indica el monto que explica la marca." }).pipe(monto);

const MarcaSchema = z.object({ revisionId: id, numero: z.preprocess(vacioEsNull, id.nullable()), clave, nota, referenciaAnexo, monto: montoObligatorio });
const ReferenciaSchema = z.object({ revisionId: id, numero: id });
const FilaSchema = ReferenciaSchema.extend({ clave });
const ExclusionSchema = z.object({
  revisionId: id,
  numero: z.preprocess(vacioEsNull, id.nullable()),
  cuentas: z.array(z.string().trim().min(1).max(60)).min(1, { error: "Elige al menos una cuenta." }).max(500, { error: "Son demasiadas cuentas para una sola exclusión." }),
  nota,
  referenciaAnexo,
});

/** La diferencia de hoy de un municipio del cargue, que es lo que la marca explica. */
async function diferenciaDelMunicipio(cargue: Cargue, claveMunicipio: string): Promise<{ ok: true; diferencia: string; nombre: string } | { ok: false; message: string }> {
  const datos = await cargarExcelCargueIca(cargue.id);
  const fila = datos?.conciliacion.resultado?.filas.find((f) => f.municipioId === municipioDeClaveIca(claveMunicipio));
  if (!fila) return { ok: false, message: "Ese municipio ya no está en la conciliación. Recarga la página." };
  if (fila.diferencia == null) return { ok: false, message: `${fila.nombre} todavía no tiene una diferencia: le faltan declaraciones o están por confirmar.` };
  if (Number(fila.diferencia) === 0 && fila.marcas.marcas.length === 0) return { ok: false, message: `${fila.nombre} cuadra: no hay una diferencia que explicar.` };
  return { ok: true, diferencia: fila.diferencia, nombre: fila.nombre };
}

// ---------------------------------------------------------------------------------------------
// Marcas de un municipio
// ---------------------------------------------------------------------------------------------

/** Pone una marca a la diferencia de un municipio o reescribe la del `numero`. */
export async function guardarMarcaIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = MarcaSchema.safeParse({
    revisionId: formData.get("revisionId"),
    numero: formData.get("numero"),
    clave: formData.get("clave"),
    nota: formData.get("nota") ?? "",
    referenciaAnexo: formData.get("referenciaAnexo") ?? "",
    monto: formData.get("monto"),
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const d = parsed.data;
  const acceso = await cargueConAlcanceIca(d.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const objetivo = await diferenciaDelMunicipio(cargue, d.clave);
    if (!objetivo.ok) return objetivo;
    const buscar = (db: Pick<typeof prisma, "marcaCruceModulo">) =>
      d.numero == null
        ? null
        : db.marcaCruceModulo.findFirst({ where: { ...periodoMarcas(cargue), numero: d.numero, clave: d.clave }, select: { id: true, _count: { select: { adjuntos: true } } } });
    const previa = await buscar(prisma);
    if (d.numero != null && !previa) return { ok: false, message: "Esa marca ya no es de este municipio. Recarga la página." };
    // Los soportes se validan antes de escribir: un archivo inválido no deja la marca a medias.
    const preparados = await prepararSoportesMarca(soportesDelFormulario(formData), previa?._count.adjuntos ?? 0);
    if (!preparados.ok) return preparados;

    const usuario = await getCurrentUser();
    const datos = {
      nota: d.nota,
      referenciaAnexo: d.referenciaAnexo || null,
      diferencia: objetivo.diferencia,
      monto: d.monto.toFixed(2),
      marcadoPor: usuario?.name ?? null,
      marcadoPorId: usuario?.id ?? null,
      marcadoEn: new Date(),
    };
    const guardada = await prisma.$transaction(async (tx) => {
      await candado(tx, cargue);
      const existente = await buscar(tx);
      if (d.numero != null && !existente) return null;
      return existente
        ? tx.marcaCruceModulo.update({ where: { id: existente.id }, data: datos, select: { id: true, numero: true } })
        : tx.marcaCruceModulo.create({ data: { ...periodoMarcas(cargue), numero: await siguienteNumero(tx, cargue), dimension: "control", clave: d.clave, ...datos }, select: { id: true, numero: true } });
    });
    if (!guardada) return { ok: false, message: "Esa marca ya no es de este municipio. Recarga la página." };
    const subidos = await persistirSoportesMarca(guardada.id, usuario?.id ?? null, preparados.soportes);
    await auditar(
      cargue,
      usuario,
      d.numero == null ? "MARCÓ DIFERENCIA DE AUTORETEICA" : "EDITÓ MARCA DE AUTORETEICA",
      `Marca ${guardada.numero} · ${objetivo.nombre} · explica ${enPesos(d.monto)} de ${enPesos(objetivo.diferencia)}${subidos ? ` · ${plural(subidos, "soporte", "soportes")}` : ""} · ${d.nota}`,
    );
    return { ok: true, message: `Marca ${guardada.numero} ${d.numero == null ? "guardada" : "actualizada"}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarMarcaIca", e) };
  }
}

/** Quita una marca de un municipio, también de los otros donde se usa, o una exclusión: sus cuentas vuelven a la base. */
export async function quitarMarcaIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = ReferenciaSchema.safeParse({ revisionId: formData.get("revisionId"), numero: formData.get("numero") });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const marca = await prisma.marcaCruceModulo.findFirst({
      where: { ...periodoMarcas(cargue), numero: parsed.data.numero },
      select: { id: true, numero: true, nota: true, clave: true, noModulares: { select: { cuenta8: true } }, adjuntos: { select: { claveObjeto: true } }, _count: { select: { renglonesCompartidos: true } } },
    });
    if (!marca) return { ok: true, message: "Esa marca ya no existía." };
    // Primero la fila (la cascada se lleva lo que cuelga de ella) y después los objetos: al revés, un
    // fallo dejaría registros de soportes que ya no existen.
    await prisma.marcaCruceModulo.delete({ where: { id: marca.id } });
    await Promise.allSettled(marca.adjuntos.map((a) => eliminarObjeto(a.claveObjeto)));
    const esExclusion = marca.clave === CLAVE_EXCLUSION_ICA;
    const otros = marca._count.renglonesCompartidos;
    await auditar(
      cargue,
      await getCurrentUser(),
      esExclusion ? "QUITÓ EXCLUSIÓN DE CUENTAS DE AUTORETEICA" : "QUITÓ MARCA DE AUTORETEICA",
      `Marca ${marca.numero}${esExclusion ? ` · cuentas ${marca.noModulares.map((c) => c.cuenta8).join(", ")}` : ""}${otros ? ` · también de ${plural(otros, "municipio", "municipios")} más` : ""} · ${marca.nota}`,
    );
    if (esExclusion) return { ok: true, message: `Exclusión ${marca.numero} quitada: sus cuentas vuelven a la base.` };
    return { ok: true, message: otros ? `Marca ${marca.numero} quitada, también de ${plural(otros, "municipio", "municipios")} más donde se usaba.` : `Marca ${marca.numero} quitada.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarMarcaIca", e) };
  }
}

/** Usa una marca de un municipio para explicar también otro, con su monto allí; si ya estaba, lo cambia. */
export async function usarMarcaIcaEnFila(input: { revisionId: number; numero: number; clave: string; monto: number }): Promise<ActionState> {
  const parsed = FilaSchema.extend({ monto: montoObligatorio }).safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const d = parsed.data;
  const acceso = await cargueConAlcanceIca(d.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const marca = await prisma.marcaCruceModulo.findFirst({ where: { ...periodoMarcas(cargue), numero: d.numero }, select: { id: true, numero: true, clave: true } });
    if (!marca?.clave || municipioDeClaveIca(marca.clave) == null) return { ok: false, message: "Esa marca ya no existe. Recarga la página." };
    if (marca.clave === d.clave) return { ok: false, message: `La marca ${marca.numero} ya es de este municipio: edítala en su observación.` };
    const objetivo = await diferenciaDelMunicipio(cargue, d.clave);
    if (!objetivo.ok) return objetivo;
    const usuario = await getCurrentUser();
    const llave = { marcaId: marca.id, dimension: "control", renglon: d.clave };
    const datos = { monto: d.monto.toFixed(2), diferencia: objetivo.diferencia, agregadoPor: usuario?.name ?? null, agregadoPorId: usuario?.id ?? null, agregadoEn: new Date() };
    await prisma.renglonMarcaCruce.upsert({ where: { marcaId_dimension_renglon: llave }, create: { ...llave, ...periodoMarcas(cargue), ...datos }, update: datos });
    await auditar(cargue, usuario, "USÓ EN OTRO MUNICIPIO UNA MARCA DE AUTORETEICA", `Marca ${marca.numero} · ${objetivo.nombre} · explica ${enPesos(d.monto)} de ${enPesos(objetivo.diferencia)}`);
    return { ok: true, message: `La marca ${marca.numero} explica ${enPesos(d.monto)} de ${objetivo.nombre}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("usarMarcaIcaEnFila", e) };
  }
}

/** Quita una marca de uno de los otros municipios donde se usa; la marca y los demás no se tocan. */
export async function quitarMarcaIcaDeFila(input: { revisionId: number; numero: number; clave: string }): Promise<ActionState> {
  const parsed = FilaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const d = parsed.data;
  const acceso = await cargueConAlcanceIca(d.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const { count } = await prisma.renglonMarcaCruce.deleteMany({ where: { dimension: "control", renglon: d.clave, marca: { ...periodoMarcas(cargue), numero: d.numero } } });
    if (count === 0) return { ok: false, message: "Esa marca ya no estaba en este municipio." };
    await auditar(cargue, await getCurrentUser(), "QUITÓ DE UN MUNICIPIO UNA MARCA DE AUTORETEICA", `Marca ${d.numero} · ${d.clave}`);
    return { ok: true, message: `La marca ${d.numero} ya no explica este municipio.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("quitarMarcaIcaDeFila", e) };
  }
}

/** Elimina un soporte de una marca o de una exclusión, sin tocar la explicación. */
export async function eliminarSoporteMarcaIca(input: { revisionId: number; soporteId: number }): Promise<ActionState> {
  const parsed = z.object({ revisionId: id, soporteId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    // El permiso se verificó sobre este cargue: el soporte tiene que ser de una marca suya.
    const soporte = await prisma.adjuntoMarcaCruce.findFirst({
      where: { id: parsed.data.soporteId, marca: periodoMarcas(cargue) },
      select: { id: true, claveObjeto: true, nombreArchivo: true, marca: { select: { numero: true } } },
    });
    if (!soporte) return { ok: false, message: "Ese soporte ya no existe." };
    await prisma.adjuntoMarcaCruce.delete({ where: { id: soporte.id } });
    await eliminarObjeto(soporte.claveObjeto).catch(() => {});
    await auditar(cargue, await getCurrentUser(), "ELIMINÓ SOPORTE DE MARCA DE AUTORETEICA", `Marca ${soporte.marca.numero} · ${soporte.nombreArchivo}`);
    return { ok: true, message: "Soporte eliminado." };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("eliminarSoporteMarcaIca", e) };
  }
}

// ---------------------------------------------------------------------------------------------
// Cuentas excluidas de la base
// ---------------------------------------------------------------------------------------------

/** Las cuentas de una exclusión como se guardan, con lo que valían al excluirlas. */
const filasDeExclusion = (cuentas: readonly { codigo: string; nombre: string | null; valor: string }[]) =>
  cuentas.map((c) => ({ cuenta8: c.codigo, nombreCuenta: c.nombre ?? "", valorAlMarcar: c.valor }));
const totalDe = (cuentas: readonly { valor: string }[]) => textoDeCentavosIca(cuentas.reduce((s, c) => s + (centavosIca(c.valor) ?? BigInt(0)), BigInt(0)));

/** Excluye cuentas de la base con su explicación, o reescribe la exclusión del `numero`. */
export async function guardarExclusionIca(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = ExclusionSchema.safeParse({
    revisionId: formData.get("revisionId"),
    numero: formData.get("numero"),
    cuentas: formData.getAll("cuentas"),
    nota: formData.get("nota") ?? "",
    referenciaAnexo: formData.get("referenciaAnexo") ?? "",
  });
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const d = parsed.data;
  const acceso = await cargueConAlcanceIca(d.revisionId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const delAuxiliar = new Map(cuentasDelAuxiliarIca(await ingresosDelCargueIca(cargue.id)).map((c) => [c.codigo, c]));
    const buscar = (db: Pick<typeof prisma, "marcaCruceModulo">) =>
      d.numero == null
        ? null
        : db.marcaCruceModulo.findFirst({
            where: { ...periodoMarcas(cargue), numero: d.numero, clave: CLAVE_EXCLUSION_ICA },
            select: { id: true, noModulares: { select: { cuenta8: true, nombreCuenta: true } }, _count: { select: { adjuntos: true } } },
          });
    const previa = await buscar(prisma);
    if (d.numero != null && !previa) return { ok: false, message: "Esa exclusión ya no existe. Recarga la página." };
    // Al editar, una cuenta que ya estaba se conserva aunque el auxiliar de hoy no la traiga.
    const yaEstaban = new Map((previa?.noModulares ?? []).map((c) => [c.cuenta8, { codigo: c.cuenta8, nombre: c.nombreCuenta || null, valor: "0.00" }]));
    const cuentas = [...new Set(d.cuentas)].map((c) => delAuxiliar.get(c) ?? yaEstaban.get(c) ?? { codigo: c, nombre: null, valor: null });
    const desconocida = cuentas.find((c) => c.valor == null);
    if (desconocida) return { ok: false, message: `La cuenta ${desconocida.codigo} no está en el auxiliar. Recarga la página.` };
    const elegidas = cuentas as { codigo: string; nombre: string | null; valor: string }[];
    const preparados = await prepararSoportesMarca(soportesDelFormulario(formData), previa?._count.adjuntos ?? 0);
    if (!preparados.ok) return preparados;

    const usuario = await getCurrentUser();
    const total = totalDe(elegidas);
    const datos = { nota: d.nota, referenciaAnexo: d.referenciaAnexo || null, diferencia: total, marcadoPor: usuario?.name ?? null, marcadoPorId: usuario?.id ?? null, marcadoEn: new Date() };
    const guardada = await prisma.$transaction(async (tx): Promise<{ id: number; numero: number } | string> => {
      await candado(tx, cargue);
      const existente = await buscar(tx);
      if (d.numero != null && !existente) return "Esa exclusión ya no existe. Recarga la página.";
      const enOtra = await tx.cuentaNoModularCruce.findFirst({
        where: { cuenta8: { in: elegidas.map((c) => c.codigo) }, marca: { ...periodoMarcas(cargue), ...(existente ? { id: { not: existente.id } } : {}) } },
        select: { cuenta8: true, marca: { select: { numero: true } } },
      });
      if (enOtra) return `La cuenta ${enOtra.cuenta8} ya está en la exclusión ${enOtra.marca.numero}.`;
      const noModulares = { createMany: { data: filasDeExclusion(elegidas) } };
      // Antes de escribir las nuevas: una cuenta no se puede repetir en la misma exclusión.
      if (existente) await tx.cuentaNoModularCruce.deleteMany({ where: { marcaId: existente.id } });
      return existente
        ? tx.marcaCruceModulo.update({ where: { id: existente.id }, data: { ...datos, noModulares }, select: { id: true, numero: true } })
        : tx.marcaCruceModulo.create({ data: { ...periodoMarcas(cargue), numero: await siguienteNumero(tx, cargue), dimension: "control", clave: CLAVE_EXCLUSION_ICA, ...datos, noModulares }, select: { id: true, numero: true } });
    });
    if (typeof guardada === "string") return { ok: false, message: guardada };
    const subidos = await persistirSoportesMarca(guardada.id, usuario?.id ?? null, preparados.soportes);
    await auditar(
      cargue,
      usuario,
      d.numero == null ? "EXCLUYÓ CUENTAS DE AUTORETEICA" : "EDITÓ EXCLUSIÓN DE CUENTAS DE AUTORETEICA",
      `Marca ${guardada.numero} · ${elegidas.map((c) => c.codigo).join(", ")} · ${enPesos(total)}${subidos ? ` · ${plural(subidos, "soporte", "soportes")}` : ""} · ${d.nota}`,
    );
    return { ok: true, message: `${plural(elegidas.length, "cuenta", "cuentas")} fuera de la base: ${enPesos(total)}.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("guardarExclusionIca", e) };
  }
}

/** Repite en este corte las exclusiones del último corte anterior del cliente, con su explicación y sin sus soportes. */
export async function traerExclusionesIca(input: { cargueId: number }): Promise<ActionState> {
  const parsed = z.object({ cargueId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, message: primerError(parsed.error.issues) };
  const acceso = await cargueConAlcanceIca(parsed.data.cargueId, PERMISO);
  if (!acceso.ok) return { ok: false, message: acceso.message };
  const { cargue } = acceso;
  try {
    const ingresos = cuentasDelAuxiliarIca(await ingresosDelCargueIca(cargue.id));
    const valorDe = new Map(ingresos.map((c) => [c.codigo, c]));
    const usuario = await getCurrentUser();
    const traidas = await prisma.$transaction(async (tx) => {
      await candado(tx, cargue);
      const { actuales, anteriores } = await exclusionesDelCargueIca(cargue, tx);
      const paraTraer = exclusionesParaTraerIca(anteriores?.exclusiones ?? [], ingresos, cuentasExcluidasIca(actuales));
      let numero = await siguienteNumero(tx, cargue);
      for (const e of paraTraer) {
        const cuentas = e.cuentas.map((c) => valorDe.get(c.cuenta)!);
        await tx.marcaCruceModulo.create({
          data: {
            ...periodoMarcas(cargue),
            numero: numero++,
            dimension: "control",
            clave: CLAVE_EXCLUSION_ICA,
            nota: e.nota,
            referenciaAnexo: e.referenciaAnexo,
            diferencia: totalDe(cuentas),
            marcadoPor: usuario?.name ?? null,
            marcadoPorId: usuario?.id ?? null,
            noModulares: { createMany: { data: filasDeExclusion(cuentas) } },
          },
        });
      }
      return paraTraer.flatMap((e) => e.cuentas.map((c) => c.cuenta));
    });
    if (traidas.length === 0) return { ok: false, message: "No hay cuentas por traer del corte anterior. Recarga la página." };
    await auditar(cargue, usuario, "EXCLUYÓ CUENTAS DE AUTORETEICA", `Las del corte anterior: ${traidas.join(", ")}`);
    return { ok: true, message: `${plural(traidas.length, "cuenta excluida", "cuentas excluidas")} con su explicación del corte anterior.` };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("traerExclusionesIca", e) };
  }
}
