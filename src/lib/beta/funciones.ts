// Lectura de las funciones en beta (BD → fábrica), con el mismo patrón que los
// umbrales de alertas: caché de Next invalidada con `updateTag` al cambiarla, y
// si la BD falla (o la tabla aún no existe) manda el valor de fábrica.
import "server-only";
import { unstable_cache } from "next/cache";
import prisma from "@/lib/prisma";
import { CLAVES_FUNCION_BETA, FUNCIONES_BETA, type ClaveFuncionBeta } from "./catalogo";

export const FUNCIONES_BETA_CACHE_TAG = "funciones-beta";

type FilaFuncionBeta = { clave: string; activa: boolean; actualizadoPor: string | null; actualizadoEn: Date };

async function leerFilas(): Promise<FilaFuncionBeta[]> {
  try {
    return await prisma.funcionBeta.findMany({ where: { clave: { in: [...CLAVES_FUNCION_BETA] } } });
  } catch {
    /* BD inaccesible o migración pendiente: valores de fábrica. */
    return [];
  }
}

async function leerEstados(): Promise<Record<ClaveFuncionBeta, boolean>> {
  const porClave = new Map((await leerFilas()).map((f) => [f.clave, f.activa]));
  return Object.fromEntries(FUNCIONES_BETA.map((f) => [f.clave, porClave.get(f.clave) ?? f.defecto])) as Record<ClaveFuncionBeta, boolean>;
}

/** ¿La función en beta está encendida? */
export async function funcionBetaActiva(clave: ClaveFuncionBeta): Promise<boolean> {
  const estados = await unstable_cache(leerEstados, ["funciones-beta-vigentes", ...CLAVES_FUNCION_BETA], { tags: [FUNCIONES_BETA_CACHE_TAG] })();
  return estados[clave] ?? FUNCIONES_BETA.find((f) => f.clave === clave)?.defecto ?? false;
}

export type FuncionBetaVista = {
  clave: ClaveFuncionBeta;
  nombre: string;
  descripcion: string;
  dondeAplica: string;
  activa: boolean;
  defecto: boolean;
  actualizadoPor: string | null;
  actualizadoEn: string | null; // ISO
};

/** Todas las funciones del catálogo con su estado vigente (pantalla de parámetros). */
export async function getFuncionesBetaVista(): Promise<FuncionBetaVista[]> {
  const porClave = new Map((await leerFilas()).map((f) => [f.clave, f]));
  return FUNCIONES_BETA.map((def) => {
    const fila = porClave.get(def.clave);
    return {
      clave: def.clave,
      nombre: def.nombre,
      descripcion: def.descripcion,
      dondeAplica: def.dondeAplica,
      activa: fila?.activa ?? def.defecto,
      defecto: def.defecto,
      actualizadoPor: fila?.actualizadoPor ?? null,
      actualizadoEn: fila?.actualizadoEn ? fila.actualizadoEn.toISOString() : null,
    };
  });
}
