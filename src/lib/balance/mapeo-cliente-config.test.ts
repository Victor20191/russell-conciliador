import { describe, expect, it } from "vitest";
import {
  construirConfigMapeoCliente,
  elegirReglaGrupo,
  esCodigoCuentaCliente,
  esMapeoManual,
  esPendiente,
  esPendienteCodigo,
  esProtegidoDeAutomatico,
  nivelPorCodigo,
  claveReglaNivel,
  esPrefijoReglaNivel,
  esReglaNivel,
  ORIGEN_MANUAL_NIVEL,
  ORIGEN_PENDIENTE,
  resolverMapeoCliente,
  type FilaMapeoCliente,
} from "./mapeo-cliente-config";

describe("construirConfigMapeoCliente", () => {
  it("conserva niveles reales y aplica las excepciones largas por código exacto", () => {
    const codes = ["11050501", "1105050101", "110505010101", "11050501010101"];
    expect(codes.map(nivelPorCodigo)).toEqual([8, 10, 12, 14]);
    const config = construirConfigMapeoCliente([
      { code: "110505", cuenta6Russell: "110505", coincidencia: 100, origenMapeo: "manual" },
      { code: "1105050101", cuenta6Russell: "110510", coincidencia: 100, origenMapeo: "manual_cuenta" },
    ]);
    expect(resolverMapeoCliente(config, "1105050101")?.std).toBe("110510");
    expect(resolverMapeoCliente(config, "110505010101")?.std).toBe("110505");
  });

  it("memoriza una cuenta imputable de cuatro dígitos sin afectar sus descendientes", () => {
    const config = construirConfigMapeoCliente([{ code: "1105", cuenta6Russell: "110505", coincidencia: 100, origenMapeo: "manual_cuenta" }]);
    expect(resolverMapeoCliente(config, "1105")?.std).toBe("110505");
    expect(resolverMapeoCliente(config, "11051001")).toBeUndefined();
  });
  it("elige el manual sin depender del orden de entrada", () => {
    const filas: FilaMapeoCliente[] = [
      { id: 1, code: "110505", cuenta6Russell: "110501", coincidencia: 100, origenMapeo: "automatico" },
      { id: 2, code: "11050501", cuenta6Russell: "110599", coincidencia: 100, origenMapeo: "manual" },
    ];

    expect(construirConfigMapeoCliente(filas).get("110505")?.std).toBe("110599");
    expect(construirConfigMapeoCliente([...filas].reverse()).get("110505")?.std).toBe("110599");
  });

  it("entre manuales conflictivos prioriza la regla exacta del grupo", () => {
    const config = construirConfigMapeoCliente([
      { id: 5, code: "13050501", cuenta6Russell: "130599", coincidencia: 100, origenMapeo: "manual", actualizadoEn: "2026-07-24T12:00:00Z" },
      { id: 4, code: "130505", cuenta6Russell: "130501", coincidencia: 100, origenMapeo: "manual", actualizadoEn: "2026-07-20T12:00:00Z" },
    ]);

    expect(config.get("130505")?.std).toBe("130501");
  });

  it("entre automáticos equivalentes usa la edición más reciente", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "22050501", cuenta6Russell: "220501", coincidencia: 90, origenMapeo: "automatico", actualizadoEn: "2026-07-20T12:00:00Z" },
      { id: 2, code: "22050502", cuenta6Russell: "220599", coincidencia: 80, origenMapeo: "automatico", actualizadoEn: "2026-07-24T12:00:00Z" },
    ]);

    expect(config.get("220505")?.std).toBe("220599");
  });

  // Caso reportado por operación: la IA clasificaba `21052001 FIDUCIA` (pasivo) en
  // `124505` (activo). La corrección de UNA cuenta debe sobrevivir a la siguiente
  // carga SIN arrastrar al resto del grupo. El fixture usa un grupo homologado
  // DENTRO de su clase porque una regla automática que cruza de clase ya no
  // gobierna a las hermanas (ver el describe de más abajo): lo que aquí se prueba
  // es la granularidad de la excepción, no la clase.
  it("memoriza la excepción por cuenta sin cambiar la regla del grupo", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "210520", cuenta6Russell: "210599", coincidencia: 90, origenMapeo: "automatico" },
      { id: 2, code: "21052001", cuenta6Russell: "210505", coincidencia: 100, origenMapeo: "manual_cuenta" },
      { id: 3, code: "21052002", cuenta6Russell: "210599", coincidencia: 90, origenMapeo: "automatico" },
    ]);

    expect(config.get("210520")?.std).toBe("210599");
    expect(resolverMapeoCliente(config, "21052001")?.std).toBe("210505");
    expect(resolverMapeoCliente(config, "21052002")?.std).toBe("210599");
    // Una cuenta nueva del grupo hereda la regla del grupo, no la excepción.
    expect(resolverMapeoCliente(config, "21052099")?.std).toBe("210599");
  });

  it("la excepción por cuenta no gana la elección del grupo aunque sea manual", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "51051801", cuenta6Russell: "510595", coincidencia: 100, origenMapeo: "manual_cuenta", actualizadoEn: "2026-08-05T12:00:00Z" },
      { id: 2, code: "510518", cuenta6Russell: "510505", coincidencia: 85, origenMapeo: "automatico", actualizadoEn: "2026-07-01T12:00:00Z" },
    ]);

    expect(config.get("510518")?.std).toBe("510505");
    expect(resolverMapeoCliente(config, "51051801")?.std).toBe("510595");
  });

  it("una regla de grupo posterior manda sobre la cuenta sin excepción propia", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "510518", cuenta6Russell: "510595", coincidencia: 100, origenMapeo: "manual" },
      { id: 2, code: "51051801", cuenta6Russell: "510595", coincidencia: 100, origenMapeo: "manual" },
    ]);

    expect(resolverMapeoCliente(config, "51051801")?.std).toBe("510595");
    expect(resolverMapeoCliente(config, "51051802")?.std).toBe("510595");
  });

  it("una auxiliar automática distinta de su grupo conserva la suya y no mueve a las demás", () => {
    const filas: FilaMapeoCliente[] = [
      { id: 1, code: "413538", cuenta6Russell: "410505", coincidencia: 90, origenMapeo: "automatico" },
      { id: 2, code: "41353803", cuenta6Russell: "410530", coincidencia: 80, origenMapeo: "automatico" },
      { id: 3, code: "41353805", cuenta6Russell: "410505", coincidencia: 90, origenMapeo: "automatico" },
    ];
    for (const orden of [filas, [...filas].reverse()]) {
      const config = construirConfigMapeoCliente(orden);
      expect(resolverMapeoCliente(config, "41353803")).toEqual({ std: "410530", coincidencia: 80 });
      expect(resolverMapeoCliente(config, "41353805")?.std).toBe("410505");
      expect(resolverMapeoCliente(config, "41353899")?.std).toBe("410505");
      // Las que siguen a su grupo no ocupan una clave propia.
      expect([...config.keys()].sort()).toEqual(["413538", "41353803"]);
    }
  });

  it("resolverMapeoCliente tolera memoria vacía", () => {
    expect(resolverMapeoCliente(undefined, "11050501")).toBeUndefined();
    expect(resolverMapeoCliente(new Map(), "11050501")).toBeUndefined();
  });
});

// La memoria manda sobre TODA la cascada, así que un error de la IA guardado
// como `automatico` se volvía permanente: nunca se revisaba de nuevo y se
// reaplicaba período tras período. Caso reportado por operación (QUIFARMA):
// `140598 TRASLADOS`, inventarios, memorizada contra `799505` (cierre de costos).
describe("reglas automáticas que cruzan de clase contable", () => {
  it("no gobiernan el grupo: la cuenta vuelve a la cascada", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "140598", cuenta6Russell: "799505", coincidencia: 70, origenMapeo: "automatico" },
      { id: 2, code: "14059805", cuenta6Russell: "799505", coincidencia: 70, origenMapeo: "automatico" },
    ]);

    expect(config.size).toBe(0);
    expect(resolverMapeoCliente(config, "14059805")).toBeUndefined();
  });

  it("no desplazan a la regla válida del mismo grupo", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "14059805", cuenta6Russell: "799505", coincidencia: 95, origenMapeo: "automatico", actualizadoEn: "2026-08-18T12:00:00Z" },
      { id: 2, code: "14059810", cuenta6Russell: "140505", coincidencia: 80, origenMapeo: "automatico", actualizadoEn: "2026-07-01T12:00:00Z" },
    ]);

    expect(resolverMapeoCliente(config, "14059805")?.std).toBe("140505");
  });

  it("respeta el cruce de clase decidido a mano, en el grupo y en la excepción", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "140598", cuenta6Russell: "799505", coincidencia: 100, origenMapeo: "manual" },
      { id: 2, code: "21052001", cuenta6Russell: "124505", coincidencia: 100, origenMapeo: "manual_cuenta" },
    ]);

    expect(resolverMapeoCliente(config, "14059805")?.std).toBe("799505");
    expect(resolverMapeoCliente(config, "21052001")?.std).toBe("124505");
  });
});

describe("marcador «Pendiente por Asignar»", () => {
  it("esPendiente solo reconoce el origen exacto", () => {
    expect(esPendiente(ORIGEN_PENDIENTE)).toBe(true);
    expect(esPendiente("pendiente")).toBe(true);
    expect(esPendiente("automatico")).toBe(false);
    expect(esPendiente("manual")).toBe(false);
    expect(esPendiente(null)).toBe(false);
    expect(esPendiente(undefined)).toBe(false);
  });

  it("esMapeoManual NO cuenta el pendiente como manual (son cosas distintas)", () => {
    expect(esMapeoManual(ORIGEN_PENDIENTE)).toBe(false);
  });

  it("esProtegidoDeAutomatico cubre manual, manual_cuenta y pendiente", () => {
    expect(esProtegidoDeAutomatico("manual")).toBe(true);
    expect(esProtegidoDeAutomatico("manual_cuenta")).toBe(true);
    expect(esProtegidoDeAutomatico(ORIGEN_PENDIENTE)).toBe(true);
    expect(esProtegidoDeAutomatico("automatico")).toBe(false);
    expect(esProtegidoDeAutomatico(null)).toBe(false);
  });

  it("una fila pendiente (std=null) NO entra al mapa de config: la cascada no la ve como mapeada", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "510506", cuenta6Russell: null, coincidencia: null, origenMapeo: ORIGEN_PENDIENTE },
      { id: 2, code: "51050601", cuenta6Russell: null, coincidencia: null, origenMapeo: ORIGEN_PENDIENTE },
    ]);

    expect(config.size).toBe(0);
    expect(resolverMapeoCliente(config, "51050601")).toBeUndefined();
  });

  it("esPendienteCodigo resuelve por código exacto o por su grupo de 6 dígitos", () => {
    const pendientes = new Set(["510506", "22050599"]);

    // Grupo marcado pendiente: cualquier imputable del grupo, incluida una
    // cuenta NUEVA que no tenía fila propia todavía, hereda el marcador.
    expect(esPendienteCodigo(pendientes, "510506")).toBe(true);
    expect(esPendienteCodigo(pendientes, "51050601")).toBe(true);
    expect(esPendienteCodigo(pendientes, "51050699")).toBe(true);

    // Excepción de una sola cuenta: no afecta a sus hermanas del grupo.
    expect(esPendienteCodigo(pendientes, "22050599")).toBe(true);
    expect(esPendienteCodigo(pendientes, "22050501")).toBe(false);

    expect(esPendienteCodigo(pendientes, "999999")).toBe(false);
    expect(esPendienteCodigo(undefined, "510506")).toBe(false);
    expect(esPendienteCodigo(new Set(), "510506")).toBe(false);
  });
});

describe("elegirReglaGrupo", () => {
  it("elige la misma fila que gobierna en construirConfigMapeoCliente", () => {
    const filas: FilaMapeoCliente[] = [
      { id: 1, code: "110505", cuenta6Russell: "110501", coincidencia: 100, origenMapeo: "automatico" },
      { id: 2, code: "11050501", cuenta6Russell: "110599", coincidencia: 100, origenMapeo: "manual" },
      { id: 3, code: "11050502", cuenta6Russell: "110595", coincidencia: 100, origenMapeo: "manual_cuenta" },
    ];
    const elegida = elegirReglaGrupo(filas, "110505");
    expect(elegida?.id).toBe(2);
    expect(elegida?.cuenta6Russell).toBe(construirConfigMapeoCliente(filas).get("110505")?.std);
    // Mismo resultado sin depender del orden de entrada.
    expect(elegirReglaGrupo([...filas].reverse(), "110505")?.id).toBe(2);
  });

  it("descarta excepciones, automáticas que cruzan de clase, códigos cortos y otros grupos", () => {
    const filas: FilaMapeoCliente[] = [
      { id: 1, code: "4160", cuenta6Russell: "410530", coincidencia: 100, origenMapeo: "manual" },
      { id: 2, code: "416005", cuenta6Russell: "616005", coincidencia: 90, origenMapeo: "automatico" },
      { id: 3, code: "41600501", cuenta6Russell: "410530", coincidencia: 100, origenMapeo: "manual_cuenta" },
      { id: 4, code: "416010", cuenta6Russell: "410510", coincidencia: 100, origenMapeo: "manual" },
    ];
    expect(elegirReglaGrupo(filas, "416005")).toBeUndefined();
  });

  it("una manual que cruza de clase sí gobierna: es una decisión humana", () => {
    const filas: FilaMapeoCliente[] = [
      { id: 1, code: "616560", cuenta6Russell: "151605", coincidencia: 100, origenMapeo: "manual" },
    ];
    expect(elegirReglaGrupo(filas, "616560")?.id).toBe(1);
  });
});

describe("esCodigoCuentaCliente", () => {
  it("acepta solo códigos numéricos: los pies de archivo sin código no son cuentas", () => {
    expect(esCodigoCuentaCliente("110505")).toBe(true);
    expect(esCodigoCuentaCliente("4160050115")).toBe(true);
    expect(esCodigoCuentaCliente("")).toBe(false);
    expect(esCodigoCuentaCliente("Totales")).toBe(false);
    expect(esCodigoCuentaCliente("Procesado en: Mayo 06 2026 16:03")).toBe(false);
    expect(esCodigoCuentaCliente("1105-05")).toBe(false);
  });
});

describe("reglas de nivel («Todas las cuentas que empiezan por…»)", () => {
  const nivel = (code: string, std: string): FilaMapeoCliente => ({ code, cuenta6Russell: std, coincidencia: 100, origenMapeo: ORIGEN_MANUAL_NIVEL });

  it("una regla de 2 dígitos cubre cuentas de grupos que la memoria nunca vio", () => {
    const config = construirConfigMapeoCliente([nivel("74", "740505")]);
    expect(config.get(claveReglaNivel("74"))?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "74059905")?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "740599")?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "7305")?.std).toBeUndefined();
  });

  it("desplaza a la memoria automática que cubre (grupos y cuentas cortas)", () => {
    const config = construirConfigMapeoCliente([
      nivel("74", "740505"),
      { code: "74053305", cuenta6Russell: "720530", coincidencia: 90, origenMapeo: "automatico" },
      { code: "7406", cuenta6Russell: "730595", coincidencia: 80, origenMapeo: "automatico" },
      { code: "72053005", cuenta6Russell: "720530", coincidencia: 90, origenMapeo: "automatico" },
    ]);
    expect(resolverMapeoCliente(config, "74053305")?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "7406")?.std).toBe("740505");
    // Fuera del prefijo, lo automático sigue mandando.
    expect(resolverMapeoCliente(config, "72053005")?.std).toBe("720530");
  });

  it("también desplaza a la auxiliar automática que difiere de su grupo", () => {
    const config = construirConfigMapeoCliente([
      { id: 1, code: "7405", cuenta6Russell: "740505", coincidencia: 100, origenMapeo: ORIGEN_MANUAL_NIVEL },
      { id: 2, code: "740548", cuenta6Russell: "740548", coincidencia: 90, origenMapeo: "automatico" },
      { id: 3, code: "74054801", cuenta6Russell: "740595", coincidencia: 80, origenMapeo: "automatico" },
    ]);
    expect(resolverMapeoCliente(config, "74054801")?.std).toBe("740505");
  });

  it("lo manual más específico le gana: grupo de 6, excepción de cuenta y regla de 4 bajo una de 2", () => {
    const config = construirConfigMapeoCliente([
      nivel("74", "740505"),
      nivel("7410", "730595"),
      { code: "740530", cuenta6Russell: "720530", coincidencia: 100, origenMapeo: "manual" },
      { code: "74053905", cuenta6Russell: "720539", coincidencia: 100, origenMapeo: "manual_cuenta" },
    ]);
    expect(resolverMapeoCliente(config, "74053005")?.std).toBe("720530");
    expect(resolverMapeoCliente(config, "74053905")?.std).toBe("720539");
    expect(resolverMapeoCliente(config, "74053910")?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "74100505")?.std).toBe("730595");
  });

  it("una fila de 4 dígitos con otro origen sigue siendo solo esa cuenta", () => {
    const config = construirConfigMapeoCliente([{ code: "7405", cuenta6Russell: "740505", coincidencia: 100, origenMapeo: "manual" }]);
    expect(resolverMapeoCliente(config, "7405")?.std).toBe("740505");
    expect(resolverMapeoCliente(config, "74050505")).toBeUndefined();
  });

  it("solo admite prefijos de 2 o 4 dígitos y cuenta como manual", () => {
    expect(["74", "7405", "740", "740505", "7a"].map(esPrefijoReglaNivel)).toEqual([true, true, false, false, false]);
    expect(esMapeoManual(ORIGEN_MANUAL_NIVEL)).toBe(true);
    expect(esProtegidoDeAutomatico(ORIGEN_MANUAL_NIVEL)).toBe(true);
    expect(esReglaNivel(ORIGEN_MANUAL_NIVEL)).toBe(true);
    expect(esReglaNivel("manual")).toBe(false);
  });
});
