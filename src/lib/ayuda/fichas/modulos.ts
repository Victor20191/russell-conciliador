// Ayuda en pantalla — fichas de los módulos de conciliación. Se arman con el descriptor de cada
// módulo: el texto lleva su nombre y lo que solo aplica a algunos va con `aplica`.

import { ESTADOS_ALERTAS } from "../estados-alertas";
import type { DescriptorModulo } from "@/lib/modulos/descriptores";
import { notaFormulaValor } from "@/lib/modulos/extraccion/nota-formula-valor";
import { etiquetaAgrupador } from "@/lib/modulos/etiqueta-agrupador";
import { opcionesQueTrae } from "@/lib/modulos/que-trae";
import { REGLAS } from "../reglas";
import type { AplicaModulo, EtapaAyuda, FichaAyuda } from "../tipos";

const ACCIONES_MODULOS = "src/app/actions/modulos-datos.ts";

const esInv: AplicaModulo = (d) => d.codigo === "INV";
const noInv: AplicaModulo = (d) => d.codigo !== "INV";
const esIng: AplicaModulo = (d) => d.codigo === "ING";
const esAfi: AplicaModulo = (d) => d.codigo === "AFI";
const esNomina: AplicaModulo = (d) => !!d.nomina;
const noNomina: AplicaModulo = (d) => !d.nomina;
const porTercero: AplicaModulo = (d) => d.crucePorTercero.habilitado;
const conDetalleTercero: AplicaModulo = (d) => d.crucePorTercero.detalleTercero === true;
const conVerificaciones: AplicaModulo = (d) => (d.verificaciones?.length ?? 0) > 0;

/** Pregunta en cada carga qué trae el archivo. */
const conContenido: AplicaModulo = (d) => d.confirmarContenidoEnCarga === true || d.confirmarContenidoActivosEnCarga === true;

/** La lista de cargues dice qué trae cada archivo. */
const conQueTrae: AplicaModulo = (d) => opcionesQueTrae(d).length > 0;

/** Si el período ya tiene cargue, pregunta siempre si el archivo se agrega o crea una versión nueva. */
const conPreguntaDestino: AplicaModulo = (d) => d.preguntaDestinoEnCarga === true;

/** Lo que dice de sí misma una versión de patrón en cada módulo (`patrones/resumen-lectura.ts`). */
function queLeeVersion(d: DescriptorModulo): string {
  if (conDetalleTercero(d)) return "qué es cada fila, de dónde sale el saldo, los rangos de vencimiento, dónde van el tercero y la cuenta, el signo y la moneda";
  if (esNomina(d)) return "de dónde sale el valor (o el devengo y la deducción), los códigos de deducción, los códigos que no se cargan, y dónde van el concepto, la cuenta, el centro de costo y el período";
  if (esAfi(d)) return "de dónde salen el costo y la depreciación, lo que se suma al costo y cómo viene el grupo";
  if (esInv(d)) return "de dónde sale el valor total, cómo viene el tipo de inventario y si hay datos mezclados en una celda o en varias filas";
  return "de dónde sale el ingreso neto, por ejemplo «Subtotal − Dcto. Prods. − Dcto. Cial.», y cómo viene el concepto";
}

/** Los rótulos de color de la lista de borradores (`declarado-borrador.ts`). */
function declaradoBorrador(d: DescriptorModulo): string {
  if (conDetalleTercero(d)) return "Por documento · Por edades · Por documento y edades · moneda";
  if (esNomina(d)) return "Por código, nombre o cuenta · Por centro de costo · Sin separar por centro";
  if (esAfi(d)) return "Costo y depreciación · Solo costo · Solo depreciación";
  if (esInv(d)) return "Tipo en cada fila · una vez por bloque · en renglón de título · Un único tipo";
  return "Facturas y notas crédito · Solo facturas · Solo notas crédito · Solo devoluciones · Solo notas débito";
}

/** Cómo se llama, donde se escoge su columna, el campo que agrupa (cuenta, grupo, tipo, concepto, código). */
function etiquetaClasificador(d: DescriptorModulo): string {
  return etiquetaAgrupador(d.columnas.find((c) => c.nombre === d.clasificador)?.etiqueta ?? "clasificador");
}

/** La nota que se ve bajo el campo del valor al mapear, tal como está en la pantalla. */
function recordatorioFormula(d: DescriptorModulo): string {
  const nota = notaFormulaValor(d.codigo);
  return nota ? ` La nota debajo del campo lo recuerda: «${nota.replace(/^Nota: /, "")}»` : "";
}

function requisitoBalance(d: DescriptorModulo): string {
  return porTercero(d)
    ? "Para cruzar contra la contabilidad hace falta un balance «Por terceros» cerrado que termine exactamente en la fecha de corte del cargue, con el prevalidador aprobado. Si el cliente tiene la excepción «No maneja balance por terceros», sirve un balance «Por cuenta» y no hay cruce por tercero. Si sirven varios, se escoge cuál en «Cruce contable»."
    : "Para cruzar contra la contabilidad hace falta un balance cerrado que termine exactamente el último día del mes de corte, con el prevalidador aprobado. Si sirven varios, se escoge cuál en «Cruce contable».";
}

function erroresDelReporte(d: DescriptorModulo): string[] {
  if (porTercero(d)) {
    return [
      "Sin documentos repetidos por el mismo valor en dos terceros: se corrigen en el ERP y se vuelve a cargar; omitir filas no los quita.",
      "Un vencimiento imposible (antes de 1990 o más de 30 años después del corte) no impide aprobar: se avisa y, para cerrar la conciliación, lo aprueba con un comentario el senior o gerente asignado al cliente.",
    ];
  }
  return [];
}

function motivosNoCierre(d: DescriptorModulo): string {
  const extra = [
    porTercero(d) ? "el cruce por tercero no disponible o diferencias por tercero sin marca" : null,
    esAfi(d) ? "depreciación sin emparejar con su activo (ninguna marca lo resuelve)" : null,
  ].filter(Boolean);
  return [
    "La ventana de cierre dice qué falta: diferencias sin marca o renglones cuyas marcas no cubren la diferencia (con cuánto falta por explicar), comentarios de alertas pendientes en Novedades",
    ...extra,
  ].join(", ") + ".";
}

/** Nómina: la alerta del catálogo de conceptos, en el borrador y en el cargue. */
const ETAPA_CATALOGO_NOMINA: EtapaAyuda = {
  titulo: "Catálogo de conceptos",
  aplica: esNomina,
  acciones: [
    {
      nombre: "Cargar catálogo · Completar catálogo",
      queHace:
        "La alerta debajo del mapa abre Conceptos de nómina con el cliente elegido. «Catálogo incompleto» dice cuántos conceptos distintos del archivo están en el catálogo («5 de 343 conceptos») y el mínimo de «Parámetros de alertas» (80 % de fábrica). Se cuentan conceptos, no su valor, por la llave con que se agrupa el archivo.",
      regla: REGLAS.verConceptosNomina,
    },
    {
      nombre: "Declarar que el cliente no tiene catálogo",
      queHace:
        "Declara, con una justificación, que el cliente definitivamente no tiene catálogo de conceptos. Queda por aprobar: sale en Inicio a quien la aprueba y avisa en la campana al gerente y al socio del cliente.",
      regla: REGLAS.comentarAlertaModulo,
      condiciones: ["De 10 a 1.000 caracteres.", "Una sola declaración por aprobar en cada cliente.", "Una vez aprobada no se vuelve a declarar.", "No con la conciliación en firme."],
      fuente: { archivo: "src/lib/conciliacion/verificar-bloqueo.ts", funcion: "autorizarComentarioAlertaModulo" },
    },
    {
      nombre: "Aprobar · Rechazar (sin catálogo)",
      queHace:
        "Aprueba o rechaza la declaración, aquí o en la lista «Clientes sin catálogo de nómina por aprobar» de Inicio. Se aprueba una sola vez por cliente: vale desde ese día para todos sus períodos de Nómina, no vence —la alerta muestra quién la aprobó y cuándo— y permite cerrar en firme sin catálogo. El rechazo pide decir por qué.",
      regla: REGLAS.aprobarSinCatalogoNomina,
      condiciones: ["En la pantalla de una conciliación en firme no se ofrece; en Inicio sí."],
      fuente: { archivo: "src/app/actions/catalogo-nomina-declaracion.ts", funcion: "resolverDeclaracionCatalogo" },
    },
    {
      nombre: "Retirar · Retirar aprobación",
      queHace: "Quita la declaración, por ejemplo si el cliente llega a tener catálogo. Mientras está por aprobar también la retira quien la escribió. Retirada la aprobación, sin catálogo vuelve a impedir el cierre; las conciliaciones ya en firme no se abren.",
      regla: REGLAS.aprobarSinCatalogoNomina,
      fuente: { archivo: "src/app/actions/catalogo-nomina-declaracion.ts", funcion: "retirarDeclaracionCatalogo" },
    },
  ],
};

export function fichaModuloCargados(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.cargados",
    titulo: d.label,
    proposito: `Los archivos de ${d.label} cargados por cliente y período. Desde aquí se carga un archivo nuevo, se agrega otro al mismo cargue o se elimina un cargue.`,
    antesDeEmpezar: [
      "La lista muestra los clientes de tu cartera.",
      "Al cargar se confirma el aplicativo del archivo; si no estaba en la ficha del cliente, se agrega.",
      requisitoBalance(d),
    ],
    etapas: [
      {
        titulo: "Cargar",
        acciones: [
          {
            nombre: `Cargar ${d.label}`,
            queHace:
              "Abre la carga: eliges cliente, aplicativo, archivo y período. Si el archivo coincide en un 80 % o más con un patrón del aplicativo se lee solo; si no, la carga se detiene hasta que un administrador cree el patrón en «Patrones». Con «Formato propio», si el cliente tiene un formato guardado que coincida se lee con su mapeo y solo se responden los datos del cargue (fecha de corte, TRM, celda del total). Solo un administrador mapea las columnas a mano, cambia el mapeo o usa «No usar este formato» (vuelve a la sugerencia automática); sin un formato que coincida, los demás no pueden seguir.",
            regla: REGLAS.cargarModulo,
            condiciones: [
              ...(esNomina(d) ? ["Al elegir un cliente sin catálogo de conceptos de nómina, la carga lo avisa con el enlace a Conceptos de nómina. No impide cargar el archivo."] : []),
              "El archivo pesa como máximo 60 MB. Uno más grande se rechaza al elegirlo: se parte (por ejemplo, por meses o semestres), se carga el primero y los demás se agregan al mismo cargue.",
              "Si el Excel trae varias hojas, «Hoja del archivo» deja escoger en cuál están los datos (las ocultas dicen «(oculta)»): el patrón o el formato se busca solo en esa hoja. Con «Que el sistema la busque» se revisan todas las hojas visibles y se lee la que más coincide.",
              "El período es el mes de corte de la conciliación, aunque el archivo traiga varios meses. No puede ser futuro y se confirma con «Sí, es correcto».",
              "No se carga sobre un período con la conciliación en firme.",
            ],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "leerDatosModulo" },
          },
          {
            nombre: "Qué lee esta versión",
            queHace:
              `Debajo de «Patrón … · versión N», la carga dice en palabras qué lee esa versión, con los rótulos del archivo: ${queLeeVersion(d)}.`
              + (conContenido(d) ? " También dice qué trae el archivo, si el administrador lo declaró, o qué se ha cargado hasta ahora con ella. Si la respuesta a «¿Qué trae este archivo?» no es la que declara la versión, la carga avisa sin detenerse y la auditoría de la lectura lo anota." : ""),
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Versión del patrón",
            queHace:
              "Si el archivo coincide con más de una versión del patrón del aplicativo, la carga las muestra todas con su porcentaje de coincidencia, las columnas que reconoce, el tipo de formato, qué lee cada una, la nota de la versión y el total que daría el archivo leído con ella (con sus filas y si cuadra con el total que trae el archivo). Propone una, la marca como «propuesta» y dice por qué; se puede escoger otra y el archivo se revisa de nuevo con ella. La auditoría del cargue anota cuando se leyó con una versión distinta de la propuesta. Si coincide con una sola versión, el total que daría, sus filas y si cuadra van a la derecha de «Patrón … · versión N».",
            regla: REGLAS.cargarModulo,
            condiciones: [
              "Solo se ofrecen las versiones con que se puede leer el archivo: 80 % o más de coincidencia y todas las columnas obligatorias.",
              "Al cambiar de versión, la pregunta del total se responde de nuevo; las demás respuestas se conservan.",
              "El total de cada versión sale de la misma lectura de «Crear borrador» con lo respondido hasta ese momento, cambia con las respuestas y sigue a la vista mientras se crea el borrador. En un archivo grande se calcula con «Calcular totales».",
            ],
            aplica: noInv,
          },
          {
            nombre: "Formato propio del cliente",
            queHace:
              "Con «Formato propio», si el archivo coincide con más de un formato propio del cliente, la carga los muestra todos con su porcentaje de coincidencia, las columnas que reconoce, el tipo de formato, sus usos, el archivo de ejemplo y el total que daría el archivo leído con él (con sus filas y si cuadra con el total que trae el archivo). Propone uno, lo marca como «propuesto» y dice por qué; se puede escoger otro y se aplica su mapeo. Al confirmar se cuenta el uso del escogido.",
            regla: REGLAS.cargarModulo,
            condiciones: [
              "Solo se ofrecen los formatos con que se puede leer el archivo: 80 % o más de coincidencia y todas las columnas obligatorias.",
              "El total de cada formato sale de la misma lectura de «Crear borrador» con lo respondido hasta ese momento; el del formato escogido usa el mapeo que está en la pantalla. Sigue a la vista mientras se crea el borrador. En un archivo grande se calcula con «Calcular totales».",
            ],
            aplica: noInv,
          },
          {
            nombre: "Preparar borrador",
            queHace:
              "La asistencia de lectura prepara el borrador del inventario con el patrón que coincide. Si algo no está claro, muestra lo que entendió y pregunta solo lo necesario; también se puede ajustar con el «Diseñador de formato». Lo que se ajusta vale solo para ese cargue: el patrón no cambia.",
            regla: REGLAS.cargarModulo,
            aplica: esInv,
          },
          {
            nombre: "Ajustes avanzados de lectura",
            queHace: "Cambian la fila de encabezado, la primera fila de datos (con su número de fila en Excel, contando las vacías) y la columna de cada campo. Si con esos ajustes el archivo no se puede leer, el motivo aparece junto al botón y «Deshacer mis ajustes» vuelve a la última lectura que sí salió.",
            regla: REGLAS.cargarModulo,
            aplica: esInv,
          },
          {
            nombre: "¿El archivo trae el total del archivo?",
            queHace: "Es el total del final del archivo (por ejemplo M160), no los subtotales por cliente. Con «Sí, confirmo su ubicación» se ubica su celda para comprobar que el archivo cuadra: la cifra de esa celda es el total declarado contra el que se compara la suma de los renglones, aunque la fila leída con las columnas del patrón (sus edades o su fórmula) dé otra; si la celda es solo un rótulo sin cifra, cuenta lo que da la fila. Con «No trae total» no se fija ninguna celda, pero si la lectura reconoce una fila que lo es (por ejemplo «TOTAL GENERAL») el borrador igual compara contra ella y lo avisa. Con cualquiera de las dos, los subtotales que el patrón marca con un rótulo (por ejemplo «Total cliente») quedan fuera de los documentos. Si el patrón dice que el archivo no trae totales y una fila que dice «Total general» quedaría sumada como un renglón (no va en negrita y su rótulo cae en una columna mapeada), un aviso ámbar lo dice y «Ubicar el total en …» la deja como el total del archivo.",
            regla: REGLAS.cargarModulo,
            aplica: noInv,
          },
          {
            nombre: "¿El archivo trae pie de página?",
            queHace:
              "El pie que el aplicativo imprime al final de cada hoja (la versión del programa, «Procesado en: …», «Página 1 de 3», su sitio web) nunca suma. Los que la plataforma ya conoce se reconocen solos, aunque vengan en una celda combinada a lo ancho de la fila, y la respuesta viene puesta con su texto y su fila. Si el archivo trae uno que no se reconoce, se elige «Sí, ubicar la celda» (o «Trae además otro pie que no se reconoció»), se indican la columna y la fila y se pulsa «Ubicar celda»: esa fila y las que repiten el texto en la misma columna, con otro número de página u otra hora, no suman en ese cargue y en el borrador se ven como «pie de página · no suma». Los administradores reciben el aviso en la campana, con el texto, el aplicativo y el módulo, para que se reconozca solo en adelante. Si con la versión que se lee algo suma después del total del archivo, un aviso ámbar dice qué filas son, para revisar si son un pie.",
            condiciones: ["Es obligatoria para crear el borrador.", "Vale solo para ese cargue: el patrón no cambia."],
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "¿Qué trae este archivo?",
            queHace:
              "«Facturas y notas crédito», «Solo facturas», «Solo notas crédito», «Solo devoluciones» o «Solo notas débito», y con qué signo vienen. Las notas crédito y las devoluciones restan; las notas débito suman. Cada una queda en renglones propios del Consolidado («Notas crédito · …», «Devoluciones · …», «Notas débito · …»), para asignarlos a la cuenta donde el cliente las contabiliza. Si el período ya tiene cargue, con esos tres archivos se ofrece agregarlo a esa versión.",
            regla: REGLAS.cargarModulo,
            aplica: esIng,
          },
          {
            nombre: "¿Confirmas que excluye el IVA?",
            queHace: "Si la columna del valor dice «total», el mapeo pide confirmar que no incluye el IVA antes de leer.",
            regla: REGLAS.cargarModulo,
            aplica: esIng,
          },
          {
            nombre: "¿Qué trae este archivo?",
            queHace:
              "«Costo y depreciación acumulada», «Solo el costo de los activos» o «Solo la depreciación acumulada». Si trae un solo lado y el período ya tiene cargue, se ofrece agregarlo a esa versión.",
            regla: REGLAS.cargarModulo,
            aplica: esAfi,
          },
          {
            nombre: "¿Se agrega al cargue o crea una versión nueva?",
            queHace:
              "Si el período ya tiene un cargue, la carga muestra su versión, sus filas y su total, y pregunta si el archivo se agrega a esa versión (se suma a lo cargado) o crea una versión nueva que la reemplaza. No trae respuesta marcada: hay que escoger."
              + (esNomina(d) ? " Al agregarlo, los conceptos se agrupan como en ese cargue y la respuesta sobre el centro de costo debe ser la misma." : ""),
            regla: REGLAS.cargarModulo,
            condiciones: ["Si la versión está congelada no se le puede agregar: la carga avisa que el archivo creará una versión nueva."],
            aplica: conPreguntaDestino,
          },
          {
            nombre: "¿Separar por centro de costo? · ¿Cómo agrupar los conceptos? · Códigos que no se cargan",
            queHace:
              "Decides si cada concepto se separa por centro de costo y si los conceptos se agrupan por código, por nombre o por cuenta contable del cliente (llega marcada la última que usó el cliente). Si el patrón trae «Códigos que no se cargan», la carga dice qué códigos sugiere dejar fuera, con los conceptos de las primeras filas que caen en ellos, y llega marcado dejarlos fuera; con «No, cargar todos los conceptos» entran todos. La respuesta vale solo para ese cargue: el patrón no cambia.",
            regla: REGLAS.cargarModulo,
            aplica: esNomina,
          },
          {
            nombre: "TRM de cierre · Fecha de corte",
            queHace:
              "Si la hoja o los importes vienen en divisa se pide la TRM («Oficial» la trae); la fecha de corte es contra la que se miden los días vencidos y las edades.",
            regla: REGLAS.cargarModulo,
            aplica: porTercero,
          },
          {
            nombre: "Archivo sin patrón",
            queHace:
              "Si ningún patrón del aplicativo coincide (80 % o más y todas las columnas obligatorias), la carga se detiene: no se crea el borrador y el original queda guardado. El aviso dice la versión que más se acercó, con su porcentaje y su hoja, y si se buscó en la hoja escogida o en todas; con «Atrás» se puede escoger otra hoja y analizar de nuevo. La lectura no se configura en la carga ni se guarda un patrón al confirmar: un administrador crea el patrón en «Patrones» y después se vuelve a cargar el archivo.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "El archivo no sirve para el módulo · Copiar texto",
            queHace: "Si el archivo no coincide con ningún patrón, antes de pedir uno se revisa si sirve. El aviso dice qué trae y muestra el texto para pedirle el archivo correcto al cliente, con la fecha del período; «Copiar texto» lo copia y la plataforma no lo envía."
              + (conDetalleTercero(d) ? " Con solo el NIT y el saldo de cada tercero, sin documentos ni rangos de vencimiento, la carga se detiene; si otra hoja del libro sí los trae, el aviso la nombra." : "")
              + (esNomina(d) ? " Un archivo sin el detalle por concepto no se carga. Si parece el asiento contable de la nómina (débitos y créditos por cuenta que se cancelan), el aviso lo dice; con «Formato propio», el administrador confirma que el cliente no tiene otro reporte." : "")
              + (esAfi(d) ? " Si el archivo repite cada activo con fechas distintas, avisa que trae movimientos y no saldos; no detiene la carga." : "")
              + (esIng(d) ? " Si trae cuentas que no son de ingreso, avisa cuántos renglones son y de qué cuentas; no detiene la carga." : "")
              + " Un balance de prueba detiene la carga: va en Balance.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Crear patrón",
            queHace: "Desde un archivo sin patrón, abre «Nuevo patrón» con ese archivo como muestra.",
            regla: REGLAS.administrarPatrones,
          },
        ],
      },
      {
        titulo: "Agregar o eliminar",
        acciones: [
          {
            nombre: "Agregar otro archivo al cargue (+)",
            queHace: "Suma otro archivo al mismo cargue del período, sin crear una versión nueva.",
            regla: REGLAS.cargarModulo,
            condiciones: ["Solo en la versión vigente y con el período sin conciliación en firme."],
          },
          {
            nombre: "Retirar un archivo (X)",
            queHace: "En el detalle de «N archivos», la X de cada archivo saca del cargue sus filas, sin crear una versión nueva; antes de hacerlo muestra el total de hoy, lo que sale y lo que queda. Si es el principal, el primero de los agregados pasa a serlo. Las marcas, los emparejamientos y las cuentas asignadas se conservan, y los comentarios de sus filas pasan a la conversación general. El archivo original queda en la bitácora; para volver a sumarlo se carga otra vez con «+».",
            regla: REGLAS.eliminarModulo,
            condiciones: [
              "Solo en la versión vigente, con más de un archivo y con el período sin conciliación en firme.",
              "No se retira si no se puede establecer con certeza qué filas son de ese archivo.",
            ],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "retirarArchivoCargueModulo" },
          },
          {
            nombre: "Declarar qué trae",
            queHace: `Junto a un archivo que no registró qué trae al cargarlo, deja escoger ${conDetalleTercero(d) ? "su tipo de formato" : esAfi(d) ? "si trae costo y depreciación, solo costo o solo depreciación" : "si trae facturas y notas crédito, o solo facturas, notas crédito, devoluciones o notas débito"}. Sirve para reconocerlo en la lista: no cambia sus filas, sus signos ni el total, y las respuestas que chocan con cómo quedaron cargadas sus filas salen apagadas con el motivo. Lo declarado así se cambia con el lápiz; lo que se registró al cargar, no.`,
            regla: REGLAS.editarModulo,
            aplica: conQueTrae,
            condiciones: ["Solo en la versión vigente y con el período sin conciliación en firme."],
            fuente: { archivo: "src/app/actions/que-trae-archivo.ts", funcion: "declararQueTraeArchivo" },
          },
          {
            nombre: "Eliminar cargue",
            queHace: "Elimina «Solo esta versión» o «Todo este período» (incluye las marcas del cruce del período y sus soportes).",
            regla: REGLAS.eliminarModulo,
            condiciones: ["No con la conciliación del período en firme."],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "eliminarDatosModulo" },
          },
          {
            nombre: `Todos los ${d.label} del cliente y sus perfiles de carga`,
            queHace: "Alcance de «Eliminar cargue» que borra todo el historial del cliente en el módulo junto con sus perfiles de formato.",
            regla: REGLAS.eliminarHistorialModulo,
            condiciones: ["No si hay conciliaciones del módulo en firme."],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "eliminarDatosModulo" },
          },
        ],
      },
      {
        titulo: "Consultar",
        acciones: [
          { nombre: "Ver cargue", queHace: "Abre el cargue: Consolidado, cruce contable y novedades.", regla: REGLAS.verModulo },
          { nombre: "Estado: Todos · Vigente · Cerrado", queHace: "Filtra los períodos por conciliación en firme.", regla: REGLAS.verModulo },
          {
            nombre: "Año · Corte",
            queHace: "Deja solo los períodos de un año o de un corte (el fin de mes del período). Se combinan entre sí, con el estado y con el buscador.",
            regla: REGLAS.verModulo,
          },
        ],
      },
    ],
    estados: [
      { etiqueta: "vN vigente", significado: "La versión que cuenta en el período." },
      {
        etiqueta: "Vigente · Cerrado",
        significado: "«Cerrado» es un período con la conciliación en firme: queda de solo lectura hasta que el senior o el gerente asignado la desbloquee.",
      },
      { etiqueta: "N archivos · anexo", significado: "Cargue armado con varios archivos del mismo período. Queda a la vista cuántos son y qué trae cada uno; «N archivos» expande el detalle: nombre, hoja, con qué se leyó cada archivo, cuánto aporta al total del cargue (con sus filas) y quién cargó." },
      {
        etiqueta: "Origen del mapeo",
        significado: "Cómo se leyó el archivo: patrón de archivo, perfil guardado, mapeo manual o sugerencia automática. Si al cargue se le agregaron archivos, cada uno dice el suyo; la página del cargue los resume cuando son distintos.",
      },
      { etiqueta: "Facturas · Notas crédito · Devoluciones · Notas débito", significado: "Qué trae cada archivo del cargue; en ámbar, lo que resta.", aplica: esIng },
      { etiqueta: "Costo y depreciación · Solo costo · Solo depreciación", significado: "Qué trae cada archivo del cargue; en ámbar, el que solo trae depreciación.", aplica: esAfi },
      { etiqueta: "Por documento · Por edades · Por documento y edades", significado: "Tipo de formato con que se leyó cada archivo del cargue: qué es cada fila.", aplica: conDetalleTercero },
    ],
    preguntas: [
      {
        pregunta: "¿Por qué no veo las pestañas Borradores y Patrones?",
        respuesta: "Se ven con el permiso para cargar datos de módulos. Sin él, el módulo se consulta desde «Cargados».",
      },
      {
        pregunta: "No me deja cargar un período, ¿por qué?",
        respuesta:
          "Si la conciliación de ese período está en firme, no se carga otro archivo ni otra versión hasta que el senior o el gerente asignado la desbloquee.",
      },
    ],
    relacionadas: [
      { label: `Filtros de cuentas · ${d.label}`, href: `/config/prevalidador/${d.codigo.toLowerCase()}`, permiso: "parametros:ver" },
      { label: "Conceptos de nómina", href: "/config/conceptos-nomina", permiso: "modulos_datos:ver", aplica: esNomina },
      { label: "Balance de comprobación", href: "/balance", permiso: "balance:ver" },
    ],
  };
}

export function fichaModuloBorradores(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.borradores",
    titulo: `Borradores · ${d.label}`,
    proposito: "Lo que se leyó de cada archivo antes de confirmar la carga. Nada de esto es oficial hasta «Confirmar carga».",
    antesDeEmpezar: [
      "La columna «N.º» es el número de cada borrador, el mismo que dice su título. Es único entre los borradores de los módulos, aunque sean de módulos distintos; los de balance llevan su propia numeración.",
    ],
    etapas: [
      {
        titulo: "Revisar o descartar",
        acciones: [
          {
            nombre: "Buscar",
            queHace: "Filtra por archivo, NIT (con o sin dígito de verificación), razón social o período. Con un número («303», «#303» o «N.º 303») muestra también el borrador de ese N.º.",
            regla: REGLAS.cargarModulo,
          },
          { nombre: "Revisar borrador", queHace: "Abre el borrador para revisarlo y confirmar la carga.", regla: REGLAS.cargarModulo },
          {
            nombre: "Descartar borrador",
            queHace: "Elimina el borrador, su lectura y sus comentarios. El archivo original queda en la bitácora como descartado.",
            regla: REGLAS.cargarModulo,
            condiciones: ["Pide confirmación en la misma fila."],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "descartarBorradorModulo" },
          },
          {
            nombre: "Continuar lectura",
            queHace: "En «Lecturas por completar», retoma una lectura del inventario sin volver a subir el archivo. Si el archivo trae varias hojas, «Hoja del archivo» deja cambiar cuál se lee.",
            regla: REGLAS.cargarModulo,
            aplica: esInv,
          },
          {
            nombre: "Descartar lectura",
            queHace: "En «Lecturas por completar», saca de la lista un archivo que todavía no tiene borrador. El archivo original queda en la bitácora como descartado.",
            regla: REGLAS.cargarModulo,
            condiciones: ["Pide confirmación en la misma fila.", "No mientras la lectura sigue en curso."],
            fuente: { archivo: "src/app/actions/asistencia-inventario.ts", funcion: "descartarLecturaInventario" },
            aplica: esInv,
          },
        ],
      },
    ],
    estados: [
      ...ESTADOS_ALERTAS,
      { etiqueta: "Por confirmar", significado: "Borrador listo para revisar y confirmar." },
      {
        etiqueta: declaradoBorrador(d),
        significado: "Bajo el nombre del archivo, en color: lo que se declaró al leerlo, o lo que dice su mapeo. Al pasar el puntero se explica. Un borrador que no lo registró no lo muestra.",
      },
      {
        etiqueta: "Anexo a vN",
        significado: "Al confirmar, se agrega a esa versión. «· ya no vigente»: esa versión ya no es la vigente y al confirmar se crea una versión nueva.",
      },
      { etiqueta: "N omitida(s)", significado: "Filas que quedaron fuera de la carga." },
      {
        etiqueta: "Lectura en curso · Lista para reintentar · Necesita una respuesta",
        significado: "Estado de una lectura del inventario que aún no llega a borrador.",
        aplica: esInv,
      },
    ],
  };
}

export function fichaModuloBorrador(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.borrador",
    titulo: `Borrador · ${d.label}`,
    proposito: "Revisa lo que se leyó del archivo, corrige filas y confirma la carga.",
    antesDeEmpezar: [
      "El título dice el N.º del borrador, el mismo de la columna «N.º» en Borradores. «vN», junto al nombre del archivo, es su versión entre los borradores del mismo cliente y período.",
      "Arriba, el mapa del proceso muestra los pasos de la conciliación y resalta que vas en el cargue.",
      ...(d.nomina
        ? [
            "El paso 1 del mapa es el «Catálogo de conceptos» del cliente: verde si está cumplido, ámbar si falta aprobar que el cliente no lo tiene y magenta si falta o está incompleto. Se puede seguir con los demás pasos, pero sin él la conciliación no se cierra en firme. Agrupado por la cuenta contable del cliente no aplica.",
          ]
        : []),
      "Las ediciones de filas quedan pendientes hasta «Guardar cambios».",
    ],
    etapas: [
      ETAPA_CATALOGO_NOMINA,
      {
        titulo: "Revisar la lectura",
        acciones: [
          {
            nombre: "Novedades de la carga: bloquean o no",
            queHace: "Cada aviso dice al inicio qué hace con la carga. «Bloquea la carga»: «Confirmar carga» no deja seguir hasta resolverlo (un reporte con documentos repetidos entre terceros o una lectura pendiente). «Bloquea la carga hasta responder», en ámbar: faltan verificaciones por responder ahí mismo. «Informativa · no bloquea la carga»: se puede cargar igual; es para revisar. «No bloquea la carga · se atiende al cerrar»: se puede cargar, pero para cerrar la conciliación se pide un comentario o una aprobación en Novedades.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Validación del archivo",
            queHace: "Compara la suma de las filas con el total del archivo: «Cuadra», «No cuadra», «Sin total en el archivo» o «No validado». Si en la carga se respondió «No trae total» y la lectura reconoció una fila que lo es, «Total reconocido por el aplicativo» dice qué fila del Excel es y, si el valor sale de una fórmula, con qué columnas se calcula. Es informativa: ninguno de sus controles bloquea la carga.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Los rangos de edad vienen vacíos",
            queHace: "Aviso informativo de los archivos con edades: ningún documento con saldo trae cifra en sus rangos («Vigente», «1-30»…), así que se cargaría sin edades. Suele pasar cuando la lectura toma cada rango de la columna de su título y en el archivo las cifras están en otra. Si el archivo sí trae las edades, se corrige con «Corregir lectura» y otra versión del patrón, o un administrador corrige la versión. No bloquea la carga; si se carga así, el mismo aviso queda en las Novedades del cargue.",
            regla: REGLAS.cargarModulo,
            aplica: conDetalleTercero,
          },
          {
            nombre: "Filas que parecen el total del archivo",
            queHace: "Aviso informativo: una fila que está sumando vale lo mismo que todas las demás juntas, o dos o tres filas traen ese mismo valor (por ejemplo «Total Mes» y «TOTAL GENERAL»). Dice las filas del Excel y cómo quedaría el módulo si se cargan: al doble con una, al triple con dos. Si son el total, se quitan con «Omitir»; es informativo y no bloquea la carga.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Filas con el importe en negrita",
            queHace: esInv(d)
              ? "Suelen ser totales del reporte: entran omitidas, tachadas en el detalle, y «Incluir» las devuelve si son un producto. Si el valor es una fórmula, se mira que vayan en negrita todas sus columnas con cifra."
              : "Suelen ser totales del reporte: si no se reconocen como subtotal o total del archivo, no suman. Siguen en el detalle y «Incluir» las devuelve si son un renglón. Si el valor es una fórmula, se mira que vayan en negrita todas sus columnas con cifra; ahí una fila con su propio número de documento sí suma, y si la mayoría del archivo va en negrita no se tiene en cuenta.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Subtotales de Nómina en la validación del archivo",
            queHace: "Un renglón «Total …» se compara solo con las filas de su mismo concepto que tiene encima: el mismo código, o un rótulo «Total <concepto>». Los totales de un empleado («TOTALES», «Total <cédula>») no se cargan y tampoco se comparan, porque encima solo tienen el último concepto de ese empleado.",
            regla: REGLAS.cargarModulo,
            aplica: esNomina,
          },
          {
            nombre: "«Fila N del Excel» en la validación del archivo",
            queHace: "El número es la fila de la hoja original, la misma que muestra Excel y la columna «Fila Excel» del detalle; los avisos la nombran «fila N del Excel». Al tocarlo, el detalle deja de agrupar y muestra esa fila con su motivo en la columna «Novedad» y su número resaltado en «Fila Excel»; si es un subtotal que no cuadra, la muestra junto con las filas de su bloque, en el orden del archivo. «Ver las N filas en el detalle» muestra juntos todos los subtotales que no cuadran. «Volver a la tabla completa», los chips, los filtros o «Ver solo novedades» regresan a la tabla de siempre.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Columna Diferencia",
            queHace: "En el detalle, el valor total menos cantidad × valor unitario de los ítems que no cuadran («—» si cuadra). Su encabezado ordena de mayor a menor y su filtro acepta > < =, los dos por el tamaño de la diferencia, sin importar el signo. Con «Ver solo novedades» salen junto a las demás novedades, de todos los grupos.",
            condiciones: ["Solo aparece si algún ítem no cuadra."],
            regla: REGLAS.cargarModulo,
            aplica: esInv,
          },
          {
            nombre: "Columna Novedad",
            queHace: "Con «Ver solo novedades», dice por qué cada fila es novedad: un negativo, el valor total que no cuadra con cantidad × valor unitario, costo cero con existencias, sin existencias y con costo, costo unitario 1, una fila que parece el total del archivo o un subtotal que no cuadra. La celda que la causa queda resaltada, y el motivo también se ve al pasar el cursor por la fila.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Ver solo novedades",
            queHace: "En el encabezado del detalle, deja en la tabla solo las filas con novedad, con su motivo. Se suma al grupo elegido en los chips de arriba: con uno elegido, quedan solo las novedades de ese grupo. El mismo botón vuelve a la tabla completa.",
            condiciones: ["Solo aparece si el archivo tiene novedades."],
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Consolidado por grupo · toca para filtrar",
            queHace: "Los chips de arriba filtran la tabla por grupo. Van ordenados por su nombre: los códigos de menor a mayor y los textos en orden alfabético; «(sin clasificar)» va al final. Con «Ver solo novedades» o con un filtro de columna, la tabla deja de agrupar: muestra juntas solo las filas que coinciden y el orden de las columnas se aplica a todas. Sin ellos, sigue agrupada y cada grupo se abre y se cierra. La casilla de la columna «Fila Excel» busca por la fila de la hoja original, la misma que muestra Excel: «376», un tramo «370-376», varias «376, 801» o «> 1000».",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Ocultar rangos · Mostrar rangos (N)",
            queHace: "En el encabezado del detalle: esconde las columnas de rangos de vencimiento para ver el documento, sus días vencidos y su saldo sin desplazarse a la derecha; el mismo botón las devuelve. Un filtro o un orden puesto en un rango se quita al esconderlo. No cambia lo que se guarda ni el Excel.",
            condiciones: ["Solo aparece si el archivo trae rangos de vencimiento."],
            regla: REGLAS.cargarModulo,
            aplica: conDetalleTercero,
          },
          {
            nombre: "Expandir todo · Contraer todo",
            queHace: "En el encabezado del detalle: abre todos los grupos a la vista con sus filas, o los cierra todos. Respeta el grupo elegido en los chips.",
            condiciones: ["«Expandir todo» llega hasta 5.000 filas; con más, se abren los grupos que hagan falta, se elige uno en los chips o se usa un filtro."],
            regla: REGLAS.cargarModulo,
          },
          { nombre: "Exportar a Excel", queHace: "Descarga lo guardado del borrador.", regla: REGLAS.cargarModulo },
          { nombre: "Versiones (N)", queHace: "Otros borradores del mismo cliente y período, con su N.º y la fecha en que se leyeron.", regla: REGLAS.cargarModulo },
          {
            nombre: "Corregir lectura",
            queHace: "Relee el original con la asistencia y compara: «Aplicar nueva lectura» o «Conservar lectura actual». Si el archivo trae varias hojas, «Hoja del archivo» deja cambiar cuál se lee.",
            regla: REGLAS.cargarModulo,
            condiciones: ["Sin cambios sin guardar."],
            aplica: esInv,
          },
          {
            nombre: "Corregir lectura",
            queHace: "Abre la carga como quedó el borrador, con el mismo archivo original (no hay que subirlo otra vez), el cliente, el período, el aplicativo, las respuestas de la carga y, si se leyó con formato propio o con las columnas del patrón ajustadas, el mapeo de columnas. Se cambia lo que estaba mal, se prueba el mapeo y «Leer de nuevo y reemplazar el borrador» crea el borrador corregido, con un N.º nuevo, y retira el anterior. Si se leyó con un patrón cuyas columnas no sirven para el archivo, «Ajustar las columnas» las cambia; si el patrón marca sus subtotales con un texto (por ejemplo «Total cliente»), se ubica sola la primera fila del archivo que lo trae. Quien no es administrador ajusta solo para ese cargue: el patrón no cambia. Un administrador elige qué hacer con el ajuste: solo para esta lectura; crear una versión nueva del patrón, que nace pendiente con una copia del archivo como muestra (nombres y NIT/cédulas de personas ficticios), sirve solo a ese cliente hasta aprobarla en «Patrones» y puede dejar inactiva la anterior; o modificar la versión, solo si está pendiente (una aprobada no se modifica porque la usan los demás clientes).",
            regla: REGLAS.cargarModulo,
            condiciones: [
              "Sin cambios sin guardar.",
              "Los cambios hechos a mano en el borrador y sus comentarios se pierden al leer de nuevo; el modal dice cuántos hay.",
              "No con la conciliación del período en firme.",
              "Si el archivo ya no coincide con ningún patrón, no se lee de nuevo hasta que un administrador cree el patrón.",
            ],
            aplica: noInv,
            fuente: { archivo: ACCIONES_MODULOS, funcion: "prepararCorreccionLecturaModulo" },
          },
          {
            nombre: "Diseñador de formato",
            queHace: "Armas uno o dos productos de ejemplo sobre el archivo original para enseñar al sistema a leerlo. Se abre solo cuando la lectura automática no entiende el archivo o la asistencia tiene dudas; un ajuste de filas o columnas que falla no lo abre.",
            regla: REGLAS.cargarModulo,
            aplica: esInv,
          },
        ],
      },
      {
        titulo: "Corregir",
        acciones: [
          {
            nombre: "Omitir · Incluir · Marcar total · Agrupador: Asignar",
            queHace: "Edición por fila o de varias filas seleccionadas; queda pendiente hasta «Guardar cambios». Lo marcado se conserva al cambiar los filtros, el grupo o el orden (la barra dice cuántas no se ven) y se suelta al guardar. La casilla del renglón de un grupo marca todas sus filas, abierto o cerrado (hasta 30.000 por grupo; las que vienen en cero no se marcan): así se omite de una vez un concepto o una cuenta que no entra. Al final del renglón del grupo, «N omitidas» dice cuántas de sus filas están omitidas y «· todo el grupo» que ya no carga ninguna (las demás, si las hay, vienen en cero); «· sin guardar» mientras falte «Guardar cambios». «Incluir» en una fila que no suma la lleva al total con el importe que trae el archivo. Las filas que repiten el encabezado del archivo (en cada cliente o en cada página) no se leen como datos: no hace falta omitirlas.",
            regla: REGLAS.cargarModulo,
          },
          {
            nombre: "Poner nombre",
            queHace:
              "Nombra las filas «(sin clasificar)» o el agrupador único para todo el archivo («GLOBAL»), para que formen su propio renglón en el Consolidado. El del agrupador único se puede cambiar las veces que haga falta antes de confirmar." +
              (esIng(d)
                ? " Con un solo tipo de documento el sistema sugiere «Facturas · GLOBAL», «Notas crédito · GLOBAL», «Devoluciones · GLOBAL» o «Notas débito · GLOBAL», y el nombre que escribas conserva ese prefijo; si el archivo trae facturas y notas crédito queda solo «GLOBAL», sin prefijo. Las facturas pueden tomar un nombre que el cliente ya usa, para juntarse con ese renglón."
                : ""),
            regla: REGLAS.cargarModulo,
            aplica: noNomina,
          },
          {
            nombre: "Agrupar por",
            queHace: "Reagrupa el borrador por código, nombre o cuenta contable del cliente; el cargue queda agrupado así.",
            regla: REGLAS.cargarModulo,
            condiciones: ["No en un archivo agregado a otro cargue.", "Guarda o descarta los cambios antes."],
            aplica: esNomina,
          },
          {
            nombre: "Período (mes)",
            queHace: "Cambia el período del borrador; se confirma con «Sí, es correcto» y se guarda.",
            regla: REGLAS.cargarModulo,
            condiciones: ["No un mes futuro.", "Fijo si el archivo se agrega a la versión vigente."],
          },
          {
            nombre: "Guardar cambios",
            queHace: "Guarda omisiones, totales, agrupadores y período.",
            regla: REGLAS.cargarModulo,
            fuente: { archivo: ACCIONES_MODULOS, funcion: "aplicarCambiosBorradorModulo" },
          },
          {
            nombre: "Descartar cambios",
            queHace: "Deshace las ediciones de filas y el cambio de período que aún no se han guardado. El borrador se conserva.",
            regla: REGLAS.cargarModulo,
            condiciones: ["Solo aparece con cambios sin guardar."],
          },
          {
            nombre: "Descartar borrador",
            queHace: "Elimina el borrador completo, su lectura y sus comentarios. Pide confirmar con «Confirmar descarte».",
            regla: REGLAS.cargarModulo,
            fuente: { archivo: ACCIONES_MODULOS, funcion: "descartarBorradorModulo" },
          },
          {
            nombre: "Comentario de la fila",
            queHace: "Conversación de una fila del borrador, con menciones.",
            regla: REGLAS.comentarBorradorModulo,
          },
        ],
      },
      {
        titulo: "Confirmar",
        acciones: [
          {
            nombre: "Verificaciones",
            queHace: "Consignación recibida, consignación entregada y mercancía en tránsito: «Sí», «No» o «No aplica», con observación opcional. Son obligatorias.",
            regla: REGLAS.cargarModulo,
            aplica: conVerificaciones,
          },
          {
            nombre: "Guardar como formato propio",
            queHace: "Con «Formato propio», guarda los títulos y el mapeo para reconocer el archivo del cliente la próxima vez, o reemplaza el mapeo del formato guardado. Si confirma quien no es administrador, el cargue queda y el formato no se guarda ni cambia; el uso del formato con que se leyó se cuenta siempre.",
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Confirmar carga",
            queHace: "Convierte el borrador en el cargue oficial: una versión nueva o un archivo agregado a la versión vigente.",
            regla: REGLAS.cargarModulo,
            condiciones: [
              "Sin cambios sin guardar y con un período válido.",
              ...(conVerificaciones(d) ? ["Verificaciones respondidas."] : []),
              ...(esInv(d) ? ["Sin una lectura pendiente de resolver."] : []),
              ...erroresDelReporte(d),
              "El período no tiene la conciliación en firme.",
            ],
            fuente: { archivo: ACCIONES_MODULOS, funcion: "cargarBorradorModulo" },
          },
        ],
      },
    ],
    estados: [
      ...ESTADOS_ALERTAS,
      { etiqueta: "en cero · no se carga", significado: "Fila con valor cero: no entra al cargue." },
      { etiqueta: "Anexo", significado: "El archivo se agregará a la versión indicada; se muestra el total combinado." },
    ],
    preguntas: [
      {
        pregunta: "¿Por qué no se habilita «Confirmar carga»?",
        respuesta: "Falta guardar los cambios, confirmar el período o resolver una novedad que bloquea la carga; el aviso que dice «Bloquea la carga» indica cuál (en ámbar si se responde ahí mismo; en magenta si hay que corregir algo).",
      },
    ],
  };
}

export function fichaModuloPatrones(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.patrones",
    titulo: `Patrones de archivo · ${d.label}`,
    proposito:
      "Los formatos de archivo de cada aplicativo. Un archivo que coincide en un 80 % o más con un patrón se carga sin configurar columnas. Los patrones se crean solo aquí, y solo los administradores: un archivo que no coincide con ninguno no se carga hasta que haya uno.",
    etapas: [
      {
        titulo: "Consultar",
        acciones: [
          { nombre: "Por revisar · En uso · Inactivos", queHace: "Filtra las versiones por estado.", regla: REGLAS.verPatrones },
          {
            nombre: "Buscar",
            queHace: "Filtra los patrones por el aplicativo, la versión («v3»), la hoja, un rótulo o columna, el archivo de muestra, el cliente de la muestra, la nota o quién la creó o aprobó; cada palabra escrita debe aparecer, sin importar tildes ni mayúsculas. Si se busca el aplicativo, quedan todas sus versiones. El conteo de cada pestaña dice cuántas versiones encontradas hay en ella.",
            regla: REGLAS.verPatrones,
          },
          {
            nombre: "Formato",
            queHace:
              `Dice en palabras qué lee cada versión, con los rótulos del archivo (${queLeeVersion(d)}), y debajo las letras de sus columnas.`
              + (conContenido(d) ? " También qué trae el archivo: en azul si un administrador lo declaró; si no, «Sin declarar» y lo que se ha cargado hasta ahora con la versión, contando los cargues en firme de todos los clientes sin nombrarlos." : ""),
            regla: REGLAS.verPatrones,
          },
          {
            nombre: "vN",
            queHace: "Despliega la versión: rótulos, totales, evidencia, diferencias, nota, aprobación y último uso.",
            regla: REGLAS.verPatrones,
          },
          {
            nombre: "Usos · Quién la usa",
            queHace: "El número de usos abre el detalle de la versión, donde «Quién la usa» lista los clientes que la usan hoy (su último cargue del módulo se leyó con ella), los que la usaron antes y con qué cargan ahora, y los borradores sin confirmar que se leyeron con ella. Cuentan también los archivos agregados a un cargue. De cada cliente dice cuántos cargues, el último período, la fecha y quién cargó.",
            regla: REGLAS.verPatrones,
            condiciones: ["Los clientes fuera de tu cartera no se nombran: solo se cuentan."],
          },
          { nombre: "Nombre de la muestra", queHace: "Descarga el archivo de muestra de la versión.", regla: REGLAS.verPatrones },
        ],
      },
      {
        titulo: "Administrar",
        acciones: [
          {
            nombre: "Nuevo patrón · Nueva versión · Nueva a partir de esta",
            queHace:
              "Crea una versión a partir de una muestra, con el mapeo de columnas y la prueba de lectura. La fila de encabezado y la primera fila de datos se escriben como se ven en Excel, contando las filas vacías; si la primera fila de datos está vacía, se toma la siguiente con datos. De un libro con varias hojas se abre la que parece el módulo, no la conciliación, el balance ni las ocultas, y se puede cambiar. El mapeo llega propuesto: cada columna se reconoce por su título y se descarta si su contenido no corresponde (una fecha que trae días, un NIT sin dígitos, una columna vacía cuando hay otra con datos). Es una propuesta: se revisa con la prueba antes de guardar." +
              (conDetalleTercero(d)
                ? " El saldo propuesto es el que coincide con la suma de las edades."
                : "") +
              (esIng(d)
                ? " Si el archivo trae la base, el IVA y el total, el valor propuesto es la base."
                : "") +
              (esAfi(d)
                ? " El costo, la depreciación y el valor neto propuestos son los que cuadran entre sí (costo = depreciación + neto); si el archivo trae dos juegos que cuadran, por ejemplo PCGA y NIIF, hay que confirmar cuál es. Si dos campos que se suman leen la misma columna (el costo y una adición, mejora o valorización, o la depreciación y el deterioro), el mapeo avisa que ese valor quedará duplicado; el aviso no impide guardar."
                : "") +
              (esNomina(d)
                ? " Debajo de cada campo una nota dice para qué sirve y cuándo dejarlo sin mapear (por ejemplo, que Tipo y Neto pagado sobran si el archivo separa devengos y deducciones, o que la fecha de una incapacidad no es la fecha de corte); son las mismas al mapear en la carga."
                : ""),
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: `¿Cómo viene «${etiquetaClasificador(d)}» en el archivo?`,
            queHace: "El agrupador no tiene que ser una columna con ese título: sirve cualquiera que agrupe los renglones. Se elige con una tarjeta: «En cada fila», «Una vez por bloque» (los renglones de abajo vienen en blanco y heredan el de arriba) o «En un renglón de título» (un renglón propio encima de los que agrupa, que puede traer su total). Con el renglón de título se pregunta además cómo se distingue de los de abajo: «Por la negrita», cuando el título va en negrita y no tiene ninguna columna vacía, o porque viene vacía una columna que en los renglones de abajo siempre trae dato; la negrita se reconoce siempre que el archivo la traiga. En Nómina el título puede traer el código y el nombre del concepto, e incluso su total, con los empleados debajo en esas mismas columnas: los empleados toman el código y el nombre del concepto de su título, y el título no suma. Cada tarjeta trae un dibujo de cómo se ve ese caso y, debajo, los primeros valores de esa columna en el archivo para compararlos. Lleva el rótulo «recomendado» la que la muestra parece. Al crear una versión, salvo con «Nueva a partir de esta», la recomendada llega elegida y se puede elegir otra; mientras no se elija otra, la elegida sigue a la recomendación, por ejemplo al cambiar la columna del agrupador."
              + (conDetalleTercero(d) ? " Si debajo de cada título de cuenta viene otro título por tercero, en la misma columna (su NIT y su nombre), y los documentos traen el NIT en su propia columna, ese título no cambia la cuenta: se reconoce porque empieza por el NIT de los documentos de abajo, y ellos toman de él el nombre del tercero." : "")
              + (d.clasificadorAlterno ? "" : " El agrupador es obligatorio: se escoge su columna o, si el archivo no lo trae, «Un único clasificador para todo el archivo». Sin eso no se guarda ni se prueba el patrón, ni se lee el archivo con el mapeo de la carga; la pregunta aparece cuando ya tiene columna."),
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "La muestra no sirve para el módulo · Copiar texto",
            queHace: "Al subir la muestra se revisa si el archivo sirve. Si no, un aviso dice qué trae y muestra el texto para pedirle el archivo correcto al cliente; «Copiar texto» lo copia y la plataforma no lo envía. Un balance de prueba no se puede guardar como muestra."
              + (conDetalleTercero(d) ? " Tampoco un archivo con solo el NIT y el saldo de cada tercero, sin documentos ni rangos de vencimiento; si el documento está en una columna que no se reconoció, al señalarla el aviso se quita." : "")
              + (esNomina(d) ? " Si parece el asiento contable de la nómina (débitos y créditos por cuenta que se cancelan), hay que confirmar que el cliente no tiene otro reporte para poder guardar." : "")
              + (esAfi(d) ? " Si repite cada activo con fechas distintas, avisa que trae movimientos y no saldos; se puede guardar." : "")
              + (esIng(d) ? " Si trae cuentas que no son de ingreso, lo informa; se puede guardar." : ""),
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Es una fórmula (sumar o restar varias columnas)",
            queHace: "Cuando el valor no viene en una sola columna, se arma con varias: cada una con su signo más o menos, y debajo se ve el cálculo con las primeras filas de la muestra. Una celda vacía vale cero."
              + recordatorioFormula(d)
              + (esIng(d) ? " El resultado debe excluir el IVA." : "")
              + " «Volver a una sola columna» quita la fórmula.",
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "¿El archivo trae subtotales o un total al pie?",
            queHace: "Subtotales: uno por cliente, cuenta o grupo (por ejemplo «Total cliente»); total al pie: el del final del archivo, que además se señala en la carga. Se elige con una tarjeta con dibujo: «Detectarlas solas», «Solo las que dicen «Total»», «No trae totales» o «Indicarlas yo». Ninguno se carga como renglón: el borrador los compara con la suma de los renglones y avisa si no cuadran. Con «No trae totales», si la muestra trae una fila que dice «Total general» sin negrita y en una columna mapeada, un aviso ámbar advierte que se sumaría como un renglón más." +
              (esInv(d) ? "" : " Al crear una versión, salvo con «Nueva a partir de esta», la recomendada llega elegida, con el motivo debajo de las tarjetas, y se puede elegir otra: «Detectarlas solas», también si la muestra no trae totales, porque otro archivo del mismo formato puede traerlos; o «Indicarlas yo», con la columna y el texto ya puestos, cuando detectadas solas se sumarían.") +
              " Un total que va debajo de los subtotales de su grupo (por ejemplo «Total Cuenta:» debajo del «Total Tercero:» de cada tercero) se compara con todo su grupo, no solo con el último bloque."
              + (conDetalleTercero(d) ? " Una fila que dice «Total» en la columna del agrupador no se lee como un documento, aunque traiga una cifra bajo «Documento» y valga cero; si vale cero, cierra el bloque de su cliente. El subtotal que cierra los documentos de un solo cliente es el total de ese cliente en el control «Documentos vs subtotal del cliente»; un total de totales (el «Total Cuenta:» de una cuenta con un solo tercero) no lo cuenta otra vez. Una fila sin cuenta, NIT ni documento que dice «Total» en una columna mapeada (por ejemplo «Total Tercero:» bajo el tipo de documento) se toma como total solo si cuadra al peso con sus documentos; si alguna no cuadra, ninguna del archivo se toma y quedan como filas sin identificación, que no suman." : ""),
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Tipo de formato",
            queHace: "Se elige con una tarjeta con dibujo: «Por documento», «Por edades» o «Por documento y edades». Lleva el rótulo «recomendado» la que se deduce del mapeo; al crear una versión, salvo con «Nueva a partir de esta», llega elegida y se puede elegir otra. El campo del saldo dice de qué fila es según el tipo: «Saldo de cada documento» o «Saldo de cada cliente» (en las demás pantallas, «Saldo»); va en su mismo renglón y no es el subtotal del cliente ni el total del archivo. Con edades, si en la muestra esa columna no coincide con la suma de las edades (trae días, o un importe solo en los subtotales), el editor avisa que se deje sin mapear; el saldo sale de las edades y el subtotal de cada cliente va en «Columna con el importe de los subtotales». En «Rangos de vencimiento detectados», «· no suma» marca un saldo a favor que repite lo de otro rango y «· resta» uno que el archivo imprime en positivo y resta del total (SIIGO): se lee en negativo. Los dos los decide la columna de total del archivo.",
            regla: REGLAS.administrarPatrones,
            aplica: conDetalleTercero,
          },
          {
            nombre: "Rangos de vencimiento detectados",
            queHace: "Los rangos de las edades («Vigente», «1-30», «+360»…) se reconocen por su rótulo y cada uno dice de qué columna se lee; el saldo de cada fila es su suma. Si el archivo rotula los rangos una o dos columnas al lado de sus cifras y la columna del rótulo viene vacía, se leen en la de las cifras, y lo mismo al cargar con el patrón. Si solo algunos vienen así, solo esos se mueven, y a una columna sin rótulo: los demás se quedan donde están sus cifras. Al abrir una versión aparecen también los rangos que la muestra rotula y la versión no tenía, y quedan en ella al guardarla. Con rangos, junto al campo del saldo un aviso azul («Con edades») dice que el saldo de cada documento es la suma de los rangos, que se deja en «— sin mapear —» si el archivo no trae una columna con ese saldo (sin armar una fórmula con las edades), y repite los rangos con su columna para revisarlos.",
            regla: REGLAS.administrarPatrones,
            aplica: conDetalleTercero,
          },
          {
            nombre: "¿Cómo viene «NIT / cédula del tercero» en el archivo?",
            queHace: "Se elige con una tarjeta con dibujo: «En cada fila» o «En una fila del cliente, con sus documentos debajo»; debajo se ven el NIT y el documento de las primeras filas del archivo. La segunda lleva el rótulo «recomendado» cuando la muestra lo parece: documentos sin NIT debajo de la fila de su cliente, o la mayoría de los clientes (al menos dos) con una fila propia sin documento encima de documentos que repiten su NIT. Al crear una versión, salvo con «Nueva a partir de esta», la recomendada llega elegida y se puede elegir otra. Con la segunda, la fila del cliente no suma y, si trae su saldo, se compara con el de sus documentos; las filas del cliente sin documento que vienen después, aunque estén vacías, tampoco suman. Los documentos sin NIT heredan el NIT y el nombre de la fila del cliente; si el nombre comparte columna con otro campo, como la fecha, en los documentos se toma el de esa fila.",
            regla: REGLAS.administrarPatrones,
            aplica: conDetalleTercero,
          },
          {
            nombre: "Códigos que no se cargan",
            queHace: "Rangos de códigos de concepto que el formato deja fuera del cargue, por ejemplo «500-1000» o «500-1000; 9000». Esas filas se leen pero quedan en el borrador como «código que no se carga · no suma», y se pueden incluir de nuevo una por una. Es una sugerencia: al cargar un archivo con la versión, la carga propone dejar fuera esos códigos y quien carga decide si los deja fuera o carga todos los conceptos. Debajo del campo se ven los conceptos de las primeras filas que caen en los rangos. Si son deducciones, el «Control de deducciones» queda sin ellas.",
            regla: REGLAS.administrarPatrones,
            aplica: esNomina,
          },
          {
            nombre: "Columna con el importe de los subtotales",
            queHace: "Con «Indicarlas yo», si el subtotal trae su importe en otra columna (por ejemplo «Total Cliente» con el subtotal del cliente en la M), se indica aquí. Solo se lee en los subtotales: ese importe es el que se compara contra la suma de los documentos y la de las edades de esa fila. Sin ella, el subtotal vale la suma de su propia fila.",
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Probar el mapeo",
            queHace: `Lee el archivo y dice cómo quedó el mapeo: «Listo para guardar», «Por confirmar» o «Falta esto», con el total y las filas que suman. Debajo va cada motivo: compara lo leído con el total del archivo, sus subtotales y los demás controles que traiga, y revisa qué trae cada columna. El motivo también aparece junto a su campo; si el sistema reconoce otra columna, «Usar la columna…» la elige. La tabla muestra las primeras filas como quedarían en el borrador. Lee con las respuestas de la carga que se indican en el mismo panel (si el archivo trae el valor total y en qué celda, qué trae, cómo se agrupa, la TRM, el mes de corte), que vienen como se dejaron al guardar la versión. La celda del total, el pie de página y el último mes de las filas se buscan en el archivo mientras no se respondan, y se marcan «Encontrado en el archivo». Solo son de la prueba: la carga las pregunta siempre. Un archivo grande se lee en parte y «Leer el archivo completo» termina la comparación.${d.nomina ? "" : " Si la muestra tiene cliente, compara el total con su balance cerrado del mes del archivo, sin las cuentas no modulares: solo informa y no impide guardar."}`,
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Probar variantes (Beta)",
            queHace: `Cuando la prueba del mapeo no queda lista, vuelve a leer el archivo de otras formas: otra hoja, otra fila de títulos, otra columna del valor, los campos señalados${porTercero(d) ? ", los rangos de vencimiento, el NIT y el tipo de formato" : ""} y las filas de total. Muestra las lecturas que sí coinciden con lo que el archivo trae: qué cambia, cuántas filas y cuánto suman frente al mapeo de ahora. Si hay más de una, se elige la que corresponde. Si ninguna sirve, dice de dónde sale la diferencia: una fila, una columna, varios listados en la misma hoja o el propio archivo del cliente. «Usar esta variante» llena el mapeo y lo vuelve a probar.`,
            regla: REGLAS.funcionesBeta,
            condiciones: [
              "Solo aparece si la función está encendida en Parametrización › Parámetros de alertas › Funciones en beta y la prueba tiene algo por corregir o confirmar.",
              "No usa IA ni guarda nada: el patrón se guarda como siempre. La búsqueda dura hasta 20 segundos.",
            ],
          },
          {
            nombre: "Aprobar · Reactivar",
            queHace: "Deja la versión en uso para todos los clientes del aplicativo.",
            regla: REGLAS.administrarPatrones,
            condiciones: ["Necesita muestra.", ...(porTercero(d) ? ["Necesita el tipo de formato declarado."] : [])],
          },
          {
            nombre: "Declarar tipo · Cambiar tipo",
            queHace: "Fija el tipo de formato (por documento, por edades o ambos) sin tocar las columnas.",
            regla: REGLAS.administrarPatrones,
            aplica: porTercero,
          },
          {
            nombre: "Declarar qué trae · Cambiar qué trae",
            queHace: `Fija qué trae el archivo de la versión (${esAfi(d) ? "costo y depreciación, solo costo o solo depreciación" : "facturas y notas crédito, o solo facturas, notas crédito, devoluciones o notas débito"}) para reconocerla en el listado y en la carga, o la deja sin declarar. Se puede en cualquier estado: no cambia cómo se lee el archivo ni responde por el analista «¿Qué trae este archivo?». Una versión nueva empieza sin declarar.`,
            regla: REGLAS.administrarPatrones,
            aplica: conContenido,
          },
          {
            nombre: "Subir muestra · Generar muestra",
            queHace: "Sube una muestra o genera una copia recortada del original, con las personas reemplazadas por datos ficticios.",
            regla: REGLAS.administrarPatrones,
          },
          {
            nombre: "Editar",
            queHace: "Cambia sobre su muestra cómo lee el archivo una versión inactiva o pendiente. Si ya se usó en cargues en firme (archivos confirmados, también los agregados a un cargue), antes pregunta si se quiere modificar y lista cada uno: cliente, período, fecha y quién lo cargó. Se decide entre modificarla o «Crear una versión nueva» a partir de ella. Los cargues no cambian, y una inactiva sigue inactiva al guardar: lo modificado rige cuando se reactiva.",
            regla: REGLAS.administrarPatrones,
            condiciones: [
              "Una versión en uso (aprobada o validada para el cliente) se desactiva antes; mientras tanto el botón sale apagado.",
              "Necesita muestra.",
            ],
          },
          { nombre: "Indicar cliente", queHace: "Anota de qué cliente salió la muestra (solo de consulta).", regla: REGLAS.administrarPatrones },
          { nombre: "Desactivar", queHace: "Saca la versión de uso; los cargues hechos con ella no cambian.", regla: REGLAS.administrarPatrones },
          {
            nombre: "Borrar",
            queHace: "Borra la versión y su muestra; los cargues hechos con ella no cambian.",
            regla: REGLAS.administrarPatrones,
            condiciones: ["Solo una versión pendiente o inactiva: la aprobada se desactiva antes."],
          },
        ],
      },
    ],
    estados: [
      { etiqueta: "Pendiente", significado: "Versión en revisión: aún no se usa para todos." },
      {
        etiqueta: "Validada para el cliente",
        significado: "Guardada al confirmar una carga: sirve solo para ese cliente hasta que un administrador la apruebe.",
      },
      { etiqueta: "Aprobada", significado: "En uso para todos los clientes del aplicativo." },
      { etiqueta: "Inactiva", significado: "Fuera de uso." },
      { etiqueta: "Copia del original", significado: "Muestra generada desde el archivo original, con personas ficticias." },
      { etiqueta: "Sin muestra", significado: "La versión no tiene muestra: no se puede aprobar." },
    ],
  };
}

export function fichaModuloFormatosPropios(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.formatos_propios",
    titulo: `Formatos propios · ${d.label}`,
    proposito:
      "Los formatos propios de cada cliente, mapeados a mano al cargar con la opción «Formato propio»: los títulos con que se reconoce su archivo y el mapeo de columnas. Un archivo del mismo cliente con 80 % o más de coincidencia en los títulos se lee con ese mapeo. Solo los administradores los crean o les cambian el mapeo; cualquiera que cargue lee con ellos. A diferencia de los patrones de archivo, no se comparten con otros clientes.",
    etapas: [
      {
        titulo: "Consultar y borrar",
        acciones: [
          {
            nombre: "Buscar",
            queHace: "Filtra los formatos por el nombre o NIT del cliente (con o sin puntos), el archivo de ejemplo, la hoja, las columnas, un título o quién lo guardó; cada palabra escrita debe aparecer, sin importar tildes ni mayúsculas. Al lado dice cuántos formatos se encontraron.",
            regla: REGLAS.verPatrones,
          },
          { nombre: "N títulos", queHace: "Despliega los títulos con que se reconoce el archivo.", regla: REGLAS.verPatrones },
          {
            nombre: "Usos · Dónde se usó",
            queHace: "El número de usos abre el detalle del formato, donde «Dónde se usó» lista los cargues que se leyeron con él (período, versión, si es la vigente, fecha y quién cargó), con enlace a cada uno, y los borradores sin confirmar. También dice si el cliente lo usa hoy: si su último cargue del módulo se leyó con él.",
            regla: REGLAS.verPatrones,
            condiciones: ["Un cargue anota su formato propio al confirmarse, cuando se cuenta el uso de ese formato."],
          },
          { nombre: "Borrar", queHace: "Borra el formato propio del cliente.", regla: REGLAS.administrarPatrones },
        ],
      },
    ],
    estados: [{ etiqueta: "Formato anterior · solo coincidencia exacta", significado: "Formato sin títulos guardados: solo reconoce el mismo encabezado." }],
    preguntas: [
      {
        pregunta: "¿Cómo se crea un formato propio?",
        respuesta: "Un administrador carga el archivo con la opción «Formato propio», mapea las columnas y lo confirma con la casilla «Guardar como formato propio» marcada.",
      },
    ],
  };
}

export function fichaModuloCargue(d: DescriptorModulo): FichaAyuda {
  return {
    id: "modulo.cargue",
    titulo: `Cargue de ${d.label}`,
    proposito:
      "Un cargue del módulo: a qué cuenta va cada grupo (Consolidado), el detalle del archivo, el cruce contra el balance y las novedades. Aquí se marca cada diferencia y se cierra la conciliación en firme.",
    antesDeEmpezar: [
      "Arriba, en la versión vigente, el mapa del proceso marca los pasos cumplidos (patrón, borrador, cargue, asignación de cuentas, cruce contable, alertas y marcas atendidas, habilitado para cierre y conciliación en firme), resalta en cuál vas y dice qué falta para avanzar.",
      ...(d.nomina
        ? [
            "El paso 1 del mapa es el «Catálogo de conceptos» del cliente: verde si está cumplido, ámbar si falta aprobar que el cliente no lo tiene y magenta si falta o está incompleto, también con la conciliación en firme. Se puede seguir con los demás pasos, pero sin él no se cierra en firme. Agrupado por la cuenta contable del cliente no aplica.",
          ]
        : []),
      requisitoBalance(d),
      "Con la conciliación en firme, el cargue es de solo lectura.",
    ],
    etapas: [
      ETAPA_CATALOGO_NOMINA,
      {
        titulo: "Consultar",
        acciones: [
          { nombre: "Exportar a Excel", queHace: "Descarga el detalle, el Consolidado y los cruces del cargue.", regla: REGLAS.verModulo },
          { nombre: "Conversación", queHace: "Comentarios del cargue al pie de la página, con menciones.", regla: REGLAS.comentarModulo },
        ],
      },
    ],
    pestanas: [
      {
        id: "consolidado",
        titulo: "Consolidado",
        proposito:
          "Un renglón por cada grupo del archivo con la cuenta del Plan Russell a la que va. Lo asignado se recuerda para los próximos meses del cliente; los cambios se guardan solos.",
        etapas: [
          {
            titulo: "Asignar cuentas",
            acciones: [
              {
                nombre: "+ cuenta · Buscar…",
                queHace:
                  "Asigna una o varias cuentas al renglón. Una cuenta fuera de las del módulo vale solo para este período (lleva la marca «Solo» con el período) y no queda en la memoria del cliente.",
                regla: REGLAS.editarModulo,
                condiciones: [
                  "No con la conciliación en firme.",
                  ...(d.nomina
                    ? ["Lo guardado aquí es la asignación a mano del concepto: no borra su catálogo cargado, lo reemplaza mientras exista (se puede volver con «Usar el catálogo»)."]
                    : []),
                ],
              },
              {
                nombre: "Asignar cuentas (N)…",
                queHace:
                  "Asigna cuentas a varios renglones seleccionados a la vez. Lo marcado se conserva al filtrar o al cambiar «Mostrar»: se puede filtrar para encontrar un renglón más y sumarlo, y la barra dice cuántos marcados no se ven. «Todas», «Sin cuenta» y la casilla del encabezado suman o quitan solo los que se ven; «Limpiar» desmarca todo.",
                regla: REGLAS.editarModulo,
                ...(d.nomina
                  ? {
                      condiciones: [
                        "No toca los renglones cuya cuenta resuelve la cuenta contable que trae el archivo: la ventana dice cuántos quedan fuera. Esos se editan uno por uno.",
                      ],
                    }
                  : {}),
              },
              {
                nombre: "Quitar cuentas (N)…",
                queHace:
                  "Quita cuentas a varios renglones seleccionados a la vez: vienen marcadas todas las que tienen y se desmarcan las que deben quedarse. Los que quedan sin cuentas pasan a «Sin cuenta». Se guarda solo, como la «×» de cada cuenta.",
                regla: REGLAS.editarModulo,
                condiciones: ["Al menos un renglón seleccionado tiene cuentas.", "No con la conciliación en firme."],
              },
              ...(d.nomina
                ? [
                    {
                      nombre: "Usar el catálogo · Usar el catálogo (N)",
                      queHace:
                        "En un concepto asignado a mano que también está en el catálogo de conceptos cargado («Asignada a mano · reemplaza al catálogo»), borra lo asignado a mano para que vuelva a regir el catálogo; por renglón o con los seleccionados. Lo que sale del catálogo dice «Del catálogo de conceptos».",
                      regla: REGLAS.editarModulo,
                      condiciones: [
                        "Actúa sobre el concepto en su centro, con todas sus cuentas.",
                        "Solo donde hay catálogo cargado debajo y el renglón no tiene cambios sin guardar.",
                        "No con la conciliación en firme.",
                      ],
                    },
                  ]
                : []),
              {
                nombre: "Guardar propuestas (N)",
                queHace: "Graba las cuentas que propone el sistema; mientras no se guarden, no cruzan.",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Usar",
                queHace: "Toma la cuenta que sugiere el archivo o la memoria del cliente para ese renglón.",
                regla: REGLAS.editarModulo,
                aplica: (m) => esAfi(m) || esNomina(m),
              },
              {
                nombre: "Agrupar por",
                queHace: "Cambia cómo se agrupan los conceptos del cargue: código, nombre o cuenta contable del cliente.",
                regla: REGLAS.editarModulo,
                aplica: esNomina,
              },
              {
                nombre: "Clases por centro de costo",
                queHace: "Indica a qué clase (51, 52, 72 o 73) va el gasto de cada centro de costo; se recuerda para el cliente.",
                regla: REGLAS.editarModulo,
                aplica: esNomina,
              },
              {
                nombre: "Mostrar: Todos · Cuentas del módulo · Propuesta sin guardar · Sin cuenta",
                queHace: "Filtra los renglones según lo que hacen en el cruce.",
                regla: REGLAS.verModulo,
              },
            ],
          },
        ],
      },
      {
        id: "detalle",
        titulo: "Detalle",
        proposito: "Las filas del archivo agrupadas, solo para consulta.",
        etapas: [
          {
            titulo: "Consultar",
            acciones: [
              { nombre: "Filtros por columna · Ver más filas", queHace: "Busca y recorre las filas del archivo. La casilla de la columna «Fila Excel» busca por la fila de la hoja original, la misma que muestra Excel: «376», un tramo «370-376», varias «376, 801» o «> 1000». Las filas de total del archivo no se cargan, así que no aparecen aquí.", regla: REGLAS.verModulo },
              {
                nombre: "Ocultar rangos · Mostrar rangos (N)",
                queHace: "Esconde las columnas de rangos de vencimiento para ver el documento, sus días vencidos y su saldo sin desplazarse a la derecha; el mismo botón las devuelve. Un filtro o un orden puesto en un rango se quita al esconderlo. No cambia el Excel.",
                condiciones: ["Solo aparece si el archivo trae rangos de vencimiento."],
                regla: REGLAS.verModulo,
                aplica: conDetalleTercero,
              },
              { nombre: "Comentario de la fila", queHace: "Conversación de una fila del cargue.", regla: REGLAS.comentarModulo },
            ],
          },
        ],
      },
      {
        id: "cruce",
        titulo: "Cruce contable",
        proposito:
          "Compara lo que suma el módulo en cada cuenta contra el saldo final del balance cerrado. Cada diferencia desde la tolerancia necesita una marca para poder cerrar. El renglón con diferencia lleva un «!» a la derecha de la diferencia ajustada: ámbar si exige marca, azul claro si queda por debajo de la tolerancia y la marca es opcional; arriba, un aviso dice cuántas diferencias exigen marca para cerrar, cuántas la tienen y cuánto falta; queda en verde cuando no falta ninguna.",
        etapas: [
          {
            titulo: "Escoger el balance",
            acciones: [
              {
                nombre: "Conciliar contra este",
                queHace:
                  "Cuando sirven varios balances cerrados del corte, lista cada uno con su apertura, su período y su última modificación, y fija contra cuál se concilia el período. Coinciden en saldos finales, pero pueden traer homologaciones distintas. Mientras nadie escoge, se usa el de modificación más reciente.",
                regla: REGLAS.editarModulo,
                condiciones: [
                  "Solo aparece si sirve más de un balance.",
                  "La elección vale para todos los cargues del período y queda en la auditoría.",
                  "No con la conciliación en firme: manda el balance con que se cerró.",
                ],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "escogerBalanceCruceModulo" },
              },
            ],
          },
          {
            titulo: "Revisar",
            acciones: [
              {
                nombre: "Qué compone (›)",
                queHace: "Despliega las cuentas del cliente y los conceptos del archivo que forman el renglón. En un renglón agrupado, el concepto que no está asignado a todas sus cuentas lleva una nota gris «solo …» con las que sí tiene; es informativa y no cambia la cifra.",
                regla: REGLAS.verModulo,
              },
              { nombre: "Ocultar las cuentas en cero", queHace: "Esconde los renglones en cero sin marca.", regla: REGLAS.verModulo },
              {
                nombre: "Costo · Depreciación · Neto",
                queHace: "Cada renglón compara las tres columnas; «Revisar columnas» indica una reclasificación entre costo y depreciación.",
                regla: REGLAS.verModulo,
                aplica: esAfi,
              },
              {
                nombre: "Cuentas solo visibles",
                queHace: "Se muestran al final, cerradas, y no cuentan para la conciliación.",
                regla: REGLAS.verModulo,
                aplica: esNomina,
              },
            ],
          },
          {
            titulo: "Marcar diferencias",
            acciones: [
              {
                nombre: "Poner una marca (+)",
                queHace:
                  "Documenta la diferencia: el monto que explica (viene propuesto con lo que falta por explicar), detalle obligatorio, referencia al anexo y hasta 5 soportes de 10 MB. Un renglón puede llevar varias marcas, una por cada causa; el «+» junto a sus números agrega otra. Puede dejar fuera cuentas no modulares del balance o conceptos no contabilizados del archivo; cada cuenta o concepto lo resta una sola marca.",
                regla: REGLAS.editarModulo,
                condiciones: [
                  "Por debajo de la tolerancia la marca es opcional.",
                  "Para cerrar, entre todas las marcas del renglón tienen que cubrir la diferencia: lo que falte por explicar tiene que quedar por debajo de la tolerancia.",
                  "No con la conciliación en firme.",
                ],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "guardarMarcaCruce" },
              },
              {
                nombre: "Editar la marca · Retirar la marca",
                queHace: "Cambia una marca (también su monto) o la retira junto con sus soportes; las demás marcas del renglón no se tocan. Una marca que perdió su renglón se puede pasar al renglón actual, aunque ya tenga marcas.",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Usar una marca que ya existe",
                queHace:
                  "Al agregar una marca a un renglón, en vez de crear otra se elige una marca de otro renglón de la cédula: explica también este renglón con el monto que se indique (viene propuesto con lo que falta), con la misma nota, referencia y soportes. En Observaciones se lee una sola vez, con todos sus renglones y la suma; desde ahí se cambia lo que explica en cada renglón o se quita de uno sin borrar la marca. Retirar la marca la quita de todos sus renglones.",
                regla: REGLAS.editarModulo,
                condiciones: ["No en el renglón del saldo sin cuenta.", "No con la conciliación en firme."],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "usarMarcaEnRenglon" },
              },
              {
                nombre: "Control de deducciones",
                queHace:
                  "Los conceptos que van a cuentas de pasivo, activo o ingreso del cliente, comparados con su saldo. Es solo de consulta: sus diferencias no impiden cerrar y llevan el «!» en azul claro. La marca es opcional, para dejar explicada una diferencia; cada renglón admite varias, cada una con su monto.",
                regla: REGLAS.editarModulo,
                aplica: esNomina,
              },
            ],
          },
          {
            titulo: "Cerrar la conciliación",
            acciones: [
              {
                nombre: "Cerrar conciliación",
                queHace:
                  "«Cerrar en firme» deja en firme el saldo final y la homologación de las cuentas del módulo en el balance, vuelve de solo lectura el cargue y guarda una copia de lo conciliado.",
                regla: REGLAS.cerrarConciliacion,
                condiciones: [
                  "Toda diferencia desde la tolerancia está explicada por sus marcas: lo que falta queda por debajo de la tolerancia.",
                  "Cada alerta que lo exige tiene su comentario en Novedades.",
                  ...(porTercero(d) ? ["Un «Vencimiento imposible» tiene la aprobación, con comentario, del senior o gerente asignado al cliente."] : []),
                  ...(porTercero(d) ? ["El cruce por tercero está disponible y sus diferencias están explicadas por sus marcas."] : []),
                  ...(esAfi(d) ? ["Toda depreciación está emparejada con su activo."] : []),
                ],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "cerrarConciliacionModulo" },
              },
              {
                nombre: "Desbloquear",
                queHace: "Libera las cuentas en firme y vuelve a permitir cambios, con una justificación de al menos 10 caracteres.",
                regla: REGLAS.desbloquearConciliacion,
                fuente: { archivo: ACCIONES_MODULOS, funcion: "desbloquearConciliacion" },
              },
            ],
          },
        ],
      },
      {
        id: "subcuenta",
        titulo: "Cruce por subcuenta - Cuentas cliente",
        proposito:
          "Compara por subcuenta PUC, sumando las clases 51, 52, 72 y 73, las cuentas del cliente contra los conceptos de nómina. Es solo de consulta y no decide el cierre.",
        aplica: esNomina,
        etapas: [
          {
            titulo: "Consultar",
            acciones: [
              {
                nombre: "Subcuenta (›)",
                queHace: "Despliega las cuentas del cliente y los conceptos de cada subcuenta. Estados: «!» si hay diferencia, Solo contabilidad, Solo nómina; la subcuenta que cuadra no lleva etiqueta.",
                regla: REGLAS.verModulo,
              },
            ],
          },
        ],
      },
      {
        id: "cruceTercero",
        titulo: "Cruce por tercero",
        proposito:
          "Compara el saldo de cada tercero en el balance contra el auxiliar del módulo. Es obligatorio para cerrar la conciliación. Arriba, el mismo aviso de la cédula dice cuántas diferencias exigen marca para cerrar. La columna «Saldos» señala solo las diferencias: un «!» si el tercero está en los dos lados con saldos distintos (ámbar si exige marca, azul claro si queda por debajo del umbral), o «Solo en el módulo» / «Solo en contabilidad». «Cruce del NIT» dice si encontró su pareja del otro lado: queda vacía con el NIT exacto; si el tercero está en un solo lado ofrece «Emparejar…», y muestra «Sin NIT», el candidato o la unión que hizo el sistema con su confianza.",
        aplica: porTercero,
        etapas: [
          {
            titulo: "Emparejar terceros",
            acciones: [
              {
                nombre: "Validar coherencia… (N)",
                queHace:
                  "Aplica en lote los emparejamientos que propone el sistema (dígito de verificación, núcleo del NIT, saldo o nombre parecido).",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Emparejar…",
                queHace: "Une un tercero del auxiliar con uno del balance, para este período o para todos. Se abre desde «Emparejar…» en «Cruce del NIT» de un tercero que está en un solo lado, o desde su menú «…».",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Separar · Volver a unir",
                queHace: "Deshace una unión automática por dígito de verificación o núcleo, o la recupera.",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Cambiar fecha de corte",
                queHace: "Cambia la fecha contra la que se miden los días vencidos y las edades.",
                regla: REGLAS.editarModulo,
                condiciones: ["No una fecha futura."],
              },
            ],
          },
          {
            titulo: "Marcar diferencias",
            acciones: [
              {
                nombre: "Poner una marca (+)",
                queHace: "Documenta la diferencia de un tercero con el monto que explica; un tercero puede llevar varias marcas. Desde el umbral de diferencia por tercero, para cerrar, entre todas tienen que cubrir la diferencia.",
                regla: REGLAS.editarModulo,
              },
              {
                nombre: "Relacionar con una marca",
                queHace:
                  "Con las casillas se seleccionan varios terceros con diferencia (la del encabezado suma o quita los de la lista) y la barra de abajo muestra la suma. Lo marcado se conserva al buscar o filtrar, y la barra dice cuántos de ellos no se ven. «Relacionar con una marca» los asocia a una marca existente del período —por ejemplo la de la cédula contable que explica esa misma diferencia—, compara la suma con lo que explica la marca y guarda un comentario sobre ellos. Cada tercero queda explicado por la diferencia que tenía al relacionarlo y lleva el número de la marca; si la diferencia cambia, queda por explicar. Al pie, debajo de la marca, se puede quitar un tercero o deshacer la relación.",
                regla: REGLAS.editarModulo,
                condiciones: [
                  "Solo terceros con diferencia, sin marcas propias y sin otra relación.",
                  "No con la conciliación en firme.",
                ],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "relacionarTercerosConMarca" },
              },
              {
                nombre: "Cuentas en este cruce",
                queHace: "Muestra qué cuentas entran al cruce y qué queda fuera.",
                regla: REGLAS.verModulo,
              },
            ],
          },
        ],
      },
      {
        id: "novedades",
        titulo: "Novedades",
        proposito: esNomina(d)
          ? "Las alertas y validaciones del cargue. «Cédula con varios nombres» (la misma cédula con más de un nombre de empleado) no impide aprobar el borrador, pero exige un comentario para cerrar la conciliación."
          : porTercero(d)
            ? "Las alertas y validaciones del cargue. Algunas alertas exigen un comentario para cerrar la conciliación. «Vencimiento imposible» (antes de 1990 o más de 30 años después del corte) exige además que ese comentario lo escriba, como aprobación, el senior o gerente asignado al cliente. «Obligaciones vencidas» se puede comentar por tercero y no impide cerrar."
            : "Las alertas y validaciones del cargue. Algunas alertas exigen un comentario para cerrar la conciliación.",
        etapas: [
          {
            titulo: "Comentar alertas",
            acciones: [
              {
                nombre: "Comentar · Revisar · Editar",
                queHace:
                  "Un comentario por tipo de alerta, de 10 a 2.000 caracteres. Si la alerta cambia después, el comentario queda «Por revisar».",
                regla: REGLAS.comentarAlertaModulo,
                condiciones: ["No con la conciliación en firme."],
                fuente: { archivo: "src/lib/conciliacion/verificar-bloqueo.ts", funcion: "autorizarComentarioAlertaModulo" },
              },
              {
                nombre: "Aprobar (Vencimiento imposible)",
                queHace:
                  "El comentario de «Vencimiento imposible» es la aprobación del senior: deja constancia de que revisó esas fechas y que el reporte se puede conciliar así. Si la alerta cambia después, la aprobación queda «Por revisar».",
                regla: REGLAS.cerrarConciliacion,
                aplica: porTercero,
                condiciones: ["Solo el senior o gerente asignado al cliente (quien puede cerrar la conciliación).", "De 10 a 2.000 caracteres.", "No con la conciliación en firme."],
                fuente: { archivo: "src/lib/conciliacion/verificar-bloqueo.ts", funcion: "autorizarCierreConciliacion" },
              },
            ],
          },
          {
            titulo: "Obligaciones vencidas",
            aplica: porTercero,
            acciones: [
              {
                nombre: "Consultar las obligaciones vencidas",
                queHace:
                  "La tarjeta «Obligaciones con más de N días de vencidas» lista, por tercero, las obligaciones vencidas hace más días de los que dice la ficha del cliente («Días de vencimiento para alertar»). Se miden a la fecha de corte desde su vencimiento o, si el archivo no lo trae, por sus días vencidos o por el saldo en los rangos de edad que empiezan después de esos días. Los saldos a favor del tercero no cuentan. Se busca por NIT o nombre y se filtra por «Sin comentario» o «Con comentario»; la flecha del tercero muestra sus obligaciones, hasta 50, de la más vencida a la menos.",
                regla: REGLAS.verModulo,
                aplica: porTercero,
                condiciones: [
                  "Es una alerta informativa: no exige nada y no impide cerrar la conciliación.",
                  "«No se pudo medir» avisa del saldo que no se puede comparar con esos días: las filas sin vencimiento, días vencidos ni rangos de edad, y los rangos que empiezan antes de esos días y siguen después. Si el archivo no trae con qué medir ninguna fila, lo dice. No impide cerrar.",
                  "Con la conciliación en firme se ve con los días que regían al cerrarla, aunque la ficha del cliente cambie.",
                ],
              },
              {
                nombre: "Descargar en Excel",
                queHace:
                  "Descarga los terceros de la alerta en dos hojas: «Terceros», con NIT, nombre, número de obligaciones, días de la más vencida, saldo y comentario; y «Obligaciones», con todas las de cada tercero (la pantalla muestra hasta 50): documento, vencimiento, días al corte o rango de edad, saldo y fila del archivo.",
                regla: REGLAS.verModulo,
                aplica: porTercero,
                condiciones: [
                  "Trae todos los terceros de la alerta, sin importar la búsqueda o el filtro de la pantalla.",
                  "Si hay saldo que no se pudo medir, el Excel lo dice en el encabezado y no lo lista.",
                ],
              },
              {
                nombre: "Comentar · Comentar seleccionados",
                queHace:
                  "Deja un comentario en un tercero («Comentar») o el mismo en varios: se marcan sus casillas, las de la página o todos los filtrados, y se usa «Comentar seleccionados». Lo marcado se conserva al buscar o filtrar (la barra dice cuántos no se ven). Los terceros que ya tenían comentario quedan con el nuevo. El comentario se conserva al cargar otra versión y, si cambian las obligaciones o el saldo del tercero, lo indica.",
                regla: REGLAS.comentarAlertaModulo,
                aplica: porTercero,
                condiciones: ["De 10 a 2.000 caracteres.", "No con la conciliación en firme."],
                fuente: { archivo: "src/lib/conciliacion/verificar-bloqueo.ts", funcion: "autorizarComentarioAlertaModulo" },
              },
              {
                nombre: "Editar el comentario · Quitar el comentario",
                queHace: "El lápiz lo edita y la papelera lo quita, por tercero. El texto anterior queda en la auditoría.",
                regla: REGLAS.comentarAlertaModulo,
                aplica: porTercero,
                condiciones: ["No con la conciliación en firme."],
                fuente: { archivo: "src/lib/conciliacion/verificar-bloqueo.ts", funcion: "autorizarComentarioAlertaModulo" },
              },
              {
                nombre: "Retirar la marca",
                queHace: "Las marcas de auditoría que tenga un tercero en esta alerta se leen al pie de la tarjeta, cuentan como su comentario y se pueden retirar junto con sus soportes. No se ponen marcas nuevas aquí.",
                regla: REGLAS.editarModulo,
                aplica: porTercero,
                condiciones: ["No con la conciliación en firme."],
                fuente: { archivo: ACCIONES_MODULOS, funcion: "quitarMarcaCruce" },
              },
            ],
          },
        ],
      },
      {
        id: "versiones",
        titulo: "Versiones",
        proposito: "El historial de versiones del período.",
        etapas: [
          {
            titulo: "Consultar",
            acciones: [{ nombre: "Abrir", queHace: "Abre una versión anterior, solo para consulta.", regla: REGLAS.verModulo }],
          },
        ],
      },
    ],
    estados: [
      ...ESTADOS_ALERTAS,
      { etiqueta: "Conciliación abierta", significado: "Se puede editar, marcar y cerrar." },
      { etiqueta: "Conciliación en firme", significado: "Cerrada: el cargue es de solo lectura hasta que se desbloquee." },
      { etiqueta: "propuesta · sin guardar", significado: "Cuenta sugerida que no cruza hasta guardarse." },
      { etiqueta: "Solo (período)", significado: "Cuenta asignada solo para este período; no queda en la memoria del cliente." },
      { etiqueta: "Por explicar", significado: "Las marcas del renglón no cubren su diferencia (falta monto o la diferencia cambió después de marcar): impide cerrar." },
      { etiqueta: "Dentro de la tolerancia · marca opcional", significado: "Diferencia por debajo de la tolerancia del módulo." },
      { etiqueta: "¿Signo contrario?", significado: "El módulo parece cargado con el signo invertido respecto a la contabilidad. Solo informa." },
    ],
    preguntas: [
      { pregunta: "¿Por qué no me deja cerrar la conciliación?", respuesta: motivosNoCierre(d) },
      {
        pregunta: "No aparece el cruce contable, ¿por qué?",
        respuesta: `${requisitoBalance(d)} La pestaña dice cuál de esas condiciones falta.`,
      },
      {
        pregunta: "¿Qué es una cuenta con la marca «Solo» y el período?",
        respuesta: "Una cuenta del Plan Russell fuera de las del módulo, asignada para este período; no queda en la memoria del cliente.",
      },
    ],
    relacionadas: [
      { label: `Filtros de cuentas · ${d.label}`, href: `/config/prevalidador/${d.codigo.toLowerCase()}`, permiso: "parametros:ver" },
      { label: "Balance de comprobación", href: "/balance", permiso: "balance:ver" },
    ],
  };
}
