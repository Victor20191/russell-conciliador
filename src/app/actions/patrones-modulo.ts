"use server";

// Server Actions de los PATRONES DE ARCHIVO por aplicativo (ERP) y módulo: la parametrización con
// que se lee el archivo de cada aplicativo. Ver `/modulos/[codigo]/patrones`. Todas exigen
// `perfiles_carga:administrar` (Administrador): la lista se ve con el permiso de cargar módulos.
import { revalidatePath } from "next/cache";
import { createHash, randomUUID } from "node:crypto";
import * as z from "zod";
import prisma from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { authorizePermiso } from "@/lib/rbac";
import { alcanceLecturaUsuario } from "@/lib/rbac/contexto";
import { usoDeVersion, type UsoVersionVm } from "@/lib/modulos/patrones/uso-version";
import { leerRespuestasPrueba, type RespuestasPrueba } from "@/lib/modulos/respuestas-carga-prueba";
import { contenidoDeclaradoValido, opcionesContenido, textoContenido } from "@/lib/modulos/patrones/contenido-version";
import { detalleAuditoriaUso, type UsoEdicionVm } from "@/lib/modulos/patrones/edicion-version";
import { carguesDeVersion, usoVersionParaEditar } from "@/lib/modulos/patrones/edicion-version-servidor";
import { getCurrentUser } from "@/lib/dal";
import { logAudit } from "@/lib/audit";
import { mensajeErrorBD, registrarError } from "@/lib/errores";
import { tomarCandadoTransaccion, transaccionSerializable } from "@/lib/concurrency";
import { ingerir, type GridHoja } from "@/lib/balance/extraccion/ingesta";
import { ERP_MANUAL_CODE } from "@/lib/erp-procesos";
import { descriptorModulo, type DescriptorModulo } from "@/lib/modulos/descriptores";
import { SpecModuloSchema, type SpecModulo } from "@/lib/modulos/extraccion/esquema";
import { conEdadesDeLaMuestra, conMarcaSaldoFavor, sugerirSpec } from "@/lib/modulos/extraccion/sugerir";
import { seleccionarHojaModulo } from "@/lib/modulos/extraccion/seleccion-hoja";
import { hojaPorNombre } from "@/lib/modulos/extraccion/hoja-por-nombre";
import { recomendarTotales } from "@/lib/modulos/extraccion/totales-recomendados";
import { vistaAnalisisHoja } from "@/lib/modulos/extraccion/vista-analisis";
import { letraColumnaModulo, normalizarSpecModulo, validarSpecModulo } from "@/lib/modulos/perfil-modulo";
import { filaExcelDe } from "@/lib/modulos/filas-excel";
import { confirmacionValor, detalleAuditoriaValor } from "@/lib/modulos/extraccion/valor-sin-impuestos";
import { textoValorFormula, tieneValorFormula } from "@/lib/modulos/extraccion/valor-formula";
import { aplicarPatronASpec } from "@/lib/modulos/patrones/aplicar";
import { mejorVersion, type VersionCandidata } from "@/lib/modulos/patrones/mejor-version";
import { guardarMuestraRecortada } from "@/lib/modulos/patrones/muestra-recortada-servidor";
import { compararTotalConBalance } from "@/lib/modulos/patrones/comparacion-balance-servidor";
import type { ComparacionBalance } from "@/lib/modulos/patrones/comparacion-balance";
import { probarMapeo } from "@/lib/modulos/patrones/prueba-mapeo";
import { probarVariantesMapeo } from "@/lib/modulos/patrones/variantes-mapeo";
import { vistaVariantesMapeo, type VariantesMapeoVista } from "@/lib/modulos/patrones/variantes-mapeo-vista";
import { getFuncionBetaDef } from "@/lib/beta/catalogo";
import { funcionBetaActiva } from "@/lib/beta/funciones";
import { MENSAJE_SIN_FILAS, MENSAJE_TIPO_FORMATO, revisarMapeoMuestra } from "@/lib/modulos/patrones/revision-mapeo";
import type { OrigenPruebaMapeo, ResultadoPruebaMapeo } from "@/lib/modulos/extraccion/vista-prueba-mapeo";
import { respuestasCargaDeFormulario } from "@/lib/modulos/mapeo-de-carga";
import {
  esVersionPendiente,
  motivoNoAprobable,
  motivoNoBorrable,
  motivoNoEditable,
  siguienteVersionPatron,
  transicionPatronPermitida,
} from "@/lib/modulos/patrones/version";
import {
  claveMuestraPatronModulo,
  huellaSha256Archivo,
  tipoContenidoArchivo,
} from "@/lib/modulos/archivo-original";
import { almacenamientoDisponible, eliminarObjeto, obtenerObjeto, subirObjeto } from "@/lib/storage/objetos";
import { esTipoFormatoDeclarable, INFO_TIPO_FORMATO, MENSAJE_FORMATO_NO_CONCILIABLE, nivelCarteraDeSpec, tipoFormatoCartera, TIPOS_FORMATO_DECLARABLES, type TipoFormatoCartera } from "@/lib/modulos/cartera/tipo-formato";
import type { ActionState } from "@/lib/definitions";
import type { AnalisisModulo } from "@/app/actions/modulos-datos";
import { avisoDelArchivo, type AvisoArchivo } from "@/lib/modulos/extraccion/archivo-apto";
import { corteDelArchivo } from "@/lib/modulos/patrones/corte-archivo";
import { asistenciaCoincideConSpec, firmarAsistenciaMuestra, leerAsistenciaMuestra, type LecturaMuestraInventario } from "@/lib/modulos/patrones/asistencia-muestra";
import { claveModelo, ModeloUsuarioSchema, type ModeloUsuarioInventario } from "@/lib/modulos/asistencia/modelo-usuario";
import { construirVentanaMuestra, type VentanaMuestra } from "@/lib/modulos/asistencia/ventana-muestra";
import type { ResultadoAsistenciaInventario } from "@/lib/modulos/asistencia/tipos";

const MAX_BYTES_MUESTRA = 30 * 1024 * 1024;
const PERMISO = "perfiles_carga:administrar";

const rutaPatrones = (moduloCodigo: string) => `/modulos/${moduloCodigo.toLowerCase()}/patrones`;

export type AnalisisPatron = AnalisisModulo & {
  /** Con un mapeo de partida: cuánto se parece este archivo al archivo de donde salió. */
  coincidenciaBase?: number;
  /** Referencia leída del archivo de un cliente (no es la muestra). */
  referencia?: { nombreArchivo: string; cliente: string };
};

class ErrorPatron extends Error {}

async function exigirAlcanceVersion(version: { clienteOrigenId?: number | null }) {
  if (version.clienteOrigenId == null) return;
  const alcance = await authorizePermiso(PERMISO, { clientId: version.clienteOrigenId, modo: "lectura" });
  if (!alcance.ok) throw new ErrorPatron(alcance.message);
}

/**
 * De qué cliente salió el archivo de la MUESTRA (21/Oct/2026). Solo de consulta —no restringe la
 * versión; eso es `clienteOrigenId`—, pero al subirla a mano es obligatorio y se valida aquí: que el
 * cliente exista y que esté en el alcance de quien la sube. El nombre se guarda como foto.
 */
async function clienteDeMuestra(crudo: unknown): Promise<{ id: number; nombre: string }> {
  const id = Number(String(crudo ?? "").trim());
  if (!Number.isInteger(id) || id <= 0) throw new ErrorPatron("Indica de qué cliente es la muestra.");
  const cliente = await prisma.client.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!cliente) throw new ErrorPatron("El cliente de la muestra ya no existe.");
  const alcance = await authorizePermiso(PERMISO, { clientId: cliente.id, modo: "lectura" });
  if (!alcance.ok) throw new ErrorPatron(alcance.message);
  return { id: cliente.id, nombre: cliente.name };
}

/** « · muestra de {cliente}» para la bitácora; vacío sin cliente. */
function detalleClienteMuestra(nombre: string | null | undefined): string {
  return nombre ? ` · muestra de ${nombre}` : "";
}

function descriptorDe(moduloCodigo: unknown): DescriptorModulo {
  const descriptor = descriptorModulo(String(moduloCodigo ?? "").trim().toUpperCase());
  if (!descriptor) throw new ErrorPatron("Módulo no soportado.");
  return descriptor;
}

async function aplicativoDePatron(erpIdCrudo: unknown) {
  const erpId = Number(erpIdCrudo);
  if (!Number.isInteger(erpId) || erpId <= 0) throw new ErrorPatron("Elige el aplicativo del patrón.");
  const erp = await prisma.erp.findUnique({ where: { id: erpId }, select: { id: true, code: true, name: true, active: true } });
  if (!erp) throw new ErrorPatron("El aplicativo ya no existe.");
  if (erp.code === ERP_MANUAL_CODE) throw new ErrorPatron("«Formato propio» no tiene patrones: se mapea en cada carga.");
  if (!erp.active) throw new ErrorPatron(`El aplicativo ${erp.name} está inactivo en el catálogo.`);
  return erp;
}

async function bytesDeArchivo(archivo: FormDataEntryValue | null): Promise<{ archivo: File; bytes: Uint8Array }> {
  if (!(archivo instanceof File) || archivo.size === 0) throw new ErrorPatron("Adjunta el archivo de muestra.");
  if (archivo.size > MAX_BYTES_MUESTRA) throw new ErrorPatron("La muestra supera 30 MB: usa un archivo con menos filas.");
  return { archivo, bytes: new Uint8Array(await archivo.arrayBuffer()).slice() };
}

async function hojasDe(bytes: Uint8Array, nombreArchivo: string): Promise<GridHoja[]> {
  let ingesta: Awaited<ReturnType<typeof ingerir>>;
  try {
    ingesta = await ingerir(bytes.slice().buffer as ArrayBuffer, nombreArchivo);
  } catch (e) {
    registrarError("patronesModulo.ingerir", e);
    throw new ErrorPatron("No se pudo leer el archivo. Si es un Excel, ábrelo, guárdalo nuevamente como .xlsx e intenta otra vez.");
  }
  if (ingesta.modo !== "tabular") throw new ErrorPatron("Los patrones solo admiten archivos tabulares (Excel/CSV).");
  return ingesta.hojas;
}

function specDeFormulario(descriptor: DescriptorModulo, crudo: unknown): SpecModulo | null {
  if (typeof crudo !== "string" || !crudo.trim()) return null;
  let valor: unknown;
  try {
    valor = JSON.parse(crudo);
  } catch {
    throw new ErrorPatron("El mapeo de columnas no es válido.");
  }
  const parsed = SpecModuloSchema.safeParse(valor);
  if (!parsed.success) throw new ErrorPatron("El mapeo de columnas no es válido.");
  return normalizarSpecModulo(descriptor, parsed.data);
}

/** Versión «de partida» (un mapeo y el encabezado de donde salió) para trasladarlo a otro archivo. */
function baseComparable(spec: SpecModulo, encabezado: readonly unknown[]): VersionCandidata {
  return {
    id: 0, version: 0, estado: "aprobada", clienteOrigenId: null, hoja: spec.hoja,
    filaEncabezado: spec.filaEncabezado, primeraFilaDatos: spec.primeraFilaDatos, encabezado, spec,
  };
}

/** ¿La muestra sirve para el módulo? Con el mes que digan sus títulos o su nombre para el texto que se copia. */
function avisoDeMuestra(
  descriptor: DescriptorModulo,
  hojas: GridHoja[],
  hoja: GridHoja,
  spec: SpecModulo,
  seleccion: ReturnType<typeof seleccionarHojaModulo>,
  nombreArchivo: string | null,
): { avisoArchivo?: AvisoArchivo } {
  const corte = corteDelArchivo({ nombreArchivo, hoja, filaEncabezado: spec.filaEncabezado, filas: [] })?.mes ?? null;
  const avisoArchivo = avisoDelArchivo(descriptor, hojas, hoja, { seleccion, corte, nombreArchivo });
  return avisoArchivo ? { avisoArchivo } : {};
}

/** Vista para el editor: hoja elegida (o la que propone el contenido) con el mapeo dado o sugerido. */
function analisisDeHojas(
  descriptor: DescriptorModulo,
  hojas: GridHoja[],
  opciones: { hojaElegida?: string | null; base?: { spec: SpecModulo; encabezado: readonly unknown[] } | null; nombreArchivo?: string | null },
): { analisis: AnalisisPatron } {
  const seleccion = seleccionarHojaModulo(descriptor, hojas);
  const elegida = hojaPorNombre(hojas, opciones.hojaElegida);
  let hoja = elegida
    ?? hojas.find((h) => h.nombre === seleccion.propuesta)
    ?? hojas.find((h) => !h.oculta)
    ?? hojas[0];
  if (!hoja) throw new ErrorPatron("El archivo no tiene hojas legibles.");

  let spec: SpecModulo = sugerirSpec(descriptor, hoja);
  let coincidenciaBase: number | undefined;
  if (opciones.base) {
    const ubicacion = mejorVersion(descriptor, hojas, [baseComparable(opciones.base.spec, opciones.base.encabezado)], {
      hojaElegida: elegida?.nombre ?? null,
      hojaPropuesta: hoja.nombre,
    });
    if (ubicacion && ubicacion.coincidencia.porcentaje > 0) {
      hoja = hojas.find((h) => h.nombre === ubicacion.hoja) ?? hoja;
      // El mapeo de la base se traslada tal cual; los rangos de vencimiento como se leen en esta
      // muestra y las marcas del saldo a favor salen de ella.
      spec = conMarcaSaldoFavor(descriptor, hoja, conEdadesDeLaMuestra(descriptor, hoja, aplicarPatronASpec(descriptor, ubicacion).spec));
      coincidenciaBase = ubicacion.coincidencia.porcentaje;
    }
  }
  spec = { ...normalizarSpecModulo(descriptor, spec), hoja: hoja.nombre };
  return {
    analisis: {
      ok: true,
      modo: "manual",
      ...vistaAnalisisHoja(descriptor, hojas, hoja, spec, seleccion),
      ...avisoDeMuestra(descriptor, hojas, hoja, spec, seleccion, opciones.nombreArchivo ?? null),
      spec,
      // Con un mapeo de partida, la respuesta sobre los totales ya viene con él.
      ...(coincidenciaBase != null ? { coincidenciaBase } : { totalesRecomendados: recomendarTotales(descriptor, hoja, spec) }),
    },
  };
}

/**
 * Valida un mapeo contra la muestra y devuelve lo que se guarda: el mapeo reutilizable y los
 * rótulos del encabezado con que se reconocerán los archivos. La comprobación es la MISMA que
 * enseña «Probar el mapeo» (`revisarMapeoMuestra`): aquí el primer impedimento detiene el
 * guardado, allá se muestran todos junto a las filas leídas.
 */
function prepararVersion(
  descriptor: DescriptorModulo,
  hojas: GridHoja[],
  specEntrada: SpecModulo,
  opciones: { exigirTipoFormato: boolean; exigirAgrupador?: boolean },
) {
  const revision = revisarMapeoMuestra(descriptor, hojas, specEntrada, opciones);
  const impedimento = revision.impedimentos[0];
  if (impedimento || !revision.hoja || !revision.encabezado) {
    throw new ErrorPatron(impedimento ?? MENSAJE_SIN_FILAS);
  }
  return { spec: revision.spec, hoja: revision.hoja, encabezado: revision.encabezado };
}

/** Rastro del valor para la auditoría del patrón: la fórmula, si la hay, y la confirmación del IVA. */
function detalleValorPatron(descriptor: DescriptorModulo, spec: SpecModulo, hoja: GridHoja, encabezado: readonly unknown[]): string {
  const letra = (columna: number) => letraColumnaModulo(columna + (hoja.columnaInicial ?? 0));
  const { rotulo, confirmado } = confirmacionValor(descriptor, spec, encabezado);
  return (tieneValorFormula(spec) ? ` · valor = ${textoValorFormula(spec.valorFormula, letra, encabezado)}` : "")
    + detalleAuditoriaValor(rotulo, confirmado);
}

function respuestaError(contexto: string, e: unknown): { ok: false; message: string } {
  if (e instanceof ErrorPatron) return { ok: false, message: e.message };
  return { ok: false, message: mensajeErrorBD(contexto, e) };
}

/** Relee del almacén la muestra guardada de una versión, verificando su integridad. */
async function hojasDeMuestraVersion(version: {
  muestraClaveObjeto: string | null;
  muestraSha256: string | null;
  muestraNombre: string | null;
}): Promise<GridHoja[]> {
  if (!version.muestraClaveObjeto) throw new ErrorPatron("La versión no tiene muestra: súbela primero.");
  const objeto = await obtenerObjeto(version.muestraClaveObjeto);
  if (!objeto || (version.muestraSha256 && huellaSha256Archivo(objeto.cuerpo) !== version.muestraSha256)) {
    throw new ErrorPatron("La muestra de la versión no está disponible o no supera la verificación de integridad.");
  }
  return hojasDe(objeto.cuerpo, version.muestraNombre ?? "muestra.xlsx");
}

/**
 * Lee el archivo de un cliente que no coincidió con ningún patrón. Es el único camino de esta
 * pantalla que toca un dato de un cliente, así que exige ALCANCE de lectura sobre él.
 */
async function hojasDeOriginalCliente(
  descriptor: DescriptorModulo,
  recepcionLoteId: unknown,
): Promise<{ hojas: GridHoja[]; referencia: { nombreArchivo: string; cliente: string } }> {
  const loteId = z.string().uuid().safeParse(recepcionLoteId);
  if (!loteId.success) throw new ErrorPatron("El archivo de referencia no es válido.");
  const original = await prisma.archivoOriginalModulo.findUnique({
    where: { loteId: loteId.data },
    select: { clienteId: true, moduloCodigo: true, nombreArchivo: true, nombreCliente: true, claveObjeto: true, disponible: true, huellaSha256: true },
  });
  if (!original || original.moduloCodigo !== descriptor.codigo || !original.disponible || !original.claveObjeto) {
    throw new ErrorPatron("El archivo de referencia ya no está disponible.");
  }
  const alcance = await authorizePermiso(PERMISO, { clientId: original.clienteId, modo: "lectura" });
  if (!alcance.ok) throw new ErrorPatron(alcance.message);
  const objeto = await obtenerObjeto(original.claveObjeto);
  if (!objeto || huellaSha256Archivo(objeto.cuerpo) !== original.huellaSha256) {
    throw new ErrorPatron("El archivo de referencia no supera la verificación de integridad.");
  }
  return {
    hojas: await hojasDe(objeto.cuerpo, original.nombreArchivo),
    referencia: { nombreArchivo: original.nombreArchivo, cliente: original.nombreCliente },
  };
}

// ============================================================
// ANALIZAR: la muestra que sube el administrador, la muestra guardada de una versión, o el
// archivo de un cliente como referencia para prellenar el mapeo.
// ============================================================

export async function analizarMuestraPatron(formData: FormData): Promise<AnalisisPatron> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    const hojas = await hojasDe(bytes, archivo.name);
    const specBase = specDeFormulario(descriptor, formData.get("baseSpecJson"));
    const encabezadoCrudo = formData.get("baseEncabezadoJson");
    const encabezadoBase = typeof encabezadoCrudo === "string" && encabezadoCrudo ? (JSON.parse(encabezadoCrudo) as unknown) : null;
    const base = specBase && Array.isArray(encabezadoBase) ? { spec: specBase, encabezado: encabezadoBase } : null;
    const hojaElegida = String(formData.get("hoja") ?? "").trim() || null;
    return analisisDeHojas(descriptor, hojas, { hojaElegida, base, nombreArchivo: archivo.name }).analisis;
  } catch (e) {
    return respuestaError("analizarMuestraPatron", e);
  }
}

export type AsistenciaMuestraPatron = {
  ok: boolean;
  message?: string;
  analisis?: AnalisisPatron;
  lectura?: LecturaMuestraInventario;
  asistenciaJson?: string;
  /** La muestra no sirve para el módulo (un balance): no se leyó ni se consultó la IA. */
  avisoArchivo?: AvisoArchivo;
};

/** La muestra del administrador usa el motor de INV, sin recepción ni staging de cliente. */
export async function asistirMuestraPatronInventario(formData: FormData): Promise<AsistenciaMuestraPatron> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    if (descriptor.codigo !== "INV") throw new ErrorPatron("La asistencia de muestras está disponible para Inventarios.");
    const user = await getCurrentUser();
    if (!user) throw new ErrorPatron("La sesión ya no está disponible.");
    const erp = await aplicativoDePatron(formData.get("erpId"));
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    const contexto = { usuarioId: user.id, erpId: erp.id, sha256: huellaSha256Archivo(bytes) };
    const previa = leerAsistenciaMuestra(formData.get("asistenciaJson"), contexto);
    const entrada = z.object({
      instrucciones: z.string().trim().max(4000),
      respuestas: z.record(z.string().max(100), z.string().trim().max(1000)).refine((r) => Object.keys(r).length <= 12),
      hoja: z.string().trim().max(120),
      modelo: z.string().max(200_000),
    }).safeParse({
      instrucciones: formData.get("instrucciones") ?? "",
      respuestas: JSON.parse(String(formData.get("respuestasJson") ?? "{}")),
      hoja: formData.get("hoja") ?? "",
      modelo: formData.get("modeloJson") ?? "",
    });
    if (!entrada.success) throw new ErrorPatron("Revisa las indicaciones y respuestas de la muestra.");
    const modelo = modeloDeFormulario(entrada.data.modelo);
    const hojas = await hojasDe(bytes, archivo.name);
    const { instrucciones, hoja } = entrada.data;
    const indicacionesNuevas = !!instrucciones && instrucciones !== previa?.instrucciones;
    const respuestas = { ...previa?.respuestas };
    const nuevas: Record<string, string> = {};
    for (const pregunta of previa?.lectura.preguntas ?? []) {
      const valor = entrada.data.respuestas[pregunta.id];
      if (!valor || (pregunta.opciones?.length && !pregunta.opciones.some((o) => o.valor === valor))) continue;
      respuestas[pregunta.id] = valor;
      if (valor !== previa?.respuestas[pregunta.id]) nuevas[pregunta.id] = valor;
    }
    if (hoja) respuestas.hoja = hoja;
    // Lectura por ejemplo: los productos armados mandan sobre la hoja.
    if (modelo) respuestas.hoja = modelo.hoja;
    if (respuestas.hoja && !hojaPorNombre(hojas, respuestas.hoja)) throw new ErrorPatron("La hoja elegida no existe en esta muestra.");
    const huellaModelo = modelo ? createHash("sha256").update(claveModelo(modelo)).digest("hex").slice(0, 32) : previa?.huellaModelo;
    const modeloNuevo = modelo != null && huellaModelo !== previa?.huellaModelo;
    const specBase = previa ? null : specDeFormulario(descriptor, formData.get("baseSpecJson"));
    const encabezadoBase = specBase ? JSON.parse(String(formData.get("baseEncabezadoJson") ?? "null")) : null;
    const base = specBase && Array.isArray(encabezadoBase) ? { spec: specBase, encabezado: encabezadoBase } : null;
    const inicial = analisisDeHojas(descriptor, hojas, { hojaElegida: respuestas.hoja, base, nombreArchivo: archivo.name }).analisis;
    if (inicial.avisoArchivo?.nivel === "bloquea") {
      return { ok: false, message: `${inicial.avisoArchivo.titulo}.`, avisoArchivo: inicial.avisoArchivo };
    }
    let specManual: SpecModulo | undefined;
    if (formData.get("specManualJson")) {
      const parseado = SpecModuloSchema.safeParse(JSON.parse(String(formData.get("specManualJson"))));
      if (!previa || !parseado.success || parseado.data.lecturaEstructurada) throw new ErrorPatron("Revisa los ajustes de columnas de la muestra.");
      specManual = parseado.data;
    }
    if (specManual || indicacionesNuevas || modeloNuevo) {
      // Las decisiones históricas no pisan una corrección manual ni las reglas
      // que se proponen a partir de indicaciones nuevas. Los ejemplos se revisan otra vez.
      for (const id of ["modo_tipo", "columna_tipo", "columna_valor", "total_archivo", "confirmar_lectura_estructurada"]) {
        delete respuestas[id];
        delete nuevas[id];
      }
    }
    // Sin una elección de hoja se deja al motor detectar varias candidatas, no se
    // impone la primera hoja del libro. La continuación procede sólo del sobre firmado.
    const [{ resolverLecturaInventario, resolverLecturaPorEjemplo }, { registrarConsumoIA }] = await Promise.all([
      import("@/lib/modulos/asistencia/resolver"), import("@/lib/ia/uso"),
    ]);
    let resultado: ResultadoAsistenciaInventario;
    const porEjemplo = modelo
      ? await resolverLecturaPorEjemplo({
        hojas, modelo, nombreArchivo: archivo.name, aplicativo: erp.name,
        respuestas, respuestasNuevas: nuevas, preguntasPendientes: previa?.lectura.preguntas,
        instrucciones: instrucciones || previa?.instrucciones || undefined,
        specPrevio: previa?.lectura.spec,
        // El mismo ejemplo que ya se consultó no vuelve a gastar IA, salvo que el proveedor falló.
        repetido: !modeloNuevo && !indicacionesNuevas && previa?.lectura.errorProveedorIA !== true,
      })
      : null;
    if (porEjemplo) resultado = porEjemplo;
    else if (modelo && previa) resultado = { ...previa.lectura, usos: [] };
    else resultado = await resolverLecturaInventario({
      hojas, nombreArchivo: archivo.name, aplicativo: erp.name,
      specBase: specManual ?? previa?.lectura.spec ?? (base || respuestas.hoja || hojas.filter((h) => !h.oculta).length === 1 ? inicial.spec : undefined),
      origenBase: specManual ? "manual" : previa?.lectura.origen ?? "heuristica",
      respuestas, respuestasNuevas: nuevas, preguntasPendientes: previa?.lectura.preguntas,
      instrucciones: indicacionesNuevas ? instrucciones : previa?.lectura.errorProveedorIA ? previa.instrucciones : undefined,
      forzarIA: indicacionesNuevas || previa?.lectura.errorProveedorIA === true,
    });
    const { usos, ...lectura } = resultado;
    await registrarConsumoIA(usos, { modulo: "INV", usuarioId: user.id, usuarioNombre: user.name, archivoNombre: archivo.name });
    if (lectura.spec && lectura.listoParaBorrador) {
      // Un patrón no conserva coordenadas efímeras del archivo (p. ej. su fila
      // exacta de total). Sólo anunciar listo si la regla REUTILIZABLE se puede guardar.
      const revision = revisarMapeoMuestra(descriptor, hojas, lectura.spec, { exigirTipoFormato: true });
      if (revision.impedimentos.length) {
        lectura.listoParaBorrador = false;
        lectura.errores.push(...revision.impedimentos);
        lectura.advertencias.push("Para guardar un patrón necesitamos una regla reutilizable. Explica cómo distinguir los datos correctos en otros archivos con este formato.");
      }
    }
    const spec = lectura.spec;
    const elegida = hojaPorNombre(hojas, spec?.hoja);
    const analisis: AnalisisPatron = spec && elegida
      ? { ok: true, modo: "manual", ...vistaAnalisisHoja(descriptor, hojas, elegida, spec, null), spec }
      : inicial;
    return { ok: true, analisis, lectura, asistenciaJson: firmarAsistenciaMuestra({
      ...contexto, lectura, respuestas, instrucciones: instrucciones || previa?.instrucciones || "",
      ...(huellaModelo ? { huellaModelo } : {}),
    }) };
  } catch (e) {
    return respuestaError("asistirMuestraPatronInventario", e);
  }
}

/** El ejemplo armado sobre la grilla (lectura por ejemplo), validado contra su contrato. */
function modeloDeFormulario(crudo: string): ModeloUsuarioInventario | null {
  if (!crudo.trim()) return null;
  let valor: unknown;
  try {
    valor = JSON.parse(crudo);
  } catch {
    throw new ErrorPatron("El ejemplo armado no es válido.");
  }
  const parseado = ModeloUsuarioSchema.safeParse(valor);
  if (!parseado.success) throw new ErrorPatron(parseado.error.issues[0]?.message ?? "El ejemplo armado no es válido.");
  return parseado.data;
}

export type VentanaMuestraPatron = { ok: true; ventana: VentanaMuestra } | { ok: false; message: string };

/**
 * Un tramo de la grilla de la muestra para armar productos de ejemplo, con lo que la lectura en
 * curso reconoce en ese tramo. Solo lectura: no guarda nada ni consulta IA.
 */
export async function ventanaMuestraPatron(formData: FormData): Promise<VentanaMuestraPatron> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    if (descriptor.codigo !== "INV") throw new ErrorPatron("La lectura por ejemplo está disponible para Inventarios.");
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    const hojas = await hojasDe(bytes, archivo.name);
    const ventana = construirVentanaMuestra(hojas, {
      hoja: String(formData.get("hoja") ?? "").trim() || null,
      filaDesde: Number(formData.get("filaDesde")) || null,
      cantidad: Number(formData.get("cantidad")) || null,
      spec: specDeFormulario(descriptor, formData.get("specJson")),
    });
    if (!ventana) throw new ErrorPatron("El archivo no tiene hojas legibles.");
    return { ok: true, ventana };
  } catch (e) {
    return respuestaError("ventanaMuestraPatron", e);
  }
}

export async function analizarMuestraDeVersion(input: { id: number; hoja?: string | null }): Promise<AnalisisPatron> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: Number(input.id) } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const descriptor = descriptorDe(version.moduloCodigo);
    const hojas = await hojasDeMuestraVersion(version);
    const parsed = SpecModuloSchema.safeParse(version.specJson);
    if (!parsed.success) throw new ErrorPatron("El mapeo guardado de la versión es ilegible.");
    const spec = normalizarSpecModulo(descriptor, parsed.data);
    const hoja = hojaPorNombre(hojas, input.hoja || spec.hoja);
    if (!hoja) throw new ErrorPatron(`La muestra no tiene la hoja «${spec.hoja}».`);
    const specHoja = hoja === hojaPorNombre(hojas, spec.hoja)
      ? { ...conMarcaSaldoFavor(descriptor, hoja, conEdadesDeLaMuestra(descriptor, hoja, spec)), hoja: hoja.nombre }
      : sugerirSpec(descriptor, hoja);
    const seleccion = seleccionarHojaModulo(descriptor, hojas);
    return {
      ok: true,
      modo: "manual",
      ...vistaAnalisisHoja(descriptor, hojas, hoja, specHoja, seleccion),
      ...avisoDeMuestra(descriptor, hojas, hoja, specHoja, seleccion, version.muestraNombre),
      spec: specHoja,
    };
  } catch (e) {
    return respuestaError("analizarMuestraDeVersion", e);
  }
}

export async function analizarOriginalParaPatron(input: { recepcionLoteId: string; moduloCodigo: string }): Promise<AnalisisPatron> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(input.moduloCodigo);
    const { hojas, referencia } = await hojasDeOriginalCliente(descriptor, input.recepcionLoteId);
    const { analisis } = analisisDeHojas(descriptor, hojas, { nombreArchivo: referencia.nombreArchivo });
    return { ...analisis, referencia };
  } catch (e) {
    return respuestaError("analizarOriginalParaPatron", e);
  }
}

/**
 * PROBAR EL MAPEO: lee la muestra y dice si quedó bien —el total contra el del archivo, los demás
 * controles y lo que dice cada campo—, con las primeras filas tal como las lee el motor y lo que
 * impediría guardar la versión. Es de solo lectura —no toca la versión ni el spec guardado— y
 * comparte la comprobación con el guardado (`revisarMapeoMuestra`), así que lo que se ve aquí es
 * exactamente lo que se guardaría.
 */
export async function probarMapeoPatron(formData: FormData): Promise<ResultadoPruebaMapeo> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    const spec = specDeFormulario(descriptor, formData.get("specJson"));
    if (!spec) throw new ErrorPatron("Falta el mapeo de columnas.");
    const { hojas, origen } = await hojasParaProbar(descriptor, formData);
    return {
      ok: true,
      origen,
      ...probarMapeo(descriptor, hojas, spec, {
        // Las que el panel supone para la carga, por la misma puerta que la carga: lo que se ve aquí
        // es lo que saldría en el borrador con esas respuestas.
        carga: { respuestas: respuestasCargaDeFormulario(formData), conPatron: true },
        proponer: formData.get("proponer") === "1",
        archivoCompleto: formData.get("archivoCompleto") === "1",
        nombreArchivo: origen.nombre,
      }),
    };
  } catch (e) {
    return respuestaError("probarMapeoPatron", e);
  }
}

/**
 * «Probar variantes (Beta)»: otras lecturas del mismo archivo, con las respuestas de la prueba, y cuáles
 * quedan mejor que el mapeo del editor. Solo lee: usar una llena el mapeo en pantalla y no guarda nada.
 */
export async function probarVariantesPatron(formData: FormData): Promise<{ ok: true; prueba: VariantesMapeoVista } | { ok: false; message: string }> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    if (!(await funcionBetaActiva("modulos_probar_variantes"))) {
      throw new ErrorPatron(`«${getFuncionBetaDef("modulos_probar_variantes").nombre}» está apagada en Parametrización › Parámetros de alertas.`);
    }
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    const spec = specDeFormulario(descriptor, formData.get("specJson"));
    if (!spec) throw new ErrorPatron("Falta el mapeo de columnas.");
    if (spec.lecturaEstructurada) throw new ErrorPatron("Este patrón lee con reglas propias, no por columnas: no hay variantes que probar.");
    const { hojas, origen } = await hojasParaProbar(descriptor, formData);
    const inicio = Date.now();
    const resultado = await probarVariantesMapeo({
      descriptor,
      hojas,
      spec,
      carga: { respuestas: respuestasCargaDeFormulario(formData), conPatron: true },
      proponer: formData.get("proponer") === "1",
      archivoCompleto: formData.get("archivoCompleto") === "1",
      nombreArchivo: origen.nombre,
    });
    return { ok: true, prueba: vistaVariantesMapeo(descriptor, resultado, (Date.now() - inicio) / 1000) };
  } catch (e) {
    return { ok: false, message: respuestaError("probarVariantesPatron", e).message ?? "No se pudieron probar las variantes." };
  }
}

const CompararBalanceSchema = z.object({
  moduloCodigo: z.string(),
  clienteId: z.number().int().positive(),
  periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  total: z.number().finite(),
  depreciacion: z.number().finite().nullable(),
});

/**
 * El total de la prueba contra el balance cerrado del cliente de la muestra, en el mes del archivo.
 * Solo informa, y va aparte para no demorar la prueba. Los datos son del cliente: además del permiso
 * de los patrones, exige alcance sobre él.
 */
export async function compararPruebaConBalance(input: z.infer<typeof CompararBalanceSchema>): Promise<{ ok: true; comparacion: ComparacionBalance } | { ok: false; message: string }> {
  const parsed = CompararBalanceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Elige el mes del archivo para compararlo con el balance." };
  const { clienteId, periodo, total, depreciacion } = parsed.data;
  const permiso = await authorizePermiso(PERMISO, { clientId: clienteId, modo: "lectura" });
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const descriptor = descriptorDe(parsed.data.moduloCodigo);
    if (descriptor.nomina) throw new ErrorPatron("Nómina se compara por concepto, cuando el cargue ya tiene sus cuentas.");
    return { ok: true, comparacion: await compararTotalConBalance({ descriptor, clienteId, periodo, total, depreciacion }) };
  } catch (e) {
    return respuestaError("compararPruebaConBalance", e);
  }
}

/** El archivo sobre el que se prueba: el que el editor tenga a mano en ese momento. */
async function hojasParaProbar(
  descriptor: DescriptorModulo,
  formData: FormData,
): Promise<{ hojas: GridHoja[]; origen: OrigenPruebaMapeo }> {
  const fuente = String(formData.get("fuente") ?? "").trim();
  if (fuente === "muestra") {
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    return { hojas: await hojasDe(bytes, archivo.name), origen: { tipo: "muestra", nombre: archivo.name } };
  }
  if (fuente === "version") {
    const id = Number(formData.get("versionId"));
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: Number.isInteger(id) ? id : 0 } });
    if (!version || version.moduloCodigo !== descriptor.codigo) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    return {
      hojas: await hojasDeMuestraVersion(version),
      origen: { tipo: "version", nombre: version.muestraNombre ?? "la muestra de la versión" },
    };
  }
  if (fuente === "original") {
    const { hojas, referencia } = await hojasDeOriginalCliente(descriptor, formData.get("recepcionLoteId"));
    return { hojas, origen: { tipo: "original", nombre: referencia.nombreArchivo, cliente: referencia.cliente } };
  }
  throw new ErrorPatron("No hay archivo sobre el que probar el mapeo.");
}

// ============================================================
// CREAR / EDITAR versiones
// ============================================================

/** Las respuestas con que se probó el mapeo; lo que no sea válido no impide guardar el patrón. */
function respuestasPruebaDeTexto(crudo: unknown): RespuestasPrueba | null {
  if (typeof crudo !== "string" || !crudo.trim()) return null;
  try {
    return leerRespuestasPrueba(JSON.parse(crudo));
  } catch {
    return null;
  }
}

const NotaSchema = z.string().trim().max(2000, "La nota no puede superar 2.000 caracteres.");

export async function crearVersionPatron(formData: FormData): Promise<ActionState & { versionId?: number; version?: number }> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  if (!almacenamientoDisponible()) return { ok: false, message: "El almacenamiento de objetos no está configurado: no se puede guardar la muestra." };
  let claveSubida: string | null = null;
  try {
    const descriptor = descriptorDe(formData.get("moduloCodigo"));
    const erp = await aplicativoDePatron(formData.get("erpId"));
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    const specEntrada = specDeFormulario(descriptor, formData.get("specJson"));
    if (!specEntrada) throw new ErrorPatron("Falta el mapeo de columnas.");
    const nota = NotaSchema.safeParse(formData.get("nota") ?? "");
    if (!nota.success) throw new ErrorPatron(nota.error.issues[0]?.message ?? "La nota no es válida.");
    const respuestasPrueba = respuestasPruebaDeTexto(formData.get("respuestasPruebaJson"));
    const aprobar = formData.get("aprobar") === "1";
    const clienteMuestra = await clienteDeMuestra(formData.get("muestraClienteId"));
    const hojas = await hojasDe(bytes, archivo.name);
    const { spec, hoja, encabezado } = prepararVersion(descriptor, hojas, specEntrada, { exigirTipoFormato: true });
    const user = await getCurrentUser();
    if (descriptor.codigo === "INV" && (spec.lecturaEstructurada || formData.get("asistenciaJson"))) {
      if (!user) throw new ErrorPatron("La sesión ya no está disponible.");
      const asistencia = leerAsistenciaMuestra(formData.get("asistenciaJson"), { usuarioId: user.id, erpId: erp.id, sha256: huellaSha256Archivo(bytes) });
      if (!asistencia || !asistenciaCoincideConSpec(asistencia, spec)) {
        throw new ErrorPatron("Revisa y confirma la interpretación de esta muestra antes de guardar el patrón.");
      }
    }

    const creada = await transaccionSerializable(async (tx) => {
      await tomarCandadoTransaccion(tx, `patron-archivo:${erp.id}:${descriptor.codigo}`);
      const existentes = await tx.versionPatronArchivoModulo.findMany({
        where: { erpId: erp.id, moduloCodigo: descriptor.codigo },
        select: { version: true },
      });
      const version = siguienteVersionPatron(existentes.map((v) => v.version));
      const clave = claveMuestraPatronModulo({ moduloCodigo: descriptor.codigo, erpCode: erp.code, version, nombreArchivo: archivo.name });
      await subirObjeto({ key: clave, cuerpo: bytes, contentType: tipoContenidoArchivo(archivo.name, archivo.type) });
      claveSubida = clave;
      const ahora = new Date();
      return tx.versionPatronArchivoModulo.create({
        data: {
          erpId: erp.id,
          moduloCodigo: descriptor.codigo,
          version,
          estado: aprobar ? "aprobada" : "pendiente",
          hoja: spec.hoja,
          filaEncabezado: spec.filaEncabezado,
          primeraFilaDatos: spec.primeraFilaDatos,
          columnaInicial: hoja.columnaInicial ?? 0,
          filaEncabezadoExcel: filaExcelDe(hoja.filasFisicas, spec.filaEncabezado),
          primeraFilaDatosExcel: filaExcelDe(hoja.filasFisicas, spec.primeraFilaDatos),
          encabezadoJson: encabezado,
          specJson: spec as Prisma.InputJsonValue,
          muestraClaveObjeto: clave,
          muestraNombre: archivo.name,
          muestraTamanoBytes: bytes.byteLength,
          muestraSha256: huellaSha256Archivo(bytes),
          muestraClienteId: clienteMuestra.id,
          muestraClienteNombre: clienteMuestra.nombre,
          nota: nota.data || null,
          ...(respuestasPrueba ? { respuestasPrueba } : {}),
          creadoPor: user?.name ?? null,
          creadoPorId: user?.id ?? null,
          ...(aprobar ? { aprobadoPor: user?.name ?? null, aprobadoPorId: user?.id ?? null, aprobadoEn: ahora } : {}),
        },
        select: { id: true, version: true },
      });
    });
    claveSubida = null;

    await logAudit({
      user: user?.name ?? "Sistema",
      action: "CREÓ PATRÓN DE ARCHIVO",
      entity: `${descriptor.label} · ${erp.name} v${creada.version}`,
      detail: `${aprobar ? "aprobada" : "pendiente"} · muestra ${archivo.name}${detalleClienteMuestra(clienteMuestra.nombre)} · hoja «${spec.hoja}» · ${encabezado.filter(Boolean).length} rótulos${detalleValorPatron(descriptor, spec, hoja, encabezado)}`,
    });
    revalidatePath(rutaPatrones(descriptor.codigo));
    return { ok: true, versionId: creada.id, version: creada.version, message: `Versión ${creada.version} de ${erp.name} ${aprobar ? "aprobada" : "guardada como pendiente"}.` };
  } catch (e) {
    if (claveSubida) await eliminarObjeto(claveSubida).catch((error) => registrarError("crearVersionPatron.limpiarMuestra", error));
    return respuestaError("crearVersionPatron", e);
  }
}

/**
 * Sube (o reemplaza) la muestra de una versión PENDIENTE —típicamente una migrada del perfil de un
 * cliente, que nació sin muestra—. La muestra debe coincidir con la versión; el mapeo se traslada
 * a sus columnas y su encabezado pasa a ser la referencia de la versión.
 */
export async function subirMuestraVersionPatron(formData: FormData): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  if (!almacenamientoDisponible()) return { ok: false, message: "El almacenamiento de objetos no está configurado: no se puede guardar la muestra." };
  let claveLocalSubida: string | null = null;
  try {
    const id = Number(formData.get("versionId"));
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id }, include: { erp: { select: { code: true, name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const local = version.estado === "validada_cliente";
    if (!esVersionPendiente(version) && !local) throw new ErrorPatron("Solo se cambia la muestra de una versión pendiente o validada para un cliente. Para otro formato crea una versión nueva.");
    if (local && formData.get("muestraCompartible") !== "1") throw new ErrorPatron("Confirma que la muestra se puede compartir con los usuarios del aplicativo. El original del cliente permanece privado.");
    const descriptor = descriptorDe(version.moduloCodigo);
    const { archivo, bytes } = await bytesDeArchivo(formData.get("archivo"));
    const clienteMuestra = await clienteDeMuestra(formData.get("muestraClienteId"));
    const hojas = await hojasDe(bytes, archivo.name);
    const parsed = SpecModuloSchema.safeParse(version.specJson);
    if (!parsed.success || !Array.isArray(version.encabezadoJson)) throw new ErrorPatron("El mapeo guardado de la versión es ilegible.");
    const ubicacion = mejorVersion(descriptor, hojas, [baseComparable(normalizarSpecModulo(descriptor, parsed.data), version.encabezadoJson as unknown[])]);
    if (!ubicacion?.coincidencia.elegible) {
      throw new ErrorPatron(`La muestra no coincide con esta versión (${ubicacion?.coincidencia.porcentaje ?? 0} %). Para ese formato crea una versión nueva.`);
    }
    // Una versión migrada puede no declarar aún su tipo: se declara al editarla o al aprobarla.
    const { spec, hoja: hojaMuestra, encabezado } = prepararVersion(descriptor, hojas, aplicarPatronASpec(descriptor, ubicacion).spec, { exigirTipoFormato: false });
    // Una subida concurrente nunca puede sobrescribir el objeto que acaba de aprobarse.
    const clave = claveMuestraPatronModulo({ moduloCodigo: version.moduloCodigo, erpCode: version.erp.code, version: version.version, nombreArchivo: local ? `${randomUUID()}-${archivo.name}` : archivo.name });
    await subirObjeto({ key: clave, cuerpo: bytes, contentType: tipoContenidoArchivo(archivo.name, archivo.type) });
    if (local) claveLocalSubida = clave;
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id, estado: version.estado, actualizadoEn: version.actualizadoEn },
      data: {
        // Una versión local ya leyó una carga confirmada: su especificación es inmutable.
        ...(!local ? {
          hoja: spec.hoja,
          filaEncabezado: spec.filaEncabezado,
          primeraFilaDatos: spec.primeraFilaDatos,
          columnaInicial: hojaMuestra.columnaInicial ?? 0,
          filaEncabezadoExcel: filaExcelDe(hojaMuestra.filasFisicas, spec.filaEncabezado),
          primeraFilaDatosExcel: filaExcelDe(hojaMuestra.filasFisicas, spec.primeraFilaDatos),
          encabezadoJson: encabezado,
          specJson: spec as Prisma.InputJsonValue,
        } : {}),
        muestraClaveObjeto: clave,
        muestraNombre: archivo.name,
        muestraTamanoBytes: bytes.byteLength,
        muestraSha256: huellaSha256Archivo(bytes),
        muestraOrigen: "subida",
        muestraClienteId: clienteMuestra.id,
        muestraClienteNombre: clienteMuestra.nombre,
      },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió mientras se subía la muestra. Recarga la página.");
    claveLocalSubida = null;
    if (version.muestraClaveObjeto && version.muestraClaveObjeto !== clave) {
      await eliminarObjeto(version.muestraClaveObjeto).catch((error) => registrarError("subirMuestraVersionPatron.limpiar", error));
    }
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "SUBIÓ MUESTRA DE PATRÓN",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${archivo.name}${detalleClienteMuestra(clienteMuestra.nombre)} · coincidencia ${ubicacion.coincidencia.porcentaje} %${detalleValorPatron(descriptor, spec, hojaMuestra, encabezado)}`,
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: `Muestra guardada (${ubicacion.coincidencia.porcentaje} % de coincidencia).` };
  } catch (e) {
    if (claveLocalSubida) await eliminarObjeto(claveLocalSubida).catch((error) => registrarError("subirMuestraVersionPatron.limpiarConflicto", error));
    return respuestaError("subirMuestraVersionPatron", e);
  }
}

/**
 * Genera la muestra de una versión guardada desde un cargue: el recorte anónimo y verificado de su
 * original (primeras filas, identificaciones y nombres ficticios). La confirmación del cargue ya
 * lo intenta sola; esto es el reintento y el camino de las versiones anteriores a esa regla.
 */
export async function generarMuestraRecortadaVersion(versionId: number): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: Number(versionId) || 0 }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    if (version.archivoOrigenId == null) {
      throw new ErrorPatron("Solo una versión guardada desde un cargue genera su muestra a partir del original.");
    }
    // Regenerar: solo una muestra que ya era copia del original (nunca una que subió alguien), y
    // también en una versión aprobada: la nueva se verifica contra el patrón antes de guardarse.
    const regenerar = version.muestraClaveObjeto != null;
    if (regenerar && version.muestraOrigen !== "recorte_original") {
      throw new ErrorPatron("Esta muestra la subió un administrador: para cambiarla usa «Cambiar muestra».");
    }
    if (!regenerar && version.estado !== "validada_cliente") {
      throw new ErrorPatron("Solo una versión guardada desde un cargue genera su muestra a partir del original.");
    }
    const descriptor = descriptorDe(version.moduloCodigo);
    const muestra = await guardarMuestraRecortada(version.id, { reemplazar: regenerar });
    if (!muestra.ok) return { ok: false, message: `No se pudo ${regenerar ? "regenerar" : "generar"} la muestra: ${muestra.motivo} Sube una muestra del aplicativo.` };
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: regenerar ? "REGENERÓ MUESTRA DE PATRÓN" : "GENERÓ MUESTRA DE PATRÓN",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${muestra.nombre} · copia del original (primeras filas, con su formato) con las personas ficticias, verificada contra el patrón${detalleClienteMuestra(version.clienteOrigenNombre)}`,
      ...(version.clienteOrigenId != null ? { clientId: version.clienteOrigenId } : {}),
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: muestra.yaTenia ? "La versión ya tenía muestra." : `Muestra ${regenerar ? "regenerada" : "generada"}: ${muestra.nombre}.` };
  } catch (e) {
    return respuestaError("generarMuestraRecortadaVersion", e);
  }
}

/**
 * Indica a mano de qué cliente es la muestra de una versión que ya la tenía sin ese dato (las
 * anteriores al 21/Oct/2026). Opcional y solo de consulta: no toca el formato ni la muestra, así
 * que vale en cualquier estado, también aprobada. Solo escribe si el dato sigue vacío; si después
 * se reemplaza la muestra, la subida vuelve a pedir el cliente.
 */
export async function asignarClienteMuestraVersionPatron(versionId: number, clienteId: number): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  try {
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: Number(versionId) || 0 }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    if (!version.muestraClaveObjeto) throw new ErrorPatron("La versión no tiene muestra: el cliente se indica al subirla.");
    if (version.muestraClienteId != null) throw new ErrorPatron(`Ya se indicó de qué cliente es la muestra (${version.muestraClienteNombre ?? "sin nombre"}).`);
    const cliente = await clienteDeMuestra(clienteId);
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id: version.id, muestraClienteId: null, muestraClaveObjeto: version.muestraClaveObjeto },
      data: { muestraClienteId: cliente.id, muestraClienteNombre: cliente.nombre },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió mientras se guardaba. Recarga la página.");
    const descriptor = descriptorDe(version.moduloCodigo);
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "INDICÓ EL CLIENTE DE LA MUESTRA DEL PATRÓN",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${version.muestraNombre ?? "muestra"}${detalleClienteMuestra(cliente.nombre)} · solo de consulta: no restringe el uso de la versión`,
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: `Muestra de ${cliente.nombre}.` };
  } catch (e) {
    return respuestaError("asignarClienteMuestraVersionPatron", e);
  }
}

const ActualizarVersionSchema = z.object({
  id: z.number().int().positive(),
  actualizadoEn: z.string().min(1),
  specJson: z.string().min(2),
  nota: NotaSchema.optional(),
  /** Con qué respuestas de la carga se probó el mapeo: quedan para la próxima edición. */
  respuestasPrueba: z.unknown().optional(),
  /** La huella de los cargues en firme que el usuario vio al confirmar que la modifica. */
  usoConfirmado: z.string().max(200_000).optional(),
});

/**
 * Edita el mapeo de una versión PENDIENTE o INACTIVA sobre su muestra; la que está en uso se
 * desactiva primero. Si ya leyó cargues en firme, no guarda hasta que se confirme con los cargues a
 * la vista: devuelve `uso` para preguntarlo. Esos cargues no cambian (cada uno guarda sus datos), y
 * la inactiva sigue inactiva: lo editado rige cuando se reactive.
 */
export async function actualizarVersionPatron(input: z.input<typeof ActualizarVersionSchema>): Promise<ActionState & { uso?: UsoEdicionVm }> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const validacion = ActualizarVersionSchema.safeParse(input);
  if (!validacion.success) return { ok: false, message: validacion.error.issues[0]?.message ?? "Datos inválidos." };
  try {
    const datos = validacion.data;
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: datos.id }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const motivo = motivoNoEditable({ estado: version.estado, conMuestra: version.muestraClaveObjeto != null });
    if (motivo) throw new ErrorPatron(motivo);
    if (version.actualizadoEn.toISOString() !== datos.actualizadoEn) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");
    const { uso, cargues } = await usoVersionParaEditar(version);
    if (uso.total > 0 && datos.usoConfirmado !== uso.huella) {
      return { ok: false, message: "Confirma que quieres modificar la versión: tiene cargues en firme.", uso };
    }
    const descriptor = descriptorDe(version.moduloCodigo);
    const specEntrada = specDeFormulario(descriptor, datos.specJson);
    if (!specEntrada) throw new ErrorPatron("Falta el mapeo de columnas.");
    const hojas = await hojasDeMuestraVersion(version);
    const { spec, hoja, encabezado } = prepararVersion(descriptor, hojas, specEntrada, { exigirTipoFormato: true });
    const respuestasPrueba = leerRespuestasPrueba(datos.respuestasPrueba);
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id: datos.id, estado: version.estado, actualizadoEn: version.actualizadoEn },
      data: {
        hoja: spec.hoja,
        filaEncabezado: spec.filaEncabezado,
        primeraFilaDatos: spec.primeraFilaDatos,
        columnaInicial: hoja.columnaInicial ?? 0,
        filaEncabezadoExcel: filaExcelDe(hoja.filasFisicas, spec.filaEncabezado),
        primeraFilaDatosExcel: filaExcelDe(hoja.filasFisicas, spec.primeraFilaDatos),
        encabezadoJson: encabezado,
        specJson: spec as Prisma.InputJsonValue,
        ...(datos.nota !== undefined ? { nota: datos.nota || null } : {}),
        ...(respuestasPrueba ? { respuestasPrueba } : {}),
      },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "EDITÓ PATRÓN DE ARCHIVO",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${version.estado} · hoja «${spec.hoja}» · encabezado fila ${spec.filaEncabezado}${detalleValorPatron(descriptor, spec, hoja, encabezado)}${detalleAuditoriaUso(cargues)}`,
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: version.estado === "inactiva" ? `Versión ${version.version} actualizada. Sigue inactiva: reactívala para usarla.` : "Versión actualizada." };
  } catch (e) {
    return respuestaError("actualizarVersionPatron", e);
  }
}

const DeclararTipoSchema = z.object({
  id: z.number().int().positive(),
  actualizadoEn: z.string().min(1),
  tipoFormato: z.enum(TIPOS_FORMATO_DECLARABLES as readonly [string, ...string[]]).transform((t) => t as TipoFormatoCartera),
});

/**
 * Declara el TIPO DE FORMATO de una versión de Cartera o CxP sin tocar su mapeo de columnas. En
 * una pendiente se puede cambiar cuantas veces haga falta; en una aprobada o inactiva solo se
 * declara si aún no lo tenía (las versiones anteriores a la declaración): para cambiarlo después
 * se edita inactiva o se crea una versión nueva. Los cargues ya hechos conservan su propio mapeo; lo declarado rige
 * desde el próximo archivo (qué se valida y, si el nivel cambia, cómo se lee cada fila).
 */
export async function declararTipoFormatoVersion(input: z.input<typeof DeclararTipoSchema>): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const validacion = DeclararTipoSchema.safeParse(input);
  if (!validacion.success) return { ok: false, message: "Elige un tipo de formato válido." };
  try {
    const datos = validacion.data;
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: datos.id }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const descriptor = descriptorDe(version.moduloCodigo);
    if (!descriptor.crucePorTercero.detalleTercero) throw new ErrorPatron("El tipo de formato solo aplica a Cartera y Cuentas por pagar.");
    if (version.actualizadoEn.toISOString() !== datos.actualizadoEn) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");
    const guardado = SpecModuloSchema.safeParse(version.specJson);
    if (!guardado.success) throw new ErrorPatron("El mapeo guardado de la versión es ilegible.");
    const anterior = tipoFormatoCartera(guardado.data);
    if (anterior.declarado && anterior.tipo === datos.tipoFormato) {
      return { ok: true, message: `La versión ${version.version} ya es ${INFO_TIPO_FORMATO[datos.tipoFormato].etiqueta.toLowerCase()}.` };
    }
    if (anterior.declarado && !esVersionPendiente(version)) {
      throw new ErrorPatron("Esta versión ya tiene su tipo declarado y no está pendiente: para cambiarlo desactívala y edítala, o crea una versión nueva a partir de ella.");
    }
    const spec = normalizarSpecModulo(descriptor, { ...guardado.data, tipoFormato: datos.tipoFormato });
    const error = validarSpecModulo(descriptor, spec);
    if (error) throw new ErrorPatron(error);
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id: datos.id, estado: version.estado, actualizadoEn: version.actualizadoEn },
      data: { specJson: spec as Prisma.InputJsonValue },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");

    const nivelAntes = nivelCarteraDeSpec(guardado.data);
    const nivelAhora = nivelCarteraDeSpec(spec);
    const antes = anterior.declarado
      ? INFO_TIPO_FORMATO[anterior.tipo].etiqueta
      : `sin declarar (parecía ${INFO_TIPO_FORMATO[anterior.tipo].etiqueta.toLowerCase()})`;
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "DECLARÓ TIPO DE FORMATO DEL PATRÓN",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${INFO_TIPO_FORMATO[datos.tipoFormato].etiqueta} · antes: ${antes} · versión ${version.estado}`
        + (nivelAntes !== nivelAhora ? ` · cada fila pasa de ${nivelAntes} a ${nivelAhora}` : ""),
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: `Versión ${version.version}: ${INFO_TIPO_FORMATO[datos.tipoFormato].etiqueta.toLowerCase()}.` };
  } catch (e) {
    return respuestaError("declararTipoFormatoVersion", e);
  }
}

const DeclararContenidoSchema = z.object({
  id: z.number().int().positive(),
  actualizadoEn: z.string().min(1),
  /** Una respuesta de «¿Qué trae este archivo?» del módulo; null = sin declarar. */
  contenido: z.string().max(40).nullable(),
});

/**
 * Declara QUÉ TRAE el archivo de una versión de Ingresos o Activos fijos (facturas, notas crédito,
 * costo…). Se puede cambiar en cualquier estado porque no toca el mapeo: solo se muestra en el
 * listado y en la carga, que avisa si se responde otra cosa.
 */
export async function declararContenidoVersion(input: z.input<typeof DeclararContenidoSchema>): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const validacion = DeclararContenidoSchema.safeParse(input);
  if (!validacion.success) return { ok: false, message: "Elige qué trae el archivo." };
  try {
    const datos = validacion.data;
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id: datos.id }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const descriptor = descriptorDe(version.moduloCodigo);
    if (opcionesContenido(descriptor).length === 0) throw new ErrorPatron("Qué trae el archivo solo se declara en Ingresos y Activos fijos.");
    if (datos.contenido != null && contenidoDeclaradoValido(descriptor, datos.contenido) == null) throw new ErrorPatron("Elige qué trae el archivo.");
    if (version.actualizadoEn.toISOString() !== datos.actualizadoEn) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");
    const antes = textoContenido(descriptor, version.contenidoDeclarado) ?? "sin declarar";
    const ahora = textoContenido(descriptor, datos.contenido) ?? "Sin declarar";
    if ((version.contenidoDeclarado ?? null) === datos.contenido) {
      return { ok: true, message: `La versión ${version.version} ya está así: ${ahora.toLowerCase()}.` };
    }
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id: datos.id, actualizadoEn: version.actualizadoEn },
      data: { contenidoDeclarado: datos.contenido },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió desde que la abriste. Recarga la página.");

    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "DECLARÓ QUÉ TRAE EL PATRÓN",
      entity: `${descriptor.label} · ${version.erp.name} v${version.version}`,
      detail: `${ahora} · antes: ${antes} · versión ${version.estado}`,
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: `Versión ${version.version}: ${ahora.toLowerCase()}.` };
  } catch (e) {
    return respuestaError("declararContenidoVersion", e);
  }
}

const EstadoSchema = z.object({
  id: z.number().int().positive(),
  estado: z.enum(["aprobada", "inactiva", "validada_cliente"]),
});

/** Aprueba (exige muestra), desactiva o reactiva una versión. */
export async function cambiarEstadoVersionPatron(input: z.input<typeof EstadoSchema>): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const validacion = EstadoSchema.safeParse(input);
  if (!validacion.success) return { ok: false, message: "Datos inválidos." };
  try {
    const { id, estado } = validacion.data;
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    if (!transicionPatronPermitida(version.estado, estado)) {
      throw new ErrorPatron(estado === "aprobada" ? "La versión ya está aprobada." : "La versión ya está inactiva.");
    }
    if (estado === "validada_cliente" && (version.archivoOrigenId == null || version.clienteOrigenId == null || version.aprobadoEn != null)) {
      throw new ErrorPatron("Solo se puede reactivar para su cliente un formato aprendido de una carga confirmada y no aprobado globalmente.");
    }
    if (estado === "aprobada") {
      const motivo = motivoNoAprobable(version);
      if (motivo) throw new ErrorPatron(motivo);
      if (version.archivoOrigenId != null) {
        // La muestra compartida se comprueba otra vez al aprobar; jamás usamos el original privado.
        const descriptor = descriptorDe(version.moduloCodigo);
        const parsed = SpecModuloSchema.safeParse(version.specJson);
        if (!parsed.success || !Array.isArray(version.encabezadoJson)) throw new ErrorPatron("El mapeo guardado no es válido.");
        const hojas = await hojasDeMuestraVersion(version);
        const ubicacion = mejorVersion(descriptor, hojas, [baseComparable(parsed.data, version.encabezadoJson)]);
        if (!ubicacion?.coincidencia.elegible) throw new ErrorPatron("La muestra compartida ya no coincide con el patrón. Sube una muestra válida antes de aprobar.");
        // El agrupador solo se exige a una versión pendiente: reactivar una que ya funcionaba, o
        // aprobar la de un cliente, no debe pedir rehacerla (al editarla sí se exige).
        prepararVersion(descriptor, hojas, aplicarPatronASpec(descriptor, ubicacion).spec, { exigirTipoFormato: true, exigirAgrupador: version.estado === "pendiente" });
      }
      if (descriptorDe(version.moduloCodigo).crucePorTercero.detalleTercero) {
        const spec = SpecModuloSchema.safeParse(version.specJson);
        if (version.estado === "pendiente" && (!spec.success || !spec.data.tipoFormato)) {
          throw new ErrorPatron(`${MENSAJE_TIPO_FORMATO} Edita la versión antes de aprobarla.`);
        }
        // Ni se aprueba ni se reactiva una versión por cuenta y NIT: ese formato ya no concilia.
        if (spec.success && !esTipoFormatoDeclarable(tipoFormatoCartera(spec.data).tipo)) {
          throw new ErrorPatron(MENSAJE_FORMATO_NO_CONCILIABLE);
        }
      }
    }
    const user = await getCurrentUser();
    const actualizada = await prisma.versionPatronArchivoModulo.updateMany({
      where: { id, estado: version.estado, actualizadoEn: version.actualizadoEn },
      data: estado === "aprobada"
        ? { estado, aprobadoPor: user?.name ?? null, aprobadoPorId: user?.id ?? null, aprobadoEn: new Date() }
        : { estado },
    });
    if (actualizada.count !== 1) throw new ErrorPatron("La versión cambió mientras se actualizaba. Recarga la página.");
    const accion = estado === "aprobada" ? (version.estado === "inactiva" ? "REACTIVÓ" : "APROBÓ") : estado === "validada_cliente" ? "REACTIVÓ PARA CLIENTE" : "DESACTIVÓ";
    await logAudit({
      user: user?.name ?? "Sistema",
      action: `${accion} PATRÓN DE ARCHIVO`,
      entity: `${version.moduloCodigo} · ${version.erp.name} v${version.version}`,
      detail: `${version.estado} → ${estado}`,
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: estado === "aprobada" ? `Versión ${version.version} aprobada.` : estado === "validada_cliente" ? `Versión ${version.version} reactivada para su cliente.` : `Versión ${version.version} desactivada.` };
  } catch (e) {
    return respuestaError("cambiarEstadoVersionPatron", e);
  }
}

const BorrarSchema = z.object({ id: z.number().int().positive() });

/**
 * Borra una versión PENDIENTE o INACTIVA y su muestra del almacén. Los cargues ya hechos con ella
 * no cambian: guardan su propio mapeo (`patron_version_id` es solo una referencia informativa). Un
 * archivo que se analizó con ella y aún no se carga pide volver a analizarlo.
 */
export async function borrarVersionPatron(input: z.input<typeof BorrarSchema>): Promise<ActionState> {
  const permiso = await authorizePermiso(PERMISO);
  if (!permiso.ok) return { ok: false, message: permiso.message };
  const validacion = BorrarSchema.safeParse(input);
  if (!validacion.success) return { ok: false, message: "Datos inválidos." };
  try {
    const { id } = validacion.data;
    const version = await prisma.versionPatronArchivoModulo.findUnique({ where: { id }, include: { erp: { select: { name: true } } } });
    if (!version) throw new ErrorPatron("La versión ya no existe.");
    await exigirAlcanceVersion(version);
    const motivo = motivoNoBorrable(version);
    if (motivo) throw new ErrorPatron(motivo);
    // Solo si sigue en el estado que se vio: si alguien la aprobó entretanto, no se borra.
    const borrada = await prisma.versionPatronArchivoModulo.deleteMany({ where: { id, estado: version.estado } });
    if (borrada.count !== 1) throw new ErrorPatron("La versión cambió mientras se borraba. Recarga la página.");
    if (version.muestraClaveObjeto) {
      await eliminarObjeto(version.muestraClaveObjeto).catch((error) => registrarError("borrarVersionPatron.muestra", error));
    }
    const user = await getCurrentUser();
    await logAudit({
      user: user?.name ?? "Sistema",
      action: "BORRÓ PATRÓN DE ARCHIVO",
      entity: `${version.moduloCodigo} · ${version.erp.name} v${version.version}`,
      detail: [
        version.estado,
        `${version.vecesUsado} ${version.vecesUsado === 1 ? "uso" : "usos"}`,
        version.muestraNombre ? `muestra ${version.muestraNombre}` : "sin muestra",
        ...(version.clienteOrigenNombre ? [`solo para ${version.clienteOrigenNombre}`] : []),
      ].join(" · "),
    });
    revalidatePath(rutaPatrones(version.moduloCodigo));
    return { ok: true, message: `Versión ${version.version} borrada.` };
  } catch (e) {
    return respuestaError("borrarVersionPatron", e);
  }
}

/**
 * Quién usa una versión: los clientes cuyo último cargue del módulo se leyó con ella («la usan
 * hoy»), los que la usaron antes y los borradores en curso. Lo ve quien ve la lista de patrones;
 * los clientes fuera de su cartera solo se cuentan.
 */
export async function usoVersionPatron(versionId: number): Promise<{ ok: true; uso: UsoVersionVm } | { ok: false; message: string }> {
  const permiso = await authorizePermiso("modulos_datos:crear");
  if (!permiso.ok) return { ok: false, message: permiso.message };
  if (!Number.isInteger(versionId) || versionId <= 0) return { ok: false, message: "Versión inválida." };
  try {
    const version = await prisma.versionPatronArchivoModulo.findUnique({
      where: { id: versionId },
      select: { id: true, erpId: true, moduloCodigo: true, version: true, creadoEn: true, archivoOrigenId: true, erp: { select: { name: true } } },
    });
    if (!version) return { ok: false, message: "La versión ya no existe." };
    const [conEsta, borradores, versiones, alcance] = await Promise.all([
      carguesDeVersion(version),
      prisma.moduloImportacionLote.findMany({
        where: { patronVersionId: version.id },
        select: { clienteId: true, archivoNombre: true, creadoEn: true },
      }),
      prisma.versionPatronArchivoModulo.findMany({ where: { moduloCodigo: version.moduloCodigo }, select: { id: true, version: true, erpId: true } }),
      alcanceLecturaUsuario(),
    ]);
    // Todos los cargues del módulo de esos clientes: para saber si su último cargue la usó.
    const clientes = [...new Set(conEsta.map((c) => c.clienteId))];
    const encabezados = clientes.length
      ? await prisma.moduloDatoEncabezado.findMany({
          where: { moduloCodigo: version.moduloCodigo, clienteId: { in: clientes } },
          select: { id: true, clienteId: true, nombreCliente: true, periodo: true, patronVersionId: true, creadoEn: true, cargadoPor: true },
        })
      : [];
    // Los archivos agregados a un cargue y el cargue del que salió la versión no la guardan en su
    // encabezado: se suman como cargues leídos con ella.
    const claves = new Set(conEsta.map((c) => c.clave));
    const cargues = [
      ...encabezados.map(({ id, ...e }) => (claves.has(`c${id}`) ? { ...e, patronVersionId: version.id } : e)),
      ...conEsta.filter((c) => c.agregado).map((c) => ({
        clienteId: c.clienteId, nombreCliente: c.nombreCliente, periodo: c.periodo,
        patronVersionId: version.id, creadoEn: c.cargadoEn, cargadoPor: c.cargadoPor,
      })),
    ];
    const idsBorrador = [...new Set(borradores.flatMap((b) => (b.clienteId == null ? [] : [b.clienteId])))];
    const nombres = idsBorrador.length
      ? new Map((await prisma.client.findMany({ where: { id: { in: idsBorrador } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]))
      : new Map<number, string>();
    const enCartera = (clienteId: number) => alcance.todos || alcance.clientIds.includes(clienteId);
    return {
      ok: true,
      uso: usoDeVersion({
        versionId: version.id,
        erpId: version.erpId,
        cargues,
        borradores: borradores.flatMap((b) => (b.clienteId == null ? [] : [{
          clienteId: b.clienteId,
          nombreCliente: nombres.get(b.clienteId) ?? `Cliente ${b.clienteId}`,
          archivoNombre: b.archivoNombre,
          creadoEn: b.creadoEn,
        }])),
        versiones: new Map(versiones.map((v) => [v.id, { version: v.version, erpId: v.erpId }])),
        enCartera,
      }),
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("usoVersionPatron", e) };
  }
}
