// Ayuda en pantalla — fichas del borrador de balance (listado y detalle).

import { ESTADOS_ALERTAS } from "../estados-alertas";
import { REGLAS } from "../reglas";
import type { FichaAyuda } from "../tipos";

const ACCIONES_BALANCE = "src/app/actions/balance.ts";

export const FICHA_BORRADORES_BALANCE: FichaAyuda = {
  id: "balance.borradores",
  titulo: "Borrador Balance",
  proposito:
    "Lo que se leyó de cada archivo antes de cargarlo como balance. Nada de esto es oficial todavía: se revisa, se corrige y se carga desde el borrador.",
  antesDeEmpezar: [
    "La columna «N.º» es el número de cada borrador, el mismo que dice su título. Es único entre los borradores de balance; los de los módulos de conciliación llevan su propia numeración. Un borrador recuperado del staging no tiene número («—»).",
  ],
  etapas: [
    {
      titulo: "Revisar",
      acciones: [
        { nombre: "Revisar borrador", queHace: "Abre el borrador para revisarlo, corregirlo y cargarlo.", regla: REGLAS.verBorradoresBalance },
        {
          nombre: "Buscar por N.º, archivo, NIT o razón social",
          queHace: "Filtra la lista. Con un número («45», «#45» o «N.º 45») muestra también el borrador de ese N.º. Las columnas se ordenan pulsando su título.",
          regla: REGLAS.verBorradoresBalance,
        },
      ],
    },
    {
      titulo: "Descartar",
      acciones: [
        {
          nombre: "Descartar borrador",
          queHace: "Elimina el borrador sin cargarlo. No se puede deshacer.",
          regla: REGLAS.descartarBorradorBalance,
          fuente: { archivo: ACCIONES_BALANCE, funcion: "descartarBorrador" },
        },
      ],
    },
  ],
  estados: [
    {
      etiqueta: "Cuadrado",
      significado:
        "Pasa las cuatro condiciones: ecuación contable, partida doble, clases contra el archivo y agrupadoras contra su desglose.",
    },
    {
      etiqueta: "Descuadrado",
      significado:
        "Falla al menos una condición, desde el umbral de descuadre; debajo se ve cuál. Para cargarlo hay que escribir un comentario por cada condición que falla.",
    },
    {
      etiqueta: "Sin verificar",
      significado: "La ecuación y la partida doble cuadran, pero faltan revisar las clases y las agrupadoras: al abrirlo se verifica.",
    },
    { etiqueta: "N archivos · parte N", significado: "Borrador armado con varias partes del mismo período." },
  ],
  preguntas: [
    {
      pregunta: "¿Quién ve un borrador?",
      respuesta:
        "Un borrador con cliente lo ve quien tiene ese cliente en su cartera y puede cargar o revisar balances. Uno sin cliente solo lo ve quien lo cargó.",
    },
  ],
  relacionadas: [{ label: "Balance de comprobación", href: "/balance", permiso: "balance:ver" }],
};

export const FICHA_BORRADOR_BALANCE: FichaAyuda = {
  id: "balance.borrador",
  titulo: "Borrador de balance",
  proposito:
    "La estructura que se leyó del archivo, todavía sin homologar. Aquí corriges la lectura, revisas que cuadre y la cargas como balance oficial.",
  antesDeEmpezar: [
    "El título dice el N.º del borrador, el mismo de la columna «N.º» en Borrador Balance. «vN» es su versión entre los borradores del mismo cliente y período.",
    "Arriba, el mapa del proceso muestra los pasos del balance, resalta que vas en el cargue y dice qué falta para poder cargar el borrador.",
    "Los cambios del árbol no se aplican hasta pulsar «Guardar cambios».",
    "El borrador trae el período que se indicó al cargar el archivo; aquí se puede corregir. Se elige por meses completos: del día 1 al último día del mes, sin días intermedios.",
    "Para cargar se necesitan cliente, período (no futuro y confirmado) y tipo de balance.",
    "Quien puede revisar balances pero no cargarlos abre el borrador en modo consulta: lo revisa y lo puede descartar.",
    "Si el cliente es del Régimen Simple de Tributación (ficha del cliente en Sí), debajo del encabezado (sigue al cliente que eliges) un aviso recuerda homologar su IVA generado, descontable y de devoluciones a las cuentas propias del RST: 240855, 240856, 240857 y 240858. Es un recordatorio: no impide homologar a otras cuentas.",
  ],
  etapas: [
    {
      titulo: "Completar el balance",
      acciones: [
        {
          nombre: "Agregar otra parte",
          queHace:
            "Suma otro archivo del mismo cliente y período al borrador, por ejemplo cuando el ERP saca el estado de situación y el de resultados por separado.",
          regla: REGLAS.cargarBalance,
          condiciones: [
            "El borrador ya tiene cliente.",
            "Sin cambios sin guardar.",
            "No acepta un archivo repetido ni de otro NIT o período.",
          ],
        },
        {
          nombre: "Omitir la de la parte N",
          queHace: "Cuando dos partes traen la misma cuenta con los mismos importes, deja solo una.",
          regla: REGLAS.cargarBalance,
        },
      ],
    },
    {
      titulo: "Corregir la lectura",
      acciones: [
        {
          nombre: "Más acciones (…)",
          queHace:
            "Menú de cada fila: «Reubicar cuenta», «Convertir en agrupadora» o «en movimiento», «Gestionar movimientos», «Desacoplar», «Omitir del cálculo» / «Incluir de nuevo», «Subir un nivel» y «Mover bajo agrupadora».",
          regla: REGLAS.cargarBalance,
          condiciones: ["Mover una cuenta a otra clase contable exige una justificación de al menos 10 caracteres."],
        },
        {
          nombre: "Guardar cambios",
          queHace: "Aplica los cambios pendientes. Se recuerdan por cliente y cuenta y se aplican solos en los borradores siguientes de ese cliente.",
          regla: REGLAS.cargarBalance,
          fuente: { archivo: ACCIONES_BALANCE, funcion: "aplicarCambiosBorrador" },
        },
        {
          nombre: "Descartar cambios",
          queHace: "Deshace «Solo el último cambio» o «Todos los cambios» que aún no se han guardado.",
          regla: REGLAS.cargarBalance,
        },
        { nombre: "Deshacer auto-corrección", queHace: "Revierte el anidado que el sistema corrigió solo.", regla: REGLAS.cargarBalance },
        {
          nombre: "Ajustes avanzados de jerarquía",
          queHace: "Fuerza o quita el modo «solo hojas» cuando el archivo no anida bien sus cuentas.",
          regla: REGLAS.cargarBalance,
        },
        {
          nombre: "Control de manipulaciones manuales",
          queHace:
            "Lista las cuentas movidas a otra clase contable, con la marca «Bloquea la carga hasta comentarlo». «Revisar y justificar» pide una justificación por cuenta, la guarda en el acto y deja cargar; «Deshacer y no repetir» devuelve la cuenta a su lugar. La justificación no queda en el perfil del cliente: si la reubicación viene de ahí, se pide en cada borrador nuevo. Si después se mueve la cuenta a otro destino, se pide de nuevo.",
          regla: REGLAS.cargarBalance,
        },
      ],
    },
    {
      titulo: "Revisar que cuadre",
      acciones: [
        {
          nombre: "Avisos del borrador: bloquean o no",
          queHace: "Cada aviso dice qué hace con la carga. «Bloquea la carga»: «Cargar balance» no deja seguir (falta el cliente, cambios sin guardar o una versión cerrada del mismo corte). «Bloquea la carga hasta comentarlo»: un borrador descuadrado o la advertencia del archivo fuente, que con el comentario pasan a «Comentado · ya no bloquea la carga», y una cuenta movida a otra clase contable, que deja de bloquear al justificarla. «Informativa · no bloquea la carga»: cuentas repetidas entre partes. «No bloquea la carga · se atiende al cerrar»: diferencias con otro balance del mismo corte, que dejan el corte sin cerrar hasta resolverlas.",
          regla: REGLAS.verBorradoresBalance,
        },
        {
          nombre: "Validación del balance (i)",
          queHace: "Explica cómo leer las barras de partida doble, ecuación y clases.",
          regla: REGLAS.verBorradoresBalance,
        },
        { nombre: "Diagnóstico del descuadre", queHace: "Señala las cuentas que explican un descuadre.", regla: REGLAS.verBorradoresBalance },
        { nombre: "Exportar a Excel", queHace: "Descarga lo guardado del borrador (no los cambios sin guardar).", regla: REGLAS.verBorradoresBalance },
        { nombre: "Versiones (N)", queHace: "Otros borradores del mismo cliente y período, con su N.º, la fecha en que se leyeron y su Excel.", regla: REGLAS.verBorradoresBalance },
      ],
    },
    {
      titulo: "Cargar como balance oficial",
      acciones: [
        {
          nombre: "Agregar notas de carga de este cliente",
          queHace: "Notas que se muestran en cada carga del cliente (hasta 2.000 caracteres).",
          regla: REGLAS.cargarBalance,
        },
        {
          nombre: "Comentario(s) de aprobación",
          queHace:
            "Si el borrador está descuadrado, escribes un comentario por cada condición que falla (hasta 1.000 caracteres cada uno). Quedan en el balance como «Justificación del descuadre».",
          regla: REGLAS.cargarBalance,
        },
        {
          nombre: "Agregar nota (opcional)",
          queHace: "Si el borrador cuadra, puedes dejar una nota que acompaña al balance.",
          regla: REGLAS.cargarBalance,
        },
        {
          nombre: "Cargar balance",
          queHace: "Crea la versión oficial del balance («En proceso») y abre su detalle.",
          regla: REGLAS.cargarBalance,
          condiciones: [
            "Cliente, período y tipo de balance elegidos; período no futuro y confirmado con «Sí, es correcto».",
            "Sin cambios sin guardar ni cuentas movidas a otra clase contable sin justificar.",
            "Un comentario por cada condición que falla, si está descuadrado.",
            "El cliente tiene su aplicativo de contabilidad (ERP) en la ficha.",
            "La versión vigente de ese período no está cerrada.",
          ],
          fuente: { archivo: ACCIONES_BALANCE, funcion: "cargarBorrador" },
        },
        {
          nombre: "Descartar borrador",
          queHace: "Elimina el borrador sin cargarlo. No se puede deshacer.",
          regla: REGLAS.descartarBorradorBalance,
          fuente: { archivo: ACCIONES_BALANCE, funcion: "descartarBorrador" },
        },
      ],
    },
  ],
  estados: [
    ...ESTADOS_ALERTAS,
    {
      etiqueta: "Cuadra · Diferencia informativa · No cuadra",
      significado:
        "Estado de la partida doble y de la ecuación: diferencia cero; por debajo del umbral de descuadre, informativa (no bloquea la carga); o desde el umbral, alerta (bloquea la carga hasta comentarla).",
    },
    {
      etiqueta: "Alerta (columna Validación)",
      significado:
        "En ámbar si pide algo: una agrupadora que no cuadra con su desglose o una reubicación por justificar. En azul claro si solo informa: control por cuenta, signo contrario en movimientos o agrupadora manual sin movimientos.",
    },
    { etiqueta: "Omitida · no cuenta", significado: "Fila que quedó fuera del cálculo." },
    { etiqueta: "Clase cruzada", significado: "Cuenta reubicada a otra clase contable; necesita justificación." },
    { etiqueta: "Subtotal duplicado · no se carga", significado: "Subtotal del archivo que repite lo que ya suman sus cuentas." },
    {
      etiqueta: "No cuadra su control",
      significado:
        "Cuenta cuyo saldo inicial + débitos − créditos no da su saldo final (tolera $1 y acepta las dos naturalezas). Se carga con el saldo final del archivo: revisa cuál de los cuatro valores está mal. Desde el umbral de descuadre sale como «Alerta» azul; por debajo, como «Informativo». Un aviso arriba dice cuántas hay.",
    },
    {
      etiqueta: "Balances del mismo corte",
      significado:
        "Compara el borrador con los balances ya cargados que terminan en la misma fecha, al nivel que traen los dos (las auxiliares de 8 dígitos se suman hasta la subcuenta de 6 si el otro no detalla más). Si difiere se puede cargar igual y queda «Inconsistente».",
    },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué está deshabilitado «Cargar balance»?",
      respuesta:
        "Falta algo de lo que pide: cliente, período confirmado, tipo de balance, guardar los cambios, los comentarios de un borrador descuadrado o justificar o deshacer las cuentas movidas a otra clase contable.",
    },
    {
      pregunta: "¿Se pierden mis correcciones en la próxima carga?",
      respuesta:
        "No. Lo que guardas (reubicar, omitir, convertir…) se recuerda por cliente y cuenta y se aplica solo en los borradores siguientes de ese cliente.",
    },
    {
      pregunta: "¿Qué hago si el borrador está descuadrado?",
      respuesta:
        "Revisa el diagnóstico del descuadre y corrige la lectura. Si la diferencia es real, escribe el comentario de cada condición que falla y cárgalo: queda registrado como justificación.",
    },
  ],
  relacionadas: [
    { label: "Borrador Balance", href: "/balance/borradores", permiso: "balance:crear" },
    { label: "Balance de comprobación", href: "/balance", permiso: "balance:ver" },
  ],
};
