// Edición a mano de UN concepto de nómina desde /config/conceptos-nomina (botón «Editar» de la tabla).
//
// Se cambian el nombre, el grupo de cuenta contable, el centro de costo y las cuentas del concepto;
// el código (la llave con que se lee el archivo de nómina) y su dimensión («Agrupar por») no. Cada
// cuenta es un par cuenta del cliente → cuenta Russell de 6:
//  - un par que el concepto YA tenía se guarda tal como está (no se vuelve a validar ni a deducir:
//    así no se pierde una cuenta «sin Russell» ni una cuenta antigua al cambiar solo el nombre);
//  - un par nuevo con cuenta Russell elegida se valida contra la cédula de Nómina;
//  - un par nuevo sin cuenta Russell («automática») se resuelve como en la carga masiva.
//
// Puro: sin BD. La Server Action `editarConceptoNomina` resuelve y escribe.

import { digitosCuenta, esCuentaComodin } from "./homologacion";

/** Una fila de hoy del concepto en `consolidacion_modulo_cliente` (una por cuenta). */
export type FilaConceptoActual = {
  cuentaCliente: string;
  cuenta4: string;
  cuenta6: string;
  grupo: string | null;
  subcuentaPuc: string | null;
};

/** Una cuenta tal como queda en el formulario: dígitos; `russell` vacío = automática / sin Russell. */
export type CuentaEditada = { cuentaCliente: string; russell: string };

/** Lo que envía el modal de edición (lo valida `EditarConceptoNominaSchema`). */
export type EditarConceptoNominaInput = {
  clienteId: number;
  /** Llave del concepto: no cambia. */
  codigo: string;
  agruparPor: "codigo" | "concepto" | "cuenta";
  /** Capa de la memoria que se edita: el catálogo cargado o lo asignado en el Consolidado. */
  capa: "catalogo" | "manual";
  /** Centro de costo de hoy ('' = a todos): identifica el concepto. */
  agrupadorActual: string;
  /** Centro de costo nuevo ('' = a todos). */
  agrupador: string;
  /** Nombre ('' = sin nombre). */
  descripcion: string;
  /** Id del grupo RF-NOM-02; '' = sugerir por la subcuenta o el nombre. */
  grupo: string;
  cuentas: CuentaEditada[];
};

export type PlanEdicionConcepto =
  | { ok: false; message: string }
  | {
      ok: true;
      /** Filas de hoy que el formulario conserva sin cambios. */
      conservadas: FilaConceptoActual[];
      /** Pares nuevos o cambiados, en el orden del formulario. */
      nuevas: CuentaEditada[];
    };

/** La cuenta Russell que la pantalla muestra de una fila de hoy: la de 6 o, en filas antiguas, la de 4. */
export function russellDeFila(f: Pick<FilaConceptoActual, "cuenta4" | "cuenta6">): string {
  return f.cuenta6 || f.cuenta4;
}

/**
 * Separa las cuentas del formulario en las que se conservan y las que hay que resolver, y valida
 * lo que no depende de la BD: al menos una cuenta, cuentas del cliente de 6 dígitos o más y que no
 * sean comodines del ERP, cuenta Russell de 6. Las filas vacías se ignoran y los pares repetidos
 * cuentan una vez.
 */
export function planEdicionConcepto(actuales: readonly FilaConceptoActual[], cuentas: readonly CuentaEditada[]): PlanEdicionConcepto {
  const conservadas: FilaConceptoActual[] = [];
  const nuevas: CuentaEditada[] = [];
  const vistos = new Set<string>();
  for (const [i, c] of cuentas.entries()) {
    const cuentaCliente = digitosCuenta(c.cuentaCliente);
    const russell = digitosCuenta(c.russell);
    if (!cuentaCliente && !russell) continue;
    const n = i + 1;
    if (cuentaCliente && cuentaCliente.length < 6) {
      return { ok: false, message: `Cuenta ${n}: la cuenta del cliente «${c.cuentaCliente.trim()}» debe tener al menos 6 dígitos.` };
    }
    if (cuentaCliente && esCuentaComodin(cuentaCliente)) {
      return { ok: false, message: `Cuenta ${n}: «${cuentaCliente}» es un comodín del ERP, no una cuenta contable.` };
    }
    const actual = actuales.find((f) => f.cuentaCliente === cuentaCliente && russellDeFila(f) === russell);
    if (russell && russell.length !== 6 && !actual) {
      return { ok: false, message: `Cuenta ${n}: la cuenta Russell debe tener 6 dígitos.` };
    }
    const clave = `${cuentaCliente}|${russell}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    if (actual) conservadas.push(actual);
    else nuevas.push({ cuentaCliente, russell });
  }
  if (conservadas.length + nuevas.length === 0) {
    return { ok: false, message: "El concepto necesita al menos una cuenta. Para quitarlo, usa la papelera." };
  }
  return { ok: true, conservadas, nuevas };
}

/**
 * Filas que se escriben, sin repetir la llave única de la tabla (cuenta de 4, de 6 y del cliente):
 * una cuenta nueva que resuelve igual que una conservada no se duplica.
 */
export function sinFilasRepetidas<T extends { cuenta4: string; cuenta6: string; cuentaCliente: string }>(filas: readonly T[]): T[] {
  const vistas = new Set<string>();
  return filas.filter((f) => {
    const clave = `${f.cuenta4}|${f.cuenta6}|${f.cuentaCliente}`;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}
