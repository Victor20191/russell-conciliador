// «Probar el mapeo»: ¿quedó bien? — puro, sin BD.
//
// La prueba mostraba quince filas y dejaba la pregunta abierta: nadie decía si el total era el del
// archivo ni si los campos leían lo que debían. Aquí se junta todo lo que el propio archivo permite
// comprobar y sale un veredicto:
//   - «falta»: hay algo del mapeo que corregir;
//   - «confirmar»: nada está mal, pero hay algo que solo sabe quien conoce el archivo;
//   - «listo»: lo leído coincide con lo que el archivo trae para comparar.
//
// Los controles son los del borrador (`controlSubtotales`, `controlesFormatoCartera`,
// `validarActivos`, `detectarDescuadres`): lo que aquí cuadra, allá también. No impide guardar: eso lo
// siguen decidiendo los `impedimentos` de `revisarMapeoMuestra`.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { validarActivos } from "../activos/validaciones-activos";
import { controlesFormatoCartera } from "../cartera/controles-formato";
import { datosConExtrasCartera } from "../cartera/detalle-cartera";
import { formatoArchivoCartera, nivelCarteraDeSpec } from "../cartera/tipo-formato";
import type { DescriptorModulo } from "../descriptores";
import { conceptosEnColumnas } from "../nomina/conceptos-en-columnas";
import { resumirPeriodos } from "../nomina/periodo";
import type { RecorteMuestra } from "../patrones/revision-mapeo";
import { letraColumnaModulo } from "../perfil-modulo";
import { esImputable } from "../promocion";
import { controlSubtotales } from "../subtotales";
import { detectarDescuadres } from "../validaciones";
import { ContenidoHoja } from "./contenido-columnas";
import type { SpecModulo } from "./esquema";
import { baseSinImpuestos } from "./importes-por-cuentas";
import { columnaEnNiif, revisarCampos } from "./revision-campos";
import { norm } from "./sugerir";
import type { ResultadoTransformModulo } from "./transformar";

export type NivelComprobacion = "corregir" | "confirmar" | "informa" | "bien";

export type ComprobacionMapeo = {
  id: string;
  nivel: NivelComprobacion;
  titulo: string;
  detalle: string;
  /** Rol del mapeo que lo explica: el motivo se muestra también junto a ese campo. */
  campo?: string;
  /** Columna (1-based en la grilla) que el sistema pondría en ese campo. */
  columna?: number;
};

export type VeredictoMapeo = "listo" | "confirmar" | "falta";

export type DiagnosticoMapeo = {
  veredicto: VeredictoMapeo;
  /** Lo que sumaría el borrador y en cuántas filas. */
  total: number;
  filas: number;
  /** Activos fijos: la depreciación que se leyó, para compararla con el balance; null si no se lee. */
  depreciacion: number | null;
  /** De lo que hay que corregir a lo que ya coincide. */
  comprobaciones: ComprobacionMapeo[];
};

const ORDEN: Record<NivelComprobacion, number> = { corregir: 0, confirmar: 1, informa: 2, bien: 3 };
/** Con más de esta parte de las comparaciones sin cuadrar, el problema es del mapeo y no del archivo. */
const MAYORIA = 0.5;

const redondear = (v: number): number => Math.round(v * 100) / 100 + 0 || 0;
const pesos = (v: number): string => `${v < 0 ? "−" : ""}$ ${Math.abs(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;
const entero = (n: number): string => n.toLocaleString("es-CO");
const plural = (n: number, uno: string, varios: string): string => `${entero(n)} ${n === 1 ? uno : varios}`;

/** «3 de 40 clientes no coinciden», con el nivel según cuántos son. */
function comparacion(p: {
  id: string;
  titulo: string;
  comparados: number;
  distintos: number;
  /** Qué se comparó: «La suma de los documentos da el total del cliente». */
  coincide: string;
  unidad: [string, string];
  ejemplo?: string;
  campo?: string;
}): ComprobacionMapeo {
  if (p.distintos === 0) return { id: p.id, nivel: "bien", titulo: p.titulo, detalle: `${p.coincide} en ${plural(p.comparados, ...p.unidad)}.` };
  const mayoria = p.distintos / Math.max(1, p.comparados) > MAYORIA;
  return {
    id: p.id,
    nivel: mayoria ? "corregir" : "confirmar",
    titulo: p.titulo,
    detalle: `No coincide en ${entero(p.distintos)} de ${plural(p.comparados, ...p.unidad)}${p.ejemplo ? `: ${p.ejemplo}` : ""}.${mayoria ? "" : " Si el archivo del cliente viene así, puedes guardar."}`,
    ...(p.campo && mayoria ? { campo: p.campo } : {}),
  };
}

export function diagnosticarMapeo(input: {
  descriptor: DescriptorModulo;
  /** El mapeo con que se leyó (el del patrón más las respuestas de la carga). */
  spec: SpecModulo;
  hoja: GridHoja | null;
  lectura: ResultadoTransformModulo | null;
  impedimentos: readonly string[];
  pendientes: readonly string[];
  recorte: RecorteMuestra | null;
  /** Una celda del archivo con el total, sin responder todavía («H683»). */
  celdaConTotal?: { celda: string; importe: number } | null;
}): DiagnosticoMapeo {
  const { descriptor, spec, hoja, lectura } = input;
  const lista: ComprobacionMapeo[] = [];
  input.impedimentos.forEach((m, i) => lista.push({ id: `impedimento-${i}`, nivel: "corregir", titulo: "No se puede guardar", detalle: m }));
  input.pendientes.forEach((m, i) => lista.push({ id: `pendiente-${i}`, nivel: "confirmar", titulo: "Falta responder", detalle: m }));
  const cerrar = (total: number, filas: number, depreciacion: number | null = null): DiagnosticoMapeo => {
    const comprobaciones = [...lista].sort((a, b) => ORDEN[a.nivel] - ORDEN[b.nivel]);
    const peor = comprobaciones[0]?.nivel;
    return { veredicto: peor === "corregir" ? "falta" : peor === "confirmar" ? "confirmar" : "listo", total, filas, depreciacion, comprobaciones };
  };
  if (!hoja) return cerrar(0, 0);
  const revisarCadaCampo = (filas: Parameters<typeof revisarCampos>[3]) => {
    for (const r of revisarCampos(descriptor, hoja, spec, filas)) {
      lista.push({ id: `campo-${r.campo}`, nivel: r.nivel, titulo: r.etiqueta, detalle: r.detalle, campo: r.campo, ...(r.columna ? { columna: r.columna } : {}) });
    }
  };
  // Sin filas que sumen, el impedimento ya lo dice: lo que ayuda es saber qué campo lo causa.
  if (!lectura) {
    revisarCadaCampo([]);
    return cerrar(0, 0);
  }

  const numericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
  const leidas = lectura.filas.map((f) => {
    const fila = { ...f, omitida: f.omitida ?? null, datos: datosConExtrasCartera(f.datos, f) };
    return { ...fila, imputable: esImputable(fila, numericas) };
  });
  const sumadas = leidas.filter((f) => f.imputable);
  const total = redondear(sumadas.reduce((s, f) => s + f.valor, 0));
  if (sumadas.length === 0) {
    revisarCadaCampo([]);
    return cerrar(0, 0);
  }

  const letra = (c: number) => letraColumnaModulo(c + (hoja.columnaInicial ?? 0));
  const titulo = (c: number) => {
    const t = String(hoja.filas[spec.filaEncabezado - 1]?.[c - 1] ?? "").replace(/\s+/g, " ").trim();
    return `${letra(c)}${t ? ` «${t.slice(0, 40)}»` : ""}`;
  };
  /** ¿Hay algo del archivo que respalde el importe leído? */
  let respaldado = false;
  const comparar = (c: ComprobacionMapeo) => { respaldado = true; lista.push(c); };

  // ===== El total del archivo y los subtotales =====
  const imputables = new Set(sumadas.map((f) => f.filaNum));
  const control = controlSubtotales(
    leidas,
    (f) => imputables.has(f.filaNum),
    { soloTotalesDelGrupo: descriptor.nomina != null },
  );
  const gran = control.granTotal;
  if (gran && gran.diferencia != null) {
    const coincide = gran.estado === "cuadra";
    const primera = sumadas[0].filaNum;
    const despues = gran.filaNum > primera ? sumadas.filter((f) => f.filaNum > gran.filaNum) : [];
    const pista = coincide ? "" : despues.length > 0
      ? ` ${plural(despues.length, "fila suma", "filas suman")} después de ese total (desde la ${despues[0].filaNum}): suele ser un pie de página.`
      : Math.abs(total - 2 * gran.subtotalArchivo) <= Math.abs(gran.subtotalArchivo) * 0.001
        ? " La lectura da el doble: los subtotales se están sumando como renglones."
        : "";
    comparar({
      id: "total_archivo",
      nivel: coincide ? "bien" : "corregir",
      titulo: "Total del archivo",
      detalle: coincide
        ? `${pesos(gran.subtotalArchivo)} en la fila ${gran.filaNum}, igual a lo leído.`
        : `El archivo dice ${pesos(gran.subtotalArchivo)} en la fila ${gran.filaNum} y la lectura suma ${pesos(total)}: ${pesos(redondear(total - gran.subtotalArchivo))} de diferencia.${pista}`,
      ...(coincide ? {} : { campo: descriptor.valor }),
    });
  }
  // Cartera y CxP comparan por cliente y por cuenta más abajo, con sus propios controles.
  const conTercero = descriptor.crucePorTercero.detalleTercero === true;
  const grupos = conTercero ? [] : control.grupos.filter((g) => g.estado !== "no_validado");
  if (grupos.length > 0) {
    const malos = grupos.filter((g) => g.estado === "descuadre");
    comparar(comparacion({
      id: "subtotales",
      titulo: "Subtotales del archivo",
      comparados: grupos.length,
      distintos: malos.length,
      coincide: "Cada subtotal es la suma de sus renglones",
      unidad: ["grupo", "grupos"],
      ejemplo: malos[0] ? `en la fila ${malos[0].filaSubtotal} el archivo dice ${pesos(malos[0].subtotalArchivo)} y la lectura suma ${pesos(malos[0].sumaMovimientos)}` : undefined,
      campo: descriptor.valor,
    }));
  }

  // ===== Cartera y CxP: documentos contra el total del cliente, edades contra el saldo =====
  if (conTercero) {
    const formato = formatoArchivoCartera(spec, { loteId: "", archivo: "", rolTotal: descriptor.valor });
    const controles = controlesFormatoCartera({
      filas: leidas.map((f) => ({ filaNum: f.filaNum, valor: f.valor, datos: f.datos, imputable: f.imputable })),
      nivelImputable: nivelCarteraDeSpec(spec),
      formatos: [formato],
      tipoDeducido: formato.tipo,
    });
    const docs = controles.documentosVsCliente;
    if (docs && docs.estado !== "no_validado") {
      const [ejemplo] = docs.diferencias.filas;
      comparar(comparacion({
        id: "documentos_cliente",
        titulo: "Total de cada cliente",
        comparados: Math.max(docs.comparados, docs.diferencias.cantidad),
        distintos: docs.diferencias.cantidad,
        coincide: "Los documentos suman el total que imprime el archivo",
        unidad: ["cliente", "clientes"],
        ejemplo: ejemplo ? `${ejemplo.nombre ?? ejemplo.claveTercero} dice ${pesos(ejemplo.declarado)} y sus documentos suman ${pesos(ejemplo.calculado)}` : undefined,
        campo: descriptor.valor,
      }));
    }
    const edades = controles.edadesVsTotal;
    if (edades && edades.estado !== "no_validado") {
      const [ejemplo] = edades.diferencias.filas;
      comparar(comparacion({
        id: "edades",
        titulo: "Edades contra el saldo",
        comparados: edades.comparadas,
        distintos: edades.diferencias.cantidad,
        coincide: "Los rangos de vencimiento suman el saldo",
        unidad: ["renglón", "renglones"],
        ejemplo: ejemplo ? `la fila ${ejemplo.filaNum} trae ${pesos(ejemplo.total)} de saldo y ${pesos(ejemplo.sumaEdades)} en edades` : undefined,
        campo: descriptor.valor,
      }));
    }
    const cuentas = controles.tercerosVsCuenta;
    if (cuentas && cuentas.estado !== "no_validado") {
      comparar(comparacion({
        id: "terceros_cuenta",
        titulo: "Total de cada cuenta",
        comparados: cuentas.comparadas,
        distintos: cuentas.diferencias.cantidad,
        coincide: "Los terceros suman el total de su cuenta",
        unidad: ["cuenta", "cuentas"],
        campo: descriptor.valor,
      }));
    }
    if (controles.rangosSinCifras) {
      lista.push({
        id: "rangos_vacios",
        nivel: "confirmar",
        titulo: "Edades sin cifras",
        detalle: controles.rangosSinCifras.rangos.length > 0
          ? `Ninguno de los ${entero(controles.rangosSinCifras.documentos)} renglones trae cifra en los rangos de vencimiento: revisa de qué columnas se leen.`
          : "El formato dice que trae edades y la lectura no encontró rangos de vencimiento.",
      });
    }
  }

  // ===== Las cuentas que el propio renglón permite hacer =====
  const contenido = spec.lecturaEstructurada ? null : new ContenidoHoja(hoja, spec.filaEncabezado);
  if (descriptor.codigo === "AFI" && (spec.columnas.valorNeto ?? 0) >= 1 && (spec.columnas.depreciacion ?? 0) >= 1) {
    const conNeto = sumadas.filter((f) => typeof f.datos.valorNeto === "number");
    if (conNeto.length > 0) {
      const { netoVsCalculado } = validarActivos(sumadas);
      const [ejemplo] = netoVsCalculado.filas;
      comparar(comparacion({
        id: "neto_activos",
        titulo: "Costo, depreciación y costo neto",
        comparados: conNeto.length,
        distintos: netoVsCalculado.cantidad,
        coincide: "El costo menos la depreciación da el costo neto",
        unidad: ["activo", "activos"],
        ejemplo: ejemplo ? `en la fila ${ejemplo.filaNum} da ${pesos(ejemplo.calculado)} y el archivo dice ${pesos(ejemplo.archivo)}` : undefined,
        campo: "valorNeto",
      }));
    }
  }
  // El mismo costo en dos normas (MINERALIN): las dos cuadran y solo una va contra el balance.
  if (descriptor.codigo === "AFI" && contenido) {
    const costo = spec.columnas[descriptor.valor] ?? 0;
    const niif = costo >= 1 ? columnaEnNiif(contenido, costo) : 0;
    if (niif >= 1) {
      lista.push({
        id: "norma_costo",
        nivel: "confirmar",
        titulo: "Norma del costo",
        detalle: `El archivo trae el costo en dos normas: lees la ${titulo(costo)} y está la ${titulo(niif)}. Usa la que concilia con el balance, también en la depreciación y el costo neto.`,
        campo: descriptor.valor,
        columna: niif,
      });
    }
  }
  if (descriptor.codigo === "INV" && (spec.columnas.valorUnitario ?? 0) >= 1 && (spec.columnas.cantidad ?? 0) >= 1 && (spec.columnas.valorTotal ?? 0) >= 1) {
    const completas = sumadas.filter((f) => Number(f.datos.cantidad) && Number(f.datos.valorUnitario));
    if (completas.length > 0) {
      const malos = detectarDescuadres(descriptor, completas);
      comparar(comparacion({
        id: "cantidad_unitario",
        titulo: "Cantidad por unitario",
        comparados: completas.length,
        distintos: malos.length,
        coincide: "Cantidad por valor unitario da el valor total",
        unidad: ["referencia", "referencias"],
        ejemplo: malos[0] ? `en la fila ${malos[0].filaNum} da ${pesos(malos[0].esperado)} y el archivo dice ${pesos(malos[0].declarado)}` : undefined,
        campo: "valorUnitario",
      }));
    }
  }
  const columnaValor = spec.columnas[descriptor.valor] ?? 0;
  if (descriptor.codigo === "ING" && contenido && !spec.valorFormula?.length && columnaValor >= 1) {
    const iva = baseSinImpuestos(contenido, norm, columnaValor);
    if (iva && iva.conImpuestos === columnaValor) {
      lista.push({ id: "con_iva", nivel: "corregir", titulo: "Valor con impuestos", detalle: `La columna ${titulo(columnaValor)} incluye el IVA. La base es la ${titulo(iva.base)}.`, campo: descriptor.valor, columna: iva.base });
    } else if (iva && iva.base === columnaValor) {
      comparar({ id: "con_iva", nivel: "bien", titulo: "Valor sin impuestos", detalle: `La columna ${titulo(columnaValor)} más el IVA da la ${titulo(iva.conImpuestos)}.` });
    }
  }

  const enColumnas = descriptor.nomina && contenido ? conceptosEnColumnas(contenido, spec.columnas.concepto ?? 0) : 0;
  if (enColumnas > 0) {
    lista.push({
      id: "conceptos_en_columnas",
      nivel: "corregir",
      titulo: "Un concepto por fila",
      detalle: `El archivo trae cada concepto en su propia columna (${entero(enColumnas)}) y el sistema lee un concepto por fila. Pide el reporte de nómina con un renglón por concepto.`,
      campo: "concepto",
    });
  }

  // ===== Campo por campo =====
  revisarCadaCampo(sumadas);

  // ===== Lo que no se leyó o hay que saber =====
  if (lectura.filasOmitidasArriba > 0) {
    const suma = redondear(lectura.omitidasMuestra.reduce((s, f) => s + f.valor, 0));
    lista.push({
      id: "filas_arriba",
      nivel: "corregir",
      titulo: "Primera fila de datos",
      detalle: `${plural(lectura.filasOmitidasArriba, "fila con valor queda", "filas con valor quedan")} por encima de donde empieza la lectura (fila ${lectura.omitidasMuestra.map((f) => f.filaNum).slice(0, 3).join(", ")}${suma ? `, ${pesos(suma)}` : ""}).`,
    });
  }
  if (descriptor.nomina?.periodoPorFila) {
    const periodos = resumirPeriodos(leidas.filter((f) => f.imputable).map((f) => ({
      periodoDesde: f.datos.periodoDesde, periodoHasta: f.datos.periodoHasta, valor: f.valor, tipoFila: f.tipoFila,
    })));
    const conMes = periodos.filter((p) => p.periodo !== "(sin período)");
    const sinMes = periodos.find((p) => p.periodo === "(sin período)");
    if (conMes.length > 0) {
      lista.push({
        id: "periodos",
        nivel: sinMes ? "confirmar" : "informa",
        titulo: "Meses del archivo",
        detalle: `${conMes.length === 1 ? conMes[0].periodo : `De ${conMes[0].periodo} a ${conMes[conMes.length - 1].periodo}`}${sinMes ? `; ${plural(sinMes.filas, "fila no dice", "filas no dicen")} de qué mes es${sinMes.filas === 1 ? "" : "n"}` : ""}.`,
      });
    }
    // El total de cada empleado contra sus conceptos: lo que la lectura anotó al leer.
    if (lectura.excepciones.length > 0) {
      lista.push({ id: "excepciones", nivel: "confirmar", titulo: "Avisos de la lectura", detalle: `${lectura.excepciones[0].mensaje}${lectura.excepciones.length > 1 ? ` Hay ${entero(lectura.excepciones.length - 1)} más.` : ""}` });
    }
  }
  if (input.recorte) {
    lista.push({
      id: "recorte",
      nivel: "confirmar",
      titulo: "Archivo grande",
      detalle: `Se leyeron las primeras ${entero(input.recorte.filasLeidas)} de ${entero(input.recorte.filasArchivo)} filas. Lee el archivo completo para comparar el total.`,
    });
  } else if (!respaldado) {
    lista.push({
      id: "sin_total",
      nivel: "confirmar",
      titulo: "Sin total con qué comparar",
      detalle: input.celdaConTotal
        ? `La celda ${input.celdaConTotal.celda} trae ${pesos(input.celdaConTotal.importe)}${Math.abs(Math.abs(input.celdaConTotal.importe) - Math.abs(total)) <= 1 ? ", igual a lo leído" : ` y la lectura suma ${pesos(total)}`}. Indícala como total del archivo.`
        : `El archivo no trae un total. Compara ${pesos(total)} en ${plural(sumadas.length, "fila", "filas")} con el reporte del aplicativo.`,
    });
  }
  const depreciacion = descriptor.codigo === "AFI" && (spec.columnas.depreciacion ?? 0) >= 1
    ? redondear(sumadas.reduce((s, f) => s + (Number(f.datos.depreciacion) || 0), 0))
    : null;
  return cerrar(total, sumadas.length, depreciacion);
}

/** Lo que falta responder en la carga o leer del archivo no lo arregla otro mapeo. */
export const esDelMapeo = (c: Pick<ComprobacionMapeo, "id">): boolean => !c.id.startsWith("pendiente-") && c.id !== "recorte";

/** ¿Tiene sentido buscar otra lectura («Probar variantes»)? No cuando solo falta responder la carga o leer el resto. */
export function convieneProbarVariantes(d: Pick<DiagnosticoMapeo, "comprobaciones">): boolean {
  return d.comprobaciones.some((c) => (c.nivel === "corregir" || c.nivel === "confirmar") && esDelMapeo(c));
}

/** Los motivos que se muestran junto a cada campo del mapeo; los que ya coinciden no se repiten ahí. */
export function motivosPorCampo(diagnostico: Pick<DiagnosticoMapeo, "comprobaciones">): Record<string, ComprobacionMapeo[]> {
  const porCampo: Record<string, ComprobacionMapeo[]> = {};
  for (const c of diagnostico.comprobaciones) {
    if (c.campo && c.nivel !== "bien") (porCampo[c.campo] ??= []).push(c);
  }
  return porCampo;
}
