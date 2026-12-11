import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import prisma from "@/lib/prisma";
import {
  MODULOS_PLATAFORMA,
  MODULOS_PLATAFORMA_KEYS,
  moduloPublicadoParaRol,
  type PlatformModuleState,
} from "@/lib/rbac/modulos-plataforma";

// v4: agregar el módulo `conexiones` al catálogo. La clave versionada invalida
// la entrada anterior del Data Cache, que no incluía el módulo nuevo y por eso
// el sidebar lo ocultaba (el filtro `moduleset.has(modulo)` fallaba) aunque el
// permiso ya estuviera sembrado.
// v5: retirar el módulo `entorno` (su pantalla se consolidó en conexiones).
// v6: `conexiones` pasa a ser publicable (el Superadministrador puede dejarlo
// «En desarrollo» para ocultárselo a los Administradores).
// v7: `dashboard` (Inicio) pasa a ser publicable (20/Oct/2026).
// v8: el módulo `impuestos` reemplaza al prototipo `dian` (31/Oct/2026).
// v9: agregar el módulo `impuestos_municipales` (AutoReteICA, 10/Dic/2026).
export const PUBLICACION_MODULOS_CACHE_TAG = "publicacion-modulos-v9";

async function leerPublicacionBD(): Promise<PlatformModuleState[]> {
  const filas = await prisma.platformModule.findMany({
    orderBy: [{ order: "asc" }, { label: "asc" }],
  });
  const porClave = new Map(filas.map((m) => [m.key, m]));

  return MODULOS_PLATAFORMA.map((def) => {
    const fila = porClave.get(def.key);
    return {
      ...def,
      id: fila?.id,
      label: fila?.label ?? def.label,
      description: fila?.description ?? def.description,
      group: (fila?.group as PlatformModuleState["group"] | undefined) ?? def.group,
      icon: (fila?.icon as PlatformModuleState["icon"] | undefined) ?? def.icon,
      order: fila?.order ?? def.order,
      // El interruptor Publicado/En desarrollo vive en BD; si el módulo es
      // publicable lo decide SIEMPRE el catálogo (código), no la fila legacy.
      enabledForNonAdmins: fila?.enabledForNonAdmins ?? def.enabledForNonAdmins,
      configurableForNonAdmins: def.configurableForNonAdmins,
    };
  }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

// La llave y la etiqueta son la misma constante: con la llave escrita aparte, subir la versión
// no invalidaba la entrada guardada (el Data Cache sobrevive a los despliegues).
const getPublicacionCached = unstable_cache(
  leerPublicacionBD,
  [PUBLICACION_MODULOS_CACHE_TAG],
  { tags: [PUBLICACION_MODULOS_CACHE_TAG], revalidate: 3600 },
);

export const getPublicacionModulos = cache(async (): Promise<PlatformModuleState[]> => {
  // Si no se puede comprobar la publicación, abortar: el catálogo de fábrica
  // podría volver a habilitar un módulo que el administrador dejó oculto.
  return getPublicacionCached();
});

export async function moduloDisponibleParaRol(
  role: string,
  moduleKey: string,
): Promise<boolean> {
  if (!MODULOS_PLATAFORMA_KEYS.has(moduleKey)) return true;
  const estados = await getPublicacionModulos();
  return moduloPublicadoParaRol(role, moduleKey, estados);
}

/**
 * Claves de módulo publicadas para TODOS los usuarios (no solo administradores).
 * Es el alcance del reporte para gerencia: lo que el cliente ya puede operar.
 */
export async function modulosPublicadosParaTodos(): Promise<Set<string>> {
  const estados = await getPublicacionModulos();
  return new Set(estados.filter((m) => m.enabledForNonAdmins).map((m) => m.key));
}

export async function modulosVisiblesParaRol(role: string): Promise<string[]> {
  const estados = await getPublicacionModulos();
  return estados
    .filter((m) => moduloPublicadoParaRol(role, m.key, estados))
    .map((m) => m.key);
}
