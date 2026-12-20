// Cuando ninguna lectura cuadra: de dónde sale la diferencia — puro, sin BD ni IA.
//
// «El archivo dice X y la lectura suma Y» obligaba a abrir el Excel a buscarla. Muchas veces es una fila
// que suma o deja de sumar, una columna entera o las notas crédito en positivo: se busca entre lo leído
// y se nombra. Si ninguna otra lectura cuadra y la diferencia es del archivo, también se dice: no hay
// mapeo que la arregle y lo que sigue es pedirle el reporte al cliente.
import { columnasConNit } from "../extraccion/columna-nit";
import { columnasDeImporte } from "../extraccion/importes-por-cuentas";
import { ContenidoHoja } from "../extraccion/contenido-columnas";
import type { DescriptorModulo } from "../descriptores";
import { letraColumnaModulo } from "../perfil-modulo";
import type { LecturaProbada } from "./variantes-mapeo";

export type ExplicacionMapeo = {
  /** `archivo`: no lo arregla otro mapeo; `lectura`: se sabe qué fila o columna corregir; `sin_resolver`: no se encontró. */
  causa: "archivo" | "lectura" | "sin_resolver";
  hallazgos: string[];
};

const TOLERANCIA = 1;
const MAX_HALLAZGOS = 4;
const NOTA_CREDITO = /\bnotas?\s*(?:de\s*)?cr[eé]dito\b|^\s*n\.?\s*c\.?(?:\b|\d)|\bdevoluci[oó]n/i;

const entero = (n: number): string => n.toLocaleString("es-CO");
const pesos = (v: number): string => `${v < 0 ? "−" : ""}$ ${Math.abs(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;
const igual = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCIA;
const mismaCifra = (a: number, b: number): boolean => igual(Math.abs(a), Math.abs(b));
const recorte = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 40);

/** «D «Saldo»»: la letra de la columna y su título. */
const nombreDeColumna = (contenido: ContenidoHoja, c: number): string => {
  const titulo = recorte(contenido.titulo(c));
  return `${letraColumnaModulo(c + (contenido.hoja.columnaInicial ?? 0))}${titulo ? ` «${titulo}»` : ""}`;
};

/** El NIT que no está mapeado: en qué columna parece venir o, si en ninguna, que hay que pedirlo. */
function faltaElNit(descriptor: DescriptorModulo, l: LecturaProbada): ExplicacionMapeo | null {
  const reparo = l.diagnostico.comprobaciones.some((c) => c.campo === "nit" && !c.columna && (c.nivel === "corregir" || c.nivel === "confirmar"));
  if (!descriptor.crucePorTercero.detalleTercero || (l.spec.columnas.nit ?? 0) >= 1 || !reparo || !l.hoja) return null;
  const contenido = new ContenidoHoja(l.hoja, l.spec.filaEncabezado);
  const [columna] = columnasConNit(contenido, new Set(Object.values(l.spec.columnas).filter((c) => c >= 1)));
  return columna
    ? { causa: "lectura", hallazgos: [`El NIT está sin mapear y la columna ${nombreDeColumna(contenido, columna)} parece traerlo: elígela y vuelve a probar.`] }
    : { causa: "archivo", hallazgos: ["No encontramos una columna con el NIT del tercero. Si el archivo no lo trae, pide el auxiliar con el NIT: sin él no se concilia por tercero."] };
}

/** La fila, la columna o las notas que explican la diferencia contra el total del archivo. */
function origenDeLaDiferencia(descriptor: DescriptorModulo, l: LecturaProbada, totalArchivo: { fila: number; importe: number }): string | null {
  const { hoja, leido, filas } = l;
  if (!hoja) return null;
  const suman = filas.filter((f) => f.imputable);
  const diferencia = suman.reduce((s, f) => s + f.valor, 0) - totalArchivo.importe;
  if (Math.abs(diferencia) <= TOLERANCIA) return null;
  const indice = new Map<number, number>();
  for (let r = 0; r < hoja.filas.length; r++) indice.set(hoja.filasFisicas?.[r] ?? r + 1, r);
  const rotulo = (filaNum: number): string => {
    const texto = (hoja.filas[indice.get(filaNum) ?? -1] ?? []).find((v) => typeof v === "string" && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3}/.test(v));
    return texto ? ` («${recorte(texto)}»)` : "";
  };
  const contenido = new ContenidoHoja(hoja, leido.filaEncabezado);

  // Varios listados en la misma hoja: el total es solo el del último (facturas y, debajo, notas crédito).
  const antes = suman.filter((f) => f.filaNum < totalArchivo.fila);
  let acumulado = 0;
  for (let i = antes.length - 1; i > 0; i--) {
    acumulado += antes[i].valor;
    if (antes.length - i < 2 || !igual(acumulado, totalArchivo.importe)) continue;
    return `El total de la fila ${totalArchivo.fila} solo suma las filas ${antes[i].filaNum} a ${antes[antes.length - 1].filaNum}${rotulo(antes[i].filaNum)}: la hoja trae más de un listado. Carga cada uno por aparte.`;
  }

  // Las notas crédito que el archivo imprime en positivo y resta en su total: pesan dos veces.
  const notas = suman.filter((f) => f.valor > 0 && (hoja.filas[indice.get(f.filaNum) ?? -1] ?? []).some((v) => typeof v === "string" && NOTA_CREDITO.test(v)));
  const sumaNotas = notas.reduce((s, f) => s + f.valor, 0);
  if (notas.length > 0 && igual(diferencia, 2 * sumaNotas)) {
    return `La diferencia son las notas crédito: ${entero(notas.length)} ${notas.length === 1 ? "fila viene" : "filas vienen"} en positivo (${pesos(sumaNotas)}) y el total del archivo las resta.`;
  }

  // Una fila que suma y no debería, o al revés. Con varias iguales no se sabe cuál es.
  const sobra = suman.filter((f) => igual(f.valor, diferencia));
  if (sobra.length === 1) return `La diferencia es el importe de la fila ${sobra[0].filaNum}${rotulo(sobra[0].filaNum)}, que suma como un renglón más.`;
  const columnaValor = leido.columnas[descriptor.valor] ?? 0;
  const incluidas = new Set(suman.map((f) => f.filaNum));
  if (columnaValor >= 1) {
    const falta: number[] = [];
    for (const [filaNum, r] of indice) {
      const v = hoja.filas[r]?.[columnaValor - 1];
      if (r >= leido.filaEncabezado && !incluidas.has(filaNum) && typeof v === "number" && igual(v, -diferencia)) falta.push(filaNum);
    }
    if (falta.length === 1) return `La diferencia es el importe de la fila ${falta[0]}${rotulo(falta[0])}, que no suma en la lectura.`;
  }

  // Una columna entera que el total incluye y la lectura no (o al contrario).
  for (const c of columnasDeImporte(contenido)) {
    if (c === columnaValor) continue;
    let suma = 0;
    for (const f of suman) {
      const v = hoja.filas[indice.get(f.filaNum) ?? -1]?.[c - 1];
      if (typeof v === "number") suma += v;
    }
    if (Math.abs(suma) > TOLERANCIA && mismaCifra(suma, diferencia)) return `La diferencia es lo que suma la columna ${nombreDeColumna(contenido, c)}.`;
  }
  return null;
}

/** Por qué la lectura actual no queda lista, cuando ninguna otra la mejora. `null` si no hay nada que explicar. */
export function explicarDiferencia(descriptor: DescriptorModulo, l: LecturaProbada): ExplicacionMapeo | null {
  const sinNit = faltaElNit(descriptor, l);
  if (sinNit) return sinNit;
  const enColumnas = l.diagnostico.comprobaciones.find((c) => c.id === "conceptos_en_columnas");
  if (enColumnas) return { causa: "archivo", hallazgos: [enColumnas.detalle] };
  // Leído a medias, las comparaciones no dicen nada del archivo.
  if (l.diagnostico.comprobaciones.some((c) => c.id === "recorte")) {
    return { causa: "sin_resolver", hallazgos: ["Se leyó solo una parte del archivo: pulsa «Leer el archivo completo» y vuelve a probar las variantes."] };
  }

  const hallazgos: string[] = [];
  const reparos = new Map(l.diagnostico.comprobaciones.filter((c) => c.nivel === "corregir" || c.nivel === "confirmar").map((c) => [c.id, c]));
  const bien = new Set(l.diagnostico.comprobaciones.filter((c) => c.nivel === "bien").map((c) => c.id));
  if (reparos.has("total_archivo") && l.totalArchivo != null) {
    const origen = origenDeLaDiferencia(descriptor, l, l.totalArchivo);
    if (origen) return { causa: "lectura", hallazgos: [origen] };
    const { detalle } = reparos.get("total_archivo")!;
    const alDoble = /da el doble/.test(detalle);
    return { causa: "sin_resolver", hallazgos: [`${detalle}${alDoble ? "" : " No corresponde a una fila ni a una columna: revisa con el cliente si el total de su reporte está bien."}`] };
  }
  // El total cuadra y algún cliente, cuenta o subtotal no: lo impreso en el archivo no es su suma.
  for (const id of ["documentos_cliente", "terceros_cuenta", "subtotales", "edades", "neto_activos", "cantidad_unitario"]) {
    const c = reparos.get(id);
    if (c?.nivel === "confirmar") hallazgos.push(`${c.titulo}: ${c.detalle.replace(/ Si el archivo del cliente viene así, puedes guardar\.$/, "")}`);
  }
  if (hallazgos.length === 0) return null;
  return {
    causa: "archivo",
    hallazgos: [
      `Ninguna de las lecturas probadas lo hace coincidir${bien.has("total_archivo") ? " y el total del archivo sí cuadra" : ""}: la diferencia parece venir en el archivo del cliente.`,
      ...hallazgos,
    ].slice(0, MAX_HALLAZGOS),
  };
}
