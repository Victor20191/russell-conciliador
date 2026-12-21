# Diseño · Impuestos › AutoReteICA (autorretención de ICA por municipio)

Estado: **aprobado el 10/Dic/2026.** La especificación está en `PROMPT-autoreteica.md`. Se
construye por fases y el usuario da el visto bueno entre una y otra. El avance se anota en
`IMPLEMENTACION.md`.

## Contexto

El ICA es un impuesto municipal. Una empresa que vende en varios municipios se practica a sí misma
la autorretención de ICA y la declara, cada mes o cada bimestre, en cada municipio. Cada municipio
tiene su propio formulario. Russell revisa, a una fecha de corte, que el cliente haya declarado en
todos sus municipios y períodos, y con qué valores.

Fuentes: 254 PDF, un PNG y un DOCX de MEDIPIEL (19 municipios) y BOSI (16 municipios), más el
Excel de municipio y periodicidad por cliente. Todos están fuera del repositorio y no se copian.
Para esta fase se vieron como imagen 22 formularios, al menos uno de cada familia (sección
«Lo que mostraron las imágenes»).

## Decisiones del usuario (10/Dic/2026)

1. **Qué se extrae:** la autorretención y el total de la ReteICA practicada a terceros, en un solo
   valor. El riesgo que señaló el usuario («dejar por fuera alguno que sí sea de AUTO») se cubre
   así: se muestran todos los renglones, se obliga a clasificar los que tienen valor y se
   comprueba la suma.
2. **Solo declaraciones.** Los soportes de pago se rechazan con su mensaje.
3. **Vencimiento:** manda el Excel de vencimientos del cliente. La fecha límite impresa en el
   formulario se muestra como referencia.
4. **Un cargue por cliente y fecha de corte, que se llena por partes.** Cada vez, el usuario dice
   el municipio, su periodicidad y sube los archivos. Otro día vuelve al mismo cargue con otro
   municipio. Nunca hay un cargue por municipio.
5. **Las declaraciones se reutilizan entre cargues de distinto corte.** Se guardan por cliente y
   año. El cargue con corte a diciembre ya trae las del corte a agosto.

## Decisiones que se proponen (piden visto bueno)

| # | Tema | Propuesta | Alternativa |
|---|---|---|---|
| D1 | Modelo de datos | 9 tablas nuevas y aditivas (sección «Modelo de datos»). No se toca ninguna tabla de Retención, IVA ni RST | — |
| D2 | Menú | Grupo nuevo **«Impuestos · Municipios»** con el ítem **«AutoReteICA»**, debajo de «Impuestos · DIAN». En Configuración, junto a «Mapeo cuentas DIAN» y «Calendario tributario»: **«Municipios ICA»** y **«Homologación de campos ICA»** | Cambiar el nombre del grupo a «Impuestos» y meter ahí AutoReteICA. Obliga a renombrar migas, la publicación y muchas fichas de ayuda que dicen «Impuestos · DIAN» |
| D3 | Permisos | Se reutilizan los `impuestos:*` de hoy (tabla en «Permisos»). No se crea ningún permiso | — |
| D4 | Publicación | Clave propia **`impuestos_municipales`** («Impuestos municipales»), que nace en desarrollo: solo la ve el Superadministrador hasta que la publique. Retención, IVA y RST no cambian | Heredar `impuestos`: AutoReteICA aparecería para todos apenas se despliegue |
| D5 | Llave del período | El **mes final** (1 a 12): el bimestre 4 se guarda como 8. No depende de la periodicidad, así que un municipio que cambia de periodicidad dentro del año no rompe nada | Guardar el número de período y la periodicidad |
| D6 | Llave del rótulo | Rótulo normalizado, sin número de renglón ni fórmula, más la columna y el **número de aparición** del mismo rótulo en el documento | Rótulo y columna, sin aparición (falla en Girardot, que trae «SANCIÓN» dos veces) |
| D7 | Valores de los 14 campos | Los renglones leídos son la fuente. Al confirmar, la suma de cada campo se guarda también en columnas de la declaración, para que las vistas y el Excel no recalculen | Calcular siempre desde los renglones |
| D8 | Ruta | Ruta propia `/impuestos/autoreteica` y código propio en `src/lib/impuestos/autoreteica/`, con las piezas sueltas que ya existen. El descriptor `ImpuestoDian` no se usa: exige un formulario fijo y el recibo 490 | — |

## Lo que mostraron las imágenes

Cómo se vieron: Chrome instalado, en modo headless con Playwright (`node_modules/playwright`),
muestra la página 1 de cada PDF como imagen. El script quedó fuera del repositorio.

**Hallazgos que cambian el diseño**

1. **El municipio del bloque del contribuyente es su dirección, no el municipio que recibe la
   declaración.** Pasa en Cartagena, Jamundí, Envigado, Riohacha y Cúcuta: todos dicen «Medellín».
   En Itagüí y Valledupar de BOSI dicen «Itagüí». El municipio que recibe es el del encabezado, el
   logo, el título o la entidad recaudadora. La lectura con IA devuelve los dos por separado y el
   control compara solo el de la entidad.
2. **Varios renglones repiten el total.** En Valledupar 1.802.000 aparece en los renglones 30, 32,
   33, 35 y 36. En Barranquilla se repite en el 26, el 27 y el 29, y en Riohacha en el 27, el 28,
   el 31 y el 32. El campo 11 (total a pagar) se toma de **un solo renglón** y el resto queda en «No se usa».
3. **Los totales mezclan autorretención y retención a terceros.** En Apartadó, el renglón 23
   («Total de retenciones practicadas») incluye la autorretención. En Palmira, el 23 suma las bases
   de las dos y el 24 suma los dos valores. El control de doble conteo es necesario, no opcional.
4. **La autorretención puede venir en 0.** Girardot, abril: autorretención 0 y solo ReteICA. El
   campo 5 en 0 es válido si tiene renglón. «Falta el campo 5» significa que ningún renglón lo
   alimenta.
5. **«Total a pagar» en 0 no es solo de Neiva y Villavicencio.** En Bogotá el 27 sale en 0
   («Presentada sin pago») y el valor está en el 25. El aviso «total en 0 y la autorretención no»
   cubre los tres casos.
6. **El número de renglón se repite.** Magangué trae del 28 al 31 en la liquidación y otra vez en
   «Pagos». Apartadó usa dos veces el 29. Girardot repite el rótulo «SANCIÓN» (11 y 14). Por eso la
   llave del rótulo lleva el número de aparición (D6).
7. **El tipo de sanción a veces viene marcado**: casillas en Cúcuta y Soacha, texto «TIPO SANCIÓN»
   en Magangué, «tipo» en Envigado. Cartago, Armenia y Manizales la separan en dos renglones (13
   extemporaneidad y 14 corrección). Por eso las sanciones van por su posición, no por su tipo: el
   10 es la primera sanción del formulario («Sanción 1») y el 11 la segunda («Sanción 2»); así el
   renglón de cada una es fijo en un municipio y la homologación lo resuelve. El tipo
   (extemporaneidad, corrección, inexactitud, por no declarar u otra, con cuál) se elige en cada
   sanción con valor; el marcado en el formulario se muestra como pista («Usarlo»), no se elige solo.
8. **El NIT y la DV impresos pueden fallar.** Armenia y Manizales de BOSI imprimen «Dv 0». La
   razón social cambia de un municipio a otro («Bosi», «Calzado Bosi», el nombre del
   establecimiento). Se compara solo el núcleo del NIT; una DV distinta solo avisa, y en 0 no avisa
   (casilla sin diligenciar). La razón social no rechaza nada: si es la del cliente, evita el rechazo de
   un NIT mal leído.
9. **El NIT de la alcaldía viene impreso** en Girardot, Bello, Cúcuta, Neiva, Itagüí y Valledupar.
10. **Hay códigos grandes que no son período ni radicado:** «350» en Neiva (el mismo número del
    formulario DIAN), «038» en Valledupar, «01» en Girardot, «F-GFP-054» en Piedecuesta.
11. **Hay fechas que no se pueden convertir:** Valledupar imprime «23/09/026». Se deja vacía con
    aviso y la escribe el usuario.
12. **Número de establecimientos:** muchos formularios imprimen 0 (Riohacha, Palmira, Bogotá), así
    que no sirve para comparar. El aviso «menos establecimientos que el período anterior» solo
    aplica cuando los dos períodos traen un número mayor que 0.
13. **Las leyendas no son señal de borrador.** «Documento no válido para presentar en bancos»
    (Neiva) y «Este formulario no es válido para pago» (Palmira) aparecen en declaraciones
    presentadas. Sí son constancia de presentación: el sello «RECIBIDA» (Neiva), «PRESENTADO:»
    (Palmira), la marca «Presentado» (Cúcuta), la marca de agua «DECLARACIÓN PRESENTADA» (Jamundí),
    el sello «PRESENTADA» (Valledupar), «Estado: ACTIVA WEB» (Apartadó), el sello manuscrito
    «RECIBIDO» (Magangué) y la firma electrónica con fecha.
14. **Otros que restan**: descuentos por devolución de autorretenciones (Cartago, Armenia y
    Manizales, renglón 11), la columna «Devoluciones, rebajas y descuentos» (Itagüí), «menos
    autorretenciones practicadas a favor de este municipio» (Valledupar, 28), saldo a favor
    anterior y exoneraciones (Pereira C10 y C11).
15. **Intereses partidos (Bello):** intereses sobre el subtotal y sobre la sobretasa bomberil,
    cada uno con «Reducidos según Acuerdo 015», más dos totales. En los ejemplos todos están en 0.
    Se propone tomar el total que entra al «Total a pagar»; el control de suma lo comprueba.

La tabla de dónde viene cada campo, por municipio, quedó corregida en la sección 4 de
`PROMPT-autoreteica.md`.

## Modelo de datos

Borrador del esquema. Todo es aditivo. Los nombres físicos van en español, con `@@map` y `@map`.
El dinero va en `Decimal(18,2)`. Las FK hacia clientes y usuarios son suaves (solo el `Int`). Entre
tablas del submódulo sí hay `@relation`, con `Restrict` hacia el municipio: así un municipio con
uso no se puede borrar.

```prisma
/// Municipios y distritos que reciben declaraciones de ICA. Global, para todos los clientes.
model MunicipioIca {
  id            Int      @id @default(autoincrement()) @map("id")
  nombre        String   @map("nombre")            // «Itagüí», como se muestra
  departamento  String   @map("departamento")      // hay homónimos: Armenia, Rionegro, Barbosa
  codigoDane    String?  @map("codigo_dane")       // opcional por ahora
  llave         String   @unique @map("llave")     // NOMBRE|DEPARTAMENTO sin tildes ni puntuación
  activo        Boolean  @default(true) @map("activo")
  creadoPor     String?  @map("creado_por")
  creadoPorId   Int?     @map("creado_por_id")
  creadoEn      DateTime @default(now()) @map("creado_en") @db.Timestamptz(3)
  actualizadoEn DateTime @updatedAt @map("actualizado_en") @db.Timestamptz(3)
  @@map("municipio_ica")
}

/// En qué municipios declara cada cliente y con qué periodicidad (la vigente).
model ClienteMunicipioIca {
  id             Int      @id @default(autoincrement()) @map("id")
  clienteId      Int      @map("cliente_id")       // FK suave a clientes
  municipioId    Int      @map("municipio_id")     // relación Restrict a municipio_ica
  periodicidad   String   @map("periodicidad")     // Mensual | Bimestral
  activo         Boolean  @default(true) @map("activo")
  origen         String   @map("origen")           // cargue | carga_masiva | manual
  nota           String?  @map("nota")
  actualizadoPor String?  @map("actualizado_por")
  creadoEn       DateTime @default(now()) @map("creado_en") @db.Timestamptz(3)
  actualizadoEn  DateTime @updatedAt @map("actualizado_en") @db.Timestamptz(3)
  @@unique([clienteId, municipioId])
  @@map("cliente_municipio_ica")
}

/// Fecha de vencimiento por cliente, municipio y período (campo 1). Sale del Excel del cliente.
model VencimientoIca {
  id          Int      @id @default(autoincrement()) @map("id")
  clienteId   Int      @map("cliente_id")
  municipioId Int      @map("municipio_id")
  anio        Int      @map("anio")
  mesFinal    Int      @map("mes_final")           // D5: bimestre 4 → 8
  fecha       DateTime @map("fecha") @db.Date
  cargadoPor  String?  @map("cargado_por")
  cargadoEn   DateTime @default(now()) @map("cargado_en") @db.Timestamptz(3)
  @@unique([clienteId, municipioId, anio, mesFinal])
  @@map("vencimiento_ica")
}

/// El cargue: uno por cliente y fecha de corte. Se llena por partes.
model CargueIca {
  id            Int      @id @default(autoincrement()) @map("id")
  clienteId     Int      @map("cliente_id")
  nombreCliente String   @map("nombre_cliente")
  nitCliente    String   @map("nit_cliente")
  anio          Int      @map("anio")
  mesCorte      Int      @map("mes_corte")         // 1–12: «Precierre · 31 de agosto» = 8
  estado        String   @default("abierto") @map("estado") // reservado para el cierre en firme futuro
  creadoPor     String?  @map("creado_por")
  creadoPorId   Int?     @map("creado_por_id")
  creadoEn      DateTime @default(now()) @map("creado_en") @db.Timestamptz(3)
  actualizadoEn DateTime @updatedAt @map("actualizado_en") @db.Timestamptz(3)
  @@unique([clienteId, anio, mesCorte])
  @@map("cargue_ica")
}

/// Municipios de un cargue, con la periodicidad copiada al entrar (un cambio posterior en la
/// configuración del cliente no altera cargues viejos).
model CargueIcaMunicipio {
  id           Int       @id @default(autoincrement()) @map("id")
  cargueId     Int       @map("cargue_id")         // relación Cascade a cargue_ica
  municipioId  Int       @map("municipio_id")
  periodicidad String    @map("periodicidad")
  estado       String    @default("activo") @map("estado") // activo | retirado
  motivoRetiro String?   @map("motivo_retiro")
  agregadoPor  String?   @map("agregado_por")
  agregadoEn   DateTime  @default(now()) @map("agregado_en") @db.Timestamptz(3)
  retiradoPor  String?   @map("retirado_por")
  retiradoEn   DateTime? @map("retirado_en") @db.Timestamptz(3)
  @@unique([cargueId, municipioId])
  @@map("cargue_ica_municipio")
}

/// Una declaración leída. Es del cliente y del año, no del cargue (decisión 5).
model DeclaracionIcaCargada {
  id                Int       @id @default(autoincrement()) @map("id")
  clienteId         Int       @map("cliente_id")
  municipioId       Int       @map("municipio_id")
  anio              Int       @map("anio")
  mesFinal          Int?      @map("mes_final")        // null mientras no se sepa el período
  periodicidad      String?   @map("periodicidad")     // la del formulario: Mensual | Bimestral
  clase             String?   @map("clase")            // auto | rete_auto | ica
  tipo              String    @default("inicial") @map("tipo") // inicial | correccion
  numero            String?   @map("numero")           // campo 3: radicado o n.º de formulario
  numeroCorregido   String?   @map("numero_corregido")
  establecimiento   String?   @map("establecimiento")  // nombre, placa o matrícula
  estado            String    @default("por_confirmar") @map("estado") // por_confirmar | confirmado | descartado
  presentada        Boolean?  @map("presentada")       // hay constancia de presentación
  borrador          Boolean   @default(false) @map("borrador")
  entidadLeida      String?   @map("entidad_leida")    // municipio que expide, tal como se leyó
  nitLeido          String?   @map("nit_leido")
  dvLeido           String?   @map("dv_leido")
  razonSocial       String?   @map("razon_social")
  fechaPresentacion DateTime? @map("fecha_presentacion") @db.Date // campo 2
  fechaLimiteLeida  DateTime? @map("fecha_limite_leida") @db.Date // referencia del campo 1
  fechaPago         DateTime? @map("fecha_pago") @db.Date         // en pausa: no se muestra hasta definir el pago
  // D7: suma de cada campo al confirmar. null = sin confirmar o declarado «No viene».
  base                   Decimal? @map("base") @db.Decimal(18, 2)
  autorretencionIca      Decimal? @map("autorretencion_ica") @db.Decimal(18, 2)
  sancion1               Decimal? @map("sancion_1") @db.Decimal(18, 2) // la primera sanción del formulario
  sancion2               Decimal? @map("sancion_2") @db.Decimal(18, 2) // la segunda
  intereses              Decimal? @map("intereses") @db.Decimal(18, 2)
  bomberil               Decimal? @map("bomberil") @db.Decimal(18, 2)
  avisosTableros         Decimal? @map("avisos_tableros") @db.Decimal(18, 2)
  seguridad              Decimal? @map("seguridad") @db.Decimal(18, 2)
  retencionesAFavor      Decimal? @map("retenciones_a_favor") @db.Decimal(18, 2)
  totalAPagar            Decimal? @map("total_a_pagar") @db.Decimal(18, 2)
  reteicaTerceros        Decimal? @map("reteica_terceros") @db.Decimal(18, 2)
  saldoFavorAnterior     Decimal? @map("saldo_favor_anterior") @db.Decimal(18, 2) // campo 9 (12/Dic)
  saldoAFavor            Decimal? @map("saldo_a_favor") @db.Decimal(18, 2)        // campo 14 (12/Dic)
  otroSuma               Decimal? @map("otro_suma") @db.Decimal(18, 2)
  otroResta              Decimal? @map("otro_resta") @db.Decimal(18, 2)
  camposAusentes    Json?     @map("campos_ausentes")  // claves declaradas «No viene en el formulario»
  baseCalculada     Json?     @map("base_calculada")   // la base (4) no viene: renglones y tarifa por mil con que se calcula (19/Dic)
  nombreArchivo     String    @map("nombre_archivo")
  tipoArchivo       String    @map("tipo_archivo")     // pdf | imagen
  claveObjeto       String?   @map("clave_objeto")
  huellaSha256      String    @map("huella_sha256")
  tamanoBytes       Int       @map("tamano_bytes")
  lecturaJson       Json      @map("lectura_json")     // lo que devolvió la IA, tal cual
  modeloLectura     String    @map("modelo_lectura")
  controlesJson     Json      @map("controles_json")
  corregidoAMano    Json?     @map("corregido_a_mano") // qué cambió el usuario frente a la lectura
  cargueOrigenId    Int?      @map("cargue_origen_id") // dónde se subió (informativo)
  cargadoPor        String?   @map("cargado_por")
  cargadoPorId      Int?      @map("cargado_por_id")
  confirmadoPor     String?   @map("confirmado_por")
  confirmadoPorId   Int?      @map("confirmado_por_id")
  confirmadoEn      DateTime? @map("confirmado_en") @db.Timestamptz(3)
  descartadoPor     String?   @map("descartado_por")
  descartadoEn      DateTime? @map("descartado_en") @db.Timestamptz(3)
  creadoEn          DateTime  @default(now()) @map("creado_en") @db.Timestamptz(3)
  actualizadoEn     DateTime  @updatedAt @map("actualizado_en") @db.Timestamptz(3)
  @@index([clienteId, anio, municipioId, estado])
  @@index([clienteId, huellaSha256])
  @@map("declaracion_ica_cargada")
}

/// Cada dato rotulado que trae la declaración, con su clasificación.
model CampoDeclaracionIca {
  id            Int      @id @default(autoincrement()) @map("id")
  declaracionId Int      @map("declaracion_id")    // relación Cascade
  orden         Int      @map("orden")             // posición en la lectura
  renglon       String?  @map("renglon")           // «22», «C4», «19.3»
  rotulo        String   @map("rotulo")
  columna       String?  @map("columna")
  seccion       String?  @map("seccion")
  valorTexto    String   @map("valor_texto")       // tal como se leyó o como lo escribió el usuario
  valor         Decimal? @map("valor") @db.Decimal(18, 2) // convertido, con signo
  campo         String?  @map("campo")             // una de las 14 claves o de las 4 auxiliares
  origenCampo   String?  @map("origen_campo")      // homologado | otro_municipio | ia | usuario
  llave         String   @map("llave")             // D6
  digitado      Boolean  @default(false) @map("digitado")  // no venía en la lectura
  corregido     Boolean  @default(false) @map("corregido") // el usuario cambió el valor leído
  @@index([declaracionId])
  @@map("campo_declaracion_ica")
}

/// Inventario de homologación: qué rótulo de cada municipio corresponde a qué campo.
model HomologacionCampoIca {
  id             Int       @id @default(autoincrement()) @map("id")
  municipioId    Int       @map("municipio_id")
  llave          String    @map("llave")           // D6
  rotulo         String    @map("rotulo")          // como se vio
  columna        String?   @map("columna")
  renglonVisto   String?   @map("renglon_visto")   // último número de renglón visto (informativo)
  campo          String    @map("campo")
  origen         String    @map("origen")          // confirmacion | manual
  usos           Int       @default(0) @map("usos")
  ultimoUsoEn    DateTime? @map("ultimo_uso_en") @db.Timestamptz(3)
  actualizadoPor String?   @map("actualizado_por")
  creadoEn       DateTime  @default(now()) @map("creado_en") @db.Timestamptz(3)
  actualizadoEn  DateTime  @updatedAt @map("actualizado_en") @db.Timestamptz(3)
  @@unique([municipioId, llave])
  @@map("homologacion_campo_ica")
}

/// Período sin declaración, con su causal (cuenta como resuelto en la completitud).
model PeriodoSinDeclaracionIca {
  id            Int      @id @default(autoincrement()) @map("id")
  clienteId     Int      @map("cliente_id")
  municipioId   Int      @map("municipio_id")
  anio          Int      @map("anio")
  mesFinal      Int      @map("mes_final")
  causal        String   @map("causal")
  registradoPor String?  @map("registrado_por")
  registradoEn  DateTime @default(now()) @map("registrado_en") @db.Timestamptz(3)
  @@unique([clienteId, municipioId, anio, mesFinal])
  @@map("periodo_sin_declaracion_ica")
}
```

Reglas que no caben en el esquema:

- **Duplicados.** El mismo archivo (huella) del mismo cliente, en cualquier municipio y no
  descartado, se rechaza, y se dice dónde está. El número no es único: dos municipios pueden
  repetirlo. La misma combinación de cliente, municipio, año, período y número, no descartada,
  solo avisa.
- **Municipios del cargue.** Al crearse, el cargue copia los municipios activos del cliente con su
  periodicidad. Si después se configuran más, el cargue lo avisa («El cliente tiene 2 municipios
  configurados que no están en este cargue») y ofrece incluirlos.
- **Periodicidad.** Al cambiarla en «Agregar documentos», cambia la copia del cargue y la
  configuración del cliente. Los demás cargues conservan la suya.
- **Ausencias recordadas.** «No viene en el formulario» se propone en el siguiente documento del
  mismo municipio. Se toma de la última declaración confirmada del municipio, de cualquier
  cliente: no hace falta otra tabla. Llega a toda declaración por confirmar, también a una que ya
  se guardó antes de confirmar aquella, pero solo a los campos que siguen sin valor y sin «No viene».
- **Base gravable calculada.** Si la base no viene, se calcula de hasta tres renglones leídos con la
  tarifa por mil de cada uno (base = valor ÷ tarifa). Los renglones se recuerdan por municipio y la
  tarifa por cliente y municipio, también desde las confirmadas (detalle en IMPLEMENTACION.md).

## Rutas y archivos

**Páginas.** `autoreteica` es una carpeta fija dentro de `impuestos`. En el App Router un segmento
fijo gana sobre el dinámico `[impuesto]`, que hoy atiende `retencion`, `iva` y `rst`. Se comprueba
con el servidor de desarrollo en la Fase 2.

| Ruta | Qué es |
|---|---|
| `/impuestos/autoreteica` | Listado de cargues y «Nuevo cargue» |
| `/impuestos/autoreteica/[id]` | El cargue: pestañas «Municipios», «Completitud», «Oportunidad», «Valores» y «Conciliación» |
| `/impuestos/autoreteica/[id]/declaraciones/[declaracionId]` | «Revisar» una declaración |
| `/config/municipios-ica` | Pestañas «Municipios», «Por cliente» y «Vencimientos» |
| `/config/homologacion-ica` | Inventario de homologación |

**Route handlers** (reverifican permiso y alcance, como `src/app/api/impuestos/formularios/[id]`):

- original de la declaración;
- Excel del cargue;
- plantillas de municipios por cliente y de vencimientos.

**Código**

- `src/lib/impuestos/autoreteica/` (lógica pura, probada sin IA ni BD):
  - `campos.ts`: las 14 claves y las 4 auxiliares, con orden, número y nombre visible.
  - `numeros.ts`: conversión con signo.
  - `periodo.ts`: período desde el texto.
  - `rotulos.ts`: llave D6.
  - `homologacion.ts`: precedencia de propuestas.
  - `controles.ts`: rechazos, bloqueos, avisos y suma.
  - `completitud.ts`.
  - `municipios.ts`: llave y municipios parecidos.
  - `lectura.ts`: esquema Zod de la IA y normalización.
- Lo que toca BD o IA: `lectura-servidor.ts` (la llamada a la IA) y `cargues-servidor.ts`
  (consultas).
- Importación: `src/lib/import/municipios-ica.ts` y `src/lib/import/vencimientos-ica.ts`, con el
  patrón de `conceptos-nomina.ts`. Exportación: `src/lib/export/autoreteica.ts`, con
  `escribirLibroMarca`.
- Acciones: `src/app/actions/autoreteica-cargues.ts` (cargue, documentos, confirmación) y
  `src/app/actions/autoreteica-configuracion.ts` (municipios, vencimientos, homologación).
- IA:
  - clave de prompt nueva `declaracion_ica` en `PROMPTS_CATALOGO`; `formulario_dian` no se toca;
  - tipo nuevo `"lectura_declaracion_ica"` en `TipoOperacionIA`;
  - el original va al almacén con `claveObjetoFormulario(clienteId, anio, huella, "autoreteica", extension)`.
- Componentes:
  - La cola de lectura (dos a la vez, «Leyendo N de M») sale del `Importador` de
    `revision-client.tsx` como componente compartido. Retención, IVA y RST siguen igual.
  - `SelectBuscable` recibe una opción para «Agregar "…" como municipio nuevo».
- Menú (`src/lib/nav.ts`), publicación (`src/lib/rbac/modulos-plataforma.ts`; el tag sube a
  `publicacion-modulos-v9`) y fichas de ayuda nuevas en `src/lib/ayuda/fichas/autoreteica.ts`,
  con sus reglas en `reglas.ts`.

## Permisos

Alcance: lo de un cliente exige además alcance sobre ese cliente. Lectura para ver, escritura para
cambiar.

| Acción | Permiso |
|---|---|
| Ver cargues, declaraciones, catálogo de municipios y homologación | `impuestos:ver` |
| Crear un cargue; «Agregar documentos», que incluye crear un municipio nuevo en el catálogo y fijar la periodicidad del cliente; confirmar (también en bloque); descartar una por confirmar; pasarla a otro municipio; escribir la fecha de pago; registrar un período sin declaración; retirar un municipio del cargue | `impuestos:cargar` |
| Corregir a mano un valor o el período leído (como en Retención, donde corregir pide además `editar`) | `impuestos:editar` |
| Al confirmar, guardar o actualizar la homologación de los renglones | `impuestos:cargar`; queda en la bitácora |
| Descartar o reabrir una declaración confirmada; retirar un municipio del cargue que tiene confirmadas (las descarta); eliminar un cargue | `impuestos:eliminar` |
| Editar o inactivar municipios del catálogo; editar, agregar o eliminar homologaciones en su menú; cargas masivas de municipios por cliente y de vencimientos | `impuestos:configurar` |

Nota: con esto, los vencimientos los cargan Gerente, Socio y administradores, no el Staff. Si
prefieres que también los cargue el Staff, se pasa a `impuestos:cargar`.

## Pantallas (bosquejo)

Las cifras de los bosquejos son inventadas.

**Listado** (`/impuestos/autoreteica`)

```
AutoReteICA                                                         [Nuevo cargue]
Autorretención de ICA por municipio: declaraciones y completitud a un corte.
Año [2026 ▾]   Cliente [Buscar…]
┌─────────────┬────────────────────────┬────────────┬─────────────┬───────────────┐
│ Cliente     │ Corte                  │ Municipios │ Completos   │ Por confirmar │
├─────────────┼────────────────────────┼────────────┼─────────────┼───────────────┤
│ CLIENTE A   │ Precierre · 31 de ago. │ 19         │ 61 de 84    │ 3             │
│ CLIENTE B   │ Precierre · 31 de ago. │ 16         │ 40 de 64    │ 0             │
└─────────────┴────────────────────────┴────────────┴─────────────┴───────────────┘
```

«Nuevo cargue» pide el cliente y el corte, con la misma pregunta que Retención: «Precierre, con
fecha de corte hasta el período: [mes]» o «Cierre, con fecha de corte al 31 de diciembre». Si ese
cargue ya existe, lo abre en vez de crear otro.

**El cargue** (`/impuestos/autoreteica/[id]`)

```
CLIENTE A · Precierre · 31 de agosto de 2026                       [Agregar documentos]
61 de 84 períodos completos · 3 por confirmar · 2 municipios sin documentos
[ Municipios ] [ Completitud ] [ Valores ]
┌──────────────┬──────────────┬────────────┬───────────────┬──────────────────────┐
│ Municipio    │ Periodicidad │ Documentos │ Por confirmar │                      │
├──────────────┼──────────────┼────────────┼───────────────┼──────────────────────┤
│ Neiva        │ Mensual      │ 8          │ 1             │ [Agregar documentos] │
│ Cartagena    │ Bimestral    │ 4          │ 0             │ [Agregar documentos] │
│ Ibagué       │ Bimestral    │ —          │ —             │ [Agregar documentos] │  ← configurado, sin documentos
└──────────────┴──────────────┴────────────┴───────────────┴──────────────────────┘
Por confirmar (3)                              2 escogidas [Confirmar seleccionadas (2)]
  ☑ Neiva · Agosto · Inicial       ⚠ El total no cuadra                  [Revisar]
  ...
```

**Agregar documentos** (modal; se cierra solo con la X)

```
Agregar documentos                                                          [X]
Municipio      [ Itag                                   ▾ ]
                 Itagüí · Antioquia
                 + Agregar «Itag» como municipio nuevo      ← pide el departamento
Periodicidad   (•) Bimestral   ( ) Mensual                  ← llega puesta si el cliente ya lo tenía
Archivos       [ Elegir PDF o imágenes ]  12 archivos
                                                             [Leer documentos]
Leyendo 3 de 12…
Resultado: 10 por confirmar · 2 rechazados
  · pago-bim4.pdf: es un soporte de pago. Por ahora solo se cargan declaraciones.
  · bim2.pdf: ya está cargado en Itagüí, Bimestre 2.
```

**Revisar** (`…/declaraciones/[declaracionId]`)

```
Neiva · Agosto de 2026 · Retención y autorretención · Inicial · N.º 26020…   [Descartar] [Confirmar]
┌──────── Original ────────┐ ┌──────────────── Cabecera ────────────────────────────────┐
│                          │ │ NIT        ✓ del cliente                                  │
│   PDF o imagen           │ │ Municipio  ✓ Neiva (lo expide la Alcaldía de Neiva)       │
│                          │ │ Año        ✓ 2026      Período [ Agosto ▾ ]                │
│                          │ │ Presentada ✓ sello «Recibida» 15/09/2026                  │
│                          │ ├──────────────── Los 14 campos ───────────────────────────┤
│                          │ │ 1  Vencimiento 30/09/2026 (Excel) · formulario 30/09     │
│                          │ │ 4  Base ................ 100.000.000  ← 15 (Base)        │
│                          │ │ 5  Autorretención ICA ...... 400.000  ← 17               │
│                          │ │ 6.2 Bomberil .......... No viene en el formulario         │
│                          │ │ 10 Sanción 1 ............... 100.000  Tipo [ Elige… ▾ ]   │
│                          │ │ 11 Total a pagar ........... 500.000  ← 19 (Homologado)  │
│                          │ │ ✓ La suma cuadra: 400.000 + 100.000 = 500.000             │
└──────────────────────────┘ └───────────────────────────────────────────────────────────┘
Campos leídos                                        [Marcar los que faltan como «No viene»]
│ Renglón │ Rótulo                          │ Columna │ Valor       │ Campo           │ Origen             │
│ 15      │ TOTAL AUTORRETENCIONES          │ Base    │ 100.000.000 │ [4 Base      ▾] │ Como en Villavicencio │
│ 19      │ TOTAL SALDO A CARGO             │         │ 500.000     │ [11 Total    ▾] │ Homologado         │
│ 22      │ TOTAL A PAGAR (Renglón 20+21)   │         │ 0           │ [No se usa   ▾] │ Homologado         │
```

**Configuración**

- `/config/municipios-ica`, con tres pestañas:
  - «Municipios»: lista, agregar, editar e inactivar. Avisa si hay uno parecido.
  - «Por cliente»: cliente, municipio, periodicidad, activo y nota. Carga masiva con plantilla.
  - «Vencimientos»: por cliente, con la plantilla ya llena de sus municipios y períodos del año.
- `/config/homologacion-ica`, en dos pestañas:
  - Las dos abren con la lista de municipios (campos con renglón, renglones homologados y los que van
    a «No se usa»); al elegir uno se ve el suyo y «Todos los municipios» vuelve a la lista.
  - «Renglones del formulario»: rótulo, columna, campo, origen, veces usada, quién y cuándo, en el orden del
    formulario; los que van a un campo con la raya azul y en negrilla. Filtros por municipio y campo;
    sin municipio, buscar o elegir un campo busca en todos. Editar, agregar y eliminar.
  - En la lista de municipios (las dos pestañas), «Borrar homologación» borra todos los renglones
    del municipio, con confirmación (`impuestos:configurar`).
  - «Campos de la declaración»: cómo queda un municipio, con los campos en el orden de «Revisar» y los renglones que
    van a cada uno («Con renglón» o «Sin renglón»).

## Flujos

**Agregar documentos** (cada archivo, dos a la vez):

1. Tipo y tamaño: 10 MB el PDF y 5 MB la imagen. Un DOCX se rechaza: «guárdalo como PDF o imagen».
2. Huella. Si está repetida, se rechaza.
3. Lectura con IA (modelo rápido; si algo bloquea o la suma no cuadra, se relee con el capaz y se
   queda la mejor lectura). En «Revisar», «Leer de nuevo con el modelo capaz» relee el original
   guardado solo con el capaz y reemplaza la lectura (si ya se leyó con el capaz, no se ofrece).
4. Rechazos: no es una declaración, o el NIT es de otro contribuyente. Con otro NIT y la razón social
   del cliente no se rechaza: entra con un aviso, porque suele ser un NIT mal leído.
5. Original al almacén y declaración «por confirmar» con sus campos.
6. A cada campo se le propone una clasificación: homologación del municipio (exacta, casi igual o,
   si el renglón llegó sin rótulo, por su número y columna), luego la de otros municipios si todas
   coinciden, luego la propuesta de la IA. La columna se compara por su número cuando empieza con
   él: «16» y «16. Ingresos gravables…» son la misma.

Antes del primer archivo se guardan el municipio en el cargue y en la configuración del cliente.
Si el municipio es nuevo, también en el catálogo.

**Confirmar:** pasa los controles que impiden confirmar. Guarda las sumas de los campos (D7).
Guarda o actualiza la homologación de cada renglón clasificado del municipio. Si un rótulo ya
estaba homologado a otro campo, pregunta: «Actualizar la homologación» o «Solo este documento».

**Completitud** (Fase 4):

- Para cada municipio activo del cargue, los períodos esperados salen de
  `periodosEsperados(periodicidad, mesCorte)`.
- Cada celda se cruza por `mesFinal` con las declaraciones del cliente y el año.
- Con correcciones, cuenta la última. Con varios establecimientos, se suman.
- Una declaración con autorretención en 0 cuenta como presentada.

## La lectura con IA: cambios frente al PROMPT §6

Al esquema de §6.1 se le agrega:

- `entidad`: el municipio que expide (encabezado, logo, título o entidad recaudadora). Va aparte
  de `municipioDireccion`, que es la dirección del declarante.
- `tipoSancionMarcado`: `extemporaneidad`, `correccion`, `inexactitud`, `no_declarar`, `otra` o
  vacío. Solo si el formulario lo marca; es una pista junto al tipo de cada sanción, que elige quien
  revisa.
- `codigoFormato`: el código o número del formato impreso («F-GFP-054», «350»). Es informativo.
- `opcionUso`: inicial, corrección o «solo pago», como esté marcada.
- En cada campo, el código calcula `aparicion` a partir del orden.

Al prompt de sistema de §6.2 se le agrega:

> El municipio que recibe la declaración es el del encabezado, el logo, el título o la entidad
> recaudadora. El municipio o la ciudad que aparece en los datos del contribuyente es su
> dirección de notificación: devuélvelo aparte y no lo confundas.
>
> Un número grande impreso en una esquina («350», «038», «01») o un código como «F-GFP-054» es el
> código del formato, no el período, el radicado ni el año.
>
> Leyendas como «no válido para pago» o «no válido para presentar en bancos» no indican que sea un
> borrador. Sellos como «Recibida», «Presentado», «Presentada», «Activa web» o una firma
> electrónica con fecha indican que se presentó.
>
> Si un mismo número de renglón aparece en dos secciones, devuelve las dos entradas, cada una con
> su sección.
>
> Si una fecha está incompleta o mal escrita (por ejemplo «23/09/026»), cópiala tal cual.

Los detalles de la llamada:

- `max_tokens` sube a 16.000: un formulario largo pasa de 60 celdas.
- Si `stop_reason` es `max_tokens` o `refusal`, el usuario ve «No se pudo leer», no un error crudo.
- Antes de escribir la llamada se carga la skill `claude-api`.

## Controles: cambios frente al PROMPT §6.4

- **Municipio:** se compara `entidad` con el municipio elegido. La dirección nunca se compara.
- **NIT:** se compara solo el núcleo. Una DV distinta avisa, no bloquea; impresa en 0 no avisa.
- **Período:** manda el formulario. Si el nombre del archivo dice un bimestre o un mes que no comparte
  ningún mes con el leído, avisa, no bloquea.
- **Campo 2:** bloquea solo si ningún renglón lo alimenta y no se declaró «No viene». En 0 es
  válido. Hay un aviso informativo: «La autorretención es 0: esta declaración solo trae ReteICA».
- **Campo 8: exactamente un renglón.** Si hay dos o más, bloquea: «El total a pagar está en varios
  renglones: deja uno y pasa los demás a "No se usa"».
- **Doble conteo:** avisa cuando un renglón es igual a la suma de los otros del mismo campo
  (Barranquilla 21, Cúcuta 17, Piedecuesta columna E frente al 11). También avisa cuando un
  renglón de base o de ReteICA a terceros incluye la autorretención (Apartadó 23, Palmira 23
  y 24).
- **Total en 0 con autorretención mayor que 0:** sigue siendo aviso. Cubre Neiva, Villavicencio y
  Bogotá.
- **Establecimientos:** solo cuando los dos períodos traen un número mayor que 0.
- **Suma que no da el total a pagar:** siempre pide una explicación (`explicacion_suma`). Sin ella
  impide confirmar (ámbar, se resuelve escribiéndola en «Revisar»); con ella queda resuelta (verde).
  Una confirmada antes de esta regla solo avisa. La explicación va en la hoja «Declaraciones» del Excel.
- **Fecha que no se puede convertir:** queda vacía, con aviso, para que el usuario la escriba.
- **Sin fecha de presentación:** aviso para escribirla a mano (del sello, el radicado o el soporte
  de pago). Sigue aunque el campo esté marcado «No viene» y se va al escribirla; «Escribir la fecha»
  lleva al campo. Sin ella, «Oportunidad» no dice si se presentó a tiempo.
- **Opción de uso «solo pago» marcada** (Piedecuesta): aviso de que puede no ser una declaración.

## Plan de pruebas

Pruebas puras con Vitest, junto al código, sin IA ni BD. Los fixtures viven en
`src/lib/impuestos/autoreteica/__fixtures__/`, con NIT y razón social ficticios
(`NIT_FICTICIO`). Son objetos de lectura armados con lo que se vio en las imágenes.

| Archivo | Qué prueba |
|---|---|
| `numeros.test.ts` | «3.671.000», «3,671,000», «$61,000.00», «$ 4.319.011», «441,218,129.0», «8641000», «-3.589.000», «$631,000», «$ 140.300.000», «$.00», «$ 0», «$4.559.500» (sin redondear) |
| `periodo.test.ts` | «Bimestre: 1», «PERIODO: 04 MESES: JULIO - AGOSTO», casilla marcada en una lista, «PERIODO ABRIL», «PERIODO A DECLARAR 8», «Julio-Agosto», «Bimestre declarado 4», «2026/02»; vacío si es ambiguo; conversión a `mesFinal` |
| `rotulos.test.ts` | Llave sin número ni fórmula («22. TOTAL A PAGAR (Renglón 20+21)» → «TOTAL A PAGAR»); códigos («C4», «19.3»); aparición («SANCIÓN» dos veces); columna |
| `homologacion.test.ts` | Precedencia (municipio, otros municipios coincidentes, IA, nada); «Como en Neiva» para Villavicencio; casi exacta solo se propone |
| `controles.test.ts` | Suma de cada familia de la tabla §4 con tolerancia de 1.000; Girardot con autorretención 0; Neiva, Villavicencio y Bogotá con total 0; doble conteo (Barranquilla, Apartadó, Palmira, Piedecuesta); campo 8 en dos renglones; municipio de la dirección frente al de la entidad; DV distinta; soporte de pago; sanción única con valor; fecha «23/09/026» |
| `completitud.test.ts` | Corte a agosto: mensual espera 8 y bimestral 4; corrección cuenta la última; establecimientos se suman; causal; municipio retirado; período posterior al corte |
| `municipios.test.ts` | Llave; parecidos («Bogota» y «Bogotá», «Itagui» e «Itagüí»); homónimos con distinto departamento |
| `lectura.test.ts` | Normalización de la respuesta de la IA; dos declaraciones en un PDF; renglones repetidos por sección |
| `import/*.test.ts` | Plantillas y validación de las cargas masivas, con errores por fila |

Las Server Actions se prueban con `vi.mock`, como `homologacion-cliente.test.ts`.

**Verificación en la app (`localhost:3000`, que escribe en producción).** Cargar archivos reales crea
datos del cliente y gasta lecturas de IA: se hace solo con permiso del usuario, y él elige los
archivos.

## Fases y migraciones

Cada fase termina con `npx tsc --noEmit`, `npm run test` y `npm run lint` en verde, las fichas de
ayuda al día y el visto bueno del usuario. Cada migración se aplica con `npm run db:deploy` solo
cuando el usuario lo autoriza.

| Fase | Migración | Qué trae |
|---|---|---|
| 1. Municipios y configuración | `municipio_ica`, `cliente_municipio_ica`, `vencimiento_ica` | Publicación `impuestos_municipales`; «Municipios ICA» con sus tres pestañas; cargas masivas y plantillas |
| 2. Cargue y lectura | `cargue_ica`, `cargue_ica_municipio`, `declaracion_ica_cargada`, `campo_declaracion_ica` | Listado, cargue, «Agregar documentos», cola de lectura, prompt y tipo de IA, rechazos; grupo «Impuestos · Municipios» en el menú |
| 3. Confirmar y homologar | `homologacion_campo_ica` | «Revisar», controles, confirmación (también en bloque), «Homologación de campos ICA» |
| 4. Completitud, vistas y Excel | `periodo_sin_declaracion_ica` | Completitud, valores, Excel, retirar municipio, borrador de release (minor) |
| 5. Conciliación: ingresos por municipio | `auxiliar_ingreso_ica`, `auxiliar_ingreso_ica_renglon`, `ubicacion_ingreso_ica` | Pestaña «Conciliación»: auxiliar de ingresos, tabla de centros de costo, total de la empresa y por municipio |
| 6. Conciliación: explicaciones | Sin migración: las tablas de marcas de los módulos con el código `ICA` | Cuentas excluidas con su explicación, marcas por municipio y hoja «Conciliación» en el Excel |

## Preguntas abiertas

Siguen las de la sección 9 del PROMPT: soportes de pago y cierre en firme (el cruce se decidió el
17/Dic/2026: ver «Conciliación» en `IMPLEMENTACION.md`); Bogotá; el corte
del 15 de diciembre; periodicidad que cambia dentro del año; establecimientos esperados; código
DANE. Las imágenes agregan tres:

1. **Intereses partidos de Bello:** se propone tomar el total que entra al «Total a pagar».
2. **Declaración con solo ReteICA** (Girardot, abril): se propone que cuente como período completo.
3. **Fecha de presentación y fecha de firma:** cuando solo hay firma (Riohacha) o la fecha de
   generación es posterior a la que acompaña la corrección (Cúcuta), se propone tomar la firma o la
   fecha marcada como presentación, y siempre se puede editar.
