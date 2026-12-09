import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cuota: vi.fn(),
  create: vi.fn(),
  queryRaw: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  delete: vi.fn(),
  attachmentCreate: vi.fn(),
  messageCreate: vi.fn(),
  eventCreate: vi.fn(),
  notificationCreate: vi.fn(),
  registrarError: vi.fn(),
  platformModuleFindMany: vi.fn(),
  rolePermissionFindMany: vi.fn(),
  authorizePermiso: vi.fn(),
  getCurrentUser: vi.fn(),
  logAudit: vi.fn(),
  revalidatePath: vi.fn(),
  almacenamientoEvidenciasTicketsDisponible: vi.fn(),
  subirEvidenciaTicket: vi.fn(),
  eliminarEvidenciaTicket: vi.fn(),
}));

vi.mock("@/lib/request", () => ({ getClientIp: vi.fn(async () => "192.0.2.1") }));
vi.mock("@/lib/seguridad/limite-solicitudes", () => ({ consumirCuotaSolicitud: mocks.cuota, CUOTA_SOPORTE_PUBLICO: { ambito: "soporte-publico" } }));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));
vi.mock("@/lib/prisma", () => {
  const cliente = {
    $queryRaw: mocks.queryRaw,
    supportTicket: {
      create: mocks.create,
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
      delete: mocks.delete,
    },
    supportTicketAttachment: {
      create: mocks.attachmentCreate,
    },
    supportTicketMessage: {
      create: mocks.messageCreate,
    },
    supportTicketEvent: {
      create: mocks.eventCreate,
    },
    notification: {
      create: mocks.notificationCreate,
    },
    platformModule: {
      findMany: mocks.platformModuleFindMany,
    },
    rolePermission: {
      findMany: mocks.rolePermissionFindMany,
    },
  };
  return {
    default: {
      ...cliente,
      // El cambio de estado y su hito en el hilo van en la MISMA transacción;
      // en las pruebas basta con correr el callback contra el cliente simulado.
      $transaction: (fn: (tx: typeof cliente) => unknown) => fn(cliente),
    },
  };
});
vi.mock("@/lib/rbac", () => ({ authorizePermiso: mocks.authorizePermiso }));
vi.mock("@/lib/dal", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/errores", () => ({
  mensajeErrorBD: (contexto: string) => `${contexto}: error`,
  registrarError: mocks.registrarError,
}));
vi.mock("@/lib/storage/evidencias-tickets", () => ({
  almacenamientoEvidenciasTicketsDisponible: mocks.almacenamientoEvidenciasTicketsDisponible,
  subirEvidenciaTicket: mocks.subirEvidenciaTicket,
  eliminarEvidenciaTicket: mocks.eliminarEvidenciaTicket,
}));

import { MATRIZ } from "@/lib/rbac/catalogo";
import { catalogoUbicacionesNovedad } from "@/lib/soporte-rutas";
import {
  agregarMensajeTicket,
  cambiarEstadoTicket,
  crearNovedadInterna,
  crearTicketSoporte,
  eliminarTicketSoporte,
  gestionarTicket,
  guardarSolucionTicket,
  obtenerDetalleTicket,
  responderValidacionTicket,
} from "./soporte";
import { NOTA_CONFIRMADO_POR_XENTRIA } from "@/lib/soporte-validacion";

const rutaBalance = catalogoUbicacionesNovedad().find((ruta) => ruta.etiqueta === "Balance de comprobación")!;
const menuBorrador = rutaBalance.menus.find((menu) => menu.etiqueta === "Borrador Balance")!;

function formularioReporte() {
  const form = new FormData();
  form.set("firstName", "  Ana ");
  form.set("lastName", " Pérez  ");
  form.set("subject", "No puedo ingresar al balance");
  form.set("description", "La pantalla queda cargando después de seleccionar el archivo.");
  form.set("website", "");
  return form;
}

function formularioNovedad() {
  const form = new FormData();
  form.set("subject", "El mapeo no guarda el ajuste");
  form.set("description", "Cambié la cuenta y al recargar volvió al valor anterior.");
  form.set("routeKey", rutaBalance.clave);
  form.set("menuKey", menuBorrador.clave);
  form.set("pageUrl", "https://russell.example.co/balance/borradores/12");
  return form;
}

function formularioSolucion() {
  const form = new FormData();
  form.set("ticketId", "14");
  form.set("updatedAt", "2026-08-07T15:00:00.000Z");
  form.set("solution", "Se restableció el acceso y se verificó el ingreso con la persona.");
  return form;
}

function formularioEstado(status = "en_proceso", solution = "") {
  const form = new FormData();
  form.set("ticketId", "14");
  form.set("updatedAt", "2026-08-07T15:00:00.000Z");
  form.set("status", status);
  form.set("solution", solution);
  return form;
}

function formularioGestion(status = "abierto", texto = "") {
  const form = new FormData();
  form.set("ticketId", "14");
  form.set("updatedAt", "2026-08-07T15:00:00.000Z");
  form.set("status", status);
  form.set("texto", texto);
  return form;
}

function formularioMensaje(body = "Se validó con el usuario y quedó conforme.") {
  const form = new FormData();
  form.set("ticketId", "14");
  form.set("body", body);
  return form;
}

function formularioEliminar(code = "TKT-7") {
  const form = new FormData();
  form.set("ticketId", "14");
  form.set("code", code);
  return form;
}

describe("Server Actions de soporte", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cuota.mockResolvedValue({ permitida: true, reintentarEnSegundos: 0 });
    mocks.platformModuleFindMany.mockResolvedValue([]);
    mocks.rolePermissionFindMany.mockResolvedValue(Object.entries(MATRIZ).flatMap(([rol, permisos]) => permisos.map((permiso) => ({ role: { code: rol }, permission: { code: permiso } }))));
    mocks.create.mockResolvedValue({ id: 1 });
    mocks.queryRaw.mockResolvedValue([{ consecutivo: BigInt(7) }]);
    mocks.authorizePermiso.mockResolvedValue({ ok: true, userId: 9, role: "Administrador" });
    mocks.getCurrentUser.mockResolvedValue({ id: 9, name: "Técnica Soporte" });
    mocks.findUnique.mockResolvedValue({ code: "TKT-7" });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.messageCreate.mockResolvedValue({ id: 1 });
    mocks.eventCreate.mockResolvedValue({ id: 1 });
    mocks.notificationCreate.mockResolvedValue({ id: 1 });
    mocks.almacenamientoEvidenciasTicketsDisponible.mockReturnValue(false);
  });

  it("rechaza exceso de tickets públicos antes de generar código o escribir", async () => {
    mocks.cuota.mockResolvedValue({ permitida: false, reintentarEnSegundos: 900 });
    expect(await crearTicketSoporte(undefined, formularioReporte())).toMatchObject({ ok: false, message: expect.stringContaining("15 minutos") });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("falla cerrado si la cuota compartida no está disponible", async () => {
    mocks.cuota.mockRejectedValue(new Error("Base no disponible"));
    expect(await crearTicketSoporte(undefined, formularioReporte())).toMatchObject({ ok: false });
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("crea el ticket público sin exigir sesión y entrega un enlace no adivinable", async () => {
    const resultado = await crearTicketSoporte(undefined, formularioReporte());

    expect(resultado.ok).toBe(true);
    expect(resultado.code).toBe("TKT-7");
    expect(resultado.trackingUrl).toContain(`/soporte/tickets/${resultado.code}?acceso=`);
    expect(mocks.authorizePermiso).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reporterFirstName: "Ana",
        reporterLastName: "Pérez",
        subject: "No puedo ingresar al balance",
        publicAccessTokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/config/soporte");
  });

  it("rechaza el honeypot antes de escribir", async () => {
    const form = formularioReporte();
    form.set("website", "https://bot.example");
    const resultado = await crearTicketSoporte(undefined, form);
    expect(resultado.ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("falla cerrado antes de consultar el ticket cuando no hay permiso", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });
    const resultado = await guardarSolucionTicket(undefined, formularioSolucion());
    expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("guarda la solución, identifica al técnico, audita y revalida ambos lados", async () => {
    const resultado = await guardarSolucionTicket(undefined, formularioSolucion());
    expect(resultado).toEqual({ ok: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: 14, updatedAt: new Date("2026-08-07T15:00:00.000Z") },
      data: expect.objectContaining({
        status: "resuelto",
        resolvedById: 9,
        resolvedByName: "Técnica Soporte",
        solution: "Se restableció el acceso y se verificó el ingreso con la persona.",
        resolvedAt: expect.any(Date),
      }),
    });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "DOCUMENTÓ SOLUCIÓN DE TICKET",
      entity: "TKT-7",
    }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/config/soporte");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/soporte/tickets/TKT-7");
  });

  it("no pisa una solución concurrente ni registra una auditoría falsa", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    const resultado = await guardarSolucionTicket(undefined, formularioSolucion());
    expect(resultado.ok).toBe(false);
    expect(resultado.message).toContain("Otra persona actualizó");
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("crea una novedad interna con la sesión y sin pedir nombre", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: true, userId: 4, role: "Staff" });
    mocks.getCurrentUser.mockResolvedValueOnce({ id: 4, name: "Laura Staff" });
    const resultado = await crearNovedadInterna(undefined, formularioNovedad());
    expect(resultado.ok).toBe(true);
    expect(resultado.ticketId).toBe(1);
    expect(mocks.cuota).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        createdById: 4,
        reporterFirstName: "Laura",
        reporterLastName: "Staff",
        subject: "El mapeo no guarda el ajuste",
        routeKey: rutaBalance.clave,
        routeLabel: "Balance de comprobación",
        menuKey: menuBorrador.clave,
        menuLabel: "Borrador Balance",
        pageUrl: "https://russell.example.co/balance/borradores/12",
      }),
      select: { id: true },
    });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "REPORTÓ NOVEDAD",
    }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/reportes");
  });

  it("rechaza un menú que no pertenece a la ruta elegida", async () => {
    const form = formularioNovedad();
    form.set("menuKey", "registro-de-acciones");
    const resultado = await crearNovedadInterna(undefined, form);
    expect(resultado.ok).toBe(false);
    expect(resultado.errors?.menuKey?.[0]).toMatch(/ruta/i);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rechaza una novedad sobre un módulo que está en desarrollo", async () => {
    mocks.platformModuleFindMany.mockResolvedValueOnce([
      {
        id: 1,
        key: "balance",
        label: "Balance de comprobación",
        description: "",
        group: "Trabajo",
        icon: "doc",
        order: 20,
        enabledForNonAdmins: false,
        configurableForNonAdmins: true,
      },
    ]);
    const resultado = await crearNovedadInterna(undefined, formularioNovedad());
    expect(resultado.ok).toBe(false);
    expect(resultado.errors?.menuKey?.[0]).toMatch(/ruta/i);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("no crea la novedad interna sin permiso", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });
    const resultado = await crearNovedadInterna(undefined, formularioNovedad());
    expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rechaza imágenes si el almacenamiento no está configurado", async () => {
    const form = formularioNovedad();
    form.append("adjuntos", new File([new Uint8Array([0xff, 0xd8, 0xff])], "captura.jpg", { type: "image/jpeg" }));
    const resultado = await crearNovedadInterna(undefined, form);
    expect(resultado.ok).toBe(false);
    expect(resultado.message).toMatch(/almacenamiento/i);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("exige la URL completa de la pantalla", async () => {
    const form = formularioNovedad();
    form.set("pageUrl", "balance/borradores");
    const resultado = await crearNovedadInterna(undefined, form);
    expect(resultado.ok).toBe(false);
    expect(resultado.errors?.pageUrl?.[0]).toMatch(/URL/);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("acepta un PDF como evidencia y conserva su extensión", async () => {
    mocks.almacenamientoEvidenciasTicketsDisponible.mockReturnValue(true);
    const form = formularioNovedad();
    form.append(
      "adjuntos",
      new File([new TextEncoder().encode("%PDF-1.7 contenido")], "soporte", { type: "application/pdf" }),
    );

    const resultado = await crearNovedadInterna(undefined, form);

    expect(resultado.ok).toBe(true);
    expect(mocks.attachmentCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        objectKey: expect.stringMatching(/^tickets\/1\/[a-f0-9]{16}\.pdf$/),
        fileName: "soporte.pdf",
        contentType: "application/pdf",
      }),
    });
  });

  it("sube la evidencia al almacenamiento aislado de tickets", async () => {
    mocks.almacenamientoEvidenciasTicketsDisponible.mockReturnValue(true);
    const form = formularioNovedad();
    form.append(
      "adjuntos",
      new File([new Uint8Array([0xff, 0xd8, 0xff])], "captura.jpg", {
        type: "image/jpeg",
      }),
    );

    const resultado = await crearNovedadInterna(undefined, form);

    expect(resultado.ok).toBe(true);
    expect(mocks.subirEvidenciaTicket).toHaveBeenCalledWith({
      key: expect.stringMatching(/^tickets\/1\/[a-f0-9]{16}\.jpg$/),
      cuerpo: expect.any(Uint8Array),
      contentType: "image/jpeg",
    });
    expect(mocks.attachmentCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ticketId: 1,
        objectKey: expect.stringMatching(/^tickets\/1\/[a-f0-9]{16}\.jpg$/),
        fileName: "captura.jpg",
        contentType: "image/jpeg",
        sizeBytes: 3,
      }),
    });
  });

  it("cambia el estado sin exigir solución cuando no está resuelto", async () => {
    const resultado = await cambiarEstadoTicket(undefined, formularioEstado("en_proceso"));
    expect(resultado).toEqual({ ok: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: 14, updatedAt: new Date("2026-08-07T15:00:00.000Z") },
      data: expect.objectContaining({ status: "en_proceso" }),
    });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "ACTUALIZÓ ESTADO DE REPORTE",
    }));
  });

  describe("hitos del hilo", () => {
    it("deja el cambio de estado registrado en el historial", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-20260807-A1B2C3D4",
        status: "abierto",
        solution: null,
      });

      const resultado = await cambiarEstadoTicket(undefined, formularioEstado("en_proceso"));

      expect(resultado).toEqual({ ok: true });
      expect(mocks.eventCreate).toHaveBeenCalledWith({
        data: {
          ticketId: 14,
          authorId: 9,
          authorName: "Técnica Soporte",
          previousStatus: "abierto",
          newStatus: "en_proceso",
        },
      });
    });

    it("no inventa un hito cuando se reguarda el MISMO estado", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-20260807-A1B2C3D4",
        status: "en_proceso",
        solution: null,
      });

      await cambiarEstadoTicket(undefined, formularioEstado("en_proceso"));

      expect(mocks.updateMany).toHaveBeenCalled();
      expect(mocks.eventCreate).not.toHaveBeenCalled();
    });

    it("no registra el hito si otra persona se adelantó y el guard optimista falla", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-20260807-A1B2C3D4",
        status: "abierto",
        solution: null,
      });
      mocks.updateMany.mockResolvedValue({ count: 0 });

      const resultado = await cambiarEstadoTicket(undefined, formularioEstado("en_proceso"));

      expect(resultado.ok).toBe(false);
      expect(mocks.eventCreate).not.toHaveBeenCalled();
    });

    it("documentar la solución también deja su hito de «Resuelto»", async () => {
      mocks.findUnique.mockResolvedValue({ code: "TKT-20260807-A1B2C3D4", status: "en_proceso" });

      await guardarSolucionTicket(undefined, formularioSolucion());

      expect(mocks.eventCreate).toHaveBeenCalledWith({
        data: {
          ticketId: 14,
          authorId: 9,
          authorName: "Técnica Soporte",
          previousStatus: "en_proceso",
          newStatus: "resuelto",
        },
      });
    });
  });

  it("acepta «En evaluación» sin solución ni sello de resolución", async () => {
    const resultado = await cambiarEstadoTicket(undefined, formularioEstado("en_evaluacion"));
    expect(resultado).toEqual({ ok: true });
    const data = mocks.updateMany.mock.calls[0]![0].data;
    expect(data).toMatchObject({ status: "en_evaluacion" });
    expect(data).not.toHaveProperty("resolvedAt");
    expect(data).not.toHaveProperty("solution");
  });

  it("exige solución al marcar resuelto y no escribe si falta", async () => {
    const resultado = await cambiarEstadoTicket(undefined, formularioEstado("resuelto"));
    expect(resultado.ok).toBe(false);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("no cambia estado sin permiso de administración", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });
    const resultado = await cambiarEstadoTicket(undefined, formularioEstado());
    expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  // La bandeja gestiona con UN solo formulario: el texto y el estado viajan
  // juntos y el destino del texto lo decide la transición, no un campo aparte.
  describe("gestión unificada", () => {
    beforeEach(() => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-20260807-A1B2C3D4",
        status: "abierto",
        solution: null,
      });
    });

    it("con el mismo estado, el texto entra al hilo y el ticket no se toca", async () => {
      const resultado = await gestionarTicket(
        undefined,
        formularioGestion("abierto", "Ya lo estamos revisando con el equipo."),
      );

      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ticketId: 14,
          authorSide: "xentria",
          body: "Ya lo estamos revisando con el equipo.",
        }),
      });
    });

    it("al resolver por primera vez el texto queda como respuesta oficial, no como mensaje", async () => {
      const resultado = await gestionarTicket(
        undefined,
        formularioGestion("resuelto", "Se restableció el acceso y se verificó con la persona."),
      );

      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany).toHaveBeenCalledWith({
        where: { id: 14, updatedAt: new Date("2026-08-07T15:00:00.000Z") },
        data: expect.objectContaining({
          status: "resuelto",
          solution: "Se restableció el acceso y se verificó con la persona.",
          resolvedByName: "Técnica Soporte",
        }),
      });
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });

    it("exige el texto al resolver y no escribe nada si falta", async () => {
      const resultado = await gestionarTicket(undefined, formularioGestion("resuelto"));

      expect(resultado.ok).toBe(false);
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });

    it("nunca reescribe una respuesta ya dada: el texto se va al hilo", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-20260807-A1B2C3D4",
        status: "cerrado",
        solution: "Se restableció el acceso.",
      });

      const resultado = await gestionarTicket(
        undefined,
        formularioGestion("resuelto", "Se reabre porque volvió a fallar."),
      );

      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany.mock.calls[0]![0].data).not.toHaveProperty("solution");
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ body: "Se reabre porque volvió a fallar." }),
      });
    });

    it("rechaza el envío vacío en vez de registrar una gestión sin contenido", async () => {
      const resultado = await gestionarTicket(undefined, formularioGestion("abierto"));

      expect(resultado.ok).toBe(false);
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.logAudit).not.toHaveBeenCalled();
    });

    it("si el guard optimista falla, el mensaje tampoco se escribe", async () => {
      mocks.updateMany.mockResolvedValue({ count: 0 });

      const resultado = await gestionarTicket(
        undefined,
        formularioGestion("en_proceso", "Escalado al equipo de desarrollo."),
      );

      expect(resultado.ok).toBe(false);
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });

    it("no gestiona sin permiso de administración", async () => {
      mocks.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });

      const resultado = await gestionarTicket(undefined, formularioGestion("en_proceso", "Hola."));

      expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });
  });

  it("elimina el ticket y borra sus imágenes del almacenamiento aislado", async () => {
    mocks.almacenamientoEvidenciasTicketsDisponible.mockReturnValue(true);
    mocks.eliminarEvidenciaTicket.mockResolvedValue(undefined);
    mocks.findUnique.mockResolvedValue({
      code: "TKT-7",
      subject: "El mapeo no guarda el ajuste",
      attachments: [{ objectKey: "tickets/14/aa.jpg" }, { objectKey: "tickets/14/bb.png" }],
    });

    const resultado = await eliminarTicketSoporte(undefined, formularioEliminar());

    expect(resultado).toEqual({ ok: true });
    expect(mocks.authorizePermiso).toHaveBeenCalledWith("soporte:eliminar");
    expect(mocks.eliminarEvidenciaTicket).toHaveBeenCalledWith("tickets/14/aa.jpg");
    expect(mocks.eliminarEvidenciaTicket).toHaveBeenCalledWith("tickets/14/bb.png");
    expect(mocks.delete).toHaveBeenCalledWith({ where: { id: 14 } });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "ELIMINÓ REPORTE",
      entity: "TKT-7",
    }));
  });

  it("borra el ticket aunque el almacenamiento falle y lo deja anotado en la auditoría", async () => {
    mocks.almacenamientoEvidenciasTicketsDisponible.mockReturnValue(true);
    mocks.eliminarEvidenciaTicket.mockRejectedValue(new Error("S3 caído"));
    mocks.findUnique.mockResolvedValue({
      code: "TKT-7",
      subject: "Novedad con captura",
      attachments: [{ objectKey: "tickets/14/aa.jpg" }],
    });

    const resultado = await eliminarTicketSoporte(undefined, formularioEliminar());

    expect(resultado).toEqual({ ok: true });
    expect(mocks.delete).toHaveBeenCalledWith({ where: { id: 14 } });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.stringContaining("1 archivo(s) no se pudieron borrar"),
    }));
  });

  it("no borra si el código de confirmación ya no corresponde al ticket", async () => {
    mocks.findUnique.mockResolvedValue({
      code: "TKT-8",
      subject: "Otro ticket",
      attachments: [],
    });

    const resultado = await eliminarTicketSoporte(undefined, formularioEliminar());

    expect(resultado.ok).toBe(false);
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("falla cerrado sin el permiso de eliminación, antes de tocar la BD", async () => {
    mocks.authorizePermiso.mockResolvedValueOnce({ ok: false, message: "Sin permiso." });

    const resultado = await eliminarTicketSoporte(undefined, formularioEliminar());

    expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
  describe("respuesta congelada al cerrar", () => {
    it("rechaza reescribir la solución de un ticket cerrado", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-7",
        status: "cerrado",
        solution: "La respuesta que ya vio quien reportó.",
      });

      const resultado = await cambiarEstadoTicket(
        undefined,
        formularioEstado("cerrado", "Otra cosa distinta escrita después del cierre."),
      );

      expect(resultado.ok).toBe(false);
      expect(resultado.errors?.solution?.[0]).toContain("ya tiene respuesta oficial");
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("tampoco reescribe la respuesta oficial de un ticket abierto (Resolver del Kanban)", async () => {
      mocks.findUnique.mockResolvedValue({ code: "TKT-7", status: "en_proceso", solution: "La respuesta que ya vio quien reportó." });

      const resultado = await cambiarEstadoTicket(undefined, formularioEstado("resuelto", "Una solución nueva que pisaría la anterior."));

      expect(resultado.ok).toBe(false);
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("pasa a «Resuelto» sin pedir otra vez la respuesta que ya tiene, también desde «Cerrado»", async () => {
      for (const status of ["en_proceso", "cerrado"]) {
        mocks.updateMany.mockClear();
        mocks.findUnique.mockResolvedValue({ code: "TKT-7", status, solution: "La respuesta que ya vio quien reportó." });

        const resultado = await cambiarEstadoTicket(undefined, formularioEstado("resuelto"));

        expect(resultado.ok, status).toBe(true);
        expect(mocks.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.not.objectContaining({ solution: expect.anything() }) }),
        );
      }
    });

    it("un ticket cerrado sin respuesta la recibe al pasar a «Resuelto»", async () => {
      mocks.findUnique.mockResolvedValue({ code: "TKT-7", status: "cerrado", solution: null });

      const resultado = await cambiarEstadoTicket(undefined, formularioEstado("resuelto", "Se corrigió la carga y quedó documentada."));

      expect(resultado.ok).toBe(true);
      expect(mocks.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ solution: "Se corrigió la carga y quedó documentada." }) }),
      );
    });

    it("deja reabrir un ticket cerrado sin tocar su respuesta", async () => {
      mocks.findUnique.mockResolvedValue({
        code: "TKT-7",
        status: "cerrado",
        solution: "La respuesta que ya vio quien reportó.",
      });

      const resultado = await cambiarEstadoTicket(
        undefined,
        formularioEstado("en_proceso", "La respuesta que ya vio quien reportó."),
      );

      expect(resultado.ok).toBe(true);
      expect(mocks.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ solution: expect.anything() }),
        }),
      );
    });

    it("bloquea también la ruta directa de guardarSolucionTicket", async () => {
      mocks.findUnique.mockResolvedValue({ code: "TKT-7", status: "cerrado" });

      const form = new FormData();
      form.set("ticketId", "14");
      form.set("updatedAt", "2026-08-07T15:00:00.000Z");
      form.set("solution", "Un texto nuevo con más de diez caracteres.");
      const resultado = await guardarSolucionTicket(undefined, form);

      expect(resultado.ok).toBe(false);
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("agregarMensajeTicket", () => {
    it("apila el mensaje de Xentria sin tocar el estado ni la solución", async () => {
      mocks.findUnique.mockResolvedValue({ code: "TKT-20260807-A1B2C3D4", createdById: 44 });

      const resultado = await agregarMensajeTicket(undefined, formularioMensaje());

      expect(resultado.ok).toBe(true);
      expect(mocks.authorizePermiso).toHaveBeenCalledWith("soporte:ver");
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: {
          ticketId: 14,
          authorId: 9,
          authorName: "Técnica Soporte",
          authorSide: "xentria",
          body: "Se validó con el usuario y quedó conforme.",
        },
      });
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/reportes");
    });

    it("deja responder a quien reportó la novedad, del lado del reportante", async () => {
      // Un usuario cualquiera de la plataforma: ve soporte, pero no lo administra.
      mocks.authorizePermiso.mockImplementation(async (permiso: string) =>
        permiso === "soporte:administrar"
          ? { ok: false, message: "Sin permiso." }
          : { ok: true, userId: 44, role: "Staff" },
      );
      mocks.getCurrentUser.mockResolvedValue({ id: 44, name: "Luisa Martinez" });
      mocks.findUnique.mockResolvedValue({ code: "TKT-20260807-A1B2C3D4", createdById: 44 });

      const resultado = await agregarMensajeTicket(undefined, formularioMensaje("Ya lo probé y sigue igual."));

      expect(resultado.ok).toBe(true);
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: {
          ticketId: 14,
          authorId: 44,
          authorName: "Luisa Martinez",
          authorSide: "reportante",
          body: "Ya lo probé y sigue igual.",
        },
      });
    });

    it("no deja escribir en el hilo de otro a quien solo tiene lectura", async () => {
      mocks.authorizePermiso.mockImplementation(async (permiso: string) =>
        permiso === "soporte:administrar"
          ? { ok: false, message: "Sin permiso." }
          : { ok: true, userId: 12, role: "Staff" },
      );
      mocks.findUnique.mockResolvedValue({ code: "TKT-20260807-A1B2C3D4", createdById: 44 });

      const resultado = await agregarMensajeTicket(undefined, formularioMensaje());

      expect(resultado.ok).toBe(false);
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });

    it("exige el permiso de lectura antes de tocar la base de datos", async () => {
      mocks.authorizePermiso.mockResolvedValue({ ok: false, message: "Sin permiso." });

      const resultado = await agregarMensajeTicket(undefined, formularioMensaje());

      expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("rechaza un mensaje vacío", async () => {
      const resultado = await agregarMensajeTicket(undefined, formularioMensaje("   "));

      expect(resultado.ok).toBe(false);
      expect(mocks.messageCreate).not.toHaveBeenCalled();
    });
  });

  describe("obtenerDetalleTicket", () => {
    const ticketBase = {
      id: 14,
      code: "TKT-7",
      createdById: 3,
      reporterFirstName: "Ana",
      reporterLastName: "Pérez",
      subject: "No puedo ingresar al balance",
      description: "Al abrir /balance sale un error.",
      routeLabel: "Balance de comprobación",
      menuLabel: "Balance",
      status: "abierto",
      solution: null,
      resolvedByName: null,
      resolvedAt: null,
      createdAt: new Date("2026-08-07T15:00:00.000Z"),
      updatedAt: new Date("2026-08-09T10:00:00.000Z"),
      attachments: [{ id: 5, fileName: "captura.png" }],
      messages: [
        {
          id: 2,
          authorName: "Soporte Xentria",
          authorSide: "xentria",
          body: "Se validó con el usuario después del cierre.",
          createdAt: new Date("2026-08-09T10:00:00.000Z"),
        },
      ],
      events: [],
    };

    it("entrega el hilo ya armado, con las fechas serializadas", async () => {
      mocks.findUnique.mockResolvedValue(ticketBase);

      const resultado = await obtenerDetalleTicket(14);

      expect(mocks.authorizePermiso).toHaveBeenCalledWith("soporte:ver");
      expect(resultado).toEqual({
        ok: true,
        ticket: expect.objectContaining({
          id: 14,
          code: "TKT-7",
          reportante: "Ana Pérez",
          ubicacion: "Balance de comprobación · Balance",
          createdAt: "2026-08-07T15:00:00.000Z",
          // El modal gestiona en línea con la misma caja de `/config/soporte`:
          // necesita el guard optimista (`updatedAt`) y si ya hay respuesta
          // oficial (`tieneRespuesta`) para decidir el siguiente texto.
          updatedAt: "2026-08-09T10:00:00.000Z",
          tieneRespuesta: false,
          adjuntos: [{ id: 5, fileName: "captura.png" }],
          // El modal recibe el hilo listo para pintar: la descripción es la
          // primera entrada, no un campo suelto.
          historial: [
            expect.objectContaining({
              tipo: "apertura",
              lado: "reportante",
              autor: "Ana Pérez",
              contenido: "Al abrir /balance sale un error.",
              fecha: "2026-08-07T15:00:00.000Z",
              adjuntos: [{ id: 5, fileName: "captura.png" }],
            }),
            expect.objectContaining({
              tipo: "mensaje",
              lado: "xentria",
              autor: "Soporte Xentria",
              contenido: "Se validó con el usuario después del cierre.",
              fecha: "2026-08-09T10:00:00.000Z",
            }),
          ],
          puedeEscribir: true,
        }),
      });
    });

    it("marca tieneRespuesta cuando el ticket ya tiene una respuesta oficial", async () => {
      mocks.findUnique.mockResolvedValue({
        ...ticketBase,
        status: "resuelto",
        solution: "Se corrigió el mapeo de la cuenta.",
        resolvedByName: "Soporte Xentria",
        resolvedAt: new Date("2026-08-10T09:00:00.000Z"),
      });

      const resultado = await obtenerDetalleTicket(14);

      expect(resultado.ok).toBe(true);
      if (resultado.ok) {
        expect(resultado.ticket.tieneRespuesta).toBe(true);
      }
    });

    it("oculta los tickets públicos a quien no administra soporte", async () => {
      mocks.findUnique.mockResolvedValue({ ...ticketBase, createdById: null });
      mocks.authorizePermiso.mockImplementation(async (permiso: string) =>
        permiso === "soporte:administrar"
          ? { ok: false, message: "Sin permiso." }
          : { ok: true, userId: 9, role: "Staff" },
      );

      const resultado = await obtenerDetalleTicket(14);

      expect(resultado).toEqual({ ok: false, message: "Este reporte no está disponible." });
    });

    it("deja ver un ticket público a Xentria", async () => {
      mocks.findUnique.mockResolvedValue({ ...ticketBase, createdById: null });

      const resultado = await obtenerDetalleTicket(14);

      expect(resultado.ok).toBe(true);
    });

    it("exige el permiso de lectura antes de tocar la base de datos", async () => {
      mocks.authorizePermiso.mockResolvedValue({ ok: false, message: "Sin permiso." });

      const resultado = await obtenerDetalleTicket(14);

      expect(resultado).toEqual({ ok: false, message: "Sin permiso." });
      expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("rechaza un id que no es un ticket", async () => {
      const resultado = await obtenerDetalleTicket(0);

      expect(resultado).toEqual({ ok: false, message: "Reporte inválido." });
      expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("avisa cuando el ticket ya no existe", async () => {
      mocks.findUnique.mockResolvedValue(null);

      const resultado = await obtenerDetalleTicket(14);

      expect(resultado).toEqual({ ok: false, message: "Este reporte ya no existe." });
    });
  });

  // «Validación del usuario»: Xentria entrega la solución y quien reportó la
  // confirma («Resuelto») o la reabre («Reabierto»).
  describe("validación del usuario", () => {
    const enProceso = {
      code: "TKT-7",
      status: "en_proceso",
      solution: null,
      resolvedAt: null,
      createdById: 3,
    };
    const enValidacion = {
      code: "TKT-7",
      status: "validacion_usuario",
      solution: "Se corrigió el mapeo de la cuenta 1105.",
      resolvedAt: new Date("2026-12-01T15:00:00.000Z"),
      createdById: 3,
    };

    function comoQuienReporto() {
      mocks.authorizePermiso.mockImplementation(async (permiso: string) =>
        permiso === "soporte:administrar"
          ? { ok: false, message: "Sin permiso." }
          : { ok: true, userId: 3, role: "Staff" },
      );
      mocks.getCurrentUser.mockResolvedValue({ id: 3, name: "Ana Pérez" });
    }

    function formularioValidacion(decision: string, comentario = "") {
      const form = new FormData();
      form.set("ticketId", "14");
      form.set("decision", decision);
      form.set("comentario", comentario);
      return form;
    }

    it("pasar a validación exige la respuesta oficial y no escribe sin ella", async () => {
      mocks.findUnique.mockResolvedValue(enProceso);
      const resultado = await gestionarTicket(undefined, formularioGestion("validacion_usuario", ""));
      expect(resultado.ok).toBe(false);
      expect(resultado.errors?.texto?.[0]).toMatch(/Explica/);
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.notificationCreate).not.toHaveBeenCalled();
    });

    it("con la respuesta, la guarda como oficial, deja el hito y avisa en la campana a quien reportó", async () => {
      mocks.findUnique.mockResolvedValue(enProceso);
      const texto = "Se corrigió el mapeo; carga de nuevo el balance de julio para probarlo.";
      const resultado = await gestionarTicket(undefined, formularioGestion("validacion_usuario", texto));
      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany.mock.calls[0]![0].data).toMatchObject({
        status: "validacion_usuario",
        solution: texto,
        resolvedById: 9,
        resolvedByName: "Técnica Soporte",
        resolvedAt: expect.any(Date),
      });
      expect(mocks.eventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ previousStatus: "en_proceso", newStatus: "validacion_usuario" }),
      });
      // La respuesta oficial no se duplica como mensaje del hilo.
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.notificationCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 3,
          clientId: null,
          entityType: "soporte",
          entityId: 14,
          who: "Técnica Soporte",
          target: "TKT-7",
          unread: true,
        }),
      });
    });

    it("un fallo del aviso no tumba el cambio de estado", async () => {
      mocks.findUnique.mockResolvedValue(enProceso);
      mocks.notificationCreate.mockRejectedValue(new Error("caída"));
      const resultado = await gestionarTicket(
        undefined,
        formularioGestion("validacion_usuario", "Se corrigió el mapeo de la cuenta 1105."),
      );
      expect(resultado).toEqual({ ok: true });
      expect(mocks.registrarError).toHaveBeenCalledWith("avisarValidacionPendiente", expect.any(Error));
    });

    it("una novedad pública no puede ir a validación (nadie podría responderla)", async () => {
      mocks.findUnique.mockResolvedValue({ ...enProceso, createdById: null });
      const porGestion = await gestionarTicket(
        undefined,
        formularioGestion("validacion_usuario", "Se corrigió el mapeo de la cuenta 1105."),
      );
      const porTablero = await cambiarEstadoTicket(
        undefined,
        formularioEstado("validacion_usuario", "Se corrigió el mapeo de la cuenta 1105."),
      );
      expect(porGestion.errors?.status?.[0]).toMatch(/sin cuenta/);
      expect(porTablero.errors?.status?.[0]).toMatch(/sin cuenta/);
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("si Xentria la da por resuelta sin escribir nada, el hilo dice que la confirmó Xentria", async () => {
      mocks.findUnique.mockResolvedValue(enValidacion);
      const resultado = await cambiarEstadoTicket(undefined, formularioEstado("resuelto"));
      expect(resultado).toEqual({ ok: true });
      const data = mocks.updateMany.mock.calls[0]![0].data;
      expect(data).toEqual({ status: "resuelto" });
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ authorSide: "xentria", body: NOTA_CONFIRMADO_POR_XENTRIA }),
      });
      expect(mocks.notificationCreate).not.toHaveBeenCalled();
    });

    it("si Xentria escribe al confirmarla, su texto es la nota y no se agrega la automática", async () => {
      mocks.findUnique.mockResolvedValue(enValidacion);
      await gestionarTicket(undefined, formularioGestion("resuelto", "Ana lo confirmó por teléfono."));
      expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ body: "Ana lo confirmó por teléfono." }),
      });
    });

    it("completa la fecha de resolución si la respuesta vieja no la tenía (lo exige la BD)", async () => {
      mocks.findUnique.mockResolvedValue({ ...enValidacion, status: "reabierto", resolvedAt: null });
      await cambiarEstadoTicket(undefined, formularioEstado("validacion_usuario"));
      expect(mocks.updateMany.mock.calls[0]![0].data).toMatchObject({
        status: "validacion_usuario",
        resolvedAt: expect.any(Date),
        resolvedByName: "Técnica Soporte",
      });
    });

    it("«Sí, funciona» de quien reportó la pasa a «Resuelto» con su hito", async () => {
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue(enValidacion);
      const resultado = await responderValidacionTicket(undefined, formularioValidacion("funciona"));
      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany).toHaveBeenCalledWith({
        where: { id: 14, status: "validacion_usuario" },
        data: { status: "resuelto" },
      });
      expect(mocks.eventCreate).toHaveBeenCalledWith({
        data: {
          ticketId: 14,
          authorId: 3,
          authorName: "Ana Pérez",
          previousStatus: "validacion_usuario",
          newStatus: "resuelto",
        },
      });
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: "CONFIRMÓ LA SOLUCIÓN DE UNA NOVEDAD", entity: "TKT-7" }),
      );
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/reportes");
    });

    it("«No, sigue fallando» exige contar qué pasó y no escribe sin eso", async () => {
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue(enValidacion);
      const resultado = await responderValidacionTicket(undefined, formularioValidacion("no_funciona", "  mal "));
      expect(resultado.ok).toBe(false);
      expect(resultado.errors?.comentario?.[0]).toMatch(/qué pasó/);
      expect(mocks.findUnique).not.toHaveBeenCalled();
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("«No, sigue fallando» la reabre y deja lo que pasó en el hilo, del lado de quien reportó", async () => {
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue(enValidacion);
      const motivo = "Volví a cargar el balance y la cuenta 1105 sigue saliendo en cero.";
      const resultado = await responderValidacionTicket(undefined, formularioValidacion("no_funciona", motivo));
      expect(resultado).toEqual({ ok: true });
      expect(mocks.updateMany).toHaveBeenCalledWith({
        where: { id: 14, status: "validacion_usuario" },
        data: { status: "reabierto" },
      });
      expect(mocks.messageCreate).toHaveBeenCalledWith({
        data: { ticketId: 14, authorId: 3, authorName: "Ana Pérez", authorSide: "reportante", body: motivo },
      });
      expect(mocks.eventCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ previousStatus: "validacion_usuario", newStatus: "reabierto" }),
      });
      expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "REABRIÓ UNA NOVEDAD" }));
    });

    it("solo quien reportó la novedad puede validarla", async () => {
      mocks.authorizePermiso.mockResolvedValue({ ok: true, userId: 8, role: "Staff" });
      mocks.findUnique.mockResolvedValue(enValidacion);
      const resultado = await responderValidacionTicket(undefined, formularioValidacion("funciona"));
      expect(resultado).toEqual({ ok: false, message: "Solo quien reportó la novedad puede validarla." });
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("si ya no está en validación, avisa y no escribe", async () => {
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue({ ...enValidacion, status: "resuelto" });
      const resultado = await responderValidacionTicket(undefined, formularioValidacion("funciona"));
      expect(resultado.ok).toBe(false);
      expect(resultado.message).toMatch(/ya no está/);
      expect(mocks.updateMany).not.toHaveBeenCalled();
    });

    it("si cambió mientras la probaba, no deja hito ni mensaje sueltos", async () => {
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue(enValidacion);
      mocks.updateMany.mockResolvedValue({ count: 0 });
      const resultado = await responderValidacionTicket(
        undefined,
        formularioValidacion("no_funciona", "Sigue saliendo en cero la cuenta 1105."),
      );
      expect(resultado.ok).toBe(false);
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.eventCreate).not.toHaveBeenCalled();
      expect(mocks.logAudit).not.toHaveBeenCalled();
    });

    it("el detalle le ofrece validar solo a quien reportó y dice cuándo vence", async () => {
      const detalle = {
        id: 14,
        code: "TKT-7",
        createdById: 3,
        reporterFirstName: "Ana",
        reporterLastName: "Pérez",
        subject: "No cuadra la 1105",
        description: "La cuenta sale en cero.",
        routeLabel: null,
        menuLabel: null,
        pageUrl: null,
        status: "validacion_usuario",
        solution: "Se corrigió el mapeo.",
        resolvedByName: "Técnica Soporte",
        resolvedAt: new Date("2026-12-01T15:00:00.000Z"),
        createdAt: new Date("2026-11-30T15:00:00.000Z"),
        updatedAt: new Date("2026-12-02T15:00:00.000Z"),
        attachments: [],
        messages: [],
        events: [
          {
            id: 1,
            authorName: "Técnica Soporte",
            previousStatus: "en_proceso",
            newStatus: "validacion_usuario",
            createdAt: new Date("2026-12-01T15:00:00.000Z"),
          },
        ],
      };
      comoQuienReporto();
      mocks.findUnique.mockResolvedValue(detalle);
      const delReportante = await obtenerDetalleTicket(14);
      expect(delReportante.ok && delReportante.ticket).toMatchObject({
        puedeValidar: true,
        esPublica: false,
        validacionVenceEl: "2026-12-08T15:00:00.000Z",
      });

      mocks.authorizePermiso.mockResolvedValue({ ok: true, userId: 9, role: "Administrador" });
      const deXentria = await obtenerDetalleTicket(14);
      expect(deXentria.ok && deXentria.ticket).toMatchObject({ puedeValidar: false });
    });
  });
});
