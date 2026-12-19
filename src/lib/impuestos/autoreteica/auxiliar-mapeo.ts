// Auxiliar de ingresos de AutoReteICA: qué columna es cada cosa y qué meses cubre cada archivo. Puro y
// sin la lectura (`auxiliar-ingresos.ts`), porque también lo usa la pantalla.
import { nombreMes } from "./municipios";

// ---------------------------------------------------------------------------------------------
// Columnas
// ---------------------------------------------------------------------------------------------

/** Columnas contadas desde 1; 0 = el archivo no la trae. */
export type MapeoAuxiliarIca = {
  hoja: string;
  filaEncabezado: number;
  cuenta: number;
  nombreCuenta: number;
  municipio: number;
  centro: number;
  nombreCentro: number;
  fecha: number;
  modo: "debito_credito" | "importe";
  debito: number;
  credito: number;
  importe: number;
};

export const ROLES_AUXILIAR_ICA = ["cuenta", "nombreCuenta", "municipio", "centro", "nombreCentro", "fecha", "debito", "credito", "importe"] as const;
export type RolAuxiliarIca = (typeof ROLES_AUXILIAR_ICA)[number];

export const ETIQUETA_ROL_AUXILIAR_ICA: Record<RolAuxiliarIca, string> = {
  cuenta: "Cuenta",
  nombreCuenta: "Nombre de la cuenta",
  municipio: "Municipio o ciudad",
  centro: "Centro de costo",
  nombreCentro: "Nombre del centro",
  fecha: "Fecha o mes",
  debito: "Débito",
  credito: "Crédito",
  importe: "Valor neto",
};

/** Las columnas que cuentan según cómo vienen los valores. */
export function rolesDelMapeoIca(modo: MapeoAuxiliarIca["modo"]): RolAuxiliarIca[] {
  return ROLES_AUXILIAR_ICA.filter((r) => (modo === "importe" ? r !== "debito" && r !== "credito" : r !== "importe"));
}

/** Qué le falta al mapeo para leer el archivo, o null si está completo. */
export function problemaMapeoAuxiliarIca(m: MapeoAuxiliarIca): string | null {
  if (m.cuenta === 0) return "Indica la columna de la cuenta.";
  if (m.modo === "importe" && m.importe === 0) return "Indica la columna del valor neto.";
  if (m.modo === "debito_credito" && (m.debito === 0 || m.credito === 0)) return "Indica la columna del débito y la del crédito.";
  if (m.municipio === 0 && m.centro === 0) return "Indica la columna del municipio o la del centro de costo: sin una de las dos no se sabe dónde se vendió.";
  const usadas = rolesDelMapeoIca(m.modo).map((r) => m[r]).filter((c) => c > 0);
  if (new Set(usadas).size !== usadas.length) return "Una misma columna no puede cumplir dos papeles.";
  return null;
}

/** Los títulos de las columnas elegidas: con ellos se recuerda el mapeo del cliente. */
export type TitulosMapeoIca = Partial<Record<RolAuxiliarIca, string>>;

/** Lo que se guarda con cada archivo (`mapeo_json`) para proponerlo en el siguiente del cliente. */
export type MapeoGuardadoIca = { modo: MapeoAuxiliarIca["modo"]; titulos: TitulosMapeoIca };

/** Una hoja del archivo, para elegirla y comprobar sus columnas. */
export type HojaAuxiliarIca = {
  nombre: string;
  filaEncabezado: number;
  encabezados: string[];
  muestra: string[][];
  mapeo: MapeoAuxiliarIca;
  /** Las columnas son las del último archivo del cliente. */
  recordado: boolean;
};
export type VistaPreviaAuxiliarIca = { hojas: HojaAuxiliarIca[]; hojaSugerida: string };

/** Un renglón agregado. `valor` en pesos con dos decimales, el ingreso en positivo. */
export type FilaAuxiliarIca = {
  cuenta: string;
  nombreCuenta: string | null;
  centro: string | null;
  nombreCentro: string | null;
  /** Como viene en el archivo. */
  municipio: string | null;
  /** null = el archivo no dice de qué mes es. */
  mes: number | null;
  valor: string;
};

// ---------------------------------------------------------------------------------------------
// Meses que cubre cada archivo
// ---------------------------------------------------------------------------------------------

export type RangoMesesIca = { mesDesde: number; mesHasta: number };

export const textoRangoMesesIca = (r: RangoMesesIca): string =>
  r.mesDesde === r.mesHasta ? nombreMes(r.mesDesde) : `${nombreMes(r.mesDesde)} a ${nombreMes(r.mesHasta)}`;

/** Por qué no se puede agregar un archivo con esos meses al cargue, o null si cabe. */
export function problemaRangoAuxiliarIca(
  rango: RangoMesesIca,
  mesCorte: number,
  conFecha: boolean,
  yaCargados: readonly (RangoMesesIca & { nombreArchivo: string })[],
): string | null {
  if (rango.mesDesde > rango.mesHasta) return "El mes inicial es posterior al final.";
  const corte = nombreMes(mesCorte);
  if (rango.mesDesde > mesCorte) return `El archivo empieza en ${nombreMes(rango.mesDesde)} y el cargue corta en ${corte}.`;
  // Con fecha, lo posterior al corte se aparta; sin ella no hay cómo separarlo.
  if (!conFecha && rango.mesHasta > mesCorte) {
    return `El archivo llega hasta ${nombreMes(rango.mesHasta)} y el cargue corta en ${corte}. Como no trae fecha, no se puede separar: pídelo cortado a ${corte}.`;
  }
  const cruza = yaCargados.find((c) => c.mesDesde <= rango.mesHasta && rango.mesDesde <= c.mesHasta);
  if (cruza) return `«${cruza.nombreArchivo}» ya trae ${textoRangoMesesIca(cruza)}: los meses se contarían dos veces. Quítalo primero si este lo reemplaza.`;
  return null;
}

/** Los meses de enero al corte que ningún archivo trae. */
export function mesesSinAuxiliarIca(cargados: readonly RangoMesesIca[], mesCorte: number): number[] {
  return Array.from({ length: mesCorte }, (_, i) => i + 1).filter((m) => !cargados.some((c) => c.mesDesde <= m && m <= c.mesHasta));
}
