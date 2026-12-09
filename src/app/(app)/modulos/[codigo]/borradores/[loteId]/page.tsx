import { notFound } from "next/navigation";
import { fechaCorteDelBorrador, reporteConErroresDelLote } from "@/lib/modulos/cartera/reporte-con-errores-servidor";
import { cedulasConVariosNombresDelLote } from "@/lib/modulos/nomina/cedulas-varios-nombres-servidor";
import prisma from "@/lib/prisma";
import { authorizePermiso, requirePermiso } from "@/lib/rbac";
import { PageHeader, BackLink } from "@/components/ui";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { reglasNovedadDe } from "@/lib/modulos/motivos-novedad";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import { fmtDateTime } from "@/lib/format";
import { versionarYOrdenarBorradoresModulo } from "@/lib/modulos/versiones";
import { clavesDeDetalle, itemsRepetidos, llaveItem, rolesLlaveItemDe } from "@/lib/modulos/fraccionamiento";
import { esImputable } from "@/lib/modulos/promocion";
import { columnasDetalleModulo, conColumnaDiferencia } from "@/lib/modulos/cartera/columnas-cartera";
import type { ReconciliacionModulo } from "@/lib/modulos/extraccion/transformar";
import { SpecModuloSchema } from "@/lib/modulos/extraccion/esquema";
import { formatoArchivoCartera, nivelCarteraDeSpec } from "@/lib/modulos/cartera/tipo-formato";
import { gruposNombrables, lecturaAgrupadorDeLote, opcionesNombreClasificador, prefijoDeLectura } from "@/lib/modulos/nombre-clasificador";
import { agruparPorDisponiblesLote, cargarResumenBorrador, filasDelLote } from "@/lib/modulos/borrador-servidor";
import { agruparPorDeLote, agruparPorMapeadas, etiquetaAgruparPor } from "@/lib/modulos/nomina/agrupar-por";
import { leerContenidoDeLote } from "@/lib/modulos/ingresos/contenido-archivo";
import { respondioSinTotal, totalReconocido } from "@/lib/modulos/total-reconocido";
import { leerContenidoActivosDeLote } from "@/lib/modulos/activos/contenido-archivo";
import { leerAsistenciaInventario } from "@/lib/modulos/asistencia-inventario-estado";
import { leerPropuestaFormatoManualDeLote } from "@/lib/modulos/formatos-manuales";
import { formatoManualDelBorrador } from "@/lib/modulos/formatos-manuales-servidor";
import BorradorModuloClient from "./borrador-detail-client";
import { propsCargaDeModulo } from "../../props-carga";
import { lecturaUsada } from "@/lib/modulos/lectura-usada-servidor";
import { MapaProceso } from "@/components/mapa-proceso";
import { mapaBorradorModulo } from "@/lib/mapa-proceso/mapa";
import { estadoCatalogoDelArchivo } from "@/lib/modulos/nomina/catalogo-conceptos-servidor";
import { autorizarComentarioAlertaModulo } from "@/lib/conciliacion/verificar-bloqueo";
import { AlertaCatalogoNomina } from "../../alerta-catalogo-nomina";

export default async function BorradorModuloPage({ params }: { params: Promise<{ codigo: string; loteId: string }> }) {
  await requirePermiso("modulos_datos:crear");
  const { codigo, loteId } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptor = descriptorModulo(moduloCodigo);
  if (!descriptor) notFound();

  const referencia = await prisma.moduloImportacionLote.findUnique({ where: { loteId }, select: { clienteId: true, moduloCodigo: true } });
  if (!referencia || referencia.moduloCodigo !== moduloCodigo || referencia.clienteId == null) notFound();
  const scope = await authorizePermiso("modulos_datos:crear", { clientId: referencia.clienteId });
  if (!scope.ok) notFound();
  const lote = await prisma.moduloImportacionLote.findUnique({ where: { loteId, clienteId: referencia.clienteId, moduloCodigo } });
  if (!lote || lote.clienteId == null) notFound();
  // Las filas se leen aquí para los agregados, pero NO viajan al navegador (la tabla pide el
  // detalle grupo por grupo con la acción filasBorradorModulo) y de `datos` solo se traen las
  // claves que esta página usa: la llave del ítem (anexo) y las columnas numéricas que deciden
  // si una fila en cero es imputable. Nómina sin anexo no necesita ninguna.
  const columnasNumericas = descriptor.columnas.filter((c) => c.tipo === "numero" || c.tipo === "moneda").map((c) => c.nombre);
  const rolesDatos = lote.anexoEncabezadoId != null
    ? [...rolesLlaveItemDe(descriptor), ...columnasNumericas]
    : descriptor.nomina ? [] : columnasNumericas;
  // Nómina: por qué se agrupan las filas del borrador («Agrupar por»): lo que se respondió al leer
  // el archivo, o lo que se cambió aquí. Es lo que tendrá el cargue al confirmarse.
  const agruparPor = descriptor.consolidado ? agruparPorDeLote(lote.specJson) : null;
  const filas = await filasDelLote(loteId, { roles: rolesDatos, agruparPor });
  if (filas.length === 0) notFound();

  const [comentariosGrp, cliente, ajustesCarga, lotesHermanos, originalInventario, puedeAdministrarPatrones, leidoCon] = await Promise.all([
    // Conteo de comentarios por renglón del borrador (ancla `fila:<n>`, anclados al lote).
    prisma.comment.groupBy({ by: ["anchor"], where: { entityType: "modulos_borrador", entityId: lote.id }, _count: { _all: true } }),
    prisma.client.findUnique({ where: { id: lote.clienteId }, select: { name: true } }),
    // Notas de carga del cliente para este módulo (Configuración › Perfiles de carga).
    prisma.ajustesCargaModulo.findUnique({
      where: { clienteId_moduloCodigo: { clienteId: lote.clienteId, moduloCodigo } },
      select: { observaciones: true },
    }),
    lote.periodoInicial && lote.periodoFinal
      ? prisma.moduloImportacionLote.findMany({
          where: {
            moduloCodigo,
            clienteId: lote.clienteId,
            periodoInicial: lote.periodoInicial,
            periodoFinal: lote.periodoFinal,
          },
          select: {
            id: true,
            loteId: true,
            clienteId: true,
            moduloCodigo: true,
            archivoNombre: true,
            periodoInicial: true,
            periodoFinal: true,
            creadoEn: true,
          },
        })
      : Promise.resolve([]),
    moduloCodigo === "INV"
      ? prisma.archivoOriginalModulo.findUnique({ where: { loteId }, select: { disponible: true, revisionAsistencia: true, asistenciaJson: true } })
      : Promise.resolve(null),
    // «Corregir lectura» muestra «Crear patrón» a quien administra patrones, como la carga.
    authorizePermiso("perfiles_carga:administrar"),
    // «Leído con patrón SIESA v3 (100 %)», «formato propio del cliente · ejemplo …».
    lecturaUsada({ origen: lote.origenExtraccion, patronVersionId: lote.patronVersionId, patronCoincidencia: lote.patronCoincidencia, specLote: lote.specJson }),
  ]);
  const comentariosPorAncla: Record<string, number> = {};
  for (const g of comentariosGrp) if (g.anchor) comentariosPorAncla[g.anchor] = g._count._all;

  const periodoSugerido = lote.periodoFinal
    ? fechaCalendarioISO(lote.periodoFinal).slice(0, 7)
    : lote.periodoInicial
      ? fechaCalendarioISO(lote.periodoInicial).slice(0, 7)
      : "";
  const hermanosVersionados = versionarYOrdenarBorradoresModulo(
    lotesHermanos.map((hermano) => ({
      numero: hermano.id,
      loteId: hermano.loteId,
      clienteId: hermano.clienteId,
      moduloCodigo: hermano.moduloCodigo,
      archivoNombre: hermano.archivoNombre,
      periodoInicial: hermano.periodoInicial ? fechaCalendarioISO(hermano.periodoInicial) : null,
      periodoFinal: hermano.periodoFinal ? fechaCalendarioISO(hermano.periodoFinal) : null,
      creadoEn: hermano.creadoEn.toISOString(),
    })),
  );
  const versionActual = hermanosVersionados.find((hermano) => hermano.loteId === loteId)?.version ?? null;

  // Reconciliación (red de seguridad de integridad, ver transformar.ts Parte B): viaja como
  // un campo adicional dentro del JSON del spec del lote (sin migración); ausente en lotes
  // viejos o cuando la carga no excluyó nada por encima del inicio detectado.
  const specConReconciliacion = lote.specJson as { reconciliacion?: ReconciliacionModulo } | null;
  const reconciliacion = specConReconciliacion?.reconciliacion ?? null;

  // ANEXO declarado: este archivo se SUMA al encabezado que el usuario eligió con
  // «Agregar archivo». Se resuelve aquí para avisar ANTES de confirmar si trae ítems que
  // ese cargue ya tiene — avisar, no bloquear: la llave (clasificador, referencia) depende
  // del mapeo de columnas y un falso positivo dejaría sin salida a un anexo legítimo.
  let anexo: { version: number; periodo: string; repetidos: string[]; vigente: boolean; totalActual: number } | null = null;
  // Agrupadores del cargue al que se suma el anexo: se ofrecen como nombre para las filas sin él.
  let nombresDestino: { version: number; nombres: string[] } | null = null;
  if (lote.anexoEncabezadoId != null) {
    const destino = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: lote.anexoEncabezadoId, clienteId: lote.clienteId, moduloCodigo },
      select: { id: true, version: true, periodo: true, esOficial: true, total: true, detalles: { select: { clasificador: true, datos: true } } },
    });
    if (destino) {
      if (destino.esOficial) {
        nombresDestino = { version: destino.version, nombres: [...new Set(destino.detalles.map((d) => d.clasificador?.trim() ?? "").filter(Boolean))] };
      }
      const rolesLlave = rolesLlaveItemDe(descriptor);
      const existentes = clavesDeDetalle(
        destino.detalles.map((d) => ({ clasificador: d.clasificador, datos: (d.datos ?? {}) as Record<string, unknown> })),
        rolesLlave,
      );
      // Solo cuentan las filas que realmente se promoverían (las mismas de `promoverStaging`).
      const nuevas = new Set(
        filas
          .filter((f) => esImputable(f, columnasNumericas))
          .map((f) => llaveItem(f.clasificador, rolesLlave.map((rol) => String(((f.datos ?? {}) as Record<string, unknown>)[rol] ?? "")))),
      );
      anexo = {
        version: destino.version,
        periodo: destino.periodo,
        repetidos: itemsRepetidos(nuevas, existentes),
        vigente: destino.esOficial,
        totalActual: Number(destino.total),
      };
    }
  }

  // Agrupadores que nombra el sistema y no el archivo —«(sin clasificar)» y el único para todo el
  // archivo—: el usuario les puede poner nombre antes de confirmar; el único, cuantas veces quiera.
  // Cuentan las filas que se promoverían. Nómina no aplica: su clasificador es el código del concepto.
  const lecturaAgrupador = lecturaAgrupadorDeLote(lote.specJson);
  const prefijoAgrupador = prefijoDeLectura(lecturaAgrupador);
  const porAgrupador = new Map<string, { clasificador: string | null; filas: number; total: number }>();
  if (!descriptor.nomina) {
    for (const f of filas) {
      if (!esImputable(f, columnasNumericas)) continue;
      const clave = f.clasificador?.trim() ?? "";
      const previo = porAgrupador.get(clave) ?? { clasificador: clave || null, filas: 0, total: 0 };
      porAgrupador.set(clave, { ...previo, filas: previo.filas + 1, total: previo.total + Number(f.valor) });
    }
  }
  const sinNombre = gruposNombrables([...porAgrupador.values()], lecturaAgrupador);
  // Nombres que ya tienen cuenta en la memoria del cliente: usar el mismo trae su cuenta sola.
  const memoria = sinNombre.length > 0
    ? await prisma.consolidacionModuloCliente.findMany({
        where: { clienteId: lote.clienteId, moduloCodigo },
        select: { clasificador: true, cuenta4: true, cuenta6: true },
      })
    : [];
  const cuentasPorNombre = new Map<string, string[]>();
  for (const m of memoria) cuentasPorNombre.set(m.clasificador, [...(cuentasPorNombre.get(m.clasificador) ?? []), m.cuenta6 || m.cuenta4]);
  const opcionesNombre = sinNombre.length > 0
    ? opcionesNombreClasificador({
        destino: nombresDestino,
        memoria: [...cuentasPorNombre].map(([nombre, cuentas]) => ({ nombre, cuentas })),
        delBorrador: filas.map((f) => f.clasificador),
        prefijo: prefijoAgrupador,
        excluir: sinNombre.map((g) => g.actual),
      })
    : [];

  // Los rangos de vencimiento que detectó la lectura viven en el spec del LOTE (aquí el
  // cargue todavía no existe), y de ahí salen las columnas por archivo de la tabla.
  const familiasDelLote = ((lote.specJson ?? {}) as { familias?: Record<string, { etiqueta: string }[]> }).familias;
  // Tipo de formato del archivo (Cartera y CxP): fija el nivel de la fila y qué controles aplican.
  const specDelLote = SpecModuloSchema.safeParse(lote.specJson).data;
  const nivelDelLote = nivelCarteraDeSpec(specDelLote ?? {});
  const formatoDelLote = descriptor.crucePorTercero.detalleTercero && specDelLote
    ? formatoArchivoCartera(specDelLote, { loteId, archivo: lote.archivoNombre, rolTotal: descriptor.valor })
    : null;
  // Inventarios suma «Diferencia» (valor total − cantidad × valor unitario) junto al valor.
  const columnasDelBorrador = conColumnaDiferencia(descriptor, columnasDetalleModulo(
    descriptor,
    (familiasDelLote?.edades ?? []).map((e) => e.etiqueta),
  ));

  // «Formato propio»: qué pasará con el formato propio del cliente al confirmar (21/Oct/2026).
  const propuestaFormatoManual = leerPropuestaFormatoManualDeLote(lote.specJson);
  const formatoManual = propuestaFormatoManual && lote.clienteId != null
    ? await formatoManualDelBorrador(descriptor, lote.clienteId, cliente?.name ?? "este cliente", propuestaFormatoManual)
    : null;

  const [resumen, agruparPorConDatos, reporteConErrores, cedulasVariosNombres] = await Promise.all([
    cargarResumenBorrador({
      loteId,
      descriptor,
      columnas: columnasDelBorrador,
      nivelCartera: nivelDelLote,
      formatoCartera: formatoDelLote,
      // Las mismas filas de arriba: no se vuelven a traer de la base.
      filas,
      agruparPor,
      clienteId: lote.clienteId,
    }),
    agruparPor ? agruparPorDisponiblesLote(loteId) : Promise.resolve(null),
    // Cartera y CxP: documento repetido entre terceros o vencimiento imposible bloquean aprobar.
    descriptor.crucePorTercero.detalleTercero
      ? reporteConErroresDelLote(loteId, fechaCorteDelBorrador(lote.specJson, periodoSugerido || null))
      : Promise.resolve(null),
    // Nómina: una cédula con más de un nombre de empleado también bloquea aprobar.
    descriptor.nomina ? cedulasConVariosNombresDelLote(loteId) : Promise.resolve([]),
  ]);
  // «No trae total» en la carga y, aun así, la lectura reconoció una fila que es el total: el control
  // se conserva y el borrador avisa de qué fila salió. Solo entonces se trae esa fila con sus textos.
  const filaGranTotal = resumen.control.granTotal?.filaNum ?? null;
  const filaDelTotal = filaGranTotal != null && respondioSinTotal(lote.specJson, lote.origenExtraccion)
    ? await prisma.moduloImportacionStaging.findFirst({
        where: { loteId, filaNum: filaGranTotal, tipoFila: "total" },
        select: { filaNum: true, clasificador: true, datos: true, motivoTipoFila: true, tipoFilaForzado: true },
      })
    : null;
  const avisoTotalReconocido = totalReconocido(
    descriptor,
    lote,
    filaDelTotal && { ...filaDelTotal, datos: (filaDelTotal.datos ?? {}) as Record<string, unknown>, motivo: filaDelTotal.motivoTipoFila },
  );
  const columnasLote = (lote.specJson as { columnas?: Record<string, number> } | null)?.columnas;
  const mapeadas = agruparPorMapeadas(columnasLote);
  const agruparPorVm = descriptor.consolidado && agruparPor && agruparPorConDatos
    ? {
        actual: agruparPor,
        etiqueta: etiquetaAgruparPor(agruparPor),
        // Un anexo se agrupa como el cargue al que se suma: no se cambia aquí.
        fija: lote.anexoEncabezadoId != null,
        opciones: descriptor.consolidado.agruparPor.map((o) => {
          const disponible = o.id === agruparPor || (mapeadas[o.id] && agruparPorConDatos[o.id]);
          return {
            id: o.id,
            etiqueta: o.etiqueta,
            disponible,
            motivo: disponible ? null : mapeadas[o.id] ? `El archivo no trae ${o.etiqueta.toLocaleLowerCase("es")} en sus filas.` : `${o.etiqueta} no está en el mapeo de este archivo.`,
          };
        }),
      }
    : null;

  // Nómina: el catálogo de conceptos del cliente es el paso 1 del mapa, medido contra los conceptos
  // que se cargarían de este borrador.
  const [estadoCatalogo, declararAuth, aprobarCatalogoAuth] = descriptor.nomina && agruparPor
    ? await Promise.all([
        estadoCatalogoDelArchivo({ clienteId: lote.clienteId, agruparPor, conceptos: resumen.grupos.filter((g) => g.items > 0).map((g) => g.clasificador) }),
        autorizarComentarioAlertaModulo(lote.clienteId),
        authorizePermiso("clientes:configurar", { clientId: lote.clienteId, modo: "lectura" }),
      ])
    : [null, null, null];

  return (
    <div>
      <div className="mb-3"><BackLink href={`/modulos/${codigo.toLowerCase()}/borradores`} label="Volver a Borradores" /></div>
      <PageHeader
        title={`Borrador N.º ${lote.id} · ${descriptor.label}`}
        subtitle={`${versionActual ? `v${versionActual} · ` : ""}${lote.archivoNombre}${lote.archivoTam ? ` · ${lote.archivoTam}` : ""}.${leidoCon ? ` Leído con ${leidoCon}.` : ""} Revisa el mapeo y confirma la carga.`}
      />
      <MapaProceso className="mb-4" pasos={mapaBorradorModulo({ catalogo: estadoCatalogo })} />
      {estadoCatalogo && (
        <AlertaCatalogoNomina
          className="mb-4"
          estado={estadoCatalogo}
          puedeDeclarar={declararAuth?.ok === true}
          puedeAprobar={aprobarCatalogoAuth?.ok === true}
          usuarioId={scope.userId}
        />
      )}
      <BorradorModuloClient
        // Cambiar «Agrupar por» cambia las claves de los grupos: la pantalla se remonta.
        key={`${loteId}:${originalInventario?.revisionAsistencia ?? 0}:${agruparPor ?? ""}`}
        moduloCodigo={moduloCodigo}
        loteId={loteId}
        loteRowId={lote.id}
        comentarios={comentariosPorAncla}
        cliente={cliente?.name ?? (lote.clienteId != null ? `Cliente ${lote.clienteId}` : "(sin cliente)")}
        periodoSugerido={periodoSugerido}
        columnas={columnasDelBorrador}
        clasificadorRol={descriptor.clasificador}
        descripcionRol={descriptor.clasificadorAlterno ?? null}
        noNegativos={descriptor.noNegativos ?? []}
        reglasNovedad={reglasNovedadDe(descriptor)}
        productos={Object.entries(descriptor.derivar ?? {}).filter(([, r]) => "producto" in r).map(([resultado, r]) => ({ resultado, cantidad: (r as { producto: [string, string] }).producto[0], unitario: (r as { producto: [string, string] }).producto[1] }))}
        verificaciones={descriptor.verificaciones ?? []}
        reporteConErrores={reporteConErrores}
        cedulasVariosNombres={cedulasVariosNombres}
        alertasConComentario={descriptor.alertasConComentario ?? []}
        resumen={resumen}
        agruparPor={agruparPorVm}
        reconciliacion={reconciliacion}
        anexo={anexo}
        contenido={descriptor.confirmarContenidoEnCarga ? leerContenidoDeLote(lote.specJson) : null}
        totalReconocido={avisoTotalReconocido}
        contenidoActivos={descriptor.confirmarContenidoActivosEnCarga ? leerContenidoActivosDeLote(lote.specJson) : null}
        sinNombre={sinNombre.map((g) => ({ ...g, total: Math.round(g.total * 100) / 100 }))}
        prefijoAgrupador={prefijoAgrupador}
        opcionesNombre={opcionesNombre}
        version={versionActual}
        formatoManual={formatoManual}
        puedeGuardarFormatoPropio={puedeAdministrarPatrones.ok}
        notasCliente={ajustesCarga?.observaciones?.trim() || null}
        asistenciaInventario={originalInventario && originalInventario.revisionAsistencia > 0 ? {
          revision: originalInventario.revisionAsistencia,
          estado: leerAsistenciaInventario(originalInventario.asistenciaJson)?.estado ?? "error_recuperable",
        } : undefined}
        rolesAsistenciaInventario={originalInventario?.disponible && originalInventario.revisionAsistencia > 0 ? descriptor.columnas.map((c) => ({ nombre: c.nombre, etiqueta: c.etiqueta, tipo: c.tipo, requerido: c.requerido })) : undefined}
        hermanos={hermanosVersionados.map((hermano) => ({
          loteId: hermano.loteId,
          numero: hermano.numero,
          version: hermano.version,
          archivoNombre: hermano.archivoNombre,
          fecha: hermano.creadoEn ? fmtDateTime(hermano.creadoEn) : "—",
        }))}
        // «Corregir lectura» abre la carga del módulo como quedó este borrador (Inventarios tiene
        // la suya, con la asistencia de lectura).
        correccionLectura={moduloCodigo === "INV" ? null : {
          ...propsCargaDeModulo(descriptor),
          puedeAdministrarPatrones: puedeAdministrarPatrones.ok,
        }}
      />
    </div>
  );
}
