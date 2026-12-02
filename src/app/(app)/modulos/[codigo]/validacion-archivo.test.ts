import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ControlSubtotales } from "@/lib/modulos/subtotales";
import { ValidacionArchivo, type ResumenValidacionArchivo } from "./validacion-archivo";

const RESUMEN: ResumenValidacionArchivo = { items: 1_343, sumaMovimientos: 1_200_978_578.51 };
const sinControl: ControlSubtotales = { grupos: [], granTotal: null, descuadres: 0, noValidados: 0 };
const render = (control: ControlSubtotales, resumen: ResumenValidacionArchivo = RESUMEN) =>
  renderToStaticMarkup(createElement(ValidacionArchivo, { control, resumen }));

describe("ValidacionArchivo", () => {
  it("cuadra: contrasta el total declarado contra la Σ de movimientos", () => {
    const html = render({
      ...sinControl,
      granTotal: { filaNum: 1_347, subtotalArchivo: 1_200_978_578.51, sumaMovimientos: 1_200_978_578.51, diferencia: 0, estado: "cuadra" },
    });
    expect(html).toContain("Validación del archivo");
    expect(html).toContain("Cuadra:");
    expect(html).toContain("total declarado");
    expect(html).toContain("1.200.978.578,51");
    expect(html).toContain("fila 1347");
    expect(html).toContain("1.343 ítems se cargarán");
    // En el borrador se dice que el panel no impide confirmar la carga.
    expect(html).toContain("Informativa · no bloquea la carga");
    // La barra es lo ÚNICO que informa el cuadre: ni tarjetas ni contadores lo repiten.
    expect(html).not.toContain("TOTAL DECLARADO POR EL ARCHIVO");
    expect(html).not.toContain("agrupadores distintos");
  });

  it("descuadre: dice cuánto y no lo presenta como cuadrado", () => {
    const html = render({
      ...sinControl,
      granTotal: { filaNum: 900, subtotalArchivo: 1_000, sumaMovimientos: 1_400, diferencia: -400, estado: "descuadre" },
      descuadres: 1,
    });
    expect(html).toContain("No coincide:");
    expect(html).toContain("diferencia");
    expect(html).not.toContain("Cuadra:");
  });

  it("sin total en el archivo: lo dice literalmente en vez de afirmar un cuadre", () => {
    const html = render(sinControl);
    expect(html).toContain("No validado:");
    expect(html).toContain("el archivo no declara un total comparable");
    expect(html).toContain("Sin total en el archivo");
    // La Σ de movimientos se sigue mostrando: es lo que se cargará.
    expect(html).toContain("1.200.978.578,51");
  });

  it("resume los subtotales por grupo y solo detalla los que no cuadran", () => {
    const html = render({
      granTotal: { filaNum: 50, subtotalArchivo: 1_000, sumaMovimientos: 1_000, diferencia: 0, estado: "cuadra" },
      grupos: [
        { clasificador: "Paneles", filaSubtotal: 10, bloque: { desde: 2, hasta: 9, items: 8 }, sumaMovimientos: 600, subtotalArchivo: 600, diferencia: 0, estado: "cuadra" },
        { clasificador: "Teclados", filaSubtotal: 20, bloque: { desde: 11, hasta: 19, items: 9 }, sumaMovimientos: 400, subtotalArchivo: 500, diferencia: 100, estado: "descuadre" },
      ],
      descuadres: 1,
      noValidados: 0,
    });
    expect(html).toContain("no cuadra");
    expect(html).toContain("Teclados");
    expect(html).toContain("fila 20");
    // El grupo que sí cuadra no ensucia el panel con una tarjeta propia.
    expect(html).not.toContain("Paneles");
    // Sin `onVerFilas` (cargue ya promovido) la fila es solo texto.
    expect(html).not.toContain("<button type=\"button\" title=\"Ver esta fila");
  });

  it("«No trae total» en la carga: compara igual y avisa de qué fila y con qué fórmula salió", () => {
    const control: ControlSubtotales = {
      ...sinControl,
      granTotal: { filaNum: 2_293, subtotalArchivo: 5_754_399_544, sumaMovimientos: 5_754_399_483, diferencia: 61, estado: "descuadre" },
      descuadres: 1,
    };
    const total = { filaNum: 2_293, por: "texto" as const, rotulo: "TOTAL GENERAL", formula: "Subtotal − Dcto. Prods. − Dcto. Cial." };
    const pintar = (totalReconocido: typeof total | null) =>
      renderToStaticMarkup(createElement(ValidacionArchivo, { control, resumen: RESUMEN, totalReconocido, onVerFilas: () => {} }));
    const html = pintar(total);
    expect(html).toContain("No coincide:");
    expect(html).toContain("Total reconocido por el aplicativo.");
    expect(html).toContain("«No trae total»");
    expect(html).toContain("«TOTAL GENERAL»");
    expect(html).toContain("Subtotal − Dcto. Prods. − Dcto. Cial.");
    // Sin la respuesta «No», o si el total comparado es otra fila, no hay aviso.
    expect(pintar(null)).not.toContain("Total reconocido");
    expect(pintar({ ...total, filaNum: 40 })).not.toContain("Total reconocido");
  });

  it("en el borrador, «fila N» es un enlace al detalle y ofrece ver todas las filas", () => {
    const grupo = (clasificador: string, filaSubtotal: number) => ({
      clasificador, filaSubtotal, bloque: { desde: filaSubtotal - 5, hasta: filaSubtotal - 1, items: 5 }, sumaMovimientos: 127_778, subtotalArchivo: 0, diferencia: -127_778, estado: "descuadre" as const,
    });
    const html = renderToStaticMarkup(createElement(ValidacionArchivo, {
      control: { granTotal: { filaNum: 26_957, subtotalArchivo: 10, sumaMovimientos: 10, diferencia: 0, estado: "cuadra" }, grupos: [grupo("1500", 376), grupo("1565", 801)], descuadres: 2, noValidados: 0 },
      resumen: RESUMEN,
      onVerFilas: () => {},
    }));
    expect(html).toContain("2 subtotales de grupo no cuadran");
    // El panel y el aviso de subtotales lo dicen: 2 etiquetas.
    expect(html.match(/Informativa · no bloquea la carga/g)).toHaveLength(2);
    // La fila se nombra como la ve el usuario en Excel.
    expect(html).toMatch(/1500 — <button[^>]*title="Ver esta fila en el detalle, con las filas que se le sumaron"[^>]*>fila 376 del Excel<\/button>, archivo/);
    expect(html).toMatch(/<button[^>]*>fila 801 del Excel<\/button>/);
    expect(html).toMatch(/<button[^>]*>Ver las 2 filas en el detalle<\/button>/);
    // El total del archivo también lleva a su fila.
    expect(html).toMatch(/<button[^>]*title="Ver esta fila en el detalle"[^>]*>fila 26957 del Excel<\/button>, fuera del consolidado/);
  });
});

describe("ValidacionArchivo · modo «cargado»", () => {
  const cuadra = { filaNum: 1_345, subtotalArchivo: 1_200_978_578.51, sumaMovimientos: 1_200_978_578.51, diferencia: 0, estado: "cuadra" as const };

  it("habla en pasado: el cargue ya ocurrió", () => {
    const html = renderToStaticMarkup(createElement(ValidacionArchivo, {
      control: { ...sinControl, granTotal: cuadra },
      resumen: RESUMEN,
      modo: "cargado" as const,
      origen: { archivos: 1, archivosConTotal: 1 },
    }));
    expect(html).toContain("Cuadra:");
    expect(html).toContain("1.343 ítems cargados");
    expect(html).not.toContain("se cargarán");
    expect(html).toContain("fila 1345 del Excel");
    // Ya cargado no hay carga que bloquear: sin la etiqueta.
    expect(html).not.toContain("no bloquea la carga");
  });

  it("con varios archivos no señala una fila: dice de dónde salió el total", () => {
    const html = renderToStaticMarkup(createElement(ValidacionArchivo, {
      control: { ...sinControl, granTotal: { ...cuadra, filaNum: 0 } },
      resumen: RESUMEN,
      modo: "cargado" as const,
      origen: { archivos: 3, archivosConTotal: 3 },
    }));
    expect(html).toContain("declarado por los 3 archivos de la versión");
    expect(html).not.toContain("fila 0");
  });

  it("cobertura parcial: lo dice en vez de afirmar un cuadre o un descuadre", () => {
    const html = renderToStaticMarkup(createElement(ValidacionArchivo, {
      control: sinControl,
      resumen: RESUMEN,
      modo: "cargado" as const,
      origen: { archivos: 2, archivosConTotal: 1 },
    }));
    expect(html).toContain("No validado:");
    expect(html).toContain("solo 1 de 2 archivos");
    expect(html).not.toContain("Cuadra:");
  });
});
