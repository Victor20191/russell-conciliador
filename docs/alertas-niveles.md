# Niveles y colores de las alertas

Regla única para Balance, Módulos e Impuestos: **el color dice qué hacer**. Fuente en código:
`src/lib/alertas/nivel.ts`; dibujo: `src/components/alerta.tsx` (`Alerta`, `RotuloNivel`); leyenda:
`src/components/leyenda-alertas.tsx`; vigilancia: `src/lib/alertas/esquema.test.ts`.

| Nivel | Qué significa | Color | Familia |
|---|---|---|---|
| `informativa` | Se lee; no hay que hacer nada | Azul claro · Sky Blue | `info` |
| `accion` | Se resuelve aquí mismo con marca, comentario o aprobación | Ámbar · Earth Orange | `warn` |
| `bloquea` | Hay que corregir el dato, recargar el archivo o ir a otra pantalla | Magenta · Mind Magenta | `err` |
| `resuelta` | Ya se marcó, se comentó o se aprobó | Verde · Sea Green | `ok` |

- **Frontera acción / bloquea: cómo se resuelve**, no si impide avanzar. Una marca pendiente impide
  cerrar y es `accion`; un descuadre que se comenta es `accion`.
- El color nunca va solo: lo acompañan ícono y rótulo (o el texto que dice qué falta). El texto va en
  Space Blue o neutro: Sky Blue, Earth Orange y Sea Green no son legibles como texto pequeño.
- El mismo hecho puede cambiar de nivel según lo que pide (los negativos son `accion` si el módulo
  exige comentario al cerrar, e `informativa` si no). El nivel sale de la condición, no de la pantalla.
- Avisos nuevos: usar `<Alerta nivel=…>`; en borradores, `EfectoCarga` (su color sale de
  `nivelDeEfectoCarga`). Los avisos del asistente de lectura y de formularios que solo piden un dato
  (elegir hoja, cliente sin asignar) son `accion` si se contestan ahí y `bloquea` si no dejan cargar.
- `blue` (Sky Blue) sigue siendo selección y foco; `ai`, tintes de Space Blue. No son alertas.
- Excel, PDF y correo usan los mismos colores: `COLOR.info/advertencia/error/exito`
  (`src/lib/marca/paleta.ts`).
- Fuera del esquema: errores de una acción que falló, botones destructivos y cifras negativas
  (magenta de error de siempre), y las etiquetas de estado que no son alertas.

## Inventario

### Balance

| Alerta | Nivel |
|---|---|
| Cuentas sin mapeo, cambios sin guardar, cliente sin asignar, versión cerrada del mismo corte, lectura rechazada | bloquea |
| Descuadre por comentar, manipulaciones por justificar, reubicación entre clases, advertencia del archivo fuente | acción |
| Naturaleza contraria sin OK | acción |
| Balance abierto para corregirlo | acción |
| Comentario de aprobación ya escrito | resuelta |
| Control por cuenta, signo contrario en movimientos, agrupadora manual sin movimientos, cuadre de movimientos del período, cuentas obligatorias sin terceros, diferencia por debajo del umbral, diagnóstico, cuentas repetidas entre partes, Régimen Simple, excepción sin terceros | informativa |

### Módulos

| Alerta | Nivel |
|---|---|
| Reporte con documentos repetidos, lectura pendiente | bloquea |
| Archivo sin patrón o sin formato propio, valor con IVA sin confirmar | bloquea |
| «¿Este archivo sirve?»: solo trae el saldo de cada tercero (Cartera y CxP), es un balance o no trae la nómina | bloquea |
| «¿Este archivo sirve?»: parece el asiento contable de la nómina, por confirmar / confirmado | acción / resuelta |
| «¿Este archivo sirve?»: movimientos de activos en vez de saldos, cuentas que no son de ingreso | informativa |
| «Probar el mapeo»: falta corregir un campo, o lo leído no coincide con el total u otro control del archivo | bloquea |
| «Probar el mapeo»: por confirmar (sin total con qué comparar, archivo leído en parte, norma del costo) / listo | acción / resuelta |
| «Probar variantes» de un patrón: la lectura coincide / queda por confirmar / por qué no hay otra mejor | resuelta / acción / informativa |
| «Probar el mapeo»: total frente al balance del cliente, si coincide / si no coincide o no hay balance | resuelta / informativa |
| Nómina: cliente sin catálogo de conceptos o catálogo incompleto (paso 1 del mapa; impide cerrar) | bloquea |
| Nómina: declaración «el cliente no tiene catálogo» por aprobar / aprobada y vigente | acción / resuelta |
| ¿Signo contrario? (hay que recargar o revisar el archivo) | bloquea |
| Verificaciones sin responder y signo de ventas o notas crédito por declarar (hasta responder) | acción |
| Marcas pendientes, vencimiento imposible, cédula con varios nombres, documentos o edades que no cuadran con el total del cliente, fechas y saldos por comentar | acción |
| Negativos y alertas de costo, si el módulo exige comentario; depreciación sin costo | acción |
| Los mismos, si no exige comentario | informativa |
| Filas excluidas, filas que parecen total, ítems ya cargados, total ≠ cantidad × unitario, control del archivo que no cuadra, subtotales, aviso de columna doble o de hojas, rangos de edad vacíos (Cartera y CxP) | informativa |
| Cuentas restadas o que no entran al cruce, otro balance que sirve | informativa |
| Obligaciones con más días de vencidas que los de la ficha del cliente: sin comentario / todos los terceros con comentario | informativa / resuelta |
| Obligaciones vencidas: saldo que «No se pudo medir» | informativa |
| «!» del cruce: exige marca / por debajo del umbral | acción / informativa |

### Impuestos

| Alerta | Nivel |
|---|---|
| Controles por corregir, falta el formulario original | bloquea |
| Formulario por confirmar, diferencia o recibo 490 que exige marca, recibo de otro formulario | acción |
| Extemporáneo, sin fecha o calendario, saldo inicial, balance que no empieza el 1 de enero, ¿DIAN sin NIT?, formulario fuera de la cadena, hoja 2 sin leer | informativa |

### Impuestos municipales · AutoReteICA (completitud del cargue)

| Alerta | Nivel |
|---|---|
| Período que falta (sin declaración ni causal) | bloquea |
| Período que solo tiene declaraciones por confirmar | acción |
| Período completo, o sin declaración con su causal | resuelta |
| Municipios retirados del cargue, declaraciones fuera de los períodos esperados | informativa |

### Impuestos municipales · AutoReteICA (conciliación de ingresos)

| Alerta | Nivel |
|---|---|
| Meses que ningún auxiliar trae, auxiliar que no coincide con el balance, municipio con declaraciones faltantes o sin ingresos en el auxiliar | bloquea |
| Diferencia por explicar (desde el monto de Parámetros de alertas), municipio con declaraciones por confirmar, centros de costo sin municipio | acción |
| Diferencia por debajo del monto, cuentas excluidas en el corte anterior que en este todavía entran | informativa |
| Municipio que cuadra o con su diferencia explicada por sus marcas, auxiliar que coincide con el balance | resuelta |
