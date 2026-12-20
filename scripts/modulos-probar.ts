// Mide la SUGERENCIA del patrón inicial de los módulos con el código ACTUAL, sin tocar la base de
// datos ni llamar a ningún modelo de IA.
//
//   npm run modulos:probar                                banco completo
//   npm run modulos:probar -- --solo KONDOR               solo los casos que contengan ese texto
//   npm run modulos:probar -- --variantes                 mide además «Probar variantes» (tarda más)
//   npm run modulos:probar -- --fijar                     deja esta medición como línea base
//   npm run modulos:probar -- "<archivo>" --modulo CAR    un archivo suelto [--hoja "<nombre>"]
//
// Con el banco, compara campo por campo lo que el sistema propone con el mapeo que terminó siendo
// correcto, dice en qué archivos el total ya cuadra y qué mejoró o retrocedió contra la línea base.
// Sale con código 1 si algo retrocedió.
//
// Con un archivo suelto, muestra la hoja y las columnas propuestas con su título, las filas que
// suman y el total: sirve para revisar un formato nuevo antes de crear el patrón.
//
// El banco vive en `outputs/banco-patrones/` (fuera de Git: son archivos de clientes):
//   casos.json         los casos (`CasoBancoSchema`, src/lib/modulos/banco/comparar-mapeo.ts)
//   archivos/          los archivos originales
//   no-aptos.json      archivos que no sirven para su módulo (`CasoNoAptoSchema`): el sistema debe decirlo
//   linea-base.json    la medición contra la que se compara
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { ingerir, type GridHoja } from "../src/lib/balance/extraccion/ingesta";
import {
  cambiosContra,
  CasoBancoSchema,
  CasoNoAptoSchema,
  columnaDeLetra,
  compararColumnas,
  letraEnExcel,
  resumirBanco,
  SIN_MAPEAR,
  TOLERANCIA_TOTAL,
  type CasoBanco,
  type ResultadoCaso,
} from "../src/lib/modulos/banco/comparar-mapeo";
import { descriptorModulo, modulosSoportados, type DescriptorModulo } from "../src/lib/modulos/descriptores";
import type { SpecModulo } from "../src/lib/modulos/extraccion/esquema";
import { conModoTercero } from "../src/lib/modulos/cartera/modo-tercero";
import { avisoDelArchivo } from "../src/lib/modulos/extraccion/archivo-apto";
import { convieneProbarVariantes } from "../src/lib/modulos/extraccion/diagnostico-mapeo";
import { hojaSugerida } from "../src/lib/modulos/extraccion/seleccion-hoja";
import { sugerirSpec } from "../src/lib/modulos/extraccion/sugerir";
import { transformarModulo } from "../src/lib/modulos/extraccion/transformar";
import { preguntasCargaDeModulo, respuestasCargaDeFormulario } from "../src/lib/modulos/mapeo-de-carga";
import { conRespuestasRecomendadas } from "../src/lib/modulos/patrones/propuesta-completa";
import { probarVariantesMapeo } from "../src/lib/modulos/patrones/variantes-mapeo";
import { camposRespuestasPrueba, RESPUESTAS_PRUEBA_INICIALES } from "../src/lib/modulos/respuestas-carga-prueba";

const BANCO = join(process.cwd(), "outputs", "banco-patrones");
const LINEA_BASE = join(BANCO, "linea-base.json");

function leerArgs(argv: string[]) {
  const posicionales: string[] = [];
  const opciones = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { posicionales.push(a); continue; }
    const siguiente = argv[i + 1];
    if (siguiente != null && !siguiente.startsWith("--")) { opciones.set(a.slice(2), siguiente); i++; }
    else opciones.set(a.slice(2), true);
  }
  return { posicionales, opciones };
}

const pesos = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });

async function hojasDe(ruta: string): Promise<GridHoja[]> {
  const bytes = readFileSync(ruta);
  const ingesta = await ingerir(new Uint8Array(bytes).slice().buffer as ArrayBuffer, basename(ruta));
  if (ingesta.modo !== "tabular") throw new Error("no es un archivo tabular");
  return ingesta.hojas;
}

/**
 * Lo que leería el sistema con su propia propuesta: las filas que suman y su total. Se aplican las
 * mismas respuestas que el editor deja marcadas en un patrón nuevo (NIT y totales).
 */
function leerConPropuesta(descriptor: DescriptorModulo, spec: SpecModulo, hoja: GridHoja): { filas: number; total: number } {
  const lectura = transformarModulo(descriptor, conRespuestasRecomendadas(descriptor, hoja, spec), hoja);
  const movimientos = lectura.filas.filter((f) => f.tipoFila === "movimiento" && !f.omitida);
  return { filas: movimientos.length, total: movimientos.reduce((s, f) => s + f.valor, 0) };
}

/** El mapeo correcto del caso, con las respuestas del editor. */
function mapeoCorrecto(descriptor: DescriptorModulo, hoja: GridHoja, caso: CasoBanco): SpecModulo {
  const sugerido = sugerirSpec(descriptor, hoja);
  const columnas = { ...sugerido.columnas };
  for (const [rol, letras] of Object.entries(caso.columnas)) {
    const aceptadas = letras.split("|").map((l) => (l === SIN_MAPEAR ? 0 : columnaDeLetra(l) - (hoja.columnaInicial ?? 0)));
    if (!aceptadas.includes(columnas[rol] ?? 0)) columnas[rol] = aceptadas[0];
  }
  const spec = conRespuestasRecomendadas(descriptor, hoja, { ...sugerido, columnas });
  const modo = caso.ajustes?.terceroModo;
  return modo === "cabecera" || modo === "columna" ? conModoTercero(spec, modo) : spec;
}

/**
 * «Probar variantes»: con el mapeo correcto no debe proponer otro total, y sin la columna del valor
 * debe volver a encontrarlo.
 */
async function medirVariantes(casos: readonly CasoBanco[]): Promise<string[]> {
  const fallas: string[] = [];
  let danados = 0;
  let recuperados = 0;
  console.log("\nProbar variantes");
  for (const caso of casos) {
    const descriptor = descriptorModulo(caso.modulo)!;
    const hojas = await hojasDe(join(BANCO, caso.archivo));
    const hoja = hojas.find((h) => h.nombre === caso.hoja)!;
    const correcto = mapeoCorrecto(descriptor, hoja, caso);
    const buscar = async (spec: SpecModulo) => {
      const campos = new FormData();
      for (const [k, v] of Object.entries(camposRespuestasPrueba(preguntasCargaDeModulo(descriptor), spec, RESPUESTAS_PRUEBA_INICIALES))) campos.set(k, v);
      const r = await probarVariantesMapeo({ descriptor, hojas, spec, carga: { respuestas: respuestasCargaDeFormulario(campos), conPatron: true }, proponer: true, archivoCompleto: true, nombreArchivo: caso.archivo });
      return { ...r, variantes: convieneProbarVariantes(r.actual.diagnostico) ? r.variantes : [] };
    };
    const cuadra = (total: number) => caso.total == null || Math.abs(total - caso.total) <= TOLERANCIA_TOTAL;
    const bueno = await buscar(correcto);
    const otros = bueno.variantes.filter((v) => !cuadra(v.diagnostico.total));
    for (const v of otros) fallas.push(`${caso.id}: con el mapeo correcto propone otro total, ${pesos(v.diagnostico.total)}`);
    const roto = await buscar({ ...correcto, columnas: { ...correcto.columnas, [descriptor.valor]: 0 } });
    let detalle = "sin la columna del valor lee igual";
    if (!cuadra(roto.actual.diagnostico.total)) {
      danados++;
      const i = roto.variantes.findIndex((v) => cuadra(v.diagnostico.total));
      if (i >= 0) recuperados++;
      detalle = i >= 0 ? `sin la columna del valor la encuentra (${i + 1} de ${roto.variantes.length})` : `sin la columna del valor no la encuentra (propone ${roto.variantes.length})`;
    }
    console.log(`   ${caso.id.padEnd(22)} ${bueno.actual.diagnostico.veredicto.padEnd(10)} propone ${bueno.variantes.length} · ${detalle} · ${bueno.lecturas + roto.lecturas} lecturas`);
  }
  console.log(`   Propone un total distinto del correcto en ${fallas.length} archivos; encuentra la columna del valor en ${recuperados} de ${danados}.`);
  return fallas;
}

async function medirBanco(opciones: Map<string, string | true>): Promise<number> {
  const rutaCasos = join(BANCO, "casos.json");
  if (!existsSync(rutaCasos)) {
    console.error(`No está el banco de casos (${rutaCasos}). Vive solo en el equipo donde se armó: no se versiona.`);
    return 2;
  }
  const solo = opciones.get("solo");
  const casos = z.array(CasoBancoSchema).parse(JSON.parse(readFileSync(rutaCasos, "utf8")))
    .filter((c) => typeof solo !== "string" || c.id.toLowerCase().includes(solo.toLowerCase()));
  const resultados: ResultadoCaso[] = [];
  // «¿Este archivo sirve?»: ninguno de los buenos puede quedar detenido.
  const fallasAptitud: string[] = [];
  for (const caso of casos) {
    const descriptor = descriptorModulo(caso.modulo)!;
    const hojas = await hojasDe(join(BANCO, caso.archivo));
    const propuesta = hojaSugerida(descriptor, hojas);
    const hoja = hojas.find((h) => h.nombre === caso.hoja);
    if (!hoja) throw new Error(`${caso.id}: el archivo no tiene la hoja «${caso.hoja}».`);
    // Las columnas se juzgan sobre la hoja correcta: la hoja equivocada ya cuenta aparte.
    const spec = sugerirSpec(descriptor, hoja);
    const { campos, aciertos, errores } = compararColumnas(caso.columnas, spec.columnas, hoja.columnaInicial);
    const { filas, total } = leerConPropuesta(descriptor, spec, hoja);
    const cuadra = caso.total != null ? Math.abs(total - caso.total) <= TOLERANCIA_TOTAL : null;
    resultados.push({
      id: caso.id, modulo: caso.modulo, campos, aciertos, errores,
      hojaPropuesta: propuesta, hojaCorrecta: propuesta === caso.hoja,
      total: Math.round(total * 100) / 100, totalEsperado: caso.total ?? null, totalCuadra: cuadra,
    });
    const aviso = avisoDelArchivo(descriptor, hojas, hoja);
    if (aviso && aviso.nivel !== "informativa") fallasAptitud.push(`${caso.id} sirve y saldría «${aviso.titulo}»`);
    const estado = errores.length === 0 && propuesta === caso.hoja ? "sin corregir" : `${aciertos}/${campos}`;
    console.log(`\n${caso.id} · ${estado} · ${filas} filas · ${pesos(total)}${cuadra === false ? ` (debe dar ${pesos(caso.total!)})` : cuadra ? " ✓" : ""}`);
    if (propuesta !== caso.hoja) console.log(`   hoja: propone «${propuesta}», debe ser «${caso.hoja}»`);
    for (const e of errores) {
      const titulo = (letra: string) => {
        const c = letra === "-" ? -1 : [...letra].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 - (hoja.columnaInicial ?? 0);
        const texto = c >= 0 ? String(hoja.filas[spec.filaEncabezado - 1]?.[c] ?? "").trim() : "";
        return `${letra === "-" ? "sin mapear" : letra}${texto ? ` «${texto.slice(0, 32)}»` : ""}`;
      };
      console.log(`   ${e.rol}: propone ${titulo(e.propuesta)}, debe ser ${e.correcta.split("|").map(titulo).join(" o ")}`);
    }
  }

  console.log("\nMódulo   Campos bien        Archivos sin corregir   Totales que cuadran");
  for (const r of resumirBanco(resultados)) {
    console.log(
      `${r.modulo.padEnd(8)} ${`${r.aciertos}/${r.campos} (${Math.round((100 * r.aciertos) / Math.max(1, r.campos))} %)`.padEnd(18)} ${`${r.sinCorregir}/${r.casos}`.padEnd(23)} ${r.totalesQueCuadran}/${r.totales}`,
    );
  }

  const rutaNoAptos = join(BANCO, "no-aptos.json");
  const noAptos = (existsSync(rutaNoAptos) ? z.array(CasoNoAptoSchema).parse(JSON.parse(readFileSync(rutaNoAptos, "utf8"))) : [])
    .filter((c) => typeof solo !== "string" || c.id.toLowerCase().includes(solo.toLowerCase()));
  let reconocidos = 0;
  for (const caso of noAptos) {
    const descriptor = descriptorModulo(caso.modulo)!;
    const hojas = await hojasDe(join(BANCO, caso.archivo));
    const hoja = hojas.find((h) => h.nombre === hojaSugerida(descriptor, hojas));
    const motivo = hoja ? avisoDelArchivo(descriptor, hojas, hoja)?.motivo : undefined;
    if (motivo === caso.motivo) reconocidos++;
    else fallasAptitud.push(`${caso.id} debe dar «${caso.motivo}» y da «${motivo ?? "sirve"}»`);
  }
  console.log(`\n¿Sirve el archivo? Reconoce ${reconocidos} de ${noAptos.length} que no sirven; detiene por error ${fallasAptitud.filter((f) => f.includes(" sirve y saldría")).length} de ${casos.length} buenos.`);
  for (const falla of fallasAptitud) console.log(`   ${falla}`);

  const fallasVariantes = opciones.has("variantes") ? await medirVariantes(casos) : [];
  for (const falla of fallasVariantes) console.log(`   ${falla}`);

  let retrocesos = 0;
  if (existsSync(LINEA_BASE)) {
    const cambios = cambiosContra(JSON.parse(readFileSync(LINEA_BASE, "utf8")) as ResultadoCaso[], resultados);
    retrocesos = cambios.reduce((n, c) => n + c.retrocesos.length, 0);
    console.log(cambios.length === 0 ? "\nIgual que la línea base." : "\nContra la línea base:");
    for (const c of cambios) {
      if (c.mejoras.length) console.log(`   ${c.id} mejora: ${c.mejoras.join(", ")}`);
      if (c.retrocesos.length) console.log(`   ${c.id} RETROCEDE: ${c.retrocesos.join(", ")}`);
    }
  }
  if (opciones.has("fijar")) {
    if (typeof solo === "string") throw new Error("--fijar necesita el banco completo, sin --solo.");
    writeFileSync(LINEA_BASE, JSON.stringify(resultados, null, 1) + "\n");
    console.log("\nLínea base actualizada.");
    return 0;
  }
  return retrocesos > 0 || fallasAptitud.length > 0 || fallasVariantes.length > 0 ? 1 : 0;
}

async function probarArchivo(ruta: string, opciones: Map<string, string | true>): Promise<number> {
  const codigo = String(opciones.get("modulo") ?? "").toUpperCase();
  const descriptor = descriptorModulo(codigo);
  if (!descriptor) {
    console.error(`Di el módulo con --modulo: ${modulosSoportados().join(", ")}.`);
    return 2;
  }
  const hojas = await hojasDe(ruta);
  const pedida = opciones.get("hoja");
  const nombre = typeof pedida === "string" ? pedida : hojaSugerida(descriptor, hojas);
  const hoja = hojas.find((h) => h.nombre === nombre);
  if (!hoja) {
    console.error(`No hay una hoja «${nombre}». Hojas: ${hojas.map((h) => h.nombre).join(", ")}.`);
    return 2;
  }
  const spec = sugerirSpec(descriptor, hoja);
  const encabezado = hoja.filas[spec.filaEncabezado - 1] ?? [];
  console.log(`${descriptor.label} · hoja «${hoja.nombre}» de ${hojas.length} · encabezado en la fila ${hoja.filasFisicas?.[spec.filaEncabezado - 1] ?? spec.filaEncabezado}\n`);
  for (const rol of descriptor.columnas) {
    const columna = spec.columnas[rol.nombre] ?? 0;
    if (columna < 1 && !rol.requerido) continue;
    console.log(`${rol.etiqueta.padEnd(42)} ${columna >= 1 ? `${letraEnExcel(columna, hoja.columnaInicial)} · ${String(encabezado[columna - 1] ?? "(sin título)").trim()}` : "SIN MAPEAR"}`);
  }
  for (const e of spec.familias?.edades ?? []) console.log(`${"Rango de vencimiento".padEnd(42)} ${letraEnExcel(e.columna, hoja.columnaInicial)} · ${e.etiqueta}${e.clase === "excluir" ? " (no suma)" : ""}`);
  const { filas, total } = leerConPropuesta(descriptor, spec, hoja);
  console.log(`\n${filas} filas suman ${pesos(total)}`);
  return 0;
}

async function principal() {
  const { posicionales, opciones } = leerArgs(process.argv.slice(2));
  process.exitCode = posicionales[0] ? await probarArchivo(posicionales[0], opciones) : await medirBanco(opciones);
}

principal().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 2;
});
