// Ayuda en pantalla — ficha de la Mesa de ayuda (novedades reportadas a Xentria).

import { REGLAS } from "../reglas";
import type { FichaAyuda } from "../tipos";

const ACCIONES = "src/app/actions";

export const FICHA_MESA_AYUDA: FichaAyuda = {
  id: "soporte.mesa_ayuda",
  titulo: "Mesa de ayuda",
  proposito:
    "Las novedades reportadas sobre la plataforma: fallas, dudas y mejoras. Xentria las atiende y documenta la solución, y quien las reportó confirma si funciona.",
  antesDeEmpezar: ["Antes de reportar, ten a mano la URL exacta de la pantalla y una captura completa."],
  etapas: [
    {
      titulo: "Reportar",
      acciones: [
        {
          nombre: "Nueva novedad",
          queHace:
            "Abre «Montar una novedad»: ruta y menú donde ocurre, URL de la pantalla, asunto, descripción y hasta 5 archivos (imágenes de hasta 4 MB; PDF, Excel o TXT de hasta 10 MB). «Enviar a Xentria» la crea.",
          regla: REGLAS.crearNovedad,
          fuente: { archivo: `${ACCIONES}/soporte.ts`, funcion: "crearNovedadInterna" },
        },
      ],
    },
    {
      titulo: "Seguir",
      acciones: [
        { nombre: "Tabla · Kanban", queHace: "Cambia la forma de ver las novedades; el navegador la recuerda.", regla: REGLAS.verMesaAyuda },
        {
          nombre: "Ordenar por columna",
          queHace:
            "En la tabla, un clic en el título de una columna (Código, Asunto, Reportado por, Ubicación, Estado, Imágenes o Creado) ordena por ella; otro clic invierte el orden y el tercero vuelve al orden de llegada. El código va por su número y el estado por el orden del flujo.",
          regla: REGLAS.verMesaAyuda,
        },
        {
          nombre: "Buscar · Reportado por",
          queHace: "Filtran por código, asunto, persona o ubicación, y por quién reportó.",
          regla: REGLAS.verMesaAyuda,
        },
        {
          nombre: "Estados visibles",
          queHace:
            "Oculta estados en la tabla y el Kanban; se guarda para tu usuario en todos tus dispositivos. «Mostrar todos temporalmente» los muestra sin cambiar tu preferencia.",
          regla: REGLAS.verMesaAyuda,
          fuente: { archivo: `${ACCIONES}/soporte-preferencias.ts`, funcion: "guardarEstadosOcultosTickets" },
        },
        {
          nombre: "Sí, funciona · No, sigue fallando",
          queHace:
            "En el detalle de una novedad en «Validación del usuario», confirma si la solución de Xentria funciona: «Sí, funciona» la pasa a «Resuelto» (comentario opcional) y «No, sigue fallando» a «Reabierto», contando qué pasó.",
          regla: REGLAS.verMesaAyuda,
          condiciones: [
            "Solo quien reportó la novedad.",
            "Al reabrir es obligatorio explicar qué pasó o qué no salió bien.",
            "Si nadie responde en 7 días, la novedad pasa sola a «Resuelto» y el hilo lo dice.",
          ],
          fuente: { archivo: `${ACCIONES}/soporte.ts`, funcion: "responderValidacionTicket" },
        },
        {
          nombre: "Enviar mensaje",
          queHace: "En el detalle de una novedad, agrega un mensaje a su hilo.",
          regla: REGLAS.verMesaAyuda,
          condiciones: ["Solo quien reportó la novedad (y Xentria)."],
          fuente: { archivo: `${ACCIONES}/soporte.ts`, funcion: "agregarMensajeTicket" },
        },
      ],
    },
    {
      titulo: "Atender",
      acciones: [
        {
          nombre: "Guardar cambios · Mover a…",
          queHace: "Cambia el estado de la novedad y documenta la respuesta oficial o un mensaje para quien la reportó.",
          regla: REGLAS.gestionarNovedad,
          condiciones: [
            "La respuesta oficial se escribe una sola vez: al pasar a «Validación del usuario» o a «Resuelto» se pide solo si la novedad aún no tiene; lo que se añada después va como mensaje del hilo.",
            "«Validación del usuario» le avisa en la campana a quien la reportó para que la pruebe. Una novedad reportada sin cuenta en la plataforma no puede ir a ese estado.",
            "Pasar de «Validación del usuario» a «Resuelto» la confirma en nombre de quien la reportó; si no se escribe nada, el hilo dice que la confirmó Xentria.",
          ],
          fuente: { archivo: `${ACCIONES}/soporte.ts`, funcion: "gestionarTicket" },
        },
        {
          nombre: "Eliminar",
          queHace: "Elimina la novedad y sus archivos de forma definitiva; para retirarla sin borrarla se usa «Cerrado».",
          regla: REGLAS.eliminarNovedad,
          fuente: { archivo: `${ACCIONES}/soporte.ts`, funcion: "eliminarTicketSoporte" },
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Abierto", significado: "Entró y todavía nadie la tomó." },
    { etiqueta: "Reabierto", significado: "Quien la reportó probó la solución y sigue fallando; vuelve a Xentria." },
    { etiqueta: "En evaluación", significado: "Es una mejora de la plataforma y está en estudio." },
    { etiqueta: "En proceso", significado: "Xentria la está atendiendo." },
    {
      etiqueta: "Validación del usuario",
      significado: "Xentria la solucionó; quien la reportó debe probarla y confirmar si funciona.",
    },
    { etiqueta: "Resuelto", significado: "Se solucionó y quedó confirmada (por quien la reportó, por Xentria o a los 7 días sin respuesta)." },
    { etiqueta: "Cerrado", significado: "Cerrada sin más gestión." },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué no veo una novedad resuelta?",
      respuesta: "Por defecto se ocultan «Resuelto» y «Cerrado»: actívalos en «Estados» o usa «Mostrar todos temporalmente».",
    },
    { pregunta: "¿Quién puede escribir en el hilo?", respuesta: "Quien reportó la novedad y Xentria; los demás la ven sin poder escribir." },
    {
      pregunta: "¿Qué pasa si no respondo la validación?",
      respuesta:
        "A los 7 días en «Validación del usuario» la novedad pasa sola a «Resuelto» y el hilo lo deja escrito. Si después sigue fallando, escribe en el hilo para que Xentria la reabra.",
    },
  ],
};
