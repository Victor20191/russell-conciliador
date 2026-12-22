"use server";

// «Probar variantes (Beta)» del editor de estructura: vuelve a leer el archivo
// con el motor actual cambiando una opción a la vez y dice cuál deja el borrador
// cuadrado. SOLO LECTURA: no crea borradores, no toca el perfil ni las
// correcciones del cliente. La variante elegida se aplica en el editor y se
// confirma con «Reprocesar sin IA» (la acción de siempre).
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/dal";
import { authorizePermiso } from "@/lib/rbac";
import { mensajeErrorBD } from "@/lib/errores";
import { ProbarVariantesBalanceSchema } from "@/lib/definitions";
import { getFuncionBetaDef, type FuncionBetaDef } from "@/lib/beta/catalogo";
import { funcionBetaActiva } from "@/lib/beta/funciones";
import { consumirArchivoBalanceTemporal } from "@/lib/balance/archivo-temporal-servidor";
import { mensajeTamanoBalanceNoPermitido } from "@/lib/balance/limites-archivo";
import { ingerir } from "@/lib/balance/extraccion/ingesta";
import { probarVariantesLectura } from "@/lib/balance/extraccion/variantes";
import { vistaPruebaVariantes, type PruebaVariantesVista } from "@/lib/balance/extraccion/variantes-vista";
import { correccionesDeRegistros } from "@/lib/balance/filas-lectura";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";

const CLAVE = "balance_probar_variantes" as const;
// El del catálogo (el tipo obliga a que coincidan).
const PERMISO: FuncionBetaDef["permiso"] = "perfiles_carga:administrar";
// Tiempo de la búsqueda en la app (arreglos por cuenta incluidos). La búsqueda cede
// el proceso entre lectura y lectura, así que las demás peticiones siguen avanzando.
const LIMITE_BUSQUEDA_MS = 20_000;

export async function probarVariantesBalance(
  formData: FormData,
): Promise<{ ok: true; prueba: PruebaVariantesVista } | { ok: false; message: string }> {
  const def = getFuncionBetaDef(CLAVE);
  if (!(await funcionBetaActiva(CLAVE))) {
    return { ok: false, message: `«${def.nombre}» está apagada en Parametrización › Parámetros de alertas.` };
  }
  const authz = await authorizePermiso(PERMISO);
  if (!authz.ok) return { ok: false, message: authz.message };

  let specBruto: unknown;
  try {
    specBruto = JSON.parse(String(formData.get("spec") ?? ""));
  } catch {
    return { ok: false, message: "La estructura del archivo no es válida. Vuelve a intentarlo." };
  }
  const clienteIdBruto = Number(formData.get("clienteId"));
  const parsed = ProbarVariantesBalanceSchema.safeParse({
    spec: specBruto,
    clienteId: Number.isInteger(clienteIdBruto) && clienteIdBruto > 0 ? clienteIdBruto : null,
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "La estructura del archivo no es válida." };
  const { spec, clienteId } = parsed.data;
  if (clienteId != null) {
    const alcance = await authorizePermiso(PERMISO, { clientId: clienteId });
    if (!alcance.ok) return { ok: false, message: alcance.message };
  }

  // El archivo llega por el canal temporal por fragmentos (igual que al reprocesar).
  const loteId = String(formData.get("loteIdSolicitud") ?? "").trim();
  if (!loteId) return { ok: false, message: "La prueba no tiene un identificador válido. Vuelve a intentarlo." };
  const usuario = await getCurrentUser();
  if (!usuario) return { ok: false, message: "La sesión ya no es válida. Ingresa nuevamente." };

  try {
    const temporal = await consumirArchivoBalanceTemporal({ loteId, usuarioId: usuario.id });
    if (!temporal.ok) return temporal;
    const errorTamano = mensajeTamanoBalanceNoPermitido(temporal.archivo.nombre, temporal.archivo.tamano);
    if (errorTamano) return { ok: false, message: errorTamano };

    const inicio = Date.now();
    const ingesta = await ingerir(temporal.archivo.contenido, temporal.archivo.nombre);
    if (ingesta.modo !== "tabular") {
      return { ok: false, message: "Este archivo se lee con extracción directa (PDF o texto): no hay variantes de estructura que probar." };
    }
    const [ajustes, registros, umbrales] = await Promise.all([
      clienteId != null ? prisma.ajustesCargaBalance.findUnique({ where: { clienteId }, select: { imputarSoloHojas: true } }) : null,
      clienteId != null ? prisma.correccionCargaBalance.findMany({ where: { clienteId } }) : [],
      getUmbralesAlertas(),
    ]);
    const correcciones = correccionesDeRegistros(registros);
    const imputarSoloHojas = ajustes?.imputarSoloHojas === true;
    const resultado = await probarVariantesLectura({
      hojas: ingesta.hojas,
      params: { nit: null, periodoInicial: null, periodoFinal: null, estandar: "NIF" },
      base: spec,
      imputarSoloHojas,
      correcciones,
      umbrales,
      limiteMs: LIMITE_BUSQUEDA_MS,
    });
    return {
      ok: true,
      prueba: vistaPruebaVariantes(resultado, {
        segundos: (Date.now() - inicio) / 1000,
        correccionesCliente: correcciones.length,
        imputarSoloHojasCliente: imputarSoloHojas,
      }),
    };
  } catch (e) {
    return { ok: false, message: mensajeErrorBD("probarVariantesBalance", e) };
  }
}
