import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { requirePermiso } from "@/lib/rbac";
import { clientesParaMuestra } from "@/lib/modulos/patrones/servidor";
import { BackLink, PageHeader } from "@/components/ui";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { sumaDelRol } from "@/lib/modulos/columna-doble";
import { ERP_MANUAL_CODE } from "@/lib/erp-procesos";
import EditorPatronClient, { type BasePatron } from "../editor-patron-client";
import { preguntasCargaDeModulo } from "@/lib/modulos/mapeo-de-carga";
import { funcionBetaActiva } from "@/lib/beta/funciones";
import { respuestasPruebaDeVersion } from "@/lib/modulos/patrones/respuestas-version-servidor";

// Nueva versión de patrón de archivo (Administrador). `?erp=` preselecciona el aplicativo,
// `?recepcion=` prellena con el archivo de un cliente que no coincidió y `?base=` parte de otra
// versión («Nueva a partir de esta»).
export default async function NuevoPatronPage({
  params,
  searchParams,
}: {
  params: Promise<{ codigo: string }>;
  searchParams: Promise<{ erp?: string; recepcion?: string; base?: string }>;
}) {
  await requirePermiso("perfiles_carga:administrar");
  const { codigo } = await params;
  const sp = await searchParams;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) notFound();

  const baseId = Number(sp.base);
  const recepcion = /^[0-9a-f-]{36}$/i.test(sp.recepcion ?? "") ? sp.recepcion! : null;
  const [erps, baseFila, clientes, original, probarVariantes] = await Promise.all([
    prisma.erp.findMany({
      where: { active: true, code: { not: ERP_MANUAL_CODE } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    Number.isInteger(baseId) && baseId > 0
      ? prisma.versionPatronArchivoModulo.findFirst({
          where: { id: baseId, moduloCodigo },
          select: {
            version: true, erpId: true, specJson: true, encabezadoJson: true, clienteOrigenId: true,
            creadoEn: true, respuestasPrueba: true, contenidoDeclarado: true, erp: { select: { name: true } },
          },
        })
      : Promise.resolve(null),
    // «Cliente de la muestra»: los clientes del alcance de quien crea el patrón.
    clientesParaMuestra(),
    // Desde el archivo de un cliente que no coincidió, ese cliente llega preseleccionado.
    recepcion
      ? prisma.archivoOriginalModulo.findFirst({ where: { loteId: recepcion, moduloCodigo }, select: { clienteId: true } })
      : Promise.resolve(null),
    funcionBetaActiva("modulos_probar_variantes"),
  ]);
  if (baseFila?.clienteOrigenId != null) await requirePermiso("perfiles_carga:administrar", { clientId: baseFila.clienteOrigenId, modo: "lectura" });
  const erpPedido = Number(sp.erp);
  const erpInicial = Number.isInteger(erpPedido) && erps.some((e) => e.id === erpPedido) ? erpPedido : (baseFila?.erpId ?? null);
  const base: BasePatron | null = baseFila
    ? { version: baseFila.version, specJson: JSON.stringify(baseFila.specJson), encabezadoJson: JSON.stringify(baseFila.encabezadoJson), respuestas: await respuestasPruebaDeVersion(descriptor, baseFila), respuestasGuardadas: baseFila.respuestasPrueba != null }
    : null;
  // Solo si está en el alcance (si no, el editor tampoco puede leer ese original).
  const clienteMuestraInicial = original && clientes.some((c) => c.id === original.clienteId) ? original.clienteId : null;

  return (
    <div>
      <div className="mb-3">
        <BackLink href={`/modulos/${codigo.toLowerCase()}/patrones`} label="Patrones de archivo" />
      </div>
      <PageHeader
        title={`Nuevo patrón · ${descriptor.label}`}
        subtitle={moduloCodigo === "INV"
          ? "Elige el aplicativo y sube una muestra. La asistencia reconocerá el formato, te mostrará los productos y te pedirá aclaraciones si hacen falta. Revisa la lectura y guarda el patrón para reutilizarlo."
          : "Sube un archivo de muestra del aplicativo, indica cómo se lee y guarda la versión. Los archivos que coincidan en 80 % o más se cargarán sin configurar columnas."}
      />
      <EditorPatronClient
        moduloCodigo={moduloCodigo}
        moduloLabel={descriptor.label}
        roles={descriptor.columnas.map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, tipo: c.tipo, requerido: c.requerido, ...(c.nombre === descriptor.valor ? { derivaDe: descriptor.valorAlterno ?? [] } : {}), ...sumaDelRol(descriptor, c.nombre) }))}
        clasificadorRol={descriptor.clasificador}
        rolValor={descriptor.valor}
        confirmarValorSinImpuestos={descriptor.confirmarValorSinImpuestos === true}
        cuentaEnClasificador={descriptor.cuentaDesdeClasificador === true}
        conNivelCartera={descriptor.crucePorTercero.detalleTercero === true}
        preguntasCarga={preguntasCargaDeModulo(descriptor)}
        erps={erps.map((e) => ({ id: e.id, nombre: e.name }))}
        erpInicial={erpInicial}
        recepcionLoteId={recepcion}
        base={base}
        clientes={clientes}
        clienteMuestraInicial={clienteMuestraInicial}
        probarVariantes={probarVariantes}
      />
    </div>
  );
}
