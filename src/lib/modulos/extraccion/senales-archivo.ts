// Qué clase de archivo es, por lo que trae — puro, sin BD.
//
// Las señales de una hoja con que `archivo-apto.ts` decide si sirve para el módulo: si identifica
// documentos, si sus débitos y créditos se cancelan, de qué cuentas son sus renglones, si repite el
// mismo activo con fechas distintas. Aquí solo se mide; no se decide nada.
import type { CeldaCruda, GridHoja } from "@/lib/balance/extraccion/ingesta";
import { claseSuma } from "../cartera/edades";
import type { DescriptorModulo } from "../descriptores";
import { ContenidoHoja } from "./contenido-columnas";
import { norm, sugerirSpec } from "./sugerir";

export type SenalesHoja = {
  hoja: string;
  filaEncabezado: number;
  /** El mapeo que propondría el sistema. */
  columnas: Record<string, number>;
  /** Rangos de vencimiento que reparten el saldo; «Cupo» y «Posfechados» no cuentan. */
  edades: number;
  /** Columnas que traen fechas en la mayoría de sus filas de detalle. */
  fechas: number;
  /** Alguna columna sin campo asignado parece el número del documento, por su título o su contenido. */
  posibleDocumento: boolean;
  /** Lo que suman las columnas de débito y de crédito en toda la hoja; `null` si no las trae. */
  partidaDoble: { debitos: number; creditos: number } | null;
  /** Renglones por grupo de cuenta («13», «24», «41»), de la columna que trae códigos contables. */
  cuentas: Record<string, number>;
  /** Activos fijos: cuántas placas trae, y la mediana de renglones y de fechas de una misma placa. */
  activos: { placas: number; renglones: number; fechas: number } | null;
};

const texto = (v: unknown): string => String(v ?? "").trim();
const TITULO_DOCUMENTO = /\b(?:docto?s?|documentos?|facturas?|fra|fact|comprobantes?|consecutivo|nro|numero|referencia)\b/;
/** Nombran a la persona o a la cuenta: «Nro. identificación», «Número de cuenta». */
const TITULO_DE_OTRA_COSA = /identific|\bnit\b|cedula|tercero|cuenta|proveedor|cliente|empleado/;
const TITULO_DEBITO = /\bdebitos?\b|\bdebe\b|\bdb\b|vadb/;
const TITULO_CREDITO = /\bcreditos?\b|\bhaber\b|\bcr\b|vacr/;
const TITULO_CUENTA = /\bcuentas?\b|\bcta\b|\bpuc\b|\bcue ?codi\b|auxiliar/;
/** Una cuenta contable: empieza por su clase y trae desde la de mayor (4 dígitos). */
const CODIGO_CUENTA = /^[1-9]\d{3,15}$/;
const codigoDe = (v: CeldaCruda | undefined): string => texto(v).replace(/[.\s-]/g, "");

function numero(v: CeldaCruda | undefined): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const t = texto(v);
  if (!/^\(?-?\$?\s*\d[\d.,]*\)?$/.test(t)) return 0;
  // «1.234.567,89» y «1,234,567.89»: el último separador con una o dos cifras detrás es el decimal.
  const limpio = t.replace(/[^\d.,]/g, "");
  const decimal = /[.,]\d{1,2}$/.exec(limpio)?.[0] ?? "";
  const n = Number(limpio.slice(0, limpio.length - decimal.length).replace(/[.,]/g, "") + decimal.replace(",", "."));
  return Number.isFinite(n) ? (/^[(-]/.test(t) ? -n : n) : 0;
}

const mediana = (valores: number[]): number => (valores.length === 0 ? 0 : [...valores].sort((a, b) => a - b)[Math.floor(valores.length / 2)]);
const centavos = (n: number): number => Math.round(n * 100) / 100;
/** Las filas de total repetirían la suma de las demás. */
const esFilaDeTotal = (fila: readonly CeldaCruda[]): boolean => fila.some((v) => typeof v === "string" && /^\s*(?:sub\s*)?total/i.test(v));

export function senalesDeHoja(descriptor: DescriptorModulo, hoja: GridHoja): SenalesHoja {
  const spec = sugerirSpec(descriptor, hoja);
  const contenido = new ContenidoHoja(hoja, spec.filaEncabezado);
  const columnas = Array.from({ length: contenido.ancho }, (_, i) => i + 1);
  const titulo = (c: number) => norm(contenido.titulo(c)).replace(/_/g, " ");
  const usadas = new Set(Object.values(spec.columnas).filter((c) => c >= 1));
  const llena = (c: number, minimo = 0.3) => contenido.perfil(c).llenas >= Math.max(3, contenido.detalle.length * minimo);

  const deFecha = columnas.filter((c) => llena(c) && contenido.perfil(c).fechas / contenido.perfil(c).llenas >= 0.5);
  const posibleDocumento = columnas.some((c) => {
    if (usadas.has(c) || !llena(c) || deFecha.includes(c)) return false;
    if (TITULO_DOCUMENTO.test(titulo(c)) && !TITULO_DE_OTRA_COSA.test(titulo(c))) return true;
    const p = contenido.perfil(c);
    return p.conLetras / p.llenas >= 0.9 && p.conDigitos / p.llenas >= 0.9 && p.distintos / p.llenas >= 0.5;
  });

  const deImporte = (re: RegExp) => columnas.find((c) => re.test(titulo(c)) && llena(c, 0.1) && contenido.perfil(c).cifras / contenido.perfil(c).llenas >= 0.8) ?? 0;
  const debito = deImporte(TITULO_DEBITO);
  const credito = deImporte(TITULO_CREDITO);
  const deCuenta = columnas.find((c) => TITULO_CUENTA.test(titulo(c)) && llena(c)
    && contenido.valores(c).filter((v) => CODIGO_CUENTA.test(codigoDe(v))).length / contenido.perfil(c).llenas >= 0.8) ?? 0;

  // Sobre TODAS las filas, no solo las del perfil: las cuentas de un balance van en orden.
  let debitos = 0;
  let creditos = 0;
  const cuentas: Record<string, number> = {};
  for (let r = spec.filaEncabezado; (debito && credito || deCuenta) && r < hoja.filas.length; r++) {
    const fila = hoja.filas[r] ?? [];
    if (debito && credito && !esFilaDeTotal(fila)) {
      debitos += numero(fila[debito - 1]);
      creditos += numero(fila[credito - 1]);
    }
    const codigo = deCuenta ? codigoDe(fila[deCuenta - 1]) : "";
    if (CODIGO_CUENTA.test(codigo)) cuentas[codigo.slice(0, 2)] = (cuentas[codigo.slice(0, 2)] ?? 0) + 1;
  }

  const placa = spec.columnas.placa ?? 0;
  const porActivo = new Map<string, { renglones: number; fechas: Set<string> }>();
  // «Equipo de oficina» en la columna de la placa es el tipo de activo, no su código.
  if (placa >= 1 && deFecha.length > 0 && contenido.perfil(placa).conDigitos / Math.max(1, contenido.perfil(placa).llenas) >= 0.8) {
    for (const fila of contenido.detalle) {
      const id = texto(fila[placa - 1]);
      if (!id) continue;
      const activo = porActivo.get(id) ?? { renglones: 0, fechas: new Set<string>() };
      activo.renglones++;
      activo.fechas.add(deFecha.map((c) => texto(fila[c - 1])).join("|"));
      porActivo.set(id, activo);
    }
  }

  return {
    hoja: hoja.nombre,
    filaEncabezado: spec.filaEncabezado,
    columnas: spec.columnas,
    edades: (spec.familias?.edades ?? []).filter((e) => claseSuma(e.clase ?? "vencido")).length,
    fechas: deFecha.length,
    posibleDocumento,
    partidaDoble: debito && credito ? { debitos: centavos(debitos), creditos: centavos(creditos) } : null,
    cuentas,
    activos: porActivo.size
      ? { placas: porActivo.size, renglones: mediana([...porActivo.values()].map((a) => a.renglones)), fechas: mediana([...porActivo.values()].map((a) => a.fechas.size)) }
      : null,
  };
}
