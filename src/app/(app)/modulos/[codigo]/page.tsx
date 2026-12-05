import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { authorizePermiso, requirePermiso } from "@/lib/rbac";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { PageHeader } from "@/components/ui";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { propsCargaDeModulo } from "./props-carga";
import { lecturasDeAgregados, lecturasUsadas } from "@/lib/modulos/lectura-usada-servidor";
import { totalesPorArchivo } from "@/lib/modulos/reparto-archivos-servidor";
import { fmtDate, fmtDateTime, fmtHora12 } from "@/lib/format";
import { ESTADO_CIERRE_FIRME } from "@/lib/conciliacion/cuentas-bloqueo";
import { agruparCargasModuloPorCliente } from "@/lib/modulos/versiones";
import { opcionesQueTrae, queTraeDelCargue } from "@/lib/modulos/que-trae";
import ModulosDatosClient, { type GrupoClienteRow } from "./modulos-datos-client";
import { PestanasModulo } from "./pestanas-modulo";

export default async function ModuloDatosPage({ params }: { params: Promise<{ codigo: string }> }) {
  await requirePermiso("modulos_datos:ver");
  const { codigo } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) notFound();

  const alc = await alcanceLecturaUsuario();
  const filtroCliente = alc.todos ? {} : { clienteId: { in: alc.clientIds } };

  const [clientes, borradoresPendientes, cargados, lecturasPendientes] = await Promise.all([
    prisma.client.findMany({
      where: alc.todos ? {} : { id: { in: alc.clientIds } },
      select: { id: true, name: true, nit: true },
      orderBy: { name: "asc" },
    }),
    // Los borradores se listan en la pestaña «Borradores»; aquí solo se cuenta
    // cuántos quedan por confirmar dentro del alcance del usuario.
    prisma.moduloImportacionLote.count({ where: { moduloCodigo, ...filtroCliente } }),
    prisma.moduloDatoEncabezado.findMany({
      where: { moduloCodigo, ...filtroCliente },
      orderBy: [{ ultimaCarga: "desc" }, { version: "desc" }],
      select: {
        id: true,
        clienteId: true,
        moduloCodigo: true,
        nombreCliente: true,
        periodo: true,
        version: true,
        esOficial: true,
        estaCongelado: true,
        filas: true,
        total: true,
        archivoNombre: true,
        hoja: true,
        observaciones: true,
        origenExtraccion: true,
        // «Leído con patrón SIESA v3 (100 %)» en cada período.
        patronVersionId: true,
        patronCoincidencia: true,
        formatoManualId: true,
        ultimaCarga: true,
        cargadoPor: true,
        loteId: true,
        contenidoArchivos: true,
        formatosCartera: true,
      },
    }),
    moduloCodigo === "INV"
      ? prisma.archivoOriginalModulo.count({
          where: { moduloCodigo, ...filtroCliente, estado: { in: ["recibido", "no_procesable"] }, revisionAsistencia: { gt: 0 }, loteId: { not: null } },
        })
      : Promise.resolve(0),
  ]);
  // Qué trae cada archivo del cargue: se rotula en la lista de archivos del período.
  const queTraePorEncabezado = new Map(cargados.map((c) => [c.id, { loteId: c.loteId, queTrae: queTraeDelCargue(descriptor, c) }]));
  const clientePorId = new Map(clientes.map((c) => [c.id, c]));

  // Conteo de comentarios por dato cargado (encabezado), más los alcances de la
  // eliminación: perfiles de formato aprendidos y marcas del cruce que caerían con
  // el período o con el cliente. Solo alimentan los conteos del modal.
  const [comentCargados, perfilesPorCliente, marcasPorPeriodo, cierresEnFirme, autorizacionEliminar, autorizacionCrear, autorizacionEditar, autorizacionPatrones] = await Promise.all([
    prisma.comment.groupBy({ by: ["entityId"], where: { entityType: "modulos_datos", entityId: { in: cargados.map((c) => c.id) } }, _count: { _all: true } }),
    prisma.perfilCargaModulo.groupBy({ by: ["clienteId"], where: { moduloCodigo, ...filtroCliente }, _count: { _all: true } }),
    prisma.marcaCruceModulo.groupBy({ by: ["clienteId", "periodo"], where: { moduloCodigo, ...filtroCliente }, _count: { _all: true } }),
    // Conciliación en firme del (cliente, módulo, período): el cierre es del PERÍODO,
    // no de una versión, así que vale para la vigente aunque se cargara después.
    prisma.conciliacionModuloCierre.findMany({
      where: { moduloCodigo, estado: ESTADO_CIERRE_FIRME, ...filtroCliente },
      select: { clienteId: true, periodo: true, moduloDatoEncabezadoId: true, cerradoPor: true, cerradoEn: true },
    }),
    // `modulos_datos:eliminar` (administradores y el senior asignado): basta el permiso de rol para
    // pintar el botón, porque la lista ya viene filtrada por la cartera; la acción revalida permiso Y
    // alcance sobre el cliente.
    authorizePermiso("modulos_datos:eliminar"),
    // Pestaña «Borradores»: mismo permiso que su pantalla.
    authorizePermiso("modulos_datos:crear"),
    // Declarar qué trae un archivo ya cargado: la acción revalida permiso y alcance.
    authorizePermiso("modulos_datos:editar"),
    // Crear y aprobar patrones de archivo (Administrador).
    authorizePermiso("perfiles_carga:administrar"),
  ]);
  const comentPorEnc = new Map(comentCargados.map((g) => [g.entityId, g._count._all]));
  const perfilesPorClienteId = new Map(perfilesPorCliente.map((g) => [g.clienteId, g._count._all]));
  const marcasPorClientePeriodo = new Map(marcasPorPeriodo.map((g) => [`${g.clienteId}|${g.periodo}`, g._count._all]));
  const cierrePorClientePeriodo = new Map(cierresEnFirme.map((c) => [`${c.clienteId}|${c.periodo}`, c]));
  const marcasPorClienteId = new Map<number, number>();
  for (const g of marcasPorPeriodo) {
    marcasPorClienteId.set(g.clienteId, (marcasPorClienteId.get(g.clienteId) ?? 0) + g._count._all);
  }

  // Los cargados se muestran agrupados como en `/balance`: una tarjeta por
  // cliente y, dentro, una fila por período con su conteo de versiones (volver a
  // cargar el mismo archivo del período suma una versión, no otra fila suelta).
  const gruposCargados = agruparCargasModuloPorCliente(
    cargados.map((c) => ({
      id: c.id,
      clienteId: c.clienteId,
      clienteNombre: c.nombreCliente,
      clienteNit: clientePorId.get(c.clienteId)?.nit ?? null,
      moduloCodigo: c.moduloCodigo,
      periodo: c.periodo,
      version: c.version,
      esOficial: c.esOficial,
      estaCongelado: c.estaCongelado,
      filas: c.filas,
      total: Number(c.total),
      archivoNombre: c.archivoNombre,
      hoja: c.hoja,
      observaciones: c.observaciones,
      origen: c.origenExtraccion,
      cargadoPor: c.cargadoPor,
      ultimaCarga: c.ultimaCarga.toISOString(),
      comentarios: comentPorEnc.get(c.id) ?? 0,
    })),
  );

  const leidos = await lecturasUsadas(cargados.map((c) => ({ origen: c.origenExtraccion, patronVersionId: c.patronVersionId, patronCoincidencia: c.patronCoincidencia, formatoManualId: c.formatoManualId })));
  const leidoPorEncabezado = new Map(cargados.map((c, i) => [c.id, leidos[i]]));
  // Cada archivo agregado a un cargue se lee con su propio patrón o formato propio.
  const leidosAgregados = await lecturasDeAgregados(cargados.map((c) => c.id));
  // Cuánto aportó cada archivo a los cargues armados con varios: solo los que se listan.
  const listados = new Set(gruposCargados.flatMap((g) => g.periodos.map((p) => p.id)));
  const totalesArchivos = await totalesPorArchivo(
    cargados.filter((c) => listados.has(c.id)).map((c) => ({ id: c.id, filas: c.filas, total: Number(c.total), loteId: c.loteId, observaciones: c.observaciones })),
  );

  const filasCargados: GrupoClienteRow[] = gruposCargados.map((grupo) => ({
    clienteId: grupo.clienteId,
    clienteNombre: grupo.clienteNombre,
    clienteNit: grupo.clienteNit,
    // Alcance «todo el cliente» del modal de eliminación: cargues de TODOS sus
    // períodos (no solo el vigente de cada uno), perfiles y marcas del cruce.
    cargasCliente: grupo.periodos.reduce((n, p) => n + p.versiones, 0),
    perfilesCliente: perfilesPorClienteId.get(grupo.clienteId) ?? 0,
    marcasCliente: marcasPorClienteId.get(grupo.clienteId) ?? 0,
    periodos: grupo.periodos.map((p) => ({
      marcasPeriodo: marcasPorClientePeriodo.get(`${grupo.clienteId}|${p.periodo}`) ?? 0,
      periodo: p.periodo,
      id: p.id,
      version: p.version,
      versiones: p.versiones,
      esOficial: p.esOficial,
      estaCongelado: p.estaCongelado,
      filas: p.filas,
      total: p.total,
      archivoNombre: p.archivoNombre,
      hoja: p.hoja,
      observaciones: p.observaciones,
      loteId: queTraePorEncabezado.get(p.id)?.loteId ?? null,
      queTrae: queTraePorEncabezado.get(p.id)?.queTrae ?? [],
      origen: p.origen,
      leidoCon: leidoPorEncabezado.get(p.id) ?? null,
      totalesArchivos: totalesArchivos.get(p.id) ?? null,
      leidoConAnexos: Object.fromEntries((leidosAgregados.get(p.id) ?? []).map((a) => [a.loteId, a.texto])),
      cargadoPor: p.cargadoPor,
      fecha: p.ultimaCarga ? fmtDate(p.ultimaCarga) : "—",
      hora: p.ultimaCarga ? fmtHora12(p.ultimaCarga) : null,
      comentarios: p.comentarios,
      conciliacionCerrada: (() => {
        const cierre = cierrePorClientePeriodo.get(`${grupo.clienteId}|${p.periodo}`);
        return cierre
          ? { cerradoPor: cierre.cerradoPor, cerradoEn: fmtDateTime(cierre.cerradoEn), encabezadoId: cierre.moduloDatoEncabezadoId }
          : null;
      })(),
    })),
  }));

  return (
    <div>
      <PageHeader
        title={descriptor.label}
        subtitle={moduloCodigo === "ING"
          ? "Carga la facturación como ingreso neto sin IVA ni otros impuestos, conserva el original y consolida los conceptos contra las cuentas 41 de contabilidad."
          : moduloCodigo === "INV"
            ? "Carga el inventario y revisa el borrador preparado automáticamente. La asistencia te ayuda si cambió el formato."
            : "Carga el archivo del cliente, mapea las columnas y consolida por su clasificador contra la cuenta estándar."}
      />
      <PestanasModulo
        moduloCodigo={moduloCodigo}
        activa="cargados"
        borradoresPendientes={borradoresPendientes + lecturasPendientes}
        puedeVerBorradores={autorizacionCrear.ok}
      />
      <ModulosDatosClient
        {...propsCargaDeModulo(descriptor)}
        moduloCodigo={moduloCodigo}
        clientes={clientes.map((c) => ({ ...c, periodosEnFirme: cierresEnFirme.filter((x) => x.clienteId === c.id).map((x) => x.periodo) }))}
        gruposCargados={filasCargados}
        puedeCrear={autorizacionCrear.ok}
        puedeEliminar={autorizacionEliminar.ok}
        puedeDeclararQueTrae={autorizacionEditar.ok && opcionesQueTrae(descriptor).length > 0}
        puedeAdministrarPatrones={autorizacionPatrones.ok}
      />
    </div>
  );
}
