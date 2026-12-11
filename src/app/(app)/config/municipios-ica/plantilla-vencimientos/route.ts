import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { municipiosDelClienteIca, vencimientosGuardadosIca } from "@/lib/impuestos/autoreteica/configuracion-servidor";
import { crearPlantillaVencimientosIca, nombrePlantillaVencimientosIca } from "@/lib/import/vencimientos-ica";
import { VencimientosIcaSchema } from "@/lib/definitions";
import { mensajeErrorBD } from "@/lib/errores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Plantilla de vencimientos de un cliente y un año (`?cliente=<id>&anio=<año>`): sale llena con
 * sus municipios activos, los períodos del año según su periodicidad y las fechas ya cargadas.
 */
export async function GET(request: NextRequest) {
  const authz = await autorizarAutoreteica("impuestos:configurar");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });
  const parsed = VencimientosIcaSchema.safeParse({ clienteId: request.nextUrl.searchParams.get("cliente"), anio: request.nextUrl.searchParams.get("anio") });
  if (!parsed.success) return NextResponse.json({ message: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
  const { clienteId, anio } = parsed.data;
  const alcance = await autorizarAutoreteica("impuestos:configurar", { clientId: clienteId });
  if (!alcance.ok) return NextResponse.json({ message: alcance.message }, { status: 403 });

  try {
    const [cliente, municipios, existentes] = await Promise.all([
      prisma.client.findUnique({ where: { id: clienteId }, select: { name: true, nit: true, code: true } }),
      municipiosDelClienteIca(clienteId),
      vencimientosGuardadosIca(clienteId, anio),
    ]);
    if (!cliente) return NextResponse.json({ message: "El cliente no existe." }, { status: 404 });
    if (!municipios.some((m) => m.activo)) return NextResponse.json({ message: `${cliente.name} no tiene municipios activos.` }, { status: 409 });

    const buffer = await crearPlantillaVencimientosIca({ cliente, anio, municipios, existentes });
    const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nombrePlantillaVencimientosIca(cliente, anio)}"`,
        "Cache-Control": "no-store",
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("plantillaVencimientosIca", e) }, { status: 500 });
  }
}
