// Conciliación de AutoReteICA por municipio — puro, sin BD.
//
// Compara, en acumulado de enero a la fecha de corte, la base gravable declarada (campo 4 de las
// confirmadas que cuentan) con los ingresos de la clase 4 del auxiliar del cliente:
//  - por municipio del cargue, con su diferencia y su estado frente al umbral
//    `ica_ingresos_municipio` de Parámetros;
//  - global: el total declarado contra el total del auxiliar y contra la clase 4 del balance.
// El municipio de cada renglón sale de la columna del archivo o, si no la trae, del centro de costo con
// la tabla del cliente (`ubicacion_ingreso_ica`). Lo que no cae en un municipio del cargue se muestra
// aparte: así se ve de qué se compone la diferencia global.
import type { NivelAlerta } from "@/lib/alertas/nivel";
import { requiereMarcaPorUmbral } from "@/lib/balance/umbrales-alertas";
import type { FilaAuxiliarIca, RangoMesesIca } from "./auxiliar-mapeo";
import { centavosIca, textoDeCentavosIca, type CompletitudIca, type VistaValoresIca } from "./completitud";
import { normalizarTextoMunicipio } from "./municipios";

const CERO = BigInt(0);

// ---------------------------------------------------------------------------------------------
// De qué municipio es cada renglón
// ---------------------------------------------------------------------------------------------

export type MunicipioIcaRef = { id: number; nombre: string; departamento: string };

/** Lo que el usuario asignó: un centro de costo, o una ciudad que el archivo escribe con otro nombre. */
export type UbicacionIngresoIca = {
  tipo: "centro" | "municipio";
  llave: string;
  /** Del catálogo, o `municipio` como texto si no está en él. */
  municipioId: number | null;
  municipio: string | null;
};

export const llaveUbicacionIca = (texto: string) => normalizarTextoMunicipio(texto);

/** Nombres oficiales largos que los ERP escriben de una forma y el catálogo de otra. */
const NOMBRES_EQUIVALENTES: Readonly<Record<string, string>> = {
  "BOGOTA D C": "BOGOTA",
  "BOGOTA DC": "BOGOTA",
  "SANTAFE DE BOGOTA": "BOGOTA",
  "CARTAGENA DE INDIAS": "CARTAGENA",
  "GUADALAJARA DE BUGA": "BUGA",
  "SAN JOSE DE CUCUTA": "CUCUTA",
  "SAN JUAN DE PASTO": "PASTO",
  "SANTIAGO DE CALI": "CALI",
  "LA CEJA DEL TAMBO": "LA CEJA",
};
const canonico = (nombre: string) => NOMBRES_EQUIVALENTES[nombre] ?? nombre;

/** El texto del archivo sin «Municipio de», normalizado y con el nombre corto. */
const nombreComparable = (texto: string) => canonico(normalizarTextoMunicipio(texto).replace(/^(MUNICIPIO|ALCALDIA|DISTRITO)( DE)? /, ""));

/**
 * El municipio de un texto («Medellín», «ITAGUI - ANTIOQUIA»). Primero entre los del cargue y luego en
 * el catálogo; si hay homónimos y el texto no trae el departamento, ninguno (se asigna a mano).
 */
export function municipioDeTextoIca(texto: string, delCargue: readonly MunicipioIcaRef[], catalogo: readonly MunicipioIcaRef[]): MunicipioIcaRef | null {
  const buscado = nombreComparable(texto);
  for (const lista of [delCargue, catalogo]) {
    const conDepartamento = lista.filter((m) => {
      const depto = normalizarTextoMunicipio(m.departamento);
      const nombre = normalizarTextoMunicipio(m.nombre);
      return buscado === `${nombre} ${depto}` || buscado === `${depto} ${nombre}`;
    });
    if (conDepartamento.length === 1) return conDepartamento[0]!;
    const iguales = lista.filter((m) => canonico(normalizarTextoMunicipio(m.nombre)) === buscado);
    if (iguales.length === 1) return iguales[0]!;
    if (iguales.length > 1) return null;
  }
  return null;
}

/**
 * El municipio que nombra un centro de costo («ALMACÉN RIOHACHA 2» → Riohacha), para proponerlo. Si
 * nombra varios, ninguno.
 */
export function sugerirMunicipioDeCentroIca(nombreCentro: string | null, municipios: readonly MunicipioIcaRef[]): MunicipioIcaRef | null {
  if (!nombreCentro) return null;
  const texto = ` ${normalizarTextoMunicipio(nombreCentro)} `;
  const nombrados = municipios.filter((m) => {
    const nombre = normalizarTextoMunicipio(m.nombre);
    return texto.includes(` ${nombre} `) || texto.includes(` ${canonico(nombre)} `);
  });
  return nombrados.length === 1 ? nombrados[0]! : null;
}

type Destino =
  | { tipo: "municipio"; municipio: MunicipioIcaRef }
  | { tipo: "ciudad"; llave: string; nombre: string }
  | { tipo: "sin_ubicar"; centro: string | null };

/** Resuelve el municipio de los renglones, recordando lo ya resuelto (miles de renglones, pocas ciudades). */
function ubicador(delCargue: readonly MunicipioIcaRef[], catalogo: readonly MunicipioIcaRef[], ubicaciones: readonly UbicacionIngresoIca[]) {
  const porId = new Map([...catalogo, ...delCargue].map((m) => [m.id, m]));
  const asignadas = new Map(ubicaciones.map((u) => [`${u.tipo}|${u.llave}`, u]));
  const ciudades = new Map<string, Destino>();

  const deCiudad = (texto: string): Destino => {
    const llave = llaveUbicacionIca(texto);
    const previa = ciudades.get(llave);
    if (previa) return previa;
    const asignada = asignadas.get(`municipio|${llave}`)?.municipioId;
    const municipio = (asignada != null ? porId.get(asignada) : null) ?? municipioDeTextoIca(texto, delCargue, catalogo);
    const destino: Destino = municipio ? { tipo: "municipio", municipio } : { tipo: "ciudad", llave, nombre: texto };
    ciudades.set(llave, destino);
    return destino;
  };

  return (f: Pick<FilaAuxiliarIca, "municipio" | "centro">): Destino => {
    if (f.municipio) return deCiudad(f.municipio);
    if (!f.centro) return { tipo: "sin_ubicar", centro: null };
    const centro = asignadas.get(`centro|${llaveUbicacionIca(f.centro)}`);
    const municipio = centro?.municipioId != null ? porId.get(centro.municipioId) : null;
    if (municipio) return { tipo: "municipio", municipio };
    return centro?.municipio ? deCiudad(centro.municipio) : { tipo: "sin_ubicar", centro: f.centro };
  };
}

// ---------------------------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------------------------

export type EstadoConciliacionIca = "cuadra" | "informativa" | "por_explicar" | "por_confirmar" | "incompleto" | "sin_ingresos";

export const ROTULO_ESTADO_CONCILIACION_ICA: Record<EstadoConciliacionIca, string> = {
  cuadra: "Cuadra",
  informativa: "Diferencia informativa",
  por_explicar: "Por explicar",
  por_confirmar: "Falta confirmar",
  incompleto: "Faltan declaraciones",
  sin_ingresos: "Sin ingresos en el auxiliar",
};

export const NIVEL_ESTADO_CONCILIACION_ICA: Record<EstadoConciliacionIca, NivelAlerta> = {
  cuadra: "resuelta",
  informativa: "informativa",
  por_explicar: "accion",
  por_confirmar: "accion",
  incompleto: "bloquea",
  sin_ingresos: "bloquea",
};

export type RenglonDetalleIca = { codigo: string; nombre: string | null; valor: string };

export type FilaConciliacionIca = {
  municipioId: number;
  nombre: string;
  departamento: string;
  periodicidad: string;
  /** Hasta qué mes se compara: el último período que ya cerró al corte (con corte en septiembre, un bimestral va hasta agosto). */
  mesHasta: number;
  /** Base acumulada de las confirmadas que cuentan; null si ninguna la trae. */
  declarado: string | null;
  auxiliar: string;
  /** Auxiliar − declarado; null mientras falten declaraciones o estén por confirmar. */
  diferencia: string | null;
  estado: EstadoConciliacionIca;
  /** Los períodos que impiden comparar, con su motivo. */
  pendientes: string[];
  /** Ingresos de los meses posteriores a `mesHasta`: todavía no se declaran y no entran en la diferencia. */
  posterior: string | null;
  cuentas: RenglonDetalleIca[];
  centros: RenglonDetalleIca[];
};

/** Ingresos de una ciudad que no es un municipio activo del cargue. */
export type CiudadSinDeclaracionIca = { llave: string; nombre: string; enCatalogo: boolean; valor: string };

export type TotalesConciliacionIca = {
  declarado: string;
  auxiliar: string;
  /** Auxiliar − declarado. */
  diferencia: string;
  /** De qué se compone la diferencia: estas cinco partes la suman exacta. */
  porMunicipios: string;
  sinDeclaracion: string;
  /** Centros de costo a los que falta asignarles el municipio. */
  sinUbicar: string;
  /** Filas sin ciudad ni centro de costo: no hay con qué llevarlas a un municipio. */
  sinCentro: string;
  posterior: string;
};

export type ConciliacionIca = {
  filas: FilaConciliacionIca[];
  sinDeclaracion: CiudadSinDeclaracionIca[];
  /** Por centro de costo. */
  sinUbicar: RenglonDetalleIca[];
  /** Por cuenta. */
  sinCentro: RenglonDetalleIca[];
  totales: TotalesConciliacionIca;
};

export type EntradaConciliacionIca = {
  completitud: CompletitudIca;
  valores: VistaValoresIca;
  auxiliar: readonly FilaAuxiliarIca[];
  catalogo: readonly MunicipioIcaRef[];
  ubicaciones: readonly UbicacionIngresoIca[];
  umbral: number;
  mesCorte: number;
};

const porValorDesc = (a: bigint, b: bigint) => (b > a ? 1 : b < a ? -1 : 0);

class Detalle {
  private readonly partes = new Map<string, { nombre: string | null; valor: bigint }>();
  total = CERO;

  sumar(codigo: string | null, nombre: string | null, valor: bigint) {
    this.total += valor;
    const previo = this.partes.get(codigo ?? "");
    if (previo) {
      previo.valor += valor;
      previo.nombre ??= nombre;
    } else this.partes.set(codigo ?? "", { nombre, valor });
  }

  renglones(orden: "codigo" | "valor"): RenglonDetalleIca[] {
    return [...this.partes]
      .filter(([, p]) => p.valor !== CERO)
      .sort((a, b) => (orden === "codigo" ? a[0].localeCompare(b[0]) : porValorDesc(a[1].valor, b[1].valor)))
      .map(([codigo, p]) => ({ codigo, nombre: p.nombre, valor: textoDeCentavosIca(p.valor) }));
  }
}

const estadoPorDiferencia = (diferencia: bigint, umbral: number): EstadoConciliacionIca =>
  diferencia === CERO ? "cuadra" : requiereMarcaPorUmbral(Number(diferencia) / 100, umbral) ? "por_explicar" : "informativa";

export function conciliarIca(e: EntradaConciliacionIca): ConciliacionIca {
  const delCargue = e.completitud.filas.map((f) => ({ id: f.municipioId, nombre: f.nombre, departamento: f.departamento }));
  const ubicar = ubicador(delCargue, e.catalogo, e.ubicaciones);
  const valoresDe = new Map(e.valores.municipios.map((m) => [m.municipioId, m]));
  // Hasta dónde se compara cada municipio: su último período cerrado al corte.
  const hastaDe = new Map(e.completitud.filas.map((f) => [f.municipioId, Math.max(0, ...f.celdas.map((c) => c.mesFinal))]));

  const ingresosDe = new Map(delCargue.map((m) => [m.id, { cuentas: new Detalle(), centros: new Detalle(), posterior: CERO }]));
  const ciudades = new Map<string, { nombre: string; enCatalogo: boolean; valor: bigint }>();
  const sinUbicar = new Detalle();
  const sinCentro = new Detalle();
  let auxiliar = CERO;
  let sinDeclaracion = CERO;

  for (const f of e.auxiliar) {
    // Lo posterior al corte no es de este cargue: ni siquiera entra en el total.
    if (f.mes != null && f.mes > e.mesCorte) continue;
    const valor = centavosIca(f.valor) ?? CERO;
    auxiliar += valor;
    const destino = ubicar(f);
    if (destino.tipo === "sin_ubicar") {
      if (destino.centro) sinUbicar.sumar(destino.centro, f.nombreCentro, valor);
      else sinCentro.sumar(f.cuenta, f.nombreCuenta, valor);
      continue;
    }
    const suyo = destino.tipo === "municipio" ? ingresosDe.get(destino.municipio.id) : undefined;
    if (destino.tipo === "ciudad" || !suyo) {
      const ciudad = destino.tipo === "ciudad" ? { llave: destino.llave, nombre: destino.nombre } : { llave: `id:${destino.municipio.id}`, nombre: destino.municipio.nombre };
      const previa = ciudades.get(ciudad.llave);
      if (previa) previa.valor += valor;
      else ciudades.set(ciudad.llave, { nombre: ciudad.nombre, enCatalogo: destino.tipo === "municipio", valor });
      sinDeclaracion += valor;
      continue;
    }
    if (destino.tipo === "municipio" && f.mes != null && f.mes > (hastaDe.get(destino.municipio.id) ?? 0)) {
      suyo.posterior += valor;
      continue;
    }
    suyo.cuentas.sumar(f.cuenta, f.nombreCuenta, valor);
    suyo.centros.sumar(f.centro, f.nombreCentro, valor);
  }

  let declaradoTotal = CERO;
  let porMunicipios = CERO;
  let posteriorTotal = CERO;
  const filas = e.completitud.filas.map((fila): FilaConciliacionIca => {
    const valores = valoresDe.get(fila.municipioId);
    const suyo = ingresosDe.get(fila.municipioId)!;
    const pendientes = fila.celdas.flatMap((c): string[] => {
      if (c.estado === "falta") return [`${c.etiqueta}: falta la declaración`];
      if (c.estado === "por_confirmar") return [`${c.etiqueta}: por confirmar`];
      const sinBase = c.estado === "completo" && valores?.periodos.find((p) => p.mesFinal === c.mesFinal)?.valores.base == null;
      return sinBase ? [`${c.etiqueta}: confirmada sin la base gravable`] : [];
    });
    const declarado = centavosIca(valores?.acumulado.base);
    const ingresos = suyo.cuentas.total;
    const diferencia = ingresos - (declarado ?? CERO);
    declaradoTotal += declarado ?? CERO;
    porMunicipios += diferencia;
    posteriorTotal += suyo.posterior;
    const estado: EstadoConciliacionIca =
      pendientes.length > 0
        ? fila.faltan === 0 && fila.celdas.some((c) => c.estado === "por_confirmar") ? "por_confirmar" : "incompleto"
        : ingresos === CERO && declarado
          ? "sin_ingresos"
          : estadoPorDiferencia(diferencia, e.umbral);
    return {
      municipioId: fila.municipioId,
      nombre: fila.nombre,
      departamento: fila.departamento,
      periodicidad: fila.periodicidad,
      mesHasta: hastaDe.get(fila.municipioId) ?? 0,
      declarado: declarado == null ? null : textoDeCentavosIca(declarado),
      auxiliar: textoDeCentavosIca(ingresos),
      diferencia: pendientes.length > 0 ? null : textoDeCentavosIca(diferencia),
      estado,
      pendientes,
      posterior: suyo.posterior === CERO ? null : textoDeCentavosIca(suyo.posterior),
      cuentas: suyo.cuentas.renglones("codigo"),
      centros: suyo.centros.renglones("valor"),
    };
  });

  return {
    filas,
    sinDeclaracion: [...ciudades]
      .filter(([, c]) => c.valor !== CERO)
      .sort((a, b) => porValorDesc(a[1].valor, b[1].valor))
      .map(([llave, c]) => ({ llave, nombre: c.nombre, enCatalogo: c.enCatalogo, valor: textoDeCentavosIca(c.valor) })),
    sinUbicar: sinUbicar.renglones("valor"),
    sinCentro: sinCentro.renglones("valor"),
    totales: {
      declarado: textoDeCentavosIca(declaradoTotal),
      auxiliar: textoDeCentavosIca(auxiliar),
      diferencia: textoDeCentavosIca(auxiliar - declaradoTotal),
      porMunicipios: textoDeCentavosIca(porMunicipios),
      sinDeclaracion: textoDeCentavosIca(sinDeclaracion),
      sinUbicar: textoDeCentavosIca(sinUbicar.total),
      sinCentro: textoDeCentavosIca(sinCentro.total),
      posterior: textoDeCentavosIca(posteriorTotal),
    },
  };
}

/** Un centro de costo del auxiliar, con el municipio que tiene en la tabla del cliente. */
export type CentroIngresoIca = {
  centro: string;
  nombre: string | null;
  valor: string;
  /** El asignado: del catálogo (`municipioId`) o escrito (`municipio`). */
  municipioId: number | null;
  municipio: string | null;
  /** Si no tiene ninguno, el que nombra el centro. */
  sugeridoId: number | null;
};

/** Los centros de los renglones que no traen la ciudad, de mayor a menor ingreso. */
export function centrosDelAuxiliarIca(
  filas: readonly FilaAuxiliarIca[],
  ubicaciones: readonly UbicacionIngresoIca[],
  municipios: readonly MunicipioIcaRef[],
): CentroIngresoIca[] {
  const asignados = new Map(ubicaciones.filter((u) => u.tipo === "centro").map((u) => [u.llave, u]));
  const centros = new Detalle();
  for (const f of filas) if (!f.municipio && f.centro) centros.sumar(f.centro, f.nombreCentro, centavosIca(f.valor) ?? CERO);
  return centros.renglones("valor").map((c) => {
    const asignado = asignados.get(llaveUbicacionIca(c.codigo));
    const sinAsignar = !asignado || (asignado.municipioId == null && !asignado.municipio);
    return {
      centro: c.codigo,
      nombre: c.nombre,
      valor: c.valor,
      municipioId: asignado?.municipioId ?? null,
      municipio: asignado?.municipio ?? null,
      sugeridoId: sinAsignar ? (sugerirMunicipioDeCentroIca(c.nombre ?? c.codigo, municipios)?.id ?? null) : null,
    };
  });
}

/** Cuántos municipios piden una explicación: el número de la pestaña. */
export const municipiosPorExplicarIca = (c: ConciliacionIca | null) => c?.filas.filter((f) => f.estado === "por_explicar").length ?? 0;

/**
 * Los archivos sin fecha que cubren un mes que el municipio todavía no declara: su ingreso queda dentro
 * del auxiliar y no hay cómo separarlo.
 */
export const archivosSinSepararIca = <A extends RangoMesesIca & { conFecha: boolean }>(archivos: readonly A[], mesHasta: number): A[] =>
  archivos.filter((a) => !a.conFecha && a.mesDesde !== a.mesHasta && a.mesHasta > mesHasta);
