# Implementación · Impuestos › AutoReteICA

Avance de la construcción por fases de `DISENO.md`. Cada fase anota qué quedó hecho, dónde vive,
qué falta y qué no se verificó.

## Estado

| Fase | Estado | Migración |
|---|---|---|
| 1. Municipios y configuración | Código terminado (10/Dic/2026), sin commit | `20261210180000_autoreteica_municipios`: aplicada en producción el 10/Dic/2026 |
| 2. Cargue y lectura | Código terminado (10/Dic/2026), sin commit | `20261210193000_autoreteica_cargues`: aplicada en producción el 10/Dic/2026 |
| 3. Confirmar y homologar | Código terminado (10/Dic/2026), sin commit | `20261210210000_autoreteica_homologacion`: aplicada en producción el 10/Dic/2026 |
| 4. Completitud, vistas y Excel | Código terminado (11/Dic/2026), sin commit | `20261211090000_autoreteica_completitud`: aplicada en producción el 11/Dic/2026 |
| Conciliación · 1. Ingresos por municipio | Código terminado (18/Dic/2026) | `20261218100000_autoreteica_conciliacion`: aplicada en producción el 18/Dic/2026 |
| Conciliación · 2. Exclusiones, marcas y Excel | Código terminado (19/Dic/2026), sin desplegar | Ninguna |

Versión: se conserva la 3.11.0, sin borrador de Novedades. La release minor es de la Fase 4 y la prepara
quien encarga el trabajo, con permiso del usuario.

## Fase 1 · Municipios y configuración

### Qué trae

- **Publicación** `impuestos_municipales` («Impuestos municipales», grupo Trabajo): mientras no se
  publique, solo la ve el Superadministrador (`enabledForNonAdmins: false`, configurable). El tag de
  caché de la publicación pasa a `publicacion-modulos-v9`.
- **Menú**: «Municipios ICA» (`/config/municipios-ica`) en Configuración, después de «Calendario
  tributario», con `impuestos:ver` y el módulo `impuestos_municipales`. El grupo «Impuestos ·
  Municipios» y «Homologación de campos ICA» llegan en las fases 2 y 3.
- **Pantalla «Municipios ICA»** con tres pestañas (la pestaña, el cliente y el año viajan en la URL):
  - **Municipios**: catálogo global. Búsqueda, filtro por estado, agregar, editar, inactivar,
    reactivar y eliminar (solo sin uso). Llave `NOMBRE|DEPARTAMENTO` normalizada (sin tildes,
    mayúsculas ni puntuación; departamento canónico entre los 32 y Bogotá, D. C.). Una llave repetida
    bloquea; un nombre casi igual pide «Guardar de todos modos»; un homónimo en otro departamento
    solo se informa. El código DANE es opcional, de 5 dígitos y con el prefijo del departamento.
  - **Por cliente**: municipios de cada cliente de la cartera, periodicidad Mensual o Bimestral,
    activo, nota y origen. Alta, edición (periodicidad, nota y estado; cliente y municipio fijos) y
    desactivación a mano con `origen: "manual"`. Carga masiva con plantilla en dos pasos («Revisar» y
    «Aplicar carga», atados por una firma del plan), todo o nada, con `origen: "carga_masiva"`.
  - **Vencimientos**: por cliente y año. Plantilla llena con los municipios activos y sus períodos;
    la importación valida municipio del cliente, mes final de su periodicidad, año y fecha (posterior
    al cierre del período y a no más de 366 días). Upsert por (cliente, municipio, año, mes final).
- **Reporte para gerencia**: las acciones de la pantalla (y la ruta) se cuentan en
  `impuestos_municipales`, aunque nombren al cliente.
- **Ayuda en pantalla**: ficha «Municipios ICA» (`parametros.municipios_ica`) con sus tres pestañas
  y reglas nuevas `verMunicipiosIcaCliente` y `configurarMunicipiosIcaCliente`.

### Archivos

Nuevos:

- `prisma/migrations/20261210180000_autoreteica_municipios/migration.sql`
- `src/lib/impuestos/autoreteica/municipios.ts` (+ `.test.ts`): llave, departamentos, parecidos y
  homónimos, periodicidad y meses finales (reutiliza `periodicidad.ts`).
- `src/lib/impuestos/autoreteica/acceso-servidor.ts`: `autorizarAutoreteica` / `requerirAutoreteica`
  (permiso + publicación de `impuestos_municipales`).
- `src/lib/impuestos/autoreteica/configuracion-servidor.ts`: lecturas de la pantalla.
- `src/lib/impuestos/autoreteica/pantalla.ts`: tipos de las filas y del estado de los formularios.
- `src/lib/import/municipios-ica.ts` (+ `.test.ts`): plantilla, lectura y plan de la carga masiva.
- `src/lib/import/vencimientos-ica.ts` (+ `.test.ts`): plantilla y lectura de vencimientos.
- `src/app/actions/autoreteica-configuracion.ts`: Server Actions.
- `src/app/(app)/config/municipios-ica/`: `page.tsx`, `tabs.ts`, `municipios-ica-client.tsx`,
  `componentes.tsx`, `pestana-municipios.tsx`, `pestana-clientes.tsx`, `pestana-vencimientos.tsx`,
  `plantilla-clientes/route.ts` y `plantilla-vencimientos/route.ts`.
- `src/lib/ayuda/fichas/autoreteica.ts`.

Modificados:

- `prisma/schema.prisma` (modelos `MunicipioIca`, `ClienteMunicipioIca`, `VencimientoIca`).
- `src/lib/rbac/modulos-plataforma.ts`, `src/lib/rbac/publicacion.ts`, `src/lib/nav.ts`.
- `src/lib/definitions.ts` (esquemas Zod).
- `src/lib/auditoria/reporte-ejecutivo/alcance.ts` (+ `.test.ts`).
- `src/lib/ayuda/reglas.ts`, `resolver.ts`, `fichas/index.ts`, `fichas.test.ts`.

### Permisos

- Ver: `impuestos:ver` (el catálogo sin alcance; lo de cada cliente, con alcance de lectura).
- Escribir: `impuestos:configurar`. El catálogo es global; lo de un cliente pide tenerlo en la
  cartera (alcance de lectura, como el resto de `impuestos:configurar`). En la carga masiva cada fila
  debe ser de un cliente en alcance.
- Además de los permisos, el módulo `impuestos_municipales` debe estar publicado para el rol
  (`acceso-servidor.ts`), porque `authorizePermiso` solo mira la publicación de `impuestos`.

### Migración

Se aplicó en la base de producción el 10/Dic/2026 con `npm run db:deploy`, con autorización del
usuario. Crea `municipio_ica`, `cliente_municipio_ica` y `vencimiento_ica` (vacías), sus índices
únicos y dos llaves foráneas `ON DELETE RESTRICT` hacia `municipio_ica`. No toca ninguna tabla
existente. Después se reinició el servidor de desarrollo, y las tres pestañas cargan en localhost.
La miga de pan dice «Municipios ICA» (`src/components/topbar.tsx`). A los usuarios de producción
no les cambia nada hasta desplegar el código, y aun entonces el módulo nace sin publicar.

### Validación

- `npx prisma validate` y `npx prisma generate`: OK.
- `npx tsc --noEmit`, `npm run lint` y `npx vitest run src/lib/ayuda`: en verde.
- `npm run test`: en verde salvo los fallos conocidos en Windows (chevron, deducir-lectura y pruebas
  que vencen por tiempo con la suite completa) y `marca.test.ts` por `#303` en dos archivos ajenos a
  esta fase.
- `npm run build`: OK, con las tres rutas nuevas.

### No verificado

- La pantalla no se abrió en el navegador ni se probó contra una base: las tablas no existen y la app
  local escribe en producción.
- Las plantillas Excel se probaron con las pruebas puras (generar y leer), no abriéndolas en Excel.

### Lo que falta (fases siguientes)

- Fase 2: hecha (ver abajo).
- Fase 3: hecha (ver abajo).
- Fase 4: completitud contra los vencimientos de la Fase 1, vistas, Excel y la release minor.
- Revisar si las etiquetas de los permisos `impuestos:*` en `src/lib/rbac/catalogo.ts` deben nombrar
  el ICA.

## Fase 2 · Cargue y lectura con IA

### Qué trae

- **Menú**: grupo «Impuestos · Municipios» (después de «Impuestos · DIAN») con «AutoReteICA»
  (`/impuestos/autoreteica`), con `impuestos:ver` y el módulo `impuestos_municipales`. Migas:
  «Impuestos · Municipios › AutoReteICA › Cargue».
- **Listado de cargues**: buscador, filtro de año y corte, tabla (cliente, año, fecha de corte,
  municipios, declaraciones del año por estado, creado) y papelera. «Nuevo cargue» pide cliente, año
  y corte (precierre de enero a noviembre o cierre a diciembre); si ya existe uno con ese cliente y
  corte, abre ese. Al crearlo copia los municipios activos del cliente con su periodicidad.
- **Detalle del cargue** (`/impuestos/autoreteica/[id]`), una pestaña «Municipios»:
  - municipios del cargue (Pendiente / Con documentos / Retirado) y declaraciones del año;
  - municipios configurados para el cliente que no están en el cargue, con «Incluir» e «Incluir
    todos»;
  - «Por confirmar»: cada declaración leída con su período, clase, tipo, número, los controles con su
    nivel (`RotuloNivel`), «Ver original» y «Descartar». «Revisar» y «Confirmar» son de la Fase 3.
- **«Agregar documentos»**: municipio con `SelectBuscable` (que ahora ofrece «Agregar "…" como
  municipio nuevo»), departamento si es nuevo, aviso de parecidos con casilla para confirmar,
  periodicidad y varios archivos. Un municipio nuevo entra al catálogo; el municipio queda en la
  configuración del cliente con `origen: "cargue"` y en el cargue. Los archivos se leen de a uno, dos a
  la vez, con la cola compartida de Retención (`src/lib/cola-lectura.ts` y
  `src/components/cola-lectura.tsx`).
- **Lectura** (`importarDeclaracionIca`): tipo por los bytes (PDF o imagen; el DOCX y el DOC se
  rechazan pidiendo guardarlos como PDF o imagen), tamaño, huella SHA-256 (repetido para el cliente
  en cualquier municipio se rechaza, salvo el PDF con varias declaraciones en otro municipio),
  lectura con IA, controles, original al almacén y declaración «por confirmar» con sus campos.
  Rechazos sin guardar nada: soporte de pago, otro documento, sin declaraciones, NIT de otro
  contribuyente. «Descartar» la deja `descartado` (no se borra).
- **Lógica pura** en `src/lib/impuestos/autoreteica/`: `numeros.ts` (importes en los formatos de la
  sección 4 del PROMPT), `periodo.ts` (formas del período y mes final), `rotulos.ts` (llave
  `ROTULO|COLUMNA|aparición`), `lectura.ts` (esquema de la IA y normalización), `campos.ts`,
  `controles.ts` (suma con tolerancia de 1.000, doble conteo, campo 8, municipio por la entidad, DV,
  sanción única, año, período, vencimiento del Excel, borrador, otras declaraciones del PDF),
  `archivo.ts` y `huella.ts`.
- **IA** (`lectura-servidor.ts`): prompt `declaracion_ica` (editable en «Prompts de IA»),
  `max_tokens` 16.000, salida estructurada con Zod sin lanzar, cascada modelo rápido → capaz, consumo
  `lectura_declaracion_ica` en `impuestos_municipales`.
- **Reporte para gerencia**: la ruta y las acciones del cargue cuentan en `impuestos_municipales`.
- **Ayuda en pantalla**: fichas `impuestos.autoreteica` (listado) e `impuestos.autoreteica_cargue`
  (detalle, pestaña Municipios); la ficha de «Municipios ICA» nombra el origen «Desde un cargue».

### Archivos

Nuevos:

- `prisma/migrations/20261210193000_autoreteica_cargues/migration.sql`
- `src/lib/impuestos/autoreteica/`: `campos.ts`, `numeros.ts`, `periodo.ts`, `rotulos.ts`,
  `lectura.ts`, `controles.ts`, `archivo.ts`, `huella.ts` (cada uno con `.test.ts` salvo `campos.ts`),
  `lectura-servidor.ts` (+ `.test.ts` con la IA simulada), `cargues-servidor.ts` y
  `__fixtures__/declaraciones-ica.ts` (NIT y razón social ficticios; cifras de la sección 8).
- `src/lib/cola-lectura.ts` (+ `.test.ts`) y `src/components/cola-lectura.tsx`.
- `src/app/actions/autoreteica-cargues.ts`.
- `src/app/(app)/impuestos/autoreteica/`: `page.tsx`, `cargues-client.tsx`, `[id]/page.tsx`,
  `[id]/tabs.ts`, `[id]/cargue-client.tsx`.
- `src/app/api/impuestos/autoreteica/declaraciones/[id]/route.ts` (original, con alcance e
  integridad).

Modificados:

- `prisma/schema.prisma` (`CargueIca`, `CargueIcaMunicipio`, `DeclaracionIcaCargada`,
  `CampoDeclaracionIca`).
- `src/lib/impuestos/autoreteica/municipios.ts` (`mesDePalabra`) y `pantalla.ts` (tipos del cargue).
- `src/lib/ia/prompts-catalogo.ts`, `src/lib/ia/uso.ts`,
  `src/lib/auditoria/reporte-ejecutivo/costos-ia.ts`.
- `src/components/select-buscable.tsx` (+ `.test.ts`): opción opcional «Agregar "…"».
- `src/app/(app)/impuestos/[impuesto]/[id]/revision-client.tsx`: usa la cola compartida.
- `src/lib/definitions.ts`, `src/lib/nav.ts`, `src/components/topbar.tsx` (+ `.test.ts`).
- `src/lib/auditoria/reporte-ejecutivo/alcance.ts` (+ `.test.ts`).
- `src/lib/ayuda/resolver.ts` (+ `.test.ts`), `fichas/autoreteica.ts`, `fichas/index.ts`,
  `fichas.test.ts`.

### Permisos

- Ver el listado, el cargue y el original: `impuestos:ver` con alcance de lectura.
- Crear cargues, incluir municipios, agregar documentos y descartar: `impuestos:cargar` con alcance de
  escritura. Eliminar un cargue: `impuestos:eliminar` (las declaraciones del año se conservan).
- Siempre con el módulo `impuestos_municipales` publicado para el rol.

### Migración

`20261210193000_autoreteica_cargues` se generó con `prisma migrate diff --script`, sin conectarse a la
base. Se aplicó en la base de producción el 10/Dic/2026 con `npm run db:deploy`, con autorización
del usuario. Crea las cuatro tablas (vacías), dos índices únicos, tres índices y cuatro llaves
foráneas: hacia `municipio_ica` con `ON DELETE RESTRICT`; los municipios de un cargue y los campos de
una declaración, en cascada con su padre. No toca ninguna tabla existente. Después se reinició el
servidor de desarrollo: el listado y el formulario «Nuevo cargue» abren en localhost (no se creó
ningún cargue).

### Validación

- `npx prisma validate` y `npx prisma generate`: OK.
- `npx tsc --noEmit`, `npm run lint` y `npx vitest run src/lib/ayuda`: en verde.
- `npx vitest run src/lib/impuestos/autoreteica`: en verde (incluye la IA simulada con `vi.mock`).
- `npm run test`: en verde salvo los fallos conocidos (chevron, deducir-lectura, `marca.test.ts` por
  `#303` en dos archivos ajenos, y `glifos` e ingesta `.xlsb` por tiempo; `glifos` pasa sola).
  Retención, IVA y RST siguen en verde con la cola extraída.
- `npm run build` con un `DATABASE_URL` falso: ver la entrega de la fase.

### No verificado

- Nada se probó contra una base ni en el navegador: las tablas no existen y la app local escribe en
  producción.
- La lectura no se probó con la IA real ni con los PDF de los clientes: las pruebas usan lecturas
  armadas a mano con las cifras de la sección 8 del PROMPT.
- La subida al almacén y «Ver original» no se probaron.

### Lo que falta

- Probar el cargue con declaraciones reales.
- Fase 3: hecha (ver abajo).
- Fase 4: completitud, vistas, Excel y la release minor (hecha: ver abajo).

## Fase 3 · Confirmar y homologar

### Qué trae

- **Homologación de rótulos** (`homologacion_campo_ica`): por municipio y llave (`ROTULO|COLUMNA|aparición`,
  D6), con el rótulo como se vio, la columna, el último renglón visto, el campo, el origen
  (`confirmacion` o `manual`), las veces usada, el último uso y quién la actualizó. Es del municipio, no
  del cliente: sirve para todos los clientes que declaran en él.
- **Precedencia** (PROMPT §6.3, pura en `homologacion.ts`), por renglón:
  1. homologación exacta del mismo municipio → «Homologado»;
  2. rótulo casi igual a uno homologado en el mismo municipio, si todos los parecidos dicen el mismo
     campo → «Parecido a lo homologado» (siempre propuesta, nunca aplicada en firme);
  3. la misma llave homologada en otros municipios, si todos coinciden → «Como en {municipio}» (los
     municipios, del más usado al menos);
  4. el campo que propuso la IA → «Propuesto por la IA»;
  5. nada → «Sin identificar».

  Lo que el usuario clasificó a mano («A mano») y los valores que escribió no se tocan. Se aplica al
  leer un archivo nuevo (la del propio municipio ya entre la lectura rápida y la capaz, para decidir
  si vale la pena releer; la completa antes de guardar) y cada vez que se abre «Revisar» o se confirma en bloque una declaración por confirmar.
- **«Casi igual»** (`rotulosCasiIgualesIca`): los rótulos normalizados se comparan sin espacios; deben
  tener las mismas cifras en el mismo orden; con menos de 8 letras tienen que ser iguales; si no, se
  admite una diferencia de Damerau (letra cambiada, sobrante, faltante o dos vecinas trocadas) por cada
  10 letras, al menos una, y la diferencia de largo no pasa de ese umbral. Además: la misma columna y
  la misma aparición, y nunca para los renglones sin rótulo propio. Se aplica a todos los documentos:
  la lectura no distingue de forma fiable un escaneado de un PDF con texto, y como el resultado es solo
  una propuesta, no cambia nada sin que el usuario lo vea.
- **Ausencias recordadas**: los campos que la última declaración confirmada del municipio (de cualquier
  cliente) marcó «No viene en el formulario» llegan propuestos como ausentes; se aceptan al guardar o
  confirmar, o se deshacen con «Sí viene».
- **«Revisar»** (`/impuestos/autoreteica/[id]/declaraciones/[declaracionId]`):
  - el original a un lado: la imagen dentro de la página (`?ver=1` la sirve `inline`); el PDF se abre
    en una ventana aparte («Abrir a un lado») y se puede descargar;
  - la cabecera con su comprobación (NIT y DV, municipio leído frente al elegido, año, período por
    periodicidad y mes final, clase, tipo, número del campo 12, establecimiento, fechas) y lo leído
    debajo de lo que se corrigió;
  - los 14 campos con su valor, su estado y sus renglones; «Escribir» para un campo de dinero que no se
    leyó, «No viene» / «Sí viene», y «Marcar los que faltan como «No viene»» (salvo el 2 y el 8);
  - «Campos leídos»: todos los renglones con su valor (corregible), la lista de los 14 campos más las 4
    clasificaciones auxiliares, el origen y lo que propuso la IA;
  - la sanción única (3 o 4) cuando hay un solo renglón de sanción con valor;
  - los controles recalculados con cada cambio (puros, `controlesRevisionIca`) con `Alerta` y
    `RotuloNivel`;
  - «Pasar a otro municipio» (con los que coinciden con lo leído primero), «Descartar», «Guardar sin
    confirmar» y «Confirmar» (deshabilitado mientras algo impida confirmar).
- **Confirmar** (`confirmarDeclaracionIca`): materializa los campos D7 (suma de los renglones; lo que
  resta en valor absoluto; lo escrito a mano cuenta), deja la declaración `confirmado` con quién y
  cuándo, guarda lo corregido a mano en `corregido_a_mano` y la homologación de cada renglón
  clasificado: nuevas (origen `confirmacion`), iguales (suma un uso) y, si el usuario lo pide, las que
  estaban a otro campo. Pregunta antes, en este orden: si hay otra confirmada del mismo municipio y
  período, ¿corrección u otro establecimiento (y cuál)?; si un rótulo estaba homologado a otro campo,
  «Actualizar la homologación» o «Solo este documento».
- **«Confirmar seleccionadas»** (`confirmarDeclaracionesIca`): en el cargue, casillas en «Por
  confirmar». La ventana separa las escogidas: las que tienen algún control (por resolver o un aviso) se
  confirman una por una en «Revisar» y se listan con su enlace; las demás se confirman ahí. El servidor
  recalcula cada una y confirma solo las que no tienen controles ni nada que preguntar; el resumen dice
  cuántas confirmó y por qué no las demás. (Antes era «Confirmar las listas», sobre todas y con avisos.)
- **Confirmadas** en el cargue: lista con período, tipo, número, establecimiento, campo 8 y quién y
  cuándo; «Ver» (Revisar en solo lectura) y «Descartar» (`impuestos:eliminar`).
- **«Homologación de campos ICA»** (`/config/homologacion-ica`, menú «Parametrización»): columnas
  municipio, rótulo original, llave, columna, campo, origen, veces usada, quién y cuándo; filtros de
  municipio y campo y buscador; agregar, editar (solo el campo; el origen pasa a `manual`) y eliminar.
  Editar no cambia las declaraciones confirmadas.
- **Menú, migas y reporte**: «Homologación de campos ICA» después de «Municipios ICA»; migas
  «AutoReteICA › Cargue › Declaraciones › Revisar»; la ruta y las acciones nuevas cuentan en
  `impuestos_municipales` en el reporte para gerencia.
- **Ayuda en pantalla**: fichas nuevas `impuestos.autoreteica_revisar` y `parametros.homologacion_ica`;
  la del cargue suma «Revisar», «Confirmar seleccionadas», «Confirmadas» y el estado «Confirmada».

### Qué impide confirmar y qué solo avisa

- Impiden (magenta: corregir un dato): municipio de otra entidad, año, período, valor que no es un
  importe.
- Impiden, pero se resuelven eligiendo en la misma pantalla (ámbar): campo 2 o 8 sin valor ni marca, el
  8 en varios renglones, campos de dinero que faltan, renglones con valor sin campo, tipo de la sanción
  única.
- Solo avisan (azul claro): municipio desconocido, departamento, NIT ilegible, DV, período del nombre del
  archivo, periodicidad, período posterior al corte, solo ReteICA, suma que no cuadra, total en 0,
  doble conteo, borrador, sin constancia, solo pago, fechas de presentación y límite, vencimiento,
  otra declaración del mismo período y las otras declaraciones del PDF.

### Decisiones que el diseño no fijaba

- Precedencia: el «casi igual» se resolvió como paso 2 (antes de otros municipios) y solo dentro del
  mismo municipio.
- La sanción única no se da por resuelta con la homologación: la decide el usuario o la marca del
  formulario. Pasar de 3 a 4 no es un conflicto de homologación.
- «Marcar los que faltan» deja fuera el 2 y el 8. Ausentables: los campos de dinero, la fecha de
  presentación y el radicado.
- Exigen `impuestos:editar` (además de `impuestos:cargar`): corregir un valor leído, escribir un valor,
  cambiar el año o el período. Clasificar, marcar «No viene», la sanción, la clase, el tipo, el número,
  el establecimiento y las fechas solo piden `impuestos:cargar`.
- El año de la declaración en la base es el del cargue; un año corregido va en `corregido_a_mano`.
- «Solo este documento» no guarda una columna aparte: la declaración se confirma con lo que se ve y la
  homologación queda como estaba.
- Las acciones de la homologación viven en `autoreteica-homologacion.ts` (el diseño las ponía en
  `autoreteica-configuracion.ts`; se separaron por pedido).
- En las acciones del cargue se valida el id antes de autorizar, porque el cliente sale del cargue.
- **Reabrir** una confirmada no estaba en el diseño; se agregó después (ver «Ajuste · Reabrir una
  declaración confirmada»).

### Archivos

Nuevos:

- `prisma/migrations/20261210210000_autoreteica_homologacion/migration.sql`
- `src/lib/impuestos/autoreteica/`: `homologacion.ts` (+ `.test.ts`), `revision.ts` (+ `.test.ts`),
  `revision-servidor.ts`, `homologacion-servidor.ts`.
- `src/app/actions/autoreteica-homologacion.ts`.
- `src/app/(app)/impuestos/autoreteica/[id]/declaraciones/[declaracionId]/`: `page.tsx`,
  `revisar-client.tsx`.
- `src/app/(app)/config/homologacion-ica/`: `page.tsx`, `homologacion-ica-client.tsx`.

Modificados:

- `prisma/schema.prisma` (`HomologacionCampoIca` y su relación en `MunicipioIca`).
- `src/lib/impuestos/autoreteica/`: `lectura.ts`, `periodo.ts`, `controles.ts`, `campos.ts`,
  `lectura-servidor.ts`, `cargues-servidor.ts`, `pantalla.ts` y `__fixtures__/declaraciones-ica.ts`.
- `src/app/actions/autoreteica-cargues.ts` (precedencia al importar; guardar, confirmar, confirmar en
  bloque, pasar de municipio y descartar confirmadas).
- `src/app/(app)/impuestos/autoreteica/[id]/page.tsx` y `cargue-client.tsx`.
- `src/app/api/impuestos/autoreteica/declaraciones/[id]/route.ts` (`?ver=1` inline).
- `src/lib/definitions.ts`, `src/lib/nav.ts`, `src/components/topbar.tsx` (+ `.test.ts`).
- `src/lib/auditoria/reporte-ejecutivo/alcance.ts` (+ `.test.ts`).
- `src/lib/ayuda/resolver.ts` (+ `.test.ts`), `fichas/autoreteica.ts`, `fichas/index.ts`.

### Permisos

- Abrir «Revisar» y el original: `impuestos:ver` con alcance de lectura.
- Guardar, confirmar (una o en bloque), pasar de municipio y descartar una por confirmar:
  `impuestos:cargar` con alcance de escritura; corregir valores, escribir, año y período, además
  `impuestos:editar`.
- Descartar una confirmada: `impuestos:eliminar`.
- «Homologación de campos ICA»: ver con `impuestos:ver`; agregar, editar y eliminar con
  `impuestos:configurar`. Todo con el módulo `impuestos_municipales` publicado para el rol.

### Migración

`20261210210000_autoreteica_homologacion` se generó con `prisma migrate diff --script`, sin conectarse a
la base. Crea solo la tabla `homologacion_campo_ica`, su índice único (`municipio_id`, `llave`) y la
llave foránea a `municipio_ica` con `ON DELETE RESTRICT`. No toca ninguna tabla existente. Se aplicó
en producción el 10/Dic/2026 con `npm run db:deploy`, con autorización del usuario. Después se
reinició el servidor de desarrollo: «Homologación de campos ICA» abre vacía (con «Agregar
homologación») y el listado de AutoReteICA abre sin cargues. No se guardó ninguna homologación ni se
creó ningún cargue.

Al desplegar, la migración va **antes** que el código: con el código de esta fase y sin la tabla, la
lectura de documentos nuevos falla. Aplicarla primero no afecta lo desplegado, porque solo agrega una
tabla que el código anterior no usa.

### Validación

- `npx prisma validate` y `npx prisma generate`: OK; `migrate diff` solo crea la tabla, el índice y la FK.
- `npx tsc --noEmit` y `npm run lint`: en verde.
- `npx vitest run src/lib/ayuda src/lib/impuestos src/components`: 46 archivos, 679 pruebas en verde
  (AutoReteICA: 11 archivos, 235 pruebas, con la IA simulada con `vi.mock`).
- `npm run test`: 11 fallos en 7 archivos, todos conocidos o por tiempo: chevron, deducir-lectura (2),
  `marca.test.ts` por `#303` en dos archivos ajenos, `glifos` e ingesta `.xlsb` por tiempo,
  `novedades/pdf.test.ts` y `alcance-antes-del-detalle.test.ts` (5) por tiempo con la suite completa;
  las tres últimas pasan solas.
- `npm run build` con un `DATABASE_URL` falso: OK; aparecen `/config/homologacion-ica` e
  `/impuestos/autoreteica/[id]/declaraciones/[declaracionId]`.

### No verificado

- «Revisar» no se ha abierto: no hay ninguna declaración cargada. Tampoco se probaron las escrituras
  de confirmar, pasar de municipio o la homologación (la app local escribe en producción).
- El PDF de la ventana aparte sí quedó comprobado fuera de la app: Chrome en Windows muestra un PDF
  de prueba servido con las mismas cabeceras del original (`CABECERAS_ARCHIVO_PRIVADO`, con
  `sandbox`, más la CSP global con `object-src 'none'`) y `Content-Disposition: inline`. Falta verlo
  con una declaración real dentro de la app.
- La precedencia y los controles se probaron con lecturas armadas a mano (cifras de la sección 8 del
  PROMPT), no con la IA real.

### Lo que falta

- Probar «Revisar» y «Confirmar» con declaraciones reales (cargarlas crea datos y gasta IA: con
  permiso del usuario).
- Fase 4: completitud, vistas, Excel y la release minor.

## Fase 4 · Completitud, vistas y Excel

### Qué trae

- **Completitud** (`completitud.ts`, lógica pura): por cada municipio **activo** del cargue, los
  períodos esperados hasta el corte según su periodicidad en el cargue (`periodosEsperados`: a agosto,
  8 mensuales o 4 bimestrales). Cada período queda en uno de cuatro estados, en este orden:
  1. **Completo** (verde): al menos una declaración confirmada del período. Si además tiene causal,
     sigue completo y la causal se ve y se puede quitar.
  2. **Por confirmar** (ámbar): solo declaraciones por confirmar, aunque haya causal (el documento
     contradice la causal y hay que confirmarlo o descartarlo).
  3. **Sin declaración** (verde): sin declaraciones y con la causal registrada. Cuenta como resuelto.
  4. **Falta** (magenta): nada de lo anterior.
- Cuentan las declaraciones del cliente y el año no descartadas, hayan entrado por este cargue o por
  otro (D3). La autorretención en 0 no cambia nada: la declaración cuenta.
- **Correcciones**: entre las confirmadas del período, (1) una corrección que dice qué número corrige
  (`numero_corregido`, comparado sin ceros a la izquierda ni signos) reemplaza a la de ese número y a
  las correcciones anteriores del mismo número: la cadena 001 → 002 → 003 deja la 003; (2) una
  corrección que no se puede encadenar reemplaza a la más reciente anterior del mismo establecimiento
  o, si ella o todas las anteriores no dicen establecimiento, a la más reciente del período; (3) las
  que quedan son establecimientos distintos y **se suman**. «Más reciente» es por la fecha de
  confirmación (o de carga) y luego por id.
- **Fuera de los períodos esperados** (se listan aparte, con el motivo, y no cuentan): sin período;
  de un municipio que no está en el cargue; posterior al corte; de otra periodicidad que la del
  municipio en el cargue (una mensual en un municipio bimestral); de un mes que no cierra un período
  esperado. Las de un municipio **retirado** no se listan como fuera: van con el municipio retirado.
- **Municipios retirados**: aparte, con motivo, quién y cuándo, y los documentos del año; no entran
  en los totales ni en los valores.
- **Resumen**: «N de M períodos completos · K por confirmar · J municipios sin documentos». N cuenta
  completos y sin declaración; K, los períodos que solo tienen por confirmar; J, los municipios
  activos sin ninguna declaración del año no descartada (aunque todos sus períodos tengan causal).
- **Valores** (`valoresIca`): por municipio activo y período esperado, los campos de dinero 1 a 8
  (con 6.1, 6.2 y 6.3) y la ReteICA a terceros de las confirmadas que cuentan, sumadas con aritmética
  exacta en centavos (BigInt) sobre las columnas materializadas (D7, nunca el JSON). «No viene» o
  sin valor queda vacío (null), no 0; una suma con todo vacío queda vacía. Acumulado por municipio y
  total del cargue. Fechas: vencimiento (campo 9) del Excel de `vencimiento_ica`, con la fecha límite
  leída del formulario solo como referencia; presentación y pago, la más reciente entre las que
  cuentan; radicado, los números unidos.
- **Días** = fecha de presentación − vencimiento del Excel, en días calendario. **Positivo = tarde**
  («3 días tarde»), 0 = «El mismo día», negativo = antes («2 días antes»). Sin alguna de las dos
  fechas, vacío. La fecha límite leída del formulario no se usa para los días.
- **Pantalla del cargue**: pestañas «Municipios», «Completitud» (el número cuenta los que faltan) y
  «Valores». Debajo de los datos del cargue, el resumen; arriba, «Descargar Excel».
  - «Completitud»: leyenda de colores; matriz con una fila por municipio y una columna por mes hasta
    el corte (el bimestre ocupa sus dos meses; un mes que no cierra período lleva «—»); cada celda
    con `CLASES_NIVEL`/`ICONO_NIVEL`, su estado y las marcas «Corrección», «N establ.», «+N por
    confirmar», «Con causal»; a la derecha «N de M», faltan y por confirmar. Un clic abre el período
    (modal, se cierra con la X): estado, vencimiento, declaraciones (cuenta / la reemplaza una
    corrección / por confirmar, con «Ver» o «Revisar»), la causal con «Quitar la causal», el formulario
    para registrarla y, si falta, «Agregar documentos» del municipio. Bajo cada municipio, «Retirar del
    cargue». Debajo, los municipios retirados (con «Volver a incluir») y las declaraciones fuera de
    los períodos, en avisos azul claro.
  - «Municipios»: el estado «Retirado» muestra el motivo; cada fila activa trae «Retirar» y cada
    retirada «Volver a incluir».
  - «Valores»: tabla por municipio y período con los 11 importes, 9 vencimiento (y la del formulario
    si es otra), 10 presentación, días, 11 pago, 12 radicado; acumulado por municipio y total.
- **Listado**: columnas nuevas «Completos» («61 de 84», en verde si están todos) y «Por confirmar»
  (períodos). «Municipios» cuenta los activos del cargue; «Declaraciones del año» queda sin el sufijo
  de por confirmar.
- **Excel** (`src/lib/export/autoreteica.ts`, con `escribirLibroMarca`), descargado por
  `GET /api/impuestos/autoreteica/cargues/[id]/excel`:
  - Hoja **«Completitud»**: título, cliente/NIT/año/corte, el resumen; una fila por municipio activo
    (Municipio, Departamento, Periodicidad, un mes por columna hasta el corte —el bimestre combinado
    en sus dos meses, con relleno verde/ámbar/magenta según el estado y el texto de la celda—,
    Completos, Por confirmar, Faltan); después «Municipios retirados de este cargue (no entran en los
    totales)» y «Fuera de los períodos esperados (no cuentan)». Paneles inmovilizados.
  - Hoja **«Declaraciones»**: una fila por declaración no descartada del cliente y el año (municipio,
    período, confirmadas primero): Municipio, Departamento, Período, Clase, Tipo, Corrige el n.º,
    Establecimiento, Estado, los campos 1 a 8 (formato `#,##0.00`), 9 vencimiento (Excel), 10
    presentación, 11 pago (fechas reales `dd/mm/yyyy`), 12 radicado, ReteICA a terceros, fecha límite
    del formulario, «Días (presentación menos vencimiento)», «Cuenta en la completitud» (Sí / Sí, se
    suma con los otros establecimientos / No, con el motivo) y Archivo.
- **Acciones** (`autoreteica-cargues.ts`): `registrarPeriodoSinDeclaracionIca`,
  `quitarPeriodoSinDeclaracionIca`, `retirarMunicipioCargueIca`, `volverAIncluirMunicipioCargueIca`.
  Todas con bitácora (cliente en `clientId`) y `revalidatePath` del layout de AutoReteICA (la causal
  y el retiro cambian también el listado y la causal, los otros cargues del año). El reporte
  ejecutivo las ubica, con la descarga del Excel, en `impuestos_municipales`.

### Decisiones que el diseño no fijaba

- La causal es del cliente y del año (tabla aparte, `periodo_sin_declaracion_ica`), no del cargue:
  como las declaraciones, la comparten precierre y cierre. Registrarla de nuevo reemplaza la anterior
  (queda en la bitácora con «reemplazó la anterior»).
- No se registra causal en un período con una declaración confirmada que cuenta en la periodicidad
  del cargue, ni en un período no esperado ni en un municipio retirado o fuera del cargue. La causal
  pide al menos un carácter y hasta 500 (Retención pide 10; aquí el diseño solo dice «no vacía»).
- «Por confirmar» gana sobre la causal y «Completo» gana sobre las dos (ver arriba).
- Una declaración con periodicidad distinta de la del municipio en el cargue no cuenta (fuera, «otra
  periodicidad»); una sin periodicidad leída se toma con la del cargue.
- Retirar pide motivo (hasta 300 caracteres) en un modal; volver a incluir es un botón directo y
  borra motivo, quién y cuándo (la bitácora conserva el retiro). Retirar no toca la configuración del
  cliente ni borra declaraciones o causales.
- «Por confirmar» del resumen y del listado cuenta **períodos** (los que solo tienen por confirmar), no
  documentos; un período completo con una más por confirmar lo muestra en la celda («+1 por
  confirmar») pero no suma ahí.
- Valores: solo las confirmadas que cuentan; las por confirmar no suman hasta confirmarse. Con varios
  establecimientos, presentación y pago son la fecha más reciente y el radicado une los números.
- Sin vencimiento cargado en el Excel de vencimientos no hay días (la fecha límite del formulario
  queda como referencia en la vista y en el Excel).
- La descarga del Excel se registra como exportación («EXPORTÓ EXCEL DEL CARGUE AUTORETEICA») con el
  resumen en el detalle.

### Archivos

Nuevos:

- `prisma/migrations/20261211090000_autoreteica_completitud/migration.sql`
- `src/lib/impuestos/autoreteica/completitud.ts` (+ `.test.ts`, 18 pruebas: los casos del diseño y
  MEDIPIEL a septiembre anonimizado).
- `src/lib/export/autoreteica.ts` (+ `.test.ts`, 5 pruebas).
- `src/app/api/impuestos/autoreteica/cargues/[id]/excel/route.ts`
- `src/app/(app)/impuestos/autoreteica/[id]/completitud-client.tsx`

Modificados:

- `prisma/schema.prisma` (`PeriodoSinDeclaracionIca` y su relación en `MunicipioIca`).
- `src/lib/impuestos/autoreteica/`: `cargues-servidor.ts` (datos de la completitud, el listado y el
  Excel), `pantalla.ts` (tipos).
- `src/app/actions/autoreteica-cargues.ts`, `src/lib/definitions.ts` (cuatro esquemas Zod).
- `src/app/(app)/impuestos/autoreteica/`: `cargues-client.tsx`, `page.tsx`, `[id]/page.tsx`,
  `[id]/cargue-client.tsx`, `[id]/tabs.ts`.
- `src/lib/auditoria/reporte-ejecutivo/alcance.ts` (+ `.test.ts`).
- `src/lib/ayuda/fichas/autoreteica.ts` (listado y cargue: pestañas «Completitud» y «Valores»,
  causal, retirar, volver a incluir, Excel, estados y preguntas).
- `docs/alertas-niveles.md` (fila de AutoReteICA).

### Permisos

Sin permisos nuevos (no hay `db:sync:rbac` pendiente):

- Ver la completitud, los valores y descargar el Excel: `impuestos:ver` con alcance de lectura sobre el
  cliente (la ruta lo reverifica, y responde 404 si el cliente no está en la cartera).
- Registrar o quitar la causal, retirar o volver a incluir un municipio: `impuestos:cargar` con
  alcance de escritura.
- Todo con el módulo `impuestos_municipales` publicado para el rol.

### Migración

`20261211090000_autoreteica_completitud` se generó con `prisma migrate diff --from-schema … --to-schema
… --script`, sin conectarse a la base. Crea solo la tabla `periodo_sin_declaracion_ica`, su índice
único (`cliente_id`, `municipio_id`, `anio`, `mes_final`) y la llave foránea a `municipio_ica` con `ON
DELETE RESTRICT`; el cliente y el usuario van como FK suaves. No toca ninguna tabla existente: retirar
un municipio usa las columnas que `cargue_ica_municipio` ya tiene (`estado`, `motivo_retiro`,
`retirado_por`, `retirado_en`). Se aplicó en producción el 11/Dic/2026 con `npm run db:deploy`, con
autorización del usuario. Después se reinició el servidor de desarrollo y el listado de AutoReteICA
volvió a abrir; no hay cargues, así que la completitud y los valores no se han visto con datos.

Al desplegar, la migración va **antes** que el código: con el código de esta fase y sin la tabla, el
listado y la pantalla del cargue fallan al leer las causales. Aplicarla primero no afecta lo
desplegado.

### Validación

- `npx prisma validate` y `npx prisma generate`: OK; `migrate diff` solo crea la tabla, el índice y
  la FK.
- `npx tsc --noEmit` y `npm run lint`: en verde.
- `npx vitest run src/lib/impuestos src/lib/ayuda src/lib/export src/components
  src/lib/auditoria/reporte-ejecutivo src/lib/rbac`: 89 archivos, 1.167 pruebas en verde.
- `npx vitest run src/lib/marca --testTimeout=120000`: solo falla lo conocido (`#303` en
  `src/lib/ayuda/fichas/modulos.ts:367` y `src/lib/numero-borrador.ts:6`, ajenos a esta fase).
- `npm run test`: 6 fallos en 5 archivos, todos conocidos o por tiempo (495 archivos en verde):
  chevron, deducir-lectura (2, ENOENT), `marca.test.ts` por `#303`, `glifos` e ingesta `.xlsb` por
  tiempo. `glifos` pasa solo con `--testTimeout=120000`.
- `npm run build` con un `DATABASE_URL` falso: OK; aparece
  `/api/impuestos/autoreteica/cargues/[id]/excel`.

### No verificado

- Solo se abrió el listado (vacío). La matriz, los modales, la vista de valores y la descarga del
  Excel no se han visto en pantalla, porque no hay cargues ni declaraciones confirmadas; el Excel solo
  se comprobó leyendo el libro generado en las pruebas.
- Los casos se probaron con declaraciones armadas a mano (cifras de la sección 8 del PROMPT y MEDIPIEL a
  septiembre, anonimizado), no con declaraciones reales confirmadas.

### Lo que falta

- Probar en pantalla, con declaraciones reales confirmadas: la matriz, registrar y quitar una causal,
  retirar y volver a incluir un municipio, la vista de valores y el Excel.
- La release minor (la prepara quien encarga, con permiso del usuario) y su publicación en Novedades.

## Ajuste · Nombres de los campos y saldos a favor (12/Dic/2026)

Con los formularios de 27 municipios de MEDIPIEL y BOSI a la vista, el usuario aprobó nombres más
cortos, como los imprime la mayoría, y tres cambios de fondo:

- **Nombres**: 4 «Base gravable», 5 «Autorretención de industria y comercio» (con una nota para la
  declaración de ICA en los dos), 6.2 y 6.3 «Autorretención de sobretasa…», 8 «Menos: retenciones que
  le practicaron», 10 y 11 «Sanción por…», 12 «Intereses de mora» y 13 «Total a pagar».
- **La ReteICA a terceros es el campo 7.** Sigue pidiéndose solo en retención y autorretención; en las
  demás clases sale en «Revisar» como «No se pide». Lo que restaba pasa al 8 y lo demás corre dos.
- **Dos campos nuevos**: 9 «Menos: saldo a favor del período anterior» (resta; antes iba en «Otro
  valor que resta») y 14 «Saldo a favor de esta declaración» (no entra en la suma; antes iba en «No se
  usa»). Un 14 que no es lo que resta por encima de lo que suma avisa en azul claro (`saldo_a_favor`),
  sin impedir confirmar.
- **El 9 y el 14 se piden como los demás** (decisión del usuario, después de la primera versión, en la
  que no se pedían): sin renglón salen en «Falta» hasta escribirlos o marcarlos «No viene», y entran en
  «Marcar los que faltan como «No viene»». Así un saldo a favor que el formulario trae no se queda en
  «No se usa» sin que nadie lo note. En una declaración ya confirmada, el campo de dinero que faltaría
  es uno que no se pedía al confirmarla: sale «No se pedía al confirmar» y el aviso de campos que
  faltan no se muestra (`controlesDeConfirmadaIca`). Las declaraciones por confirmar que ya estaban
  cargadas piden el 9 y el 14 al abrirlas.

Lo guardado usa la clave, no el número: las declaraciones confirmadas, las homologaciones y lo
marcado «No viene» siguen valiendo. En lo ya confirmado, el saldo a favor anterior quedó en «Otros
que restan» y las columnas nuevas quedan vacías; las homologaciones de un municipio que mandaban ese
renglón a «Otro valor que resta» siguen proponiéndolo hasta cambiarlas en Homologación de campos ICA.
El prompt de fábrica de la IA conoce las dos clasificaciones nuevas; si el prompt de AutoReteICA se
editó en la plataforma, hay que agregarlas a mano.

Migración `20261212120000_autoreteica_saldos_a_favor`: agrega `saldo_favor_anterior` y
`saldo_a_favor` (`DECIMAL(18,2)`, nulas) a `declaracion_ica_cargada`. Va antes que el código; aplicarla
primero no afecta lo desplegado.

## Ajuste · Reabrir una declaración confirmada y presentación futura (12/Dic/2026)

Pedido del usuario: corregir una declaración confirmada sin descartarla y volver a cargarla. El caso
que lo motivó: una fecha de presentación corregida a mano quedó en 07/09/2610 (por 2026) y se
confirmó.

- **«Reabrir»** (`reabrirDeclaracionIca`), en «Revisar» de una confirmada, junto a «Descartar», con un
  motivo obligatorio. La declaración vuelve a «Por confirmar» con todo lo guardado (renglones y su
  clasificación, lo escrito a mano, los «No viene», la cabecera); no se relee el archivo. Se borran
  quién y cuándo la confirmó y se guarda la última reapertura (quién, cuándo y por qué), que «Revisar»
  muestra arriba; en la lista «Por confirmar» dice «Reabierta». Queda en la bitácora («REABRIÓ
  DECLARACIÓN ICA», con el motivo).
- **Permiso**: el de descartar una confirmada, `impuestos:eliminar` (Senior, Gerente, Socio y
  administradores), además del acceso de escritura al cliente.
- **Mientras está reabierta** no cuenta como confirmada (Completitud, Valores, Oportunidad y el Excel
  solo toman las confirmadas) y deja de ser la fuente de los «No viene» que se proponen a la siguiente
  del municipio. Sus valores guardados no se borran: se reescriben al confirmar.
- **Al confirmar de nuevo**, los mismos controles. La homologación crea las que falten y actualiza las
  que se elijan, pero no vuelve a sumar usos a las que ya había contado la primera confirmación.
- **Control nuevo `presentacion_futura`** (impide confirmar, magenta): una fecha de presentación
  posterior a hoy (Colombia) no se acepta, porque una declaración presentada no puede tener fecha
  futura. El contexto de los controles lleva `hoy` (en «Revisar» y al leer el archivo); sin él no se
  compara.

Migración `20261212160000_autoreteica_reabrir_declaracion`: agrega `reabierta_por`,
`reabierta_por_id`, `reabierta_en` (`TIMESTAMPTZ(3)`) y `motivo_reapertura`, nulas, a
`declaracion_ica_cargada`. Va antes que el código; aplicarla primero no afecta lo desplegado.

## Ajuste · Homologación de campos ICA en dos pestañas (12/Dic/2026)

Pedido del usuario: ver la homologación de dos formas, renglón por renglón y como un resumen de cómo
queda cada municipio, parecido a la tabla de campos de «Revisar». El caso que lo motivó: en Apartadó,
el 27 «Menos saldo a favor» y el 29 «Total saldo a favor» se habían aprendido antes de que existieran
los campos 9 y 14, y no había dónde verlo de una mirada.

- **«Por renglón»**: la lista de siempre. Los renglones que van a un campo llevan la raya azul a la
  izquierda y van en negrilla, como en «Revisar»; los de «No se usa», en gris. El inventario se ordena
  por municipio y, en cada uno, como el formulario (`compararRenglonHomologacionIca`): primero lo que no
  trae número, luego por número de renglón («2» antes que «10») y en el mismo renglón por rótulo,
  aparición y columna.
- **«Por campo»** (`resumenHomologacionIca`): con un municipio elegido, los campos en el orden de
  «Revisar» (datos de la presentación y valores, el total con su raya) y en cada uno los renglones que
  van a él, con el lápiz para cambiarlos. «Con renglón» (verde) o «Sin renglón» (azul claro: solo
  informa; puede que el formulario no lo traiga). El 1 dice «Del calendario de vencimientos». Los otros
  que suman o restan salen solo si algún renglón va a ellos. Al pie, cuántos van a «No se usa», con un
  enlace a «Por renglón» filtrado, y los que van a un campo en pausa. Sin municipio, una tabla con
  cuántos de los 15 campos con número (sin el 1) tiene cada municipio.
- El municipio elegido se conserva al cambiar de pestaña. Solo pantalla: sin migración ni acciones
  nuevas. La ficha de ayuda describe las dos pestañas y corrige la pregunta frecuente: una confirmada
  que quedó mal se reabre, ya no se descarta.

Después, a pedido del usuario, «Por renglón» abre igual que «Por campo»: con la lista de municipios
(`MunicipiosHomologados`, compartida por las dos pestañas). Al pulsar uno se ven sus renglones sin la
columna Municipio, con «Todos los municipios» para volver (`EncabezadoMunicipio`, también en «Por
campo»). Sin municipio, escribir en el buscador o elegir un campo muestra los renglones de todos los
municipios que coinciden, con la columna Municipio, para seguir buscando en todos.

Después (13/Dic/2026), a pedido del usuario, las pestañas se llaman «Renglones del formulario» (antes
«Por renglón») y «Campos de la declaración» (antes «Por campo», el mismo nombre de la tabla de
«Revisar»). Solo cambian los nombres.

## Ajuste · Sanciones por posición y su tipo (13/Dic/2026)

Pedido del usuario: las sanciones vienen separadas de muchas formas (extemporaneidad, corrección, otras)
y con los campos 10 «Sanción por extemporaneidad» y 11 «Sanción por corrección» el renglón de una
misma sanción cambiaba de campo según su tipo, así que la homologación no lo resolvía y cada sanción
única pedía elegir el campo. Ahora:

- **El 10 es «Sanción 1» y el 11 «Sanción 2»** (`sancion_1`, `sancion_2`): la primera y la segunda
  sanción del formulario, sea cual sea su tipo; con una sola, el 10. La lectura las ordena por
  posición (`ordenarSancionesIca`): cuentan los renglones que la IA propuso como sanción y los de
  rótulo de sanción que dejó sin campo con un importe (un título sin valor no corre la posición); las
  columnas de un mismo renglón van juntas y una tercera va a «Otro valor que suma». La homologación ya
  no trata la extemporaneidad y la corrección como iguales: la 1 y la 2 son campos distintos.
- **El tipo de cada sanción con valor** (`sanciones.ts`): extemporaneidad, corrección, inexactitud,
  por no declarar u otra (con cuál, hasta 80 caracteres). Se elige en «Revisar», en la fila de la
  sanción en «Los campos de la declaración», y viaja en la cabecera (`tiposSancion`) con el guardado
  automático. Se guarda solo el de las sanciones con valor.
- **Control `sancion_tipo`** (impide confirmar, ámbar): una sanción con valor sin tipo, o «Otra» sin
  cuál. Reemplaza «Una sola sanción». Su enlace lleva a los campos.
- **El tipo marcado en el formulario** (`tipoSancionMarcado`) ya no clasifica el renglón: junto a la
  lista dice «El formulario marca …» con «Usarlo».
- **Valores y Excel**: debajo del valor de cada sanción, su tipo (con varios establecimientos, los
  distintos); la hoja «Declaraciones» trae «Tipo de la sanción 1 (10)» y «Tipo de la sanción 2 (11)».
- **Lectura con IA**: las instrucciones de fábrica piden la primera sanción como `sancion_1` y la
  segunda como `sancion_2`. Si el prompt «declaracion_ica» se editó en Configuración, la edición
  manda y hay que ajustarla a mano. Las lecturas guardadas con las claves de antes se leen con
  `parsearLecturaGuardadaIca`.

Migración `20261213100000_autoreteica_sanciones_por_posicion`: agrega `sancion_1`, `sancion_2`,
`tipo_sancion_1`, `cual_sancion_1`, `tipo_sancion_2` y `cual_sancion_2` a `declaracion_ica_cargada` y
pasa lo guardado. En cada declaración, de las dos sanciones de antes es la 1 la de renglón más arriba
(si solo una tiene renglón, esa; sin renglones, la extemporaneidad): así cambian sus renglones, sus
valores confirmados, sus «No viene» y lo corregido a mano. Las confirmadas con una sanción mayor que 0
guardan su tipo (el del campo en que estaba), y también las reabiertas, que conservan lo confirmado;
las demás por confirmar, solo si quien revisaba lo eligió a mano. En la homologación de cada municipio, la 1 es la del renglón visto con el número menor. Al final
borra `sancion_extemporaneidad` y `sancion_correccion`: el código desplegado antes de esta versión
deja de leer las declaraciones ICA hasta desplegar.

## Ajuste · Renglón leído sin rótulo (13/Dic/2026)

Caso real: en Envigado (MEDIPIEL) se confirmaron el BM1 y el BM2 con «19.2 Total ingresos gravables» → 4
y «19.3 Total autorretención» → 5, pero el BM3 y el BM4 no llegaron homologados: la IA leyó esos dos
renglones con su valor y **sin rótulo**. La llave de un renglón sin rótulo es «RENGLON 19 2|columna|n»
y no coincide con la del rótulo. El BM5 los trae con rótulo y sí llega homologado.

- **Nuevo paso en la precedencia** (`proponerCampoIca`, `mismoRenglonSinRotuloIca`): después de la
  casi igual, si al renglón leído o a la homologación les falta el rótulo, cuenta la homologación del
  mismo municipio con el mismo número de renglón (el «renglón visto», que ya se guardaba) y la misma
  columna, si todas coinciden en el campo. Se propone como «Parecido a lo homologado». Con rótulo en
  los dos manda el rótulo, porque el número cambia cuando el municipio renumera.
- **Solo en el municipio**: un renglón sin rótulo ya no se propone desde otro municipio con la misma
  llave «RENGLON …», porque el número no dice lo mismo en otro formulario.
- Las declaraciones por confirmar toman la propuesta al abrirse; lo clasificado a mano no cambia. Al
  confirmar, el renglón sin rótulo queda homologado con su llave «RENGLON …» y su número.

Sin migración: `HomologacionIca` trae ahora `renglon` (de `renglon_visto`).

## Ajuste · «Descartar seleccionadas» (13/Dic/2026)

Pedido del usuario: escoger todas las por confirmar y descartarlas de una vez. En la lista «Por
confirmar», junto a «Confirmar seleccionadas», el botón **«Descartar seleccionadas (N)»** usa las mismas
casillas (la del encabezado escoge todas las que se ven; filtrar no suelta lo escogido). Abre una
ventana con la lista de las escogidas y «Sí, descartar las N».

- Acción `descartarDeclaracionesIca` (`impuestos:cargar` con alcance sobre el cliente del cargue):
  solo las por confirmar del cliente y el año del cargue, una por una con
  `updateMany({ id, estado: "por_confirmar" })`, sin transacción larga. La que entretanto se
  confirmó o se descartó no se toca y el mensaje lo cuenta.
- Cada descarte queda en la bitácora como «DESCARTÓ DECLARACIÓN ICA», con «con «Descartar
  seleccionadas»» en el detalle.
- Las confirmadas se siguen descartando una por una en «Confirmadas» (piden `impuestos:eliminar`).

## Ajuste · Retirar descarta las declaraciones del municipio (13/Dic/2026)

Pedido del usuario: al retirar Envigado del cargue, sus declaraciones seguían en «Por confirmar» y en
«Confirmadas». Se le presentó la opción de solo ocultarlas en el cargue y prefirió descartarlas.

- `retirarMunicipioCargueIca`, en una transacción, marca el municipio «retirado» y descarta todas
  sus declaraciones del cliente y el año sin descartar (por confirmar y confirmadas), cada una con
  `updateMany({ id, estado })`: si una cambió entretanto, no se retira nada.
- Con confirmadas pide además `impuestos:eliminar` (la misma regla que descartarlas una por una);
  sin él, devuelve el motivo. El modal lo anticipa: con el permiso, un aviso ámbar dice cuántas se
  descartan («Retirar y descartar sus N declaraciones», botón rojo); sin él, el aviso es magenta y el
  botón no se habilita. Los conteos salen de `cargue.municipios` (documentos y por confirmar).
- Bitácora: el retiro dice cuántas se descartaron (por confirmar y confirmadas), y cada declaración
  queda como «DESCARTÓ DECLARACIÓN ICA» con «al retirar el municipio del cargue · motivo: …».
- Las declaraciones son del cliente y el año: también dejan el otro cargue del año. «Volver a
  incluir» no las devuelve (se cargan otra vez). Las causales, la homologación aprendida y la
  configuración del cliente no cambian.
- Un municipio retirado antes de este cambio conserva sus declaraciones: para descartarlas, volver a
  incluirlo y retirarlo otra vez. En «Completitud», cada retirado dice cuántas declaraciones del año
  le quedan sin descartar (o «sin declaraciones del año»).

## Ajuste · «Borrar homologación» de un municipio (13/Dic/2026)

Pedido del usuario: borrar la memoria de lo homologado de un municipio, advirtiendo que se borra de las
dos pestañas.

- En la lista de municipios de `/config/homologacion-ica` (la misma en «Renglones del formulario» y
  en «Campos de la declaración»), quien tiene `impuestos:configurar` ve «Borrar homologación» en
  cada municipio. La ventana dice cuántos renglones se borran (campos con renglón y «No se usa»),
  que desaparecen de las dos pestañas y que no se puede deshacer; el botón rojo dice «Sí, borrar los
  N renglones».
- Acción `borrarHomologacionMunicipioIca` (`BorrarHomologacionMunicipioIcaSchema`: municipio y la
  cantidad vista en pantalla): si el municipio tiene otra cantidad de renglones, no borra nada y pide
  recargar. Borra con `deleteMany` por los ids leídos.
- Bitácora «BORRÓ LA HOMOLOGACIÓN ICA DEL MUNICIPIO», con cada renglón: «rótulo» (columna) → campo
  (veces usada), para poder reconstruirla a mano si hiciera falta.
- Las confirmadas no cambian. Al abrir una por confirmar del municipio, la precedencia propone desde
  otros municipios o la IA; lo clasificado a mano («usuario») se conserva.

## Ajuste · «Leer de nuevo con el modelo capaz» (13/Dic/2026)

Pregunta del usuario: ¿un botón para releer con IA cuando lee mal (Envigado BM3 y BM4)? BM3 se leyó
con el modelo rápido (claude-sonnet-5-5): los valores de 19.2 y 19.3 estaban bien, pero llegaron sin
rótulo (ya resuelto: se homologan por su número) y «19.1 Total ingreso» salió en 8.882.000. La lectura
es determinista (`ajustesDeterministas`), así que releer con el mismo modelo, o descartar y volver a
cargar, da lo mismo: la cascada solo pasa al capaz si un control con `releer` falla.

- `leerDeclaracionIcaConIA(..., { soloCapaz: true })` lee una vez con `MODELO_EXTRACCION`, sin
  el rápido.
- La lectura y evaluación de un archivo de `importarDeclaracionIca` pasó a
  `leerArchivoDeclaracionIca` (homologación, vencimiento, otras del período con `excluirId`,
  «No viene» de la última confirmada y consumo de IA), y la cabecera y los renglones a guardar a
  `datosCabeceraLeidaIca` y `datosCampoLeidoIca`: los usan la carga y la relectura.
- `releerDeclaracionIcaConModeloCapaz` (`ReleerDeclaracionIcaSchema`, `impuestos:cargar` con
  alcance): solo por confirmar del cliente y año del cargue, con original, si no se leyó ya con el
  capaz. Baja el original del almacén y verifica tamaño y huella; la periodicidad sale del cargue,
  del cliente o de lo leído. Si la IA no lee o rechaza, no cambia nada. En una transacción
  (`updateMany` por id, estado y modelo anterior) reemplaza cabecera, período, `lectura_json`,
  `modelo_lectura`, `controles_json` y los renglones, y limpia `corregido_a_mano`,
  `campos_ausentes` y los tipos de sanción. Bitácora «LEYÓ DE NUEVO DECLARACIÓN ICA CON EL MODELO
  CAPAZ» con el modelo de antes y el de ahora.
- «Revisar»: el botón va junto a «Pasar a otro municipio»; deshabilitado, con el motivo, si ya se
  leyó con el capaz o no hay original. Antes de abrir la ventana guarda lo pendiente; al terminar
  marca la pantalla como terminada (no guarda lo viejo) y recarga (la versión cambia y se monta de
  nuevo). La ventana advierte en ámbar si hay algo hecho a mano que se pierde. El encabezado ahora
  dice «Cargada por … el … · leída con <modelo>».
- Pruebas: `lectura-servidor.test.ts` (lee solo con el capaz; sin lectura, su motivo y su consumo).

## Ajuste · La columna de la homologación por su número (13/Dic/2026)

Envigado BM2 y BM4 llegaron con la base (4) y la autorretención (5) al doble, «listas para
confirmar»: la IA propuso el 16 y el 18, y la homologación del BM1 (confirmado) aplicó además el 19.2
y el 19.3. La homologación del BM1 tenía el 16 y el 18 en «No se usa», pero no se reconocieron: en el
BM1 la IA leyó la columna como «16» y en el BM2 como «16. Ingresos gravables del bimestre en el
municipio ($ COP)», y la llave es «rótulo | columna | aparición».

- `columnaComparableIca`: la columna normalizada que empieza por un número de renglón cuenta por ese
  número («16 INGRESOS GRAVABLES…» da «16»; «19 2 TOTAL» da «19 2»); las demás quedan iguales.
  `llaveComparableIca` arma la llave así. Las llaves guardadas no cambian: se compara al proponer.
- `proponerCampoIca`: el paso 1 («Homologado») toma la exacta o, si no, las del municipio con la
  misma llave comparable, si coinciden en el campo. Los pasos 2 a 4 (casi igual, sin rótulo y otros
  municipios) también comparan la columna así.
- `planHomologacionIca`: al confirmar, un renglón con la columna en texto suma uso a la homologación
  guardada con el número (o es conflicto si va a otro campo): no se crea otra. `planDeHomologacion`
  trae todas las del municipio. `homologacionesParaLlavesIca` y la revisión en lote buscan las de
  otros municipios con las llaves y sus formas comparables (`llavesParaBuscarIca`).
- Sin migración ni relectura: al abrir la BM2 y la BM4, el 16, el 17, el 18 y los «Total» pasan a
  «Homologado · No se usa» y el doble conteo desaparece.
- Pruebas: `homologacion.test.ts` («la columna por su número», con el BM1 y el BM2 de Envigado).

## Ajuste · Línea propia en el reporte para gerencia (15/Dic/2026)

- Con el módulo publicado, AutoReteICA tiene su familia en el reporte: «Impuestos · Municipios»
  (`municipales` en `metricas.ts`, módulo `impuestos_municipales` en `alcance.ts`). Toda acción
  que nombra el ICA o el cargue (`PATRON_MUNICIPALES`: «ICA» como palabra o «AUTORETEICA») va ahí
  antes que a Clientes, Administración u Otras acciones; las novedades del módulo y las visitas a
  `/impuestos/autoreteica`, `/config/municipios-ica` y `/config/homologacion-ica`, también.
- Se cuenta como los formularios DIAN: cargar o confirmar 10 declaraciones de un cliente el mismo
  día = 1 operación; el volumen de trabajo suma «declaraciones ICA cargadas» y «confirmadas».
- Metodología de uso 9 (`metodologia.ts`): los reportes guardados con la 8 se recalculan al
  generarlos de nuevo. Sale la lista de acciones ICA de `MODULO_POR_PREFIJO_ACCION`: la familia
  ya las ubica.
- Pruebas: `metricas.test.ts` (familia, volumen, módulo y rutas) y `alcance.test.ts` (sin cambios).

## Conciliación · Fase 1: ingresos por municipio (18/Dic/2026)

Decisiones de la reunión con Russell (17/Dic/2026): la base es toda la clase 4; se concilia el
acumulado de enero a la fecha de corte; primero el total de la empresa (formularios, auxiliar y
balance) y después cada municipio; si el ERP no trae el municipio, sale de una tabla centro de
costo → municipio que se va completando. El monto desde el que se explica una diferencia ($2.000)
es un parámetro más de «Parámetros de alertas».

### Qué trae

- **Pestaña «Conciliación»** del cargue (`conciliacion-client.tsx` y `auxiliar-modal.tsx`), con el
  número de municipios por explicar:
  - **Auxiliar de ingresos**: uno o varios `.xlsx` (p. ej. uno por mes), sin meses repetidos. Se
    proponen la hoja y las columnas (las del último archivo del cliente o las que se reconocen por su
    título) y se comprueban con una muestra. Con fecha, entra lo del año hasta el corte; sin fecha,
    quien lo adjunta indica los meses y los confirma. Dice qué meses faltan.
  - **Total de la empresa**: base declarada, auxiliar y balance cerrado a la fecha de corte (cuentas
    4), y de qué se compone la diferencia. Sus partes suman la diferencia al centavo.
  - **Por municipio**: hasta el último período que el municipio ya declara; los meses del bimestre
    abierto van aparte. Se abre por cuenta y por centro de costo.
  - **Ingresos sin declaración en el cargue**: solo informa; una ciudad escrita de otra forma se
    lleva a su municipio y queda recordada para el cliente.
  - **Ingresos sin municipio ni centro de costo**: por cuenta, lo que el archivo no ubica (p. ej.
    rendimientos financieros). Solo informa: asignar los centros no lo resuelve.
  - **Centros de costo**: tabla del cliente, a mano o por Excel (también el catálogo propio del
    cliente). Propone el municipio que nombra el centro, sin guardarlo.
- **Parámetro** `ica_ingresos_municipio` (`umbrales-alertas.ts`), $2.000 de fábrica.

### Reglas

- Solo cuentan las declaraciones confirmadas. Con un período por confirmar, sin declaración o
  confirmado sin la base, el municipio no muestra diferencia.
- Diferencia = auxiliar − declarado. Los ingresos van en positivo (crédito − débito); un archivo con
  el neto en negativo se voltea, y el aviso lo dice.
- No se suman las cuentas que agrupan a otras del mismo archivo.
- El municipio de la fila manda sobre el del centro de costo. Un nombre que tienen dos municipios se
  resuelve con los del cargue o con el departamento; si no, queda para asignar.
- Permisos: ver, `impuestos:ver`; adjuntar, quitar y asignar, `impuestos:cargar` con alcance de
  escritura. El archivo se sube por `/api/balance/archivo-temporal`, que pide `balance:crear`: hoy lo
  tienen los mismos roles.

### Archivos

- `prisma/migrations/20261218100000_autoreteica_conciliacion/migration.sql`: `auxiliar_ingreso_ica`,
  `auxiliar_ingreso_ica_renglon` y `ubicacion_ingreso_ica`. Aditiva; aplicada
  en producción el 18/Dic/2026.
- `src/lib/impuestos/autoreteica/`: `auxiliar-mapeo.ts`, `auxiliar-ingresos.ts` y `conciliacion.ts`
  (puros, con pruebas); `auxiliar-ingresos-servidor.ts` y `conciliacion-servidor.ts`.
- `src/app/actions/autoreteica-conciliacion.ts`; `src/lib/import/centros-ica.ts` (con pruebas);
  `src/app/api/impuestos/autoreteica/cargues/[id]/centros/route.ts`.
- `cargueConAlcanceIca` pasó de `autoreteica-cargues.ts` a `cargues-servidor.ts`: la usan las dos
  acciones.
- Fichas: `impuestos.autoreteica_cargue`, `impuestos.autoreteica`, `parametros.municipios_ica` y
  «Parámetros de alertas».

### Validación

- Lectura local, sin base de datos, de los dos formatos reales: el resumen de SAP con ciudad
  (49 ciudades; el total es igual al de su hoja «Balance») y los movimientos con centro de costo
  (872 mil filas, 81 centros, 24 s). Las partes suman la diferencia en los dos.
- La pestaña se probó en el navegador con datos inventados y las acciones simuladas.
- El 19/Dic/2026 se adjuntó en la app un auxiliar real de movimientos, reducido a las cuentas 4
  (6,2 MB; 268 mil filas): propuso las columnas, guardó en 14 s, dejó fuera lo posterior al corte y el
  total es el de la lectura local.

### No verificado

- Guardar una asignación de centros en la base, quitar un auxiliar y subir uno cercano a 60 MB.
- La diferencia de un municipio real con sus declaraciones confirmadas, y el cruce con un balance cerrado.

### Lo que falta

- El archivo original no se guarda: quedan su nombre, su huella y los ingresos sumados.
- Un auxiliar a diciembre no debe traer el asiento de cierre del año: dejaría en cero las cuentas 4.

## Conciliación · Fase 2: cuentas excluidas, marcas y Excel (19/Dic/2026)

### Qué trae

- **Cuentas excluidas de la base** (`exclusiones-client.tsx`): las cuentas 4 que el cliente no declara
  en el ICA, cada grupo con su explicación, referencia y soportes. Salen de todos los municipios y son
  la sexta parte de la diferencia total. Si el corte anterior del cliente excluyó cuentas que en este
  todavía entran, se traen con un botón, sin sus soportes.
- **Marcas por municipio**: las mismas piezas de Retención e IVA (`marca-modal.tsx` recibe las
  acciones con que guarda). Varias por municipio, cada una con su monto, y una que explica también a
  otros. Con lo que falta por debajo de `ica_ingresos_municipio`, el municipio queda «Explicada».
- **Hoja «Conciliación»** en el Excel del cargue, solo si hay auxiliar.

### Reglas

- El balance se compara con el auxiliar completo, también con las cuentas excluidas. Cuenta por cuenta:
  «Ajuste · Auxiliar frente al balance, por cuenta».
- Solo se marca un municipio con diferencia. Mientras no se pueda comparar, sus marcas se conservan y
  no piden nada; las de un municipio retirado siguen en Observaciones.
- Permiso: `impuestos:editar` con alcance de escritura. Los soportes se abren con `impuestos:ver`.

### Cómo se guarda

Sin migración. Todo va en `marca_cruce_modulo` con `modulo_codigo = 'ICA'`, el período del cargue
(`2026-08`), `dimension = 'control'` y una sola numeración:

| Qué | `clave` | Además |
|---|---|---|
| Marca de un municipio | `municipio:<id>` | Los otros municipios que explica, en `renglon_marca_cruce` |
| Exclusión de cuentas | `exclusion` | Sus cuentas, en `cuenta_no_modular_cruce` |

Son del cliente y del corte, no del cargue: al eliminarlo se conservan y reaparecen si se crea otra vez.

### Archivos

- `src/lib/impuestos/autoreteica/marcas-conciliacion.ts` (puro, con pruebas); `conciliacion.ts` y
  `conciliacion-servidor.ts`.
- `src/app/actions/autoreteica-marcas.ts`; `src/lib/export/autoreteica.ts`;
  `src/app/api/modulos/marcas/soportes/[id]/route.ts`, que reconoce el código `ICA`.

### Validación

- La pestaña se probó en el navegador con datos inventados y las acciones simuladas: excluir, editar,
  marcar dos municipios con la misma marca y la vista de solo lectura.
- El 19/Dic/2026 se guardó, se editó y se quitó una exclusión en un cargue real con auxiliar. Las
  partes siguieron sumando la diferencia al centavo y, al quitarla, las cuentas volvieron a la base.
- El 19/Dic/2026 se descargó el Excel de ese cargue desde la app: la hoja «Conciliación» coincide con la
  pantalla. La descarga mostró que los Excel pequeños salían con bytes ajenos de la memoria de Node; se
  corrigió en `cuerpoBinario` (`src/lib/modulos/respuesta-archivo.ts`), con su prueba.

### No verificado

- En la base: las marcas de un municipio (hacen falta declaraciones confirmadas), los soportes y traer
  las exclusiones del corte anterior.

## Ajuste · Base gravable calculada con la tarifa (19/Dic/2026)

Hay formularios que no traen la base gravable (4) y sí la autorretención por tipo. En Bucaramanga:
«Autoretención por venta de bienes», «por venta de servicios» y «Otras autoretenciones». La base se
despeja de esos renglones con la tarifa de cada uno.

### Qué trae

- En «Revisar», al marcar la base «No viene» se abre **«Calcular la base gravable»**
  (`BaseCalculadaModal` en `revisar-client.tsx`): se eligen de 1 a 3 renglones leídos
  (`MAX_FUENTES_BASE_ICA`) y se escribe la **tarifa por mil** de los que traen valor. La ventana
  muestra el factor (4,2 por mil = 0,0042) y la base de cada renglón.
- **base = Σ redondeo(valor × 1000 ÷ tarifa por mil)**, al peso, sobre los renglones con valor. Un
  renglón sin valor no suma ni pide tarifa; uno con valor y sin tarifa impide confirmar (control
  `base_tarifa`, ámbar). También lo impide un cálculo en 0 cuando la autorretención (5) tiene valor
  (`base_en_cero`, ámbar): pasa si el renglón recordado no está en la lectura y los demás vienen en 0.
- El campo queda en el estado «calculado»: «Calculada con la tarifa», con cada renglón en «De dónde
  sale». Al confirmar, `materializarCamposIca` guarda el resultado en la columna `base`: de ahí en
  adelante la completitud, la vista de valores, el Excel y la conciliación la tratan como cualquier
  base.
- **Lo que se recuerda**, sin tabla nueva (sale de las confirmadas):
  - los **renglones**, por municipio: los de la última declaración confirmada del municipio, de
    cualquier cliente (`ultimaConfirmadaIca`);
  - la **tarifa** de cada renglón, por cliente y municipio: la más reciente entre sus últimas 36
    confirmadas allí (`memoriaBaseCalculadaIca`). A otro cliente se le pide la suya.
  La propuesta (`proponerBaseCalculadaIca`) busca cada renglón en la lectura nueva por su llave, su
  llave comparable, un rótulo casi igual o el mismo renglón sin rótulo. El que no aparece queda en
  `sinEncontrar` y se avisa en azul claro (control `base_renglon`).
- Donde se ve después: «Calculada» bajo la base en la vista de valores; la columna «Base gravable (4)
  calculada» en la hoja «Declaraciones» del Excel; y una nota en el municipio de la conciliación con
  los períodos de base calculada.

### Reglas

- El cálculo solo vale mientras la base esté en «No viene». Si se le escribe un valor, se clasifica
  un renglón como base o se pulsa «Sí viene», se suelta.
- Definir o cambiar el cálculo pide `impuestos:editar` (motivo «el cálculo de la base gravable»).
  Quitarlo, o aceptar la propuesta como llega, no.
- Una propuesta completa no deja controles: la declaración se puede confirmar en bloque.
- `cambios.baseCalculada` es opcional: una pestaña abierta con la versión anterior no lo envía y el
  servidor conserva el cálculo que tenía.
- Pasar la declaración a otro municipio o leerla de nuevo borra el cálculo.
- La ventana no llega con renglones elegidos: el clasificado como autorretención (5) puede ser el
  total («5+6+7»), y la tarifa cambia por tipo. Los de la autorretención salen de primeros
  (`candidatosBaseIca`), porque la lectura trae también el año, el NIT o un teléfono.

### Cómo se guarda

Columna nueva, anulable, en `declaracion_ica_cargada`: `base_calculada` (JSONB; Prisma
`baseCalculada`).

```json
{ "fuentes": [{ "orden": 12, "llave": "…", "renglon": "5", "rotulo": "…", "columna": "IND Y CIO", "tarifaPorMil": 4.2 }],
  "sinEncontrar": [] }
```

Migración `20261219100000_autoreteica_base_calculada`, aplicada en producción el 19/Dic/2026: solo
agrega la columna. El código desplegado antes no la lee.

### Límite conocido

La base calculada es aproximada, porque el impuesto del formulario viene redondeado. Con 4,2 por mil,
$500 de redondeo en el impuesto son unos $119.000 de base por período. En la conciliación ese
municipio puede pasar del monto de `ica_ingresos_municipio` y pedir una marca. No se construyó una
tolerancia aparte para las bases calculadas.

### Archivos

- `src/lib/impuestos/autoreteica/base-calculada.ts` (puro, con pruebas); `revision.ts`,
  `revision-servidor.ts`, `completitud.ts`, `cargues-servidor.ts`, `conciliacion.ts`.
- `src/app/actions/autoreteica-cargues.ts`; `src/lib/definitions.ts` (`CambiosRevisionIcaSchema`).
- `revisar-client.tsx`, `completitud-client.tsx`; `src/lib/export/autoreteica.ts`.
- Ficha: `src/lib/ayuda/fichas/autoreteica.ts` («Calcular la base gravable» y los lugares donde se ve).

### Validación

- `npx tsc --noEmit` y las pruebas de `src/lib/impuestos`, `src/lib/export`, `src/lib/alertas` y
  `src/lib/ayuda`.
- Las pruebas usan un formulario inventado con la forma del de Bucaramanga
  (`BUCARAMANGA_TIPOS_JULIO` y `_AGOSTO` en `__fixtures__/declaraciones-ica.ts`).

- La ventana y el campo 4 se probaron en el navegador con datos inventados y las acciones simuladas:
  elegir, escribir la tarifa, usar, cambiar y quitar el cálculo, la propuesta de una declaración
  anterior, un renglón recordado que no está, y sin permiso para corregir.

- El 19/Dic/2026 se guardó un cálculo en una declaración real de Bucaramanga por confirmar, con los
  renglones 5, 6 y 7 de la columna «IND Y CIO» y tarifa solo en el 5. Dio lo esperado y, al recargar,
  seguía guardado.

- Con una declaración real confirmada, la base calculada quedó en «Valores» y el mes siguiente llegó con
  el cálculo propuesto.

## Ajuste · «Sin clasificar» a mano se recuerda como «No se usa» (19/Dic/2026)

Bucaramanga: en la primera declaración se dejaron «Sin clasificar» cuatro renglones que la IA había
propuesto para la ReteICA (7) y las retenciones a favor (8), porque el total del formulario ya los
trae. Al confirmar solo se guardaban los renglones con campo, así que en el mes siguiente la IA los
volvió a proponer y el 7 y el 8 llegaron con el detalle y el total.

- `planHomologacionIca`: un renglón sin campo con origen «usuario» (`sinClasificarAManoIca`) entra al
  plan como `no_se_usa`: crea la homologación, suma un uso si ya estaba así o es conflicto si estaba
  en otro campo (se pregunta en «Revisar»; en bloque queda por confirmar). El que nadie tocó y no
  tiene campo sigue sin guardarse. Vale para «Confirmar» y para confirmar en bloque.
- El renglón de la declaración confirmada queda como se dejó, «Sin clasificar».
- «Revisar»: bajo la lista de campos, «Al confirmar se recuerda como «No se usa» para el municipio».
- Sin migración. Lo que ya quedó homologado a un campo no cambia solo: se corrige en «Homologación de
  campos ICA» o al confirmar la siguiente con «Actualizar la homologación».
- Pruebas: `homologacion.test.ts` y `revision.test.ts`. El texto de «Revisar» se vio en el navegador con
  datos inventados. Con una declaración real confirmada, el mes siguiente llegó con esos renglones en
  «No se usa».

## Ajuste · El mismo rótulo con la columna en una sola lectura (19/Dic/2026)

Bucaramanga: las sanciones (11 a 14) y el total (15) se homologaron leídos sin columna. En un mes la IA
los leyó con la columna «TOTAL» y no se reconocieron, porque la columna es parte de la llave: la IA los
repartió de otra forma entre Sanción 1, Sanción 2 y «otro valor que suma».

- `proponerCampoIca`, paso 2 (después de la homologación exacta): el mismo rótulo y aparición del
  municipio, con la columna en una sola de las dos lecturas (`mismoRotuloSinColumnaIca`), se propone
  como «Parecido a lo homologado». Los demás pasos se corren un número.
- Solo si el rótulo va en una columna del documento (`rotulosDeUnaColumnaIca`) y todo lo homologado con
  ese rótulo va al mismo campo: en una fila de matriz (industria y comercio, avisos, bomberil, total) la
  columna dice qué valor es.
- Solo en el mismo municipio. Al confirmar se guarda también la llave con la columna leída.
- Sin migración ni relectura: las que están por confirmar lo toman al abrirlas.
- Pruebas: `homologacion.test.ts`.

## Ajuste · El radicado cuenta como constancia si la IA no responde (19/Dic/2026)

Itagüí: cuatro declaraciones del mismo formulario, todas con radicado y sin sello. En tres la IA dijo que
había constancia de presentación, por el radicado; en una dejó la respuesta en blanco y salió el aviso
«No se ve constancia de presentación».

- `normalizarDeclaracionIca`: si la IA no responde y no hay señales de borrador, el radicado impreso
  (`radicadoImpresoIca`) cuenta como constancia: «Constancia: Radicado …».
- Si la IA responde, manda su respuesta: con un «no» el aviso sigue.
- No cuentan «N/A» ni «0», el radicado de otra declaración (la que se corrige, la anterior, la inicial),
  una fecha de radicación ni el número del formulario, que puede venir preimpreso.
- Sin migración ni relectura: se calcula desde la lectura guardada al abrir la declaración y en la lista.
- Pruebas: `lectura.test.ts` y `controles.test.ts`.

## Ajuste · La DV impresa en 0 es una casilla sin diligenciar (19/Dic/2026)

Armenia imprime «Dv 0» en todos sus formularios (el diseño ya lo había visto también en Manizales) y cada
declaración salía con el aviso «La DV impresa (0) no es la del cliente».

- `dvDistintaIca`: compara la DV impresa con la del NIT del cliente y dice si es un 0 sin serlo.
- El control `dv` solo avisa si la DV impresa es otro dígito. Con 0, la fila «NIT y DV» de «Revisar»
  muestra el 0 tal como se leyó y cuál es la del cliente.
- Al cliente lo sigue identificando el núcleo del NIT: el documento de otro contribuyente se rechaza.
- Sin migración ni relectura. Pruebas: `controles.test.ts` y `revision.test.ts`.

## Ajuste · Aviso si el nombre del archivo dice otro período (19/Dic/2026)

Barranquilla marca el bimestre con una X dibujada sobre la lista de casillas: el texto del PDF trae las
seis como si ninguna estuviera marcada. Una declaración del bimestre 4 se leyó como bimestre 5, con «BIM
4» en el nombre del archivo, y solo salió el aviso de período posterior al corte. Un error hacia un
bimestre anterior no habría avisado.

- `periodoDistintoEnArchivo`: el período que dice el nombre, si no comparte ningún mes con el leído.
  Compara meses y no etiquetas: «BIMESTRE 3» en una mensual de junio no se contradice.
- Control `periodo_nombre` (azul claro, no impide confirmar). El nombre no cambia el período. Con el
  aviso, la declaración se confirma en «Revisar» y no en bloque desde la lista.
- No avisa si el período lo eligió el usuario, si salió del nombre o si el nombre no dice un bimestre o un
  mes con su nombre. «2026-09» no se compara: suele ser la fecha de presentación.
- `periodoDesdeTexto`: «bim 1-2026» es el bimestre 1 y no enero. Vale también para el texto impreso.
- `mesDePalabra`: reconoce las abreviaturas de tres letras o más. Cartagena imprime «JUL-AGOST»: se leía
  solo julio, que no cierra un bimestre. Y el mismo par de meses repetido en el texto es un bimestre.
- Sin migración. El aviso sale al abrir las que están por confirmar y en la lista. El período de una ya
  leída es el que se guardó: si quedó mal, se elige en «Cabecera».
- Pruebas: `municipios.test.ts`, `periodo.test.ts`, `controles.test.ts` y `revision.test.ts`. Comparado con los nombres de los 45
  archivos cargados, solo avisa en el caso que lo motivó.

## Ajuste · Un NIT mal leído con la razón social del cliente no se rechaza (19/Dic/2026)

Cartagena, bimestre 1: la declaración es una imagen de 555 × 716 píxeles. El NIT se leyó mal y el archivo
se rechazó como de otro contribuyente, sin guardar nada y sin una salida distinta de conseguir otra
imagen.

- `razonSocialDelClienteIca`: la razón social leída es la del cliente, sin contar tildes, puntos, espacios
  ni una letra de diferencia. La forma jurídica tiene que ser la misma si las dos la traen.
- Con otro NIT y la razón social del cliente, la lectura no se rechaza: control `nit_distinto` (azul claro,
  no impide confirmar, no entra en la confirmación en bloque). Motiva la relectura con el modelo capaz,
  como antes el rechazo, y gana la lectura que traiga el NIT bueno.
- Con otro nombre sigue rechazándose: el nombre comercial no identifica a nadie. Si el NIT difiere en una o
  dos cifras, el rechazo dice que puede ser la calidad y pide el PDF original o una imagen más grande.
- El NIT leído se guarda como se leyó; «NIT y DV» de «Revisar» muestra al lado el del cliente.
- El pedido a la IA sigue sin llevar el NIT del cliente: no se le sugiere la respuesta.
- Sin migración. Pruebas: `controles.test.ts`, `revision.test.ts` y `lectura-servidor.test.ts`.

## Ajuste · Aviso cuando falta la fecha de presentación (20/Dic/2026)

Cartagena no imprime la fecha de presentación. El campo 2 quedaba «Falta» o «No viene en el formulario»
sin que nada recordara escribirla, y sin ella «Oportunidad» no dice si la declaración se presentó a
tiempo.

- Control `sin_fecha_presentacion` (azul claro, no impide confirmar): no hay fecha de presentación.
  Sigue aunque el campo 2 esté marcado «No viene» y se va al escribir la fecha. Si se imprimió una que no
  se pudo convertir, sale el aviso `fecha_presentacion` de siempre y no este.
- «Revisar»: los dos avisos traen «Escribir la fecha», que lleva al campo con el cursor puesto.
- Con el aviso, la declaración se confirma en «Revisar» y no en bloque desde la lista.
- Sin migración. Pruebas: `controles.test.ts` y `revision.test.ts`.

## Ajuste · «No viene» recordado también en una declaración ya guardada (20/Dic/2026)

En Cartagena, el bimestre 4 se tocó en «Revisar» antes de confirmar el 2. El guardado automático dejó
sus `campos_ausentes` en una lista vacía, y una declaración con lista guardada (aunque vacía) ya no
recibía lo recordado de la última confirmada. Así, al confirmar el 2, el 4 seguía pidiendo los campos
que allí se marcaron «No viene». La homologación de los renglones sí llegaba: se aplica siempre a los
renglones que no tocó el usuario.

- `estadoDesdeGuardadoIca`: con `ausentesGuardados`, además de lo guardado se proponen los
  `ausentesAnterior` que siguen sin valor y sin «No viene» (`ausentesPropuestos`); si entre ellos
  está la base, también el cálculo recordado. Lo guardado no cambia.
- `revisionDeDeclaracionIca` y `controlesPorConfirmarIca` buscan la última confirmada del municipio
  para toda declaración por confirmar, no solo para las que nunca se guardaron: «Revisar» y la lista del
  cargue muestran lo mismo.
- Si el usuario quita un «No viene» propuesto y deja el campo sin valor, al volver se propone de nuevo:
  un campo que falta impide confirmar, así que no es un estado que haya que conservar.
- Sin migración. Pruebas: `revision.test.ts`.

## Ajuste · Explicación obligatoria de la diferencia en la suma (20/Dic/2026)

Pedido del usuario: cuando la suma de los campos no da el total a pagar, siempre se pide un
comentario, y sin él no se confirma (decidido el 20/Dic/2026 entre comentario y marca numerada: las
marcas de AutoReteICA van por cargue y corte, no por declaración).

- Migración `20261220100000_autoreteica_explicacion_suma`: columna `explicacion_suma` (texto, admite
  nulos) en `declaracion_ica_cargada`. Aditiva; el código desplegado antes no la lee.
- `EstadoRevisionIca.explicacionSuma` y `CambiosRevisionIca.explicacionSuma` (opcional: sin el dato no se
  toca). `limpiarExplicacionSumaIca` quita espacios y recorta a 1.000 caracteres.
- `explicarSumaIca` (en `controlesRevisionIca`): el control `suma` pasa a `bloquea` y se resuelve
  aquí (ámbar, en `SE_RESUELVEN_ELIGIENDO`) con « Explica la diferencia para confirmar.»; con
  explicación se vuelve `suma_explicada`, informativo, que `nivelAlertaControlIca` pinta en verde
  (`resuelta`). En la lectura (`evaluarLecturaIca`) sigue informativo, con `releer`.
- `controlesDeConfirmadaIca`: una confirmada sin explicación (anterior a la regla) solo avisa, «Se
  confirmó sin explicación».
- Se guarda solo mientras la suma no cuadre (`datosRevision`). «Leer de nuevo» y elegir otra
  declaración del archivo la borran, como lo demás hecho a mano.
- «Revisar»: recuadro «Diferencia en la suma» debajo de los controles, con el texto (o la explicación,
  solo lectura, en una confirmada); «Explicar la diferencia» lleva al campo.
- Excel del cargue, hoja «Declaraciones»: columna «Explicación de la diferencia en la suma».
- Pruebas: `revision.test.ts` y `export/autoreteica.test.ts`.

## Ajuste · La carga de vencimientos agrega los municipios que faltan (21/Dic/2026)

- Antes, una fila de un municipio que no estaba en el catálogo era un error: había que agregarlo
  primero en la pestaña «Municipios».
- Ahora `parseVencimientosIcaWorkbook` lo devuelve en `municipiosNuevos` con un id provisional
  negativo, que llevan sus filas; `importarVencimientosIca` lo crea en la misma transacción (clase
  sin definir, `creado_por` quien carga) y cambia el id provisional por el real.
- Pide el departamento: sin él no se sabe cuál es (hay homónimos). Si existe en otro
  departamento, la carga lo avisa.
- Si el nombre se parece al de otro del catálogo o del mismo archivo (`municipiosParecidos`, tipo
  «parecido»), es un error: casi siempre es el mismo mal escrito. Uno inactivo sigue siendo error.
- El resultado y la auditoría («IMPORTÓ VENCIMIENTOS ICA») dicen qué municipios se agregaron.
- Un vencimiento en el último mes del período, antes de que cierre, ya no es un error: se carga con
  un aviso (`venceAntesDelCierre`). Hay municipios que cobran el bimestre 06 en diciembre. Antes de
  ese mes sigue siendo error. Sin año de vencimiento, el último mes del período es del mismo año.
- Pruebas: `src/lib/import/vencimientos-ica.test.ts`.

## Ajuste · Los huecos de un calendario a medias salen por cargar (21/Dic/2026)

- «Por cargar» y las filas en blanco de la plantilla solo miraban los municipios que usan los
  clientes: a un municipio sin clientes con 10 de 12 meses no se le veía el hueco.
- `calendariosEmpezadosIca` suma los municipios activos con algún período cargado en el año y esa
  periodicidad. Uno sin períodos ni clientes, o inactivo, no se pide.
- Con un cliente elegido no cambia: solo cuentan sus municipios y su periodicidad.
- Pruebas: `src/lib/impuestos/autoreteica/vencimientos.test.ts`.

## Ajuste · Marca de completo o incompleto por municipio (21/Dic/2026)

- La pestaña «Municipios» del cargue decía «Con documentos» aunque faltara un período. La columna
  «Estado» pasa a «Períodos al corte»: «4 de 4» con el color de lo más grave que tenga el municipio y
  qué falta («Falta 1 por cargar · faltan 3 por confirmar»). «Retirado» sigue igual.
- `marcaMunicipioIca` (`completitud.ts`) la arma con la fila de `completitudIca`: los mismos conteos y
  colores (`NIVEL_ESTADO_PERIODO_ICA`) de «Completitud». Pulsar la de uno incompleto abre esa pestaña.
- Si el corte no cierra ningún período del municipio (enero en uno bimestral), «Sin períodos al corte».
- Pruebas: `completitud.test.ts`.

## Ajuste · «Confirmadas» llega contraída (21/Dic/2026)

- En la pestaña «Municipios» del cargue, la lista de confirmadas llega contraída, con su conteo en el
  título; se expande al pulsarlo. Al contraerla se conservan la búsqueda, los filtros y el orden. «Por
  confirmar» sigue siempre a la vista: es lo que falta por hacer.

## Ajuste · Valores de «Conciliación» con dos decimales (21/Dic/2026)

- La pestaña mezcla cifras con centavos (auxiliar, balance) y sin ellos (declaraciones). Sin decimales en
  las enteras, los miles de una fila no quedaban debajo de los de otra. Todos los valores van con dos
  decimales (`formatoCentavosIca`, en `numeros.ts`), como en el Excel.
- Las demás pestañas siguen con `formatoPesosIca`: son valores de las declaraciones, en pesos enteros.

## Ajuste · Auxiliar frente al balance, por cuenta (21/Dic/2026)

- Las cuentas excluidas son **una sola lista** para el auxiliar y el balance: es la misma cuenta en los
  dos. Las dos tarjetas dicen el total, lo que se resta por las excluidas y lo que queda en la base.
- Los totales se siguen comparando completos, porque el balance comprueba que al auxiliar no le falte
  nada. Si no coinciden, `compararBalanceIca` (`balance-ingresos.ts`, puro) dice en qué cuentas y
  `balance-client.tsx` las lista. Contraída si no queda nada por explicar.
- Si uno trae la cuenta más detallada que el otro, se comparan en la más corta que las contiene. Si
  ninguna cuenta está en los dos, la pantalla avisa que los códigos no son los mismos.
- Con el umbral `ica_ingresos_municipio`: si los totales coinciden, las cuentas solo informan; si no,
  cada una desde el umbral pide una marca. «Diferencia explicada» exige además que lo que quede sin
  explicar, sumado, no llegue al umbral.
- **Marcas**: `clave = 'balance:<cuenta>'` en `marca_cruce_modulo`, con las mismas acciones y sin
  migración. Una marca nueva puede explicar completas otras cuentas (`tambien`, en
  `renglon_marca_cruce`): el auxiliar que llega solo con las 41 deja muchas 42 con la misma razón. Una
  marca de cuenta no explica un municipio, ni al revés. Las de una cuenta que ya no está, o sin balance
  con qué comparar, se conservan en Observaciones.
- En el Excel: la sección «Auxiliar frente al balance, por cuenta» y «Marcas de las cuentas frente al
  balance».
- Pruebas: `balance-ingresos.test.ts` y `export/autoreteica.test.ts`.

## Ajuste · «Oportunidad» dice «días calendario» (21/Dic/2026)

- El cálculo no cambia: siempre fueron días calendario. Ahora lo dicen la columna «Cumplimiento»
  («A tiempo · 2 días calendario antes», «Tarde · 3 días calendario»), el texto de la pestaña y la
  columna del Excel, «Días calendario (presentación menos vencimiento)».

## Ajuste · Adjuntar el auxiliar en un sitio http (21/Dic/2026)

- El servidor se abre por `http://`, donde el navegador no tiene `crypto.randomUUID`. «Adjuntar
  auxiliar» la llamaba directo: al elegir el archivo fallaba sin avisar y la ventana seguía en
  «Ningún archivo seleccionado». En localhost funcionaba.
- Ahora usa `generarUuidV4Cliente` (`lib/balance/uuid-cliente.ts`), igual que la carga del balance. Se
  corrigió lo mismo en los movimientos por tercero y en «Agregar parte» de un borrador de balance.
- Prueba: `uuid-cliente.test.ts` falla si una pantalla vuelve a llamar `crypto.randomUUID` directo.
