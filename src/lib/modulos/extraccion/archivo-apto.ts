// ¿Este archivo sirve para el módulo? — puro, sin BD.
//
// Un archivo puede leerse sin un solo error y aun así no servir: un asiento contable en vez de la
// nómina, los proveedores con su saldo y sin facturas, un balance. Antes se sabía después de armar el
// mapeo; aquí se dice al subirlo, con el motivo y el texto para pedirle el correcto al cliente.
//
// La regla es avisar de menos: rechazar un archivo bueno detiene a alguien que sí podía trabajar. Por
// eso cada motivo exige evidencia de lo que SÍ trae el archivo, no solo la falta de una columna, y
// quien lee con un patrón que coincide no pasa por aquí: un administrador ya aprobó ese formato.
import type { GridHoja } from "@/lib/balance/extraccion/ingesta";
import type { DescriptorModulo } from "../descriptores";
import { tipoFormatoSugerido } from "../cartera/tipo-formato";
import type { SpecModulo } from "./esquema";
import { clasificarHoja, type SeleccionHoja } from "./seleccion-hoja";
import { senalesDeHoja, type SenalesHoja } from "./senales-archivo";

export type MotivoArchivo = "balance" | "sin_documento" | "sin_nomina" | "asiento" | "movimientos" | "contrapartidas";

export type AvisoArchivo = {
  motivo: MotivoArchivo;
  /** `bloquea`: no se lee ni se crea el patrón. `accion`: se confirma ahí mismo. `informativa`: solo avisa. */
  nivel: "bloquea" | "accion" | "informativa";
  titulo: string;
  detalle: string;
  /** El texto para pedirle el archivo correcto al cliente; `null` cuando no hay que pedir otro. */
  solicitud: string | null;
};

/** Los dos lados de un asiento se cancelan; se admite el redondeo y alguna celda ilegible. */
const DIFERENCIA_ASIENTO = 0.01;
/** Con menos clases de cuenta que estas, un «saldo inicial / saldo final» puede ser el de un kardex. */
const CLASES_DE_BALANCE = 3;
const MINIMO_ACTIVOS = 3;

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** «31 de diciembre de 2025» y «de enero a diciembre de 2025», o lo mismo sin fecha si no se conoce el mes. */
function fechasDe(corte: string | null): { alCorte: string; delPeriodo: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(corte ?? "");
  if (!m) return { alCorte: "a la fecha de corte", delPeriodo: "del año hasta la fecha de corte" };
  const [anio, mes] = [Number(m[1]), Number(m[2])];
  const dia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return {
    alCorte: `al ${dia} de ${MESES[mes - 1]} de ${anio}`,
    delPeriodo: mes === 1 ? `de enero de ${anio}` : `de enero a ${MESES[mes - 1]} de ${anio}`,
  };
}

/** Lo que cada módulo necesita, escrito para quien lo va a exportar de su aplicativo. */
function loQueSeNecesita(descriptor: DescriptorModulo, corte: string | null): string {
  const { alCorte, delPeriodo } = fechasDe(corte);
  switch (descriptor.codigo) {
    case "CAR":
      return `Para conciliar necesitamos el auxiliar con corte ${alCorte}, con una fila por factura: NIT, cliente, número de documento, fecha, vencimiento y saldo. También sirve el reporte por edades.`;
    case "CXP":
      return `Para conciliar necesitamos el auxiliar con corte ${alCorte}, con una fila por factura: NIT, proveedor, número de documento, fecha, vencimiento y saldo. También sirve el reporte por edades.`;
    case "NOM":
      return `Para conciliar necesitamos el reporte de nómina ${delPeriodo}, con una fila por empleado y concepto: cédula, empleado, concepto, devengo o deducción y mes.`;
    case "AFI":
      return `Para conciliar necesitamos el listado de activos fijos con corte ${alCorte}, con una fila por activo: placa o código, descripción, grupo o cuenta, fecha de compra, costo, depreciación acumulada y valor neto.`;
    case "ING":
      return `Para conciliar necesitamos el detalle de las ventas ${delPeriodo}, con una fila por factura o por producto: fecha, número de documento, cliente, concepto o cuenta y valor sin impuestos.`;
    default:
      return `Para conciliar necesitamos el listado de existencias con corte ${alCorte}, con una fila por producto: código, descripción, grupo o línea, cantidad, costo unitario y valor total.`;
  }
}

const lista = (partes: readonly string[]): string => (partes.length <= 1 ? partes.join("") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`);

export function esAsientoContable(senales: Pick<SenalesHoja, "partidaDoble" | "fechas">): boolean {
  if (!senales.partidaDoble || senales.fechas === 0) return false;
  const { debitos, creditos } = senales.partidaDoble;
  return debitos > 0 && creditos > 0 && Math.abs(debitos - creditos) <= DIFERENCIA_ASIENTO * Math.max(debitos, creditos);
}

const traeDocumento = (s: SenalesHoja): boolean => (s.columnas.documento ?? 0) >= 1 || s.posibleDocumento || s.edades >= 1 || s.fechas > 0;

/**
 * ¿La hoja es un balance? En Cartera, CxP y Nómina basta su firma (saldo inicial, movimientos y saldo
 * final). En los demás módulos esa firma también la tiene un kardex o un reporte de activos: además
 * tiene que traer cuentas de tres clases o más.
 */
function esBalance(descriptor: DescriptorModulo, hoja: GridHoja, clase: string | undefined, senales: () => SenalesHoja): boolean {
  if ((clase ?? clasificarHoja(descriptor, hoja).clase) !== "balance") return false;
  if (descriptor.crucePorTercero.detalleTercero === true || descriptor.nomina != null) return true;
  return new Set(Object.keys(senales().cuentas).map((c) => c[0])).size >= CLASES_DE_BALANCE;
}

/**
 * El aviso sobre la hoja que se va a leer, o `null` si el archivo sirve. Solo mira las demás hojas
 * cuando la elegida no alcanza: si otra trae los documentos, se nombra para escogerla.
 */
export function avisoDelArchivo(
  descriptor: DescriptorModulo,
  hojas: readonly GridHoja[],
  hoja: GridHoja,
  opciones: { seleccion?: SeleccionHoja | null; corte?: string | null; nombreArchivo?: string | null } = {},
): AvisoArchivo | null {
  const { seleccion = null, corte = null } = opciones;
  const nombre = opciones.nombreArchivo?.trim();
  const elArchivo = nombre ? `El archivo «${nombre}»` : "El archivo que recibimos";
  const pedir = (trae: string) => `${elArchivo} ${trae} ${loQueSeNecesita(descriptor, corte)}`;
  const claseDe = (h: GridHoja) => seleccion?.puntajes.find((p) => p.nombre === h.nombre)?.clase;
  let medidas: SenalesHoja | null = null;
  const senales = () => (medidas ??= senalesDeHoja(descriptor, hoja));
  const otraHoja = (sirve: (h: GridHoja) => boolean) => hojas.find((h) => h.nombre !== hoja.nombre && !h.oculta && sirve(h))?.nombre ?? null;

  if (esBalance(descriptor, hoja, claseDe(hoja), senales)) {
    const otra = otraHoja((h) => claseDe(h) === "auxiliar");
    return {
      motivo: "balance",
      nivel: "bloquea",
      titulo: otra ? `La hoja «${hoja.nombre}» es un balance` : "Este archivo es un balance, no el detalle del módulo",
      detalle: otra
        ? `Trae saldo inicial, débitos, créditos y saldo final por cuenta. Escoge la hoja «${otra}», que sí parece el detalle.`
        : "Trae saldo inicial, débitos, créditos y saldo final por cuenta. Si es el balance del cliente, cárgalo en Balance.",
      solicitud: otra ? null : pedir("es un balance: trae el saldo de cada cuenta, no el detalle."),
    };
  }

  if (descriptor.crucePorTercero.detalleTercero === true) {
    const s = senales();
    if ((s.columnas[descriptor.crucePorTercero.rolClave ?? "nit"] ?? 0) < 1 || traeDocumento(s)) return null;
    const quien = descriptor.codigo === "CXP" ? "proveedor" : "cliente";
    const otra = otraHoja((h) => ["auxiliar", "otra"].includes(claseDe(h) ?? clasificarHoja(descriptor, h).clase) && traeDocumento(senalesDeHoja(descriptor, h)));
    return {
      motivo: "sin_documento",
      nivel: "bloquea",
      titulo: `${otra ? `La hoja «${hoja.nombre}»` : "Este archivo"} solo trae el saldo de cada ${quien}`,
      detalle: "No trae facturas ni rangos de vencimiento, así que no hay qué conciliar por tercero."
        // Puede ser otra cartera del mismo libro (PLASMAR: pesos y dólares): el texto para pedir se conserva.
        + (otra ? ` La hoja «${otra}» sí los trae: escógela si es la que corresponde.` : ""),
      solicitud: pedir(`trae solo el NIT y el saldo de cada ${quien}.`),
    };
  }

  if (descriptor.nomina && esAsientoContable(senales())) {
    return {
      motivo: "asiento",
      nivel: "accion",
      titulo: "Parece el asiento contable de la nómina, no la nómina",
      detalle: "Los débitos y los créditos de sus cuentas se cancelan. Conciliarlo contra el balance compara la contabilidad con ella misma.",
      solicitud: pedir("es el comprobante contable de la nómina: trae los débitos y créditos por cuenta, no lo liquidado a cada empleado."),
    };
  }

  if (descriptor.codigo === "AFI") {
    const { activos } = senales();
    if (!activos || activos.placas < MINIMO_ACTIVOS || activos.renglones < 2 || activos.fechas < 2) return null;
    return {
      motivo: "movimientos",
      nivel: "informativa",
      titulo: "Trae los movimientos de cada activo, no su saldo",
      detalle: `El mismo activo se repite con fechas distintas (${activos.renglones} renglones por activo). Solo cuadra con el balance si están todos desde la compra; si son los del período, pide el listado con el saldo.`,
      solicitud: pedir("trae los movimientos de cada activo en el período, no su saldo."),
    };
  }

  if (descriptor.codigo === "ING") {
    const { cuentas } = senales();
    const ajenas = Object.keys(cuentas).filter((c) => c[0] !== "4").sort();
    if (ajenas.length === 0 || !Object.keys(cuentas).some((c) => c[0] === "4")) return null;
    const renglones = ajenas.reduce((n, c) => n + cuentas[c], 0);
    return {
      motivo: "contrapartidas",
      nivel: "informativa",
      titulo: "Trae cuentas que no son de ingreso",
      detalle: `${renglones.toLocaleString("es-CO")} ${renglones === 1 ? "renglón es" : "renglones son"} de ${ajenas.length === 1 ? "la cuenta" : "las cuentas"} ${lista(ajenas.slice(0, 6))}${ajenas.length > 6 ? " y otras" : ""}: la otra parte del registro de la venta. Tenlo en cuenta al comparar el total con el del archivo.`,
      solicitud: null,
    };
  }
  return null;
}

/** Nómina: ninguna hoja del libro es la nómina (un libro auxiliar, una lista de empleados). */
export function avisoSinNomina(descriptor: DescriptorModulo, opciones: { corte?: string | null; nombreArchivo?: string | null } = {}): AvisoArchivo {
  const nombre = opciones.nombreArchivo?.trim();
  return {
    motivo: "sin_nomina",
    nivel: "bloquea",
    titulo: "Este archivo no trae una hoja de nómina",
    detalle: "No se encontró el detalle por concepto con su valor, devengo o deducción. Si es la relación de conceptos, cárgala en Configuración › Conceptos de nómina; si es un balance, en Balance.",
    solicitud: `${nombre ? `El archivo «${nombre}»` : "El archivo que recibimos"} no trae el detalle de la nómina. ${loQueSeNecesita(descriptor, opciones.corte ?? null)}`,
  };
}

/** ¿El mapeo ya responde el aviso? Señalar el documento o los rangos basta en Cartera y CxP. */
export function avisoResuelto(aviso: AvisoArchivo, spec: Pick<SpecModulo, "tipoFormato" | "nivel" | "columnas" | "familias" | "edadesModo" | "asientoConfirmado">): boolean {
  if (aviso.motivo === "sin_documento") return (spec.columnas.documento ?? 0) >= 1 || tipoFormatoSugerido(spec) !== "cuenta_tercero";
  return aviso.motivo === "asiento" && spec.asientoConfirmado === true;
}

/**
 * Lo que impide guardar un mapeo sobre este archivo, o `null`. Es la versión del servidor de lo que
 * enseña el aviso: el balance no se guarda, y el asiento contable solo con la confirmación. (La falta
 * de documento ya la impide el tipo de formato.)
 */
export function impedimentoArchivo(descriptor: DescriptorModulo, hojas: readonly GridHoja[], hoja: GridHoja, spec: SpecModulo): string | null {
  if (descriptor.crucePorTercero.detalleTercero === true) {
    return clasificarHoja(descriptor, hoja).clase === "balance" ? `La hoja «${hoja.nombre}» es un balance, no el detalle del módulo.` : null;
  }
  const aviso = avisoDelArchivo(descriptor, hojas, hoja);
  if (aviso?.motivo === "balance") return `${aviso.titulo}. ${aviso.detalle}`;
  if (aviso?.motivo === "asiento" && !avisoResuelto(aviso, spec)) {
    return "La muestra parece el asiento contable de la nómina. Si el cliente no tiene otro reporte, confírmalo antes de guardar.";
  }
  return null;
}
