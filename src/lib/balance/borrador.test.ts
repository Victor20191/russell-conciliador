import { describe, it, expect } from "vitest";
import { compararTotalesAgrupacion, construirArbolBorrador, construirIndiceReubicacion, construirResumenReubicacion, contarNodos, aplanarArbolFiltrado, destinosReubicacion, esDestinoSugerido, localizarNodoBorrador, normalizarBusquedaCuenta, procedenciaReubicacionFila, reclasificarHuerfanas, marcarNoContables, corregirCodigosPlaceholder, contextoTabulador, puedeUbicar, sugerirMovimientosAgrupadora, validarReubicacionesBorrador, detectarManipulacionesRiesgosas, transferirSubtotalesDelPie, type FilaBorrador } from "./borrador";
import { construirVistaBorrador } from "./borrador-vm";
import { reclasificarNoImputables } from "./extraccion/transformar";

function fila(filaNum: number, codigo: string, nombre: string, saldoFinal: number, tipo: FilaBorrador["tipoFila"]): FilaBorrador {
  return { filaNum, codigo, codigoCrudo: codigo, nombre, nivel: codigo.length || null, tipoFila: tipo, saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal };
}

describe("construirArbolBorrador", () => {
  it("anida por prefijo de código en orden de archivo", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1", "ACTIVO", 300, "agrupadora"),
      fila(2, "11", "DISPONIBLE", 300, "agrupadora"),
      fila(3, "1105", "CAJA", 300, "agrupadora"),
      fila(4, "110505", "CAJA GENERAL", 200, "movimiento"),
      fila(5, "110510", "CAJA MENOR", 100, "movimiento"),
    ]);
    expect(arbol).toHaveLength(1); // una raíz "1"
    expect(arbol[0].codigo).toBe("1");
    expect(arbol[0].hijos[0].codigo).toBe("11");
    expect(arbol[0].hijos[0].hijos[0].hijos.map((h) => h.codigo)).toEqual(["110505", "110510"]);
    expect(contarNodos(arbol)).toBe(5);
  });

  it("una fila NO numérica intercalada («<none>») no vacía la pila ni detacha las hijas", () => {
    const filas: FilaBorrador[] = [
      fila(1, "52", "OPERACIONALES", 0, "agrupadora"),
      fila(2, "5220", "ARRENDAMIENTOS", 100, "agrupadora"),
      { ...fila(3, "", "<none>", 0, "total"), codigoCrudo: "<none>" }, // ruido: código vacío
      fila(4, "522003", "RENTING", 60, "agrupadora"),
      fila(5, "52200301", "RENTING", 60, "movimiento"),
      fila(6, "522010", "CONSTRUCCIONES", 40, "agrupadora"),
    ];
    const arbol = construirArbolBorrador(filas);
    // 5220 NO se detacha: conserva sus hijas por prefijo. El «<none>» queda como RAÍZ
    // (ruido), sin colgarse de 5220 ni de nadie; la agrupadora en curso sigue abierta.
    const n52 = arbol.find((n) => n.codigo === "52")!;
    const n5220 = n52.hijos.find((h) => h.codigo === "5220")!;
    expect(n5220.hijos.map((h) => h.codigo)).toEqual(["522003", "522010"]);
    const none = arbol.find((n) => n.codigoCrudo === "<none>");
    expect(none?.tipoFila).toBe("total"); // raíz, no cuelga de ninguna cuenta
    // Como 5220 conserva hijas, `reclasificarHuerfanas` NO la degrada a movimiento.
    reclasificarHuerfanas(filas);
    expect(filas.find((f) => f.codigo === "5220")!.tipoFila).toBe("agrupadora");
  });

  it("código repetido: el encabezado agrupa; su línea de movimiento y su detalle cuelgan debajo", () => {
    const arbol = construirArbolBorrador([
      fila(1, "11", "EFECTIVO Y EQ", 0, "agrupadora"),
      fila(2, "1105", "EFECTIVO", 0, "agrupadora"), // encabezado
      fila(3, "1105", "CAJA GENERAL", 0, "agrupadora"), // código repetido → movimiento
      fila(4, "110505", "BASE", 0, "movimiento"),
    ]);
    const efectivo = arbol[0].hijos[0];
    expect(efectivo.codigo).toBe("1105");
    expect(efectivo.tipoFila).toBe("agrupadora");
    expect(efectivo.hijos.map((h) => h.nombre)).toEqual(["CAJA GENERAL", "BASE"]); // ambos bajo el encabezado
    expect(efectivo.hijos.find((h) => h.nombre === "CAJA GENERAL")?.tipoFila).toBe("movimiento");
  });

  it("código repetido: el encabezado cuadra con su línea de movimiento + detalle, sin doble conteo en el padre", () => {
    const arbol = construirArbolBorrador([
      fila(1, "11", "EFECTIVO Y EQ", 300, "agrupadora"),
      fila(2, "1105", "EFECTIVO", 300, "agrupadora"), // = CAJA GENERAL 100 + BASE 200
      fila(3, "1105", "CAJA GENERAL", 100, "agrupadora"), // → movimiento
      fila(4, "110505", "BASE", 200, "movimiento"),
    ]);
    expect(arbol[0].hijos[0].descuadre).toBe(0); // EFECTIVO: 100 + 200 = 300
    expect(arbol[0].descuadre).toBe(0); // 11 = EFECTIVO(300), sin doble contar CAJA GENERAL
  });

  it("multi-sucursal: dos '1 ACTIVO' → dos raíces con su propio subárbol", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1", "ACTIVO ITAGUI", 100, "agrupadora"),
      fila(2, "1105", "CAJA", 100, "movimiento"),
      fila(3, "1", "ACTIVO PEREIRA", 50, "agrupadora"),
      fila(4, "1105", "CAJA", 50, "movimiento"),
    ]);
    expect(arbol).toHaveLength(2);
    expect(arbol[0].nombre).toBe("ACTIVO ITAGUI");
    expect(arbol[1].nombre).toBe("ACTIVO PEREIRA");
    expect(arbol[1].hijos).toHaveLength(1);
  });

  it("localiza el descuadre por nodo: total ≠ suma de hijos", () => {
    const arbol = construirArbolBorrador([
      fila(1, "11", "DISPONIBLE", 1000, "agrupadora"), // total del archivo 1000…
      fila(2, "110505", "CAJA", 600, "movimiento"),
      fila(3, "110510", "BANCOS", 300, "movimiento"), // …pero hijos suman 900 → Δ 100
    ]);
    expect(arbol[0].descuadre).toBe(100);
  });

  it("silencia gemelos: detalle mal ubicado por código pero que suma bien", () => {
    // El ERP puso el detalle real (14101000, mismo nombre) como HERMANO del subtotal
    // 141000 en vez de como hijo (su código no anida por prefijo). Al sumar cuadra.
    const arbol = construirArbolBorrador([
      fila(1, "1410", "PRODUCTOS EN PROCESO", 100, "agrupadora"),
      fila(2, "141000", "PRODUCTO AGUA", 100, "agrupadora"), // subtotal 100…
      fila(3, "14100001", "MATERIAS AGUA", 0, "movimiento"), // …hijos por prefijo = 0
      fila(4, "14101000", "PRODUCTO AGUA", 100, "movimiento"), // detalle real (hermano por código)
    ]);
    const c141000 = arbol[0].hijos.find((h) => h.codigo === "141000");
    expect(c141000?.descuadre).toBe(0); // subtotal silenciado (su gemelo explica el hueco)
    expect(arbol[0].descuadre).toBe(0); // 1410 tampoco: el gemelo no se cuenta doble
  });

  it("excluye del descuadre el subtotal de 6 díg duplicado de su detalle de 8 díg (MAQUILA)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1410", "PRODUCTOS EN PROCESO", 9531, "agrupadora"),
      fila(2, "141006", "PROD MAQUILA", 9531, "movimiento"), // subtotal 6 díg…
      fila(3, "14101004", "PROCESO ENVASADO MAQUILA", 9531, "movimiento"), // …detalle 8 díg idéntico
    ]);
    const dup = arbol[0].hijos.find((h) => h.codigo === "141006");
    expect(dup?.subtotalDuplicado).toBe(true);
    expect(arbol[0].descuadre).toBe(0); // 141006 excluido; 14101004 cubre el total
  });

  it("una cuenta de 6 díg sin movimiento que repite el saldo de una de 8 díg NO es duplicado si su grupo la necesita (110510 CAJAS MENORES)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1105", "CAJA GENERAL", 24238967, "agrupadora"),
      fila(2, "110505", "CAJA", 20738967, "agrupadora"),
      fila(3, "11050501", "INGRESOS POR DEPOSITAR", 17238967, "movimiento"),
      fila(4, "11050505", "CAJA BASE", 3500000, "movimiento"),
      fila(5, "110510", "CAJAS MENORES", 3500000, "movimiento"), // mismo saldo que CAJA BASE, por coincidencia
    ]);
    const cajasMenores = arbol[0].hijos.find((h) => h.codigo === "110510");
    expect(cajasMenores?.subtotalDuplicado).toBe(false);
    expect(arbol[0].descuadre).toBe(0); // 20.738.967 + 3.500.000 = 24.238.967
  });

  it("desacople: el movimiento cuelga de la agrupadora abierta por ORDEN, no por prefijo (139005 bajo 1305)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "13", "CXC", 233, "agrupadora"),
      fila(2, "1305", "CLIENTES", 233, "agrupadora"), // total = 100 (130505) + 133 (139005, desacoplada)
      fila(3, "130505", "CLIENTES NAL", 100, "movimiento"),
      fila(4, "139005", "DEUDAS DIFICIL COBRO", 133, "movimiento"), // código 1390 no anida bajo 1305…
    ]);
    const clientes = arbol[0].hijos.find((h) => h.codigo === "1305");
    // …pero por orden cuelga de 1305, así que 1305 cuadra (100 + 133 = 233).
    expect(clientes?.hijos.map((h) => h.codigo)).toEqual(["130505", "139005"]);
    expect(clientes?.descuadre).toBe(0);
  });

  it("una cuenta HERMANA ubicada por orden tras el detalle de otra sube al contenedor común (135531 no cuelga de 135515)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1355", "ANTICIPO IMPUESTOS", 138, "agrupadora"), // = 100 (135515) + 38 (135531)
      fila(2, "135515", "RETENCION EN LA FUENTE", 100, "agrupadora"),
      fila(3, "13551501", "VENTAS", 100, "movimiento"), // hija real de 135515
      fila(4, "135531", "DESCUENTO IVA", 38, "movimiento"), // 6 díg como 135515 → HERMANA, no hija
    ]);
    const g = arbol[0]; // 1355
    expect(g.hijos.map((h) => h.codigo)).toEqual(["135515", "135531"]); // 135531 sube a 1355
    expect(g.hijos.find((h) => h.codigo === "135515")?.hijos.map((h) => h.codigo)).toEqual(["13551501"]);
    expect(g.hijos.find((h) => h.codigo === "135515")?.descuadre).toBe(0); // 100 = 100, ya no le sobra
    expect(g.descuadre).toBe(0); // 138 = 100 + 38, ya no le falta
  });

  it("desacople MANUAL: una cuenta marcada `desacoplada` sube al ancestro ABIERTO por PREFIJO (139910 sale de 1305 a 13)", () => {
    const marca = (f: FilaBorrador): FilaBorrador => ({ ...f, desacoplada: true });
    const arbol = construirArbolBorrador([
      fila(1, "13", "CXC", 140, "agrupadora"), // = 100 (1305) + 40 (139910)
      fila(2, "1305", "CLIENTES", 100, "agrupadora"),
      fila(3, "130505", "CLIENTES NAL", 100, "movimiento"), // hija real de 1305
      marca(fila(4, "139910", "OTROS DEUDORES", 40, "movimiento")), // el ERP la puso tras 1305; 1399 no anida ahí
    ]);
    const cxc = arbol.find((n) => n.codigo === "13")!;
    const clientes = cxc.hijos.find((h) => h.codigo === "1305")!;
    expect(clientes.hijos.map((h) => h.codigo)).toEqual(["130505"]); // 139910 ya no cuelga de 1305
    expect(clientes.descuadre).toBe(0); // 100 = 100, ya no le sobra
    expect(cxc.hijos.map((h) => h.codigo)).toEqual(["1305", "139910"]); // subió a 13 (ancestro por prefijo)
    expect(cxc.descuadre).toBe(0); // 140 = 100 + 40
  });

  it("desacople sin ancestro por prefijo abierto en la pila → queda como raíz (fuera de la agrupadora ajena)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "13", "CXC", 100, "agrupadora"),
      fila(2, "1305", "CLIENTES", 100, "agrupadora"),
      fila(3, "130505", "CLIENTES NAL", 100, "movimiento"),
      { ...fila(4, "210505", "PROVEEDORES", 40, "movimiento"), desacoplada: true }, // ningún 2x abierto
    ]);
    const clientes = arbol.find((n) => n.codigo === "13")!.hijos.find((h) => h.codigo === "1305")!;
    expect(clientes.hijos.map((h) => h.codigo)).toEqual(["130505"]); // no la absorbe
    expect(clientes.descuadre).toBe(0);
    expect(arbol.some((n) => n.codigo === "210505")).toBe(true); // queda como raíz, ya no infla a 1305
  });

  it("totales al final (summary-below): el subtotal viene DESPUÉS del detalle y se anida por prefijo", () => {
    const mov = (fn: number, cod: string, nom: string, s: number): FilaBorrador => ({ filaNum: fn, codigo: cod, codigoCrudo: cod, nombre: nom, nivel: cod.length, tipoFila: "movimiento", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: s });
    const tot = (fn: number, cod: string, nom: string, s: number): FilaBorrador => ({ filaNum: fn, codigo: cod, codigoCrudo: `TOTAL ${cod}`, nombre: nom, nivel: cod.length, tipoFila: "agrupadora", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: s });
    const arbol = construirArbolBorrador([
      mov(1, "11050501", "CAJA GENERAL", 100),
      tot(2, "110505", "CAJA GENERAL", 100), // subtotal DESPUÉS del detalle
      mov(3, "11051002", "CAJA MENOR", 30),
      tot(4, "110510", "CAJAS MENORES", 30),
      tot(5, "1105", "CAJA", 130), // subtotal de grupo (110505 + 110510)
    ]);
    const g = arbol.find((n) => n.codigo === "1105");
    expect(g?.hijos.map((h) => h.codigo)).toEqual(["110505", "110510"]);
    expect(g?.hijos.find((h) => h.codigo === "110505")?.hijos.map((h) => h.codigo)).toEqual(["11050501"]);
    expect(g?.descuadre).toBe(0); // 100 + 30 = 130
  });

  it("respeta la anidación del cliente por NIVEL: una cuenta ubicada dentro de un grupo ajeno por código cuadra (531520 en 5305)", () => {
    const arbol = construirArbolBorrador([
      fila(1, "53", "GASTOS NO OPERACIONALES", 130, "agrupadora"),
      fila(2, "5305", "FINANCIEROS", 130, "agrupadora"), // = 100 (530505) + 30 (531520)
      fila(3, "530505", "GASTOS BANCARIOS", 100, "agrupadora"),
      fila(4, "530505005", "GASTOS BANCARIOS", 100, "movimiento"),
      fila(5, "531520", "IMPUESTOS ASUMIDOS", 30, "agrupadora"), // código 5315, pero el cliente lo anidó en 5305
      fila(6, "531520005", "IMPUESTOS ASUMIDOS", 30, "movimiento"),
    ]);
    const fin = arbol[0].hijos.find((h) => h.codigo === "5305");
    expect(fin?.hijos.map((h) => h.codigo)).toEqual(["530505", "531520"]); // 531520 NO salta a 53
    expect(fin?.descuadre).toBe(0); // 100 + 30 = 130
    expect(arbol[0].descuadre).toBe(0); // 53 = 5305(130)
  });

  it("marca un descuadre REAL: la agrupadora no cuadra con las filas que la siguen", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1410", "PRODUCTOS EN PROCESO", 100, "agrupadora"), // total 100…
      fila(2, "141001", "PROCESO X", 80, "movimiento"), // …pero solo la sigue 80
    ]);
    expect(arbol[0].descuadre).toBe(20); // 100 − 80, nada más lo explica
  });

  it("re-parentado MANUAL (padreManual): mueve la fila bajo la agrupadora elegida y ambas cuadran", () => {
    const filas: FilaBorrador[] = [
      fila(1, "11", "DISPONIBLE", 100, "agrupadora"),
      fila(2, "1105", "CAJA", 100, "agrupadora"),
      fila(3, "110510", "CAJA MENOR", 100, "agrupadora"), // = 70 (hijo) + 30 (re-parentado)
      fila(4, "11051003", "CALI", 70, "movimiento"),
      // Huérfano con guion: su código truncó a "1105" → auto anida bajo 1105, pero debe ir bajo 110510.
      { ...fila(5, "1105", "VISITA MEDICA", 30, "movimiento"), codigoCrudo: "1105-10-19", padreManual: 3 },
    ];
    const arbol = construirArbolBorrador(filas);
    const c1105 = arbol[0].hijos.find((h) => h.codigo === "1105")!;
    const c110510 = c1105.hijos.find((h) => h.codigo === "110510")!;
    expect(c110510.hijos.map((h) => h.filaNum)).toEqual([4, 5]); // la re-parentada (fila 5) quedó aquí
    expect(c110510.descuadre).toBe(0); // 100 = 70 + 30
    expect(c1105.hijos.some((h) => h.filaNum === 5)).toBe(false); // ya no cuelga de 1105
    expect(c1105.descuadre).toBe(0); // 100 = 110510(100)
  });

  it("no marca descuadre cuando el nodo cuadra con sus hijos", () => {
    const arbol = construirArbolBorrador([
      fila(1, "11", "DISPONIBLE", 900, "agrupadora"),
      fila(2, "110505", "CAJA", 600, "movimiento"),
      fila(3, "110510", "BANCOS", 300, "movimiento"),
    ]);
    expect(arbol[0].descuadre).toBe(0); // dentro de tolerancia
    expect(arbol[0].hijos[0].descuadre).toBeNull(); // las hojas no se validan
  });
});

describe("detectarManipulacionesRiesgosas", () => {
  it("detecta una cuenta de pasivo reubicada manualmente bajo activo", () => {
    const riesgo = detectarManipulacionesRiesgosas([
      fila(60, "13170103", "DESTINO EN ACTIVO", 0, "agrupadora"),
      { ...fila(737, "28059501", "CONSIGNACIONES SIN IDENTIFICAR", -302_477_965.9, "movimiento"), padreManual: 60 },
    ]);

    expect(riesgo).toEqual([
      expect.objectContaining({
        filaNum: 737,
        codigo: "28059501",
        monto: -302_477_965.9,
        claseOrigen: "2",
        claseDestino: "1",
        destino: expect.objectContaining({ filaNum: 60, codigo: "13170103" }),
      }),
    ]);
  });

  it("no alerta cuando origen y destino pertenecen a la misma clase", () => {
    expect(detectarManipulacionesRiesgosas([
      fila(10, "1305", "CLIENTES", 0, "agrupadora"),
      { ...fila(11, "13809501", "OTROS DEUDORES", 10, "movimiento"), padreManual: 10 },
    ])).toEqual([]);
  });

  it("trata las clases 6 y 7 como una misma familia de costos", () => {
    expect(detectarManipulacionesRiesgosas([
      fila(20, "7105", "COSTOS DE PRODUCCIÓN", 0, "agrupadora"),
      { ...fila(21, "61359501", "COSTO DE VENTAS", 10, "movimiento"), padreManual: 20 },
    ])).toEqual([]);
  });

  it("ignora una cuenta omitida aunque conserve el padre manual", () => {
    expect(detectarManipulacionesRiesgosas([
      fila(30, "1105", "CAJA", 0, "agrupadora"),
      { ...fila(31, "28059501", "CONSIGNACIONES", -10, "movimiento"), padreManual: 30, omitida: true },
    ])).toEqual([]);
  });
});

describe("omitida (excluir de cálculos, conservar en el crudo)", () => {
  it("una fila OMITIDA no cuenta en el descuadre de su agrupadora", () => {
    const arbol = construirArbolBorrador([
      fila(1, "11", "DISPONIBLE", 600, "agrupadora"),
      fila(2, "110505", "CAJA", 600, "movimiento"),
      { ...fila(3, "110599", "TOTAL RUIDO", 999, "movimiento"), omitida: true }, // omitida: no infla
    ]);
    // 11 = 600 (solo 110505); la omitida (999) no suma → descuadre 0 (antes: −999).
    expect(arbol[0].descuadre).toBe(0);
    // La fila omitida SIGUE en el árbol (se conserva para el comparativo línea a línea).
    expect(arbol[0].hijos.map((h) => h.codigo)).toEqual(["110505", "110599"]);
  });

  it("una cuenta RE-PARENTADA a mano bajo una fila omitida sostiene el saldo del abuelo", () => {
    const arbol = construirArbolBorrador([
      fila(1, "2205", "NACIONALES", -100, "agrupadora"),
      { ...fila(2, "220501", "PROVEEDORES", -100, "agrupadora"), omitida: true },
      { ...fila(3, "220505", "PROVEEDORES NACIONALES", -100, "movimiento"), padreManual: 2 },
    ]);
    // 2205 = -100 y su única rama contable (la nieta movida a mano) también: sin Δ.
    expect(arbol[0].descuadre).toBe(0);
    expect(arbol[0].hijos[0].hijos.map((h) => h.codigo)).toEqual(["220505"]);
  });

  it("lo que la fila omitida arrastró por ORDEN (sin moverlo a mano) no aporta al abuelo", () => {
    const arbol = construirArbolBorrador([
      fila(1, "13", "DEUDORES", 100, "agrupadora"),
      { ...fila(2, "1305", "CLIENTES", 500, "agrupadora"), codigoCrudo: "1305-05-05", omitida: true },
      fila(3, "13051005", "CLIENTES NACIONALES", 35, "movimiento"), // cae bajo la omitida por orden
    ]);
    expect(arbol[0].descuadre).toBe(100); // la rama tachada no sostiene nada
  });
});

describe("reclasificarNoImputables (pie/total sin código)", () => {
  it("una fila de PIE sin código (Total general) no se cuelga de la última agrupadora ni infla su Δ", () => {
    const filas: FilaBorrador[] = [
      fila(1, "739905", "CIERRE COSTO INDIRECTA", -324, "agrupadora"),
      fila(2, "73990501", "CIERRE COSTO INDIRECTA", -324, "movimiento"),
      { ...fila(3, "", "Total general", -665, "movimiento"), codigoCrudo: "Total general" },
    ];
    reclasificarNoImputables(filas); // pie sin código → total
    const arbol = construirArbolBorrador(filas);
    const cierre = arbol.find((n) => n.codigo === "739905")!;
    expect(cierre.hijos.map((h) => h.codigo)).toEqual(["73990501"]); // el gran total NO cuelga aquí
    expect(cierre.descuadre).toBe(0); // -324 = -324, sin Δ falso (antes: Δ 665)
    const total = arbol.find((n) => n.codigoCrudo === "Total general");
    expect(total?.tipoFila).toBe("total"); // queda como raíz, tipo total, no se cuenta
  });

  it("reclasifica solo los movimientos con código NO numérico; deja intactas las cuentas", () => {
    const filas: FilaBorrador[] = [
      fila(1, "110505", "CAJA", 100, "movimiento"),
      { ...fila(2, "", "Siesa Enterprise Net 1.25.0", 1, "movimiento"), codigoCrudo: "Siesa Enterprise Net 1.25.0" },
      fila(3, "11", "DISPONIBLE", 100, "agrupadora"),
    ];
    const cambiadas = reclasificarNoImputables(filas);
    expect(cambiadas.map((f) => f.nombre)).toEqual(["Siesa Enterprise Net 1.25.0"]);
    expect(filas.find((f) => f.codigo === "110505")?.tipoFila).toBe("movimiento"); // cuenta real intacta
    expect(filas.find((f) => f.codigo === "11")?.tipoFila).toBe("agrupadora"); // agrupadora intacta
  });
});

describe("reclasificarHuerfanas", () => {
  it("reclasifica a movimiento la agrupadora SIN hijos con saldo (el ERP la exportó sin desglose)", () => {
    const filas = [
      fila(1, "2", "PASIVO", 150, "agrupadora"),
      fila(2, "2205", "NACIONALES", 100, "agrupadora"), // sin subcuentas → huérfana
      fila(3, "2305", "COSTOS Y GASTOS", 50, "agrupadora"),
      fila(4, "230505", "HONORARIOS", 50, "movimiento"), // 2305 sí tiene hijo
    ];
    const cambiadas = reclasificarHuerfanas(filas);
    expect(cambiadas.map((f) => f.codigo)).toEqual(["2205"]);
    expect(filas.find((f) => f.codigo === "2205")?.tipoFila).toBe("movimiento");
    expect(filas.find((f) => f.codigo === "2305")?.tipoFila).toBe("agrupadora"); // tiene hijo → intacta
    expect(filas.find((f) => f.codigo === "2")?.tipoFila).toBe("agrupadora"); // clase → intacta
  });

  it("una cuenta cuyos únicos hijos están OMITIDOS se vuelve huérfana (imputable con su saldo)", () => {
    const filas: FilaBorrador[] = [
      fila(1, "11", "DISPONIBLE", 100, "agrupadora"),
      fila(2, "1105", "CAJA", 100, "agrupadora"), // su saldo (100) = el del tercero
      { ...fila(3, "901427659", "901427659", 100, "movimiento"), omitida: true }, // tercero excluido a mano
    ];
    const cambiadas = reclasificarHuerfanas(filas);
    expect(cambiadas.map((f) => f.codigo)).toContain("1105"); // 1105 recuperada como imputable
    expect(filas.find((f) => f.codigo === "1105")?.tipoFila).toBe("movimiento");
    expect(filas.find((f) => f.codigo === "11")?.tipoFila).toBe("agrupadora"); // 11 sigue agrupando a 1105
  });

  it("NO vuelve huérfano al abuelo cuando su hijo OMITIDO tiene descendencia contable", () => {
    // Caso ACEROS MAPA: `220501 PROVEEDORES` (encabezado repetido del ERP) se tacha y
    // `220505 PROVEEDORES NACIONALES` se re-parenta bajo ella. `2205` conserva su único
    // hijo omitido, pero la NIETA sí cuenta: si `2205` se volviera imputable, su saldo
    // se sumaría además del de la nieta (doble conteo por el valor de toda la rama).
    const filas: FilaBorrador[] = [
      fila(1, "22", "PROVEEDORES", -100, "agrupadora"),
      fila(2, "2205", "NACIONALES", -100, "agrupadora"),
      { ...fila(3, "220501", "PROVEEDORES", -100, "agrupadora"), omitida: true, tipoFilaForzado: "agrupadora" as const },
      { ...fila(4, "220505", "PROVEEDORES NACIONALES", -100, "movimiento"), padreManual: 3 },
    ];
    expect(reclasificarHuerfanas(filas, { preservarAgrupadorasForzadas: true })).toEqual([]);
    expect(filas.find((f) => f.codigo === "2205")?.tipoFila).toBe("agrupadora");
    expect(filas.find((f) => f.codigo === "22")?.tipoFila).toBe("agrupadora");
  });

  it("sí recupera la cuenta cuyo subárbol COMPLETO está omitido", () => {
    const filas: FilaBorrador[] = [
      fila(1, "22", "PROVEEDORES", -100, "agrupadora"),
      fila(2, "2205", "NACIONALES", -100, "agrupadora"),
      { ...fila(3, "220501", "PROVEEDORES", -100, "agrupadora"), omitida: true },
      { ...fila(4, "220505", "PROVEEDORES NACIONALES", -100, "movimiento"), padreManual: 3, omitida: true },
    ];
    expect(reclasificarHuerfanas(filas).map((f) => f.codigo)).toEqual(["2205"]);
  });

  it("NO reclasifica una agrupadora sin hijos con saldo 0 (no aporta nada)", () => {
    const filas = [
      fila(1, "1", "ACTIVO", 0, "agrupadora"),
      fila(2, "19", "OTROS ACTIVOS", 0, "agrupadora"), // vacía
    ];
    expect(reclasificarHuerfanas(filas)).toEqual([]);
    expect(filas.every((f) => f.tipoFila === "agrupadora")).toBe(true);
  });

  it("NO recupera un total/pie de código NO numérico (Totales Prueba se queda como total)", () => {
    const filas: FilaBorrador[] = [
      fila(1, "11", "DISPONIBLE", 100, "agrupadora"),
      fila(2, "110505", "CAJA", 100, "movimiento"),
      { ...fila(3, "", "Totales Prueba", 245, "total"), codigoCrudo: "" }, // sin hijos, con saldo, pero no numérico
    ];
    expect(reclasificarHuerfanas(filas)).toEqual([]); // no recupera nada
    expect(filas.find((f) => f.nombre === "Totales Prueba")?.tipoFila).toBe("total"); // sigue total, no cuenta
  });

  it("NO reclasifica una agrupadora con detalle desacoplado por orden (no la deja doble-contar)", () => {
    // 1305 no tiene hijos POR PREFIJO, pero por ORDEN cuelga 139005 → tiene hijo en el árbol.
    const filas = [
      fila(1, "13", "CXC", 233, "agrupadora"),
      fila(2, "1305", "CLIENTES", 233, "agrupadora"),
      fila(3, "139005", "DEUDAS", 233, "movimiento"),
    ];
    expect(reclasificarHuerfanas(filas)).toEqual([]);
    expect(filas.find((f) => f.codigo === "1305")?.tipoFila).toBe("agrupadora");
  });

  it("preserva una agrupadora vacía cuando fue fijada manualmente, sin cambiar el comportamiento automático", () => {
    const automatica = [{ ...fila(1, "73870202", "HONORARIOS", 46_052_892, "agrupadora"), tipoFilaForzado: "agrupadora" as const }];
    const manual = automatica.map((f) => ({ ...f }));

    expect(reclasificarHuerfanas(automatica).map((f) => f.filaNum)).toEqual([1]);
    expect(automatica[0].tipoFila).toBe("movimiento");
    expect(reclasificarHuerfanas(manual, { preservarAgrupadorasForzadas: true })).toEqual([]);
    expect(manual[0].tipoFila).toBe("agrupadora");
  });
});

describe("aplanarArbolFiltrado", () => {
  const arbol = construirArbolBorrador([
    fila(1, "2", "PASIVO", 50, "agrupadora"),
    fila(2, "2105", "OBLIGACIONES", 50, "movimiento"),
    fila(3, "1", "ACTIVO", 100, "agrupadora"),
    fila(4, "1105", "CAJA", 100, "movimiento"),
  ]);

  it("sin filtro devuelve TODOS los nodos en orden de despliegue", () => {
    expect(aplanarArbolFiltrado(arbol).map((x) => x.nodo.codigo)).toEqual(["2", "2105", "1", "1105"]);
  });

  it("con filtro deja solo la rama coincidente (ancestro + subárbol), por prefijo", () => {
    expect(aplanarArbolFiltrado(arbol, ["21"]).map((x) => x.nodo.codigo)).toEqual(["2", "2105"]);
  });

  it("conserva el ORDEN DEL ARCHIVO (summary-below): el detalle sale antes que su subtotal", () => {
    const mov = (fn: number, cod: string): FilaBorrador => ({ filaNum: fn, codigo: cod, codigoCrudo: cod, nombre: cod, nivel: cod.length, tipoFila: "movimiento", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 100 });
    const tot = (fn: number, cod: string): FilaBorrador => ({ filaNum: fn, codigo: cod, codigoCrudo: `TOTAL ${cod}`, nombre: cod, nivel: cod.length, tipoFila: "agrupadora", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 100 });
    const sb = construirArbolBorrador([mov(1, "11050501"), tot(2, "110505"), tot(3, "1105")]);
    // El árbol es 1105 > 110505 > 11050501, pero el export sale en orden de archivo.
    expect(aplanarArbolFiltrado(sb).map((x) => x.nodo.codigo)).toEqual(["11050501", "110505", "1105"]);
  });
});

describe("contextoTabulador + puedeUbicar (tabulador Ubicar)", () => {

  // Caso real: 5220 (movimiento) y varias 5220xx desanidadas como hermanas bajo 52.

  const filas: FilaBorrador[] = [

    fila(1, "52", "OPERACIONALES", 0, "agrupadora"),

    fila(2, "5220", "ARRENDAMIENTOS", 100, "movimiento"), // quedó como movimiento

    fila(3, "522003", "RENTING", 60, "agrupadora"),

    fila(4, "522010", "CONSTRUCCIONES", 40, "agrupadora"),

    fila(5, "522015", "MAQUINARIA", 0, "agrupadora"),

  ];



  it("da los candidatos por prefijo (más profundo primero) y el padre", () => {

    // Con 5220 como movimiento, las 5220xx cuelgan de 52 (hermanas entre sí y de 5220).

    const ctx = contextoTabulador(construirArbolBorrador(filas));

    const c522003 = ctx.get(3)!;

    expect(c522003.candidatos.map((c) => c.codigo)).toEqual(["5220", "52"]); // profundo→superficial

    expect(c522003.padre).toBe(1); // cuelga de 52

  });



  it("puedeUbicar: true para las 5220xx mal ubicadas; false para una ya bien anidada", () => {

    const ctx = contextoTabulador(construirArbolBorrador(filas));

    expect(puedeUbicar(ctx.get(3))).toBe(true); // 522003: ancestro 5220 ≠ su padre 52

    // Cuenta bien ubicada: 11050501 bajo 110505 → su ancestro más profundo ES su padre.

    const bien = contextoTabulador(construirArbolBorrador([

      fila(10, "1105", "CAJA", 0, "agrupadora"),

      fila(11, "110505", "CAJA G", 0, "agrupadora"),

      fila(12, "11050501", "CAJA GENERAL", 0, "movimiento"),

    ]));

    expect(puedeUbicar(bien.get(12))).toBe(false);

  });

});

describe("reubicación global de cuentas", () => {
  const filas: FilaBorrador[] = [
    fila(1, "1", "ACTIVO", 100, "agrupadora"),
    fila(2, "11", "DISPONIBLE", 100, "agrupadora"),
    fila(3, "1105", "CAJA", 100, "agrupadora"),
    fila(4, "110505", "CAJA GENERAL", 100, "agrupadora"),
    fila(5, "11050501", "CAJA BOGOTÁ", 100, "movimiento"),
    fila(6, "2", "PASIVO", 100, "agrupadora"),
    fila(7, "21", "OBLIGACIONES", 100, "agrupadora"),
    fila(8, "2105", "BANCOS", 100, "agrupadora"),
    fila(9, "210505", "BANCO NACIONAL", 100, "movimiento"),
  ];

  it("indexa código/nombre sin tildes y ofrece agrupadoras de cualquier rama", () => {
    const indice = construirIndiceReubicacion(construirArbolBorrador(filas.map((f) => ({ ...f }))));
    const origen = indice.porFila.get(5)!;
    const destinos = destinosReubicacion(indice, 5);

    expect(origen.busqueda).toContain("caja bogota");
    expect(normalizarBusquedaCuenta("  BOGOTÁ / Caja  ")).toBe("bogota caja");
    expect(destinos.map((d) => d.filaNum)).not.toContain(origen.padre); // padre actual = operación sin efecto
    expect(destinos.some((d) => d.filaNum === 8)).toBe(true); // otra rama completa
    expect(destinos.every((d) => d.tipoFila === "agrupadora")).toBe(true);
    expect(esDestinoSugerido(origen, destinos[0])).toBe(true); // prefijo PUC primero
  });

  it("excluye la propia cuenta y todos sus descendientes como destinos", () => {
    const indice = construirIndiceReubicacion(construirArbolBorrador(filas.map((f) => ({ ...f }))));
    const destinos = destinosReubicacion(indice, 3).map((d) => d.filaNum);
    expect(destinos).not.toContain(3);
    expect(destinos).not.toContain(4);
    expect(destinos).not.toContain(5);
    expect(destinos).toContain(7);
  });

  it("acepta mover una subrama bajo otra agrupadora y conserva sus hijos", () => {
    const resultado = validarReubicacionesBorrador(filas.map((f) => ({ ...f })), { "3": 7 });
    expect(resultado).toEqual({ ok: true });

    const movidas = filas.map((f) => ({ ...f, padreManual: f.filaNum === 3 ? 7 : f.padreManual }));
    const arbol = construirArbolBorrador(movidas);
    const obligaciones = arbol.find((n) => n.filaNum === 6)!.hijos.find((n) => n.filaNum === 7)!;
    const caja = obligaciones.hijos.find((n) => n.filaNum === 3)!;
    expect(caja.hijos.map((n) => n.filaNum)).toEqual([4]);
    expect(caja.hijos[0].hijos.map((n) => n.filaNum)).toEqual([5]);
  });

  it("rechaza destino movimiento, autorreferencia y ciclos", () => {
    expect(validarReubicacionesBorrador(filas.map((f) => ({ ...f })), { "5": 9 })).toMatchObject({ ok: false });
    expect(validarReubicacionesBorrador(filas.map((f) => ({ ...f })), { "3": 3 })).toMatchObject({ ok: false });
    expect(validarReubicacionesBorrador(filas.map((f) => ({ ...f })), { "3": 4 })).toMatchObject({ ok: false });
  });

  it("admite fijar una cuenta bajo la agrupadora donde ya está (no aborta el guardado)", () => {
    expect(validarReubicacionesBorrador(filas.map((f) => ({ ...f })), { "5": 4 })).toEqual({ ok: true });
  });

  it("guarda «Convertir en agrupadora» con su auxiliar de código ajeno debajo (FYCO 723505)", () => {
    // La subcuenta 723505 trae como único detalle un auxiliar mal numerado (723520010).
    // «Convertir en agrupadora» manda el tipo forzado Y el padre de la hija; con el tipo
    // ya aplicado, el auxiliar cuelga solo de 723505 por orden: el padre es redundante,
    // pero no debe impedir guardar los demás cambios del lote.
    const servicios: FilaBorrador[] = [
      fila(1, "7235", "SERVICIOS", 138_469_031, "agrupadora"),
      { ...fila(2, "723505", "ASEO Y VIGILANCIA", 22_500_000, "agrupadora"), tipoFilaForzado: "agrupadora" },
      fila(3, "723520010", "GASTOS DE IMPLEMENTACION", 22_500_000, "movimiento"),
      fila(4, "723520", "PROCESAMIENTO ELECTRONICO DE DATOS", 115_969_031, "agrupadora"),
      fila(5, "723520008", "MANTENIMIENTO DE SERVIDORES", 115_969_031, "movimiento"),
    ];
    expect(validarReubicacionesBorrador(servicios.map((f) => ({ ...f })), { "3": 2 })).toEqual({ ok: true });

    const arbol = construirArbolBorrador(servicios.map((f) => ({ ...f, padreManual: f.filaNum === 3 ? 2 : undefined })));
    const aseo = arbol[0].hijos.find((n) => n.filaNum === 2)!;
    expect(aseo.hijos.map((n) => n.filaNum)).toEqual([3]);
    expect(arbol[0].descuadre).toBe(0); // 7235 ya no suma el auxiliar dos veces
  });

  it("permite restaurar el padre automático de una cuenta reubicada", () => {
    const movidas = filas.map((f) => ({ ...f, padreManual: f.filaNum === 3 ? 7 : f.padreManual }));
    expect(validarReubicacionesBorrador(movidas, { "3": null })).toEqual({ ok: true });
  });

  it("sugiere movimientos hermanos de igual nivel que explican los cuatro valores de HONORARIOS", () => {
    const cuenta = (filaNum: number, codigo: string, nombre: string, si: number, db: number, cr: number, sf: number, tipo: FilaBorrador["tipoFila"]): FilaBorrador => ({
      filaNum, codigo, codigoCrudo: codigo, nombre, nivel: codigo.length, tipoFila: tipo,
      saldoInicial: si, debitos: db, creditos: cr, saldoFinal: sf,
    });
    const caso = [
      cuenta(1, "738702", "GENERALES", 0, 0, 0, 0, "agrupadora"),
      cuenta(2, "73870202", "HONORARIOS", 37_143_394, 8_909_498, 0, 46_052_892, "movimiento"),
      cuenta(3, "61651001", "SERVICIOS MÉDICOS VETERINARIOS", 33_086_000, 7_328_240, 0, 40_414_240, "movimiento"),
      cuenta(4, "61651002", "IVA SERVICIOS VETERINARIOS", 60_610, 29_260, 0, 89_870, "movimiento"),
      cuenta(5, "61651003", "ASESORÍA EN SISTEMAS", 262_390, 0, 0, 262_390, "movimiento"),
      cuenta(6, "61652001", "AYUDAS DIAGNOSTICAS (CV)", 3_307_614, 1_304_200, 0, 4_611_814, "movimiento"),
      cuenta(7, "61652002", "IVA AYUDAS DIAGNOSTICAS", 426_780, 247_798, 0, 674_578, "movimiento"),
      cuenta(8, "73870204", "SERVICIOS", 78_610_830, 24_514_972, 0, 103_125_802, "movimiento"),
    ];
    const indice = construirIndiceReubicacion(construirArbolBorrador(caso));
    const sugeridas = sugerirMovimientosAgrupadora(indice, 2);
    const origen = indice.porFila.get(2)!;
    const seleccion = sugeridas.map((id) => indice.porFila.get(id)!);

    expect(sugeridas).toEqual([3, 4, 5, 6, 7]);
    expect(compararTotalesAgrupacion(origen, seleccion)).toMatchObject({
      coincide: true,
      diferencias: { saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 0 },
    });
  });

  it("la comparación informa el descuadre pero no produce una validación bloqueante", () => {
    const origen = construirIndiceReubicacion(construirArbolBorrador([fila(1, "110505", "CAJA", 100, "movimiento")])).porFila.get(1)!;
    const resultado = compararTotalesAgrupacion(origen, []);
    expect(resultado.coincide).toBe(false);
    expect(resultado.diferencias.saldoFinal).toBe(100);
  });
});

describe("marcarNoContables (ocultar totales / no-cuentas)", () => {

  it("marca omitida las filas 'total'; respeta el tri-estado y no toca las cuentas", () => {

    const filas: FilaBorrador[] = [
      fila(1, "110505", "CAJA", 100, "movimiento"), // cuenta real (código numérico)
      { ...fila(2, "", "Total general", 0, "total"), codigoCrudo: "Total general" },
      { ...fila(3, "", "<none>", 0, "total"), codigoCrudo: "<none>", omitida: false }, // rescatada a mano
      // Pie del ERP que se coló como AGRUPADORA (empieza por letra) → igual se tacha.
      { ...fila(4, "", "Procesado en: Abril 15 2026", 0, "agrupadora"), codigoCrudo: "Procesado en: Abril 15 2026" },
      // Cuenta con código ALFANUMÉRICO (empieza por dígito) → NO se toca.
      fila(5, "110A505", "CAJA ALFANUMÉRICA", 50, "movimiento"),
      // Cuentas de ORDEN (clase 8 y 9) → se tachan siempre (fuera de balance).
      fila(6, "8305", "DEUDORAS DE CONTROL", 0, "agrupadora"),
      fila(7, "930505", "ACREEDORAS", 0, "movimiento"),
    ];
    const n = marcarNoContables(filas);
    expect(n).toBe(4); // #2 (total), #4 (pie), #6 (clase 8), #7 (clase 9); la #3 ya fue rescatada
    expect(filas[1].omitida).toBe(true);
    expect(filas[3].omitida).toBe(true); // el pie que empieza por letra, aunque sea "agrupadora"
    expect(filas[5].omitida).toBe(true); // clase 8 (cuenta de orden)
    expect(filas[6].omitida).toBe(true); // clase 9 (cuenta de orden)
    expect(filas[2].omitida).toBe(false); // respeta el rescate (tri-estado)
    expect(filas[0].omitida).toBeUndefined(); // la cuenta contable (clase 1) no se toca
    expect(filas[4].omitida).toBeUndefined(); // la cuenta alfanumérica (110A505) NO se tacha
  });

  it("tacha los totales de sucursal «00X» (multi-sucursal) y no toca cuentas reales", () => {
    const filas: FilaBorrador[] = [
      { ...fila(1, "002", "MEDELLIN", 88_202_777_497, "movimiento"), codigoCrudo: "002 MEDELLIN" },
      { ...fila(2, "012", "CALI- CEDIS", -12_401_580_407, "movimiento"), codigoCrudo: "012 CALI- CEDIS" },
      fila(3, "11", "DISPONIBLE", 100, "agrupadora"), // grupo PUC real → NO se toca
      fila(4, "11100502", "BANCOLOMBIA", 100, "movimiento"), // cuenta real → NO se toca
      fila(5, "011005", "CAJA ZERO-PADDED", 50, "movimiento"), // 6 díg: NO es delimitador → NO se toca
    ];
    const n = marcarNoContables(filas);
    expect(n).toBe(2); // solo los dos «00X»
    expect(filas[0].omitida).toBe(true);
    expect(filas[1].omitida).toBe(true);
    expect(filas[2].omitida).toBeUndefined();
    expect(filas[3].omitida).toBeUndefined();
    expect(filas[4].omitida).toBeUndefined(); // 011005 (6 díg) no se confunde con sucursal
  });
});

describe("corregirCodigosPlaceholder (SIIGO: rollup de clase con código gigante)", () => {
  it("deriva la clase del primer hijo y no toca cuentas reales largas", () => {
    const filas: FilaBorrador[] = [
      fila(1, "800000000000000", "Otros Gastos", 100, "movimiento"), // placeholder 8×10^14
      fila(2, "53", "NO OPERACIONALES", 100, "agrupadora"),
      fila(3, "5305", "GASTOS BANCARIOS", 100, "agrupadora"),
      fila(4, "53052505", "DIFERENCIA EN CAMBIO", 100, "movimiento"),
      fila(5, "614505157005", "IVA COMPRAS", 50, "movimiento"), // cuenta real larga (12 díg) → NO se toca
    ];
    const n = corregirCodigosPlaceholder(filas);
    expect(n).toBe(1);
    expect(filas[0].codigo).toBe("5"); // clase derivada del hijo "53"
    expect(filas[0].nivel).toBe(1);
    expect(filas[0].tipoFila).toBe("agrupadora");
    expect(filas[0].nombre).toBe("Otros Gastos"); // conserva el nombre
    expect(filas[4].codigo).toBe("614505157005"); // cuenta real intacta (dígitos no-cero)
  });

  it("sin hijo numérico después, deja el placeholder igual (fallback)", () => {
    const filas: FilaBorrador[] = [fila(1, "800000000000000", "Otros Gastos", 100, "movimiento")];
    expect(corregirCodigosPlaceholder(filas)).toBe(0);
    expect(filas[0].codigo).toBe("800000000000000");
  });
});

describe("corregirCodigosPlaceholder + construirVistaBorrador", () => {
  it("el rollup queda como clase 5, anida su grupo/cuenta y NO se oculta", () => {
    const filas: FilaBorrador[] = [
      fila(1, "800000000000000", "Otros Gastos", 100, "movimiento"),
      fila(2, "53", "NO OPERACIONALES", 100, "agrupadora"),
      fila(3, "5305", "GASTOS BANCARIOS", 100, "agrupadora"),
      fila(4, "53052505", "DIFERENCIA EN CAMBIO", 100, "movimiento"),
    ];
    const vista = construirVistaBorrador(filas);
    expect(vista.clasesCorregidas).toBe(1);
    const c5 = vista.arbol.find((n) => n.codigo === "5");
    expect(c5?.nombre).toBe("Otros Gastos");
    expect(!!c5?.omitida).toBe(false); // ya no es clase 8 → no se tacha
    expect(c5?.hijos.some((h) => h.codigo === "53")).toBe(true); // 53 anida bajo 5
  });
});

describe("localizarNodoBorrador (ancestros de una fila en un árbol ya construido)", () => {
  it("devuelve el nodo y su ruta del más alto al padre directo", () => {
    const arbol = construirArbolBorrador([
      fila(1, "1", "ACTIVO", 100, "agrupadora"),
      fila(2, "11", "DISPONIBLE", 100, "agrupadora"),
      fila(3, "1105", "CAJA", 100, "agrupadora"),
      fila(4, "110505", "CAJA GENERAL", 100, "movimiento"),
    ]);
    const encontrado = localizarNodoBorrador(arbol, 4)!;
    expect(encontrado.nodo.codigo).toBe("110505");
    expect(encontrado.ruta.map((r) => r.codigo)).toEqual(["1", "11", "1105"]);
  });

  it("ruta vacía cuando la fila es una raíz", () => {
    const arbol = construirArbolBorrador([fila(1, "1", "ACTIVO", 100, "agrupadora")]);
    expect(localizarNodoBorrador(arbol, 1)!.ruta).toEqual([]);
  });

  it("null si la fila no aparece en ese árbol", () => {
    const arbol = construirArbolBorrador([fila(1, "1", "ACTIVO", 100, "agrupadora")]);
    expect(localizarNodoBorrador(arbol, 999)).toBeNull();
  });
});

describe("procedenciaReubicacionFila", () => {
  it("un override todavía en memoria es siempre «pendiente», sin importar el resto", () => {
    expect(procedenciaReubicacionFila(true, true, 5)).toEqual({ estado: "pendiente" });
    expect(procedenciaReubicacionFila(true, false, 0)).toEqual({ estado: "pendiente" });
  });

  it("«guardada» sin corrección automática si el lote no venía reubicado o el cliente no tiene correcciones", () => {
    expect(procedenciaReubicacionFila(false, false, 0)).toEqual({ estado: "guardada", posibleCorreccionAutomatica: false });
    expect(procedenciaReubicacionFila(false, true, 0)).toEqual({ estado: "guardada", posibleCorreccionAutomatica: false });
    expect(procedenciaReubicacionFila(false, false, 4)).toEqual({ estado: "guardada", posibleCorreccionAutomatica: false });
  });

  it("«guardada» con posible corrección automática solo si venía reubicada del servidor Y hay correcciones memorizadas", () => {
    expect(procedenciaReubicacionFila(false, true, 4)).toEqual({ estado: "guardada", posibleCorreccionAutomatica: true });
  });
});

describe("construirResumenReubicacion (modal del chip «↳ movida aquí»)", () => {
  const filasBase: FilaBorrador[] = [
    fila(1, "1", "ACTIVO", 100, "agrupadora"),
    fila(2, "11", "DISPONIBLE", 100, "agrupadora"),
    fila(3, "1105", "CAJA", 100, "agrupadora"),
    { ...fila(4, "110505", "CAJA GENERAL", 100, "movimiento"), padreManual: 7 }, // reubicada a mano
    fila(5, "2", "PASIVO", 100, "agrupadora"),
    fila(6, "21", "OBLIGACIONES", 100, "agrupadora"),
    fila(7, "2105", "BANCOS", 100, "agrupadora"),
  ];
  const arbolActual = construirArbolBorrador(filasBase.map((f) => ({ ...f })));
  const arbolOriginal = construirArbolBorrador(filasBase.map((f) => ({ ...f, padreManual: null })));

  it("compara la posición automática contra la vigente y arma la cadena completa", () => {
    const resumen = construirResumenReubicacion(4, arbolActual, arbolOriginal, false, true, 0)!;
    expect(resumen.cuenta.codigo).toBe("110505");
    expect(resumen.cuenta.nombre).toBe("CAJA GENERAL");
    expect(resumen.cuenta.saldoFinal).toBe(100);
    expect(resumen.rutaOriginal?.map((r) => r.codigo)).toEqual(["1", "11", "1105"]); // dónde estaba
    expect(resumen.rutaActual.map((r) => r.codigo)).toEqual(["2", "21", "2105"]); // dónde quedó
    expect(resumen.procedencia).toEqual({ estado: "guardada", posibleCorreccionAutomatica: false });
  });

  it("marca la procedencia como pendiente cuando el override es de esta sesión", () => {
    const resumen = construirResumenReubicacion(4, arbolActual, arbolOriginal, true, true, 3)!;
    expect(resumen.procedencia).toEqual({ estado: "pendiente" });
  });

  it("rutaOriginal es null si el árbol automático aún no se calculó (perezoso)", () => {
    const resumen = construirResumenReubicacion(4, arbolActual, null, false, true, 0)!;
    expect(resumen.rutaOriginal).toBeNull();
    expect(resumen.rutaActual.length).toBeGreaterThan(0);
  });

  it("null si la fila no existe en el árbol vigente", () => {
    expect(construirResumenReubicacion(999, arbolActual, arbolOriginal, false, false, 0)).toBeNull();
  });
});

// Layout de SUPER TECHOS: el grupo se ABRE con un encabezado que trae el código y cero, y
// se CIERRA con el subtotal rotulado en la columna de código, sin código propio.
const encabezado = (filaNum: number, codigo: string, nombre: string): FilaBorrador => ({
  filaNum, codigo, codigoCrudo: `${codigo} ${nombre}`, nombre, nivel: codigo.length,
  tipoFila: "agrupadora", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 0,
});
const pieTotal = (filaNum: number, nombre: string, saldoFinal: number, montos?: { ant: number; deb: number; cre: number }): FilaBorrador => ({
  filaNum, codigo: "", codigoCrudo: `TOTAL ${nombre}`, nombre: `TOTAL${nombre}`, nivel: null,
  tipoFila: "total", saldoInicial: montos?.ant ?? 0, debitos: montos?.deb ?? 0, creditos: montos?.cre ?? 0, saldoFinal,
});

describe("transferirSubtotalesDelPie", () => {
  it("lleva el subtotal del pie a la agrupadora que abrió el bloque, anidando", () => {
    const filas = [
      encabezado(1, "1105", "CAJA"),
      encabezado(2, "110505", "CAJA GENERAL"),
      fila(3, "11050501", "DETALLE", 400, "movimiento"),
      pieTotal(4, "CAJA GENERAL", 400),
      pieTotal(5, "CAJA", 400),
    ];
    expect(transferirSubtotalesDelPie(filas)).toBe(2);
    expect(filas[1].saldoFinal).toBe(400); // 110505 CAJA GENERAL
    expect(filas[0].saldoFinal).toBe(400); // 1105 CAJA
  });

  it("transfiere los CUATRO montos, no solo el saldo final", () => {
    const filas = [
      encabezado(1, "1105", "CAJA"),
      fila(2, "110505", "DETALLE", 400, "movimiento"),
      pieTotal(3, "CAJA", 400, { ant: 311, deb: 537, cre: 366 }),
    ];
    transferirSubtotalesDelPie(filas);
    expect(filas[0]).toMatchObject({ saldoInicial: 311, debitos: 537, creditos: 366, saldoFinal: 400 });
  });

  it("con nombres repetidos en bloques distintos, cada pie cierra SU bloque", () => {
    // «TOTAL GASTOS DE PERSONAL» sale cuatro veces en el archivo real: el nombre solo no
    // basta para emparejar, hace falta la pila.
    const filas = [
      encabezado(1, "5105", "GASTOS DE PERSONAL"),
      fila(2, "510506", "SUELDOS", 200, "movimiento"),
      pieTotal(3, "GASTOS DE PERSONAL", 200),
      encabezado(4, "7205", "GASTOS DE PERSONAL"),
      fila(5, "720506", "SUELDOS", 131, "movimiento"),
      pieTotal(6, "GASTOS DE PERSONAL", 131),
    ];
    expect(transferirSubtotalesDelPie(filas)).toBe(2);
    expect(filas[0].saldoFinal).toBe(200);
    expect(filas[3].saldoFinal).toBe(131);
  });

  it("un pie sin pareja no rompe ni ensucia otra agrupadora", () => {
    // «TOTAL DEBITOS Y CREDITOS» cierra el reporte, no un grupo.
    const filas = [
      encabezado(1, "1105", "CAJA"),
      fila(2, "110505", "DETALLE", 400, "movimiento"),
      pieTotal(3, "CAJA", 400),
      pieTotal(4, "DEBITOS Y CREDITOS", 0),
    ];
    expect(transferirSubtotalesDelPie(filas)).toBe(1);
    expect(filas[0].saldoFinal).toBe(400);
  });

  it("ignora el pie que SÍ conserva su código: ese layout lo resuelve summary-below", () => {
    const conCodigo: FilaBorrador = {
      filaNum: 3, codigo: "1105", codigoCrudo: "TOTAL 1105", nombre: "CAJA", nivel: 4,
      tipoFila: "agrupadora", saldoInicial: 0, debitos: 0, creditos: 0, saldoFinal: 400,
    };
    const filas = [encabezado(1, "1105", "CAJA"), fila(2, "110505", "DETALLE", 400, "movimiento"), conCodigo];
    expect(transferirSubtotalesDelPie(filas)).toBe(0);
  });

  it("el árbol completo deja las agrupadoras con su subtotal y sin Δ falso", () => {
    // Se necesitan ≥5 agrupadoras y ≥5 pies para que la detección se active.
    const filas: FilaBorrador[] = [];
    let n = 1;
    for (const [cod, nom, val] of [["1105", "CAJA", 100], ["1110", "BANCOS", 200], ["1120", "AHORROS", 300], ["1305", "CLIENTES", 400], ["1435", "MERCANCIAS", 500]] as const) {
      filas.push(encabezado(n++, cod, nom));
      filas.push(fila(n++, `${cod}05`, "DETALLE", val, "movimiento"));
      filas.push(pieTotal(n++, nom, val));
    }
    const arbol = construirArbolBorrador(filas);
    // Los pies siguen en el árbol como raíces sin código: `marcarNoContables` los oculta
    // más arriba, en `construirVistaBorrador`. Aquí interesan las agrupadoras con código.
    const agr = arbol.filter((x) => x.tipoFila !== "movimiento" && /^\d/.test(x.codigo));
    expect(agr.map((x) => x.saldoFinal)).toEqual([100, 200, 300, 400, 500]);
    expect(agr.every((x) => !x.descuadre)).toBe(true);
  });

  it("un layout normal (encabezado con su total) queda intacto", () => {
    const filas = [
      fila(1, "1105", "CAJA", 400, "agrupadora"),
      fila(2, "110505", "CAJA GENERAL", 400, "movimiento"),
    ];
    const antes = JSON.stringify(filas);
    construirArbolBorrador(filas);
    expect(JSON.stringify(filas)).toBe(antes);
  });
});
