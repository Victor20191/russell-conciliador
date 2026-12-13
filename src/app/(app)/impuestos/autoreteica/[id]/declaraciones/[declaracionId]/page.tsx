import { notFound } from "next/navigation";
import { BackLink, PageHeader } from "@/components/ui";
import { MODELO_EXTRACCION } from "@/lib/anthropic";
import { autorizarAutoreteica, requerirAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { cargarRevisionIca } from "@/lib/impuestos/autoreteica/revision-servidor";
import RevisarDeclaracionIcaClient from "./revisar-client";

/**
 * «Revisar» una declaración de AutoReteICA (`/impuestos/autoreteica/<cargue>/declaraciones/<id>`): el
 * original a un lado, la cabecera, los campos de la declaración y todos los renglones leídos, con los controles
 * recalculados a cada cambio. Consultan quienes tienen `impuestos:ver` y alcance de lectura sobre el
 * cliente; revisan, confirman, pasan a otro municipio, leen de nuevo con el modelo capaz y descartan
 * quienes tienen `impuestos:cargar`
 * y alcance de escritura; corregir un valor, el año o el período pide además `impuestos:editar`, y
 * descartar una confirmada, `impuestos:eliminar`.
 */
export default async function RevisarDeclaracionIcaPage({ params }: { params: Promise<{ id: string; declaracionId: string }> }) {
  await requerirAutoreteica("impuestos:ver");
  const p = await params;
  const cargueId = Number(p.id);
  const declaracionId = Number(p.declaracionId);
  if (!Number.isSafeInteger(cargueId) || cargueId <= 0 || !Number.isSafeInteger(declaracionId) || declaracionId <= 0) notFound();
  const revision = await cargarRevisionIca(cargueId, declaracionId);
  if (!revision) notFound();
  // Sin alcance de lectura sobre el cliente, la declaración no existe para quien consulta.
  const lectura = await autorizarAutoreteica("impuestos:ver", { clientId: revision.clienteId, modo: "lectura" });
  if (!lectura.ok) notFound();
  const opciones = { clientId: revision.clienteId, modo: "escritura" as const };
  const [cargar, editar, eliminar] = await Promise.all([
    autorizarAutoreteica("impuestos:cargar", opciones),
    autorizarAutoreteica("impuestos:editar", opciones),
    autorizarAutoreteica("impuestos:eliminar", opciones),
  ]);

  return (
    <div>
      <div className="mb-3">
        <BackLink href={`/impuestos/autoreteica/${revision.cargueId}`} label={`Cargue de ${revision.nombreCliente}`} />
      </div>
      <PageHeader
        title={`Revisar · ${revision.municipio}`}
        subtitle={`${revision.nombreCliente} · ${revision.nombreArchivo}. Compara con el original, clasifica los renglones y resuelve lo pendiente: los controles se recalculan con cada cambio.`}
      />
      <RevisarDeclaracionIcaClient
        key={revision.version}
        revision={revision}
        puedeCargar={cargar.ok}
        puedeEditar={cargar.ok && editar.ok}
        puedeEliminar={eliminar.ok}
        modeloCapaz={MODELO_EXTRACCION}
      />
    </div>
  );
}
