import { describe, expect, it } from "vitest";
import { claveMuestraPatronModulo } from "../archivo-original";
import { esVersionPendiente, motivoNoAprobable, motivoNoBorrable, motivoNoEditable, siguienteVersionPatron, transicionPatronPermitida } from "./version";

describe("versiones de patrón", () => {
  it("numera con el máximo + 1, nunca con el conteo", () => {
    expect(siguienteVersionPatron([])).toBe(1);
    expect(siguienteVersionPatron([1, 2, 4])).toBe(5);
  });

  it("aprobar exige la muestra", () => {
    expect(motivoNoAprobable({ estado: "pendiente", muestraClaveObjeto: null })).toBe("Sube el archivo de muestra antes de aprobar la versión.");
    expect(motivoNoAprobable({ estado: "pendiente", muestraClaveObjeto: "k" })).toBeNull();
    expect(motivoNoAprobable({ estado: "inactiva", muestraClaveObjeto: "k" })).toBeNull();
    expect(motivoNoAprobable({ estado: "aprobada", muestraClaveObjeto: "k" })).toBe("La versión ya está aprobada.");
  });

  it("solo permite las transiciones del ciclo de vida", () => {
    expect(transicionPatronPermitida("validada_cliente", "aprobada")).toBe(true);
    expect(transicionPatronPermitida("validada_cliente", "inactiva")).toBe(true);
    expect(transicionPatronPermitida("validada_cliente", "pendiente")).toBe(false);
    expect(esVersionPendiente({ estado: "validada_cliente" })).toBe(false);
    expect(motivoNoAprobable({ estado: "validada_cliente", muestraClaveObjeto: null })).not.toBeNull();
    expect(motivoNoBorrable({ estado: "validada_cliente" })).not.toBeNull();
    expect(transicionPatronPermitida("pendiente", "aprobada")).toBe(true);
    expect(transicionPatronPermitida("pendiente", "inactiva")).toBe(true);
    expect(transicionPatronPermitida("aprobada", "inactiva")).toBe(true);
    expect(transicionPatronPermitida("inactiva", "aprobada")).toBe(true);
    expect(transicionPatronPermitida("aprobada", "pendiente")).toBe(false);
    expect(transicionPatronPermitida("aprobada", "aprobada")).toBe(false);
    expect(esVersionPendiente({ estado: "pendiente" })).toBe(true);
    expect(esVersionPendiente({ estado: "aprobada" })).toBe(false);
  });

  it("borra la pendiente y la inactiva; la aprobada se desactiva primero", () => {
    expect(motivoNoBorrable({ estado: "pendiente" })).toBeNull();
    expect(motivoNoBorrable({ estado: "inactiva" })).toBeNull();
    expect(motivoNoBorrable({ estado: "aprobada" })).toMatch(/^Desactiva la versión antes de borrarla/);
    expect(motivoNoBorrable({ estado: "otro" })).toBe("La versión tiene un estado desconocido.");
  });

  it("edita la pendiente y la inactiva con muestra; la que está en uso se desactiva primero", () => {
    expect(motivoNoEditable({ estado: "pendiente", conMuestra: true })).toBeNull();
    expect(motivoNoEditable({ estado: "inactiva", conMuestra: true })).toBeNull();
    expect(motivoNoEditable({ estado: "aprobada", conMuestra: true })).toMatch(/^Desactiva la versión antes de editarla/);
    expect(motivoNoEditable({ estado: "validada_cliente", conMuestra: true })).toMatch(/^Desactiva la versión antes de editarla/);
    expect(motivoNoEditable({ estado: "inactiva", conMuestra: false })).toBe("La versión no tiene muestra: se edita sobre ella.");
    expect(motivoNoEditable({ estado: "otro", conMuestra: true })).toBe("La versión tiene un estado desconocido.");
  });

  it("la muestra cuelga del aplicativo, no de un cliente", () => {
    expect(claveMuestraPatronModulo({ moduloCodigo: "CXP", erpCode: "SIESA", version: 2, nombreArchivo: "Cxp por edades.xls" }))
      .toBe("software/modulos/cxp/patrones/siesa/v2/Cxp por edades.xls");
  });
});
