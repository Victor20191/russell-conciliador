import { CABECERAS_ARCHIVO_PRIVADO } from "@/lib/seguridad/cabeceras-archivo";
import { getCurrentUser } from "@/lib/dal";
import { registrarError } from "@/lib/errores";
import { contentDispositionSeguro, cuerpoBinario } from "@/lib/modulos/respuesta-archivo";
import { descripcionCorte } from "@/lib/impuestos/impuestos-dian";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { cargarExcelCargueIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import { textoResumenCompletitudIca } from "@/lib/impuestos/autoreteica/completitud";
import { nombreMes } from "@/lib/impuestos/autoreteica/municipios";
import { excelAutoreteica } from "@/lib/export/autoreteica";
import { registrarExportacion } from "@/lib/auditoria/exportaciones-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUTA_LOG = "GET /api/impuestos/autoreteica/cargues/[id]/excel";

/**
 * Excel de un cargue de AutoReteICA: la completitud a la fecha de corte, una fila por declaración
 * confirmada o por confirmar del cliente y el año y, si tiene el auxiliar de ingresos, la conciliación.
 * Reverifica el permiso, la publicación del módulo y el alcance de lectura sobre el cliente.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUser();
  if (!actor) return new Response("No autorizado", { status: 401 });
  // Primer gate: sin el permiso global (y el módulo publicado) el id no sirve ni para saber si existe.
  const permiso = await autorizarAutoreteica("impuestos:ver");
  if (!permiso.ok) return new Response("No autorizado", { status: 403 });

  const { id } = await params;
  const cargueId = Number(id);
  if (!Number.isSafeInteger(cargueId) || cargueId <= 0) return new Response("Identificador inválido", { status: 400 });

  try {
    const datos = await cargarExcelCargueIca(cargueId);
    if (!datos) return new Response("No encontrado", { status: 404 });
    // Segundo gate: alcance de lectura sobre el cliente (sin revelar si el id existe).
    const alcance = await autorizarAutoreteica("impuestos:ver", { clientId: datos.clienteId, modo: "lectura" });
    if (!alcance.ok) return new Response("No encontrado", { status: 404 });

    const corte = descripcionCorte(datos.anio, datos.mesCorte).replace(/^./, (c) => c.toUpperCase());
    const buffer = await excelAutoreteica(
      { cliente: datos.nombreCliente, nit: datos.nitCliente, anio: datos.anio, corte },
      { completitud: datos.completitud, declaraciones: datos.declaraciones, vencimientos: datos.vencimientos, conciliacion: datos.conciliacion },
    );
    const nombre = `AutoReteICA ${datos.nombreCliente} ${datos.anio}-${String(datos.mesCorte).padStart(2, "0")}.xlsx`;
    await registrarExportacion({
      accion: "EXPORTÓ EXCEL DEL CARGUE AUTORETEICA",
      entidad: `AutoReteICA · ${datos.nombreCliente} · ${datos.anio} corte ${nombreMes(datos.mesCorte)}`,
      detalle: `${corte} · ${textoResumenCompletitudIca(datos.completitud.resumen)}`,
      clientId: datos.clienteId,
      documento: null,
    });
    return new Response(cuerpoBinario(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": contentDispositionSeguro(nombre),
        ...CABECERAS_ARCHIVO_PRIVADO,
      },
    });
  } catch (error) {
    registrarError(RUTA_LOG, error);
    return new Response("No se pudo generar el Excel", { status: 500 });
  }
}
