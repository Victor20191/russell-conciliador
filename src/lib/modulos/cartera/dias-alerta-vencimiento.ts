// DÍAS DE VENCIMIENTO con que cada cliente alerta sus obligaciones en Cartera y CxP — puro, sin BD.
//
// Es un dato de la ficha del cliente (`clientes.dias_alerta_vencimiento`): Novedades lista las
// obligaciones vencidas hace MÁS de esos días a la fecha de corte. La alerta informa y admite un
// comentario por tercero; no exige marca ni impide cerrar.

/** Con los que nace todo cliente. */
export const DIAS_ALERTA_VENCIMIENTO_DEFECTO = 90;
export const DIAS_ALERTA_VENCIMIENTO_MINIMO = 1;
export const DIAS_ALERTA_VENCIMIENTO_MAXIMO = 3650;

/** Los de toda conciliación cerrada antes de que fueran del cliente (su copia congelada no los trae). */
export const DIAS_ALERTA_CIERRES_ANTERIORES = 360;

export function esDiasAlertaVencimiento(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isInteger(valor)
    && valor >= DIAS_ALERTA_VENCIMIENTO_MINIMO && valor <= DIAS_ALERTA_VENCIMIENTO_MAXIMO;
}

/** «más de 90 días», «más de 1 día». */
export function textoMasDeDias(dias: number): string {
  return `más de ${dias.toLocaleString("es-CO")} ${dias === 1 ? "día" : "días"}`;
}
