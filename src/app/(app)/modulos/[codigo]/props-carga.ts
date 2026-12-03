// Lo que el modal de carga necesita saber del módulo (sin los clientes ni los permisos). Lo usan
// la página del módulo («Cargar…», «Agregar archivo») y la del borrador («Corregir lectura»), así
// las dos abren la carga con las mismas preguntas.
import type { DescriptorModulo } from "@/lib/modulos/descriptores";
import { sumaDelRol } from "@/lib/modulos/columna-doble";

export function propsCargaDeModulo(descriptor: DescriptorModulo) {
  return {
    moduloCodigo: descriptor.codigo,
    moduloLabel: descriptor.label,
    roles: descriptor.columnas.map((c) => ({
      nombre: c.nombre,
      etiqueta: c.etiqueta,
      tipo: c.tipo,
      requerido: c.requerido,
      ...(c.nombre === descriptor.valor ? { derivaDe: descriptor.valorAlterno ?? [] } : {}),
      ...sumaDelRol(descriptor, c.nombre),
    })),
    clasificadorRol: descriptor.clasificador,
    conNivelCartera: descriptor.crucePorTercero.detalleTercero === true,
    confirmarClasificador: descriptor.confirmarClasificadorEnCarga === true,
    confirmarTotal: descriptor.confirmarTotalEnCarga ? { rolValor: descriptor.valor } : null,
    confirmarAgrupador: descriptor.confirmarAgrupadorEnCarga === true,
    avisaCuentaArchivo: descriptor.nomina != null,
    rolValor: descriptor.valor,
    confirmarValorSinImpuestos: descriptor.confirmarValorSinImpuestos === true,
    cuentaEnClasificador: descriptor.cuentaDesdeClasificador === true,
    confirmarContenido: descriptor.confirmarContenidoEnCarga === true,
    confirmarContenidoActivos: descriptor.confirmarContenidoActivosEnCarga === true,
    preguntaDestino: descriptor.preguntaDestinoEnCarga === true,
    opcionesAgruparPor: descriptor.consolidado?.agruparPor ?? null,
  };
}
