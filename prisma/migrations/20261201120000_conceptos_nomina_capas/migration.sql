-- Nómina: catálogo de conceptos y memoria manual en DOS CAPAS (1/Dic/2026).
-- Diseño: docs/nomina/catalogo-y-memoria-manual.md.
--
-- Hasta hoy el catálogo cargado (plantilla o catálogo del ERP) y lo guardado a mano en el
-- Consolidado compartían la llave de `consolidacion_modulo_cliente` y se pisaban: guardar un concepto
-- en el Consolidado borraba sus cuentas del catálogo y recargar el catálogo borraba lo manual. Con la
-- capa en la llave conviven; por concepto y centro rige la manual si existe y, si no, la del catálogo.
--
-- Aditiva: como una capa pisaba a la otra, no hay filas repetidas. Lo de carga masiva de Nómina pasa
-- a la capa del catálogo; lo manual y lo «del archivo», y todo lo de los demás módulos, a la manual.

ALTER TABLE "consolidacion_modulo_cliente"
    ADD COLUMN "capa" TEXT NOT NULL DEFAULT 'manual';

ALTER TABLE "consolidacion_modulo_cliente"
    ADD CONSTRAINT "consolidacion_modulo_cliente_capa_check"
    CHECK ("capa" IN ('catalogo', 'manual'));

UPDATE "consolidacion_modulo_cliente"
    SET "capa" = 'catalogo'
    WHERE "modulo_codigo" = 'NOM' AND "origen" = 'carga_masiva';

DROP INDEX IF EXISTS "consolidacion_modulo_cliente_clasif_agrupador_cuenta_key";
CREATE UNIQUE INDEX "consolidacion_modulo_cliente_clasif_agrupador_cuenta_key"
    ON "consolidacion_modulo_cliente"("cliente_id", "modulo_codigo", "agrupar_por", "clasificador", "agrupador", "cuenta_4", "cuenta_6", "cuenta_cliente", "capa");
