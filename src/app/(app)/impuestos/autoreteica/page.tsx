import { PageHeader } from "@/components/ui";
import { alcanceEscrituraUsuario, alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { anioColombia } from "@/lib/fecha-hora";
import { autorizarAutoreteica, requerirAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { cargarCarguesIca, clientesParaCargueIca } from "@/lib/impuestos/autoreteica/cargues-servidor";
import CarguesIcaClient from "./cargues-client";

/**
 * Impuestos · Municipios › **AutoReteICA**: los cargues de declaraciones municipales de ICA, uno por
 * cliente y fecha de corte, con su completitud («61 de 84» períodos completos y los que quedan por
 * confirmar, con la misma lógica de la pantalla del cargue). Todos consultan los cargues de su cartera con `impuestos:ver`; crean
 * cargues quienes tienen `impuestos:cargar` y alcance de escritura sobre el cliente, y los eliminan
 * quienes tienen `impuestos:eliminar`. La pantalla se publica con el módulo «Impuestos municipales».
 */
export default async function AutoreteicaPage() {
  await requerirAutoreteica("impuestos:ver");
  const [lectura, escritura, puedeCrear, puedeEliminar] = await Promise.all([
    alcanceLecturaUsuario(),
    alcanceEscrituraUsuario(),
    autorizarAutoreteica("impuestos:cargar").then((r) => r.ok),
    autorizarAutoreteica("impuestos:eliminar").then((r) => r.ok),
  ]);
  const [cargues, clientes] = await Promise.all([
    cargarCarguesIca(lectura.todos ? null : lectura.clientIds),
    puedeCrear ? clientesParaCargueIca(escritura.todos ? null : escritura.clientIds) : Promise.resolve([]),
  ]);
  // La acción vuelve a verificar permiso y alcance; aquí solo se decide si se muestra la papelera.
  const conEscritura = (clienteId: number) => escritura.todos || escritura.clientIds.includes(clienteId);
  const eliminables = puedeEliminar ? cargues.filter((c) => conEscritura(c.clienteId)).map((c) => c.id) : [];

  return (
    <div>
      <PageHeader
        title="AutoReteICA"
        subtitle="Declaraciones municipales de autorretención y retención de ICA, por cliente y fecha de corte. En cada cargue se agregan las declaraciones de cada municipio; la IA las lee y quedan por confirmar."
      />
      <CarguesIcaClient
        cargues={cargues}
        clientes={clientes}
        puedeCrear={puedeCrear && clientes.length > 0}
        eliminables={eliminables}
        anioActual={anioColombia()}
      />
    </div>
  );
}
