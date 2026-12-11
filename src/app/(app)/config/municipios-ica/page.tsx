import prisma from "@/lib/prisma";
import { PageHeader } from "@/components/ui";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { anioColombia } from "@/lib/fecha-hora";
import { autorizarAutoreteica, requerirAutoreteica } from "@/lib/impuestos/autoreteica/acceso-servidor";
import {
  aniosConCalendarioIca,
  cargarCalendarioIcaPantalla,
  cargarCatalogoMunicipiosIca,
  cargarMunicipiosClientesIca,
} from "@/lib/impuestos/autoreteica/configuracion-servidor";
import { esTabMunicipiosIca } from "./tabs";
import MunicipiosIcaClient from "./municipios-ica-client";

/**
 * Configuración › **Municipios ICA** (AutoReteICA · Fase 1): el catálogo de municipios, en qué
 * municipios declara cada cliente y con qué periodicidad, y el calendario de vencimientos de cada
 * municipio (por periodicidad, período y último dígito del NIT).
 *
 * Todos consultan con `impuestos:ver` (los municipios de los clientes de su cartera; los
 * administradores, de todos); agregan, editan y cargan Gerente, Socio y administradores con
 * `impuestos:configurar`. La pantalla se publica con el módulo «Impuestos municipales».
 */
export default async function MunicipiosIcaPage({ searchParams }: { searchParams: Promise<{ pestana?: string; cliente?: string; anio?: string; municipio?: string }> }) {
  await requerirAutoreteica("impuestos:ver");
  const sp = await searchParams;
  const pestana = esTabMunicipiosIca(sp.pestana) ? sp.pestana : "municipios";
  const actual = anioColombia();
  const anioPedido = Number(sp.anio);
  const anio = Number.isInteger(anioPedido) && anioPedido >= 2020 && anioPedido <= 2100 ? anioPedido : actual;

  const [puedeConfigurar, alcance] = await Promise.all([autorizarAutoreteica("impuestos:configurar").then((r) => r.ok), alcanceLecturaUsuario()]);
  const [catalogo, municipiosClientes, clientes, calendario, aniosCargados] = await Promise.all([
    cargarCatalogoMunicipiosIca(),
    cargarMunicipiosClientesIca(alcance),
    prisma.client.findMany({ where: alcance.todos ? {} : { id: { in: alcance.clientIds } }, orderBy: { name: "asc" }, select: { id: true, name: true, nit: true } }),
    cargarCalendarioIcaPantalla(anio),
    aniosConCalendarioIca(),
  ]);

  // El cliente (filtro de Por cliente y de Vencimientos) y el municipio (de Vencimientos) llegan en la URL.
  const clientePedido = Number(sp.cliente);
  const clienteId = clientes.some((c) => c.id === clientePedido) ? clientePedido : null;
  const municipioPedido = Number(sp.municipio);
  const municipioId = catalogo.some((m) => m.id === municipioPedido) ? municipioPedido : null;
  const opcionesAnio = [...new Set([...aniosCargados, actual - 1, actual, actual + 1, anio])].sort((a, b) => b - a);

  return (
    <div>
      <PageHeader
        title="Municipios ICA"
        subtitle="Municipios y distritos donde los clientes declaran ICA (AutoReteICA): el catálogo, en qué municipios declara cada cliente y con qué periodicidad, y el calendario de vencimientos de cada municipio por último dígito del NIT. Los municipios se pueden agregar a mano o crear con la carga masiva por cliente; los vencimientos se cargan por partes con la plantilla del calendario, uno o varios municipios a la vez."
      />
      <MunicipiosIcaClient
        pestana={pestana}
        catalogo={catalogo}
        municipiosClientes={municipiosClientes}
        clientes={clientes}
        clienteId={clienteId}
        anio={anio}
        opcionesAnio={opcionesAnio}
        municipioId={municipioId}
        calendario={calendario}
        puedeConfigurar={puedeConfigurar}
      />
    </div>
  );
}
