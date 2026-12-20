// La columna del NIT que ningún título nombra — puro, sin BD.
//
// HGI la llama «TR», SAP «Clave referencia 1»: por el título no se reconocen. El NIT de una empresa sí:
// nueve dígitos que empiezan por 8 o 9, repetidos entre varios terceros. Solo propone; si la lectura con
// esa columna cuadra lo dice la prueba del mapeo.
import type { ContenidoHoja } from "./contenido-columnas";

const NIT_DE_EMPRESA = /^[89]\d{8}(?:-?\d)?$/;
const MINIMO_DISTINTOS = 3;
/** Parte de los números largos de la columna que deben ser NIT de empresa: el resto son cédulas. */
const PROPORCION_DE_EMPRESAS = 0.3;

/** Columnas sin mapear que parecen traer el NIT del tercero, de la más clara a la menos. */
export function columnasConNit(contenido: ContenidoHoja, deOtrosCampos: ReadonlySet<number>): number[] {
  const { hoja, filaEncabezado } = contenido;
  const halladas: { columna: number; parte: number }[] = [];
  for (let c = 1; c <= contenido.ancho; c++) {
    if (deOtrosCampos.has(c)) continue;
    const empresas = new Set<string>();
    let largos = 0;
    let deEmpresa = 0;
    // Se miran todas las filas: en los reportes por cliente el NIT solo va en la de su encabezado.
    for (let r = filaEncabezado; r < hoja.filas.length; r++) {
      const v = hoja.filas[r]?.[c - 1];
      if (v == null || (typeof v === "number" && !Number.isInteger(v))) continue;
      const t = String(v).trim().replace(/[.,\s]/g, "");
      if (!/^\d{6,11}(?:-\d)?$/.test(t)) continue;
      largos++;
      if (NIT_DE_EMPRESA.test(t)) {
        deEmpresa++;
        empresas.add(t);
      }
    }
    if (empresas.size >= MINIMO_DISTINTOS && deEmpresa / largos >= PROPORCION_DE_EMPRESAS) halladas.push({ columna: c, parte: deEmpresa / largos });
  }
  return halladas.sort((a, b) => b.parte - a.parte || a.columna - b.columna).map((h) => h.columna);
}
