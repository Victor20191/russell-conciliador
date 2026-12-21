// Conversión de los importes de las declaraciones de ICA — puro, sin BD.
//
// La IA transcribe el valor tal como está impreso (PROMPT §6.2) y el código lo convierte. Cada
// municipio escribe los números a su manera, y uno mismo cambia de formato entre bimestres:
//   «3.671.000», «3,671,000», «$61,000.00», «$ 4.319.011», «441,218,129.0», «8641000»,
//   «-3.589.000», «$.00», «(1.000)».
// Regla: con los dos separadores, el último es el decimal. Con uno solo, si se repite es de miles;
// si aparece una vez, es de miles cuando le siguen exactamente tres dígitos y decimal cuando le
// siguen uno o dos. Lo que no encaja en ninguna forma es ambiguo y devuelve null: es mejor pedirle
// el valor al usuario que inventarlo.

/** Grupos de miles bien formados: el primero de 1 a 3 dígitos y los demás de 3. */
function gruposDeMiles(entera: string, separador: string): string | null {
  const grupos = entera.split(separador);
  if (grupos.length === 1) return /^\d+$/.test(entera) ? entera : null;
  const [primero, ...resto] = grupos;
  if (!/^\d{1,3}$/.test(primero ?? "")) return null;
  if (!resto.every((g) => /^\d{3}$/.test(g))) return null;
  return grupos.join("");
}

/** Redondea a centavos sin arrastrar el error binario (0.1 + 0.2). */
function aCentavos(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Importe con su signo, o null si el texto está vacío o es ambiguo. Admite el signo pesos, «COP»,
 * espacios, el menos al inicio o al final y los paréntesis contables.
 */
export function convertirImporte(texto: string | null | undefined): number | null {
  let t = String(texto ?? "")
    .replace(/[\s ]+/g, "")
    .replace(/[−–—]/g, "-")
    .replace(/^COP|COP$/i, "")
    .replace(/\$/g, "");
  if (t === "") return null;
  let negativo = false;
  if (/^\(.*\)$/.test(t)) {
    negativo = true;
    t = t.slice(1, -1);
  }
  if (t.startsWith("-")) {
    negativo = !negativo;
    t = t.slice(1);
  } else if (t.endsWith("-")) {
    negativo = !negativo;
    t = t.slice(0, -1);
  }
  t = t.replace(/\$/g, "");
  if (t === "" || !/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null;

  const ultimoPunto = t.lastIndexOf(".");
  const ultimaComa = t.lastIndexOf(",");
  let entera: string;
  let decimales = "";

  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    // Los dos: el último es el decimal y el otro, de miles.
    const decimal = ultimoPunto > ultimaComa ? "." : ",";
    const miles = decimal === "." ? "," : ".";
    const pos = Math.max(ultimoPunto, ultimaComa);
    decimales = t.slice(pos + 1);
    if (!/^\d{1,2}$/.test(decimales)) return null;
    const sinMiles = gruposDeMiles(t.slice(0, pos), miles);
    if (sinMiles == null) return null;
    entera = sinMiles;
  } else if (ultimoPunto >= 0 || ultimaComa >= 0) {
    const sep = ultimoPunto >= 0 ? "." : ",";
    const veces = t.split(sep).length - 1;
    if (veces > 1) {
      const sinMiles = gruposDeMiles(t, sep);
      if (sinMiles == null) return null;
      entera = sinMiles;
    } else {
      const [izq = "", der = ""] = t.split(sep);
      if (/^\d{3}$/.test(der) && /^\d{1,3}$/.test(izq)) {
        entera = izq + der; // «3,671» o «4.559»: miles
      } else if (/^\d{1,2}$/.test(der) && /^\d*$/.test(izq)) {
        entera = izq === "" ? "0" : izq; // «61000.00», «$.00»
        decimales = der;
      } else {
        return null;
      }
    }
  } else {
    entera = t;
  }

  const valor = aCentavos(Number(`${entera}.${decimales || "0"}`));
  if (!Number.isFinite(valor)) return null;
  return negativo && valor !== 0 ? -valor : valor;
}

/**
 * «3.671.000,00»: siempre con dos decimales, para las columnas que mezclan cifras con centavos (el
 * auxiliar, el balance) y sin ellos (las declaraciones). Así los miles y los decimales quedan alineados.
 */
export function formatoCentavosIca(valor: number): string {
  return (valor || 0).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** «3.671.000» con separador de miles de Colombia, para mensajes y pantallas. */
export function formatoPesosIca(valor: number): string {
  const entero = Number.isInteger(valor);
  return valor.toLocaleString("es-CO", { minimumFractionDigits: entero ? 0 : 2, maximumFractionDigits: 2 });
}
