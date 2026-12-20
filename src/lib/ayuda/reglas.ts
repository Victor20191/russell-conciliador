// Ayuda en pantalla — reglas de acceso que comparten las fichas (puro).
//
// Cada regla repite lo que verifica el servidor (permiso + alcance sobre el cliente). Cuando una
// acción cambie de permiso, se cambia aquí y la ficha describe el estado nuevo.

import type { AlcanceVia, Regla, Via } from "./tipos";

function via(permisos: string | readonly string[], alcance: AlcanceVia): Via {
  return { permisos: typeof permisos === "string" ? [permisos] : permisos, alcance };
}

export const REGLAS = {
  // ----- Balance de comprobación -----
  verBalance: [via("balance:ver", "lectura")],
  comentarBalance: [via("balance:comentar", "lectura")],
  /** Cargar, corregir el borrador, dar OK, eliminar una cuenta, cuenta alternativa del prevalidador. */
  cargarBalance: [via("balance:crear", "escritura")],
  /** Homologar, re-homologar, cerrar, abrir, aprobar el prevalidador, reemplazar el conciliado. */
  revisarBalance: [via("balance:revisar", "lectura")],
  eliminarBalance: [via("balance:eliminar", "escritura"), via("balance:revisar", "lectura")],
  eliminarHistorialBalance: [via("balance:eliminar", "escritura")],
  compararCorte: [via("balance:crear", "escritura"), via("balance:editar", "escritura")],
  verBorradoresBalance: [via("balance:crear", "lectura"), via("balance:revisar", "lectura")],
  descartarBorradorBalance: [via("balance:crear", "escritura"), via("balance:revisar", "lectura")],
  /** Registro de auditoría (pestaña «Audit log»): solo administradores desde el 22/Oct/2026. */
  verAuditoria: [via("auditoria:ver", "ninguno")],
  /** «Probar variantes» (Beta) de la carga del balance y de los patrones, y el interruptor de las funciones en beta. */
  funcionesBeta: [via("perfiles_carga:administrar", "ninguno")],

  // ----- Módulos de conciliación -----
  verModulo: [via("modulos_datos:ver", "lectura")],
  comentarModulo: [via("modulos_datos:comentar", "lectura")],
  cargarModulo: [via("modulos_datos:crear", "escritura")],
  comentarBorradorModulo: [via(["modulos_datos:crear", "modulos_borrador:comentar"], "escritura")],
  verPatrones: [via("modulos_datos:crear", "ninguno")],
  administrarPatrones: [via("perfiles_carga:administrar", "ninguno")],
  editarModulo: [via("modulos_datos:editar", "escritura")],
  eliminarModulo: [via("modulos_datos:eliminar", "escritura")],
  eliminarHistorialModulo: [via(["modulos_datos:eliminar", "perfiles_carga:administrar"], "escritura")],
  comentarAlertaModulo: [via("modulos_datos:editar", "escritura"), via("modulos_datos:ver", "senior_o_gerente")],
  /** Aprobar o rechazar que el cliente no tiene catálogo de conceptos de nómina: gerente, socio y administradores. */
  aprobarSinCatalogoNomina: [via("clientes:configurar", "lectura")],
  cerrarConciliacion: [via("conciliaciones:cerrar", "senior_o_gerente")],
  desbloquearConciliacion: [via("conciliaciones:desbloquear", "senior_o_gerente")],

  // ----- Catálogos contables -----
  verPlanRussell: [via("mapeo:ver", "ninguno")],
  administrarPlanRussell: [via("mapeo:administrar", "ninguno")],
  /** Conceptos de nómina se consultan de todos los clientes (no solo la cartera). */
  verConceptosNomina: [via("modulos_datos:ver", "ninguno")],
  descargarPlantillaConceptos: [via("modulos_datos:editar", "ninguno")],

  // ----- Clientes y equipo -----
  verClientes: [via("clientes:ver", "ninguno")],
  editarClienteOperativo: [via("clientes:editar", "lectura")],
  configurarCliente: [via("clientes:configurar", "lectura")],
  crearCliente: [via(["clientes:crear", "clientes:configurar"], "ninguno")],
  eliminarCliente: [via("clientes:eliminar", "ninguno")],
  verUsuarios: [via("usuarios:ver", "ninguno")],
  crearUsuario: [via("usuarios:crear", "ninguno")],
  editarUsuario: [via("usuarios:editar", "ninguno")],
  eliminarUsuario: [via("usuarios:eliminar", "ninguno")],
  verEstructura: [via("estructura:ver", "ninguno")],
  /** Solo pide una sesión (Mi perfil): una vía sin permisos. */
  cualquierUsuario: [via([], "ninguno")],

  // ----- Parametrización -----
  verParametros: [via("parametros:ver", "ninguno"), via("parametros:administrar", "ninguno")],
  administrarParametros: [via("parametros:administrar", "ninguno")],

  // ----- Impuestos · DIAN (Mapeo cuentas DIAN y calendario tributario: globales) -----
  verImpuestos: [via("impuestos:ver", "ninguno")],
  /** Revisiones de Retención en la fuente: las de la cartera. */
  verRevisionImpuestos: [via("impuestos:ver", "lectura")],
  /** Crear revisiones, importar y confirmar formularios, causales de meses sin formulario. */
  cargarImpuestos: [via("impuestos:cargar", "escritura")],
  /** Corregir a mano un importe leído por la IA. */
  editarImpuestos: [via(["impuestos:cargar", "impuestos:editar"], "escritura")],
  /** Poner, editar o quitar la marca de una diferencia del cruce contable de Retención; restar el saldo inicial. */
  marcarImpuestos: [via("impuestos:editar", "escritura")],
  /** Descartar un formulario confirmado o eliminar una revisión sin firme. */
  eliminarImpuestos: [via("impuestos:eliminar", "escritura")],
  configurarImpuestos: [via("impuestos:configurar", "ninguno")],

  // ----- Impuestos municipales · AutoReteICA (Municipios ICA) -----
  // El catálogo de municipios y el calendario de vencimientos son globales (`verImpuestos` /
  // `configurarImpuestos`); lo de cada cliente pide además tenerlo en la cartera.
  /** Municipios de los clientes de la cartera. */
  verMunicipiosIcaCliente: [via("impuestos:ver", "lectura")],
  /** Agregar, editar, activar o desactivar los municipios de un cliente. */
  configurarMunicipiosIcaCliente: [via("impuestos:configurar", "lectura")],

  // ----- Mesa de ayuda -----
  verMesaAyuda: [via("soporte:ver", "ninguno")],
  crearNovedad: [via("soporte:crear", "ninguno")],
  gestionarNovedad: [via("soporte:administrar", "ninguno")],
  eliminarNovedad: [via("soporte:eliminar", "ninguno")],
} satisfies Record<string, Regla>;
