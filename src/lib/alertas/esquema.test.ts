import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Alerta } from "@/components/alerta";
import { alertaPideAccion } from "@/lib/balance/alerta-borrador";
import { UMBRALES_ALERTAS_DEFECTO } from "@/lib/balance/umbrales-alertas";
import { IconoDiferencia } from "@/components/diferencias";
import { EfectoCarga, ROTULO_EFECTO_CARGA, type EfectoEnCarga } from "@/components/efecto-carga";
import { LeyendaAlertas } from "@/components/leyenda-alertas";
import { CLASES_NIVEL, ICONO_NIVEL, NIVELES_ALERTA, ROTULO_NIVEL, SIGNIFICADO_NIVEL, nivelDeEfectoCarga, type NivelAlerta } from "./nivel";

const FAMILIA: Record<NivelAlerta, string> = { informativa: "info", accion: "warn", bloquea: "err", resuelta: "ok" };

describe("esquema de colores de las alertas", () => {
  it.each(NIVELES_ALERTA)("%s usa una sola familia de color", (nivel) => {
    const clases = Object.values(CLASES_NIVEL[nivel]).join(" ");
    const familias = new Set([...clases.matchAll(/-(info|warn|err|ok|ai|blue|navy|ink)-\d+/g)].map((m) => m[1]));
    expect([...familias]).toEqual([FAMILIA[nivel]]);
  });

  it("cada nivel tiene su ícono y su rótulo: el color nunca va solo", () => {
    expect(new Set(Object.values(ICONO_NIVEL)).size).toBe(4);
    expect(new Set(Object.values(ROTULO_NIVEL)).size).toBe(4);
    for (const nivel of NIVELES_ALERTA) {
      const html = renderToStaticMarkup(createElement(Alerta, { nivel }, "Texto"));
      expect(html).toContain(ROTULO_NIVEL[nivel]);
      expect(html).toContain("<svg");
      expect(html).toContain(`data-nivel-alerta="${nivel}"`);
    }
  });

  it("lo que se comenta es acción, no bloqueo", () => {
    expect(nivelDeEfectoCarga("bloquea")).toBe("bloquea");
    expect(nivelDeEfectoCarga("comentario")).toBe("accion");
    expect(nivelDeEfectoCarga("cierre")).toBe("accion");
    expect(nivelDeEfectoCarga("responder")).toBe("accion");
    expect(nivelDeEfectoCarga("comentado")).toBe("resuelta");
    expect(nivelDeEfectoCarga("informativa")).toBe("informativa");
  });

  it("el rótulo de los borradores se pinta con el color de su nivel", () => {
    for (const efecto of Object.keys(ROTULO_EFECTO_CARGA) as EfectoEnCarga[]) {
      const html = renderToStaticMarkup(createElement(EfectoCarga, { efecto }));
      expect(html).toContain(CLASES_NIVEL[nivelDeEfectoCarga(efecto)].pildora);
      expect(html).toContain(ROTULO_EFECTO_CARGA[efecto]);
    }
  });

  it("la leyenda explica los cuatro niveles", () => {
    const html = renderToStaticMarkup(createElement(LeyendaAlertas));
    for (const nivel of NIVELES_ALERTA) expect(html).toContain(SIGNIFICADO_NIVEL[nivel]);
  });

  it("el azul claro de las informativas no es el de la IA", () => {
    const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    expect(css).toMatch(/--color-info-500: var\(--color-sky-blue\)/);
    expect(css).not.toMatch(/--color-ai-\d+: var\(--color-sky-blue/);
  });

  it("la caja de un aviso de borrador lleva el color de su rótulo", () => {
    const raiz = path.resolve(__dirname, "../../app");
    const malos: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const ruta = path.join(dir, e.name);
        if (e.isDirectory()) recorrer(ruta);
        else if (e.name.endsWith(".tsx")) {
          const lineas = readFileSync(ruta, "utf8").split(/\r?\n/);
          lineas.forEach((l, i) => {
            const m = l.match(/<EfectoCarga efecto="(informativa|comentario|cierre|bloquea|responder)"/);
            if (!m) return;
            // La caja del aviso: la línea anterior o la misma.
            const caja = `${lineas[i - 1] ?? ""} ${l}`.match(/className="[^"]*\bbg-(info|warn|err|ok)-/);
            if (caja && caja[1] !== FAMILIA[nivelDeEfectoCarga(m[1] as EfectoEnCarga)]) malos.push(`${path.relative(raiz, ruta)}:${i + 1}`);
          });
        }
      }
    };
    recorrer(raiz);
    expect(malos).toEqual([]);
  });

  it("el «!» de los cruces es ámbar si exige marca y azul claro si no", () => {
    expect(renderToStaticMarkup(createElement(IconoDiferencia, {}))).toContain("text-warn-500");
    expect(renderToStaticMarkup(createElement(IconoDiferencia, { exigeMarca: false }))).toContain("text-info-500");
  });

  it("en el borrador de balance solo piden acción la agrupadora descuadrada y la reubicación", () => {
    const fila = (x: object) => ({ filaNum: 1, tipoFila: "descuadre", descuadre: null, saldoInicial: 0, debitos: -900_000, creditos: 0, saldoFinal: 5_000_000, hijos: [], ...x }) as never;
    expect(alertaPideAccion(fila({}), UMBRALES_ALERTAS_DEFECTO, new Set())).toBe(false);
    expect(alertaPideAccion(fila({ tipoFila: "agrupadora", descuadre: 5_000 }), UMBRALES_ALERTAS_DEFECTO, new Set())).toBe(true);
    expect(alertaPideAccion(fila({}), UMBRALES_ALERTAS_DEFECTO, new Set([1]))).toBe(true);
  });
});
