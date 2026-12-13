# Módulo Impuestos · AutoReteICA (autorretención de ICA por municipio)

Usa el agente `russell-conciliador-evolucion` y trabaja en el proyecto principal
`C:\Proyectos - xentria\russell-conciliador` (sin worktrees: el usuario revisa en su
localhost:3000). Responde siempre en español.

## 0. Cómo trabajar

- Lee primero `CLAUDE.md` y `AGENTS.md` (Next 16 con cambios de ruptura: consulta
  `node_modules/next/dist/docs/`; base de datos en español con `@@map`/`@map`).
- **Por fases.** Cada fase termina con `npx tsc --noEmit`, `npm run test` y `npm run lint`
  en verde, un resumen de lo hecho y lo pendiente, las fichas de ayuda actualizadas, y
  **esperas el visto bueno del usuario antes de seguir**.
- **`.env` apunta a PRODUCCIÓN y la app local escribe en producción.** Migraciones aditivas,
  aplicadas con `npm run db:deploy` solo cuando el usuario lo autorice. No pulses botones
  dentro de confirmaciones al verificar en el navegador.
- **Cargar los PDF de ejemplo en la app crea datos reales del cliente y gasta lecturas de
  IA: pide permiso antes.** Prefiere pruebas unitarias con fixtures, que no llaman a la IA.
- Los archivos de ejemplo son datos reales de clientes: no los copies al repositorio ni los
  versiones. Los fixtures van anonimizados (NIT y razón social ficticios).
- Dinero siempre en `Decimal(18,2)`, nunca `Float`.
- Tras `prisma generate`, reinicia el servidor de desarrollo. En archivos `"use server"` no
  re-exportes tipos. Si cambias la forma de algo cacheado con `unstable_cache`, cambia su llave.
- Antes de tocar la llamada a la IA, carga la skill `claude-api`.
- Sin commit, tag ni push salvo que el usuario lo pida.

## 1. Qué es y para qué sirve

El ICA es municipal. Una empresa que vende en varios municipios se practica a sí misma la
**autorretención de ICA** y la declara, cada mes o cada bimestre, en cada municipio. No hay
formulario nacional: **cada municipio tiene el suyo**. Russell revisa, a una fecha de corte,
que el cliente haya declarado en todos sus municipios y períodos, y con qué valores.

Esta versión hace cuatro cosas:

1. **Un solo cargue por cliente, que se va llenando por partes.** El usuario abre el cargue
   del cliente, dice de qué municipio son los documentos que va a agregar y qué
   periodicidad aplica, y los sube. Otro día vuelve al **mismo cargue**, indica otro
   municipio y su periodicidad, y agrega los de ese. Y así. Nunca se crea un cargue por
   municipio: todos los municipios quedan juntos en el cargue del cliente, **siempre y
   cuando tengan la misma fecha de corte**. Otra fecha de corte es otro cargue.
2. **Lee cada declaración con IA** y saca 14 campos, sin importar el formato.
3. **Aprende**: cada vez que el usuario confirma qué rótulo del formulario corresponde a
   qué campo, lo guarda en un inventario de homologación que se puede consultar y editar.
4. **Revisa si está completo**: por municipio, según su periodicidad y la fecha de corte.

**Fuera de alcance por ahora** (el usuario lo definirá después): soportes de pago, cruce
contable y cierre en firme. Deja el modelo listo para agregarlos, pero no los construyas.

Por qué es distinto de Retención e IVA, y qué lo hace difícil:

- **No hay formulario fijo.** En dos clientes aparecen 28 municipios y unos 25 formatos. No
  se puede leer «por número de renglón» como el 350: el mismo número es otra cosa en otro
  municipio, y un mismo municipio cambia de versión dentro del año.
- **Muchos formularios mezclan dos cosas**: la autorretención (lo que nos interesa) y la
  retención de ICA practicada a terceros. El total a pagar las suma.
- **El texto del PDF no es confiable** (sección 4). La lectura depende de la imagen.

### Decisiones del usuario (10/Dic/2026)

- **Cargue**: uno por cliente y fecha de corte, que se llena por partes. Cada vez que se
  agregan documentos se indica el municipio y su periodicidad. Entre cargues de distinto
  corte del mismo año, las declaraciones ya subidas se reutilizan.
- **Formularios que mezclan ReteICA y autorretención**: se guardan los 14 campos de
  autorretención y, aparte, un solo total de ReteICA practicada a terceros. Al usuario le
  preocupa que el sistema deje por fuera un renglón que sí era de autorretención: por eso
  se muestran todos los renglones y se comprueba la suma (sección 6.4).
- **Solo declaraciones.** Los soportes de pago no se cargan en esta versión.
- **Vencimiento**: manda el Excel por cliente; la fecha límite del formulario es referencia.
- **Las declaraciones bimestrales de ICA también se cargan** (Bogotá, Santa Marta,
  Sincelejo, Valledupar BIM 1), rotuladas como tales: varios de los 14 campos salen de ellas.
- **Sanciones por posición** (13/Dic/2026): el 10 es la primera sanción del formulario
  («Sanción 1») y el 11 la segunda («Sanción 2»), sea cual sea su tipo; con una sola, el 10.
  Cada sanción con valor lleva su tipo (extemporaneidad, corrección, inexactitud, por no
  declarar u otra, con cuál), que elige quien revisa; el tipo marcado en el formulario es
  solo una pista. Una tercera sanción va a «Otro valor que suma».
- **Fecha de pago**: en pausa (11/Dic/2026) hasta que se defina cómo se registra el pago.
  No se muestra ni se ofrece para clasificar, y la IA no la propone.
- **El inventario de homologación arranca vacío** y se llena con cada confirmación. Lo de
  la sección 4 son casos de prueba, no datos para precargar.

## 2. Insumos (léelos antes de diseñar)

Fuera del repositorio, solo lectura:

- `C:\Users\Compumax\Downloads\autoreteica\MEDIPIEL\Autor\`: 151 PDF de 19 municipios.
  Declaraciones y soportes de pago mezclados.
- `C:\Users\Compumax\Downloads\autoreteica\BOSI\ICA, reteica y autoreteica BOSI\`: 16
  carpetas de municipio con 103 PDF, 1 PNG y 1 DOCX.
- `C:\Users\Compumax\Downloads\Autoicas por municipio.xlsx`: por cliente, municipio,
  clase («Rete - Auto ICA» o «Auto ICA») y periodicidad, con notas de duda.
- `…\autoreteica\MEDIPIEL\Informe Declaraciones Presentadas y Pagadas.xlsx`: el control que
  el cliente lleva hoy. Por municipio, una fila «Declaración» y otra «Pago», con una X por
  bimestre o por mes. Es el modelo del panel de completitud.
- `…\autoreteica\BOSI\` (`Centros de costo- Municipio.xlsx`, auxiliares y balance por NIT):
  son para el cruce contable futuro. No los uses ahora. El auxiliar pesa 762 MB por dentro
  y la librería `xlsx` no lo abre.

Contexto de ICA ya investigado: [Bitácora ICA](https://claude.ai/artifact/TfhDhfcME1SH12MYNsSasa).

**No uses `pdftotext` para decidir cómo se lee un formulario.** Sirve para ojear, pero es
justo la lectura que falla (sección 4). Para ver un PDF de verdad, ábrelo como imagen.

## 3. Los campos

Nombres visibles como los imprime la mayoría de los formularios (los de 27 municipios de
MEDIPIEL y BOSI, revisados el 12/Dic/2026, decisión del usuario). La lista desplegable los
muestra en este orden y con su número. Primero los datos de la presentación (vencimiento,
presentación y radicado, del 1 al 3), que no entran en el total; después los valores, del 4 al
14, en el orden de la mayoría de los formularios: la autorretención con sus complementarios
(avisos antes que bomberil y la seguridad al final), la ReteICA a terceros, lo que resta antes
de las sanciones, las sanciones antes de los intereses, el total y el saldo a favor que deja la
declaración. Lo guardado usa la clave, no el número.

| N.º | Clave | Nombre visible | Tipo |
|---|---|---|---|
| 1 | `fecha_vencimiento` | Fecha de vencimiento | Fecha |
| 2 | `fecha_presentacion` | Fecha de presentación | Fecha |
| — | `fecha_pago` | Fecha de pago (en pausa) | Fecha |
| 3 | `radicado` | Radicado | Texto |
| 4 | `base` | Base gravable (en la declaración de ICA, el total de ingresos netos gravables) | Dinero |
| 5 | `autorretencion_ica` | Autorretención de industria y comercio (en la declaración de ICA, el impuesto) | Dinero |
| 6.1 | `avisos_tableros` | Autorretención de avisos y tableros | Dinero |
| 6.2 | `bomberil` | Autorretención de sobretasa bomberil | Dinero |
| 6.3 | `seguridad` | Autorretención de sobretasa de seguridad | Dinero |
| 7 | `reteica_terceros` | Retenciones practicadas a terceros (ReteICA) | Dinero; se pide solo en retención y autorretención |
| 8 | `retenciones_a_favor` | Menos: retenciones que le practicaron | Dinero (resta) |
| 9 | `saldo_favor_anterior` | Menos: saldo a favor del período anterior | Dinero (resta) |
| 10 | `sancion_1` | Sanción 1 (la primera del formulario) | Dinero; con valor, lleva su tipo |
| 11 | `sancion_2` | Sanción 2 (la segunda) | Dinero; con valor, lleva su tipo |
| 12 | `intereses` | Intereses de mora | Dinero |
| 13 | `total_a_pagar` | Total a pagar | Dinero |
| 14 | `saldo_a_favor` | Saldo a favor de esta declaración | Dinero; no entra en la suma |

Reglas de cada uno:

- **1 Vencimiento**: manda el Excel de vencimientos del cliente (Fase 1). Si el formulario
  trae una fecha límite, se muestra al lado como referencia y se avisa cuando no coinciden.
- **Fecha de pago, en pausa**: ningún formulario de la muestra la trae como renglón (solo
  sellos o tirillas del banco en tres de ellos). Mientras se define cómo se registra el pago,
  no sale en «Revisar», en la vista de valores ni en el Excel, no se ofrece para clasificar y
  ni la IA ni las homologaciones la proponen. La clave y la columna `fecha_pago` se
  conservan, para que lo ya guardado no falle y retomarla sea solo volver a mostrarla.
- **7 ReteICA a terceros**: la parte de ReteICA en formularios mixtos: su total o, si no lo
  hay, la suma de su detalle (Apartadó 19 a 22, columna del valor). Nunca un total que también
  suma la autorretención. Se pide solo cuando la clase es de retención y autorretención.
- **9 y 14, saldos a favor**: se piden como los demás campos de dinero: con valor o «No viene»
  (los trae una parte de los formularios). El 9 resta; el 14 es lo que queda cuando lo que resta
  supera lo que suma, y entonces el total a pagar es 0. Un 14 que no es eso se avisa.
- **3 Radicado**: cada municipio lo llama distinto («Radicado», «Consecutivo No»,
  «Formulario N°», «Número de declaración», «Referencia de recaudo»). Algunos no tienen.

Además de los campos, la lista desplegable ofrece tres clasificaciones auxiliares. Existen
para que **ningún renglón con valor quede sin clasificar a la vista** y para poder
comprobar el total:

| Clave | Nombre visible | Para qué |
|---|---|---|
| `otro_suma` | Otro valor que suma al total | Una tercera sanción, anticipos |
| `otro_resta` | Otro valor que resta del total | Valor pagado en la declaración que se corrige, exenciones, descuentos o beneficios tributarios, devoluciones de retenciones |
| `no_se_usa` | No se usa | Subtotales, totales que suman autorretención y retención, detalle por actividad cuyo total ya se clasificó, ingresos brutos, datos informativos |

Un campo puede alimentarse de **varios renglones, y se suman** (Palmira no trae total de
autorretención: se suman los renglones 20 y 22). Un renglón va a un solo campo.

## 4. Lo que se vio en los archivos

### Formularios cuyo texto no sirve

| Caso | Dónde |
|---|---|
| Escaneado sin texto (39 archivos) | Bucaramanga, Barranquilla, Magangué (todos), Piedecuesta, Bello, Dosquebradas, Santa Marta, varios sueltos |
| El formulario es imagen; el texto solo trae el anexo o la hoja de firmas | Cartago, Armenia, Manizales, Riohacha (BM4, BM5) |
| El texto trae los valores pero **no los rótulos** (están en la imagen de fondo) | Pereira, Dosquebradas, Jamundí, Soacha |
| Valores corridos un renglón respecto de su rótulo, o en bloque al final | Medellín, Envigado, Cartagena, Riohacha, Bogotá, Santa Marta, Sincelejo, Valledupar, Itagüí, Neiva |
| La casilla marcada del período no sale en el texto | Barranquilla, Piedecuesta |
| Capas de texto superpuestas («PPRREESSEENNTTAADDOO») | Palmira |

Consecuencia: el PDF se envía a la IA como documento (ella ve la página como imagen), igual
que hoy en `leerFormularioDianConIA`. No hay rama alterna por texto.

### Clases de formulario

| Clase | Municipios vistos |
|---|---|
| Solo autorretención | Medellín, Envigado, Cúcuta, Piedecuesta, Villavicencio |
| Retención y autorretención en un mismo formulario | Barranquilla, Cartagena, Neiva, Palmira, Riohacha, Apartadó, Bello, Bucaramanga, Girardot, Itagüí, Pereira, Dosquebradas, Jamundí, Soacha, Cartago, Armenia, Manizales, Magangué, Valledupar (BIM 2 a 4) |
| Declaración bimestral de ICA (Formulario Único Nacional o parecido) | Bogotá, Santa Marta, Sincelejo, Valledupar (BIM 1) |

Las tres se cargan. La clase se guarda y se muestra como rótulo de la declaración.

Armenia y Manizales (BOSI) usan la misma plantilla que Cartago (MEDIPIEL). Magangué es
escaneado, pero se lee bien como imagen.

### Dónde viene cada campo (número de renglón, o rótulo si no hay número)

| Municipio | 4 Base | 5 Auto ICA | Sanciones (8 y 9) | 10 Int. | 6.2 Bomb. | 6.1 Avisos | 7 Le practicaron | ReteICA terceros | 11 Total |
|---|---|---|---|---|---|---|---|---|---|
| Medellín | Σ col. 13 (sin total) | 16 | 17 ext., 18 corr. | 19 | — | — | — | — | 22 (20 es el subtotal) |
| Envigado | 19.2 | 19.3 (sin redondear) | 20.1 (una, con «tipo») | 21 | — | — | — | — | 23 |
| Barranquilla | 16 | 17 | 25 (una) | 28 | 20 | 19 | 23 | 22 | 29 (también 26 y 27); 21 = 17 + 19 + 20 |
| Cúcuta | 16 | 20 (17 repite el valor) | 23 (una, tipo marcado) | 25 | 22 | 21 | — | — | 26 |
| Cartagena | 11 (AB) | 16 (RA) | 22 (una) | 23 | — | — | 18 (BI) | 13+14+15 (RS) | 25 (TP) |
| Cartago, Armenia, Manizales | 7 | 9 | 13 ext., 14 corr. | 15 | — | — | — | 8 (base en 6) | 20 (12 es el total de la liquidación); restan 10, 11, 16 a 19 |
| Pereira (códigos) | B5 | C4 (C3 sin redondear) | E2 ext., E3 corr. | E4 | C6 | C5 | C9 | D3 | E5; C7 oficinas adicionales suma; C10 y C11 restan |
| Jamundí | 15 | 18 | 20 ext., 21 otras (25 las repite en pagos) | 24 | — | — | — | (16, 17) | 26 |
| Soacha | 16 | 17 | 22 (una, con casillas de tipo) | 26 | 19 | 18 | 20 | — | 27 |
| Magangué | 19 (sin redondear) | 20 | 32 (el tipo, en texto, en el 31) | 29 de «Pagos» | 23 | 21 | — | — | 31 de «Pagos»; del 28 al 31 se repiten en dos secciones |
| Neiva | 15, col. base | 17 | 18 (una) | 21 | — | — | — | 16 | **19** (20 y 22 salen en 0) |
| Villavicencio | 16 | 17 | 19 (una, tipo marcado) | 22 | — | — | — | — | **20** (21 y 23 salen en 0) |
| Palmira | 19+21 | 20+22 | 25 ext., 26 otras | 30 | — | — | — | 16+18 | 32; 23 y 24 suman retención y autorretención |
| Riohacha | 19 | 20 | 26 (una) | 29 | — | 21 | 23 | 24 | 31 (también 27, 28, 32); 25 resta |
| Valledupar (BIM 2–4) | 22 | 23 | 31 (una) | 34 | — | 24 | 26 | 27 | 35 (también 30, 32, 33 y 36); 28 resta |
| Apartadó | 18, col. base | 18, col. valor | 24 ext., 25 otras | 29 de «Pago» | — | — | — | 19 a 22 | 30; 23 suma retención y autorretención; el 29 se usa dos veces |
| Bello | «Base de las Autorretenciones» | «Autorretencion de Industria y Comercio» | «Sancion de extemporaneidad» | «Total intereses de mora» (partidos, con «Reducidos según Acuerdo 015») | «Autorretencion Sobretasa Bomberil» | «Autorretencion Avisos y Tableros» | — | «Total Retenciones Practicadas» | «Total a pagar» |
| Bucaramanga | — | 5+6+7, col. IND Y CIO | 11 corr., 14 ext., 12 y 13 otras | — | 5+6+7, col. S. BOMB | 5+6+7, col. AVISOS Y TABL | 8 | 4 | 15 (9 es el neto por columna) |
| Piedecuesta | col. «VR BASE» | 11 (la col. E trae el valor sin redondear) | 12 ext., 13 corr., 14 no declarar | 16 | — | — | — | — | 17 |
| Itagüí | «Autoretenciones», col. base | «Autoretenciones», col. total (ya restadas las devoluciones) | «Sanciones» (una) | «Intereses» | — | — | — | filas «Por actividad…», col. total | «TOTAL RETENCIONES Y SANCIONES» |
| Girardot | — | 5 (puede venir en 0) | 11 y 14 (el mismo «SANCIÓN» dos veces) | 15 | — | — | — | 9 | 16 |
| Santa Marta (ICA) | 16 | 18 | 26 (una) | 31 | 21 | 19 | 24 | — | 32 |
| Sincelejo (ICA) | 16 | 20 | 31 (una) | 37 | 23 | 21 | 27 | — | 38 |
| Bogotá (ICA) | 16 | 17 | 22 (una, con código) | 26 | — | 18 | 21 | — | **25** (27 sale en 0: «presentada sin pago») |

- **6.3 Sobretasa de seguridad** solo existe en Sincelejo (renglón 24).
- **Comprobado contra la imagen el 10/Dic/2026**: todos, salvo Villavicencio, Santa Marta,
  Sincelejo y Dosquebradas, que salen del texto. De Jamundí no se ve qué son los renglones
  16 y 17. La tabla sigue siendo una guía, **no datos para precargar**.

### Fechas y número

| Dato | Cómo aparece |
|---|---|
| Vencimiento | «FECHA MÁXIMA PRESENT.» (Neiva, Villavicencio), «FECHA MAXIMA DE PRESENTACIÓN Y/O PAGO» (Santa Marta, Valledupar, Bogotá), «Fecha máxima de presentación según contribuyente» (Riohacha, Cartago, Armenia, Manizales), «PAGUE HASTA» (Girardot), o solo en el código de barras «(96)AAAAMMDD» (Cartagena, Pereira, Soacha, también Valledupar) |
| Presentación | «Fecha» junto al radicado (Medellín, Envigado), «fecha de presentación seleccionada por el contribuyente» (Barranquilla), «FECHA DE PRESENTACIÓN» (Girardot), «PRESENTADO:» (Palmira), «FECHA:» en «Otros datos», con «Estado: ACTIVA WEB» (Apartadó), «FECHA» del encabezado (Piedecuesta), sello «RECIBIDA» con fecha de firmado (Neiva), sello «FIRMADO ELECTRÓNICAMENTE» (Valledupar, que trae el año mal escrito: «23/09/026»), fecha de la firma (Pereira, Riohacha), «Fecha de diligenciamiento» en letras (Bello). Itagüí solo trae «Fecha elaboración». En Cúcuta la «FECHA» va junto a la declaración que corrige y la «fecha de generación» es un día después. «Fecha de impresión» o «de generación» no es presentación |
| Pago | Nunca en la declaración |
| Radicado | Falta en Apartadó («No.: 0»), Bello, Bucaramanga y Piedecuesta (su «placa municipal» no es radicado) |

### Particularidades que el diseño debe resistir

- **Formatos de número**: `3.671.000`, `3,671,000`, `$61,000.00`, `$ 4.319.011`,
  `441,218,129.0`, `8641000`, `-3.589.000`. Un mismo municipio cambia de formato entre
  bimestres (Itagüí). Algunos no redondean a miles (Envigado, Bucaramanga, Itagüí).
- **Período**: «Bimestre: 1», «PERIODO: 01 MESES: ENERO - FEBRERO», casillas con X, «PERIODO
  ENE», «PERIODO A DECLARAR 8», «Periodo / Lapso declarado: 2026/02» (el bimestre por su mes
  final), y en Bucaramanga una X que reemplaza el número del mes.
- **El NIT de la alcaldía viene impreso** (Neiva, Cúcuta, Bello, Girardot, Itagüí,
  Valledupar): no es el del declarante.
- **El municipio de los datos del contribuyente es su dirección**, no el que recibe la
  declaración: Cartagena, Jamundí, Envigado, Riohacha y Cúcuta dicen «Medellín»; Itagüí y
  Valledupar de BOSI dicen «Itagüí». El que recibe es el del encabezado, el logo o la entidad.
- **DV y razón social poco confiables**: Armenia y Manizales imprimen «Dv 0»; la razón social
  cambia («Bosi», «Calzado Bosi», el nombre de la tienda). Se compara solo el NIT.
- **Códigos que no son período ni radicado**: «350» (Neiva), «038» (Valledupar), «01»
  (Girardot), «F-GFP-054» (Piedecuesta).
- **El total se repite en varios renglones** (Valledupar 30, 32, 33, 35 y 36) y **algunos
  totales mezclan retención y autorretención** (Apartadó 23, Palmira 23 y 24).
- **El mismo número o rótulo dos veces**: Magangué (28 a 31 en dos secciones), Apartadó
  (29), Girardot («SANCIÓN» en el 11 y el 14).
- **Autorretención en 0**: Girardot, abril, solo trae ReteICA. Es una declaración válida.
- **Tipo de sanción marcado**: casillas en Cúcuta y Soacha, texto en Magangué, «tipo» en
  Envigado.
- **Número de establecimientos en 0** en muchos formularios (Riohacha, Palmira, Bogotá).
- **Copias repetidas** en el mismo PDF: Barranquilla (3), Soacha (3), Santa Marta (2).
- **Una declaración por establecimiento**: Pereira BM1 de MEDIPIEL son cinco formularios
  del mismo bimestre, uno por tienda.
- **Correcciones**: Cúcuta BM4 («CORRECCIÓN X … No. 042408»).
- **Borradores y leyendas**: «Borrador BIM 4» (Dosquebradas, Manizales). En Neiva y
  Villavicencio todas dicen «DOCUMENTO NO VALIDO PARA PRESENTAR EN BANCOS», también las
  firmadas, y Palmira dice «Este formulario no es valido para pago»: no son borradores.
- **Un PDF con dos municipios**: `Dosquebradas/SINCELEJO Y DOSQUEBRADAS BIM 3.pdf`.
- **El nombre del archivo engaña**: «BIMESTRE 3» de Bucaramanga es junio; «Reteica Bim 4»
  de Neiva es agosto; «Declaracion Rete-Autoica BM4.pdf» no dice municipio (es Cartagena).
- **Otros tipos de archivo**: un PNG (Cartagena BIM 1) y un DOCX que solo contiene una imagen.
- **Tamaño**: un PDF pasa de 10 MB (es un soporte de pago).

## 5. Lo que ya existe

Verifica cada pieza antes de usarla.

**Se reutiliza tal cual**

- `src/lib/impuestos/retencion/archivo-formulario.ts`: tipo por firma de bytes, HEIC, topes
  de 10 MB (PDF) y 5 MB (imagen), `ACEPTA_ARCHIVO_FORMULARIO`.
- Huella SHA-256 y original en el almacén: `subirObjeto`, `claveObjetoFormulario`
  (`src/lib/storage/objetos.ts`, `retencion/tipos.ts`).
- IA: `getAnthropic`, `conReintentoSinTemperatura`, `MODELO_EXTRACCION` (`src/lib/anthropic.ts`),
  `MODELO_EXTRACCION_RAPIDA` (`src/lib/ia/modelos.ts`), `getPromptContenido`
  (`src/lib/ia/prompts.ts`), `iaDisponible`, `registrarConsumoIA` (`src/lib/ia/uso.ts`).
- `normalizarFecha`, `separarNitDv`, `nucleoNit`, `dvValido` (`retencion/lectura.ts`).
- `periodosEsperados`, `etiquetaPeriodo`, `mesesCorteValidos` (`src/lib/impuestos/periodicidad.ts`):
  ya soportan Mensual y Bimestral.
- `Modal`, `Alerta`/`RotuloNivel`, `EstadoProcesando`, `SelectorClienteBuscable`,
  `escribirLibroMarca`, `cargarWorkbook`, `aplicarValidacionLista`, `logAudit`.

**Se reutiliza con cambios**

- `leerFormularioDianConIA` (`retencion/lectura-servidor.ts`): mismo patrón
  (`client.messages.parse`, `output_config: { format: zodOutputFormat(…) }`, PDF como bloque
  `document`, imagen como `image`, cascada rápido → capaz), con esquema y prompt nuevos.
- `aPesos` descarta el signo y asume pesos enteros: escribe una variante con signo.
- `SelectBuscable` (`src/components/select-buscable.tsx`) no tiene «agregar si no está».
- El `Importador` de `src/app/(app)/impuestos/[impuesto]/[id]/revision-client.tsx` (cola, dos a la vez,
  «Leyendo N de M») es una función interna: extráela como componente.
- `normalizarRotulo` (`src/lib/modulos/patrones/rotulos.ts`) como base de la llave de rótulo.
- Carga masiva: el patrón de `src/lib/import/conceptos-nomina.ts` y su plantilla.

**No existe**

- Catálogo de municipios; relación cliente ↔ municipio ↔ periodicidad; inventario de
  homologación; tabla editable con lista desplegable por fila; control de completitud por
  municipio; vencimientos municipales.
- El descriptor `ImpuestoDian` (`src/lib/impuestos/impuestos-dian.ts`) **no sirve aquí**:
  exige un formulario fijo y el recibo 490. `RevisionImpuesto` guarda una sola periodicidad
  y `PeriodoSinFormulario` no tiene municipio. `FormularioDianCargado.numero` es único en
  toda la tabla, y dos municipios pueden repetir número. Punto de partida: **ruta y tablas
  propias** que reutilicen las piezas sueltas, sin tocar lo que ya funciona de Retención,
  IVA y RST.

## 6. La lectura con IA

Es el corazón del submódulo. La IA **transcribe y propone**; el código decide y comprueba;
el usuario confirma.

### 6.1 Qué devuelve la lectura

Una sola llamada por archivo, con salida estructurada. Todo como texto, tal como está
impreso; el código convierte después. Forma mínima:

- `tipoDocumento`: declaración, soporte de pago u otro.
- `declaraciones[]` (normalmente una; dos si el PDF trae dos municipios), cada una con:
  - **Identificación**: municipio, departamento y entidad que expide, tal como aparecen;
    título del formulario y código de formato; clase (solo autorretención, retención y
    autorretención, ICA).
  - **Declarante**: NIT, DV, razón social; establecimiento o placa si lo trae.
  - **Período**: año; período tal como está impreso; número de período propuesto;
    periodicidad del formulario.
  - **Tipo**: inicial o corrección, y número de la que corrige.
  - **Constancia de presentación**: sello, radicado, «Presentada», firma electrónica; o
    señales de borrador.
  - **`campos[]`**: una entrada por cada dato rotulado del formulario, con `renglon`
    (número o código impreso), `rotulo`, `columna` (si es una tabla), `seccion`, `valor` y
    `campoPropuesto`. Van aquí los importes, las fechas con su rótulo y los números de
    radicado o formulario. También los renglones vacíos o en 0.

`campoPropuesto` es una lista cerrada: las 14 claves, las 4 auxiliares o vacío.

### 6.2 Prompt de sistema de fábrica

Clave nueva en `PROMPTS_CATALOGO` (`src/lib/ia/prompts-catalogo.ts`), editable en «Prompts
de IA». No toques `formulario_dian`. Texto de partida:

> Eres un especialista en declaraciones municipales del impuesto de industria y comercio
> (ICA) de Colombia. El documento es una declaración de autorretención de ICA, de retención
> y autorretención de ICA, o una declaración de ICA de un municipio o distrito. Cada
> municipio usa su propio formato, y algunos documentos son escaneados o fotos.
>
> Primero di qué es el documento. Si es un comprobante o soporte de pago (PSE, banco,
> pasarela) o cualquier otra cosa que no sea una declaración, dilo en «tipoDocumento» y no
> devuelvas campos.
>
> TRANSCRIBE, no calcules. Copia cada valor exactamente como está impreso, como texto, con
> sus puntos, comas, signo pesos y signo menos. Deja «» lo que esté vacío. No sumes, no
> redondees y no completes un valor que no esté impreso.
>
> Lee la página como imagen. En estos documentos los rótulos a veces están solo en la
> imagen del formulario, y el valor puede quedar corrido de línea respecto de su rótulo:
> empareja cada valor con su rótulo por el número de renglón o el código de casilla y por
> su posición en la página. Si el mismo formulario se repite en varias copias (contribuyente,
> municipio, banco), lee una sola.
>
> Encabezado. Municipio o distrito, departamento y entidad que expide, tal como aparecen.
> NIT y dígito de verificación del DECLARANTE: muchos formularios imprimen también el NIT
> de la alcaldía en el encabezado, y ese no es. Razón social. Establecimiento, placa o
> matrícula, si el formulario lo trae.
>
> Período. Año gravable y período tal como están impresos. Los formularios lo marcan de
> muchas formas: un número de bimestre o de mes, el nombre de los meses, una X sobre una
> lista de casillas, una X que reemplaza el número del mes, o un «lapso» con el año y el
> mes final. Devuelve el texto tal cual y, aparte, el número de período que entiendes (mes
> 1 a 12 o bimestre 1 a 6) y si el formulario es mensual o bimestral. Si no puedes saber
> con certeza cuál casilla está marcada, deja el número vacío.
>
> Tipo de declaración: inicial o corrección, y el número de la declaración que corrige.
> Indica si hay constancia de presentación (sello, radicado, «presentada», firma
> electrónica con fecha) o señales de que es un borrador.
>
> Campos. Devuelve en «campos» TODOS los datos rotulados del formulario, en el orden en que
> aparecen, uno por entrada: los renglones de la liquidación (también los que estén vacíos
> o en 0), los subtotales y totales, las fechas con su rótulo (presentación, fecha máxima o
> límite, radicación, generación, impresión, pago) y los números que identifican la
> declaración (radicado, consecutivo, número de formulario, referencia). En cada uno copia
> el número de renglón o código de casilla impreso, el rótulo completo y el valor. Cuando
> el formulario es una tabla con columnas (por ejemplo «Base» y «Valor», o «Industria y
> comercio», «Avisos y tableros», «Bomberil» y «Total»), devuelve una entrada por celda y
> copia el título de la columna. Si un código de barras trae una fecha, devuélvela con el
> rótulo «Fecha del código de barras».
>
> En «campoPropuesto» indica a cuál de estos campos corresponde cada entrada. Si dudas,
> déjalo vacío: es mejor no proponer que proponer mal.
> - base: la base gravable de la autorretención, o el total de ingresos netos gravables del
>   período en el municipio. No es el total de ingresos brutos ni los ingresos de todo el
>   país, ni una base que sume las retenciones practicadas a terceros.
> - autorretencion_ica: el valor de la autorretención de industria y comercio del período
>   (en una declaración de ICA, el impuesto de industria y comercio), sin avisos ni sobretasas.
> - sancion_1 y sancion_2: las sanciones, por su orden en el formulario y sea cual sea su tipo
>   (extemporaneidad, corrección, inexactitud u otra): la primera que aparece es sancion_1 y la
>   segunda, sancion_2. Si el formulario trae un solo renglón de sanciones, es sancion_1.
>   Propónlas también si están vacías o en 0. Una tercera sanción va en otro_suma.
> - intereses: intereses de mora.
> - bomberil, avisos_tableros, seguridad: sobretasa bomberil, impuesto o autorretención de
>   avisos y tableros, sobretasa de seguridad.
> - retenciones_a_favor: retenciones de ICA que LE practicaron al declarante y que restan.
>   No las confundas con las retenciones que el declarante practicó a terceros.
> - total_a_pagar: el valor final a pagar de la declaración.
> - fecha_vencimiento, fecha_presentacion, radicado.
> - reteica_terceros: las retenciones de ICA que el declarante practicó a terceros; en un
>   formulario de retención y autorretención, el total a pagar las incluye. Suelen venir por
>   actividad (industrial, comercial, de servicios, financiera) o por concepto (compras,
>   servicios, honorarios, arrendamientos, otras), con rótulos como «retenciones
>   practicadas», «retenciones causadas», «retenciones efectuadas a terceros» o «ReteICA». Si
>   el formulario trae un renglón con el total de solo esas retenciones, clasifica ese total y
>   deja su detalle en no_se_usa. Si no lo trae, clasifica cada renglón del detalle, también
>   los que estén en 0: se suman. En una tabla con base y valor (o base, tarifa y valor), solo
>   la columna del valor: la base y la tarifa van en no_se_usa. No son reteica_terceros los
>   renglones de autorretención (van en base o autorretencion_ica), las retenciones que le
>   practicaron al declarante (retenciones_a_favor) ni un total que suma la autorretención con
>   las retenciones practicadas a terceros (por ejemplo «total de retenciones practicadas a
>   título de industria y comercio», cuando incluye la autorretención): ese va en no_se_usa.
> - saldo_favor_anterior: el saldo a favor de la declaración o del período anterior que se
>   resta en esta.
> - saldo_a_favor: el saldo a favor que deja ESTA declaración cuando lo que resta supera lo que
>   suma. No es el del período anterior.
> - otro_suma, otro_resta: otros valores que suman o restan para llegar al total (una tercera
>   sanción, valor pagado en la declaración que se corrige, exenciones, descuentos o
>   beneficios tributarios, devoluciones de retenciones).
> - no_se_usa: subtotales, totales que suman la autorretención con la retención, el detalle
>   por actividad cuyo total ya se clasificó, ingresos brutos y datos informativos.
>
> No inventes valores: si algo no se lee con certeza, déjalo vacío.

El mensaje de usuario de cada llamada agrega el contexto que no cambia la lectura pero
ayuda a comprobar: municipio elegido, año y periodicidad. No le pases el NIT del cliente ni
el inventario de homologación: la comparación la hace el código.

### 6.3 Quién decide el campo de cada renglón

En este orden, y la pantalla muestra de dónde salió cada propuesta:

1. **Homologación del mismo municipio**: se aplica. Rótulo «Homologado».
2. **Casi igual a una del mismo municipio** (ruido de escaneo) o, si la IA leyó el renglón
   **sin rótulo**, la del mismo número de renglón y columna en el municipio: se propone.
   Rótulo «Parecido a lo homologado». Caso real: Envigado BM3 y BM4 traen 19.2 y 19.3 sin
   rótulo; el BM5 los trae con rótulo.
3. **Homologación del mismo rótulo en otros municipios**, si todas coinciden: se propone.
   Rótulo «Como en Neiva». Sirve porque varios municipios usan el mismo proveedor
   (Neiva y Villavicencio; Riohacha, Santa Marta, Sincelejo y Valledupar; Pereira,
   Dosquebradas, Jamundí y Soacha). Un renglón sin rótulo no se propone desde otro municipio.
4. **Propuesta de la IA**. Rótulo «Propuesto por la IA».
5. Nada: «Sin identificar».

La llave del rótulo es el rótulo normalizado (sin tildes, mayúsculas ni puntuación) **sin
el número de renglón y sin la fórmula entre paréntesis**, más la columna. Así resiste los
cambios de numeración (Valledupar cambió del BIM 1 al BIM 4). En escaneados el rótulo llega
con ruido: una coincidencia casi exacta se trata como propuesta, no como homologación.

### 6.4 Controles

Lógica pura en `src/lib/impuestos/autoreteica/`, probada sin IA.

**Rechazan el archivo (no se guarda)**

- No es una declaración. Si es un soporte de pago, dilo así: «Es un soporte de pago. Por
  ahora solo se cargan declaraciones».
- El NIT del declarante es de otro contribuyente.
- El mismo archivo ya está cargado en ese municipio (huella).
- Tipo de archivo no admitido (DOCX: «guárdalo como PDF o imagen») o tamaño.

**Impiden confirmar (queda «por confirmar» hasta resolverlo)**

- El municipio leído no es el elegido. Ofrece pasarlo al municipio correcto, no solo
  descartarlo. Si el documento no permite saber el municipio, solo avisa.
- El año no es el del cargue.
- No se sabe el período.
- Falta el campo 5 (autorretención) o el 11 (total a pagar).
- Un campo de dinero sin valor y sin declarar «No viene en el formulario».
- Un renglón con valor distinto de 0 sin clasificar.
- Una sanción (10 u 11) con valor mayor que 0 sin su tipo (o «Otra» sin decir cuál): lo elige quien revisa.

**Avisan**

- **El total no cuadra.** Total esperado = 5 + 6.1 + 6.2 + 6.3 + 7 − 8 − 9 + 10 + 11 + 12 +
  otros que suman − otros que restan. Tolerancia de $1.000 (los formularios redondean a
  miles). Si el esperado es negativo, el total a pagar correcto es 0 y la diferencia es el
  saldo a favor (14); un 14 distinto se avisa. Mensaje:
  «La suma de los campos no da el total a pagar: revisa si falta un renglón de
  autorretención o si el total está en otro renglón».
- El total a pagar es 0 y la autorretención no (el caso de Neiva y Villavicencio).
- Posible doble conteo: un renglón asignado a un campo es igual a la suma de los demás
  asignados al mismo campo (total y detalle a la vez).
- DV, periodicidad del formulario distinta de la elegida, período posterior al corte.
- Sin constancia de presentación o con señales de borrador.
- Fecha límite del formulario distinta del vencimiento del Excel; sin vencimiento en el Excel.
- Ya hay una declaración de ese municipio y período: ¿corrección u otro establecimiento?
- En este período hay menos establecimientos que en el anterior.

El control del total es la respuesta al riesgo que planteó el usuario: que el sistema deje
por fuera un renglón que sí era de autorretención. El sistema nunca descarta renglones en
silencio: los muestra todos, obliga a clasificar los que tienen valor y comprueba la suma.

### 6.5 Detalles de la llamada

- Sin IDs de modelo en el código: usa la cascada existente. Si falla algún control que
  impide confirmar o el total no cuadra, relee con el modelo capaz y quédate con la mejor.
- Tipo nuevo en `TipoOperacionIA` para registrar el consumo.
- Un formulario largo puede pasar de 60 celdas con rótulos extensos: dimensiona
  `max_tokens` con los ejemplos y comprueba qué pasa hoy cuando la respuesta se corta o
  llega una negativa (`stop_reason`); que el usuario vea «No se pudo leer», no un error crudo.
- El nombre del archivo no decide nada. Se usa solo como pista del período cuando la IA no
  lo pudo leer, y siempre editable.

## 7. Requisitos por fase

### Fase 0. Diseño (sin código)

Resultado: `DISENO.md` (10/Dic/2026), pendiente del visto bueno.

Escribe `docs/impuestos/autoreteica/DISENO.md` con decisiones, modelo de datos, rutas,
permisos, bosquejo de pantallas y plan de pruebas. Abre como imagen al menos un formulario
de cada familia de la sección 4 y corrige la tabla con lo que veas. Resuelve y presenta al
usuario:

- **Modelo de datos.** Punto de partida, todo aditivo y en español:
  - `municipio_ica`: nombre, departamento, código DANE opcional, llave de búsqueda única.
  - `cliente_municipio_ica`: cliente, municipio, periodicidad, activo, origen, nota.
  - `vencimiento_ica_cliente`: cliente, municipio, año, período, fecha.
  - Cargue propio por cliente, año y mes de corte (único), con sus municipios y la
    periodicidad de cada uno copiada (un cambio en la configuración no altera cargues
    viejos). Las declaraciones cuelgan del cliente y del año, no del cargue.
  - `declaracion_ica_cargada`: cliente, municipio, año, período, clase, tipo, número,
    establecimiento, estado (`por_confirmar`, `confirmado`, `descartado`), lectura y
    controles en JSON, modelo, huella, original, quién y cuándo.
  - Sus campos leídos: renglón, rótulo, columna, valor en texto y convertido,
    clasificación, origen de la clasificación (homologación, IA, usuario), si fue digitado.
  - `homologacion_campo_ica`: municipio, llave del rótulo, rótulo original, columna, campo,
    origen, usos, quién y cuándo. Única por municipio y llave.
  - Período sin declaración: cliente, municipio, año, período, causal.
- **Menú.** El grupo se llama «Impuestos · DIAN» y el ICA es municipal: propón el nombre.
- **Permisos.** Reutiliza `impuestos:*`. Agregar un municipio o fijar su periodicidad desde
  el cargue lo hace quien tiene `impuestos:cargar`; editar catálogos, homologación y cargas
  masivas, `impuestos:configurar`.
- **Publicación.** Si hereda la clave `impuestos` o lleva la suya para publicarse aparte.

### Fase 1. Municipios y configuración por cliente

- **Catálogo de municipios** (menú de configuración): lista, agregar, editar, inactivar. No
  se elimina uno con uso. Al agregar, compara sin tildes ni mayúsculas y avisa si ya existe
  uno parecido («Bogota» y «Bogotá», «Itagui» e «Itagüí»). Pide el departamento: hay
  municipios homónimos (Armenia, Rionegro, Barbosa).
- **Municipios por cliente**: municipio, periodicidad (Mensual o Bimestral), activo y nota.
  Se llena solo con lo que se va cargando (Fase 2) y también por **carga masiva** desde
  Excel, con plantilla descargable (NIT del cliente, municipio, departamento, periodicidad,
  nota). La carga muestra antes qué municipios nuevos va a crear y los errores por fila.
- **Vencimientos por cliente**: Excel con municipio, año, período y fecha. La plantilla se
  descarga ya llena con los municipios del cliente y sus períodos del año.
- El Excel del usuario (`Autoicas por municipio.xlsx`) viene en bloques por cliente, no en
  tabla: no lo importes tal cual; úsalo para probar la plantilla.

### Fase 2. Cargue y lectura

- **Listado** `/impuestos/autoreteica` y «Nuevo cargue»: cliente y fecha de corte.
  **Un solo cargue por cliente y fecha de corte**: si ya existe, se abre ese en vez de
  crear otro. Una fecha de corte distinta es otro cargue. En pantalla se llama «cargue»,
  no «revisión».
- **El cargue es incremental y queda abierto.** Se puede volver cuantas veces haga falta a
  agregar documentos de un municipio nuevo o más documentos de uno que ya está.
- **Una sola acción, «Agregar documentos», con tres datos obligatorios**:
  1. **Municipio**: lista desplegable con búsqueda por nombre. Si no está, la misma lista
     ofrece «Agregar "…" como municipio nuevo» (pide el departamento).
  2. **Periodicidad** de ese municipio: Mensual o Bimestral. Si el cliente ya tenía ese
     municipio, llega puesta y se puede cambiar.
  3. **Archivos**: varios a la vez, todos de ese municipio.

  No hay un paso aparte para «crear el municipio en el cargue»: el municipio entra al
  cargue cuando se le agregan documentos. El municipio y su periodicidad quedan guardados
  en la configuración del cliente.
- **El cargue muestra todos los municipios juntos**: una lista con cada municipio, su
  periodicidad, cuántos documentos tiene y su estado. Los que el cliente tiene configurados
  y aún no tienen documentos aparecen como pendientes, con su «Agregar documentos» ya
  apuntando a ese municipio.
- **Entre cargues de distinto corte, las declaraciones se reutilizan** (decisión del
  usuario). Al abrir el cargue con corte a 31 de diciembre ya aparecen las que se subieron
  en el de 30 de septiembre del mismo año, y solo se agregan los períodos nuevos. Cada
  cargue sigue siendo aparte y revisa la completitud contra su propia fecha de corte. Por
  eso las declaraciones se guardan por cliente y año, como hoy en Retención e IVA.
- El usuario siempre indica el municipio; la IA lo confirma contra el documento.
- Cada archivo: validar tipo y tamaño → huella → leer con IA → controles → guardar el
  original → queda «por confirmar». Los rechazados se listan con su motivo y no se guardan.
- Si un PDF trae dos municipios, se toma la declaración del municipio elegido y se avisa
  que trae otra.
- Progreso visible («Leyendo 3 de 12») y resumen al final: leídos, rechazados y por qué.

### Fase 3. Confirmar y homologar

- **«Revisar»** una declaración: a un lado el original; al otro, arriba los datos de
  cabecera con su comprobación (NIT, municipio, año, período) y los 14 campos con su valor
  y su estado (encontrado, falta, no viene); abajo la tabla de **todos los campos leídos**
  (renglón, rótulo, columna, valor) con la lista desplegable de campo en cada fila.
- Los valores y el período se pueden corregir a mano; queda registrado qué se cambió
  frente a lo leído.
- **Lo que no se encontró se le pide al usuario**: escribe el valor o marca «No viene en
  el formulario». Lo que se declare ausente en un municipio se propone ausente en su
  siguiente documento. Una acción marca de una vez todos los que faltan.
- **Al confirmar, se guarda la homologación** de cada renglón clasificado, para ese
  municipio. Si el rótulo ya estaba homologado a otro campo, pregunta: «Actualizar la
  homologación» o «Solo este documento».
- **Menú «Homologación de campos ICA»**: municipio, rótulo, columna, campo, origen, veces
  usada, quién y cuándo. Filtros por municipio y por campo. Se puede editar, agregar a
  mano y eliminar. Editar no cambia declaraciones ya confirmadas.
- Confirmar en bloque las que no tienen nada pendiente. Descartar con las reglas de
  permisos de los demás impuestos.

### Fase 4. Completitud, vistas y Excel

- **Panel de completitud**: una fila por municipio y una columna por período esperado
  hasta el corte, según la periodicidad de cada municipio (`periodosEsperados`). Con corte
  a septiembre, un municipio mensual espera 9 y uno bimestral 4. Estados por celda:
  completo, por confirmar, falta, sin declaración (con causal). Indica correcciones y
  número de establecimientos. Resumen: «N de M períodos completos».
- Un municipio configurado sin nada cargado aparece con todo en «falta»: para eso se guarda
  la configuración. Se puede registrar la causal de un período, o retirar el municipio de
  este cargue con su motivo.
- Con correcciones cuenta la última; con varios establecimientos se suman.
- **Vista de valores**: por municipio y período, los 14 campos y el total de ReteICA a
  terceros, con acumulado por municipio y total general. Muestra los días entre
  presentación y vencimiento cuando existan las dos fechas.
- **Excel** con la marca: hoja de completitud y hoja con una fila por declaración.
- Fichas de ayuda, ítems de menú y borrador de release (`npm run version:release`, minor).

## 8. Casos de prueba

Con los archivos reales como referencia, en fixtures anonimizados. Las sumas cuadran. Las
cifras de Barranquilla, Cartagena, Cúcuta BM4, Valledupar, Itagüí, Palmira, Bucaramanga,
Neiva septiembre, Pereira y las filas nuevas se comprobaron contra la imagen el 10/Dic/2026;
las demás salen del texto (las de Neiva enero, Villavicencio y Sincelejo, dos veces):

| Caso | Qué debe pasar |
|---|---|
| Neiva, enero (MEDIPIEL) | Base 208.179.000; autorretención 833.000; ReteICA a terceros 15.000. La IA propone el 22 «TOTAL A PAGAR» (0): avisa que no cuadra. El usuario pasa el campo 11 al 19 «TOTAL SALDO A CARGO» (848.000) y cuadra. El siguiente mes de Neiva ya llega homologado |
| Villavicencio, BIM 3 (BOSI) | Mismo formato que Neiva: se propone «como en Neiva». Base 927.235.000; autorretención y total 5.563.000 (renglón 20) |
| Barranquilla, BM1 (MEDIPIEL) | 23.055.000 + avisos 3.458.000 + bomberil 692.000 + ReteICA 278.000 − le practicaron 3.867.000 = 23.616.000. Tres copias: se lee una. El renglón 24 viene negativo. Si se asigna también el 21 (27.205.000 = 17 + 19 + 20), avisa doble conteo. El total se repite en 26, 27 y 29: solo uno va al campo 8 |
| Cartagena, BM4 (MEDIPIEL) | Autorretención 5.428.000 + ReteICA 21.000 − le retuvieron 2.183.000 = 3.266.000. La base es el renglón 11 (724.665.000), no el 12. El archivo no dice municipio en el nombre, y el bloque del contribuyente dice «Medellín» (su dirección): el municipio se toma del encabezado. Cargado en Cartago, no deja confirmar |
| Cúcuta, BM1 y BM4 | 3,059,000 + 459,000 + 153,000 = 3,671,000 (miles con coma). El BM4 es corrección de la 042408: 3,389,000 + 509,000 + 169,000 = 4,067,000 y cuenta la última. El 17 repite el valor del 20: si se asignan los dos, avisa doble conteo |
| Cartago, BM1 · Armenia y Manizales (BOSI) | Misma plantilla. Armenia: 1.783.000 − descuento por devolución 70.000 (renglón 11, «Otro valor que resta») = 1.713.000. Imprime «Dv 0»: avisa, no bloquea. Sanciones en dos renglones (13 y 14): no pregunta el tipo |
| Pereira, BM1 (MEDIPIEL) | Códigos en vez de números: C4 377,000 + C5 avisos 57,000 + C6 bomberil 21,000 = E5 455,000. C3 (376,603, sin redondear) va a «No se usa» |
| Soacha, BM5 (MEDIPIEL) | 214,000 + avisos 32,000 + bomberil 3,000 − le practicaron (20) 146,000 = 103,000 |
| Magangué, BM2 (MEDIPIEL) | Escaneado. 1.356.000 + avisos 203.000 + bomberil 81.000 = 1.640.000. Del 28 al 31 se repiten en «Pagos»: la llave del rótulo los distingue |
| Girardot, abril (MEDIPIEL) | Autorretención (5) en 0 y ReteICA (9) 47.000 = 47.000. No bloquea por el campo 5: avisa que solo trae ReteICA. «SANCIÓN» aparece en el 11 y el 14 |
| Apartadó, B4 (MEDIPIEL) | 3.659.000 + ReteICA (21) 255.000 = 3.914.000. El 23 suma retención y autorretención: si se asigna a ReteICA, avisa doble conteo. Sin radicado («No.: 0») |
| Piedecuesta, agosto (MEDIPIEL) | Mensual; la X del período solo se ve en la imagen. Campo 2 = 11 (284,000). La columna E (283,575) va a «No se usa» |
| Bogotá, BIM 4 (BOSI) | Declaración de ICA: 4,442,000 − le practicaron 1,551,000 = 2,891,000 en el 25. El 27 sale en 0 («presentada sin pago»): avisa total en 0 |
| Bello, BM5 (MEDIPIEL) | Tabla de actividades con tipo «auto» o «rete»: 9.476.000 + avisos 1.421.000 + bomberil 436.000 + ReteICA 244.000 = 11.577.000. Intereses partidos en cuatro renglones (en 0) |
| Riohacha, BM1 (BOSI) | 1.161.000 + avisos 174.000 − saldo a favor anterior 59.000 = 1.276.000. El 25 es «Otro valor que resta» |
| Valledupar, BIM 4 (BOSI) | 1.999.000 + 300.000 − 497.000 = 1.802.000. La numeración cambió frente al BIM 1: la homologación resiste. El total aparece en 30, 32, 33, 35 y 36: si va a más de uno, no deja confirmar. La fecha de firma «23/09/026» queda vacía con aviso |
| Santa Marta, BIM 4 (BOSI) | Declaración de ICA: 3.116.000 + 467.000 + 219.000 − 1.011.000 = 2.791.000. Base sin redondear (311.618.433) |
| Sincelejo, BIM 3 (BOSI) | Único con sobretasa de seguridad (renglón 24, en 0). 2.047.000 + 307.000 + 102.000 = 2.456.000 |
| Bello, BIM 4 (BOSI) | Sin números de renglón ni radicado: 2.824.000 + 424.000 + 130.000 = 3.378.000. Fecha en letras |
| Itagüí, BIM 4 (BOSI) | Tabla por columnas, sin redondear: autorretención 7,392,425 + ReteICA 2,029,455 = 9,421,880 |
| Palmira, agosto (MEDIPIEL) | Sin total de autorretención: campo 5 = renglones 20 + 22. `$337,000.00` + ReteICA `$61,000.00` = `$398,000.00` |
| Bucaramanga (mensual) | Matriz de cuatro columnas: una fila alimenta los campos 5, 6.1 y 6.2. Sin base, sin intereses, sin radicado. Valores sin redondear y total redondeado a miles |
| Neiva, septiembre (BOSI) | «18 MAS SANCIONES 262.000»: un solo renglón de sanciones, va a la Sanción 1 (10) y pide su tipo. 365.000 + 262.000 = 627.000 |
| Pereira, BM1 (MEDIPIEL), completitud | Cinco declaraciones del mismo bimestre, una por establecimiento: todas cuentan y se suman. Rótulos solo en la imagen |
| Soporte de pago | Rechazado con su mensaje, sin guardarse |
| «Borrador BIM 4» (Dosquebradas) | Se carga con aviso de borrador |
| DOCX de Bucaramanga | Rechazado: «guárdalo como PDF o imagen» |
| Completitud, MEDIPIEL, corte a septiembre | Neiva, Bucaramanga, Palmira y Piedecuesta (mensuales) esperan 9; los bimestrales, 4. Ibagué y Santa Marta, que el cliente duda si aplican, aparecen en falta hasta registrar la causal |

Además, sin IA: cada formato de número de la sección 4, con signo; período desde cada
forma de escribirlo; llave del rótulo con y sin número y paréntesis; orden de precedencia
de la homologación; suma por campo y doble conteo; municipio parecido al agregar.

## 9. Pendientes y decisiones abiertas

- **Soportes de pago, cruce contable y cierre en firme**: los define el usuario después.
- **Bogotá**: el propio cliente duda si aplica. ¿Se acepta su declaración de ICA aquí?
- **Sobretasa bomberil o avisos dentro del mismo renglón de autorretención**: no se vio,
  pero puede pasar. ¿Se deja en el campo 5?
- **Corte del 15 de diciembre** de la autorretención del sexto bimestre en Medellín y
  Envigado frente a un corte a 31 de diciembre.
- **Periodicidad que cambia dentro del año** (Barranquilla, Sincelejo y Valledupar: mensual
  para grandes contribuyentes).
- **Establecimientos esperados**: hoy solo se compara contra el período anterior.
- **Código DANE**: opcional por ahora; hará falta para cruzar con la hoja 2 del 2593.

## 10. Terminado, en cada fase

- Pruebas puras con Vitest junto al código, sin llamar a la IA; `tsc`, `test` y `lint` en verde.
- Fichas de ayuda actualizadas en el mismo cambio.
- Auditoría (`logAudit`) en cada acción que escribe; Server Actions en el orden del
  proyecto (autorizar con `clientId` → Zod → try/catch → auditoría → revalidar).
- Resumen al usuario: qué se hizo, qué falta, qué no se verificó, y si hay migración o
  `db:sync:rbac` por aplicar.
