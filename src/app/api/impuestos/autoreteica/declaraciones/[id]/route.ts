import { createHash } from "node:crypto";
import { CABECERAS_ARCHIVO_PRIVADO } from "@/lib/seguridad/cabeceras-archivo";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { registrarError } from "@/lib/errores";
import { contentDispositionSeguro, cuerpoBinario } from "@/lib/modulos/respuesta-archivo";
import { obtenerObjeto } from "@/lib/storage/objetos";
import { tipoArchivoFormulario } from "@/lib/impuestos/retencion/archivo-formulario";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUTA_LOG = "GET /api/impuestos/autoreteica/declaraciones/[id]";

/**
 * Original de una declaración de ICA cargada en AutoReteICA: el PDF o la imagen. Con `?ver=1`
 * («Revisar») se entrega para mostrarlo en el navegador en lugar de descargarlo; solo si los bytes
 * son de verdad un PDF o una imagen.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUser();
  if (!actor) return new Response("No autorizado", { status: 401 });
  // Primer gate: sin el permiso global (y el módulo publicado) el id no sirve ni para saber si existe.
  const permiso = await autorizarAutoreteica("impuestos:ver");
  if (!permiso.ok) return new Response("No autorizado", { status: 403 });

  const { id } = await params;
  const declaracionId = Number(id);
  if (!Number.isInteger(declaracionId) || declaracionId <= 0) return new Response("Identificador inválido", { status: 400 });

  try {
    const d = await prisma.declaracionIcaCargada.findUnique({
      where: { id: declaracionId },
      select: { clienteId: true, nombreArchivo: true, claveObjeto: true, huellaSha256: true, tamanoBytes: true },
    });
    if (!d) return new Response("No encontrado", { status: 404 });
    // Segundo gate: alcance de lectura sobre el cliente (sin revelar si el id existe).
    const alcance = await autorizarAutoreteica("impuestos:ver", { clientId: d.clienteId, modo: "lectura" });
    if (!alcance.ok) return new Response("No encontrado", { status: 404 });
    if (!d.claveObjeto) return new Response("El original no se guardó", { status: 404 });

    const objeto = await obtenerObjeto(d.claveObjeto);
    if (!objeto) return new Response("Original no disponible", { status: 404 });
    const huella = createHash("sha256").update(objeto.cuerpo).digest("hex");
    if (objeto.cuerpo.byteLength !== d.tamanoBytes || huella !== d.huellaSha256) {
      registrarError(`${RUTA_LOG} integridad`, new Error(`El objeto de la declaración de ICA ${declaracionId} no coincide con su huella.`));
      return new Response("El original no supera la verificación de integridad", { status: 409 });
    }
    // El tipo sale de los bytes del original (PDF o imagen), no del nombre.
    const tipo = tipoArchivoFormulario(objeto.cuerpo);
    const ver = new URL(request.url).searchParams.get("ver") === "1" && tipo != null;
    const disposicion = contentDispositionSeguro(d.nombreArchivo);
    return new Response(cuerpoBinario(objeto.cuerpo), {
      headers: {
        "Content-Type": tipo?.mime ?? "application/octet-stream",
        "Content-Length": String(objeto.cuerpo.byteLength),
        "Content-Disposition": ver ? disposicion.replace(/^attachment/, "inline") : disposicion,
        ...CABECERAS_ARCHIVO_PRIVADO,
      },
    });
  } catch (error) {
    registrarError(RUTA_LOG, error);
    return new Response("No se pudo obtener el original", { status: 500 });
  }
}
