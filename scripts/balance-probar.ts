// Prueba la lectura de un balance con el motor ACTUAL, sin tocar la base de datos.
//
//   npm run balance:probar -- "<archivo>" --spec spec.json
//   npm run balance:probar -- "<archivo>" --modelos sonnet,opus,fable [--hoja "<nombre>"]
//
// Hace dos cosas:
//  1. Con la estructura del archivo (un spec en JSON o la que propone cada modelo,
//     preguntándole EXACTAMENTE lo mismo que la app), prueba las variantes de
//     lectura (`probarVariantesLectura`): convención del crédito, débitos↔créditos,
//     columnas de montos que cuadran fila a fila, columna de código, primera fila,
//     otra hoja, detección de cuentas de detalle, terceros, «imputar solo hojas» y
//     correcciones (todas o una a una); cada una se juzga con las cuatro
//     condiciones del borrador. Si ninguna cuadra, busca los arreglos por cuenta
//     del borrador (desacoplar, mover, convertir, omitir) y diagnostica si lo que
//     queda viene del archivo o de la lectura.
//  2. Con `--modelos`, compara los modelos: tokens, costo, tiempo, confianza y si
//     su estructura deja el borrador cuadrado.
//
// Opciones:
//   --hoja "<nombre>"        hoja del balance (como cuando el usuario la elige)
//   --spec <archivo.json>    estructura a probar (SpecCarga, p. ej. la del editor)
//   --modelos a,b,c          sonnet | opus | fable | haiku o un ID completo;
//                            «opus@high» fija el esfuerzo de ese modelo
//   --correcciones <json>    correcciones memorizadas del cliente ([{ cuenta, tipoFilaForzado, omitida, ... }])
//   --solo-hojas             el cliente tiene «Imputar solo hojas»
//   --umbral <pesos>         umbral de descuadre (por defecto, el de fábrica)
//   --tiempo <segundos>      tiempo de la búsqueda por estructura (por defecto 90; la app usa 25)
//   --json <salida.json>     guarda todo el resultado
//
// Las llamadas a modelos CUESTAN: solo se hacen con `--modelos` y usan la clave
// ANTHROPIC_API_KEY de `.env`. No usa la base de datos (ni el prompt
// personalizado que pueda tener producción: usa el de fábrica,
// `src/lib/balance/extraccion/prompt-extraccion.md`).
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MappingSpecSchema, SpecCargaSchema, type MappingSpec, type SpecCarga } from "../src/lib/balance/extraccion/esquema";
import { construirVistaPrevia, ingerir } from "../src/lib/balance/extraccion/ingesta";
import { mensajeEstructura, promptSistemaEstructura } from "../src/lib/balance/extraccion/instruccion-estructura";
import type { ParamsExtraccion } from "../src/lib/balance/extraccion/transformar";
import { probarVariantesLectura, type ResultadoPruebaVariantes, type ResultadoVariante } from "../src/lib/balance/extraccion/variantes";
import { correccionesDeRegistros, type RegistroCorreccionCarga } from "../src/lib/balance/filas-lectura";
import { UMBRALES_ALERTAS_DEFECTO } from "../src/lib/balance/umbrales-alertas";
import { ajustesDeterministas } from "../src/lib/ia/parametros-modelo";
import { calcularCostoUsd } from "../src/lib/ia/precios";
import { CLAVE_EXTRACCION, getPromptDefecto } from "../src/lib/ia/prompts-catalogo";

const ALIAS: Record<string, string> = {
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
  fable: "claude-fable-5-2",
  haiku: "claude-haiku-5-5",
};
const ESFUERZOS = ["low", "medium", "high", "xhigh", "max"] as const;
type Esfuerzo = (typeof ESFUERZOS)[number];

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

function describirVeredicto(v: ResultadoVariante): string {
  if (v.veredicto.estado === "cuadrado") return "Cuadrado";
  const partes = v.veredicto.estado === "descuadrado" ? v.veredicto.motivos.map((m) => {
    switch (m.tipo) {
      case "ecuacion": return `ecuación ${pesos(m.monto)}`;
      case "partida_doble": return `partida doble ${pesos(m.monto)}`;
      case "clases": return `clases ${m.clases.map((c) => `${c.clase} ${pesos(c.diff)}`).join(", ")}`;
      case "agrupadoras": return `${m.masDe ? "más de " : ""}${m.cantidad} agrupadora(s) (${m.codigos.join(", ")})`;
    }
  }) : [];
  return `Descuadrado: ${partes.join("; ")}`;
}

function imprimirVariantes(titulo: string, r: ResultadoPruebaVariantes, ms: number) {
  const corte = r.agotada ? " (se cortó por tiempo o por tope)" : "";
  console.log(`\n=== ${titulo} — ${r.variantes.length} variante(s), ${r.lecturas} lectura(s) del archivo, ${r.fallidas} fallida(s), ${(ms / 1000).toFixed(1)} s${corte}`);
  const sinEfecto = r.variantes.filter((v) => v.sinEfecto);
  for (const v of r.variantes.filter((x) => !x.sinEfecto).slice(0, 10)) {
    const cambios = v.cambios.length ? v.cambios.map((c) => c.etiqueta).join(" + ") : "Lectura actual";
    const editor = v.cambios.length && !v.aplicableEnEditor ? " [opción del cliente]" : "";
    console.log(`- ${cambios}${editor}`);
    const filas = v.cuadranFilas != null && v.cuadranFilas < 1 ? ` · ${Math.round(v.cuadranFilas * 100)} % de las cuentas cumple SI + D − C = SF` : "";
    console.log(`    ${describirVeredicto(v)} · ${v.cuentas} cuentas · ${v.terceros} terceros · ${v.excepciones} excepciones${filas}${v.advertencia ? ` · ⚠ ${v.advertencia}` : ""}`);
  }
  if (sinEfecto.length) console.log(`  Sin efecto por sí solas: ${sinEfecto.map((v) => v.cambios.map((c) => c.etiqueta).join(" + ")).join(" · ")}`);
  if (r.arreglos) {
    const a = r.arreglos;
    const sobre = a.sobre.cambios.length ? a.sobre.cambios.map((c) => c.etiqueta).join(" + ") : "la lectura actual";
    console.log(`\n  Arreglos por cuenta sobre ${sobre} (${a.evaluaciones} pruebas${a.agotado ? ", cortado por tiempo" : ""}):`);
    for (const p of a.pasos) console.log(`    · ${p.texto} — ${p.motivo}`);
    console.log(`    Antes: ${describirVeredicto({ veredicto: a.antes.veredicto } as ResultadoVariante)} → después: ${describirVeredicto({ veredicto: a.despues.veredicto } as ResultadoVariante)}`);
    if (a.correcciones.length) console.log(`    Como correcciones del cliente: ${JSON.stringify(a.correcciones)}`);
  }
  if (r.diagnostico) {
    console.log(`\n  Diagnóstico (${r.diagnostico.causa === "archivo" ? "la diferencia viene del archivo" : r.diagnostico.causa === "lectura" ? "hay señales de una lectura equivocada" : "sin determinar"}):`);
    for (const h of r.diagnostico.hallazgos) console.log(`    · ${h.texto}`);
    if (r.diagnostico.hallazgos.length === 0) console.log("    · Ninguna opción de lectura ni arreglo por cuenta lo deja cuadrado: el archivo necesita revisión o un ajuste del motor.");
  }
}

type FilaModelo = {
  modelo: string;
  esfuerzo: Esfuerzo | null;
  segundos: number;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
  stopReason: string | null;
  confianza: number | null;
  importable: boolean | null;
  spec: MappingSpec | null;
  actual: string;
  mejor: string;
  cambiosMejor: string;
};

async function pedirEstructura(
  cliente: Anthropic,
  modelo: string,
  esfuerzo: Esfuerzo | null,
  sistema: string,
  mensaje: string,
) {
  const inicio = Date.now();
  // Sin `fallbacks` a propósito: si el modelo rechaza, la comparación debe decirlo,
  // no responder con otro modelo.
  const r = await cliente.messages.parse({
    model: modelo,
    max_tokens: 8000,
    ...ajustesDeterministas(modelo),
    system: [{ type: "text", text: sistema, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [{ type: "text", text: mensaje }] }],
    output_config: { format: zodOutputFormat(MappingSpecSchema), ...(esfuerzo ? { effort: esfuerzo } : {}) },
  } as Parameters<typeof cliente.messages.parse>[0]);
  // El cast del pedido borra el tipo de la salida: se recupera aquí.
  return { r, estructura: (r.parsed_output ?? null) as MappingSpec | null, segundos: (Date.now() - inicio) / 1000 };
}

async function main() {
  const { posicionales, opciones } = leerArgs(process.argv.slice(2));
  const ruta = posicionales[0];
  if (!ruta) {
    console.error('Uso: npm run balance:probar -- "<archivo>" (--spec spec.json | --modelos sonnet,opus,fable) [--hoja "<nombre>"]');
    process.exit(1);
  }
  const hoja = typeof opciones.get("hoja") === "string" ? (opciones.get("hoja") as string) : null;
  const umbralTexto = opciones.get("umbral");
  const umbrales = typeof umbralTexto === "string"
    ? { ...UMBRALES_ALERTAS_DEFECTO, descuadre: Number(umbralTexto) }
    : UMBRALES_ALERTAS_DEFECTO;
  const correccionesRuta = opciones.get("correcciones");
  const correcciones = typeof correccionesRuta === "string"
    ? correccionesDeRegistros(JSON.parse(readFileSync(correccionesRuta, "utf8")) as RegistroCorreccionCarga[])
    : [];
  const imputarSoloHojas = opciones.get("solo-hojas") === true;
  const tiempoTexto = opciones.get("tiempo");
  const limiteMs = (typeof tiempoTexto === "string" && Number(tiempoTexto) > 0 ? Number(tiempoTexto) : 90) * 1000;
  const params: ParamsExtraccion = { nit: null, periodoInicial: null, periodoFinal: null, estandar: "NIF" };

  const buffer = readFileSync(ruta);
  const datos = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const ingesta = await ingerir(datos, basename(ruta));
  if (ingesta.modo !== "tabular") {
    console.error("El archivo no es tabular (PDF o texto): la app lo lee con extracción directa del modelo y no hay variantes que probar.");
    process.exit(2);
  }
  const hojasVista = hoja ? ingesta.hojas.filter((h) => h.nombre === hoja) : ingesta.hojas;
  if (hoja && hojasVista.length === 0) {
    console.error(`No existe la hoja «${hoja}». Hojas: ${ingesta.hojas.map((h) => h.nombre).join(" | ")}`);
    process.exit(2);
  }
  console.log(`Archivo: ${basename(ruta)} · hojas: ${ingesta.hojas.map((h) => `${h.nombre} (${h.filas.length})`).join(" | ")}`);

  const probar = async (spec: SpecCarga) => {
    const inicio = Date.now();
    const r = await probarVariantesLectura({ hojas: ingesta.hojas, params, base: hoja ? { ...spec, hoja } : spec, imputarSoloHojas, correcciones, umbrales, limiteMs, maxLecturas: 400 });
    return { r, ms: Date.now() - inicio };
  };
  const salida: Record<string, unknown> = { archivo: basename(ruta), hoja };

  const specRuta = opciones.get("spec");
  if (typeof specRuta === "string") {
    const spec = SpecCargaSchema.parse(JSON.parse(readFileSync(specRuta, "utf8")));
    const { r, ms } = await probar(spec);
    imprimirVariantes(`Spec ${basename(specRuta)}`, r, ms);
    salida.spec = r;
  }

  const modelosTexto = opciones.get("modelos");
  if (typeof modelosTexto === "string") {
    const cliente = new Anthropic({ maxRetries: 2, timeout: 10 * 60 * 1000 });
    const sistema = promptSistemaEstructura(getPromptDefecto(CLAVE_EXTRACCION));
    const mensaje = mensajeEstructura({ params, hojaElegida: hoja, vistaPrevia: construirVistaPrevia(hojasVista) });
    const filas: FilaModelo[] = [];
    for (const pedido of modelosTexto.split(",").map((m) => m.trim()).filter(Boolean)) {
      const [nombre, esfuerzoTexto] = pedido.split("@");
      const modelo = ALIAS[nombre] ?? nombre;
      const esfuerzo = (ESFUERZOS as readonly string[]).includes(esfuerzoTexto ?? "") ? (esfuerzoTexto as Esfuerzo) : null;
      try {
        const { r, estructura, segundos } = await pedirEstructura(cliente, modelo, esfuerzo, sistema, mensaje);
        const usage = r.usage;
        const fila: FilaModelo = {
          modelo, esfuerzo, segundos,
          tokensEntrada: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
          tokensSalida: usage.output_tokens,
          costoUsd: calcularCostoUsd(modelo, usage),
          stopReason: r.stop_reason,
          confianza: estructura?.confianza ?? null,
          importable: estructura?.importable ?? null,
          spec: estructura,
          actual: "—", mejor: "—", cambiosMejor: "—",
        };
        if (estructura?.importable) {
          const spec = SpecCargaSchema.parse(estructura);
          const prueba = await probar(hoja ? { ...spec, hoja } : spec);
          imprimirVariantes(`${pedido} (confianza ${estructura.confianza})`, prueba.r, prueba.ms);
          fila.actual = describirVeredicto(prueba.r.actual);
          fila.mejor = describirVeredicto(prueba.r.variantes[0]);
          fila.cambiosMejor = prueba.r.variantes[0].cambios.map((c) => c.etiqueta).join(" + ") || "ninguno";
          salida[`variantes_${pedido}`] = prueba.r;
        } else if (estructura) {
          console.log(`\n=== ${pedido}: dice que el archivo NO es importable — ${estructura.motivoNoImportable ?? "sin motivo"}`);
        }
        filas.push(fila);
      } catch (e) {
        console.error(`\n=== ${pedido}: error — ${e instanceof Error ? e.message : String(e)}`);
        filas.push({ modelo, esfuerzo, segundos: 0, tokensEntrada: 0, tokensSalida: 0, costoUsd: 0, stopReason: "error", confianza: null, importable: null, spec: null, actual: "error", mejor: "error", cambiosMejor: "—" });
      }
    }
    console.log("\n=== Comparación de modelos");
    console.table(filas.map((f) => ({
      modelo: f.modelo + (f.esfuerzo ? `@${f.esfuerzo}` : ""),
      s: f.segundos.toFixed(1),
      entrada: f.tokensEntrada,
      salida: f.tokensSalida,
      usd: f.costoUsd.toFixed(4),
      confianza: f.confianza,
      lectura: f.actual,
      mejor_variante: f.mejor,
      cambios: f.cambiosMejor,
    })));
    salida.modelos = filas;
  }

  if (!specRuta && !modelosTexto) {
    console.error("Indica --spec <archivo.json> o --modelos <lista> (las llamadas a modelos cuestan).");
    process.exit(1);
  }
  const jsonRuta = opciones.get("json");
  if (typeof jsonRuta === "string") {
    writeFileSync(jsonRuta, JSON.stringify(salida, null, 2));
    console.log(`\nResultado completo en ${jsonRuta}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
