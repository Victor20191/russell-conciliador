import { describe, expect, it } from "vitest";
import { procesarEnCola, resumenCola, type EnCola } from "./cola-lectura";

describe("procesarEnCola", () => {
  it("procesa todos, de a dos a la vez como máximo", async () => {
    let activos = 0;
    let maximo = 0;
    const hechos: number[] = [];
    await procesarEnCola([1, 2, 3, 4, 5], 2, async (n) => {
      activos++;
      maximo = Math.max(maximo, activos);
      await new Promise((r) => setTimeout(r, 5));
      hechos.push(n);
      activos--;
    });
    expect(hechos.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(maximo).toBe(2);
  });

  it("un fallo no detiene a los demás", async () => {
    const hechos: string[] = [];
    await procesarEnCola(["a", "b", "c"], 2, async (x) => {
      if (x === "a") throw new Error("falla");
      hechos.push(x);
    });
    expect(hechos.sort()).toEqual(["b", "c"]);
  });

  it("sin elementos no hace nada", async () => {
    let llamadas = 0;
    await procesarEnCola([], 2, async () => {
      llamadas++;
    });
    expect(llamadas).toBe(0);
  });
});

describe("resumenCola", () => {
  it("cuenta los leídos y lista los rechazados con su motivo", () => {
    const cola: EnCola[] = [
      { nombre: "a.pdf", estado: "ok", mensaje: "a.pdf: leída" },
      { nombre: "b.pdf", estado: "error", mensaje: "b.pdf: es un soporte de pago." },
      { nombre: "c.pdf", estado: "leyendo" },
      { nombre: "d.pdf", estado: "pendiente" },
    ];
    const r = resumenCola(cola);
    expect(r.leidos).toBe(1);
    expect(r.terminados).toBe(2);
    expect(r.rechazados.map((c) => c.mensaje)).toEqual(["b.pdf: es un soporte de pago."]);
  });
});
