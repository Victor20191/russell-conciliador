// Conciliación de AutoReteICA por municipio — puro, sin BD.
//
// Compara, en acumulado de enero a la fecha de corte, la base gravable declarada (campo 4 de las
// confirmadas que cuentan) con los ingresos de la clase 4 del auxiliar del cliente:
//  - por municipio del cargue, con su diferencia y su estado frente al umbral
//    `ica_ingresos_municipio` de Parámetros;
//  - global: el total declarado contra el total del auxiliar y contra la clase 4 del balance.
// El municipio de cada renglón sale de la columna del archivo o, si no la trae, del centro de costo con
// la tabla del cliente (`ubicacion_ingreso_ica`). Lo que no cae en un municipio del cargue se muestra
// aparte: así se ve de qué se compone la diferencia global. Las cuentas excluidas no entran en ningún
// municipio, y las marcas de un municipio explican su diferencia (`marcas-conciliacion.ts`).
import type { NivelAlerta } from "@/lib/alertas/nivel";
import { requiereMarcaPorUmbral } from "@/lib/balance/umbrales-alertas";
import { bajoUmbral, explicarFila, marcasPorFila, SIN_MARCAS, type MarcaFila, type MarcaGuardada, type MarcasFila } from "@/lib/impuestos/retencion/marcas";
import type { FilaAuxiliarIca, RangoMesesIca } from "./auxiliar-mapeo";
import { centavosIca, textoDeCentavosIca, type CompletitudIca, type VistaValoresIca } from "./completitud";
import { claveMunicipioIca, municipioDeClaveIca } from "./marcas-conciliacion";
import { nombreMes, normalizarTextoMunicipio } from "./municipios";
import { formatoPesosIca } from "./numeros";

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

export type EstadoConciliacionIca = "cuadra" | "informativa" | "explicada" | "por_explicar" | "por_confirmar" | "incompleto" | "sin_ingresos";

export const ROTULO_ESTADO_CONCILIACION_ICA: Record<EstadoConciliacionIca, string> = {
  cuadra: "Cuadra",
  informativa: "Diferencia informativa",
  explicada: "Explicada",
  por_explicar: "Por explicar",
  por_confirmar: "Falta confirmar",
  incompleto: "Faltan declaraciones",
  sin_ingresos: "Sin ingresos en el auxiliar",
};

export const NIVEL_ESTADO_CONCILIACION_ICA: Record<EstadoConciliacionIca, NivelAlerta> = {
  cuadra: "resuelta",
  informativa: "informativa",
  explicada: "resuelta",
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
  /** Ingresos suyos en cuentas excluidas: no entran en la diferencia. */
  excluido: string | null;
  /** Los períodos cuya base gravable no venía en el formulario y se calculó con la tarifa: es aproximada. */
  baseCalculada: string[];
  /** Las marcas que explican la diferencia. Mientras no se pueda comparar, no falta nada por explicar. */
  marcas: MarcasFila;
  cuentas: RenglonDetalleIca[];
  centros: RenglonDetalleIca[];
};

/** Ingresos de una ciudad que no es un municipio activo del cargue. */
export type CiudadSinDeclaracionIca = { llave: string; nombre: string; enCatalogo: boolean; valor: string };

export type TotalesConciliacionIca = {
  declarado: string;
  auxiliar: string;
  /** El auxiliar sin las cuentas excluidas. */
  base: string;
  /** Auxiliar − declarado. */
  diferencia: string;
  /** De qué se compone la diferencia: estas seis partes la suman exacta. */
  porMunicipios: string;
  /** Cuentas excluidas de la base, de todos los municipios. */
  excluido: string;
  sinDeclaracion: string;
  /** Centros de costo a los que falta asignarles el municipio. */
  sinUbicar: string;
  /** Filas sin ciudad ni centro de costo: no hay con qué llevarlas a un municipio. */
  sinCentro: string;
  posterior: string;
};

/** De qué se compone la diferencia entre el auxiliar y lo declarado; solo las partes con valor. */
export function partesDiferenciaIca(t: TotalesConciliacionIca): { texto: string; valor: string }[] {
  return [
    { texto: "Diferencias de los municipios del cargue", valor: t.porMunicipios },
    { texto: "Cuentas excluidas de la base", valor: t.excluido },
    { texto: "Ingresos de municipios sin declaración en el cargue", valor: t.sinDeclaracion },
    { texto: "Ingresos de centros de costo sin municipio", valor: t.sinUbicar },
    { texto: "Ingresos sin municipio ni centro de costo", valor: t.sinCentro },
    { texto: "Ingresos de meses que todavía no se declaran (bimestre abierto)", valor: t.posterior },
  ].filter((p) => Number(p.valor) !== 0);
}

/** «julio», «julio y agosto», «julio, agosto y 3 períodos más». */
function listaPeriodos(etiquetas: readonly string[]): string {
  const maximo = 3;
  const nombres = etiquetas.slice(0, maximo).map((e) => e.toLocaleLowerCase("es"));
  const deMas = etiquetas.length - nombres.length;
  if (deMas > 0) return `${nombres.join(", ")} y ${deMas === 1 ? "1 período más" : `${deMas} períodos más`}`;
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}` : (nombres[0] ?? "");
}

/** Por qué un municipio todavía no se compara, o qué ingresos suyos quedan por fuera, mezclados o con la base aproximada. */
export function notasMunicipioIca(
  fila: FilaConciliacionIca,
  archivos: readonly (RangoMesesIca & { conFecha: boolean; nombreArchivo: string })[],
  mesCorte: number,
  maximoPendientes = Infinity,
): string[] {
  const mezclados = fila.mesHasta < mesCorte ? archivosSinSepararIca(archivos, fila.mesHasta) : [];
  const deMas = fila.pendientes.length - maximoPendientes;
  return [
    ...fila.pendientes.slice(0, maximoPendientes),
    ...(deMas > 0 ? [deMas === 1 ? "y 1 período más" : `y ${deMas} períodos más`] : []),
    ...(fila.baseCalculada.length > 0
      ? [`La base de ${listaPeriodos(fila.baseCalculada)} se calculó con la tarifa (el formulario no la trae): es aproximada, porque el impuesto viene redondeado`]
      : []),
    ...(fila.excluido ? [`Aparte, ${formatoPesosIca(Number(fila.excluido))} de cuentas excluidas de la base`] : []),
    ...(fila.posterior ? [`Aparte, ${formatoPesosIca(Number(fila.posterior))} posteriores a ${nombreMes(fila.mesHasta)}, que todavía no se declaran`] : []),
    ...mezclados.map((a) => `«${a.nombreArchivo}» no trae fecha y llega hasta ${nombreMes(a.mesHasta)}: incluye ingresos que todavía no se declaran`),
  ];
}

export type ConciliacionIca = {
  filas: FilaConciliacionIca[];
  sinDeclaracion: CiudadSinDeclaracionIca[];
  /** Por centro de costo. */
  sinUbicar: RenglonDetalleIca[];
  /** Por cuenta. */
  sinCentro: RenglonDetalleIca[];
  /** Todas las cuentas del auxiliar, también las excluidas. */
  cuentas: RenglonDetalleIca[];
  /** Marcas de municipios que ya no están en la tabla (retirados del cargue). */
  marcasSinFila: { municipioId: number; marcas: MarcaFila[] }[];
  totales: TotalesConciliacionIca;
};

export type EntradaConciliacionIca = {
  completitud: CompletitudIca;
  valores: VistaValoresIca;
  auxiliar: readonly FilaAuxiliarIca[];
  catalogo: readonly MunicipioIcaRef[];
  ubicaciones: readonly UbicacionIngresoIca[];
  /** Cuentas que no entran en la base. */
  excluidas: ReadonlySet<string>;
  /** Las marcas de los municipios. */
  marcas: readonly MarcaGuardada[];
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

  const marcasDe = marcasPorFila(e.marcas);

  const ingresosDe = new Map(delCargue.map((m) => [m.id, { cuentas: new Detalle(), centros: new Detalle(), posterior: CERO, excluido: CERO }]));
  const ciudades = new Map<string, { nombre: string; enCatalogo: boolean; valor: bigint }>();
  const sinUbicar = new Detalle();
  const sinCentro = new Detalle();
  const cuentas = new Detalle();
  let excluido = CERO;
  let sinDeclaracion = CERO;

  for (const f of e.auxiliar) {
    // Lo posterior al corte no es de este cargue: ni siquiera entra en el total.
    if (f.mes != null && f.mes > e.mesCorte) continue;
    const valor = centavosIca(f.valor) ?? CERO;
    cuentas.sumar(f.cuenta, f.nombreCuenta, valor);
    const destino = ubicar(f);
    if (e.excluidas.has(f.cuenta)) {
      excluido += valor;
      const municipio = destino.tipo === "municipio" ? ingresosDe.get(destino.municipio.id) : undefined;
      if (municipio) municipio.excluido += valor;
      continue;
    }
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

  const auxiliar = cuentas.total;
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
    const comparable = pendientes.length === 0;
    const suyas = marcasDe.get(claveMunicipioIca(fila.municipioId)) ?? [];
    const marcas: MarcasFila = comparable ? explicarFila(Number(diferencia) / 100, suyas, bajoUmbral(e.umbral)) : { ...SIN_MARCAS, marcas: suyas, explicada: suyas.length > 0 };
    const sinExplicar: EstadoConciliacionIca = !comparable
      ? fila.faltan === 0 && fila.celdas.some((c) => c.estado === "por_confirmar") ? "por_confirmar" : "incompleto"
      : ingresos === CERO && declarado
        ? "sin_ingresos"
        : estadoPorDiferencia(diferencia, e.umbral);
    const estado = marcas.explicada && (sinExplicar === "por_explicar" || sinExplicar === "sin_ingresos") ? "explicada" : sinExplicar;
    return {
      municipioId: fila.municipioId,
      nombre: fila.nombre,
      departamento: fila.departamento,
      periodicidad: fila.periodicidad,
      mesHasta: hastaDe.get(fila.municipioId) ?? 0,
      declarado: declarado == null ? null : textoDeCentavosIca(declarado),
      auxiliar: textoDeCentavosIca(ingresos),
      diferencia: comparable ? textoDeCentavosIca(diferencia) : null,
      estado,
      pendientes,
      posterior: suyo.posterior === CERO ? null : textoDeCentavosIca(suyo.posterior),
      excluido: suyo.excluido === CERO ? null : textoDeCentavosIca(suyo.excluido),
      baseCalculada: fila.celdas.flatMap((c) => (c.estado === "completo" && valores?.periodos.find((p) => p.mesFinal === c.mesFinal)?.baseCalculada ? [c.etiqueta] : [])),
      marcas,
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
    cuentas: cuentas.renglones("codigo"),
    marcasSinFila: [...marcasDe].flatMap(([clave, marcas]) => {
      const municipioId = municipioDeClaveIca(clave);
      return municipioId == null || ingresosDe.has(municipioId) ? [] : [{ municipioId, marcas }];
    }),
    totales: {
      declarado: textoDeCentavosIca(declaradoTotal),
      auxiliar: textoDeCentavosIca(auxiliar),
      base: textoDeCentavosIca(auxiliar - excluido),
      diferencia: textoDeCentavosIca(auxiliar - declaradoTotal),
      porMunicipios: textoDeCentavosIca(porMunicipios),
      excluido: textoDeCentavosIca(excluido),
      sinDeclaracion: textoDeCentavosIca(sinDeclaracion),
      sinUbicar: textoDeCentavosIca(sinUbicar.total),
      sinCentro: textoDeCentavosIca(sinCentro.total),
      posterior: textoDeCentavosIca(posteriorTotal),
    },
  };
}

/** Los ingresos del auxiliar por cuenta, sin distinguir municipio ni mes. */
export function cuentasDelAuxiliarIca(filas: readonly FilaAuxiliarIca[]): RenglonDetalleIca[] {
  const cuentas = new Detalle();
  for (const f of filas) cuentas.sumar(f.cuenta, f.nombreCuenta, centavosIca(f.valor) ?? CERO);
  return cuentas.renglones("codigo");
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
