# Balance de comprobación — Funcionalidad

Guía funcional de la sección **Balance de comprobación** y, en especial, de la **carga de balances asistida por inteligencia artificial**. Documento de negocio: describe **qué** hace la funcionalidad y **cómo trabaja la IA**, sin entrar en detalles técnicos.

> Actualización: 15-sep-2026

---

## 1. Qué es

**Balance de comprobación** es la fuente única de los balances de cada cliente. Aquí se cargan, se versionan, se validan y se dejan trazados los balances, de modo que el resto de la plataforma (Impuestos · DIAN y Conciliaciones) trabaje siempre sobre la misma información confiable.

La novedad central es **Cargar balance**: en lugar de exigir una plantilla rígida, la plataforma usa **inteligencia artificial** para leer el balance del cliente tal como lo entrega su sistema contable —en distintos formatos— y dejarlo listo para usar, mostrando con claridad qué quedó cargado y qué quedó por fuera y por qué.

---

## 2. Qué se puede hacer en esta sección

- **Ver** los balances por cliente, agrupados por **fecha de corte** (el mensual, el anual y el «por terceros» que terminan el mismo día van juntos), con el período completo de cada uno, su estado («En proceso», «En proceso con alertas» o «Cerrado») y si sus saldos finales coinciden con los demás del corte.
- **Cargar** un nuevo balance (función asistida por IA, descrita abajo).
- **Comparar versiones** de un mismo período para ver qué cambió.
- **Cerrar** un balance para que los módulos concilien contra él (exige que los balances del mismo corte coincidan en saldos finales) y **abrirlo** para corregirlo.
- **Consultar** el plan de cuentas estándar y la bitácora de actividad.

Cada usuario ve únicamente los balances de **sus clientes** (los responsables de la plataforma ven todos).

---

## 3. Quién puede cargar balances

- **Cargar un balance:** el equipo operativo (Staff) y los administradores de la plataforma.
- **Cerrar y abrir un balance:** el senior asignado al cliente y los administradores.
- **Ver y comentar:** todos los roles, siempre sobre los clientes que tienen a cargo.

Si un usuario no tiene permiso para cargar, simplemente no verá el botón.

---

## 4. Cómo cargar un balance (paso a paso)

1. En la sección Balance, pulsar **Cargar balance**.
2. Elegir el **cliente** y el **mes y año** del período. El **tipo de balance** queda referido por defecto como **NIF**.
3. Adjuntar el **archivo** del balance (ver formatos admitidos).
4. Confirmar. La plataforma procesa el archivo con ayuda de la IA.
5. Al terminar, se crea una **nueva versión** del balance y se muestra:
   - un **resumen** del cargue (cuentas importadas, mapeo al plan estándar, si el balance cuadra);
   - las **excepciones** (lo que no se pudo cargar y por qué);
   - un **resumen de auditoría** del proceso;
   - un enlace para **ver el balance** recién cargado.

Cada cargue del mismo cliente y período genera una **versión nueva** (v1, v2, …), conservando el historial.

---

## 5. Cómo trabaja la IA en esta ruta

La inteligencia artificial actúa como un **asistente contable experto en lectura de balances**. Su trabajo, en lenguaje sencillo:

1. **Lee el archivo en el formato en que venga.** No exige una plantilla; se adapta a cómo cada sistema contable exporta el balance.
2. **Reconoce la estructura automáticamente.** Identifica cuál es la hoja del balance (incluidos balances abiertos por tercero), dónde están los encabezados —incluso cuando están repartidos en varias filas— y qué significa cada columna (código, nombre, identificación y nombre del tercero, saldo inicial, débitos, créditos, saldo final).
3. **Extrae las cuentas con sus cifras**, interpretando correctamente los distintos formatos de números (separadores de miles y decimales colombianos o internacionales, símbolos de moneda, valores negativos entre paréntesis, etc.).
4. **Identifica los datos de cabecera sin inventarlos:** el NIT de la empresa (nunca el de un tercero) y el período. Si un dato no está, lo deja vacío en lugar de suponerlo; si hay información contradictoria (por ejemplo, fechas que no coinciden), lo reporta como excepción en vez de elegir por su cuenta.
5. **Distingue las cuentas de detalle de las cuentas “padre” y los totales**, para no duplicar cifras. Excluye filas de totales, subtotales y encabezados repetidos.
6. **Normaliza el signo de los créditos** según cómo los entregue cada sistema, de modo que la información quede homogénea.
7. **Agrupa el detalle por tercero cuando corresponde**, sumando por cuenta para que el balance quede a nivel de cuenta y no de tercero.

Sobre lo que la IA interpreta, la plataforma aplica además **controles automáticos** (descritos en el punto 7) para asegurar que la carga sea correcta y no dependa solo del criterio del modelo.

El cargador admite también Excel binario (`.xlsb`), con selección de hoja y lectura de los valores guardados. En este formato no recupera la negrita; sus perfiles deben distinguir las cuentas por códigos, columnas o niveles. La búsqueda de perfiles de balance considera las primeras 60 filas no vacías, para reconocer reportes que empiezan con parámetros del sistema contable. Los rótulos `TOTAL` y `SUBTOTAL` seguidos de una cuenta al pie del detalle no se usan como evidencia de cabeceras de terceros por su negrita.

### Lectura de balances por tercero

- La identificación y el nombre del tercero se conservan por separado. Se reconocen encabezados como **Nombre NIT** y **Nombre tercero**; cuando existen **Identificación** y **Tercero**, este último puede contener el nombre. Un tercero con nombre y sin documento se conserva con identificación vacía.
- En reportes con el detalle debajo de la cuenta, las filas que dejan vacíos el código y nombre de cuenta heredan la cuenta del bloque. En reportes con cuentas en negrita, se conservan **Genérico** y los nombres con números, como **T3 TEXTILES**, aunque documento y nombre compartan celda.
- Cuando se confirma el formato **total de tercero + desglose por centro de costo**, se conserva el total una sola vez. Si el desglose difiere, se muestra una excepción para revisar el archivo. El modo automático exige evidencia repetida del patrón; una fila con centro vacío por sí sola no basta. El modo **tercero totalizado** conserva las filas independientes.
- En las tablas donde la fila de la cuenta viene **sin importes**, con sus terceros debajo (solo el nombre, en la misma columna) y un renglón **Total** de esa cuenta al pie, el saldo de la cuenta se construye sumando sus terceros. Los terceros se guardan por nombre, sin identificación. Si la suma no coincide con el renglón Total, se carga la suma y se muestra una excepción con las cuentas afectadas.
- Cuando código y nombre de la cuenta comparten celda («251010 LEY 50 DE 1990»), el código se separa aunque el nombre traiga números.
- En los balances que traen la cuenta en **dos columnas** («Cuenta» y «Cta», a veces con «Ampliado» U/N), la fila de cada cuenta lleva el mismo código en ambas y la de cada tercero lleva su **NIT** en «Cuenta», la cuenta repetida en «Cta» y su nombre en la descripción. Se reconoce por esa estructura, sin importar cuál de las dos columnas tomó la estructura como código: el saldo de cada cuenta es el de su fila y los terceros se guardan aparte, con NIT y nombre, sin sumarse otra vez a la cuenta. Si la estructura leía otras columnas, se muestra una excepción informativa con las columnas usadas; si los terceros de una cuenta no suman su saldo, se carga el saldo de la cuenta y una excepción lista esas cuentas.
- Cuando una cuenta trae una fila **sin tercero** (NIT vacío o «0», sin nombre) junto a filas con tercero, la app decide si esa fila es el **total** de la cuenta o el **saldo que no tiene tercero**. Es el total, y no se suma con su detalle, salvo que el archivo demuestre lo contrario con dos señales a la vez: en ninguna cuenta los terceros suman esa fila, y el archivo solo cuadra (partida doble o, sin movimiento, saldos finales) si se suman todas. En ese caso la fila se suma con los demás terceros, se guarda como «Sin tercero» y una excepción informativa lista las cuentas. No hay que cambiar el mapeo.

Estas correcciones se aplican al leer o reprocesar el archivo. Para corregir un borrador previo, revisar las columnas de identificación y nombre en el editor de estructura, adjuntar nuevamente el original y pulsar **Reprocesar sin IA**. Los balances ya guardados no se recalculan automáticamente.

### Probar variantes de lectura (Beta)

Cuando la lectura de un archivo sale «Descuadrado», los administradores ven, junto a **Ajustar estructura del archivo**, el panel **Probar variantes de lectura (Beta)**. Vuelve a leer el archivo con la estructura actual y busca por rondas una lectura que cuadre. Prueba cada opción sola y luego suma, a las mejores lecturas, una opción más cada vez. Las opciones son:

- débitos y créditos intercambiados y la convención del crédito;
- las columnas de montos que cumplen saldo inicial + débitos − créditos = saldo final en más filas;
- otra columna de código, otra primera fila de datos y, solo si la hoja elegida no se deja leer, otra hoja del libro (en un libro con una hoja por mes, otra hoja es otro corte);
- la detección de cuentas de detalle (jerarquía, lista plana o una columna marcadora) y cómo vienen los terceros;
- «Imputar solo hojas» y las correcciones guardadas del cliente, todas o una a una (para decir cuál estorba).

Cada variante se juzga con las mismas cuatro condiciones del borrador (ecuación, partida doble, clases y agrupadoras), así que una variante «Cuadrado» sale «Cuadrado» al reprocesar. Si ninguna cuadra, busca sobre la mejor los **arreglos por cuenta** que el auditor hace en el borrador: desacoplar una cuenta colgada de una agrupadora ajena, moverla bajo su padre por código, convertir en agrupadora el padre que quedó como movimiento, incluir de nuevo una fila que la lectura tachó por repetir los valores de la de arriba (la regla «Cuenta + NIT» no distingue dos registros con el mismo valor, como un gasto repartido por igual entre dos centros de costo) y, solo si nada más ayuda, omitir una fila repetida. Si aun así no cuadra, el **diagnóstico** dice si la diferencia viene del archivo (por ejemplo, un saldo inicial que ya no cuadra o unos totales por clase que no cuadran entre sí) o si hay señales de una lectura equivocada (cuentas que no cumplen la identidad del saldo, códigos repetidos como agrupadora).

- No usa IA ni guarda nada. **Usar esta variante** reprocesa sin IA con esa estructura; para las próximas cargas se guarda como perfil desde el editor.
- «Imputar solo hojas» y las correcciones guardadas son opciones del cliente: el panel indica cómo aplicarlas.
- Los arreglos por cuenta se hacen en el borrador y quedan memorizados al pulsar «Guardar cambios» (salvo los de un código repetido, que son solo de ese borrador).
- Una variante que cuadra cargando menos cuentas que la lectura actual trae un aviso, porque omitir cuentas también cuadra. Las que leen menos del 80 % de las cuentas o cuyas cuentas no cumplen la identidad del saldo quedan al final: cuadrar así no es leer bien.
- La búsqueda dura hasta 20 segundos en la app y cede el servidor entre lectura y lectura; si se corta, la pantalla lo dice.
- Se apaga en **Parametrización › Parámetros de alertas › Funciones en beta**. Apagarla solo la oculta.

Para el equipo técnico, `npm run balance:probar -- "<archivo>" --spec spec.json` hace la misma prueba desde la consola (con `--tiempo <segundos>`, 90 por defecto), y `--modelos sonnet,opus,fable` pide la estructura a cada modelo tal como lo hace la app (esas llamadas tienen costo). El procedimiento completo está en la skill `.claude/skills/parametrizar-balance`.

### Clientes sin balance por terceros

Si el cliente tiene la excepción «No maneja balance por terceros», el balance se carga por cuenta y, para los impuestos, se le agregan en **Adjuntar terceros** (el balance queda «Por cuenta con terceros agregados») los terceros del reporte del ERP con los movimientos de enero al corte por cuenta y tercero. El movimiento de cada cuenta debe amarrar con el del balance. Detalle en `docs/impuestos/movimientos-tercero-erp.md`.

### Por qué es eficiente y confiable

- **Eficiente:** para archivos grandes (miles de cuentas), la IA se concentra en **entender la estructura** del archivo y la plataforma procesa el resto de las filas de forma automática. Así la carga es rápida y de bajo costo, incluso con balances extensos.
- **Confiable:** la IA **no fabrica datos**. Cualquier fila o dato dudoso se envía a **excepciones** en lugar de cargarse, y siempre se valida el cuadre contable antes de aceptar una cuenta.
- **Adaptable:** las reglas con las que la IA interpreta los balances están documentadas y se pueden ajustar con el tiempo, sin rehacer la funcionalidad.

---

## 6. Formatos de archivo admitidos

- Excel (`.xlsx`, `.xlsm`, `.xls`)
- CSV
- JSON
- PDF

Tamaño máximo por archivo tabular: **60 MB**. Para PDF se conservan **20 MB**
porque el documento se envía al proveedor de IA. Los archivos grandes se cargan
en fragmentos y los Excel se leen por streaming para evitar los límites del
transporte y el consumo excesivo de memoria durante la extracción.

---

## 7. Qué información se extrae y se valida

De cada balance se obtiene, por cuenta: **código de cuenta, nombre, saldo inicial, débitos, créditos y saldo final**; y a nivel general: **NIT de la empresa, período (inicial y final) y tipo de balance NIF**.

Antes de aceptar la información, la plataforma valida:

- **Cuadre contable por cuenta:** que el saldo final corresponda al saldo inicial más los débitos menos los créditos. Las cuentas que no cuadran **no se cargan** y quedan reportadas.
- **Balance cuadrado** a nivel general (partida doble).
- **Mapeo al plan de cuentas estándar** Russell (cuántas cuentas quedaron mapeadas y cuántas no).
- **Coherencia de naturaleza** (saldos contrarios a la naturaleza de la cuenta) y **variaciones** relevantes frente al período anterior.

---

## 8. Qué entrega el cargue

- **Versión cargada:** una nueva versión del balance del cliente para ese período, con sus sumas, su desglose por grupos y sus validaciones, lista para consultar y comparar.
- **Excepciones:** la lista de filas o datos que **no** se cargaron, con el motivo y la acción recomendada (por ejemplo, una cuenta que descuadra o un período contradictorio). Se muestran al finalizar el cargue.
- **Resumen de auditoría:** cuántas filas se leyeron, cuántas se importaron, cuántas se excluyeron, cuántas descuadraron, y de dónde salió cada dato de cabecera (del parámetro elegido, del propio archivo o inferido).

### Archivos que no se pueden cargar

Algunos archivos no son balances de comprobación completos y la plataforma los rechaza con una explicación clara; por ejemplo, un archivo que solo trae **movimientos del período** (sin saldos) o un **libro diario** de partidas. En esos casos se solicita un balance con saldos.

### Reporte SAP de posiciones de balance (comparativo)

El reporte SAP que trae, por **posición de balance/PyG**, el saldo de la cuenta en dos cortes («Total períodos de comparación» y «Total períodos de informe») y su «Desviación absoluta» no es un balance de prueba, pero se carga: al leer el archivo la plataforma lo convierte en uno y lo informa en las excepciones.

- **Saldo inicial** = «Total períodos de comparación»; **saldo final** = «Total períodos de informe». La desviación (informe − comparación) va a **débitos** si es positiva y a **créditos** si es negativa: son movimientos netos del período, no brutos.
- **Código de la cuenta** = posición SAP seguida de la cuenta (1111 + 57000071 → `111157000071`). La cuenta SAP no sigue el PUC, así que la clase y la jerarquía salen de la posición; la letra de las posiciones partidas se quita (51A → 51). Estas cuentas se homologan al plan Russell en «Mapeo cuentas cliente».
- **Subtotales:** cada posición queda como agrupadora con la suma de sus cuentas. Se deja fuera la de una posición que agrupa cuentas de otro prefijo (SAP mete la 1130 en la 112), porque por código no las contiene. Ingresos y gastos, que SAP totaliza como «CTAS INGRE» y «CTAS GASTO», quedan bajo las agrupadoras 4 y 5.
- **No se cargan:** el resultado del ejercicio que SAP calcula dentro del patrimonio (renglones con importe pero sin cuenta, como 3321 «Pérdidas y ganancias») ni el subtotal sin cuentas que lo cierra contra el PyG (54), porque el resultado ya sale de los ingresos y los gastos; tampoco las cuentas sin posición asignada (CTASNOASIG), que deben sumar cero. Si no suman cero, la excepción dice cuánto.

El período lo da el corte elegido al cargar: la comparación debe ser el cierre del mes anterior.

---

## 9. Después de cargar: detalle, comparación y cierre

- **Ver el balance:** muestra los grandes totales (activo, pasivo, patrimonio, utilidad), el detalle por grupos de cuentas con su mapeo al estándar, las validaciones y el historial de versiones.
- **Exportar el balance homologado:** genera un Excel donde el número y la descripción del nivel, el código de cuenta y la descripción de la cuenta aparecen en columnas independientes.
- **Comparar versiones:** evidencia qué cuentas se agregaron, se quitaron o cambiaron entre una versión y otra.
- **Balances del mismo corte:** todos los balances que terminan en la misma fecha deben tener los mismos saldos finales, porque los módulos concilian contra esa columna. La pantalla del balance compara cada uno con los demás del corte y muestra las cuentas que difieren. Si uno trae menos detalle que el otro (subcuentas de 6 dígitos contra auxiliares de 8), se comparan al nivel que traen los dos. El borrador hace la misma comparación antes de confirmar: se puede cargar igual, y el balance queda inconsistente hasta que se elimine uno de los dos.
- **Cerrar balance:** lo deja inmutable y habilita a los módulos a conciliar contra él. Solo se cierra la versión vigente de su línea, cuando todos los balances del corte coinciden en saldos finales y el prevalidador está aprobado. Si hay diferencias, el aviso dice con qué balances y cómo resolverlo: el que sobra se elimina (si está cerrado, primero se abre) y uno con una conciliación de módulo en firme solo se **reemplaza**: la conciliación pasa al nuevo, el viejo se elimina y el nuevo queda cerrado, todo en un paso, siempre que sus cuentas en firme sean idénticas en saldo final y homologación.
- **Versión nueva:** para cargar una versión nueva de un balance cerrado, primero se abre la vigente con «Abrir balance». Así nunca quedan versiones viejas cerradas.
- **Módulos:** solo concilian contra un balance cerrado del mes del cargue (Cartera y Cuentas por pagar, además, «Por terceros»). Sin él, el cruce no se calcula y la pestaña explica qué falta.

---

## 10. Consideraciones

- **Uso de IA:** para leer e interpretar los archivos, el contenido del balance se procesa mediante un servicio de inteligencia artificial. Es la base de que la plataforma pueda “entender” archivos en cualquier formato.
- **Control humano:** la carga separa siempre lo aceptado de las excepciones, de modo que el responsable revise y decida sobre lo que quedó por fuera.
- **Trazabilidad:** cada cargue queda versionado y con su resumen de auditoría, conservando el historial completo por cliente y período.
