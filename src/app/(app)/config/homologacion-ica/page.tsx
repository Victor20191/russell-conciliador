import { PageHeader } from "@/components/ui";
import { autorizarAutoreteica, requerirAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import { cargarHomologacionesIca, municipiosParaHomologarIca } from "@/lib/impuestos/autoreteica/homologacion-servidor";
import HomologacionIcaClient from "./homologacion-ica-client";

/**
 * Configuración › **Homologación de campos ICA** (AutoReteICA · Fase 3): el inventario global de qué
 * rótulo de cada municipio va a qué campo. Se llena solo al confirmar declaraciones.
 *
 * Consultan quienes tienen `impuestos:ver`; editan, agregan y eliminan Gerente, Socio y
 * administradores con `impuestos:configurar`. La pantalla se publica con el módulo «Impuestos
 * municipales». Editar no cambia las declaraciones ya confirmadas.
 */
export default async function HomologacionIcaPage() {
  await requerirAutoreteica("impuestos:ver");
  const [homologaciones, puedeConfigurar] = await Promise.all([cargarHomologacionesIca(), autorizarAutoreteica("impuestos:configurar").then((r) => r.ok)]);
  const municipios = puedeConfigurar ? await municipiosParaHomologarIca() : [];

  return (
    <div>
      <PageHeader
        title="Homologación de campos ICA"
        subtitle="Qué rótulo de cada municipio va a qué campo de AutoReteICA. Se aprende al confirmar las declaraciones y sirve para todos los clientes que declaran en ese municipio: la próxima lectura lo propone sola. Editarla no cambia las declaraciones ya confirmadas."
      />
      <HomologacionIcaClient homologaciones={homologaciones} municipios={municipios} puedeConfigurar={puedeConfigurar} />
    </div>
  );
}
