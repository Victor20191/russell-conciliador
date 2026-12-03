// Inicio: declaraciones «el cliente no tiene catálogo de conceptos de nómina» que esperan al usuario.
// Solo para quien las aprueba (gerente y socio de la cartera, administradores). También sale con Inicio
// en preparación: no depende de sus indicadores.
import { authorizePermiso } from "@/lib/rbac";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { declaracionesPorAprobar } from "@/lib/modulos/nomina/catalogo-conceptos-servidor";
import { ListaDeclaraciones } from "./lista-declaraciones";

export default async function DeclaracionesPorAprobar() {
  if (!(await authorizePermiso("clientes:configurar")).ok) return null;
  const alcance = await alcanceLecturaUsuario();
  const filas = await declaracionesPorAprobar(alcance.todos ? null : alcance.clientIds);
  return filas.length > 0 ? <ListaDeclaraciones filas={filas} /> : null;
}
