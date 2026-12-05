import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { descriptorModulo } from "@/lib/modulos/descriptores";
import { resolverDescriptorVigente } from "@/lib/parametros/cuentas-conciliacion";
import { consolidarPorClasificador } from "@/lib/modulos/promocion";
import { crearExportacionModulo, type ColumnaExportModulo, type CruceNominaExportModulo, type CruceTerceroExportModulo } from "@/lib/export/modulo";
import { columnasDetalleModulo } from "@/lib/modulos/cartera/columnas-cartera";
import { cargarCuentasEstandarDeCedula, cargarInsumosCruceModulo, construirCruceContableModulo } from "@/lib/modulos/cruce-contable-servidor";
import { cedulaModulo, claveCedula } from "@/lib/modulos/cuentas-modulo";
import { cargarInsumosPeriodo } from "@/lib/modulos/insumos-periodo-servidor";
import { claveConsolidado } from "@/lib/modulos/nomina/clave-consolidado";
import { agruparPorDeEncabezado, etiquetaAgruparPor } from "@/lib/modulos/nomina/agrupar-por";
import { cuentasEfectivasRenglon } from "@/lib/modulos/nomina/consolidado-nomina";
import { cruceTerceroDeCargue, etiquetasCruceTercero } from "@/lib/modulos/cruce-tercero-servidor";
import { mensajeErrorBD } from "@/lib/errores";
import { fechaColombiaISO } from "@/lib/fecha-hora";
import { registrarExportacion } from "@/lib/auditoria/exportaciones-servidor";
import { documentoConciliacion } from "@/lib/auditoria/documento-auditoria";
import { guardaQueTrae, leerQueTrae, opcionesQueTrae } from "@/lib/modulos/que-trae";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Descarga a Excel el dato cargado del módulo (hojas «Detalle» y «Consolidado», y «Cruce por
 *  tercero» en los módulos que lo tienen, con el mismo cálculo de la pestaña).
 *  Mismo permiso y alcance por cliente que la página. */
export async function GET(_req: Request, { params }: { params: Promise<{ codigo: string; id: string }> }) {
  const authz = await authorizePermiso("modulos_datos:ver");
  if (!authz.ok) return NextResponse.json({ message: authz.message }, { status: 403 });
  const { codigo, id } = await params;
  const moduloCodigo = codigo.toUpperCase();
  const descriptorBase = descriptorModulo(moduloCodigo);
  const encabezadoId = Number(id);
  if (!descriptorBase || !Number.isInteger(encabezadoId)) return NextResponse.json({ message: "El dato no existe." }, { status: 404 });
  try {
    const referencia = await prisma.moduloDatoEncabezado.findUnique({ where: { id: encabezadoId }, select: { clienteId: true, moduloCodigo: true } });
    if (!referencia || referencia.moduloCodigo !== moduloCodigo) return NextResponse.json({ message: "El dato no existe." }, { status: 404 });
    const scope = await authorizePermiso("modulos_datos:ver", { clientId: referencia.clienteId });
    if (!scope.ok) return NextResponse.json({ message: scope.message }, { status: 403 });
    const encabezado = await prisma.moduloDatoEncabezado.findUnique({
      where: { id: encabezadoId, clienteId: referencia.clienteId, moduloCodigo },
      include: { detalles: { orderBy: { filaNum: "asc" } } },
    });
    if (!encabezado || encabezado.moduloCodigo !== moduloCodigo) return NextResponse.json({ message: "El dato no existe." }, { status: 404 });
    // Las cuentas que concilia el módulo en este cargue (las del cierre si el período está en firme).
    const descriptor = await resolverDescriptorVigente(descriptorBase, { clienteId: encabezado.clienteId, periodo: encabezado.periodo });
    // Nómina: por qué se agrupan los conceptos del Consolidado de este cargue («Agrupar por»).
    const agruparPor = agruparPorDeEncabezado(encabezado.agruparPor);

    // Misma clave que la pantalla: subgrupo de 4 dígitos, la cuenta Russell completa o una mezcla.
    // La clave no depende de los prefijos del prevalidador, así que no se carga el catálogo.
    const cedula = cedulaModulo(descriptor, []);
    // El Consolidado DEL PERÍODO: la memoria del cliente con la asignación solo de este período, o la
    // copia congelada del cierre si la conciliación está en firme (lo mismo que muestra la pantalla).
    const [insumosPeriodo, subgrupos] = await Promise.all([
      cargarInsumosPeriodo({ clienteId: encabezado.clienteId, moduloCodigo, periodo: encabezado.periodo, agruparPor, esNomina: descriptor.nomina != null }),
      prisma.subgrupoEstandar.findMany({ select: { codigo: true, nombre: true } }),
    ]);
    const consolidacion = insumosPeriodo.consolidacion;
    const consolidacionRows = consolidacion.filas;
    const cuentasEstandar = await cargarCuentasEstandarDeCedula(descriptor, consolidacion.filasPeriodo.map((f) => f.cuenta6));
    const nombrePorCuenta = new Map([...subgrupos, ...cuentasEstandar].map((s) => [s.codigo, s.nombre]));
    const cuentasPorClasificador = new Map<string, string[]>();
    const descripcionPorClasificador = new Map<string, string>();
    // Nómina consolida por (concepto, centro de costo): la clave del renglón lleva el agrupador
    // y la homologación se lee por esa misma clave («1 ∥ GYA»), con la base del concepto de respaldo.
    const porAgrupador = descriptor.nomina != null;
    for (const r of consolidacionRows) {
      const clave = claveCedula(cedula, r.cuenta6, r.cuenta4);
      const llave = porAgrupador ? claveConsolidado(r.clasificador, r.agrupador) : r.clasificador;
      if (clave) cuentasPorClasificador.set(llave, [...(cuentasPorClasificador.get(llave) ?? []), clave]);
      if (r.descripcion && !descripcionPorClasificador.has(r.clasificador)) descripcionPorClasificador.set(r.clasificador, r.descripcion);
    }

    const detalle = encabezado.detalles.map((d) => ({
      filaNum: d.filaNum,
      clasificador: d.clasificador,
      valor: Number(d.valor),
      datos: (d.datos ?? {}) as Record<string, string | number | null>,
    }));
    // Nómina: el mismo cruce de la pestaña. De él salen la vista por subcuenta PUC, el control de
    // deducciones y los renglones del Consolidado tal como cruzan: partidos por la cuenta contable
    // del archivo y con las cuentas que de verdad entran al cruce (la del archivo aunque no esté
    // guardada), con su origen.
    const cruceDeNomina = descriptor.nomina
      ? await cargarInsumosCruceModulo(encabezado.id).then((insumos) => (insumos ? construirCruceContableModulo(insumos) : null))
      : null;
    const renglonesNomina = cruceDeNomina?.nomina?.renglones ?? null;
    const consolidado = renglonesNomina
      ? renglonesNomina.map((r) => {
          const efectivas = cuentasEfectivasRenglon(r);
          return {
            clasificador: r.clasificador,
            descripcion: r.descripcion,
            total: r.total,
            filas: r.filas,
            cuentas4: efectivas.cuentas.map((cod) => ({ codigo: cod, nombre: nombrePorCuenta.get(cod) ?? null })),
            // Agrupando por cuenta, la cuenta del archivo ES el renglón: no se repite en otra columna.
            cuentaArchivo: agruparPor === "cuenta" ? null : r.cuentaArchivo,
            origen: efectivas.origen,
          };
        })
      : consolidarPorClasificador(
          detalle.map((d) => ({ ...d, agrupador: porAgrupador ? (d.datos.agrupador == null ? null : String(d.datos.agrupador)) : null })),
          { porAgrupador },
        ).map((c) => ({
          clasificador: c.clasificador,
          descripcion: descripcionPorClasificador.get(c.codigo ?? c.clasificador) ?? null,
          total: c.total,
          filas: c.filas,
          cuentas4: [...new Set(cuentasPorClasificador.get(c.clasificador) ?? (c.agrupador ? cuentasPorClasificador.get(c.codigo ?? c.clasificador) : undefined) ?? [])].sort().map((cod) => ({ codigo: cod, nombre: nombrePorCuenta.get(cod) ?? null })),
        }));

    let cruceNomina: CruceNominaExportModulo | undefined;
    if (cruceDeNomina?.nomina && (cruceDeNomina.nomina.vistaSubcuenta || cruceDeNomina.nomina.control)) {
      cruceNomina = { vistaSubcuenta: cruceDeNomina.nomina.vistaSubcuenta, control: cruceDeNomina.nomina.control };
    }
    // Cruce por tercero: el mismo cálculo de la pestaña, con sus marcas y emparejamientos.
    let cruceTercero: CruceTerceroExportModulo | undefined;
    if (descriptor.crucePorTercero.habilitado) {
      const insumos = await cargarInsumosCruceModulo(encabezado.id);
      const cruce = insumos ? await construirCruceContableModulo(insumos) : null;
      const tercero = insumos && cruce ? await cruceTerceroDeCargue(insumos, cruce) : null;
      if (tercero?.resumen && cruce?.balanceEmparejado) {
        cruceTercero = {
          resumen: tercero.resumen,
          ...etiquetasCruceTercero(descriptor),
          fuente: `Balance ${cruce.balanceEmparejado.descripcion}${tercero.balanceTercero ? ` · detalle por tercero ${tercero.balanceTercero.version}` : ""}`,
        };
      }
    }

    const generadoEn = new Date();
    const buffer = await crearExportacionModulo({
      // Las de la pantalla: con los rangos de vencimiento del cargue y el saldo efectivo.
      columnas: columnasDetalleModulo(descriptor, encabezado.rangosEdades).map((c) => ({ ...c, tipo: c.tipo as ColumnaExportModulo["tipo"] })),
      clasificadorEtiqueta: descriptor.columnas.find((c) => c.nombre === descriptor.clasificador)?.etiqueta ?? "Clasificador",
      // Nómina: la hoja «Consolidado» se titula con la agrupación del cargue.
      ...(descriptor.consolidado ? { consolidadoEtiqueta: etiquetaAgruparPor(agruparPor) } : {}),
      detalle,
      consolidado,
      ...(cruceTercero ? { cruceTercero } : {}),
      ...(cruceNomina ? { cruceNomina } : {}),
      meta: {
        modulo: descriptor.label,
        cliente: encabezado.nombreCliente,
        periodo: encabezado.periodo,
        version: encabezado.version,
        // Ingresos y Activos fijos: cada archivo del cargue con lo que trae («Facturas», «Solo costo»).
        archivo: (guardaQueTrae(descriptor) ? leerQueTrae(descriptor, encabezado.contenidoArchivos) : null)
          ?.map((a) => {
            const opcion = opcionesQueTrae(descriptor).find((o) => o.id === a.contenido);
            return opcion ? `${a.archivo} (${opcion.rotulo})` : a.archivo;
          })
          .join(" + ") ?? encabezado.archivoNombre,
        generadoEn,
      },
    });
    const cliente = encabezado.nombreCliente.replace(/[^\w.-]+/g, "_").slice(0, 40);
    const nombreArchivo = `${descriptor.label.replace(/\s+/g, "")}_${cliente}_${encabezado.periodo}_v${encabezado.version}_${fechaColombiaISO(generadoEn)}.xlsx`;
    const body = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    await registrarExportacion({
      accion: "EXPORTÓ EXCEL DEL MÓDULO",
      entidad: encabezado.nombreCliente,
      detalle: `${descriptor.label} · ${encabezado.periodo} v${encabezado.version}`,
      clientId: encabezado.clienteId,
      documento: documentoConciliacion(encabezado),
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nombreArchivo}"`,
        "Cache-Control": "no-store",
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (e) {
    return NextResponse.json({ message: mensajeErrorBD("exportarModulo", e) }, { status: 500 });
  }
}
