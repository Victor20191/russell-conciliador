// Con qué respuestas de la carga arranca la prueba del mapeo de una versión de patrón — puro, sin BD.
//
// Las que el administrador dejó al guardarla (`versiones_patron_archivo_modulo.respuestas_prueba`). Si
// nunca se guardaron, lo que se sabe de ella: qué trae (declarado) y los signos de su última lectura
// en la auditoría. Solo son de la prueba: la carga pregunta siempre.
import type { DescriptorModulo } from "../descriptores";
import { leerRespuestasPrueba, RESPUESTAS_PRUEBA_INICIALES, type RespuestasPrueba } from "../respuestas-carga-prueba";
import { contenidoDeclaradoValido, contenidoDeLectura } from "./contenido-version";

const signo = (detalle: string, cosas: string): "positivo" | "negativo" | null => {
  const m = new RegExp(`· (?:${cosas}) declaradas en (positivo|negativo)`).exec(detalle);
  return m ? (m[1] as "positivo" | "negativo") : null;
};

export function respuestasDeVersion(
  descriptor: Pick<DescriptorModulo, "confirmarContenidoEnCarga" | "confirmarContenidoActivosEnCarga">,
  entrada: {
    guardadas: unknown;
    contenidoDeclarado: string | null;
    /** El detalle de la última lectura con esta versión; null si no hay. */
    lectura: string | null;
  },
): RespuestasPrueba {
  const guardadas = leerRespuestasPrueba(entrada.guardadas);
  if (guardadas) return guardadas;
  const contenido = contenidoDeclaradoValido(descriptor, entrada.contenidoDeclarado)
    ?? (entrada.lectura ? contenidoDeLectura(descriptor, entrada.lectura) : null);
  const ventas = entrada.lectura ? signo(entrada.lectura, "ventas|notas débito") : null;
  const restan = entrada.lectura ? signo(entrada.lectura, "notas crédito|devoluciones") : null;
  return {
    ...RESPUESTAS_PRUEBA_INICIALES,
    ...(contenido ? (descriptor.confirmarContenidoActivosEnCarga ? { contenidoActivos: contenido } : { contenido }) : {}),
    ...(ventas ? { signoVentas: ventas } : {}),
    ...(restan ? { signoNotasCredito: restan } : {}),
  };
}
