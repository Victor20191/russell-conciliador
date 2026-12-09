import { describe, expect, it } from "vitest";
import { F350_2026, F490_2026 } from "../__fixtures__/retencion-2026";
import { periodosRevision } from "./periodos-revision";
import { pagosRevision } from "./pagos";
import { construirCopiaRetencion, leerCopiaRetencion } from "./copia-cierre";

describe("copia congelada de una revisión en firme", () => {
  const periodos = periodosRevision({ periodicidad: "Mensual", mesCorte: 8, formularios350: F350_2026, formularios490: F490_2026, porConfirmar: [], causales: [] });
  const copia = construirCopiaRetencion({
    tomadaEn: new Date("2026-10-31T20:00:00.000Z"),
    periodos,
    cruce: { estado: "sin_balance", mensaje: "x", balance: null, umbral: 6_000 },
    oportunidad: [],
    pagos: pagosRevision({ anio: 2026, periodos, marcas: [] }),
  });

  it("se guarda como JSON y se vuelve a leer igual", () => {
    const leida = leerCopiaRetencion(JSON.parse(JSON.stringify(copia)));
    expect(leida?.huella).toBe(copia.huella);
    expect(leida?.pagos.filas[0].diferencia).toBe(6_786_000);
  });

  it("una copia anterior a las marcas con monto se lee en la forma de hoy, con el mismo resultado", () => {
    const marca = { numero: 4, nota: "Pagado en el mes siguiente", referenciaAnexo: null, diferencia: 6_786_000, marcadoPor: null, marcadoEn: "2026-10-31T00:00:00.000Z" };
    // Como se guardaban: una sola `marca` con `vigente`.
    const antigua = (vigente: boolean) => {
      const pagos = {
        ...copia.pagos,
        filas: copia.pagos.filas.map((f, i) => {
          const vieja: Record<string, unknown> = { ...f, marca: i === 0 ? { ...marca, vigente } : null };
          for (const k of ["marcas", "explicado", "porExplicar", "explicada"]) delete vieja[k];
          return vieja;
        }),
      } as unknown as typeof copia.pagos;
      return JSON.parse(JSON.stringify(construirCopiaRetencion({ tomadaEn: new Date(copia.tomadaEn), periodos, cruce: copia.cruce, oportunidad: [], pagos })));
    };
    const leida = leerCopiaRetencion(antigua(true));
    expect(leida?.pagos.filas[0]).toMatchObject({ marcas: [{ numero: 4, monto: 6_786_000 }], explicado: 6_786_000, porExplicar: 0, explicada: true });
    expect(leida?.pagos.filas[0]).not.toHaveProperty("marca");
    expect(leida?.pagos.filas[1]).toMatchObject({ marcas: [], explicada: false });
    expect(leerCopiaRetencion(antigua(false))?.pagos.filas[0].explicada).toBe(false);
  });

  it("una copia alterada, de otro tipo o vacía no se usa", () => {
    const alterada = JSON.parse(JSON.stringify(copia));
    alterada.pagos.filas[0].diferencia = 0;
    expect(leerCopiaRetencion(alterada)).toBeNull();
    expect(leerCopiaRetencion({ ...copia, tipo: "modulo" })).toBeNull();
    expect(leerCopiaRetencion(null)).toBeNull();
  });
});
