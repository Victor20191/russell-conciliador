// Ejemplos para los dibujos de las preguntas sobre la FORMA del archivo (cómo viene el
// clasificador, el NIT, el tipo de formato y los totales). Son datos inventados y cortos, pero
// con los encabezados y valores de cada módulo: un activo fijo se dibuja con grupo, activo y
// costo; una cartera, con cuenta, documento y saldo. Lógica pura: la pinta el editor de patrones
// y Configuración → Perfiles de carga.

export type FamiliaDibujo = "inventario" | "activos" | "cartera" | "cxp" | "ingresos" | "nomina" | "generico";

type RolDibujo = { nombre: string; etiqueta: string };

/** De qué módulo son los roles, para dibujar con sus encabezados. */
export function familiaDibujo(roles: readonly RolDibujo[], clasificadorRol: string): FamiliaDibujo {
  const tiene = (nombre: string) => roles.some((r) => r.nombre === nombre);
  if (tiene("devengo")) return "nomina";
  if (tiene("nit") && tiene("documento")) return tiene("saldoTercero") ? "cxp" : "cartera";
  if (clasificadorRol === "grupo") return "activos";
  if (clasificadorRol === "tipo") return "inventario";
  if (clasificadorRol === "concepto") return "ingresos";
  return "generico";
}

export type GrupoEjemplo = {
  /** Lo que trae la columna del clasificador («1524»). */
  codigo: string;
  /** El renglón de título de ese grupo («1524 Muebles y enseres»). */
  titulo: string;
  items: { nombre: string; valor: string }[];
  /** La suma de sus ítems, ya escrita. */
  total: string;
};

export type EjemploDibujo = {
  /** Encabezados cortos: clasificador, ítem y valor. */
  columnas: { grupo: string; item: string; valor: string };
  grupos: [GrupoEjemplo, GrupoEjemplo];
};

const EJEMPLOS: Record<FamiliaDibujo, EjemploDibujo> = {
  inventario: {
    columnas: { grupo: "Tipo", item: "Producto", valor: "Valor" },
    grupos: [
      { codigo: "MP", titulo: "MP Materia prima", items: [{ nombre: "Harina", valor: "4.200" }, { nombre: "Azúcar", valor: "1.800" }], total: "6.000" },
      { codigo: "PT", titulo: "PT Producto terminado", items: [{ nombre: "Galleta", valor: "6.500" }, { nombre: "Torta", valor: "3.100" }], total: "9.600" },
    ],
  },
  activos: {
    columnas: { grupo: "Grupo", item: "Activo", valor: "Costo" },
    grupos: [
      { codigo: "1524", titulo: "1524 Muebles y enseres", items: [{ nombre: "Escritorio", valor: "2.000" }, { nombre: "Silla", valor: "500" }], total: "2.500" },
      { codigo: "1528", titulo: "1528 Equipo de cómputo", items: [{ nombre: "Portátil", valor: "3.000" }, { nombre: "Impresora", valor: "900" }], total: "3.900" },
    ],
  },
  cartera: {
    columnas: { grupo: "Cuenta", item: "Documento", valor: "Saldo" },
    grupos: [
      { codigo: "130505", titulo: "130505 Clientes nacionales", items: [{ nombre: "FV-101", valor: "1.200" }, { nombre: "FV-102", valor: "800" }], total: "2.000" },
      { codigo: "130510", titulo: "130510 Clientes del exterior", items: [{ nombre: "FE-201", valor: "2.500" }, { nombre: "FE-202", valor: "600" }], total: "3.100" },
    ],
  },
  cxp: {
    columnas: { grupo: "Cuenta", item: "Documento", valor: "Saldo" },
    grupos: [
      { codigo: "220505", titulo: "220505 Proveedores nacionales", items: [{ nombre: "FC-881", valor: "950" }, { nombre: "FC-882", valor: "400" }], total: "1.350" },
      { codigo: "220510", titulo: "220510 Proveedores del exterior", items: [{ nombre: "FI-301", valor: "1.700" }, { nombre: "FI-302", valor: "300" }], total: "2.000" },
    ],
  },
  ingresos: {
    columnas: { grupo: "Concepto", item: "Factura", valor: "Valor" },
    grupos: [
      { codigo: "Ventas", titulo: "Ventas de producto", items: [{ nombre: "FV-101", valor: "1.200" }, { nombre: "FV-102", valor: "800" }], total: "2.000" },
      { codigo: "Servicios", titulo: "Servicios", items: [{ nombre: "FV-103", valor: "500" }, { nombre: "FV-104", valor: "900" }], total: "1.400" },
    ],
  },
  nomina: {
    columnas: { grupo: "Código", item: "Empleado", valor: "Valor" },
    grupos: [
      { codigo: "1001", titulo: "1001 Sueldo básico", items: [{ nombre: "Ana Gómez", valor: "2.500" }, { nombre: "Luis Pérez", valor: "2.100" }], total: "4.600" },
      { codigo: "1050", titulo: "1050 Horas extra", items: [{ nombre: "Ana Gómez", valor: "180" }, { nombre: "Luis Pérez", valor: "240" }], total: "420" },
    ],
  },
  generico: {
    columnas: { grupo: "Grupo", item: "Detalle", valor: "Valor" },
    grupos: [
      { codigo: "A1", titulo: "A1 Primer grupo", items: [{ nombre: "Ítem 1", valor: "1.000" }, { nombre: "Ítem 2", valor: "500" }], total: "1.500" },
      { codigo: "B2", titulo: "B2 Segundo grupo", items: [{ nombre: "Ítem 3", valor: "700" }, { nombre: "Ítem 4", valor: "300" }], total: "1.000" },
    ],
  },
};

export const ejemploDibujo = (familia: FamiliaDibujo): EjemploDibujo => EJEMPLOS[familia];

/** Terceros de ejemplo para Cartera y CxP (NIT, tipo de formato). */
export const TERCEROS_EJEMPLO = [
  { nit: "900123", nombre: "Alfa SAS" },
  { nit: "800456", nombre: "Beta Ltda" },
] as const;

type Celda = string | number | null | undefined;
const texto = (v: Celda): string => (v == null ? "" : String(v).trim());

/**
 * ¿La muestra parece traer el clasificador en renglones de título? La señal segura es que su
 * columna la comparta otro campo del ítem (el tipo de inventario en la columna del código): en
 * los renglones del ítem esa columna trae el código y no el grupo, así que ni «en cada fila» ni
 * «una vez por bloque» lo leen bien. Además, la muestra debe traer algún renglón con esa columna
 * llena y el valor vacío, que es el título. No cuentan el NIT ni el nombre del tercero: un
 * clasificador en la columna del NIT tapa la fila del cliente (ver `seccionTapaCabecera`).
 */
export function muestraPareceSeccion(
  muestraFilas: readonly (readonly Celda[])[],
  columnas: Readonly<Record<string, number | undefined>>,
  clasificadorRol: string,
  rolValor: string,
): boolean {
  const colClasif = columnas[clasificadorRol] ?? 0;
  const colValor = columnas[rolValor] ?? 0;
  if (colClasif < 1 || colValor < 1) return false;
  const compartida = Object.entries(columnas).some(
    ([rol, col]) => rol !== clasificadorRol && rol !== "nit" && rol !== "nombre" && col === colClasif,
  );
  if (!compartida) return false;
  return muestraFilas.some((f) => texto(f[colClasif - 1]) !== "" && texto(f[colValor - 1]) === "");
}
