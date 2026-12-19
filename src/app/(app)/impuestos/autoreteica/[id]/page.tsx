import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { autorizarAutoreteica, requerirAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { cargarCargueIca, municipiosOpcionesIca, periodicidadesDelClienteIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import CargueIcaClient from "./cargue-client";

/**
 * Un cargue de AutoReteICA (`/impuestos/autoreteica/<id>`), en cinco pestañas: «Municipios» (los
 * municipios del cliente con sus declaraciones del año, las que quedaron por confirmar —cada una se
 * abre en «Revisar»— y las confirmadas), «Completitud» (cada período esperado hasta el corte),
 * «Oportunidad» (las fechas y si se presentó a tiempo), «Valores» (los campos de dinero de las
 * confirmadas que cuentan) y «Conciliación» (los ingresos del auxiliar del cliente frente a la base
 * declarada, en total y por municipio), con el Excel del cargue. Consultan y
 * descargan el Excel quienes tienen `impuestos:ver` y alcance de lectura sobre el cliente; agregan
 * documentos, incluyen o retiran municipios, registran la causal de un período sin declaración,
 * adjuntan el auxiliar de ingresos, asignan los centros de costo,
 * confirman y descartan las por confirmar quienes tienen `impuestos:cargar` y alcance de escritura;
 * excluyen cuentas de la base y ponen marcas a las diferencias quienes tienen `impuestos:editar`, y
 * descartan una confirmada quienes tienen `impuestos:eliminar`.
 */
export default async function CargueIcaPage({ params }: { params: Promise<{ id: string }> }) {
  await requerirAutoreteica("impuestos:ver");
  const cargueId = Number((await params).id);
  if (!Number.isSafeInteger(cargueId) || cargueId <= 0) notFound();
  const cargue = await cargarCargueIca(cargueId);
  if (!cargue) notFound();
  // Sin alcance de lectura sobre el cliente, el cargue no existe para quien consulta.
  const lectura = await autorizarAutoreteica("impuestos:ver", { clientId: cargue.clienteId, modo: "lectura" });
  if (!lectura.ok) notFound();
  const [cargar, editar, eliminar] = await Promise.all([
    autorizarAutoreteica("impuestos:cargar", { clientId: cargue.clienteId, modo: "escritura" }),
    autorizarAutoreteica("impuestos:editar", { clientId: cargue.clienteId, modo: "escritura" }),
    autorizarAutoreteica("impuestos:eliminar", { clientId: cargue.clienteId, modo: "escritura" }),
  ]);
  const puedeCargar = cargar.ok;
  const [municipios, periodicidades] = puedeCargar
    ? await Promise.all([municipiosOpcionesIca(), periodicidadesDelClienteIca(cargue.clienteId)])
    : [[], {}];

  return (
    <div>
      <PageHeader
        title={`AutoReteICA · ${cargue.nombreCliente}`}
        subtitle="Los municipios del cliente con sus declaraciones de ICA del año y la completitud a la fecha de corte. Agrega los documentos de cada municipio: la IA los lee, los controla y quedan por confirmar."
      />
      <CargueIcaClient cargue={cargue} puedeCargar={puedeCargar} puedeMarcar={editar.ok} puedeEliminar={eliminar.ok} municipiosCatalogo={municipios} periodicidadesCliente={periodicidades} />
    </div>
  );
}
