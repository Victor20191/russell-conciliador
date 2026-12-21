// Controles de una declaración de ICA leída (PROMPT §6.4 con los cambios del DISENO) — puro, sin BD.
//
// Tres grupos:
//   - Rechazos: el archivo no se guarda (soporte de pago, otro documento, NIT de otro contribuyente).
//   - Impiden confirmar (nivel «bloquea»): la declaración queda «por confirmar» hasta resolverlos.
//   - Avisos (nivel «informativa»): se muestran, no impiden nada.
// El control de la suma es la respuesta al riesgo que planteó el usuario: que el sistema deje por
// fuera un renglón que sí era de autorretención. Nunca se descartan renglones en silencio.
// Los que llevan `releer` son los que una lectura mejor podría corregir: con ellos (o con un
// rechazo) se relee con el modelo capaz.

import { dvNit, nitCoincide, nucleoNit } from "@/lib/nit";
import {
  CAMPO_RETEICA_ICA,
  CAMPOS_DINERO_ICA,
  CAMPOS_DINERO_PEDIDOS_ICA,
  CAMPOS_QUE_RESTAN_ICA,
  CAMPOS_QUE_SUMAN_ICA,
  CLAVES_CAMPOS_REVISION_ICA,
  definicionCampoIca,
  etiquetaCortaCampoIca,
  numeroCampoIca,
  pideReteicaIca,
  type ClasificacionIca,
  type ClaveCampoRevisionIca,
} from "./campos";
import { type CampoLeidoIca, type ClaseDeclaracionIca, type ClaseMunicipioIca, type DeclaracionLeidaIca, type LecturaIca } from "./lectura";
import { departamentoCanonico, distanciaEdicion, esMesFinalValido, etiquetaMesFinal, nombreMes, nombresCasiIguales, normalizarTextoMunicipio, type PeriodicidadIca } from "./municipios";
import { formatoPesosIca } from "./numeros";
import { normalizarRotuloIca } from "./rotulos";
import { periodoDistintoEnArchivo, resolverPeriodoIca, type PeriodoIca } from "./periodo";
import { nombreSancionIca, sancionesSinTipoIca } from "./sanciones";

/** Los formularios redondean a miles. */
export const TOLERANCIA_SUMA_ICA = 1000;

export const MENSAJE_SOPORTE_PAGO = "Es un soporte de pago. Por ahora solo se cargan declaraciones.";
export const MENSAJE_SUMA_NO_CUADRA =
  "La suma de los campos no da el total a pagar: revisa si falta un renglón de autorretención o si el total está en otro renglón.";
export const MENSAJE_TOTAL_VARIOS = "El total a pagar está en varios renglones: deja uno y pasa los demás a «No se usa».";
export const MENSAJE_SOLO_RETEICA = "La autorretención es 0: esta declaración solo trae ReteICA.";

/** La clase en el aviso: «El formulario es de solo autorretención». */
const CLASE_EN_FRASE: Record<ClaseDeclaracionIca, string> = {
  auto: "de solo autorretención",
  rete_auto: "de retención y autorretención",
  ica: "una declaración de ICA",
};

/** El aviso de una clase distinta a la del municipio; null si coinciden o falta alguna. */
export function mensajeClaseIca(delFormulario: ClaseDeclaracionIca | null, elegida: ClaseMunicipioIca | null | undefined): string | null {
  if (!delFormulario || !elegida || delFormulario === elegida) return null;
  return `El formulario es ${CLASE_EN_FRASE[delFormulario]}; en Municipios ICA el municipio es ${CLASE_EN_FRASE[elegida]}. Si se leyó mal, corrige la clase.`;
}

export type NivelControlIca = "bloquea" | "informativa";

export type ControlIca = {
  clave: string;
  nivel: NivelControlIca;
  mensaje: string;
  /** Una lectura mejor podría corregirlo: motiva releer con el modelo capaz. */
  releer?: boolean;
};

export type SumaIca = { esperado: number; total: number; diferencia: number; cuadra: boolean };

export type ContextoControlesIca = {
  nitCliente: string;
  /** La razón social del cliente: si es la del documento, un NIT mal leído avisa en vez de rechazar. */
  nombreCliente: string;
  /** El municipio que eligió el usuario. */
  municipio: { nombre: string; departamento: string };
  /** Año y mes del corte del cargue. */
  anio: number;
  mesCorte: number;
  periodicidadElegida: PeriodicidadIca;
  /** La clase del municipio en Municipios ICA; null o ausente si no está definida. */
  claseElegida?: ClaseMunicipioIca | null;
  nombreArchivo: string;
  /** Campos declarados «No viene en el formulario». */
  ausentes?: readonly ClaveCampoRevisionIca[];
  /** Vencimiento del Excel para el período (ISO); undefined si no se consultó, null si no hay. */
  vencimientoCalendario?: string | null;
  /** Otras declaraciones no descartadas del mismo municipio, año y período. */
  otrasDelPeriodo?: readonly { numero: string | null; establecimiento: string | null }[];
  /** Hoy en Colombia (AAAA-MM-DD): una presentación posterior no deja confirmar. Sin él no se compara. */
  hoy?: string;
};

export type EvaluacionIca = {
  /** Motivo del rechazo; con él el archivo no se guarda. */
  rechazo: string | null;
  /** La declaración del municipio elegido dentro del archivo. */
  indice: number | null;
  declaracion: DeclaracionLeidaIca | null;
  periodo: PeriodoIca;
  controles: ControlIca[];
  suma: SumaIca | null;
};

// ---------------------------------------------------------------------------------------------
// Municipio
// ---------------------------------------------------------------------------------------------

const PALABRAS_SIN_PESO = new Set([
  "DE", "DEL", "LA", "LAS", "LOS", "EL", "Y", "DC", "DTCH", "DISTRITO", "DISTRITAL", "MUNICIPIO", "MUNICIPAL", "ALCALDIA",
  "SECRETARIA", "HACIENDA", "TURISTICO", "CULTURAL", "ESPECIAL", "PORTUARIO", "CAPITAL", "INDUSTRIAL",
]);

function palabrasConPeso(textoMunicipio: string): string[] {
  return normalizarTextoMunicipio(textoMunicipio)
    .split(" ")
    .filter((p) => p.length > 1 && !PALABRAS_SIN_PESO.has(p));
}

/**
 * ¿La entidad que expide la declaración es el municipio elegido? Se compara contra el nombre del
 * catálogo: todas sus palabras con peso, o al menos la más larga («Distrito de Cartagena» es
 * «Cartagena de Indias»; «Alcaldía de Cúcuta» es «San José de Cúcuta»). La dirección del
 * declarante nunca se compara.
 */
export function entidadCoincide(entidad: string | null | undefined, nombreMunicipio: string): boolean {
  const ent = new Set(normalizarTextoMunicipio(entidad).split(" "));
  const peso = palabrasConPeso(nombreMunicipio);
  if (peso.length === 0) return false;
  if (peso.every((p) => ent.has(p))) return true;
  const larga = [...peso].sort((a, b) => b.length - a.length)[0]!;
  return larga.length >= 5 && ent.has(larga);
}

/** ¿Dos declaraciones del mismo archivo son copias de la misma (contribuyente, municipio, banco)? */
function esCopia(a: DeclaracionLeidaIca, b: DeclaracionLeidaIca): boolean {
  const igual = (x: string | null, y: string | null) => normalizarTextoMunicipio(x) === normalizarTextoMunicipio(y);
  return igual(a.entidad, b.entidad) && igual(a.numero, b.numero) && igual(a.establecimiento, b.establecimiento) && igual(a.periodoImpreso, b.periodoImpreso);
}

/**
 * La declaración del municipio elegido: la primera cuya entidad coincide o, si ninguna, la primera
 * (y el control del municipio no deja confirmarla). Las demás que no son copias se avisan.
 */
export function elegirDeclaracionIca(lectura: LecturaIca, nombreMunicipio: string): { indice: number; avisos: ControlIca[] } | null {
  const decl = lectura.declaraciones;
  if (decl.length === 0) return null;
  const coincide = decl.findIndex((d) => entidadCoincide(d.entidad, nombreMunicipio));
  const indice = coincide >= 0 ? coincide : 0;
  const elegida = decl[indice]!;
  const avisos: ControlIca[] = [];
  decl.forEach((d, i) => {
    if (i === indice || esCopia(d, elegida)) return;
    const mismoMunicipio = normalizarTextoMunicipio(d.entidad) === normalizarTextoMunicipio(elegida.entidad);
    const cual = [d.entidad, d.establecimiento, d.periodoImpreso, d.numero && `N.º ${d.numero}`].filter(Boolean).join(" · ") || `la declaración ${i + 1}`;
    avisos.push({
      clave: `otra_declaracion_${i + 1}`,
      nivel: "informativa",
      mensaje: mismoMunicipio
        ? `El archivo trae otra declaración (${cual}): solo se cargó una. Súbela en un archivo aparte.`
        : `El archivo trae también la declaración de ${cual}: para cargarla, agrega este mismo archivo en ese municipio.`,
    });
  });
  return { indice, avisos };
}

// ---------------------------------------------------------------------------------------------
// Suma y doble conteo
// ---------------------------------------------------------------------------------------------

const valorDe = (c: CampoLeidoIca) => c.valor ?? 0;

function filasDe(campos: readonly CampoLeidoIca[], clave: ClasificacionIca): CampoLeidoIca[] {
  return campos.filter((c) => c.campo === clave);
}

const sumaFilas = (filas: readonly CampoLeidoIca[]) => filas.reduce((s, c) => s + valorDe(c), 0);
const red = (n: number) => Math.round(n * 100) / 100;

/**
 * Lo que suma menos lo que resta: 5 + 6.1 + 6.2 + 6.3 + 7 − 8 − 9 + 10 + 11 + 12 + otros que suman −
 * otros que restan. Lo que resta se toma en valor absoluto (algunos formularios lo imprimen negativo).
 * El saldo a favor (14) no entra.
 */
function sumaMenosRestaIca(campos: readonly CampoLeidoIca[]): number {
  const suma = CAMPOS_QUE_SUMAN_ICA.reduce((s, k) => s + sumaFilas(filasDe(campos, k)), 0);
  const resta = CAMPOS_QUE_RESTAN_ICA.reduce((s, k) => s + filasDe(campos, k).reduce((r, c) => r + Math.abs(valorDe(c)), 0), 0);
  return red(suma - resta);
}

/**
 * Total esperado = lo que suma menos lo que resta (`sumaMenosRestaIca`). Si da negativo, el total
 * correcto es 0 y la diferencia es el saldo a favor (14). null si el total a pagar no tiene exactamente un renglón.
 */
export function sumaDeclaracionIca(campos: readonly CampoLeidoIca[]): SumaIca | null {
  const total = filasDe(campos, "total_a_pagar");
  if (total.length !== 1 || total[0]!.valor == null) return null;
  const esperado = red(Math.max(0, sumaMenosRestaIca(campos)));
  const valorTotal = total[0]!.valor;
  const diferencia = red(valorTotal - esperado);
  return { esperado, total: valorTotal, diferencia, cuadra: Math.abs(diferencia) <= TOLERANCIA_SUMA_ICA };
}

/**
 * El saldo a favor (14), si algún renglón lo alimenta, debe ser lo que resta por encima de lo que suma.
 * El aviso cuando no lo es; null si cuadra o si no hay saldo a favor.
 */
export function mensajeSaldoAFavorIca(campos: readonly CampoLeidoIca[]): string | null {
  const filas = filasDe(campos, "saldo_a_favor");
  const leido = red(filas.reduce((s, c) => s + Math.abs(valorDe(c)), 0));
  if (leido === 0) return null;
  const esperado = red(Math.max(0, -sumaMenosRestaIca(campos)));
  if (Math.abs(leido - esperado) <= TOLERANCIA_SUMA_ICA) return null;
  const n = etiquetaCortaCampoIca("saldo_a_favor");
  return esperado === 0
    ? `El saldo a favor (${n}) es ${formatoPesosIca(leido)}, pero lo que resta no supera lo que suma: revisa si va en otro campo o si falta un renglón que resta.`
    : `El saldo a favor (${n}) es ${formatoPesosIca(leido)}; lo que resta menos lo que suma da ${formatoPesosIca(esperado)}: revisa la clasificación.`;
}

const nombreRenglon = (c: CampoLeidoIca) => (c.renglon ? `renglón ${c.renglon}` : `«${c.rotulo}»`) + (c.columna ? ` (${c.columna})` : "");

/** Tolerancia para decir que dos importes son el mismo: 1.000, o el 1 % en importes pequeños. */
const tolerancia = (v: number) => Math.min(TOLERANCIA_SUMA_ICA, Math.abs(v) * 0.01);

const MAX_FILAS_COMBINAR = 16;

/**
 * Posible doble conteo: un renglón que es igual a la suma de los otros del mismo campo (Cúcuta 17 y
 * 20; Piedecuesta columna E frente al 11), o a la suma de dos o más renglones que también suman al
 * total (Barranquilla 21 = 17 + 19 + 20; Apartadó 23 y Palmira 24, que incluyen la autorretención).
 * En la base solo se mira el mismo campo.
 */
export function dobleConteoIca(campos: readonly CampoLeidoIca[]): ControlIca[] {
  const conValor = campos.filter((c) => c.campo && c.valor != null && c.valor !== 0);
  const vistos = new Set<string>();
  const avisos: ControlIca[] = [];
  const avisar = (r: CampoLeidoIca, otras: CampoLeidoIca[]) => {
    const llave = [r, ...otras].map((c) => c.orden).sort((a, b) => a - b).join(",");
    if (vistos.has(llave)) return;
    vistos.add(llave);
    avisos.push({
      clave: `doble_conteo_${r.orden}`,
      nivel: "informativa",
      mensaje: `Posible doble conteo: el ${nombreRenglon(r)}, ${formatoPesosIca(valorDe(r))}, es igual a ${otras.map(nombreRenglon).join(" + ")}. Si es un total, pásalo a «No se usa».`,
    });
  };

  for (const r of conValor) {
    const campo = r.campo!;
    const suma = (CAMPOS_QUE_SUMAN_ICA as readonly string[]).includes(campo);
    if (!suma && campo !== "base") continue;
    const tol = tolerancia(valorDe(r));
    if (tol < 1) continue;
    const mismos = conValor.filter((o) => o !== r && o.campo === campo);
    if (mismos.length > 0 && Math.abs(sumaFilas(mismos) - valorDe(r)) <= tol) {
      avisar(r, mismos);
      continue;
    }
    if (!suma) continue;
    const otros = conValor.filter((o) => o !== r && (CAMPOS_QUE_SUMAN_ICA as readonly string[]).includes(o.campo!));
    if (otros.length < 2 || otros.length > MAX_FILAS_COMBINAR) continue;
    let encontrado: CampoLeidoIca[] | null = null;
    for (let mascara = 1; mascara < 1 << otros.length && !encontrado; mascara++) {
      const sub = otros.filter((_, i) => mascara & (1 << i));
      if (sub.length < 2) continue;
      if (Math.abs(sumaFilas(sub) - valorDe(r)) <= tol) encontrado = sub;
    }
    if (encontrado) avisar(r, encontrado);
  }
  return avisos;
}

// ---------------------------------------------------------------------------------------------
// Qué explica la diferencia de la suma
// ---------------------------------------------------------------------------------------------

const igualesIca = (a: number, b: number) => Math.abs(a - b) <= TOLERANCIA_SUMA_ICA;

/** «19, 20 y 21». */
const enumerar = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}` : (xs[0] ?? ""));

/** «El renglón 21 (VALOR)» o «Los renglones 19, 20, 21 y 22 (VALOR)». */
function renglonesEnFrase(filas: readonly CampoLeidoIca[]): string {
  if (filas.length === 1) return `El ${nombreRenglon(filas[0]!)}`;
  const columnas = new Set(filas.map((c) => c.columna ?? ""));
  if (filas.every((c) => c.renglon) && columnas.size === 1) {
    const columna = [...columnas][0];
    return `Los renglones ${enumerar(filas.map((c) => c.renglon!))}${columna ? ` (${columna})` : ""}`;
  }
  const texto = enumerar(filas.map(nombreRenglon));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * ¿Parece una retención de ICA practicada a terceros? Por el rótulo: habla de retención y no es
 * autorretención, ni un total, ni lo que le practicaron al declarante; y no es la base ni la tarifa.
 */
export function pareceRetencionATercerosIca(c: Pick<CampoLeidoIca, "rotulo" | "columna">): boolean {
  const rotulo = normalizarRotuloIca(c.rotulo);
  const columna = normalizarTextoMunicipio(c.columna);
  if (!/RETEN|RETE ?ICA/.test(rotulo)) return false;
  if (/AUTO ?R?RETEN|\bTOTAL|FAVOR|LE PRACTICARON|LE HAN PRACTICADO|DESCONTAB|RETENEDOR/.test(rotulo)) return false;
  return !/\bBASE\b|TARIFA/.test(rotulo) && !/\bBASE\b|TARIFA/.test(columna);
}

/**
 * Cuando la suma no cuadra, una pista de por qué en los dos casos típicos de los formularios de
 * retención y autorretención:
 * - la diferencia es justo la autorretención: un renglón que suma (casi siempre el que quedó como
 *   ReteICA) es un total que ya la incluye (Apartadó 23);
 * - el total pasa al esperado en lo mismo que suman renglones de retención a terceros que quedaron en
 *   «No se usa» o sin campo (Apartadó 19 a 22).
 * null si la diferencia no encaja con ninguno.
 */
export function pistaSumaIca(campos: readonly CampoLeidoIca[], suma: SumaIca): string | null {
  if (suma.cuadra) return null;
  const auto = sumaFilas(filasDe(campos, "autorretencion_ica"));
  const deMas = red(suma.esperado - suma.total);
  if (auto > 0 && deMas > 0 && igualesIca(deMas, auto)) {
    const sospechoso = campos
      .filter((c) => c.campo && c.campo !== "autorretencion_ica" && (CAMPOS_QUE_SUMAN_ICA as readonly string[]).includes(c.campo) && valorDe(c) >= auto - TOLERANCIA_SUMA_ICA)
      .sort((a, b) => valorDe(b) - valorDe(a))[0];
    const inicio = `La diferencia es justo la autorretención (${formatoPesosIca(auto)}): parece contada dos veces.`;
    return sospechoso
      ? `${inicio} El ${nombreRenglon(sospechoso)}, ${formatoPesosIca(valorDe(sospechoso))}, en «${definicionCampoIca(sospechoso.campo!).nombre}», puede ser un total que ya la incluye: si es así, pásalo a «No se usa» y clasifica su detalle.`
      : `${inicio} Revisa si algún renglón que suma es un total que ya la incluye.`;
  }

  const falta = red(suma.total - suma.esperado);
  if (falta <= 0) return null;
  const candidatos = campos.filter((c) => (c.campo == null || c.campo === "no_se_usa") && c.valor != null && pareceRetencionATercerosIca(c));
  if (candidatos.length === 0) return null;
  let elegidos: CampoLeidoIca[] | null = igualesIca(sumaFilas(candidatos), falta) ? candidatos : null;
  const conValor = candidatos.filter((c) => valorDe(c) !== 0);
  if (!elegidos && conValor.length <= MAX_FILAS_COMBINAR) {
    for (let mascara = 1; mascara < 1 << conValor.length && !elegidos; mascara++) {
      const sub = conValor.filter((_, i) => mascara & (1 << i));
      if (igualesIca(sumaFilas(sub), falta)) elegidos = sub;
    }
  }
  if (!elegidos) return null;
  const uno = elegidos.length === 1;
  return `${renglonesEnFrase(elegidos)} ${uno ? "es" : "suman"} la diferencia (${formatoPesosIca(falta)}): si ${uno ? "es una retención practicada" : "son retenciones practicadas"} a terceros, ${uno ? "clasifícalo" : "clasifícalos"} como «Retenciones practicadas a terceros (ReteICA)».`;
}

// ---------------------------------------------------------------------------------------------
// Rechazos y controles
// ---------------------------------------------------------------------------------------------

/** Motivo de rechazo de la lectura (sin la declaración elegida: tipo de documento). */
function rechazoDelDocumento(lectura: LecturaIca): string | null {
  if (lectura.tipoDocumento === "soporte_pago") return MENSAJE_SOPORTE_PAGO;
  if (lectura.tipoDocumento === "otro") {
    const que = lectura.descripcionDocumento ? ` (parece ${lectura.descripcionDocumento.replace(/[.\s]+$/, "")})` : "";
    return `No es una declaración de ICA${que}. Por ahora solo se cargan declaraciones.`;
  }
  if (lectura.declaraciones.length === 0) return "No se encontró ninguna declaración de ICA en el archivo.";
  return null;
}

const etiquetaPeriodoCorta = (mesFinal: number, periodicidad: PeriodicidadIca | null) =>
  periodicidad ? etiquetaMesFinal(periodicidad, mesFinal) : nombreMes(mesFinal);

/** Los campos con importe: los de dinero (4 a 14) y las auxiliares que suman o restan. */
const CAMPOS_CON_IMPORTE: ReadonlySet<string> = new Set<string>([...CAMPOS_DINERO_ICA, ...CAMPOS_QUE_SUMAN_ICA, ...CAMPOS_QUE_RESTAN_ICA]);

/**
 * Lo que dice el control de las sanciones con valor sin tipo: cuál falta y qué hacer. El tipo lo elige
 * quien revisa en cada declaración, aunque el formulario lo marque (ver `sanciones.ts`).
 */
export function mensajeSancionesSinTipoIca(faltan: ReturnType<typeof sancionesSinTipoIca>): string | null {
  if (faltan.length === 0) return null;
  const partes = faltan.map((s) =>
    s.falta === "cual"
      ? `La ${nombreSancionIca(s.campo)} es «Otra»: escribe cuál.`
      : `La ${nombreSancionIca(s.campo)} es de $ ${formatoPesosIca(s.valor)}: elige de qué es (extemporaneidad, corrección, inexactitud, por no declarar u otra).`,
  );
  return partes.join(" ");
}

/**
 * La DV impresa cuando no es la del cliente; null si coincide, no se imprimió o no se puede comparar.
 * En 0 sin serlo es una casilla sin diligenciar (Armenia y Manizales imprimen «Dv 0»): no dice nada del
 * contribuyente, que se identifica por el núcleo del NIT. Con otro dígito sí hay un error.
 */
export function dvDistintaIca(dv: string | null, nitCliente: string): { esperada: number; sinDiligenciar: boolean } | null {
  const esperada = dv ? dvNit(nucleoNit(nitCliente)) : null;
  if (esperada == null || Number(dv) === esperada) return null;
  return { esperada, sinDiligenciar: Number(dv) === 0 };
}

/** ¿Se leyó un NIT (no una cadena corta o basura) que no es el del cliente? */
const nitNoEsDelCliente = (nit: string | null, nitCliente: string): nit is string =>
  nit != null && nucleoNit(nit).length >= 5 && !nitCoincide(nit, nitCliente);

/** La razón social sin la forma jurídica, y la forma aparte («EJEMPLO S.A.S.» → EJEMPLO, SAS). */
function partesRazonSocial(nombre: string): { base: string; forma: string | null } {
  const texto = normalizarTextoMunicipio(nombre);
  const formas: [RegExp, string][] = [
    [/ S ?A ?S( BIC)?$/, "SAS"],
    [/ S ?A( E ?S ?P)?$/, "SA"],
    [/ (LTDA|LIMITADA)$/, "LTDA"],
  ];
  for (const [patron, forma] of formas) if (patron.test(texto)) return { base: texto.replace(patron, ""), forma };
  return { base: texto, forma: null };
}

/**
 * ¿La razón social del documento es la del cliente? Igual o con una letra de diferencia, sin contar la
 * forma jurídica si falta en una; si las dos la traen, tiene que ser la misma. Muchos formularios
 * imprimen el nombre comercial, así que un «no» no dice que sea de otro: solo el NIT identifica.
 */
export function razonSocialDelClienteIca(leida: string | null, nombreCliente: string): boolean {
  const a = partesRazonSocial(leida ?? "");
  const b = partesRazonSocial(nombreCliente);
  return nombresCasiIguales(a.base, b.base) && (a.forma == null || b.forma == null || a.forma === b.forma);
}

/** El rechazo por el NIT; si se parece al del cliente, dice que puede ser la calidad del documento. */
function rechazoPorNit(nit: string, nitCliente: string): string {
  const leido = nucleoNit(nit);
  const esperado = nucleoNit(nitCliente);
  const parecido = leido.length === esperado.length && distanciaEdicion(leido, esperado) <= 2;
  return `El NIT del declarante (${nit}) no es el del cliente (${esperado}).${parecido ? " Se parecen: si la declaración es del cliente, puede que no se lea bien; súbela con mejor calidad (el PDF original o una imagen más grande)." : ""}`;
}

/**
 * Los controles de UNA declaración frente al cargue (sin los rechazos del archivo). Los usa la
 * lectura (al importar) y «Revisar» (con lo que el usuario cambió).
 */
export function controlesDeclaracionIca(d: DeclaracionLeidaIca, periodo: PeriodoIca, ctx: ContextoControlesIca): { controles: ControlIca[]; suma: SumaIca | null } {
  const controles: ControlIca[] = [];
  const ausentes = new Set<string>(ctx.ausentes ?? []);
  const bloquea = (clave: string, mensaje: string, releer = false) => controles.push({ clave, nivel: "bloquea", mensaje, ...(releer ? { releer } : {}) });
  const avisa = (clave: string, mensaje: string, releer = false) => controles.push({ clave, nivel: "informativa", mensaje, ...(releer ? { releer } : {}) });

  // Municipio: la entidad que expide, nunca la dirección.
  if (!d.entidad) {
    avisa("municipio_desconocido", `El documento no deja ver qué municipio lo expide: revisa que sea de ${ctx.municipio.nombre}.`);
  } else if (!entidadCoincide(d.entidad, ctx.municipio.nombre)) {
    bloquea("municipio", `El documento es de ${d.entidad}, no de ${ctx.municipio.nombre}. Pásalo al municipio correcto o descártalo.`);
  } else {
    const leido = departamentoCanonico(d.departamento);
    const elegido = departamentoCanonico(ctx.municipio.departamento);
    if (leido && elegido && leido.nombre !== elegido.nombre) {
      avisa("departamento", `El documento dice ${leido.nombre}; el municipio elegido es de ${elegido.nombre}.`);
    }
  }

  // NIT: solo el núcleo (el de otro contribuyente ya se rechazó, salvo que la razón social sea la del
  // cliente). Una DV distinta avisa; en 0, no.
  if (!d.nit) {
    avisa("nit_ilegible", "No se pudo leer el NIT del declarante: revisa que la declaración sea del cliente.", true);
  } else if (nitNoEsDelCliente(d.nit, ctx.nitCliente)) {
    const esperado = nucleoNit(ctx.nitCliente);
    avisa(
      "nit_distinto",
      razonSocialDelClienteIca(d.razonSocial, ctx.nombreCliente)
        ? `El NIT se leyó ${d.nit} y el del cliente es ${esperado}, pero la razón social es la del cliente. Puede que el documento no se lea bien: comprueba en el original el NIT y los valores.`
        : `El NIT se leyó ${d.nit} y el del cliente es ${esperado}: comprueba en el original que la declaración sea del cliente.`,
      true,
    );
  } else {
    const dv = dvDistintaIca(d.dv, ctx.nitCliente);
    if (dv && !dv.sinDiligenciar) avisa("dv", `La DV impresa (${d.dv}) no es la del cliente (${dv.esperada}).`);
  }

  // Año y período.
  if (d.anio == null) bloquea("anio", "No se pudo leer el año gravable.", true);
  else if (d.anio !== ctx.anio) bloquea("anio", `La declaración es del año ${d.anio}; el cargue es de ${ctx.anio}.`);
  if (periodo.mesFinal == null) {
    bloquea("periodo", "No se sabe el período: escríbelo en «Revisar».", true);
  } else {
    if (periodo.origen === "archivo") avisa("periodo_archivo", "El período se tomó del nombre del archivo: compruébalo.");
    const periodicidadLeida = periodo.periodicidad ?? ctx.periodicidadElegida;
    const delNombre = periodoDistintoEnArchivo(ctx.nombreArchivo, { ...periodo, periodicidad: periodicidadLeida });
    if (delNombre) {
      avisa(
        "periodo_nombre",
        `El nombre del archivo dice ${etiquetaPeriodoCorta(delNombre.mesFinal, delNombre.periodicidad)} y el formulario se leyó como ${etiquetaPeriodoCorta(periodo.mesFinal, periodicidadLeida)}: compruébalo en el original.`,
      );
    }
    if (periodo.periodicidad && !esMesFinalValido(periodo.periodicidad, periodo.mesFinal)) {
      bloquea("periodo", `${nombreMes(periodo.mesFinal).replace(/^./, (c) => c.toUpperCase())} no cierra un período ${periodo.periodicidad.toLowerCase()}: corrige el período en «Revisar».`);
    }
    if (periodo.periodicidad && periodo.periodicidad !== ctx.periodicidadElegida) {
      avisa("periodicidad", `El formulario es ${periodo.periodicidad.toLowerCase()}; para este municipio se eligió ${ctx.periodicidadElegida.toLowerCase()}.`);
    }
    if ((d.anio ?? ctx.anio) === ctx.anio && periodo.mesFinal > ctx.mesCorte) {
      avisa("periodo_posterior", `El período (${etiquetaPeriodoCorta(periodo.mesFinal, periodo.periodicidad ?? ctx.periodicidadElegida)}) es posterior al corte del cargue (${nombreMes(ctx.mesCorte)}).`);
    }
  }

  // Clase: la del formulario frente a la del municipio en Municipios ICA.
  const claseDistinta = mensajeClaseIca(d.clase, ctx.claseElegida);
  if (claseDistinta) avisa("clase", claseDistinta);

  // La autorretención: falta si ningún renglón la alimenta; en 0 es válida.
  const auto = filasDe(d.campos, "autorretencion_ica");
  if (auto.length === 0) {
    if (!ausentes.has("autorretencion_ica")) bloquea("campo_2", `Falta el campo ${etiquetaCortaCampoIca("autorretencion_ica")} (autorretención): ningún renglón lo alimenta.`, true);
  } else if (sumaFilas(auto) === 0) {
    avisa("solo_reteica", MENSAJE_SOLO_RETEICA);
  }

  // El total a pagar: exactamente un renglón.
  const total = filasDe(d.campos, "total_a_pagar");
  if (total.length === 0) {
    if (!ausentes.has("total_a_pagar")) bloquea("campo_8", `Falta el campo ${etiquetaCortaCampoIca("total_a_pagar")} (total a pagar): ningún renglón lo alimenta.`, true);
  } else if (total.length > 1) {
    bloquea("campo_8_varios", MENSAJE_TOTAL_VARIOS, true);
  }

  // Los demás campos de dinero que se piden (y, en retención y autorretención, la ReteICA a terceros):
  // con valor o declarados «No viene en el formulario».
  const pedidos = CLAVES_CAMPOS_REVISION_ICA.filter((k) => (k === CAMPO_RETEICA_ICA ? pideReteicaIca(d.clase) : (CAMPOS_DINERO_PEDIDOS_ICA as readonly string[]).includes(k)));
  const faltan = pedidos.filter(
    (k) => k !== "autorretencion_ica" && k !== "total_a_pagar" && !ausentes.has(k) && filasDe(d.campos, k).length === 0,
  );
  if (faltan.length > 0) {
    const numeros = faltan.map((k) => etiquetaCortaCampoIca(k));
    const lista = numeros.length > 1 ? `${numeros.slice(0, -1).join(", ")} y ${numeros.at(-1)}` : numeros[0];
    bloquea(
      "campos_faltantes",
      `${faltan.length === 1 ? "Falta el campo" : "Faltan los campos"} ${lista}: escribe su valor o márcalo${faltan.length === 1 ? "" : "s"} «No viene en el formulario».`,
    );
  }

  // Renglones con valor sin clasificar.
  const sinCampo = d.campos.filter((c) => c.campo == null && c.valor != null && c.valor !== 0);
  if (sinCampo.length > 0) {
    bloquea(
      "sin_clasificar",
      sinCampo.length === 1
        ? `El ${nombreRenglon(sinCampo[0]!)} tiene valor y no tiene campo: clasifícalo (también puede ser «No se usa»).`
        : `${sinCampo.length} renglones con valor no tienen campo: clasifícalos (también pueden ser «No se usa»).`,
    );
  }

  // Un importe que no se pudo convertir en un renglón de dinero: no se puede sumar.
  const ilegibles = d.campos.filter((c) => c.campo != null && CAMPOS_CON_IMPORTE.has(c.campo) && c.valor == null && c.valorTexto.trim() !== "");
  if (ilegibles.length > 0) {
    bloquea(
      "valor_ilegible",
      ilegibles.length === 1
        ? `El valor del ${nombreRenglon(ilegibles[0]!)} («${ilegibles[0]!.valorTexto}») no es un importe: corrígelo.`
        : `${ilegibles.length} renglones tienen un valor que no es un importe: corrígelos.`,
      true,
    );
  }

  // Cada sanción con valor (10 y 11) lleva su tipo: lo elige quien revisa.
  const sinTipo = mensajeSancionesSinTipoIca(sancionesSinTipoIca(d.campos, d.tiposSancion));
  if (sinTipo) bloquea("sancion_tipo", sinTipo);

  // Suma, total en 0 y doble conteo.
  const suma = auto.length > 0 ? sumaDeclaracionIca(d.campos) : null;
  if (suma && !suma.cuadra) {
    const pista = pistaSumaIca(d.campos, suma);
    avisa("suma", `${MENSAJE_SUMA_NO_CUADRA} Esperado ${formatoPesosIca(suma.esperado)}; total leído ${formatoPesosIca(suma.total)}.${pista ? ` ${pista}` : ""}`, true);
  }
  const saldo = mensajeSaldoAFavorIca(d.campos);
  if (auto.length > 0 && saldo) avisa("saldo_a_favor", saldo);
  if (total.length === 1 && valorDe(total[0]!) === 0 && sumaFilas(auto) > 0) {
    avisa("total_cero", "El total a pagar está en 0 y la autorretención no: revisa si el valor a pagar está en otro renglón.");
  }
  controles.push(...dobleConteoIca(d.campos));

  // Presentación, borrador y opción de uso.
  if (d.borrador) avisa("borrador", `Tiene señales de borrador${d.senalesBorrador ? `: ${d.senalesBorrador}` : ""}.`);
  else if (d.presentada !== true) avisa("sin_constancia", "No se ve constancia de presentación (sello, radicado o firma electrónica con fecha).");
  if (d.opcionUso === "solo_pago") avisa("solo_pago", "Está marcada la opción «solo pago»: puede no ser una declaración.");

  // Fechas que no se pudieron convertir: quedan vacías. Sin fecha de presentación, se recuerda
  // escribirla a mano: «Oportunidad» la necesita para decir si se presentó a tiempo. El aviso sigue
  // aunque el campo esté marcado «No viene en el formulario»: solo se va al escribirla.
  if (d.fechaPresentacion && !d.fechaPresentacion.iso) {
    avisa("fecha_presentacion", `La fecha de presentación «${d.fechaPresentacion.texto}» no se pudo convertir: escríbela en «Revisar».`);
  } else if (!d.fechaPresentacion?.iso) {
    avisa(
      "sin_fecha_presentacion",
      `El formulario no trae la fecha de presentación (${numeroCampoIca("fecha_presentacion")}): escríbela a mano, del sello, el radicado o el soporte de pago. Sin ella, «Oportunidad» no puede decir si se presentó a tiempo.`,
    );
  }
  // Una declaración presentada no puede tener fecha futura: casi siempre es un error al escribirla
  // (2610 por 2026).
  if (d.fechaPresentacion?.iso && ctx.hoy && d.fechaPresentacion.iso > ctx.hoy) {
    const fecha = d.fechaPresentacion.iso.split("-").reverse().join("/");
    bloquea("presentacion_futura", `La fecha de presentación (${numeroCampoIca("fecha_presentacion")}) es ${fecha}, posterior a hoy: corrígela en la cabecera.`);
  }
  if (d.fechaLimite && !d.fechaLimite.iso) {
    avisa("fecha_limite", `La fecha límite «${d.fechaLimite.texto}» no se pudo convertir.`);
  }

  // Vencimiento: manda el calendario del municipio (periodicidad y último dígito del NIT); la fecha impresa es referencia.
  if (periodo.mesFinal != null && ctx.vencimientoCalendario !== undefined) {
    if (ctx.vencimientoCalendario == null) {
      avisa("sin_vencimiento", "No hay vencimiento en el calendario del municipio para este período y el último dígito del NIT.");
    } else if (d.fechaLimite?.iso && d.fechaLimite.iso !== ctx.vencimientoCalendario) {
      avisa("vencimiento", `La fecha límite del formulario (${d.fechaLimite.iso}) no coincide con el vencimiento del calendario del municipio (${ctx.vencimientoCalendario}).`);
    }
  }

  // Ya hay otra del mismo municipio y período: puede ser corrección u otro establecimiento.
  const otras = ctx.otrasDelPeriodo ?? [];
  if (otras.length > 0) {
    const mismoNumero = d.numero != null && otras.some((o) => o.numero != null && normalizarTextoMunicipio(o.numero) === normalizarTextoMunicipio(d.numero));
    avisa(
      "periodo_repetido",
      mismoNumero
        ? `Ya hay una declaración de este municipio y período con el mismo número (${d.numero}).`
        : `Ya ${otras.length === 1 ? "hay una declaración" : `hay ${otras.length} declaraciones`} de este municipio y período: ¿es una corrección u otro establecimiento?`,
    );
  }

  return { controles, suma };
}

/**
 * Evalúa la lectura de un archivo frente al municipio y el cargue: elige la declaración del
 * municipio, decide si se rechaza y calcula los controles y la suma.
 */
export function evaluarLecturaIca(lectura: LecturaIca, ctx: ContextoControlesIca): EvaluacionIca {
  const sinPeriodo: PeriodoIca = { mesFinal: null, periodicidad: null, origen: null };
  const rechazoDoc = rechazoDelDocumento(lectura);
  const eleccion = rechazoDoc ? null : elegirDeclaracionIca(lectura, ctx.municipio.nombre);
  if (rechazoDoc || !eleccion) {
    return { rechazo: rechazoDoc ?? "No se encontró ninguna declaración de ICA en el archivo.", indice: null, declaracion: null, periodo: sinPeriodo, controles: [], suma: null };
  }
  const d = lectura.declaraciones[eleccion.indice]!;
  const periodo = resolverPeriodoIca({
    texto: d.periodoImpreso,
    numeroPropuesto: d.periodoNumero,
    periodicidadLeida: d.periodicidadLeida,
    periodicidadElegida: ctx.periodicidadElegida,
    nombreArchivo: ctx.nombreArchivo,
  });
  // Otro NIT es otro contribuyente. Con la razón social del cliente, lo más probable es que el NIT se
  // haya leído mal (una imagen pequeña): entra por confirmar, con el aviso `nit_distinto`.
  if (nitNoEsDelCliente(d.nit, ctx.nitCliente) && !razonSocialDelClienteIca(d.razonSocial, ctx.nombreCliente)) {
    return {
      rechazo: rechazoPorNit(d.nit, ctx.nitCliente),
      indice: eleccion.indice,
      declaracion: d,
      periodo,
      controles: [],
      suma: null,
    };
  }
  const { controles, suma } = controlesDeclaracionIca(d, periodo, ctx);
  return { rechazo: null, indice: eleccion.indice, declaracion: d, periodo, controles: [...controles, ...eleccion.avisos], suma };
}

/** Cuántos controles impiden confirmar. */
export function cuantosImpidenConfirmar(controles: readonly ControlIca[]): number {
  return controles.filter((c) => c.nivel === "bloquea").length;
}

/** ¿Vale la pena releer con el modelo capaz? Si se rechazó o si algo que una lectura mejor corregiría falla. */
export function convieneReleer(e: EvaluacionIca): boolean {
  return e.rechazo != null || e.controles.some((c) => c.releer);
}

/**
 * Puntaje de una lectura para quedarse con la mejor (menor es mejor): primero que no se rechace,
 * luego los controles que motivan releer y luego los que impiden confirmar.
 */
export function puntajeLecturaIca(e: EvaluacionIca): [number, number, number] {
  return [e.rechazo ? 1 : 0, e.controles.filter((c) => c.releer).length, cuantosImpidenConfirmar(e.controles)];
}

/** ¿La lectura `a` es al menos tan buena como `b`? */
export function lecturaIgualOMejor(a: EvaluacionIca, b: EvaluacionIca): boolean {
  const pa = puntajeLecturaIca(a);
  const pb = puntajeLecturaIca(b);
  for (let i = 0; i < pa.length; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! < pb[i]!;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Lo que se guarda en `controles_json`
// ---------------------------------------------------------------------------------------------

export type ControlesGuardadosIca = {
  /** Qué declaración del archivo se cargó (un PDF puede traer dos municipios). */
  indice: number | null;
  periodo: PeriodoIca;
  suma: SumaIca | null;
  controles: ControlIca[];
};

export function controlesParaGuardar(e: EvaluacionIca): ControlesGuardadosIca {
  return { indice: e.indice, periodo: e.periodo, suma: e.suma, controles: e.controles };
}

/** Los controles de un `controles_json` guardado; lo que no tenga la forma esperada se ignora. */
export function leerControlesGuardados(json: unknown): ControlIca[] {
  const lista = json && typeof json === "object" && Array.isArray((json as { controles?: unknown }).controles) ? (json as { controles: unknown[] }).controles : [];
  return lista.flatMap((c) => {
    if (!c || typeof c !== "object") return [];
    const { clave, nivel, mensaje } = c as Record<string, unknown>;
    if (typeof clave !== "string" || typeof mensaje !== "string" || (nivel !== "bloquea" && nivel !== "informativa")) return [];
    return [{ clave, nivel, mensaje }];
  });
}
