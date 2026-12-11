"use client";

import { useAnunciarPestanaAyuda } from "@/components/ayuda/contexto";
import { Pestana } from "@/components/pestanas";
import type { ClienteOpcionIca, FilaCatalogoMunicipioIca, FilaMunicipioClienteIca, FilaVencimientoIcaPantalla } from "@/lib/impuestos/autoreteica/pantalla";
import { hrefMunicipiosIca, type TabMunicipiosIca } from "./tabs";
import PestanaMunicipios from "./pestana-municipios";
import PestanaClientes from "./pestana-clientes";
import PestanaVencimientos from "./pestana-vencimientos";

const PESTANAS: { id: TabMunicipiosIca; label: string }[] = [
  { id: "municipios", label: "Municipios" },
  { id: "clientes", label: "Por cliente" },
  { id: "vencimientos", label: "Vencimientos" },
];

export default function MunicipiosIcaClient({
  pestana,
  catalogo,
  municipiosClientes,
  clientes,
  clienteId,
  anio,
  opcionesAnio,
  vencimientos,
  puedeConfigurar,
}: {
  pestana: TabMunicipiosIca;
  catalogo: FilaCatalogoMunicipioIca[];
  municipiosClientes: FilaMunicipioClienteIca[];
  clientes: ClienteOpcionIca[];
  clienteId: number | null;
  anio: number;
  opcionesAnio: number[];
  vencimientos: FilaVencimientoIcaPantalla[];
  puedeConfigurar: boolean;
}) {
  useAnunciarPestanaAyuda(pestana);
  const conteo: Record<TabMunicipiosIca, number | undefined> = {
    municipios: catalogo.filter((m) => m.activo).length,
    clientes: municipiosClientes.filter((m) => m.activo).length,
    vencimientos: clienteId != null ? vencimientos.length : undefined,
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Municipios ICA" className="flex flex-wrap items-center gap-1">
        {PESTANAS.map((p) => (
          <Pestana key={p.id} activa={pestana === p.id} label={p.label} conteo={conteo[p.id]} href={hrefMunicipiosIca({ pestana: p.id, clienteId, anio })} />
        ))}
      </div>
      {pestana === "municipios" && <PestanaMunicipios catalogo={catalogo} puedeConfigurar={puedeConfigurar} />}
      {pestana === "clientes" && (
        <PestanaClientes catalogo={catalogo} municipiosClientes={municipiosClientes} clientes={clientes} clienteId={clienteId} anio={anio} puedeConfigurar={puedeConfigurar} />
      )}
      {pestana === "vencimientos" && (
        <PestanaVencimientos
          municipiosClientes={municipiosClientes}
          clientes={clientes}
          clienteId={clienteId}
          anio={anio}
          opcionesAnio={opcionesAnio}
          vencimientos={vencimientos}
          puedeConfigurar={puedeConfigurar}
        />
      )}
    </div>
  );
}
