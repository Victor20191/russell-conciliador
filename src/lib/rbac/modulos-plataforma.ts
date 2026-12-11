import type { IconName } from "@/components/icons";

export type PlatformModuleKey =
  | "dashboard"
  | "balance"
  | "mapeo"
  | "conciliaciones"
  | "modulos_datos"
  | "impuestos"
  | "impuestos_municipales"
  | "auditoria"
  | "clientes"
  | "maestros"
  | "usuarios"
  | "modulos"
  | "roles"
  | "publicacion_modulos"
  | "novedades"
  | "estructura"
  | "prompts"
  | "parametros"
  | "perfiles_carga"
  | "soporte"
  | "conexiones";

export type PlatformModuleDefinition = {
  key: PlatformModuleKey;
  label: string;
  description: string;
  group: "Trabajo" | "Configuración";
  icon: IconName;
  order: number;
  enabledForNonAdmins: boolean;
  configurableForNonAdmins: boolean;
};

export type PlatformModuleState = PlatformModuleDefinition & {
  id?: number;
};

export const ROL_SUPERADMINISTRADOR = "Superadministrador";
export const ROLES_ADMINISTRATIVOS = ["Administrador", ROL_SUPERADMINISTRADOR] as const;

export function esRolAdministrativo(role: string | null | undefined): boolean {
  return !!role && ROLES_ADMINISTRATIVOS.includes(role as (typeof ROLES_ADMINISTRATIVOS)[number]);
}

export function esSuperadministrador(role: string | null | undefined): boolean {
  return role === ROL_SUPERADMINISTRADOR;
}

export const MODULOS_PLATAFORMA: PlatformModuleDefinition[] = [
  {
    // Publicable desde el 20/Oct/2026 (sus indicadores aún no son reales). `/dashboard` sigue siendo
    // la página de llegada de todos (login, raíz y cualquier permiso denegado): en desarrollo NO
    // redirige —sería un bucle— sino que muestra una bienvenida con accesos (`inicio-en-preparacion.tsx`).
    key: "dashboard",
    label: "Inicio",
    description: "Resumen operativo de la plataforma.",
    group: "Trabajo",
    icon: "home",
    order: 10,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "balance",
    label: "Balance de comprobación",
    description: "Carga, versionamiento y consulta del balance por cliente.",
    group: "Trabajo",
    icon: "doc",
    order: 20,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "mapeo",
    label: "Mapeo plan estándar",
    description: "Parametrización de cuentas contra el plan estándar Russell.",
    group: "Configuración",
    icon: "settings",
    order: 125,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "conciliaciones",
    label: "Conciliaciones",
    description: "Cruces entre contabilidad y módulos auxiliares.",
    group: "Trabajo",
    icon: "play",
    order: 50,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "modulos_datos",
    label: "Módulos de conciliación",
    description: "Carga e importación de los módulos auxiliares (Inventarios, y a futuro Activos Fijos, Cartera, CxP, Ingresos, Nómina).",
    group: "Trabajo",
    icon: "box",
    order: 55,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    // Reemplaza al prototipo «dian» (31/Oct/2026). Nace EN DESARROLLO: sin fila en la BD rige este
    // valor, así que solo lo ve el Superadministrador hasta que lo publique. Oculta las tres entradas
    // del menú: Retención en la fuente, Mapeo cuentas DIAN y Calendario tributario.
    key: "impuestos",
    label: "Impuestos DIAN",
    description: "Retención en la fuente (formularios 350 y 490) e IVA (formularios 300 y 490) contra el balance del corte, y los anticipos bimestrales del Régimen Simple (recibos 2593 y 490 concepto 27).",
    group: "Trabajo",
    icon: "tax",
    order: 60,
    enabledForNonAdmins: false,
    configurableForNonAdmins: true,
  },
  {
    // AutoReteICA (D4, 10/Dic/2026): ICA municipal, separado de «Impuestos DIAN» para publicarlo por su
    // cuenta. Nace EN DESARROLLO: sin fila en la BD rige este valor, así que solo lo ve el
    // Superadministrador hasta que lo publique. Usa los permisos impuestos:*; la página y las acciones
    // revisan además esta publicación (`src/lib/impuestos/autoreteica/acceso-servidor.ts`).
    key: "impuestos_municipales",
    label: "Impuestos municipales",
    description: "AutoReteICA: municipios donde declara cada cliente, su periodicidad y los vencimientos; luego, el cargue de las declaraciones de autorretención de ICA y su completitud al corte.",
    group: "Trabajo",
    icon: "building",
    order: 61,
    enabledForNonAdmins: false,
    configurableForNonAdmins: true,
  },
  {
    key: "auditoria",
    label: "Auditoría",
    description: "Registro de actividad del sistema.",
    group: "Configuración",
    icon: "log",
    order: 100,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "clientes",
    label: "Clientes",
    description: "Administración de clientes y parámetros de negocio.",
    group: "Configuración",
    icon: "users",
    order: 110,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "maestros",
    label: "Maestros",
    description: "Catálogos base de responsables, ERP y sectores.",
    group: "Configuración",
    icon: "box",
    order: 120,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "usuarios",
    label: "Usuarios",
    description: "Administración de cuentas de usuario.",
    group: "Configuración",
    icon: "users",
    order: 140,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "modulos",
    label: "Módulos y campos",
    description: "Campos estándar por módulo de conciliación.",
    group: "Configuración",
    icon: "box",
    order: 150,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "roles",
    label: "Permisos por rol",
    description: "Matriz de permisos por cargo.",
    group: "Configuración",
    icon: "settings",
    order: 160,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    key: "publicacion_modulos",
    label: "Publicación de módulos",
    description: "Control de visibilidad para usuarios no superadministradores.",
    group: "Configuración",
    icon: "eye",
    order: 170,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    // Admin-only: NO se publica a no-administradores (enabled=false) y NO es
    // configurable desde Publicación de módulos (configurable=false), de modo
    // que el toggle queda inerte y la única barrera es el permiso novedades:ver
    // (SOLO_ADMIN). Con configurable=false, moduloPublicadoParaRol devuelve true
    // para todos, pero el filtro de permiso lo mantiene admin-only.
    key: "novedades",
    label: "Novedades",
    description: "Changelog y control de versiones de la plataforma.",
    group: "Configuración",
    icon: "bell",
    order: 180,
    enabledForNonAdmins: false,
    configurableForNonAdmins: false,
  },
  {
    // Admin-only, igual que novedades: la visibilidad la gobierna el permiso
    // estructura:ver (SOLO_ADMIN); la publicación de módulos queda inerte
    // (configurable=false ⇒ moduloPublicadoParaRol devuelve true para todos).
    key: "estructura",
    label: "Estructura",
    description: "Mapa de la organización: socios, gerentes, seniors, staff y los clientes que atienden.",
    group: "Configuración",
    icon: "users",
    order: 190,
    enabledForNonAdmins: false,
    configurableForNonAdmins: false,
  },
  {
    // Solo-Superadministrador: la visibilidad la gobierna el permiso
    // prompts:administrar (SOLO_SUPERADMIN); la publicación de módulos queda
    // inerte (configurable=false ⇒ moduloPublicadoParaRol devuelve true).
    key: "prompts",
    label: "Prompts de IA",
    description: "Instrucciones de sistema que la plataforma envía a la IA (extracción de balances y mapeo de cuentas).",
    group: "Configuración",
    icon: "ai",
    order: 200,
    enabledForNonAdmins: false,
    configurableForNonAdmins: false,
  },
  {
    // La visibilidad la gobiernan los permisos: `parametros:ver` (todos, desde el
    // 19/Oct/2026) y `parametros:administrar` (Gerente, Socio y administradores); la
    // publicación de módulos queda inerte (configurable=false ⇒ moduloPublicadoParaRol
    // devuelve true para todos).
    key: "parametros",
    label: "Parámetros de alertas",
    description: "Umbrales que separan los avisos informativos de las alertas accionables del balance.",
    group: "Configuración",
    icon: "settings",
    order: 210,
    enabledForNonAdmins: false,
    configurableForNonAdmins: false,
  },
  {
    // Admin-only por permiso (`perfiles_carga:administrar` → SOLO_ADMIN), y además
    // publicable: el Superadministrador puede dejarlo «En desarrollo» para que ni
    // los Administradores lo vean en el menú hasta publicarlo.
    key: "perfiles_carga",
    label: "Perfiles de carga",
    description: "Formatos memorizados, correcciones por cuenta y preferencias con las que la plataforma lee los balances y los archivos de módulos (Inventarios, Cartera, CxP, Ingresos, Activos Fijos, Nómina) de cada cliente.",
    group: "Configuración",
    icon: "ai",
    order: 220,
    enabledForNonAdmins: false,
    configurableForNonAdmins: true,
  },
  {
    // Admin-only por permiso (conexiones:ver / conexiones:administrar →
    // SOLO_ADMIN), pero PUBLICABLE: el Superadministrador puede dejarlo «En
    // desarrollo» para ocultárselo a los Administradores mientras la
    // integración se termina. Los demás roles nunca lo ven (no tienen permiso).
    key: "conexiones",
    label: "Conexiones e integraciones",
    description: "Credenciales externas por conexión (correo, almacenamiento, API, webhook) con prueba y ejecución.",
    group: "Configuración",
    icon: "link",
    order: 226,
    enabledForNonAdmins: true,
    configurableForNonAdmins: true,
  },
  {
    // Visible para todos los roles con `soporte:ver`. La publicación queda
    // inerte (configurable=false ⇒ moduloPublicadoParaRol devuelve true);
    // la bandeja completa sigue siendo `soporte:administrar` (SOLO_ADMIN).
    key: "soporte",
    label: "Ayuda",
    description: "Novedades reportadas por los usuarios para que Xentria las gestione.",
    group: "Trabajo",
    icon: "help",
    order: 55,
    enabledForNonAdmins: true,
    configurableForNonAdmins: false,
  },
];

export const MODULOS_PLATAFORMA_KEYS = new Set<string>(MODULOS_PLATAFORMA.map((m) => m.key));

const DEFAULT_BY_KEY = new Map<string, PlatformModuleDefinition>(
  MODULOS_PLATAFORMA.map((m) => [m.key, m]),
);

/**
 * Permisos cuya PUBLICACIÓN la decide otro módulo que el de su código. Cerrar y desbloquear
 * la conciliación en firme se llaman `conciliaciones:*`, pero se ejercen en la pestaña Cruce
 * contable de «Módulos de conciliación»: si dependieran de «Conciliaciones» (las pantallas
 * antiguas, en desarrollo en producción desde el 9/Jun/2026), el Senior y el Gerente quedaban
 * bloqueados aunque la matriz se los concediera y solo el Superadministrador podía cerrar
 * (corregido el 19/Oct/2026). El permiso y la matriz no cambian: solo la publicación que se mira.
 */
const MODULO_PUBLICACION_POR_PERMISO: Readonly<Record<string, string>> = {
  "conciliaciones:cerrar": "modulos_datos",
  "conciliaciones:desbloquear": "modulos_datos",
};

/** Módulo cuya publicación habilita el permiso (por defecto, el prefijo de su código). */
export function moduloDelPermiso(permiso: string): string {
  return MODULO_PUBLICACION_POR_PERMISO[permiso] ?? permiso.split(":")[0] ?? "";
}

export function moduloPublicadoParaRol(
  role: string,
  moduleKey: string,
  states: Iterable<Pick<PlatformModuleState, "key" | "enabledForNonAdmins" | "configurableForNonAdmins">>,
): boolean {
  if (esSuperadministrador(role)) return true;
  const estado = [...states].find((m) => m.key === moduleKey);
  const definicion = estado ?? DEFAULT_BY_KEY.get(moduleKey);
  if (!definicion) return true;
  if (!definicion.configurableForNonAdmins) return true;
  return definicion.enabledForNonAdmins;
}
