import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { crearPlantillaMunicipiosCliente, NOMBRE_PLANTILLA_MUNICIPIOS_CLIENTE } from "@/lib/import/municipios-ica";
import { mensajeErrorBD } from "@/lib/errores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Plantilla de la carga masiva de municipios por cliente. Trae la lista de los clientes que el
 * usuario puede configurar (su cartera; todos para los administradores) y los municipios activos
 * del catálogo.
 */
export async function GET() {
  const authz = await autorizarAutoreteica("impuestos:configurar");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });

  try {
    const alcance = await alcanceLecturaUsuario();
    const [clientes, municipios] = await Promise.all([
      prisma.client.findMany({ where: alcance.todos ? {} : { id: { in: alcance.clientIds } }, orderBy: { name: "asc" }, select: { code: true, name: true, nit: true } }),
      prisma.municipioIca.findMany({ where: { activo: true }, orderBy: [{ nombre: "asc" }, { departamento: "asc" }], select: { nombre: true, departamento: true } }),
    ]);
    const buffer = await crearPlantillaMunicipiosCliente({ clientes, municipios });
    const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${NOMBRE_PLANTILLA_MUNICIPIOS_CLIENTE}"`,
        "Cache-Control": "no-store",
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("plantillaMunicipiosClienteIca", e) }, { status: 500 });
  }
}
