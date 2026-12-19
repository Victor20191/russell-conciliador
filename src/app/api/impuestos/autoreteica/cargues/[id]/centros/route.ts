import prisma from "@/lib/prisma";
import { CABECERAS_ARCHIVO_PRIVADO } from "@/lib/seguridad/cabeceras-archivo";
import { getCurrentUser } from "@/lib/dal";
import { registrarError } from "@/lib/errores";
import { contentDispositionSeguro, cuerpoBinario } from "@/lib/modulos/respuesta-archivo";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { centrosDelAuxiliarIca } from "@/lib/impuestos/autoreteica/conciliacion";
import { ingresosDelCargueIca, municipiosActivosIca, ubicacionesDelClienteIca } from "@/lib/impuestos/autoreteica/conciliacion-servidor";
import { crearPlantillaCentrosIca } from "@/lib/import/centros-ica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUTA_LOG = "GET /api/impuestos/autoreteica/cargues/[id]/centros";

/**
 * Plantilla de los centros de costo del cliente: los que trae el auxiliar de ingresos del cargue, con
 * sus ingresos y el municipio que ya tienen (o el que nombran). Mismo permiso que cargarla.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("No autorizado", { status: 401 });
  const permiso = await autorizarAutoreteica("impuestos:cargar");
  if (!permiso.ok) return new Response("No autorizado", { status: 403 });

  const cargueId = Number((await params).id);
  if (!Number.isSafeInteger(cargueId) || cargueId <= 0) return new Response("Identificador inválido", { status: 400 });

  try {
    const cargue = await prisma.cargueIca.findUnique({ where: { id: cargueId }, select: { id: true, clienteId: true, nombreCliente: true } });
    if (!cargue) return new Response("No encontrado", { status: 404 });
    // Alcance sobre el cliente, sin revelar si el id existe.
    const alcance = await autorizarAutoreteica("impuestos:cargar", { clientId: cargue.clienteId, modo: "escritura" });
    if (!alcance.ok) return new Response("No encontrado", { status: 404 });

    const [filas, ubicaciones, municipios] = await Promise.all([ingresosDelCargueIca(cargue.id), ubicacionesDelClienteIca(cargue.clienteId), municipiosActivosIca()]);
    // Nombre y departamento: hay municipios que se llaman igual.
    const nombre = new Map(municipios.map((m) => [m.id, `${m.nombre} - ${m.departamento}`]));
    const buffer = await crearPlantillaCentrosIca({
      centros: centrosDelAuxiliarIca(filas, ubicaciones, municipios).map((c) => ({
        centro: c.centro,
        nombre: c.nombre,
        valor: c.valor,
        municipio: c.municipio ?? nombre.get(c.municipioId ?? c.sugeridoId ?? 0) ?? null,
      })),
      municipios: [...nombre.values()],
    });
    return new Response(cuerpoBinario(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": contentDispositionSeguro(`Centros de costo ${cargue.nombreCliente}.xlsx`),
        ...CABECERAS_ARCHIVO_PRIVADO,
      },
    });
  } catch (error) {
    registrarError(RUTA_LOG, error);
    return new Response("No se pudo generar la plantilla", { status: 500 });
  }
}
