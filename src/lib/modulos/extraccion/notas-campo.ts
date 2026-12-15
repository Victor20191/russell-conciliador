// Nota bajo cada campo al mapear (patrón y carga): para qué sirve el campo y cuándo dejarlo sin
// mapear. El campo del valor tiene la suya en `nota-formula-valor.ts`. Puro, sin BD.

const CUENTA_POR_CLASE = (clase: string) =>
  `Solo si el archivo trae, en una columna aparte, la cuenta de ${clase} de cada concepto. Si no, déjalo sin mapear.`;

const NOTAS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  NOM: {
    codigo: "El código de cada concepto (por ejemplo, 001 Sueldo o 501 Deducción salud). Agrupa el borrador y es el que se compara con los «Códigos que no se cargan». Si el archivo no trae código, déjalo sin mapear: se agrupa por el nombre del concepto.",
    concepto: "El nombre del concepto, como lo imprime el ERP (Sueldo, Auxilio de transporte, Deducción salud).",
    cedula: "El número de documento del empleado (en SIESA se llama «Tercero»). Con él se avisa cuando una misma cédula trae varios nombres.",
    empleado: "El nombre del empleado. Es opcional: basta la cédula.",
    agrupador: "Para separar el borrador por centro de costo, área o grupo (por ejemplo, Costos de producción, Gastos de ventas y Gastos de administración). En cada carga se pregunta si se separa. Si hay una columna con el nombre y otra con la sigla, escoge la del nombre.",
    cuenta: "Solo si el archivo trae la cuenta contable de cada fila. Si la cuenta depende del centro de costo y viene en columnas aparte, usa los cuatro campos de abajo. Si el archivo no trae cuentas, déjalo sin mapear.",
    cuentaAdmin: CUENTA_POR_CLASE("administración"),
    cuentaVentas: CUENTA_POR_CLASE("ventas"),
    cuentaMOD: CUENTA_POR_CLASE("mano de obra directa"),
    cuentaMOI: CUENTA_POR_CLASE("mano de obra indirecta"),
    devengo: "Lo que se le paga al empleado. Si el archivo separa devengos y deducciones, mapea las dos columnas y deja sin mapear Valor, Débito, Crédito y Tipo.",
    deduccion: "Lo que se le descuenta al empleado: se resta del devengo.",
    debito: "Solo si el archivo trae el valor como débito y crédito contable, en lugar de devengo y deducción.",
    credito: "Solo si el archivo trae el valor como débito y crédito contable, en lugar de devengo y deducción.",
    neto: "Solo si el archivo trae el neto pagado aparte. Si es devengo menos deducción en cada fila, déjalo sin mapear: no aporta nada.",
    cantidad: "Las horas, días o unidades de cada concepto. Solo informa: no cambia el valor.",
    tipo: "Solo si el valor viene en una sola columna y otra dice si es devengo o deducción. Si ya mapeaste Devengo y Deducción, déjalo sin mapear: esas columnas ya lo dicen.",
    fecha: "La fecha en que se liquidó o se pagó la nómina. No mapees aquí fechas de incapacidades, licencias, vacaciones, ingreso ni retiro.",
    fechaCorte: "La fecha de corte de la liquidación. No es la fecha de una incapacidad, licencia o vacaciones (por ejemplo, «Fecha Inicial TNL»). Si el archivo no la trae, déjala sin mapear.",
    periodo: "El período de cada fila, como AAAAMM (202501). Con él se cargan solo las filas del mes de corte de un archivo que trae varios meses.",
    mes: "Solo si el archivo no trae Período y el mes y el año vienen en columnas separadas.",
    anio: "Solo si el archivo no trae Período y el mes y el año vienen en columnas separadas.",
    periodoDesde: "Solo si cada fila trae el rango de períodos que liquida (desde y hasta) en lugar de un Período único.",
    periodoHasta: "Solo si cada fila trae el rango de períodos que liquida (desde y hasta) en lugar de un Período único.",
    tipoDocumento: "El tipo de liquidación o documento (nómina, vacaciones, liquidación de contrato, cesantías). Solo informa y sirve para filtrar el borrador.",
  },
};

/** La nota del campo en ese módulo, o `null` si no la tiene. */
export function notaCampoMapeo(moduloCodigo: string, rol: string): string | null {
  return NOTAS[moduloCodigo.toUpperCase()]?.[rol] ?? null;
}
