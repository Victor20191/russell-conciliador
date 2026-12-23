import * as z from "zod";
import { limpiarCedula, MENSAJE_CEDULA_OBLIGATORIA, rolExigeCedula } from "@/lib/usuarios/cedula";
import type { EntradaHistorial } from "@/lib/soporte-historial";
import { tieneDigitosNit } from "@/lib/nit";
import { DIAS_ALERTA_VENCIMIENTO_MAXIMO, DIAS_ALERTA_VENCIMIENTO_MINIMO } from "@/lib/modulos/cartera/dias-alerta-vencimiento";
import { ESTADOS_TICKET, esUrlHttp } from "@/lib/soporte-estados";
import { DECISIONES_VALIDACION } from "@/lib/soporte-validacion";
import { SpecCargaSchema } from "@/lib/balance/extraccion/esquema";
import { CLAVES_FUNCION_BETA } from "@/lib/beta/catalogo";
import { SpecModuloSchema } from "@/lib/modulos/extraccion/esquema";
import { motivoFechaFutura, motivoMesesCompletos } from "@/lib/fecha-cargue";
import { esFechaDespliegueValida } from "@/lib/novedades/despliegue";
import { CLAVES_CALENDARIO, type FormularioCalendario } from "@/lib/impuestos/calendario";
import { MAX_NOTA_MUNICIPIO_CLIENTE, PERIODICIDADES_ICA } from "@/lib/impuestos/autoreteica/municipios";
import { CLAVES_CAMPOS_REVISION_ICA, CLAVES_CLASIFICACION_ICA } from "@/lib/impuestos/autoreteica/campos";
import { TIPOS_SANCION_ICA } from "@/lib/impuestos/autoreteica/sanciones";
import { tieneCaracteresDeControl } from "@/lib/notificaciones/destinatarios";
import {
  DIAS_PERIODO_MAXIMO,
  DIAS_PERIODO_MINIMO,
  DIAS_PERIODO_POR_DEFECTO,
  MODO_PERIODO_POR_DEFECTO,
  MODOS_PERIODO,
} from "@/lib/notificaciones/programacion";

export const LoginSchema = z.object({
  email: z.email({ error: "Ingresa un correo válido." }).trim().toLowerCase(),
  password: z
    .string()
    .min(1, { error: "La contraseña es obligatoria." })
    .max(1024, { error: "La contraseña es demasiado larga." }),
});

export type LoginState =
  | {
      errors?: {
        email?: string[];
        password?: string[];
      };
      message?: string;
    }
  | undefined;

export type SessionPayload = {
  userId: number;
  role: string;
  sessionVersion: number;
  expiresAt: string; // ISO
};

// Estado genérico de las Server Actions usadas con useActionState.
export type ActionState = {
  ok?: boolean;
  errors?: Record<string, string[]>;
  message?: string;
};

export const SupportTicketCreateSchema = z.object({
  firstName: z.string().trim().min(2, { error: "Ingresa tu nombre." }).max(80, { error: "El nombre es demasiado largo." }),
  lastName: z.string().trim().min(2, { error: "Ingresa tu apellido." }).max(80, { error: "El apellido es demasiado largo." }),
  subject: z.string().trim().min(5, { error: "Describe brevemente el motivo del ticket." }).max(160, { error: "El asunto es demasiado largo." }),
  description: z.string().trim().min(10, { error: "Cuéntanos con un poco más de detalle qué ocurrió." }).max(5000, { error: "La descripción es demasiado larga." }),
  // Campo trampa: los navegadores reales lo dejan vacio. Evita altas basicas de
  // bots sin pedir CAPTCHA ni crear friccion para el usuario.
  website: z.string().max(0, { error: "No fue posible enviar el ticket." }),
});

export const SupportTicketSolutionSchema = z.object({
  ticketId: z.coerce.number({ error: "Ticket inválido." }).int().positive({ error: "Ticket inválido." }),
  updatedAt: z.string().datetime({ offset: true, error: "La versión del ticket no es válida." }),
  solution: z.string().trim().min(10, { error: "Explica cómo se solucionó la solicitud." }).max(5000, { error: "La solución es demasiado larga." }),
});

export const SupportTicketInternalCreateSchema = z.object({
  subject: z.string().trim().min(5, { error: "Describe brevemente el motivo de la novedad." }).max(160, { error: "El asunto es demasiado largo." }),
  description: z.string().trim().min(10, { error: "Cuéntanos con un poco más de detalle qué ocurrió." }).max(5000, { error: "La descripción es demasiado larga." }),
  routeKey: z.string().trim().min(1, { error: "Selecciona la ruta donde ocurre la novedad." }).max(160),
  menuKey: z.string().trim().min(1, { error: "Selecciona el menú de esa ruta." }).max(160),
  pageUrl: z
    .string()
    .trim()
    .min(1, { error: "Pega la URL de la pantalla donde ocurre la novedad." })
    .max(2000, { error: "La URL es demasiado larga." })
    .refine(esUrlHttp, { error: "Pega la URL completa, tal como aparece en la barra del navegador (https://…)." }),
});

export const SupportTicketStatusSchema = z
  .object({
    ticketId: z.coerce.number({ error: "Ticket inválido." }).int().positive({ error: "Ticket inválido." }),
    updatedAt: z.string().datetime({ offset: true, error: "La versión del ticket no es válida." }),
    status: z.enum(ESTADOS_TICKET, {
      error: "El estado no es válido.",
    }),
    // Si «Resuelto» exige la solución lo decide `cambiarEstadoTicket` con el ticket a la vista:
    // solo cuando aún no tiene respuesta oficial.
    solution: z.string().trim().max(5000, { error: "La solución es demasiado larga." }).optional(),
  });

/**
 * Una sola pasada de gestión desde la bandeja de Xentria: el texto que se le
 * escribe a quien reportó Y el estado en que queda el ticket.
 *
 * Antes eran dos formularios con dos cajas de texto que, para quien gestiona,
 * hacían lo mismo (escribir algo que el usuario va a leer). Aquí el texto es
 * UNO solo y su destino lo decide la transición de estado, no un campo aparte:
 * al pasar a «Resuelto» queda como la respuesta oficial; en cualquier otro caso
 * entra al hilo como mensaje. Las reglas que dependen del estado GUARDADO se
 * revalidan en la Server Action, que es la única que lo conoce.
 */
export const SupportTicketGestionSchema = z.object({
  ticketId: z.coerce.number({ error: "Ticket inválido." }).int().positive({ error: "Ticket inválido." }),
  updatedAt: z.string().datetime({ offset: true, error: "La versión del ticket no es válida." }),
  status: z.enum(ESTADOS_TICKET, {
    error: "El estado no es válido.",
  }),
  texto: z.string().trim().max(5000, { error: "El texto es demasiado largo." }).optional(),
});

/**
 * Respuesta de quien reportó a una novedad en «Validación del usuario». Guard por
 * estado (no por `updatedAt`): lo único que importa es que siga en validación.
 * Si el comentario es obligatorio lo decide `validarComentarioValidacion`.
 */
export const SupportTicketValidacionSchema = z.object({
  ticketId: z.coerce.number({ error: "Reporte inválido." }).int().positive({ error: "Reporte inválido." }),
  decision: z.enum(DECISIONES_VALIDACION, { error: "Elige si la solución funciona o no." }),
  comentario: z.string().trim().max(5000, { error: "El comentario es demasiado largo." }).optional(),
});

export const SupportTicketDeleteSchema = z.object({
  ticketId: z.coerce.number({ error: "Ticket inválido." }).int().positive({ error: "Ticket inválido." }),
  // Confirmación explícita: el borrado es irreversible y arrastra las imágenes.
  code: z.string().trim().min(1, { error: "Ticket inválido." }).max(40, { error: "Ticket inválido." }),
});

/**
 * Nota de seguimiento de un ticket. A diferencia de la solución oficial, se
 * puede agregar SIEMPRE — incluido después de cerrar el ticket — y no lleva
 * `updatedAt`: es un apunte nuevo, no la edición de algo existente, así que no
 * hay versión que pisar.
 */
export const SupportTicketMessageSchema = z.object({
  ticketId: z.coerce.number({ error: "Ticket inválido." }).int().positive({ error: "Ticket inválido." }),
  body: z
    .string()
    .trim()
    .min(5, { error: "Escribe el mensaje que quieres enviar." })
    .max(5000, { error: "El mensaje es demasiado largo." }),
});

export const SupportTicketDetailSchema = z.object({
  ticketId: z.coerce.number({ error: "Reporte inválido." }).int().positive({ error: "Reporte inválido." }),
});

/** Una nota del hilo de seguimiento, ya lista para pintar. */
/** Detalle de una novedad tal como lo pinta el modal de `/reportes`. Las fechas
 * viajan como ISO porque el modal es un componente cliente.
 *
 * El `historial` llega ARMADO desde el servidor (`construirHistorialTicket`) y no
 * como piezas sueltas: es el mismo hilo que pintan las páginas RSC, así que el
 * modal no puede contar otra historia por reordenar distinto. */
export type DetalleTicket = {
  id: number;
  code: string;
  subject: string;
  reportante: string;
  ubicacion: string | null;
  pageUrl: string | null;
  status: string;
  createdAt: string;
  /** Guard optimista de `gestionarTicket`: la misma caja de gestión que usa
   * `/config/soporte/[id]` se reutiliza en el modal de `/reportes`, así que el
   * modal necesita este valor para poder gestionar sin salir de Ayuda. */
  updatedAt: string;
  /** Si el ticket ya tiene una respuesta oficial (`solution`): decide si el
   * próximo texto se vuelve la respuesta o queda como un mensaje más. */
  tieneRespuesta: boolean;
  adjuntos: { id: number; fileName: string }[];
  historial: EntradaHistorial[];
  /** Si quien mira puede responder en el hilo (Xentria, o el autor del ticket). */
  puedeEscribir: boolean;
  /** Novedad pública (sin cuenta que la creara): nadie puede validarla en la plataforma. */
  esPublica: boolean;
  /** Quien mira es quien la reportó y está en «Validación del usuario»: puede responder si funciona. */
  puedeValidar: boolean;
  /** En «Validación del usuario»: cuándo se da por resuelta sin respuesta (ISO). */
  validacionVenceEl: string | null;
};

export type DetalleTicketState =
  | { ok: true; ticket: DetalleTicket }
  | { ok: false; message: string };

export type SupportTicketCreateState = ActionState & {
  code?: string;
  trackingUrl?: string;
};

export type SupportTicketInternalCreateState = ActionState & {
  ticketId?: number;
  code?: string;
};

export const ModuleFieldSchema = z.object({
  moduleId: z.coerce.number().int().positive(),
  key: z
    .string()
    .min(1, { error: "La clave es obligatoria." })
    .regex(/^[a-z0-9_]+$/, { error: "Solo minúsculas, números y guion bajo." }),
  label: z.string().min(1, { error: "La etiqueta es obligatoria." }),
  type: z.enum(["string", "number", "date"]),
  required: z.boolean(),
  hint: z.string().optional(),
});

export const ClientSchema = z.object({
  code: z.string().min(1, { error: "El código es obligatorio." }).trim(),
  name: z.string().min(1, { error: "El nombre es obligatorio." }).trim(),
  nit: z
    .string()
    .min(1, { error: "El NIT es obligatorio." })
    .trim()
    .refine(tieneDigitosNit, { error: "El NIT debe incluir al menos un numero." }),
  // Clasificación del cliente (A, B o C). Obligatoria.
  tipo: z.enum(["A", "B", "C"], { error: "Selecciona el tipo de cliente (A, B o C)." }),
  // ERP y Sector son catálogos maestros (FK por id). AMBOS son opcionales al
  // cargar: el ERP se EXIGE al iniciar una operación (conciliación/balance), no
  // aquí. La existencia/estado del catálogo se valida contra la BD en la Server
  // Action.
  erpId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.coerce.number().int().positive().optional(),
  ),
  sectorId: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.coerce.number().int().positive().optional(),
  ),
  // Régimen Simple de Tributación: «si» | «no» del formulario. Sin valor queda sin cambio al
  // editar y en No al crear (el valor por defecto de la columna).
  regimenSimple: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z
      .enum(["si", "no"], { error: "Indica si el cliente es del Régimen Simple de Tributación (Sí o No)." })
      .transform((v) => v === "si")
      .optional(),
  ),
  // Cartera y CxP: desde cuántos días de vencida alerta una obligación del cliente. Sin el campo en
  // el formulario queda sin cambio al editar y en el valor por defecto de la columna al crear;
  // enviado vacío se rechaza (es obligatorio).
  diasAlertaVencimiento: z.preprocess(
    (v) => (v == null ? undefined : typeof v === "string" ? (v.trim() === "" ? NaN : Number(v.trim())) : v),
    z
      .number({ error: "Indica los días de vencimiento de la alerta." })
      .int({ error: "Los días de vencimiento van en números enteros." })
      .min(DIAS_ALERTA_VENCIMIENTO_MINIMO, { error: `Los días de vencimiento van de ${DIAS_ALERTA_VENCIMIENTO_MINIMO} a ${DIAS_ALERTA_VENCIMIENTO_MAXIMO}.` })
      .max(DIAS_ALERTA_VENCIMIENTO_MAXIMO, { error: `Los días de vencimiento van de ${DIAS_ALERTA_VENCIMIENTO_MINIMO} a ${DIAS_ALERTA_VENCIMIENTO_MAXIMO}.` })
      .optional(),
  ),
  // Socio responsable (informativo): la consistencia (Socio activo) se valida
  // contra la BD en la Server Action. No otorga alcance de lectura: el Socio
  // sigue derivando su acceso por jerarquía (derivarAsignacionesSocio).
  socioId: z.coerce
    .number({ error: "Selecciona el socio." })
    .int()
    .positive({ error: "Selecciona el socio." }),
});

// Datos OPERATIVOS del cliente: lo único que guarda quien edita sin la ficha completa
// (`clientes:editar` sin `clientes:configurar`, p. ej. Staff y Senior asignados).
export const ClientOperativoSchema = ClientSchema.pick({ erpId: true, sectorId: true, regimenSimple: true, diasAlertaVencimiento: true });

// Responsables del cliente (asignación directa al crear/editar): uno o varios
// Staff ejecutan, el Senior revisa y el Gerente valida. La consistencia (roles
// exactos, usuarios activos y jerarquía gerente→senior→staff) se contrasta
// contra la BD en la propia Server Action.
export const ClientResponsablesSchema = z.object({
  gerenteId: z.coerce.number({ error: "Selecciona el gerente." }).int().positive({ error: "Selecciona el gerente." }),
  seniorId: z.coerce.number({ error: "Selecciona el senior." }).int().positive({ error: "Selecciona el senior." }),
  // Uno o varios staff por cliente; todos ejecutan (alcance de escritura).
  staffIds: z
    .array(z.coerce.number().int().positive())
    .min(1, { error: "Selecciona al menos un staff." }),
});

// Superiores directos de un usuario en la jerarquía organizacional
// (jerarquia_usuarios). La adyacencia de roles se valida en la action.
export const SuperioresSchema = z.array(z.coerce.number().int().positive()).max(50);

// Payload COMPACTO firmado (HMAC) que vuelve del cliente al confirmar la carga
// de balance (paso 2). Solo loteId + metadatos: las cuentas viven en el staging
// del lote (fuente de verdad) y NO viajan de regreso. `cuadreArchivo` sí viaja
// porque los totales de la fila TOTALES no son reconstruibles sin reabrir el
// archivo. La firma se valida con el contexto `balance:sugerencia:v2`.
export const PayloadCargaBalanceSchema = z.object({
  v: z.literal(2),
  loteId: z.uuid(),
  archivoNombre: z.string(),
  archivoTam: z.string(),
  nitDetectado: z.string().nullable(),
  nitFuente: z.enum(["PARAMETRO", "FUENTE", "INFERIDO", "NINGUNO"]),
  periodoInicial: z.string().nullable(),
  periodoFinal: z.string().nullable(),
  estandar: z.string(),
  convencionCredito: z.string(),
  filasLeidas: z.number().int(),
  filasExcluidas: z.number().int(),
  filasDescuadre: z.number().int(),
  cuentasMovimiento: z.number().int(),
  cuentasAgrupadoras: z.number().int(),
  cuentas: z.number().int(),
  cuadreArchivo: z.object({ totalDebitos: z.number(), totalCreditos: z.number() }).nullable(),
  origenExtraccion: z.enum(["perfil", "ia", "plantilla", "manual"]),
  // Proveedor elegido para esta carga. Opcional para aceptar sugerencias v2 que
  // ya estuvieran abiertas antes de incorporar el selector de desarrollo.
  proveedorIA: z.enum(["anthropic", "gemini"]).optional(),
  huella: z.string().nullable(),
});
export type PayloadCargaBalance = z.infer<typeof PayloadCargaBalanceSchema>;

// Spec de estructura EDITABLE del asistente de carga (editor de estructura) y del
// perfil guardado por cliente. El shape viene del pipeline (`SpecCargaSchema`);
// aquí se agregan las validaciones de sanidad del formulario.
export const SpecCargaBalanceSchema = SpecCargaSchema.refine((s) => s.hoja.trim().length > 0, { error: "Indica la hoja del balance.", path: ["hoja"] })
  .refine((s) => s.primeraFilaDatos > s.filaEncabezado, { error: "La primera fila de datos debe ir después de la fila de encabezado.", path: ["primeraFilaDatos"] })
  .refine((s) => s.columnas.codigo >= 1 || s.columnas.codigoFragmentos.length > 0, {
    error: "Indica la columna del código de cuenta o sus columnas fragmentadas.",
    path: ["columnas"],
  });

// Edición DIRECTA de un perfil ya guardado. Es deliberadamente más estricta
// que el contrato que recibe la IA: en la UI no aceptamos índices negativos,
// dos fuentes simultáneas para el código ni una regla marcadora incompleta.
// Así el perfil persistido siempre queda aplicable de forma determinista.
export const SpecPerfilCargaEditableSchema = SpecCargaBalanceSchema
  .refine((s) => s.hoja.trim().length <= 120, {
    error: "El nombre de la hoja es demasiado largo (máx. 120 caracteres).",
    path: ["hoja"],
  })
  .refine((s) => s.filaEncabezado >= 1 && s.primeraFilaDatos >= 2, {
    error: "Las filas del encabezado y de los datos deben ser números positivos.",
    path: ["filaEncabezado"],
  })
  .refine((s) => {
    const escalares = Object.entries(s.columnas)
      .filter(([campo]) => campo !== "codigoFragmentos")
      .map(([, valor]) => valor);
    return escalares.every((valor) => typeof valor === "number" && valor >= 0)
      && s.columnas.codigoFragmentos.every((valor) => valor >= 1);
  }, {
    error: "Las columnas deben usar índices positivos; usa 0 únicamente para indicar que una columna no existe.",
    path: ["columnas"],
  })
  .refine((s) => new Set(s.columnas.codigoFragmentos).size === s.columnas.codigoFragmentos.length, {
    error: "Las columnas fragmentadas del código no pueden repetirse.",
    path: ["columnas", "codigoFragmentos"],
  })
  .refine((s) => !(s.columnas.codigo >= 1 && s.columnas.codigoFragmentos.length > 0), {
    error: "Elige una sola fuente para el código: una columna completa o varias columnas fragmentadas.",
    path: ["columnas"],
  })
  .refine((s) => {
    if (s.reglaDetalle.tipo !== "columna") return true;
    return (s.reglaDetalle.columna ?? 0) >= 1 && (s.reglaDetalle.valor ?? "").trim().length > 0;
  }, {
    error: "Para detectar el detalle por una columna, indica la columna y el valor que identifica una cuenta de movimiento.",
    path: ["reglaDetalle"],
  });

// Contexto declarado en el panel «Reconocer terceros» (fase de revisión del
// modal de carga, balance por tercero): columnas de identidad, prefijo,
// subtotales e indicaciones libres para la IA. Todo opcional — el panel solo
// manda lo que el usuario efectivamente tocó. `leerBalance` lo pasa a
// `extraerBalance` para "Releer con IA usando este contexto".
export const ContextoTercerosCargaSchema = z.object({
  colDocumento: z.number().int().min(0).optional(),
  colNombre: z.number().int().min(0).optional(),
  colTipoDocumento: z.number().int().min(0).optional(),
  colDv: z.number().int().min(0).optional(),
  prefijoDocumento: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(10, { error: "El prefijo es demasiado largo." }).nullable()).optional(),
  subtotales: z.enum(["auto", "tercero_totalizado", "total_mas_detalle"]).optional(),
  indicaciones: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(1000, { error: "Las indicaciones son demasiado largas (máx. 1000 caracteres)." }).nullable()).optional(),
});
export type ContextoTercerosCarga = z.infer<typeof ContextoTercerosCargaSchema>;

export const EditarPerfilCargaSchema = z.object({
  id: z.coerce.number({ error: "Perfil inválido." }).int().positive({ error: "Perfil inválido." }),
  actualizadoEn: z.string().datetime({ offset: true, error: "La versión del perfil no es válida." }),
  estructura: SpecPerfilCargaEditableSchema,
});

// Preferencias por defecto de carga de balance POR CLIENTE (todas opcionales:
// "" / «auto» → null = no fuerza nada).
export const AjustesCargaSchema = z.object({
  clienteId: z.coerce.number({ error: "Cliente inválido." }).int().positive({ error: "Cliente inválido." }),
  hojaPreferida: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(120, { error: "El nombre de la hoja es demasiado largo." }).nullable()),
  convencionCredito: z.preprocess((v) => (v === "" || v == null ? null : v), z.enum(["firmado", "magnitud"], { error: "Convención de crédito inválida." }).nullable()),
  agregarPorTercero: z.preprocess((v) => (v === "si" ? true : v === "no" ? false : null), z.boolean().nullable()),
  imputarSoloHojas: z.preprocess((v) => (v === "si" ? true : v === "no" ? false : null), z.boolean().nullable()),
  observaciones: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(2000, { error: "Las notas son demasiado largas (máx. 2000 caracteres)." }).nullable()),
  indicacionesIaTercero: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(1000, { error: "Las indicaciones son demasiado largas (máx. 1000 caracteres)." }).nullable()),
});

// Preferencias por defecto de carga de un MÓDULO (Inventarios, Cartera, …) POR
// CLIENTE: una fila por (cliente, módulo) en `ajustes_carga_modulo`. Se editan en
// Configuración › Perfiles de carga, como las del balance.
export const AjustesCargaModuloSchema = z.object({
  clienteId: z.coerce.number({ error: "Cliente inválido." }).int().positive({ error: "Cliente inválido." }),
  moduloCodigo: z.string().trim().toUpperCase().min(2, { error: "Módulo inválido." }).max(10, { error: "Módulo inválido." }),
  hojaPreferida: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(120, { error: "El nombre de la hoja es demasiado largo." }).nullable()),
  observaciones: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(2000, { error: "Las notas son demasiado largas (máx. 2000 caracteres)." }).nullable()),
});

// Edición DIRECTA de un perfil de formato de MÓDULO ya guardado
// (`perfiles_carga_modulo`). La forma genérica la valida `SpecModuloSchema`; la
// coherencia con el descriptor del módulo (columnas obligatorias, modo del
// clasificador) la comprueba la Server Action con `validarSpecModulo`, porque
// depende del módulo de la fila.
export const EditarPerfilCargaModuloSchema = z.object({
  id: z.coerce.number({ error: "Perfil inválido." }).int().positive({ error: "Perfil inválido." }),
  actualizadoEn: z.string().datetime({ offset: true, error: "La versión del perfil no es válida." }),
  estructura: SpecModuloSchema,
});

// Confirmación de carga (paso 2): cliente + período desde/hasta (fechas ISO). El
// tipo de balance no se recibe del cliente: la carga lo fija por regla de
// negocio. Las cuentas ya leídas viajan aparte en `payload`.
const ISO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const ConfirmarBalanceSchema = z
  .object({
    clientId: z.coerce.number({ error: "Selecciona el cliente." }).int().positive({ error: "Selecciona el cliente." }),
    periodoInicio: z.string().regex(ISO_FECHA, { error: "Indica el período desde (fecha)." }),
    periodoFin: z.string().regex(ISO_FECHA, { error: "Indica el período hasta (fecha)." }),
  })
  .refine((d) => d.periodoFin >= d.periodoInicio, { error: "El período hasta no puede ser anterior al período desde.", path: ["periodoFin"] })
  // El período son meses completos: del día 1 al último día del mes, sin días intermedios.
  .superRefine((d, ctx) => {
    const incompleto = motivoMesesCompletos(d.periodoInicio, d.periodoFin);
    if (incompleto) ctx.addIssue({ code: "custom", path: ["periodoFin"], message: incompleto });
  })
  // Ninguna fecha del balance puede ser futura (calendario de Colombia; `src/lib/fecha-cargue.ts`).
  .superRefine((d, ctx) => {
    const futura = motivoFechaFutura(d.periodoInicio, "El período desde") ?? motivoFechaFutura(d.periodoFin, "El período hasta");
    if (futura) ctx.addIssue({ code: "custom", path: ["periodoFin"], message: futura });
  });

// Edición de un prompt de IA (Superadministrador). `clave` identifica el prompt
// del catálogo (extraccion_balance | mapeo_balance); el contenido es libre.
export const ActualizarPromptSchema = z.object({
  clave: z.string().trim().min(1, { error: "Prompt inválido." }),
  contenido: z.string().trim().min(20, { error: "El prompt debe tener al menos 20 caracteres." }),
});

// Interruptor de una función en beta (Parametrización › Parámetros de alertas).
export const CambiarFuncionBetaSchema = z.object({
  clave: z.enum(CLAVES_FUNCION_BETA, { error: "Función desconocida." }),
  activa: z.enum(["true", "false"], { error: "Estado inválido." }).transform((v) => v === "true"),
});

// Probar variantes de lectura de un balance (solo lectura: no guarda nada).
export const ProbarVariantesBalanceSchema = z.object({
  spec: SpecCargaSchema,
  clienteId: z.number().int().positive().nullable(),
});

// Edición de un umbral de alertas del balance (Administrador/Superadministrador).
// `clave` identifica el umbral del catálogo (descuadre | naturaleza); el valor es
// un monto en pesos. Se acepta lo que el usuario escribe con separadores de miles
// («50.000», «50 000») y se normaliza a número entero: la BD guarda Decimal(18,2)
// pero los umbrales son montos redondos, no fracciones de peso.
export const ActualizarUmbralSchema = z.object({
  clave: z.string().trim().min(1, { error: "Umbral inválido." }),
  valor: z
    .string()
    .trim()
    .min(1, { error: "Escribe un monto." })
    .transform((s) => s.replace(/[^\d]/g, ""))
    .refine((s) => s.length > 0, { error: "El monto solo puede tener dígitos." })
    .transform((s) => Number(s))
    .refine((n) => Number.isSafeInteger(n), { error: "El monto es demasiado grande." })
    .refine((n) => n <= 1_000_000_000, { error: "El monto no puede superar $1.000.000.000." }),
});

// ---- Impuestos · DIAN: Mapeo cuentas DIAN y calendario tributario ----
// Cuenta Russell de un concepto del 350 o del 300: una o varias de 6 dígitos (separadas con «+»,
// coma o punto y coma), o vacía para dejarlo sin cuenta. Varias quedan ordenadas y unidas con «+».
export const CuentaMapeoDianSchema = z.object({
  formulario: z.enum(["350", "300", "2593"], { error: "Formulario inválido." }),
  concepto: z.string().trim().regex(/^[a-z0-9_]{2,60}$/, { error: "Concepto inválido." }),
  cuenta: z
    .string()
    .trim()
    .transform((s, ctx) => {
      const partes = s.replace(/\s/g, "").split(/[+,;]+/).filter((p) => p !== "");
      if (partes.some((p) => !/^\d{6}$/.test(p))) {
        ctx.addIssue({ code: "custom", message: "Cada cuenta Russell debe tener 6 dígitos (varias se separan con +)." });
        return z.NEVER;
      }
      return [...new Set(partes)].sort().join("+");
    }),
});
export const RestaTerceroDianSchema = z.object({
  cuenta: z.string().trim().regex(/^\d{6}$/, { error: "Cuenta Russell inválida." }),
  restar: z.enum(["1", "0"], { error: "Valor inválido." }),
});
export const TerceroDianSchema = z.object({
  nit: z
    .string()
    .trim()
    .transform((s) => s.replace(/\D/g, ""))
    .refine((s) => s.length >= 9 && s.length <= 10, { error: "Escribe el NIT de 9 dígitos (con o sin DV)." })
    .transform((s) => s.slice(0, 9)),
  etiqueta: z.string().trim().min(3, { error: "Escribe a qué corresponde el NIT." }).max(120, { error: "La descripción es muy larga." }),
});
// Calendario: la grilla completa viaja como JSON (período × dígito → AAAA-MM-DD); la validación
// de fondo (casillas, fechas después del período) la hace `validarCalendario`.
export const CalendarioDianSchema = z.object({
  anio: z.coerce.number().int().min(2020, { error: "Año inválido." }).max(2100, { error: "Año inválido." }),
  formulario: z.enum(CLAVES_CALENDARIO as [FormularioCalendario, ...FormularioCalendario[]], { error: "Formulario sin calendario." }),
  filas: z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "La grilla del calendario no se pudo leer." });
        return z.NEVER;
      }
    })
    .pipe(
      z
        .array(
          z.object({
            periodo: z.number().int(),
            ultimoDigito: z.number().int(),
            fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Fecha inválida." }),
          }),
        )
        .max(400, { error: "La grilla tiene demasiadas casillas." }),
    ),
});
// «Guardar todos los calendarios»: las grillas de varios formularios del mismo año en un JSON
// ([{ formulario, origen, filas }]); cada una pasa por `validarCalendario` en la acción.
export const CalendariosDianSchema = z.object({
  anio: z.coerce.number().int().min(2020, { error: "Año inválido." }).max(2100, { error: "Año inválido." }),
  calendarios: z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Los calendarios no se pudieron leer." });
        return z.NEVER;
      }
    })
    .pipe(
      z
        .array(
          z.object({
            formulario: z.enum(CLAVES_CALENDARIO as [FormularioCalendario, ...FormularioCalendario[]], { error: "Formulario sin calendario." }),
            origen: z.enum(["pdf", "manual"]).default("pdf"),
            filas: z
              .array(
                z.object({
                  periodo: z.number().int(),
                  ultimoDigito: z.number().int(),
                  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Fecha inválida." }),
                }),
              )
              .max(400, { error: "La grilla tiene demasiadas casillas." }),
          }),
        )
        .min(1, { error: "No hay calendarios para guardar." })
        .max(CLAVES_CALENDARIO.length, { error: "Hay más calendarios que formularios." })
        .refine((cs) => new Set(cs.map((c) => c.formulario)).size === cs.length, { error: "Un formulario viene repetido." }),
    ),
});

// ---- Impuestos municipales · AutoReteICA: municipios, municipios de cada cliente y vencimientos ----
// El departamento (de la lista), la llave única, el código DANE y los parecidos los valida la acción
// con `src/lib/impuestos/autoreteica/municipios.ts`. `confirmaParecidos` = «1»: el usuario vio los
// municipios parecidos y guarda de todos modos.
const IdOpcionalSchema = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().positive({ error: "Registro inválido." }).optional());
const ActivoSchema = z.enum(["1", "0"], { error: "Estado inválido." });
// La clase del municipio: «auto» (solo autorretención) o «rete_auto» (retención y autorretención).
const MENSAJE_CLASE_MUNICIPIO_ICA = "Elige si el municipio es de solo autorretención o de retención y autorretención.";
export const MunicipioIcaSchema = z.object({
  id: IdOpcionalSchema,
  nombre: z.string().trim().min(2, { error: "Escribe el nombre del municipio." }).max(80, { error: "El nombre del municipio es muy largo." }),
  departamento: z.string().trim().min(1, { error: "Elige el departamento." }).max(80, { error: "Departamento inválido." }),
  codigoDane: z.string().trim().max(10, { error: "El código DANE tiene 5 dígitos." }).default(""),
  // En el catálogo puede quedar sin definir («»): se pide al agregar los documentos del municipio.
  clase: z.enum(["", "auto", "rete_auto"], { error: MENSAJE_CLASE_MUNICIPIO_ICA }).default(""),
  confirmaParecidos: z.enum(["", "1"], { error: "Confirmación inválida." }).default(""),
});
export const EstadoMunicipioIcaSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Municipio inválido." }),
  activo: ActivoSchema,
});
export const EliminarMunicipioIcaSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Municipio inválido." }),
});
export const MunicipioClienteIcaSchema = z.object({
  id: IdOpcionalSchema,
  clienteId: z.coerce.number().int().positive({ error: "Elige el cliente." }),
  municipioId: z.coerce.number().int().positive({ error: "Elige el municipio." }),
  periodicidad: z.enum(PERIODICIDADES_ICA, { error: "Elige la periodicidad (Mensual o Bimestral)." }),
  activo: ActivoSchema.default("1"),
  nota: z.string().trim().max(MAX_NOTA_MUNICIPIO_CLIENTE, { error: `La nota pasa de ${MAX_NOTA_MUNICIPIO_CLIENTE} caracteres.` }).default(""),
});
export const EstadoMunicipioClienteIcaSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Registro inválido." }),
  activo: ActivoSchema,
});
export const CargaMunicipiosClienteIcaSchema = z.object({
  paso: z.enum(["revisar", "aplicar"], { error: "Paso inválido." }),
  firma: z.string().trim().max(40).default(""),
});
// La plantilla del calendario de vencimientos: el año (la carga lee el año de cada fila).
export const VencimientosIcaSchema = z.object({
  anio: z.coerce.number().int().min(2020, { error: "Año inválido." }).max(2100, { error: "Año inválido." }),
});
// ---- AutoReteICA · Fase 2: cargues y declaraciones ----
export const CargueIcaSchema = z.object({
  clienteId: z.coerce.number().int().positive({ error: "Elige el cliente." }),
  anio: z.coerce.number().int().min(2020, { error: "Año inválido." }).max(2100, { error: "Año inválido." }),
  mesCorte: z.coerce.number().int().min(1, { error: "Elige el corte." }).max(12, { error: "Elige el corte." }),
});
// «Agregar documentos», antes del primer archivo: el municipio (de la lista o uno nuevo, con su
// departamento), su periodicidad y su clase (obligatoria aquí).
export const MunicipioDocumentosIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  municipioId: IdOpcionalSchema,
  nombreNuevo: z.string().trim().max(80, { error: "El nombre del municipio es muy largo." }).default(""),
  departamentoNuevo: z.string().trim().max(80, { error: "Departamento inválido." }).default(""),
  confirmaParecidos: z.enum(["", "1"], { error: "Confirmación inválida." }).default(""),
  periodicidad: z.enum(PERIODICIDADES_ICA, { error: "Elige la periodicidad (Mensual o Bimestral)." }),
  clase: z.enum(["auto", "rete_auto"], { error: MENSAJE_CLASE_MUNICIPIO_ICA }),
});
export const IncluirMunicipiosCargueIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  municipioIds: z.array(z.coerce.number().int().positive({ error: "Municipio inválido." })).min(1, { error: "Elige al menos un municipio." }).max(500),
});
export const RegistroIcaIdSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Registro inválido." }),
});
// AutoReteICA: borrar toda la homologación de un municipio; `cantidad` es la que se vio en pantalla.
export const BorrarHomologacionMunicipioIcaSchema = z.object({
  municipioId: z.coerce.number().int().positive({ error: "Municipio inválido." }),
  cantidad: z.coerce.number().int().min(0, { error: "Cantidad inválida." }),
});
// ---- AutoReteICA · Fase 3: «Revisar», confirmar y homologar ----
// Lo que manda «Revisar»: la cabecera, el campo y el valor de cada renglón leído (con `aMano` si lo
// eligió el usuario), los valores escritos para campos que no se leyeron y los «No viene». La acción
// lo aplica sobre el estado del servidor con `aplicarCambiosRevisionIca`.
const FechaIsoOpcionalIca = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Fecha inválida." }).nullable();
const TextoCabeceraIca = (max: number) => z.string().max(max, { error: `Un dato de la cabecera pasa de ${max} caracteres.` }).nullable();
// El tipo de una sanción: «cuál» solo cuenta en «Otra» (el servidor lo recorta a 80 caracteres).
const TipoSancionElegidaIcaSchema = z.object({
  tipo: z.enum(TIPOS_SANCION_ICA, { error: "Tipo de sanción inválido." }),
  cual: z.string().max(200, { error: "El tipo de la sanción pasa de 200 caracteres." }).nullable(),
});
const CambiosRevisionIcaSchema = z.object({
  cabecera: z.object({
    anio: z.number().int().min(2000, { error: "Año inválido." }).max(2100, { error: "Año inválido." }).nullable(),
    mesFinal: z.number().int().min(1, { error: "Período inválido." }).max(12, { error: "Período inválido." }).nullable(),
    periodicidad: z.enum(PERIODICIDADES_ICA, { error: "Periodicidad inválida." }).nullable(),
    clase: z.enum(["auto", "rete_auto", "ica"], { error: "Clase inválida." }).nullable(),
    tipo: z.enum(["inicial", "correccion"], { error: "Tipo inválido." }),
    numero: TextoCabeceraIca(60),
    numeroCorregido: TextoCabeceraIca(60),
    establecimiento: TextoCabeceraIca(120),
    fechaPresentacion: FechaIsoOpcionalIca,
    fechaPago: FechaIsoOpcionalIca,
    tiposSancion: z.object({ sancion_1: TipoSancionElegidaIcaSchema.optional(), sancion_2: TipoSancionElegidaIcaSchema.optional() }).default({}),
  }),
  renglones: z
    .array(
      z.object({
        orden: z.number().int().positive(),
        campo: z.enum(CLAVES_CLASIFICACION_ICA, { error: "Campo inválido." }).nullable(),
        aMano: z.boolean(),
        // Va el texto de todos los renglones, también los que no se tocaron, y lo leído puede ser largo
        // (la actividad económica, una constancia). El servidor deja igual lo que no cambió y recorta a
        // 60 lo que se corrigió (aplicarCambiosRevisionIca).
        valorTexto: z.string().max(2000, { error: "Un valor leído pasa de 2.000 caracteres." }),
      }),
    )
    .max(600),
  digitados: z
    .array(z.object({ campo: z.enum(CLAVES_CAMPOS_REVISION_ICA, { error: "Campo inválido." }), valorTexto: z.string().max(60, { error: "Un valor pasa de 60 caracteres." }) }))
    .max(20),
  ausentes: z.array(z.enum(CLAVES_CAMPOS_REVISION_ICA, { error: "Campo inválido." })).max(20),
  // La base gravable calculada: hasta tres renglones leídos, cada uno con su tarifa por mil (vacía si
  // el renglón no trae valor). null = no se calcula; sin el dato, el servidor deja lo que tenía.
  baseCalculada: z
    .object({
      fuentes: z
        .array(
          z.object({
            orden: z.number().int().positive(),
            tarifaPorMil: z.number({ error: "Tarifa inválida." }).positive({ error: "Tarifa inválida." }).max(1000, { error: "Tarifa inválida." }).nullable(),
          }),
        )
        .max(3, { error: "La base gravable se calcula con máximo 3 renglones." }),
      sinEncontrar: z.array(z.string().max(300, { error: "Un renglón del cálculo pasa de 300 caracteres." })).max(3).default([]),
    })
    .nullable()
    .optional(),
  // Por qué la suma de los campos no da el total a pagar (el servidor la limpia y la recorta a 1.000).
  explicacionSuma: z.string().max(2000, { error: "La explicación de la diferencia pasa de 2.000 caracteres." }).nullable().optional(),
});
const CambiosRevisionIcaJson = z
  .string()
  .transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Los cambios de la revisión no se pudieron leer." });
      return z.NEVER;
    }
  })
  .pipe(CambiosRevisionIcaSchema);
export const RevisionDeclaracionIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  id: z.coerce.number().int().positive({ error: "Declaración inválida." }),
  cambios: CambiosRevisionIcaJson,
});
// Confirmar: con las respuestas a lo que pregunta la confirmación (conflictos de homologación y otra
// confirmada del mismo período). Vacías = todavía no se preguntó.
export const ConfirmarDeclaracionIcaSchema = RevisionDeclaracionIcaSchema.extend({
  conflictos: z.enum(["", "actualizar", "solo_documento"], { error: "Respuesta inválida." }).default(""),
  relacion: z.enum(["", "correccion", "establecimiento"], { error: "Respuesta inválida." }).default(""),
  establecimiento: z.string().trim().max(120, { error: "El establecimiento pasa de 120 caracteres." }).default(""),
});
export const ConfirmarDeclaracionesIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  /** Las declaraciones escogidas en la lista «Por confirmar». */
  ids: z.array(z.coerce.number().int().positive({ error: "Declaración inválida." })).min(1, { error: "Escoge al menos una declaración." }).max(1000, { error: "Escoge a lo sumo 1.000 declaraciones." }),
});
export const PasarDeclaracionIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  id: z.coerce.number().int().positive({ error: "Declaración inválida." }),
  municipioId: z.coerce.number().int().positive({ error: "Elige el municipio." }),
});
// AutoReteICA: «Descartar seleccionadas» en la lista «Por confirmar» (las mismas escogidas que se confirman).
export const DescartarDeclaracionesIcaSchema = ConfirmarDeclaracionesIcaSchema;
export const DescartarDeclaracionIcaSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Registro inválido." }),
  motivo: z.string().trim().max(300, { error: "El motivo pasa de 300 caracteres." }).default(""),
});
// AutoReteICA: «Leer de nuevo con el modelo capaz» una declaración por confirmar del cargue.
export const ReleerDeclaracionIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  id: z.coerce.number().int().positive({ error: "Declaración inválida." }),
});
// AutoReteICA: reabrir una declaración confirmada (vuelve a «Por confirmar»); el motivo es obligatorio.
export const ReabrirDeclaracionIcaSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Registro inválido." }),
  motivo: z.string().trim().min(1, { error: "Escribe por qué se reabre." }).max(300, { error: "El motivo pasa de 300 caracteres." }),
});
// Homologación de campos ICA (Configuración): agregar (municipio, rótulo, columna, aparición y campo)
// o editar el campo de una existente.
export const HomologacionIcaSchema = z.object({
  id: IdOpcionalSchema,
  municipioId: IdOpcionalSchema,
  rotulo: z.string().trim().max(200, { error: "El rótulo pasa de 200 caracteres." }).default(""),
  columna: z.string().trim().max(60, { error: "La columna pasa de 60 caracteres." }).default(""),
  aparicion: z.coerce.number().int().min(1, { error: "La aparición va de 1 en adelante." }).max(20, { error: "La aparición va de 1 a 20." }).default(1),
  campo: z.enum(CLAVES_CLASIFICACION_ICA, { error: "Elige el campo." }),
});
// ---- AutoReteICA · Fase 4: completitud ----
// La causal de un período sin declaración (que sea un período esperado del cargue sin confirmada lo
// valida la acción) y retirar un municipio del cargue o volver a incluirlo.
export const PeriodoSinDeclaracionIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  municipioId: z.coerce.number().int().positive({ error: "Municipio inválido." }),
  mesFinal: z.coerce.number().int().min(1, { error: "Período inválido." }).max(12, { error: "Período inválido." }),
  causal: z.string().trim().min(1, { error: "Escribe la causal." }).max(500, { error: "La causal pasa de 500 caracteres." }),
});
export const QuitarPeriodoSinDeclaracionIcaSchema = PeriodoSinDeclaracionIcaSchema.omit({ causal: true });
export const RetirarMunicipioCargueIcaSchema = z.object({
  cargueId: z.coerce.number().int().positive({ error: "Cargue inválido." }),
  municipioId: z.coerce.number().int().positive({ error: "Municipio inválido." }),
  motivo: z.string().trim().min(1, { error: "Escribe el motivo." }).max(300, { error: "El motivo pasa de 300 caracteres." }),
});
export const IncluirMunicipioCargueIcaSchema = RetirarMunicipioCargueIcaSchema.omit({ motivo: true });

// ---- Impuestos · DIAN (Retención en la fuente, IVA y anticipos del Régimen Simple): revisiones y formularios ----
// `periodicidad` solo se usa en IVA cuando la ficha del cliente no la tiene (la valida la acción).
// `confirmaRegimenSimple` = «1»: quien crea una revisión de RST confirma que el cliente pertenece al
// Régimen Simple aunque su ficha diga No (la acción lo marca en Sí).
export const RevisionImpuestoSchema = z.object({
  impuesto: z.enum(["RET", "IVA", "RST"], { error: "Impuesto inválido." }),
  periodicidad: z.string().trim().max(20).default(""),
  confirmaRegimenSimple: z.enum(["", "1"], { error: "Confirmación inválida." }).default(""),
  clienteId: z.coerce.number().int().positive({ error: "Elige el cliente." }),
  anio: z.coerce.number().int().min(2020, { error: "Año inválido." }).max(2100, { error: "Año inválido." }),
  mesCorte: z.coerce.number().int().min(1, { error: "Elige el corte." }).max(12, { error: "Elige el corte." }),
});
export const PeriodoSinFormularioSchema = z.object({
  revisionId: z.coerce.number().int().positive({ error: "Revisión inválida." }),
  periodo: z.coerce.number().int().min(1, { error: "Período inválido." }).max(12, { error: "Período inválido." }),
  causal: z.string().trim().min(10, { error: "Escribe la causal (al menos 10 caracteres)." }).max(500, { error: "La causal es muy larga." }),
});
const numeroFormularioOpcional = z
  .string()
  .trim()
  .transform((s) => s.replace(/\D/g, ""))
  .refine((s) => s === "" || /^\d{13,14}$/.test(s), { error: "El número de formulario tiene 13 dígitos (14 el recibo 2593)." });
// Confirmación de un formulario leído: los importes (renglón → pesos) viajan como JSON y se
// recontrolan en el servidor con `controlesLectura`.
export const ConfirmarFormulariosDianSchema = z.object({
  revisionId: z.coerce.number().int().positive({ error: "Revisión inválida." }),
  ids: z
    .array(z.coerce.number().int().positive({ error: "Formulario inválido." }))
    .min(1, { error: "Selecciona al menos un formulario." })
    .max(100, { error: "Selecciona máximo 100 formularios a la vez." }),
});

export const ConfirmarFormularioDianSchema = z.object({
  id: z.coerce.number().int().positive({ error: "Formulario inválido." }),
  revisionId: z.coerce.number().int().positive({ error: "Revisión inválida." }),
  // Vacía solo en el recibo 2593, que no trae sello: los controles la exigen en los demás.
  fechaSello: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, { error: "Escribe la fecha del sello (renglón 997)." }).default(""),
  codigoCorreccion: z.enum(["", "1"], { error: "Código de corrección inválido." }).default(""),
  numeroAnterior: numeroFormularioOpcional.default(""),
  concepto: z.enum(["", "61", "62", "63", "05", "57", "58", "27"], { error: "Concepto de pago inválido." }).default(""),
  numeroPagado: numeroFormularioOpcional.default(""),
  valores: z
    .string()
    .transform((s, ctx) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Los valores del formulario no se pudieron leer." });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string().regex(/^\d{1,3}$/), z.number().int().min(0).max(1e15))),
});

// Marca de una revisión de Impuestos · DIAN: una fila del cruce (cuenta Russell, varias unidas con «+»
// como el renglón 40 del 300, o concepto sin cuenta), un período de pagos efectuados o de oportunidad,
// o lo restado como saldo inicial (`saldo_inicial`, en Novedades).
export const CLAVE_MARCA_IMPUESTO = /^(\d{6}(\+\d{6}){0,30}|sin_cuenta:[a-z0-9_]{2,60}|(pago|oportunidad):\d{4}-\d{2}|saldo_inicial)$/;
export const MarcaImpuestoSchema = z.object({
  revisionId: z.coerce.number().int().positive({ error: "Revisión inválida." }),
  clave: z.string().trim().regex(CLAVE_MARCA_IMPUESTO, { error: "Fila de la revisión inválida." }),
  nota: z.string().trim().min(10, { error: "Explica la diferencia (al menos 10 caracteres)." }).max(2000, { error: "La explicación es muy larga." }),
  referenciaAnexo: z.string().trim().max(120, { error: "La referencia es muy larga (máximo 120 caracteres)." }).default(""),
});

// ---- Prevalidador de homologación ----
// Prefijo de cuenta (del plan Russell o del PUC del cliente). El contrato del
// prevalidador solo admite nivel 2 (grupo) o nivel 4 (cuenta). Se aceptan puntos y
// espacios de presentación («13.30», « 41 ») y se normalizan antes de validar.
export const PrefijoCuentaPrevalidadorSchema = z
  .string()
  .trim()
  .min(1, { error: "Escribe una cuenta." })
  .transform((s) => s.replace(/[\s.]/g, ""))
  .refine((s) => /^(?:\d{2}|\d{4})$/.test(s), {
    error: "La cuenta debe tener exactamente 2 o 4 dígitos.",
  });

// Cuenta del CLIENTE contra la que se compara una fila del prevalidador. Se guarda
// por balance concreto; `balanceId` permite validar alcance, congelamiento y que el
// prefijo exista realmente sin confiar en contexto adicional enviado por el form.
export const CuentaClientePrevalidadorSchema = z.object({
  balanceId: z.coerce.number({ error: "Balance inválido." }).int().positive({ error: "Balance inválido." }),
  catalogoId: z.coerce.number({ error: "Fila inválida." }).int().positive({ error: "Fila inválida." }),
  cuentaCliente: PrefijoCuentaPrevalidadorSchema,
});

// Alta/edición de una fila del catálogo del prevalidador (Administrador/Superadmin).
export const FilaPrevalidadorSchema = z.object({
  // null = alta.
  id: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().positive().nullable()),
  moduloId: z.coerce.number({ error: "Selecciona el módulo." }).int().positive({ error: "Selecciona el módulo." }),
  cuentaRussell: PrefijoCuentaPrevalidadorSchema,
  etiqueta: z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim() : null),
    z.string().max(120, { error: "La etiqueta no puede superar 120 caracteres." }).nullable(),
  ),
  baseCalculo: z.enum(["saldo", "movimiento"], { error: "Base de cálculo inválida." }),
  orden: z.coerce.number().int().min(0).max(9999).default(0),
  activa: z.preprocess((v) => v === "si" || v === "true" || v === true, z.boolean()),
});

// Cuentas de 6 dígitos que concilia un módulo (/config/prevalidador). El módulo se valida contra
// su descriptor en la Server Action (solo los que concilian a 6 dígitos).
const OrigenCuentaConciliacionSchema = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.enum(["nacional", "exterior"], { error: "Origen inválido." }).nullable(),
);

export const CuentaConciliacionSchema = z.object({
  // null = alta.
  id: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().positive().nullable()),
  moduloCodigo: z.string().trim().toUpperCase().min(2, { error: "Selecciona el módulo." }).max(10),
  cuenta: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[\s.]/g, "") : v),
    z.string().regex(/^\d{6}$/, { error: "La cuenta debe ser una cuenta Russell de 6 dígitos." }),
  ),
  origen: OrigenCuentaConciliacionSchema,
  // concilia = forma la cédula; visible = se ve al final del cruce sin conciliarse (solo Nómina).
  categoria: z.preprocess(
    (v) => (v === "" || v == null ? "concilia" : v),
    z.enum(["concilia", "visible"], { error: "Categoría inválida." }),
  ),
});

// Subgrupo de 4 dígitos que concilia un módulo con cédula a ese nivel (Inventarios, Activos fijos).
export const SubgrupoConciliacionSchema = z.object({
  moduloCodigo: z.string().trim().toUpperCase().min(2, { error: "Selecciona el módulo." }).max(10),
  subgrupo: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[\s.]/g, "") : v),
    z.string().regex(/^\d{4}$/, { error: "El subgrupo debe ser un subgrupo Russell de 4 dígitos." }),
  ),
});

// Edición a mano de un concepto de nómina (/config/conceptos-nomina). La llave (cliente, código,
// dimensión y centro de hoy) identifica el concepto; lo demás es lo que se guarda. Las reglas de
// las cuentas (largo, comodines, pares conservados) viven en `lib/modulos/nomina/editar-concepto.ts`.
const TextoOpcionalSchema = (max: number, mensaje: string) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : v ?? ""), z.string().max(max, { error: mensaje }));

export const EditarConceptoNominaSchema = z.object({
  clienteId: z.coerce.number({ error: "Cliente inválido." }).int().positive({ error: "Cliente inválido." }),
  codigo: z.string().trim().min(1, { error: "Concepto inválido." }).max(200),
  agruparPor: z.enum(["codigo", "concepto", "cuenta"], { error: "Concepto inválido." }),
  // Capa de la pestaña desde la que se edita (docs/nomina/catalogo-y-memoria-manual.md).
  capa: z.enum(["catalogo", "manual"], { error: "Concepto inválido." }),
  agrupadorActual: TextoOpcionalSchema(120, "Centro de costo inválido."),
  agrupador: TextoOpcionalSchema(120, "El centro de costo no puede superar 120 caracteres."),
  descripcion: TextoOpcionalSchema(200, "El nombre no puede superar 200 caracteres."),
  // '' = sugerir por la subcuenta o el nombre, como la carga masiva.
  grupo: TextoOpcionalSchema(60, "Grupo inválido."),
  cuentas: z
    .array(
      z.object({
        cuentaCliente: TextoOpcionalSchema(30, "Cuenta del cliente demasiado larga."),
        russell: TextoOpcionalSchema(10, "Cuenta Russell inválida."),
      }),
    )
    .max(200, { error: "Demasiadas cuentas para un concepto." }),
});

// Eliminación en bloque de los conceptos de nómina seleccionados en la tabla: cada uno es su llave
// exacta (cliente, código, dimensión y centro de costo).
export const EliminarConceptosNominaSchema = z.object({
  conceptos: z
    .array(
      z.object({
        clienteId: z.coerce.number({ error: "Cliente inválido." }).int().positive({ error: "Cliente inválido." }),
        codigo: z.string().trim().min(1, { error: "Concepto inválido." }).max(200),
        agruparPor: z.enum(["codigo", "concepto", "cuenta"], { error: "Concepto inválido." }),
        agrupador: TextoOpcionalSchema(120, "Centro de costo inválido."),
        capa: z.enum(["catalogo", "manual"], { error: "Concepto inválido." }),
      }),
    )
    .min(1, { error: "Selecciona al menos un concepto." })
    .max(2000, { error: "Son demasiados conceptos para eliminar de una vez (máximo 2.000)." }),
});

/** Pareja activo → depreciación de la cédula de Activos fijos (4 dígitos → 6 dígitos). */
export const ParDepreciacionSchema = z.object({
  moduloCodigo: z.string().trim().toUpperCase().min(2, { error: "Selecciona el módulo." }).max(10),
  subgrupo: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[\s.]/g, "") : v),
    z.string().regex(/^\d{4}$/, { error: "El activo debe ser un subgrupo Russell de 4 dígitos." }),
  ),
  cuenta: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[\s.]/g, "") : v),
    z.string().regex(/^\d{6}$/, { error: "La depreciación debe ser una cuenta Russell de 6 dígitos." }),
  ),
});

// Aprobación/revocación append-only del informe. La huella y el actor se calculan
// exclusivamente en servidor; el navegador solo aporta balance y justificación.
export const RevisionPrevalidadorSchema = z.object({
  balanceId: z.coerce.number({ error: "Balance inválido." }).int().positive({ error: "Balance inválido." }),
  justificacion: z
    .string()
    .trim()
    .min(3, { error: "La justificación debe tener al menos 3 caracteres." })
    .max(2000, { error: "La justificación no puede superar 2000 caracteres." }),
});

export const PasswordSchema = z
  .string()
  .min(10, { error: "La contraseña debe tener al menos 10 caracteres." })
  .max(72, { error: "La contraseña no puede superar 72 bytes." })
  .refine((valor) => new TextEncoder().encode(valor).byteLength <= 72, { error: "La contraseña no puede superar 72 bytes." })
  .regex(/[A-Za-z]/, { error: "Debe incluir al menos una letra." })
  .regex(/[0-9]/, { error: "Debe incluir al menos un número." });

export const ChangePasswordSchema = z.object({
  current: z.string().min(1, { error: "Ingresa tu contraseña actual." }).max(1024, { error: "La contraseña es demasiado larga." }),
  next: PasswordSchema,
});

// El rol se valida como texto y se contrasta contra el catálogo `roles` de la
// BD en la propia Server Action (acepta los 5 roles del PDF y los legado, y
// cualquier rol nuevo que cree el Administrador).
const RoleField = z.string().trim().min(1, { error: "El rol es obligatorio." });

const CedulaUsuarioField = z.preprocess(
  limpiarCedula,
  z.string().max(40, { error: "La cédula es demasiado larga." }).nullable(),
);

function exigirCedula(
  datos: { role: string; cedula: string | null; active?: boolean },
  ctx: z.RefinementCtx,
) {
  if (datos.active !== false && !datos.cedula && rolExigeCedula(datos.role)) {
    ctx.addIssue({ code: "custom", path: ["cedula"], message: MENSAJE_CEDULA_OBLIGATORIA });
  }
}

export const UserCreateSchema = z.object({
  email: z.email({ error: "Correo inválido." }).trim().toLowerCase(),
  name: z.string().min(1, { error: "El nombre es obligatorio." }).trim(),
  role: RoleField,
  initials: z.string().min(1).max(3, { error: "Máximo 3 caracteres." }).trim(),
  password: PasswordSchema,
  cedula: CedulaUsuarioField,
}).superRefine(exigirCedula);

export const UserUpdateSchema = z.object({
  id: z.coerce.number().int().positive(),
  email: z.email({ error: "Correo inválido." }).trim().toLowerCase(),
  name: z.string().min(1, { error: "El nombre es obligatorio." }).trim(),
  role: RoleField,
  active: z.boolean(),
  // Ausente o vacía → la contraseña no se toca; con valor → política completa.
  password: z.preprocess((v) => (v ? v : undefined), PasswordSchema.optional()),
  cedula: CedulaUsuarioField,
}).superRefine(exigirCedula);

export const UserUnlockSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const UserDeleteSchema = z.object({
  id: z.coerce.number().int().positive(),
});

// Matriz de permisos (/config/permisos): cada cambio fija el NIVEL de una celda
// (rol × módulo). El `nivel` se valida contra el dominio cerrado de
// src/lib/rbac/niveles.ts; el `roleId`/`module` se contrastan además contra el
// catálogo (ROLES_MATRIZ y permisos sembrados) en la propia Server Action.
export const CambioNivelSchema = z.object({
  roleId: z.number().int().positive(),
  module: z.string().trim().min(1),
  nivel: z.enum(["ninguno", "ver", "comentar", "operar", "administrar"]),
});

export const GuardarNivelesSchema = z
  .array(CambioNivelSchema)
  .min(1, { error: "No hay cambios para guardar." })
  .max(2000, { error: "Demasiados cambios en una sola operación." });

// ===== Plan de cuentas estándar Russell (/config/mapeo · pestaña estándar) =====
// CRUD del catálogo global de cuentas estándar. SOLO Administrador (gate
// `mapeo:administrar`). Cada movimiento queda en la bitácora dedicada
// `bitacora_cuentas_estandar` además del registro global de auditoría.

// Texto opcional: "" o ausente → null; en otro caso, recortado. (Igual criterio
// que los campos opcionales de cliente.)
const textoOpcionalCuenta = z.preprocess((v) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}, z.string().max(4000, { error: "El texto es demasiado largo." }).nullable());

// Campos compartidos por crear/editar una cuenta estándar.
const CuentaEstandarBase = {
  code: z
    .string()
    .min(1, { error: "El código es obligatorio." })
    .trim()
    .max(60, { error: "El código es demasiado largo." }),
  name: z
    .string()
    .min(1, { error: "El nombre es obligatorio." })
    .trim()
    .max(300, { error: "El nombre es demasiado largo." }),
  level: z.coerce
    .number({ error: "El nivel es obligatorio." })
    .int({ error: "El nivel debe ser un entero." })
    .min(1, { error: "Nivel fuera de rango (1–12)." })
    .max(12, { error: "Nivel fuera de rango (1–12)." }),
  nature: z.enum(["D", "C"], { error: "Selecciona la naturaleza (Débito o Crédito)." }),
  critical: z.boolean(),
  parent: textoOpcionalCuenta,
  russellAccount: textoOpcionalCuenta,
  categoryType: textoOpcionalCuenta,
  includes: textoOpcionalCuenta,
  excludes: textoOpcionalCuenta,
  possibleAccounts: textoOpcionalCuenta,
  supportingDocuments: textoOpcionalCuenta,
  controlSupports: textoOpcionalCuenta,
  mappingNotes: textoOpcionalCuenta,
};

export const StandardAccountCreateSchema = z.object(CuentaEstandarBase);

export const StandardAccountUpdateSchema = z.object({
  id: z.coerce.number().int().positive(),
  ...CuentaEstandarBase,
});

export const StandardAccountDeleteSchema = z.object({
  id: z.coerce.number().int().positive(),
});

// ===== Novedades (/novedades · changelog + control de versiones) =====
// CRUD admin-only (gate `novedades:administrar`). Una VERSIÓN (encabezado) agrupa
// varios CAMBIOS (detalle). Texto opcional: "" o ausente → null (mismo criterio
// que los campos opcionales de cuenta estándar/cliente).
const textoOpcionalNovedad = z.preprocess((v) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}, z.string().max(8000, { error: "El texto es demasiado largo." }).nullable());

// Ruta interna para "probar" la funcionalidad: vacía → null; si viene, debe ser
// una ruta ABSOLUTA INTERNA (empieza con "/", sin "//" inicial ni dominio/esquema)
// para evitar enlaces externos / open-redirect desde el botón "Probar".
const rutaInternaOpcional = z.preprocess(
  (v) => {
    if (typeof v !== "string") return null;
    const t = v.trim();
    return t === "" ? null : t;
  },
  z
    .string()
    .regex(/^\/(?!\/)[A-Za-z0-9/_-]*$/, {
      error: "La ruta debe ser interna (empezar con / y sin dominio).",
    })
    .max(200, { error: "La ruta es demasiado larga." })
    .nullable(),
);

const ordenOpcional = z.coerce.number().int().min(0).max(100000).catch(0);

const VersionBase = {
  number: z
    .string()
    .min(1, { error: "El número de versión es obligatorio." })
    .trim()
    .max(40, { error: "El número es demasiado largo." }),
  title: z
    .string()
    .min(1, { error: "El título es obligatorio." })
    .trim()
    .max(200, { error: "El título es demasiado largo." }),
  summary: textoOpcionalNovedad,
  status: z.enum(["borrador", "publicada"], { error: "Selecciona el estado de la versión." }),
  // «Desplegada el»: día (AAAA-MM-DD) en que la versión quedó en producción; vacío = sin fecha.
  deployedOn: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || esFechaDespliegueValida(v), { error: "La fecha de despliegue no es válida." }),
  order: ordenOpcional,
};

export const VersionCreateSchema = z.object(VersionBase);
export const VersionUpdateSchema = z.object({ id: z.coerce.number().int().positive(), ...VersionBase });
export const VersionDeleteSchema = z.object({ id: z.coerce.number().int().positive() });

const ChangeBase = {
  versionId: z
    .coerce.number({ error: "Selecciona la versión." })
    .int()
    .positive({ error: "Selecciona la versión." }),
  type: z.enum(["nueva", "mejora", "correccion", "seguridad"], { error: "Selecciona el tipo de cambio." }),
  title: z
    .string()
    .min(1, { error: "El título es obligatorio." })
    .trim()
    .max(200, { error: "El título es demasiado largo." }),
  description: z
    .string()
    .min(1, { error: "La descripción es obligatoria." })
    .trim()
    .max(8000, { error: "La descripción es demasiado larga." }),
  moduleKey: textoOpcionalNovedad,
  route: rutaInternaOpcional,
  howTo: textoOpcionalNovedad,
  example: textoOpcionalNovedad,
  featureStatus: z.enum(["disponible", "en_desarrollo", "planeada"], {
    error: "Selecciona el estado de la funcionalidad.",
  }),
  order: ordenOpcional,
};

export const ChangeCreateSchema = z.object(ChangeBase);
export const ChangeUpdateSchema = z.object({ id: z.coerce.number().int().positive(), ...ChangeBase });
export const ChangeDeleteSchema = z.object({ id: z.coerce.number().int().positive() });

// Alcance del reporte funcional generado con IA. `versionIds` vacío o ausente →
// TODO el changelog (comportamiento por defecto). Si trae IDs, el reporte se
// limita a esas versiones. Esto acota el reporte y ayuda a no topar el límite de
// cambios enviados al modelo. NO se filtra por fecha calendario porque la unidad
// de agrupación del módulo es la versión (releasedAt es null en borradores).
export const ReporteNovedadesScopeSchema = z.object({
  versionIds: z.array(z.coerce.number().int().positive()).max(1000).optional(),
});
export type ReporteNovedadesScope = z.infer<typeof ReporteNovedadesScopeSchema>;

// Alcance del reporte ejecutivo de uso y adopción (Auditoría).
// `desde`/`hasta` en ISO (fecha o datetime); se normalizan en la Server Action.
// Las novedades no se eligen: son las versiones publicadas desplegadas en el
// período (`filtroVersionesDelPeriodo`).
export const ReporteEjecutivoUsoScopeSchema = z
  .object({
    actualizar: z.boolean().optional(),
    desde: z.string().trim().min(1, { error: "Indica la fecha de inicio." }).max(40),
    hasta: z.string().trim().min(1, { error: "Indica la fecha de fin." }).max(40),
    // Cambios de Novedades que este reporte deja fuera (ver `omitir-novedades.ts`).
    cambiosOmitidos: z.array(z.number().int().positive()).max(5000).optional(),
  })
  .superRefine((val, ctx) => {
    const d = Date.parse(val.desde);
    const h = Date.parse(val.hasta);
    if (!Number.isFinite(d)) {
      ctx.addIssue({ code: "custom", message: "La fecha de inicio no es válida.", path: ["desde"] });
    }
    if (!Number.isFinite(h)) {
      ctx.addIssue({ code: "custom", message: "La fecha de fin no es válida.", path: ["hasta"] });
    }
    if (Number.isFinite(d) && Number.isFinite(h) && d > h) {
      ctx.addIssue({
        code: "custom",
        message: "La fecha de inicio no puede ser posterior a la de fin.",
        path: ["desde"],
      });
    }
  });
export type ReporteEjecutivoUsoScope = z.infer<typeof ReporteEjecutivoUsoScopeSchema>;

/** Registro de un reporte para gerencia efectivamente entregado al cliente. */
export const RegistroEnvioReporteSchema = z.object({
  titulo: z.string().trim().min(1, { error: "El reporte no tiene título." }).max(200),
  desde: z.string().trim().min(1, { error: "Indica la fecha de inicio." }).max(40),
  hasta: z.string().trim().min(1, { error: "Indica la fecha de fin." }).max(40),
  versionIds: z.array(z.coerce.number().int().positive()).max(1000),
  totalNovedades: z.coerce.number().int().min(0).max(100_000).default(0),
  totalAcciones: z.coerce.number().int().min(0).max(10_000_000).default(0),
  canal: z.enum(["correo", "pdf", "html", "otro"]).default("correo"),
  nota: z.string().trim().max(500).optional(),
});
export type RegistroEnvioReporte = z.input<typeof RegistroEnvioReporteSchema>;

/* ===== Envío automático del reporte para gerencia (notificaciones programadas) ===== */

const MENSAJE_DIAS_PERIODO = `Indica cuántos días cubre el envío, de ${DIAS_PERIODO_MINIMO} a ${DIAS_PERIODO_MAXIMO}.`;

/**
 * Día (1 = lunes … 7 = domingo) y hora de Colombia (HH:mm) del envío semanal, si está activo
 * y qué período cubre (`programacion.ts`: los últimos N días o desde el último reporte enviado).
 */
export const ProgramacionNotificacionSchema = z.object({
  activa: z.boolean({ error: "Indica si el envío automático está activo." }),
  diaSemana: z.coerce
    .number({ error: "Elige el día de la semana." })
    .int({ error: "Elige el día de la semana." })
    .min(1, { error: "Elige el día de la semana." })
    .max(7, { error: "Elige el día de la semana." }),
  hora: z
    .string({ error: "Indica la hora del envío." })
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "Indica la hora en formato HH:mm, de 00:00 a 23:59." }),
  modoPeriodo: z.enum(MODOS_PERIODO, { error: "Elige qué período cubre el envío." }).default(MODO_PERIODO_POR_DEFECTO),
  diasPeriodo: z.coerce
    .number({ error: MENSAJE_DIAS_PERIODO })
    .int({ error: MENSAJE_DIAS_PERIODO })
    .min(DIAS_PERIODO_MINIMO, { error: MENSAJE_DIAS_PERIODO })
    .max(DIAS_PERIODO_MAXIMO, { error: MENSAJE_DIAS_PERIODO })
    .default(DIAS_PERIODO_POR_DEFECTO),
  incluirDiaEnvio: z.boolean({ error: "Indica si se cuenta el día del envío." }).default(false),
});
export type ProgramacionNotificacion = z.infer<typeof ProgramacionNotificacionSchema>;

/** Un destinatario: cualquier correo válido (no tiene que ser usuario de la plataforma). Se guarda en minúsculas. */
export const DestinatarioNotificacionSchema = z.object({
  correo: z
    .string({ error: "Escribe el correo del destinatario." })
    .trim()
    .toLowerCase()
    .max(254, { error: "El correo es demasiado largo." })
    .pipe(z.email({ error: "Escribe un correo válido." })),
  nombre: z
    .string()
    .trim()
    .max(100, { error: "El nombre no puede pasar de 100 caracteres." })
    // Sin saltos de línea ni caracteres de control: el nombre solo se muestra en la lista.
    .refine((n) => !tieneCaracteresDeControl(n), { error: "El nombre tiene caracteres no permitidos." })
    .optional()
    .transform((n) => (n ? n : null)),
});
export type DestinatarioNotificacion = z.output<typeof DestinatarioNotificacionSchema>;
