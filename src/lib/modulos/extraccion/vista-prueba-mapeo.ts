// «Probar el mapeo»: las primeras filas de la muestra TAL COMO LAS LEE EL MOTOR — puro, sin BD.
//
// El editor de patrones mapea columnas a ciegas: de todo el archivo solo se ven dos celdas al
// lado de cada selector. Esta vista convierte el resultado del transform —el mismo que corre al
// guardar la versión (`revisarMapeoMuestra`)— en una tabla chica que viaja al navegador: qué
// fila del archivo es, si suma o no y por qué, qué clasificador y qué valor sacó el motor, y
// qué quedó en cada columna mapeada. Nada crece con el tamaño del archivo.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { columnasDetalleModulo, type ColumnaDetalle } from "../cartera/columnas-cartera";
import { CLAVE_FORMULA, datosConExtrasCartera } from "../cartera/detalle-cartera";
import { valorColumnaDetalle } from "../celda-detalle-modulo";
import type { DescriptorModulo } from "../descriptores";
import type { CorteArchivo } from "../patrones/corte-archivo";
import type { PropuestasPrueba } from "../patrones/propuestas-prueba";
import type { RecorteMuestra } from "../patrones/revision-mapeo";
import { letraColumnaModulo, modoClasificadorDe, valorAlternoMapeado } from "../perfil-modulo";
import { esImputable, type FilaStagingModulo } from "../promocion";
import { etiquetaRenglonNoSuma } from "../renglones-archivo";
import type { DiagnosticoMapeo } from "./diagnostico-mapeo";
import type { SpecModulo } from "./esquema";
import type { ResultadoTransformModulo, TipoFilaModulo } from "./transformar";
import { claveTerminoFormula, textoValorFormula, tieneValorFormula } from "./valor-formula";
import { confirmacionValor } from "./valor-sin-impuestos";

/** Cuántas filas leídas se muestran. Lo justo para reconocer el archivo de un vistazo. */
export const LIMITE_FILAS_PRUEBA = 15;
/** Un texto más largo que esto no ayuda a reconocer la columna y sí infla la respuesta. */
const MAX_TEXTO_CELDA = 60;

/** Columna sintética de la prueba: la cuenta del cliente que la lectura extrajo del clasificador. */
const CLAVE_CUENTA_ARCHIVO = "_cuentaCliente";

export type ColumnaPruebaMapeo = ColumnaDetalle & {
  /** Letra de Excel de la columna en el archivo, o «—» cuando el motor no la lee de una celda. */
  letra: string;
  /** Por qué no hay letra: «global», «se deriva», «fórmula». */
  nota?: string;
  /** Con el valor por fórmula: «M + N + O + P», para el título del encabezado. */
  formula?: string;
};

export type FilaPruebaMapeo = {
  /** Fila FÍSICA del archivo, la que se ve en Excel. */
  filaNum: number;
  clasificador: string | null;
  valor: number;
  tipoFila: TipoFilaModulo;
  /** Qué hace la fila, ya legible: «suma», «subtotal del archivo», «total del archivo»… */
  motivoTexto: string;
  /** ¿Esta fila suma al dato del módulo? (`esImputable`, el mismo criterio de la promoción.) */
  imputa: boolean;
  /** Se saltaron filas para llegar hasta ella (la salvaguarda del primer movimiento). */
  salto?: boolean;
  /** Alineadas 1:1 con `columnas`. */
  celdas: (string | number | null)[];
};

export type VistaPruebaMapeo = {
  hoja: string;
  /** Filas físicas de la hoja, incluidas las que el motor descarta. */
  totalFilasHoja: number;
  /** Filas que el mapeo produce (movimientos + totales + agrupadoras). */
  filasProducidas: number;
  movimientos: number;
  columnas: ColumnaPruebaMapeo[];
  filas: FilaPruebaMapeo[];
  /** Lo que impide guardar la versión (`revisarMapeoMuestra`). Vacío = se puede guardar. */
  impedimentos: string[];
  /** Lo que explica la tabla sin ser un problema: el período de Nómina, la divisa sin TRM. */
  avisos: string[];
  /** Cuando la prueba no leyó el archivo entero (ver `FILAS_MAXIMAS_PRUEBA`). */
  recorte: RecorteMuestra | null;
  /** Las respuestas de la carga con que se leyó (`mapeoDeCarga`), en palabras del modal. */
  respuestasCarga: string[];
  /** Lo que la carga pediría o no aceptaría con esas respuestas: el borrador no se crearía así. */
  pendientesCarga: string[];
};

/** La prueba completa (`probarMapeo`): la tabla, si quedó bien y lo que contestó el propio archivo. */
export type PruebaMapeo = VistaPruebaMapeo & {
  diagnostico: DiagnosticoMapeo;
  /** Las respuestas de la carga que se buscaron en el archivo. Vacío si el administrador ya respondió. */
  propuestas: PropuestasPrueba;
  /** De qué mes es el archivo, para compararlo con el balance; `null` si no lo dice. */
  corte: CorteArchivo | null;
};

/** De qué archivo se probó: la muestra recién subida, la guardada de la versión, o la del cliente. */
export type OrigenPruebaMapeo = { tipo: "muestra" | "version" | "original"; nombre: string; cliente?: string };

export type ResultadoPruebaMapeo =
  | ({ ok: true; origen: OrigenPruebaMapeo } & PruebaMapeo)
  | { ok: false; message: string };

/**
 * Lo que la tabla necesita que le expliquen: el patrón no fija ni el período ni la TRM —esos
 * son del cargue—, así que en la prueba Nómina trae todos los meses y una hoja en divisa se ve
 * sin convertir. Sin decirlo, las dos cosas se leen como errores del mapeo.
 */
function avisosDeLaPrueba(descriptor: DescriptorModulo, spec: SpecModulo, encabezado: readonly unknown[], conCarga: boolean): string[] {
  const avisos: string[] = [];
  // Ingresos: lo que el usuario confirmó al mapear queda a la vista en la prueba.
  const { rotulo, confirmado } = confirmacionValor(descriptor, spec, encabezado);
  if (rotulo && confirmado) avisos.push(`El valor se lee de «${rotulo}», confirmado sin IVA.`);
  if (descriptor.nomina?.periodoPorFila && !spec.periodoHasta) {
    avisos.push("El patrón no fija el período: aquí entran todas las filas del archivo. El mes de corte se declara en cada carga.");
  }
  // Con las respuestas de la carga, la TRM que falta ya aparece entre lo que la carga pediría.
  if (!conCarga && spec.monedaArchivo && spec.monedaArchivo !== "COP" && spec.trmCierre == null) {
    avisos.push(`Los importes están en ${spec.monedaArchivo}. La TRM de cierre se indica en cada carga, no en el patrón: aquí se ven sin convertir a pesos.`);
  }
  return avisos;
}

/** El motivo crudo del motor («subtotal:rotulo,aritmetica»), en palabras del auditor. */
export function motivoPruebaLegible(tipoFila: TipoFilaModulo, motivo: string | null | undefined): string {
  if (motivo?.startsWith("gran_total")) return "total del archivo · no suma";
  if (motivo?.startsWith("cola_control")) return "cuadro de control al pie · no suma";
  if (motivo?.startsWith("subtotal:")) return "subtotal · no suma";
  if (motivo === "fuera_de_periodo") return "fuera del período · no suma";
  if (motivo === "codigo_excluido") return "código que no se carga · no suma";
  if (tipoFila === "movimiento") return "suma";
  if (tipoFila === "total") return "total del archivo · no suma";
  return etiquetaRenglonNoSuma(motivo);
}

/** Las columnas de la tabla: las que el mapeo REALMENTE lee, con su letra en el archivo. */
export function columnasPruebaMapeo(
  descriptor: DescriptorModulo,
  spec: SpecModulo,
  columnaInicial = 0,
  encabezado: readonly unknown[] = [],
): ColumnaPruebaMapeo[] {
  const letra = (columna: number): string => letraColumnaModulo(columna + columnaInicial);
  const edades = spec.familias?.edades ?? [];
  const letraDeFamilia = new Map(edades.map((e) => [e.etiqueta, letraColumnaModulo(e.columna + columnaInicial)]));
  const global = modoClasificadorDe(spec) === "global";
  const derivado = valorAlternoMapeado(descriptor, spec);

  const salida: ColumnaPruebaMapeo[] = [];
  for (const columna of columnasDetalleModulo(descriptor, edades.map((e) => e.etiqueta))) {
    if (columna.familia) {
      salida.push({ ...columna, letra: letraDeFamilia.get(columna.familia.etiqueta) ?? "—" });
      continue;
    }
    const col = spec.columnas[columna.nombre] ?? 0;
    // El clasificador y el valor van SIEMPRE, aunque el motor no los lea de una celda: son las
    // dos cifras que el patrón promueve y de las que depende todo el cruce.
    if (columna.nombre === descriptor.clasificador) {
      salida.push({ ...columna, letra: global ? "—" : letraColumnaModulo(col + columnaInicial), ...(global ? { nota: "global" } : {}) });
      // Activos fijos: la cuenta del CLIENTE que se extrae de ese código, al lado y en su propia
      // columna. Es el dato del que depende la cuenta del cruce, así que hay que poder verlo
      // antes de guardar: con el prefijo mal puesto, aquí sale «sin cuenta».
      if (descriptor.cuentaDesdeClasificador) {
        salida.push({ nombre: CLAVE_CUENTA_ARCHIVO, etiqueta: "Cuenta del archivo", tipo: "texto", letra: "—", nota: "se extrae" });
      }
      continue;
    }
    if (columna.esValor) {
      // Con FÓRMULA, el valor calculado y detrás una columna por término, leída de `_formula`
      // (el aporte de cada una): así se ve de dónde sale cada peso.
      if (tieneValorFormula(spec)) {
        salida.push({ ...columna, letra: "—", nota: "fórmula", formula: textoValorFormula(spec.valorFormula, letra) });
        for (const t of spec.valorFormula) {
          const clave = claveTerminoFormula(t.columna, letra, encabezado);
          const rotulo = String(encabezado[t.columna - 1] ?? "").replace(/\s+/g, " ").trim();
          salida.push({
            nombre: `${CLAVE_FORMULA}:${clave}`,
            etiqueta: `${t.signo === "-" ? "− " : ""}${rotulo || letra(t.columna)}`,
            tipo: "moneda",
            letra: letra(t.columna),
            familia: { clave: CLAVE_FORMULA, etiqueta: clave },
          });
        }
        continue;
      }
      const sinColumna = col < 1 && derivado;
      salida.push({ ...columna, letra: sinColumna ? "—" : letraColumnaModulo(col + columnaInicial), ...(sinColumna ? { nota: "se deriva" } : {}) });
      continue;
    }
    if (col >= 1) salida.push({ ...columna, letra: letraColumnaModulo(col + columnaInicial) });
  }
  return salida;
}

const recortar = (v: string | number | null): string | number | null =>
  typeof v === "string" && v.length > MAX_TEXTO_CELDA ? `${v.slice(0, MAX_TEXTO_CELDA)}…` : v;

export function vistaPruebaMapeo(input: {
  descriptor: DescriptorModulo;
  spec: SpecModulo;
  hoja: GridHoja | null;
  lectura: ResultadoTransformModulo | null;
  impedimentos: readonly string[];
  recorte?: RecorteMuestra | null;
  /** La lectura se hizo con las respuestas de la carga (`revisarMapeoMuestra` con `carga`). */
  carga?: { spec: SpecModulo; aplicadas: string[]; pendientes: string[] } | null;
}): VistaPruebaMapeo {
  const { descriptor, hoja, lectura } = input;
  // Columnas y avisos salen del mapeo con que se LEYÓ: con «No» al centro de costo, por ejemplo,
  // esa columna ya no se lee.
  const spec = input.carga?.spec ?? input.spec;
  const encabezado = hoja?.filas[spec.filaEncabezado - 1] ?? [];
  const columnas = columnasPruebaMapeo(descriptor, spec, hoja?.columnaInicial ?? 0, encabezado);
  const todas = lectura?.filas ?? [];
  // El MISMO criterio con que la promoción decide qué suma (`modulos-datos.ts`), para que la
  // prueba no prometa una fila que el cargue luego descarta por venir toda en cero.
  const columnasNumericas = descriptor.columnas
    .filter((c) => c.tipo === "numero" || c.tipo === "moneda")
    .map((c) => c.nombre);

  // Las primeras, y —si entre ellas no hay ningún movimiento— el primero que haya. Sin esto,
  // en los archivos jerárquicos (SIESA abre con la cuenta y la cabecera del tercero) la tabla
  // se vería entera de «no suma» y parecería un mapeo roto cuando no lo está.
  const primeras = todas.slice(0, LIMITE_FILAS_PRUEBA);
  const conMovimiento = primeras.some((f) => f.tipoFila === "movimiento")
    ? primeras
    : [...primeras, ...todas.slice(LIMITE_FILAS_PRUEBA).filter((f) => f.tipoFila === "movimiento").slice(0, 1)];

  const filas: FilaPruebaMapeo[] = conMovimiento.map((f, i) => {
    const datos = datosConExtrasCartera(f.datos, f);
    const staging: FilaStagingModulo = { ...f, omitida: f.omitida ?? null, datos };
    return {
      filaNum: f.filaNum,
      clasificador: f.clasificador,
      valor: f.valor,
      tipoFila: f.tipoFila,
      motivoTexto: motivoPruebaLegible(f.tipoFila, f.motivo),
      imputa: esImputable(staging, columnasNumericas),
      ...(i >= LIMITE_FILAS_PRUEBA ? { salto: true } : {}),
      // Las dos columnas que el motor PROMUEVE muestran lo promovido, no la celda: el
      // clasificador puede venir arrastrado de una fila anterior y el valor derivarse de otras
      // columnas (Nómina), y es eso —no lo que dice la celda— lo que va a consolidar.
      celdas: columnas.map((c) =>
        c.nombre === descriptor.clasificador
          ? f.clasificador
          : c.nombre === CLAVE_CUENTA_ARCHIVO
            // Lo que la lectura extrajo del código, o el aviso de que no se pudo: nunca vacío,
            // porque una celda en blanco se leería como «todavía no lo calculó».
            ? (typeof datos[CLAVE_CUENTA_ARCHIVO] === "string" ? String(datos[CLAVE_CUENTA_ARCHIVO]) : "sin cuenta")
            : c.esValor
              ? f.valor
              : recortar(valorColumnaDetalle({ valor: f.valor, datos }, c)),
      ),
    };
  });

  return {
    hoja: hoja?.nombre ?? spec.hoja,
    // Con recorte, las filas del ARCHIVO, no las de la parte leída: es lo que el usuario ve en Excel.
    totalFilasHoja: input.recorte?.filasArchivo ?? (hoja ? (hoja.filasFisicas?.at(-1) ?? hoja.filas.length) : 0),
    filasProducidas: todas.length,
    movimientos: todas.filter((f) => f.tipoFila === "movimiento").length,
    columnas,
    filas,
    impedimentos: [...input.impedimentos],
    avisos: avisosDeLaPrueba(descriptor, spec, encabezado, input.carga != null),
    recorte: input.recorte ?? null,
    respuestasCarga: input.carga?.aplicadas ?? [],
    pendientesCarga: input.carga?.pendientes ?? [],
  };
}
