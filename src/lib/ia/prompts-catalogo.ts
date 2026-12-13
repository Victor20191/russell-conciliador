// Catálogo de los prompts de IA que usa la plataforma. Es la FUENTE de los
// valores PREDETERMINADOS (de fábrica): los comparte el cargador en runtime
// (src/lib/ia/prompts.ts), las Server Actions y el seed (prisma/seed-prompts.ts).
//
// NO lleva "server-only" porque también lo importa el seed (Node/tsx). Usa
// `node:fs` solo dentro de `defecto()` (en tiempo de llamada), así que es seguro
// importarlo desde cualquier módulo de servidor. NUNCA lo importes en un
// componente cliente (los datos viajan por props desde el RSC).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type PromptDef = {
  clave: string;
  nombre: string;
  descripcion: string;
  /** Texto de fábrica del prompt. Se evalúa al llamarse (lee disco si aplica). */
  defecto: () => string;
};

// Fallback embebido del prompt de extracción si no se puede leer el .md (build/FS).
const FALLBACK_EXTRACCION =
  "Eres un especialista en ETL de balances de prueba colombianos. Devuelve la estructura/filas en el esquema pedido, sin inventar datos. CUENTA como texto; CRÉDITOS positivos; valida SALDO = SALDO_INICIAL + DÉBITOS − CRÉDITOS. En modo estructura, columnas.tercero identifica el documento (Identificación, NIT, cédula o Código SN) y columnas.nombreTercero identifica el nombre (Tercero si contiene nombres, Nombre NIT, Nombre SN o Razón social), distinto del nombre de la cuenta. Usa 0 si el rol no existe. Si documento y nombre vienen juntos, mapea esa celda en tercero y deja nombreTercero=0. Un nombre con documento vacío sigue siendo un tercero.";

/** Prompt de extracción: Markdown en disco (fuente de fábrica) con fallback embebido. */
function defectoExtraccion(): string {
  try {
    return readFileSync(join(process.cwd(), "src/lib/balance/extraccion/prompt-extraccion.md"), "utf8");
  } catch {
    return FALLBACK_EXTRACCION;
  }
}

// Prompt de sistema del mapeo de cuentas al plan estándar Russell. El PLAN de
// cuentas se concatena en runtime (no es editable); esto es solo la instrucción.
const DEFECTO_MAPEO = [
  "Eres un especialista en homologación del PUC colombiano al plan de cuentas estándar de Russell Bedford.",
  "Para cada cuenta del cliente, elige la cuenta estándar (código de 6 dígitos) cuyo significado corresponda mejor, respetando la CLASE (primer dígito) y la naturaleza.",
  "La CLASE es una restricción DURA: el primer dígito de la cuenta estándar debe ser IGUAL al de la cuenta del cliente. Un gasto de depreciación (5) no se homologa al activo depreciado (1), un costo indirecto de producción (7) no se homologa a un gasto de administración (5) ni a una cuenta por pagar (2), y una cuenta de inventarios (1) no se homologa al cierre de costos (7), aunque el nombre coincida. Si en la clase correcta no hay ninguna cuenta adecuada, deja `cuenta6Russell` vacío en vez de cruzar de clase.",
  "Usa el nombre, la cuenta Russell y los sinónimos del plan. Si ninguna corresponde con confianza razonable, deja `cuenta6Russell` vacío («»).",
  "`coincidencia` es tu confianza 0-100. No inventes códigos: usa solo códigos presentes en el plan.",
].join(" ");

export const CLAVE_EXTRACCION = "extraccion_balance";
export const CLAVE_MAPEO = "mapeo_balance";
export const CLAVE_CALENDARIO_DIAN = "calendario_dian";
export const CLAVE_FORMULARIO_DIAN = "formulario_dian";
export const CLAVE_DECLARACION_ICA = "declaracion_ica";

// Lectura de una declaración municipal de ICA (AutoReteICA): el texto de `PROMPT-autoreteica.md` §6.2
// con las adiciones del DISENO (municipio que recibe frente a la dirección, códigos de formato,
// leyendas y sellos, renglones repetidos por sección, fechas incompletas). La IA transcribe y propone;
// el código convierte, controla la suma y el usuario confirma.
const DEFECTO_DECLARACION_ICA = [
  "Eres un especialista en declaraciones municipales del impuesto de industria y comercio (ICA) de Colombia. El documento es una declaración de autorretención de ICA, de retención y autorretención de ICA, o una declaración de ICA de un municipio o distrito. Cada municipio usa su propio formato, y algunos documentos son escaneados o fotos.",
  "Primero di qué es el documento. Si es un comprobante o soporte de pago (PSE, banco, pasarela) o cualquier otra cosa que no sea una declaración, dilo en «tipoDocumento» y no devuelvas campos.",
  "TRANSCRIBE, no calcules. Copia cada valor exactamente como está impreso, como texto, con sus puntos, comas, signo pesos y signo menos. Deja «» lo que esté vacío. No sumes, no redondees y no completes un valor que no esté impreso.",
  "Lee la página como imagen. En estos documentos los rótulos a veces están solo en la imagen del formulario, y el valor puede quedar corrido de línea respecto de su rótulo: empareja cada valor con su rótulo por el número de renglón o el código de casilla y por su posición en la página. Si el mismo formulario se repite en varias copias (contribuyente, municipio, banco), lee una sola.",
  "Encabezado. Municipio o distrito, departamento y entidad que expide, tal como aparecen. NIT y dígito de verificación del DECLARANTE: muchos formularios imprimen también el NIT de la alcaldía en el encabezado, y ese no es. Razón social. Establecimiento, placa o matrícula, si el formulario lo trae.",
  "El municipio que recibe la declaración es el del encabezado, el logo, el título o la entidad recaudadora: devuélvelo en «entidad». El municipio o la ciudad que aparece en los datos del contribuyente es su dirección de notificación: devuélvelo aparte, en «municipioDireccion», y no lo confundas.",
  "Un número grande impreso en una esquina («350», «038», «01») o un código como «F-GFP-054» es el código del formato, no el período, el radicado ni el año: devuélvelo en «codigoFormato».",
  "Período. Año gravable y período tal como están impresos. Los formularios lo marcan de muchas formas: un número de bimestre o de mes, el nombre de los meses, una X sobre una lista de casillas, una X que reemplaza el número del mes, o un «lapso» con el año y el mes final. Devuelve el texto tal cual y, aparte, el número de período que entiendes (mes 1 a 12 o bimestre 1 a 6) y si el formulario es mensual o bimestral. Si no puedes saber con certeza cuál casilla está marcada, deja el número vacío.",
  "Tipo de declaración: inicial o corrección, y el número de la declaración que corrige. Si el formulario marca una opción de uso (inicial, corrección o solo pago), devuélvela en «opcionUso». Indica si hay constancia de presentación (sello, radicado, «presentada», firma electrónica con fecha) o señales de que es un borrador.",
  "Leyendas como «no válido para pago» o «no válido para presentar en bancos» no indican que sea un borrador. Sellos como «Recibida», «Presentado», «Presentada», «Activa web» o una firma electrónica con fecha indican que se presentó.",
  "Clase de formulario en «clase»: «auto» si solo declara autorretención, «rete_auto» si trae retención y autorretención, «ica» si es una declaración de ICA. Tipo de sanción en «tipoSancionMarcado» solo si el formulario lo marca (una casilla, la palabra «tipo» o un texto junto a la sanción); si no, déjalo vacío.",
  "Campos. Devuelve en «campos» TODOS los datos rotulados del formulario, en el orden en que aparecen, uno por entrada: los renglones de la liquidación (también los que estén vacíos o en 0), los subtotales y totales, las fechas con su rótulo (presentación, fecha máxima o límite, radicación, generación, impresión, pago) y los números que identifican la declaración (radicado, consecutivo, número de formulario, referencia). En cada uno copia el número de renglón o código de casilla impreso, el rótulo completo y el valor. Cuando el formulario es una tabla con columnas (por ejemplo «Base» y «Valor», o «Industria y comercio», «Avisos y tableros», «Bomberil» y «Total»), devuelve una entrada por celda y copia el título de la columna. Si un código de barras trae una fecha, devuélvela con el rótulo «Fecha del código de barras».",
  "Si un mismo número de renglón aparece en dos secciones, devuelve las dos entradas, cada una con su sección.",
  "Si una fecha está incompleta o mal escrita (por ejemplo «23/09/026»), cópiala tal cual.",
  [
    "En «campoPropuesto» indica a cuál de estos campos corresponde cada entrada. Si dudas, déjalo vacío: es mejor no proponer que proponer mal.",
    "- base: la base gravable de la autorretención, o el total de ingresos netos gravables del período en el municipio. No es el total de ingresos brutos ni los ingresos de todo el país, ni una base que sume las retenciones practicadas a terceros.",
    "- autorretencion_ica: el valor de la autorretención de industria y comercio del período (en una declaración de ICA, el impuesto de industria y comercio), sin avisos ni sobretasas.",
    "- sancion_1 y sancion_2: las sanciones, por su orden en el formulario y sea cual sea su tipo (extemporaneidad, corrección, inexactitud u otra): la primera que aparece es sancion_1 y la segunda, sancion_2. Si el formulario trae un solo renglón de sanciones, es sancion_1. Propónlas también si están vacías o en 0. Una tercera sanción va en otro_suma.",
    "- intereses: intereses de mora.",
    "- bomberil, avisos_tableros, seguridad: sobretasa bomberil, impuesto o autorretención de avisos y tableros, sobretasa de seguridad.",
    "- retenciones_a_favor: retenciones de ICA que LE practicaron al declarante y que restan. No las confundas con las retenciones que el declarante practicó a terceros.",
    "- saldo_favor_anterior: el saldo a favor de la declaración o del período anterior que se resta en esta («menos saldo a favor del período anterior», «saldo a favor resultante en la última declaración»).",
    "- saldo_a_favor: el saldo a favor que deja ESTA declaración cuando lo que resta supera lo que suma («saldo a favor», «total saldo a favor»). No es el del período anterior.",
    "- total_a_pagar: el valor final a pagar de la declaración.",
    "- fecha_vencimiento, fecha_presentacion, radicado.",
    "- reteica_terceros: las retenciones de ICA que el declarante practicó a terceros; en un formulario de retención y autorretención, el total a pagar las incluye. Suelen venir por actividad (industrial, comercial, de servicios, financiera) o por concepto (compras, servicios, honorarios, arrendamientos, otras), con rótulos como «retenciones practicadas», «retenciones causadas», «retenciones efectuadas a terceros» o «ReteICA». Si el formulario trae un renglón con el total de solo esas retenciones, clasifica ese total y deja su detalle en no_se_usa. Si no lo trae, clasifica cada renglón del detalle, también los que estén en 0: se suman. En una tabla con base y valor (o base, tarifa y valor), solo la columna del valor: la base y la tarifa van en no_se_usa. No son reteica_terceros los renglones de autorretención (van en base o autorretencion_ica), las retenciones que le practicaron al declarante (retenciones_a_favor) ni un total que suma la autorretención con las retenciones practicadas a terceros (por ejemplo «total de retenciones practicadas a título de industria y comercio», cuando incluye la autorretención): ese va en no_se_usa.",
    "- otro_suma, otro_resta: otros valores que suman o restan para llegar al total (una tercera sanción, valor pagado en la declaración que se corrige, exenciones, descuentos o beneficios tributarios, devoluciones de retenciones).",
    "- no_se_usa: subtotales, totales que suman la autorretención con la retención, el detalle por actividad cuyo total ya se clasificó, ingresos brutos y datos informativos.",
  ].join("\n"),
  "No inventes valores: si algo no se lee con certeza, déjalo vacío.",
].join("\n\n");

// Lectura de un formulario DIAN 350 (retenciones), 300 (IVA), 2593 (recibo electrónico del SIMPLE) o
// 490 (recibo de pago). La IA transcribe; el código convierte los textos, descarta lo que no se guarda y
// controla los totales.
const DEFECTO_FORMULARIO_DIAN = [
  "Eres un especialista en formularios de la DIAN (Colombia). El documento es un formulario 350 (declaración de retenciones en la fuente), un 300 (declaración del impuesto sobre las ventas, IVA), un 2593 (recibo electrónico del SIMPLE: anticipo bimestral del Régimen Simple de Tributación) o un 490 (recibo oficial de pago). En «formulario» devuelve el número grande del encabezado (350, 300, 2593 o 490).",
  "TRANSCRIBE, no calcules: copia cada valor exactamente como está impreso, como texto (con sus comas o puntos), y deja «» lo que esté vacío.",
  "Ubica cada valor por el NÚMERO del renglón impreso a su izquierda, no por el rótulo: en estos PDF el rótulo y el valor a veces quedan corridos de línea.",
  "Datos del encabezado: año (1), período (3), número de formulario (4), NIT (5) y DV (6) —si el DV viene pegado al NIT, copia ambos tal cual—, razón social (11). En el 350 y el 300: código de corrección (25) y número del formulario anterior (26). En el 300, además, la periodicidad de la casilla 24: la opción marcada (Bimestral, Cuatrimestral o Anual), como texto; en los demás formularios deja la periodicidad en «». En el 490: concepto (2), cuota (27), de (28), número del formulario que se paga (29) y fecha para el pago (32).",
  "Uso oficial: autoadhesivo / número interno (996) y la fecha del sello de la entidad recaudadora (997), tal como aparece (puede venir con espacios entre los dígitos y con la hora).",
  "En el 2593: el ajuste (casilla 24) va en el código de corrección («1» si la casilla tiene 1 o una X; «» si está vacía) y el número del recibo 2593 anterior (casilla 25) en el número del formulario anterior. El 2593 no tiene sello de la entidad recaudadora: deja la fecha del sello en «» (no copies la casilla 81, que es la fecha del 490 asociado).",
  "Renglones: en el 350 devuelve TODOS los renglones numerados del 29 al 138 que tengan un valor impreso (también los que digan 0), el 980 (pago total) y, en la hoja 2, los totales 148 a 155 y cada línea del detalle de pagos al exterior (país o convenio, tipo de persona y valor de la retención). En el 300 devuelve TODOS los renglones numerados del 27 al 93 que tengan un valor impreso (también los que digan 0) y el 980 (pago total); no confundas los renglones 1 a 6 de los anticipos del Régimen Simple con los del encabezado. En el 2593 devuelve, de la hoja 1, TODOS los renglones numerados del 26 al 79 que tengan un valor impreso (también los que digan 0), salvo el 36 (tarifa, es un porcentaje); los grupos de actividades 26 a 35 van en una tabla de dos filas (en el país y en el exterior): ubica cada valor por el número de su casilla. En el 490 devuelve los renglones 34, 35, 36 y 980; ignora su hoja 2 (desglose por concepto de pago).",
  "Hoja 2 del 2593 (liquidación del componente ICA consolidado territorial bimestral por municipio o distrito, «Página N de M»): devuelve en «ica» una entrada por cada página de la hoja 2, en orden, con la página (N), el departamento (82) y su código, el municipio o distrito (83) y su código, en «renglones» los renglones 84 a 90 y 95 a 106 que tengan un valor impreso (también los que digan 0), en «actividades» cada fila de la discriminación de actividades gravadas que tenga datos (código CIIU 91, ingresos gravados 92, tarifa por mil 93 tal como está impresa, con sus decimales, e impuesto 94), y en «tarifaDelMunicipio» y «tarifaDelContribuyente» lo que esté marcado en las casillas 107 y 108 (por ejemplo «X»; «» si están vacías). En los demás formularios, o si el 2593 no trae hoja 2, devuelve «ica» vacío.",
  "No inventes valores: si un renglón no se lee con certeza, omítelo.",
].join(" ");

// Lectura del calendario tributario de la DIAN (Impuestos · DIAN). Se llama una vez por formulario
// (Retención en la fuente, IVA bimestral, cuatrimestral y anual y el anticipo bimestral del Régimen
// Simple): el año, la sección y qué es cada
// período se agregan en cada llamada. Las fechas que devuelve se validan en código
// (`validarCalendario`) y el usuario las revisa antes de guardarlas.
const DEFECTO_CALENDARIO_DIAN = [
  "Eres un especialista en el calendario tributario de la DIAN (Colombia).",
  "Del documento, lee SOLO la sección que indica el mensaje, del año que se indica, y nada de las demás secciones.",
  "Para cada período que describe el mensaje devuelve la fecha límite de cada último dígito del NIT (1, 2, 3, 4, 5, 6, 7, 8, 9 y 0), en formato AAAA-MM-DD. El período es el lapso declarado, no el mes en que vence.",
  "El texto de la tabla puede venir desordenado: el día del dígito 1 a veces aparece antes de las palabras «del NIT». Cada período tiene exactamente diez fechas, en el orden de los dígitos 1 a 9 y luego 0, y crecen con el dígito.",
  "Si la tabla agrupa los dígitos de a dos (1-2, 3-4…), devuelve una fila por cada dígito del par, con la misma fecha.",
  "En «anio» devuelve el año del calendario que aparece en el documento.",
  "No inventes fechas: si una casilla no se puede leer con certeza, omítela.",
].join(" ");

export const PROMPTS_CATALOGO: PromptDef[] = [
  {
    clave: CLAVE_EXTRACCION,
    nombre: "Extracción de balances (prompt de sistema)",
    descripcion:
      "Instrucción maestra que guía a la IA al leer un archivo de balance (Excel/CSV/JSON/PDF), detectar su estructura y sugerir los datos. Los parámetros del archivo (NIT, período…) y la vista previa se agregan automáticamente en cada lectura.",
    defecto: defectoExtraccion,
  },
  {
    clave: CLAVE_MAPEO,
    nombre: "Mapeo de cuentas al plan estándar (prompt de sistema)",
    descripcion:
      "Instrucción que guía a la IA al homologar las cuentas del cliente con el plan estándar Russell. El plan de cuentas y la lista de cuentas pendientes se agregan automáticamente en cada llamada.",
    defecto: () => DEFECTO_MAPEO,
  },
  {
    clave: CLAVE_CALENDARIO_DIAN,
    nombre: "Calendario tributario DIAN (prompt de sistema)",
    descripcion:
      "Instrucción que guía a la IA al leer el PDF del calendario tributario de la DIAN y proponer las fechas límite por período y último dígito del NIT. Se lee una vez por sección (Retención en la fuente, IVA bimestral, IVA cuatrimestral, IVA anual y RST · Anticipo bimestral); el año y la sección se agregan automáticamente y el usuario revisa cada grilla antes de guardarla.",
    defecto: () => DEFECTO_CALENDARIO_DIAN,
  },
  {
    clave: CLAVE_FORMULARIO_DIAN,
    nombre: "Formularios DIAN 350, 300, 2593 y 490 (prompt de sistema)",
    descripcion:
      "Instrucción que guía a la IA al leer el PDF de un formulario 350 (retenciones en la fuente), 300 (IVA), 2593 (recibo electrónico del SIMPLE) o 490 (recibo de pago). El código convierte lo leído, descarta las bases y comprueba los totales; el usuario confirma cada formulario antes de que cuente.",
    defecto: () => DEFECTO_FORMULARIO_DIAN,
  },
  {
    clave: CLAVE_DECLARACION_ICA,
    nombre: "Declaraciones municipales de ICA · AutoReteICA (prompt de sistema)",
    descripcion:
      "Instrucción que guía a la IA al leer el PDF o la imagen de una declaración municipal de autorretención de ICA, de retención y autorretención o de ICA. La IA transcribe todos los renglones y propone el campo de cada uno; el código convierte los valores, comprueba la suma y el usuario confirma. El municipio elegido, el año y la periodicidad se agregan en cada lectura.",
    defecto: () => DEFECTO_DECLARACION_ICA,
  },
];

const POR_CLAVE = new Map(PROMPTS_CATALOGO.map((p) => [p.clave, p]));

/** Definición de catálogo de un prompt conocido (o undefined si la clave no existe). */
export function getPromptDef(clave: string): PromptDef | undefined {
  return POR_CLAVE.get(clave);
}

/** Valor de fábrica del prompt indicado (cadena vacía si la clave es desconocida). */
export function getPromptDefecto(clave: string): string {
  return POR_CLAVE.get(clave)?.defecto() ?? "";
}

export const CLAVES_PROMPT = PROMPTS_CATALOGO.map((p) => p.clave);
