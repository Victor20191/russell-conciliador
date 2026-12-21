// Ayuda en pantalla — fichas de Impuestos municipales · AutoReteICA (Municipios ICA, los cargues,
// «Revisar» una declaración y Homologación de campos ICA).
// Describen la pantalla tal como funciona hoy.

import { REGLAS } from "../reglas";
import type { FichaAyuda } from "../tipos";

const ACCIONES = "src/app/actions/autoreteica-configuracion.ts";
const PLANTILLAS = "src/app/(app)/config/municipios-ica";

export const FICHA_MUNICIPIOS_ICA: FichaAyuda = {
  id: "parametros.municipios_ica",
  titulo: "Municipios ICA",
  proposito:
    "Los municipios y distritos donde los clientes declaran ICA, con su clase (solo autorretención o retención y autorretención), en qué municipios declara cada cliente y con qué periodicidad, y el calendario de vencimientos de cada municipio por último dígito del NIT. Es la base de la revisión de AutoReteICA. Todos consultan; agregan, editan y cargan quienes configuran Impuestos.",
  antesDeEmpezar: [
    "El catálogo de municipios vale para todos los clientes. Un municipio se identifica por su nombre y su departamento: hay municipios con el mismo nombre en departamentos distintos (Armenia, Rionegro, Barbosa).",
    "En «Por cliente» y en el filtro de cliente de «Vencimientos» se ven los clientes de tu cartera; los administradores ven todos. El calendario de vencimientos es del municipio: vale para todos los clientes.",
    "El período se identifica por su último mes: el bimestre 04 (julio-agosto) es el mes 8. El vencimiento de un cliente sale del calendario de su municipio, con la periodicidad con la que declara allí y el último dígito de su NIT sin el de verificación (811041214 → 4).",
    "Las pestañas, el cliente, el año y el municipio elegidos quedan en la dirección de la página: al cambiar de pestaña se conservan.",
  ],
  etapas: [
    {
      titulo: "Navegar",
      acciones: [
        {
          nombre: "Pestañas",
          queHace: "«Municipios» (el catálogo), «Por cliente» (los municipios de cada cliente) y «Vencimientos» (el calendario de cada municipio por período y último dígito del NIT). El número cuenta los municipios activos del catálogo y de los clientes y los períodos con calendario del año.",
          regla: REGLAS.verImpuestos,
        },
      ],
    },
  ],
  pestanas: [
    {
      id: "municipios",
      titulo: "Municipios",
      proposito: "El catálogo de municipios y distritos que reciben declaraciones de ICA, con su clase, cuántos clientes lo usan y cuántos períodos de calendario de vencimientos tiene («Vencimientos»).",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Buscar",
              queHace: "Filtra por nombre, departamento o código DANE, sin importar tildes ni mayúsculas.",
              regla: REGLAS.verImpuestos,
            },
            {
              nombre: "Estado",
              queHace: "Muestra los activos (al abrir), los inactivos o todos.",
              regla: REGLAS.verImpuestos,
            },
            {
              nombre: "Clase",
              queHace:
                "Si las declaraciones del municipio son de «Solo autorretención» o de «Retención y autorretención». Es del municipio: la misma para todos los clientes. «Sin definir» en gris si todavía no se ha elegido.",
              regla: REGLAS.verImpuestos,
              condiciones: [
                "Se elige aquí o al agregar los documentos del municipio en un cargue de AutoReteICA, donde es obligatoria; lo que se elige allá queda aquí.",
                "Si un formulario dice otra clase, su revisión lo avisa en azul claro: no impide confirmar.",
              ],
            },
          ],
        },
        {
          titulo: "Editar el catálogo",
          acciones: [
            {
              nombre: "Agregar municipio",
              queHace:
                "Pide el nombre (con sus tildes, como debe verse), el departamento de la lista y, si se conocen, el código DANE de 5 dígitos y la clase. Mientras se escribe, la ventana muestra los municipios del catálogo que se parecen.",
              regla: REGLAS.configurarImpuestos,
              condiciones: [
                "No puede repetirse el nombre y el departamento: las tildes, las mayúsculas y la puntuación no cuentan («Bogota» e «Bogotá» son el mismo).",
                "Un nombre casi igual (una letra de diferencia, dos letras cambiadas o solo los espacios) se avisa en ámbar: si es otro municipio, se guarda con «Guardar de todos modos».",
                "El mismo nombre en otro departamento se informa en azul y se guarda sin más.",
                "El código DANE empieza por el código del departamento (Antioquia, 05).",
              ],
              fuente: { archivo: ACCIONES, funcion: "guardarMunicipioIca" },
            },
            {
              nombre: "Editar",
              queHace: "El lápiz de la fila cambia el nombre, el departamento, el código DANE o la clase, con las mismas reglas que al agregar. Los clientes y el calendario de vencimientos que lo usan siguen con él.",
              regla: REGLAS.configurarImpuestos,
              fuente: { archivo: ACCIONES, funcion: "guardarMunicipioIca" },
            },
            {
              nombre: "Inactivar · Reactivar",
              queHace:
                "El ojo de la fila. Un municipio inactivo no se puede asignar a más clientes ni usar en la carga masiva; los clientes que ya lo tienen lo conservan.",
              regla: REGLAS.configurarImpuestos,
              fuente: { archivo: ACCIONES, funcion: "cambiarEstadoMunicipioIca" },
            },
            {
              nombre: "Eliminar",
              queHace: "La papelera de la fila, con confirmación. Quita el municipio del catálogo; no se puede deshacer.",
              regla: REGLAS.configurarImpuestos,
              condiciones: ["Solo si ningún cliente lo usa (ni en sus cargues ni en su tabla de centros de costo) y no tiene calendario de vencimientos. Con uso, se inactiva."],
              fuente: { archivo: ACCIONES, funcion: "eliminarMunicipioIca" },
            },
          ],
        },
      ],
    },
    {
      id: "clientes",
      titulo: "Por cliente",
      proposito: "En qué municipios declara cada cliente, con qué periodicidad (mensual o bimestral) y desde dónde se configuró.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Cliente",
              queHace: "Elige un cliente (escribe parte del nombre o del NIT) o déjalo en todos. El cliente elegido también queda como filtro de la pestaña Vencimientos.",
              regla: REGLAS.verMunicipiosIcaCliente,
            },
            {
              nombre: "Buscar · Periodicidad · Estado",
              queHace: "Filtra por municipio, departamento o nota, por periodicidad y por estado: activos (al abrir), desactivados o todos.",
              regla: REGLAS.verMunicipiosIcaCliente,
            },
          ],
        },
        {
          titulo: "Configurar a mano",
          acciones: [
            {
              nombre: "Agregar municipio a un cliente",
              queHace: "Elige el cliente, el municipio (del catálogo, activo), la periodicidad, si está activo y una nota opcional.",
              regla: REGLAS.configurarMunicipiosIcaCliente,
              condiciones: [
                "Si el cliente ya tiene ese municipio, la ventana lo dice y ofrece editarlo.",
                "Un municipio que no está en el catálogo se agrega primero en la pestaña Municipios, con la carga masiva, con la carga de vencimientos o desde «Agregar documentos» en un cargue de AutoReteICA.",
              ],
              fuente: { archivo: ACCIONES, funcion: "guardarMunicipioCliente" },
            },
            {
              nombre: "Editar",
              queHace: "El lápiz de la fila cambia la periodicidad, la nota y si está activo. El cliente y el municipio no cambian: si están mal, se desactiva la fila y se agrega el correcto.",
              regla: REGLAS.configurarMunicipiosIcaCliente,
              condiciones: ["Al cambiar la periodicidad, el cliente toma los vencimientos de la tabla de la nueva periodicidad en el calendario del municipio."],
              fuente: { archivo: ACCIONES, funcion: "guardarMunicipioCliente" },
            },
            {
              nombre: "Desactivar · Activar",
              queHace: "El ojo de la fila. Desactivado, el cliente ya no declara en ese municipio; la fila queda para la historia y no se borra.",
              regla: REGLAS.configurarMunicipiosIcaCliente,
              condiciones: ["Para activarlo, el municipio tiene que estar activo en el catálogo."],
              fuente: { archivo: ACCIONES, funcion: "cambiarEstadoMunicipioCliente" },
            },
          ],
        },
        {
          titulo: "Cargar en bloque",
          acciones: [
            {
              nombre: "Descargar plantilla Excel",
              queHace:
                "Descarga la plantilla con la lista de tus clientes («NOMBRE · NIT»), los departamentos, las periodicidades y los municipios activos del catálogo. Columnas: cliente, municipio, departamento, periodicidad y nota.",
              regla: REGLAS.configurarImpuestos,
              fuente: { archivo: `${PLANTILLAS}/plantilla-clientes/route.ts`, funcion: "GET" },
            },
            {
              nombre: "Cargar plantilla Excel",
              queHace:
                "En dos pasos con el mismo archivo. «Revisar» muestra los municipios nuevos que se crearán en el catálogo (con sus parecidos y homónimos), las filas que se crean, las que se actualizan con sus cambios y los errores por fila. «Aplicar carga» la escribe.",
              regla: REGLAS.configurarMunicipiosIcaCliente,
              condiciones: [
                "Todo o nada: con un error no se carga nada.",
                "Cada cliente tiene que estar en tu cartera; se elige de la lista o se escribe su NIT, código o nombre exacto.",
                "Un municipio inactivo en el catálogo es error: se reactiva primero.",
                "El mismo municipio del mismo cliente en dos filas: si son iguales se toma una vez; si cambian, es error.",
                "Lo que el archivo no trae queda como está; una nota vacía conserva la que había, y un municipio del cliente desactivado que viene en el archivo se vuelve a activar.",
                "Si se cambia el archivo después de revisar, o el catálogo cambió entretanto, hay que revisar de nuevo.",
              ],
              fuente: { archivo: ACCIONES, funcion: "cargarMunicipiosCliente" },
            },
          ],
        },
      ],
    },
    {
      id: "vencimientos",
      titulo: "Vencimientos",
      proposito:
        "El calendario de vencimientos de ICA de cada municipio: por periodicidad (mensual o bimestral; un municipio puede tener las dos tablas) y período, la fecha de vencimiento de cada último dígito del NIT. Cada cliente toma la fecha de su dígito con la periodicidad con la que declara en el municipio.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Año · Municipio · Cliente · Mostrar",
              queHace:
                "Elige el año y, si se quiere, un municipio o un cliente. La tabla trae una fila por municipio, periodicidad y período, con el mes en que vence y el día de cada dígito del 1 al 0 (si un dígito vence en otro mes, su fecha como día/mes); los períodos sin fecha que usan los clientes o que faltan en un calendario ya empezado salen con «Sin calendario». «Mostrar» deja todo, solo lo que tiene calendario o solo lo que falta.",
              regla: REGLAS.verImpuestos,
              condiciones: [
                "Sin cliente, arriba se ven cuántos municipios y períodos tienen calendario y cuántos faltan por cargar.",
                "Falta por cargar un período sin fecha si lo usa algún cliente de tu cartera o si el municipio, activo, ya tiene cargado otro período del año con esa periodicidad, aunque ningún cliente declare ahí. Con un cliente elegido, solo cuentan los períodos de sus municipios.",
                "Con cliente, solo sus municipios activos con su periodicidad, su último dígito del NIT (sin el de verificación) con la columna resaltada y cuántos de sus períodos del año tienen fecha.",
              ],
            },
          ],
        },
        {
          titulo: "Cargar",
          acciones: [
            {
              nombre: "Descargar plantilla",
              queHace:
                "Descarga la plantilla del año con los filtros elegidos: los calendarios ya cargados escritos y, en blanco, los períodos sin fecha que usan los clientes o que faltan en un calendario ya empezado. Una fila por municipio, periodicidad y período, con el año del reporte, el año y el mes de vencimiento y una columna por dígito del 1 al 0. La hoja «Listas» trae los municipios del catálogo, los períodos y los meses.",
              regla: REGLAS.configurarImpuestos,
              fuente: { archivo: `${PLANTILLAS}/plantilla-vencimientos/route.ts`, funcion: "GET" },
            },
            {
              nombre: "Cargar vencimientos",
              queHace:
                "Sube la plantilla con uno o varios municipios, de cualquier año, para ir agregándolos por partes. Cada fila crea o reemplaza el calendario de su municipio, periodicidad y período; lo que no viene en el archivo se queda como está.",
              regla: REGLAS.configurarImpuestos,
              condiciones: [
                "Todo o nada: con un error no se carga nada.",
                "El municipio está activo en el catálogo (el departamento se puede omitir si solo hay uno con ese nombre). Uno inactivo es un error.",
                "Un municipio que no está en el catálogo se agrega con la carga, con la clase sin definir, si la fila trae su departamento; el resultado dice cuáles se agregaron. Si también existe en otro departamento, la carga lo avisa.",
                "Si el nombre de un municipio que no está en el catálogo se parece al de otro (cambia una letra, dos letras vecinas o los espacios), es un error: se escribe como está en el catálogo o, si es otro municipio, se agrega primero en la pestaña Municipios.",
                "El período es de la periodicidad de la fila (bimestral: los bimestres 01 a 06; mensual: los meses 01 a 12). Sin periodicidad, se toma del período.",
                "En cada casilla del 1 al 0 va el día dentro del mes de vencimiento o, si ese dígito vence en otro mes, la fecha completa (DD/MM/AAAA). Una fila con días trae los 10.",
                "Sin año de vencimiento, se toma el del reporte si el mes de vencimiento es el último del período o uno posterior y, si no, el siguiente.",
                "Cada fecha existe, no es anterior al último mes del período y está a no más de un año de su cierre.",
                "Un vencimiento que cae en el último mes del período, antes de que termine (por ejemplo, el bimestre 06 que vence en diciembre), se carga con un aviso para confirmar que es la fecha del municipio.",
                "El mismo período dos veces en el archivo se toma una vez si trae las mismas fechas; con fechas distintas, es un error.",
                "Las filas sin días se omiten: no borran el calendario que ya estuviera cargado.",
              ],
              fuente: { archivo: ACCIONES, funcion: "importarVencimientosIca" },
            },
          ],
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Activo · Inactivo (catálogo)", significado: "Un municipio inactivo no se asigna a más clientes; los que ya lo tienen lo conservan." },
    { etiqueta: "Activo · Desactivado (cliente)", significado: "Desactivado, el cliente ya no declara en ese municipio." },
    { etiqueta: "Origen", significado: "Cómo se configuró por última vez el municipio del cliente: «A mano», «Carga masiva» o «Desde un cargue» de AutoReteICA." },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué no me deja agregar «Bogota» si escribí sin tilde?",
      respuesta: "Porque el catálogo ya tiene «Bogotá» en el mismo departamento: las tildes, las mayúsculas y la puntuación no cuentan al comparar.",
    },
    {
      pregunta: "¿Qué pasa con los vencimientos si un cliente pasa de mensual a bimestral en un municipio?",
      respuesta: "El calendario del municipio no cambia: guarda aparte la tabla mensual y la bimestral. El cliente toma desde entonces las fechas de la tabla bimestral; si el municipio no la tiene cargada, sale «Sin calendario» y la plantilla la trae en blanco.",
    },
    {
      pregunta: "¿Tengo que cargar todos los municipios de una vez?",
      respuesta: "No. Cada archivo puede traer uno o varios municipios y se van agregando: lo que no viene en el archivo se queda como está. Para corregir un período, se vuelve a subir su fila con las fechas buenas.",
    },
  ],
  relacionadas: [
    { label: "Calendario tributario (DIAN)", href: "/config/calendario-tributario", permiso: "impuestos:ver" },
    { label: "Homologación de campos ICA", href: "/config/homologacion-ica", permiso: "impuestos:ver" },
  ],
};

// ---------------------------------------------------------------------------------------------
// Impuestos · Municipios › AutoReteICA (/impuestos/autoreteica)
// ---------------------------------------------------------------------------------------------

const ACCIONES_CARGUES = "src/app/actions/autoreteica-cargues.ts";
const ACCIONES_CONCILIACION = "src/app/actions/autoreteica-conciliacion.ts";
const ACCIONES_MARCAS = "src/app/actions/autoreteica-marcas.ts";
const ORIGINAL_DECLARACION = "src/app/api/impuestos/autoreteica/declaraciones/[id]/route.ts";
const EXCEL_CARGUE = "src/app/api/impuestos/autoreteica/cargues/[id]/excel/route.ts";

export const FICHA_AUTORETEICA_LISTADO: FichaAyuda = {
  id: "impuestos.autoreteica",
  titulo: "AutoReteICA",
  proposito:
    "Los cargues de declaraciones municipales de ICA (autorretención y retención), uno por cliente y fecha de corte. En cada cargue se agregan las declaraciones de cada municipio del cliente. Todos consultan los cargues de su cartera; los crean quienes cargan impuestos.",
  antesDeEmpezar: [
    "Los municipios del cliente y su periodicidad se configuran en Configuración › Municipios ICA; también se pueden agregar desde el cargue.",
    "Las declaraciones son del cliente y del año: el precierre y el cierre del mismo año las comparten.",
  ],
  etapas: [
    {
      titulo: "Consultar",
      acciones: [
        {
          nombre: "Buscar · Año, corte y estado",
          queHace:
            "Filtra los cargues por cliente, NIT o año, por año y fecha de corte, y por estado. La lista muestra los municipios activos del cargue, su completitud, cuántas declaraciones del año tiene el cliente y el estado.",
          regla: REGLAS.verRevisionImpuestos,
          condiciones: ["El filtro de estado dice cuántos cargues hay de cada uno, contando solo los del año y el corte elegidos."],
        },
        {
          nombre: "Estado",
          queHace:
            "Dice en qué va el cargue según su completitud: «Sin documentos» (el cliente no tiene declaraciones del año ni causales registradas), «Faltan períodos» (algún período esperado hasta el corte no tiene declaración ni causal), «Por confirmar» (todos tienen algo, pero alguno solo tiene declaraciones por confirmar) o «Completo» (todos los períodos están resueltos).",
          regla: REGLAS.verRevisionImpuestos,
          condiciones: [
            "Si faltan períodos y además hay otros por confirmar, el estado es «Faltan períodos».",
            "Los colores son los de la pestaña «Completitud»: magenta lo que falta, ámbar lo que está por confirmar y verde lo completo.",
          ],
        },
        {
          nombre: "Completos · Por confirmar",
          queHace:
            "«Completos» dice cuántos de los períodos esperados hasta la fecha de corte están resueltos («61 de 84»): con una declaración confirmada o con la causal de un período sin declaración. «Por confirmar» cuenta los períodos que solo tienen declaraciones por confirmar. Salen de la misma cuenta de la pestaña «Completitud» del cargue.",
          regla: REGLAS.verRevisionImpuestos,
          condiciones: ["Los municipios retirados del cargue no entran en la cuenta."],
        },
      ],
    },
    {
      titulo: "Crear y eliminar",
      acciones: [
        {
          nombre: "Nuevo cargue",
          queHace:
            "Elige el cliente, el año y la fecha de corte: «Precierre, con fecha de corte hasta el período» de un mes de enero a noviembre, o «Cierre, con fecha de corte al 31 de diciembre». El cargue nace con los municipios activos del cliente, cada uno con su periodicidad, y se abre.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Solo con los clientes de tu cartera.",
            "Si ya existe el cargue de ese cliente y esa fecha de corte, se abre ese en lugar de crear otro.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "crearCargueIca" },
        },
        {
          nombre: "Eliminar",
          queHace: "La papelera de la fila, con confirmación. Quita el cargue y su lista de municipios.",
          regla: REGLAS.eliminarImpuestos,
          condiciones: [
            "Las declaraciones del cliente y el año se conservan: las usan los otros cargues del año.",
            "El auxiliar de ingresos adjunto al cargue se borra con él; la tabla de centros de costo es del cliente y se conserva.",
            "Las marcas y las cuentas excluidas de la conciliación son del cliente y la fecha de corte: si se crea otra vez el cargue de ese corte, vuelven a aparecer.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "eliminarCargueIca" },
        },
      ],
    },
  ],
  relacionadas: [{ label: "Municipios ICA", href: "/config/municipios-ica", permiso: "impuestos:ver" }],
};

export const FICHA_AUTORETEICA_CARGUE: FichaAyuda = {
  id: "impuestos.autoreteica_cargue",
  titulo: "Cargue de AutoReteICA",
  proposito:
    "Los municipios del cliente con sus declaraciones de ICA del año. Se agregan los documentos de cada municipio: la IA los lee, los controla y quedan por confirmar; cada una se revisa y se confirma en «Revisar», o en bloque las que no tienen nada pendiente. «Completitud» dice, período por período hasta la fecha de corte, qué está completo y qué falta; «Valores» muestra los campos de las declaraciones que cuentan, y «Conciliación» compara la base declarada con los ingresos de la contabilidad, por municipio. El Excel lleva las tres cosas.",
  antesDeEmpezar: [
    "Se cargan declaraciones en PDF o imagen (JPG, PNG, WEBP o GIF), de hasta 10 MB. Un documento de Word se guarda primero como PDF o imagen.",
    "La lectura con IA tarda unos segundos por documento; se leen de a dos.",
    "Para conciliar hace falta el auxiliar de ingresos del cliente en Excel, con la cuenta, el municipio o el centro de costo, y el valor. Leerlo no usa IA.",
  ],
  etapas: [
    {
      titulo: "Navegar",
      acciones: [
        {
          nombre: "Pestaña Municipios",
          queHace: "Los municipios del cargue, las declaraciones por confirmar y las confirmadas. El número cuenta los municipios activos del cargue.",
          regla: REGLAS.verRevisionImpuestos,
        },
        {
          nombre: "Pestaña Completitud",
          queHace: "Cada período esperado de cada municipio hasta la fecha de corte, con su estado. El número cuenta los períodos que faltan.",
          regla: REGLAS.verRevisionImpuestos,
        },
        {
          nombre: "Pestaña Valores",
          queHace: "Los campos de las declaraciones confirmadas que cuentan, por municipio y período, con el acumulado de cada municipio y el total del cargue.",
          regla: REGLAS.verRevisionImpuestos,
        },
        {
          nombre: "Pestaña Conciliación",
          queHace: "Los ingresos del auxiliar del cliente frente a la base declarada, en total y por municipio. El número cuenta los municipios por explicar.",
          regla: REGLAS.verRevisionImpuestos,
        },
        {
          nombre: "Resumen de completitud",
          queHace: "Debajo de los datos del cargue: «N de M períodos completos · K por confirmar · J municipios sin documentos». Los municipios retirados del cargue no entran.",
          regla: REGLAS.verRevisionImpuestos,
        },
        {
          nombre: "Descargar Excel",
          queHace:
            "Descarga el cargue con la marca, en hojas: «Completitud» (el resumen, una fila por municipio y una columna por mes hasta el corte con el estado de cada período, los municipios retirados y las declaraciones fuera de los períodos esperados) y «Declaraciones» (una fila por declaración confirmada o por confirmar del cliente y el año, con los datos de la presentación —vencimiento, presentación, radicado, la fecha límite del formulario y los días calendario frente al vencimiento—, después los campos de dinero, del 4 al 14, con los otros valores que suman o restan, en el orden de «Revisar», el tipo de cada sanción, si la base gravable se calculó con la tarifa, la explicación de la diferencia en la suma y si cuenta en la completitud). Si el cargue tiene el auxiliar de ingresos, trae también «Conciliación»: los totales y de qué se compone la diferencia, las cuentas que no valen lo mismo en el balance, cada municipio con sus marcas y su estado, la explicación de cada marca, las cuentas excluidas y los ingresos que no caen en un municipio del cargue.",
          regla: REGLAS.verRevisionImpuestos,
          condiciones: ["La descarga queda en la bitácora."],
          fuente: { archivo: EXCEL_CARGUE, funcion: "GET" },
        },
      ],
    },
  ],
  pestanas: [
    {
      id: "municipios",
      titulo: "Municipios",
      proposito: "Cada municipio del cargue con su periodicidad, cuántas declaraciones del año tiene y cuántas están por confirmar; abajo, las que están por confirmar y las confirmadas.",
      etapas: [
        {
          titulo: "Municipios",
          acciones: [
            {
              nombre: "Lista de municipios",
              queHace: "«Períodos al corte» dice si el municipio está completo: cuántos de sus períodos hasta la fecha de corte están resueltos, cuántos faltan por cargar y cuántos por confirmar. Al pulsar la marca de uno incompleto se abre «Completitud», donde se ve cuál período es. Retirado del cargue, dice «Retirado», con su motivo.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Verde, completo: todos sus períodos hasta el corte tienen una declaración confirmada o la causal de «Sin declaración».",
                "Ámbar: no falta cargar ninguna declaración, solo confirmar.",
                "Magenta: falta la declaración de al menos un período.",
                "«Por confirmar» cuenta las declaraciones del municipio en el año; «Períodos al corte», solo los períodos hasta la fecha de corte.",
              ],
            },
            {
              nombre: "Retirar",
              queHace:
                "Pide el motivo, en un modal. El municipio deja de esperarse en este cargue, sale de los totales de la completitud y se descartan sus declaraciones del año, por confirmar y confirmadas: el modal dice cuántas. También se retira desde la pestaña «Completitud».",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Si tiene declaraciones confirmadas, retirarlo pide además el permiso para eliminar en impuestos, como descartarlas una por una; sin él, el modal lo dice y no deja retirarlo.",
                "Las declaraciones son del cliente y el año: también dejan de contar en el otro cargue del año (precierre o cierre). Si se vuelve a incluir el municipio no regresan: se cargan los archivos otra vez. La homologación aprendida se conserva.",
                "No borra sus causales ni cambia la configuración del cliente: para que tampoco se espere en los próximos cargues, se desactiva en Configuración › Municipios ICA.",
                "Queda en la bitácora con el motivo y cuántas declaraciones se descartaron, y cada descarte por aparte.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "retirarMunicipioCargueIca" },
            },
            {
              nombre: "Volver a incluir",
              queHace: "En un municipio retirado: vuelve a esperarse en el cargue con su periodicidad, y su motivo de retiro se borra. Las declaraciones descartadas al retirarlo no regresan: se cargan otra vez con «Agregar documentos». También desde la pestaña «Completitud».",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CARGUES, funcion: "volverAIncluirMunicipioCargueIca" },
            },
            {
              nombre: "Incluir",
              queHace:
                "Si el cliente tiene municipios configurados que no están en el cargue (por ejemplo, agregados después de crearlo), un aviso los lista con «Incluir» en cada uno e «Incluir todos». Entran con la periodicidad de la configuración del cliente.",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CARGUES, funcion: "incluirMunicipiosCargueIca" },
            },
          ],
        },
        {
          titulo: "Agregar documentos",
          acciones: [
            {
              nombre: "Municipio, periodicidad y clase",
              queHace:
                "«Agregar documentos» (arriba o en la fila de un municipio) pide el municipio, la periodicidad, la clase y los archivos. La periodicidad llega puesta: la del municipio en el cargue o en la configuración del cliente. Antes de leer el primer archivo, el municipio queda en el cargue y en la configuración del cliente con la periodicidad elegida; si la cambias, se actualiza en los dos.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "La clase («Solo autorretención» o «Retención y autorretención») es obligatoria y es del municipio: llega la de Municipios ICA para confirmarla. Si no tenía o la cambias, queda en Municipios ICA para todos los clientes, y el cambio queda en la bitácora.",
                "Un municipio que no está en la lista se agrega escribiéndolo y eligiendo «Agregar \"…\" como municipio nuevo»: pide el departamento y queda en el catálogo de Municipios ICA.",
                "Si el catálogo tiene un municipio con un nombre parecido, se avisa en ámbar: si es otro municipio, se confirma; si es el mismo, se elige de la lista. Con el mismo nombre y departamento se usa el que ya existe.",
                "Un municipio inactivo en el catálogo no se puede usar: se reactiva primero en Configuración › Municipios ICA.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "prepararMunicipioCargueIca" },
            },
            {
              nombre: "Leer documentos",
              queHace:
                "Cada archivo se revisa (tipo y tamaño), se lee con IA, se controla y queda «por confirmar» con el original guardado. Mientras tanto se ve «Leyendo N de M» y, al final, cuántos se leyeron y cuáles se rechazaron, con el motivo.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Cada declaración queda guardada en cuanto se lee: al terminar no hay que pulsar nada más. La ventana se cierra con la X; antes, se pueden elegir más archivos de ese u otro municipio y el botón para leerlos vuelve a aparecer.",
                "Se rechaza, sin guardar nada: un soporte de pago, un documento que no es una declaración de ICA, la declaración de otro contribuyente (otro NIT) y un archivo que ya está cargado para el cliente (el aviso dice en qué municipio y período).",
                "Si el NIT que se leyó no es el del cliente pero la razón social sí, no se rechaza: suele ser una imagen que no se lee bien. Queda por confirmar con un aviso en azul claro para comprobar en el original el NIT y los valores. Si la razón social tampoco es la del cliente y el NIT se parece, el rechazo pide subirla con mejor calidad.",
                "Un PDF con las declaraciones de dos municipios se carga en cada municipio: en cada uno se toma la suya y se avisa la otra.",
                "Si la IA no logra leer el documento, se rechaza con «No se pudo leer» y se puede volver a intentar o subirlo como imagen.",
                "Cada renglón leído llega con un campo propuesto: el de la homologación del municipio; si no la hay, el de otros municipios que tienen el mismo rótulo homologado (si todos coinciden); si no, el que propone la IA.",
                "Los campos que la última declaración confirmada del municipio marcó «No viene en el formulario» llegan propuestos igual. Si allí la base gravable se calculó con la tarifa, llega propuesto el mismo cálculo, con la tarifa que el cliente usó antes en ese municipio.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "importarDeclaracionIca" },
            },
          ],
        },
        {
          titulo: "Por confirmar",
          acciones: [
            {
              nombre: "Filtrar y ordenar",
              queHace:
                "Arriba de la lista: buscar (por municipio, período, número o archivo, sin importar tildes ni mayúsculas; con varias palabras, cada una debe estar en alguno de ellos) y filtrar por municipio, período, tipo, clase y controles (con algo por resolver, nada impide confirmar, con avisos o sin observaciones). Al abrir, la lista va por municipio y, dentro de cada uno, por período (del bimestre 01 o el mes 01 en adelante). Un clic en el título de una columna la ordena; otro la invierte y el tercero vuelve al orden por municipio y período. El título dice cuántas se ven de cuántas hay.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "El período se ordena por el mes en que termina y los controles por lo que impide confirmar y luego por los avisos. Las que no tienen el dato quedan al final. A igual valor, se conserva el orden por municipio y período.",
                "Los filtros y el orden solo cambian lo que se ve, y se pierden al salir de la pantalla. Filtrar no suelta lo escogido: «Confirmar seleccionadas» y «Descartar seleccionadas» toman todas las escogidas, también las que el filtro oculta.",
                "Las listas de municipio, tipo y clase aparecen cuando hay más de una opción.",
              ],
            },
            {
              nombre: "Controles",
              queHace:
                "Cada declaración muestra cuántos puntos quedan por resolver y cuántos avisos tiene; con un clic se ven los mensajes, primero los que impiden confirmar. Son los mismos que muestra «Revisar» al abrirla: se calculan cada vez con lo guardado y la homologación de hoy. Se controlan, entre otros, el municipio, el NIT y su dígito de verificación, el año, el período, el total a pagar y la suma de los renglones (con una tolerancia de $1.000).",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Los colores son los de «Revisar»: magenta si hay que corregir un dato (municipio, año, período o un valor que no es un importe), ámbar si se resuelve eligiendo (clasificar un renglón, marcar «No viene», el tipo de cada sanción, la tarifa para calcular la base) y azul claro el aviso.",
                "Lo que se cambia en «Revisar» cuenta aquí cuando se guarda: se guarda solo a los pocos segundos.",
              ],
            },
            {
              nombre: "Revisar",
              queHace: "Abre la declaración junto a su original para clasificar los renglones, corregir lo leído, resolver lo pendiente y confirmarla.",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Confirmar seleccionadas",
              queHace:
                "Con confirmación. Las declaraciones se escogen con las casillas de la lista; la del encabezado escoge o suelta todas las que se ven. La ventana separa las escogidas: dice cuáles hay que confirmar una por una en «Revisar», con su enlace, y cuáles se pueden confirmar desde aquí, con el botón «Confirmar las N que se pueden». Al final dice cuántas confirmó y, de las demás, por qué siguen por confirmar.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Desde la lista solo se confirma una declaración sin controles: nada por resolver y ningún aviso («Sin observaciones»). La que tiene algo, aunque sea un aviso, se confirma en «Revisar», viéndola contra su original.",
                "Antes de confirmar, cada una se vuelve a calcular con la homologación de hoy. Sigue por confirmar, y se dice por qué, si le apareció algún control, si un rótulo está homologado a otro campo en el municipio o si hay otra confirmada del mismo municipio y período.",
                "Cada declaración confirmada guarda su homologación y queda en la bitácora. Al confirmar se sueltan las escogidas; «Limpiar» las suelta sin confirmar.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "confirmarDeclaracionesIca" },
            },
            {
              nombre: "Descartar seleccionadas",
              queHace:
                "Con confirmación. Descarta de una vez las declaraciones escogidas con las casillas (la del encabezado escoge todas las que se ven): la ventana las lista y «Sí, descartar las N» las descarta. Como «Descartar» en cada fila, dejan de contar y sus archivos se pueden volver a cargar.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Solo descarta declaraciones por confirmar; una confirmada se descarta en «Confirmadas», una por una.",
                "Si alguna se confirmó o se descartó entretanto, no se toca, y el mensaje lo dice.",
                "Cada descarte queda en la bitácora. Al descartar se sueltan las escogidas.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "descartarDeclaracionesIca" },
            },
            {
              nombre: "Ver original",
              queHace: "Abre el PDF o la imagen tal como se cargó.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: ["Si el original no supera la verificación de integridad, no se muestra."],
              fuente: { archivo: ORIGINAL_DECLARACION, funcion: "GET" },
            },
            {
              nombre: "Descartar",
              queHace: "Con confirmación. La declaración deja de contar y el archivo se puede volver a cargar. El descarte queda en la bitácora.",
              regla: REGLAS.cargarImpuestos,
              condiciones: ["Una confirmada se descarta en «Confirmadas», con el permiso para eliminar en impuestos."],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "descartarDeclaracionIca" },
            },
          ],
        },
        {
          titulo: "Confirmadas",
          acciones: [
            {
              nombre: "Lista de confirmadas",
              queHace: "Cada declaración confirmada del cliente y el año, con su período, tipo, número, establecimiento, total a pagar (campo 13) y quién la confirmó y cuándo.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Llega contraída, con el número de confirmadas en el título: se expande o se contrae al pulsarlo. Al contraerla se conservan la búsqueda, los filtros y el orden.",
                "Se busca y se filtra igual que en «Por confirmar» (por municipio, período y tipo; la búsqueda incluye el establecimiento) y, como allá, al abrir va por municipio y período; se ordena con un clic en el título de cada columna. El total a pagar y la fecha de confirmación empiezan de mayor a menor.",
              ],
            },
            {
              nombre: "Ver",
              queHace: "Abre la declaración confirmada en «Revisar», sin cambios, con lo que se corrigió a mano frente a lo leído.",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Descartar",
              queHace: "Con confirmación. La declaración confirmada deja de contar y el archivo se puede volver a cargar. La homologación aprendida se conserva y el descarte queda en la bitácora.",
              regla: REGLAS.eliminarImpuestos,
              fuente: { archivo: ACCIONES_CARGUES, funcion: "descartarDeclaracionIca" },
            },
          ],
        },
      ],
    },
    {
      id: "completitud",
      titulo: "Completitud",
      proposito:
        "Una fila por municipio activo del cargue y una columna por mes hasta la fecha de corte. Cada período esperado dice si está completo, por confirmar, sin declaración (con su causal) o si falta.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Períodos esperados",
              queHace:
                "Salen de la periodicidad del municipio en el cargue y de la fecha de corte: a agosto, un municipio mensual espera 8 y uno bimestral 4 (el bimestre ocupa sus dos meses). Un mes que no cierra un período del municipio se ve con una raya. A la derecha, cuántos están completos, cuántos faltan y cuántos quedan por confirmar.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Un municipio configurado sin nada cargado aparece con todos sus períodos en «Falta» hasta que se cargue la declaración, se registre la causal o se retire del cargue.",
                "Cuentan las declaraciones del cliente y el año que no están descartadas, hayan entrado por este cargue o por otro.",
              ],
            },
            {
              nombre: "Correcciones y establecimientos",
              queHace:
                "Con correcciones, cuenta la última (la que dice qué número corrige reemplaza a esa; si no lo dice, a la más reciente del mismo establecimiento). Con varias declaraciones del mismo período, una por establecimiento, todas cuentan y se suman. La celda lo indica: «Corrección», «N establ.».",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: ["Una declaración con la autorretención en 0 cuenta como presentada."],
            },
            {
              nombre: "Detalle del período",
              queHace:
                "Un clic en la celda abre el período: sus declaraciones (cuál cuenta, cuál reemplazó una corrección y cuáles están por confirmar, con «Revisar» o «Ver»), el vencimiento (del calendario del municipio, con el último dígito del NIT del cliente) y la causal, si la hay. Desde un período que falta se puede «Agregar documentos» del municipio.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: ["Si el período no tiene vencimiento, «Cargar vencimientos» lleva a Municipios ICA › Vencimientos con el municipio, el cliente y el año del cargue; cargarlo pide el permiso para configurar Impuestos."],
            },
            {
              nombre: "Fuera de los períodos esperados",
              queHace:
                "Las declaraciones que no caen en un período esperado se listan aparte con el motivo y no cuentan: sin período, posterior a la fecha de corte, de otra periodicidad que la del municipio en el cargue (una mensual en un municipio bimestral), de un mes que no cierra un período del municipio o de un municipio que no está en el cargue.",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Municipios retirados",
              queHace: "Se listan aparte, con el motivo, quién los retiró y cuándo, y cuántas declaraciones del año les quedan sin descartar; no entran en los totales. «Volver a incluir» los trae de nuevo.",
              regla: REGLAS.verRevisionImpuestos,
            },
          ],
        },
        {
          titulo: "Resolver",
          acciones: [
            {
              nombre: "Registrar la causal",
              queHace:
                "En el detalle de un período sin declaración confirmada: escribe por qué el cliente no declaró ese período. El período queda «Sin declaración» y cuenta como resuelto.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Solo en un período esperado de un municipio activo del cargue que no tenga una declaración confirmada.",
                "La causal es del cliente y del año: la ven también los otros cargues del año (precierre y cierre).",
                "Si después llega una declaración por confirmar de ese período, queda «Por confirmar»; confirmada, «Completo», y la causal se puede quitar.",
                "Queda en la bitácora.",
              ],
              fuente: { archivo: ACCIONES_CARGUES, funcion: "registrarPeriodoSinDeclaracionIca" },
            },
            {
              nombre: "Quitar la causal",
              queHace: "En el detalle del período: la causal se borra y el período vuelve a lo que digan sus declaraciones (o a «Falta»).",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CARGUES, funcion: "quitarPeriodoSinDeclaracionIca" },
            },
            {
              nombre: "Retirar del cargue",
              queHace: "Bajo el nombre del municipio: pide el motivo, el municipio deja de esperarse en este cargue y se descartan sus declaraciones del año, como «Retirar» en la pestaña «Municipios».",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CARGUES, funcion: "retirarMunicipioCargueIca" },
            },
          ],
        },
      ],
    },
    {
      id: "oportunidad",
      titulo: "Oportunidad",
      proposito:
        "Por municipio activo y período esperado, las fechas de las declaraciones confirmadas que cuentan y si se presentaron a tiempo frente al vencimiento del calendario del municipio. El número de la pestaña son los períodos presentados tarde.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Fechas por período",
              queHace:
                "El vencimiento (1, del calendario del municipio, con la fecha límite del formulario debajo si es otra), la presentación (2, la última de las vigentes), el cumplimiento y el radicado (3). Con varios establecimientos, la última presentación y todos los radicados; con correcciones, la última.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Las declaraciones por confirmar no cuentan hasta que se confirman.",
                "Sin vencimiento en el calendario del municipio, la columna dice «Sin calendario»: se carga en Municipios ICA › Vencimientos.",
              ],
            },
            {
              nombre: "Cumplimiento",
              queHace:
                "La presentación frente al vencimiento: «A tiempo» (verde) si se presentó el día del vencimiento o antes, con los días calendario de anticipación; «Tarde» (azul claro, informa) si después, con los días calendario de atraso; «Sin calendario» si se presentó y el municipio no tiene el vencimiento de ese período. Sin fecha de presentación, vacío.",
              regla: REGLAS.verRevisionImpuestos,
            },
          ],
        },
      ],
    },
    {
      id: "valores",
      titulo: "Valores",
      proposito:
        "Por municipio activo y período esperado, los campos de dinero de las declaraciones confirmadas que cuentan, con el acumulado de cada municipio y el total del cargue. Las fechas están en «Oportunidad».",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Valores por período",
              queHace:
                "Los campos de dinero 4 a 14 y los otros valores que suman o restan para llegar al total, como se guardaron al confirmar y en el orden de «Revisar». Con varios establecimientos, la suma; con correcciones, la última.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Lo que el formulario no trae («No viene») queda vacío, no en 0.",
                "La base gravable que no viene en el formulario y se calculó con la tarifa dice «Calculada» debajo de su valor.",
                "«Otros que suman» y «Otros que restan» son los renglones clasificados así en «Revisar» (una tercera sanción, lo pagado en la declaración que se corrige, una exención…): explican un total distinto de la suma de los campos. El saldo a favor (14) no entra en la suma.",
                "Debajo del valor de cada sanción (10 y 11) va su tipo; con varios establecimientos de tipos distintos, todos.",
                "Las declaraciones por confirmar no suman hasta que se confirman.",
              ],
            },
            {
              nombre: "Acumulado y total",
              queHace: "Debajo de cada municipio, la suma de sus períodos; al final, el total del cargue (los municipios retirados no entran).",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Pantalla completa",
              queHace: "Abre la tabla de valores en toda la pantalla, con los títulos fijos al desplazarse. Se sale con el mismo botón o con Esc.",
              regla: REGLAS.verRevisionImpuestos,
            },
          ],
        },
      ],
    },
    {
      id: "conciliacion",
      titulo: "Conciliación",
      proposito:
        "Los ingresos del auxiliar contable del cliente (cuentas 4) frente a la base gravable declarada (campo 4), en total y por municipio, acumulado de enero a la fecha de corte. El número de la pestaña son los municipios por explicar.",
      etapas: [
        {
          titulo: "Auxiliar de ingresos",
          acciones: [
            {
              nombre: "Adjuntar auxiliar",
              queHace:
                "Sube el reporte de ingresos del ERP (.xlsx, hasta 60 MB), propone la hoja y la columna de cada dato (cuenta, municipio, centro de costo, fecha, y débito y crédito o un solo valor neto) y, al confirmarlas, suma los ingresos por cuenta, municipio, centro y mes. El siguiente auxiliar del cliente llega con las mismas columnas.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Hace falta el municipio o el centro de costo; si el archivo trae los dos, manda el municipio de la fila.",
                "Solo se suman las cuentas que empiezan por 4, sin las que agrupan a otras del mismo archivo. Las ventas quedan en positivo y las devoluciones en negativo.",
                "Con fecha, entra lo del año hasta la fecha de corte; lo demás no se suma y la lista lo dice. Sin fecha, quien lo adjunta indica los meses y confirma que el archivo no trae otros.",
                "Se puede adjuntar un archivo por mes. Dos archivos del cargue no pueden traer el mismo mes.",
              ],
              fuente: { archivo: ACCIONES_CONCILIACION, funcion: "adjuntarAuxiliarIca" },
            },
            {
              nombre: "Quitar",
              queHace: "Con confirmación. Los ingresos de ese archivo salen de la conciliación; la tabla de centros de costo del cliente se conserva.",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CONCILIACION, funcion: "quitarAuxiliarIca" },
            },
            {
              nombre: "Meses que faltan",
              queHace: "Dice qué meses, de enero a la fecha de corte, no trae ningún archivo. Mientras falte alguno, las diferencias no son reales.",
              regla: REGLAS.verRevisionImpuestos,
            },
          ],
        },
        {
          titulo: "Conciliar",
          acciones: [
            {
              nombre: "Total de ingresos de la empresa",
              queHace:
                "La base declarada en todos los municipios, el total del auxiliar y el total de las cuentas 4 del balance cerrado del cliente que termina en la fecha de corte, con sus diferencias. Si hay cuentas excluidas, el auxiliar y el balance dicen cuánto se les resta y cuánto queda en la base. Debajo, de qué se compone la diferencia entre el auxiliar y lo declarado: los municipios del cargue, las cuentas excluidas, los municipios sin declaración, lo que no tiene municipio y los meses que todavía no se declaran.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "El auxiliar y el balance se comparan completos, también con las cuentas excluidas, porque el balance comprueba que al auxiliar no le falte nada. Si no coinciden, «Auxiliar frente al balance, por cuenta» dice en cuáles está la diferencia.",
                "«Diferencia explicada»: los totales no coinciden, pero cada cuenta con diferencia tiene marcas que la cubren.",
                "Sin un balance cerrado a la fecha de corte, lo dice; la comparación por municipio se puede hacer igual.",
              ],
            },
            {
              nombre: "Auxiliar frente al balance, por cuenta",
              queHace:
                "Las cuentas 4 que no valen lo mismo en el auxiliar y en el balance: lo que trae cada uno («No la trae» si la cuenta falta), la diferencia, sus marcas y su estado. Llega abierta si queda algo por explicar y contraída si no; se abre o se cierra con el título. Las cuentas iguales no se listan, solo se dice cuántas son.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Solo sale si hay un balance cerrado a la fecha de corte y alguna cuenta vale distinto.",
                "Si uno de los dos trae la cuenta más detallada, sus subcuentas se suman para compararla y el renglón dice cuántas.",
                "Si los totales coinciden, las cuentas que se compensan entre sí solo informan.",
                "El monto desde el que una cuenta queda por explicar es el mismo de los municipios, en Parámetros de alertas («Ingresos por municipio de AutoReteICA»).",
              ],
            },
            {
              nombre: "Por municipio",
              queHace:
                "La base declarada, los ingresos del auxiliar y la diferencia (auxiliar menos declarado) de cada municipio activo, hasta el último período que ya declara. Al abrir un municipio se ven sus ingresos por cuenta y por centro de costo. «Ver solo lo pendiente» deja los que piden algo.",
              regla: REGLAS.verRevisionImpuestos,
              condiciones: [
                "Solo cuentan las declaraciones confirmadas. Con un período por confirmar o sin declaración no hay diferencia: el renglón dice cuál falta.",
                "Con un bimestre abierto a la fecha de corte, los ingresos de ese mes van aparte, porque todavía no se declaran. Los de las cuentas excluidas también.",
                "Si la base de algún período no viene en el formulario y se calculó con la tarifa, el municipio lo dice: esa base es aproximada, porque el impuesto del formulario viene redondeado, y la diferencia puede pedir una marca.",
                "El monto desde el que una diferencia queda «Por explicar» se cambia en Parámetros de alertas («Ingresos por municipio de AutoReteICA»).",
              ],
            },
            {
              nombre: "Ingresos sin declaración en el cargue",
              queHace:
                "Los municipios donde el auxiliar trae ventas y que no están activos en el cargue, con su valor. Solo informan: si el cliente declara en alguno, se agregan sus documentos en «Municipios».",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Ingresos sin municipio ni centro de costo",
              queHace:
                "Por cuenta, los ingresos del auxiliar que no traen ninguno de los dos, como los rendimientos financieros. No se pueden llevar a un municipio: si son ventas de un almacén, se pide el auxiliar con su centro de costo y se adjunta de nuevo; si el cliente no las declara en el ICA, «Excluir» las saca de la base con su explicación.",
              regla: REGLAS.verRevisionImpuestos,
            },
            {
              nombre: "Es este municipio del cargue",
              queHace: "Cuando el auxiliar escribe de otra forma un municipio del cargue, se elige cuál es: sus ingresos pasan al municipio y queda recordado para los demás cargues del cliente.",
              regla: REGLAS.cargarImpuestos,
              fuente: { archivo: ACCIONES_CONCILIACION, funcion: "guardarUbicacionesIca" },
            },
          ],
        },
        {
          titulo: "Cuentas excluidas de la base",
          acciones: [
            {
              nombre: "Excluir cuentas",
              queHace:
                "La base son todas las cuentas 4 del auxiliar de ingresos. Aquí se escogen las que el cliente no declara en el ICA y se escribe por qué, con la referencia del anexo y hasta 5 soportes de 10 MB (imagen, PDF, Excel o CSV) si hacen falta. Sus ingresos se restan de la comparación de todos los municipios y su total queda en «De qué se compone la diferencia».",
              regla: REGLAS.marcarImpuestos,
              condiciones: ["Es una sola lista para los dos: las cuentas se escogen del auxiliar, aunque no haya un balance cargado, y cuando lo haya se restan también de él. El balance guardado no cambia.", "La explicación tiene al menos 10 caracteres.", "Una cuenta está en una sola exclusión.", "Cada exclusión toma un número de la misma serie de las marcas."],
              fuente: { archivo: ACCIONES_MARCAS, funcion: "guardarExclusionIca" },
            },
            {
              nombre: "Editar · Quitar la exclusión",
              queHace: "«Editar» cambia las cuentas, la explicación, la referencia o los soportes. Dentro, «Quitar la exclusión» la borra con sus soportes y sus cuentas vuelven a la base.",
              regla: REGLAS.marcarImpuestos,
              fuente: { archivo: ACCIONES_MARCAS, funcion: "quitarMarcaIca" },
            },
            {
              nombre: "Excluirlas también aquí",
              queHace: "Si en el último corte anterior del cliente se excluyeron cuentas que en este todavía entran, un aviso las nombra y este botón las excluye con la misma explicación, sin sus soportes.",
              regla: REGLAS.marcarImpuestos,
              fuente: { archivo: ACCIONES_MARCAS, funcion: "traerExclusionesIca" },
            },
          ],
        },
        {
          titulo: "Explicar diferencias",
          acciones: [
            {
              nombre: "Poner una marca",
              queHace:
                "En la columna «Marcas» de cada municipio: explica su diferencia con una nota y, si se quiere, la referencia del anexo y soportes. La marca toma un número y dice el monto que explica (propone lo que falta). Un municipio puede llevar varias: queda «Explicada» cuando lo que falta entre todas baja del monto de Parámetros de alertas, y vuelve a «Por explicar» si la diferencia cambia.",
              regla: REGLAS.marcarImpuestos,
              condiciones: [
                "El municipio tiene una diferencia. Si es informativa, la marca es opcional.",
                "Mientras falten declaraciones o estén por confirmar no hay diferencia que marcar; las marcas que ya tenía se conservan.",
                "La explicación tiene al menos 10 caracteres.",
              ],
              fuente: { archivo: ACCIONES_MARCAS, funcion: "guardarMarcaIca" },
            },
            {
              nombre: "Explicar una cuenta frente al balance",
              queHace:
                "En la columna «Marcas» de «Auxiliar frente al balance, por cuenta»: explica por qué la cuenta no vale lo mismo en los dos, con la misma nota, referencia y soportes. Al poner una marca nueva se pueden señalar otras cuentas por explicar con la misma razón («Marcar todas»): quedan explicadas completas con esa marca. La cuenta sigue en la lista, como «Explicada».",
              regla: REGLAS.marcarImpuestos,
              condiciones: [
                "Si la cuenta falta porque el archivo vino incompleto, se pide el auxiliar completo y se adjunta de nuevo: la marca es para una diferencia con una razón.",
                "Explicar una cuenta no la excluye de la base ni cambia lo que se compara con lo declarado.",
                "Una marca de una cuenta no explica un municipio, ni al revés.",
              ],
              fuente: { archivo: ACCIONES_MARCAS, funcion: "guardarMarcaIca" },
            },
            {
              nombre: "Editar o quitar una marca",
              queHace: "Desde Observaciones, debajo de la tabla. Editar cambia la explicación, la referencia, el monto o los soportes; quitarla la borra con sus soportes, también de los otros municipios o cuentas donde se usa.",
              regla: REGLAS.marcarImpuestos,
              fuente: { archivo: ACCIONES_MARCAS, funcion: "quitarMarcaIca" },
            },
            {
              nombre: "Usar una marca que ya existe",
              queHace:
                "Una marca de un municipio puede explicar también otro, con el monto que se indique allí: sirve cuando lo que sobra en uno falta en otro. Con las cuentas frente al balance es igual. En Observaciones, «Cambiar o quitar» ajusta ese monto o la quita de allí.",
              regla: REGLAS.marcarImpuestos,
              fuente: { archivo: ACCIONES_MARCAS, funcion: "usarMarcaIcaEnFila" },
            },
          ],
        },
        {
          titulo: "Centros de costo",
          acciones: [
            {
              nombre: "Asignar municipio",
              queHace:
                "Lleva cada centro de costo del auxiliar a su municipio cuando el archivo no lo trae. La tabla es del cliente y sirve para todos sus cargues: solo se asignan los centros nuevos. Los que tienen el nombre de un municipio llegan con él propuesto, sin guardar.",
              regla: REGLAS.cargarImpuestos,
              condiciones: ["Se puede escribir un municipio que no está en el catálogo: sus ingresos van a «Ingresos sin declaración en el cargue»."],
              fuente: { archivo: ACCIONES_CONCILIACION, funcion: "guardarUbicacionesIca" },
            },
            {
              nombre: "Descargar la tabla en Excel · Cargar la tabla",
              queHace: "Descarga los centros de costo con sus ingresos y su municipio, y los carga de vuelta con los municipios escritos. También lee el catálogo propio del cliente si trae una columna de centro o almacén y una de municipio o ciudad.",
              regla: REGLAS.cargarImpuestos,
              condiciones: [
                "Si un centro trae dos municipios distintos, no se guarda nada y dice en qué fila.",
                "Los centros que no vienen en el archivo conservan su municipio.",
              ],
              fuente: { archivo: ACCIONES_CONCILIACION, funcion: "cargarCentrosIca" },
            },
          ],
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Períodos al corte (municipio)", significado: "«4 de 4» en verde: completo hasta la fecha de corte. En ámbar, solo falta confirmar; en magenta, falta alguna declaración." },
    { etiqueta: "Retirado", significado: "El municipio no se espera en este cargue: no entra en la completitud ni en los valores. Sus declaraciones se conservan." },
    { etiqueta: "Por confirmar", significado: "La IA la leyó y la controló; falta revisarla y confirmarla. Un período que solo tiene declaraciones por confirmar se ve en ámbar." },
    { etiqueta: "Confirmada", significado: "Se revisó y se confirmó: sus valores quedaron guardados y su homologación aprendida." },
    { etiqueta: "Completo", significado: "El período tiene al menos una declaración confirmada (verde)." },
    { etiqueta: "Sin declaración", significado: "El período no tiene declaración y se registró la causal: cuenta como resuelto (verde)." },
    { etiqueta: "Falta", significado: "El período no tiene declaración ni causal (magenta): se carga el documento o se registra la causal." },
    { etiqueta: "Cuadra", significado: "Los ingresos del auxiliar son iguales a la base declarada del municipio (verde)." },
    { etiqueta: "Diferencia informativa", significado: "Hay una diferencia menor que el monto de Parámetros de alertas (azul claro): solo informa." },
    { etiqueta: "Por explicar", significado: "La diferencia del municipio llega al monto de Parámetros de alertas (ámbar): se explica con una marca." },
    { etiqueta: "Explicada", significado: "Las marcas del municipio explican su diferencia: lo que falta está por debajo del monto de Parámetros de alertas (verde)." },
    { etiqueta: "Falta confirmar", significado: "Algún período del municipio solo tiene declaraciones por confirmar (ámbar): se confirman en «Municipios»." },
    { etiqueta: "Faltan declaraciones", significado: "Algún período del municipio no tiene declaración ni causal, o la confirmada no trae la base (magenta)." },
    { etiqueta: "Sin ingresos en el auxiliar", significado: "El municipio declaró, pero el auxiliar no trae ventas suyas (magenta): suele faltar un centro de costo por asignar o estar escrito de otra forma." },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué me rechazó un archivo «ya cargado»?",
      respuesta: "Porque ese mismo archivo ya está cargado para el cliente y no está descartado. El aviso dice en qué municipio y período; si estaba mal, descártalo allí y vuelve a cargarlo.",
    },
    {
      pregunta: "¿Qué pasa con las declaraciones si elimino el cargue?",
      respuesta: "Se conservan: son del cliente y del año, y las comparten los cargues del año (precierre y cierre).",
    },
    {
      pregunta: "¿Por qué un período aparece en «Falta» si cargué su declaración?",
      respuesta:
        "Porque la declaración no cae en ese período: mira «Fuera de los períodos esperados» en la pestaña «Completitud». Puede no tener período, ser de otra periodicidad que la del municipio en el cargue o ser de un mes que no cierra un período. Corrígela en «Revisar» o ajusta la periodicidad del municipio.",
    },
    {
      pregunta: "¿Qué pasa con las declaraciones si retiro un municipio del cargue?",
      respuesta:
        "Se descartan todas las del año, por confirmar y confirmadas (las confirmadas piden el permiso para eliminar en impuestos). Como son del cliente y el año, también dejan de contar en el otro cargue del año. Las causales y la configuración del cliente se conservan. El municipio se puede volver a incluir, pero sus declaraciones no regresan: se cargan otra vez.",
    },
    {
      pregunta: "¿Por qué «Confirmar seleccionadas» no confirmó todas las que escogí?",
      respuesta: "Porque desde la lista solo se confirman las que no tienen nada: las que tienen algo por resolver o un aviso se confirman una por una en «Revisar», y la ventana dice cuáles. Además, al confirmar se vuelve a calcular cada una: si le apareció un control, un rótulo homologado a otro campo o una confirmada del mismo período, sigue por confirmar y el resumen dice el motivo.",
    },
  ],
  relacionadas: [
    { label: "Municipios ICA", href: "/config/municipios-ica", permiso: "impuestos:ver" },
    { label: "Homologación de campos ICA", href: "/config/homologacion-ica", permiso: "impuestos:ver" },
  ],
};

// ---------------------------------------------------------------------------------------------
// «Revisar» una declaración (/impuestos/autoreteica/[id]/declaraciones/[declaracionId])
// ---------------------------------------------------------------------------------------------

export const FICHA_AUTORETEICA_REVISAR: FichaAyuda = {
  id: "impuestos.autoreteica_revisar",
  titulo: "Revisar declaración de ICA",
  proposito:
    "Una declaración de ICA junto a su original: la cabecera, los campos de la declaración y todos los renglones leídos. Se clasifica cada renglón, se corrige lo leído, se resuelve lo que falta y se confirma. Los controles se recalculan con cada cambio.",
  antesDeEmpezar: [
    "El recuadro de arriba separa lo que «Impide confirmar» de los «Avisos», que no lo impiden. Cada punto que impide confirmar trae un enlace «Ir a …» a la sección donde se resuelve: la cabecera, los campos o los campos leídos.",
    "Los colores dicen qué hacer: magenta, corregir un dato (municipio, año, período o un valor que no es un importe); ámbar, elegir aquí mismo (clasificar un renglón, marcar «No viene», el tipo de cada sanción, la tarifa para calcular la base); azul claro, solo informa.",
    "Lo que cambias se guarda solo, unos segundos después del último cambio; junto a los botones se ve «Por guardar…», «Guardando» o «Guardado a las …». La declaración sigue por confirmar hasta «Confirmar».",
    "Una declaración confirmada o descartada se abre sin cambios.",
  ],
  etapas: [
    {
      titulo: "Comparar con el original",
      acciones: [
        {
          nombre: "Original",
          queHace:
            "Una imagen se ve a un lado de la revisión («Ampliar» la agranda). Un PDF se abre con «Abrir a un lado» en una ventana aparte, para tenerla junto a esta; «Descargar» baja el archivo tal como se cargó.",
          regla: REGLAS.verRevisionImpuestos,
          condiciones: ["Si el original no supera la verificación de integridad, no se muestra."],
          fuente: { archivo: ORIGINAL_DECLARACION, funcion: "GET" },
        },
        {
          nombre: "Cabecera",
          queHace:
            "Compara lo leído con el cliente y el cargue: NIT y DV, el municipio que expide frente al elegido, año, período, clase (frente a la del municipio en Municipios ICA), tipo, número (campo 3), establecimiento y fecha de presentación. Lo que se cambia a mano muestra debajo lo que se leyó.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Cambiar el año o el período pide además el permiso para corregir impuestos; la clase, el tipo, el número, el establecimiento y la fecha de presentación, no.",
            "El cliente se reconoce por el NIT, sin la DV. Si se leyó otro NIT y la razón social es la del cliente, se avisa en azul claro para comprobar en el original el NIT y los valores; no impide confirmar. Si la DV impresa no es la del cliente, se avisa en azul claro; no impide confirmar. En 0 se toma como una casilla sin diligenciar: no se avisa y la fila «NIT y DV» dice cuál es la del cliente.",
            "El período se elige entre los meses que cierran un período de la periodicidad (bimestral: febrero, abril, junio, agosto, octubre y diciembre).",
            "El período sale del formulario. Si el nombre del archivo dice un bimestre o un mes que no es el leído («BIM 4» en una declaración leída como bimestre 05), se avisa en azul claro para comprobarlo en el original; no impide confirmar. Si se leyó mal, se elige el período correcto y el aviso desaparece.",
            "Si la clase del formulario no es la del municipio en Municipios ICA, se avisa en azul claro; no impide confirmar. Si se leyó mal, se corrige la clase; si la del municipio está mal, se cambia en Municipios ICA.",
            "Si la suma de los campos no da el total a pagar, siempre se pide explicar la diferencia: en ámbar, impide confirmar hasta escribir la explicación en «Diferencia en la suma», debajo de los controles («Explicar la diferencia» lleva allá). Explicada, queda en verde con la explicación. Solo cuenta mientras la suma no cuadre: si al clasificar los renglones cuadra, no se guarda. Va en el Excel del cargue.",
            "Si el formulario no trae la fecha de presentación (campo 2), se avisa en azul claro para escribirla a mano, del sello, el radicado o el soporte de pago; «Escribir la fecha» lleva al campo. El aviso sigue aunque el campo esté marcado «No viene en el formulario» y se va al escribirla. No impide confirmar, pero sin ella «Oportunidad» no dice si se presentó a tiempo.",
            "La constancia de presentación (un sello, el radicado, «Presentada» o una firma electrónica con fecha) la dice la lectura. Si no lo dice y el formulario trae un «Radicado» con número, cuenta ese radicado. Si no se ve ninguna, se avisa en azul claro; no impide confirmar.",
            "El vencimiento (campo 1) sale del calendario del municipio, con la periodicidad elegida y el último dígito del NIT del cliente (sin el de verificación).",
            "Sin vencimiento, el campo 1 y el aviso traen el enlace a Municipios ICA › Vencimientos con el municipio, el cliente y el año del cargue. Se abre en otra pestaña del navegador para no perder lo que no se ha guardado; cargado el calendario, la fecha aparece al recargar la declaración. Cargarlo pide el permiso para configurar Impuestos.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Pasar a otro municipio",
          queHace:
            "Si el documento es de otro municipio, lo pasa al correcto (primero aparecen los que coinciden con lo leído). Si ese municipio no está en el cargue ni en la configuración del cliente, se agrega a los dos. Los renglones se vuelven a proponer con la homologación del municipio nuevo.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Solo una declaración por confirmar, y a un municipio activo del catálogo.",
            "Si el archivo trae las declaraciones de dos municipios, toma la del municipio nuevo.",
            "Si ese mismo archivo ya está cargado en el municipio nuevo, no se pasa.",
            "Lo que no se había guardado se pierde.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "pasarDeclaracionIcaAMunicipio" },
        },
        {
          nombre: "Leer de nuevo con el modelo capaz",
          queHace:
            "Con confirmación. Vuelve a leer el original guardado con el modelo capaz de la IA, para cuando la primera lectura leyó mal un valor o un rótulo, y reemplaza la lectura: la declaración queda como recién cargada, con la homologación de hoy y sus controles. El encabezado dice con qué modelo está leída.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Solo una declaración por confirmar con su original guardado. Al cargar, cada archivo se lee primero con el modelo rápido y solo pasa al capaz si algo lo pide (el año, el período, la autorretención, el total a pagar o una suma que no cuadra); la lectura es determinista, así que el botón no se habilita si ya se leyó con el capaz.",
            "Se pierde lo hecho a mano en la declaración: correcciones, renglones clasificados, lo marcado «No viene», el cálculo de la base gravable, la explicación de la diferencia en la suma y el tipo de las sanciones. La ventana lo advierte.",
            "Tarda más y consume más IA que la primera lectura. Si falla o el documento no sirve, la declaración sigue como estaba.",
            "Queda en la bitácora, con el modelo de antes y el de ahora.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "releerDeclaracionIcaConModeloCapaz" },
        },
      ],
    },
    {
      titulo: "Clasificar y completar",
      acciones: [
        {
          nombre: "Campos leídos",
          queHace:
            "Todos los renglones que leyó la IA, con su renglón, rótulo, columna, sección y valor, y la lista para elegir a qué campo va cada uno: los campos de la declaración con su número y tres más (otro valor que suma, otro que resta y «No se usa»). La fecha de pago no está en la lista: el pago se registrará aparte. Un campo puede sumar varios renglones. Los que van a un campo llevan una barra azul oscuro a la izquierda y el rótulo, el valor y el campo en negrita; los de «No se usa» van en gris, y los que tienen valor y no tienen campo, en ámbar. El filtro muestra solo los que tienen valor, solo los que van a un campo o los que tienen valor y no tienen campo.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "La columna Origen dice de dónde salió el campo: «Homologado» (el municipio ya lo tenía, aunque la IA haya leído la columna con su texto o solo con su número), «Parecido a lo homologado» (un rótulo casi igual del municipio, el mismo rótulo leído con columna cuando se homologó sin ella o al revés, o un renglón que la IA leyó sin rótulo y tiene el número de uno homologado en el municipio: es solo una propuesta), «Como en …» (otros municipios lo tienen homologado y coinciden), «Propuesto por la IA», «A mano» o «Sin identificar».",
            "Lo que eliges a mano no lo cambia la homologación; «Volver a lo propuesto» lo deshace, también después de guardado.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Corregir un valor",
          queHace: "En «Campos leídos», el valor de cada renglón se puede corregir; debajo queda lo que se leyó. Queda registrado como corregido a mano.",
          regla: REGLAS.editarImpuestos,
          condiciones: ["Un valor que no es un importe impide confirmar hasta corregirlo."],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Los campos de la declaración",
          queHace:
            "Los campos van en dos secciones. Arriba, «Datos de la presentación»: el vencimiento (1), la presentación (2) y el radicado (3), que no entran en el total. Abajo, «Valores», en el orden de la mayoría de los formularios: la base gravable (4), la autorretención de industria y comercio (5) con sus complementarios (6.1 avisos y tableros, 6.2 sobretasa bomberil, 6.3 sobretasa de seguridad), las retenciones practicadas a terceros o ReteICA (7), lo que resta (8 retenciones que le practicaron y 9 saldo a favor del período anterior), las sanciones (10 la primera que trae el formulario y 11 la segunda, sea cual sea su tipo), los intereses de mora (12), el total a pagar (13) y el saldo a favor que deja la declaración (14). Cada campo con su valor (la suma de sus renglones), su estado (encontrado, falta, «No viene en el formulario», «No se pide» o «No se pedía al confirmar») y de qué renglones sale, cada uno con su número, su rótulo y su columna como están en el formulario. A un campo de dinero que falta se le escribe el valor con «Escribir» o se marca «No viene»; «Sí viene» lo deshace. La ReteICA (7) se pide solo si la clase es «Retención y autorretención», porque allí el total a pagar la incluye. Los saldos a favor (9 y 14) se piden como los demás: con valor o «No viene». El 14 no entra en la suma: es lo que queda cuando lo que resta supera lo que suma, y el total a pagar queda en 0. Si algún renglón está clasificado como «Otro valor que suma al total» u «Otro valor que resta del total» (una tercera sanción, lo pagado en la declaración que se corrige, una exención…), también aparece, entre el 12 y el 13, con su valor y sus renglones, para ver por qué el total no es la suma de los campos.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Escribir un valor que no se leyó pide además el permiso para corregir impuestos.",
            "La autorretención (5), la ReteICA a terceros (7) y el total a pagar (13) nunca se dan por ausentes sin mirarlos: se marcan uno por uno.",
            "Un saldo a favor (14) que no es lo que resta por encima de lo que suma, o que viene con un total a pagar, se avisa en azul claro: no impide confirmar.",
            "La ReteICA a terceros es el valor (no la base) de las retenciones que el cliente practicó: su total si el formulario lo trae solo, o la suma de su detalle (en Apartadó, los renglones 19 a 22). Un total que suma la autorretención y la retención va en «No se usa».",
            "Lo marcado «No viene» en la última declaración confirmada del municipio (de cualquier cliente) se propone en las que siguen por confirmar, en los campos que aún faltan. Llega también a una que ya se había revisado antes de confirmar aquella; lo que ya tenía valor o «No viene» se queda como estaba.",
            "La base gravable (4) que no viene en el formulario se puede calcular con la tarifa: al marcarla «No viene» se abre «Calcular la base gravable».",
            "Los otros que suman o restan no tienen número: no se piden, no se escriben ni se marcan «No viene»; se cambian clasificando sus renglones en la tabla de abajo. La ReteICA (7) cuando no se pide tampoco se escribe aquí: se alimenta clasificando su renglón.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Calcular la base gravable",
          queHace:
            "Para el formulario que no trae la base gravable (4) y sí la autorretención por tipo, como el de Bucaramanga (por venta de bienes, por venta de servicios y otras autorretenciones). Al marcar la base «No viene» se abre la ventana: se eligen los renglones de los que se calcula, hasta tres, y se escribe la tarifa por mil de cada uno que trae valor (4,2 por mil equivale a 0,0042). La base es el valor de cada renglón dividido por su tarifa, al peso: 2.100.000 ÷ 0,0042 = 500.000.000. Con varios renglones, se suman. El campo queda «Calculada con la tarifa», con el detalle de cada renglón en «De dónde sale», y al confirmar ese resultado se guarda como la base. «Cambiar el cálculo» la vuelve a abrir, «Quitar el cálculo» deja la base en «No viene» y «Sí viene» la vuelve a pedir.",
          regla: REGLAS.editarImpuestos,
          condiciones: [
            "Arriba de la lista salen los renglones de la autorretención (5) y debajo los demás. Si el que está clasificado como autorretención es un total, se eligen los de cada tipo, porque la tarifa cambia.",
            "Un renglón sin valor en el período no suma y no pide tarifa: se elige igual, para que quede recordado.",
            "Un renglón con valor y sin tarifa impide confirmar (ámbar: se resuelve ahí mismo, en «Cambiar el cálculo»). También, que ninguno de los renglones elegidos traiga valor y la autorretención (5) sí.",
            "Se recuerda al confirmar. Los renglones, por municipio: la siguiente declaración del municipio, de cualquier cliente, llega con el mismo cálculo propuesto. La tarifa de cada renglón, por cliente y municipio: se propone la última que ese cliente confirmó allí; a otro cliente se le pide la suya.",
            "Si un renglón recordado no está en la lectura nueva, se avisa en azul claro: la base puede quedar corta y hay que revisar el cálculo.",
            "Si se corrige el valor de un renglón del cálculo, la base se recalcula sola. Si a la base se le escribe un valor o un renglón se clasifica como base, el cálculo se suelta.",
            "La base calculada es aproximada: el impuesto del formulario viene redondeado. Una tarifa por debajo de 0,1 o por encima de 50 por mil se señala para revisarla; lo usual es haber escrito el factor (0,0042) donde va el por mil (4,2).",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Marcar los que faltan como «No viene»",
          queHace: "De una vez, marca «No viene en el formulario» todos los campos de dinero que faltan, salvo la autorretención (5), la ReteICA a terceros (7) y el total a pagar (13).",
          regla: REGLAS.cargarImpuestos,
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Tipo de cada sanción",
          queHace:
            "Las sanciones van por su orden en el formulario: la primera es la 10 (Sanción 1) y la segunda la 11 (Sanción 2), y con una sola, la 10; así la homologación las resuelve como a los demás campos. Cada sanción con valor lleva su tipo, que se elige en su fila de los campos: extemporaneidad, corrección, inexactitud, por no declarar u otra (con «Otra» se escribe cuál).",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Mientras una sanción con valor no tenga su tipo, no se puede confirmar (ámbar: se resuelve ahí mismo).",
            "Si el formulario marca el tipo con una casilla, junto a la lista dice «El formulario marca …» con «Usarlo»: es una pista, el tipo no se elige solo.",
            "Una sanción en 0 no pide tipo. Una tercera sanción va a «Otro valor que suma al total».",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
      ],
    },
    {
      titulo: "Guardar y confirmar",
      acciones: [
        {
          nombre: "Guardado automático",
          queHace:
            "Unos segundos después del último cambio se guardan solos la clasificación, las correcciones, lo que no viene y la cabecera; la declaración sigue por confirmar. No hay botón para guardar.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Solo se guarda lo que se puede aplicar: un cambio que no es válido se avisa y no llega a la pantalla.",
            "Si no se puede guardar (la conexión, o un cambio que pide el permiso para corregir impuestos), se avisa una vez y junto a los botones queda «Sin guardar» con «Reintentar»; lo cambiado sigue en pantalla.",
            "Antes de «Pasar a otro municipio» se guarda lo pendiente. Cerrar o recargar la pestaña con algo por guardar pide confirmación al navegador; salir con un enlace de la aplicación lo guarda.",
            "La propuesta «No viene (como el último formulario confirmado del municipio)» se acepta con el primer guardado; el cálculo propuesto de la base gravable, también.",
            "En la bitácora queda una vez cada 30 minutos por persona y declaración, con lo cambiado frente a lo leído; cambiar el año o el período queda siempre.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "guardarRevisionDeclaracionIca" },
        },
        {
          nombre: "Confirmar",
          queHace:
            "Guarda el valor de cada campo (la suma de sus renglones), la deja confirmada con quién y cuándo, y guarda la homologación de cada renglón clasificado para el municipio: la próxima declaración del municipio, de cualquier cliente, llega con esos campos. Un renglón que se dejó «Sin clasificar» a mano se guarda como «No se usa», para que la IA no lo vuelva a proponer.",
          regla: REGLAS.cargarImpuestos,
          condiciones: [
            "Se habilita cuando nada impide confirmar: municipio, año y período correctos, campos 5 y 13 con valor o marcados, un solo renglón en el 13, los demás campos de dinero, saldos a favor (9 y 14) incluidos (y, en retención y autorretención, la ReteICA a terceros, 7), con valor o «No viene», ningún renglón con valor sin campo, ningún valor que no sea un importe, una fecha de presentación (2) que no sea posterior a hoy, el tipo de cada sanción con valor y, si la base gravable se calcula, la tarifa de cada renglón con valor y un cálculo que no dé 0 cuando hay autorretención.",
            "Si un rótulo ya estaba homologado a otro campo en el municipio, pregunta: «Actualizar la homologación» (las próximas usan el campo nuevo) o «Solo este documento» (la homologación queda como estaba). En los dos casos la declaración se confirma con lo que se ve.",
            "Si ya hay una confirmada del mismo municipio y período, pregunta si esta es una corrección o de otro establecimiento (y cuál). No pregunta si el tipo ya es «Corrección» o si las dos traen establecimientos distintos.",
            "Corregir valores, el año o el período, o cambiar el cálculo de la base gravable, pide además el permiso para corregir impuestos, también al confirmar.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "confirmarDeclaracionIca" },
        },
        {
          nombre: "Descartar",
          queHace: "Con confirmación y un motivo opcional. La declaración deja de contar y el archivo se puede volver a cargar. El descarte queda en la bitácora.",
          regla: REGLAS.cargarImpuestos,
          condiciones: ["Una confirmada solo la descarta quien tiene el permiso para eliminar en impuestos; la homologación aprendida se conserva."],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "descartarDeclaracionIca" },
        },
        {
          nombre: "Reabrir",
          queHace:
            "En una confirmada, con un motivo: la declaración vuelve a «Por confirmar» con todo lo que tenía (la clasificación de los renglones, lo escrito a mano, los «No viene» y la cabecera) para corregirla y confirmarla de nuevo, sin volver a cargar el archivo. Arriba dice quién la reabrió, cuándo y por qué, y la reapertura queda en la bitácora.",
          regla: REGLAS.eliminarImpuestos,
          condiciones: [
            "La reabre quien puede descartar una confirmada (el permiso para eliminar en impuestos).",
            "Mientras está reabierta no cuenta como confirmada: en Completitud, Valores, Oportunidad y el Excel su período queda por confirmar, y en la lista «Por confirmar» dice «Reabierta».",
            "Al confirmarla de nuevo pasan los mismos controles, y la homologación del municipio no vuelve a contar los renglones que ya había contado.",
          ],
          fuente: { archivo: ACCIONES_CARGUES, funcion: "reabrirDeclaracionIca" },
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Por confirmar · Confirmada · Descartada", significado: "El estado de la declaración. Solo una por confirmar se puede cambiar; una confirmada se reabre para corregirla." },
    { etiqueta: "Calculada con la tarifa · Falta la tarifa · Revisa el cálculo", significado: "Solo en la base gravable (4) que no viene en el formulario. «Calculada con la tarifa»: sale de dividir el valor de los renglones elegidos por su tarifa. «Calculada (como el último formulario confirmado del municipio)» es la propuesta de lo recordado; se acepta al guardar o confirmar, o se cambia. «Falta la tarifa»: un renglón del cálculo trae valor y no tiene tarifa; impide confirmar. «Revisa el cálculo»: ninguno de los renglones elegidos trae valor y la autorretención (5) sí; también impide confirmar." },
    { etiqueta: "Encontrado · Falta · No viene en el formulario · No se pide · No se pedía al confirmar", significado: "El estado de cada uno de los campos de la declaración. «No se pide»: la ReteICA (7) no tiene renglón y no hace falta, porque la clase no es de retención y autorretención. «No se pedía al confirmar»: en una declaración ya confirmada, un campo de dinero que se empezó a pedir después (los saldos a favor, 9 y 14); no cuenta como faltante. «No viene (como el último formulario confirmado del municipio)» es una propuesta: el campo está vacío y en el último formulario confirmado de ese municipio, de cualquier cliente, se marcó «No viene»; se acepta al guardar o confirmar, o se deshace con «Sí viene»." },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué un rótulo llega «Parecido a lo homologado» y no «Homologado»?",
      respuesta: "Porque no es idéntico a uno ya homologado en el municipio: una letra de diferencia en un escaneado, el mismo rótulo con la columna en una sola de las dos lecturas (una sanción leída con «TOTAL» que se homologó sin columna), o un renglón que la IA leyó sin rótulo y se reconoce por su número y su columna. Se propone el mismo campo, pero hay que mirarlo. Al confirmar, el rótulo nuevo (o el renglón sin rótulo) queda homologado también. Un renglón sin rótulo nunca se propone desde otro municipio: allá su número no dice lo mismo.",
    },
    {
      pregunta: "¿Qué significa «Como en Neiva»?",
      respuesta: "Que el municipio todavía no tiene ese rótulo homologado, pero otros municipios sí, y todos al mismo campo. Si no coinciden, se propone lo que dice la IA.",
    },
    {
      pregunta: "¿Qué pasa con un renglón que dejo «Sin clasificar»?",
      respuesta: "Si le quitas el campo a mano, no suma en esta declaración y al confirmar se recuerda como «No se usa»: en las siguientes del municipio llega así y la IA no lo vuelve a proponer. Si ya estaba homologado a un campo, al confirmar se pregunta si se actualiza la homologación. El que nadie tocó y no tiene campo no se guarda. Con un valor distinto de 0 hay que elegirle campo o «No se usa» antes de confirmar.",
    },
    {
      pregunta: "¿Cómo se reconoce la ReteICA a terceros en un formato nuevo?",
      respuesta: "La primera vez la propone la IA: toma el valor (no la base) de las retenciones que el cliente practicó, por actividad (industrial, comercial, servicios, financiera) o por concepto (compras, servicios…), o su total si el formulario lo trae solo. Al confirmar, esos rótulos quedan homologados para el municipio. Si la suma no cuadra, el aviso explica la diferencia cuando es justo la autorretención contada dos veces (un total que ya la incluye) o cuando la suman renglones de retención que quedaron en «No se usa», y los nombra.",
    },
    {
      pregunta: "¿Qué hago si el formulario no trae la base gravable?",
      respuesta: "Si trae la autorretención, la base se despeja con la tarifa. En el campo 4 pulsa «No viene»: se abre «Calcular la base gravable». Elige los renglones de la autorretención (hasta tres; en Bucaramanga, por venta de bienes, por venta de servicios y otras) y escribe la tarifa por mil de los que traen valor. La base es el valor dividido por la tarifa. La próxima declaración del municipio llega con esos renglones, y las del mismo cliente, con su tarifa. Si no hay de dónde calcularla, la base queda «No viene» y la conciliación de ingresos lo dice.",
    },
    {
      pregunta: "¿Qué hago si el período quedó mal leído?",
      respuesta: "Pasa sobre todo cuando el formulario marca el período con una X dibujada sobre una lista de casillas. Por confirmar, se elige el período en «Cabecera» y se confirma. Ya confirmada, primero se reabre. No hay que volver a cargar el archivo. Cambiar el período pide el permiso para corregir impuestos.",
    },
    {
      pregunta: "¿Se puede reabrir una declaración confirmada?",
      respuesta: "Sí. Quien tiene el permiso para eliminar en impuestos la abre en «Revisar», pulsa «Reabrir» y escribe el motivo: vuelve a «Por confirmar» con todo lo que tenía, se corrige y se confirma de nuevo, sin volver a cargar el archivo.",
    },
  ],
  relacionadas: [{ label: "Homologación de campos ICA", href: "/config/homologacion-ica", permiso: "impuestos:ver" }],
};

// ---------------------------------------------------------------------------------------------
// Configuración › Homologación de campos ICA (/config/homologacion-ica)
// ---------------------------------------------------------------------------------------------

const ACCIONES_HOMOLOGACION = "src/app/actions/autoreteica-homologacion.ts";

export const FICHA_HOMOLOGACION_ICA: FichaAyuda = {
  id: "parametros.homologacion_ica",
  titulo: "Homologación de campos ICA",
  proposito:
    "Qué rótulo de cada municipio va a qué campo de AutoReteICA. Se aprende al confirmar las declaraciones y sirve para todos los clientes que declaran en el municipio: la próxima lectura lo propone sola. Todos consultan; editan, agregan, eliminan y borran la de un municipio quienes configuran Impuestos.",
  antesDeEmpezar: [
    "Cada rótulo se guarda por su llave: el rótulo sin tildes, sin el número del renglón y sin la fórmula, más la columna (en los formularios en matriz) y cuántas veces se repite en el documento. Así resiste los cambios de numeración. Una columna que empieza por un número se reconoce por ese número: «16» y «16. Ingresos gravables del bimestre…» son la misma, porque la IA lee el mismo encabezado unas veces con su texto y otras solo con el número.",
    "Editar o eliminar una homologación no cambia las declaraciones ya confirmadas: sus valores quedaron guardados. Aplica a las que se lean o se abran por confirmar desde ese momento.",
  ],
  etapas: [
    {
      titulo: "Consultar",
      acciones: [
        {
          nombre: "Renglones del formulario",
          queHace:
            "Abre con la lista de municipios: cuántos campos tienen renglón, cuántos renglones están homologados y cuántos van a «No se usa». Al pulsar un municipio se ven sus renglones en el orden del formulario (primero lo que no trae número, como las fechas y el radicado), y «Todos los municipios» vuelve a la lista. Los que van a un campo llevan la raya azul a la izquierda y van en negrilla; los de «No se usa», en gris. Cada fila muestra el rótulo como se vio, la llave, la columna, el campo, el origen («Al confirmar» o «A mano»), cuántas veces se usó y quién y cuándo la actualizó.",
          regla: REGLAS.verImpuestos,
        },
        {
          nombre: "Buscar · Municipio · Campo",
          queHace:
            "En «Renglones del formulario», filtra por rótulo, renglón, columna o quién la actualizó, sin importar tildes ni mayúsculas, y por municipio y campo. Sin municipio elegido, buscar o elegir un campo muestra los renglones de todos los municipios que coinciden, con su municipio. El municipio elegido se conserva al cambiar de pestaña.",
          regla: REGLAS.verImpuestos,
        },
        {
          nombre: "Campos de la declaración",
          queHace:
            "Cómo queda un municipio: los campos de la declaración en el orden de «Revisar» (datos de la presentación y valores) y, en cada uno, los renglones que van a él, con su columna, el origen y cuántas veces se usó. También abre con la lista de municipios y se elige uno con su nombre. Al pie, cuántos renglones van a «No se usa», con un enlace que los muestra en «Renglones del formulario».",
          regla: REGLAS.verImpuestos,
          condiciones: [
            "El 1 (vencimiento) sale del calendario de vencimientos, no del formulario.",
            "Los otros valores que suman o restan solo aparecen si algún renglón va a ellos.",
          ],
        },
      ],
    },
    {
      titulo: "Editar",
      acciones: [
        {
          nombre: "Agregar homologación",
          queHace: "Pide el municipio, el rótulo como viene en el formulario, la columna si la hay, la aparición (2 si es la segunda vez que se repite el rótulo) y el campo.",
          regla: REGLAS.configurarImpuestos,
          condiciones: ["Un rótulo ya homologado en el mismo municipio no se repite: se edita en la lista."],
          fuente: { archivo: ACCIONES_HOMOLOGACION, funcion: "guardarHomologacionIca" },
        },
        {
          nombre: "Editar",
          queHace: "El lápiz de la fila («Renglones del formulario») o del renglón («Campos de la declaración») cambia el campo. El origen pasa a «A mano».",
          regla: REGLAS.configurarImpuestos,
          fuente: { archivo: ACCIONES_HOMOLOGACION, funcion: "guardarHomologacionIca" },
        },
        {
          nombre: "Eliminar",
          queHace:
            "La papelera de la fila, con confirmación. Desde ahí ese rótulo se propone como lo digan otros municipios o la IA, y vuelve a aprenderse al confirmar la siguiente declaración del municipio.",
          regla: REGLAS.configurarImpuestos,
          fuente: { archivo: ACCIONES_HOMOLOGACION, funcion: "eliminarHomologacionIca" },
        },
        {
          nombre: "Borrar homologación",
          queHace:
            "En la lista de municipios de las dos pestañas, con confirmación: borra todos los renglones homologados del municipio, que desaparecen de «Renglones del formulario» y de «Campos de la declaración». La ventana dice cuántos son y que no se puede deshacer.",
          regla: REGLAS.configurarImpuestos,
          condiciones: [
            "Las declaraciones ya confirmadas no cambian. Desde ahí los rótulos del municipio se proponen como lo digan otros municipios o la IA, también en sus declaraciones por confirmar (lo clasificado a mano en «Revisar» se conserva), y se vuelven a aprender al confirmar.",
            "Si entretanto se aprendió o se borró algún renglón del municipio, no borra nada y pide recargar.",
            "La bitácora guarda cada renglón borrado con su campo.",
          ],
          fuente: { archivo: ACCIONES_HOMOLOGACION, funcion: "borrarHomologacionMunicipioIca" },
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Al confirmar · A mano", significado: "Si la homologación se aprendió al confirmar una declaración o se agregó o cambió en esta pantalla." },
    { etiqueta: "Veces usada", significado: "Cuántas declaraciones confirmadas del municipio usaron el rótulo con ese campo." },
    { etiqueta: "Con renglón", significado: "En «Campos de la declaración»: algún renglón del municipio va a ese campo, y la próxima lectura lo propone solo." },
    {
      etiqueta: "Sin renglón",
      significado:
        "En «Campos de la declaración»: ningún renglón del municipio va a ese campo. Puede que el formulario no lo traiga; si lo trae, en la próxima lectura lo proponen la homologación de otro municipio o la IA, o se clasifica en «Revisar».",
    },
  ],
  preguntas: [
    {
      pregunta: "Cambié el campo de un rótulo, ¿se corrigen las declaraciones ya confirmadas?",
      respuesta:
        "No: conservan los valores con que se confirmaron. Si una quedó mal, se reabre en «Revisar», se corrige y se confirma de nuevo: al abrirse por confirmar toma la homologación de hoy en los renglones que no se clasificaron a mano.",
    },
  ],
  relacionadas: [
    { label: "AutoReteICA", href: "/impuestos/autoreteica", permiso: "impuestos:ver" },
    { label: "Municipios ICA", href: "/config/municipios-ica", permiso: "impuestos:ver" },
  ],
};
