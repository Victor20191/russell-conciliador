import { expect, test } from "vitest";
import ExcelJS from "exceljs";
import { crearPlantillaConceptosNomina } from "./conceptos-nomina-template";
import { parseConceptosNominaWorkbook } from "./conceptos-nomina";

test("la lista de clientes dice «NOMBRE · NIT», va por nombre y se lee de vuelta como el NIT", async () => {
  const buffer = await crearPlantillaConceptosNomina({
    clientes: [
      { code: "C-1127", name: "KAKARAKA S.A.S.", nit: "800070771" },
      { code: "C-1054", name: "ACEROS MAPA S.A.", nit: "890904459" },
    ],
    cuentas: [{ codigo: "510506", nombre: "Sueldos" }],
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);

  const referencias = wb.getWorksheet("Referencias")!;
  expect(referencias.getCell("A2").value).toBe("ACEROS MAPA S.A. · 890904459");
  expect(referencias.getCell("A3").value).toBe("KAKARAKA S.A.S. · 800070771");
  // El grupo sigue teniendo su lista (columna E de Referencias).
  expect(referencias.getCell("E1").value).toBe("Grupo de cuenta contable");

  const conceptos = wb.getWorksheet("Conceptos")!;
  expect(conceptos.getCell("A5").dataValidation?.formulae).toEqual(["Referencias!$A$2:$A$3"]);
  expect(conceptos.getCell("B5").dataValidation?.formulae?.[0]).toMatch(/^Referencias!\$E\$2:\$E\$\d+$/);

  // Una fila con el cliente elegido de la lista llega a la carga con su NIT.
  conceptos.getCell("A5").value = referencias.getCell("A3").value;
  conceptos.getCell("C5").value = "001";
  conceptos.getCell("E5").value = "51050601";
  const { filas, errores } = await parseConceptosNominaWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  expect(errores).toEqual([]);
  expect(filas).toHaveLength(1);
  expect(filas[0]).toMatchObject({ cliente: "800070771", codigo: "1", cuentas: ["51050601"] });
});
