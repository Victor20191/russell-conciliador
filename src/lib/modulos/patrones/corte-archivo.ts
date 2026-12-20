// «Probar el mapeo»: de qué mes es el archivo — puro, sin BD.
//
// La prueba lo necesita para comparar el total con el balance del cliente. Se busca, en este orden:
//   1. Cartera y CxP: vencimiento + días vencidos da la fecha del corte (`deducirFechaCorte`);
//   2. los títulos que el aplicativo imprime encima de la tabla («A 31 de diciembre de 2025»), sin la
//      fecha en que se imprimió el reporte;
//   3. el nombre del archivo («CARTERA DIC 2025.xlsx»).
// Una fecha completa solo vale si es el último día de su mes: «2026-01-14» encima de la tabla es el día
// en que se imprimió (LAMINAIRE), y un reporte calculado el 7 de julio no dice de qué mes es (KONDOR).
// Solo propone: el mes se puede cambiar, y la carga pregunta siempre el suyo.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import { mesActualColombia } from "@/lib/fecha-cargue";
import { periodoDesdeArchivo } from "@/lib/impuestos/autoreteica/periodo";
import { deducirFechaCorte, finDePeriodo } from "../cartera/fecha-corte";
import { parsearFechaCelda, parsearPeriodo } from "../nomina/periodo";

export type CorteArchivo = {
  /** AAAA-MM. */
  mes: string;
  /** De dónde salió, para decirlo en pantalla. */
  origen: string;
};

/** Los títulos largos son notas legales; el corte se escribe en una línea. */
const MAX_TITULO = 160;
/** La fecha en que se imprimió el reporte no es la de su corte. */
const DE_IMPRESION = /impres|imprim|generad|generaci|elabora|procesad|usuario|\bhora\b|\bhoy\b|\bpag/;
const MES_EN_LETRAS = "ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t|tiembre)?|setiembre|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?";

const normalizar = (v: string): string => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** El mes de una fecha que cae en su último día; las demás no son un corte. */
function mesQueCierra(fecha: string | null | undefined): string | null {
  const mes = fecha?.slice(0, 7);
  return mes && finDePeriodo(mes) === fecha ? mes : null;
}

/** Los meses escritos en un texto, con su año: «2025-12-31», «202512», «31 de diciembre de 2025», «DIC 2025». */
export function mesesEnTexto(texto: string): string[] {
  const t = normalizar(texto);
  const meses: (string | null)[] = [];
  for (const m of t.matchAll(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/g)) meses.push(mesQueCierra(parsearFechaCelda(m[0])));
  for (const m of t.matchAll(/(?<![\d/.-])20\d{2}(?:0[1-9]|1[0-2])(?![\d/.-])/g)) meses.push(parsearPeriodo(m[0]));
  // «diciembre 31 de 2025», «31 de dic. de 2025», «DIC-2025», «diciembre/25».
  for (const m of t.matchAll(new RegExp(`(?:(?<!\\d)(\\d{1,2})\\s*(?:de|/|-)?\\s*)?(?<![a-z])(${MES_EN_LETRAS})\\.?(?:[\\s/-]*(\\d{1,2})(?!\\d),?)?(?:\\s*(?:de|del|/|-)?\\s*)(20\\d{2})(?!\\d)`, "g"))) {
    const mes = parsearPeriodo(`${m[2]} ${m[4]}`);
    const dia = m[1] ?? m[3];
    meses.push(mes && dia ? mesQueCierra(`${mes}-${dia.padStart(2, "0")}`) : mes);
  }
  for (const m of t.matchAll(/(?<![\d/.-])(\d{1,2})[-/](20\d{2})(?![\d/.-])/g)) meses.push(parsearPeriodo(m[0]));
  return meses.filter((m): m is string => m != null);
}

export function corteDelArchivo(entrada: {
  nombreArchivo: string | null;
  hoja: Pick<GridHoja, "filas">;
  filaEncabezado: number;
  filas: readonly { datos: Record<string, unknown> }[];
  ahora?: Date;
}): CorteArchivo | null {
  const tope = mesActualColombia(entrada.ahora);
  const valido = (mes: string | null | undefined): mes is string => mes != null && mes <= tope && mes >= "2000-01";

  const deducido = deducirFechaCorte(entrada.filas.map((f) => ({ vencimiento: f.datos.vencimiento, diasVencidos: f.datos.diasVencidos })));
  const porDias = mesQueCierra(deducido?.fecha);
  if (valido(porDias)) return { mes: porDias, origen: "los días vencidos del archivo" };

  const titulos = entrada.hoja.filas.slice(0, Math.max(0, entrada.filaEncabezado - 1))
    .flat()
    .filter((v): v is string => typeof v === "string" && v.length <= MAX_TITULO && !DE_IMPRESION.test(normalizar(v)));
  // «Del 1 de enero al 31 de diciembre de 2025»: el corte es el último mes.
  const ultimo = titulos.flatMap(mesesEnTexto).filter(valido).sort().at(-1);
  if (ultimo) return { mes: ultimo, origen: "los títulos del archivo" };

  const nombre = (entrada.nombreArchivo ?? "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ");
  const conAnio = mesesEnTexto(nombre).filter(valido).sort().at(-1);
  if (conAnio) return { mes: conAnio, origen: "el nombre del archivo" };
  // «CARTERA 31 DIC … 2025»: el mes y el año separados.
  const anios = [...new Set([...nombre.matchAll(/(?<!\d)(20\d{2})(?!\d)/g)].map((m) => m[1]))];
  const mes = anios.length === 1 ? periodoDesdeArchivo(nombre, null)?.mesFinal : null;
  const armado = mes ? `${anios[0]}-${String(mes).padStart(2, "0")}` : null;
  return valido(armado) ? { mes: armado, origen: "el nombre del archivo" } : null;
}
