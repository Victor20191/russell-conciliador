# Nómina: catálogo de conceptos y memoria manual en dos capas

Diseño para aprobar antes de programar (1/Dic/2026). Pedido del usuario: separar el catálogo que se
carga (plantilla o ERP) de lo que el auditor asigna a mano en el Consolidado, sin que uno borre al otro.

## 1. Situación actual

- Catálogo y Consolidado escriben en la **misma memoria** (`consolidacion_modulo_cliente`, módulo
  NOM) con la **misma llave**: cliente + dimensión («Agrupar por») + código o nombre + centro de
  costo + cuentas.
- Por eso se pisan:
  - Guardar un concepto en el Consolidado borra las cuentas que traía el catálogo para ese concepto
    y centro.
  - Volver a cargar el catálogo borra lo corregido a mano en los conceptos que trae.
  - «Reemplazar el catálogo completo» borra también todo lo guardado desde el Consolidado.
- Datos de hoy (545 conceptos por centro): 339 de carga masiva, 202 manuales y 4 «del archivo».
  Solo 4 clientes tienen catálogo cargado (GEN PROMOTORA, IGB, INSTITUTO DEL DOLOR, KAKARAKA);
  2 de ellos tienen además manuales (INSTITUTO 33, KAKARAKA 45). Otros 6 solo tienen manuales
  (ACEROS MAPA, FAM, KOEN PACK, KP EMPAQUES, MOTO ZONE, MUMA).

## 2. Decisiones (aprobadas el 1/Dic/2026)

1. **Dos capas** en la memoria: **catálogo** (lo cargado con la plantilla o el catálogo del ERP) y
   **manual** (lo guardado en el Consolidado de un cargue o con el lápiz de la pestaña manual).
   Ninguna borra a la otra.
2. **Prioridad por concepto, no por cargue**: si un concepto (en un centro y una dimensión) tiene
   cuentas manuales, rigen esas; si no, las del catálogo. Desde el Consolidado se puede volver al
   catálogo concepto por concepto o en bloque.
3. **Conceptos de nómina en dos pestañas**: «Catálogo cargado» (abre primero) y «Asignado en el
   Consolidado». Lo manual no se esconde: es donde se revisa y se corrige.

## 3. Regla de la memoria efectiva

Para cada concepto —(cliente, módulo, dimensión, código o nombre, centro)—:

- si tiene al menos una fila en la capa **manual** → rigen **solo** sus filas manuales;
- si no → rigen sus filas del **catálogo**.

La unidad es el concepto en su centro, con TODAS sus cuentas (también las partidas por cuenta del
cliente). Así la regla es la misma para el cruce, el Consolidado y la pantalla de conceptos.

- La **cuenta que trae el archivo** sigue mandando sobre las dos capas, como hoy (vía «archivo»).
- Una **asignación «Solo {período}»** sigue encima de todo para su período, como hoy.
- Quitar todas las cuentas de un concepto en el Consolidado borra su capa manual: **vuelve a regir
  el catálogo** si lo tiene. Para dejarlo sin cuenta habiendo catálogo, se quita del catálogo
  (pestaña «Catálogo cargado»).
- Los **demás módulos** (INV, CAR, CXP, ING, AFI) no tienen catálogo: todo es capa manual y nada
  cambia para ellos.

Una sola función pura, `memoriaEfectiva(filas)`, aplica la regla. Se llama en
`leerConsolidacionDelPeriodo` (`lib/modulos/asignacion-periodo-lectura.ts`), que es la lectura que
usan el cargue, el cruce, el Excel, el cierre y el script de la copia congelada: todos ven lo mismo.

## 4. Quién escribe en cada capa

| Acción | Capa | Cambio frente a hoy |
|---|---|---|
| Cargar plantilla / catálogo del ERP | catálogo | Solo reemplaza filas del catálogo; lo manual queda. |
| «Reemplazar el catálogo completo» | catálogo | Solo borra el catálogo del cliente; lo manual queda. |
| Guardar en el Consolidado (uno, en bloque, propuestas) | manual | Solo reemplaza filas manuales; el catálogo queda. |
| **Nuevo:** «Usar el catálogo» en el Consolidado | manual | Borra lo manual del concepto (uno o en bloque). |
| Lápiz / papelera / borrado en bloque en Conceptos de nómina | la de la pestaña | Antes tocaban la única capa. |

- El origen (`carga_masiva`, `manual`, `archivo`) se conserva como hoy: dice de dónde salió cada
  cuenta. La capa dice qué papel juega.
- El lápiz en la pestaña del catálogo deja las filas en la capa catálogo (hoy las marca «Manual»).

## 5. Pantallas

**Consolidado del cargue de Nómina**
- Cada renglón con cuentas guardadas dice de dónde salen: «Catálogo» o «Manual».
- Si es manual y el concepto también tiene catálogo: aviso «reemplaza al catálogo (510506)» y botón
  «Usar el catálogo». Con renglones marcados, «Usar el catálogo (N)» en la barra de selección.
- Guardar en un concepto que tiene catálogo no pide confirmación: queda marcado «Manual» y se puede
  volver con «Usar el catálogo».

**Conceptos de nómina**
- Pestañas «Catálogo cargado» y «Asignado en el Consolidado», cada una con sus tarjetas, filtros,
  selección y acciones sobre su capa.
- En la pestaña del catálogo, un concepto que tiene además asignación manual lleva la marca «rige la
  manual»; en la pestaña manual, «reemplaza al catálogo».
- Las cargas (plantilla, ERP, reemplazar) solo aparecen en la pestaña del catálogo.

**Mapa del proceso (paso opcional de Nómina)**: «tiene catálogo» cuenta solo la capa del catálogo.
MUMA, FAM, ACEROS MAPA… pasan a «NO tiene catálogo», que es lo cierto.

## 6. Base de datos

Migración `…_conceptos_nomina_capas`:

```sql
ALTER TABLE "consolidacion_modulo_cliente" ADD COLUMN "capa" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "consolidacion_modulo_cliente"
    ADD CONSTRAINT "consolidacion_modulo_cliente_capa_check" CHECK ("capa" IN ('catalogo', 'manual'));
UPDATE "consolidacion_modulo_cliente" SET "capa" = 'catalogo'
    WHERE "modulo_codigo" = 'NOM' AND "origen" = 'carga_masiva';
DROP INDEX IF EXISTS "consolidacion_modulo_cliente_clasif_agrupador_cuenta_key";
CREATE UNIQUE INDEX "consolidacion_modulo_cliente_clasif_agrupador_cuenta_key"
    ON "consolidacion_modulo_cliente"("cliente_id", "modulo_codigo", "agrupar_por", "clasificador",
                                      "agrupador", "cuenta_4", "cuenta_6", "cuenta_cliente", "capa");
```

- Prisma: campo `capa String @default("manual") @map("capa")` y la capa en el `@@unique`.
- Aditiva y sin pérdida: hoy una capa pisaba a la otra, así que no hay filas duplicadas.
- Lo «del archivo» y lo manual van a la capa manual.

**Diagnóstico previo (solo lectura, con tu permiso):** script `db:conceptos:capas` que lista los
conceptos que hoy mezclan filas de carga masiva y manuales en el mismo centro (por ejemplo, un
concepto con una cuenta corregida a mano y otra del catálogo). Con la regla nueva rige solo lo manual
y su cruce podría cambiar; la lista dice cuáles revisar antes de desplegar. Se corre antes de la
migración.

## 7. Código que cambia

- `prisma/schema.prisma` + migración.
- `lib/modulos/nomina/memoria-capas.ts` (nuevo, puro): `memoriaEfectiva`, `capaDeConcepto`; pruebas.
- `lib/modulos/asignacion-periodo-lectura.ts`: aplica la memoria efectiva.
- `actions/import-conceptos-nomina.ts`: carga, reemplazo, lápiz, papelera y borrado en bloque por capa.
- `actions/modulos-datos.ts` (`guardarConsolidacion`, `memoriaGuardada`): escribe la capa manual;
  nueva acción `usarCatalogoConsolidado`.
- `lib/modulos/nomina/consolidado-nomina.ts` y la página del cargue: capa de cada renglón y si hay
  catálogo debajo.
- `modulos/[codigo]/[id]/dato-cargado-client.tsx`: marca de capa, «Usar el catálogo» y su versión en
  bloque.
- `config/conceptos-nomina/*`: pestañas por capa.
- `lib/modulos/nomina/catalogo-conceptos-servidor.ts`: el paso opcional cuenta solo el catálogo.
- Fichas de ayuda: `catalogos.ts` (pestañas y capas) y `modulos.ts` (Consolidado de Nómina).
- Scripts de mantenimiento que comparan la llave única (`reasignar-cuentas-plan-30sep.ts`) suman la capa.

## 8. Verificación

- Pruebas de la regla (`memoriaEfectiva`): solo catálogo, solo manual, ambas, quitar lo manual y
  vuelve el catálogo, otros módulos sin cambios.
- Pruebas de la carga y del guardado: cada uno toca solo su capa.
- `tsc`, lint y la suite relacionada.
- En el localhost (escribe en producción): solo revisar pantallas sin guardar. Para probar guardar,
  «Usar el catálogo» y la carga, un cliente de prueba que tú indiques.

## 9. Despliegue y versión

- Orden: diagnóstico → revisar la lista contigo → migración (`npm run db:migrate`) → desplegar.
- Versión **minor**: capacidad nueva (dos capas, «Usar el catálogo», pestañas) con migración aditiva.
