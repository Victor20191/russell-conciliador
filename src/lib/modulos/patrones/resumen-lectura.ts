// Qué lee una versión de patrón, en palabras y con los rótulos del archivo — puro, sin BD.
//
// «v4» no dice nada a quien carga: con varias versiones del mismo aplicativo hay que saber cuál es
// cuál («ingreso neto = Subtotal − Dcto. Prods. − Dcto. Cial.», «cada fila es un documento»). Las
// frases salen del mapeo de la versión y de los rótulos de su encabezado, nunca de los datos de un
// cargue. Lo que el archivo TRAE (facturas, costo…) no está en el mapeo: va aparte, en
// `contenido-version.ts`.
import { INFO_TIPO_FORMATO, tipoFormatoCartera } from "../cartera/tipo-formato";
import type { DescriptorModulo } from "../descriptores";
import type { SpecModulo } from "../extraccion/esquema";
import { textoValorFormula, tieneValorFormula } from "../extraccion/valor-formula";
import { textoRangosCodigos } from "../nomina/codigos-deduccion";
import { letraEnArchivo, modoClasificadorDe } from "../perfil-modulo";

const MAX_ROTULO = 40;

type Lectura = {
  /** Columna del rol en el spec; 0 = no se lee. */
  columna: (rol: string) => number;
  /** Rótulo de una columna («Subtotal»), o «columna J» si el archivo no se lo pone o trae una cifra. */
  rotulo: (columna: number) => string;
  /** Etiqueta del rol en el descriptor. */
  etiqueta: (rol: string) => string;
};

function lecturaDe(descriptor: DescriptorModulo, spec: SpecModulo, encabezado: readonly unknown[], columnaInicial: number): Lectura {
  const letra = letraEnArchivo(columnaInicial);
  return {
    columna: (rol) => spec.columnas[rol] ?? 0,
    rotulo: (columna) => {
      const texto = String(encabezado[columna - 1] ?? "").replace(/\s+/g, " ").trim();
      if (!/\p{L}/u.test(texto)) return `columna ${letra(columna)}`;
      return texto.length > MAX_ROTULO ? `${texto.slice(0, MAX_ROTULO - 1).trimEnd()}…` : texto;
    },
    etiqueta: (rol) => descriptor.columnas.find((c) => c.nombre === rol)?.etiqueta ?? rol,
  };
}

/** Un rótulo dentro de una frase: «Subtotal» entre comillas, o «la columna J» sin ellas. */
function citado(l: Lectura, columna: number): string {
  const rotulo = l.rotulo(columna);
  return rotulo.startsWith("columna ") ? `la ${rotulo}` : `«${rotulo}»`;
}

/** «Costo de adquisición = Costo histórico», o `null` si el rol no se lee. */
function igual(l: Lectura, rol: string): string | null {
  const columna = l.columna(rol);
  return columna >= 1 ? `${l.etiqueta(rol)} = ${l.rotulo(columna)}` : null;
}

/** El valor de la fila: su fórmula o su columna. */
function valor(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): string | null {
  if (!tieneValorFormula(spec)) return igual(l, descriptor.valor);
  return `${l.etiqueta(descriptor.valor)} = ${textoValorFormula(spec.valorFormula, l.rotulo)}`;
}

/** Cómo viene el clasificador (tipo de inventario, concepto, cuenta…). */
function clasificador(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura, nombre: string, unico: string): string | null {
  const columna = l.columna(descriptor.clasificador);
  switch (modoClasificadorDe(spec)) {
    case "global":
      return unico;
    case "seccion":
      return `${nombre} en un renglón de título, encima de los que agrupa`;
    case "arrastrar":
      return columna >= 1 ? `${nombre} en ${citado(l, columna)}, una vez por bloque` : `${nombre} una vez por bloque`;
    default:
      return columna >= 1 ? `${nombre} en ${citado(l, columna)}` : null;
  }
}

type Frases = (string | null)[];

function frasesIngresos(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  return [
    valor(descriptor, spec, l),
    clasificador(descriptor, spec, l, "Concepto", "Un único concepto para todo el archivo"),
  ];
}

function frasesActivos(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  return [
    valor(descriptor, spec, l),
    igual(l, "depreciacion") ?? "Sin columna de depreciación",
    ...["adiciones", "mejoras", "valorizacion", "deterioro"].map((rol) => igual(l, rol)),
    clasificador(descriptor, spec, l, "Grupo de activo", "Un único grupo para todo el archivo"),
    spec.prefijoClasificador
      ? `La cuenta va dentro del grupo, después de ${spec.prefijoClasificador === 1 ? "un carácter" : `${spec.prefijoClasificador} caracteres`}`
      : null,
  ];
}

const UN_TIPO_INVENTARIO = "Un único tipo de inventario para todo el archivo";

function frasesInventarios(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  const reglas = spec.lecturaEstructurada;
  if (reglas) {
    const roles = new Set(reglas.campos.map((c) => c.rol));
    return [
      roles.has("valorTotal") ? null : "Valor total = cantidad × valor unitario",
      reglas.campos.some((c) => c.fuente.selector.tipo !== "completa") ? "Varios datos en una misma celda" : null,
      reglas.campos.some((c) => c.fuente.desplazamientoFila > 0) ? "Cada producto ocupa varias filas" : null,
      reglas.seccion
        ? "Tipo de inventario en un renglón de título"
        : roles.has("tipo") ? null : clasificador(descriptor, spec, l, "Tipo de inventario", UN_TIPO_INVENTARIO),
    ];
  }
  const calculado = l.columna("cantidad") >= 1 && l.columna("valorUnitario") >= 1
    ? `Valor total = ${l.rotulo(l.columna("cantidad"))} × ${l.rotulo(l.columna("valorUnitario"))}`
    : null;
  return [
    valor(descriptor, spec, l) ?? calculado,
    clasificador(descriptor, spec, l, "Tipo de inventario", UN_TIPO_INVENTARIO),
  ];
}

function frasesCartera(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  const rangos = spec.familias?.edades ?? [];
  const limpio = (texto: string) => texto.replace(/\s+/g, " ").trim();
  const edades = rangos.length > 1
    ? `${rangos.length} rangos de vencimiento, de «${limpio(rangos[0].etiqueta)}» a «${limpio(rangos[rangos.length - 1].etiqueta)}»`
    : rangos.length === 1
      ? `Un rango de vencimiento: «${limpio(rangos[0].etiqueta)}»`
      : spec.edadesModo === "largo" && l.columna("edadEtiqueta") >= 1
        ? `El rango de vencimiento viene en ${citado(l, l.columna("edadEtiqueta"))}`
        : null;
  const tercero = spec.filaTercero
    ? `El tercero va en una fila «${spec.filaTercero.texto.trim()}» y lo suyo debajo`
    : spec.terceroModo === "cabecera"
      ? "El tercero va en una fila de título y lo suyo debajo"
      : null;
  return [
    INFO_TIPO_FORMATO[tipoFormatoCartera(spec).tipo].fila,
    valor(descriptor, spec, l) ?? (rangos.length > 0 ? "Saldo = suma de los rangos de vencimiento" : null),
    edades,
    tercero,
    clasificador(descriptor, spec, l, "Cuenta contable", "Un único clasificador para todo el archivo"),
    spec.invertirSigno ? "La deuda viene en negativo" : null,
    spec.monedaArchivo && spec.monedaArchivo !== "COP" ? `Importes en ${spec.monedaArchivo}` : null,
  ];
}

function frasesNomina(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  const par = (a: string, b: string): string | null => {
    const partes = [a, b].flatMap((rol) => igual(l, rol) ?? []);
    return partes.length === 2 ? `${partes[0]} y ${partes[1].charAt(0).toLowerCase()}${partes[1].slice(1)}` : partes[0] ?? null;
  };
  const periodo = ["periodo", "mes", "periodoDesde", "fecha"].find((rol) => l.columna(rol) >= 1);
  const codigo = l.columna("codigo");
  const concepto = l.columna("concepto");
  const conNombre = concepto >= 1 && concepto !== codigo ? ` y su nombre en ${citado(l, concepto)}` : "";
  return [
    // Un «Valor» puede convivir con la deducción aparte (MOTO ZONE): se dicen los dos.
    valor(descriptor, spec, l),
    par("devengo", "deduccion"),
    par("debito", "credito"),
    spec.codigosDeduccion?.length ? `Deducciones por código: ${textoRangosCodigos(spec.codigosDeduccion)}` : null,
    spec.codigosExcluidos?.length ? `No se cargan los códigos ${textoRangosCodigos(spec.codigosExcluidos)}` : null,
    l.columna("tipo") >= 1 ? `Devengo o deducción según ${citado(l, l.columna("tipo"))}` : null,
    modoClasificadorDe(spec) === "seccion"
      ? clasificador(descriptor, spec, l, "Concepto", "")
      : codigo >= 1
        ? `Código del concepto en ${citado(l, codigo)}${conNombre}`
        : concepto >= 1 ? `Concepto en ${citado(l, concepto)}, sin código` : null,
    l.columna("cuenta") >= 1 ? `Trae la cuenta contable en ${citado(l, l.columna("cuenta"))}` : null,
    l.columna("agrupador") >= 1 ? `Centro de costo en ${citado(l, l.columna("agrupador"))}` : null,
    periodo ? `Período de cada fila en ${citado(l, l.columna(periodo))}` : "Sin período por fila",
  ];
}

function frases(descriptor: DescriptorModulo, spec: SpecModulo, l: Lectura): Frases {
  if (descriptor.crucePorTercero.detalleTercero) return frasesCartera(descriptor, spec, l);
  if (descriptor.nomina) return frasesNomina(descriptor, spec, l);
  if (descriptor.codigo === "AFI") return frasesActivos(descriptor, spec, l);
  if (descriptor.codigo === "INV") return frasesInventarios(descriptor, spec, l);
  return frasesIngresos(descriptor, spec, l);
}

/**
 * Lo que distingue a una versión, en frases cortas y en orden de importancia. `encabezado` son los
 * rótulos de la versión (1:1 con las columnas del spec) y `columnaInicial`, las columnas vacías con
 * que empieza la hoja: solo hace falta para nombrar por su letra una columna sin rótulo.
 */
export function resumenLecturaVersion(
  descriptor: DescriptorModulo,
  spec: SpecModulo,
  encabezado: readonly unknown[],
  columnaInicial = 0,
): string[] {
  return frases(descriptor, spec, lecturaDe(descriptor, spec, encabezado, columnaInicial)).filter((f): f is string => !!f);
}
