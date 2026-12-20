// Esquema del SPEC de mapeo de columnas de un módulo — genérico, dirigido por el
// descriptor (`src/lib/modulos/descriptores.ts`). El spec dice qué COLUMNA (1-based;
// 0 = «no existe») tiene cada rol del módulo, más la hoja y las filas de encabezado/datos.
// Es lo que el wizard edita, el perfil guarda por huella, y el transform aplica.
import * as z from "zod";
import { CONTENIDOS_ARCHIVO, SIGNOS_NOTAS_CREDITO, SIGNOS_VENTAS } from "../ingresos/contenido-archivo";
import { CONTENIDOS_ACTIVOS } from "../activos/contenido-archivo";
import { OPCIONES_AGRUPAR_POR } from "../nomina/agrupar-por";
import { LecturaEstructuradaSchema } from "./lectura-estructurada";

/**
 * Mapeo de columnas de un módulo. `columnas` se llavea por el `nombre` interno del
 * `RolColumna` del descriptor → índice de columna 1-based (A=1); 0 = la columna no existe
 * en el archivo. Sin PUC ni partida doble: es puro «qué columna es qué».
 */
export const SpecModuloSchema = z.object({
  hoja: z.string(),
  filaEncabezado: z.number().int().min(1),
  primeraFilaDatos: z.number().int().min(1),
  columnas: z.record(z.string(), z.number().int().min(0)),
  // INV: reglas reutilizables para campos mezclados en celdas o registros de varias filas.
  // No contiene datos normalizados por IA: cada valor se extrae de su fuente verificable.
  lecturaEstructurada: LecturaEstructuradaSchema.optional(),
  // Cómo llega el CLASIFICADOR (tipo):
  //  - "columna"  : en su propia columna, valor en cada fila (por defecto).
  //  - "arrastrar": AGRUPADO en su columna (celda combinada tipo SAP); aparece una vez
  //                 por bloque y las filas de abajo lo heredan (forward-fill).
  //  - "seccion"  : en RENGLONES de sección (encabezados de grupo, a veces en negrita)
  //                 intercalados con los ítems, en la MISMA columna que otro campo
  //                 (p. ej. el código). El label de la sección se hereda a los ítems.
  //  - "global"   : el archivo NO trae tipo; todo se toma como un ÚNICO inventario global
  //                 (todas las filas con el mismo clasificador). No usa columna.
  clasificadorModo: z.enum(["columna", "arrastrar", "seccion", "global"]).optional(),
  // Modo "seccion": un renglón es ENCABEZADO DE SECCIÓN si su clasificador tiene texto y,
  // además, la columna de este rol viene VACÍA (p. ej. "descripcion" vacía = es un título,
  // no un ítem). Si el archivo trae negrita, también se detecta por negrita.
  seccionColumnaVaciaRol: z.string().optional(),
  // Legado: equivalente a clasificadorModo="arrastrar" (se respeta si viene en perfiles viejos).
  arrastrarClasificador: z.boolean().optional(),
  // Detección de filas de SUBTOTAL por clasificador (se excluyen del consolidado y sirven
  // de CONTROL contra la Σ de los movimientos de su bloque):
  //  - "auto" (por defecto): por rótulo («Total X»), o por suma del bloque + fila sin
  //                          detalle / en negrita.
  //  - "rotulo": solo las filas que digan «Total»/«Subtotal».
  //  - "nunca" : desactivada (queda solo la negrita del transform).
  //  - "manual": en una carga nueva, el usuario ubica una coordenada exacta
  //              (`subtotalesColumna` + `subtotalesFila`) y el servidor vuelve a leer su
  //              contenido (`subtotalesTexto`) del original. El perfil reutilizable retiene
  //              columna+texto para describir el formato, pero nunca la fila del archivo.
  subtotales: z.enum(["auto", "rotulo", "nunca", "manual"]).optional(),
  subtotalesColumna: z.number().int().min(1).optional(),
  subtotalesTexto: z.string().max(80).optional(),
  // Coordenada EFÍMERA del archivo actual. Autoriza exactamente una fila como gran total;
  // nunca se copia al perfil reutilizable porque la posición puede cambiar en otro archivo.
  subtotalesFila: z.number().int().min(1).max(1_048_576).optional(),
  // Columna + texto con que el PATRÓN marca sus filas de total («la columna D cuando contiene
  // "Total cliente"»), cuando en ESTE cargue `subtotalesColumna`/`subtotalesFila` pasan a ser la
  // celda del gran total que ubicó el analista (o el analista dijo que no hay total). Antes la
  // celda pisaba la marcadora y los «Total cliente» entraban como documentos. Es del cargue:
  // el perfil reutilizable la devuelve a `subtotalesColumna`/`subtotalesTexto` en modo «manual».
  subtotalesMarcaColumna: z.number().int().min(1).optional(),
  // Columna con el IMPORTE de las filas de total, cuando no es la del valor (INDAER: «Total
  // Cliente» en la E y su total en la M, que en las facturas trae días). Solo se lee en las filas
  // que terminan como total: es el total que declaran, y la Σ de sus edades se compara contra él.
  // Es del FORMATO: viaja con el patrón y con el perfil.
  subtotalesImporteColumna: z.number().int().min(1).optional(),
  subtotalesMarcaTexto: z.string().max(80).optional(),
  // PIE DE PÁGINA que el analista marcó en ESTE archivo («¿El archivo trae pie de página?») porque
  // la plataforma todavía no lo reconoce sola: columna de la celda y su texto, releído del original.
  // Esa fila y las que repiten el texto en la misma columna (con otro número de página u otra hora)
  // no suman. Es del cargue: nunca llega al patrón ni al perfil reutilizable.
  pieColumna: z.number().int().min(1).optional(),
  pieTexto: z.string().max(120).optional(),

  // ===== Columnas cuyo número y rótulos los pone el ARCHIVO (ver `FamiliaDinamica`) =====
  // Llaveado por el nombre de la familia («edades»). Un módulo que no declara familias en
  // su descriptor las descarta al normalizar, así que esto es inerte para INV/AFI/NOM/…
  familias: z.record(
    z.string(),
    z.array(z.object({
      columna: z.number().int().min(1),
      // Rótulo LITERAL del ERP («De 1 a 90», «<== 90-», «POR VENCER»): es la llave con la
      // que el detalle guarda el valor y la que se pinta como encabezado de la columna.
      etiqueta: z.string().min(1).max(80),
      // Qué hace ese balde con el saldo del tercero. `excluir` = el archivo lo imprime pero
      // ya está contado en los demás (p. ej. «Deuda dudosa» de SAP).
      clase: z.enum(["corriente", "vencido", "saldo_favor", "excluir"]).optional(),
      // El archivo imprime este saldo a favor en POSITIVO y lo RESTA del total (SIIGO, «detallada
      // por documento»): se lee con el signo cambiado. Lo decide la columna de total del archivo
      // (`saldoFavorQueResta`), no el usuario.
      resta: z.boolean().optional(),
    })),
  ).optional(),
  // Cómo viene la antigüedad: en columnas («ancho»), como etiqueta de una columna
  // («largo»), o no viene. Solo informa a la UI y a las validaciones.
  edadesModo: z.enum(["ancho", "largo", "ninguna"]).optional(),

  // ===== Forma del identificador del tercero (módulos que concilian por NIT) =====
  //  - "columna"  : el NIT viene en cada fila (por defecto).
  //  - "cabecera" : una fila trae el tercero y sus documentos van DEBAJO sin NIT (SAP,
  //                 SIESA detalle); las filas de abajo lo heredan por forward-fill.
  terceroModo: z.enum(["columna", "cabecera"]).optional(),
  // Roles adicionales que se arrastran hacia abajo cuando el archivo los imprime una sola
  // vez. Se validan contra `descriptor.arrastrables`.
  arrastrarRoles: z.array(z.string()).optional(),

  // Señales que marcan un renglón de SECCIÓN, en orden de preferencia. Amplía el modo
  // "seccion" del clasificador, que hasta ahora solo sabía mirar una columna vacía.
  //  - "columnaVacia" : el comportamiento actual (`seccionColumnaVaciaRol`).
  //  - "columnaLlena" : otra columna trae dato SOLO en las secciones (SIESA: «#Ter.»).
  //  - "negrita"      : el ERP marca en negrita los encabezados de cuenta.
  seccionSenal: z.array(z.enum(["columnaVacia", "columnaLlena", "negrita"])).optional(),
  seccionColumnaLlenaRol: z.string().optional(),

  // Qué representa una fila del archivo y de dónde viene la cartera. Los declara el
  // usuario al cargar; el cruce y las reglas de anexo dependen de ellos.
  nivel: z.enum(["tercero", "documento"]).optional(),
  // Tipo de FORMATO del archivo (Cartera y CxP), declarado por el administrador en el patrón.
  // Fija el nivel y decide qué controles se validan (`cartera/tipo-formato.ts`):
  //  - "documento"        : un documento por fila → Σ documentos vs total del cliente.
  //  - "edades"           : un tercero por fila con sus edades → Σ edades vs total.
  //  - "documento_edades" : documentos con sus edades → los dos controles.
  //  - "cuenta_tercero"   : un tercero por fila bajo la cuenta que lo agrupa, sin documento ni
  //                         edades → Σ terceros de cada cuenta vs el total de la cuenta.
  tipoFormato: z.enum(["documento", "edades", "documento_edades", "cuenta_tercero"]).optional(),
  origenCartera: z.enum(["nacional", "exterior", "mixta"]).optional(),
  // Convención de signo del archivo: true cuando el ERP imprime la deuda en NEGATIVO (SAP
  // Business One, ILIMITADA). El módulo guarda siempre deuda +, anticipo −; se sugiere por
  // voto y se memoriza en el perfil del cliente.
  invertirSigno: z.boolean().optional(),
  // Moneda de los importes cuando NO son pesos (hoja «USD» de Plasmar): se leen en la divisa y
  // se convierten con la TRM de cierre. Es del formato y se memoriza en el perfil.
  monedaArchivo: z.string().regex(/^[A-Z]{3}$/).optional(),
  // TRM de cierre (pesos por unidad de divisa) y fecha de corte de ESTE archivo: son del cargue,
  // no del formato, así que nunca se guardan en el perfil del cliente.
  trmCierre: z.number().positive().optional(),
  fechaCorte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // Qué trae ESTE archivo (Ingresos): facturas, notas crédito o ambas, o solo devoluciones o notas
  // débito. Lo declara el analista en cada carga (`confirmarContenidoEnCarga`); es del cargue, no del
  // formato, así que nunca se guarda en el perfil ni en el patrón. Con notas crédito, devoluciones o
  // notas débito el motor fija el signo del archivo entero y rotula sus renglones
  // (`ingresos/contenido-archivo.ts`).
  contenidoArchivo: z.enum(CONTENIDOS_ARCHIVO).optional(),
  // Con notas crédito o devoluciones en el archivo: con qué signo vienen. Lo declara el
  // analista en cada carga (17/Oct/2026); como el contenido, es del cargue y no del formato.
  signoNotasCredito: z.enum(SIGNOS_NOTAS_CREDITO).optional(),
  // Con facturas (o solo notas débito) en el archivo: con qué signo vienen. «negativo»
  // = signo contable (los ingresos son créditos) y el motor invierte el archivo entero. Lo declara
  // el analista en cada carga (19/Oct/2026); es del cargue y no del formato.
  signoVentas: z.enum(SIGNOS_VENTAS).optional(),
  // Fila ROTULADA de tercero (SEVEN): «PROVEEDOR | NIT | nombre» en columnas de otros roles, con
  // los documentos debajo. El identificador solo existe en esas filas.
  filaTercero: z.object({
    columnaRotulo: z.number().int().positive(),
    texto: z.string().min(1),
    columnaClave: z.number().int().positive(),
    columnaNombre: z.number().int().positive().optional(),
  }).optional(),
  // ===== Nómina: mes de CORTE del cargue («YYYY-MM») =====
  // `periodoHasta` es el mes de corte: entran las filas del año del corte hasta ese mes, y las
  // posteriores o de años anteriores quedan fuera (`fuera_de_periodo`), porque el cruce compara
  // contra el saldo final del balance al corte. `periodoDesde` solo sobrevive en specs de lotes anteriores. Es del
  // cargue, no del formato: nunca se guarda en el perfil del cliente.
  periodoDesde: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  periodoHasta: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  // ===== Nómina: CÓDIGOS DE DEDUCCIÓN del formato (6/Oct/2026) =====
  // Para un archivo con un solo «Valor» en positivo y sin columna de tipo (NOMINAI: 500–799): las
  // filas con esos códigos se restan (`nomina/codigos-deduccion.ts`). Es del FORMATO: viaja con el
  // patrón y con el perfil del cliente.
  codigosDeduccion: z.array(z.object({
    desde: z.number().int().min(0),
    hasta: z.number().int().min(0),
  })).max(20).optional(),
  // ===== Nómina: CÓDIGOS QUE NO SE CARGAN del formato (14/Dic/2026) =====
  // Rangos de códigos de concepto que el formato deja fuera del cargue (ZARZAL: 500-1000, las
  // deducciones): sus filas se leen pero quedan como «no suma», visibles y rescatables. Es del
  // FORMATO: viaja con el patrón y con el perfil del cliente.
  codigosExcluidos: z.array(z.object({
    desde: z.number().int().min(0),
    hasta: z.number().int().min(0),
  })).max(20).optional(),
  // ===== Nómina: «AGRUPAR POR» del Consolidado de ESTE cargue (11/Oct/2026) =====
  // Código del concepto, nombre del concepto o cuenta contable del cliente (`nomina/agrupar-por.ts`).
  // Lo responde el analista en cada carga; es del CARGUE, no del formato, así que nunca se guarda en
  // el perfil ni en el patrón. Al promover queda en `modulo_dato_encabezado.agrupar_por`.
  agruparPor: z.enum(OPCIONES_AGRUPAR_POR).optional(),

  // ===== El VALOR como FÓRMULA de varias columnas (28/Sep/2026) =====
  // SAP Business One no trae el ingreso neto en una columna: es «Total sin Descuento» + los tres
  // «Total Fletes». Cuando viene, la columna del rol de valor queda en 0 y el valor de cada fila
  // es la Σ con signo de estas columnas (`valor-formula.ts`). Es parte del FORMATO: se guarda en
  // el patrón y en el perfil del cliente, y se traslada a otros archivos por rótulo.
  valorFormula: z.array(z.object({
    columna: z.number().int().min(1),
    signo: z.enum(["+", "-"]),
  })).optional(),
  // Firma normalizada de lo que el usuario confirmó que EXCLUYE el IVA (Ingresos): el rótulo de
  // la columna del valor, o los de la fórmula unidos con « + » (`valor-sin-impuestos.ts`). Se
  // guarda la firma y no un booleano para que una confirmación no valide en silencio otro mapeo.
  valorSinImpuestosConfirmado: z.string().max(400).optional(),
  // Nómina: el archivo es el asiento contable (débitos y créditos que se cancelan) y el administrador
  // confirmó que el cliente no tiene otro reporte (`archivo-apto.ts`). Es del FORMATO: viaja con él.
  asientoConfirmado: z.literal(true).optional(),
  // ===== La cuenta del cliente DENTRO del código del clasificador (4/Oct/2026) =====
  // Activos fijos: los ERP pegan la cuenta al grupo del activo («AF152805», «01-1528-05»). Esto es
  // cuántos caracteres sobran al inicio antes de la cuenta; el administrador lo declara en el
  // patrón del aplicativo porque es una marca del FORMATO, así que viaja con el patrón y con el
  // perfil del cliente. Sin él se lee la cuenta desde el primer carácter (`cuenta-clasificador.ts`).
  prefijoClasificador: z.number().int().min(1).max(20).optional(),
  // Qué trae ESTE archivo (Activos fijos): costo y depreciación, solo costo o solo depreciación.
  // Lo declara el analista en cada carga (`confirmarContenidoActivosEnCarga`); es del cargue, no del
  // formato, así que nunca se guarda en el perfil ni en el patrón. Con «depreciacion» el valor de
  // cada fila va a la columna de depreciación y no cuenta como costo (`activos/contenido-archivo.ts`).
  contenidoActivos: z.enum(CONTENIDOS_ACTIVOS).optional(),
});
export type SpecModulo = z.infer<typeof SpecModuloSchema>;

/**
 * Extracción DIRECTA (PDF / no tabular): filas ya normalizadas por la IA, cada una un
 * objeto rol→valor. El transform las valida/deriva igual que las tabulares.
 */
export const ExtraccionDirectaModuloSchema = z.object({
  filas: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
});
export type ExtraccionDirectaModulo = z.infer<typeof ExtraccionDirectaModuloSchema>;

/** Spec vacío coherente con un descriptor (todas las columnas en 0 = sin mapear). */
export function specVacio(hoja: string, roles: string[]): SpecModulo {
  return {
    hoja,
    filaEncabezado: 1,
    primeraFilaDatos: 2,
    columnas: Object.fromEntries(roles.map((r) => [r, 0])),
  };
}
