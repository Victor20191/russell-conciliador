// Ayuda en pantalla — fichas de los catálogos contables (Plan Estándar Russell, Mapeo cuentas
// cliente y Conceptos de nómina). Describen la pantalla tal como funciona hoy.

import { REGLAS } from "../reglas";
import type { FichaAyuda } from "../tipos";

const ACCIONES = "src/app/actions";

/** Conceptos de nómina: lo que impide cambiar la memoria de un cliente. */
const BLOQUEO_NOMINA_EN_FIRME =
  "No si el cliente tiene una conciliación de Nómina en firme que todavía lee esta memoria (sin copia congelada): el senior o el gerente la desbloquea antes.";

export const FICHA_PLAN_RUSSELL: FichaAyuda = {
  id: "catalogo.plan_russell",
  titulo: "Plan Estándar Russell",
  proposito:
    "El plan de cuentas estándar de Russell Bedford: el destino de toda homologación. Todos lo consultan; lo editan quienes administran el plan. La homologación de cada cliente se hace en «Mapeo cuentas cliente».",
  antesDeEmpezar: [
    "Un cambio en el plan vale para toda la plataforma: todos los clientes y todos sus balances.",
    "Una cuenta en uso no cambia de código ni se elimina: la de 4 dígitos, si tiene balances de clientes o la usan los módulos; la subcuenta de 6, si tiene balances.",
  ],
  etapas: [
    {
      titulo: "Descargar",
      acciones: [
        {
          nombre: "Descargar PUC completo",
          queHace: "Descarga en Excel el árbol (niveles 1, 2, 4 y 6) y el detalle de subcuentas, sin importar el filtro en pantalla.",
          regla: REGLAS.verPlanRussell,
        },
      ],
    },
  ],
  pestanas: [
    {
      id: "puc",
      titulo: "PUC Estándar Russell",
      proposito: "El árbol del plan: clases, grupos, cuentas de 4 dígitos y subcuentas de 6.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Buscar",
              queHace: "Busca por código (prefijo, o «*» para cualquier dígito, como **05) o por nombre; conserva los niveles de arriba y de abajo de cada resultado.",
              regla: REGLAS.verPlanRussell,
            },
            {
              nombre: "Mostrar hasta · Expandir todo · Colapsar todo",
              queHace: "Elige hasta qué nivel se ve el árbol; «Expandir todo» abre hasta ese nivel.",
              regla: REGLAS.verPlanRussell,
            },
          ],
        },
        {
          titulo: "Editar",
          acciones: [
            {
              nombre: "Nueva Cuenta",
              queHace: "Crea una cuenta de 4 dígitos con su naturaleza, su nombre y el nombre de su grupo (el grupo sale de los dos primeros dígitos).",
              regla: REGLAS.administrarPlanRussell,
              fuente: { archivo: `${ACCIONES}/subgrupos.ts`, funcion: "crearSubgrupo" },
            },
            {
              nombre: "Editar una cuenta de 4 dígitos",
              queHace:
                "Al hacer clic en su fila se edita o se elimina. Si se elimina, sus subcuentas quedan y el balance las muestra solo por código.",
              regla: REGLAS.administrarPlanRussell,
              condiciones: [
                "Si está en uso —balances con subcuentas de ese grupo, la memoria del Consolidado o los filtros de cuentas de un módulo—, su código no cambia y no se elimina.",
              ],
              fuente: { archivo: `${ACCIONES}/subgrupos.ts`, funcion: "editarSubgrupo" },
            },
            {
              nombre: "Editar una subcuenta de 6 dígitos",
              queHace: "Al hacer clic en su fila se edita; para eliminarla se usa la pestaña «Detalle Subcuentas N6».",
              regla: REGLAS.administrarPlanRussell,
            },
          ],
        },
      ],
    },
    {
      id: "standard",
      titulo: "Detalle Subcuentas N6",
      proposito: "Cada subcuenta de 6 dígitos con su cuenta Russell, tipo de rubro, qué incluye, soportes y observaciones de homologación.",
      etapas: [
        {
          titulo: "Consultar",
          acciones: [
            {
              nombre: "Buscar",
              queHace: "Busca por código (prefijo o «*») o por texto en el nombre, la cuenta Russell, el tipo de rubro, qué incluye y las observaciones.",
              regla: REGLAS.verPlanRussell,
            },
          ],
        },
        {
          titulo: "Editar",
          acciones: [
            {
              nombre: "Nueva Subcuenta",
              queHace: "Crea una subcuenta con su naturaleza, cuenta Russell, tipo de rubro, cuenta padre, si es crítica, qué incluye y qué no, soportes y observaciones.",
              regla: REGLAS.administrarPlanRussell,
              fuente: { archivo: `${ACCIONES}/standard-accounts.ts`, funcion: "createStandardAccount" },
            },
            {
              nombre: "Editar cuenta estándar",
              queHace: "Al hacer clic en el código se edita la subcuenta; el cambio vale para todos los clientes.",
              regla: REGLAS.administrarPlanRussell,
              condiciones: ["Si la subcuenta ya tiene balances de clientes, su código no cambia; los demás datos sí."],
              fuente: { archivo: `${ACCIONES}/standard-accounts.ts`, funcion: "updateStandardAccount" },
            },
            {
              nombre: "Eliminar",
              queHace: "Dentro de la edición, elimina la subcuenta del plan.",
              regla: REGLAS.administrarPlanRussell,
              condiciones: ["No si la subcuenta ya tiene balances de clientes."],
              fuente: { archivo: `${ACCIONES}/standard-accounts.ts`, funcion: "deleteStandardAccount" },
            },
            {
              nombre: "Bitácora",
              queHace: "Quién creó, editó o eliminó cada cuenta de 4 dígitos y cada subcuenta, y cuándo (los últimos 1.000 movimientos).",
              regla: REGLAS.administrarPlanRussell,
            },
          ],
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Débito · Crédito", significado: "Naturaleza de la cuenta." },
    { etiqueta: "Sin ficha de cuenta", significado: "Cuenta de 4 dígitos que tiene subcuentas pero no su propia ficha: no se edita desde el árbol." },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué no puedo cambiar el código de una subcuenta?",
      respuesta: "Porque ya tiene balances de clientes: moverla rompería la trazabilidad de esos balances. Los demás datos sí se editan.",
    },
    {
      pregunta: "¿Dónde homologo las cuentas de un cliente?",
      respuesta: "En «Mapeo cuentas cliente», o cuenta por cuenta desde el detalle de un balance abierto.",
    },
  ],
  relacionadas: [{ label: "Mapeo cuentas cliente", href: "/config/mapeo-cliente", permiso: "mapeo:ver" }],
};

export const FICHA_MAPEO_CLIENTE: FichaAyuda = {
  id: "catalogo.mapeo_cliente",
  titulo: "Mapeo cuentas cliente",
  proposito:
    "La homologación del PUC de cada cliente contra el Plan Estándar Russell. Reúne las cuentas de todos sus balances y las reglas guardadas; lo que se guarda aquí se usa en las próximas cargas del cliente.",
  antesDeEmpezar: [
    "La lista de clientes incluye a los que tienen al menos un balance cargado.",
    "Homologar se hace sobre los clientes donde puedes revisar balances; los demás roles consultan.",
    "Si el cliente es del Régimen Simple de Tributación (ficha del cliente en Sí), debajo del selector de cliente un aviso recuerda homologar su IVA generado, descontable y de devoluciones a las cuentas propias del RST: 240855, 240856, 240857 y 240858. Es un recordatorio: no impide homologar a otras cuentas.",
  ],
  etapas: [
    {
      titulo: "Revisar",
      acciones: [
        { nombre: "Cliente", queHace: "Elige el cliente (busca por nombre o NIT).", regla: REGLAS.verPlanRussell },
        {
          nombre: "Buscar · Nivel · Origen",
          queHace: "Filtran por código o nombre, por nivel (N4, N6, N8…) y por origen (manual, automático, sin asignar).",
          regla: REGLAS.verPlanRussell,
        },
        {
          nombre: "Revisar · Por confirmar · Cruza de clase",
          queHace:
            "«Revisar»: cuentas homologadas distinto de la regla de su grupo. «Por confirmar»: sin cuenta estándar o con coincidencia menor al 100 %. «Cruza de clase»: homologadas a otra clase contable.",
          regla: REGLAS.verPlanRussell,
        },
        {
          nombre: "Procedencia",
          queHace:
            "Cada regla dice si vino de la configuración, de un balance o de una carga, con enlace al balance de origen cuando sigue disponible y está en tu cartera.",
          regla: REGLAS.verPlanRussell,
        },
      ],
    },
    {
      titulo: "Homologar",
      acciones: [
        {
          nombre: "Asignar · Corregir · Confirmar / editar",
          queHace:
            "Abre «Homologar»: eliges la cuenta estándar Russell (6 dígitos) y si aplica a «Solo esta cuenta» o a todo el grupo de 6 dígitos, que reemplaza sus excepciones.",
          regla: REGLAS.revisarBalance,
          condiciones: ["Solo cuentas de 4 dígitos o más."],
          fuente: { archivo: `${ACCIONES}/homologacion-cliente.ts`, funcion: "guardarHomologacionCliente" },
        },
        {
          nombre: "Aplicar también a balances existentes",
          queHace:
            "Además de guardar la regla, actualiza los balances abiertos del cliente que tienen esa cuenta, en todos sus períodos y versiones, sin tocar los importes. Antes muestra cuántos balances y filas cambian.",
          regla: REGLAS.revisarBalance,
          condiciones: [
            "Viene desmarcada cada vez.",
            "Los balances cerrados nunca se tocan.",
            "Si el cambio afectaría una cuenta que un módulo concilió en firme, no se guarda nada.",
          ],
        },
        { nombre: "Nueva regla", queHace: "Crea una regla para una cuenta que escribes a mano.", regla: REGLAS.revisarBalance },
        {
          nombre: "Quitar regla",
          queHace: "Retira la regla para las próximas cargas: la cuenta vuelve a la regla de su grupo. Quitar una regla de grupo («Manual» de 6 dígitos) o de nivel («Todas las 74*») retira también la homologación guardada de sus cuentas, que en la próxima carga se vuelven a homologar automáticamente. Los balances ya cargados no cambian.",
          regla: REGLAS.revisarBalance,
          fuente: { archivo: `${ACCIONES}/mapeo-cliente.ts`, funcion: "eliminarMapeoCliente" },
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "Manual", significado: "Regla del grupo de 6 dígitos: vale para todas sus cuentas, también las nuevas." },
    {
      etiqueta: "Todas las 74*",
      significado:
        "Regla de nivel de 2 o 4 dígitos, puesta desde el balance con «Todas las cuentas que empiezan por…»: vale para toda cuenta que empiece así, también las nuevas, salvo las que tengan una regla manual más específica. Aquí se consulta y se quita.",
    },
    { etiqueta: "Solo esta cuenta", significado: "Excepción que aplica solo a ese código." },
    { etiqueta: "Automático", significado: "Homologación que dedujo el sistema. Cada cuenta conserva en la próxima carga la que tuvo en la última; la del grupo de 6 dígitos es para las cuentas nuevas." },
    { etiqueta: "Sin asignar", significado: "Cuenta sin cuenta estándar." },
    { etiqueta: "Último balance", significado: "Cuenta vista en el último balance que aún no tiene regla guardada." },
    { etiqueta: "Difiere de su grupo", significado: "La cuenta está homologada distinto de la regla de su grupo y así seguirá en la próxima carga. Revisa cuál es la correcta." },
  ],
  preguntas: [
    {
      pregunta: "¿Cambian los balances que ya cargué?",
      respuesta: "Solo si marcas «Aplicar también a balances existentes», y nunca los cerrados. Sin eso, la regla rige desde la próxima carga.",
    },
    {
      pregunta: "¿Por qué no se guardó la homologación?",
      respuesta:
        "Si el cambio afectaría una cuenta que un módulo concilió en firme, no se guarda nada. Pide al senior o al gerente del cliente que desbloquee la conciliación.",
    },
  ],
  relacionadas: [
    { label: "Plan Estándar Russell", href: "/config/mapeo", permiso: "mapeo:ver" },
    { label: "Balance de comprobación", href: "/balance", permiso: "balance:ver" },
  ],
};

export const FICHA_CONCEPTOS_NOMINA: FichaAyuda = {
  id: "catalogo.conceptos_nomina",
  titulo: "Conceptos de nómina",
  proposito:
    "Qué cuenta contable del cliente —y su cuenta Russell— corresponde a cada concepto de la nómina de cada cliente. El código del concepto es la llave con la que se homologa el archivo de nómina.",
  antesDeEmpezar: [
    "El catálogo es el paso 1 de Nómina: sin él (o sin cubrir el mínimo de conceptos del archivo) la conciliación no se cierra en firme, salvo que el gerente o el socio apruebe que el cliente no lo tiene. Lo asignado en el Consolidado no cuenta como catálogo.",
    "Se consultan los conceptos de todos los clientes; se cargan, editan y eliminan en los clientes donde estás asignado como staff o senior.",
    "Hay dos pestañas: «Catálogo cargado» (lo cargado con la plantilla o el catálogo del ERP) y «Asignado en el Consolidado» (lo guardado a mano en el Consolidado de un cargue). Una no borra a la otra.",
    "En cada concepto y centro rige lo asignado en el Consolidado si existe; si no, el catálogo. Desde el Consolidado se puede volver al catálogo con «Usar el catálogo».",
  ],
  etapas: [
    {
      titulo: "Consultar",
      acciones: [
        {
          nombre: "Pestañas",
          queHace:
            "«Catálogo cargado» y «Asignado en el Consolidado», cada una con su número de conceptos. Un concepto que está en las dos lleva «rige la manual» en el catálogo y «reemplaza al catálogo» en la otra.",
          regla: REGLAS.verConceptosNomina,
          condiciones: ["Cambiar de pestaña limpia los filtros y la selección."],
        },
        {
          nombre: "Cliente",
          queHace:
            "Elige de qué cliente ver los conceptos, o todos: escribe parte del nombre o del NIT y la lista muestra solo los que coinciden, con cuántos conceptos tiene cada uno. El botón del aviso de catálogo en Nómina abre la pantalla con su cliente ya elegido.",
          regla: REGLAS.verConceptosNomina,
        },
        {
          nombre: "Buscar",
          queHace: "Filtra por cliente, código, concepto, grupo, centro de costo o cuenta.",
          regla: REGLAS.verConceptosNomina,
        },
        {
          nombre: "Filtros",
          queHace:
            "Con un cliente elegido, filtra por código y por concepto (texto que se busca dentro, sin importar tildes ni mayúsculas, con la lista del cliente como sugerencia; un concepto guardado por nombre se encuentra por su nombre), por grupo (o «Sin grupo»), centro de costo (o los que valen «Para todos los centros»), cuenta Russell (o «Sin cuenta Russell» / «De control»), origen y, si hay varias, la llave con que se guardó. Se combinan con la búsqueda; «Limpiar filtros» los quita.",
          regla: REGLAS.verConceptosNomina,
          condiciones: ["Las opciones son las del cliente elegido; al cambiar de cliente los filtros se limpian."],
        },
        {
          nombre: "Ordenar por una columna",
          queHace:
            "Clic en el título de una columna (las flechas a su izquierda marcan el sentido): primero de menor a mayor, luego de mayor a menor y luego vuelve al orden original. También con «Ordenar por» en la franja de filtros, con su botón para invertir el sentido. Los vacíos (sin nombre, sin grupo, para todos los centros) quedan al final.",
          regla: REGLAS.verConceptosNomina,
        },
      ],
    },
    {
      titulo: "Cargar en bloque",
      acciones: [
        {
          nombre: "Cargar plantilla Excel",
          queHace:
            "Importa la plantilla: cliente, grupo, código, nombre (opcional), cuenta del cliente o Russell (varias separadas con «;») y centro de costo. Una fila sin código pero con nombre se guarda por nombre. El cliente se elige de la lista («NOMBRE · NIT») o se escribe su NIT, código o nombre exacto.",
          regla: REGLAS.editarModulo,
          condiciones: [
            "Está en la pestaña «Catálogo cargado» y escribe solo en el catálogo: lo asignado en el Consolidado no se toca.",
            "Todo o nada: con un solo error no se importa nada.",
            "Cada concepto y centro reemplaza sus cuentas del catálogo; lo que no viene en el archivo queda igual, salvo con «Reemplazar el catálogo completo».",
            BLOQUEO_NOMINA_EN_FIRME,
          ],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "importarConceptosNomina" },
        },
        {
          nombre: "Reemplazar el catálogo completo",
          queHace:
            "Casilla de las dos cargas. Marcada, borra todo el catálogo cargado de cada cliente del archivo y deja solo los conceptos del archivo. Lo asignado en el Consolidado se conserva. En el catálogo del ERP dice cuántos conceptos tiene hoy el catálogo del cliente elegido.",
          regla: REGLAS.editarModulo,
          condiciones: [
            "Los clientes que no vienen en el archivo no cambian.",
            "No se puede deshacer. Los cargues de Nómina que no están en firme cruzan desde ese momento con el catálogo nuevo.",
            BLOQUEO_NOMINA_EN_FIRME,
          ],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "importarCatalogoConceptosErp" },
        },
        {
          nombre: "Descargar plantilla Excel",
          queHace:
            "Botón propio junto a «Cargar plantilla Excel» (también está dentro de su ventana). Descarga la plantilla, con las listas de tus clientes y de las cuentas de Nómina. La lista de clientes dice «NOMBRE · NIT» y va por nombre: en Excel de Microsoft 365, escribir parte del nombre o del NIT en la celda filtra la lista.",
          regla: REGLAS.descargarPlantillaConceptos,
        },
        {
          nombre: "Cargar catálogo del ERP",
          queHace: "Importa el catálogo de conceptos tal como lo saca el ERP del cliente; la hoja se reconoce sola o se indica.",
          regla: REGLAS.editarModulo,
          condiciones: [
            "Todo o nada, como la plantilla.",
            "Cada concepto y centro reemplaza sus cuentas; lo que no viene en el archivo queda igual, salvo con «Reemplazar el catálogo completo».",
            BLOQUEO_NOMINA_EN_FIRME,
          ],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "importarCatalogoConceptosErp" },
        },
      ],
    },
    {
      titulo: "Editar y eliminar",
      acciones: [
        {
          nombre: "Editar concepto (lápiz)",
          queHace:
            "Cambia el nombre, el grupo, el centro de costo y las cuentas de un concepto: cada cuenta del cliente con su cuenta Russell, que se elige de las de Nómina o queda «sin asignar · automática». El código no se edita: es la llave con que se lee el archivo de nómina.",
          regla: REGLAS.editarModulo,
          condiciones: [
            "Las cuentas que no cambias se guardan como están. Una cuenta nueva en «automática» se lleva a Russell como en la carga; una cuenta Russell elegida tiene que ser de Nómina.",
            "Al menos una cuenta; para quitar el concepto se usa la papelera.",
            "No se puede mover a un centro de costo donde el mismo concepto ya existe en esa pestaña.",
            "Edita la capa de la pestaña donde estás: en «Catálogo cargado», el catálogo; en «Asignado en el Consolidado», lo manual.",
            "Las cuentas del concepto quedan con origen «Manual».",
            BLOQUEO_NOMINA_EN_FIRME,
          ],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "editarConceptoNomina" },
        },
        {
          nombre: "Eliminar concepto (papelera)",
          queHace:
            "Elimina el concepto de ese centro de costo con todas sus cuentas, en la pestaña donde estás. Borrar lo asignado en el Consolidado hace que vuelva a regir el catálogo, si lo hay. Los cargues ya hechos no cambian.",
          regla: REGLAS.editarModulo,
          condiciones: [BLOQUEO_NOMINA_EN_FIRME],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "eliminarConceptoNomina" },
        },
        {
          nombre: "Eliminar seleccionados",
          queHace:
            "Marca las casillas de los conceptos (la del encabezado marca los de la página; la barra ofrece seleccionar todos los de la lista) y elimínalos juntos, con todas sus cuentas, tras confirmar la lista.",
          regla: REGLAS.editarModulo,
          condiciones: [
            "Solo se pueden marcar los conceptos de clientes que puedes editar, y se borran en la pestaña donde estás.",
            "Lo marcado se conserva al buscar o filtrar: se puede buscar un concepto más y sumarlo. La barra y la confirmación dicen cuántos marcados no se ven. La selección se vacía al cambiar de pestaña o de cliente.",
            "Todo o nada: si un cliente no se puede tocar, no se elimina ninguno.",
            BLOQUEO_NOMINA_EN_FIRME,
          ],
          fuente: { archivo: `${ACCIONES}/import-conceptos-nomina.ts`, funcion: "eliminarConceptosNomina" },
        },
      ],
    },
  ],
  estados: [
    { etiqueta: "por nombre · por cuenta", significado: "Concepto guardado por su nombre o por la cuenta del cliente: aplica a los cargues que agrupan así." },
    { etiqueta: "control", significado: "Cuenta de pasivo o activo (deducciones): no cruza contra el gasto." },
    { etiqueta: "sin Russell", significado: "La cuenta del cliente no tiene cuenta Russell; por ejemplo, la clase «00», que decide el centro de costo." },
    { etiqueta: "rige la manual · reemplaza al catálogo", significado: "El concepto está en las dos pestañas: rige lo asignado en el Consolidado." },
    { etiqueta: "Carga masiva", significado: "La cuenta se cargó con la plantilla Excel o con el catálogo del ERP." },
    {
      etiqueta: "Manual",
      significado:
        "La guardó una persona: desde el Consolidado de un cargue de Nómina (también al aceptar las propuestas) o con el lápiz de esta pantalla. Se aplica a los cargues siguientes del cliente.",
    },
    {
      etiqueta: "Del archivo de nómina",
      significado: "Se guardó desde el Consolidado de un cargue cuyo archivo traía la cuenta contable del cliente.",
    },
  ],
  preguntas: [
    {
      pregunta: "¿Por qué la importación no cargó nada?",
      respuesta: "Es todo o nada: la lista de problemas dice qué fila corregir. Los avisos (sin bloquear) no impiden la carga.",
    },
    {
      pregunta: "¿Cómo cambio la cuenta de un solo concepto?",
      respuesta:
        "Con el lápiz de su fila en esta pantalla, o en el Consolidado de un cargue de Nómina: los dos guardan en esta misma memoria.",
    },
    {
      pregunta: "¿Cómo reemplazo todos los conceptos que ya tiene un cliente?",
      respuesta:
        "Carga el catálogo nuevo (del ERP o la plantilla) con la casilla «Reemplazar el catálogo completo» marcada: se borra lo que el cliente tenía y queda solo lo del archivo. Sin la casilla, los conceptos que el archivo no trae se quedan.",
    },
  ],
  relacionadas: [{ label: "Nómina", href: "/modulos/nom", permiso: "modulos_datos:ver" }],
};
