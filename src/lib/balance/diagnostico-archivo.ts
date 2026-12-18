// DIAGNÓSTICO de un borrador que no cuadra (puro): ¿la diferencia viene del
// ARCHIVO del cliente o de cómo se LEYÓ? Separa los dos casos para no perseguir
// una lectura «correcta» que no existe (un archivo cuyo saldo inicial ya no cuadra
// no cuadra con ninguna lectura) y para señalar cuándo la falla sí es de la
// lectura (columnas de montos mal asignadas, una estructura por tercero o centro
// de costo que no se reconoció).
import type { FilaBorrador } from "./borrador";
import type { ValidacionContable } from "./calcular";
import type { ResumenCuadreBorrador } from "./cuadre-borrador";
import { colapsarTerceros, esBalancePorTercero } from "./terceros";
import { esDescuadreAccionable, type UmbralesAlertas } from "./umbrales-alertas";
import { controlConcuerda } from "./extraccion/transformar";

export type HallazgoArchivo = {
  clave: "saldo_inicial" | "totales_archivo" | "movimientos" | "identidad_filas" | "codigos_repetidos" | "solo_agrupadoras";
  /** true: lo corrige otra lectura o un arreglo; false: viene del archivo. */
  deLaLectura: boolean;
  texto: string;
};

export type DiagnosticoArchivo = {
  /** «archivo»: la diferencia que queda ya está en el archivo; «lectura»: hay señales de que se leyó mal. */
  causa: "archivo" | "lectura" | "sin_determinar";
  hallazgos: HallazgoArchivo[];
};

const fmtM = (n: number) => Math.round(n).toLocaleString("es-CO");

export function diagnosticarArchivo(
  filas: FilaBorrador[],
  resumen: Pick<ResumenCuadreBorrador, "ecuacionDiff" | "partidaDobleDiff" | "clases" | "agrupadoras" | "agrupadorasTotal">,
  umbrales: UmbralesAlertas,
  /** Validación contable de la vista (totales por clase que trae el archivo). */
  validacion?: Pick<
    ValidacionContable,
    | "activoArchivo" | "pasivoArchivo" | "patrimonioArchivo" | "resultadoArchivo"
    | "activoCuadra" | "pasivoCuadra" | "patrimonioCuadra" | "ingresosCuadra" | "gastosCuadra" | "costosCuadra"
  >,
): DiagnosticoArchivo {
  const base = esBalancePorTercero(filas) ? colapsarTerceros(filas) : filas;
  const hojas = base.filter(
    (f) => (f.tipoFila === "movimiento" || f.tipoFila === "descuadre") && !f.omitida && /^[1-7]\d*$/.test(f.codigo),
  );
  const hallazgos: HallazgoArchivo[] = [];
  if (hojas.length === 0) return { causa: "sin_determinar", hallazgos };

  const suma = (k: "saldoInicial" | "debitos" | "creditos") => hojas.reduce((s, f) => s + f[k], 0);
  const sumaSI = suma("saldoInicial");
  const movimientoNeto = suma("debitos") - suma("creditos");

  // 1) Saldo inicial que ya no cuadra y que explica la ecuación.
  const ecuacion = resumen.ecuacionDiff;
  const siExplica =
    esDescuadreAccionable(sumaSI, umbrales) &&
    esDescuadreAccionable(ecuacion, umbrales) &&
    Math.abs(ecuacion - sumaSI) <= Math.max(umbrales.descuadre, Math.abs(sumaSI) * 0.01);
  if (siExplica) {
    hallazgos.push({
      clave: "saldo_inicial",
      deLaLectura: false,
      texto: `El saldo inicial del archivo no cuadra: las cuentas de las clases 1 a 7 suman ${fmtM(sumaSI)} al inicio del período, y esa es la diferencia de la ecuación. Ninguna lectura lo corrige: hay que revisarlo con el cliente (por ejemplo, el resultado del año anterior sin trasladar al patrimonio).`,
    });
  }

  // 1b) El borrador reproduce los totales por clase del archivo y, con esos mismos
  //     totales, la ecuación tampoco cuadra: el archivo no cuadra por sí mismo.
  const v = validacion;
  const clasesDelArchivoCuadran =
    v != null &&
    v.activoCuadra === true && v.pasivoCuadra === true && v.patrimonioCuadra === true &&
    v.ingresosCuadra !== false && v.gastosCuadra !== false && v.costosCuadra !== false;
  if (!siExplica && clasesDelArchivoCuadran && esDescuadreAccionable(ecuacion, umbrales)) {
    const resultado = v.resultadoArchivo != null ? `, resultado ${fmtM(v.resultadoArchivo)}` : "";
    hallazgos.push({
      clave: "totales_archivo",
      deLaLectura: false,
      texto: `El borrador reproduce los totales por clase del archivo (activo ${fmtM(v.activoArchivo ?? 0)}, pasivo ${fmtM(v.pasivoArchivo ?? 0)}, patrimonio ${fmtM(v.patrimonioArchivo ?? 0)}${resultado}) y con esos mismos totales la ecuación tampoco cuadra (diferencia ${fmtM(ecuacion)}): el archivo no cuadra por sí mismo. Hay que revisarlo con el cliente.`,
    });
  }

  // 2) Movimientos del período que no cumplen la partida doble.
  if (esDescuadreAccionable(movimientoNeto, umbrales) && esDescuadreAccionable(resumen.partidaDobleDiff, umbrales)) {
    hallazgos.push({
      clave: "movimientos",
      deLaLectura: false,
      texto: `Los movimientos del período no cumplen la partida doble: débitos − créditos = ${fmtM(movimientoNeto)} en las cuentas de detalle.`,
    });
  }

  // 3) Filas que no cumplen saldo inicial + débitos − créditos = saldo final. Solo
  //    si el archivo trae esas columnas: un balance con solo el saldo final no la cumple
  //    en ninguna fila y no por eso está mal leído.
  const traeMovimientos = hojas.some((f) => f.saldoInicial !== 0 || f.debitos !== 0 || f.creditos !== 0);
  const conMontos = !traeMovimientos ? [] : hojas.filter((f) => f.saldoInicial !== 0 || f.debitos !== 0 || f.creditos !== 0 || f.saldoFinal !== 0);
  const fallan = conMontos.filter((f) => !controlConcuerda(f.saldoInicial, f.debitos, f.creditos, f.saldoFinal));
  if (conMontos.length > 0 && fallan.length / conMontos.length > 0.05) {
    const ejemplos = fallan.slice(0, 3).map((f) => f.codigo).join(", ");
    hallazgos.push({
      clave: "identidad_filas",
      deLaLectura: true,
      texto: `${fallan.length} de ${conMontos.length} cuentas no cumplen saldo inicial + débitos − créditos = saldo final (${ejemplos}…): las columnas de montos pueden estar mal asignadas.`,
    });
  }

  const montosCuadran =
    !esDescuadreAccionable(resumen.ecuacionDiff, umbrales) &&
    !esDescuadreAccionable(resumen.partidaDobleDiff, umbrales) &&
    !resumen.clases.some((c) => esDescuadreAccionable(c.diff, umbrales));

  // 4) Solo fallan agrupadoras: los montos del detalle están completos; lo que falta
  //    es la jerarquía (qué cuelga de qué).
  const agrupadorasMal = resumen.agrupadoras.filter((a) => esDescuadreAccionable(a.diff, umbrales));
  if (montosCuadran && agrupadorasMal.length > 0) {
    const ejemplos = [...new Set(agrupadorasMal.map((a) => a.codigo))].slice(0, 4).join(", ");
    hallazgos.push({
      clave: "solo_agrupadoras",
      deLaLectura: true,
      texto: `La ecuación, la partida doble y las clases cuadran: el detalle del archivo está completo. Solo ${resumen.agrupadorasTotal} agrupadora(s) no cuadran con su desglose (${ejemplos}): es la jerarquía (qué cuelga de qué), que se corrige en el borrador o con un ajuste del motor.`,
    });
  }

  // 5) Códigos repetidos como agrupadora: estructura por tercero o centro de costo no
  //    reconocida. Solo se menciona si los montos no cuadran (si cuadran, la lectura
  //    de las secciones ya es correcta).
  const agrupadoras = new Map<string, number>();
  for (const f of base) {
    if (f.tipoFila === "agrupadora" && !f.omitida && f.codigo) agrupadoras.set(f.codigo, (agrupadoras.get(f.codigo) ?? 0) + 1);
  }
  const repetidas = [...agrupadoras].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
  if (repetidas.length >= 3 && !montosCuadran) {
    const ejemplos = repetidas.slice(0, 3).map(([c, n]) => `${c} × ${n}`).join(", ");
    hallazgos.push({
      clave: "codigos_repetidos",
      deLaLectura: true,
      texto: `${repetidas.length} códigos aparecen repetidos como agrupadora (${ejemplos}): el archivo puede venir abierto por tercero o por centro de costo y la lectura no lo reconoce.`,
    });
  }

  const deLectura = hallazgos.some((h) => h.deLaLectura);
  const delArchivo = hallazgos.some((h) => !h.deLaLectura);
  return { causa: deLectura ? "lectura" : delArchivo ? "archivo" : "sin_determinar", hallazgos };
}
