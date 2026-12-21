import { NextResponse, type NextRequest } from "next/server";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { autorizarAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { calendarioIcaGuardado, catalogoParaComparar, municipiosEnUsoIca } from "@/lib/impuestos/autoreteica/configuracion-servidor";
import { calendariosEmpezadosIca, periodosSinCalendarioIca } from "@/lib/impuestos/autoreteica/vencimientos";
import { crearPlantillaVencimientosIca, nombrePlantillaVencimientosIca } from "@/lib/import/vencimientos-ica";
import { VencimientosIcaSchema } from "@/lib/definitions";
import { mensajeErrorBD } from "@/lib/errores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Un id positivo de la URL, o null si no viene. */
function idDe(valor: string | null): number | null | "invalido" {
  if (valor == null || valor === "") return null;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : "invalido";
}

/**
 * Plantilla del calendario de vencimientos de un año (`?anio=<año>`, y opcionales `&municipio=<id>`
 * y `&cliente=<id>`): trae escritos los calendarios ya cargados y, en blanco, los períodos sin fecha
 * que usan los clientes o que faltan en un calendario ya empezado. Con municipio, solo ese; con
 * cliente, solo sus municipios y su periodicidad.
 */
export async function GET(request: NextRequest) {
  const authz = await autorizarAutoreteica("impuestos:configurar");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });
  const sp = request.nextUrl.searchParams;
  const parsed = VencimientosIcaSchema.safeParse({ anio: sp.get("anio") });
  if (!parsed.success) return NextResponse.json({ message: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
  const { anio } = parsed.data;
  const municipioId = idDe(sp.get("municipio"));
  const clienteId = idDe(sp.get("cliente"));
  if (municipioId === "invalido" || clienteId === "invalido") return NextResponse.json({ message: "Municipio o cliente inválido." }, { status: 400 });
  if (clienteId != null) {
    const alcance = await autorizarAutoreteica("impuestos:configurar", { clientId: clienteId });
    if (!alcance.ok) return NextResponse.json({ message: alcance.message }, { status: 403 });
  }

  try {
    // Los municipios en uso: los del cliente o, sin cliente, los de los clientes de la cartera.
    const alcance = clienteId != null ? null : await alcanceLecturaUsuario();
    const usos = await municipiosEnUsoIca({
      clienteIds: clienteId != null ? [clienteId] : alcance!.todos ? undefined : alcance!.clientIds,
      municipioId: municipioId ?? undefined,
    });
    const [guardados, catalogo] = await Promise.all([
      calendarioIcaGuardado({ anios: [anio], municipioIds: municipioId != null ? [municipioId] : clienteId != null ? [...new Set(usos.map((u) => u.municipioId))] : undefined }),
      catalogoParaComparar(),
    ]);
    // Con cliente, solo la periodicidad con la que declara en cada municipio.
    const delCliente = new Set(usos.map((u) => `${u.municipioId}|${u.periodicidad}`));
    const cargados = clienteId != null ? guardados.filter((g) => delCliente.has(`${g.municipioId}|${g.periodicidad}`)) : guardados;
    const empezados = clienteId != null ? [] : calendariosEmpezadosIca(cargados, anio, new Set(catalogo.filter((m) => m.activo).map((m) => m.id)));
    const faltantes = periodosSinCalendarioIca([...usos, ...empezados], cargados, anio).map((f) => ({ nombre: f.nombre, departamento: f.departamento, periodicidad: f.periodicidad, mesFinal: f.mesFinal }));

    const buffer = await crearPlantillaVencimientosIca({ anio, cargados, faltantes, catalogo: catalogo.filter((m) => m.activo) });
    const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nombrePlantillaVencimientosIca(anio)}"`,
        "Cache-Control": "no-store",
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("plantillaVencimientosIca", e) }, { status: 500 });
  }
}
