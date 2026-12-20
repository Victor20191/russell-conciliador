// Memoria de carga de MÓDULOS (Inventarios, Cartera, CxP, Ingresos, Activos Fijos,
// Nómina): lógica PURA (sin BD ni React) para administrar el perfil de formato que el
// motor genérico guarda por (cliente, módulo, huella) en `perfiles_carga_modulo`.
//
// Es el equivalente, para módulos, de `src/lib/balance/extraccion/perfil.ts`: aquí vive
// lo que la pantalla Configuración › Perfiles de carga necesita para MOSTRAR y EDITAR un
// `SpecModulo` guardado sin conocer los detalles de cada módulo — la forma la dicta el
// descriptor (`descriptores.ts`), igual que en el wizard de carga y en el transform.
import type { DescriptorModulo } from "./descriptores";
import type { SpecModulo } from "./extraccion/esquema";
export { MODOS_SUBTOTALES, descripcionModoSubtotales, type ModoSubtotales } from "./subtotales";
import { descripcionModoSubtotales, marcaFilasDelPatron } from "./subtotales";
import { esTipoFormatoCartera, faltantesTipoFormato, nivelDeTipoFormato } from "./cartera/tipo-formato";
import { sanearValorFormula, textoValorFormula, tieneValorFormula, validarValorFormula } from "./extraccion/valor-formula";
import { esContenidoArchivo, esSignoNotasCredito, esSignoVentas, exigeSignoNotasCredito, exigeSignoVentas } from "./ingresos/contenido-archivo";
import { LecturaEstructuradaSchema } from "./extraccion/lectura-estructurada";
import { sanearRangosCodigos, textoRangosCodigos } from "./nomina/codigos-deduccion";
import { esAgruparPor } from "./nomina/agrupar-por";

/** Modo EFECTIVO del clasificador de un spec (resuelve el legado `arrastrarClasificador`). */
export type ModoClasificador = NonNullable<SpecModulo["clasificadorModo"]>;

export const MODOS_CLASIFICADOR: readonly ModoClasificador[] = ["columna", "arrastrar", "seccion", "global"];

export function modoClasificadorDe(spec: Pick<SpecModulo, "clasificadorModo" | "arrastrarClasificador">): ModoClasificador {
  return spec.clasificadorModo ?? (spec.arrastrarClasificador ? "arrastrar" : "columna");
}

/** Letra Excel (A, B, …, AA) de un índice de columna 1-based; 0 o inválido → «—». */
export function letraColumnaModulo(numero: number): string {
  if (!Number.isInteger(numero) || numero <= 0) return "—";
  let restante = numero;
  let etiqueta = "";
  while (restante > 0) {
    const modulo = (restante - 1) % 26;
    etiqueta = String.fromCharCode(65 + modulo) + etiqueta;
    restante = Math.floor((restante - 1) / 26);
  }
  return etiqueta;
}

/**
 * Traduce las claves de un mapa rol→columna por el `aliasLegado` del descriptor. Permite
 * renombrar un rol sin invalidar los perfiles ya guardados por huella: el mapeo del cliente
 * sobrevive al cambio. El nombre NUEVO manda si ambos vienen.
 */
export function aplicarAliasLegado(
  descriptor: DescriptorModulo,
  columnas: Record<string, number>,
): Record<string, number> {
  const alias = descriptor.aliasLegado;
  if (!alias) return columnas;
  const salida: Record<string, number> = { ...columnas };
  for (const [viejo, nuevo] of Object.entries(alias)) {
    const valor = columnas[viejo];
    if (!Number.isInteger(valor) || (valor as number) <= 0) continue;
    const yaTieneNuevo = Number.isInteger(columnas[nuevo]) && (columnas[nuevo] as number) > 0;
    if (!yaTieneNuevo) salida[nuevo] = valor as number;
  }
  return salida;
}

/** Familias declaradas por el descriptor, saneadas: columna ≥ 1, etiqueta con texto, sin
 *  columnas repetidas dentro de la misma familia, ordenadas por columna. */
function normalizarFamilias(
  descriptor: DescriptorModulo,
  familias: SpecModulo["familias"],
): SpecModulo["familias"] | undefined {
  const declaradas = descriptor.familiasDinamicas?.map((f) => f.nombre) ?? [];
  if (declaradas.length === 0 || !familias) return undefined;
  const salida: NonNullable<SpecModulo["familias"]> = {};
  for (const nombre of declaradas) {
    const columnas = familias[nombre];
    if (!Array.isArray(columnas)) continue;
    const vistas = new Set<number>();
    const limpias = columnas
      .filter((c) => Number.isInteger(c.columna) && c.columna >= 1 && typeof c.etiqueta === "string" && c.etiqueta.trim() !== "")
      .map((c) => ({ columna: c.columna, etiqueta: c.etiqueta.trim().slice(0, 80), ...(c.clase ? { clase: c.clase } : {}), ...(c.resta ? { resta: true } : {}) }))
      .filter((c) => (vistas.has(c.columna) ? false : (vistas.add(c.columna), true)))
      .sort((a, b) => a.columna - b.columna);
    if (limpias.length) salida[nombre] = limpias;
  }
  return Object.keys(salida).length > 0 ? salida : undefined;
}

/**
 * Normaliza un spec contra su descriptor para dejarlo APLICABLE de forma determinista:
 *  - conserva únicamente los roles del descriptor (los desconocidos se descartan) y
 *    completa con 0 los que falten;
 *  - índices no enteros o negativos → 0 (= la columna no existe);
 *  - `hoja` sin espacios sobrantes;
 *  - el modo del clasificador queda explícito en `clasificadorModo` (el legado
 *    `arrastrarClasificador` se resuelve y se retira);
 *  - `seccionColumnaVaciaRol` solo tiene sentido en modo «seccion»;
 *  - `subtotales` solo se conserva cuando difiere del predeterminado («auto»), así los
 *    perfiles antiguos siguen siendo equivalentes;
 *  - la normalización reutilizable retira `subtotalesFila`, la TRM de cierre y la fecha de
 *    corte; solo la variante del archivo actual conserva esos datos del cargue.
 * No valida: para eso está `validarSpecModulo`.
 */
function normalizarSpecModuloInterno(
  descriptor: DescriptorModulo,
  spec: SpecModulo,
  conservarCoordenadaArchivo: boolean,
): SpecModulo {
  // Un rol renombrado no debe dejar huérfano el perfil guardado del cliente: antes de
  // descartar lo desconocido, se traduce por el mapa de alias del descriptor.
  const origen = aplicarAliasLegado(descriptor, spec.columnas);
  const columnas: Record<string, number> = {};
  for (const rol of descriptor.columnas) {
    const valor = origen[rol.nombre];
    columnas[rol.nombre] = Number.isInteger(valor) && (valor as number) > 0 ? (valor as number) : 0;
  }
  const modo = modoClasificadorDe(spec);
  const normalizado: SpecModulo = {
    hoja: spec.hoja.trim(),
    filaEncabezado: Number.isInteger(spec.filaEncabezado) ? spec.filaEncabezado : 0,
    primeraFilaDatos: Number.isInteger(spec.primeraFilaDatos) ? spec.primeraFilaDatos : 0,
    columnas,
    clasificadorModo: modo,
  };
  if (descriptor.codigo === "INV" && spec.lecturaEstructurada) {
    // Conservar incluso una estructura inválida para que validarSpecModulo la rechace;
    // eliminarla aquí convertiría una lectura fallida en un mapa tabular aparentemente válido.
    normalizado.lecturaEstructurada = structuredClone(spec.lecturaEstructurada);
  }
  if (modo === "seccion") {
    const rol = spec.seccionColumnaVaciaRol?.trim();
    if (rol) normalizado.seccionColumnaVaciaRol = rol;
    const senales = spec.seccionSenal?.filter((s, i, todas) => todas.indexOf(s) === i);
    if (senales?.length) normalizado.seccionSenal = senales;
    const rolLleno = spec.seccionColumnaLlenaRol?.trim();
    if (rolLleno) normalizado.seccionColumnaLlenaRol = rolLleno;
  }
  // Los campos siguientes existen para los módulos que los necesitan. Cada uno se conserva
  // SOLO si el descriptor declara la capacidad de la que depende: así un perfil viejo, uno
  // copiado de otro módulo o uno manipulado no introduce comportamiento donde el motor no
  // lo espera, y los módulos que no los usan normalizan exactamente igual que antes.
  if (descriptor.familiasDinamicas?.length) {
    const familias = normalizarFamilias(descriptor, spec.familias);
    if (familias) normalizado.familias = familias;
    if (spec.edadesModo) normalizado.edadesModo = spec.edadesModo;
  }
  if (descriptor.arrastrables?.length) {
    if (spec.terceroModo) normalizado.terceroModo = spec.terceroModo;
    const arrastrar = (spec.arrastrarRoles ?? []).filter((rol) => descriptor.arrastrables!.includes(rol));
    if (arrastrar.length) normalizado.arrastrarRoles = [...new Set(arrastrar)];
  }
  // El NIVEL de la fila y el ORIGEN de la cartera solo significan algo donde la
  // conciliación es por tercero con detalle (Cartera, CxP).
  if (descriptor.crucePorTercero.detalleTercero) {
    if (spec.nivel) normalizado.nivel = spec.nivel;
    // El tipo de formato declarado manda sobre el nivel: son la misma decisión.
    if (esTipoFormatoCartera(spec.tipoFormato)) {
      normalizado.tipoFormato = spec.tipoFormato;
      normalizado.nivel = nivelDeTipoFormato(spec.tipoFormato);
    }
    if (spec.origenCartera) normalizado.origenCartera = spec.origenCartera;
    if (spec.invertirSigno === true) normalizado.invertirSigno = true;
    if (spec.filaTercero?.texto.trim()) normalizado.filaTercero = { ...spec.filaTercero, texto: spec.filaTercero.texto.trim() };
    if (spec.monedaArchivo && spec.monedaArchivo !== "COP") normalizado.monedaArchivo = spec.monedaArchivo;
    if (conservarCoordenadaArchivo) {
      if (spec.trmCierre != null && spec.trmCierre > 0) normalizado.trmCierre = spec.trmCierre;
      if (spec.fechaCorte) normalizado.fechaCorte = spec.fechaCorte;
    }
  }
  // Qué trae ESTE archivo (Ingresos: facturas / notas crédito): es del cargue, nunca del perfil.
  if (descriptor.confirmarContenidoEnCarga && conservarCoordenadaArchivo && esContenidoArchivo(spec.contenidoArchivo)) {
    normalizado.contenidoArchivo = spec.contenidoArchivo;
    // Y el signo declarado de sus notas crédito, también del cargue.
    if (exigeSignoNotasCredito(spec.contenidoArchivo) && esSignoNotasCredito(spec.signoNotasCredito)) {
      normalizado.signoNotasCredito = spec.signoNotasCredito;
    }
    // Y el de sus ventas (19/Oct/2026).
    if (exigeSignoVentas(spec.contenidoArchivo) && esSignoVentas(spec.signoVentas)) {
      normalizado.signoVentas = spec.signoVentas;
    }
  }
  // Nómina: por qué dimensión se agrupa el Consolidado de ESTE cargue. Es del cargue, nunca del perfil.
  if (descriptor.consolidado && conservarCoordenadaArchivo && esAgruparPor(spec.agruparPor)) {
    normalizado.agruparPor = spec.agruparPor;
  }
  // Nómina: qué códigos son deducciones (NOMINAI 500–799). Es del FORMATO: vale en el patrón y en
  // el perfil del cliente.
  if (descriptor.nomina) {
    const rangos = sanearRangosCodigos(spec.codigosDeduccion);
    if (rangos) normalizado.codigosDeduccion = rangos;
    // Y qué códigos no se cargan (ZARZAL: 500-1000). También del formato.
    const excluidos = sanearRangosCodigos(spec.codigosExcluidos);
    if (excluidos) normalizado.codigosExcluidos = excluidos;
  }
  // El rango de meses del cargue de nómina es de ESTE archivo (el perfil es del formato).
  if (descriptor.nomina?.periodoPorFila && conservarCoordenadaArchivo) {
    if (spec.periodoDesde && /^\d{4}-\d{2}$/.test(spec.periodoDesde)) normalizado.periodoDesde = spec.periodoDesde;
    if (spec.periodoHasta && /^\d{4}-\d{2}$/.test(spec.periodoHasta)) normalizado.periodoHasta = spec.periodoHasta;
  }
  if (spec.subtotales === "rotulo" || spec.subtotales === "nunca") normalizado.subtotales = spec.subtotales;
  if (spec.subtotales === "manual") {
    normalizado.subtotales = "manual";
    const columna = spec.subtotalesColumna;
    normalizado.subtotalesColumna = Number.isInteger(columna) && (columna as number) > 0 ? (columna as number) : 0;
    const texto = spec.subtotalesTexto?.trim();
    if (texto) normalizado.subtotalesTexto = texto;
    if (conservarCoordenadaArchivo) {
      const fila = spec.subtotalesFila;
      if (Number.isInteger(fila) && (fila as number) > 0) normalizado.subtotalesFila = fila;
    }
  } else if (conservarCoordenadaArchivo) {
    // Coordenada del total que el usuario ubicó en ESTE archivo con otro modo de detección
    // (cargue con patrón de Inventarios): columna y fila van juntas y nunca llegan al perfil.
    const columna = spec.subtotalesColumna;
    const fila = spec.subtotalesFila;
    if (Number.isInteger(columna) && (columna as number) > 0 && Number.isInteger(fila) && (fila as number) > 0) {
      normalizado.subtotalesColumna = columna;
      normalizado.subtotalesFila = fila;
      const texto = spec.subtotalesTexto?.trim();
      if (texto) normalizado.subtotalesTexto = texto;
    }
  }
  // El pie de página marcado en la carga es de ESTE archivo: el reutilizable no lo lleva.
  if (conservarCoordenadaArchivo) {
    const columnaPie = spec.pieColumna;
    const textoPie = spec.pieTexto?.trim();
    if (Number.isInteger(columnaPie) && (columnaPie as number) > 0 && textoPie) {
      normalizado.pieColumna = columnaPie;
      normalizado.pieTexto = textoPie;
    }
  }
  // La columna con el importe de las filas de total: del formato, en cualquier modo que detecte
  // totales («nunca» no tiene filas de total).
  const importeTotales = spec.subtotalesImporteColumna;
  if (spec.subtotales !== "nunca" && Number.isInteger(importeTotales) && (importeTotales as number) > 0) {
    normalizado.subtotalesImporteColumna = importeTotales;
  }
  // La marcadora del patrón que el cargue conservó aparte de la celda del total. En el spec del
  // archivo sigue aparte; en el reutilizable vuelve a ser lo que era en el patrón: modo «manual»
  // con su columna y su rótulo (la celda del total es de ESTE archivo y no se guarda).
  if (spec.subtotalesMarcaColumna != null && spec.subtotales !== "nunca") {
    const marca = marcaFilasDelPatron(spec);
    if (marca && conservarCoordenadaArchivo) {
      normalizado.subtotalesMarcaColumna = marca.columna;
      normalizado.subtotalesMarcaTexto = marca.texto;
    } else if (marca) {
      normalizado.subtotales = "manual";
      normalizado.subtotalesColumna = marca.columna;
      normalizado.subtotalesTexto = marca.texto;
    }
  }
  // El valor como FÓRMULA y la confirmación «excluye el IVA» son del FORMATO, no del cargue:
  // valen en el perfil del cliente y en el patrón, y se trasladan a otros archivos por rótulo.
  // Con fórmula, la columna del rol de valor no se lee: queda en 0.
  const formula = sanearValorFormula(spec.valorFormula);
  if (formula) {
    normalizado.valorFormula = formula;
    normalizado.columnas[descriptor.valor] = 0;
  }
  if (descriptor.confirmarValorSinImpuestos) {
    const firma = spec.valorSinImpuestosConfirmado?.trim();
    if (firma) normalizado.valorSinImpuestosConfirmado = firma.slice(0, 400);
  }
  if (descriptor.nomina && spec.asientoConfirmado) normalizado.asientoConfirmado = true;
  // Cuántos caracteres sobran antes de la cuenta dentro del clasificador («AF152805» → 2): es del
  // FORMATO, así que vale en el patrón del aplicativo y en el perfil del cliente.
  if (descriptor.cuentaDesdeClasificador) {
    const prefijo = spec.prefijoClasificador;
    if (Number.isInteger(prefijo) && (prefijo as number) >= 1 && (prefijo as number) <= 20) {
      normalizado.prefijoClasificador = prefijo;
    }
  }
  return normalizado;
}

/** Normalización reutilizable: retira toda coordenada ligada a un archivo concreto. */
export function normalizarSpecModulo(descriptor: DescriptorModulo, spec: SpecModulo): SpecModulo {
  return normalizarSpecModuloInterno(descriptor, spec, false);
}

/** Normalización del archivo actual: conserva la fila exacta ya ubicada por el usuario. */
export function normalizarSpecModuloArchivo(descriptor: DescriptorModulo, spec: SpecModulo): SpecModulo {
  return normalizarSpecModuloInterno(descriptor, spec, true);
}

/**
 * Valida un spec YA normalizado contra el descriptor. Devuelve el primer mensaje de
 * error legible o `null` si el perfil se puede guardar y aplicar.
 */
/** ¿El spec trae alguna de las columnas de las que se DERIVA el valor (Nómina: devengo/deducción, débito/crédito)? */
export function valorAlternoMapeado(descriptor: DescriptorModulo, spec: Pick<SpecModulo, "columnas">): boolean {
  return (descriptor.valorAlterno ?? []).some((rol) => (spec.columnas[rol] ?? 0) >= 1);
}

/**
 * ¿Un rol OBLIGATORIO del descriptor se puede dejar sin mapear en este spec? Dos casos, y solo
 * dos: el clasificador en modo global (todo el archivo es un único grupo, p. ej. un inventario
 * globalizado) y el rol de valor cuando el archivo trae sus alternos (SIESA y Novasoft separan
 * devengos y deducciones; las interfaces contables traen débito y crédito, y `valor-nomina.ts`
 * deriva de ahí el valor de la fila). Es la MISMA regla en la validación del spec, en el aviso
 * del asistente y en la coincidencia del patrón.
 */
export function rolRequeridoExento(
  descriptor: DescriptorModulo,
  spec: SpecModulo,
  rol: string,
): boolean {
  if (descriptor.codigo === "INV" && spec.lecturaEstructurada) {
    const reglas = spec.lecturaEstructurada;
    if (reglas.campos.some((c) => c.rol === rol)) return true;
    if (rol === "tipo" && reglas.seccion) return true;
    if (rol === "valorTotal" && reglas.campos.some((c) => c.rol === "cantidad") && reglas.campos.some((c) => c.rol === "valorUnitario")) return true;
  }
  if (rol === descriptor.clasificador && modoClasificadorDe(spec) === "global") return true;
  // El valor también puede venir como FÓRMULA de varias columnas (SAP: neto + fletes).
  return rol === descriptor.valor && (valorAlternoMapeado(descriptor, spec) || tieneValorFormula(spec));
}

/**
 * ¿El módulo admite «un único clasificador para todo el archivo» (modo global)? Nómina no: su
 * clasificador es el código del concepto (o el concepto), y un solo grupo juntaría sueldos, horas
 * extras y deducciones en un renglón del Consolidado. Es la regla de la pantalla y del servidor.
 */
export function admiteClasificadorUnico(descriptor: Pick<DescriptorModulo, "nomina">): boolean {
  return !descriptor.nomina;
}

export const MENSAJE_SIN_CLASIFICADOR_UNICO =
  "En Nómina el clasificador es el código del concepto (o el concepto): no puede ser único para todo el archivo.";

export function validarSpecModulo(descriptor: DescriptorModulo, spec: SpecModulo): string | null {
  if (spec.lecturaEstructurada) {
    if (descriptor.codigo !== "INV") return "La lectura de registros mezclados solo está habilitada para inventarios.";
    const parseado = LecturaEstructuradaSchema.safeParse(spec.lecturaEstructurada);
    if (!parseado.success) return `Revisa las reglas de lectura: ${parseado.error.issues[0]?.message ?? "estructura no válida"}`;
  }
  if (modoClasificadorDe(spec) === "global" && !admiteClasificadorUnico(descriptor)) return MENSAJE_SIN_CLASIFICADOR_UNICO;
  if (spec.hoja.trim().length === 0) return "Indica el nombre exacto de la hoja del archivo.";
  if (spec.hoja.trim().length > 120) return "El nombre de la hoja es demasiado largo (máx. 120 caracteres).";
  if (!Number.isInteger(spec.filaEncabezado) || spec.filaEncabezado < 1) {
    return "La fila del encabezado debe ser un número positivo.";
  }
  if (!Number.isInteger(spec.primeraFilaDatos) || spec.primeraFilaDatos <= spec.filaEncabezado) {
    return "La primera fila de datos debe ir después de la fila de encabezado.";
  }
  for (const rol of descriptor.columnas) {
    const valor = spec.columnas[rol.nombre] ?? 0;
    if (!Number.isInteger(valor) || valor < 0) {
      return "Las columnas deben usar índices positivos; usa 0 únicamente para indicar que una columna no existe.";
    }
    if (rol.requerido && valor < 1 && !rolRequeridoExento(descriptor, spec, rol.nombre)) {
      return `Falta la columna obligatoria «${rol.etiqueta}».`;
    }
  }
  const errorFormula = validarValorFormula(spec, letraColumnaModulo);
  if (errorFormula) return errorFormula;
  if (spec.subtotales === "manual") {
    const columna = spec.subtotalesColumna ?? 0;
    if (!Number.isInteger(columna) || columna < 1) {
      return "Indica la columna del archivo que marca las filas de subtotal.";
    }
    if ((spec.subtotalesTexto?.length ?? 0) > 80) {
      return "El texto que marca las filas de subtotal es demasiado largo (máx. 80 caracteres).";
    }
  }
  // Renglón de título: se reconoce por la negrita sola (`seccionSenal: ["negrita"]`, sin columna) o
  // además por una columna mapeada que venga vacía en él (`senal-seccion.ts`).
  const soloNegrita = !spec.seccionColumnaVaciaRol?.trim() && (spec.seccionSenal ?? []).includes("negrita");
  if (modoClasificadorDe(spec) === "seccion" && !spec.lecturaEstructurada?.seccion && !soloNegrita) {
    const rolSenal = spec.seccionColumnaVaciaRol ?? "";
    const definicion = descriptor.columnas.find((rc) => rc.nombre === rolSenal);
    if (!definicion || rolSenal === descriptor.clasificador) {
      return "Indica cómo se reconoce el renglón de título: por la negrita, o porque viene vacía una columna que en los renglones de abajo siempre trae dato (no la del agrupador).";
    }
    const colSenal = spec.columnas[rolSenal] ?? 0;
    if (colSenal < 1) {
      return `La columna «${definicion.etiqueta}» que identifica el renglón de título está sin mapear.`;
    }
    if (colSenal === (spec.columnas[descriptor.clasificador] ?? 0)) {
      return `La columna «${definicion.etiqueta}» no puede ser la misma del agrupador: en el renglón de título nunca vendría vacía.`;
    }
  }
  const errorFamilias = validarFamiliasSpec(descriptor, spec);
  if (errorFamilias) return errorFamilias;
  if (descriptor.crucePorTercero.detalleTercero) {
    const [faltaFormato] = faltantesTipoFormato(spec);
    if (faltaFormato) return faltaFormato;
  }
  return null;
}

/** Las columnas de una familia no pueden pisar un rol ya mapeado ni repetirse entre sí. */
function validarFamiliasSpec(descriptor: DescriptorModulo, spec: SpecModulo): string | null {
  const declaradas = descriptor.familiasDinamicas ?? [];
  if (declaradas.length === 0) return null;
  const deRoles = new Map<number, string>();
  for (const rol of descriptor.columnas) {
    const col = spec.columnas[rol.nombre] ?? 0;
    if (col >= 1) deRoles.set(col, rol.etiqueta);
  }
  const usadas = new Map<number, string>();
  for (const familia of declaradas) {
    for (const columna of spec.familias?.[familia.nombre] ?? []) {
      const choqueRol = deRoles.get(columna.columna);
      if (choqueRol) {
        return `La columna «${columna.etiqueta}» de ${familia.etiqueta.toLowerCase()} ya está asignada a «${choqueRol}»; una columna no puede cumplir dos papeles.`;
      }
      const choqueFamilia = usadas.get(columna.columna);
      if (choqueFamilia) {
        return `La columna «${columna.etiqueta}» de ${familia.etiqueta.toLowerCase()} está repetida (ya figura como «${choqueFamilia}»).`;
      }
      usadas.set(columna.columna, columna.etiqueta);
    }
  }
  return null;
}

/** ¿Los dos specs son equivalentes tras normalizarlos? (para no registrar ediciones vacías). */
export function mismoSpecModuloNormalizado(descriptor: DescriptorModulo, a: SpecModulo, b: SpecModulo): boolean {
  return JSON.stringify(normalizarSpecModulo(descriptor, a)) === JSON.stringify(normalizarSpecModulo(descriptor, b));
}

/**
 * Letra Excel de una columna del spec en el archivo: las columnas del spec cuentan desde la primera
 * columna de la hoja con datos, y `columnaInicial` son las vacías que la preceden
 * (`GridHoja.columnaInicial`; un .xls que empieza en la B trae 1).
 */
export function letraEnArchivo(columnaInicial: number): (numero: number) => string {
  return (numero) => letraColumnaModulo(numero > 0 ? numero + columnaInicial : numero);
}

/**
 * Resumen legible de las columnas mapeadas («tipo de inventario B · referencia A · valor
 * total F»), en el orden de declaración del descriptor. Las columnas en 0 no aparecen. Con
 * `columnaInicial`, las letras son las del archivo, las mismas que muestra el editor.
 */
export function resumenColumnasModulo(descriptor: DescriptorModulo, spec: SpecModulo, columnaInicial = 0): string {
  const letra = letraEnArchivo(columnaInicial);
  const modo = modoClasificadorDe(spec);
  const partes: string[] = [];
  for (const rol of descriptor.columnas) {
    if (rol.nombre === descriptor.clasificador && modo === "global") {
      partes.push(`${rol.etiqueta.toLowerCase()} global`);
      continue;
    }
    if (rol.nombre === descriptor.valor && tieneValorFormula(spec)) {
      partes.push(`${rol.etiqueta.toLowerCase()} = ${textoValorFormula(spec.valorFormula, letra)}`);
      continue;
    }
    const numero = spec.columnas[rol.nombre] ?? 0;
    if (numero > 0) partes.push(`${rol.etiqueta.toLowerCase()} ${letra(numero)}`);
  }
  // Las familias no se enumeran columna a columna (pueden ser nueve): se resumen por su
  // rango y su cantidad, que es lo que el administrador necesita reconocer de un vistazo.
  for (const familia of descriptor.familiasDinamicas ?? []) {
    const columnas = spec.familias?.[familia.nombre] ?? [];
    if (columnas.length === 0) continue;
    const primera = letra(columnas[0].columna);
    const ultima = letra(columnas[columnas.length - 1].columna);
    const rango = columnas.length === 1 ? primera : `${primera}–${ultima}`;
    partes.push(`${familia.etiqueta.toLowerCase()} ${rango} (${columnas.length})`);
  }
  if (descriptor.nomina && spec.codigosDeduccion?.length) partes.push(`deducciones: códigos ${textoRangosCodigos(spec.codigosDeduccion)}`);
  if (descriptor.nomina && spec.codigosExcluidos?.length) partes.push(`no se cargan: códigos ${textoRangosCodigos(spec.codigosExcluidos)}`);
  return partes.join(" · ");
}

/**
 * Descripción del ajuste de totales del archivo para la UI. En el modo «manual» el modo por
 * sí solo no dice nada útil: hay que ver qué columna marca las filas y con qué texto. Con
 * `columnaInicial`, las letras son las del archivo (ver `resumenColumnasModulo`).
 */
export function descripcionSubtotalesModulo(
  spec: Pick<SpecModulo, "subtotales" | "subtotalesColumna" | "subtotalesTexto" | "subtotalesImporteColumna">,
  columnaInicial = 0,
): string {
  const letra = letraEnArchivo(columnaInicial);
  const modo = spec.subtotales ?? "auto";
  const importe = (spec.subtotalesImporteColumna ?? 0) > 0 && modo !== "nunca"
    ? ` · su importe en la columna ${letra(spec.subtotalesImporteColumna ?? 0)}`
    : "";
  if (modo !== "manual") return descripcionModoSubtotales(modo) + importe;
  const columna = spec.subtotalesColumna ?? 0;
  const donde = columna > 0 ? `la columna ${letra(columna)}` : "una columna sin definir";
  const texto = spec.subtotalesTexto?.trim();
  return `Manual: los marca ${donde} ${texto ? `cuando contiene «${texto}»` : "cuando trae algún valor"}${importe}`;
}

/** Descripción del modo del clasificador para la UI, con la etiqueta del rol clasificador. */
export function descripcionModoClasificador(modo: ModoClasificador, etiquetaClasificador: string): string {
  const etiqueta = etiquetaClasificador.toLowerCase();
  switch (modo) {
    case "arrastrar":
      return `Agrupado en su columna: el ${etiqueta} aparece una vez por bloque y las filas de abajo lo heredan`;
    case "seccion":
      return `En un renglón de título encima de los renglones que agrupa: cada renglón toma su ${etiqueta} del título`;
    case "global":
      return `Sin columna: todo el archivo se carga como un único ${etiqueta} global`;
    default:
      return `En su propia columna, con valor en cada fila`;
  }
}
