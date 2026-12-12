import "server-only";
import prisma from "@/lib/prisma";
import { compararRenglonHomologacionIca, partesLlaveIca } from "./homologacion";
import type { FilaHomologacionIca } from "./pantalla";

// Consultas de «Homologación de campos ICA» (/config/homologacion-ica). El inventario es global: un
// rótulo de un municipio sirve para todos los clientes que declaran allí.

/** Todas las homologaciones: por municipio y, en cada uno, en el orden del formulario. */
export async function cargarHomologacionesIca(): Promise<FilaHomologacionIca[]> {
  const filas = await prisma.homologacionCampoIca.findMany({
    select: {
      id: true,
      municipioId: true,
      llave: true,
      rotulo: true,
      columna: true,
      renglonVisto: true,
      campo: true,
      origen: true,
      usos: true,
      ultimoUsoEn: true,
      actualizadoPor: true,
      actualizadoEn: true,
      municipio: { select: { nombre: true, departamento: true } },
    },
  });
  return filas
    .map((h) => ({
      id: h.id,
      municipioId: h.municipioId,
      municipio: h.municipio.nombre,
      departamento: h.municipio.departamento,
      rotulo: h.rotulo,
      llave: h.llave,
      columna: h.columna,
      aparicion: partesLlaveIca(h.llave).aparicion,
      renglonVisto: h.renglonVisto,
      campo: h.campo,
      origen: h.origen,
      usos: h.usos,
      ultimoUsoEn: h.ultimoUsoEn?.toISOString() ?? null,
      actualizadoPor: h.actualizadoPor,
      actualizadoEn: h.actualizadoEn.toISOString(),
    }))
    .sort((a, b) => a.municipio.localeCompare(b.municipio, "es") || a.departamento.localeCompare(b.departamento, "es") || compararRenglonHomologacionIca(a, b));
}

/** Los municipios del catálogo (activos e inactivos) para agregar una homologación a mano. */
export async function municipiosParaHomologarIca() {
  const filas = await prisma.municipioIca.findMany({ select: { id: true, nombre: true, departamento: true, activo: true } });
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.departamento.localeCompare(b.departamento, "es"));
}
