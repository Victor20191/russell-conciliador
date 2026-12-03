import { describe, expect, it } from "vitest";
import type { MarcaCruce } from "../marcas-cruce";
import { esTipoAlertaComentario } from "../comentarios-alertas";
import { ClientOperativoSchema } from "@/lib/definitions";
import type { ObligacionesAntiguas } from "./validaciones-tercero";
import {
  anotarObligacionesConComentarios,
  claveDeComentarioObligacion,
  leerClavesComentario,
  tipoComentarioObligacion,
  type ComentarioObligacion,
} from "./comentarios-obligaciones";
import { textoMasDeDias } from "./dias-alerta-vencimiento";

const tercero = (clave: string, saldo: number, cantidad = 1) => ({ clave, nombre: `TERCERO ${clave}`, cantidad, saldo, diasMaximo: 120, obligaciones: [] });
const obligaciones = (...terceros: ReturnType<typeof tercero>[]): ObligacionesAntiguas => ({
  dias: 90,
  cantidad: terceros.reduce((s, t) => s + t.cantidad, 0),
  saldo: terceros.reduce((s, t) => s + t.saldo, 0),
  terceros,
  sinMedir: { cantidad: 0, saldo: 0, rangos: [] },
  sinDatos: { cantidad: 0, terceros: 0, saldo: 0, todo: false },
});
const comentario = (clave: string, saldo: number, cantidad = 1): ComentarioObligacion =>
  ({ clave, comentario: "Se está validando con el cliente.", cantidad, saldo, comentadoPor: "Ana", comentadoEn: "hoy" });
const marca = (clave: string | null, numero: number): MarcaCruce => ({
  dimension: "antiguedad", cuenta4: "", clave, numero, nota: "Explicación", referenciaAnexo: null, diferencia: 10,
  marcadoPor: "Ana", marcadoEn: "hoy", comentarioId: null, adjuntos: [], noModulares: [],
});

describe("comentarios de las obligaciones vencidas", () => {
  it("el tipo guarda el tercero y no se confunde con los de las alertas que exigen comentario", () => {
    const tipo = tipoComentarioObligacion("900123456");
    expect(tipo).toBe("obligacion_vencida:900123456");
    expect(claveDeComentarioObligacion(tipo)).toBe("900123456");
    expect(claveDeComentarioObligacion("dias_vs_corte")).toBeNull();
    expect(claveDeComentarioObligacion("obligacion_vencida:")).toBeNull();
    // Así no entra en `comentariosAlertasDelPeriodo` ni en lo que evalúa el cierre.
    expect(esTipoAlertaComentario(tipo)).toBe(false);
  });

  it("pega el comentario a su tercero y dice si cambió desde que se escribió", () => {
    const r = anotarObligacionesConComentarios(
      obligaciones(tercero("1", 500), tercero("2", 300, 2), tercero("3", 200)),
      [comentario("1", 500), comentario("2", 250, 1), comentario("9", 80)],
    );
    expect(r.terceros.map((t) => [t.clave, t.comentario?.comentario ?? null, t.cambio])).toEqual([
      ["1", "Se está validando con el cliente.", false],
      ["2", "Se está validando con el cliente.", true],
      ["3", null, false],
    ]);
    expect(r.atendidos).toBe(2);
  });

  it("las marcas ya puestas se conservan con su tercero; las de terceros que salieron, aparte", () => {
    const r = anotarObligacionesConComentarios(obligaciones(tercero("1", 500), tercero("2", 300)), [], [marca("1", 4), marca("1", 6), marca("8", 5)]);
    expect(r.terceros.map((t) => t.marcas.map((m) => m.numero))).toEqual([[4, 6], []]);
    expect(r.marcasSinTercero.map((m) => m.numero)).toEqual([5]);
    expect(r.atendidos).toBe(1);
  });

  it("lee las claves de la pantalla sin repetir y rechaza lo que no sirve", () => {
    expect(leerClavesComentario(["1", "2", "1"])).toEqual(["1", "2"]);
    for (const malo of [[], null, "1", [""], ["  "], [1], ["x".repeat(301)]]) expect(leerClavesComentario(malo)).toBeNull();
  });
});

describe("días de la alerta en la ficha del cliente", () => {
  const leer = (diasAlertaVencimiento: unknown) => {
    const r = ClientOperativoSchema.safeParse({ erpId: null, sectorId: null, regimenSimple: null, diasAlertaVencimiento });
    return r.success ? r.data.diasAlertaVencimiento : "error";
  };
  it("entero de 1 a 3650; sin el campo queda como está y vacío se rechaza", () => {
    expect([leer("90"), leer(" 45 "), leer("1"), leer("3650")]).toEqual([90, 45, 1, 3650]);
    expect([leer(null), leer(undefined)]).toEqual([undefined, undefined]);
    for (const malo of ["", "0", "-5", "30.5", "3651", "noventa"]) expect(leer(malo)).toBe("error");
  });
  it("se lee en singular y en plural", () => {
    expect([textoMasDeDias(1), textoMasDeDias(90)]).toEqual(["más de 1 día", "más de 90 días"]);
  });
});
