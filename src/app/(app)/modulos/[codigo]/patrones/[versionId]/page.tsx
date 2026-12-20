import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { requirePermiso } from "@/lib/rbac";
import { BackLink, PageHeader } from "@/components/ui";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { sumaDelRol } from "@/lib/modulos/columna-doble";
import { motivoNoEditable } from "@/lib/modulos/patrones/version";
import { usoVersionParaEditar } from "@/lib/modulos/patrones/edicion-version-servidor";
import EditorPatronClient from "../editor-patron-client";
import { preguntasCargaDeModulo } from "@/lib/modulos/mapeo-de-carga";
import { funcionBetaActiva } from "@/lib/beta/funciones";
import { respuestasPruebaDeVersion } from "@/lib/modulos/patrones/respuestas-version-servidor";

// Edición de una versión PENDIENTE o INACTIVA sobre su muestra (Administrador). La que está en uso
// se desactiva primero; si ya leyó cargues en firme, el editor lo pregunta antes de abrirla.
export default async function EditarPatronPage({ params }: { params: Promise<{ codigo: string; versionId: string }> }) {
  await requirePermiso("perfiles_carga:administrar");
  const { codigo, versionId } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  const id = Number(versionId);
  if (!descriptor || !Number.isInteger(id) || id <= 0) notFound();

  const version = await prisma.versionPatronArchivoModulo.findFirst({
    where: { id, moduloCodigo },
    include: { erp: { select: { name: true } } },
  });
  if (!version) notFound();
  if (version.clienteOrigenId != null) await requirePermiso("perfiles_carga:administrar", { clientId: version.clienteOrigenId, modo: "lectura" });
  const ruta = `/modulos/${codigo.toLowerCase()}/patrones`;
  const motivo = motivoNoEditable({ estado: version.estado, conMuestra: version.muestraClaveObjeto != null });
  const [uso, respuestas, probarVariantes] = motivo
    ? [null, null, false]
    : await Promise.all([usoVersionParaEditar(version).then((r) => r.uso), respuestasPruebaDeVersion(descriptor, version), funcionBetaActiva("modulos_probar_variantes")]);
  const inactiva = version.estado === "inactiva";

  return (
    <div>
      <div className="mb-3">
        <BackLink href={ruta} label="Patrones de archivo" />
      </div>
      <PageHeader
        title={`${version.erp.name} · versión ${version.version} · ${descriptor.label}`}
        subtitle={motivo
          ? `Esta versión no se puede editar. ${motivo} Para otro formato crea una versión nueva a partir de ella.`
          : inactiva
            ? "Ajusta cómo se lee el archivo. La versión sigue inactiva al guardar: los cambios rigen cuando la reactives."
            : "Ajusta cómo se lee el archivo. Los cambios aplican a las próximas cargas que coincidan con esta versión."}
      />
      {uso && respuestas && (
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
          probarVariantes={probarVariantes}
          erps={[]}
          edicion={{
            id: version.id,
            version: version.version,
            erpId: version.erpId,
            erpNombre: version.erp.name,
            nota: version.nota ?? "",
            actualizadoEn: version.actualizadoEn.toISOString(),
            muestraNombre: version.muestraNombre ?? "muestra",
            inactiva,
            respuestas,
            clienteMuestra: version.muestraClienteId != null ? { id: version.muestraClienteId, nombre: version.muestraClienteNombre ?? "el cliente de la muestra" } : null,
            uso,
          }}
        />
      )}
    </div>
  );
}
