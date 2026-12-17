import { notFound, redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { authorizePermiso } from "@/lib/rbac";
import { BackLink } from "@/components/ui";
import { fechaCalendarioISO } from "@/lib/fecha-hora";
import { fmtDateTime } from "@/lib/format";
import { stagingBorradorLote } from "@/lib/balance/staging-borrador";
import {
  contextoAccesoBorradorActual,
  filtroLotesVisibles,
  puedeVerBorrador,
  resolverVinculoClienteBorrador,
} from "@/lib/balance/autorizacion-borrador";
import { asignarVersionesBorrador } from "@/lib/balance/versiones-borrador";
import { getUmbralesAlertas } from "@/lib/parametros/umbrales";
import { leerPartesArchivo } from "@/lib/balance/partes-archivo";
import BorradorDetailClient from "./borrador-detail-client";
import { controlPorCuentaDelMapeo } from "@/lib/balance/control-cuenta";

// La homologación de un balance pesado puede incluir mapeo por IA y escritura
// del PUC. El host debe permitir más que los 10 minutos del proveedor externo.
export const maxDuration = 1800;

export default async function BorradorDetailPage({ params }: { params: Promise<{ loteId: string }> }) {
  // Quien carga revisa, edita y carga el borrador; con solo `balance:revisar` se abre en modo consulta
  // y se puede descartar, aunque no lo haya cargado él (18/Oct/2026). Desde el 19/Oct el senior también
  // tiene `balance:crear`, así que lo abre para editar como el staff.
  const [carga, revisa] = await Promise.all([
    authorizePermiso("balance:crear"),
    authorizePermiso("balance:revisar"),
  ]);
  if (!carga.ok && !revisa.ok) redirect("/dashboard");
  const { loteId } = await params;

  // El staging es la fuente del borrador; el encabezado (si existe) solo enriquece
  // la metadata. Los lotes «huérfanos» (sin encabezado) se abren igual. La lectura
  // del staging (colapso de terceros incluido) está CACHEADA por lote — ver
  // `stagingBorradorLote`; toda escritura la invalida con `invalidarStagingBorrador`.
  // Autoriza ANTES de reconstruir un staging pesado: una URL ajena no debe disparar
  // ese trabajo ni recibir datos del borrador.
  const [lote, contextoAcceso] = await Promise.all([
    prisma.balanceImportacionLote.findUnique({ where: { loteId } }),
    contextoAccesoBorradorActual(),
  ]);
  if (
    lote
    && !puedeVerBorrador(
      {
        clienteId: lote.clienteId,
        cargadoPorId: lote.cargadoPorId,
      },
      contextoAcceso,
    )
  ) {
    notFound();
  }
  if (!lote) {
    // Recuperación tras perder la respuesta de red: la promoción atómica ya
    // pudo confirmar el balance y consumir el borrador. El lote de origen queda
    // persistido en el encabezado oficial para reenviar sin crear otra versión.
    const balancePromovido = await prisma.balancePruebaEncabezado.findUnique({
      where: { loteId },
      select: { id: true, clienteId: true },
    });
    if (
      balancePromovido &&
      (
        contextoAcceso.alcance.todos
        || contextoAcceso.alcance.clientIds.includes(balancePromovido.clienteId)
      )
    ) {
      redirect(`/balance/${balancePromovido.id}?cargado=1&recuperado=1`);
    }
    // Solo un usuario global puede recuperar un staging legado sin encabezado:
    // no existe cliente ni propietario verificable para autorizar a otro rol.
    if (!contextoAcceso.alcance.todos) notFound();
  }
  const [staging, umbrales, detalleTerceroApartado] = await Promise.all([
    stagingBorradorLote(loteId),
    // Umbrales de alerta vigentes (parametrizables en /config/parametros). El
    // borrador recalcula sus validaciones en el cliente, así que viajan por props.
    getUmbralesAlertas(),
    // Segunda señal de apertura por tercero: cuando el tercero venía en una COLUMNA
    // mapeada no quedan filas que detectar (la transformación agrega por cuenta),
    // pero sí quedó el staging paralelo. Sin esto el borrador contradecía al modal.
    // `findFirst` y no `count`: solo interesa si hay alguna.
    prisma.balanceImportacionStagingTercero.findFirst({
      where: { loteId },
      select: { id: true },
    }),
  ]);
  if (!staging) notFound();

  // Clientes de la cartera para el selector de carga + cliente sugerido por NIT.
  const alc = contextoAcceso.alcance;
  const filtroIds = alc.todos ? {} : { clienteId: { in: alc.clientIds } };
  const [clientes, ajustesRows, lotesVisibles] = await Promise.all([
    prisma.client.findMany({
      where: alc.todos ? {} : { id: { in: alc.clientIds } },
      select: { id: true, name: true, nit: true, regimenSimple: true },
      orderBy: { name: "asc" },
    }),
    // Preferencias mínimas por cliente: alimentan el estado visible de protección
    // jerárquica y las notas del cliente seleccionado sin exponer el resto del perfil.
    prisma.ajustesCargaBalance.findMany({
      where: filtroIds,
      select: { clienteId: true, observaciones: true, imputarSoloHojas: true },
    }),
    // Hermanos para el versionado por (cliente, período): solo los lotes que
    // este usuario ya puede ver. Se traen los metadatos mínimos; la versión se
    // deriva en memoria con la misma regla que el listado.
    prisma.balanceImportacionLote.findMany({
      where: filtroLotesVisibles(contextoAcceso),
      select: {
        id: true,
        loteId: true,
        clienteId: true,
        nitDetectado: true,
        archivoNombre: true,
        periodoInicial: true,
        periodoFinal: true,
        aperturaBalance: true,
        creadoEn: true,
      },
    }),
  ]);
  const ajustesPorCliente = new Map(ajustesRows.map((r) => [r.clienteId, r]));
  const vinculoCliente = resolverVinculoClienteBorrador(
    {
      clienteId: lote?.clienteId ?? null,
      nitDetectado: lote?.nitDetectado ?? null,
    },
    clientes,
  );
  const clienteSugeridoId = vinculoCliente.tipo === "sin_cliente"
    ? null
    : vinculoCliente.id;
  // `sugerido` = el NIT lo identifica pero el lote SIGUE sin cliente en BD. La pantalla
  // lo preselecciona, así que el usuario lo da por vinculado; el cliente lo persiste al
  // abrir (mismo camino que la compuerta) para que guardar cambios, notas o el perfil no
  // fallen con «Vincula el cliente…» sobre un selector que ya muestra la empresa.
  const clientePersistido = vinculoCliente.tipo === "asignado";

  // Versiones del mismo (cliente, período). Se deriva sobre TODOS los lotes
  // visibles y luego se filtra por la clave de este, para que la numeración
  // coincida exactamente con la del listado.
  const versionesPorLote = asignarVersionesBorrador(
    lotesVisibles.map((l) => {
      const vinculo = resolverVinculoClienteBorrador(
        { clienteId: l.clienteId, nitDetectado: l.nitDetectado },
        clientes,
      );
      return {
        loteId: l.loteId,
        clienteId: vinculo.tipo === "sin_cliente" ? null : vinculo.id,
        nitDetectado: l.nitDetectado,
        periodoInicio: l.periodoInicial ? fechaCalendarioISO(l.periodoInicial) : null,
        periodoFin: l.periodoFinal ? fechaCalendarioISO(l.periodoFinal) : null,
        creadoEn: l.creadoEn.toISOString(),
      };
    }),
  );
  const versionActual = versionesPorLote.get(loteId) ?? null;
  const hermanosBorrador = versionActual?.claveGrupo
    ? lotesVisibles
        .flatMap((l) => {
          const v = versionesPorLote.get(l.loteId);
          if (!v || v.claveGrupo !== versionActual.claveGrupo) return [];
          return [{
            loteId: l.loteId,
            numero: l.id,
            version: v.version,
            archivoNombre: l.archivoNombre,
            fecha: fmtDateTime(l.creadoEn),
            apertura: l.aperturaBalance,
          }];
        })
        .sort((a, b) => b.version - a.version)
    : [];

  return (
    <div>
      <div className="mb-3"><BackLink href="/balance/borradores" label="Volver a borradores" /></div>
      {/* El encabezado lo pinta el cliente: el botón de «filas tachadas» va en su
          misma fila y su contador depende de los cambios en memoria del borrador. */}
      <BorradorDetailClient
        loteId={loteId}
        numeroBorrador={lote?.id ?? null}
        archivoNombre={lote?.archivoNombre ?? "(sin encabezado)"}
        nitDetectado={lote?.nitDetectado ?? null}
        periodoInicial={lote?.periodoInicial ? fechaCalendarioISO(lote.periodoInicial) : null}
        periodoFinal={lote?.periodoFinal ? fechaCalendarioISO(lote.periodoFinal) : null}
        aperturaGuardada={lote?.aperturaBalance ?? null}
        filasCompactas={staging.filasCompactas}
        porTerceroDetectado={staging.porTercero || detalleTerceroApartado != null}
        revisionesReubicacion={staging.revisionesReubicacion ?? []}
        clientes={clientes.map((c) => ({
          id: c.id,
          name: c.name,
          nit: c.nit,
          notas: ajustesPorCliente.get(c.id)?.observaciones ?? null,
          imputarSoloHojas: ajustesPorCliente.get(c.id)?.imputarSoloHojas ?? null,
          regimenSimple: c.regimenSimple,
        }))}
        clienteSugeridoId={clienteSugeridoId}
        clientePersistido={clientePersistido}
        correccionesAplicadas={lote?.correccionesAplicadas ?? 0}
        partes={leerPartesArchivo(lote?.partesArchivo).map(({ numero, archivoNombre, archivoTam, filas, filaDesde, filaHasta }) => ({
          numero, archivoNombre, archivoTam, filas, filaDesde, filaHasta,
        }))}
        archivoTam={lote?.archivoTam ?? null}
        umbrales={umbrales}
        version={versionActual?.claveGrupo ? versionActual.version : null}
        hermanos={hermanosBorrador}
        soloLectura={!carga.ok}
        controlPorCuenta={controlPorCuentaDelMapeo(lote?.specJson)}
      />
    </div>
  );
}
