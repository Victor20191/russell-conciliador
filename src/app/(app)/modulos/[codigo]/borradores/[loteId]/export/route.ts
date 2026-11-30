import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { consolidarPorClasificador, esImputable } from "@/lib/modulos/promocion";
import { controlSubtotales } from "@/lib/modulos/subtotales";
import { versionarYOrdenarBorradoresModulo } from "@/lib/modulos/versiones";
import { crearExportacionModulo, type ColumnaExportModulo } from "@/lib/export/modulo";
import { columnasDetalleModulo } from "@/lib/modulos/cartera/columnas-cartera";
import { mensajeErrorBD } from "@/lib/errores";
import { fechaCalendarioISO, fechaColombiaISO } from "@/lib/fecha-hora";
import { agruparPorDeLote, etiquetaAgruparPor } from "@/lib/modulos/nomina/agrupar-por";
import { baseClaveNomina } from "@/lib/modulos/nomina/consolidado-nomina";
import { registrarExportacion } from "@/lib/auditoria/exportaciones-servidor";
import { documentoAuditoria } from "@/lib/auditoria/documento-auditoria";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Descarga a Excel el BORRADOR del módulo (staging GUARDADO): hoja «Detalle» con
 *  todas las filas y su estado (agrupadora/omitida/en cero no consolidan) y hoja
 *  «Consolidado» por clasificador. Mismo permiso y alcance que la página. */
export async function GET(_req: Request, { params }: { params: Promise<{ codigo: string; loteId: string }> }) {
  const authz = await authorizePermiso("modulos_datos:crear");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });
  const { codigo, loteId } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) return NextResponse.json({ message: "El borrador no existe." }, { status: 404 });
  try {
    const referencia = await prisma.moduloImportacionLote.findUnique({ where: { loteId }, select: { clienteId: true, moduloCodigo: true } });
    if (!referencia || referencia.moduloCodigo !== moduloCodigo || referencia.clienteId == null) {
      return NextResponse.json({ message: "El borrador no existe." }, { status: 404 });
    }
    const scope = await authorizePermiso("modulos_datos:crear", { clientId: referencia.clienteId });
    if (!scope.ok) return NextResponse.json({ message: scope.message }, { status: 403 });
    const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId, clienteId: referencia.clienteId, moduloCodigo } });
    if (!lote || lote.clienteId == null) return NextResponse.json({ message: "El borrador no existe." }, { status: 404 });

    const filas = await prisma.moduloImportacionStaging.findMany({ where: { loteId }, orderBy: { filaNum: "asc" } });
    if (filas.length === 0) return NextResponse.json({ message: "El borrador no existe." }, { status: 404 });

    const [cliente, hermanos] = await Promise.all([
      prisma.client.findUnique({ where: { id: lote.clienteId }, select: { name: true } }),
      lote.periodoInicial && lote.periodoFinal
        ? prisma.moduloImportacionLote.findMany({
            where: { moduloCodigo, clienteId: lote.clienteId, periodoInicial: lote.periodoInicial, periodoFinal: lote.periodoFinal },
            select: { loteId: true, clienteId: true, moduloCodigo: true, archivoNombre: true, periodoInicial: true, periodoFinal: true, creadoEn: true },
          })
        : Promise.resolve([]),
    ]);
    const version = versionarYOrdenarBorradoresModulo(
      hermanos.map((h) => ({
        loteId: h.loteId, clienteId: h.clienteId, moduloCodigo: h.moduloCodigo, archivoNombre: h.archivoNombre,
        periodoInicial: h.periodoInicial ? fechaCalendarioISO(h.periodoInicial) : null,
        periodoFinal: h.periodoFinal ? fechaCalendarioISO(h.periodoFinal) : null,
        creadoEn: h.creadoEn.toISOString(),
      })),
    ).find((h) => h.loteId === loteId)?.version ?? 1;

    const columnasNumericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
    // Misma regla de imputabilidad de la pantalla y de la promoción: solo movimientos
    // no omitidos y con algún valor consolidan.
    const detalle = filas.map((f) => {
      const datos = (f.datos ?? {}) as Record<string, string | number | null>;
      const imputable = esImputable({ tipoFila: f.tipoFila, omitida: f.omitida ?? null, valor: Number(f.valor), datos } as Parameters<typeof esImputable>[0], columnasNumericas);
      const enCero = !imputable && f.tipoFila === "movimiento" && f.omitida !== true;
      const base = f.tipoFila === "agrupadora"
        // El cuadro de cierre al pie (cifras de referencia del cliente) también llega como
        // agrupadora: se nombra aparte para que en el Excel se vea POR QUÉ no suma.
        ? ((f.motivoTipoFila ?? "").startsWith("cola_control") ? "Cierre del archivo · fuera del consolidado" : "Agrupadora")
        : f.tipoFila === "total"
          ? `Total del archivo · control${f.motivoTipoFila ? ` (${f.motivoTipoFila})` : ""}`
          : "Movimiento";
      const estado = f.omitida === true ? `${base} · OMITIDA` : !imputable && enCero ? `${base} · en cero` : base;
      return { filaNum: f.filaNum, clasificador: f.clasificador, valor: imputable ? Number(f.valor) : 0, saldo: Number(f.valor), datos, estado, imputable };
    });
    // Control de subtotales con la misma regla de imputabilidad (fila `total` vs. Σ de su bloque).
    const ctl = controlSubtotales(
      filas.map((f) => ({ filaNum: f.filaNum, clasificador: f.clasificador, valor: Number(f.valor), datos: (f.datos ?? {}) as Record<string, unknown>, tipoFila: f.tipoFila, omitida: f.omitida, motivo: f.motivoTipoFila })),
      (f) => esImputable({ tipoFila: f.tipoFila, omitida: f.omitida ?? null, valor: f.valor, datos: f.datos } as Parameters<typeof esImputable>[0], columnasNumericas),
      { soloTotalesDelGrupo: descriptor.nomina != null },
    );
    const control = [
      ...ctl.grupos.map((g) => ({ clasificador: g.clasificador, filaSubtotal: g.filaSubtotal, items: g.bloque.items, sumaMovimientos: g.sumaMovimientos, subtotalArchivo: g.subtotalArchivo, diferencia: g.diferencia, estado: g.estado })),
      ...(ctl.granTotal
        ? [{ clasificador: "GRAN TOTAL", filaSubtotal: ctl.granTotal.filaNum, items: detalle.filter((d) => d.imputable).length, sumaMovimientos: ctl.granTotal.sumaMovimientos, subtotalArchivo: ctl.granTotal.subtotalArchivo, diferencia: ctl.granTotal.diferencia, estado: ctl.granTotal.estado }]
        : []),
    ];
    // Nómina: el Consolidado del borrador se agrupa como el cargue que saldrá de él («Agrupar por»):
    // por código (el clasificador, como siempre), por nombre o por cuenta del cliente. La hoja
    // «Detalle» sigue por el clasificador del archivo.
    const agruparPor = descriptor.consolidado ? agruparPorDeLote(lote.specJson) : null;
    const claveConsolidadoBorrador = (d: { clasificador: string | null; datos: Record<string, unknown> }) =>
      agruparPor && agruparPor !== "codigo" ? baseClaveNomina(d, agruparPor) : d.clasificador;
    const consolidado = consolidarPorClasificador(detalle.filter((d) => d.imputable).map((d) => ({ clasificador: claveConsolidadoBorrador(d), valor: d.valor })))
      .map((c) => ({ clasificador: c.clasificador, total: c.total, filas: c.filas, cuentas4: [] }));

    const periodo = lote.periodoFinal ? fechaCalendarioISO(lote.periodoFinal).slice(0, 7) : lote.periodoInicial ? fechaCalendarioISO(lote.periodoInicial).slice(0, 7) : "sin-periodo";
    const generadoEn = new Date();
    const buffer = await crearExportacionModulo({
      // Las de la pantalla: con los rangos de vencimiento que detectó la lectura y el saldo efectivo.
      columnas: columnasDetalleModulo(
        descriptor,
        ((lote.specJson ?? {}) as { familias?: { edades?: { etiqueta: string }[] } }).familias?.edades?.map((e) => e.etiqueta),
      ).map((c) => ({ ...c, tipo: c.tipo as ColumnaExportModulo["tipo"] })),
      clasificadorEtiqueta: descriptor.columnas.find((c) => c.nombre === descriptor.clasificador)?.etiqueta ?? "Clasificador",
      ...(agruparPor ? { consolidadoEtiqueta: etiquetaAgruparPor(agruparPor) } : {}),
      detalle,
      consolidado,
      control,
      meta: { modulo: `Borrador · ${descriptor.label}`, cliente: cliente?.name ?? `Cliente ${lote.clienteId}`, periodo, version, archivo: lote.archivoNombre, generadoEn },
    });
    const base = lote.archivoNombre.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").slice(0, 60);
    const nombreArchivo = `Borrador_${descriptor.label.replace(/\s+/g, "")}_${base}_${fechaColombiaISO(generadoEn)}.xlsx`;
    const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await registrarExportacion({
      accion: "EXPORTÓ EXCEL DEL BORRADOR DE MÓDULO",
      entidad: cliente?.name ?? `Cliente ${lote.clienteId}`,
      detalle: `${descriptor.label} · ${periodo} · ${lote.archivoNombre}`,
      clientId: lote.clienteId,
      documento: documentoAuditoria("lote", loteId),
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nombreArchivo}"`,
        "Cache-Control": "no-store",
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("exportarBorradorModulo", e) }, { status: 500 });
  }
}
