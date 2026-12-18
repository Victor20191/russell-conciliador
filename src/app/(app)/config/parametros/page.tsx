import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { authorizePermiso } from "@/lib/rbac";
import { getUmbralesVista } from "@/lib/parametros/umbrales";
import ParametrosClient from "./parametros-client";
import { FUNCIONES_BETA } from "@/lib/beta/catalogo";
import { getFuncionesBetaVista } from "@/lib/beta/funciones";

export default async function ParametrosPage() {
  // Todos consultan los montos (`parametros:ver`); los editan Gerente, Socio y los
  // administradores (`parametros:administrar`, 19/Oct/2026). Quien edita entra aunque la
  // matriz de la base aún no tenga `parametros:ver` (nuevo: llega con `db:sync:rbac`).
  const [puedeVer, puedeEditar] = await Promise.all([
    authorizePermiso("parametros:ver").then((r) => r.ok),
    authorizePermiso("parametros:administrar").then((r) => r.ok),
  ]);
  // Funciones en beta: cada una la enciende o apaga quien tiene su permiso (hoy,
  // `perfiles_carga:administrar`: administradores). Los demás no ven la sección.
  const permisosBeta = await Promise.all(FUNCIONES_BETA.map((f) => authorizePermiso(f.permiso).then((r) => r.ok)));
  const clavesBeta = new Set(FUNCIONES_BETA.filter((_, i) => permisosBeta[i]).map((f) => f.clave));
  if (!puedeVer && !puedeEditar && clavesBeta.size === 0) redirect("/dashboard");

  const [umbrales, funcionesBeta] = await Promise.all([
    getUmbralesVista(),
    clavesBeta.size > 0 ? getFuncionesBetaVista() : Promise.resolve([]),
  ]);

  return (
    <div>
      <PageHeader
        title="Parámetros de alertas"
        subtitle="Montos a partir de los cuales una diferencia deja de ser un aviso informativo y pasa a contar como alerta, en el balance de comprobación y en los cruces de los módulos. Aplican a toda la plataforma y de inmediato, también sobre lo ya cargado."
      />
      <ParametrosClient umbrales={umbrales} puedeEditar={puedeEditar} funcionesBeta={funcionesBeta.filter((f) => clavesBeta.has(f.clave))} />
    </div>
  );
}
