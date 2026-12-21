import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { registrarExportacion } from "@/lib/auditoria/exportaciones-servidor";
import { documentoConciliacion } from "@/lib/auditoria/documento-auditoria";
import { mensajeErrorBD } from "@/lib/errores";
import { crearExcelObligacionesVencidas } from "@/lib/export/obligaciones-vencidas";
import { fechaColombiaISO } from "@/lib/fecha-hora";
import { fmt, fmtDateTime } from "@/lib/format";
import { textoMasDeDias } from "@/lib/modulos/cartera/dias-alerta-vencimiento";
import { obligacionesVencidasCompletas } from "@/lib/modulos/cartera/obligaciones-antiguas-servidor";
import { diasAlertaVencimientoDelCliente, fechaCorteDelCargue } from "@/lib/modulos/comentarios-alertas-servidor";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { cargarInsumosPeriodo } from "@/lib/modulos/insumos-periodo-servidor";
import { contentDispositionSeguro, cuerpoBinario } from "@/lib/modulos/respuesta-archivo";
import { CABECERAS_ARCHIVO_PRIVADO } from "@/lib/seguridad/cabeceras-archivo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cartera y CxP: Excel de los terceros con obligaciones vencidas que alerta Novedades, con sus
 * comentarios y todas sus obligaciones. Mismo permiso y alcance por cliente que la página, y los
 * mismos días: los de la ficha del cliente o, con la conciliación en firme, los del cierre.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ codigo: string; id: string }> }) {
  const authz = await authorizePermiso("modulos_datos:ver");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });
  const { codigo, id } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  const encabezadoId = Number(id);
  const noExiste = () => NextResponse.json({ message: "El dato no existe." }, { status: 404 });
  if (!descriptor?.crucePorTercero.detalleTercero || !Number.isSafeInteger(encabezadoId)) return noExiste();
  try {
    const encabezado = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId },
      select: { id: true, clienteId: true, moduloCodigo: true, periodo: true, nombreCliente: true, version: true, archivoNombre: true, fechaCorte: true },
    });
    if (!encabezado || encabezado.moduloCodigo !== moduloCodigo) return noExiste();
    const scope = await authorizePermiso("modulos_datos:ver", { clientId: encabezado.clienteId });
    if (!scope.ok) return NextResponse.json({ message: scope.message }, { status: 403 });

    const insumos = await cargarInsumosPeriodo({ clienteId: encabezado.clienteId, moduloCodigo, periodo: encabezado.periodo, esNomina: false });
    const diasDelCierre = insumos.diasAlertaVencimiento;
    const obligaciones = await obligacionesVencidasCompletas(encabezado, diasDelCierre ?? await diasAlertaVencimientoDelCliente(encabezado.clienteId));
    const textoDias = textoMasDeDias(obligaciones.dias);
    if (obligaciones.terceros.length === 0) return NextResponse.json({ message: `Ningún tercero tiene obligaciones con ${textoDias} de vencidas.` }, { status: 404 });

    const generadoEn = new Date();
    const buffer = await crearExcelObligacionesVencidas(obligaciones, {
      modulo: descriptor.label,
      cliente: encabezado.nombreCliente,
      periodo: encabezado.periodo,
      version: encabezado.version,
      archivo: encabezado.archivoNombre,
      fechaCorte: fechaCorteDelCargue(encabezado),
      enFirme: diasDelCierre != null,
      generadoEn: fmtDateTime(generadoEn),
    });
    await registrarExportacion({
      accion: "EXPORTÓ EXCEL DEL MÓDULO",
      entidad: encabezado.nombreCliente,
      detalle: `${descriptor.label} · ${encabezado.periodo} v${encabezado.version} · Obligaciones con ${textoDias} de vencidas (${obligaciones.terceros.length.toLocaleString("es-CO")} terceros, ${fmt(obligaciones.saldo)})`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    const nombre = `Obligaciones vencidas ${descriptor.label} ${encabezado.nombreCliente} ${encabezado.periodo} v${encabezado.version} ${fechaColombiaISO(generadoEn)}.xlsx`.replace(/\s+/g, " ");
    return new Response(cuerpoBinario(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": contentDispositionSeguro(nombre),
        ...CABECERAS_ARCHIVO_PRIVADO,
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("exportarObligacionesVencidas", e) }, { status: 500 });
  }
}
